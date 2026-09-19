import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  scenarioShape,
  assumptionShape,
  riskShape,
  metricsShape,
  totalsShape,
  riskScoreShape,
  feasibilityShape,
  metricErrorShape,
  outcomePolicyShape,
  predictionErrorShape,
  biasShape,
} from "./scenarioShapes";

/**
 * Business dimension validators, aligned with the SINERA domain model in
 * src/domain/business.ts.
 */

export const region = v.union(
  v.literal("north-america"),
  v.literal("europe"),
  v.literal("asia-pacific"),
  v.literal("latin-america"),
  v.literal("middle-east-africa"),
);

export const channel = v.union(
  v.literal("direct"),
  v.literal("retail"),
  v.literal("wholesale"),
  v.literal("partner"),
  v.literal("online"),
  v.literal("marketplace"),
);

export const category = v.union(
  v.literal("software-subscription"),
  v.literal("hardware"),
  v.literal("consumables"),
  v.literal("services"),
  v.literal("premium"),
);

export const customerSegment = v.union(
  v.literal("enterprise"),
  v.literal("mid-market"),
  v.literal("smb"),
  v.literal("startup"),
  v.literal("individual"),
);

const customerStatus = v.union(
  v.literal("active"),
  v.literal("churned"),
  v.literal("prospective"),
  v.literal("onboarding"),
);

/** Lifecycle state of an order, used for revenue recognition basis. */
const orderStatus = v.union(
  v.literal("placed"),
  v.literal("fulfilled"),
  v.literal("refunded"),
  v.literal("cancelled"),
);

/**
 * Timestamps are stored as epoch milliseconds (v.number()), matching
 * Convex's built-in _creationTime convention. The ISO 8601 strings in the
 * domain model map to these numeric values.
 */

