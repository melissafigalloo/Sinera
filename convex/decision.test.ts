/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import {
  scenarioFingerprint,
  validateDecision,
  type Confidence,
} from "../src/domain/decision.js";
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

function decisionInput(overrides: Record<string, unknown> = {}) {
  return {
    decision: "Launch the demand growth program",
    rationale: "5% monthly demand growth improves horizon revenue within capacity.",
    confidence: "medium" as Confidence,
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

test("validateDecision: rejects empty decision, bad confidence, and invalid scenarios", () => {
  expect(validateDecision(decisionInput()).isValid).toBe(true);

  const empty = validateDecision(
    decisionInput({ decision: "   " }),
  );
  expect(empty.isValid).toBe(false);
  expect(empty.errors.some((e) => e.includes("decision"))).toBe(true);

  const badConfidence = validateDecision(
    decisionInput({ confidence: "certain" }),
  );
  expect(badConfidence.isValid).toBe(false);

  const invalidScenario = validateDecision(
    decisionInput({
      scenario: scenario({
        successMetrics: ["not-a-metric"],
      } as unknown as Partial<Scenario>),
    }),
  );
  expect(invalidScenario.isValid).toBe(false);
});

test("scenarioFingerprint: deterministic and distinguishes scenarios", () => {
  const a = scenario();
  const b = scenario();
  expect(scenarioFingerprint(a)).toBe(scenarioFingerprint(b));
  expect(scenarioFingerprint(a)).toMatch(/^scn-[0-9a-f]{8}$/);

  const different = scenario({
    interventions: [
      { name: "Slow growth", description: "2% growth", parameters: { demandGrowthPerPeriod: 1.02 }, informationClass: "assumed" },
    ],
  });
  expect(scenarioFingerprint(a)).not.toBe(scenarioFingerprint(different));
});

test("recordDecision: stores a decision with preserved information classes", async () => {
  const t = await seeded();
  const stored = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  });

  expect(stored._id).toBeTruthy();
  expect(stored._creationTime).toBeGreaterThan(0);
  expect(stored.decision).toBe("Launch the demand growth program");
  expect(stored.confidence).toBe("medium");
  expect(stored.origin).toBe("analyst-1");
  expect(stored.scenarioFingerprint).toMatch(/^scn-/);
  expect(stored.scenario.name).toBe("Growth");
  expect(stored.expectedMetrics.baselineInformationClass).toBe("observed");
  expect(stored.expectedMetrics.totalsInformationClass).toBe("simulated");
  expect(stored.expectedMetrics.baseline.revenue.informationClass).toBe("observed");
  expect(stored.expectedMetrics.riskScore?.informationClass).toBe("inferred");
  expect(stored.expectedMetrics.feasibility.feasible).toBe(true);
  expect(stored.expectedMetrics.totals.revenue).toBeGreaterThan(0);
});

test("recordDecision: expected metrics are deterministic and match simulateScenario", async () => {
  const t = await seeded();
  const args = {
    decision: decisionInput(),
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  };
  const a = await t.mutation(api.decisions.recordDecision, args);
  const b = await t.mutation(api.decisions.recordDecision, args);

  expect(a._id).not.toBe(b._id);
  expect(a.expectedMetrics.totals).toEqual(b.expectedMetrics.totals);
  expect(a.expectedMetrics.riskScore).toEqual(b.expectedMetrics.riskScore);

  const sim = await t.query(api.scenarios.simulateScenario, {
    scenario: scenario(),
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  });
  expect(a.expectedMetrics.totals).toEqual(sim.simulation.totals);
});

test("recordDecision: rejects invalid decision input", async () => {
  const t = await seeded();

  await expect(
    t.mutation(api.decisions.recordDecision, {
      decision: decisionInput({ rationale: "  " }),
      periodStart: OCT.periodStart,
      periodEnd: OCT.periodEnd,
    }),
  ).rejects.toThrow();

  await expect(
    t.mutation(api.decisions.recordDecision, {
      decision: decisionInput({ confidence: "certain" }),
      periodStart: OCT.periodStart,
      periodEnd: OCT.periodEnd,
    }),
  ).rejects.toThrow();

  await expect(
    t.mutation(api.decisions.recordDecision, {
      decision: decisionInput({
        scenario: scenario({ successMetrics: [] }),
      }),
      periodStart: OCT.periodStart,
      periodEnd: OCT.periodEnd,
    }),
  ).rejects.toThrow();
});

test("recordDecision: amendments link to an existing decision and invalid links are rejected", async () => {
  const t = await seeded();
  const first = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  });

  const amended = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput({
      decision: "Revised demand program",
      amendsDecisionId: first._id,
    }),
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  });
  expect(amended.amendsDecisionId).toBe(first._id);

  await expect(
    t.mutation(api.decisions.recordDecision, {
      decision: decisionInput({ amendsDecisionId: "not-an-id" }),
      periodStart: OCT.periodStart,
      periodEnd: OCT.periodEnd,
    }),
  ).rejects.toThrow();
});

test("getDecision returns the stored record", async () => {
  const t = await seeded();
  const stored = await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput(),
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  });

  const fetched = await t.query(api.decisions.getDecision, {
    decisionId: stored._id,
  });
  expect(fetched?._id).toBe(stored._id);
  expect(fetched?.decision).toBe("Launch the demand growth program");
});

test("listDecisions: paginates newest-first and filters by origin and confidence", async () => {
  const t = await seeded();
  const base = {
    periodStart: OCT.periodStart,
    periodEnd: OCT.periodEnd,
  };
  await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput({ origin: "analyst-1", confidence: "high" }),
    ...base,
  });
  await t.mutation(api.decisions.recordDecision, {
    decision: decisionInput({ origin: "agent-1", confidence: "low" }),
    ...base,
  });

  const all = await t.query(api.decisions.listDecisions, {
    paginationOpts: { numItems: 10, cursor: null },
  });
  expect(all.page).toHaveLength(2);
  expect(all.page[0]?.origin).toBe("agent-1");
  expect(all.page[1]?.origin).toBe("analyst-1");

  const byOrigin = await t.query(api.decisions.listDecisions, {
    paginationOpts: { numItems: 10, cursor: null },
    origin: "analyst-1",
  });
  expect(byOrigin.page).toHaveLength(1);
  expect(byOrigin.page[0]?.confidence).toBe("high");

  const byConfidence = await t.query(api.decisions.listDecisions, {
    paginationOpts: { numItems: 10, cursor: null },
    confidence: "low",
  });
  expect(byConfidence.page).toHaveLength(1);
  expect(byConfidence.page[0]?.origin).toBe("agent-1");
});