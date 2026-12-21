# PRD: ClaimQuest v1.0

## Business objectives and measurable outcomes
| Objective | Outcome metric | v1 target (demo dataset) |
|---|---|---|
| Give revenue-cycle teams denial visibility | Time from login to first denial insight | < 2 clicks (Dashboard is the landing page) |
| Shift work from reactive to preventive | Share of queue worked from risk-ranked list | Risk page lists every claim with band + factors |
| Make interventions investable | Every projection carries stated assumptions | Simulator exposes recovery rate and elasticity |
| Lower the skill bar for data access | Questions answered without SQL or BI training | Assistant answers from live data with table/chart |

## Scope (v1.0, shipped)
1. **Executive dashboard** — claims volume, denial rate, reimbursement, processing
   time, monthly trends, prior-period deltas.
2. **Claims explorer** — search (claim #, procedure, member), filters (status,
   payer, category, min risk), sort, pagination (25/page), claim detail with
   adjudication timeline and model explanation.
3. **Denial analytics** — top recorded reasons with recommended action,
   payer patterns, procedure categories, root-cause recoverable revenue.
4. **Risk predictions** — model metrics (both evaluation sets), band distribution,
   open high-risk exposure, highest-risk claims with explanations.
5. **What-if simulator** — per-category reduction sliders, projected denials
   avoided, revenue recovered, denial-rate and processing-time movement.
6. **AI assistant** — natural-language answers from live data; deterministic
   engine for supported payer follow-ups, optional LLM for other questions
   with automatic fallback.
7. **Product insights** — WAU, feature adoption, funnel, assistant growth,
   business-outcome KPIs (synthetic telemetry, labeled as such).

## Non-goals for v1
- Real payer integrations, real claims ingestion, real PHI.
- Multi-tenant auth, SSO, production RBAC (demo roles only).
- Production appeal letters, submission, and coverage or care decisions.
- Mobile-native app (responsive web covers tablet/phone).

## Functional requirements (acceptance criteria live in epics-stories.md)
- FR-1 Every KPI on the dashboard is computed from the database at request time.
- FR-2 Explorer filters compose (status + payer + category + risk + search).
- FR-2a The current explorer filter set exports as CSV (authenticated, capped
  at 10,000 rows with the cap disclosed in the UI and response headers).
- FR-2b Filter sets save as named worklists and re-apply from a dropdown that
  shows the live claim count per worklist; duplicate names are rejected (409).
- FR-3 Every denied claim shows its recorded reason (a payer-supplied label, not a proven root cause) and a recommended action.
- FR-3a Analysts can preview a deterministic, synthetic-only appeal draft for
  CQD01/CQD02 documentation denials. Nothing is stored or sent; unsupported
  claims never get a draft.
- FR-3a Explorer, worklists, and CSV use the same inclusive service-date bounds.
  Reversed bounds are rejected rather than returning misleading empty results.
- FR-4 Every claim carries a model risk score, band and up to 3 factors.
- FR-4a The open queue shows only scored pending claims and pages them in risk
  order. Payer and tuner-cutoff filters are optional and do not alter the model.
- FR-4b The open queue can hand its exact filters to Explorer. Analysts can
  save them as a worklist or export CSV using existing role rules.
- FR-5 Simulator rejects unknown categories and out-of-range percentages (400).
- FR-6 Assistant answers are grounded in live aggregations; on LLM failure the
  deterministic engine answers instead (no user-facing error).
- FR-6a Payer follow-ups reuse the most recent supported metric and identify the payer.
  A supported monthly breakdown keeps the payer scope. Ambiguous or unsupported
  follow-ups ask for clarification instead of switching metrics. Context is not
  persisted; Start over clears the current conversation.
- FR-6b Assistant chart PNGs include their title, synthetic-data label, and
  applicable caveats. Denial-rate tables show the decided-claims denominator.
- FR-7 All API routes except /api/health and /api/auth/* require a bearer token.

## Non-functional requirements
- NFR-1 One-command local run via Docker Compose.
- NFR-2 52k-claim seed in < 60s on a laptop; API p95 < 500ms on seeded data.
- NFR-3 67 automated tests (unit + integration) green in CI on every push.
- NFR-4 No secrets in the repository; no real patient data anywhere.
- NFR-5 UI remains usable at 360px width.

## Risks
- **Demo mistaken for production claims** → README, model card and every
  estimate label the data synthetic and assumptions explicit.
- **Assistant over-trust** → deterministic mode labels itself; LLM mode is
  opt-in and constrained to a computed data context.
- **Metric over-claiming** → model card discloses development tuning and uses
  an independent-seed final evaluation.
