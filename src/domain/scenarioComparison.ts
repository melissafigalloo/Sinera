/**
 * Deterministic scenario comparison and risk scoring for SINERA.
 *
 * Compares each simulated scenario against a base case (the observed-baseline
 * projection) and computes an explicit, inferred risk score per scenario.
 *
 * Risk score definition (assumed policy): 40% sensitivity spread + 30%
 * constraint violations + 30% simulated operational risk (stockout/churn).
 * The score is always labeled informationClass "inferred" — it is an
 * interpretation, never observed data. Pure and deterministic.
 */

import type { CoreMetrics, MetricKey } from "./metrics.js";
import type { Assumption } from "./scenarios.js";
import type { FeasibilityReport } from "./scenarioFeasibility.js";
import type {
  SensitivityDriver,
  SensitivityReport,
  SensitivityResult,
  SimulationResult,
  SimulationTotals,
} from "./simulation/index.js";

/** How much sensitivity output a caller wants. */
export type SensitivityMode = "off" | "top" | "full";

/** Bounded sensitivity summary returned to callers. */
export interface SensitivitySummary {
  mode: SensitivityMode;
  baseline: { revenue: number; grossMargin: number; stockoutRate: number };
  /** Drivers ranked by |high - low| on revenue, most impactful first. */
  dominantByRevenue: SensitivityDriver[];
  /** Drivers ranked by |high - low| on gross margin, most impactful first. */
  dominantByMargin: SensitivityDriver[];
  /** Top-N driver outcomes for "top", all for "full". */
  top: SensitivityResult[];
}

/** Assumed policy for the inferred risk score. */
export interface RiskPolicy {
  /** Stockout % at which operational risk is considered 100%. */
  stockoutScale: number;
  /** Churn % at which operational risk is considered 100%. */
  churnScale: number;
  /** Weight of sensitivity spread in the score (must sum with the rest to 1). */
  sensitivityWeight: number;
  /** Weight of constraint violations in the score. */
  constraintWeight: number;
  /** Weight of simulated operational risk in the score. */
  operationalWeight: number;
  informationClass: "assumed";
}

/** Default risk policy (per approved definition). */
export const DEFAULT_RISK_POLICY: RiskPolicy = {
  stockoutScale: 25,
  churnScale: 25,
  sensitivityWeight: 0.4,
  constraintWeight: 0.3,
  operationalWeight: 0.3,
  informationClass: "assumed",
};

