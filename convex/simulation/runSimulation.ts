/**
 * Deterministic simulation engine for SINERA (Convex layer).
 *
 * Read-only queries that wire the observed baseline (from the metrics layer)
 * into the pure, deterministic projection model in src/domain/simulation.
 * No wall clock is read and no values are fabricated: baseline defaults to the
 * latest month of order activity, and every simulated value is labeled with
 * informationClass "simulated".
 */

import { query } from "../_generated/server";
import { v } from "convex/values";
import {
  channel as channelValidator,
  category as categoryValidator,
  customerSegment as customerSegmentValidator,
  region as regionValidator,
} from "../schema";
import { loadBaseline } from "./baseline";
import {
  computeSensitivity,
  mergeSimulationDrivers,
  projectSimulation,
  type SensitivityDriver,
  type SimulationDrivers,
  type SimulationSpec,
} from "../../src/domain/simulation/index.js";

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
export type { SimulationDrivers, SensitivityDriver } from "../../src/domain/simulation/index.js";