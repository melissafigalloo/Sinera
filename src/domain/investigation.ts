/**
 * Deterministic investigation engine for SINERA.
 *
 * The Investigation Agent explains why a detected business signal is
 * occurring. This module is the pure, framework-agnostic reasoner: it takes
 * the deterministic evidence package gathered by the read-only Convex
 * investigation query (convex/analytics/investigation.ts) and emits
 * fingerprints and ranked hypotheses. No randomness, no wall clock, no
 * fabrication; every calculation is re-verifiable and every claim is labeled
 * with its information class.
 *
 * Information classes: fingerprints whose inputs are direct measurements are
 * "observed"; fingerprints that require threshold interpretation or link the
 * evidence to the signal are "inferred"; hypotheses (explanations) are ALWAYS
 * "inferred"; the thresholds themselves are "assumed" policy surfaced on every
 * result.
 */

import type {
  Category,
  Channel,
  CustomerSegment,
  Region,
} from "./business.js";
import type {
  CoreMetrics,
  InformationClass,
  MetricKey,
  MetricUnit,
} from "./metrics.js";
import type { Severity } from "./scenarios.js";
import type { Signal } from "./signals.js";

/** Deterministic root-cause categories the investigation can detect. */
export type FingerprintKey =
  | "price-change"
  | "inventory-shortage"
  | "churn-cohort"
  | "demand-decline"
  | "mix-shift"
  | "scope-artifact";

/**
 * Thresholds that govern fingerprint detection. Assumed policy, surfaced on
 * every result so consumers can audit the interpretation.
 */
export interface InvestigationPolicy {
  /** Min price step % that counts as a price change. */
  priceChangePercent: number;
  /** Min cancellation share (current period) for a shortage fingerprint. */
  shortageCancellationShare: number;
  /** Min current/prior cancellation ratio for a shortage fingerprint. */
  shortageCancellationRatio: number;
  /** Min share of low-availability positions for a shortage fingerprint. */
  lowAvailabilityShare: number;
  /** Min count of customers newly inactive for a churn fingerprint. */
  churnCohortMinCount: number;
  /** Min ratio of the inactive cohort to the prior-month baseline. */
  churnCohortRatio: number;
  /** Max current/prior orders ratio that still counts as a demand decline. */
  demandDeclineRatio: number;
  /** Max current/prior basket ratio that counts as basket shrink. */
  basketShrinkRatio: number;
  /** Min category share shift (percentage points) for a mix-shift fingerprint. */
  mixShiftPoints: number;
  informationClass: "assumed";
}

/** Default investigation policy. Assumed parameters, surfaced on every result. */
export const DEFAULT_INVESTIGATION_POLICY: InvestigationPolicy = {
  priceChangePercent: 10,
  shortageCancellationShare: 5,
  shortageCancellationRatio: 2,
  lowAvailabilityShare: 20,
  churnCohortMinCount: 5,
  churnCohortRatio: 2,
  demandDeclineRatio: 0.75,
  basketShrinkRatio: 0.85,
  mixShiftPoints: 10,
  informationClass: "assumed",
};

/* ------------------------------------------------------------------ */
/* Evidence types                                                      */
/* ------------------------------------------------------------------ */

/** A price step for one SKU, from the pricing time series. */
export interface PriceStepEvidence {
  sku: string;
  productName: string;
  category: Category;
  beforePrice: number;
  afterPrice: number;
  /** (after - before) / before × 100. */
  stepPercent: number;
  /** Month label the step took effect, e.g. "2026-07". */
  stepMonth: string;
}

/** Low-availability inventory evidence, dated to the affected period. */
export interface AvailabilityEvidence {
  /** Share of positions refreshed in the affected period that are below reorder point. */
  lowShare: number;
  /** The same share split by region. */
  lowShareByRegion: Record<Region, number>;
  /** SKUs with at least one low position in the affected period. */
  affectedSkus: string[];
}

