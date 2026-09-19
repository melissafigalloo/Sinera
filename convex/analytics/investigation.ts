/**
 * Deterministic investigation query for SINERA.
 *
 * The Investigation Agent explains why a detected business signal is
 * occurring. This read-only query anchors the signal deterministically (by
 * reusing the Signal Agent's getSignals capability so the caller cannot inject
 * values), gathers an evidence package from the analytics layer and the source
 * tables, and runs the pure investigation engine (src/domain/investigation.ts).
 *
 * Read-only and deterministic: no wall clock is read and no values are
 * fabricated. Every evidence item and fingerprint carries an information class
 * and source; every hypothesis is labeled inferred.
 */

import { query } from "../_generated/server";
import { api } from "../_generated/api";
import { v } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import {
  channel as channelValidator,
  category as categoryValidator,
  customerSegment as customerSegmentValidator,
  region as regionValidator,
} from "../schema";
import { addMonths, monthLabel } from "./period";
import {
  DEFAULT_INVESTIGATION_POLICY,
  buildReport,
  detectFingerprints,
  rankHypotheses,
  type AvailabilityEvidence,
  type CancellationEvidence,
  type ChurnEvidence,
  type Decomposition,
  type DecompositionFactor,
  type DemandEvidence,
  type DriverContribution,
  type EvidenceSlice,
  type InvestigationPolicy,
  type MixEvidence,
  type PriceStepEvidence,
  type SourceMeasures,
} from "../../src/domain/investigation.js";
import { METRIC_KEYS } from "../../src/domain/signals.js";
import type { SignalAnalysis } from "./signals";
import {
  METRIC_DEFINITIONS_BY_KEY,
  type CoreMetrics,
  type InformationClass,
  type MetricKey,
  type MetricUnit,
} from "../../src/domain/metrics.js";
import type {
  Category,
  Channel,
  CustomerSegment,
  Region,
} from "../../src/domain/business.js";

const REGIONS: readonly Region[] = [
  "north-america",
  "europe",
  "asia-pacific",
  "latin-america",
  "middle-east-africa",
];
const CHANNELS: readonly Channel[] = [
  "direct",
  "retail",
  "wholesale",
  "partner",
  "online",
  "marketplace",
];
const CATEGORIES: readonly Category[] = [
  "software-subscription",
  "hardware",
  "consumables",
  "services",
  "premium",
];
const SEGMENTS: readonly CustomerSegment[] = [
  "enterprise",
  "mid-market",
  "smb",
  "startup",
  "individual",
];

/** Dimension scope applied to an investigation. */
interface Scope {
  region: Region | null;
  channel: Channel | null;
  category: Category | null;
  segment: CustomerSegment | null;
}

/** Source tables loaded once per investigation. */
interface LoadedData {
  products: Doc<"products">[];
  productById: Map<Id<"products">, Doc<"products">>;
  customers: Doc<"customers">[];
  customerById: Map<Id<"customers">, Doc<"customers">>;
  inventory: Doc<"inventory">[];
  pricing: Doc<"pricing">[];
  itemsByOrder: Map<Id<"orders">, Doc<"orderItems">[]>;
  orders: Doc<"orders">[];
}

/** Aggregated period measures needed for decomposition and fingerprints. */
interface PeriodAggregates {
  periodLabel: string;
  core: CoreMetrics;
  revenue: number;
  ordersCount: number;
  units: number;
  aov: number;
  grossMargin: number;
  cogs: number;
  cancelled: number;
  allOrders: number;
  basketItems: number;
  basketSize: number;
  unitsPerOrder: number;
  totalCustomers: number;
  churned: number;
  availablePositions: number;
  totalPositions: number;
}

/** Parse a "YYYY-MM" label into a comparable month index (0-based), or null. */
function monthIndex(label: string): number | null {
  const match = /^(\d{4})-(\d{2})$/.exec(label);
  if (match === null) return null;
  return Number(match[1]) * 12 + (Number(match[2]) - 1);
}

