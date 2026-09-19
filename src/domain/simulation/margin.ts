/**
 * Deterministic margin model for SINERA simulation.
 *
 * Gross margin = revenue − cost of goods sold (COGS), where COGS = units ×
 * unit cost and unit cost compounds from a per-period cost growth factor.
 * Matches the canonical gross margin metric definitions. Pure and
 * deterministic.
 */

/** Unit cost after applying the compounded cost growth factor. */
export function unitCostAfter(baseUnitCost: number, costFactor: number): number {
  return baseUnitCost * costFactor;
}

/** Cost of goods sold for a period: units × unit cost. */
export function cogsFrom(units: number, unitCost: number): number {
  return units * unitCost;
}

/** Gross margin for a period: revenue − COGS. */
export function grossMarginFrom(revenue: number, cogs: number): number {
  return revenue - cogs;
}

/** Gross margin percent: grossMargin / revenue × 100 (0 when revenue is 0). */
export function grossMarginPercentFrom(grossMargin: number, revenue: number): number {
  return revenue > 0 ? (grossMargin / revenue) * 100 : 0;
}