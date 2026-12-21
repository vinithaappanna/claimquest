# Epics, User Stories and Acceptance Criteria

Each epic maps to shipped functionality; acceptance criteria are testable and
most are enforced by automated tests (backend/tests/).

## Epic A: Executive visibility
- **A1** As Marcus, I see volume, denial rate, reimbursement and processing time
  with prior-period deltas so I can brief the CFO in one screen.
  - AC: four KPI cards match SQL aggregates on the seeded data (test_api.dashboard_summary_math).
  - AC: deltas show direction and magnitude vs the immediately preceding period.
- **A2** As Marcus, I see monthly trends for volume, denial rate, payment and
  processing time so I can spot deterioration early.
  - AC: trend endpoint returns one row per service month, ordered (dashboard renders all 24).

## Epic B: Claims exploration
- **B1** As Dana, I search by claim number, procedure or member ref so I can find a claim fast.
  - AC: exact claim-number search returns exactly that claim (test_api.claims_search).
- **B2** As Dana, I combine filters (status, payer, category, minimum risk) so I can build a work queue.
  - AC: filtered totals are consistent and items honor each filter (test_api.claims_pagination_and_filter, claims_min_risk_filter).
- **B3** As Dana, I open a claim and see its adjudication timeline, denial root
  cause, recommended action, and the model's risk factors.
  - AC: denied claim detail includes denial_code, root_cause, recommended_action,
    >=3 events, risk score and factors (test_api.claim_detail_and_404).
  - AC: unknown claim number returns 404.

- **B4** As Dana, I can preview a documentation appeal draft and verify what
  remains to be checked before a human review.
  - AC: only analysts can preview a deterministic letter and evidence checklist
    on denied CQD01/CQD02 claims. No member details, medical-necessity appeals,
    clinical or coverage conclusions, saved drafts, or submission.
  - AC: unsigned requests return 401, viewers 403, unknown claims 404, and
    claims outside the allowlist 409 (test_api.test_appeal_draft_*).

## Epic C: Denial analytics
- **C1** As Marcus, I see top denial reasons with counts, share, dollars at
  stake, the recorded reason label and a recommended action.
  - AC: reason shares sum to ~1 and every reason has a non-empty recorded-label hypothesis and action (test_api.denials_summary_consistency).
- **C2** As Marcus, I compare payers and procedure categories by denial rate.
  - AC: payer and category tables include claims, denied and rate; charts render in the UI.

- **C3** As Priya, I filter by service date and reopen the exact range later.
  - AC: Explorer URL, named worklist, and CSV retain the same bounds.
  - AC: reversed bounds prompt correction; an out-of-range page recovers.

## Epic D: Denial-risk prediction
- **D1** As Dana, I see every claim scored with a band and the top factors, so I
  trust and act on the ranking.
  - AC: predictions cover 100% of claims; all bands valid; factors non-empty (test_ml).
  - AC: high-band claims deny at a higher rate than low-band claims (test_ml.high_risk_enrichment).
- **D2** As Elena, I see honest model metrics so I can judge credibility.
  - AC: metrics include precision, recall, F1, ROC-AUC, PR-AUC on a temporal
    split AND an independent-seed holdout, with the development-tuning disclosure (test_ml.metrics_file).

- **D3** As Marcus, I filter the pending queue to my payer and review more than
  one page without losing the cutoff. History is never included.

- **D4** As Marcus, I can open the same queue in Explorer and save it for later.
  - AC: pending status, selected payer, and exact threshold persist in the worklist.
  - AC: when the cutoff is off, the transfer still includes scored claims only.

## Epic E: What-if planning
- **E1** As Marcus, I set reduction targets per denial category and see avoided
  denials, recovered revenue, and rate/time movement.
  - AC: projected denials strictly below baseline when any reduction > 0 (test_api.simulator_happy_path).
  - AC: unknown categories and reductions outside 0-100% are rejected with 400 (test_api.simulator_validation).
  - AC: assumptions (65% recovery, 0.4 elasticity) are displayed next to results.

## Epic F: Natural-language access
- **F1** As Priya, I ask plain-language questions and get answers with tables/charts.
  - AC: payer question returns payer table; unknown questions return the headline
    summary with suggestions (test_api.assistant_fallback_engine).
  - AC: questions under 3 characters are rejected (422).
- **F2** As Priya, the assistant never breaks when the LLM is unavailable.
  - AC: with no LLM_API_KEY the deterministic engine answers; with a failing LLM
    the response carries fallback=true (manual verification).

- **F3** As Priya, I switch payer without retyping the metric.
  - AC: supported answers reuse the topic and show the resolved payer; a monthly
    denial-rate breakdown retains that payer and labels the partial service month.
  - AC: multiple or unknown payers ask for clarification; Start over clears context.

- **F4** As Priya, I can download an Assistant chart without losing its context.
  - AC: the PNG includes its scope, synthetic-data label, and any chart note.
  - AC: for monthly denial rates the table shows denied and decided counts.

## Epic G: Platform trust
- **G1** As Elena, only signed-in users see data.
  - AC: all protected routes return 401 without a token (test_api.auth_required).
- **G2** As a reviewer, the dataset is provably consistent.
  - AC: 17 quality gates pass after every seed and in CI; a corrupted row fails
    the relevant gate (test_validate).
