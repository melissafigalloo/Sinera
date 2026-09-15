/**
 * Deterministic simulation engine for SINERA (Convex layer).
 *
 * Read-only queries that wire the observed baseline (from the metrics layer)
 * into the pure, deterministic projection model in src/domain/simulation.ts.
 * No wall clock is read and no values are fabricated: baseline defaults to the
 * latest month of order activity, and every simulated value is labeled with
 * informationClass "simulated".
 */

import { query } from "../_generated/server";
import { api } from "../_generated/api";
import { v } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import {
  channel as channelValidator,
  category as categoryValidator,
  customerSegment as customerSegmentValidator,
  region as regionValidator,
} from "../schema";
import type {
  Category,
  Channel,
  CustomerSegment,
  Region,
} from "../../src/domain/business.js";
import type { CoreMetrics } from "../../src/domain/metrics.js";
import {
  computeSensitivity,
  mergeSimulationDrivers,
  projectSimulation,
  type SensitivityDriver,
  type SimulationDrivers,
  type SimulationSpec,
} from "../../src/domain/simulation.js";

const timeUnitValidator = v.union(
  v.literal("days"),
  v.literal("weeks"),
  v.literal("months"),
  v.literal("quarters"),
  v.literal("years"),
);

const horizonValidator = v.object({
  value: v.number(),
  unit: timeUnitValidator,
});

const simulationDriversValidator = v.object({
  demandGrowthPerPeriod: v.optional(v.number()),
  aovGrowthPerPeriod: v.optional(v.number()),
  unitCostGrowthPerPeriod: v.optional(v.number()),
  churnRateDelta: v.optional(v.number()),
  newCustomersPerPeriod: v.optional(v.number()),
  stockoutRateDelta: v.optional(v.number()),
  availabilityDelta: v.optional(v.number()),
  maxOrdersPerPeriod: v.optional(v.union(v.number(), v.null())),
});

const sensitivityPerturbationsValidator = v.object({
  demandGrowthPerPeriod: v.optional(v.number()),
  aovGrowthPerPeriod: v.optional(v.number()),
  unitCostGrowthPerPeriod: v.optional(v.number()),
  churnRateDelta: v.optional(v.number()),
  newCustomersPerPeriod: v.optional(v.number()),
  stockoutRateDelta: v.optional(v.number()),
  availabilityDelta: v.optional(v.number()),
});

/** Dimension and period scope used to establish the observed baseline. */
interface BaselineScope {
  periodStart?: number;
  periodEnd?: number;
  region?: Region;
  channel?: Channel;
  category?: Category;
  segment?: CustomerSegment;
}

/** Latest month of order activity in the data, or null when there are none. */
async function latestOrderMonth(
  ctx: QueryCtx,
): Promise<{ periodStart: number; periodEnd: number } | null> {
  const orders = await ctx.db.query("orders").collect();
  let latestTs = 0;
  for (const order of orders) {
    if (order.createdAt > latestTs) latestTs = order.createdAt;
  }
  if (latestTs === 0) return null;
  const date = new Date(latestTs);
  return {
    periodStart: Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1),
    periodEnd: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1),
  };
}

/**
 * Resolve the baseline scope: an explicitly provided period is used as given;
 * otherwise both bounds default to the latest month of order activity.
 */
async function loadBaseline(
  ctx: QueryCtx,
  scope: BaselineScope,
): Promise<{ metrics: CoreMetrics; periodEnd: number | null }> {
  const latest = await latestOrderMonth(ctx);
  const hasExplicitPeriod =
    scope.periodStart !== undefined || scope.periodEnd !== undefined;
  const periodStart = scope.periodStart ?? (hasExplicitPeriod ? null : (latest?.periodStart ?? null));
  const periodEnd = scope.periodEnd ?? (hasExplicitPeriod ? null : (latest?.periodEnd ?? null));

  const baselineArgs: {
    periodStart?: number;
    periodEnd?: number;
    region?: Region;
    channel?: Channel;
    category?: Category;
    segment?: CustomerSegment;
  } = {};
  if (periodStart !== null) baselineArgs.periodStart = periodStart;
  if (periodEnd !== null) baselineArgs.periodEnd = periodEnd;
  if (scope.region !== undefined) baselineArgs.region = scope.region;
  if (scope.channel !== undefined) baselineArgs.channel = scope.channel;
  if (scope.category !== undefined) baselineArgs.category = scope.category;
  if (scope.segment !== undefined) baselineArgs.segment = scope.segment;

  const baseline = await ctx.runQuery(
    api.analytics.coreMetrics.getCoreMetrics,
    baselineArgs,
  );
  return { metrics: baseline.metrics, periodEnd: baseline.periodEnd };
}

/**
 * Run a deterministic what-if projection.
 *
 * Baseline defaults to the latest month of order activity (Oct 2026 in the
 * seeded data) and is fetched as observed metrics from the analytics layer.
 * The drivers define the what-if; the result is a per-period simulated
 * CoreMetrics with horizon totals, assumptions, and validity.
 */
export const runSimulation = query({
  args: {
    periodStart: v.optional(v.number()),
    periodEnd: v.optional(v.number()),
    region: v.optional(regionValidator),
    channel: v.optional(channelValidator),
    category: v.optional(categoryValidator),
    segment: v.optional(customerSegmentValidator),
    horizon: horizonValidator,
    drivers: v.optional(simulationDriversValidator),
  },
  handler: async (ctx, args) => {
    const baseline = await loadBaseline(ctx, args);
    const drivers = mergeSimulationDrivers(args.drivers ?? {});
    const spec: SimulationSpec = {
      horizon: args.horizon,
      drivers,
      baselinePeriodEnd: baseline.periodEnd,
    };
    return projectSimulation(baseline.metrics, spec);
  },
});

/**
 * Run a deterministic sensitivity analysis over each driver.
 *
 * Each driver is moved ± its perturbation (defaults in the domain model,
 * overridable via `perturbations`) while the others stay at base settings;
 * the report includes low/base/high outcomes for horizon revenue, gross
 * margin, and average stockout rate, plus dominant-driver rankings.
 */
export const runSensitivity = query({
  args: {
    periodStart: v.optional(v.number()),
    periodEnd: v.optional(v.number()),
    region: v.optional(regionValidator),
    channel: v.optional(channelValidator),
    category: v.optional(categoryValidator),
    segment: v.optional(customerSegmentValidator),
    horizon: horizonValidator,
    drivers: v.optional(simulationDriversValidator),
    perturbations: v.optional(sensitivityPerturbationsValidator),
  },
  handler: async (ctx, args) => {
    const baseline = await loadBaseline(ctx, args);
    const drivers = mergeSimulationDrivers(args.drivers ?? {});
    const spec: SimulationSpec = {
      horizon: args.horizon,
      drivers,
      baselinePeriodEnd: baseline.periodEnd,
    };
    const perturbations: Partial<Record<SensitivityDriver, number>> | undefined =
      args.perturbations ?? undefined;
    return computeSensitivity(baseline.metrics, spec, perturbations);
  },
});

/** Re-export driver types for typed clients. */
export type { SimulationDrivers, SensitivityDriver } from "../../src/domain/simulation.js";