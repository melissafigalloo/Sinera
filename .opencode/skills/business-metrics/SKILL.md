---
name: business-metrics
description: Use when defining, interpreting or reconciling SINERA business metrics, including KPI definitions, metric calculation, metric consistency, metric interpretation or metric governance. Trigger on keywords like metric, metrics, KPI, metric definition, metric calculation, metric consistency and metric governance.
---

# SINERA Business Metrics

## Purpose

Define and govern the canonical interpretation of SINERA's business metrics.
Ensure every metric has a single authoritative definition, calculation, and
interpretation, so analyses across the platform remain consistent and
comparable, while labeling every claim by its level of certainty.

## When to use the skill

Use this skill when the request involves:

- Defining or documenting a business metric or KPI.
- Interpreting what a metric means or implies.
- Reconciling conflicting or inconsistent metric definitions.
- Building metrics for dashboards or analyses.
- Auditing metric usage across SINERA.

## Required inputs

Before starting, confirm or source the following:

- The metric name and the question it answers.
- Its formula and the data it draws on.
- Current usages and any conflicting definitions.
- Filters, exclusions, and segmentation rules applied.
- Units, currency, and period conventions.
- The audience and decision the metric informs.

## Metric definition requirements

Each canonical metric definition must include:

- **Name**: stable, unambiguous, unique identifier.
- **Definition**: the business question it answers, in plain language.
- **Formula**: exact calculation with fields and aggregation steps.
- **Basis**: observed data, recognition rules, and exclusions.
- **Filters**: segments, cohorts, and scope applied.
- **Interpretation**: what higher or lower values mean, and limits.
- **Dependencies**: other metrics it derives from or feeds.

## Analysis workflow

1. Identify the metric and its intended business question.
2. Inventory current definitions and usages across SINERA.
3. Reconcile conflicts and select the canonical definition.
4. Document the canonical formula, basis, and interpretation.
5. Verify the definition against source data.
6. Flag divergent usages that need updating.
7. Produce the metric definition or reconciliation report.

## Business considerations

- Metric consistency is a prerequisite for comparability across analyses.
- Definitions should reflect business meaning, not data convenience.
- Changing a canonical definition changes every dependent comparison.
- Interpretation guidance prevents misreading by different audiences.
- Reconcile metrics used together to avoid false conclusions.

## Output expectations

- A concise, structured report: canonical definition(s), reconciliation
  findings, divergent usages, caveats, and recommended actions.
- Every quantitative claim labeled with its information class (see below).
- Formulas, filters, and interpretation guidance stated explicitly.
- Recommendations prioritized by impact and confidence.

## Guardrails

- Do not introduce variant definitions without flagging them as non-canonical.
- Do not silently change a canonical metric that others depend on.
- Do not interpret a metric outside its stated basis and scope.
- Do not equate metrics that differ in formula, basis, or timing.
- Flag definition conflicts before comparing values across sources.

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