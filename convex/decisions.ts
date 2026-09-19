/**
 * Decision Tools for SINERA.
 *
 * recordDecision is the single controlled mutation for decision records: it
 * validates the input, resolves the observed baseline from the analytics
 * layer, recomputes the expected metrics deterministically (never trusting
 * caller-supplied numbers), and appends an immutable record. listDecisions and
 * getDecision are read-only. Decision records form the audit trail: no
 * update or delete functions are exposed, and amendments are new records
 * linked via amendsDecisionId.
 */

import { mutation, query } from "./_generated/server";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  channel as channelValidator,
  category as categoryValidator,
  customerSegment as customerSegmentValidator,
  region as regionValidator,
} from "./schema";
import {
  scenarioShape,
  assumptionShape,
  riskShape,
} from "./scenarioShapes";
import { loadBaseline } from "./simulation/baseline";
import { toDomainScenario } from "./scenarios";
import {
  buildDecisionRecord,
  validateDecision,
  type DecisionBaselineContext,
  type DecisionInput,
  type DecisionRecordData,
} from "../src/domain/decision.js";
import { assessFeasibility } from "../src/domain/scenarioFeasibility.js";
import { computeRiskScore } from "../src/domain/scenarioComparison.js";
import {
  computeSensitivity,
  driversFromInterventions,
  projectSimulation,
  type SimulationSpec,
} from "../src/domain/simulation/index.js";
import type { Confidence } from "../src/domain/decision.js";
import type { BaselineScope } from "./simulation/baseline";

const confidenceValidator = v.union(
  v.literal("low"),
  v.literal("medium"),
  v.literal("high"),
);

const decisionInputValidator = v.object({
  decision: v.string(),
  rationale: v.string(),
  confidence: confidenceValidator,
  origin: v.string(),
  scenario: scenarioShape,
  assumptions: v.array(assumptionShape),
  risks: v.array(riskShape),
  amendsDecisionId: v.optional(v.id("decisions")),
});

/** Build the domain DecisionInput from validated query input. */
function toDecisionInput(input: {
  decision: string;
  rationale: string;
  confidence: Confidence;
  origin: string;
  scenario: unknown;
  assumptions: unknown[];
  risks: unknown[];
  amendsDecisionId?: Id<"decisions">;
}): DecisionInput {
  const decisionInput: DecisionInput = {
    decision: input.decision,
    rationale: input.rationale,
    confidence: input.confidence,
    origin: input.origin,
    scenario: toDomainScenario(input.scenario as Parameters<typeof toDomainScenario>[0]),
    assumptions: input.assumptions as DecisionInput["assumptions"],
    risks: input.risks as DecisionInput["risks"],
  };
  if (input.amendsDecisionId !== undefined) {
    decisionInput.amendsDecisionId = input.amendsDecisionId;
  }
  return decisionInput;
}

/**
 * Record a decision linked to a scenario.
 *
 * Validation is deterministic (validateScenario + validateDecision); invalid
 * inputs are rejected. The observed baseline is resolved from the analytics
 * layer, intervention parameters are mapped onto drivers, the projection is
 * recomputed, and the expected metrics (observed baseline, simulated totals,
 * inferred risk score, feasibility) are stored. This is the only function
 * that writes to the decisions table.
 */
