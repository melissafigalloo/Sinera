/**
 * Shared baseline resolution for SINERA simulation and scenario queries.
 *
 * Resolves the observed baseline for a requested scope: an explicitly
 * provided period is used as given; otherwise both bounds default to the
 * latest month of order activity. Read-only and deterministic.
 */

import { api } from "../_generated/api";
import type { QueryCtx } from "../_generated/server";
import { latestOrderMonth } from "../analytics/period";
import type {
  Category,
  Channel,
  CustomerSegment,
  Region,
} from "../../src/domain/business.js";
import type { CoreMetrics } from "../../src/domain/metrics.js";

/** Dimension and period scope used to establish the observed baseline. */
export interface BaselineScope {
  periodStart?: number;
  periodEnd?: number;
  region?: Region;
  channel?: Channel;
  category?: Category;
  segment?: CustomerSegment;
}

/** The observed baseline metrics plus its resolved period bounds. */
export interface ObservedBaseline {
  metrics: CoreMetrics;
  /** Epoch-ms end of the observed baseline period; null when no data. */
  periodEnd: number | null;
  /** Epoch-ms start of the observed baseline period; null when no data. */
  periodStart: number | null;
  /** Human-readable label of the baseline period, e.g. "2026-10". */
  periodLabel: string;
}

/**
 * Resolve the observed baseline for a scope.
 *
 * An explicitly provided period is used as given; otherwise both bounds
 * default to the latest month of order activity.
 */
export async function loadBaseline(
  ctx: QueryCtx,
  scope: BaselineScope,
): Promise<ObservedBaseline> {
  const latest = await latestOrderMonth(ctx);
  const hasExplicitPeriod =
    scope.periodStart !== undefined || scope.periodEnd !== undefined;
  const periodStart =
    scope.periodStart ?? (hasExplicitPeriod ? null : (latest?.periodStart ?? null));
  const periodEnd =
    scope.periodEnd ?? (hasExplicitPeriod ? null : (latest?.periodEnd ?? null));

  const baselineArgs: {
    periodStart?: number;
    periodEnd?: number;
    region?: Region;
    channel?: Channel;
    category?: Category;
    segment?: CustomerSegment;
  } = {};
  if (periodStart !== null) baselineArgs.periodStart = periodStart;
  if (periodEnd !== null) baselineArgs.periodEnd = periodEnd;
  if (scope.region !== undefined) baselineArgs.region = scope.region;
  if (scope.channel !== undefined) baselineArgs.channel = scope.channel;
  if (scope.category !== undefined) baselineArgs.category = scope.category;
  if (scope.segment !== undefined) baselineArgs.segment = scope.segment;

  const baseline = await ctx.runQuery(
    api.analytics.coreMetrics.getCoreMetrics,
    baselineArgs,
  );
  return {
    metrics: baseline.metrics,
    periodEnd: baseline.periodEnd,
    periodStart: baseline.periodStart,
    periodLabel: baseline.period,
  };
}