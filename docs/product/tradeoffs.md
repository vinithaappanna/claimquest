# Trade-off Decisions

Decisions are ordered by how much they shaped the product. Each lists what was
chosen, what was rejected, and why.

## D1. Logistic regression over gradient boosting (model)
- **Chose**: logistic regression with leakage-free target encodings.
- **Rejected**: gradient-boosted trees / random forest.
- **Why**: the workflow needs per-claim "why is this risky" factors a billing
  manager can act on. LR gives exact coefficient x value explanations. A GBM
  gained ~0.02 AUC in a dev experiment and lost direct explanations.
- **Cost**: ceiling on ranking quality; documented in the model card.

## D2. Honest weak metrics over flattering ones
- **Chose**: disclose that the generator was tuned during development; freeze
  it; report final metrics on an independent seed (ROC-AUC 0.628).
- **Rejected**: report only the dev-split numbers (0.675) or tune until pretty.
- **Why**: a recruiter can rerun `ml/train.py`; inflated numbers would be found.
  The evaluation design is itself part of the portfolio signal.

## D3. Deterministic assistant first, LLM optional
- **Chose**: auditable intent-based engine as the default; LLM only when a key
  is configured, with automatic fallback.
- **Rejected**: LLM-only assistant.
- **Why**: zero-config demo, no cost, no nondeterminism in answers, and every
  answer traces to SQL. LLM mode adds fluency, never new facts.

## D4. PostgreSQL over DuckDB/SQLite
- **Chose**: PostgreSQL in Docker Compose, unix-socket compatible for dev.
- **Rejected**: SQLite (simpler setup).
- **Why**: the spec asks for PostgreSQL; window functions, FILTER clauses and
  real concurrency matter for the analytics layer. Compose makes setup one command.

## D5. Monorepo with a modular monolith API
- **Chose**: one backend service with separated routers/analytics/ML modules.
- **Rejected**: microservices.
- **Why**: 52k rows and one team; services would add ceremony, not reliability.

## D6. Demo auth instead of full identity
- **Chose**: single env-configured demo user with HMAC tokens.
- **Rejected**: OAuth/SSO in v1.
- **Why**: auth is not the portfolio point; flagged honestly in the PRD and
  roadmap (Q3). All routes still require a token so the auth flow is real.

## D7. Plotly over a lighter chart lib
- **Chose**: plotly.js-dist-min.
- **Rejected**: recharts (smaller bundle).
- **Why**: spec names Plotly; interactions (hover, zoom) are stronger.
- **Cost**: ~4.9MB JS bundle. Mitigation queued: code-split Plotly per route
  (tracked in backlog for the next cycle).

## D8. Synthetic telemetry for the Insights page
- **Chose**: generated usage events, clearly labeled synthetic in the UI.
- **Rejected**: leaving Product Insights out (spec section 2 requires it).
- **Why**: demonstrates KPI-tree thinking; the label keeps it honest.
