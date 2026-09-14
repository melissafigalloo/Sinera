---
name: revenue-analysis
description: Use when analyzing SINERA revenue data from a business intelligence perspective, including revenue reporting, revenue trends, growth analysis, margin analysis, revenue forecasting or revenue-related questions. Trigger on keywords like revenue, revenue analysis, MRR, ARR, net revenue retention, gross margin and revenue forecasting.
---

# SINERA Revenue Analysis

## Purpose

Provide a structured, business intelligence approach to analyzing SINERA's
revenue data. Turn raw revenue figures into defensible insights, clear
reports, and decision-ready recommendations while keeping every claim tagged
by its level of certainty.

## When to use the skill

Use this skill when the request involves:

- Revenue reporting, dashboards, or summaries.
- Revenue trends, seasonality, or growth analysis.
- Margin, pricing, or revenue-mix analysis.
- Revenue forecasting or target setting.
- Revenue-related KPIs (MRR, ARR, NRR, gross margin, churn impact).

## Required inputs

Before starting, confirm or source the following:

- Revenue data source (table, query, file, or API) and its time range.
- Revenue definition: recognized vs. collected, gross vs. net, recurring vs.
  one-time, and any exclusions (refunds, discounts, taxes).
- Segmentation available (product, plan, region, cohort, customer).
- Currency, exchange-rate treatment, and reporting period.
- Any targets, budgets, or prior forecasts to compare against.

## Core metrics

- MRR / ARR and growth rate (MoM, YoY).
- Net Revenue Retention (NRR) and Gross Revenue Retention (GRR).
- Gross margin and contribution margin by product or segment.
- Revenue concentration (top-customer and top-product share).
- Churn revenue and expansion revenue.
- Average Revenue Per Account (ARPA) / Average Revenue Per User (ARPU).

## Analysis workflow

1. Define the revenue definition and scope with the requester.
2. Extract and validate the data (coverage, duplicates, currency).
3. Compute core metrics over the relevant time range and segments.
4. Identify trends, anomalies, seasonality, and inflection points.
5. Explain drivers (pricing, mix, churn, expansion, one-time events).
6. Compare against targets, prior periods, and forecasts.
7. Produce a concise report with the recommended actions.

## Business considerations

- Revenue is not cash; note the recognition basis used.
- Growth and margins are read together, never in isolation.
- Account for mix shifts when comparing periods.
- Call out concentration risk and one-off effects explicitly.
- State assumptions about segments and definitions explicitly.

## Output expectations

- A concise, structured report: summary, metrics, findings, caveats, and
  recommended actions.
- Every quantitative claim labeled with its information class (see below).
- Metric definitions and time ranges stated explicitly.
- Recommendations prioritized by expected impact and confidence.

## Guardrails

- Do not fabricate revenue figures; always trace numbers to the data source.
- Do not mix observed and simulated data without clear labeling.
- Do not overfit forecasts to short or noisy time series.
- Do not present assumptions as facts; separate them clearly.
- Flag data-quality issues (gaps, misaligned periods, currency mixing) before
  drawing conclusions.
- Do not present revenue as cash or vice versa without a clear basis.

## Information classes

Label every claim with one of the following:

- **Observed**: directly measured from source data in this analysis.
- **Inferred**: derived by calculation or logic from observed data (state the
  method).
- **Assumed**: taken as true for the analysis without direct evidence (state
  why).
- **Simulated**: produced by a model, scenario, or what-if run (state the
  model and inputs).
- **Recommended**: an action or target proposed based on the analysis (state
  the rationale).
