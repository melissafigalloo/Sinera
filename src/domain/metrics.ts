/**
 * Analytical classification and core business metrics for SINERA.
 *
 * Every quantitative claim produced by SINERA carries an information class
 * that states how much certainty it has. Metrics are wrapped in MetricValue
 * so a value always ships with its unit, information class, and period.
 */

/**
 * Classification of analytical information by certainty.
 *
 * - observed: directly measured from source data.
 * - inferred: derived by calculation or logic from observed data.
 * - assumed: taken as true without direct evidence.
 * - simulated: produced by a model, scenario, or what-if run.
 * - recommended: an action or target proposed based on analysis.
 */
export type InformationClass =
  | "observed"
  | "inferred"
  | "assumed"
  | "simulated"
  | "recommended";

/** Unit a metric value is expressed in. */
export type MetricUnit =
  | "currency"
  | "count"
  | "units"
  | "ratio"
  | "percentage"
  | "rate";

/** Canonical keys for SINERA's core business metrics. */
export type MetricKey =
  | "revenue"
  | "orders"
  | "unitsSold"
  | "averageOrderValue"
  | "grossMargin"
  | "grossMarginPercent"
  | "customerCount"
  | "churnRate"
  | "inventoryAvailability"
  | "stockoutRate";

/**
 * A metric value with its unit, information class, and reporting period.
 */
export interface MetricValue<T extends number = number> {
  value: T;
  unit: MetricUnit;
  informationClass: InformationClass;
  /** Reporting period, e.g. "2026-08" or "2026-Q3". */
  period: string;
  /** Optional human-readable source for traceability. */
  source?: string;
}

/** The complete set of SINERA core business metrics. */
export interface CoreMetrics {
  revenue: MetricValue;
  orders: MetricValue;
  unitsSold: MetricValue;
  averageOrderValue: MetricValue;
  grossMargin: MetricValue;
  grossMarginPercent: MetricValue;
  customerCount: MetricValue;
  churnRate: MetricValue;
  inventoryAvailability: MetricValue;
  stockoutRate: MetricValue;
}

/**
 * Canonical definition of a business metric.
 *
 * Mirrors the SINERA business-metrics governance skill: a metric has a single
 * authoritative definition, formula, basis, and interpretation so analyses
 * remain consistent and comparable.
 */
export interface MetricDefinition {
  key: MetricKey;
  /** Plain-language description of the metric. */
  definition: string;
  /** Exact formula and aggregation steps. */
  formula: string;
  /** Data basis, recognition rules, and exclusions. */
  basis: string;
  /** What higher or lower values mean, and limits of interpretation. */
  interpretation: string;
  /** Other metrics this one derives from or feeds into. */
  dependencies: MetricKey[];
}

/**
 * Canonical definitions for SINERA's core business metrics.
 *
 * Single source of truth for how each metric is calculated, recognized, and
 * interpreted. Analytics layers import and reference these definitions rather
 * than re-deriving or duplicating them, so analyses stay consistent.
 */