/** Cancellation evidence for the affected vs prior period. */
export interface CancellationEvidence {
  /** cancelled / all orders in the affected period. */
  currentShare: number;
  /** cancelled / all orders in the prior period. */
  priorShare: number;
  /** Per-SKU cancellation share in both periods. */
  bySku: Record<string, { currentShare: number; priorShare: number }>;
}

/** Churn-cohort evidence derived from order recency. */
export interface ChurnEvidence {
  /** Histogram of customers' last-order month, e.g. "2026-08" -> 17. */
  lastOrderMonthHistogram: Record<string, number>;
  /** Average histogram count over months before the prior month (baseline). */
  priorMonthAverage: number;
  /** Count of customers whose last order is the month before the affected period. */
  newlyInactive: number;
  /** Churned customers by segment. */
  churnedBySegment: Record<CustomerSegment, number>;
}

/** Demand and basket evidence for the affected vs prior period. */
export interface DemandEvidence {
  currentOrders: number;
  priorOrders: number;
  currentBasketSize: number;
  priorBasketSize: number;
  currentUnitsPerOrder: number;
  priorUnitsPerOrder: number;
  currentAov: number;
  priorAov: number;
}

/** Product-mix evidence: category revenue share, current vs prior. */
export interface MixEvidence {
  byCategory: Record<Category, { currentShare: number; priorShare: number }>;
}

/** A signed contribution to the change in a metric, with its share. */
export interface DriverContribution {
  label: string;
  contribution: number;
  /** Contribution divided by |total change|; signed. */
  share: number;
}

/** One input to a metric's formula, with its before/after values. */
export interface DecompositionFactor {
  label: string;
  currentValue: number;
  previousValue: number | null;
  change: number | null;
  unit: MetricUnit;
  informationClass: InformationClass;
}

/** Deterministic anatomy of a metric's change. */
export interface Decomposition {
  metricKey: MetricKey;
  formula: string;
  currentPeriod: string;
  previousPeriod: string | null;
  currentValue: number;
  previousValue: number | null;
  change: number;
  percentChange: number | null;
  factors: DecompositionFactor[];
  /** Δ-factorization for multiplicative or subtractive metrics; null otherwise. */
  drivers: DriverContribution[] | null;
}

/** Business state recomputed over one dimension slice. */
export interface EvidenceSlice {
  scope: {
    region: Region | null;
    channel: Channel | null;
    category: Category | null;
    segment: CustomerSegment | null;
  };
  metrics: CoreMetrics;
}

/** A detected (or ruled-out) root-cause fingerprint. */
export interface Fingerprint {
  fingerprintKey: FingerprintKey;
  detected: boolean;
  /** Deterministic support strength in [0, 1]. */
  strength: number;
  label: string;
  description: string;
  /** "observed" when the absence is measured directly; "inferred" when detected. */
  informationClass: InformationClass;
  source: string;
  details: Record<string, number | string | boolean | null>;
}

/** A ranked candidate explanation for the signal. */
export interface Hypothesis {
  hypothesisId: string;
  title: string;
  description: string;
  support: Severity;
  supportingFingerprints: FingerprintKey[];
  refutingFingerprints: FingerprintKey[];
  /** Explanations are always inferences, never observed facts. */
  informationClass: "inferred";
}

/** The full deterministic evidence package the investigation operates on. */
export interface SourceMeasures {
  metricKey: MetricKey;
  period: { label: string; periodStart: number | null; periodEnd: number | null };
  scope: {
    region: Region | null;
    channel: Channel | null;
    category: Category | null;
    segment: CustomerSegment | null;
  };
  signal: Signal | null;
  series: { period: string; metrics: CoreMetrics }[];
  decomposition: Decomposition | null;
  slices: EvidenceSlice[];
  priceSteps: PriceStepEvidence[];
  availability: AvailabilityEvidence;
  cancellations: CancellationEvidence;
  churn: ChurnEvidence;
  demand: DemandEvidence;
  mix: MixEvidence;
}

