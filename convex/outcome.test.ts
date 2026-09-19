/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import {
  computePredictionError,
  aggregateCalibration,
  computeBias,
  resolveOutcomeWindow,
  type OutcomeTotals,
  type LearningRecord,
} from "../src/domain/outcome.js";
import type { SimulationTotals } from "../src/domain/simulation/index.js";
import type { Scenario } from "../src/domain/scenarios.js";

const modules = import.meta.glob("./**/*.ts");

function month(y: number, m: number): { periodStart: number; periodEnd: number } {
  return {
    periodStart: Date.UTC(y, m - 1, 1),
    periodEnd: Date.UTC(y, m, 1),
  };
}

function scenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    name: "Growth",
    baseline: { description: "Observed baseline" },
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
    validity: "Holds while demand grows 5% per month.",
    ...overrides,
  };
}

function decisionInput(overrides: Record<string, unknown> = {}) {
  return {
    decision: "Launch the demand growth program",
    rationale: "5% monthly demand growth improves horizon revenue within capacity.",
    confidence: "medium" as const,
    origin: "analyst-1",
    scenario: scenario(),
    assumptions: [],
    risks: [],
    ...overrides,
  };
}

async function seeded() {
  const t = convexTest(schema, modules);
  await t.mutation(api.seed.seed, {});
  return t;
}

const EXPECTED_TOTALS: SimulationTotals = {
  revenue: 100000,
  grossMargin: 50000,
  unitsSold: 300,
  orders: 60,
  grossMarginPercent: 50,
  finalCustomerCount: 150,
  finalChurnRate: 10,
  averageStockoutRate: 5,
  averageAvailability: 90,
};

const ACTUAL_TOTALS: OutcomeTotals = {
  revenue: 120000,
  grossMargin: 60000,
  unitsSold: 320,
  orders: 64,
  grossMarginPercent: 50,
  finalCustomerCount: 145,
  finalChurnRate: 16,
  averageStockoutRate: 8,
  averageAvailability: 85,
};

test("computePredictionError: deterministic, unit-aware, inferred", () => {
  const { errors, policy } = computePredictionError(EXPECTED_TOTALS, ACTUAL_TOTALS);

  expect(policy.informationClass).toBe("assumed");
  const byKey = new Map(errors.map((e) => [e.metricKey, e]));

  const revenue = byKey.get("revenue");
  expect(revenue?.absoluteError).toBe(20000);
  expect(revenue?.percentError).toBeCloseTo(20);
  expect(revenue?.direction).toBe("over");
  expect(revenue?.informationClass).toBe("inferred");

  const churn = byKey.get("churnRate");
  expect(churn?.pointsError).toBe(6);
  expect(churn?.percentError).toBeNull();
  expect(churn?.direction).toBe("over");

  const availability = byKey.get("inventoryAvailability");
  expect(availability?.pointsError).toBe(-5);
  expect(availability?.direction).toBe("under");

  const aov = byKey.get("averageOrderValue");
  expect(aov?.expectedValue).toBeCloseTo(100000 / 60);
  expect(aov?.actualValue).toBeCloseTo(120000 / 64);
});

test("computePredictionError: identical inputs produce identical outputs", () => {
  const a = computePredictionError(EXPECTED_TOTALS, ACTUAL_TOTALS);
  const b = computePredictionError(EXPECTED_TOTALS, ACTUAL_TOTALS);
  expect(a).toEqual(b);
});

test("resolveOutcomeWindow: spans the horizon after the baseline period", () => {
  const may1 = Date.UTC(2026, 4, 1);
  const window = resolveOutcomeWindow(may1, { value: 6, unit: "months" });
  expect(window).not.toBeNull();
  expect(window?.start).toBe(may1);
  expect(window?.end).toBe(Date.UTC(2026, 10, 1));
  expect(window?.label).toBe("2026-05 to 2026-10");
  expect(resolveOutcomeWindow(null, { value: 6, unit: "months" })).toBeNull();
});

test("aggregateCalibration: aggregates bias across outcomes deterministically", () => {
  const aErrors = computePredictionError(EXPECTED_TOTALS, ACTUAL_TOTALS);
  const recordA: LearningRecord = {
    outcomeId: "outcome-a",
    decisionId: "decision-a",
    informationClass: "inferred",
    bias: computeBias(aErrors.errors),
    lessons: [],
    createdAt: 1,
  };
  const bErrors = computePredictionError(EXPECTED_TOTALS, ACTUAL_TOTALS);
  const recordB: LearningRecord = {
    outcomeId: "outcome-b",
    decisionId: "decision-b",
    informationClass: "inferred",
    bias: computeBias(bErrors.errors),
    lessons: [],
    createdAt: 2,
  };

  const summary = aggregateCalibration([recordA, recordB]);
  expect(summary.totalOutcomes).toBe(2);
  expect(summary.byMetric.revenue?.count).toBe(2);
  expect(summary.byMetric.revenue?.meanPercentError).toBeCloseTo(20);
  expect(summary.byMetric.revenue?.direction).toBe("over");
  expect(summary.informationClass).toBe("inferred");
  expect(aggregateCalibration([]).totalOutcomes).toBe(0);
});