/** The inferred risk score for one scenario. */
export interface RiskScore {
  /** 0–100 integer; higher is riskier. */
  score: number;
  sensitivityRisk: number;
  constraintRisk: number;
  operationalRisk: number;
  /** Risk is always an interpretation, never observed data. */
  informationClass: "inferred";
  source: string;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Default number of dominant drivers returned for top-N sensitivity. */
export const DEFAULT_SENSITIVITY_TOP_N = 3;

/**
 * Summarize a sensitivity report for a caller-chosen mode.
 *
 * "top" returns only the top-N driver outcomes (bounded output); "full"
 * returns all results. The computation itself is identical.
 */
export function summarizeSensitivity(
  report: SensitivityReport,
  mode: SensitivityMode,
  topN: number = DEFAULT_SENSITIVITY_TOP_N,
): SensitivitySummary {
  const ranked = [...report.results].sort(
    (a, b) => b.revenueSpread - a.revenueSpread,
  );
  const top = mode === "full" ? report.results : ranked.slice(0, topN);
  return {
    mode,
    baseline: report.baseline,
    dominantByRevenue: report.dominantByRevenue,
    dominantByMargin: report.dominantByMargin,
    top,
  };
}

/**
 * Compute the inferred risk score for a scenario.
 *
 * sensitivityRisk = |dominant revenue spread| / |base revenue|; constraintRisk
 * = share of automatically-evaluable constraints that are violated; and
 * operationalRisk = mean of normalized simulated stockout and churn. The
 * weighted score is rounded to an integer and labeled inferred.
 */
export function computeRiskScore(
  result: SimulationResult,
  feasibility: FeasibilityReport,
  sensitivity: SensitivityReport | null,
  policy: RiskPolicy = DEFAULT_RISK_POLICY,
): RiskScore {
  const baseRevenue = sensitivity?.baseline.revenue ?? 0;
  const maxSpread =
    sensitivity && sensitivity.results.length > 0
      ? Math.max(...sensitivity.results.map((r) => r.revenueSpread), 0)
      : 0;
  const sensitivityRisk =
    baseRevenue !== 0 ? clamp01(maxSpread / Math.abs(baseRevenue)) * 100 : 0;

  const evaluated = feasibility.violations.filter(
    (v) => v.status === "ok" || v.status === "violated",
  ).length;
  const violated = feasibility.violations.filter(
    (v) => v.status === "violated",
  ).length;
  const constraintRisk = evaluated > 0 ? (violated / evaluated) * 100 : 0;

  const operationalRisk =
    clamp01(
      (result.totals.averageStockoutRate / policy.stockoutScale +
        result.totals.finalChurnRate / policy.churnScale) /
        2,
    ) * 100;

  const score = Math.round(
    clamp01(
      policy.sensitivityWeight * (sensitivityRisk / 100) +
        policy.constraintWeight * (constraintRisk / 100) +
        policy.operationalWeight * (operationalRisk / 100),
    ) * 100,
  );

  return {
    score,
    sensitivityRisk,
    constraintRisk,
    operationalRisk,
    informationClass: "inferred",
    source:
      "40% sensitivity spread + 30% constraint violations + 30% simulated operational risk (stockout/churn)",
  };
}

/** A fully simulated scenario, ready for comparison. */
export interface ScenarioResult {
  scenarioId: string;
  name: string;
  simulation: SimulationResult;
  feasibility: FeasibilityReport;
  risk: RiskScore | null;
  sensitivity: SensitivitySummary | null;
}

/** Impact of one scenario relative to the base case. */
export interface ScenarioImpact {
  scenarioId: string;
  name: string;
  /** Horizon revenue delta vs base case. */
  revenueImpact: number;
  revenueImpactPercent: number | null;
  /** Horizon gross margin delta vs base case. */
  marginImpact: number;
  marginImpactPercent: number | null;
  /** Aggregate gross margin % delta vs base case. */
  grossMarginPercentDelta: number | null;
  riskScore: number | null;
  constraintViolations: number;
  feasible: boolean;
  operationalRisk: {
    averageStockoutRate: number;
    finalChurnRate: number;
    averageAvailability: number;
  };
  dominantDrivers: SensitivityDriver[];
  /** Value of the ordering metric for this scenario. */
  orderingValue: number;
  /** Rank by the ordering metric (1 = best). */
  rank: number;
}

/** Comparison of several scenarios against a base case. */
export interface ScenarioComparisonReport {
  baseCase: {
    name: string;
    simulation: SimulationResult;
    risk: RiskScore | null;
    sensitivity: SensitivitySummary | null;
  };
  orderingMetricKey: MetricKey;
  scenarios: ScenarioImpact[];
  summary: string;
}

/** The report returned by a single-scenario simulation. */
export interface ScenarioSimulationReport {
  scenario: { name: string; validity: string };
  /** The observed baseline resolved by the analytics layer. */
  baseline: { periodLabel: string; metrics: CoreMetrics };
  simulation: SimulationResult;
  feasibility: FeasibilityReport;
  sensitivity: SensitivitySummary | null;
  risk: RiskScore | null;
  /** Assumptions stated by the scenario author (plus model assumptions). */
  scenarioAssumptions: Assumption[];
  /** Intervention parameters that could not be mapped to drivers. */
  unresolvedParameters: string[];
}

/** Extract a comparable total value for a metric key. */
export function totalsValueFor(
  totals: SimulationTotals,
  metricKey: MetricKey,
): number {
  switch (metricKey) {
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

/** Metrics where a higher value is better for ranking. */
const HIGHER_IS_BETTER: Readonly<Partial<Record<MetricKey, boolean>>> = {
  revenue: true,
  orders: true,
  unitsSold: true,
  averageOrderValue: true,
  grossMargin: true,
  grossMarginPercent: true,
  customerCount: true,
  inventoryAvailability: true,
  churnRate: false,
  stockoutRate: false,
};

function percentChange(base: number, value: number): number | null {
  if (base === 0) return null;
  return ((value - base) / base) * 100;
}

/**
 * Compare simulated scenarios against a base case.
 *
 * The base case is the observed-baseline projection (default drivers). Each
 * scenario's revenue and margin impact, operational risk, constraint
 * violations, and dominant sensitivity drivers are computed; scenarios are
 * ranked by the ordering metric (default "revenue", direction per
 * HIGHER_IS_BETTER). All impacts and the risk score are labeled inferred;
 * simulated values stay simulated.
 */
export function compareScenarios(
  baseCase: ScenarioResult,
  scenarios: readonly ScenarioResult[],
  orderingMetricKey: MetricKey = "revenue",
): ScenarioComparisonReport {
  const higherIsBetter = HIGHER_IS_BETTER[orderingMetricKey] ?? true;

  const impacts: ScenarioImpact[] = scenarios.map((scenario) => {
    const base = baseCase.simulation.totals;
    const totals = scenario.simulation.totals;
    const revenueImpact = totals.revenue - base.revenue;
    const marginImpact = totals.grossMargin - base.grossMargin;
    return {
      scenarioId: scenario.scenarioId,
      name: scenario.name,
      revenueImpact,
      revenueImpactPercent: percentChange(base.revenue, totals.revenue),
      marginImpact,
      marginImpactPercent: percentChange(base.grossMargin, totals.grossMargin),
      grossMarginPercentDelta:
        totals.grossMarginPercent - base.grossMarginPercent,
      riskScore: scenario.risk?.score ?? null,
      constraintViolations: scenario.feasibility.violations.filter(
        (v) => v.status === "violated",
      ).length,
      feasible: scenario.feasibility.feasible,
      operationalRisk: {
        averageStockoutRate: totals.averageStockoutRate,
        finalChurnRate: totals.finalChurnRate,
        averageAvailability: totals.averageAvailability,
      },
      dominantDrivers: scenario.sensitivity?.dominantByRevenue ?? [],
      orderingValue: totalsValueFor(totals, orderingMetricKey),
      rank: 0,
    };
  });

  const ranked = [...impacts].sort((a, b) =>
    higherIsBetter
      ? b.orderingValue - a.orderingValue
      : a.orderingValue - b.orderingValue,
  );
  ranked.forEach((impact, index) => {
    impact.rank = index + 1;
  });

  const top = ranked[0];
  const summary =
    top === undefined
      ? "No scenarios to compare."
      : `Compared ${impacts.length} scenario(s) against the base case on "${orderingMetricKey}". ` +
        `Best is ${top.name} (rank 1, ${orderingMetricKey} ${top.orderingValue.toFixed(0)}).`;

  return {
    baseCase: {
      name: baseCase.name,
      simulation: baseCase.simulation,
      risk: baseCase.risk,
      sensitivity: baseCase.sensitivity,
    },
    orderingMetricKey,
    scenarios: impacts,
    summary,
  };
}