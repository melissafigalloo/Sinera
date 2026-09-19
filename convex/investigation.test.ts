/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const STRUCTURAL_FINGERPRINTS = [
  "price-change",
  "inventory-shortage",
  "churn-cohort",
  "demand-decline",
] as const;

function month(y: number, m: number): { periodStart: number; periodEnd: number } {
  return {
    periodStart: Date.UTC(y, m - 1, 1),
    periodEnd: Date.UTC(y, m, 1),
  };
}

async function seeded() {
  const t = convexTest(schema, modules);
  await t.mutation(api.seed.seed, {});
  return t;
}

test("July price increase: detects price-change fingerprint and ranks it first", async () => {
  const t = await seeded();
  const { periodStart, periodEnd } = month(2026, 7);
  const result = await t.query(api.analytics.investigation.investigateSignal, {
    signalMetricKey: "grossMarginPercent",
    periodStart,
    periodEnd,
  });

  const priceChange = result.evidence.fingerprints.find(
    (f) => f.fingerprintKey === "price-change",
  );
  expect(priceChange?.detected).toBe(true);
  expect(priceChange?.strength).toBeGreaterThan(0.3);
  expect(result.hypotheses.some((h) => h.hypothesisId === "price-increase")).toBe(true);
  expect(result.hypotheses[0]?.hypothesisId).toBe("price-increase");
});

test("July price increase: per-SKU steps match the ground truth", async () => {
  const t = await seeded();
  const { periodStart, periodEnd } = month(2026, 7);
  const result = await t.query(api.analytics.investigation.investigateSignal, {
    signalMetricKey: "grossMarginPercent",
    periodStart,
    periodEnd,
  });

  const priceChange = result.evidence.fingerprints.find(
    (f) => f.fingerprintKey === "price-change",
  );
  expect(priceChange?.detected).toBe(true);
  const skus = typeof priceChange?.details.skus === "string" ? priceChange.details.skus : "";
  expect(skus).toContain("HW-POS");
  expect(skus).toContain("PR-INTEG");
  expect(skus).toContain("SW-STARTER");
  expect(result.evidence.decomposition).not.toBeNull();
});

test("August inventory shortage: detects inventory-shortage fingerprint", async () => {
  const t = await seeded();
  const { periodStart, periodEnd } = month(2026, 8);
  const result = await t.query(api.analytics.investigation.investigateSignal, {
    signalMetricKey: "stockoutRate",
    periodStart,
    periodEnd,
  });

  const shortage = result.evidence.fingerprints.find(
    (f) => f.fingerprintKey === "inventory-shortage",
  );
  expect(shortage?.detected).toBe(true);
  const affectedSkus =
    typeof shortage?.details.affectedSkus === "string"
      ? shortage.details.affectedSkus
      : "";
  expect(affectedSkus).toContain("HW-POS");
  expect(affectedSkus).toContain("CN-ROLL");
  expect(result.hypotheses[0]?.hypothesisId).toBe("inventory-shortage");
});

test("September churn: detects churn-cohort fingerprint with the ground-truth cohort", async () => {
  const t = await seeded();
  const { periodStart, periodEnd } = month(2026, 9);
  const result = await t.query(api.analytics.investigation.investigateSignal, {
    signalMetricKey: "churnRate",
    periodStart,
    periodEnd,
  });

  const churn = result.evidence.fingerprints.find(
    (f) => f.fingerprintKey === "churn-cohort",
  );
  expect(churn?.detected).toBe(true);
  // Ground truth: 17 customers last ordered in August (newly inactive in September).
  expect(churn?.details.newlyInactive).toBe(17);
  expect(result.hypotheses[0]?.hypothesisId).toBe("customer-churn");
});

test("October revenue decline: detects demand-decline fingerprint", async () => {
  const t = await seeded();
  const { periodStart, periodEnd } = month(2026, 10);
  const result = await t.query(api.analytics.investigation.investigateSignal, {
    signalMetricKey: "revenue",
    periodStart,
    periodEnd,
  });

  const decline = result.evidence.fingerprints.find(
    (f) => f.fingerprintKey === "demand-decline",
  );
  expect(decline?.detected).toBe(true);
  const ordersRatio =
    typeof decline?.details.ordersRatio === "number"
      ? decline.details.ordersRatio
      : 1;
  expect(ordersRatio).toBeLessThan(0.75);
  expect(result.hypotheses[0]?.hypothesisId).toBe("demand-decline");
});

test("baseline months: no structural fingerprints (low false positives)", async () => {
  const t = await seeded();
  const { periodStart, periodEnd } = month(2026, 3);
  const result = await t.query(api.analytics.investigation.investigateSignal, {
    signalMetricKey: "revenue",
    periodStart,
    periodEnd,
  });

  for (const key of STRUCTURAL_FINGERPRINTS) {
    const fingerprint = result.evidence.fingerprints.find((f) => f.fingerprintKey === key);
    expect(fingerprint?.detected, `expected ${key} to be undetected in the baseline`).toBe(false);
  }
});

test("empty scope: no fabricated structural cause", async () => {
  const t = await seeded();
  const { periodStart, periodEnd } = month(2026, 8);
  const result = await t.query(api.analytics.investigation.investigateSignal, {
    signalMetricKey: "revenue",
    periodStart,
    periodEnd,
    region: "latin-america",
  });

  for (const key of STRUCTURAL_FINGERPRINTS) {
    const fingerprint = result.evidence.fingerprints.find((f) => f.fingerprintKey === key);
    expect(fingerprint?.detected, `expected ${key} to be undetected with no data`).toBe(false);
  }
  expect(result.hypotheses[0]?.hypothesisId).toBe("no-structural-cause");
});

test("determinism: two identical runs produce identical output", async () => {
  const t = await seeded();
  const { periodStart, periodEnd } = month(2026, 10);
  const args = { signalMetricKey: "revenue", periodStart, periodEnd };
  const a = await t.query(api.analytics.investigation.investigateSignal, args);
  const b = await t.query(api.analytics.investigation.investigateSignal, args);
  expect(a).toEqual(b);
});

test("information-class discipline: hypotheses are inferred, evidence is sourced", async () => {
  const t = await seeded();
  const { periodStart, periodEnd } = month(2026, 8);
  const result = await t.query(api.analytics.investigation.investigateSignal, {
    signalMetricKey: "stockoutRate",
    periodStart,
    periodEnd,
  });

  expect(result.causalityNote.length).toBeGreaterThan(0);
  for (const hypothesis of result.hypotheses) {
    expect(hypothesis.informationClass).toBe("inferred");
  }
  for (const fingerprint of result.evidence.fingerprints) {
    expect(fingerprint.source.length).toBeGreaterThan(0);
  }
  expect(result.policy.informationClass).toBe("assumed");
});