/** The structured output of an investigation. */
export interface InvestigationReport {
  period: { label: string; periodStart: number | null; periodEnd: number | null };
  scope: {
    region: Region | null;
    channel: Channel | null;
    category: Category | null;
    segment: CustomerSegment | null;
  };
  freshness: { lastOrderTimestamp: number | null; dataThroughMonth: string | null };
  signal: Signal | null;
  evidence: {
    decomposition: Decomposition | null;
    slices: EvidenceSlice[];
    series: { period: string; metrics: CoreMetrics }[];
    fingerprints: Fingerprint[];
  };
  hypotheses: Hypothesis[];
  policy: InvestigationPolicy;
  summary: string;
  causalityNote: string;
}

/** Standard causality caveat attached to every investigation report. */
export const CAUSALITY_NOTE =
  "Explanations above are inferences (informationClass: inferred) drawn from " +
  "observed evidence; they are hypotheses, not observed facts. A fingerprint " +
  "and the signal co-occurring does not prove causation.";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Parse a "YYYY-MM" label into a comparable month index (0-based), or null. */
function monthIndex(label: string): number | null {
  const match = /^(\d{4})-(\d{2})$/.exec(label);
  if (match === null) return null;
  return Number(match[1]) * 12 + (Number(match[2]) - 1);
}

/** Fingerprints that directly explain a signal's cause. */
const STRUCTURAL_FINGERPRINTS: readonly FingerprintKey[] = [
  "price-change",
  "inventory-shortage",
  "churn-cohort",
  "demand-decline",
];

/** Metrics whose change can be explained by a product/category mix shift. */
const MIX_RELEVANT_METRICS: readonly MetricKey[] = [
  "revenue",
  "orders",
  "unitsSold",
  "averageOrderValue",
  "grossMargin",
  "grossMarginPercent",
];

/**
 * Metrics each hypothesis can plausibly explain. An explanation is only
 * generated for the investigated metric when it is relevant, so a margin
 * signal is not "explained" by churn or a stockout signal by mix.
 */
const HYPOTHESIS_RELEVANCE: Record<string, readonly MetricKey[]> = {
  "price-increase": [
    "revenue",
    "orders",
    "unitsSold",
    "averageOrderValue",
    "grossMargin",
    "grossMarginPercent",
  ],
  "inventory-shortage": [
    "revenue",
    "orders",
    "unitsSold",
    "averageOrderValue",
    "grossMargin",
    "grossMarginPercent",
    "stockoutRate",
    "inventoryAvailability",
  ],
  "customer-churn": [
    "revenue",
    "orders",
    "unitsSold",
    "averageOrderValue",
    "grossMargin",
    "customerCount",
    "churnRate",
  ],
  "demand-decline": [
    "revenue",
    "orders",
    "unitsSold",
    "averageOrderValue",
    "grossMargin",
    "grossMarginPercent",
  ],
  "mix-shift": [
    "revenue",
    "orders",
    "unitsSold",
    "averageOrderValue",
    "grossMargin",
    "grossMarginPercent",
  ],
};

function hypothesisRelevant(hypothesis: Hypothesis, metricKey: MetricKey): boolean {
  return (HYPOTHESIS_RELEVANCE[hypothesis.hypothesisId] ?? []).includes(metricKey);
}

function supportFromStrength(strength: number): Severity {
  if (strength >= 0.66) return "high";
  if (strength >= 0.33) return "medium";
  return "low";
}

function fingerprint(
  key: FingerprintKey,
  detected: boolean,
  strength: number,
  label: string,
  description: string,
  source: string,
  details: Record<string, number | string | boolean | null>,
): Fingerprint {
  return {
    fingerprintKey: key,
    detected,
    strength,
    label,
    description,
    informationClass: detected ? "inferred" : "observed",
    source,
    details,
  };
}

/* ------------------------------------------------------------------ */
/* Fingerprint detectors                                               */
/* ------------------------------------------------------------------ */