function indexToLabel(index: number): string {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

function inPeriod(
  createdAt: number,
  start: number | null,
  end: number | null,
): boolean {
  return (start === null || createdAt >= start) && (end === null || createdAt < end);
}

function emptyRegionRecord(): Record<Region, number> {
  return {
    "north-america": 0,
    europe: 0,
    "asia-pacific": 0,
    "latin-america": 0,
    "middle-east-africa": 0,
  };
}

/* ------------------------------------------------------------------ */
/* Data loading and filtering                                          */
/* ------------------------------------------------------------------ */

async function loadData(ctx: QueryCtx): Promise<LoadedData> {
  const products = await ctx.db.query("products").collect();
  const productById = new Map(products.map((p) => [p._id, p]));
  const customers = await ctx.db.query("customers").collect();
  const customerById = new Map(customers.map((c) => [c._id, c]));
  const inventory = await ctx.db.query("inventory").collect();
  const pricing = await ctx.db.query("pricing").collect();
  const allItems = await ctx.db.query("orderItems").collect();
  const itemsByOrder = new Map<Id<"orders">, Doc<"orderItems">[]>();
  for (const item of allItems) {
    const bucket = itemsByOrder.get(item.orderId);
    if (bucket) bucket.push(item);
    else itemsByOrder.set(item.orderId, [item]);
  }
  const orders = await ctx.db.query("orders").collect();
  return { products, productById, customers, customerById, inventory, pricing, itemsByOrder, orders };
}

/** Orders matching the scope and time window (same semantics as coreMetrics). */
function filterOrders(
  data: LoadedData,
  scope: Scope,
  start: number | null,
  end: number | null,
): Doc<"orders">[] {
  return data.orders.filter((order) => {
    if (scope.region !== null && order.region !== scope.region) return false;
    if (scope.channel !== null && order.channel !== scope.channel) return false;
    if (!inPeriod(order.createdAt, start, end)) return false;
    if (scope.segment !== null) {
      const customer = data.customerById.get(order.customerId);
      if (customer === undefined || customer.segment !== scope.segment) {
        return false;
      }
    }
    if (scope.category !== null) {
      const items = data.itemsByOrder.get(order._id) ?? [];
      const containsCategory = items.some(
        (item) => data.productById.get(item.productId)?.category === scope.category,
      );
      if (!containsCategory) return false;
    }
    return true;
  });
}

/** Customers matching the scope, acquired by period end (same as coreMetrics). */
function filterCustomers(
  data: LoadedData,
  scope: Scope,
  end: number | null,
): Doc<"customers">[] {
  return data.customers.filter((customer) => {
    if (scope.region !== null && customer.region !== scope.region) return false;
    if (scope.channel !== null && customer.channel !== scope.channel) return false;
    if (scope.segment !== null && customer.segment !== scope.segment) return false;
    if (end !== null && customer.createdAt > end) return false;
    return true;
  });
}

function aggregateOrders(
  orders: readonly Doc<"orders">[],
  data: LoadedData,
): Omit<PeriodAggregates, "periodLabel" | "core" | "totalCustomers" | "churned" | "availablePositions" | "totalPositions"> {
  const fulfilled = orders.filter((o) => o.status === "fulfilled");
  const revenue = fulfilled.reduce((sum, order) => sum + order.total, 0);
  const ordersCount = fulfilled.length;
  let units = 0;
  for (const order of orders) {
    for (const item of data.itemsByOrder.get(order._id) ?? []) {
      units += item.quantity;
    }
  }
  let cogs = 0;
  for (const order of fulfilled) {
    for (const item of data.itemsByOrder.get(order._id) ?? []) {
      const product = data.productById.get(item.productId);
      if (product) cogs += item.quantity * product.unitCost;
    }
  }
  const cancelled = orders.filter((o) => o.status === "cancelled").length;
  const basketItems = fulfilled.reduce(
    (sum, order) => sum + (data.itemsByOrder.get(order._id)?.length ?? 0),
    0,
  );
  const grossMargin = revenue - cogs;
  const aov = ordersCount > 0 ? revenue / ordersCount : 0;
  return {
    revenue,
    ordersCount,
    units,
    aov,
    grossMargin,
    cogs,
    cancelled,
    allOrders: orders.length,
    basketItems,
    basketSize: ordersCount > 0 ? basketItems / ordersCount : 0,
    unitsPerOrder: ordersCount > 0 ? units / ordersCount : 0,
  };
}

function aggregateCustomers(
  data: LoadedData,
  scope: Scope,
  end: number | null,
): { total: number; churned: number; churnedBySegment: Record<CustomerSegment, number> } {
  const inScope = filterCustomers(data, scope, end);
  const churned = inScope.filter((c) => c.status === "churned").length;
  const churnedBySegment = {} as Record<CustomerSegment, number>;
  for (const segment of SEGMENTS) churnedBySegment[segment] = 0;
  for (const customer of inScope) {
    if (customer.status === "churned") churnedBySegment[customer.segment] += 1;
  }
  return { total: inScope.length, churned, churnedBySegment };
}

function aggregateAvailability(
  data: LoadedData,
  scope: Scope,
): { available: number; total: number } {
  let total = 0;
  let available = 0;
  for (const record of data.inventory) {
    if (scope.region !== null && record.region !== scope.region) continue;
    const product = data.productById.get(record.productId);
    if (scope.category !== null && product?.category !== scope.category) continue;
    total += 1;
    if (record.onHandQuantity >= record.reorderPoint) available += 1;
  }
  return { available, total };
}

async function computePeriodAggregates(
  ctx: QueryCtx,
  data: LoadedData,
  scope: Scope,
  start: number | null,
  end: number | null,
  periodLabel: string,
): Promise<PeriodAggregates> {
  const coreArgs: {
    periodStart?: number;
    periodEnd?: number;
    region?: Region;
    channel?: Channel;
    category?: Category;
    segment?: CustomerSegment;
  } = {};
  if (start !== null) coreArgs.periodStart = start;
  if (end !== null) coreArgs.periodEnd = end;
  if (scope.region !== null) coreArgs.region = scope.region;
  if (scope.channel !== null) coreArgs.channel = scope.channel;
  if (scope.category !== null) coreArgs.category = scope.category;
  if (scope.segment !== null) coreArgs.segment = scope.segment;

  const report = await ctx.runQuery(api.analytics.coreMetrics.getCoreMetrics, coreArgs);
  const orders = filterOrders(data, scope, start, end);
  const customerAgg = aggregateCustomers(data, scope, end);
  const availability = aggregateAvailability(data, scope);
  return {
    periodLabel,
    core: report.metrics,
    ...aggregateOrders(orders, data),
    totalCustomers: customerAgg.total,
    churned: customerAgg.churned,
    availablePositions: availability.available,
    totalPositions: availability.total,
  };
}

/* ------------------------------------------------------------------ */
/* Evidence gatherers                                                  */
/* ------------------------------------------------------------------ */

function gatherAvailability(data: LoadedData, scope: Scope, start: number | null, end: number | null): AvailabilityEvidence {
  const totalByRegion = emptyRegionRecord();
  const lowByRegion = emptyRegionRecord();
  const lowSkus = new Set<string>();
  let total = 0;
  let low = 0;
  for (const record of data.inventory) {
    if (scope.region !== null && record.region !== scope.region) continue;
    const product = data.productById.get(record.productId);
    if (scope.category !== null && product?.category !== scope.category) continue;
    // Date the evidence: only positions refreshed during the affected period.
    if (start !== null && end !== null) {
      if (!inPeriod(record.lastUpdatedAt, start, end)) continue;
    }
    total += 1;
    totalByRegion[record.region] += 1;
    const isLow = record.onHandQuantity < record.reorderPoint;
    if (isLow) {
      low += 1;
      lowByRegion[record.region] += 1;
      if (product) lowSkus.add(product.sku);
    }
  }
  const lowShareByRegion = {} as Record<Region, number>;
  for (const region of REGIONS) {
    lowShareByRegion[region] =
      totalByRegion[region] > 0 ? (lowByRegion[region] / totalByRegion[region]) * 100 : 0;
  }
  return {
    lowShare: total > 0 ? (low / total) * 100 : 0,
    lowShareByRegion,
    affectedSkus: [...lowSkus].sort(),
  };
}

async function gatherPriceSteps(data: LoadedData, scope: Scope): Promise<PriceStepEvidence[]> {
  const byProduct = new Map<Id<"products">, Doc<"pricing">[]>();
  for (const record of data.pricing) {
    if (scope.region !== null && record.region !== scope.region) continue;
    if (scope.channel !== null && record.channel !== scope.channel) continue;
    if (scope.segment !== null && record.segment !== scope.segment) continue;
    const product = data.productById.get(record.productId);
    if (product === undefined) continue;
    if (scope.category !== null && product.category !== scope.category) continue;
    const bucket = byProduct.get(record.productId);
    if (bucket) bucket.push(record);
    else byProduct.set(record.productId, [record]);
  }

  const steps: PriceStepEvidence[] = [];
  const seen = new Set<string>();
  for (const [productId, records] of byProduct) {
    const product = data.productById.get(productId);
    if (product === undefined) continue;
    const sorted = [...records].sort((a, b) => a.effectiveFrom - b.effectiveFrom);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const next = sorted[i];
      if (prev === undefined || next === undefined) continue;
      if (prev.effectivePrice === next.effectivePrice) continue;
      const stepPercent =
        prev.effectivePrice > 0
          ? ((next.effectivePrice - prev.effectivePrice) / prev.effectivePrice) * 100
          : 0;
      const stepMonth = monthLabel(next.effectiveFrom);
      const dedupeKey = `${product.sku}:${stepMonth}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      steps.push({
        sku: product.sku,
        productName: product.name,
        category: product.category,
        beforePrice: prev.effectivePrice,
        afterPrice: next.effectivePrice,
        stepPercent,
        stepMonth,
      });
    }
  }
  return steps;
}

function gatherCancellations(
  data: LoadedData,
  scope: Scope,
  currentStart: number | null,
  currentEnd: number | null,
  priorStart: number | null,
  priorEnd: number | null,
): CancellationEvidence {
  const currentOrders = filterOrders(data, scope, currentStart, currentEnd);
  const priorOrders = filterOrders(data, scope, priorStart, priorEnd);
  const cancelledCount = (orders: readonly Doc<"orders">[]): number =>
    orders.filter((o) => o.status === "cancelled").length;
  const currentShare =
    currentOrders.length > 0 ? (cancelledCount(currentOrders) / currentOrders.length) * 100 : 0;
  const priorShare =
    priorOrders.length > 0 ? (cancelledCount(priorOrders) / priorOrders.length) * 100 : 0;

  const skuStats = (
    orders: readonly Doc<"orders">[],
  ): Map<string, { total: number; cancelled: number }> => {
    const map = new Map<string, { total: number; cancelled: number }>();
    for (const order of orders) {
      const items = data.itemsByOrder.get(order._id) ?? [];
      const skus = new Set<string>();
      for (const item of items) {
        const product = data.productById.get(item.productId);
        if (product) skus.add(product.sku);
      }
      for (const sku of skus) {
        const entry = map.get(sku) ?? { total: 0, cancelled: 0 };
        entry.total += 1;
        if (order.status === "cancelled") entry.cancelled += 1;
        map.set(sku, entry);
      }
    }
    return map;
  };

  const current = skuStats(currentOrders);
  const prior = skuStats(priorOrders);
  const bySku: Record<string, { currentShare: number; priorShare: number }> = {};
  for (const [sku, entry] of current) {
    const priorEntry = prior.get(sku);
    bySku[sku] = {
      currentShare: entry.total > 0 ? (entry.cancelled / entry.total) * 100 : 0,
      priorShare:
        priorEntry !== undefined && priorEntry.total > 0
          ? (priorEntry.cancelled / priorEntry.total) * 100
          : 0,
    };
  }
  return { currentShare, priorShare, bySku };
}

function gatherChurn(
  data: LoadedData,
  scope: Scope,
  end: number | null,
  basePeriodLabel: string,
): ChurnEvidence {
  // The inactivity cohort is measured over customers that actually churned
  // (status = "churned"); active customers can have order gaps that would
  // otherwise inflate the "newly inactive" counts.
  const customerIds = new Set(
    filterCustomers(data, scope, end)
      .filter((c) => c.status === "churned")
      .map((c) => c._id),
  );

  const lastOrderByCustomer = new Map<Id<"customers">, number>();
  for (const order of data.orders) {
    if (!customerIds.has(order.customerId)) continue;
    if (scope.region !== null && order.region !== scope.region) continue;
    if (scope.channel !== null && order.channel !== scope.channel) continue;
    const current = lastOrderByCustomer.get(order.customerId) ?? 0;
    if (order.createdAt > current) lastOrderByCustomer.set(order.customerId, order.createdAt);
  }

  const histogram: Record<string, number> = {};
  for (const timestamp of lastOrderByCustomer.values()) {
    const label = monthLabel(timestamp);
    histogram[label] = (histogram[label] ?? 0) + 1;
  }

  const baseIndex = monthIndex(basePeriodLabel);
  const priorIndex = baseIndex === null ? null : baseIndex - 1;
  const newlyInactive =
    priorIndex === null ? 0 : (histogram[indexToLabel(priorIndex)] ?? 0);

  let baselineSum = 0;
  let baselineCount = 0;
  for (const [label, count] of Object.entries(histogram)) {
    const index = monthIndex(label);
    if (index === null || priorIndex === null) continue;
    if (index < priorIndex) {
      baselineSum += count;
      baselineCount += 1;
    }
  }
  const priorMonthAverage = baselineCount > 0 ? baselineSum / baselineCount : 0;

  const customerAgg = aggregateCustomers(data, scope, end);
  return {
    lastOrderMonthHistogram: histogram,
    priorMonthAverage,
    newlyInactive,
    churnedBySegment: customerAgg.churnedBySegment,
  };
}

function gatherDemand(current: PeriodAggregates, prior: PeriodAggregates | null): DemandEvidence {
  return {
    currentOrders: current.ordersCount,
    priorOrders: prior?.ordersCount ?? current.ordersCount,
    currentBasketSize: current.basketSize,
    priorBasketSize: prior?.basketSize ?? current.basketSize,
    currentUnitsPerOrder: current.unitsPerOrder,
    priorUnitsPerOrder: prior?.unitsPerOrder ?? current.unitsPerOrder,
    currentAov: current.aov,
    priorAov: prior?.aov ?? current.aov,
  };
}

function categoryMix(
  orders: readonly Doc<"orders">[],
  data: LoadedData,
): Record<Category, number> {
  const totals = {} as Record<Category, number>;
  for (const category of CATEGORIES) totals[category] = 0;
  for (const order of orders) {
    if (order.status !== "fulfilled") continue;
    const items = data.itemsByOrder.get(order._id) ?? [];
    const categories = new Set<Category>();
    for (const item of items) {
      const product = data.productById.get(item.productId);
      if (product) categories.add(product.category);
    }
    if (categories.size === 0) continue;
    const perCategory = order.total / categories.size;
    for (const category of categories) totals[category] += perCategory;
  }
  return totals;
}

function mixShares(totals: Record<Category, number>): Record<Category, number> {
  const sum = Object.values(totals).reduce((acc, value) => acc + value, 0);
  const shares = {} as Record<Category, number>;
  for (const category of CATEGORIES) {
    shares[category] = sum > 0 ? (totals[category] / sum) * 100 : 0;
  }
  return shares;
}

function gatherMix(
  data: LoadedData,
  scope: Scope,
  currentStart: number | null,
  currentEnd: number | null,
  priorStart: number | null,
  priorEnd: number | null,
): MixEvidence {
  const currentShares = mixShares(
    categoryMix(filterOrders(data, scope, currentStart, currentEnd), data),
  );
  const priorShares = mixShares(
    categoryMix(filterOrders(data, scope, priorStart, priorEnd), data),
  );
  const byCategory = {} as MixEvidence["byCategory"];
  for (const category of CATEGORIES) {
    byCategory[category] = {
      currentShare: currentShares[category],
      priorShare: priorShares[category],
    };
  }
  return { byCategory };
}

/* ------------------------------------------------------------------ */
/* Decomposition                                                       */
/* ------------------------------------------------------------------ */

function multiplicativeDrivers(
  aLabel: string,
  aCurrent: number,
  aPrevious: number,
  bLabel: string,
  bCurrent: number,
  bPrevious: number,
  totalChange: number,
): DriverContribution[] {
  const aContribution = (aCurrent - aPrevious) * bPrevious;
  const bContribution = (bCurrent - bPrevious) * aPrevious;
  const interaction = (aCurrent - aPrevious) * (bCurrent - bPrevious);
  const magnitude = Math.abs(totalChange);
  const share = (contribution: number): number =>
    magnitude > 0 ? contribution / magnitude : 0;
  return [
    { label: aLabel, contribution: aContribution, share: share(aContribution) },
    { label: bLabel, contribution: bContribution, share: share(bContribution) },
    { label: "interaction", contribution: interaction, share: share(interaction) },
  ];
}

function additiveDrivers(
  a: { label: string; contribution: number },
  b: { label: string; contribution: number },
  totalChange: number,
): DriverContribution[] {
  const magnitude = Math.abs(totalChange);
  const share = (contribution: number): number =>
    magnitude > 0 ? contribution / magnitude : 0;
  return [
    { label: a.label, contribution: a.contribution, share: share(a.contribution) },
    { label: b.label, contribution: b.contribution, share: share(b.contribution) },
  ];
}

function factor(
  label: string,
  currentValue: number,
  previousValue: number | null,
  unit: MetricUnit,
  informationClass: InformationClass,
): DecompositionFactor {
  return {
    label,
    currentValue,
    previousValue,
    change: previousValue === null ? null : currentValue - previousValue,
    unit,
    informationClass,
  };
}

function buildDecomposition(
  metricKey: MetricKey,
  current: PeriodAggregates,
  prior: PeriodAggregates | null,
): Decomposition {
  const definition = METRIC_DEFINITIONS_BY_KEY[metricKey];
  const currentValue = current.core[metricKey].value;
  const previousValue = prior ? prior.core[metricKey].value : null;
  const change = previousValue === null ? currentValue : currentValue - previousValue;
  const percentChange =
    previousValue !== null && previousValue !== 0 ? (change / previousValue) * 100 : null;

  const factors: DecompositionFactor[] = [];
  let drivers: DriverContribution[] | null = null;

  switch (metricKey) {
    case "revenue":
      factors.push(factor("orders", current.ordersCount, prior?.ordersCount ?? null, "count", "observed"));
      factors.push(factor("average order value", current.aov, prior?.aov ?? null, "currency", "inferred"));
      drivers = multiplicativeDrivers(
        "order count effect",
        current.ordersCount,
        prior?.ordersCount ?? current.ordersCount,
        "AOV effect",
        current.aov,
        prior?.aov ?? current.aov,
        change,
      );
      break;
    case "orders":
      break;
    case "unitsSold":
      factors.push(factor("orders", current.ordersCount, prior?.ordersCount ?? null, "count", "observed"));
      factors.push(factor("units per order", current.unitsPerOrder, prior?.unitsPerOrder ?? null, "ratio", "inferred"));
      drivers = multiplicativeDrivers(
        "order count effect",
        current.ordersCount,
        prior?.ordersCount ?? current.ordersCount,
        "basket size effect",
        current.unitsPerOrder,
        prior?.unitsPerOrder ?? current.unitsPerOrder,
        change,
      );
      break;
    case "averageOrderValue":
      factors.push(factor("revenue", current.revenue, prior?.revenue ?? null, "currency", "observed"));
      factors.push(factor("orders", current.ordersCount, prior?.ordersCount ?? null, "count", "observed"));
      break;
    case "grossMargin":
      factors.push(factor("revenue", current.revenue, prior?.revenue ?? null, "currency", "observed"));
      factors.push(factor("cogs", current.cogs, prior?.cogs ?? null, "currency", "inferred"));
      if (prior !== null) {
        drivers = additiveDrivers(
          { label: "revenue effect", contribution: current.revenue - prior.revenue },
          { label: "cogs effect", contribution: -(current.cogs - prior.cogs) },
          change,
        );
      }
      break;
    case "grossMarginPercent":
      factors.push(factor("gross margin", current.grossMargin, prior?.grossMargin ?? null, "currency", "inferred"));
      factors.push(factor("revenue", current.revenue, prior?.revenue ?? null, "currency", "observed"));
      break;
    case "customerCount":
      factors.push(factor("churned customers", current.churned, prior?.churned ?? null, "count", "observed"));
      factors.push(factor("total customers", current.totalCustomers, prior?.totalCustomers ?? null, "count", "observed"));
      break;
    case "churnRate":
      factors.push(factor("churned customers", current.churned, prior?.churned ?? null, "count", "observed"));
      factors.push(factor("total customers", current.totalCustomers, prior?.totalCustomers ?? null, "count", "observed"));
      break;
    case "inventoryAvailability":
      factors.push(factor("available positions", current.availablePositions, null, "count", "observed"));
      factors.push(factor("total positions", current.totalPositions, null, "count", "observed"));
      break;
    case "stockoutRate":
      factors.push(factor("cancelled orders", current.cancelled, prior?.cancelled ?? null, "count", "observed"));
      factors.push(factor("all orders", current.allOrders, prior?.allOrders ?? null, "count", "observed"));
      break;
  }

  return {
    metricKey,
    formula: definition.formula,
    currentPeriod: current.periodLabel,
    previousPeriod: prior?.periodLabel ?? null,
    currentValue,
    previousValue,
    change,
    percentChange,
    factors,
    drivers,
  };
}

/* ------------------------------------------------------------------ */
/* Slices                                                              */
/* ------------------------------------------------------------------ */

function stateArgs(
  periodStart: number | null,
  periodEnd: number | null,
  extra: { region?: Region; channel?: Channel; category?: Category; segment?: CustomerSegment },
): {
  periodStart?: number;
  periodEnd?: number;
  region?: Region;
  channel?: Channel;
  category?: Category;
  segment?: CustomerSegment;
} {
  const args: {
    periodStart?: number;
    periodEnd?: number;
    region?: Region;
    channel?: Channel;
    category?: Category;
    segment?: CustomerSegment;
  } = {};
  if (periodStart !== null) args.periodStart = periodStart;
  if (periodEnd !== null) args.periodEnd = periodEnd;
  return { ...args, ...extra };
}

async function gatherSlices(
  ctx: QueryCtx,
  periodStart: number | null,
  periodEnd: number | null,
): Promise<EvidenceSlice[]> {
  const slices: EvidenceSlice[] = [];
  for (const region of REGIONS) {
    const state = await ctx.runQuery(
      api.analytics.state.getBusinessState,
      stateArgs(periodStart, periodEnd, { region }),
    );
    slices.push({ scope: { region, channel: null, category: null, segment: null }, metrics: state.metrics });
  }
  for (const channel of CHANNELS) {
    const state = await ctx.runQuery(
      api.analytics.state.getBusinessState,
      stateArgs(periodStart, periodEnd, { channel }),
    );
    slices.push({ scope: { region: null, channel, category: null, segment: null }, metrics: state.metrics });
  }
  for (const category of CATEGORIES) {
    const state = await ctx.runQuery(
      api.analytics.state.getBusinessState,
      stateArgs(periodStart, periodEnd, { category }),
    );
    slices.push({ scope: { region: null, channel: null, category, segment: null }, metrics: state.metrics });
  }
  for (const segment of SEGMENTS) {
    const state = await ctx.runQuery(
      api.analytics.state.getBusinessState,
      stateArgs(periodStart, periodEnd, { segment }),
    );
    slices.push({ scope: { region: null, channel: null, category: null, segment }, metrics: state.metrics });
  }
  return slices;
}

/* ------------------------------------------------------------------ */
/* Query                                                               */
/* ------------------------------------------------------------------ */

/**
 * Investigate why a detected business signal is occurring.
 *
 * The signal is anchored deterministically by re-running the Signal Agent's
 * detection for the requested scope and period, so callers cannot inject
 * values. The evidence package (decomposition, dimension slices, window
 * series, and source-table fingerprints) is gathered read-only, then the pure
 * investigation engine emits fingerprints and ranked hypotheses. Returns a
 * structured InvestigationReport.
 */
export const investigateSignal = query({
  args: {
    /** Key of the core metric whose signal should be explained. */
    signalMetricKey: v.string(),
    /** Inclusive start of the base (latest) reporting period (epoch ms). */
    periodStart: v.optional(v.number()),
    /** Exclusive end of the base (latest) reporting period (epoch ms). */
    periodEnd: v.optional(v.number()),
    region: v.optional(regionValidator),
    channel: v.optional(channelValidator),
    category: v.optional(categoryValidator),
    segment: v.optional(customerSegmentValidator),
    /** Number of prior periods the signal detector compares against (1-12). */
    lookbackPeriods: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    if (!METRIC_KEYS.includes(args.signalMetricKey as MetricKey)) {
      throw new Error(
        `investigateSignal: unknown metric "${args.signalMetricKey}". ` +
          `Expected one of: ${METRIC_KEYS.join(", ")}.`,
      );
    }
    const metricKey = args.signalMetricKey as MetricKey;

    const signalArgs: {
      periodStart?: number;
      periodEnd?: number;
      region?: Region;
      channel?: Channel;
      category?: Category;
      segment?: CustomerSegment;
      lookbackPeriods?: number;
    } = {};
    if (args.periodStart !== undefined) signalArgs.periodStart = args.periodStart;
    if (args.periodEnd !== undefined) signalArgs.periodEnd = args.periodEnd;
    if (args.region !== undefined) signalArgs.region = args.region;
    if (args.channel !== undefined) signalArgs.channel = args.channel;
    if (args.category !== undefined) signalArgs.category = args.category;
    if (args.segment !== undefined) signalArgs.segment = args.segment;
    if (args.lookbackPeriods !== undefined) signalArgs.lookbackPeriods = args.lookbackPeriods;

    const analysis: SignalAnalysis = await ctx.runQuery(
      api.analytics.signals.getSignals,
      signalArgs,
    );
    const signal = analysis.signals.find((s) => s.metricKey === metricKey) ?? null;

    const periodStart = analysis.period.periodStart;
    const periodEnd = analysis.period.periodEnd;
    const scope: Scope = {
      region: args.region ?? null,
      channel: args.channel ?? null,
      category: args.category ?? null,
      segment: args.segment ?? null,
    };

    const data = await loadData(ctx);

    const current = await computePeriodAggregates(
      ctx,
      data,
      scope,
      periodStart,
      periodEnd,
      analysis.period.label,
    );
    const priorStart = periodStart !== null ? addMonths(periodStart, -1) : null;
    const prior =
      priorStart !== null && periodStart !== null
        ? await computePeriodAggregates(
            ctx,
            data,
            scope,
            priorStart,
            periodStart,
            monthLabel(priorStart),
          )
        : null;

    const decomposition = buildDecomposition(metricKey, current, prior);
    const slices = await gatherSlices(ctx, periodStart, periodEnd);
    const priceSteps = await gatherPriceSteps(data, scope);
    const availability = gatherAvailability(data, scope, periodStart, periodEnd);
    const cancellations = gatherCancellations(
      data,
      scope,
      periodStart,
      periodEnd,
      priorStart,
      periodStart,
    );
    const churn = gatherChurn(data, scope, periodEnd, analysis.period.label);
    const demand = gatherDemand(current, prior);
    const mix = gatherMix(data, scope, periodStart, periodEnd, priorStart, periodStart);

    const measures: SourceMeasures = {
      metricKey,
      period: { label: analysis.period.label, periodStart, periodEnd },
      scope,
      signal,
      series: analysis.series,
      decomposition,
      slices,
      priceSteps,
      availability,
      cancellations,
      churn,
      demand,
      mix,
    };

    const policy: InvestigationPolicy = { ...DEFAULT_INVESTIGATION_POLICY };
    const fingerprints = detectFingerprints(measures, policy);
    const hypotheses = rankHypotheses(measures, fingerprints, policy);
    return buildReport(
      measures,
      fingerprints,
      hypotheses,
      policy,
      analysis.freshness,
    );
  },
});