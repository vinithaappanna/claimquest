# Sprint Plans and Release Notes

Two-week sprints. Velocity reference: ~18 story points/sprint (solo demo pace).

## Sprint 1 (2026-11-02 → 2026-11-15) — Data platform
**Goal: a trustworthy synthetic dataset nobody can mistake for real data.**
- Generator with payer/provider/procedure/denial dimensions (13 pts) — Done
- 17 quality gates + data dictionary (5 pts) — Done
- **Carried**: none.

## Sprint 2 (2026-11-16 → 2026-11-29) — Core product
**Goal: visibility and exploration end to end.**
- FastAPI + auth + dashboard + explorer + detail (13 pts) — Done
- Denial analytics + simulator (5 pts) — Done

## Sprint 3 (2026-11-30 → 2026-12-13) — Intelligence
**Goal: predictions, assistant, insights, honest evaluation.**
- ML pipeline + per-claim explanations + Risk page (8 pts) — Done
- Assistant with deterministic engine + LLM fallback (5 pts) — Done
- Product insights + synthetic telemetry (3 pts) — Done
- Independent-seed evaluation + model card (2 pts) — Done

## Sprint 4 (2026-12-14 → 2026-12-27) — Workflow depth (planned)
- ~~Named worklists (5 pts)~~ shipped early in v1.2.0 (2026-12-03 improvement round), payer scorecard (5 pts)
- ~~CSV export (2 pts)~~ shipped early in v1.1.0 (2026-12-01 improvement round)
- ~~Assistant session context (3 pts)~~ shipped early in v1.9.0; polish + empty states audit (3 pts)

---

## Release notes

### v1.19.0 - 2027-01-02
- Problem: the audit log was a flat list of the latest 100 rows with raw filter
  codes, and a recorded export or worklist could not be reopened.
- Filter by action, page through all entries, read payer and denial reason names,
  and open the matching claims (current data, not a copy of the export).
- Deleted worklists now record their filters. Older entries say they were not recorded.
- Fixed: new entries are stamped in UTC regardless of the database time zone
  (the column header already said UTC). Older rows are not rewritten.
- API: `page` and `action` on /api/audit. 2 new tests (106 total).

### v1.18.0 - 2026-12-31
- Problem: the digest compared a partial, pending-heavy latest month with a
  full one without saying so in the digest text, and its figures were dead ends.
- Digest text now states the partial date range, pending count and the denied /
  decided basis. The queue line is labelled as today's queue across all months.
- Month selector for earlier digests; they leave out today's queue.
- Links open the month, its highest-denial payer and top reason in Claims
  Explorer. Copy button for the text. Still nothing is sent or scheduled.
- API: optional `month` on /api/digest/preview (404 when the month has no claims).
- 2 new tests (104 total); browser check in scripts-screenshot/verify-digest.mjs.

### v1.17.0 - 2026-12-29
- Bug: the dashboard listed period-over-period deltas as a feature, but it
  always loaded the whole data window, so no delta ever appeared.
- Period selector (30, 90, 182, 365 days or all; default 90) kept in the URL,
  compared only with a full earlier period of the same length.
- Denial rate change is in percentage points. Reimbursement is not compared
  while this period has more unpaid pending claims than the earlier one.
- Links open the same dates in Claims Explorer and Denial Analytics.
- Fixed the processing-time card label (receipt to adjudication) and started
  that chart's axis at zero so small differences no longer look large.
- 1 new test (102 total); browser check in scripts-screenshot/verify-dashboard.mjs.

### v1.16.0 - 2026-12-27
- Bug: the simulator looked up paid ratios by denial category in a table keyed
  by procedure category, so every row fell back to an all-claims ratio that
  included unpaid claims. Modeled collectible was about 19% lower than the
  Denial Analytics figure for the same denials. Both now use one calculation.
- The default scenario (50% eligibility, 30% authorization) moves accordingly;
  denial counts, rates and the 65% assumption are unchanged.
- Slow replies can no longer overwrite a newer slider position.
- Scenarios live in the URL with a copy-link button; a breakdown table shows
  each category and totals. Narrow-screen layout fixed.
- 1 new test (101 total); browser check in scripts-screenshot/verify-simulator.mjs.

### v1.15.0 - 2026-12-25
- Problem: the Risk page pointed to calibration notes that did not exist, so
  an analyst could not tell whether scores run high or low for a payer.
- Training now records predicted vs observed denial rate per payer, with a 95%
  interval, on the development split. Shown on the Risk page and in the model
  card. All eight payers are predicted below observed (0.3 to 2.8 points);
  three fall outside the interval.
- Diagnostic only: no model, threshold or score change. Holdout results are
  unchanged and stay the headline. Retrain to populate an existing install.
- 2 new tests (100 total); browser check in scripts-screenshot/verify-calibration.mjs.

