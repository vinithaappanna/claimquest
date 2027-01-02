# Prioritized Backlog (RICE)

RICE = (Reach x Impact x Confidence) / Effort. Reach = synthetic users affected
per quarter (demo scale: 180 users). Impact: 3 = high, 2 = medium, 1 = low.
Confidence reflects evidence quality. Effort in person-weeks.

## Shipped since v1.0 (improvement rounds)

| Item | Reach | Impact | Confidence | Effort | RICE | Status |
|---|---|---|---|---|---|---|
| Worklist: save filter sets as named queues | 140 | 2 | 80% | 2 | 112 | Shipped 2026-12-03 (v1.2.0) |
| CSV export from explorer | 130 | 1 | 90% | 0.5 | 234 | Shipped 2026-12-01 (v1.1.0) |
| Payer scorecard drill-down page | 120 | 2 | 70% | 2.5 | 67 | Shipped 2026-12-03 (v1.3.0) |
| Threshold tuner for risk model | 60 | 1 | 60% | 1.5 | 24 | Shipped 2026-12-05 (v1.4.0) |
| Documentation appeal draft preview (#4) | 80 | 2 | 40% | 4 | 16 | Shipped 2026-12-11 (v1.8.0); review only |

Assistant session context shipped 2026-12-13 (v1.9.0), pulled forward from the workflow-depth roadmap. Assistant chart PNG export shipped 2026-12-15 (v1.10.0).

Risk queue filters and pagination shipped 2026-12-17 (v1.11.0). The cutoff is optional and comes from the existing tuner, not the holdout.

Open risk results now transfer into Explorer for saved worklists and CSV (v1.12.0, 2026-12-19).

Explorer service-date filters and invalid-range recovery shipped 2026-12-21 (v1.13.0).

Denial analytics payer/date filters with reason drill-through to the exact claims shipped 2026-12-23 (v1.14.0).

Per-payer calibration on the development split (Risk page and model card) shipped 2026-12-25 (v1.15.0).

Simulator money basis fix, shareable scenarios and category breakdown shipped 2026-12-27 (v1.16.0).

Dashboard period selector with working prior-period comparison shipped 2026-12-29 (v1.17.0).

Digest month selector, partial/pending caveats, claim links and copyable text shipped 2026-12-31 (v1.18.0).

Audit log action filter, paging, readable filters and links back to matching claims shipped 2027-01-02 (v1.19.0).

## Shipped in v1.0 (highest RICE first)

| Item | Reach | Impact | Confidence | Effort | RICE | Status |
|---|---|---|---|---|---|---|
| Executive dashboard with trends + deltas | 180 | 3 | 90% | 3 | 162 | Shipped |
| Denial analytics with root-cause actions | 160 | 3 | 85% | 3 | 136 | Shipped |
| Claims explorer with search/filters | 150 | 2 | 90% | 2.5 | 108 | Shipped |
| Risk predictions with explanations | 140 | 3 | 70% | 4 | 74 | Shipped |
| What-if simulator | 90 | 2 | 70% | 2 | 63 | Shipped |
| AI assistant (deterministic + LLM option) | 70 | 2 | 60% | 3 | 28 | Shipped |
| Product insights page | 40 | 1 | 80% | 1.5 | 21 | Shipped |

## Next (ranked)

| # | Item | Reach | Impact | Confidence | Effort | RICE | Rationale |
|---|---|---|---|---|---|---|---|
| 6 | SSO + RBAC | 180 | 2 | 80% | 5 | 58 | Demo-grade roles (analyst, viewer) shipped 2026-12-07 (v1.6.0); audit log of write actions shipped 2026-12-09 (v1.7.0); SSO/OIDC still open |
| 7 | Scheduled email digests | 100 | 1 | 60% | 2 | 30 | In-app preview shipped 2026-12-05 (v1.5.0); real email delivery not built |
| 8 | Real claims ingestion (837P) | 180 | 3 | 20% | 13 | 8 | Strategic but heavy; revisit after pilot |

Production appeal generation and submission remain out of scope.

## Verification debt (closed)
- ~~Docker Compose end-to-end boot~~ **Closed 2026-12-01**: the `compose-smoke`
  CI job boots `docker compose up --build` on a fresh checkout every push
  (GitHub-hosted runners include Docker; free for this public repo), waits for
  API readiness, runs an authenticated workflow (login, claims, dashboard,
  CSV export), checks the web UI and tears down. First green run:
  actions/runs/46689967445.

## Explicitly not doing (with reasons)
- **Automated resubmission**: liability and payer-integration complexity; wrong for a demo.
- **Patient-facing portal**: different product, different compliance surface.
- **Custom report builder**: assistant + exports cover 80% of the need at 10% of the cost.
