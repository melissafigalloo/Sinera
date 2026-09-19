/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import {
  demandFactorFor,
  applyDemand,
} from "../src/domain/simulation/demand.js";
import { aovFactorFor, applyPricing } from "../src/domain/simulation/pricing.js";
import { revenueFrom } from "../src/domain/simulation/revenue.js";
import {
  unitCostAfter,
  cogsFrom,
  grossMarginFrom,
  grossMarginPercentFrom,
} from "../src/domain/simulation/margin.js";
import {
  availabilityAfter,
  stockoutAfter,
} from "../src/domain/simulation/inventory.js";
import {
  churnRateAfter,
  customerCountAfter,
} from "../src/domain/simulation/churn.js";
import {
  projectSimulation,
  mergeSimulationDrivers,
  timeHorizonToMonths,
  DEFAULT_SIMULATION_DRIVERS,
} from "../src/domain/simulation/engine.js";
import { computeSensitivity } from "../src/domain/simulation/sensitivity.js";
import type { CoreMetrics } from "../src/domain/metrics.js";

const modules = import.meta.glob("./**/*.ts");

function month(y: number, m: number): { periodStart: number; periodEnd: number } {
  return {
    periodStart: Date.UTC(y, m - 1, 1),
    periodEnd: Date.UTC(y, m, 1),
  };
}

async function observedBaseline(): Promise<CoreMetrics> {
  const t = convexTest(schema, modules);
  await t.mutation(api.seed.seed, {});
  const { periodStart, periodEnd } = month(2026, 10);
  const report = await t.query(api.analytics.coreMetrics.getCoreMetrics, {
    periodStart,
    periodEnd,
  });
  return report.metrics;
}

test("demand: compound factor and capacity cap", () => {
  expect(demandFactorFor(1, 1.1)).toBeCloseTo(1.1);
  expect(demandFactorFor(2, 1.1)).toBeCloseTo(1.21);
  expect(demandFactorFor(3, -1)).toBe(0);

  const uncapped = applyDemand(100, 250, 1.1, null);
  expect(uncapped.orders).toBe(110);
  expect(uncapped.units).toBe(275);

  const capped = applyDemand(100, 250, 1.1, 90);
  expect(capped.orders).toBe(90);
  expect(capped.capRatio).toBeCloseTo(90 / 110);
  expect(capped.units).toBe(Math.round(250 * 1.1 * (90 / 110)));
});

test("pricing, revenue, and margin helpers are deterministic", () => {
  expect(aovFactorFor(2, 1.05)).toBeCloseTo(1.1025);
  expect(applyPricing(100, 1.05)).toBeCloseTo(105);
  expect(revenueFrom(10, 200)).toBe(2000);
  expect(unitCostAfter(50, 1.02)).toBeCloseTo(51);
  expect(cogsFrom(20, 51)).toBe(1020);
  expect(grossMarginFrom(2000, 1020)).toBe(980);
  expect(grossMarginPercentFrom(980, 2000)).toBeCloseTo(49);
  expect(grossMarginPercentFrom(10, 0)).toBe(0);
});

test("inventory and churn helpers clamp to valid ranges", () => {
  expect(availabilityAfter(50, 10)).toBe(60);
  expect(availabilityAfter(95, 10)).toBe(100);
  expect(stockoutAfter(10, -20)).toBe(0);
  expect(churnRateAfter(30, 10)).toBe(40);
  expect(churnRateAfter(95, 20)).toBe(100);
  expect(customerCountAfter(100, 10, 5)).toBe(95);
  expect(customerCountAfter(0, 10, 0)).toBe(0);
});

test("engine: default drivers reproduce the observed baseline each period", async () => {
  const baseline = await observedBaseline();
  const spec = {
    horizon: { value: 3, unit: "months" as const },
    drivers: { ...DEFAULT_SIMULATION_DRIVERS },
    baselinePeriodEnd: Date.UTC(2026, 9, 1),
  };
  const result = projectSimulation(baseline, spec);

  expect(result.periods).toHaveLength(3);
  const expectedRevenuePerPeriod = baseline.revenue.value;
  expect(result.totals.revenue).toBeCloseTo(expectedRevenuePerPeriod * 3, 0);
  for (const period of result.periods) {
    expect(period.metrics.revenue.informationClass).toBe("simulated");
    expect(period.metrics.orders.value).toBe(baseline.orders.value);
    expect(period.metrics.revenue.value).toBeCloseTo(expectedRevenuePerPeriod, 0);
  }
});

test("engine: capacity cap is honored in every period", async () => {
  const baseline = await observedBaseline();
  const cap = Math.max(1, Math.floor(baseline.orders.value / 2));
  const spec = {
    horizon: { value: 3, unit: "months" as const },
    drivers: mergeSimulationDrivers({ maxOrdersPerPeriod: cap }),
    baselinePeriodEnd: Date.UTC(2026, 9, 1),
  };
  const result = projectSimulation(baseline, spec);
  for (const period of result.periods) {
    expect(period.metrics.orders.value).toBeLessThanOrEqual(cap);
  }
});

test("engine: negative demand growth never fabricates negative volume", async () => {
  const baseline = await observedBaseline();
  const spec = {
    horizon: { value: 4, unit: "months" as const },
    drivers: mergeSimulationDrivers({ demandGrowthPerPeriod: 0.5 }),
    baselinePeriodEnd: Date.UTC(2026, 9, 1),
  };
  const result = projectSimulation(baseline, spec);
  for (const period of result.periods) {
    expect(period.metrics.orders.value).toBeGreaterThanOrEqual(0);
    expect(period.metrics.unitsSold.value).toBeGreaterThanOrEqual(0);
    expect(period.metrics.revenue.value).toBeGreaterThanOrEqual(0);
  }
});

test("engine: determinism — identical inputs produce identical outputs", async () => {
  const baseline = await observedBaseline();
  const spec = {
    horizon: { value: 6, unit: "months" as const },
    drivers: mergeSimulationDrivers({ demandGrowthPerPeriod: 1.05, aovGrowthPerPeriod: 1.02 }),
    baselinePeriodEnd: Date.UTC(2026, 9, 1),
  };
  const a = projectSimulation(baseline, spec);
  const b = projectSimulation(baseline, spec);
  expect(a).toEqual(b);
});

test("sensitivity: computes all drivers and ranks dominant ones", async () => {
  const baseline = await observedBaseline();
  const spec = {
    horizon: { value: 6, unit: "months" as const },
    drivers: { ...DEFAULT_SIMULATION_DRIVERS },
    baselinePeriodEnd: Date.UTC(2026, 9, 1),
  };
  const report = computeSensitivity(baseline, spec);
  expect(report.results).toHaveLength(7);
  expect(report.dominantByRevenue.length).toBe(7);
  expect(report.dominantByMargin.length).toBe(7);
  for (const result of report.results) {
    expect(result.revenueSpread).toBeGreaterThanOrEqual(0);
    expect(result.grossMarginSpread).toBeGreaterThanOrEqual(0);
  }
});

test("timeHorizonToMonths converts units deterministically", () => {
  expect(timeHorizonToMonths({ value: 6, unit: "months" })).toBe(6);
  expect(timeHorizonToMonths({ value: 1, unit: "quarters" })).toBe(3);
  expect(timeHorizonToMonths({ value: 1, unit: "years" })).toBe(12);
});