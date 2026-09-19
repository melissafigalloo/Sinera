/**
 * SINERA MCP server.
 *
 * Exposes controlled, read-only capabilities to agents. This first tool,
 * get_business_state, returns a deterministic snapshot of the current
 * business state computed by the Convex backend (convex/analytics/state.ts).
 *
 * The server is a thin proxy: it never touches the database directly. It
 * calls the deployed Convex query through a typed FunctionReference, keeping
 * all business-critical calculations deterministic in the Convex runtime.
 */

import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { ConvexClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

const REGIONS = [
  "north-america",
  "europe",
  "asia-pacific",
  "latin-america",
  "middle-east-africa",
] as const;
const CHANNELS = [
  "direct",
  "retail",
  "wholesale",
  "partner",
  "online",
  "marketplace",
] as const;
const CATEGORIES = [
  "software-subscription",
  "hardware",
  "consumables",
  "services",
  "premium",
] as const;
const SEGMENTS = [
  "enterprise",
  "mid-market",
  "smb",
  "startup",
  "individual",
] as const;

type Region = (typeof REGIONS)[number];
type Channel = (typeof CHANNELS)[number];
type Category = (typeof CATEGORIES)[number];
type Segment = (typeof SEGMENTS)[number];

/** Arguments accepted by the get_business_state tool (all optional). */
type BusinessStateArgs = {
  periodStart?: number;
  periodEnd?: number;
  region?: Region;
  channel?: Channel;
  category?: Category;
  segment?: Segment;
};

const metricValueSchema = z.object({
  value: z.number(),
  unit: z.enum(["currency", "count", "units", "ratio", "percentage", "rate"]),
  informationClass: z.enum([
    "observed",
    "inferred",
    "assumed",
    "simulated",
    "recommended",
  ]),
  period: z.string(),
  source: z.string().optional(),
});

const businessStateOutputSchema = z.object({
  period: z.object({
    label: z.string(),
    periodStart: z.number().nullable(),
    periodEnd: z.number().nullable(),
  }),
  scope: z.object({
    region: z.string().nullable(),
    channel: z.string().nullable(),
    category: z.string().nullable(),
    segment: z.string().nullable(),
  }),
  freshness: z.object({
    lastOrderTimestamp: z.number().nullable(),
    dataThroughMonth: z.string().nullable(),
  }),
  metrics: z.object({
    revenue: metricValueSchema,
    orders: metricValueSchema,
    unitsSold: metricValueSchema,
    averageOrderValue: metricValueSchema,
    grossMargin: metricValueSchema,
    grossMarginPercent: metricValueSchema,
    customerCount: metricValueSchema,
    churnRate: metricValueSchema,
    inventoryAvailability: metricValueSchema,
    stockoutRate: metricValueSchema,
  }),
});

type BusinessStateOutput = z.infer<typeof businessStateOutputSchema>;

/** Arguments accepted by the detect_business_signals tool. */
type SignalAnalysisArgs = BusinessStateArgs & { lookbackPeriods?: number };

const signalSchema = z.object({
  id: z.string(),
  metricKey: z.string(),
  metricLabel: z.string(),
  unit: z.string(),
  period: z.string(),
  previousPeriod: z.string().nullable(),
  baseValue: z.number(),
  currentValue: z.number(),
  absoluteChange: z.number(),
  percentChange: z.number().nullable(),
  direction: z.enum(["up", "down", "flat"]),
  severity: z.enum(["low", "medium", "high"]),
  informationClass: z.literal("inferred"),
  basis: z.enum(["period-over-period", "vs-window-baseline"]),
  source: z.string(),
  underlyingInformationClass: z.string(),
});

const signalsOutputSchema = z.object({
  period: z.object({
    label: z.string(),
    periodStart: z.number().nullable(),
    periodEnd: z.number().nullable(),
  }),
  scope: z.object({
    region: z.string().nullable(),
    channel: z.string().nullable(),
    category: z.string().nullable(),
    segment: z.string().nullable(),
  }),
  freshness: z.object({
    lastOrderTimestamp: z.number().nullable(),
    dataThroughMonth: z.string().nullable(),
  }),
  series: z.array(
    z.object({ period: z.string(), metrics: businessStateOutputSchema.shape.metrics }),
  ),
  signals: z.array(signalSchema),
  policy: z.object({
    lookbackPeriods: z.number(),
    mediumPercentChange: z.number(),
    highPercentChange: z.number(),
    mediumPointsChange: z.number(),
    highPointsChange: z.number(),
    minAbsoluteChange: z.number(),
    informationClass: z.literal("assumed"),
  }),
  summary: z.string(),
});

type SignalAnalysisOutput = z.infer<typeof signalsOutputSchema>;

const fingerprintKeySchema = z.enum([
  "price-change",
  "inventory-shortage",
  "churn-cohort",
  "demand-decline",
  "mix-shift",
  "scope-artifact",
]);

const severitySchema = z.enum(["low", "medium", "high"]);
const informationClassSchema = z.enum([
  "observed",
  "inferred",
  "assumed",
  "simulated",
  "recommended",
]);

const driverContributionSchema = z.object({
  label: z.string(),
  contribution: z.number(),
  share: z.number(),
});

const decompositionFactorSchema = z.object({
  label: z.string(),
  currentValue: z.number(),
  previousValue: z.number().nullable(),
  change: z.number().nullable(),
  unit: z.enum(["currency", "count", "units", "ratio", "percentage", "rate"]),
  informationClass: informationClassSchema,
});

const decompositionSchema = z.object({
  metricKey: z.string(),
  formula: z.string(),
  currentPeriod: z.string(),
  previousPeriod: z.string().nullable(),
  currentValue: z.number(),
  previousValue: z.number().nullable(),
  change: z.number(),
  percentChange: z.number().nullable(),
  factors: z.array(decompositionFactorSchema),
  drivers: z.array(driverContributionSchema).nullable(),
});

const evidenceSliceSchema = z.object({
  scope: z.object({
    region: z.string().nullable(),
    channel: z.string().nullable(),
    category: z.string().nullable(),
    segment: z.string().nullable(),
  }),
  metrics: businessStateOutputSchema.shape.metrics,
});

const seriesEntrySchema = z.object({
  period: z.string(),
  metrics: businessStateOutputSchema.shape.metrics,
});

const fingerprintSchema = z.object({
  fingerprintKey: fingerprintKeySchema,
  detected: z.boolean(),
  strength: z.number(),
  label: z.string(),
  description: z.string(),
  informationClass: informationClassSchema,
  source: z.string(),
  details: z.record(z.string(), z.union([z.number(), z.string(), z.boolean(), z.null()])),
});

const hypothesisSchema = z.object({
  hypothesisId: z.string(),
  title: z.string(),
  description: z.string(),
  support: severitySchema,
  supportingFingerprints: z.array(fingerprintKeySchema),
  refutingFingerprints: z.array(fingerprintKeySchema),
  informationClass: z.literal("inferred"),
});

const investigationPolicySchema = z.object({
  priceChangePercent: z.number(),
  shortageCancellationShare: z.number(),
  shortageCancellationRatio: z.number(),
  lowAvailabilityShare: z.number(),
  churnCohortMinCount: z.number(),
  churnCohortRatio: z.number(),
  demandDeclineRatio: z.number(),
  basketShrinkRatio: z.number(),
  mixShiftPoints: z.number(),
  informationClass: z.literal("assumed"),
});

const investigationReportSchema = z.object({
  period: z.object({
    label: z.string(),
    periodStart: z.number().nullable(),
    periodEnd: z.number().nullable(),
  }),
  scope: z.object({
    region: z.string().nullable(),
    channel: z.string().nullable(),
    category: z.string().nullable(),
    segment: z.string().nullable(),
  }),
  freshness: z.object({
    lastOrderTimestamp: z.number().nullable(),
    dataThroughMonth: z.string().nullable(),
  }),
  signal: signalSchema.nullable(),
  evidence: z.object({
    decomposition: decompositionSchema.nullable(),
    slices: z.array(evidenceSliceSchema),
    series: z.array(seriesEntrySchema),
    fingerprints: z.array(fingerprintSchema),
  }),
  hypotheses: z.array(hypothesisSchema),
  policy: investigationPolicySchema,
  summary: z.string(),
  causalityNote: z.string(),
});

type InvestigationReport = z.infer<typeof investigationReportSchema>;

/** Arguments accepted by the investigate_business_signal tool. */
type InvestigationArgs = SignalAnalysisArgs & { signalMetricKey: string };

/* ------------------------------------------------------------------ */
/* Scenario + simulation schemas                                       */
/* ------------------------------------------------------------------ */

const timeUnitSchema = z.enum(["days", "weeks", "months", "quarters", "years"]);

const horizonSchema = z.object({
  value: z.number(),
  unit: timeUnitSchema,
});

const assumptionSchema = z.object({
  id: z.string(),
  statement: z.string(),
  informationClass: informationClassSchema,
  parameter: z.string().optional(),
  value: z.union([z.string(), z.number()]).optional(),
});

const constraintSchema = z.object({
  kind: z.enum(["capacity", "budget", "time", "policy", "supply", "other"]),
  description: z.string(),
  bound: z.number().optional(),
  metricKey: z.string().optional(),
  parameter: z.string().optional(),
});

const interventionSchema = z.object({
  name: z.string(),
  description: z.string(),
  parameters: z.record(
    z.string(),
    z.union([z.string(), z.number(), z.boolean(), z.null()]),
  ),
  informationClass: informationClassSchema,
});

const targetSchema = z.object({
  metricKey: z.string(),
  value: z.number(),
  unit: z.string(),
  period: z.string(),
  informationClass: informationClassSchema,
});

const scenarioRiskSchema = z.object({
  id: z.string(),
  description: z.string(),
  metricKey: z.string(),
  likelihood: severitySchema,
  impact: severitySchema,
  sensitivity: severitySchema,
});

const scenarioBaselineSchema = z.object({
  description: z.string(),
});

const scenarioSchema = z.object({
  name: z.string(),
  baseline: scenarioBaselineSchema,
  interventions: z.array(interventionSchema),
  targets: z.array(targetSchema),
  timeHorizon: horizonSchema,
  assumptions: z.array(assumptionSchema),
  constraints: z.array(constraintSchema),
  successMetrics: z.array(z.string()),
  riskMetrics: z.array(z.string()),
  risks: z.array(scenarioRiskSchema),
  validity: z.string(),
});

const sensitivityModeSchema = z.enum(["off", "top", "full"]);

const simulationDriversSchema = z.object({
  demandGrowthPerPeriod: z.number(),
  aovGrowthPerPeriod: z.number(),
  unitCostGrowthPerPeriod: z.number(),
  churnRateDelta: z.number(),
  newCustomersPerPeriod: z.number(),
  stockoutRateDelta: z.number(),
  availabilityDelta: z.number(),
  maxOrdersPerPeriod: z.number().nullable(),
});

const simulatedMetricsSchema = businessStateOutputSchema.shape.metrics;

const simulatedPeriodSchema = z.object({
  period: z.string(),
  index: z.number(),
  metrics: simulatedMetricsSchema,
});

const simulationTotalsSchema = z.object({
  revenue: z.number(),
  grossMargin: z.number(),
  unitsSold: z.number(),
  orders: z.number(),
  grossMarginPercent: z.number(),
  finalCustomerCount: z.number(),
  finalChurnRate: z.number(),
  averageStockoutRate: z.number(),
  averageAvailability: z.number(),
});

const simulationResultSchema = z.object({
  baseline: simulatedMetricsSchema,
  baselinePeriod: z.string(),
  periods: z.array(simulatedPeriodSchema),
  totals: simulationTotalsSchema,
  assumptions: z.array(assumptionSchema),
  validity: z.string(),
  drivers: simulationDriversSchema,
});

const constraintStatusSchema = z.enum(["ok", "violated", "not-assessed"]);

const constraintViolationSchema = z.object({
  constraintIndex: z.number(),
  kind: z.enum(["capacity", "budget", "time", "policy", "supply", "other"]),
  description: z.string(),
  status: constraintStatusSchema,
  bound: z.number().nullable(),
  observed: z.number().nullable(),
  note: z.string().nullable(),
});

const feasibilityReportSchema = z.object({
  feasible: z.boolean(),
  violations: z.array(constraintViolationSchema),
});

const sensitivityDriverSchema = z.enum([
  "demandGrowthPerPeriod",
  "aovGrowthPerPeriod",
  "unitCostGrowthPerPeriod",
  "churnRateDelta",
  "newCustomersPerPeriod",
  "stockoutRateDelta",
  "availabilityDelta",
]);

const sensitivityOutcomeSchema = z.object({
  low: z.number(),
  base: z.number(),
  high: z.number(),
});

const sensitivityResultSchema = z.object({
  driver: sensitivityDriverSchema,
  perturbation: z.number(),
  revenue: sensitivityOutcomeSchema,
  grossMargin: sensitivityOutcomeSchema,
  stockoutRate: sensitivityOutcomeSchema,
  revenueSpread: z.number(),
  grossMarginSpread: z.number(),
});

const sensitivitySummarySchema = z.object({
  mode: sensitivityModeSchema,
  baseline: z.object({
    revenue: z.number(),
    grossMargin: z.number(),
    stockoutRate: z.number(),
  }),
  dominantByRevenue: z.array(sensitivityDriverSchema),
  dominantByMargin: z.array(sensitivityDriverSchema),
  top: z.array(sensitivityResultSchema),
});

const riskScoreSchema = z.object({
  score: z.number(),
  sensitivityRisk: z.number(),
  constraintRisk: z.number(),
  operationalRisk: z.number(),
  informationClass: z.literal("inferred"),
  source: z.string(),
});

const scenarioSimulationReportSchema = z.object({
  scenario: z.object({
    name: z.string(),
    validity: z.string(),
  }),
  baseline: z.object({
    periodLabel: z.string(),
    metrics: simulatedMetricsSchema,
  }),
  simulation: simulationResultSchema,
  feasibility: feasibilityReportSchema,
  sensitivity: sensitivitySummarySchema.nullable(),
  risk: riskScoreSchema.nullable(),
  scenarioAssumptions: z.array(assumptionSchema),
  unresolvedParameters: z.array(z.string()),
});

const scenarioImpactSchema = z.object({
  scenarioId: z.string(),
  name: z.string(),
  revenueImpact: z.number(),
  revenueImpactPercent: z.number().nullable(),
  marginImpact: z.number(),
  marginImpactPercent: z.number().nullable(),
  grossMarginPercentDelta: z.number().nullable(),
  riskScore: z.number().nullable(),
  constraintViolations: z.number(),
  feasible: z.boolean(),
  operationalRisk: z.object({
    averageStockoutRate: z.number(),
    finalChurnRate: z.number(),
    averageAvailability: z.number(),
  }),
  dominantDrivers: z.array(sensitivityDriverSchema),
  orderingValue: z.number(),
  rank: z.number(),
});

const scenarioComparisonReportSchema = z.object({
  baseCase: z.object({
    name: z.string(),
    simulation: simulationResultSchema,
    risk: riskScoreSchema.nullable(),
    sensitivity: sensitivitySummarySchema.nullable(),
  }),
  orderingMetricKey: z.string(),
  scenarios: z.array(scenarioImpactSchema),
  summary: z.string(),
});

type ScenarioInput = z.infer<typeof scenarioSchema>;
type ScenarioSimulationOutput = z.infer<typeof scenarioSimulationReportSchema>;
type ScenarioComparisonOutput = z.infer<typeof scenarioComparisonReportSchema>;

/** Arguments accepted by the simulate_scenario tool. */
type SimulateScenarioArgs = {
  scenario: ScenarioInput;
  sensitivityMode?: "off" | "top" | "full";
  periodStart?: number;
  periodEnd?: number;
  region?: Region;
  channel?: Channel;
  category?: Category;
  segment?: Segment;
};

/** Arguments accepted by the compare_scenarios tool. */
type CompareScenariosArgs = {
  scenarios: ScenarioInput[];
  orderingMetricKey?: string;
  sensitivityMode?: "off" | "top" | "full";
  periodStart?: number;
  periodEnd?: number;
  region?: Region;
  channel?: Channel;
  category?: Category;
  segment?: Segment;
};

/* ------------------------------------------------------------------ */
/* Decision schemas                                                    */
/* ------------------------------------------------------------------ */

const confidenceSchema = z.enum(["low", "medium", "high"]);

const decisionExpectedMetricsSchema = z.object({
  baselinePeriodLabel: z.string(),
  baselineInformationClass: z.literal("observed"),
  baseline: simulatedMetricsSchema,
  totalsInformationClass: z.literal("simulated"),
  totals: simulationTotalsSchema,
  riskScore: riskScoreSchema.nullable(),
  feasibility: feasibilityReportSchema,
});

/** A stored decision record (as returned by the Convex functions). */
const decisionRecordSchema = z.object({
  _id: z.string(),
  _creationTime: z.number(),
  decision: z.string(),
  rationale: z.string(),
  confidence: confidenceSchema,
  origin: z.string(),
  scope: z.object({
    region: z.string().nullable(),
    channel: z.string().nullable(),
    category: z.string().nullable(),
    segment: z.string().nullable(),
  }),
  period: z.object({
    label: z.string(),
    periodStart: z.number().nullable(),
    periodEnd: z.number().nullable(),
  }),
  scenarioFingerprint: z.string(),
  scenario: scenarioSchema,
  assumptions: z.array(assumptionSchema),
  risks: z.array(scenarioRiskSchema),
  expectedMetrics: decisionExpectedMetricsSchema,
  amendsDecisionId: z.string().optional(),
});

/** Input for recording a decision (no metric values accepted). */
const decisionInputSchema = z.object({
  decision: z.string(),
  rationale: z.string(),
  confidence: confidenceSchema,
  origin: z.string(),
  scenario: scenarioSchema,
  assumptions: z.array(assumptionSchema),
  risks: z.array(scenarioRiskSchema),
  amendsDecisionId: z.string().optional(),
});

const paginationResultSchema = z.object({
  page: z.array(decisionRecordSchema),
  isDone: z.boolean(),
  continueCursor: z.string().nullable(),
  splitCursor: z.string().nullable().optional(),
  pageStatus: z.string().nullable().optional(),
});

type DecisionInput = z.infer<typeof decisionInputSchema>;
type DecisionDoc = z.infer<typeof decisionRecordSchema>;

/** Arguments accepted by the record_decision tool. */
type RecordDecisionArgs = {
  decision: DecisionInput;
  periodStart?: number;
  periodEnd?: number;
  region?: Region;
  channel?: Channel;
  category?: Category;
  segment?: Segment;
};

/** Arguments accepted by the list_decisions tool. */
type ListDecisionsArgs = {
  paginationOpts: {
    numItems: number;
    cursor: string | null;
    endCursor?: string;
    maximumRowsRead?: number;
    maximumBytesRead?: number;
    id?: string;
  };
  origin?: string;
  confidence?: "low" | "medium" | "high";
  scenarioFingerprint?: string;
};

/* ------------------------------------------------------------------ */
/* Outcome + learning schemas                                          */
/* ------------------------------------------------------------------ */

const outcomeWindowSchema = z.object({
  label: z.string(),
  start: z.number(),
  end: z.number(),
});

const metricErrorSchema = z.object({
  metricKey: z.string(),
  expectedValue: z.number(),
  actualValue: z.number(),
  absoluteError: z.number(),
  percentError: z.number().nullable(),
  pointsError: z.number().nullable(),
  direction: z.enum(["over", "under", "on-target"]),
  informationClass: z.literal("inferred"),
  source: z.string(),
});

const outcomePolicySchema = z.object({
  onTargetPercent: z.number(),
  onTargetPoints: z.number(),
  informationClass: z.literal("assumed"),
});

const predictionErrorSchema = z.object({
  errors: z.array(metricErrorSchema),
  policy: outcomePolicySchema,
});

/** Observed outcome totals (mirrors the simulated totals shape). */
const outcomeTotalsSchema = simulationTotalsSchema;

const outcomeRecordSchema = z.object({
  decisionId: z.string(),
  outcomeWindow: outcomeWindowSchema,
  actualInformationClass: z.literal("observed"),
  actualMetrics: simulatedMetricsSchema,
  outcomeTotals: outcomeTotalsSchema,
  errorInformationClass: z.literal("inferred"),
  predictionError: predictionErrorSchema,
  origin: z.string(),
});

const biasSchema = z.object({
  metricKey: z.string(),
  meanPercentError: z.number().nullable(),
  meanPointsError: z.number().nullable(),
  count: z.number(),
  direction: z.enum(["over", "under", "on-target"]).nullable(),
  informationClass: z.literal("inferred"),
});

const learningRecordSchema = z.object({
  outcomeId: z.string(),
  decisionId: z.string(),
  informationClass: z.literal("inferred"),
  bias: z.array(biasSchema),
  lessons: z.array(z.string()),
  createdAt: z.number(),
});

const calibrationSummarySchema = z.object({
  totalOutcomes: z.number(),
  byMetric: z.record(z.string(), biasSchema),
  summary: z.string(),
  informationClass: z.literal("inferred"),
});

const outcomeWithLearningSchema = z.object({
  outcome: outcomeRecordSchema,
  learning: learningRecordSchema,
});

const measureOutcomeResultSchema = z.union([
  z.object({
    status: z.literal("pending"),
    reason: z.string(),
  }),
  z.object({
    status: z.literal("available"),
    outcome: outcomeRecordSchema,
  }),
]);

const outcomePaginationResultSchema = z.object({
  page: z.array(outcomeRecordSchema),
  isDone: z.boolean(),
  continueCursor: z.string().nullable(),
  splitCursor: z.string().nullable().optional(),
  pageStatus: z.string().nullable().optional(),
});

type OutcomeRecord = z.infer<typeof outcomeRecordSchema>;
type LearningRecord = z.infer<typeof learningRecordSchema>;
type MeasureOutcomeResult = z.infer<typeof measureOutcomeResultSchema>;
type CalibrationSummary = z.infer<typeof calibrationSummarySchema>;

/** Arguments accepted by the record_outcome tool. */
type RecordOutcomeArgs = {
  decisionId: string;
  origin: string;
  lessons?: string[];
};

/** Arguments accepted by the list_outcomes tool. */
type ListOutcomesArgs = {
  paginationOpts: {
    numItems: number;
    cursor: string | null;
    endCursor?: string;
    maximumRowsRead?: number;
    maximumBytesRead?: number;
    id?: string;
  };
};

/**
 * Typed reference to the deployed read-only Convex query. The reference is a
 * plain function name string, so the MCP server is decoupled from the local
 * generated code and works against any deployed backend.
 */
const getBusinessStateRef = makeFunctionReference<
  "query",
  BusinessStateArgs,
  BusinessStateOutput
>("analytics/state:getBusinessState");

/**
 * Typed reference to the deployed read-only signal-detection query. Same
 * decoupling as getBusinessStateRef: a plain function name string.
 */
const getSignalsRef = makeFunctionReference<
  "query",
  SignalAnalysisArgs,
  SignalAnalysisOutput
>("analytics/signals:getSignals");

/**
 * Typed reference to the deployed read-only investigation query. Same
 * decoupling as the other refs: a plain function name string.
 */
const investigateSignalRef = makeFunctionReference<
  "query",
  InvestigationArgs,
  InvestigationReport
>("analytics/investigation:investigateSignal");

/**
 * Typed references to the deployed read-only scenario queries. Plain function
 * name strings, decoupled from local generated code.
 */
const simulateScenarioRef = makeFunctionReference<
  "query",
  SimulateScenarioArgs,
  ScenarioSimulationOutput
>("scenarios:simulateScenario");

const compareScenariosRef = makeFunctionReference<
  "query",
  CompareScenariosArgs,
  ScenarioComparisonOutput
>("scenarios:compareScenariosQuery");

/**
 * Typed references to the deployed decision functions. recordDecision is a
 * mutation (the only controlled writer); the rest are read-only queries.
 */
const recordDecisionRef = makeFunctionReference<
  "mutation",
  RecordDecisionArgs,
  DecisionDoc
>("decisions:recordDecision");

const getDecisionRef = makeFunctionReference<
  "query",
  { decisionId: string },
  DecisionDoc | null
>("decisions:getDecision");

const listDecisionsRef = makeFunctionReference<
  "query",
  ListDecisionsArgs,
  z.infer<typeof paginationResultSchema>
>("decisions:listDecisions");

/**
 * Typed references to the deployed outcome and learning functions.
 * recordOutcome is a mutation (the only writer for outcome records); the rest
 * are read-only.
 */
const measureOutcomeRef = makeFunctionReference<
  "query",
  { decisionId: string },
  MeasureOutcomeResult
>("outcomes:measureOutcome");

const recordOutcomeRef = makeFunctionReference<
  "mutation",
  RecordOutcomeArgs,
  z.infer<typeof outcomeWithLearningSchema>
>("outcomes:recordOutcome");

const getOutcomeRef = makeFunctionReference<
  "query",
  { decisionId: string },
  z.infer<typeof outcomeWithLearningSchema> | null
>("outcomes:getOutcome");

const listOutcomesRef = makeFunctionReference<
  "query",
  ListOutcomesArgs,
  z.infer<typeof outcomePaginationResultSchema>
>("outcomes:listOutcomes");

const calibrationSummaryRef = makeFunctionReference<
  "query",
  Record<string, never>,
  CalibrationSummary
>("outcomes:calibrationSummary");

const convexUrl = process.env.CONVEX_URL ?? process.env.NEXT_PUBLIC_CONVEX_URL;

function round2(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function formatSummary(state: BusinessStateOutput): string {
  const m = state.metrics;
  return [
    `SINERA business state — period ${state.period.label}`,
    `Revenue: ${round2(m.revenue.value)} (${m.revenue.informationClass})`,
    `Orders: ${m.orders.value}`,
    `Units sold: ${m.unitsSold.value}`,
    `Average order value: ${round2(m.averageOrderValue.value)}`,
    `Gross margin: ${round2(m.grossMargin.value)} (${round2(m.grossMarginPercent.value)}%)`,
    `Customers: ${m.customerCount.value} | churn rate: ${round2(m.churnRate.value)}%`,
    `Inventory availability: ${round2(m.inventoryAvailability.value)}%`,
    `Stockout rate: ${round2(m.stockoutRate.value)}%`,
    state.freshness.dataThroughMonth
      ? `Data through: ${state.freshness.dataThroughMonth}`
      : "Data: none",
  ].join("\n");
}

function formatInvestigation(report: InvestigationReport): string {
  const lines = [report.summary];
  for (const hypothesis of report.hypotheses) {
    lines.push(`- [${hypothesis.support}] ${hypothesis.title}: ${hypothesis.description}`);
  }
  const detected = report.evidence.fingerprints.filter((f) => f.detected);
  if (detected.length > 0) {
    lines.push(
      "Evidence: " +
        detected
          .map((f) => `${f.fingerprintKey} (strength ${f.strength.toFixed(2)}, ${f.informationClass})`)
          .join(", "),
    );
  }
  lines.push(report.causalityNote);
  return lines.join("\n");
}

function formatSimulation(report: ScenarioSimulationOutput): string {
  const totals = report.simulation.totals;
  const violated = report.feasibility.violations.filter(
    (v) => v.status === "violated",
  ).length;
  const lines = [
    `Scenario "${report.scenario.name}" — baseline ${report.baseline.periodLabel}`,
    `Horizon revenue: ${round2(totals.revenue)} | gross margin: ${round2(totals.grossMargin)} (${round2(totals.grossMarginPercent)}%)`,
    `Orders: ${totals.orders} | units: ${totals.unitsSold} | final customers: ${totals.finalCustomerCount}`,
    `Churn: ${round2(totals.finalChurnRate)}% | stockout: ${round2(totals.averageStockoutRate)}% | availability: ${round2(totals.averageAvailability)}%`,
    `Feasibility: ${report.feasibility.feasible ? "feasible" : "INFEASIBLE"} (${violated} constraint(s) violated)`,
  ];
  if (report.risk !== null) {
    lines.push(`Risk score: ${report.risk.score} (inferred)`);
  } else {
    lines.push("Risk score: not computed (sensitivity off)");
  }
  if (report.sensitivity !== null && report.sensitivity.dominantByRevenue.length > 0) {
    lines.push(
      `Dominant revenue drivers: ${report.sensitivity.dominantByRevenue.join(", ")}`,
    );
  }
  if (report.unresolvedParameters.length > 0) {
    lines.push(`Unmapped parameters: ${report.unresolvedParameters.join(", ")}`);
  }
  return lines.join("\n");
}

function formatComparison(report: ScenarioComparisonOutput): string {
  const base = report.baseCase.simulation.totals;
  const lines = [
    report.summary,
    `Base case revenue: ${round2(base.revenue)} | margin: ${round2(base.grossMargin)}`,
  ];
  for (const scenario of report.scenarios) {
    const sign = scenario.revenueImpact >= 0 ? "+" : "";
    lines.push(
      `#${scenario.rank} ${scenario.name}: revenue ${sign}${round2(scenario.revenueImpact)} ` +
        `(${scenario.revenueImpactPercent !== null ? sign + scenario.revenueImpactPercent.toFixed(1) : "n/a"}%), ` +
        `margin ${sign}${round2(scenario.marginImpact)}, risk ${scenario.riskScore ?? "n/a"}, ` +
        `${scenario.feasible ? "feasible" : "INFEASIBLE"}`,
    );
  }
  return lines.join("\n");
}

function formatDecision(decision: DecisionDoc): string {
  const totals = decision.expectedMetrics.totals;
  const lines = [
    `Decision "${decision.decision}" (${decision.confidence} confidence, ${decision.origin})`,
    `Rationale: ${decision.rationale}`,
    `Scenario: ${decision.scenario.name} (fingerprint ${decision.scenarioFingerprint})`,
    `Baseline ${decision.expectedMetrics.baselinePeriodLabel} (${decision.expectedMetrics.baselineInformationClass})`,
    `Expected horizon revenue: ${round2(totals.revenue)} | margin: ${round2(totals.grossMargin)} (${round2(totals.grossMarginPercent)}%) (${decision.expectedMetrics.totalsInformationClass})`,
    `Risk score: ${decision.expectedMetrics.riskScore?.score ?? "n/a"} (${decision.expectedMetrics.riskScore?.informationClass ?? "not computed"})`,
    `Feasibility: ${decision.expectedMetrics.feasibility.feasible ? "feasible" : "INFEASIBLE"}`,
  ];
  if (decision.amendsDecisionId !== undefined) {
    lines.push(`Amends decision: ${decision.amendsDecisionId}`);
  }
  return lines.join("\n");
}

function formatDecisionList(result: z.infer<typeof paginationResultSchema>): string {
  const lines = [
    `Decision history (${result.page.length} record(s)${result.isDone ? "" : ", more available"}):`,
  ];
  for (const decision of result.page) {
    lines.push(
      `- ${decision._id} | ${decision.decision} | ${decision.confidence} | ${decision.origin} | ${decision.expectedMetrics.baselinePeriodLabel}`,
    );
  }
  return lines.join("\n");
}

function formatOutcome(outcome: OutcomeRecord): string {
  const lines = [
    `Outcome for decision ${outcome.decisionId} (${outcome.outcomeWindow.label})`,
    `Actual revenue: ${round2(outcome.outcomeTotals.revenue)} | orders: ${outcome.outcomeTotals.orders} | units: ${outcome.outcomeTotals.unitsSold} (${outcome.actualInformationClass})`,
    `Gross margin: ${round2(outcome.outcomeTotals.grossMargin)} (${round2(outcome.outcomeTotals.grossMarginPercent)}%)`,
  ];
  for (const error of outcome.predictionError.errors) {
    lines.push(
      `- ${error.metricKey}: expected ${round2(error.expectedValue)} vs actual ${round2(error.actualValue)} (${error.direction}, ${error.informationClass})`,
    );
  }
  return lines.join("\n");
}

function formatCalibration(summary: CalibrationSummary): string {
  const lines = [summary.summary];
  for (const [key, bias] of Object.entries(summary.byMetric)) {
    lines.push(
      `- ${key}: ${bias.direction ?? "on-target"} (n=${bias.count}, mean ${bias.meanPercentError ?? bias.meanPointsError} ${bias.meanPercentError !== null ? "%" : "pts"})`,
    );
  }
  return lines.join("\n");
}

serveStdio(() => {
  const server = new McpServer(
    { name: "sinera", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );

  server.registerTool(
    "get_business_state",
    {
      title: "Get SINERA Business State",
      description:
        "Returns the current SINERA business state: the canonical core business metrics " +
        "(revenue, orders, units sold, average order value, gross margin and margin %, " +
        "customer count, churn rate, inventory availability, stockout rate) for the latest " +
        "period of data, optionally filtered by period and business dimensions. Read-only; " +
        "every value carries an information class (observed/inferred) and a source.",
      inputSchema: z.object({
        periodStart: z
          .number()
          .int()
          .optional()
          .describe(
            "Inclusive start of the reporting period in epoch milliseconds. Defaults to the latest month of data.",
          ),
        periodEnd: z
          .number()
          .int()
          .optional()
          .describe("Exclusive end of the reporting period in epoch milliseconds."),
        region: z.enum(REGIONS).optional().describe("Filter by geographic region."),
        channel: z.enum(CHANNELS).optional().describe("Filter by sales channel."),
        category: z
          .enum(CATEGORIES)
          .optional()
          .describe("Filter by product category (order-level participation)."),
        segment: z.enum(SEGMENTS).optional().describe("Filter by customer segment."),
      }),
      outputSchema: businessStateOutputSchema,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [
            {
              type: "text",
              text: "SINERA MCP: CONVEX_URL is not configured.",
            },
          ],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const queryArgs: BusinessStateArgs = {};
        if (input.periodStart !== undefined) queryArgs.periodStart = input.periodStart;
        if (input.periodEnd !== undefined) queryArgs.periodEnd = input.periodEnd;
        if (input.region !== undefined) queryArgs.region = input.region;
        if (input.channel !== undefined) queryArgs.channel = input.channel;
        if (input.category !== undefined) queryArgs.category = input.category;
        if (input.segment !== undefined) queryArgs.segment = input.segment;

        const state = await client.query(getBusinessStateRef, queryArgs);
        return {
          content: [{ type: "text", text: formatSummary(state) }],
          structuredContent: state,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to fetch business state: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "detect_business_signals",
    {
      title: "Detect SINERA Business Signals",
      description:
        "Identifies what is changing in the observed SINERA business state. Assembles a " +
        "series of business-state snapshots (the latest period plus lookback prior periods, " +
        "via get_business_state) and deterministically emits period-over-period and " +
        "window-baseline change signals for each core metric. Changes are labeled inferred; " +
        "the thresholds applied are labeled assumed. Read-only.",
      inputSchema: z.object({
        periodStart: z
          .number()
          .int()
          .optional()
          .describe(
            "Inclusive start of the base (latest) reporting period in epoch milliseconds. Defaults to the latest month of data.",
          ),
        periodEnd: z
          .number()
          .int()
          .optional()
          .describe("Exclusive end of the base (latest) reporting period in epoch milliseconds."),
        region: z.enum(REGIONS).optional().describe("Filter by geographic region."),
        channel: z.enum(CHANNELS).optional().describe("Filter by sales channel."),
        category: z.enum(CATEGORIES).optional().describe("Filter by product category."),
        segment: z.enum(SEGMENTS).optional().describe("Filter by customer segment."),
        lookbackPeriods: z
          .number()
          .int()
          .min(1)
          .max(12)
          .optional()
          .describe("Number of prior periods to compare against. Defaults to 6."),
      }),
      outputSchema: signalsOutputSchema,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [
            {
              type: "text",
              text: "SINERA MCP: CONVEX_URL is not configured.",
            },
          ],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const queryArgs: SignalAnalysisArgs = {};
        if (input.periodStart !== undefined) queryArgs.periodStart = input.periodStart;
        if (input.periodEnd !== undefined) queryArgs.periodEnd = input.periodEnd;
        if (input.region !== undefined) queryArgs.region = input.region;
        if (input.channel !== undefined) queryArgs.channel = input.channel;
        if (input.category !== undefined) queryArgs.category = input.category;
        if (input.segment !== undefined) queryArgs.segment = input.segment;
        if (input.lookbackPeriods !== undefined) queryArgs.lookbackPeriods = input.lookbackPeriods;

        const analysis = await client.query(getSignalsRef, queryArgs);
        return {
          content: [{ type: "text", text: analysis.summary }],
          structuredContent: analysis,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to detect signals: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "investigate_business_signal",
    {
      title: "Investigate a SINERA Business Signal",
      description:
        "Explains why a detected SINERA business signal is occurring. Deterministically " +
        "re-anchors the signal (same detection as detect_business_signals), gathers an " +
        "evidence package (metric decomposition, dimension slices, the lookback series, and " +
        "source-table fingerprints: price steps, inventory availability, cancellations, churn " +
        "cohorts, basket/demand, product mix) and returns ranked hypotheses. Observed evidence " +
        "and inferred explanations are structurally separated and every claim carries an " +
        "information class. Read-only and deterministic.",
      inputSchema: z.object({
        signalMetricKey: z
          .string()
          .describe(
            "Key of the core metric whose signal to explain (revenue, orders, unitsSold, averageOrderValue, grossMargin, grossMarginPercent, customerCount, churnRate, inventoryAvailability, stockoutRate).",
          ),
        periodStart: z
          .number()
          .int()
          .optional()
          .describe(
            "Inclusive start of the base (latest) reporting period in epoch milliseconds. Defaults to the latest month of data.",
          ),
        periodEnd: z
          .number()
          .int()
          .optional()
          .describe("Exclusive end of the base (latest) reporting period in epoch milliseconds."),
        region: z.enum(REGIONS).optional().describe("Filter by geographic region."),
        channel: z.enum(CHANNELS).optional().describe("Filter by sales channel."),
        category: z.enum(CATEGORIES).optional().describe("Filter by product category."),
        segment: z.enum(SEGMENTS).optional().describe("Filter by customer segment."),
        lookbackPeriods: z
          .number()
          .int()
          .min(1)
          .max(12)
          .optional()
          .describe("Number of prior periods the signal detector compares against. Defaults to 6."),
      }),
      outputSchema: investigationReportSchema,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [
            {
              type: "text",
              text: "SINERA MCP: CONVEX_URL is not configured.",
            },
          ],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const queryArgs: InvestigationArgs = { signalMetricKey: input.signalMetricKey };
        if (input.periodStart !== undefined) queryArgs.periodStart = input.periodStart;
        if (input.periodEnd !== undefined) queryArgs.periodEnd = input.periodEnd;
        if (input.region !== undefined) queryArgs.region = input.region;
        if (input.channel !== undefined) queryArgs.channel = input.channel;
        if (input.category !== undefined) queryArgs.category = input.category;
        if (input.segment !== undefined) queryArgs.segment = input.segment;
        if (input.lookbackPeriods !== undefined) queryArgs.lookbackPeriods = input.lookbackPeriods;

        const report = await client.query(investigateSignalRef, queryArgs);
        return {
          content: [{ type: "text", text: formatInvestigation(report) }],
          structuredContent: report,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to investigate signal: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "simulate_scenario",
    {
      title: "Simulate a SINERA Business Scenario",
      description:
        "Runs one what-if scenario against the observed baseline. Validates the scenario " +
        "(invalid scenarios are rejected), resolves the observed baseline from the analytics " +
        "layer, maps intervention parameters deterministically onto simulation drivers, and " +
        "projects the core metrics forward. Returns the simulated horizon, a feasibility " +
        "report (constraints evaluated when supported; unevaluable ones marked assumed/not " +
        "assessed), an optional sensitivity summary (top-N by default, full on request), and " +
        "an inferred risk score. Simulated values are never labeled observed. Read-only and " +
        "deterministic.",
      inputSchema: z.object({
        scenario: scenarioSchema,
        sensitivityMode: sensitivityModeSchema.optional().describe("top (default), full, or off."),
        periodStart: z.number().int().optional().describe("Inclusive start of the baseline reporting period (epoch ms). Defaults to the latest month of data."),
        periodEnd: z.number().int().optional().describe("Exclusive end of the baseline reporting period (epoch ms)."),
        region: z.enum(REGIONS).optional().describe("Filter baseline by geographic region."),
        channel: z.enum(CHANNELS).optional().describe("Filter baseline by sales channel."),
        category: z.enum(CATEGORIES).optional().describe("Filter baseline by product category."),
        segment: z.enum(SEGMENTS).optional().describe("Filter baseline by customer segment."),
      }),
      outputSchema: scenarioSimulationReportSchema,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [{ type: "text", text: "SINERA MCP: CONVEX_URL is not configured." }],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const queryArgs: SimulateScenarioArgs = { scenario: input.scenario };
        if (input.sensitivityMode !== undefined) queryArgs.sensitivityMode = input.sensitivityMode;
        if (input.periodStart !== undefined) queryArgs.periodStart = input.periodStart;
        if (input.periodEnd !== undefined) queryArgs.periodEnd = input.periodEnd;
        if (input.region !== undefined) queryArgs.region = input.region;
        if (input.channel !== undefined) queryArgs.channel = input.channel;
        if (input.category !== undefined) queryArgs.category = input.category;
        if (input.segment !== undefined) queryArgs.segment = input.segment;

        const report = await client.query(simulateScenarioRef, queryArgs);
        return {
          content: [{ type: "text", text: formatSimulation(report) }],
          structuredContent: report,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to simulate scenario: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "compare_scenarios",
    {
      title: "Compare SINERA Business Scenarios",
      description:
        "Compares several what-if scenarios against the base case (the observed-baseline " +
        "projection with default drivers). All scenarios must share the same time horizon. " +
        "Each scenario is simulated deterministically; the comparison reports revenue and " +
        "margin impact, operational risk, constraint violations, dominant sensitivity drivers, " +
        "and ranking by an ordering metric (default revenue). Deltas and risk scores are " +
        "labeled inferred. Read-only and deterministic.",
      inputSchema: z.object({
        scenarios: z.array(scenarioSchema).describe("At least one scenario; all must share the same time horizon."),
        orderingMetricKey: z.string().optional().describe("Core metric used for ranking (default revenue)."),
        sensitivityMode: sensitivityModeSchema.optional().describe("top (default), full, or off."),
        periodStart: z.number().int().optional().describe("Inclusive start of the baseline reporting period (epoch ms)."),
        periodEnd: z.number().int().optional().describe("Exclusive end of the baseline reporting period (epoch ms)."),
        region: z.enum(REGIONS).optional().describe("Filter baseline by geographic region."),
        channel: z.enum(CHANNELS).optional().describe("Filter baseline by sales channel."),
        category: z.enum(CATEGORIES).optional().describe("Filter baseline by product category."),
        segment: z.enum(SEGMENTS).optional().describe("Filter baseline by customer segment."),
      }),
      outputSchema: scenarioComparisonReportSchema,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [{ type: "text", text: "SINERA MCP: CONVEX_URL is not configured." }],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const queryArgs: CompareScenariosArgs = { scenarios: input.scenarios };
        if (input.orderingMetricKey !== undefined) queryArgs.orderingMetricKey = input.orderingMetricKey;
        if (input.sensitivityMode !== undefined) queryArgs.sensitivityMode = input.sensitivityMode;
        if (input.periodStart !== undefined) queryArgs.periodStart = input.periodStart;
        if (input.periodEnd !== undefined) queryArgs.periodEnd = input.periodEnd;
        if (input.region !== undefined) queryArgs.region = input.region;
        if (input.channel !== undefined) queryArgs.channel = input.channel;
        if (input.category !== undefined) queryArgs.category = input.category;
        if (input.segment !== undefined) queryArgs.segment = input.segment;

        const report = await client.query(compareScenariosRef, queryArgs);
        return {
          content: [{ type: "text", text: formatComparison(report) }],
          structuredContent: report,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to compare scenarios: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "record_decision",
    {
      title: "Record a SINERA Business Decision",
      description:
        "Appends an immutable decision record to the audit trail. The decision is linked to a " +
        "scenario (embedded in full and fingerprinted). Expected metrics are NEVER accepted from " +
        "the caller: the observed baseline is resolved from the analytics layer and the projection " +
        "is recomputed deterministically, so simulated values cannot be fabricated. The stored " +
        "record preserves information classes (observed baseline, simulated expected outcomes, " +
        "inferred risk score). Amendments are new records linked via amendsDecisionId. This is the " +
        "only write path for decision records.",
      inputSchema: z.object({
        decision: decisionInputSchema,
        periodStart: z.number().int().optional().describe("Inclusive start of the baseline reporting period (epoch ms). Defaults to the latest month of data."),
        periodEnd: z.number().int().optional().describe("Exclusive end of the baseline reporting period (epoch ms)."),
        region: z.enum(REGIONS).optional().describe("Filter baseline by geographic region."),
        channel: z.enum(CHANNELS).optional().describe("Filter baseline by sales channel."),
        category: z.enum(CATEGORIES).optional().describe("Filter baseline by product category."),
        segment: z.enum(SEGMENTS).optional().describe("Filter baseline by customer segment."),
      }),
      outputSchema: decisionRecordSchema,
      annotations: { readOnlyHint: false },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [{ type: "text", text: "SINERA MCP: CONVEX_URL is not configured." }],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const queryArgs: RecordDecisionArgs = { decision: input.decision };
        if (input.periodStart !== undefined) queryArgs.periodStart = input.periodStart;
        if (input.periodEnd !== undefined) queryArgs.periodEnd = input.periodEnd;
        if (input.region !== undefined) queryArgs.region = input.region;
        if (input.channel !== undefined) queryArgs.channel = input.channel;
        if (input.category !== undefined) queryArgs.category = input.category;
        if (input.segment !== undefined) queryArgs.segment = input.segment;

        const decision = await client.mutation(recordDecisionRef, queryArgs);
        return {
          content: [{ type: "text", text: formatDecision(decision) }],
          structuredContent: decision,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to record decision: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "get_decision",
    {
      title: "Get a SINERA Decision Record",
      description:
        "Returns one immutable decision record from the audit trail by its id, including its " +
        "scenario, rationale, assumptions, risks, confidence, and deterministically computed " +
        "expected metrics. Read-only.",
      inputSchema: z.object({
        decisionId: z.string().describe("Id of the decision record to retrieve."),
      }),
      outputSchema: decisionRecordSchema.nullable(),
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [{ type: "text", text: "SINERA MCP: CONVEX_URL is not configured." }],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const decision = await client.query(getDecisionRef, {
          decisionId: input.decisionId,
        });
        if (decision === null) {
          return {
            content: [
              {
                type: "text",
                text: `SINERA MCP: no decision record found for id ${input.decisionId}.`,
              },
            ],
            structuredContent: decision,
          };
        }
        return {
          content: [{ type: "text", text: formatDecision(decision) }],
          structuredContent: decision,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to get decision: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "list_decisions",
    {
      title: "List SINERA Decision History",
      description:
        "Returns the decision history, newest first, with pagination and optional filters by " +
        "origin, confidence, and scenario fingerprint. Read-only.",
      inputSchema: z.object({
        paginationOpts: z.object({
          numItems: z.number().int().nonnegative(),
          cursor: z.string().nullable(),
          endCursor: z.string().optional(),
          maximumRowsRead: z.number().int().optional(),
          maximumBytesRead: z.number().int().optional(),
          id: z.string().optional(),
        }),
        origin: z.string().optional().describe("Filter by the recording origin."),
        confidence: z.enum(["low", "medium", "high"]).optional().describe("Filter by confidence."),
        scenarioFingerprint: z.string().optional().describe("Filter by scenario fingerprint."),
      }),
      outputSchema: paginationResultSchema,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [{ type: "text", text: "SINERA MCP: CONVEX_URL is not configured." }],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const queryArgs: ListDecisionsArgs = {
          paginationOpts: {
            numItems: input.paginationOpts.numItems,
            cursor: input.paginationOpts.cursor,
          },
        };
        if (input.paginationOpts.endCursor !== undefined) queryArgs.paginationOpts.endCursor = input.paginationOpts.endCursor;
        if (input.paginationOpts.maximumRowsRead !== undefined) queryArgs.paginationOpts.maximumRowsRead = input.paginationOpts.maximumRowsRead;
        if (input.paginationOpts.maximumBytesRead !== undefined) queryArgs.paginationOpts.maximumBytesRead = input.paginationOpts.maximumBytesRead;
        if (input.paginationOpts.id !== undefined) queryArgs.paginationOpts.id = input.paginationOpts.id;
        if (input.origin !== undefined) queryArgs.origin = input.origin;
        if (input.confidence !== undefined) queryArgs.confidence = input.confidence;
        if (input.scenarioFingerprint !== undefined) queryArgs.scenarioFingerprint = input.scenarioFingerprint;

        const result = await client.query(listDecisionsRef, queryArgs);
        return {
          content: [{ type: "text", text: formatDecisionList(result) }],
          structuredContent: result,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to list decisions: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "measure_outcome",
    {
      title: "Measure a SINERA Decision Outcome",
      description:
        "Measures a decision's actual observed outcome once its projected horizon has elapsed " +
        "in the data. Resolves the outcome window from the decision's baseline and horizon, " +
        "fetches the observed actuals from the analytics layer, and computes a deterministic " +
        "prediction error (actual observed vs expected simulated). Returns status 'pending' " +
        "with a reason when the window is not yet covered by data — observed values are never " +
        "fabricated. Read-only.",
      inputSchema: z.object({
        decisionId: z.string().describe("Id of the decision to measure."),
      }),
      outputSchema: measureOutcomeResultSchema,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [{ type: "text", text: "SINERA MCP: CONVEX_URL is not configured." }],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const result = await client.query(measureOutcomeRef, {
          decisionId: input.decisionId,
        });
        const text =
          result.status === "pending"
            ? `Outcome pending: ${result.reason}`
            : formatOutcome(result.outcome);
        return { content: [{ type: "text", text }], structuredContent: result };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to measure outcome: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "record_outcome",
    {
      title: "Record a SINERA Decision Outcome",
      description:
        "Persists a decision's actual observed outcome and its inferred prediction error, plus " +
        "a per-outcome learning record (deterministic bias estimate and optional free-text " +
        "lessons). Rejects outcomes for decisions whose horizon has not yet elapsed in the data " +
        "(never fabricated) and rejects duplicate outcomes per decision (append-only audit). " +
        "The decision audit trail is never modified. This is the only write path for outcome " +
        "records.",
      inputSchema: z.object({
        decisionId: z.string().describe("Id of the decision to record the outcome for."),
        origin: z.string().describe("Provenance of the outcome record."),
        lessons: z.array(z.string()).optional().describe("Optional free-text lessons (inferred/recommended); never used in calculations."),
      }),
      outputSchema: outcomeWithLearningSchema,
      annotations: { readOnlyHint: false },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [{ type: "text", text: "SINERA MCP: CONVEX_URL is not configured." }],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const queryArgs: RecordOutcomeArgs = {
          decisionId: input.decisionId,
          origin: input.origin,
        };
        if (input.lessons !== undefined) queryArgs.lessons = input.lessons;

        const result = await client.mutation(recordOutcomeRef, queryArgs);
        return {
          content: [
            {
              type: "text",
              text:
                formatOutcome(result.outcome) +
                `\nLearning: ${result.learning.bias.length} bias estimate(s), ${result.learning.lessons.length} lesson(s)`,
            },
          ],
          structuredContent: result,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to record outcome: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "get_outcome",
    {
      title: "Get a SINERA Decision Outcome",
      description:
        "Returns a decision's stored outcome and learning record, or null when none has been " +
        "recorded. Read-only.",
      inputSchema: z.object({
        decisionId: z.string().describe("Id of the decision."),
      }),
      outputSchema: outcomeWithLearningSchema.nullable(),
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [{ type: "text", text: "SINERA MCP: CONVEX_URL is not configured." }],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const result = await client.query(getOutcomeRef, {
          decisionId: input.decisionId,
        });
        const text =
          result === null
            ? `SINERA MCP: no outcome recorded for decision ${input.decisionId}.`
            : formatOutcome(result.outcome);
        return { content: [{ type: "text", text }], structuredContent: result };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to get outcome: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "list_outcomes",
    {
      title: "List SINERA Outcomes",
      description:
        "Returns the recorded outcome history, newest first, with pagination. Read-only.",
      inputSchema: z.object({
        paginationOpts: z.object({
          numItems: z.number().int().nonnegative(),
          cursor: z.string().nullable(),
          endCursor: z.string().optional(),
          maximumRowsRead: z.number().int().optional(),
          maximumBytesRead: z.number().int().optional(),
          id: z.string().optional(),
        }),
      }),
      outputSchema: outcomePaginationResultSchema,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [{ type: "text", text: "SINERA MCP: CONVEX_URL is not configured." }],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const queryArgs: ListOutcomesArgs = {
          paginationOpts: {
            numItems: input.paginationOpts.numItems,
            cursor: input.paginationOpts.cursor,
          },
        };
        if (input.paginationOpts.endCursor !== undefined) queryArgs.paginationOpts.endCursor = input.paginationOpts.endCursor;
        if (input.paginationOpts.maximumRowsRead !== undefined) queryArgs.paginationOpts.maximumRowsRead = input.paginationOpts.maximumRowsRead;
        if (input.paginationOpts.maximumBytesRead !== undefined) queryArgs.paginationOpts.maximumBytesRead = input.paginationOpts.maximumBytesRead;
        if (input.paginationOpts.id !== undefined) queryArgs.paginationOpts.id = input.paginationOpts.id;

        const result = await client.query(listOutcomesRef, queryArgs);
        const lines = [
          `Outcomes (${result.page.length} record(s)${result.isDone ? "" : ", more available"}):`,
          ...result.page.map((outcome) =>
            `- ${outcome.decisionId} | ${outcome.outcomeWindow.label} | revenue ${round2(outcome.outcomeTotals.revenue)}`,
          ),
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: result,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to list outcomes: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "calibration_summary",
    {
      title: "SINERA Calibration Summary",
      description:
        "Aggregates the recorded learning records into a deterministic calibration summary: " +
        "per-metric mean prediction error across outcomes and dominant bias direction. Computed " +
        "on demand; inferred. Read-only.",
      inputSchema: z.object({}),
      outputSchema: calibrationSummarySchema,
      annotations: { readOnlyHint: true },
    },
    async () => {
      if (convexUrl === undefined) {
        return {
          content: [{ type: "text", text: "SINERA MCP: CONVEX_URL is not configured." }],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const summary = await client.query(calibrationSummaryRef, {});
        return {
          content: [{ type: "text", text: formatCalibration(summary) }],
          structuredContent: summary,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to compute calibration summary: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  return server;
});