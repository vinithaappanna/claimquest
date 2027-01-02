# Product Roadmap

## 2026 Q4 (done) — Foundation
- Synthetic data platform: generator, quality gates, data dictionary. **Done.**
- Executive dashboard, claims explorer, denial analytics. **Done.**
- Denial-risk model v1 with honest evaluation. **Done.**
- Docker Compose setup, CI, 28 tests. **Done.**

## 2027 Q1 — Workflow depth
- Named worklists saved from explorer filters (backlog #1).
- CSV export (#2) and payer scorecard drill-down (#3).
- Assistant follow-up context shipped early in v1.9.0. Assistant chart PNG export shipped 2026-12-15 (v1.10.0).
- Risk queue: payer filter, optional tuner cutoff, and pagination shipped in v1.11.0.
- Risk-to-Explorer handoff for saved queue filters and CSV shipped in v1.12.0.
- Explorer service dates, worklist/CSV parity, and bad-page recovery shipped in v1.13.0.
- Denial analytics filters and reason-to-claims drill-through shipped in v1.14.0.
- Model: per-payer calibration table in the model card and Risk page shipped in v1.15.0 (development split).
- Milestone: an analyst can run a full week of denial work inside ClaimQuest.

## 2027 Q2 — Decision support
- Documentation appeal draft preview (#4): shipped early in v1.8.0. Human review only; no production submissions.
- Risk-threshold tuner with expected-precision/recall preview (#5): shipped early in v1.4.0.
- Experimentation: A/B framework for assistant answer formats (experiments.md).
- Milestone: simulator → approved intervention → tracked outcome loop.

## 2027 Q3 — Production readiness
- SSO (OIDC) and role-based access (#6); audit logging.
- Real ingestion path design (837P/835) behind a partner pilot (#8, gated).
- Performance budget: p95 API < 300ms at 1M claims.
- Milestone: security review passed; pilot-ready.

## 2027 Q4 — Scale
- Multi-tenant architecture, per-customer knowledge base tuning.
- Scheduled digests and alerting (#7).
- Milestone: 3 pilot accounts live.

Every quarterly milestone maps to measurable KPIs in kpi-framework.md.
