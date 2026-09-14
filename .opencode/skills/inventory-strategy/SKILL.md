---
name: inventory-strategy
description: Use when analyzing SINERA inventory strategy, including stock levels, inventory turnover, stockouts, reorder points, safety stock, carrying costs, demand planning or inventory optimization. Trigger on keywords like inventory, stock, reorder, safety stock, stockout, inventory turnover and demand planning.
---

# SINERA Inventory Strategy

## Purpose

Provide a structured, business intelligence approach to SINERA inventory
decisions. Balance service levels, capital, and cost so stock decisions
support revenue and margins, while labeling every claim by its level of
certainty.

## When to use the skill

Use this skill when the request involves:

- Stock-level, reorder-point, or safety-stock decisions.
- Inventory turnover and days-of-supply analysis.
- Stockout or overstock risk and their business impact.
- Demand planning and forecast-driven inventory.
- Carrying-cost and cash-flow trade-offs of inventory levels.

## Required inputs

Before starting, confirm or source the following:

- Inventory data (SKU, quantity, location) and time range.
- Demand history and forecast inputs.
- Lead times, supply variability, and order cadence.
- Cost parameters: carrying cost, ordering cost, stockout cost.
- Target service level and business constraints (shelf life, storage).
- Pricing and margin data to value stockout and overstock impact.

## Core metrics

- Inventory turnover and days of inventory outstanding (DIO).
- Fill rate and stockout rate by SKU or category.
- Safety stock and reorder point levels.
- Carrying cost as a share of inventory value.
- Obsolete or slow-moving inventory share.
- Stockout and overstock revenue/margin impact.

## Analysis workflow

1. Define inventory scope and service-level target with the requester.
2. Validate inventory, demand, and lead-time data.
3. Compute turnover, fill, and risk metrics by SKU and category.
4. Estimate required safety stock and reorder points.
5. Model scenarios for service level vs. cost and capital.
6. Identify quick wins and structural improvements.
7. Produce a concise report with recommended actions.

## Business considerations

- Inventory decisions trade service level against cost and cash.
- Forecast error drives safety stock; quantify it rather than assuming.
- Slow-moving inventory ties up capital; weight it explicitly.
- Seasonality and lead-time variability change optimal levels over time.
- Inventory policy should align with revenue and margin priorities.

## Output expectations

- A concise, structured report: inventory position, risk, cost trade-offs,
  caveats, and recommended actions.
- Every quantitative claim labeled with its information class (see below).
- Service-level and cost assumptions stated explicitly.
- Recommendations prioritized by expected impact and confidence.

## Guardrails

- Do not fabricate demand, lead-time, or cost figures.
- Do not recommend stock levels without a stated service-level target.
- Do not present forecast-based levels as observed demand.
- Do not ignore lead-time and demand variability in safety stock.
- Flag data-quality issues (SKU gaps, inconsistent units) before concluding.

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