import { mutation } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

/**
 * Deterministic seed data for the Northstar Commerce business.
 *
 * Generates a complete synthetic dataset covering January through October of
 * the same business year, encoding several hidden business events without
 * any explicit event labels (see convex/seedGroundTruth.md):
 *
 * - January-June: normal baseline behavior.
 * - July: price increase on hardware, premium, and one software product.
 * - August: inventory shortage on hardware and selected consumables.
 * - September: increased customer churn.
 * - October: meaningful revenue decline.
 *
 * The generation is fully deterministic: it uses a fixed-seed PRNG
 * (mulberry32), so repeated runs produce identical data. If run more than
 * once, the mutation detects existing customers and skips seeding.
 *
 * Design notes:
 * - All analytics dates are stored as explicit epoch-millisecond fields
 *   (e.g. orders.createdAt, pricing.effectiveFrom), not _creationTime, so
 *   time-series analysis reads the intended business calendar.
 * - Prices are stored as a time series in the pricing table (base record
 *   effective Jan 1, increased record effective Jul 1 for affected products).
 * - The inventory shortage is encoded via current stock positions whose
 *   lastUpdatedAt points to early August, plus stockout cancellations and
 *   reduced availability for affected products from August onward.
 * - Churn is encoded as customers whose order history ends before September,
 *   with no explicit "churnedAt" field.
 */

const YEAR = 2026;
const DAY_MS = 86_400_000;

const FIXED_SEED = 20261015;

/** Business year (1-based months) the dataset covers. */
const FIRST_MONTH = 1;
const LAST_MONTH = 10;

const PRICE_INCREASE_MONTH = 7;
const SHORTAGE_MONTH = 8;
const CHURN_MONTH = 9;

const SHORTAGE_REGIONS = new Set(["europe", "asia-pacific"]);

/* ------------------------------------------------------------------ */
/* Deterministic PRNG and helpers                                     */
/* ------------------------------------------------------------------ */