function detectPriceChange(
  measures: SourceMeasures,
  policy: InvestigationPolicy,
): Fingerprint {
  const baseIndex = monthIndex(measures.period.label);
  const relevant = measures.priceSteps.filter((step) => {
    const index = monthIndex(step.stepMonth);
    if (index === null || baseIndex === null) return false;
    return index >= baseIndex - 1 && index <= baseIndex + 1;
  });
  const aboveThreshold = relevant.filter(
    (step) => step.stepPercent >= policy.priceChangePercent,
  );
  const detected = aboveThreshold.length > 0;
  const avgStep = detected ? mean(aboveThreshold.map((s) => s.stepPercent)) : 0;
  const countFactor = Math.min(1, aboveThreshold.length / 3);
  const magnitudeFactor = Math.min(1, avgStep / 40);
  const strength = detected
    ? clamp(0.35 + 0.4 * countFactor + 0.25 * magnitudeFactor, 0, 1)
    : 0;
  const stepMonths = [...new Set(aboveThreshold.map((s) => s.stepMonth))].sort();
  const skus = [...new Set(aboveThreshold.map((s) => s.sku))].sort();
  return fingerprint(
    "price-change",
    detected,
    strength,
    "Price change",
    detected
      ? `Prices rose on ${skus.length} SKU(s) (avg +${avgStep.toFixed(1)}%) effective ${stepMonths.join(", ")}.`
      : "No material price step found near the affected period.",
    "pricing records (effectivePrice per effectiveFrom)",
    detected
      ? {
          skuCount: skus.length,
          avgStepPercent: avgStep,
          stepMonths: stepMonths.join(","),
          skus: skus.join(","),
        }
      : {},
  );
}

function detectInventoryShortage(
  measures: SourceMeasures,
  policy: InvestigationPolicy,
): Fingerprint {
  const cancellations = measures.cancellations;
  const cancelRatio =
    cancellations.priorShare > 0
      ? cancellations.currentShare / cancellations.priorShare
      : cancellations.currentShare > 0
        ? 3
        : 1;
  const cancellationSpike =
    cancellations.currentShare >= policy.shortageCancellationShare &&
    cancelRatio >= policy.shortageCancellationRatio;
  const lowAvailability =
    measures.availability.lowShare >= policy.lowAvailabilityShare;
  const detected = cancellationSpike || lowAvailability;
  const availFactor = Math.min(1, measures.availability.lowShare / 50);
  const cancelFactor = Math.min(1, cancellations.currentShare / 20);
  const strength = detected
    ? clamp(
        0.35 +
          0.45 * cancelFactor * (cancellationSpike ? 1 : 0.4) +
          0.2 * availFactor * (lowAvailability ? 1 : 0.4),
        0,
        1,
      )
    : 0;
  return fingerprint(
    "inventory-shortage",
    detected,
    strength,
    "Inventory shortage",
    detected
      ? `${measures.availability.lowShare.toFixed(0)}% of in-scope stock positions refreshed in the period are below reorder point and cancellations rose to ${cancellations.currentShare.toFixed(1)}% (prior ${cancellations.priorShare.toFixed(1)}%).`
      : "No availability or cancellation evidence of a shortage.",
    "inventory positions (lastUpdatedAt in period); cancelled/all orders in affected vs prior period",
    detected
      ? {
          lowAvailabilityShare: measures.availability.lowShare,
          cancellationCurrentShare: cancellations.currentShare,
          cancellationPriorShare: cancellations.priorShare,
          affectedSkus: measures.availability.affectedSkus.join(","),
        }
      : {},
  );
}

