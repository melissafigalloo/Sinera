/**
 * Deterministic outcome and learning model for SINERA.
 *
 * Closes the loop: a decision carries expected metrics (simulated); once the
 * projected horizon has elapsed in the data, the actual outcome is measured
 * from the observed analytics layer, a deterministic prediction error is
 * computed (inferred), and a per-outcome learning record plus an aggregated
 * calibration summary capture the systematic bias. Pure and deterministic.
 *
 * Information classes are preserved: expected values stay "simulated", actual
 * values are "observed", and every error, bias, and calibration estimate is
 * "inferred". Outcomes are never fabricated: when the data does not yet cover
 * the outcome window the loop reports "pending".
 */

import type { CoreMetrics, MetricKey } from "./metrics.js";
import type { TimeHorizon } from "./scenarios.js";
import { timeHorizonToMonths } from "./simulation/index.js";
import type { SimulationTotals } from "./simulation/index.js";

/** Direction of a prediction error relative to the expected value. */
export type ErrorDirection = "over" | "under" | "on-target";

/** The observed window a decision's prediction is measured over. */
export interface OutcomeWindow {
  /** Human-readable window label, e.g. "2026-05 to 2026-10". */
  label: string;
  /** Inclusive window start (epoch ms, month boundary). */
  start: number;
  /** Exclusive window end (epoch ms, month boundary). */
  end: number;
}

/** One metric's prediction error: actual (observed) vs expected (simulated). */
export interface MetricError {
  metricKey: MetricKey;
  /** The simulated expected value (simulated). */
  expectedValue: number;
  /** The observed actual value (observed). */
  actualValue: number;
  /** actualValue - expectedValue. */
  absoluteError: number;
  /** Relative error for non-percentage metrics; null for percentage metrics. */
  percentError: number | null;
  /** Absolute percentage-point error for percentage metrics; null otherwise. */
  pointsError: number | null;
  direction: ErrorDirection;
  /** Errors are always interpretations of observed vs simulated values. */
  informationClass: "inferred";
  source: string;
}

/** Assumed policy governing error tolerance and direction. */
export interface OutcomePolicy {
  /** Relative tolerance (%) for non-percentage metrics. */
  onTargetPercent: number;
  /** Absolute percentage-point tolerance for percentage metrics. */
  onTargetPoints: number;
  informationClass: "assumed";
}

/** Default outcome policy (assumed thresholds, surfaced on every result). */
export const DEFAULT_OUTCOME_POLICY: OutcomePolicy = {
  onTargetPercent: 10,
  onTargetPoints: 3,
  informationClass: "assumed",
};

/** The full deterministic prediction error for a decision's outcome. */
export interface PredictionError {
  errors: MetricError[];
  policy: OutcomePolicy;
}

/** Observed outcome totals over the window, mirroring SimulationTotals. */
export interface OutcomeTotals {
  revenue: number;
  grossMargin: number;
  unitsSold: number;
  orders: number;
  grossMarginPercent: number;
  finalCustomerCount: number;
  finalChurnRate: number;
  averageStockoutRate: number;
  averageAvailability: number;
}

/** The stored outcome record data (observed actuals + inferred errors). */
export interface OutcomeRecordData {
  decisionId: string;
  outcomeWindow: OutcomeWindow;
  actualInformationClass: "observed";
  actualMetrics: CoreMetrics;
  outcomeTotals: OutcomeTotals;
  errorInformationClass: "inferred";
  predictionError: PredictionError;
  origin: string;
}

/** An outcome record with its Convex identity. */
export interface OutcomeRecord extends OutcomeRecordData {
  outcomeId: string;
  createdAt: number;
}

/** A per-metric bias estimate (inferred). */
export interface BiasEstimate {
  metricKey: MetricKey;
  /** Mean relative error across outcomes; null for percentage metrics. */
  meanPercentError: number | null;
  /** Mean percentage-point error across outcomes; null otherwise. */
  meanPointsError: number | null;
  /** Number of outcomes aggregated. */
  count: number;
  /** Dominant error direction, or null when on-target/insufficient. */
  direction: ErrorDirection | null;
  informationClass: "inferred";
}

