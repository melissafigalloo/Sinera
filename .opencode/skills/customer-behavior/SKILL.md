---
name: customer-behavior
description: Use when analyzing SINERA customer behavior, including segmentation, cohort analysis, churn, retention, acquisition, engagement, purchase patterns or customer lifetime value. Trigger on keywords like customer behavior, churn, retention, cohort, segmentation, customer lifetime value, acquisition and engagement.
---

# SINERA Customer Behavior

## Purpose

Provide a structured, business intelligence approach to understanding SINERA
customers. Identify how segments behave, why they churn or expand, and which
behaviors drive value, while labeling every claim by its level of certainty.

## When to use the skill

Use this skill when the request involves:

- Customer segmentation and segment profiling.
- Cohort, churn, and retention analysis.
- Acquisition and activation funnel analysis.
- Engagement and usage-pattern analysis.
- Customer Lifetime Value (LTV) and expansion analysis.

## Required inputs

Before starting, confirm or source the following:

- Customer, account, and event/transaction data with time range.
- Segment definitions and their business rationale.
- Churn and retention definitions (account, revenue, or usage basis).
- Acquisition source and funnel stage data.
- Revenue and margin data linked to customer segments.
- Any prior analysis to build on or reconcile with.

## Core metrics

- Customer and revenue churn rates; Net Revenue Retention (NRR).
- Retention curves and cohort survival.
- LTV, Customer Acquisition Cost (CAC), and payback period.
- Segment size, growth, and value share.
- Activation, engagement, and adoption rates by segment.
- Expansion revenue and upsell/cross-sell behavior.

## Analysis workflow

1. Define segments and churn/retention basis with the requester.
2. Validate customer, event, and revenue data.
3. Build cohorts and compute retention, churn, and LTV metrics.
4. Profile segments and identify behavior-value relationships.
5. Explain drivers of churn, expansion, and engagement.
6. Compare against targets and prior periods.
7. Produce a concise report with recommended actions.

## Business considerations

- Churn definitions must be consistent or comparisons mislead.
- Correlation of behavior and value is not causation; note this.
- Segments must be stable and meaningful across analyses.
- Acquisition mix shifts change cohort quality over time.
- LTV depends on margin and retention assumptions; state them.

## Output expectations

- A concise, structured report: segment overview, retention/churn findings,
  drivers, caveats, and recommended actions.
- Every quantitative claim labeled with its information class (see below).
- Segment and churn definitions stated explicitly.
- Recommendations prioritized by expected impact and confidence.

## Guardrails

- Do not fabricate customer or event figures; trace to the data source.
- Do not mix churn definitions (customer vs. revenue) without labeling.
- Do not overstate causality from observed correlations.
- Do not present forward-looking LTV as observed value.
- Flag survivorship and cohort-composition issues before concluding.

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