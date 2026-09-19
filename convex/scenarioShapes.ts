/**
 * Shared Convex validators for SINERA scenario and decision shapes.
 *
 * These validators are reused by the scenario queries (convex/scenarios.ts),
 * the decision queries (convex/decisions.ts), and the decisions table schema
 * (convex/schema.ts) so shape definitions live in exactly one place.
 */

import { v } from "convex/values";

export const timeUnitShape = v.union(
  v.literal("days"),
  v.literal("weeks"),
  v.literal("months"),
  v.literal("quarters"),
  v.literal("years"),
);

export const informationClassShape = v.union(
  v.literal("observed"),
  v.literal("inferred"),
  v.literal("assumed"),
  v.literal("simulated"),
  v.literal("recommended"),
);

export const severityShape = v.union(
  v.literal("low"),
  v.literal("medium"),
  v.literal("high"),
);

export const horizonShape = v.object({
  value: v.number(),
  unit: timeUnitShape,
});

export const assumptionShape = v.object({
  id: v.string(),
  statement: v.string(),
  informationClass: informationClassShape,
  parameter: v.optional(v.string()),
  value: v.optional(v.union(v.string(), v.number())),
});

export const constraintShape = v.object({
  kind: v.union(
    v.literal("capacity"),
    v.literal("budget"),
    v.literal("time"),
    v.literal("policy"),
    v.literal("supply"),
    v.literal("other"),
  ),
  description: v.string(),
  bound: v.optional(v.number()),
  metricKey: v.optional(v.string()),
  parameter: v.optional(v.string()),
});

export const interventionShape = v.object({
  name: v.string(),
  description: v.string(),
  parameters: v.record(
    v.string(),
    v.union(v.string(), v.number(), v.boolean(), v.null()),
  ),
  informationClass: informationClassShape,
});

export const targetShape = v.object({
  metricKey: v.string(),
  value: v.number(),
  unit: v.string(),
  period: v.string(),
  informationClass: informationClassShape,
});

export const riskShape = v.object({
  id: v.string(),
  description: v.string(),
  metricKey: v.string(),
  likelihood: severityShape,
  impact: severityShape,
  sensitivity: severityShape,
});

export const scenarioBaselineShape = v.object({
  description: v.string(),
});

export const scenarioShape = v.object({
  name: v.string(),
  baseline: scenarioBaselineShape,
  interventions: v.array(interventionShape),
  targets: v.array(targetShape),
  timeHorizon: horizonShape,
  assumptions: v.array(assumptionShape),
  constraints: v.array(constraintShape),
  successMetrics: v.array(v.string()),
  riskMetrics: v.array(v.string()),
  risks: v.array(riskShape),
  validity: v.string(),
});

export const sensitivityModeShape = v.union(
  v.literal("off"),
  v.literal("top"),
  v.literal("full"),
);

/** A single metric value (unit, information class, period, source). */
export const metricValueShape = v.object({
  value: v.number(),
  unit: v.string(),
  informationClass: informationClassShape,
  period: v.string(),
  source: v.optional(v.string()),
});

/** The ten canonical core metrics. */
export const metricsShape = v.object({
  revenue: metricValueShape,
  orders: metricValueShape,
  unitsSold: metricValueShape,
  averageOrderValue: metricValueShape,
  grossMargin: metricValueShape,
  grossMarginPercent: metricValueShape,
  customerCount: metricValueShape,
  churnRate: metricValueShape,
  inventoryAvailability: metricValueShape,
  stockoutRate: metricValueShape,
});

/** Simulated horizon totals. */
export const totalsShape = v.object({
  revenue: v.number(),
  grossMargin: v.number(),
  unitsSold: v.number(),
  orders: v.number(),
  grossMarginPercent: v.number(),
  finalCustomerCount: v.number(),
  finalChurnRate: v.number(),
  averageStockoutRate: v.number(),
  averageAvailability: v.number(),
});

/** The inferred risk score (always informationClass "inferred"). */
export const riskScoreShape = v.object({
  score: v.number(),
  sensitivityRisk: v.number(),
  constraintRisk: v.number(),
  operationalRisk: v.number(),
  informationClass: v.literal("inferred"),
  source: v.string(),
});

export const constraintStatusShape = v.union(
  v.literal("ok"),
  v.literal("violated"),
  v.literal("not-assessed"),
);

export const constraintViolationShape = v.object({
  constraintIndex: v.number(),
  kind: v.string(),
  description: v.string(),
  status: constraintStatusShape,
  bound: v.union(v.number(), v.null()),
  observed: v.union(v.number(), v.null()),
  note: v.union(v.string(), v.null()),
});

export const feasibilityShape = v.object({
  feasible: v.boolean(),
  violations: v.array(constraintViolationShape),
});

export const errorDirectionShape = v.union(
  v.literal("over"),
  v.literal("under"),
  v.literal("on-target"),
);

/** One metric's prediction error (actual observed vs expected simulated). */
export const metricErrorShape = v.object({
  metricKey: v.string(),
  expectedValue: v.number(),
  actualValue: v.number(),
  absoluteError: v.number(),
  percentError: v.union(v.number(), v.null()),
  pointsError: v.union(v.number(), v.null()),
  direction: errorDirectionShape,
  informationClass: v.literal("inferred"),
  source: v.string(),
});

export const outcomePolicyShape = v.object({
  onTargetPercent: v.number(),
  onTargetPoints: v.number(),
  informationClass: v.literal("assumed"),
});

/** The deterministic prediction error for one outcome. */
export const predictionErrorShape = v.object({
  errors: v.array(metricErrorShape),
  policy: outcomePolicyShape,
});

/** A per-metric bias estimate (inferred). */
export const biasShape = v.object({
  metricKey: v.string(),
  meanPercentError: v.union(v.number(), v.null()),
  meanPointsError: v.union(v.number(), v.null()),
  count: v.number(),
  direction: v.union(errorDirectionShape, v.null()),
  informationClass: v.literal("inferred"),
});