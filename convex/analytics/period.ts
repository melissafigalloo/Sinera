/**
 * Shared helpers for resolving business periods from Convex data.
 *
 * The Northstar data stores analytics dates as explicit epoch-millisecond
 * fields (e.g. orders.createdAt). These helpers derive the latest month of
 * order activity from the data itself so analytics and simulation layers can
 * agree on what "current" means, without reading the wall clock.
 */

import type { QueryCtx } from "../_generated/server";

/** The latest month of order activity, with its exact bounds. */
export interface LatestOrderPeriod {
  /** Epoch ms of the first day of the latest month (UTC). */
  periodStart: number;
  /** Epoch ms of the first day of the month after the latest (UTC). */
  periodEnd: number;
  /** Epoch ms of the most recent order in the data. */
  lastOrderTimestamp: number;
}

/** Format an epoch-ms timestamp as "YYYY-MM" (UTC). */
export function monthLabel(epochMs: number): string {
  const date = new Date(epochMs);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/** Add `months` months to an epoch-ms timestamp, returning the first day of the resulting month (UTC). */
export function addMonths(epochMs: number, months: number): number {
  const date = new Date(epochMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1);
}

/**
 * Resolve the latest month of order activity, or null when there are no
 * orders. Deterministic: derived purely from orders.createdAt.
 */
export async function latestOrderMonth(
  ctx: QueryCtx,
): Promise<LatestOrderPeriod | null> {
  const orders = await ctx.db.query("orders").collect();
  let latestTs = 0;
  for (const order of orders) {
    if (order.createdAt > latestTs) latestTs = order.createdAt;
  }
  if (latestTs === 0) return null;
  const date = new Date(latestTs);
  return {
    periodStart: Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1),
    periodEnd: Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1),
    lastOrderTimestamp: latestTs,
  };
}