### v1.14.0 - 2026-12-23
- Problem: Denial Analytics showed all-time totals only, and a reason count was
  a dead end; an analyst had to rebuild the group by hand in the Explorer.
- Denial Analytics filters by payer and inclusive service dates (kept in the
  URL), shows denied / decided claims for the scope with pending excluded, and
  lists every denial reason so the rows add up to the total.
- A reason count (there and on the Payer Scorecard) opens exactly those claims.
  The Explorer has a matching Denial reason filter that carries into CSV export
  and saved worklists. API: `denial_code` on claims/export/worklists;
  `payer_id`, `from`, `to` on /api/denials/summary.
- Modeled collectible amounts keep their historical paid-amount basis (ratios
  from all synthetic history) and the 65% assumption. No model or schema change.
- 2 new tests (98 total); browser check in scripts-screenshot/verify-denial-drill.mjs.

### v1.13.0 - 2026-12-21 (service-date filters and recovery)
- Filter Claims Explorer by an inclusive start or end service date, or both.
  URLs, saved worklists, and CSV use the same date bounds.
- Reversed ranges get an actionable error instead of empty results. An Explorer
  URL with a page beyond the filtered results returns to the last available page.
  Explorer shows the synthetic data cutoff and flags that the latest month may be partial.
- Four added API cases (96 total); no model or schema changes.

### v1.12.0 - 2026-12-19 (risk queue to Explorer worklists)
- Open the full matching pending queue in Explorer, highest risk first, with the
  same payer and exact cutoff. With the cutoff off, keep scored claims only.
- Analysts can save those filters as a worklist or export CSV. Worklists store
  the fixed cutoff, not the tuner setting, row order, or a snapshot of claim IDs.
  Viewers can inspect results without gaining write or export permissions.
- Explorer displays non-preset cutoffs, including saved ones. Two added API
  cases (92 total) check matching counts and order, and existing permissions.

### v1.11.0 - 2026-12-17 (filterable open risk queue)
- Select a payer and browse all matching scored pending claims with pagination.
  Use the tuner cutoff to narrow the queue or toggle it off to see all scores.
  The tuner workload itself still covers all payers.
- Queue tables label billed charges, and already-adjudicated claims remain in a
  separate retrospective table. The independent holdout remains the headline.
- Eight added API test cases (90 total); no migrations or model changes.

### v1.10.0 - 2026-12-15 (assistant chart export and denial-rate denominator)
- Download Assistant charts as PNGs in the browser. The image includes the chart
  title, synthetic-data label, and any accompanying notes, including partial
  months and the hypothetical recovery basis where relevant. No upload or storage.
- Monthly denial-rate and payer comparison tables show decided claims beside
  denied counts. Pending claims are excluded. Months with no decisions show N/A
  in the table and a gap in the chart.
- Three added API test cases (82 total); no migrations or model changes.

### v1.9.0 - 2026-12-13 (assistant payer follow-ups)
- Ask about denials, reasons, or processing time, then switch to one named
  synthetic payer without retyping the metric. A monthly rate breakdown keeps
  the selected payer and labels the partial service month.
- Supported follow-ups are calculated from live SQL without calling the optional
  LLM. Context stays in page memory; Start over clears it. No new storage.
- Assistant triage now returns only scored pending claims, ranked by model score,
  and distinguishes billed charges from collectible revenue.
- 12 added API tests (79 total), no migrations or model changes.

### v1.8.0 - 2026-12-11 (documentation appeal draft preview)
- Analyst-only template preview on denied CQD01/CQD02 claims, with a
  reason-specific evidence checklist and unfilled reviewer placeholders.
  No LLM, stored draft, submission, member details, medical-necessity appeal,
  or coverage/care decision.
- Claim detail now identifies closed-claim scores as retrospective and labels
  synthetic billed and paid amounts separately.
- Eight additional API test cases (67 total) cover eligible templates,
  determinism, privacy, permissions, missing and unsupported claims.

### v1.7.0 - 2026-12-09 (audit log)
- Audit log: worklist create/delete and CSV exports are recorded (who, role,
  action, filters and row counts; never claim rows or member data) in a new
  `audit_log` table (migration 003). Analyst-only GET /api/audit and an Audit
  Log page (hidden from viewers, 403 by API). Only successful actions are
  logged: validation failures, 404s and viewer 403s leave no entry.
- Tidied the sidebar role label ("viewer (viewer)" -> one label).
- 3 new tests (59 total): create/export/delete entries in order with the
  right filters and counts; failed and denied actions leave no entry; access
  control and no claim rows in details.
- Still demo-grade: not tamper-proof, no retention policy, no read logging,
  no SSO. Not a compliance record.

