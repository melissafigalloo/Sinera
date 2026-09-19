/**
 * Deterministic inventory model for SINERA simulation.
 *
 * Availability and stockout rates are constant under their additive deltas,
 * clamped to [0, 100]. Pure and deterministic.
 */

/** Clamp a rate to the valid percentage range [0, 100]. */
export function clampRate(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/** Inventory availability after an additive percentage-point delta. */
export function availabilityAfter(baseAvailability: number, delta: number): number {
  return clampRate(baseAvailability + delta);
}

/** Stockout rate after an additive percentage-point delta. */
export function stockoutAfter(baseStockoutRate: number, delta: number): number {
  return clampRate(baseStockoutRate + delta);
}