/**
 * Deterministic simulation engine for SINERA.
 *
 * Orchestrates the per-period driver pipeline (demand, pricing, revenue,
 * margin, inventory, churn) into a closed-form projection of the canonical
 * core metrics from an observed baseline. The engine is fully deterministic:
 * identical inputs always produce identical outputs, so every simulated value
 * can be re-verified. All projected metrics carry informationClass
 * "simulated" and every driver is surfaced as an explicit "assumed"
 * assumption, per the scenario-design governance.
 *
 * The projection is a driver-based model, not a re-run of the order-level
 * generator: it starts from the metrics layer's observed baseline and applies
 * compounded demand, price, cost, churn, and availability drivers.
 */

import type {
  CoreMetrics,
  InformationClass,
  MetricUnit,
  MetricValue,
} from "../metrics.js";
import type {
  Assumption,
  ScenarioIntervention,
  TimeHorizon,
  TimeUnit,
} from "../scenarios.js";
import { demandFactorFor, applyDemand } from "./demand.js";
import { aovFactorFor, applyPricing } from "./pricing.js";
import { revenueFrom } from "./revenue.js";
import {
  cogsFrom,
  grossMarginFrom,
  grossMarginPercentFrom,
  unitCostAfter,
} from "./margin.js";
import { availabilityAfter, stockoutAfter } from "./inventory.js";
import { churnRateAfter, customerCountAfter } from "./churn.js";

/** Drivers a sensitivity analysis can perturb (all except the capacity cap). */
export type SensitivityDriver = Exclude<
  keyof SimulationDrivers,
  "maxOrdersPerPeriod"
>;

/** Parameterized what-if drivers applied to the baseline projection. */
export interface SimulationDrivers {
  /** Compounded demand factor per period applied to orders and units (1 = flat). */
  demandGrowthPerPeriod: number;
  /** Compounded average order value factor per period (price effect). */
  aovGrowthPerPeriod: number;
  /** Compounded unit cost factor per period. */
  unitCostGrowthPerPeriod: number;
  /** Change in churn rate, in percentage points (additive). */
  churnRateDelta: number;
  /** New customers acquired per period (additive to the customer base). */
  newCustomersPerPeriod: number;
  /** Change in stockout rate, in percentage points (additive). */
  stockoutRateDelta: number;
  /** Change in inventory availability, in percentage points (additive). */
  availabilityDelta: number;
  /** Capacity constraint: maximum orders fulfilled per period; null = uncapped. */
  maxOrdersPerPeriod: number | null;
}

/** A complete simulation run configuration. */
export interface SimulationSpec {
  /** How far to project. */
  horizon: TimeHorizon;
  /** The drivers applied to the baseline. */
  drivers: SimulationDrivers;
  /**
   * Epoch-ms end of the observed baseline period; simulated periods start
   * after it. Null falls back to generic "period N" labels.
   */
  baselinePeriodEnd: number | null;
}

/** Simulated core metrics for a single projected period. */
export interface SimulatedPeriod {
  /** Period label, e.g. "2026-11". */
  period: string;
  /** 1-based period index within the horizon. */
  index: number;
  /** All values carry informationClass "simulated". */
  metrics: CoreMetrics;
}

/** Aggregate outcomes across the simulated horizon. */
export interface SimulationTotals {
  /** Sum of revenue across all projected periods. */
  revenue: number;
  /** Sum of gross margin across all projected periods. */
  grossMargin: number;
  /** Sum of units sold across all projected periods. */
  unitsSold: number;
  /** Sum of fulfilled orders across all projected periods. */
  orders: number;
  /** Aggregate gross margin percent = total gross margin / total revenue. */
  grossMarginPercent: number;
  /** Customer count at the end of the horizon. */
  finalCustomerCount: number;
  /** Churn rate in the final period (constant under a fixed delta). */
  finalChurnRate: number;
  /** Average stockout rate across the horizon. */
  averageStockoutRate: number;
  /** Average inventory availability across the horizon. */
  averageAvailability: number;
}

/** The full result of a deterministic simulation run. */
export interface SimulationResult {
  /** The observed baseline projected from. */
  baseline: CoreMetrics;
  /** Baseline period label, e.g. "2026-10". */
  baselinePeriod: string;
  /** One simulated CoreMetrics snapshot per projected period. */
  periods: SimulatedPeriod[];
  /** Horizon-wide aggregate outcomes. */
  totals: SimulationTotals;
  /** Explicit assumptions behind the run (drivers, horizon, model). */
  assumptions: Assumption[];
  /** Conditions under which the projection holds and what would invalidate it. */
  validity: string;
  /** The merged drivers actually applied. */
  drivers: SimulationDrivers;
}