### v1.6.0 - 2026-12-07 (demo-grade roles)
- Two roles: `analyst` (demo account, full access) and `viewer` (new read-only
  demo account). Viewers can read every page but get 403 on worklist create or
  delete and on CSV export; the Explorer disables those controls and says why.
  Role travels in the signed token; tokens without a role get viewer
  (least privilege). The /auth/me and login responses report the role.
- Fix found while probing auth: a validly signed token whose payload was not
  JSON or not an object raised a 500; it now returns 401. Credential
  comparison now covers both accounts without short-circuiting.
- 6 new tests (56 total): role reporting, cross-account credentials,
  viewer read vs write, analyst export still works, forged role claim
  rejected, role-less token, malformed signed payload.
- Still demo-grade: two fixed accounts from env vars, no SSO/OIDC, no audit
  log, no per-user data scoping. Backlog #6 stays open for those.

### v1.5.0 - 2026-12-05 (digest preview)
- Digest Preview page: what a periodic claims digest would say, built from the
  last two service months in the data (denial rate and change in points,
  highest-denial payer with a 30-decided-claim floor, top denial reason, open
  high-risk queue with billed dollars). Preview only: nothing is emailed or
  scheduled, and the page says so. Shows the data-through date because the
  latest month is partial. API: GET /api/digest/preview. 4 new tests (50
  total), including agreement with the explorer's month count and the
  Risk page open queue.

### v1.4.0 - 2026-12-05 (fourth improvement round)
- Threshold tuner on the Risk page: a slider picks the risk cutoff and shows,
  live, how many pending claims and how many billed dollars would be flagged,
  plus precision/recall/F1 at that cutoff. Accuracy figures come from a
  development-split curve written at training time (`dev_threshold_curve`);
  the independent holdout is never used to choose or display alternative
  thresholds, and the headline metrics are unchanged (retrain reproduced
  holdout ROC-AUC 0.628, PR-AUC 0.254, F1 0.301). API: GET
  /api/predictions/threshold. 5 new tests (46 total): shape and basis,
  monotonic workload and recall, snapping and range validation, auth, and a
  guard that the holdout block carries no curve.
- Sandbox was reset; rebuilt from a fresh clone (seed, train) before work.

### v1.3.0 - 2026-12-03 (third improvement round)
- Payer scorecard: new page with per-payer volume, denial rate, average model
  risk, high-risk share, hypothetical paid amount (historical paid-amount
  basis) and top denial reasons, sortable. Selecting a payer opens a drill-down
  with the full reason breakdown, monthly claims vs denials chart, and
  denial-heavy procedure categories, plus a link to that payer's claims.
  API: GET /api/payers/scorecard and /api/payers/{id}. 7 new tests (41 total)
  covering shape, status and denial-rate consistency, explorer-count agreement,
  drill-down sums, 404 and auth.

### v1.2.1 - 2026-12-03 (review follow-up, same day)
- Worklist dropdown now stays on the applied worklist (name + live count
  visible) instead of snapping back to the placeholder; manually editing any
  filter afterward switches the dropdown to "<name> (modified)" so the saved
  selection and local edits are distinguishable. Reset clears the selection.

### v1.2.0 - 2026-12-03 (second every-2-days improvement round)
- Named worklists: save the current explorer filter set as a named queue and
  re-apply it from a dropdown that shows the live claim count per worklist.
  CRUD API (GET/POST/DELETE /api/worklists) with validation (filter keys and
  values, duplicate names 409) and a migration (002_worklists). Explorer
  filter-clause building refactored into one shared helper used by the list,
  CSV export and worklist counts. 3 new tests (34 total).

### v1.1.0 - 2026-12-01 (first every-2-days improvement round)
- CSV export from the Claims Explorer: the current filter set downloads as CSV
  (up to 10,000 rows, capped with export metadata headers), authenticated like
  every other route; 3 new tests (31 total).
- Verification-debt investigation: no unprivileged container runtime exists in
  the build sandbox, so Compose boot moved to CI - the `compose-smoke` job
  boots the full stack on a fresh checkout, runs an authenticated workflow and
  tears down, on every push (closed the same day).

### v1.0.0 — 2026-11-29 (initial public release)
- Full stack: FastAPI + PostgreSQL + React/TypeScript + Plotly.
- 52,000 synthetic claims with documented generation pipeline and 17 quality gates.
- Executive dashboard, claims explorer, denial analytics, risk predictions,
  what-if simulator, AI assistant (deterministic + optional LLM), product insights.
- Denial-risk model denial-lr-v1: ROC-AUC 0.63 on an independent-seed holdout,
  with full development-tuning disclosure (docs/ml-model-card.md).
- 28 automated tests; GitHub Actions CI; one-command Docker Compose setup.
- Known limitations: demo auth only; plotly bundle makes first JS load heavy;
  denial rate of the synthetic dataset (16-18%) is at the high end by design.
