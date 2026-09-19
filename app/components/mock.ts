/**
 * Static presentation data for the SINERA dashboard shell.
 *
 * This is mock data only — no business logic is wired to Convex or the
 * domain layer. All text is English.
 */

export type Trend = "up" | "down" | "flat";

export interface Kpi {
  key: string;
  label: string;
  value: string;
  delta: string;
  trend: Trend;
  meta: string;
  variant: "accent" | "purple" | "success" | "danger";
}

export const KPIS: Kpi[] = [
  {
    key: "revenue",
    label: "Revenue",
    value: "$1.24M",
    delta: "+8.2% vs prior month",
    trend: "up",
    meta: "Fulfilled orders, current period",
    variant: "accent",
  },
  {
    key: "orders",
    label: "Orders",
    value: "4,812",
    delta: "+5.4% vs prior month",
    trend: "up",
    meta: "Fulfilled orders, current period",
    variant: "purple",
  },
  {
    key: "gross-margin",
    label: "Gross Margin",
    value: "41.7%",
    delta: "−1.1 pp vs prior month",
    trend: "down",
    meta: "Gross margin over recognized revenue",
    variant: "success",
  },
  {
    key: "churn",
    label: "Customer Churn",
    value: "3.8%",
    delta: "+0.6 pp vs prior month",
    trend: "down",
    meta: "Churned customers over active base",
    variant: "danger",
  },
];

export interface TrendPoint {
  label: string;
  revenue: number;
}

export const REVENUE_TREND: TrendPoint[] = [
  { label: "Jan", revenue: 123 },
  { label: "Feb", revenue: 110 },
  { label: "Mar", revenue: 86 },
  { label: "Apr", revenue: 127 },
  { label: "May", revenue: 115 },
  { label: "Jun", revenue: 158 },
  { label: "Jul", revenue: 129 },
  { label: "Aug", revenue: 119 },
  { label: "Sep", revenue: 56 },
  { label: "Oct", revenue: 47 },
];

export interface RegionPerformance {
  region: string;
  revenue: number;
  change: number;
}

export const REGIONAL_PERFORMANCE: RegionPerformance[] = [
  { region: "north-america", revenue: 512, change: 6.4 },
  { region: "europe", revenue: 398, change: 3.1 },
  { region: "asia-pacific", revenue: 274, change: -2.8 },
  { region: "latin-america", revenue: 41, change: 1.2 },
  { region: "middle-east-africa", revenue: 18, change: -0.4 },
];

export interface KeySignal {
  metric: string;
  description: string;
  meta: string;
  severity: "high" | "medium" | "low";
  primary?: boolean;
}

export const KEY_SIGNALS: KeySignal[] = [
  {
    metric: "Revenue",
    description: "Revenue momentum slowed sharply in October.",
    meta: "Severity: high · period-over-period · −24%",
    severity: "high",
    primary: true,
  },
  {
    metric: "Stockout Rate",
    description: "Cancellations remain elevated for shortage SKUs.",
    meta: "Severity: medium · vs-window-baseline",
    severity: "medium",
  },
  {
    metric: "Churn Rate",
    description: "Inactivity cohort detected ahead of the recent decline.",
    meta: "Severity: medium · cohort analysis",
    severity: "medium",
  },
];

export interface ScenarioPreview {
  name: string;
  description: string;
  risk: number;
  status: string;
  recommended?: boolean;
}

export const SCENARIOS: ScenarioPreview[] = [
  {
    name: "Aggressive Expansion",
    description: "8% monthly demand growth with acquisition-led recovery.",
    risk: 3,
    status: "Simulated",
    recommended: true,
  },
  {
    name: "Cost Containment",
    description: "Margin-focused: price +5%, cost −3%, flat volume.",
    risk: 2,
    status: "Simulated",
  },
  {
    name: "Global Pullback",
    description: "Defensive posture: demand −10%, churn floor enforced.",
    risk: 1,
    status: "Draft",
  },
  {
    name: "Status Quo",
    description: "Base case projection with no driver changes.",
    risk: 1,
    status: "Base case",
  },
];

export interface BusinessQuestion {
  question: string;
  source: string;
}

export const BUSINESS_QUESTIONS: BusinessQuestion[] = [
  {
    question: "What drove the October revenue decline and how durable is it?",
    source: "Investigation",
  },
  {
    question: "Which region should absorb the next demand growth program?",
    source: "Scenario Lab",
  },
  {
    question: "Is the August shortage fully resolved or still constraining supply?",
    source: "Outcomes & Learning",
  },
];

export interface QuickAction {
  title: string;
  hint: string;
}

export const QUICK_ACTIONS: QuickAction[] = [
  { title: "New Scenario", hint: "Open the Scenario Lab" },
  { title: "Investigate Signal", hint: "Explain a detected change" },
  { title: "Record Decision", hint: "Commit to a scenario" },
  { title: "Compare Scenarios", hint: "Baseline vs alternatives" },
];

export const ASSISTANT_SUGGESTIONS: string[] = [
  "Summarize the current business pulse",
  "Explain the October revenue signal",
  "Draft a recovery scenario",
  "Compare two growth strategies",
];