/** mulberry32: small, fast, seeded PRNG producing values in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let rand = mulberry32(FIXED_SEED);

function randInt(min: number, max: number): number {
  return min + Math.floor(rand() * (max - min + 1));
}

function chance(probability: number): boolean {
  return rand() < probability;
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)];
}

function weightedPick<T>(entries: readonly (readonly [T, number])[]): T {
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = rand() * total;
  for (const [value, w] of entries) {
    r -= w;
    if (r <= 0) return value;
  }
  return entries[entries.length - 1][0];
}

/** Pick `count` distinct items, weighted by `weight`. */
function pickDistinct<T>(
  items: readonly T[],
  count: number,
  weight: (item: T) => number,
): T[] {
  const remaining = [...items];
  const result: T[] = [];
  while (result.length < count && remaining.length > 0) {
    const total = remaining.reduce((sum, item) => sum + weight(item), 0);
    let r = rand() * total;
    let idx = 0;
    for (let i = 0; i < remaining.length; i++) {
      r -= weight(remaining[i]);
      idx = i;
      if (r <= 0) break;
    }
    result.push(remaining[idx]);
    remaining.splice(idx, 1);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Calendar helpers                                                   */
/* ------------------------------------------------------------------ */

function monthStart(month: number): number {
  return Date.UTC(YEAR, month - 1, 1);
}

function monthDay(month: number, day: number): number {
  return monthStart(month) + (day - 1) * DAY_MS;
}

/* ------------------------------------------------------------------ */
/* Business dimensions                                                */
/* ------------------------------------------------------------------ */

const REGIONS = [
  "north-america",
  "europe",
  "asia-pacific",
] as const;

const CHANNELS = [
  "direct",
  "retail",
  "wholesale",
  "partner",
  "online",
  "marketplace",
] as const;

const SEGMENTS = [
  "enterprise",
  "mid-market",
  "smb",
  "startup",
  "individual",
] as const;

const CATEGORIES = [
  "software-subscription",
  "hardware",
  "consumables",
  "services",
  "premium",
] as const;

const REGION_WEIGHTS: readonly (readonly [(typeof REGIONS)[number], number])[] = [
  ["north-america", 0.45],
  ["europe", 0.3],
  ["asia-pacific", 0.25],
];

const CHANNEL_WEIGHTS: readonly (readonly [(typeof CHANNELS)[number], number])[] = [
  ["online", 0.4],
  ["retail", 0.18],
  ["direct", 0.12],
  ["partner", 0.1],
  ["wholesale", 0.1],
  ["marketplace", 0.1],
];

const SEGMENT_WEIGHTS: readonly (readonly [(typeof SEGMENTS)[number], number])[] = [
  ["enterprise", 0.12],
  ["mid-market", 0.22],
  ["smb", 0.36],
  ["startup", 0.18],
  ["individual", 0.12],
];

/* ------------------------------------------------------------------ */
/* Products                                                           */
/* ------------------------------------------------------------------ */

interface ProductDef {
  sku: string;
  name: string;
  category: (typeof CATEGORIES)[number];
  listPrice: number;
  unitCost: number;
  /** Price multiplier applied from PRICE_INCREASE_MONTH onward; 0 = none. */
  priceIncrease: number;
  /** Whether this product is affected by the August inventory shortage. */
  shortage: boolean;
}

const PRODUCTS: ProductDef[] = [
  { sku: "SW-STARTER", name: "Analytics Starter", category: "software-subscription", listPrice: 199, unitCost: 40, priceIncrease: 1.15, shortage: false },
  { sku: "SW-CLOUD", name: "Commerce Cloud Pro", category: "software-subscription", listPrice: 499, unitCost: 90, priceIncrease: 0, shortage: false },
  { sku: "SW-PAY", name: "Payments Plus", category: "software-subscription", listPrice: 149, unitCost: 30, priceIncrease: 0, shortage: false },
  { sku: "SW-API", name: "API Platform", category: "software-subscription", listPrice: 299, unitCost: 55, priceIncrease: 0, shortage: false },
  { sku: "SW-INSIGHT", name: "Insights Enterprise", category: "software-subscription", listPrice: 899, unitCost: 150, priceIncrease: 0, shortage: false },
  { sku: "HW-POS", name: "POS Terminal X1", category: "hardware", listPrice: 899, unitCost: 420, priceIncrease: 1.2, shortage: true },
  { sku: "HW-SCAN", name: "Handheld Scanner S2", category: "hardware", listPrice: 349, unitCost: 180, priceIncrease: 1.2, shortage: true },
  { sku: "HW-DRAWER", name: "Cash Drawer C3", category: "hardware", listPrice: 249, unitCost: 120, priceIncrease: 1.2, shortage: true },
  { sku: "HW-PRINT", name: "Receipt Printer P4", category: "hardware", listPrice: 199, unitCost: 95, priceIncrease: 1.2, shortage: true },
  { sku: "HW-KIOSK", name: "Tablet Kiosk T5", category: "hardware", listPrice: 1299, unitCost: 700, priceIncrease: 1.2, shortage: true },
  { sku: "CN-ROLL", name: "Thermal Paper Roll", category: "consumables", listPrice: 29, unitCost: 12, priceIncrease: 0, shortage: true },
  { sku: "CN-LABEL", name: "Barcode Labels Pack", category: "consumables", listPrice: 39, unitCost: 16, priceIncrease: 0, shortage: true },
  { sku: "CN-TONER", name: "Toner Cartridge", category: "consumables", listPrice: 79, unitCost: 35, priceIncrease: 0, shortage: true },
  { sku: "CN-BAG", name: "POS Till Bags (500)", category: "consumables", listPrice: 24, unitCost: 9, priceIncrease: 0, shortage: false },
  { sku: "CN-BATT", name: "Scanner Battery Pack", category: "consumables", listPrice: 59, unitCost: 26, priceIncrease: 0, shortage: false },
  { sku: "SV-ONBOARD", name: "Onboarding Package", category: "services", listPrice: 2500, unitCost: 800, priceIncrease: 0, shortage: false },
  { sku: "SV-TRAIN", name: "Training Workshop", category: "services", listPrice: 1200, unitCost: 400, priceIncrease: 0, shortage: false },
  { sku: "SV-IMPL", name: "Implementation Services", category: "services", listPrice: 4000, unitCost: 1500, priceIncrease: 0, shortage: false },
  { sku: "SV-RETAIN", name: "Support Retainer (Monthly)", category: "services", listPrice: 300, unitCost: 100, priceIncrease: 0, shortage: false },
  { sku: "SV-MIGRATE", name: "Data Migration Service", category: "services", listPrice: 1800, unitCost: 600, priceIncrease: 0, shortage: false },
  { sku: "PR-DASH", name: "Executive Dashboard", category: "premium", listPrice: 1500, unitCost: 400, priceIncrease: 1.2, shortage: false },
  { sku: "PR-INTEG", name: "Custom Integration", category: "premium", listPrice: 5000, unitCost: 1800, priceIncrease: 1.2, shortage: false },
  { sku: "PR-SUPPORT", name: "Priority Support", category: "premium", listPrice: 1000, unitCost: 250, priceIncrease: 1.2, shortage: false },
  { sku: "PR-SUCCESS", name: "Dedicated Success Manager", category: "premium", listPrice: 2000, unitCost: 600, priceIncrease: 1.2, shortage: false },
];

/** Price effective for a product in a given business month. */
function effectivePrice(product: ProductDef, month: number): number {
  if (month >= PRICE_INCREASE_MONTH && product.priceIncrease > 0) {
    return Math.round(product.listPrice * product.priceIncrease);
  }
  return product.listPrice;
}

/** Per-segment product pools (indexes into PRODUCTS). */
const POOL_BY_SEGMENT: Record<(typeof SEGMENTS)[number], readonly number[]> = {
  enterprise: [0, 1, 2, 3, 4, 15, 16, 17, 18, 19, 20, 21, 22, 23],
  "mid-market": [0, 1, 2, 3, 5, 6, 10, 15, 16, 17, 18],
  smb: [0, 2, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15],
  startup: [0, 2, 3, 4, 6, 15, 16, 19],
  individual: [7, 8, 10, 11, 12, 13, 14],
};

/** Quantity range per unit sold, by product category. */
const QUANTITY_RANGE: Record<(typeof CATEGORIES)[number], readonly [number, number]> = {
  "software-subscription": [1, 2],
  hardware: [1, 2],
  consumables: [2, 6],
  services: [1, 1],
  premium: [1, 1],
};

/* ------------------------------------------------------------------ */
/* Customers                                                          */
/* ------------------------------------------------------------------ */

const CUSTOMER_COUNT = 150;

const ADJECTIVES = [
  "Blue", "Crest", "Golden", "Silver", "Northstar", "Harbor", "Summit",
  "Bright", "Iron", "Velvet", "Cedar", "Atlas", "Pine", "River", "Sterling",
  "Cobalt", "Emerald", "Granite", "Redwood", "Quarry",
];

const NOUNS = [
  "Commerce", "Retail", "Supply", "Merchants", "Goods", "Trading",
  "Storefront", "Market", "Outfitters", "Distribution", "Bazaar",
  "Emporium", "Lane", "Works", "House", "Partners", "Logistics",
  "Industries", "Warehouse", "Company",
];

const SEGMENT_BASE_PROBABILITY: Record<(typeof SEGMENTS)[number], number> = {
  enterprise: 0.85,
  "mid-market": 0.65,
  smb: 0.45,
  startup: 0.4,
  individual: 0.25,
};

/** Probability a customer joins the September churn cohort, by segment. */
const CHURN_COHORT_PROBABILITY: Record<(typeof SEGMENTS)[number], number> = {
  enterprise: 0.12,
  "mid-market": 0.2,
  smb: 0.32,
  startup: 0.35,
  individual: 0.4,
};

/** Monthly demand factors: baseline, price softening, shortage, churn, decline. */
const MONTH_FACTOR: readonly number[] = [
  1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.9, 0.9, 0.75,
];

interface CustomerGen {
  name: string;
  segment: (typeof SEGMENTS)[number];
  region: (typeof REGIONS)[number];
  channel: (typeof CHANNELS)[number];
  /** Last business month (inclusive) this customer can place orders. */
  activeEndMonth: number;
  acquisitionTs: number;
}

function generateCustomers(): CustomerGen[] {
  const customers: CustomerGen[] = [];
  for (let i = 0; i < CUSTOMER_COUNT; i++) {
    const segment = weightedPick(SEGMENT_WEIGHTS);
    const region = weightedPick(REGION_WEIGHTS);
    const channel = weightedPick(CHANNEL_WEIGHTS);

    let activeEndMonth = LAST_MONTH;
    const r = rand();
    if (r < 0.04) {
      // Baseline churn scattered through the first half of the year.
      activeEndMonth = randInt(3, 7);
    } else if (r < 0.04 + CHURN_COHORT_PROBABILITY[segment]) {
      // September churn cohort: last order lands in August.
      activeEndMonth = CHURN_MONTH - 1;
    }

    const acquisitionTs =
      chance(0.6)
        ? Date.UTC(2025, randInt(0, 11), randInt(1, 28))
        : Date.UTC(2026, randInt(0, 5), randInt(1, 28));

    customers.push({
      name: `${pick(ADJECTIVES)} ${pick(NOUNS)}`,
      segment,
      region,
      channel,
      activeEndMonth,
      acquisitionTs,
    });
  }
  return customers;
}

/* ------------------------------------------------------------------ */
/* Order generation                                                   */
/* ------------------------------------------------------------------ */

interface GeneratedItem {
  productIndex: number;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

function buildOrderItems(
  segment: (typeof SEGMENTS)[number],
  region: (typeof REGIONS)[number],
  month: number,
): GeneratedItem[] {
  const pool = POOL_BY_SEGMENT[segment];
  const maxItems = month === 10 ? 2 : segment === "enterprise" || segment === "mid-market" ? 3 : 2;
  const itemCount = randInt(1, maxItems);

  const shortageAffects = (index: number): boolean =>
    PRODUCTS[index].shortage && month >= SHORTAGE_MONTH;

  const items = pickDistinct(pool, itemCount, (index) => {
    let weight = 1;
    if (shortageAffects(index)) weight *= 0.5;
    if (PRODUCTS[index].priceIncrease > 0 && month >= PRICE_INCREASE_MONTH) {
      weight *= 0.9;
    }
    return weight;
  });

  return items.map((index) => {
    const product = PRODUCTS[index];
    const [minQty, maxQty] = QUANTITY_RANGE[product.category];
    const quantity = randInt(minQty, maxQty);
    const unitPrice = effectivePrice(product, month);
    return {
      productIndex: index,
      quantity,
      unitPrice,
      lineTotal: quantity * unitPrice,
    };
  });
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* Seed mutation                                                      */
/* ------------------------------------------------------------------ */

export const seed = mutation({
  args: {},
  handler: async (ctx) => {
    // Reset the PRNG to the fixed seed on every invocation so re-running the
    // seed (e.g. across convex-test instances in one process) always produces
    // identical data.
    rand = mulberry32(FIXED_SEED);

    // Idempotency safeguard: skip if data already exists.
    const existing = await ctx.db.query("customers").first();
    if (existing) {
      return {
        seeded: false,
        reason: "Northstar Commerce data already present; seed skipped.",
      };
    }

    const customers = generateCustomers();

    // Products
    const productIds: Id<"products">[] = [];
    for (const product of PRODUCTS) {
      const id = await ctx.db.insert("products", {
        sku: product.sku,
        name: product.name,
        category: product.category,
        listPrice: product.priceIncrease > 0
          ? Math.round(product.listPrice * product.priceIncrease)
          : product.listPrice,
        unitCost: product.unitCost,
        currency: "USD",
      });
      productIds.push(id);
    }

    // Customers
    const customerIds: Id<"customers">[] = [];
    for (const customer of customers) {
      const id = await ctx.db.insert("customers", {
        name: customer.name,
        segment: customer.segment,
        region: customer.region,
        channel: customer.channel,
        status: customer.activeEndMonth >= LAST_MONTH ? "active" : "churned",
        createdAt: customer.acquisitionTs,
      });
      customerIds.push(id);
    }

    // Pricing: base record effective Jan 1; increased record effective Jul 1
    // for affected products. Price history is the observable signal of the
    // July price increase.
    let pricingCount = 0;
    for (const product of PRODUCTS) {
      for (const region of REGIONS) {
        await ctx.db.insert("pricing", {
          productId: productIds[PRODUCTS.indexOf(product)],
          region,
          channel: "online",
          segment: "smb",
          listPrice: product.listPrice,
          effectivePrice: product.listPrice,
          currency: "USD",
          effectiveFrom: monthStart(1),
        });
        pricingCount++;
        if (product.priceIncrease > 0) {
          const increased = Math.round(product.listPrice * product.priceIncrease);
          await ctx.db.insert("pricing", {
            productId: productIds[PRODUCTS.indexOf(product)],
            region,
            channel: "online",
            segment: "smb",
            listPrice: increased,
            effectivePrice: increased,
            currency: "USD",
            effectiveFrom: monthStart(PRICE_INCREASE_MONTH),
          });
          pricingCount++;
        }
      }
    }

    // Inventory: current positions encode the August shortage. Shortage
    // products in shortage regions are near zero with lastUpdatedAt in early
    // August; others stay healthy.
    let inventoryCount = 0;
    for (const product of PRODUCTS) {
      for (const region of REGIONS) {
        let onHand: number;
        let lastUpdatedAt: number;
        if (product.shortage && SHORTAGE_REGIONS.has(region)) {
          onHand = randInt(0, 6);
          lastUpdatedAt = monthDay(SHORTAGE_MONTH, 1);
        } else if (product.shortage && region === "north-america") {
          onHand = randInt(10, 28);
          lastUpdatedAt = monthDay(SHORTAGE_MONTH, 12);
        } else {
          onHand = randInt(60, 240);
          lastUpdatedAt = monthDay(10, 15);
        }
        await ctx.db.insert("inventory", {
          productId: productIds[PRODUCTS.indexOf(product)],
          region,
          onHandQuantity: onHand,
          reorderPoint: product.shortage ? 45 : 30,
          safetyStock: product.shortage ? 25 : 15,
          lastUpdatedAt,
        });
        inventoryCount++;
      }
    }

    // Orders and order items.
    let orderCount = 0;
    let orderItemCount = 0;
    for (let month = FIRST_MONTH; month <= LAST_MONTH; month++) {
      for (let i = 0; i < customers.length; i++) {
        const customer = customers[i];
        if (month > customer.activeEndMonth) continue;

        const orderProbability =
          SEGMENT_BASE_PROBABILITY[customer.segment] * MONTH_FACTOR[month - 1];
        if (!chance(orderProbability)) continue;

        const createdAt = monthDay(month, randInt(1, 28));
        const orderChannel = weightedPick(CHANNEL_WEIGHTS);

        const items = buildOrderItems(customer.segment, customer.region, month);

        // August+ stockout cancellations: orders that include shortage
        // products are at risk of being cancelled because they could not be
        // fulfilled. This is the observable signal of the inventory shortage.
        let status: "fulfilled" | "refunded" | "cancelled" = "fulfilled";
        const hasShortageItem = items.some(
          (item) => PRODUCTS[item.productIndex].shortage && month >= SHORTAGE_MONTH,
        );
        if (hasShortageItem) {
          const cancelProbability = month === SHORTAGE_MONTH ? 0.5 : 0.35;
          if (chance(cancelProbability)) status = "cancelled";
        }
        if (status === "fulfilled" && chance(0.02)) status = "refunded";

        const subtotal = round2(items.reduce((sum, item) => sum + item.lineTotal, 0));
        const discount = chance(0.25) ? round2(subtotal * 0.08) : 0;
        const tax = round2((subtotal - discount) * 0.08);
        const total = round2(subtotal - discount + tax);

        const orderId = await ctx.db.insert("orders", {
          customerId: customerIds[i],
          status,
          region: customer.region,
          channel: orderChannel,
          currency: "USD",
          subtotal,
          discount,
          tax,
          total,
          createdAt,
        });

        for (const item of items) {
          await ctx.db.insert("orderItems", {
            orderId,
            productId: productIds[item.productIndex],
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            lineTotal: item.lineTotal,
          });
          orderItemCount++;
        }
        orderCount++;
      }
    }

    // Marketing campaigns: three per month across the business year.
    const CAMPAIGNS = [
      "Winter Promo", "Spring Launch", "Partner Drive", "Retargeting Blitz",
      "Loyalty Push", "Trade Show", "Bundle Deal", "Email Series",
      "New Segment Hunt", "Renewal Push", "Cross-sell Sprint",
    ];
    let marketingCount = 0;
    for (let month = FIRST_MONTH; month <= LAST_MONTH; month++) {
      for (let c = 0; c < 3; c++) {
        const campaignName = pick(CAMPAIGNS);
        const channel = weightedPick(CHANNEL_WEIGHTS);
        const targetSegment = weightedPick(SEGMENT_WEIGHTS);
        const spend = randInt(2_000, 60_000);
        const impressions = spend * randInt(25, 40);
        const clicks = Math.floor(impressions * (0.01 + rand() * 0.02));
        const conversions = Math.floor(clicks * (0.04 + rand() * 0.04));
        await ctx.db.insert("marketing", {
          name: `${campaignName} ${month}/${YEAR}`,
          campaignName,
          channel,
          targetSegment,
          spend,
          impressions,
          clicks,
          conversions,
          currency: "USD",
          startedAt: monthDay(month, randInt(1, 5)),
          endedAt: monthDay(month, 27),
        });
        marketingCount++;
      }
    }

    return {
      seeded: true,
      customers: customers.length,
      products: PRODUCTS.length,
      orders: orderCount,
      orderItems: orderItemCount,
      inventory: inventoryCount,
      pricing: pricingCount,
      marketing: marketingCount,
    };
  },
});