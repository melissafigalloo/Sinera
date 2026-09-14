---
name: margin-analysis
description: Use when analyzing SINERA profitability and margins, including gross margin, contribution margin, cost analysis, cost structure, profitability drivers, segment profitability or margin improvement. Trigger on keywords like margin, margins, gross margin, contribution margin, cost analysis, profitability and cost structure.
---

# SINERA Margin Analysis

## Purpose

Provide a structured, business intelligence approach to SINERA's
profitability. Break down revenue into cost components, quantify margins by
segment and product, and identify where margin is created or eroded, while
labeling every claim by its level of certainty.

## When to use the skill

Use this skill when the request involves:

- Gross, contribution, or operating margin analysis.
- Cost structure and cost-driver analysis.
- Segment, product, or channel profitability.
- Margin variance and margin improvement opportunities.
- Pricing and cost trade-offs.

## Required inputs

Before starting, confirm or source the following:

- Revenue data by product, segment, and channel.
- Cost data (COGS, variable, fixed, allocated) and their definitions.
- Cost-allocation methodology and any shared-cost treatment.
- Time range, currency, and reporting period.
- Segment definitions consistent with other SINERA analyses.

## Core metrics

- Gross margin and gross margin percentage.
- Contribution margin (variable cost basis).
- Segment or product margin and margin mix.
- Cost ratios (COGS/revenue, CAC, fixed/variable split).
- Margin variance by period and by driver.
- Breakeven and margin sensitivity to volume and price.

## Analysis workflow

1. Define margin scope and cost basis with the requester.
2. Validate revenue and cost data (coverage, allocations, currency).
3. Compute margins at total, product, and segment levels.
4. Attribute margin changes to price, volume, mix, or cost drivers.
5. Identify margin improvement opportunities and their impact.
6. Compare against targets and prior periods.
7. Produce a concise report with recommended actions.

## Business considerations

- Margin definitions must be consistent across analyses and periods.
- Allocated costs can distort segment margins; state the methodology.
- Growth and margin are read together, never in isolation.
- Mix shifts can change margins without any unit-level change.
- Fixed-cost leverage scales margins; note the volume dependence.

## Output expectations

- A concise, structured report: margin summary, driver breakdown, caveats, and
  recommended actions.
- Every quantitative claim labeled with its information class (see below).
- Cost basis and allocation methodology stated explicitly.
- Recommendations prioritized by expected impact and confidence.

## Guardrails

- Do not fabricate cost or revenue figures; trace to the data source.
- Do not mix cost bases (variable vs. fully allocated) without labeling.
- Do not attribute margin changes to drivers without supporting evidence.
- Do not present simulated scenarios as current actuals.
- Flag allocation and data-quality issues before drawing conclusions.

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