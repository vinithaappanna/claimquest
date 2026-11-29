# Architecture

## System overview

```mermaid
flowchart LR
    subgraph Browser
        UI[React + TypeScript SPA<br/>Plotly charts]
    end
    subgraph Backend
        API[FastAPI<br/>REST /api/*]
        AN[Analytics layer<br/>SQL aggregations]
        ASST[Assistant engine<br/>deterministic + optional LLM]
        SIM[Simulator]
        AUTH[Demo auth<br/>HMAC tokens]
    end
    subgraph Data
        PG[(PostgreSQL<br/>claims, dimensions,<br/>predictions, telemetry)]
        ML[ml/train.py<br/>scikit-learn pipeline]
        GEN[data/generate.py<br/>synthetic generator]
    end
    UI -->|HTTPS, bearer token| API
    API --> AUTH
    API --> AN --> PG
    API --> ASST --> AN
    ASST -.->|only if LLM_API_KEY set| LLM[OpenAI-compatible<br/>chat completions]
    API --> SIM --> PG
    GEN -->|seed| PG
    ML -->|fit on claims| PG
    ML -->|write predictions| PG
    ML --> LLM2[ml/artifacts/<br/>model.joblib + metrics.json]
```

## Data flow

```mermaid
sequenceDiagram
    participant G as Generator
    participant DB as PostgreSQL
    participant T as ml/train.py
    participant A as API
    participant U as Browser
    G->>DB: migrate + seed (52k claims, gated)
    T->>DB: read decided claims (21-month train window)
    T->>T: fit pipeline, tune threshold on validation month
    T->>T: evaluate on temporal split + independent seed
    T->>DB: write 52k predictions + explanations
    U->>A: login (demo credentials)
    A->>U: bearer token
    U->>A: GET /api/dashboard/summary
    A->>DB: aggregate SQL
    A->>U: KPIs, trends, deltas
    U->>A: POST /api/assistant
    A->>DB: intent-matched aggregation
    A->>U: answer + table + chart (deterministic or LLM)
```

## Component choices (see docs/product/tradeoffs.md for the full discussion)

- **FastAPI + SQLAlchemy + PostgreSQL**: typed, async-friendly, first-class SQL.
- **React + TypeScript + Vite + Plotly**: typed frontend, fast dev loop, interactive charts.
- **Logistic regression**: explainability beats marginal AUC for this workflow.
- **Monorepo, modular monolith API**: one deployable backend keeps the demo
  one-command; routers/models/analytics are separated for readability.
- **Docker Compose**: `db` (Postgres 16), `api` (FastAPI, migrates+seeds+trains
  on first start), `web` (nginx serving the built SPA, proxying /api).

## Security posture (demo-grade)
- No secrets in the repo; all config via environment variables (`.env.example`).
- Demo credentials are documented samples for local use, overridable by env.
- Tokens are HMAC-signed with a server secret and expire after 12h.
- All API inputs validated with pydantic; SQL is parameterized throughout.
- Synthetic data only: no PHI can exist in the system.
