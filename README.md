# ClaimQuest

**Healthcare claims intelligence for revenue-cycle teams** — a full-stack SaaS
demo combining product management discipline, data engineering, analytics,
explainable ML and an AI assistant.

> **All data is synthetic.** No real patient, member, provider or payer data is
> used anywhere; members carry demographic bands only, so PHI cannot exist by
> construction. Every estimate in the product is labeled with its assumptions.

![Executive dashboard](screenshots/01-dashboard.png)

## What it does

| Capability | Summary |
|---|---|
| Executive dashboard | Selectable period with comparison against the full period just before (rate in points, unpaid backlog not compared), links to the same claims and denial analytics, monthly volume, denial rate, reimbursement and processing time |
| Claims explorer | Search, composable filters (status, payer, category, service date, min risk), pagination, named worklists (saved filter sets with live counts), CSV export of the filter set, claim detail with adjudication timeline |
| Denial analytics | Payer and service-date filters with a reproducible rate (denied / decided); every reason count opens those exact claims in the Explorer for CSV or a saved worklist; recommended actions, payer and category patterns, modeled collectible by category |
| Appeal draft preview | On supported documentation denials, analysts can review a template letter and checklist. Synthetic only; no coverage or care decisions, storage, or submission. |
| Audit log | Analyst-only record of worklist changes and CSV exports (filters and counts only), filterable by action and paged, with readable filters and a link back to the matching claims; demo-grade, not a compliance record |
| Digest preview | Pick a service month: denial-rate change, highest-denial payer, top reason, partial-month and pending caveats, links to the claims behind each figure and copyable text; preview only, nothing is sent |
| Payer scorecard | Sortable per-payer table (volume, denial rate, avg model risk, high-risk share, hypothetical paid amount, top reasons) with drill-down: all denial reasons, monthly claims vs denials, denial-heavy categories |
| Risk predictions | Threshold tuner (live workload vs dev-split precision/recall) and paginated pending-claims queue filtered by payer and optionally by tuner cutoff; open the same matches in Explorer to save filters or export CSV; Logistic-regression denial-risk model with per-claim explanations, honest dual evaluation (dev split + independent holdout) |
| What-if simulator | Per-category sliders, a shareable scenario link and a category breakdown with totals: hypothetical avoided denials, modeled collectible, rate and processing-time movement |
| AI assistant | Natural-language answers from live data, with in-page payer follow-ups on denial rates, top reasons, and processing times. Download charts as labeled PNGs. Optional LLM for other questions, with automatic fallback. |
| Product insights | WAU, feature adoption, funnel, assistant growth, business-outcome KPIs (synthetic telemetry, labeled) |

More screenshots: [login](screenshots/00-login.png) ·
[explorer with service-date filters](screenshots/02-claims-explorer.png) ·
[denial scope](screenshots/22-denial-scope.png) ·
[calibration by payer](screenshots/24-payer-calibration.png) ·
[denial reason drill-through](screenshots/23-denial-drillthrough.png) ·
[denials](screenshots/03-denial-analytics.png) ·
[risk evaluation](screenshots/04-risk-predictions.png) ·
[filtered risk queue](screenshots/20-risk-queue.png) ·
[risk filters saved as a worklist](screenshots/21-risk-worklist.png) ·
[simulator](screenshots/05-simulator.png) ·
[audit log](screenshots/17-audit-log.png) ·
[digest preview](screenshots/14-digest-preview.png) ·
[earlier month digest](screenshots/26-digest-past-month.png) ·
[scenario breakdown](screenshots/25-simulator-breakdown.png) ·
[assistant](screenshots/06-assistant.png) ·
[insights](screenshots/07-insights.png) ·
[claim detail](screenshots/08-claim-detail.png) ·
[appeal draft preview](screenshots/18-appeal-draft.png) ·
[assistant payer follow-up](screenshots/19-assistant-followup.png)

## Quick start (Docker, one command)

```bash
docker compose up --build
# open http://localhost:8080
```

First start migrates, seeds 52,000 synthetic claims (about a minute), trains
the model and scores every claim. Set `SEED_ON_START=false` to skip seeding.