/** Default (no-op) drivers. */
export const DEFAULT_SIMULATION_DRIVERS: SimulationDrivers = {
  demandGrowthPerPeriod: 1,
  aovGrowthPerPeriod: 1,
  unitCostGrowthPerPeriod: 1,
  churnRateDelta: 0,
  newCustomersPerPeriod: 0,
  stockoutRateDelta: 0,
  availabilityDelta: 0,
  maxOrdersPerPeriod: null,
};

/** Merge caller-supplied drivers over the defaults. */
export function mergeSimulationDrivers(
  partial: Partial<SimulationDrivers>,
): SimulationDrivers {
  return { ...DEFAULT_SIMULATION_DRIVERS, ...partial };
}

/** Convert a TimeHorizon to a whole number of months (minimum 1). */
export function timeHorizonToMonths(horizon: TimeHorizon): number {
  const monthsPerUnit: Record<TimeUnit, number> = {
    days: 1 / 30,
    weeks: 1 / 4,
    months: 1,
    quarters: 3,
    years: 12,
  };
  return Math.max(1, Math.round(horizon.value * monthsPerUnit[horizon.unit]));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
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

function simulatedValue(
  value: number,
  unit: MetricUnit,
  period: string,
  source: string,
): MetricValue {
  return {
    value,
    unit,
    informationClass: "simulated" as InformationClass,
    period,
    source,
  };
}

/**
 * Project the observed baseline forward under the given drivers.
 *
 * Per period, in order: demand grows demandGrowthPerPeriod^t and is applied
 * to orders and units; AOV grows aovGrowthPerPeriod^t; unit cost grows
 * unitCostGrowthPerPeriod^t; the customer base shrinks by churnRate and gains
 * newCustomersPerPeriod; stockout and availability are constant under their
 * deltas. Orders and units may be capped by maxOrdersPerPeriod (a capacity
 * constraint scales units proportionally so the basket ratio is preserved).
 */
export function projectSimulation(
  baseline: CoreMetrics,
  spec: SimulationSpec,
): SimulationResult {
  const months = timeHorizonToMonths(spec.horizon);
  const drivers = spec.drivers;

  const baseRevenue = baseline.revenue.value;
  const baseOrders = baseline.orders.value;
  const baseUnits = baseline.unitsSold.value;
  const baseAov = baseline.averageOrderValue.value;
  const baseGrossMargin = baseline.grossMargin.value;
  const baseCustomerCount = baseline.customerCount.value;
  const baseChurnRate = clamp(baseline.churnRate.value, 0, 100);
  const baseAvailability = clamp(baseline.inventoryAvailability.value, 0, 100);
  const baseStockoutRate = clamp(baseline.stockoutRate.value, 0, 100);
  const baseUnitCost =
    baseUnits > 0 ? (baseRevenue - baseGrossMargin) / baseUnits : 0;

  const churnRate = churnRateAfter(baseChurnRate, drivers.churnRateDelta);
  const stockoutRate = stockoutAfter(baseStockoutRate, drivers.stockoutRateDelta);
  const availability = availabilityAfter(baseAvailability, drivers.availabilityDelta);

  const demandGrowth = Math.max(0, drivers.demandGrowthPerPeriod);
  const aovGrowth = Math.max(0, drivers.aovGrowthPerPeriod);
  const costGrowth = Math.max(0, drivers.unitCostGrowthPerPeriod);

  const periods: SimulatedPeriod[] = [];
  let customerCount = baseCustomerCount;

  for (let index = 1; index <= months; index++) {
    const demandFactor = demandFactorFor(index, demandGrowth);
    const aovFactor = aovFactorFor(index, aovGrowth);
    const costFactor = costGrowth ** index;

    const { orders, units } = applyDemand(
      baseOrders,
      baseUnits,
      demandFactor,
      drivers.maxOrdersPerPeriod,
    );
    const aov = applyPricing(baseAov, aovFactor);
    const revenue = revenueFrom(orders, aov);
    const unitCost = unitCostAfter(baseUnitCost, costFactor);
    const cogs = cogsFrom(units, unitCost);
    const grossMargin = grossMarginFrom(revenue, cogs);
    const grossMarginPercent = grossMarginPercentFrom(grossMargin, revenue);

    customerCount = customerCountAfter(
      customerCount,
      churnRate,
      drivers.newCustomersPerPeriod,
    );

    const period =
      spec.baselinePeriodEnd !== null
        ? monthLabel(addMonths(spec.baselinePeriodEnd, index - 1))
        : `period ${index}`;

    periods.push({
      period,
      index,
      metrics: {
        revenue: simulatedValue(
          revenue,
          "currency",
          period,
          `orders × aov | period ${index}`,
        ),
        orders: simulatedValue(
          orders,
          "count",
          period,
          `baseline orders × demand^${index}`,
        ),
        unitsSold: simulatedValue(
          units,
          "units",
          period,
          `baseline units × demand^${index}`,
        ),
        averageOrderValue: simulatedValue(
          aov,
          "currency",
          period,
          `baseline AOV × aovGrowth^${index}`,
        ),
        grossMargin: simulatedValue(
          grossMargin,
          "currency",
          period,
          `revenue − units × unitCost | period ${index}`,
        ),
        grossMarginPercent: simulatedValue(
          grossMarginPercent,
          "percentage",
          period,
          `grossMargin / revenue | period ${index}`,
        ),
        customerCount: simulatedValue(
          customerCount,
          "count",
          period,
          `prior customers × (1 − churn) + new customers | period ${index}`,
        ),
        churnRate: simulatedValue(
          churnRate,
          "percentage",
          period,
          `baseline churn + churnRateDelta`,
        ),
        inventoryAvailability: simulatedValue(
          availability,
          "percentage",
          period,
          `baseline availability + availabilityDelta`,
        ),
        stockoutRate: simulatedValue(
          stockoutRate,
          "percentage",
          period,
          `baseline stockout + stockoutRateDelta`,
        ),
      },
    });
  }

  const totalsRevenue = periods.reduce(
    (sum, p) => sum + p.metrics.revenue.value,
    0,
  );
  const totalsGrossMargin = periods.reduce(
    (sum, p) => sum + p.metrics.grossMargin.value,
    0,
  );
  const totalsUnits = periods.reduce(
    (sum, p) => sum + p.metrics.unitsSold.value,
    0,
  );
  const totalsOrders = periods.reduce(
    (sum, p) => sum + p.metrics.orders.value,
    0,
  );
  const lastPeriod = periods.at(-1);
  const averageStockoutRate =
    periods.length > 0
      ? periods.reduce((sum, p) => sum + p.metrics.stockoutRate.value, 0) /
        periods.length
      : stockoutRate;
  const averageAvailability =
    periods.length > 0
      ? periods.reduce((sum, p) => sum + p.metrics.inventoryAvailability.value, 0) /
        periods.length
      : availability;

  const totals: SimulationTotals = {
    revenue: totalsRevenue,
    grossMargin: totalsGrossMargin,
    unitsSold: totalsUnits,
    orders: totalsOrders,
    grossMarginPercent:
      totalsRevenue > 0 ? (totalsGrossMargin / totalsRevenue) * 100 : 0,
    finalCustomerCount: lastPeriod
      ? lastPeriod.metrics.customerCount.value
      : baseCustomerCount,
    finalChurnRate: churnRate,
    averageStockoutRate,
    averageAvailability,
  };

  const baselinePeriod =
    spec.baselinePeriodEnd !== null
      ? monthLabel(addMonths(spec.baselinePeriodEnd, -1))
      : "baseline";

  const assumptions: Assumption[] = [
    {
      id: "horizon.months",
      statement: `Horizon of ${months} month(s) projected forward from the observed baseline.`,
      informationClass: "assumed",
      parameter: "horizonMonths",
      value: months,
    },
    {
      id: "drivers.demandGrowthPerPeriod",
      statement:
        "Compounded demand factor applied per period to baseline orders and units.",
      informationClass: "assumed",
      parameter: "demandGrowthPerPeriod",
      value: drivers.demandGrowthPerPeriod,
    },
    {
      id: "drivers.aovGrowthPerPeriod",
      statement:
        "Compounded average order value factor applied per period (price effect).",
      informationClass: "assumed",
      parameter: "aovGrowthPerPeriod",
      value: drivers.aovGrowthPerPeriod,
    },
    {
      id: "drivers.unitCostGrowthPerPeriod",
      statement: "Compounded unit cost factor applied per period.",
      informationClass: "assumed",
      parameter: "unitCostGrowthPerPeriod",
      value: drivers.unitCostGrowthPerPeriod,
    },
    {
      id: "drivers.churnRateDelta",
      statement:
        "Change applied to the baseline churn rate, in percentage points; the resulting rate is applied as a per-period churn rate.",
      informationClass: "assumed",
      parameter: "churnRateDelta",
      value: drivers.churnRateDelta,
    },
    {
      id: "drivers.newCustomersPerPeriod",
      statement: "New customers acquired per period, added to the customer base.",
      informationClass: "assumed",
      parameter: "newCustomersPerPeriod",
      value: drivers.newCustomersPerPeriod,
    },
    {
      id: "drivers.stockoutRateDelta",
      statement:
        "Change applied to the baseline stockout rate, in percentage points.",
      informationClass: "assumed",
      parameter: "stockoutRateDelta",
      value: drivers.stockoutRateDelta,
    },
    {
      id: "drivers.availabilityDelta",
      statement:
        "Change applied to the baseline inventory availability, in percentage points.",
      informationClass: "assumed",
      parameter: "availabilityDelta",
      value: drivers.availabilityDelta,
    },
    {
      id: "drivers.maxOrdersPerPeriod",
      statement:
        "Capacity constraint: maximum orders fulfilled per period (null = uncapped).",
      informationClass: "assumed",
      parameter: "maxOrdersPerPeriod",
      value:
        drivers.maxOrdersPerPeriod === null
          ? "uncapped"
          : drivers.maxOrdersPerPeriod,
    },
    {
      id: "model.cogsPerUnit",
      statement:
        "Baseline cost per unit derived as (revenue − grossMargin) / unitsSold.",
      informationClass: "assumed",
      parameter: "cogsPerUnit",
      value: baseUnitCost,
    },
    {
      id: "model.linear",
      statement:
        "Revenue = orders × AOV; COGS = units × unit cost. Product mix, price elasticity, and seasonality are unchanged from the baseline.",
      informationClass: "assumed",
      parameter: "model",
      value: "linear-driver",
    },
    {
      id: "model.demandDecoupled",
      statement:
        "Order volume is driven by demandGrowthPerPeriod independently of the customer base; churn and acquisition affect customer count but not order volume in this model.",
      informationClass: "assumed",
      parameter: "model",
      value: "demand-customerbase-decoupled",
    },
  ];

  const validity =
    "Projection holds while the assumed drivers hold and the business continues to " +
    "behave like the observed baseline (stable product mix, price elasticity, and unit " +
    "costs). It is invalidated by structural changes not captured in the drivers: major " +
    "pricing actions, supply disruptions, product mix shifts, or policy changes.";

  return {
    baseline,
    baselinePeriod,
    periods,
    totals,
    assumptions,
    validity,
    drivers,
  };
}

/** Driver keys that a scenario intervention parameter can set. */
const DRIVER_KEYS: readonly (keyof SimulationDrivers)[] = [
  "demandGrowthPerPeriod",
  "aovGrowthPerPeriod",
  "unitCostGrowthPerPeriod",
  "churnRateDelta",
  "newCustomersPerPeriod",
  "stockoutRateDelta",
  "availabilityDelta",
  "maxOrdersPerPeriod",
];

function toFiniteNumber(value: string | number | boolean | null): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

/**
 * Map scenario intervention parameters onto simulation drivers.
 *
 * Deterministic: each known parameter key maps to exactly one driver; unknown
 * keys are never silently dropped — they are returned in `unresolved` and
 * surfaced as assumptions. When two interventions set the same key, the last
 * one wins and the override is recorded in the assumptions.
 */
export function driversFromInterventions(
  interventions: readonly ScenarioIntervention[],
): { drivers: SimulationDrivers; assumptions: Assumption[]; unresolved: string[] } {
  const drivers: SimulationDrivers = { ...DEFAULT_SIMULATION_DRIVERS };
  const assumptions: Assumption[] = [];
  const unresolved: string[] = [];

  for (const intervention of interventions) {
    for (const [key, rawValue] of Object.entries(intervention.parameters)) {
      if (!(DRIVER_KEYS as readonly string[]).includes(key)) {
        unresolved.push(`${intervention.name}:${key}`);
        continue;
      }
      if (key === "maxOrdersPerPeriod") {
        if (rawValue === null) {
          drivers.maxOrdersPerPeriod = null;
        } else {
          const value = toFiniteNumber(rawValue);
          if (value === undefined) unresolved.push(`${intervention.name}:${key}`);
          else drivers.maxOrdersPerPeriod = value;
        }
      } else {
        const value = toFiniteNumber(rawValue);
        if (value === undefined) {
          unresolved.push(`${intervention.name}:${key}`);
        } else {
          (drivers as unknown as Record<string, unknown>)[key] = value;
        }
      }
    }
  }

  for (const key of DRIVER_KEYS) {
    const value = drivers[key];
    const defaultValue = DEFAULT_SIMULATION_DRIVERS[key];
    if (value !== defaultValue) {
      assumptions.push({
        id: `intervention.${key}`,
        statement: `Driver ${key} set by intervention mapping.`,
        informationClass: "assumed",
        parameter: key,
        value: value === null ? "uncapped" : value,
      });
    }
  }
  for (const unresolvedKey of unresolved) {
    assumptions.push({
      id: `intervention.unresolved.${unresolvedKey}`,
      statement: `Parameter "${unresolvedKey}" was not mapped to a simulation driver and was not applied.`,
      informationClass: "assumed",
      parameter: unresolvedKey,
    });
  }

  return { drivers, assumptions, unresolved };
}