export default defineSchema({
  /**
   * Customer accounts. Customer count and churn rate derive from the
   * status and segment/region/channel dimensions.
   */
  customers: defineTable({
    name: v.string(),
    segment: customerSegment,
    region,
    channel,
    status: customerStatus,
    /** Epoch-ms acquisition timestamp (maps to domain Customer.createdAt). */
    createdAt: v.number(),
  })
    .index("by_segment_and_region", ["segment", "region"])
    .index("by_status", ["status"])
    .index("by_region", ["region"])
    .index("by_channel", ["channel"]),

  /**
   * Products. listPrice and unitCost enable gross margin and margin percent.
   */
  products: defineTable({
    sku: v.string(),
    name: v.string(),
    category,
    listPrice: v.number(),
    unitCost: v.number(),
    currency: v.string(),
  })
    .index("by_category", ["category"])
    .index("by_sku", ["sku"]),

  /**
   * Orders. Revenue, order count, and AOV derive from the total field,
   * sliced by region, channel, status, and time. References the customer.
   */
  orders: defineTable({
    customerId: v.id("customers"),
    status: orderStatus,
    region,
    channel,
    currency: v.string(),
    subtotal: v.number(),
    discount: v.number(),
    tax: v.number(),
    total: v.number(),
    /** Epoch-ms order timestamp (maps to domain Order.createdAt). */
    createdAt: v.number(),
  })
    .index("by_customerId", ["customerId"])
    .index("by_status", ["status"])
    .index("by_region", ["region"])
    .index("by_channel", ["channel"]),

  /**
   * Line items, kept in their own table to avoid unbounded arrays on the
   * order document. Units sold and per-product revenue/margin derive here.
   */
  orderItems: defineTable({
    orderId: v.id("orders"),
    productId: v.id("products"),
    quantity: v.number(),
    unitPrice: v.number(),
    lineTotal: v.number(),
  })
    .index("by_orderId", ["orderId"])
    .index("by_productId", ["productId"]),

  /**
   * Stock positions per product and region. Inventory availability and
   * stockout rate derive from onHandQuantity relative to reorderPoint.
   */
  inventory: defineTable({
    productId: v.id("products"),
    region,
    onHandQuantity: v.number(),
    reorderPoint: v.number(),
    safetyStock: v.number(),
    lastUpdatedAt: v.number(),
  }).index("by_productId_and_region", ["productId", "region"]),

  /**
   * Prices for a product across dimension combinations. effectiveFrom marks
   * the start; an absent effectiveTo means the price is currently active.
   */
  pricing: defineTable({
    productId: v.id("products"),
    region,
    channel,
    segment: customerSegment,
    listPrice: v.number(),
    effectivePrice: v.number(),
    currency: v.string(),
    effectiveFrom: v.number(),
    effectiveTo: v.optional(v.number()),
  })
    .index("by_productId", ["productId"])
    .index("by_region", ["region"]),

  /**
   * Marketing campaigns and their performance. Supports acquisition and
   * channel effectiveness analysis.
   */
  marketing: defineTable({
    name: v.string(),
    campaignName: v.string(),
    channel,
    targetSegment: customerSegment,
    spend: v.number(),
    impressions: v.number(),
    clicks: v.number(),
    conversions: v.number(),
    currency: v.string(),
    startedAt: v.number(),
    endedAt: v.optional(v.number()),
  })
    .index("by_channel", ["channel"])
    .index("by_targetSegment", ["targetSegment"]),

  /**
   * Decisions. Append-only audit trail of business decisions made with
   * reference to a scenario. Records are immutable: no update or delete
   * functions are exposed. The scenario is embedded in full (self-contained
   * and reproducible) and expected metrics are computed deterministically at
   * record time — never supplied by the caller. Amendments are new records
   * linked via amendsDecisionId.
   */
  decisions: defineTable({
    decision: v.string(),
    rationale: v.string(),
    confidence: v.union(v.literal("low"), v.literal("medium"), v.literal("high")),
    origin: v.string(),
    scope: v.object({
      region: v.union(region, v.null()),
      channel: v.union(channel, v.null()),
      category: v.union(category, v.null()),
      segment: v.union(customerSegment, v.null()),
    }),
    period: v.object({
      label: v.string(),
      periodStart: v.union(v.number(), v.null()),
      periodEnd: v.union(v.number(), v.null()),
    }),
    scenarioFingerprint: v.string(),
    scenario: scenarioShape,
    assumptions: v.array(assumptionShape),
    risks: v.array(riskShape),
    expectedMetrics: v.object({
      baselinePeriodLabel: v.string(),
      baselineInformationClass: v.literal("observed"),
      baseline: metricsShape,
      totalsInformationClass: v.literal("simulated"),
      totals: totalsShape,
      riskScore: v.union(riskScoreShape, v.null()),
      feasibility: feasibilityShape,
    }),
    amendsDecisionId: v.optional(v.id("decisions")),
  })
    .index("by_origin", ["origin"])
    .index("by_confidence", ["confidence"])
    .index("by_scenarioFingerprint", ["scenarioFingerprint"]),

  /**
   * Outcomes. Append-only records of a decision's actual observed result,
   * measured once the projected horizon has elapsed in the data. One outcome
   * per decision (enforced in the mutation). Actual metrics are observed;
   * prediction errors are inferred. Never fabricated: recording is rejected
   * when the outcome window is not yet covered by data.
   */
  outcomes: defineTable({
    decisionId: v.id("decisions"),
    outcomeWindow: v.object({
      label: v.string(),
      start: v.number(),
      end: v.number(),
    }),
    actualInformationClass: v.literal("observed"),
    actualMetrics: metricsShape,
    outcomeTotals: totalsShape,
    errorInformationClass: v.literal("inferred"),
    predictionError: predictionErrorShape,
    origin: v.string(),
  }).index("by_decisionId", ["decisionId"]),

  /**
   * Learning. Append-only per-outcome learning records capturing the
   * deterministic bias estimate (inferred) and optional free-text lessons
   * (inferred/recommended, never used in calculations).
   */
  learning: defineTable({
    outcomeId: v.id("outcomes"),
    decisionId: v.id("decisions"),
    informationClass: v.literal("inferred"),
    bias: v.array(biasShape),
    lessons: v.array(v.string()),
  })
    .index("by_decisionId", ["decisionId"])
    .index("by_outcomeId", ["outcomeId"]),
});