/** The stored per-outcome learning record (inferred). */
export interface LearningRecord {
  outcomeId: string;
  decisionId: string;
  informationClass: "inferred";
  bias: BiasEstimate[];
  /** Free-text lessons (inferred/recommended); never used in calculations. */
  lessons: string[];
  createdAt: number;
}

/** Aggregate calibration across all learning records (inferred). */
export interface CalibrationSummary {
  totalOutcomes: number;
  byMetric: Partial<Record<MetricKey, BiasEstimate>>;
  summary: string;
  informationClass: "inferred";
}

/** Metrics expressed as percentages; their errors are measured in points. */
const PERCENTAGE_METRICS: readonly MetricKey[] = [
  "grossMarginPercent",
  "churnRate",
  "stockoutRate",
  "inventoryAvailability",
];

function isPercentage(key: MetricKey): boolean {
  return PERCENTAGE_METRICS.includes(key);
}

function monthLabel(epochMs: number): string {
  const date = new Date(epochMs);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function addMonths(epochMs: number, months: number): number {
  const date = new Date(epochMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1);
}

/**
 * Resolve the outcome window for a decision.
 *
 * The window is the simulated horizon: it starts at the month after the
 * baseline period (`periodEnd`) and spans `horizon` months. Returns null when
 * the baseline period is not known (no data at decision time).
 */
export function resolveOutcomeWindow(
  periodEnd: number | null,
  horizon: TimeHorizon,
): OutcomeWindow | null {
  if (periodEnd === null) return null;
  const months = timeHorizonToMonths(horizon);
  const start = periodEnd;
  const end = addMonths(start, months);
  const last = addMonths(end, -1);
  const label = months === 1 ? monthLabel(start) : `${monthLabel(start)} to ${monthLabel(last)}`;
  return { label, start, end };
}

/**
 * Derive observed outcome totals from the metrics layer over the outcome
 * window. Model-state fields use documented approximate mappings: customer
 * count and churn are measured as of the window end; stockout and
 * availability are measured over/snapshot within the window.
 */
export function outcomeTotalsFromCoreMetrics(core: CoreMetrics): OutcomeTotals {
  return {
    revenue: core.revenue.value,
    grossMargin: core.grossMargin.value,
    unitsSold: core.unitsSold.value,
    orders: core.orders.value,
    grossMarginPercent: core.grossMarginPercent.value,
    finalCustomerCount: core.customerCount.value,
    finalChurnRate: core.churnRate.value,
    averageStockoutRate: core.stockoutRate.value,
    averageAvailability: core.inventoryAvailability.value,
  };
}

/** Read a comparable total value for a metric key (mirrors totalsValueFor). */
function totalsValueFor(totals: SimulationTotals | OutcomeTotals, key: MetricKey): number {
  switch (key) {
    case "revenue":
      return totals.revenue;
    case "orders":
      return totals.orders;
    case "unitsSold":
      return totals.unitsSold;
    case "averageOrderValue":
      return totals.orders > 0 ? totals.revenue / totals.orders : 0;
    case "grossMargin":
      return totals.grossMargin;
    case "grossMarginPercent":
      return totals.grossMarginPercent;
    case "customerCount":
      return totals.finalCustomerCount;
    case "churnRate":
      return totals.finalChurnRate;
    case "stockoutRate":
      return totals.averageStockoutRate;
    case "inventoryAvailability":
      return totals.averageAvailability;
  }
}

function directionOf(
  expected: number,
  actual: number,
  percentage: boolean,
  policy: OutcomePolicy,
): ErrorDirection {
  const error = actual - expected;
  if (percentage) {
    if (Math.abs(error) <= policy.onTargetPoints) return "on-target";
    return error > 0 ? "over" : "under";
  }
  if (expected !== 0) {
    const relative = (error / Math.abs(expected)) * 100;
    if (Math.abs(relative) <= policy.onTargetPercent) return "on-target";
    return relative > 0 ? "over" : "under";
  }
  if (actual === expected) return "on-target";
  return actual > expected ? "over" : "under";
}

/**
 * Compute the deterministic prediction error for a decision's outcome.
 *
 * Each of the ten core metrics compares the simulated expected total against
 * the observed actual total. Percentage metrics use absolute percentage-point
 * errors; all others use relative percent errors. Results are labeled
 * inferred.
 */
export function computePredictionError(
  expected: SimulationTotals,
  actual: OutcomeTotals,
  policy?: Partial<OutcomePolicy>,
): PredictionError {
  const p: OutcomePolicy = { ...DEFAULT_OUTCOME_POLICY, ...policy };
  const metricKeys: readonly MetricKey[] = [
    "revenue",
    "orders",
    "unitsSold",
    "averageOrderValue",
    "grossMargin",
    "grossMarginPercent",
    "customerCount",
    "churnRate",
    "stockoutRate",
    "inventoryAvailability",
  ];

  const errors: MetricError[] = metricKeys.map((key) => {
    const percentage = isPercentage(key);
    const expectedValue = totalsValueFor(expected, key);
    const actualValue = totalsValueFor(actual, key);
    const absoluteError = actualValue - expectedValue;
    const percentError =
      !percentage && expectedValue !== 0
        ? (absoluteError / Math.abs(expectedValue)) * 100
        : null;
    const pointsError = percentage ? absoluteError : null;
    return {
      metricKey: key,
      expectedValue,
      actualValue,
      absoluteError,
      percentError,
      pointsError,
      direction: directionOf(expectedValue, actualValue, percentage, p),
      informationClass: "inferred",
      source: `${key}: actual (observed) vs expected (simulated)`,
    };
  });

  return { errors, policy: p };
}

/** Per-metric bias for one outcome (each count is 1 until calibrated). */
export function computeBias(errors: readonly MetricError[]): BiasEstimate[] {
  return errors.map((error) => ({
    metricKey: error.metricKey,
    meanPercentError: error.percentError,
    meanPointsError: error.pointsError,
    count: 1,
    direction: error.direction === "on-target" ? null : error.direction,
    informationClass: "inferred",
  }));
}

/**
 * Aggregate calibration across learning records.
 *
 * For each metric the mean error is computed across outcomes and a dominant
 * direction is derived from the assumed tolerance policy. Deterministic and
 * inferred.
 */
export function aggregateCalibration(
  learning: readonly LearningRecord[],
  policy?: Partial<OutcomePolicy>,
): CalibrationSummary {
  const p: OutcomePolicy = { ...DEFAULT_OUTCOME_POLICY, ...policy };
  const accumulation = new Map<
    MetricKey,
    { percentSum: number; pointsSum: number; count: number }
  >();

  for (const record of learning) {
    for (const bias of record.bias) {
      const current = accumulation.get(bias.metricKey) ?? {
        percentSum: 0,
        pointsSum: 0,
        count: 0,
      };
      if (bias.meanPercentError !== null) {
        current.percentSum += bias.meanPercentError;
      }
      if (bias.meanPointsError !== null) {
        current.pointsSum += bias.meanPointsError;
      }
      current.count += 1;
      accumulation.set(bias.metricKey, current);
    }
  }

  const byMetric: Partial<Record<MetricKey, BiasEstimate>> = {};
  for (const [key, acc] of accumulation) {
    const percentage = isPercentage(key);
    const meanPercentError = percentage ? null : acc.percentSum / acc.count;
    const meanPointsError = percentage ? acc.pointsSum / acc.count : null;
    const mean =
      percentage && meanPointsError !== null
        ? Math.abs(meanPointsError) <= p.onTargetPoints
          ? "on-target"
          : meanPointsError > 0
            ? "over"
            : "under"
        : meanPercentError !== null
          ? Math.abs(meanPercentError) <= p.onTargetPercent
            ? "on-target"
            : meanPercentError > 0
              ? "over"
              : "under"
          : "on-target";
    byMetric[key] = {
      metricKey: key,
      meanPercentError,
      meanPointsError,
      count: acc.count,
      direction: mean === "on-target" ? null : mean,
      informationClass: "inferred",
    };
  }

  const biased = Object.values(byMetric).filter((b) => b?.direction !== null);
  const summary =
    learning.length === 0
      ? "No outcomes recorded yet; no calibration available."
      : `Calibration across ${learning.length} outcome(s): ${
          biased.length === 0
            ? "no material bias detected."
            : `material bias in ${biased
                .map((b) => `${b?.metricKey} (${b?.direction})`)
                .join(", ")}.`
        }`;

  return {
    totalOutcomes: learning.length,
    byMetric,
    summary,
    informationClass: "inferred",
  };
}