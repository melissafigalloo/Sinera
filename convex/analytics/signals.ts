/**
 * Deterministic signal detection query for SINERA.
 *
 * Assembles a series of observed business-state snapshots (the base period
 * plus `lookbackPeriods` prior months) by reusing the existing
 * get_business_state capability, then runs the pure Signal Agent detector
 * (src/domain/signals.ts). Read-only and deterministic; exposes no raw
 * database access.
 */

import { query } from "../_generated/server";
import { api } from "../_generated/api";
import { v } from "convex/values";
import {
  channel as channelValidator,
  category as categoryValidator,
  customerSegment as customerSegmentValidator,
  region as regionValidator,
} from "../schema";
import { addMonths, latestOrderMonth } from "./period";
import {
  DEFAULT_DETECTION_POLICY,
  detectSignals,
  type DetectionPolicy,
  type Signal,
} from "../../src/domain/signals.js";
import type { CoreMetrics } from "../../src/domain/metrics.js";
import type { BusinessStateReport } from "./state";
import type {
  Category,
  Channel,
  CustomerSegment,
  Region,
} from "../../src/domain/business.js";

/** One observed snapshot in the analysis window. */
export interface SignalSeriesEntry {
  period: string;
  metrics: CoreMetrics;
}

/** The full signal analysis returned by getSignals. */
export interface SignalAnalysis {
  /** The base (latest) reporting period applied. */
  period: {
    label: string;
    periodStart: number | null;
    periodEnd: number | null;
  };
  /** The dimension filters applied (null = unfiltered). */
  scope: {
    region: Region | null;
    channel: Channel | null;
    category: Category | null;
    segment: CustomerSegment | null;
  };
  /** How current the data is. */
  freshness: {
    lastOrderTimestamp: number | null;
    dataThroughMonth: string | null;
  };
  /** The observed snapshot window used, oldest → newest. */
  series: SignalSeriesEntry[];
  /** The detected change signals (all informationClass "inferred"). */
  signals: Signal[];
  /** The thresholds applied (informationClass "assumed"). */
  policy: DetectionPolicy & { informationClass: "assumed" };
  /** Plain-text summary for agents. */
  summary: string;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Detect what is changing in the observed business state.
 *
 * When no period is provided, the latest month of order activity is the base
 * period. The window is the base month plus `lookbackPeriods` prior months;
 * leading months with no order activity are dropped (except the base), so the
 * detector never reports spurious "emergence" signals against empty periods.
 */
export const getSignals = query({
  args: {
    /** Inclusive start of the base (latest) reporting period (epoch ms). */
    periodStart: v.optional(v.number()),
    /** Exclusive end of the base (latest) reporting period (epoch ms). */
    periodEnd: v.optional(v.number()),
    region: v.optional(regionValidator),
    channel: v.optional(channelValidator),
    category: v.optional(categoryValidator),
    segment: v.optional(customerSegmentValidator),
    /** Number of prior periods to compare against (1-12). */
    lookbackPeriods: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const latest = await latestOrderMonth(ctx);
    const hasExplicitPeriod =
      args.periodStart !== undefined || args.periodEnd !== undefined;
    const periodStart =
      args.periodStart ?? (hasExplicitPeriod ? null : (latest?.periodStart ?? null));
    const periodEnd =
      args.periodEnd ?? (hasExplicitPeriod ? null : (latest?.periodEnd ?? null));

    const lookbackPeriods = clampInt(
      args.lookbackPeriods ?? DEFAULT_DETECTION_POLICY.lookbackPeriods,
      1,
      12,
    );
    const policy: DetectionPolicy = {
      ...DEFAULT_DETECTION_POLICY,
      lookbackPeriods,
    };

    const scopeArgs: {
      region?: Region;
      channel?: Channel;
      category?: Category;
      segment?: CustomerSegment;
    } = {};
    if (args.region !== undefined) scopeArgs.region = args.region;
    if (args.channel !== undefined) scopeArgs.channel = args.channel;
    if (args.category !== undefined) scopeArgs.category = args.category;
    if (args.segment !== undefined) scopeArgs.segment = args.segment;

    const scope = {
      region: args.region ?? null,
      channel: args.channel ?? null,
      category: args.category ?? null,
      segment: args.segment ?? null,
    };

    // No data at all: return a single all-time snapshot and no signals.
    if (periodStart === null || periodEnd === null) {
      const base = await ctx.runQuery(
        api.analytics.state.getBusinessState,
        scopeArgs,
      );
      const analysis: SignalAnalysis = {
        period: base.period,
        scope,
        freshness: base.freshness,
        series: [{ period: base.period.label, metrics: base.metrics }],
        signals: [],
        policy: { ...policy, informationClass: "assumed" },
        summary: "No order data available; no signals detected.",
      };
      return analysis;
    }

    // Build the window oldest → newest: lookback prior months + the base month.
    const windowPeriods: Array<{ start: number; end: number }> = [];
    for (let back = lookbackPeriods; back >= 1; back--) {
      windowPeriods.push({
        start: addMonths(periodStart, -back),
        end: addMonths(periodStart, -(back - 1)),
      });
    }
    windowPeriods.push({ start: periodStart, end: periodEnd });

    const windowStates: BusinessStateReport[] = [];
    for (const p of windowPeriods) {
      const state = await ctx.runQuery(
        api.analytics.state.getBusinessState,
        { ...scopeArgs, periodStart: p.start, periodEnd: p.end },
      );
      windowStates.push(state);
    }
    const baseState = windowStates.at(-1);
    if (baseState === undefined) {
      throw new Error("getSignals: failed to resolve base period state.");
    }

    // Drop leading months with no order activity (never the base) so the
    // detector does not compare against empty periods.
    const activeStates = windowStates
      .slice(0, -1)
      .filter((s) => s.metrics.orders.value > 0);
    activeStates.push(baseState);

    const series: SignalSeriesEntry[] = activeStates.map((s) => ({
      period: s.period.label,
      metrics: s.metrics,
    }));
    const report = detectSignals(
      series.map((s) => s.metrics),
      policy,
    );

    const analysis: SignalAnalysis = {
      period: baseState.period,
      scope,
      freshness: baseState.freshness,
      series,
      signals: report.signals,
      policy: { ...policy, informationClass: "assumed" },
      summary: report.summary,
    };
    return analysis;
  },
});