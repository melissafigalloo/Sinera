/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import type { Scenario } from "../src/domain/scenarios.js";

const modules = import.meta.glob("./**/*.ts");

function month(y: number, m: number): { periodStart: number; periodEnd: number } {
  return {
    periodStart: Date.UTC(y, m - 1, 1),
    periodEnd: Date.UTC(y, m, 1),
  };
}

const OCT = month(2026, 10);

function scenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    name: "Growth",
    baseline: { description: "October 2026 baseline" },
    interventions: [
      {
        name: "Demand growth",
        description: "5% demand growth per month",
        parameters: { demandGrowthPerPeriod: 1.05 },
        informationClass: "assumed",
      },
    ],
    targets: [],
    timeHorizon: { value: 6, unit: "months" },
    assumptions: [],
    constraints: [],
    successMetrics: ["revenue"],
    riskMetrics: ["stockoutRate", "churnRate"],
    risks: [],
    validity: "Holds while demand grows 5% per month from the observed baseline.",
    ...overrides,
  };
}

async function seeded() {
  const t = convexTest(schema, modules);
  await t.mutation(api.seed.seed, {});
  return t;
}

test("simulateScenario: returns simulated results, feasibility, risk (inferred), and observed baseline", async () => {
  const t = await seeded();
  const report = await t.query(api.scenarios.simulateScenario, {
    scenario: scenario(),
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  });

  expect(report.simulation.periods).toHaveLength(6);
  expect(report.simulation.totals.revenue).toBeGreaterThan(0);
  expect(report.feasibility.feasible).toBe(true);
  expect(report.sensitivity).not.toBeNull();
  expect(report.risk).not.toBeNull();
  expect(report.risk?.informationClass).toBe("inferred");
  expect(report.risk?.score).toBeGreaterThanOrEqual(0);
  expect(report.risk?.score).toBeLessThanOrEqual(100);

  expect(report.baseline.metrics.revenue.informationClass).toBe("observed");
  for (const period of report.simulation.periods) {
    expect(period.metrics.revenue.informationClass).toBe("simulated");
  }
  const mapped = report.scenarioAssumptions.find(
    (a) => a.id === "intervention.demandGrowthPerPeriod",
  );
  expect(mapped).toBeDefined();
  expect(mapped?.informationClass).toBe("assumed");
});

test("simulateScenario: invalid scenarios are rejected", async () => {
  const t = await seeded();
  await expect(
    t.query(api.scenarios.simulateScenario, {
      scenario: scenario({
        targets: [
          {
            metricKey: "bogus-metric",
            value: 1,
            unit: "currency",
            period: "2027-01",
            informationClass: "inferred",
          },
        ],
      } as unknown as Partial<Scenario>),
      periodStart: OCT.periodStart,
      periodEnd: OCT.periodEnd,
    }),
  ).rejects.toThrow();
});

test("simulateScenario: capacity constraint marks the scenario infeasible", async () => {
  const t = await seeded();
  const report = await t.query(api.scenarios.simulateScenario, {
    scenario: scenario({
      interventions: [],
      constraints: [
        {
          kind: "capacity",
          description: "At most 10 orders per period",
          bound: 10,
          metricKey: "orders",
        },
      ],
    }),
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  });

  expect(report.feasibility.feasible).toBe(false);
  const capacity = report.feasibility.violations.find(
    (v) => v.kind === "capacity",
  );
  expect(capacity?.status).toBe("violated");
  expect(capacity?.observed).toBeGreaterThan(10);
});

test("simulateScenario: supply (stockout) ceiling can be violated", async () => {
  const t = await seeded();
  const report = await t.query(api.scenarios.simulateScenario, {
    scenario: scenario({
      interventions: [],
      constraints: [
        {
          kind: "supply",
          description: "Stockout rate at most 5%",
          bound: 5,
          metricKey: "stockoutRate",
        },
      ],
    }),
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  });

  const supply = report.feasibility.violations.find((v) => v.kind === "supply");
  expect(supply?.status).toBe("violated");
  expect(report.feasibility.feasible).toBe(false);
});

test("simulateScenario: budget constraints are surfaced as assumed / not assessed", async () => {
  const t = await seeded();
  const report = await t.query(api.scenarios.simulateScenario, {
    scenario: scenario({
      interventions: [],
      constraints: [
        {
          kind: "budget",
          description: "Marketing spend under $200k",
          bound: 200000,
        },
      ],
    }),
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  });

  const budget = report.feasibility.violations.find((v) => v.kind === "budget");
  expect(budget?.status).toBe("not-assessed");
  expect(report.feasibility.feasible).toBe(true);
});

test("simulateScenario: sensitivity off disables risk and sensitivity", async () => {
  const t = await seeded();
  const report = await t.query(api.scenarios.simulateScenario, {
    scenario: scenario(),
    sensitivityMode: "off",
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  });

  expect(report.sensitivity).toBeNull();
  expect(report.risk).toBeNull();
});

test("simulateScenario: determinism — identical inputs produce identical outputs", async () => {
  const t = await seeded();
  const args = {
    scenario: scenario(),
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  };
  const a = await t.query(api.scenarios.simulateScenario, args);
  const b = await t.query(api.scenarios.simulateScenario, args);
  expect(a).toEqual(b);
});

test("compareScenarios: ranks scenarios by revenue and reports impacts", async () => {
  const t = await seeded();
  const growth = scenario({ name: "Growth", interventions: [{ name: "Demand growth", description: "5% demand", parameters: { demandGrowthPerPeriod: 1.05 }, informationClass: "assumed" }] });
  const decline = scenario({ name: "Decline", interventions: [{ name: "Demand decline", description: "10% demand drop", parameters: { demandGrowthPerPeriod: 0.9 }, informationClass: "assumed" }] });

  const report = await t.query(api.scenarios.compareScenariosQuery, {
    scenarios: [growth, decline],
    orderingMetricKey: "revenue",
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  });

  expect(report.scenarios).toHaveLength(2);
  expect(report.orderingMetricKey).toBe("revenue");
  const byId = new Map(report.scenarios.map((s) => [s.scenarioId, s]));
  const growthImpact = byId.get("scenario-1");
  const declineImpact = byId.get("scenario-2");
  expect(growthImpact).toBeDefined();
  expect(declineImpact).toBeDefined();
  expect(growthImpact!.rank).toBe(1);
  expect(declineImpact!.rank).toBe(2);
  expect(growthImpact!.revenueImpact).toBeGreaterThan(0);
  expect(declineImpact!.revenueImpact).toBeLessThan(0);
  expect(growthImpact!.riskScore).toBeGreaterThanOrEqual(0);
  expect(report.baseCase.simulation.totals.revenue).toBeGreaterThan(0);
});

test("compareScenarios: rejects scenarios with different time horizons", async () => {
  const t = await seeded();
  const short = scenario({ name: "Short", timeHorizon: { value: 3, unit: "months" } });
  const long = scenario({ name: "Long", timeHorizon: { value: 6, unit: "months" } });

  await expect(
    t.query(api.scenarios.compareScenariosQuery, {
      scenarios: [short, long],
      periodStart: OCT.periodStart,
      periodEnd: OCT.periodEnd,
    }),
  ).rejects.toThrow(/same time horizon/);
});