function detectChurnCohort(
  measures: SourceMeasures,
  policy: InvestigationPolicy,
): Fingerprint {
  const churn = measures.churn;
  const ratio =
    churn.priorMonthAverage > 0
      ? churn.newlyInactive / churn.priorMonthAverage
      : churn.newlyInactive > 0
        ? 3
        : 0;
  const detected =
    churn.newlyInactive >= policy.churnCohortMinCount &&
    ratio >= policy.churnCohortRatio;
  const countFactor = Math.min(
    1,
    churn.newlyInactive / (policy.churnCohortMinCount * 2),
  );
  const ratioFactor = Math.min(1, ratio / 4);
  const strength = detected
    ? clamp(0.3 + 0.4 * countFactor + 0.3 * ratioFactor, 0, 1)
    : 0;
  return fingerprint(
    "churn-cohort",
    detected,
    strength,
    "Customer churn cohort",
    detected
      ? `${churn.newlyInactive} customers placed their last order in the month before ${measures.period.label} (baseline ~${churn.priorMonthAverage.toFixed(1)}/month).`
      : "No unusual inactivity cohort found before the affected period.",
    "last order per customer (orders.createdAt) vs baseline months",
    detected
      ? { newlyInactive: churn.newlyInactive, priorMonthAverage: churn.priorMonthAverage }
      : {},
  );
}

function detectDemandDecline(
  measures: SourceMeasures,
  policy: InvestigationPolicy,
  prior: readonly Fingerprint[],
): Fingerprint {
  const demand = measures.demand;
  const ordersRatio =
    demand.priorOrders > 0 ? demand.currentOrders / demand.priorOrders : 1;
  const basketRatio =
    demand.priorBasketSize > 0
      ? demand.currentBasketSize / demand.priorBasketSize
      : 1;
  const ordersDecline = ordersRatio <= policy.demandDeclineRatio;
  const shortage = prior.find(
    (f) => f.fingerprintKey === "inventory-shortage",
  );
  const suppressedByShortage =
    (shortage?.detected ?? false) &&
    measures.cancellations.currentShare >= policy.shortageCancellationShare;
  const detected = ordersDecline && !suppressedByShortage;
  const ordersFactor = Math.min(
    1,
    (1 - ordersRatio) / (1 - policy.demandDeclineRatio),
  );
  const basketFactor = clamp(
    (1 - basketRatio) / (1 - policy.basketShrinkRatio),
    0,
    1,
  );
  const aovStable =
    demand.priorAov > 0
      ? Math.abs(demand.currentAov / demand.priorAov - 1) <= 0.2
      : true;
  const strength = detected
    ? clamp(
        0.35 + 0.4 * ordersFactor + 0.15 * basketFactor + 0.1 * (aovStable ? 1 : 0),
        0,
        1,
      )
    : 0;
  return fingerprint(
    "demand-decline",
    detected,
    strength,
    "Broad demand decline",
    detected
      ? `Order volume fell to ${(ordersRatio * 100).toFixed(0)}% of the prior period and baskets shrank to ${demand.currentBasketSize.toFixed(2)} items/order (from ${demand.priorBasketSize.toFixed(2)}), with no supply-side cancellation spike.`
      : "No broad demand decline detected.",
    "orders, units, and basket composition in affected vs prior period",
    detected
      ? {
          ordersRatio,
          basketSizeCurrent: demand.currentBasketSize,
          basketSizePrior: demand.priorBasketSize,
          unitsPerOrderCurrent: demand.currentUnitsPerOrder,
          unitsPerOrderPrior: demand.priorUnitsPerOrder,
        }
      : {},
  );
}

function detectMixShift(
  measures: SourceMeasures,
  policy: InvestigationPolicy,
): Fingerprint {
  const relevant =
    measures.signal === null ||
    MIX_RELEVANT_METRICS.includes(measures.signal.metricKey);
  const shifts = Object.entries(measures.mix.byCategory).filter(
    ([, v]) => Math.abs(v.currentShare - v.priorShare) >= policy.mixShiftPoints,
  );
  const maxShift =
    shifts.length > 0
      ? Math.max(...shifts.map(([, v]) => Math.abs(v.currentShare - v.priorShare)))
      : 0;
  const detected = relevant && shifts.length > 0;
  const strength = detected
    ? clamp(0.3 + 0.5 * Math.min(1, maxShift / 30), 0, 1)
    : 0;
  const categories = shifts.map(([c]) => c).sort();
  return fingerprint(
    "mix-shift",
    detected,
    strength,
    "Product mix shift",
    detected
      ? `Revenue share moved materially between categories (${categories.join(", ")}); the signal reflects mix rather than an overall level change.`
      : "No material category share shift between the affected and prior period.",
    "fulfilled order revenue attributed to categories in affected vs prior period",
    detected ? { shiftedCategories: categories.join(","), maxShiftPoints: maxShift } : {},
  );
}

