/**
 * Deterministic signal detection for SINERA.
 *
 * The Signal Agent identifies what is changing in the observed business state.
 * This module is the pure, framework-agnostic detector: it takes a series of
 * observed CoreMetrics snapshots (oldest → newest, e.g. produced by the
 * get_business_state capability) and emits structured change signals with
 * explicit information classes. No randomness, no wall clock, no fabrication.
 *
 * Information classes: signals are always "inferred" (derived by calculation
 * from observed data); the underlying metric value's own class is carried on
 * each signal so consumers know the input was observed while the change is
 * inferred. Detection thresholds are "assumed" policy and surfaced on every
 * result.
 */

import type {
  CoreMetrics,
  InformationClass,
  MetricKey,
  MetricUnit,
} from "./metrics.js";
import type { Severity } from "./scenarios.js";

/** Direction of a detected change. */
export type SignalDirection = "up" | "down" | "flat";

/** How a signal was computed. */
export type SignalBasis = "period-over-period" | "vs-window-baseline";

/** The ten canonical core metrics, in a stable order. */
export const METRIC_KEYS: readonly MetricKey[] = [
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
];

/** Short display labels for each metric. */
export const METRIC_LABELS: Record<MetricKey, string> = {
  revenue: "revenue",
  orders: "orders",
  unitsSold: "units sold",
  averageOrderValue: "average order value",
  grossMargin: "gross margin",
  grossMarginPercent: "gross margin %",
  customerCount: "customer count",
  churnRate: "churn rate",
  inventoryAvailability: "inventory availability",
  stockoutRate: "stockout rate",
};

/** Thresholds that govern when a change is reported and how severe it is. */
export interface DetectionPolicy {
  /** Number of prior periods used to compute the window baseline. */
  lookbackPeriods: number;
  /** Relative percent-change floor for a medium signal (non-percentage metrics). */
  mediumPercentChange: number;
  /** Relative percent-change floor for a high signal (non-percentage metrics). */
  highPercentChange: number;
  /** Absolute percentage-point floor for a medium signal (percentage metrics). */
  mediumPointsChange: number;
  /** Absolute percentage-point floor for a high signal (percentage metrics). */
  highPointsChange: number;
  /** Minimum absolute change (in metric units) below which nothing is emitted. */
  minAbsoluteChange: number;
}

/** Default detection policy. Assumed parameters, surfaced on every result. */
export const DEFAULT_DETECTION_POLICY: DetectionPolicy = {
  lookbackPeriods: 6,
  mediumPercentChange: 10,
  highPercentChange: 25,
  mediumPointsChange: 5,
  highPointsChange: 15,
  minAbsoluteChange: 1,
};

/** A single detected change in one metric. */
export interface Signal {
  /** Stable, deterministic identifier. */
  id: string;
  metricKey: MetricKey;
  metricLabel: string;
  unit: MetricUnit;
  /** Period the change is observed in (the newer period). */
  period: string;
  /** Prior period for period-over-period signals; null for window-baseline signals. */
  previousPeriod: string | null;
  baseValue: number;
  currentValue: number;
  absoluteChange: number;
  /** Relative percent change; null when the base is 0 (never fabricated). */
  percentChange: number | null;
  direction: SignalDirection;
  severity: Severity;
  /** Computed by calculation from observed data. */
  informationClass: "inferred";
  basis: SignalBasis;
  /** Human-readable trace of how the signal was computed. */
  source: string;
  /** Information class of the underlying metric value (observed/inferred). */
  underlyingInformationClass: InformationClass;
}

/** Result of running the detector over a snapshot series. */
export interface SignalReport {
  signals: Signal[];
  summary: string;
}

interface Change {
  absoluteChange: number;
  percentChange: number | null;
  significant: boolean;
  severity: Severity;
  direction: SignalDirection;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    const v = sorted[mid];
    return v === undefined ? null : v;
  }
  const lo = sorted[mid - 1];
  const hi = sorted[mid];
  return lo !== undefined && hi !== undefined ? (lo + hi) / 2 : null;
}

function evaluateChange(
  unit: MetricUnit,
  base: number,
  current: number,
  policy: DetectionPolicy,
): Change {
  const absoluteChange = current - base;
  const percentChange = base !== 0 ? (absoluteChange / base) * 100 : null;
  const direction: SignalDirection =
    current > base ? "up" : current < base ? "down" : "flat";

  if (base === 0) {
    // Emergence from zero: percent is undefined; absolute change drives it.
    return {
      absoluteChange,
      percentChange: null,
      significant:
        current !== 0 && Math.abs(absoluteChange) >= policy.minAbsoluteChange,
      severity: "medium",
      direction,
    };
  }

  if (unit === "percentage") {
    const points = absoluteChange;
    return {
      absoluteChange,
      percentChange,
      significant:
        Math.abs(points) >= policy.mediumPointsChange &&
        Math.abs(points) >= policy.minAbsoluteChange,
      severity:
        Math.abs(points) >= policy.highPointsChange
          ? "high"
          : Math.abs(points) >= policy.mediumPointsChange
            ? "medium"
            : "low",
      direction,
    };
  }

  const magnitude = percentChange !== null ? Math.abs(percentChange) : 0;
  return {
    absoluteChange,
    percentChange,
    significant:
      magnitude >= policy.mediumPercentChange &&
      Math.abs(absoluteChange) >= policy.minAbsoluteChange,
    severity:
      magnitude >= policy.highPercentChange
        ? "high"
        : magnitude >= policy.mediumPercentChange
          ? "medium"
          : "low",
    direction,
  };
}

