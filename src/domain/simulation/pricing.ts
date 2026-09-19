/**
 * Deterministic pricing model for SINERA simulation.
 *
 * Projects the average order value (the price effect) from an AOV growth
 * factor per period. Pure and deterministic.
 */

/**
 * Compound AOV growth factor for period `index` (1-based). Negative growth is
 * clamped to 0.
 */
export function aovFactorFor(index: number, growthPerPeriod: number): number {
  return Math.max(0, growthPerPeriod) ** index;
}

/** Apply the AOV growth factor to the baseline average order value. */
export function applyPricing(baseAov: number, aovFactor: number): number {
  return baseAov * aovFactor;
}