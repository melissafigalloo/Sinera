/**
 * Deterministic scenario queries for SINERA.
 *
 * simulateScenario validates and runs one what-if scenario against the
 * observed baseline and reports feasibility, sensitivity, and an inferred
 * risk score. compareScenarios projects several scenarios plus the base case
 * (observed-baseline projection with default drivers) and reports revenue and
 * margin impact, operational risk, constraint violations, and ranking.
 *
 * Read-only and deterministic. The LLM supplies the scenario specification
 * but never observed data: the baseline is always resolved from the analytics
 * layer. Invalid scenarios are rejected; valid-but-infeasible scenarios are
 * marked infeasible rather than silently accepted.
 */

import { query } from "./_generated/server";
import { v } from "convex/values";
import {
  channel as channelValidator,
  category as categoryValidator,
  customerSegment as customerSegmentValidator,
  region as regionValidator,
} from "./schema";
import { loadBaseline } from "./simulation/baseline";
import { METRIC_KEYS } from "../src/domain/signals.js";
import { validateScenario } from "../src/domain/scenarioValidation.js";
import { assessFeasibility } from "../src/domain/scenarioFeasibility.js";
import {
  compareScenarios,
  computeRiskScore,
  summarizeSensitivity,
  type RiskScore,
  type ScenarioComparisonReport,
  type ScenarioResult,
  type ScenarioSimulationReport,
  type SensitivitySummary,
  type SensitivityMode,
} from "../src/domain/scenarioComparison.js";
import {
  computeSensitivity,
  driversFromInterventions,
  projectSimulation,
  DEFAULT_SIMULATION_DRIVERS,
  type SensitivityReport,
  type SimulationSpec,
} from "../src/domain/simulation/index.js";
import type { Scenario } from "../src/domain/scenarios.js";
import type { MetricKey } from "../src/domain/metrics.js";

const timeUnitValidator = v.union(
  v.literal("days"),
  v.literal("weeks"),
  v.literal("months"),
  v.literal("quarters"),
  v.literal("years"),
);

const informationClassValidator = v.union(
  v.literal("observed"),
  v.literal("inferred"),
  v.literal("assumed"),
  v.literal("simulated"),
  v.literal("recommended"),
);

const severityValidator = v.union(
  v.literal("low"),
  v.literal("medium"),
  v.literal("high"),
);

const horizonValidator = v.object({
  value: v.number(),
  unit: timeUnitValidator,
});

const assumptionValidator = v.object({
  id: v.string(),
  statement: v.string(),
  informationClass: informationClassValidator,
  parameter: v.optional(v.string()),
  value: v.optional(v.union(v.string(), v.number())),
});