**Demo credentials:** `demo` / `claimquest-demo` (analyst, full access) and `viewer` / `claimquest-viewer` (read-only: no worklist changes, no CSV export, no appeal draft preview) (sample credentials for local
demo; override via `CLAIMQUEST_DEMO_USERNAME` / `CLAIMQUEST_DEMO_PASSWORD`).

## Verification status (read with the setup instructions)

- **Verified end-to-end:** the clean native setup below - fresh Python venv, fresh
  PostgreSQL database, documented commands only (init_db, seed with 17 quality
  gates, train, 106 pytest tests passing), fresh `npm ci` + production build, and
  live smoke tests of every endpoint (auth 401/200, filters, simulator
  validation, assistant fallback).
- **Verified end-to-end in CI:** `docker compose up --build`. The
  `compose-smoke` GitHub Actions job boots the full stack on a fresh checkout
  (db + api + web), waits for API readiness, runs an authenticated workflow
  (login, claims, dashboard, CSV export), checks the web UI, and tears down -
  on every push. (First verified 2026-12-01.)
- **Unverified:** the optional LLM assistant path (`LLM_API_KEY` unset here).
  Every screenshot and test exercises the deterministic fallback engine, which
  is the default and requires no key.

## Quick start (local dev)

Prereqs: Python 3.10+, Node 22+, PostgreSQL 14+.

```bash
cp .env.example .env   # point DATABASE_URL at your Postgres
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m scripts.init_db          # migrations
python -m scripts.seed             # 52k synthetic claims + quality gates
python -m ml.train                 # train, evaluate (incl. independent holdout), score
uvicorn app.main:app --reload      # API on :8000

cd ../frontend
npm install
npm run dev                        # UI on :5173 (proxies /api to :8000)
```

## Tests and quality gates

```bash
cd backend && python -m pytest -q   # 106 tests: generator, quality gates, API, ML
```

The 17 data-quality gates (volume, referential integrity, status/reason
consistency, date ordering, uniqueness, plausible aggregates) run after every
seed, are enforced in CI, and include a negative test proving a corrupted row
fails the right gate. GitHub Actions runs backend tests against a real
PostgreSQL service, type-checks and builds the frontend, and validates the
Compose config on every push.

## Architecture

FastAPI + SQLAlchemy + PostgreSQL backend; React + TypeScript + Vite + Plotly
frontend; scikit-learn model; Docker Compose (db / api / web). Diagrams and
component rationale: [docs/architecture.md](docs/architecture.md).

```
frontend/   React + TS SPA (7 pages, custom design system)
backend/
  app/      FastAPI: routers, analytics SQL, auth, assistant, simulator
  data/     synthetic generator, dimensions, 17 quality gates, dictionary
  ml/       feature pipeline, training + independent evaluation, explanations
  tests/    unit + integration tests (seeded Postgres test DB)
docs/
  product/  vision, PRD, personas/journeys, epics/stories, RICE backlog,
            roadmap, sprints/release notes, KPI framework, experiments,
            trade-offs, assumptions
  architecture.md, eda.md, ml-model-card.md
```

## Model honesty (read before quoting metrics)

The generator was tuned during development while inspecting the seed-42
temporal split, so dev metrics (ROC-AUC 0.675) are development results. The
generator was then frozen and final metrics come from an **independent holdout**
— a fresh 50,911-claim sample from a different RNG seed: **ROC-AUC 0.628,
PR-AUC 0.254, F1 0.301 at threshold 0.25**. Full disclosure:
[docs/ml-model-card.md](docs/ml-model-card.md). These numbers describe a
synthetic world with hand-designed drivers; they say nothing about real claims.

## Configuration

All configuration is via environment variables; see [.env.example](.env.example).
No secrets are committed. The assistant uses the built-in deterministic engine
unless `LLM_API_KEY` is set (any OpenAI-compatible endpoint), and falls back to
it automatically if the LLM call fails.

## License

MIT (see LICENSE). Synthetic data only; do not feed real PHI into this stack
without a full compliance review.