function makeSignal(
  metricKey: MetricKey,
  unit: MetricUnit,
  period: string,
  previousPeriod: string | null,
  baseValue: number,
  currentValue: number,
  change: Change,
  basis: SignalBasis,
  underlyingInformationClass: InformationClass,
): Signal {
  return {
    id: `${metricKey}:${change.direction}:${period}:${basis}`,
    metricKey,
    metricLabel: METRIC_LABELS[metricKey],
    unit,
    period,
    previousPeriod,
    baseValue,
    currentValue,
    absoluteChange: change.absoluteChange,
    percentChange: change.percentChange,
    direction: change.direction,
    severity: change.severity,
    informationClass: "inferred",
    basis,
    source:
      `${metricKey} ${basis}: ${baseValue} → ${currentValue} ` +
      `(${change.percentChange !== null ? `${change.percentChange.toFixed(1)}%` : "undefined %"})`,
    underlyingInformationClass,
  };
}

function severityRank(signal: Signal): number {
  return signal.severity === "high" ? 3 : signal.severity === "medium" ? 2 : 1;
}

function magnitudeOf(signal: Signal): number {
  return signal.percentChange !== null
    ? Math.abs(signal.percentChange)
    : Math.abs(signal.absoluteChange);
}

function buildSummary(
  series: readonly CoreMetrics[],
  signals: readonly Signal[],
): string {
  const latest = series.at(-1);
  if (latest === undefined) return "Insufficient data.";
  const latestPeriod = latest.revenue.period;
  if (signals.length === 0) {
    return `No significant changes detected across ${series.length} periods (through ${latestPeriod}).`;
  }
  const top = [...signals]
    .sort(
      (a, b) =>
        severityRank(b) - severityRank(a) ||
        magnitudeOf(b) - magnitudeOf(a) ||
        (a.id < b.id ? -1 : 1),
    )
    .slice(0, 8);
  const lines = top.map(
    (s) =>
      `- ${s.period}: ${s.metricLabel} ${s.direction} ` +
      `${
        s.percentChange !== null
          ? `${Math.abs(s.percentChange).toFixed(0)}%`
          : `${Math.abs(s.absoluteChange).toFixed(0)} ${s.unit}`
      } ` +
      `(${s.severity}, ${s.basis})`,
  );
  return (
    `Detected ${signals.length} signal(s) across ${series.length} periods ` +
    `(through ${latestPeriod}). Top ${top.length} by severity:\n` +
    lines.join("\n")
  );
}

/**
 * Detect what is changing across a chronological series of observed snapshots.
 *
 * `series` is ordered oldest → newest. For each adjacent pair, period-over-
 * period changes are evaluated; each period is also compared against the
 * median of up to `policy.lookbackPeriods` prior periods (window baseline).
 * Percentage-unit metrics use absolute percentage-point thresholds; all other
 * metrics use relative percent thresholds. Signals below the thresholds, and
 * zero-base percentages, are never fabricated.
 */
export function detectSignals(
  series: readonly CoreMetrics[],
  policy?: Partial<DetectionPolicy>,
): SignalReport {
  const p: DetectionPolicy = { ...DEFAULT_DETECTION_POLICY, ...policy };
  if (series.length < 2) {
    return {
      signals: [],
      summary:
        "Insufficient data: at least two periods are required to detect signals.",
    };
  }

  const signals: Signal[] = [];
  for (let t = 1; t < series.length; t++) {
    const current = series[t];
    const previous = series[t - 1];
    if (current === undefined || previous === undefined) continue;
    const period = current.revenue.period;
    const previousPeriod = previous.revenue.period;

    for (const key of METRIC_KEYS) {
      const unit = current[key].unit;
      const curValue = current[key].value;
      const underlyingClass = current[key].informationClass;

      const pop = evaluateChange(unit, previous[key].value, curValue, p);
      if (pop.significant) {
        signals.push(
          makeSignal(
            key,
            unit,
            period,
            previousPeriod,
            previous[key].value,
            curValue,
            pop,
            "period-over-period",
            underlyingClass,
          ),
        );
      }

      const windowValues = series
        .slice(Math.max(0, t - p.lookbackPeriods), t)
        .map((s) => s[key].value);
      const baseline = median(windowValues);
      if (baseline !== null) {
        const wb = evaluateChange(unit, baseline, curValue, p);
        if (wb.significant) {
          signals.push(
            makeSignal(
              key,
              unit,
              period,
              null,
              baseline,
              curValue,
              wb,
              "vs-window-baseline",
              underlyingClass,
            ),
          );
        }
      }
    }
  }

  return { signals, summary: buildSummary(series, signals) };
}