export const recordDecision = mutation({
  args: {
    decision: decisionInputValidator,
    periodStart: v.optional(v.number()),
    periodEnd: v.optional(v.number()),
    region: v.optional(regionValidator),
    channel: v.optional(channelValidator),
    category: v.optional(categoryValidator),
    segment: v.optional(customerSegmentValidator),
  },
  handler: async (ctx, args) => {
    const input = toDecisionInput(args.decision);
    const validation = validateDecision(input);
    if (!validation.isValid) {
      throw new Error(
        `recordDecision: invalid decision: ${validation.errors.join("; ")}`,
      );
    }

    if (input.amendsDecisionId !== undefined) {
      const existing = await ctx.db.get(
        "decisions",
        input.amendsDecisionId as Id<"decisions">,
      );
      if (existing === null) {
        throw new Error(
          `recordDecision: amendsDecisionId ${input.amendsDecisionId} does not exist.`,
        );
      }
    }

    const scopeArgs: BaselineScope = {};
    if (args.periodStart !== undefined) scopeArgs.periodStart = args.periodStart;
    if (args.periodEnd !== undefined) scopeArgs.periodEnd = args.periodEnd;
    if (args.region !== undefined) scopeArgs.region = args.region;
    if (args.channel !== undefined) scopeArgs.channel = args.channel;
    if (args.category !== undefined) scopeArgs.category = args.category;
    if (args.segment !== undefined) scopeArgs.segment = args.segment;

    const baseline = await loadBaseline(ctx, scopeArgs);
    const mapped = driversFromInterventions(input.scenario.interventions);
    const spec: SimulationSpec = {
      horizon: input.scenario.timeHorizon,
      drivers: mapped.drivers,
      baselinePeriodEnd: baseline.periodEnd,
    };
    const simulation = projectSimulation(baseline.metrics, spec);
    const feasibility = assessFeasibility(input.scenario, simulation);
    const sensitivityReport = computeSensitivity(baseline.metrics, spec);
    const risk = computeRiskScore(simulation, feasibility, sensitivityReport);

    const context: DecisionBaselineContext = {
      periodLabel: baseline.periodLabel,
      periodStart: baseline.periodStart,
      periodEnd: baseline.periodEnd,
      metrics: baseline.metrics,
      scope: {
        region: args.region ?? null,
        channel: args.channel ?? null,
        category: args.category ?? null,
        segment: args.segment ?? null,
      },
    };

    const data: DecisionRecordData = buildDecisionRecord(
      input,
      context,
      simulation,
      feasibility,
      risk,
    );
    const insertValue = {
      ...data,
      amendsDecisionId: data.amendsDecisionId as Id<"decisions"> | undefined,
    };
    const id = await ctx.db.insert("decisions", insertValue);
    const doc = await ctx.db.get("decisions", id);
    if (doc === null) {
      throw new Error("recordDecision: failed to read back the decision record.");
    }
    return doc;
  },
});

/**
 * List the decision history.
 *
 * Newest first, paginated. Optional filters by origin, confidence, and
 * scenario fingerprint.
 */
export const listDecisions = query({
  args: {
    paginationOpts: paginationOptsValidator,
    origin: v.optional(v.string()),
    confidence: v.optional(confidenceValidator),
    scenarioFingerprint: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const hasOrigin = args.origin !== undefined;
    const hasConfidence = args.confidence !== undefined;
    const hasFingerprint = args.scenarioFingerprint !== undefined;

    if (hasOrigin) {
      return ctx.db
        .query("decisions")
        .withIndex("by_origin", (q) => q.eq("origin", args.origin!))
        .filter((q) => {
          const predicates: ReturnType<typeof q.eq>[] = [];
          if (hasConfidence) predicates.push(q.eq(q.field("confidence"), args.confidence!));
          if (hasFingerprint) predicates.push(q.eq(q.field("scenarioFingerprint"), args.scenarioFingerprint!));
          return predicates.length > 0 ? q.and(...predicates) : true;
        })
        .order("desc")
        .paginate(args.paginationOpts);
    }
    if (hasConfidence) {
      return ctx.db
        .query("decisions")
        .withIndex("by_confidence", (q) => q.eq("confidence", args.confidence!))
        .filter((q) => {
          const predicates: ReturnType<typeof q.eq>[] = [];
          if (hasOrigin) predicates.push(q.eq(q.field("origin"), args.origin!));
          if (hasFingerprint) predicates.push(q.eq(q.field("scenarioFingerprint"), args.scenarioFingerprint!));
          return predicates.length > 0 ? q.and(...predicates) : true;
        })
        .order("desc")
        .paginate(args.paginationOpts);
    }
    if (hasFingerprint) {
      return ctx.db
        .query("decisions")
        .withIndex("by_scenarioFingerprint", (q) =>
          q.eq("scenarioFingerprint", args.scenarioFingerprint!),
        )
        .filter((q) => {
          const predicates: ReturnType<typeof q.eq>[] = [];
          if (hasOrigin) predicates.push(q.eq(q.field("origin"), args.origin!));
          if (hasConfidence) predicates.push(q.eq(q.field("confidence"), args.confidence!));
          return predicates.length > 0 ? q.and(...predicates) : true;
        })
        .order("desc")
        .paginate(args.paginationOpts);
    }
    return ctx.db
      .query("decisions")
      .filter((q) => {
        const predicates: ReturnType<typeof q.eq>[] = [];
        if (hasOrigin) predicates.push(q.eq(q.field("origin"), args.origin!));
        if (hasConfidence) predicates.push(q.eq(q.field("confidence"), args.confidence!));
        if (hasFingerprint) predicates.push(q.eq(q.field("scenarioFingerprint"), args.scenarioFingerprint!));
        return predicates.length > 0 ? q.and(...predicates) : true;
      })
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

/** Get a single decision record by id. */
export const getDecision = query({
  args: {
    decisionId: v.id("decisions"),
  },
  handler: async (ctx, args) => {
    return await ctx.db.get("decisions", args.decisionId);
  },
});

/** Re-export the stored decision document type for typed clients. */
export type DecisionDoc = Doc<"decisions">;