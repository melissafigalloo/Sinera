/**
 * Deterministic decision model for SINERA.
 *
 * A decision is an auditable record of a business decision made with
 * reference to a scenario. The scenario specification is embedded in full
 * (self-contained and reproducible) and the expected metrics are never
 * supplied by the caller: they are recomputed deterministically by the Convex
 * layer from the stored scenario, so the LLM can never fabricate a simulated
 * value. Pure and deterministic.
 *
 * Information classes are preserved structurally: the observed baseline is
 * "observed", assumptions are "assumed", expected outcomes are "simulated",
 * the risk score is "inferred", and the decision action itself is
 * "recommended".
 */

import type {
  Category,
  Channel,
  CustomerSegment,
  Region,
} from "./business.js";
import type { CoreMetrics } from "./metrics.js";
import type {
  Assumption,
  Scenario,
  ScenarioRisk,
} from "./scenarios.js";
import { validateScenario } from "./scenarioValidation.js";
import type { FeasibilityReport } from "./scenarioFeasibility.js";
import type { RiskScore } from "./scenarioComparison.js";
import type { SimulationResult, SimulationTotals } from "./simulation/index.js";

/** How confident the decision-maker is in a decision. */
export type Confidence = "low" | "medium" | "high";

/** The dimension scope the decision's baseline was resolved over. */
export interface DecisionScope {
  region: Region | null;
  channel: Channel | null;
  category: Category | null;
  segment: CustomerSegment | null;
}

/** The baseline period the decision's expected metrics were projected from. */
export interface DecisionPeriod {
  label: string;
  periodStart: number | null;
  periodEnd: number | null;
}

/** Input required to record a decision (no metric values accepted). */
export interface DecisionInput {
  /** The decided action (recommended). */
  decision: string;
  /** Reasoning behind the decision (inferred). */
  rationale: string;
  /** Confidence of the decision-maker (inferred judgment). */
  confidence: Confidence;
  /** Provenance: who or what recorded the decision. */
  origin: string;
  /** The scenario the decision is made with reference to. */
  scenario: Scenario;
  /** Assumptions stated by the decision-maker (merged with scenario assumptions). */
  assumptions: Assumption[];
  /** Risks considered at decision time (inferred). */
  risks: ScenarioRisk[];
  /** Audit link: id of the decision this one amends, when applicable. */
  amendsDecisionId?: string;
}

/** Expected metrics snapshotted into a decision (computed server-side). */
export interface DecisionExpectedMetrics {
  /** Baseline period label, e.g. "2026-10" (observed). */
  baselinePeriodLabel: string;
  /** Information class of the baseline metrics; always "observed". */
  baselineInformationClass: "observed";
  /** The observed baseline metrics (observed). */
  baseline: CoreMetrics;
  /** Information class of the horizon totals; always "simulated". */
  totalsInformationClass: "simulated";
  /** Simulated horizon totals (simulated). */
  totals: SimulationTotals;
  /** The inferred risk score (inferred), or null when not computed. */
  riskScore: RiskScore | null;
  /** Constraint feasibility report (violations surfaced; not-assessed = assumed). */
  feasibility: FeasibilityReport;
}

/** The stored, immutable decision record. */
export interface DecisionRecordData {
  origin: string;
  decision: string;
  rationale: string;
  confidence: Confidence;
  scope: DecisionScope;
  period: DecisionPeriod;
  /** Deterministic link key for the embedded scenario. */
  scenarioFingerprint: string;
  scenario: Scenario;
  assumptions: Assumption[];
  risks: ScenarioRisk[];
  expectedMetrics: DecisionExpectedMetrics;
  amendsDecisionId?: string;
}

/** A decision record with its Convex identity and creation time. */
export interface DecisionRecord extends DecisionRecordData {
  decisionId: string;
  createdAt: number;
}

/** Result of validating a decision input. */
export interface DecisionValidation {
  isValid: boolean;
  errors: string[];
}

const CONFIDENCE_VALUES: readonly Confidence[] = ["low", "medium", "high"];

const INFORMATION_CLASSES = [
  "observed",
  "inferred",
  "assumed",
  "simulated",
  "recommended",
] as const;

const SEVERITIES = ["low", "medium", "high"] as const;

const METRIC_KEYS = [
  "revenue",
  "orders",
  "unitsSold",
  "averageOrderValue",
  "grossMargin",
  "grossMarginPercent",
  "customerCount",
  "churnRate",
  "inventoryAvailability",
  "stockoutRate",
] as const;

