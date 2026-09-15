/**
 * SINERA MCP server.
 *
 * Exposes controlled, read-only capabilities to agents. This first tool,
 * get_business_state, returns a deterministic snapshot of the current
 * business state computed by the Convex backend (convex/analytics/state.ts).
 *
 * The server is a thin proxy: it never touches the database directly. It
 * calls the deployed Convex query through a typed FunctionReference, keeping
 * all business-critical calculations deterministic in the Convex runtime.
 */

import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { ConvexClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

const REGIONS = [
  "north-america",
  "europe",
  "asia-pacific",
  "latin-america",
  "middle-east-africa",
] as const;
const CHANNELS = [
  "direct",
  "retail",
  "wholesale",
  "partner",
  "online",
  "marketplace",
] as const;
const CATEGORIES = [
  "software-subscription",
  "hardware",
  "consumables",
  "services",
  "premium",
] as const;
const SEGMENTS = [
  "enterprise",
  "mid-market",
  "smb",
  "startup",
  "individual",
] as const;

type Region = (typeof REGIONS)[number];
type Channel = (typeof CHANNELS)[number];
type Category = (typeof CATEGORIES)[number];
type Segment = (typeof SEGMENTS)[number];

/** Arguments accepted by the get_business_state tool (all optional). */
type BusinessStateArgs = {
  periodStart?: number;
  periodEnd?: number;
  region?: Region;
  channel?: Channel;
  category?: Category;
  segment?: Segment;
};

const metricValueSchema = z.object({
  value: z.number(),
  unit: z.enum(["currency", "count", "units", "ratio", "percentage", "rate"]),
  informationClass: z.enum([
    "observed",
    "inferred",
    "assumed",
    "simulated",
    "recommended",
  ]),
  period: z.string(),
  source: z.string().optional(),
});

const businessStateOutputSchema = z.object({
  period: z.object({
    label: z.string(),
    periodStart: z.number().nullable(),
    periodEnd: z.number().nullable(),
  }),
  scope: z.object({
    region: z.string().nullable(),
    channel: z.string().nullable(),
    category: z.string().nullable(),
    segment: z.string().nullable(),
  }),
  freshness: z.object({
    lastOrderTimestamp: z.number().nullable(),
    dataThroughMonth: z.string().nullable(),
  }),
  metrics: z.object({
    revenue: metricValueSchema,
    orders: metricValueSchema,
    unitsSold: metricValueSchema,
    averageOrderValue: metricValueSchema,
    grossMargin: metricValueSchema,
    grossMarginPercent: metricValueSchema,
    customerCount: metricValueSchema,
    churnRate: metricValueSchema,
    inventoryAvailability: metricValueSchema,
    stockoutRate: metricValueSchema,
  }),
});

type BusinessStateOutput = z.infer<typeof businessStateOutputSchema>;

/** Arguments accepted by the detect_business_signals tool. */
type SignalAnalysisArgs = BusinessStateArgs & { lookbackPeriods?: number };

const signalSchema = z.object({
  id: z.string(),
  metricKey: z.string(),
  metricLabel: z.string(),
  unit: z.string(),
  period: z.string(),
  previousPeriod: z.string().nullable(),
  baseValue: z.number(),
  currentValue: z.number(),
  absoluteChange: z.number(),
  percentChange: z.number().nullable(),
  direction: z.enum(["up", "down", "flat"]),
  severity: z.enum(["low", "medium", "high"]),
  informationClass: z.literal("inferred"),
  basis: z.enum(["period-over-period", "vs-window-baseline"]),
  source: z.string(),
  underlyingInformationClass: z.string(),
});

const signalsOutputSchema = z.object({
  period: z.object({
    label: z.string(),
    periodStart: z.number().nullable(),
    periodEnd: z.number().nullable(),
  }),
  scope: z.object({
    region: z.string().nullable(),
    channel: z.string().nullable(),
    category: z.string().nullable(),
    segment: z.string().nullable(),
  }),
  freshness: z.object({
    lastOrderTimestamp: z.number().nullable(),
    dataThroughMonth: z.string().nullable(),
  }),
  series: z.array(
    z.object({ period: z.string(), metrics: businessStateOutputSchema.shape.metrics }),
  ),
  signals: z.array(signalSchema),
  policy: z.object({
    lookbackPeriods: z.number(),
    mediumPercentChange: z.number(),
    highPercentChange: z.number(),
    mediumPointsChange: z.number(),
    highPointsChange: z.number(),
    minAbsoluteChange: z.number(),
    informationClass: z.literal("assumed"),
  }),
  summary: z.string(),
});

type SignalAnalysisOutput = z.infer<typeof signalsOutputSchema>;

/**
 * Typed reference to the deployed read-only Convex query. The reference is a
 * plain function name string, so the MCP server is decoupled from the local
 * generated code and works against any deployed backend.
 */
const getBusinessStateRef = makeFunctionReference<
  "query",
  BusinessStateArgs,
  BusinessStateOutput
>("analytics/state:getBusinessState");

/**
 * Typed reference to the deployed read-only signal-detection query. Same
 * decoupling as getBusinessStateRef: a plain function name string.
 */
const getSignalsRef = makeFunctionReference<
  "query",
  SignalAnalysisArgs,
  SignalAnalysisOutput
>("analytics/signals:getSignals");

const convexUrl = process.env.CONVEX_URL ?? process.env.NEXT_PUBLIC_CONVEX_URL;

function round2(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

function formatSummary(state: BusinessStateOutput): string {
  const m = state.metrics;
  return [
    `SINERA business state — period ${state.period.label}`,
    `Revenue: ${round2(m.revenue.value)} (${m.revenue.informationClass})`,
    `Orders: ${m.orders.value}`,
    `Units sold: ${m.unitsSold.value}`,
    `Average order value: ${round2(m.averageOrderValue.value)}`,
    `Gross margin: ${round2(m.grossMargin.value)} (${round2(m.grossMarginPercent.value)}%)`,
    `Customers: ${m.customerCount.value} | churn rate: ${round2(m.churnRate.value)}%`,
    `Inventory availability: ${round2(m.inventoryAvailability.value)}%`,
    `Stockout rate: ${round2(m.stockoutRate.value)}%`,
    state.freshness.dataThroughMonth
      ? `Data through: ${state.freshness.dataThroughMonth}`
      : "Data: none",
  ].join("\n");
}

serveStdio(() => {
  const server = new McpServer(
    { name: "sinera", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );

  server.registerTool(
    "get_business_state",
    {
      title: "Get SINERA Business State",
      description:
        "Returns the current SINERA business state: the canonical core business metrics " +
        "(revenue, orders, units sold, average order value, gross margin and margin %, " +
        "customer count, churn rate, inventory availability, stockout rate) for the latest " +
        "period of data, optionally filtered by period and business dimensions. Read-only; " +
        "every value carries an information class (observed/inferred) and a source.",
      inputSchema: z.object({
        periodStart: z
          .number()
          .int()
          .optional()
          .describe(
            "Inclusive start of the reporting period in epoch milliseconds. Defaults to the latest month of data.",
          ),
        periodEnd: z
          .number()
          .int()
          .optional()
          .describe("Exclusive end of the reporting period in epoch milliseconds."),
        region: z.enum(REGIONS).optional().describe("Filter by geographic region."),
        channel: z.enum(CHANNELS).optional().describe("Filter by sales channel."),
        category: z
          .enum(CATEGORIES)
          .optional()
          .describe("Filter by product category (order-level participation)."),
        segment: z.enum(SEGMENTS).optional().describe("Filter by customer segment."),
      }),
      outputSchema: businessStateOutputSchema,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [
            {
              type: "text",
              text: "SINERA MCP: CONVEX_URL is not configured.",
            },
          ],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const queryArgs: BusinessStateArgs = {};
        if (input.periodStart !== undefined) queryArgs.periodStart = input.periodStart;
        if (input.periodEnd !== undefined) queryArgs.periodEnd = input.periodEnd;
        if (input.region !== undefined) queryArgs.region = input.region;
        if (input.channel !== undefined) queryArgs.channel = input.channel;
        if (input.category !== undefined) queryArgs.category = input.category;
        if (input.segment !== undefined) queryArgs.segment = input.segment;

        const state = await client.query(getBusinessStateRef, queryArgs);
        return {
          content: [{ type: "text", text: formatSummary(state) }],
          structuredContent: state,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to fetch business state: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  server.registerTool(
    "detect_business_signals",
    {
      title: "Detect SINERA Business Signals",
      description:
        "Identifies what is changing in the observed SINERA business state. Assembles a " +
        "series of business-state snapshots (the latest period plus lookback prior periods, " +
        "via get_business_state) and deterministically emits period-over-period and " +
        "window-baseline change signals for each core metric. Changes are labeled inferred; " +
        "the thresholds applied are labeled assumed. Read-only.",
      inputSchema: z.object({
        periodStart: z
          .number()
          .int()
          .optional()
          .describe(
            "Inclusive start of the base (latest) reporting period in epoch milliseconds. Defaults to the latest month of data.",
          ),
        periodEnd: z
          .number()
          .int()
          .optional()
          .describe("Exclusive end of the base (latest) reporting period in epoch milliseconds."),
        region: z.enum(REGIONS).optional().describe("Filter by geographic region."),
        channel: z.enum(CHANNELS).optional().describe("Filter by sales channel."),
        category: z.enum(CATEGORIES).optional().describe("Filter by product category."),
        segment: z.enum(SEGMENTS).optional().describe("Filter by customer segment."),
        lookbackPeriods: z
          .number()
          .int()
          .min(1)
          .max(12)
          .optional()
          .describe("Number of prior periods to compare against. Defaults to 6."),
      }),
      outputSchema: signalsOutputSchema,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      if (convexUrl === undefined) {
        return {
          content: [
            {
              type: "text",
              text: "SINERA MCP: CONVEX_URL is not configured.",
            },
          ],
          isError: true,
        };
      }
      const client = new ConvexClient(convexUrl);
      try {
        const queryArgs: SignalAnalysisArgs = {};
        if (input.periodStart !== undefined) queryArgs.periodStart = input.periodStart;
        if (input.periodEnd !== undefined) queryArgs.periodEnd = input.periodEnd;
        if (input.region !== undefined) queryArgs.region = input.region;
        if (input.channel !== undefined) queryArgs.channel = input.channel;
        if (input.category !== undefined) queryArgs.category = input.category;
        if (input.segment !== undefined) queryArgs.segment = input.segment;
        if (input.lookbackPeriods !== undefined) queryArgs.lookbackPeriods = input.lookbackPeriods;

        const analysis = await client.query(getSignalsRef, queryArgs);
        return {
          content: [{ type: "text", text: analysis.summary }],
          structuredContent: analysis,
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `SINERA MCP: failed to detect signals: ${
                error instanceof Error ? error.message : String(error)
              }`,
            },
          ],
          isError: true,
        };
      } finally {
        await client.close();
      }
    },
  );

  return server;
});