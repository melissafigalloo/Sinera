/**
 * Business entities and dimensions for SINERA.
 *
 * These types describe the core commercial objects SINERA analyzes:
 * customers, products, orders, inventory, pricing, and marketing activity.
 * They are framework-agnostic and intentionally not tied to Convex yet.
 */

/** Geographic dimension. */
export type Region =
  | "north-america"
  | "europe"
  | "asia-pacific"
  | "latin-america"
  | "middle-east-africa";

/** Sales or acquisition channel dimension. */
export type Channel =
  | "direct"
  | "retail"
  | "wholesale"
  | "partner"
  | "online"
  | "marketplace";

/** Product category dimension. */
export type Category =
  | "software-subscription"
  | "hardware"
  | "consumables"
  | "services"
  | "premium";

/** Customer segment dimension. */
export type CustomerSegment =
  | "enterprise"
  | "mid-market"
  | "smb"
  | "startup"
  | "individual";

/** Lifecycle state of a customer account. */
export type CustomerStatus =
  | "active"
  | "churned"
  | "prospective"
  | "onboarding";

/** ISO 4217 currency code, e.g. "USD". */
export type Currency = string;

/** A customer account. */
export interface Customer {
  id: string;
  name: string;
  segment: CustomerSegment;
  region: Region;
  channel: Channel;
  status: CustomerStatus;
  /** ISO 8601 timestamp. */
  createdAt: string;
}

/** A product or service SINERA sells. */
export interface Product {
  id: string;
  sku: string;
  name: string;
  category: Category;
  /** Catalog price per unit in the product's currency. */
  listPrice: number;
  /** Standard cost per unit used for margin calculations. */
  unitCost: number;
  currency: Currency;
}

/** A single line item on an order. */
export interface OrderItem {
  productId: string;
  quantity: number;
  unitPrice: number;
  /** quantity * unitPrice before order-level adjustments. */
  lineTotal: number;
}

/** A customer purchase. */
export interface Order {
  id: string;
  customerId: string;
  items: OrderItem[];
  /** ISO 8601 timestamp. */
  createdAt: string;
  region: Region;
  channel: Channel;
  currency: Currency;
  /** Sum of all line totals. */
  subtotal: number;
  discount: number;
  tax: number;
  /** subtotal - discount + tax. */
  total: number;
}

/** Stock position for a product in a region. */
export interface InventoryRecord {
  productId: string;
  region: Region;
  onHandQuantity: number;
  reorderPoint: number;
  safetyStock: number;
  /** ISO 8601 timestamp. */
  lastUpdatedAt: string;
}

/** Price applicable to a product for a given dimension combination. */
export interface PricingRecord {
  productId: string;
  region: Region;
  channel: Channel;
  segment: CustomerSegment;
  /** Sticker price before discounts. */
  listPrice: number;
  /** Price actually charged after discounts and promotions. */
  effectivePrice: number;
  currency: Currency;
  /** ISO 8601 timestamp. */
  effectiveFrom: string;
  /** Optional ISO 8601 timestamp; absent means currently active. */
  effectiveTo?: string;
}

/** A marketing campaign or promotion and its performance. */
export interface MarketingRecord {
  id: string;
  name: string;
  campaignName: string;
  channel: Channel;
  targetSegment: CustomerSegment;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  currency: Currency;
  /** ISO 8601 timestamp. */
  startedAt: string;
  /** Optional ISO 8601 timestamp; absent means still running. */
  endedAt?: string;
}

/** All business dimensions grouped for convenient reuse. */
export interface BusinessDimensions {
  region: Region;
  channel: Channel;
  category: Category;
  segment: CustomerSegment;
}