test("measureOutcome: available for a decision with a fully elapsed horizon", async () => {
  const t = await seeded();
  const apr = month(2026, 4);
  const stored = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: apr.periodStart,
    periodEnd: apr.periodEnd,
  });

  const result = await t.query(api.outcomes.measureOutcome, {
    decisionId: stored._id,
  });
  if (result.status === "pending") {
    throw new Error(`expected available outcome, got pending: ${result.reason}`);
  }
  const outcome = result.outcome;
  expect(outcome.outcomeWindow.label).toBe("2026-05 to 2026-10");
  expect(outcome.actualInformationClass).toBe("observed");
  expect(outcome.errorInformationClass).toBe("inferred");
  expect(outcome.actualMetrics.revenue.informationClass).toBe("observed");
  for (const error of outcome.predictionError.errors) {
    expect(error.informationClass).toBe("inferred");
  }
  expect(outcome.predictionError.errors).toHaveLength(10);
});

test("measureOutcome: deterministic across identical calls", async () => {
  const t = await seeded();
  const apr = month(2026, 4);
  const stored = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: apr.periodStart,
    periodEnd: apr.periodEnd,
  });

  const a = await t.query(api.outcomes.measureOutcome, { decisionId: stored._id });
  const b = await t.query(api.outcomes.measureOutcome, { decisionId: stored._id });
  expect(a).toEqual(b);
});

test("measureOutcome: pending for a future horizon (no fabrication)", async () => {
  const t = await seeded();
  const oct = month(2026, 10);
  const stored = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: oct.periodStart,
    periodEnd: oct.periodEnd,
  });

  const result = await t.query(api.outcomes.measureOutcome, {
    decisionId: stored._id,
  });
  expect(result.status).toBe("pending");
});

test("recordOutcome: persists outcome + learning, rejects pending and duplicates", async () => {
  const t = await seeded();
  const apr = month(2026, 4);
  const stored = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: apr.periodStart,
    periodEnd: apr.periodEnd,
  });

  const recorded = await t.mutation(api.outcomes.recordOutcome, {
    decisionId: stored._id,
    origin: "analyst-1",
    lessons: ["Demand outperformed expectations."],
  });
  expect(recorded.outcome.actualInformationClass).toBe("observed");
  expect(recorded.outcome.predictionError.errors[0]?.informationClass).toBe("inferred");
  expect(recorded.outcome.predictionError.policy.informationClass).toBe("assumed");
  expect(recorded.learning.informationClass).toBe("inferred");
  expect(recorded.learning.bias).toHaveLength(10);
  expect(recorded.learning.lessons).toEqual(["Demand outperformed expectations."]);

  await expect(
    t.mutation(api.outcomes.recordOutcome, {
      decisionId: stored._id,
      origin: "analyst-1",
    }),
  ).rejects.toThrow(/already recorded/);

  const oct = month(2026, 10);
  const future = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: oct.periodStart,
    periodEnd: oct.periodEnd,
  });
  await expect(
    t.mutation(api.outcomes.recordOutcome, {
      decisionId: future._id,
      origin: "analyst-1",
    }),
  ).rejects.toThrow(/not available/);
});

test("getOutcome returns the stored outcome and learning record", async () => {
  const t = await seeded();
  const apr = month(2026, 4);
  const stored = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: apr.periodStart,
    periodEnd: apr.periodEnd,
  });
  await t.mutation(api.outcomes.recordOutcome, {
    decisionId: stored._id,
    origin: "analyst-1",
  });

  const result = await t.query(api.outcomes.getOutcome, {
    decisionId: stored._id,
  });
  expect(result?.outcome.decisionId).toBe(stored._id);
  expect(result?.learning).not.toBeNull();
  expect(result?.learning?.decisionId).toBe(stored._id);
});

test("calibrationSummary aggregates recorded outcomes on demand", async () => {
  const t = await seeded();
  const apr = month(2026, 4);
  const mar = month(2026, 3);

  const a = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: apr.periodStart,
    periodEnd: apr.periodEnd,
  });
  const b = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: mar.periodStart,
    periodEnd: mar.periodEnd,
  });

  await t.mutation(api.outcomes.recordOutcome, {
    decisionId: a._id,
    origin: "analyst-1",
  });
  await t.mutation(api.outcomes.recordOutcome, {
    decisionId: b._id,
    origin: "analyst-1",
  });

  const summary = await t.query(api.outcomes.calibrationSummary, {});
  expect(summary.totalOutcomes).toBe(2);
  expect(summary.byMetric.revenue?.count).toBe(2);
  expect(summary.informationClass).toBe("inferred");
});

test("decision audit trail is preserved by the outcome layer", async () => {
  const t = await seeded();
  const apr = month(2026, 4);
  const stored = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: apr.periodStart,
    periodEnd: apr.periodEnd,
  });
  await t.mutation(api.outcomes.recordOutcome, {
    decisionId: stored._id,
    origin: "analyst-1",
  });

  const fetched = await t.query(api.decisions.getDecision, {
    decisionId: stored._id,
  });
  expect(fetched?.expectedMetrics.totals).toEqual(stored.expectedMetrics.totals);
});