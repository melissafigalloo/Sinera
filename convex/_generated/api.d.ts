/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as analytics_coreMetrics from "../analytics/coreMetrics.js";
import type * as analytics_investigation from "../analytics/investigation.js";
import type * as analytics_period from "../analytics/period.js";
import type * as analytics_signals from "../analytics/signals.js";
import type * as analytics_state from "../analytics/state.js";
import type * as decisions from "../decisions.js";
import type * as health from "../health.js";
import type * as outcomes from "../outcomes.js";
import type * as scenarioShapes from "../scenarioShapes.js";
import type * as scenarios from "../scenarios.js";
import type * as seed from "../seed.js";
import type * as simulation_baseline from "../simulation/baseline.js";
import type * as simulation_runSimulation from "../simulation/runSimulation.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  "analytics/coreMetrics": typeof analytics_coreMetrics;
  "analytics/investigation": typeof analytics_investigation;
  "analytics/period": typeof analytics_period;
  "analytics/signals": typeof analytics_signals;
  "analytics/state": typeof analytics_state;
  decisions: typeof decisions;
  health: typeof health;
  outcomes: typeof outcomes;
  scenarioShapes: typeof scenarioShapes;
  scenarios: typeof scenarios;
  seed: typeof seed;
  "simulation/baseline": typeof simulation_baseline;
  "simulation/runSimulation": typeof simulation_runSimulation;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
