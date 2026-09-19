/**
 * Deterministic revenue model for SINERA simulation.
 *
 * Revenue is recognized per fulfilled order as orders × average order value,
 * matching the canonical revenue metric definition. Pure and deterministic.
 */

/** Revenue for a period: fulfilled orders × average order value. */
export function revenueFrom(orders: number, aov: number): number {
  return orders * aov;
}