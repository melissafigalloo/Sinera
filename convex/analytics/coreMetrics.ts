/**
 * Deterministic Metrics & Analytics layer for SINERA.
 *
 * Computes the canonical core business metrics (defined once in
 * src/domain/metrics.ts) from the Northstar seed data using only read-only
 * Convex queries. No wall clock is read, no missing values are fabricated, and
 * no metric definition is duplicated: every definition lives in
 * METRIC_DEFINITIONS and is surfaced through getMetricDefinitions.
 *
 * Revenue recognition follows the order status rules: revenue, orders, AOV,
 * and margin are based on fulfilled orders only. Units sold counts item
 * quantities on every order placed in the period (any status), so cancelled
 * and refunded units stay visible as un-recognized demand. The stockout rate
 * uses all orders placed in the period (any status) as its denominator.
 */

import { query } from "../_generated/server";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
  channel as channelValidator,
  category as categoryValidator,
  customerSegment as customerSegmentValidator,
  region as regionValidator,
} from "../schema";
import type {
  Category,
  Channel,
  CustomerSegment,
  Region,
} from "../../src/domain/business.js";
import {
  METRIC_DEFINITIONS_BY_KEY,
  type CoreMetrics,
  type InformationClass,
  type MetricUnit,
  type MetricValue,
} from "../../src/domain/metrics.js";

/** Dimension and time scope applied to a metrics report. */
export interface MetricScope {
  periodStart: number | null;
  periodEnd: number | null;
  region: Region | null;
  channel: Channel | null;
  category: Category | null;
  segment: CustomerSegment | null;
}

/** Structured, strongly typed result of a core metrics computation. */
export interface CoreMetricsReport {
  /** The canonical metrics, each labeled with unit, information class, and period. */
  metrics: CoreMetrics;
  /** Human-readable reporting period, e.g. "2026-08" or "2026-01 to 2026-10". */
  period: string;
  /** Raw period bounds in epoch milliseconds (null when not filtered). */
  periodStart: number | null;
  periodEnd: number | null;
  /** Applied dimension filters (null when not filtered). */
  filters: {
    region: Region | null;
    channel: Channel | null;
    category: Category | null;
    segment: CustomerSegment | null;
  };
}

