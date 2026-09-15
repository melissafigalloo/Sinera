/**
 * Controlled business-state query for SINERA.
 *
 * Returns a deterministic snapshot of the current business state: the
 * canonical core metrics for the latest month of data (or an explicitly
 * requested period/scope), computed by the metrics layer, plus freshness
 * metadata. This is the read-only capability exposed to agents via MCP; it
 * never exposes raw database access.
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
import { latestOrderMonth, monthLabel } from "./period";
import type {
  Category,
  Channel,
  CustomerSegment,
  Region,
} from "../../src/domain/business.js";
import type { CoreMetrics } from "../../src/domain/metrics.js";

/** The structured business-state snapshot returned by getBusinessState. */
export interface BusinessStateReport {
  /** The reporting period actually applied. */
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
    /** Epoch ms of the most recent order in the data, or null when empty. */
    lastOrderTimestamp: number | null;
    /** Month label of the latest data, e.g. "2026-10", or null when empty. */
    dataThroughMonth: string | null;
  };
  /** The canonical core metrics, each labeled with unit and information class. */
  metrics: CoreMetrics;
}

/**
 * Return the current business state.
 *
 * When no period is provided, the latest month of order activity is used.
 * Dimension filters (region, channel, category, segment) are passed through
 * to the metrics layer. Read-only and deterministic.
 */
export const getBusinessState = query({
  args: {
    /** Inclusive start of the reporting period (epoch ms). */
    periodStart: v.optional(v.number()),
    /** Exclusive end of the reporting period (epoch ms). */
    periodEnd: v.optional(v.number()),
    region: v.optional(regionValidator),
    channel: v.optional(channelValidator),
    category: v.optional(categoryValidator),
    segment: v.optional(customerSegmentValidator),
  },
  handler: async (ctx, args) => {
    const latest = await latestOrderMonth(ctx);
    const hasExplicitPeriod =
      args.periodStart !== undefined || args.periodEnd !== undefined;
    const periodStart =
      args.periodStart ?? (hasExplicitPeriod ? null : (latest?.periodStart ?? null));
    const periodEnd =
      args.periodEnd ?? (hasExplicitPeriod ? null : (latest?.periodEnd ?? null));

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
    if (args.region !== undefined) baselineArgs.region = args.region;
    if (args.channel !== undefined) baselineArgs.channel = args.channel;
    if (args.category !== undefined) baselineArgs.category = args.category;
    if (args.segment !== undefined) baselineArgs.segment = args.segment;

    const report = await ctx.runQuery(
      api.analytics.coreMetrics.getCoreMetrics,
      baselineArgs,
    );

    const state: BusinessStateReport = {
      period: {
        label: report.period,
        periodStart: report.periodStart,
        periodEnd: report.periodEnd,
      },
      scope: {
        region: args.region ?? null,
        channel: args.channel ?? null,
        category: args.category ?? null,
        segment: args.segment ?? null,
      },
      freshness: {
        lastOrderTimestamp: latest?.lastOrderTimestamp ?? null,
        dataThroughMonth: latest ? monthLabel(latest.lastOrderTimestamp) : null,
      },
      metrics: report.metrics,
    };
    return state;
  },
});