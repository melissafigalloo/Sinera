/**
 * Deterministic demand model for SINERA simulation.
 *
 * Projects order volume and unit volume from a demand growth factor per
 * period, subject to an optional capacity cap (max orders per period). Pure
 * and deterministic: identical inputs always produce identical outputs.
 */

/**
 * Compound demand growth factor for period `index` (1-based).
 *
 * A growth of 1 is flat; values above 1 grow, below 1 decay. Negative growth
 * is clamped to 0 (no negative volume is ever fabricated).
 */
export function demandFactorFor(index: number, growthPerPeriod: number): number {
  return Math.max(0, growthPerPeriod) ** index;
}

/**
 * Apply the demand factor to baseline orders and units, honoring an optional
 * capacity cap.
 *
 * The cap scales units proportionally (capRatio) so the basket ratio is
 * preserved when orders are capped.
 */
export function applyDemand(
  baseOrders: number,
  baseUnits: number,
  demandFactor: number,
  maxOrdersPerPeriod: number | null,
): { orders: number; units: number; capRatio: number } {
  const rawOrders = baseOrders * demandFactor;
  const appliedOrders =
    maxOrdersPerPeriod !== null && rawOrders > maxOrdersPerPeriod
      ? maxOrdersPerPeriod
      : rawOrders;
  const capRatio = rawOrders > 0 ? appliedOrders / rawOrders : 1;
  const orders = Math.round(appliedOrders);
  const units = Math.round(baseUnits * demandFactor * capRatio);
  return { orders, units, capRatio };
}