function detectScopeArtifact(
  measures: SourceMeasures,
  policy: InvestigationPolicy,
): Fingerprint {
  const demand = measures.demand;
  const priorRatio =
    demand.priorOrders > 0
      ? (demand.priorOrders - demand.currentOrders) / demand.priorOrders
      : 0;
  const smallSample = demand.currentOrders < 10 && priorRatio > 0.3;
  return fingerprint(
    "scope-artifact",
    smallSample,
    smallSample ? 0.8 : 0,
    "Small-sample artifact",
    smallSample
      ? `The affected period contains only ${demand.currentOrders} orders; the change may be noise from a small base rather than a structural cause.`
      : "Base sample size is adequate; no small-sample artifact indicated.",
    "order volume in affected period",
    smallSample
      ? { currentOrders: demand.currentOrders, priorOrders: demand.priorOrders }
      : {},
  );
}

/**
 * Detect which root-cause fingerprints are present in the evidence package.
 *
 * Each detector is deterministic and only fires when observed evidence clears
 * the assumed thresholds in `policy`. Detection order matters only for the
 * demand-decline detector, which is suppressed when a supply-side shortage
 * spike is the better explanation for lost volume.
 */
export function detectFingerprints(
  measures: SourceMeasures,
  policy?: Partial<InvestigationPolicy>,
): Fingerprint[] {
  const p: InvestigationPolicy = { ...DEFAULT_INVESTIGATION_POLICY, ...policy };
  const fingerprints: Fingerprint[] = [];
  fingerprints.push(detectPriceChange(measures, p));
  fingerprints.push(detectInventoryShortage(measures, p));
  fingerprints.push(detectChurnCohort(measures, p));
  fingerprints.push(detectDemandDecline(measures, p, fingerprints));
  fingerprints.push(detectMixShift(measures, p));
  fingerprints.push(detectScopeArtifact(measures, p));
  return fingerprints;
}

/* ------------------------------------------------------------------ */
/* Hypothesis ranking                                                  */
/* ------------------------------------------------------------------ */

