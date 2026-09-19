/**
 * Deterministic sensitivity analysis for SINERA simulation.
 *
 * Each driver is moved down and up by its perturbation magnitude while the
 * others stay at base settings; outcomes are horizon revenue, horizon gross
 * margin, and average stockout rate, plus dominant-driver rankings. Fully
 * deterministic: identical inputs produce identical outputs.
 */

import {
  projectSimulation,
  type SensitivityDriver,
  type SimulationSpec,
} from "./engine.js";

/** Outcome metric value under low, base, and high driver settings. */
export interface SensitivityOutcome {
  low: number;
  base: number;
  high: number;
}

/** Sensitivity of the outcome metrics to one driver. */
export interface SensitivityResult {
  driver: SensitivityDriver;
  /** Magnitude of the perturbation applied. */
  perturbation: number;
  revenue: SensitivityOutcome;
  grossMargin: SensitivityOutcome;
  stockoutRate: SensitivityOutcome;
  /** |high - low| on horizon revenue. */
  revenueSpread: number;
  /** |high - low| on horizon gross margin. */
  grossMarginSpread: number;
}

/** Sensitivity of outcome metrics to each driver. */
export interface SensitivityReport {
  baseline: {
    revenue: number;
    grossMargin: number;
    stockoutRate: number;
  };
  results: SensitivityResult[];
  /** Drivers ranked by |high - low| on revenue, most impactful first. */
  dominantByRevenue: SensitivityDriver[];
  /** Drivers ranked by |high - low| on gross margin, most impactful first. */
  dominantByMargin: SensitivityDriver[];
}

/** Default perturbation magnitude per driver for sensitivity analysis. */
export const DEFAULT_SENSITIVITY_PERTURBATIONS: Record<
  SensitivityDriver,
  number
> = {
  demandGrowthPerPeriod: 0.05,
  aovGrowthPerPeriod: 0.05,
  unitCostGrowthPerPeriod: 0.05,
  churnRateDelta: 5,
  newCustomersPerPeriod: 20,
  stockoutRateDelta: 5,
  availabilityDelta: 5,
};

/** Merge caller-supplied perturbations over the defaults. */
export function mergeSensitivityPerturbations(
  partial?: Partial<Record<SensitivityDriver, number>>,
): Record<SensitivityDriver, number> {
  return { ...DEFAULT_SENSITIVITY_PERTURBATIONS, ...partial };
}

/**
 * Run a deterministic sensitivity analysis over each perturbable driver.
 *
 * Each driver is moved down and up by its perturbation magnitude (defaults in
 * DEFAULT_SENSITIVITY_PERTURBATIONS, overridable per driver) while the others
 * stay at their base settings.
 */
export function computeSensitivity(
  baseline: Parameters<typeof projectSimulation>[0],
  spec: SimulationSpec,
  perturbations?: Partial<Record<SensitivityDriver, number>>,
): SensitivityReport {
  const baseRun = projectSimulation(baseline, spec);
  const base = {
    revenue: baseRun.totals.revenue,
    grossMargin: baseRun.totals.grossMargin,
    stockoutRate: baseRun.totals.averageStockoutRate,
  };

  const perturbableDrivers: readonly SensitivityDriver[] = [
    "demandGrowthPerPeriod",
    "aovGrowthPerPeriod",
    "unitCostGrowthPerPeriod",
    "churnRateDelta",
    "newCustomersPerPeriod",
    "stockoutRateDelta",
    "availabilityDelta",
  ];

  const results: SensitivityResult[] = [];
  for (const driver of perturbableDrivers) {
    const perturbation =
      perturbations?.[driver] ?? DEFAULT_SENSITIVITY_PERTURBATIONS[driver];
    const lowRun = projectSimulation(baseline, {
      ...spec,
      drivers: {
        ...spec.drivers,
        [driver]: spec.drivers[driver] - perturbation,
      },
    });
    const highRun = projectSimulation(baseline, {
      ...spec,
      drivers: {
        ...spec.drivers,
        [driver]: spec.drivers[driver] + perturbation,
      },
    });

    results.push({
      driver,
      perturbation,
      revenue: {
        low: lowRun.totals.revenue,
        base: base.revenue,
        high: highRun.totals.revenue,
      },
      grossMargin: {
        low: lowRun.totals.grossMargin,
        base: base.grossMargin,
        high: highRun.totals.grossMargin,
      },
      stockoutRate: {
        low: lowRun.totals.averageStockoutRate,
        base: base.stockoutRate,
        high: highRun.totals.averageStockoutRate,
      },
      revenueSpread: Math.abs(
        highRun.totals.revenue - lowRun.totals.revenue,
      ),
      grossMarginSpread: Math.abs(
        highRun.totals.grossMargin - lowRun.totals.grossMargin,
      ),
    });
  }

  const dominantByRevenue = [...results]
    .sort((a, b) => b.revenueSpread - a.revenueSpread)
    .map((r) => r.driver);
  const dominantByMargin = [...results]
    .sort((a, b) => b.grossMarginSpread - a.grossMarginSpread)
    .map((r) => r.driver);

  return { baseline: base, results, dominantByRevenue, dominantByMargin };
}