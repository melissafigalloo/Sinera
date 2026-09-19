/**
 * Outcome and Learning Loop for SINERA.
 *
 * measureOutcome resolves a decision's outcome window (its projected horizon
 * after the observed baseline), and — only when the data already covers the
 * window — fetches the observed actuals and computes a deterministic
 * prediction error. recordOutcome is the single controlled writer: it
 * persists the outcome (observed actuals + inferred errors) and a per-outcome
 * learning record (inferred bias + optional free-text lessons) in one
 * transaction. calibrationSummary aggregates learning records on demand.
 *
 * The decision audit trail is untouched: decisions are only ever read here.
 * Outcomes are never fabricated — recording is rejected while the outcome
 * window is not yet covered by data, and duplicates per decision are rejected.
 */

import { mutation, query } from "./_generated/server";
import { api } from "./_generated/api";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import type { Doc, Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { addMonths, latestOrderMonth } from "./analytics/period";
import {
  aggregateCalibration,
  computeBias,
  computePredictionError,
  outcomeTotalsFromCoreMetrics,
  resolveOutcomeWindow,
  type BiasEstimate,
  type LearningRecord,
  type OutcomeRecordData,
} from "../src/domain/outcome.js";
import type {
  Category,
  Channel,
  CustomerSegment,
  Region,
} from "../src/domain/business.js";

/** Result of measuring a decision's outcome without persisting it. */
export type OutcomeMeasureResult =
  | { status: "pending"; reason: string }
  | { status: "available"; outcome: OutcomeRecordData };

/**
 * Measure a decision's outcome, or return null when it cannot be measured
 * (no baseline period, or the outcome window is not yet covered by data).
 */
async function measureDecisionOutcome(
  ctx: QueryCtx,
  decision: Doc<"decisions">,
): Promise<OutcomeRecordData | null> {
  const window = resolveOutcomeWindow(
    decision.period.periodEnd,
    decision.scenario.timeHorizon,
  );
  if (window === null) return null;

  const latest = await latestOrderMonth(ctx);
  const covered =
    latest !== null && latest.periodStart >= addMonths(window.end, -1);
  if (!covered) return null;

  const coreArgs: {
    periodStart?: number;
    periodEnd?: number;
    region?: Region;
    channel?: Channel;
    category?: Category;
    segment?: CustomerSegment;
  } = { periodStart: window.start, periodEnd: window.end };
  if (decision.scope.region !== null) coreArgs.region = decision.scope.region;
  if (decision.scope.channel !== null) coreArgs.channel = decision.scope.channel;
  if (decision.scope.category !== null) coreArgs.category = decision.scope.category;
  if (decision.scope.segment !== null) coreArgs.segment = decision.scope.segment;

  const report = await ctx.runQuery(api.analytics.coreMetrics.getCoreMetrics, coreArgs);
  const actualMetrics = report.metrics;
  const outcomeTotals = outcomeTotalsFromCoreMetrics(actualMetrics);
  const predictionError = computePredictionError(
    decision.expectedMetrics.totals,
    outcomeTotals,
  );

  return {
    decisionId: decision._id,
    outcomeWindow: window,
    actualInformationClass: "observed",
    actualMetrics,
    outcomeTotals,
    errorInformationClass: "inferred",
    predictionError,
    origin: "",
  };
}

/**
 * Measure a decision's outcome (read-only).
 *
 * Returns the actual observed outcome and the deterministic prediction error
 * when the outcome window is covered by data; otherwise returns status
 * "pending" with a reason. Never fabricates observed values.
 */
export const measureOutcome = query({
  args: {
    decisionId: v.id("decisions"),
  },
  handler: async (ctx, args): Promise<OutcomeMeasureResult> => {
    const decision = await ctx.db.get("decisions", args.decisionId);
    if (decision === null) {
      throw new Error(`measureOutcome: decision ${args.decisionId} does not exist.`);
    }
    const outcome = await measureDecisionOutcome(ctx, decision);
    if (outcome === null) {
      const window = resolveOutcomeWindow(
        decision.period.periodEnd,
        decision.scenario.timeHorizon,
      );
      return {
        status: "pending",
        reason:
          window === null
            ? "the decision has no baseline period."
            : "the outcome window is not yet covered by data.",
      };
    }
    return { status: "available", outcome };
  },
});

/**
 * Record a decision's outcome (the only writer for outcome and learning
 * records). Persists the observed outcome, the inferred prediction error, and
 * the inferred learning record in one transaction. Rejects pending outcomes
 * and duplicates.
 */
export const recordOutcome = mutation({
  args: {
    decisionId: v.id("decisions"),
    origin: v.string(),
    lessons: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const decision = await ctx.db.get("decisions", args.decisionId);
    if (decision === null) {
      throw new Error(`recordOutcome: decision ${args.decisionId} does not exist.`);
    }

    const existing = await ctx.db
      .query("outcomes")
      .withIndex("by_decisionId", (q) => q.eq("decisionId", args.decisionId))
      .first();
    if (existing !== null) {
      throw new Error(
        `recordOutcome: outcome already recorded for decision ${args.decisionId}.`,
      );
    }

    const data = await measureDecisionOutcome(ctx, decision);
    if (data === null) {
      const window = resolveOutcomeWindow(
        decision.period.periodEnd,
        decision.scenario.timeHorizon,
      );
      throw new Error(
        `recordOutcome: outcome not available (${
          window === null ? "no baseline period" : "outcome window not yet covered by data"
        }).`,
      );
    }

    const outcomeInsert = {
      ...data,
      decisionId: data.decisionId as Id<"decisions">,
      origin: args.origin,
    };
    const outcomeId = await ctx.db.insert("outcomes", outcomeInsert);

    const bias = computeBias(data.predictionError.errors);
    const learningInsert = {
      outcomeId,
      decisionId: args.decisionId,
      informationClass: "inferred" as const,
      bias,
      lessons: args.lessons ?? [],
    };
    const learningId = await ctx.db.insert("learning", learningInsert);

    const outcome = await ctx.db.get("outcomes", outcomeId);
    const learning = await ctx.db.get("learning", learningId);
    if (outcome === null || learning === null) {
      throw new Error("recordOutcome: failed to read back the records.");
    }
    return { outcome, learning };
  },
});

/** Get a decision's stored outcome and learning record, or null. */
export const getOutcome = query({
  args: {
    decisionId: v.id("decisions"),
  },
  handler: async (ctx, args) => {
    const outcome = await ctx.db
      .query("outcomes")
      .withIndex("by_decisionId", (q) => q.eq("decisionId", args.decisionId))
      .first();
    if (outcome === null) return null;
    const learning = await ctx.db
      .query("learning")
      .withIndex("by_outcomeId", (q) => q.eq("outcomeId", outcome._id))
      .first();
    return { outcome, learning: learning ?? null };
  },
});

/** List the outcome history, newest first. */
export const listOutcomes = query({
  args: {
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, args) => {
    return ctx.db.query("outcomes").order("desc").paginate(args.paginationOpts);
  },
});

/**
 * Aggregate calibration across all learning records (read-only).
 *
 * The summary is computed on demand from the learning table, so there is no
 * derived state to drift. Deterministic and inferred.
 */
export const calibrationSummary = query({
  args: {},
  handler: async (ctx) => {
    const rows: Doc<"learning">[] = [];
    for await (const row of ctx.db.query("learning")) {
      rows.push(row);
    }
    const records: LearningRecord[] = rows.map((row) => ({
      outcomeId: row.outcomeId,
      decisionId: row.decisionId,
      informationClass: row.informationClass,
      bias: row.bias as unknown as BiasEstimate[],
      lessons: row.lessons,
      createdAt: row._creationTime,
    }));
    return aggregateCalibration(records);
  },
});

/** Re-export stored document types for typed clients. */
export type OutcomeDoc = Doc<"outcomes">;
export type LearningDoc = Doc<"learning">;