function hypothesisFor(
  fingerprint: Fingerprint,
  byKey: Map<FingerprintKey, Fingerprint>,
): Hypothesis {
  const details = fingerprint.details;
  switch (fingerprint.fingerprintKey) {
    case "price-change": {
      const count = typeof details.skuCount === "number" ? details.skuCount : 0;
      const avg = typeof details.avgStepPercent === "number" ? details.avgStepPercent : 0;
      const months = typeof details.stepMonths === "string" ? details.stepMonths : "";
      return {
        hypothesisId: "price-increase",
        title: "Price increase reduced demand",
        description:
          `A price increase on ${count} affected SKU(s) (avg +${avg.toFixed(1)}%, ` +
          `effective ${months}) dampened purchase weight; volume softened while ` +
          `revenue and margin per unit rose.`,
        support: supportFromStrength(fingerprint.strength),
        supportingFingerprints: ["price-change"],
        refutingFingerprints: [],
        informationClass: "inferred",
      };
    }
    case "inventory-shortage": {
      const low =
        typeof details.lowAvailabilityShare === "number"
          ? details.lowAvailabilityShare
          : 0;
      const current =
        typeof details.cancellationCurrentShare === "number"
          ? details.cancellationCurrentShare
          : 0;
      const prior =
        typeof details.cancellationPriorShare === "number"
          ? details.cancellationPriorShare
          : 0;
      return {
        hypothesisId: "inventory-shortage",
        title: "Inventory shortage constrained supply",
        description:
          `Stock availability fell (${low.toFixed(0)}% of positions refreshed in the ` +
          `period are below reorder point) and cancellations rose to ${current.toFixed(1)}% ` +
          `(prior ${prior.toFixed(1)}%); demand was lost to stockouts.`,
        support: supportFromStrength(fingerprint.strength),
        supportingFingerprints: ["inventory-shortage"],
        refutingFingerprints:
          byKey.get("demand-decline")?.detected === true ? ["demand-decline"] : [],
        informationClass: "inferred",
      };
    }
    case "churn-cohort": {
      const count =
        typeof details.newlyInactive === "number" ? details.newlyInactive : 0;
      const avg =
        typeof details.priorMonthAverage === "number"
          ? details.priorMonthAverage
          : 0;
      return {
        hypothesisId: "customer-churn",
        title: "A customer cohort stopped ordering",
        description:
          `${count} customers placed their last order in the month before the ` +
          `affected period vs a ~${avg.toFixed(1)}/month baseline, shrinking the ` +
          `active base and reducing subsequent demand.`,
        support: supportFromStrength(fingerprint.strength),
        supportingFingerprints: ["churn-cohort"],
        refutingFingerprints:
          byKey.get("demand-decline")?.detected === true ? ["demand-decline"] : [],
        informationClass: "inferred",
      };
    }
    case "demand-decline": {
      const ratio = typeof details.ordersRatio === "number" ? details.ordersRatio : 1;
      const current =
        typeof details.basketSizeCurrent === "number" ? details.basketSizeCurrent : 0;
      const prior =
        typeof details.basketSizePrior === "number" ? details.basketSizePrior : 0;
      return {
        hypothesisId: "demand-decline",
        title: "Broad demand softened",
        description:
          `Order volume fell to ${(ratio * 100).toFixed(0)}% of the prior period and ` +
          `baskets shrank to ${current.toFixed(2)} items/order (from ${prior.toFixed(2)}), ` +
          `with no supply-side cancellation spike.`,
        support: supportFromStrength(fingerprint.strength),
        supportingFingerprints: ["demand-decline"],
        refutingFingerprints:
          byKey.get("inventory-shortage")?.detected === true
            ? ["inventory-shortage"]
            : [],
        informationClass: "inferred",
      };
    }
    case "mix-shift": {
      const categories =
        typeof details.shiftedCategories === "string" ? details.shiftedCategories : "";
      return {
        hypothesisId: "mix-shift",
        title: "Product mix shift",
        description:
          `Revenue share moved materially between categories (${categories}); ` +
          `the signal reflects mix rather than an overall level change.`,
        support: supportFromStrength(fingerprint.strength),
        supportingFingerprints: ["mix-shift"],
        refutingFingerprints: [],
        informationClass: "inferred",
      };
    }
    default: {
      return {
        hypothesisId: "no-structural-cause",
        title: "No structural cause detected",
        description:
          "No deterministic fingerprint explains the signal; treat it as " +
          "unexplained variation until more evidence accumulates.",
        support: "low",
        supportingFingerprints: [],
        refutingFingerprints: [],
        informationClass: "inferred",
      };
    }
  }
}

/**
 * Rank candidate explanations for the signal.
 *
 * Each detected structural fingerprint maps to a canonical hypothesis; a
 * mix-shift hypothesis is added when a category share moved materially. When
 * no structural cause is detected a single low-support hypothesis states so
 * honestly instead of fabricating one.
 */