const constraintValidator = v.object({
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

const interventionValidator = v.object({
  name: v.string(),
  description: v.string(),
  parameters: v.record(
    v.string(),
    v.union(v.string(), v.number(), v.boolean(), v.null()),
  ),
  informationClass: informationClassValidator,
});

const targetValidator = v.object({
  metricKey: v.string(),
  value: v.number(),
  unit: v.string(),
  period: v.string(),
  informationClass: informationClassValidator,
});

const riskValidator = v.object({
  id: v.string(),
  description: v.string(),
  metricKey: v.string(),
  likelihood: severityValidator,
  impact: severityValidator,
  sensitivity: severityValidator,
});

const scenarioBaselineValidator = v.object({
  description: v.string(),
});

const scenarioValidator = v.object({
  name: v.string(),
  baseline: scenarioBaselineValidator,
  interventions: v.array(interventionValidator),
  targets: v.array(targetValidator),
  timeHorizon: horizonValidator,
  assumptions: v.array(assumptionValidator),
  constraints: v.array(constraintValidator),
  successMetrics: v.array(v.string()),
  riskMetrics: v.array(v.string()),
  risks: v.array(riskValidator),
  validity: v.string(),
});

const sensitivityModeValidator = v.union(
  v.literal("off"),
  v.literal("top"),
  v.literal("full"),
);

/** Build the domain Scenario from validated query input. */
function toDomainScenario(input: {
  name: string;
  baseline: { description: string };
  interventions: unknown[];
  targets: unknown[];
  timeHorizon: { value: number; unit: "days" | "weeks" | "months" | "quarters" | "years" };
  assumptions: unknown[];
  constraints: unknown[];
  successMetrics: string[];
  riskMetrics: string[];
  risks: unknown[];
  validity: string;
}): Scenario {
  return {
    name: input.name,
    baseline: { description: input.baseline.description },
    interventions: input.interventions as Scenario["interventions"],
    targets: input.targets as Scenario["targets"],
    timeHorizon: input.timeHorizon,
    assumptions: input.assumptions as Scenario["assumptions"],
    constraints: input.constraints as Scenario["constraints"],
    successMetrics: input.successMetrics as MetricKey[],
    riskMetrics: input.riskMetrics as MetricKey[],
    risks: input.risks as Scenario["risks"],
    validity: input.validity,
  };
}

/** Resolve the sensitivity summary + full report (for risk) in one place. */
function resolveSensitivity(
  baseline: Parameters<typeof projectSimulation>[0],
  spec: SimulationSpec,
  mode: SensitivityMode,
): { summary: SensitivitySummary | null; report: SensitivityReport | null } {
  if (mode === "off") return { summary: null, report: null };
  const report = computeSensitivity(baseline, spec);
  return { summary: summarizeSensitivity(report, mode), report };
}

/**
 * Simulate one scenario.
 *
 * The scenario is validated (invalid scenarios are rejected), the observed
 * baseline is resolved from the analytics layer, intervention parameters are
 * mapped deterministically onto drivers, and the projection is run. Returns
 * the simulated horizon, feasibility report, optional sensitivity summary,
 * and the inferred risk score.
 */
export const simulateScenario = query({
  args: {
    scenario: scenarioValidator,
    sensitivityMode: v.optional(sensitivityModeValidator),
    periodStart: v.optional(v.number()),
    periodEnd: v.optional(v.number()),
    region: v.optional(regionValidator),
    channel: v.optional(channelValidator),
    category: v.optional(categoryValidator),
    segment: v.optional(customerSegmentValidator),
  },
  handler: async (ctx, args) => {
    const scenario = toDomainScenario(args.scenario);
    const validation = validateScenario(scenario);
    if (!validation.isValid) {
      throw new Error(
        `simulateScenario: invalid scenario: ${validation.errors.join("; ")}`,
      );
    }

    const baseline = await loadBaseline(ctx, args);
    const mapped = driversFromInterventions(scenario.interventions);
    const spec: SimulationSpec = {
      horizon: scenario.timeHorizon,
      drivers: mapped.drivers,
      baselinePeriodEnd: baseline.periodEnd,
    };
    const result = projectSimulation(baseline.metrics, spec);
    const feasibility = assessFeasibility(scenario, result);

    const mode: SensitivityMode = args.sensitivityMode ?? "top";
    const { summary, report } = resolveSensitivity(
      baseline.metrics,
      spec,
      mode,
    );
    const risk = report
      ? computeRiskScore(result, feasibility, report)
      : null;

    const output: ScenarioSimulationReport = {
      scenario: { name: scenario.name, validity: scenario.validity },
      baseline: { periodLabel: baseline.periodLabel, metrics: baseline.metrics },
      simulation: result,
      feasibility,
      sensitivity: summary,
      risk,
      scenarioAssumptions: [...scenario.assumptions, ...mapped.assumptions],
      unresolvedParameters: mapped.unresolved,
    };
    return output;
  },
});

/**
 * Compare several scenarios against the base case.
 *
 * All scenarios must share the same time horizon. The base case is the
 * observed-baseline projection with default (no-op) drivers. Each scenario is
 * simulated deterministically; the comparison reports revenue and margin
 * impact, operational risk, constraint violations, sensitivity, and ranking
 * by the ordering metric (default "revenue").
 */
export const compareScenariosQuery = query({
  args: {
    scenarios: v.array(scenarioValidator),
    orderingMetricKey: v.optional(v.string()),
    sensitivityMode: v.optional(sensitivityModeValidator),
    periodStart: v.optional(v.number()),
    periodEnd: v.optional(v.number()),
    region: v.optional(regionValidator),
    channel: v.optional(channelValidator),
    category: v.optional(categoryValidator),
    segment: v.optional(customerSegmentValidator),
  },
  handler: async (ctx, args) => {
    if (args.scenarios.length === 0) {
      throw new Error("compareScenarios: at least one scenario is required.");
    }

    const horizon = args.scenarios[0]?.timeHorizon;
    if (horizon === undefined) {
      throw new Error("compareScenarios: no scenarios provided.");
    }
    for (let i = 0; i < args.scenarios.length; i++) {
      const scenario = toDomainScenario(args.scenarios[i]);
      const validation = validateScenario(scenario);
      if (!validation.isValid) {
        throw new Error(
          `compareScenarios: invalid scenario ${i + 1}: ${validation.errors.join("; ")}`,
        );
      }
      const other = args.scenarios[i]?.timeHorizon;
      if (
        other !== undefined &&
        (other.value !== horizon.value || other.unit !== horizon.unit)
      ) {
        throw new Error(
          "compareScenarios: all scenarios must share the same time horizon.",
        );
      }
    }

    const baseline = await loadBaseline(ctx, args);
    const orderingMetricKey: MetricKey =
      args.orderingMetricKey !== undefined &&
      METRIC_KEYS.includes(args.orderingMetricKey as MetricKey)
        ? (args.orderingMetricKey as MetricKey)
        : "revenue";
    const mode: SensitivityMode = args.sensitivityMode ?? "top";

    const scenarioResults: ScenarioResult[] = [];
    for (let i = 0; i < args.scenarios.length; i++) {
      const scenario = toDomainScenario(args.scenarios[i]);
      const mapped = driversFromInterventions(scenario.interventions);
      const spec: SimulationSpec = {
        horizon,
        drivers: mapped.drivers,
        baselinePeriodEnd: baseline.periodEnd,
      };
      const simulation = projectSimulation(baseline.metrics, spec);
      const feasibility = assessFeasibility(scenario, simulation);
      const { summary, report } = resolveSensitivity(
        baseline.metrics,
        spec,
        mode,
      );
      const risk = report
        ? computeRiskScore(simulation, feasibility, report)
        : null;
      scenarioResults.push({
        scenarioId: `scenario-${i + 1}`,
        name: scenario.name,
        simulation,
        feasibility,
        risk,
        sensitivity: summary,
      });
    }

    const baseSpec: SimulationSpec = {
      horizon,
      drivers: { ...DEFAULT_SIMULATION_DRIVERS },
      baselinePeriodEnd: baseline.periodEnd,
    };
    const baseSimulation = projectSimulation(baseline.metrics, baseSpec);
    const baseFeasibility = assessFeasibility(
      {
        name: "Base case",
        baseline: { description: "Observed-baseline projection with default drivers." },
        interventions: [],
        targets: [],
        timeHorizon: horizon,
        assumptions: [],
        constraints: [],
        successMetrics: [],
        riskMetrics: [],
        risks: [],
        validity: "Base case: observed baseline projected with no drivers changed.",
      },
      baseSimulation,
    );
    const { summary: baseSummary, report: baseReport } = resolveSensitivity(
      baseline.metrics,
      baseSpec,
      mode,
    );
    const baseCase: ScenarioResult = {
      scenarioId: "base-case",
      name: "Base case",
      simulation: baseSimulation,
      feasibility: baseFeasibility,
      risk: baseReport
        ? computeRiskScore(baseSimulation, baseFeasibility, baseReport)
        : null,
      sensitivity: baseSummary,
    };

    const comparison: ScenarioComparisonReport = compareScenarios(
      baseCase,
      scenarioResults,
      orderingMetricKey,
    );
    return comparison;
  },
});

/** Re-export scenario report types for typed clients. */
export type {
  RiskScore,
  ScenarioComparisonReport,
  ScenarioSimulationReport,
  SensitivitySummary,
} from "../src/domain/scenarioComparison.js";