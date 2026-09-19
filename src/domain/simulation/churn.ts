/**
 * Deterministic churn model for SINERA simulation.
 *
 * The churn rate is constant under its additive delta; the customer base
 * shrinks by the churn rate each period and grows by new customers acquired
 * per period. Pure and deterministic.
 */

/** Churn rate after an additive percentage-point delta, clamped to [0, 100]. */
export function churnRateAfter(baseChurnRate: number, delta: number): number {
  return Math.min(100, Math.max(0, baseChurnRate + delta));
}

/**
 * Customer count after one period: prior base × (1 − churn) + new customers.
 * Never negative.
 */
export function customerCountAfter(
  priorCustomerCount: number,
  churnRate: number,
  newCustomersPerPeriod: number,
): number {
  return Math.max(
    0,
    Math.round(priorCustomerCount * (1 - churnRate / 100) + newCustomersPerPeriod),
  );
}