export function rankHypotheses(
  measures: SourceMeasures,
  fingerprints: readonly Fingerprint[],
  policy?: Partial<InvestigationPolicy>,
): Hypothesis[] {
  const p: InvestigationPolicy = { ...DEFAULT_INVESTIGATION_POLICY, ...policy };
  const byKey = new Map(fingerprints.map((f) => [f.fingerprintKey, f]));
  const structural = fingerprints.filter(
    (f) => STRUCTURAL_FINGERPRINTS.includes(f.fingerprintKey) && f.detected,
  );

  let hypotheses = structural
    .map((f) => hypothesisFor(f, byKey))
    .filter((h) => hypothesisRelevant(h, measures.metricKey));

  const mix = byKey.get("mix-shift");
  if (mix?.detected === true) {
    const mixHypothesis = hypothesisFor(mix, byKey);
    if (hypothesisRelevant(mixHypothesis, measures.metricKey)) {
      hypotheses.push(mixHypothesis);
    }
  }

  // A detected, relevant churn cohort or inventory shortage already explains
  // lost volume, so "broad demand decline" is demoted to a downstream symptom.
  const churnRelevant =
    byKey.get("churn-cohort")?.detected === true &&
    (HYPOTHESIS_RELEVANCE["customer-churn"] ?? []).includes(measures.metricKey);
  const shortageRelevant =
    byKey.get("inventory-shortage")?.detected === true &&
    (HYPOTHESIS_RELEVANCE["inventory-shortage"] ?? []).includes(measures.metricKey);
  if (churnRelevant || shortageRelevant) {
    hypotheses = hypotheses.filter((h) => h.hypothesisId !== "demand-decline");
  }

  if (hypotheses.length === 0) {
    hypotheses.push({
      hypothesisId: "no-structural-cause",
      title: "No structural cause detected",
      description:
        "No deterministic fingerprint explains the signal; treat it as " +
        "unexplained variation until more evidence accumulates.",
      support: "low",
      supportingFingerprints: [],
      refutingFingerprints: [],
      informationClass: "inferred",
    });
  }

  const supportRank: Record<Severity, number> = { high: 3, medium: 2, low: 1 };
  const strengthByKey = new Map(
    fingerprints.map((f) => [f.fingerprintKey, f.strength]),
  );
  return [...hypotheses].sort((a, b) => {
    const rankDiff = supportRank[b.support] - supportRank[a.support];
    if (rankDiff !== 0) return rankDiff;
    const keyA = a.supportingFingerprints[0];
    const keyB = b.supportingFingerprints[0];
    const strengthA = keyA !== undefined ? (strengthByKey.get(keyA) ?? 0) : 0;
    const strengthB = keyB !== undefined ? (strengthByKey.get(keyB) ?? 0) : 0;
    return strengthB - strengthA;
  });
}

/* ------------------------------------------------------------------ */
/* Report assembly                                                     */
/* ------------------------------------------------------------------ */

/**
 * Assemble the final investigation report.
 *
 * The report keeps the observed evidence structurally separate from the
 * inferred hypotheses, and every hypothesis carries the standard causality
 * note so it is never presented as an observed fact.
 */
export function buildReport(
  measures: SourceMeasures,
  fingerprints: readonly Fingerprint[],
  hypotheses: readonly Hypothesis[],
  policy: InvestigationPolicy,
  freshness: { lastOrderTimestamp: number | null; dataThroughMonth: string | null },
): InvestigationReport {
  const detected = fingerprints.filter((f) => f.detected);
  const top = hypotheses[0];

  let summary: string;
  if (measures.signal === null) {
    summary =
      `Investigation of ${measures.period.label}: no matching signal; evidence ` +
      `was gathered but there is no signal to explain.`;
  } else if (top === undefined) {
    summary =
      `Investigation of ${measures.signal.metricLabel} (${measures.signal.direction}, ` +
      `${measures.signal.severity}) in ${measures.signal.period}: no evidence found.`;
  } else {
    const fingerprintLine =
      detected.length > 0
        ? ` Detected fingerprints: ${detected.map((f) => f.fingerprintKey).join(", ")}.`
        : "";
    summary =
      `Investigation of ${measures.signal.metricLabel} (${measures.signal.direction}, ` +
      `${measures.signal.severity}) in ${measures.signal.period}: top explanation is ` +
      `"${top.title}".${fingerprintLine}`;
  }

  return {
    period: measures.period,
    scope: measures.scope,
    freshness,
    signal: measures.signal,
    evidence: {
      decomposition: measures.decomposition,
      slices: measures.slices,
      series: measures.series,
      fingerprints: [...fingerprints],
    },
    hypotheses: [...hypotheses],
    policy,
    summary,
    causalityNote: CAUSALITY_NOTE,
  };
}