function monthLabel(epochMs: number): string {
  const date = new Date(epochMs);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/** True when [start, end) spans exactly one calendar month (UTC). */
function isExactMonthRange(start: number, end: number): boolean {
  const date = new Date(start);
  return end === Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function formatPeriod(start: number | null, end: number | null): string {
  if (start !== null && end !== null) {
    if (isExactMonthRange(start, end)) return monthLabel(start);
    const from = monthLabel(start);
    const to = monthLabel(end);
    return from === to ? from : `${from} to ${to}`;
  }
  if (start !== null) return `from ${monthLabel(start)}`;
  if (end !== null) return `through ${monthLabel(end)}`;
  return "all-time";
}

function scopeNote(scope: MetricScope): string {
  const parts: string[] = [];
  if (scope.periodStart !== null) {
    parts.push(`from=${monthLabel(scope.periodStart)}`);
  }
  if (scope.periodEnd !== null) {
    parts.push(`to=${monthLabel(scope.periodEnd)}`);
  }
  if (scope.region !== null) parts.push(`region=${scope.region}`);
  if (scope.channel !== null) parts.push(`channel=${scope.channel}`);
  if (scope.category !== null) parts.push(`category=${scope.category}`);
  if (scope.segment !== null) parts.push(`segment=${scope.segment}`);
  return parts.length > 0 ? parts.join("; ") : "no filters";
}

function metricValue(
  value: number,
  unit: MetricUnit,
  informationClass: InformationClass,
  period: string,
  source: string,
): MetricValue {
  return { value, unit, informationClass, period, source };
}

/**
 * Compute the canonical core business metrics for a given period and
 * dimension scope.
 *
 * Time filtering applies to order-based metrics (orders.createdAt) and to
 * customer metrics as an "acquired by period end" cutoff. Inventory metrics
 * reflect the point-in-time stock snapshot and do not vary by period.
 *
 * Category filtering is order-level: an order is in scope when it contains at
 * least one line item in the category, and its full order value/items are
 * counted. This preserves the canonical order-total revenue basis, which
 * cannot be attributed to a single category.
 */
export const getCoreMetrics = query({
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
    const scope: MetricScope = {
      periodStart: args.periodStart ?? null,
      periodEnd: args.periodEnd ?? null,
      region: args.region ?? null,
      channel: args.channel ?? null,
      category: args.category ?? null,
      segment: args.segment ?? null,
    };
    const { periodStart, periodEnd, region, channel, category, segment } =
      scope;

    const products = await ctx.db.query("products").collect();
    const productById = new Map(products.map((p) => [p._id, p]));

    const customers = await ctx.db.query("customers").collect();
    const customerById = new Map(customers.map((c) => [c._id, c]));

    const allOrderItems = await ctx.db.query("orderItems").collect();
    const itemsByOrder = new Map<Id<"orders">, Doc<"orderItems">[]>();
    for (const item of allOrderItems) {
      const bucket = itemsByOrder.get(item.orderId);
      if (bucket) bucket.push(item);
      else itemsByOrder.set(item.orderId, [item]);
    }

    const baseOrdersQuery =
      region !== null
        ? ctx.db
            .query("orders")
            .withIndex("by_region", (q) => q.eq("region", region))
        : channel !== null
          ? ctx.db
              .query("orders")
              .withIndex("by_channel", (q) => q.eq("channel", channel))
          : ctx.db.query("orders");

    const allOrders = await baseOrdersQuery
      .filter((q) => {
        const predicates: Array<ReturnType<typeof q.eq>> = [];
        if (periodStart !== null) {
          predicates.push(q.gte(q.field("createdAt"), periodStart));
        }
        if (periodEnd !== null) {
          predicates.push(q.lt(q.field("createdAt"), periodEnd));
        }
        if (region !== null) {
          predicates.push(q.eq(q.field("region"), region));
        }
        if (channel !== null) {
          predicates.push(q.eq(q.field("channel"), channel));
        }
        return predicates.length > 0 ? q.and(...predicates) : true;
      })
      .collect();

    const inScopeOrders = allOrders.filter((order) => {
      if (segment !== null) {
        const customer = customerById.get(order.customerId);
        if (customer === undefined || customer.segment !== segment) {
          return false;
        }
      }
      if (category !== null) {
        const orderItems = itemsByOrder.get(order._id) ?? [];
        const containsCategory = orderItems.some(
          (item) => productById.get(item.productId)?.category === category,
        );
        if (!containsCategory) return false;
      }
      return true;
    });

    const fulfilledOrders = inScopeOrders.filter(
      (order) => order.status === "fulfilled",
    );
    const orderCount = fulfilledOrders.length;

    const revenue = fulfilledOrders.reduce(
      (sum, order) => sum + order.total,
      0,
    );

    let unitsSold = 0;
    let cogs = 0;
    for (const order of inScopeOrders) {
      const orderItems = itemsByOrder.get(order._id) ?? [];
      for (const item of orderItems) {
        unitsSold += item.quantity;
        if (order.status === "fulfilled") {
          const product = productById.get(item.productId);
          if (product) cogs += item.quantity * product.unitCost;
        }
      }
    }

    const grossMargin = revenue - cogs;
    const averageOrderValue = orderCount > 0 ? revenue / orderCount : 0;
    const grossMarginPercent = revenue > 0 ? (grossMargin / revenue) * 100 : 0;

    const cancelledCount = inScopeOrders.reduce(
      (sum, order) => sum + (order.status === "cancelled" ? 1 : 0),
      0,
    );
    const stockoutRate =
      inScopeOrders.length > 0
        ? (cancelledCount / inScopeOrders.length) * 100
        : 0;

    const inScopeCustomers = customers.filter((customer) => {
      if (region !== null && customer.region !== region) return false;
      if (channel !== null && customer.channel !== channel) return false;
      if (segment !== null && customer.segment !== segment) return false;
      if (periodEnd !== null && customer.createdAt > periodEnd) return false;
      return true;
    });
    const customerCount = inScopeCustomers.length;
    const churnedCount = inScopeCustomers.reduce(
      (sum, customer) => sum + (customer.status === "churned" ? 1 : 0),
      0,
    );
    const churnRate =
      customerCount > 0 ? (churnedCount / customerCount) * 100 : 0;

    const inventoryRecords = await ctx.db.query("inventory").collect();
    let availablePositions = 0;
    let inventoryTotal = 0;
    for (const record of inventoryRecords) {
      if (region !== null && record.region !== region) continue;
      const product = productById.get(record.productId);
      if (category !== null && product?.category !== category) continue;
      inventoryTotal += 1;
      if (record.onHandQuantity >= record.reorderPoint) {
        availablePositions += 1;
      }
    }
    const inventoryAvailability =
      inventoryTotal > 0 ? (availablePositions / inventoryTotal) * 100 : 0;

    const period = formatPeriod(periodStart, periodEnd);
    const note = scopeNote(scope);

    const metrics: CoreMetrics = {
      revenue: metricValue(
        revenue,
        "currency",
        "observed",
        period,
        `sum of fulfilled order totals | ${note}`,
      ),
      orders: metricValue(
        orderCount,
        "count",
        "observed",
        period,
        `count of fulfilled orders | ${note}`,
      ),
      unitsSold: metricValue(
        unitsSold,
        "units",
        "observed",
        period,
        `sum of quantities on all orders in period (any status) | ${note}`,
      ),
      averageOrderValue: metricValue(
        averageOrderValue,
        "currency",
        "inferred",
        period,
        orderCount > 0
          ? `revenue / orders | ${note}`
          : `revenue / orders (undefined: no fulfilled orders) | ${note}`,
      ),
      grossMargin: metricValue(
        grossMargin,
        "currency",
        "inferred",
        period,
        `revenue - cogs | ${note}`,
      ),
      grossMarginPercent: metricValue(
        grossMarginPercent,
        "percentage",
        "inferred",
        period,
        revenue > 0
          ? `grossMargin / revenue | ${note}`
          : `grossMargin / revenue (undefined: zero revenue) | ${note}`,
      ),
      customerCount: metricValue(
        customerCount,
        "count",
        "observed",
        period,
        `count of customers acquired by period end | ${note}`,
      ),
      churnRate: metricValue(
        churnRate,
        "percentage",
        "inferred",
        period,
        customerCount > 0
          ? `churned / total customers | ${note}`
          : `churned / total customers (undefined: no customers) | ${note}`,
      ),
      inventoryAvailability: metricValue(
        inventoryAvailability,
        "percentage",
        "inferred",
        period,
        `positions with onHand >= reorderPoint (snapshot) | ${note}`,
      ),
      stockoutRate: metricValue(
        stockoutRate,
        "percentage",
        "inferred",
        period,
        inScopeOrders.length > 0
          ? `cancelled / all orders | ${note}`
          : `cancelled / all orders (undefined: no orders) | ${note}`,
      ),
    };

    return {
      metrics,
      period,
      periodStart,
      periodEnd,
      filters: {
        region,
        channel,
        category,
        segment,
      },
    } satisfies CoreMetricsReport;
  },
});

/**
 * Return the canonical metric definitions this layer computes from.
 *
 * Definitions are owned by src/domain/metrics.ts (METRIC_DEFINITIONS) and are
 * surfaced here so clients can render metric metadata without duplicating it.
 */
export const getMetricDefinitions = query({
  args: {},
  handler: async () => METRIC_DEFINITIONS_BY_KEY,
});