---
name: risk-analysis
description: Use when identifying, assessing or managing SINERA business risks, including risk assessment, likelihood and impact analysis, stress testing, risk mitigation, scenario risk or uncertainty analysis. Trigger on keywords like risk, risk analysis, risk assessment, likelihood, impact, stress test, exposure and uncertainty.
---

# SINERA Risk Analysis

## Purpose

Provide a structured approach to identifying, assessing, and managing risks
across SINERA's business. Turn uncertainty into a prioritized view of
likelihood, impact, and exposure, with explicit assumptions, constraints,
uncertainty, sensitivity, and validity, while labeling every claim by its
level of certainty.

## When to use the skill

Use this skill when the request involves:

- Identifying or cataloguing business risks.
- Assessing likelihood and impact of risks.
- Stress testing scenarios or model outcomes.
- Prioritizing mitigation and contingency actions.
- Evaluating uncertainty around forecasts or decisions.

## Required inputs

Before starting, confirm or source the following:

- The decision, plan, or forecast under evaluation.
- Source data (revenue, cost, customers, inventory, market) and time range.
- Risk categories to cover (market, revenue, operational, financial).
- Exposure measures relevant to the decision.
- Constraints and thresholds that define acceptable risk.
- Any existing risk register or prior assessments.

## Risk analysis workflow

1. Define scope, time horizon, and risk appetite with the requester.
2. Identify risks from data, drivers, and assumptions.
3. Assess likelihood and impact for each risk.
4. Quantify exposure and rank risks by expected impact.
5. Run stress tests on dominant risks and key sensitivities.
6. Define mitigations and contingency triggers.
7. Document assumptions, uncertainty, and validity limits.
8. Produce a prioritized risk report.

## Core elements

- **Assumptions**: every judgment on likelihood, impact, and exposure stated
  with its basis.
- **Constraints**: limits and thresholds that bound acceptable risk.
- **Uncertainty**: confidence in each estimate; distinguish known from
  unknown.
- **Sensitivity**: which risks and drivers move outcomes most.
- **Scenario validity**: conditions under which risk levels hold, and early
  signs that would change them.

## Business considerations

- Risk analysis informs decisions; it does not remove uncertainty.
- Likelihood and impact are estimates, not measurements.
- Correlated risks concentrate exposure; assess jointly.
- Mitigation costs must be weighed against expected loss.
- Risk appetite differs by decision; apply it explicitly.

## Output expectations

- A concise, structured report: risk register, likelihood/impact ranking,
  exposure, stress-test findings, mitigations, caveats, and next steps.
- Every quantitative claim labeled with its information class (see below).
- Likelihood, impact, and risk-appetite basis stated explicitly.
- Mitigations prioritized by expected benefit and confidence.

## Guardrails

- Do not present probability estimates as facts without a basis.
- Do not ignore correlated or compounding risks.
- Do not omit tail or low-probability, high-impact risks.
- Do not treat mitigation as eliminating the risk; state residual risk.
- Flag when data is insufficient to support likelihood estimates.
- Do not let the risk appetite be assumed silently; state it.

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