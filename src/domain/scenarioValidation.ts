/**
 * Deterministic scenario validation for SINERA.
 *
 * Structural and semantic validation of a Scenario before it is simulated.
 * Invalid scenarios must be rejected; the returned errors are surfaced to the
 * caller so the LLM can repair the specification. Pure and deterministic.
 */

import type { MetricKey } from "./metrics.js";
import { METRIC_KEYS } from "./signals.js";
import type { Scenario, ScenarioTarget, ScenarioRisk } from "./scenarios.js";
import { timeHorizonToMonths } from "./simulation/index.js";

/** The valid metric units, mirroring MetricUnit. */
const METRIC_UNITS = [
  "currency",
  "count",
  "units",
  "ratio",
  "percentage",
  "rate",
] as const;

/** The valid information classes, mirroring InformationClass. */
const INFORMATION_CLASSES = [
  "observed",
  "inferred",
  "assumed",
  "simulated",
  "recommended",
] as const;

/** The valid constraint kinds. */
const CONSTRAINT_KINDS = [
  "capacity",
  "budget",
  "time",
  "policy",
  "supply",
  "other",
] as const;

/** The valid severities. */
const SEVERITIES = ["low", "medium", "high"] as const;

/** The valid time units. */
const TIME_UNITS = ["days", "weeks", "months", "quarters", "years"] as const;

/** Result of validating a scenario. */
export interface ScenarioValidation {
  isValid: boolean;
  errors: string[];
}

function isMetricKey(value: string): value is MetricKey {
  return (METRIC_KEYS as readonly string[]).includes(value);
}

function validateTarget(target: ScenarioTarget, index: number, errors: string[]): void {
  const label = `targets[${index}]`;
  if (!isMetricKey(target.metricKey)) {
    errors.push(`${label}.metricKey "${target.metricKey}" is not a core metric.`);
  }
  if (!METRIC_UNITS.includes(target.unit as (typeof METRIC_UNITS)[number])) {
    errors.push(`${label}.unit "${target.unit}" is not a valid metric unit.`);
  }
  if (!Number.isFinite(target.value)) {
    errors.push(`${label}.value must be a finite number.`);
  }
  if (target.period.trim() === "") {
    errors.push(`${label}.period must be set.`);
  }
  if (!INFORMATION_CLASSES.includes(target.informationClass as (typeof INFORMATION_CLASSES)[number])) {
    errors.push(`${label}.informationClass "${target.informationClass}" is invalid.`);
  }
}

function validateRisk(risk: ScenarioRisk, index: number, errors: string[]): void {
  const label = `risks[${index}]`;
  if (!isMetricKey(risk.metricKey)) {
    errors.push(`${label}.metricKey "${risk.metricKey}" is not a core metric.`);
  }
  if (!SEVERITIES.includes(risk.likelihood)) {
    errors.push(`${label}.likelihood "${risk.likelihood}" is invalid.`);
  }
  if (!SEVERITIES.includes(risk.impact)) {
    errors.push(`${label}.impact "${risk.impact}" is invalid.`);
  }
  if (!SEVERITIES.includes(risk.sensitivity)) {
    errors.push(`${label}.sensitivity "${risk.sensitivity}" is invalid.`);
  }
}

/**
 * Validate a scenario deterministically.
 *
 * Structural rules: name and validity present; a positive horizon of at least
 * one month; targets, risks, success and risk metrics reference core metrics;
 * constraint kinds valid; baseline metrics, when provided, reference core
 * metrics. Returns all errors found rather than failing fast.
 */
export function validateScenario(scenario: Scenario): ScenarioValidation {
  const errors: string[] = [];

  if (scenario.name.trim() === "") {
    errors.push("scenario.name must be set.");
  }
  if (scenario.validity.trim() === "") {
    errors.push("scenario.validity must be set.");
  }

  const horizon = scenario.timeHorizon;
  if (!Number.isFinite(horizon.value) || horizon.value <= 0) {
    errors.push("timeHorizon.value must be a positive number.");
  }
  if (!TIME_UNITS.includes(horizon.unit)) {
    errors.push(`timeHorizon.unit "${horizon.unit}" is invalid.`);
  } else if (timeHorizonToMonths(horizon) < 1) {
    errors.push("timeHorizon must span at least one month.");
  }

  if (scenario.successMetrics.length === 0) {
    errors.push("successMetrics must not be empty.");
  }
  for (const key of scenario.successMetrics) {
    if (!isMetricKey(key)) {
      errors.push(`successMetrics contains non-metric key "${key}".`);
    }
  }
  for (const key of scenario.riskMetrics) {
    if (!isMetricKey(key)) {
      errors.push(`riskMetrics contains non-metric key "${key}".`);
    }
  }

  scenario.targets.forEach((target, index) => validateTarget(target, index, errors));
  scenario.risks.forEach((risk, index) => validateRisk(risk, index, errors));

  scenario.constraints.forEach((constraint, index) => {
    const label = `constraints[${index}]`;
    if (!CONSTRAINT_KINDS.includes(constraint.kind)) {
      errors.push(`${label}.kind "${constraint.kind}" is invalid.`);
    }
    if (constraint.description.trim() === "") {
      errors.push(`${label}.description must be set.`);
    }
    if (constraint.bound !== undefined && !Number.isFinite(constraint.bound)) {
      errors.push(`${label}.bound must be a finite number.`);
    }
    if (
      constraint.metricKey !== undefined &&
      !isMetricKey(constraint.metricKey)
    ) {
      errors.push(`${label}.metricKey "${constraint.metricKey}" is not a core metric.`);
    }
  });

  scenario.interventions.forEach((intervention, index) => {
    const label = `interventions[${index}]`;
    if (intervention.name.trim() === "") {
      errors.push(`${label}.name must be set.`);
    }
    if (
      !INFORMATION_CLASSES.includes(
        intervention.informationClass as (typeof INFORMATION_CLASSES)[number],
      )
    ) {
      errors.push(`${label}.informationClass is invalid.`);
    }
  });

  scenario.assumptions.forEach((assumption, index) => {
    const label = `assumptions[${index}]`;
    if (assumption.id.trim() === "" || assumption.statement.trim() === "") {
      errors.push(`${label}.id and statement must be set.`);
    }
    if (
      !INFORMATION_CLASSES.includes(
        assumption.informationClass as (typeof INFORMATION_CLASSES)[number],
      )
    ) {
      errors.push(`${label}.informationClass is invalid.`);
    }
  });

  if (scenario.baseline.metrics !== undefined) {
    for (const key of METRIC_KEYS) {
      const value = scenario.baseline.metrics[key];
      if (!Number.isFinite(value.value)) {
        errors.push(`baseline.metrics.${key}.value must be a finite number.`);
      }
    }
  }

  return { isValid: errors.length === 0, errors };
}