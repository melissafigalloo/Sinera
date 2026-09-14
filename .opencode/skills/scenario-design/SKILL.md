---
name: scenario-design
description: Use when designing SINERA business scenarios, what-if analyses, projections, simulations or strategic planning exercises. Trigger on keywords like scenario, scenarios, what-if, simulation, projection, planning exercise, sensitivities and strategic planning.
---

# SINERA Scenario Design

## Purpose

Provide a structured approach to designing credible business scenarios for
SINERA. Turn strategic questions into well-specified what-if analyses with
explicit assumptions, constraints, uncertainty, and sensitivity, so results
are interpretable and decision-ready, while labeling every claim by its level
of certainty.

## When to use the skill

Use this skill when the request involves:

- Designing what-if scenarios or simulations.
- Strategic planning or projection exercises.
- Exploring alternative futures or outcomes.
- Sensitivity analysis around key drivers.
- Stress tests or scenario-based decision support.

## Required inputs

Before starting, confirm or source the following:

- The strategic question and decision the scenario will inform.
- Base data (revenue, cost, customers, inventory) and its time range.
- Key drivers and the ranges over which they vary.
- Constraints (capacity, capital, policy, time horizon).
- Metrics to evaluate outcomes (profit, growth, risk).
- Any prior forecasts or scenarios to build on.

## Scenario design workflow

1. Clarify the decision, time horizon, and evaluation metrics.
2. Define the base case and its explicit assumptions.
3. Select drivers and specify ranges, including extreme cases.
4. State constraints that bound the scenarios.
5. Run the base and alternative scenarios against the model.
6. Test sensitivity: which drivers move outcomes most.
7. Document assumptions, uncertainty, and validity limits.
8. Produce a comparison report with recommendations.

## Core elements

- **Assumptions**: every driver and parameter stated with its basis.
- **Constraints**: limits that bound scenarios (capacity, cash, policy,
  time).
- **Uncertainty**: range and confidence for each driver; distinguish known
  from uncertain.
- **Sensitivity**: outcome response to each driver; identify dominant ones.
- **Scenario validity**: conditions under which each scenario holds, and
  signs that would invalidate it.

## Business considerations

- Scenarios are tools for decision support, not predictions.
- The base case is itself an assumption; state it as such.
- Extreme scenarios bound outcomes but should remain plausible.
- Sensitivity ranking tells you what to monitor, not what will happen.
- Scenario validity degrades as reality diverges from assumptions.

## Output expectations

- A concise, structured report: question, base case, scenarios, sensitivity,
  validity limits, caveats, and recommendations.
- Every quantitative claim labeled with its information class (see below).
- Assumptions, constraints, and uncertainty stated explicitly.
- Recommendations prioritized by expected impact and confidence.

## Guardrails

- Do not present scenarios as forecasts or predictions.
- Do not omit the base case or the key assumptions behind it.
- Do not design scenarios outside the stated constraints.
- Do not ignore dominant sensitivities when interpreting results.
- Do not let scenario count exceed what the decision requires.
- Flag scenarios that would be invalidated by known or likely conditions.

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