export const METRIC_DEFINITIONS: readonly MetricDefinition[] = [
  {
    key: "revenue",
    definition:
      "Total recognized revenue from fulfilled customer orders in the period.",
    formula: "SUM(orders.total) over orders where status = 'fulfilled'",
    basis:
      "Fulfilled orders only; placed, refunded, and cancelled orders are excluded. " +
      "Each order total = subtotal - discount + tax.",
    interpretation:
      "Higher means more recognized sales. Refunded and cancelled orders are excluded " +
      "so revenue reflects completed sales only.",
    dependencies: [],
  },
  {
    key: "orders",
    definition: "Number of fulfilled customer orders in the period.",
    formula: "COUNT(orders) where status = 'fulfilled'",
    basis:
      "Fulfilled orders only; placed, refunded, and cancelled orders are excluded.",
    interpretation:
      "Completed purchase volume. Compared with unitsSold it shows average basket size.",
    dependencies: [],
  },
  {
    key: "unitsSold",
    definition: "Total quantity of units on orders placed in the period.",
    formula:
      "SUM(orderItems.quantity) over items of orders placed in the period (any status)",
    basis:
      "Counts item quantities on every order placed in the period regardless of order status, " +
      "so cancelled and refunded units remain visible as demand that was not recognized as " +
      "revenue. Revenue recognition (fulfilled only) applies to revenue and margin, not units. " +
      "Category-filtered views count all units of the orders that contain the category.",
    interpretation:
      "Volume of units moved, including orders that were cancelled or refunded. A drop in a " +
      "specific category while orders hold signals smaller baskets or supply constraints.",
    dependencies: [],
  },
  {
    key: "averageOrderValue",
    definition: "Average recognized revenue per fulfilled order.",
    formula: "revenue / orders",
    basis:
      "Fulfilled orders only. Undefined when there are no fulfilled orders; reported as 0 " +
      "with a source note in that case.",
    interpretation:
      "Higher suggests larger baskets or successful upselling; a fall signals smaller orders.",
    dependencies: ["revenue", "orders"],
  },
  {
    key: "grossMargin",
    definition: "Recognized revenue less the cost of goods sold.",
    formula: "revenue - SUM(orderItems.quantity × products.unitCost)",
    basis:
      "Standard product unit cost from the products table applied to the items of fulfilled orders.",
    interpretation:
      "Absolute profit before operating costs. Rises when price increases outpace cost.",
    dependencies: ["revenue"],
  },
  {
    key: "grossMarginPercent",
    definition: "Gross margin as a percentage of recognized revenue.",
    formula: "(grossMargin / revenue) × 100",
    basis:
      "Fulfilled orders only. Undefined when revenue is 0; reported as 0 with a source note " +
      "in that case.",
    interpretation:
      "Higher means the business keeps more of each revenue dollar. A price increase with flat " +
      "unit cost raises this.",
    dependencies: ["grossMargin", "revenue"],
  },
  {
    key: "customerCount",
    definition: "Number of customer accounts in scope.",
    formula: "COUNT(customers)",
    basis:
      "Customers matching the region/channel/segment/status dimensions, acquired by the period end " +
      "(createdAt ≤ periodEnd). The period start is not applied: a customer is part of the base " +
      "once acquired.",
    interpretation:
      "Size of the customer base as of the period end. Combined with churnRate it shows base erosion.",
    dependencies: [],
  },
  {
    key: "churnRate",
    definition: "Share of in-scope customers that have churned.",
    formula: "(customers with status = 'churned' / total in-scope customers) × 100",
    basis:
      "Derived from customers.status. Numerator and denominator share the same region/channel/segment " +
      "filters and the same acquired-by-period-end rule.",
    interpretation:
      "Higher means the base is shrinking. A jump signals a churn event.",
    dependencies: ["customerCount"],
  },
  {
    key: "inventoryAvailability",
    definition: "Share of product-region stock positions that are available.",
    formula: "(positions with onHandQuantity ≥ reorderPoint / total positions) × 100",
    basis:
      "Point-in-time inventory snapshot (one record per product and region). The reporting period " +
      "is not applied because inventory is not a time series in the source data.",
    interpretation:
      "Lower means more products sit below their reorder point. Values near zero signal a shortage.",
    dependencies: [],
  },
  {
    key: "stockoutRate",
    definition: "Share of orders cancelled because they could not be fulfilled.",
    formula: "(orders with status = 'cancelled' / all orders in the period) × 100",
    basis:
      "All orders placed in the period (any status) form the denominator; cancelled orders are the " +
      "numerator.",
    interpretation:
      "Higher means more demand was lost to stockouts. A spike in a month signals an inventory " +
      "shortage.",
    dependencies: ["orders"],
  },
];

/** Canonical metric definitions keyed by MetricKey for direct lookup. */
export const METRIC_DEFINITIONS_BY_KEY: Readonly<
  Record<MetricKey, MetricDefinition>
> = METRIC_DEFINITIONS.reduce((acc, definition) => {
  acc[definition.key] = definition;
  return acc;
}, {} as Record<MetricKey, MetricDefinition>);