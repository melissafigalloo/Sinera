# SINERA — AI Business Scenario Intelligence

**Anticipate more. Decide better. Build what's next.**

SINERA helps business leaders and AI agents answer four questions:

1. **What is happening?** It computes 10 canonical KPIs from transactional data.
2. **Why?** It detects signals and investigates them with ranked hypotheses.
3. **What if we act?** It simulates scenarios with feasibility, sensitivity and risk.
4. **Did our decision work?** It records decisions in an append-only audit trail and later measures the real outcome against the prediction.

AI agents use SINERA through an **MCP server with 13 tools**. Every number carries an `informationClass` (observed, inferred, assumed, simulated or recommended), so an agent never presents a guess as a fact.

![SINERA dashboard](docs/images/dashboard.png)

> The dashboard is a visual shell. Today it shows mock data from `app/components/mock.ts`. The only live call is the `health.check` status chip. The real consumers of the API today are AI agents through MCP.

---

## How it works: a real run

The chart below comes from running SINERA's backend functions on its deterministic seed dataset. The seed models a fictitious company, Northstar Commerce, from January to October 2026, with three hidden events. The system has to detect those events from the data alone.

![Real run: detect, investigate, simulate](docs/images/real-run.png)

| Step | Function | Result on the seed data |
|---|---|---|
| Observe | `getBusinessState` | October 2026: revenue $46.9K, 28 orders, 150 customers, stockout rate 12.5% |
| Detect | `getSignals` | 25 signals across 4 periods. Top: revenue down 61% in October (high severity) |
| Investigate | `investigateSignal` | Orders signal: top hypothesis is *"Broad demand softened"*. Order volume fell to 68% of the prior period and baskets shrank from 1.78 to 1.43 items per order |
| Simulate | `simulateScenario` | "Restock + retention" over 3 months: $150.7K simulated revenue, feasible, risk score 30/100 |
| Decide | `recordDecision` | Stored as an immutable record with scenario fingerprint `scn-a1226fa3` |
| Measure | `measureOutcome` | `pending`: real data does not cover the outcome window yet, so nothing is fabricated |

Hidden events in the seed (see `convex/seedGroundTruth.md`): a July price increase, an August supply shortage and a September churn cohort.

---

## Architecture (C4 model)

### Level 1 · System context
Who uses SINERA and what it connects to.

![C1 context](docs/images/c1-context.png)

### Level 2 · Containers
The deployable building blocks: web app, MCP server, Convex backend, pure domain layer and database.

![C2 containers](docs/images/c2-containers.png)

### Level 3 · Components
Inside the Convex backend (19 queries and mutations):

![C3 backend](docs/images/c3-backend.png)

Inside the pure domain layer, where all business math lives:

![C3 domain](docs/images/c3-domain.png)

Data model (10 tables, 3 of them append-only):

![C3 database](docs/images/c3-database.png)

### Key flows

**An AI agent calling SINERA through MCP**

![MCP sequence](docs/images/seq-mcp.png)

**Recording a decision (immutable audit trail)**

![Decision sequence](docs/images/seq-decision.png)

More flows: [simulate a scenario](docs/images/seq-simulate.png) · [measure an outcome](docs/images/seq-outcome.png) · [investigate a signal](docs/images/seq-investigate.png) · interactive version: [`architecture.html`](architecture.html).

---

## Design principles

- **Pure domain layer.** All calculations live in `src/domain/` as deterministic TypeScript. Convex functions only validate, load data and delegate.
- **Never trust the caller.** Baselines and expected metrics are always computed on the server.
- **Append-only history.** Decisions, outcomes and learning can't be updated or deleted. Amendments are new records.
- **Never fabricate.** If real data doesn't cover the outcome window, the answer is `pending`.
- **Unmapped inputs are surfaced.** Scenario parameters that don't map to a driver come back in `unresolved` instead of being ignored.

## MCP tools for AI agents

`get_business_state` · `detect_business_signals` · `investigate_business_signal` · `simulate_scenario` · `compare_scenarios` · `record_decision` · `list_decisions` · `get_decision` · `measure_outcome` · `record_outcome` · `get_outcome` · `list_outcomes` · `calibration_summary`

## Spec-first documentation for agents

`.agents/skills/project-specification/` documents the project with the C4 model so that people and AI agents can understand it without reading all the code:

- `SKILL.md`: the entry point and rules for agents
- `context/`: big picture, glossary (DDD), requirements in EARS format, architecture decision records (ADRs), security model and quality checks
- `containers/`: one file per container with its components

## Tech stack

Next.js 16 · React 19 · TypeScript · Convex · Zod · MCP SDK 2.0 · Vitest + convex-test · pnpm

## Run it locally

```bash
pnpm install
npx convex dev        # creates a dev deployment and writes .env.local
pnpm dev              # web app on http://localhost:3000
pnpm test             # 46 tests in 5 suites
pnpm mcp              # MCP server over stdio for an AI agent
```

Seed the demo data once from the Convex dashboard or CLI by running the `seed` mutation.

> Never commit `.env.local`. It holds your Convex deployment settings. Use `.env.example` as the template.

## Status and roadmap

- ✅ Backend, domain layer and MCP server implemented and tested
- 🟡 Web app: visual shell with mock data
- ⬜ Wire the dashboard to live queries
- ⬜ Authentication (SSO + MFA) and role-based access before any real data
- ⬜ Audit log of every agent tool call
- ⬜ CI pipeline for tests
