/**
 * Analytical classification and core business metrics for SINERA.
 *
 * Every quantitative claim produced by SINERA carries an information class
 * that states how much certainty it has. Metrics are wrapped in MetricValue
 * so a value always ships with its unit, information class, and period.
 */

/**
 * Classification of analytical information by certainty.
 *
 * - observed: directly measured from source data.
 * - inferred: derived by calculation or logic from observed data.
 * - assumed: taken as true without direct evidence.
 * - simulated: produced by a model, scenario, or what-if run.
 * - recommended: an action or target proposed based on analysis.
 */
export type InformationClass =
  | "observed"
  | "inferred"
  | "assumed"
  | "simulated"
  | "recommended";

/** Unit a metric value is expressed in. */
export type MetricUnit =
  | "currency"
  | "count"
  | "units"
  | "ratio"
  | "percentage"
  | "rate";

/** Canonical keys for SINERA's core business metrics. */
export type MetricKey =
  | "revenue"
  | "orders"
  | "unitsSold"
  | "averageOrderValue"
  | "grossMargin"
  | "grossMarginPercent"
  | "customerCount"
  | "churnRate"
  | "inventoryAvailability"
  | "stockoutRate";

/**
 * A metric value with its unit, information class, and reporting period.
 */
export interface MetricValue<T extends number = number> {
  value: T;
  unit: MetricUnit;
  informationClass: InformationClass;
  /** Reporting period, e.g. "2026-08" or "2026-Q3". */
  period: string;
  /** Optional human-readable source for traceability. */
  source?: string;
}

/** The complete set of SINERA core business metrics. */
export interface CoreMetrics {
  revenue: MetricValue;
  orders: MetricValue;
  unitsSold: MetricValue;
  averageOrderValue: MetricValue;
  grossMargin: MetricValue;
  grossMarginPercent: MetricValue;
  customerCount: MetricValue;
  churnRate: MetricValue;
  inventoryAvailability: MetricValue;
  stockoutRate: MetricValue;
}

/**
 * Canonical definition of a business metric.
 *
 * Mirrors the SINERA business-metrics governance skill: a metric has a single
 * authoritative definition, formula, basis, and interpretation so analyses
 * remain consistent and comparable.
 */
export interface MetricDefinition {
  key: MetricKey;
  /** Plain-language description of the metric. */
  definition: string;
  /** Exact formula and aggregation steps. */
  formula: string;
  /** Data basis, recognition rules, and exclusions. */
  basis: string;
  /** What higher or lower values mean, and limits of interpretation. */
  interpretation: string;
  /** Other metrics this one derives from or feeds into. */
  dependencies: MetricKey[];
}