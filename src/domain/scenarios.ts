/**
 * Scenario model for SINERA's AI Business Scenario Intelligence use case.
 *
 * A scenario is a what-if analysis: a baseline state, one or more
 * interventions, targets, a time horizon, explicit assumptions and
 * constraints, and the success and risk metrics used to evaluate it.
 */

import type { CoreMetrics, InformationClass, MetricKey, MetricUnit } from "./metrics.js";

/** Unit for a time horizon length. */
export type TimeUnit = "days" | "weeks" | "months" | "quarters" | "years";

/** Length of time a scenario runs, e.g. 6 months or 2 years. */
export interface TimeHorizon {
  value: number;
  unit: TimeUnit;
}

/** A stated assumption behind a scenario, tagged with its certainty. */
export interface Assumption {
  id: string;
  statement: string;
  informationClass: InformationClass;
  /** Optional driver or parameter the assumption refers to. */
  parameter?: string;
  /** Optional numeric or textual value of the assumption. */
  value?: string | number;
}

/** A constraint that bounds what a scenario may assume or propose. */
export interface Constraint {
  kind: "capacity" | "budget" | "time" | "policy" | "supply" | "other";
  description: string;
  /** Optional numeric bound associated with the constraint. */
  bound?: number;
  /**
   * Optional metric the bound applies to (e.g. "orders" for capacity,
   * "stockoutRate" or "inventoryAvailability" for supply). When absent, a
   * deterministic default per kind is used.
   */
  metricKey?: MetricKey;
  /**
   * Optional free-form parameter used by the evaluator (e.g. "orders" for
   * capacity, "months" for time). Surfaced in feasibility reports.
   */
  parameter?: string;
}

/** The state a scenario starts from. */
export interface ScenarioBaseline {
  description: string;
  /**
   * Observed baseline metrics. Optional at specification time: when absent,
   * the analytics layer resolves them deterministically from source data so
   * the LLM never supplies observed values.
   */
  metrics?: CoreMetrics;
}

/** The action or change a scenario evaluates. */
export interface ScenarioIntervention {
  name: string;
  description: string;
  /** Deterministic driver parameters; null values express "uncapped". */
  parameters: Record<string, string | number | boolean | null>;
  informationClass: InformationClass;
}

/** A target a scenario is evaluated against. */
export interface ScenarioTarget {
  metricKey: MetricKey;
  value: number;
  unit: MetricUnit;
  /** Reporting period the target applies to, e.g. "2026-Q4". */
  period: string;
  informationClass: InformationClass;
}

/** Coarse severity used for likelihood, impact, and sensitivity. */
export type Severity = "low" | "medium" | "high";

/** A risk associated with a scenario. */
export interface ScenarioRisk {
  id: string;
  description: string;
  metricKey: MetricKey;
  likelihood: Severity;
  impact: Severity;
  sensitivity: Severity;
}

/** A complete SINERA business scenario. */
export interface Scenario {
  name: string;
  baseline: ScenarioBaseline;
  interventions: ScenarioIntervention[];
  targets: ScenarioTarget[];
  timeHorizon: TimeHorizon;
  assumptions: Assumption[];
  constraints: Constraint[];
  successMetrics: MetricKey[];
  riskMetrics: MetricKey[];
  risks: ScenarioRisk[];
  /** Conditions under which this scenario holds, and what would invalidate it. */
  validity: string;
}