/** Sort object keys recursively to produce a canonical JSON string. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, val]) => `${JSON.stringify(key)}:${canonical(val)}`);
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}

/** FNV-1a 32-bit hash, returned as a zero-padded hex string. */
function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Deterministic fingerprint of a scenario specification.
 *
 * The fingerprint is computed over the scenario spec with any resolved
 * baseline metrics excluded, so the same specification always yields the same
 * key regardless of when the observed baseline was resolved.
 */
export function scenarioFingerprint(scenario: Scenario): string {
  const { baseline, ...spec } = scenario;
  const stable = {
    ...spec,
    baseline: { description: baseline.description },
  };
  return `scn-${fnv1aHex(canonical(stable))}`;
}

/**
 * Validate a decision input deterministically.
 *
 * Structural rules: decision, rationale, and origin present; confidence a
 * valid level; assumptions and risks well-formed; the embedded scenario valid
 * (reuses validateScenario). Metric values are never part of the input.
 */
export function validateDecision(input: DecisionInput): DecisionValidation {
  const errors: string[] = [];

  if (input.decision.trim() === "") {
    errors.push("decision must be set.");
  }
  if (input.rationale.trim() === "") {
    errors.push("rationale must be set.");
  }
  if (input.origin.trim() === "") {
    errors.push("origin must be set.");
  }
  if (!CONFIDENCE_VALUES.includes(input.confidence)) {
    errors.push(`confidence "${input.confidence}" is invalid.`);
  }

  input.assumptions.forEach((assumption, index) => {
    const label = `assumptions[${index}]`;
    if (assumption.id.trim() === "" || assumption.statement.trim() === "") {
      errors.push(`${label}.id and statement must be set.`);
    }
    if (
      !INFORMATION_CLASSES.includes(
        assumption.informationClass as (typeof INFORMATION_CLASSES)[number],
      )
    ) {
      errors.push(`${label}.informationClass is invalid.`);
    }
  });

  input.risks.forEach((risk, index) => {
    const label = `risks[${index}]`;
    if (!(METRIC_KEYS as readonly string[]).includes(risk.metricKey)) {
      errors.push(`${label}.metricKey "${risk.metricKey}" is not a core metric.`);
    }
    if (!SEVERITIES.includes(risk.likelihood)) {
      errors.push(`${label}.likelihood "${risk.likelihood}" is invalid.`);
    }
    if (!SEVERITIES.includes(risk.impact)) {
      errors.push(`${label}.impact "${risk.impact}" is invalid.`);
    }
    if (!SEVERITIES.includes(risk.sensitivity)) {
      errors.push(`${label}.sensitivity "${risk.sensitivity}" is invalid.`);
    }
  });

  const scenarioValidation = validateScenario(input.scenario);
  if (!scenarioValidation.isValid) {
    errors.push(
      `scenario: ${scenarioValidation.errors.join("; ")}`,
    );
  }

  if (
    input.amendsDecisionId !== undefined &&
    input.amendsDecisionId.trim() === ""
  ) {
    errors.push("amendsDecisionId must not be empty.");
  }

  return { isValid: errors.length === 0, errors };
}

/** Baseline context resolved by the analytics layer before projection. */
export interface DecisionBaselineContext {
  periodLabel: string;
  periodStart: number | null;
  periodEnd: number | null;
  metrics: CoreMetrics;
  scope: DecisionScope;
}

/**
 * Build the stored decision record data from validated input and the
 * deterministically computed projection. Pure, so it can be unit-tested.
 */
export function buildDecisionRecord(
  input: DecisionInput,
  baseline: DecisionBaselineContext,
  simulation: SimulationResult,
  feasibility: FeasibilityReport,
  risk: RiskScore | null,
): DecisionRecordData {
  const expectedMetrics: DecisionExpectedMetrics = {
    baselinePeriodLabel: baseline.periodLabel,
    baselineInformationClass: "observed",
    baseline: baseline.metrics,
    totalsInformationClass: "simulated",
    totals: simulation.totals,
    riskScore: risk,
    feasibility,
  };

  const data: DecisionRecordData = {
    origin: input.origin,
    decision: input.decision,
    rationale: input.rationale,
    confidence: input.confidence,
    scope: baseline.scope,
    period: {
      label: baseline.periodLabel,
      periodStart: baseline.periodStart,
      periodEnd: baseline.periodEnd,
    },
    scenarioFingerprint: scenarioFingerprint(input.scenario),
    scenario: input.scenario,
    assumptions: input.assumptions,
    risks: input.risks,
    expectedMetrics,
  };
  if (input.amendsDecisionId !== undefined) {
    data.amendsDecisionId = input.amendsDecisionId;
  }
  return data;
}