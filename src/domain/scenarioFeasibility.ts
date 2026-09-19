/**
 * Deterministic scenario feasibility for SINERA.
 *
 * Evaluates a scenario's explicit constraints against the simulated results.
 * Constraints supported by the model are evaluated automatically; constraints
 * the model cannot express (budget spend, policy) are marked
 * "not-assessed" and surfaced as assumptions rather than silently ignored.
 * Pure and deterministic.
 */

import type { Constraint, Scenario } from "./scenarios.js";
import type { SimulationResult } from "./simulation/index.js";
import { timeHorizonToMonths } from "./simulation/index.js";

/** Outcome of evaluating a single constraint against simulated results. */
export type ConstraintStatus = "ok" | "violated" | "not-assessed";

/** One constraint evaluation. */
export interface ConstraintViolation {
  constraintIndex: number;
  kind: Constraint["kind"];
  description: string;
  status: ConstraintStatus;
  /** The bound the constraint imposes, when provided. */
  bound: number | null;
  /** The simulated value the constraint is compared against, when evaluable. */
  observed: number | null;
  /** Human-readable note on how the constraint was (or was not) evaluated. */
  note: string | null;
}

/** The feasibility report for a scenario. */
export interface FeasibilityReport {
  /** False when at least one automatically-evaluable constraint is violated. */
  feasible: boolean;
  violations: ConstraintViolation[];
}

/** Max simulated orders across all projected periods. */
function maxOrdersPerPeriod(result: SimulationResult): number {
  let max = 0;
  for (const period of result.periods) {
    const orders = period.metrics.orders.value;
    if (orders > max) max = orders;
  }
  return max;
}

/**
 * Evaluate a scenario's constraints against its simulated result.
 *
 * Kind defaults when no metricKey is given:
 * - capacity → bound is max orders per period (metricKey "orders").
 * - supply → bound is a max stockout rate (metricKey "stockoutRate"); set
 *   metricKey "inventoryAvailability" for a minimum-availability floor.
 * - time → bound is the maximum horizon in months.
 * - budget / policy / other → not automatically evaluable (assumed).
 */
export function assessFeasibility(
  scenario: Scenario,
  result: SimulationResult,
): FeasibilityReport {
  const violations: ConstraintViolation[] = scenario.constraints.map(
    (constraint, index) => {
      const metricKey = constraint.metricKey ?? defaultMetricFor(constraint.kind);
      const bound = constraint.bound ?? null;

      switch (constraint.kind) {
        case "capacity": {
          if (bound === null) return notAssessed(constraint, index, null, "capacity bound not provided.");
          const observed = maxOrdersPerPeriod(result);
          return evaluate(
            constraint,
            index,
            bound,
            observed,
            observed > bound ? "violated" : "ok",
            observed > bound
              ? "capacity exceeded: simulated peak orders above the bound."
              : "capacity satisfied.",
          );
        }
        case "supply": {
          if (bound === null) return notAssessed(constraint, index, null, "supply bound not provided.");
          if (metricKey === "inventoryAvailability") {
            const observed = result.totals.averageAvailability;
            return evaluate(
              constraint,
              index,
              bound,
              observed,
              observed < bound ? "violated" : "ok",
              observed < bound
                ? "availability floor violated: simulated availability below the bound."
                : "availability floor satisfied.",
            );
          }
          const observed = result.totals.averageStockoutRate;
          return evaluate(
            constraint,
            index,
            bound,
            observed,
            observed > bound ? "violated" : "ok",
            observed > bound
              ? "stockout ceiling violated: simulated stockout rate above the bound."
              : "stockout ceiling satisfied.",
          );
        }
        case "time": {
          if (bound === null) return notAssessed(constraint, index, null, "time bound not provided.");
          const observed = timeHorizonToMonths(scenario.timeHorizon);
          return evaluate(
            constraint,
            index,
            bound,
            observed,
            observed > bound ? "violated" : "ok",
            observed > bound
              ? "horizon exceeds the time bound."
              : "horizon within the time bound.",
          );
        }
        case "budget":
          return notAssessed(
            constraint,
            index,
            null,
            "budget constraints are not automatically evaluable: the driver model has no spend dimension; treated as assumed.",
          );
        case "policy":
          return notAssessed(
            constraint,
            index,
            null,
            "policy constraints are not automatically evaluable; treated as assumed.",
          );
        case "other":
          return notAssessed(
            constraint,
            index,
            null,
            "unsupported constraint kind; treated as assumed.",
          );
      }
    },
  );

  const feasible = !violations.some((v) => v.status === "violated");
  return { feasible, violations };
}

function defaultMetricFor(kind: Constraint["kind"]): string | undefined {
  switch (kind) {
    case "capacity":
      return "orders";
    case "supply":
      return "stockoutRate";
    default:
      return undefined;
  }
}

function evaluate(
  constraint: Constraint,
  index: number,
  bound: number,
  observed: number,
  status: ConstraintStatus,
  note: string,
): ConstraintViolation {
  return {
    constraintIndex: index,
    kind: constraint.kind,
    description: constraint.description,
    status,
    bound,
    observed,
    note,
  };
}

function notAssessed(
  constraint: Constraint,
  index: number,
  bound: number | null,
  note: string,
): ConstraintViolation {
  return {
    constraintIndex: index,
    kind: constraint.kind,
    description: constraint.description,
    status: "not-assessed",
    bound,
    observed: null,
    note,
  };
}