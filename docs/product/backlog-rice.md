# Prioritized Backlog (RICE)

RICE = (Reach x Impact x Confidence) / Effort. Reach = synthetic users affected
per quarter (demo scale: 180 users). Impact: 3 = high, 2 = medium, 1 = low.
Confidence reflects evidence quality. Effort in person-weeks.

## Shipped in v1.1

| Item | Reach | Impact | Confidence | Effort | RICE | Status |
|---|---|---|---|---|---|---|
| CSV export from explorer | 130 | 1 | 90% | 0.5 | 234 | Shipped 2026-12-01 |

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
| 1 | Worklist: save filter sets as named queues | 140 | 2 | 80% | 2 | 112 | Analysts asked for persistent queues in discovery notes (persona Dana) |
| 3 | Payer scorecard drill-down page | 120 | 2 | 70% | 2.5 | 67 | Payer patterns are the top assistant topic |
| 4 | Appeal-letter draft assistant | 80 | 2 | 40% | 4 | 16 | High value but needs careful guardrails |
| 5 | Threshold tuner for risk model | 60 | 1 | 60% | 1.5 | 24 | Ops teams trade precision/recall differently |
| 6 | SSO + RBAC | 180 | 2 | 80% | 5 | 58 | Required for any real deployment |
| 7 | Scheduled email digests | 100 | 1 | 60% | 2 | 30 | Engagement play; watch WAU first |
| 8 | Real claims ingestion (837P) | 180 | 3 | 20% | 13 | 8 | Strategic but heavy; revisit after pilot |

Items 1-3 fill the next two improvement cycles (see roadmap.md).

## Open verification debt
- **Docker Compose end-to-end boot**: `docker compose up` is config-validated in CI but has never been executed end-to-end. Investigated 2026-12-01: the build sandbox has no unprivileged container runtime (docker, podman, nerdctl, buildah all absent) and installing one requires root, which the sandbox does not allow; paid hosted runners are out of scope. What closes this: any contributor machine or free CI runner with Docker runs `docker compose up --build` from a fresh checkout and reports the result; the workflow job could be extended with a compose-up smoke step at zero cost. Until then the honest status stays: native path verified end-to-end, Compose config-validated only.

## Explicitly not doing (with reasons)
- **Automated resubmission**: liability and payer-integration complexity; wrong for a demo.
- **Patient-facing portal**: different product, different compliance surface.
- **Custom report builder**: assistant + exports cover 80% of the need at 10% of the cost.
