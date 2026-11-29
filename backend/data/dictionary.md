# ClaimQuest Data Dictionary

All data is **synthetic**, produced by `backend/data/generate.py` with a fixed seed
(default 42). No real patient, member, provider, payer or procedure data is used.
Members carry demographic bands only — no names, addresses, contact details or
dates of birth — so PHI cannot appear by construction.

## Dimension tables

### payers
| Column | Type | Description |
|---|---|---|
| id | serial PK | |
| name | varchar(120) | Invented payer name |
| payer_type | varchar(40) | commercial, medicare_advantage, medicaid_managed, marketplace, self_funded |
| base_denial_rate | float | Baseline denial propensity used by the generator |
| avg_processing_days | float | Payer's typical adjudication time |

### providers
| Column | Type | Description |
|---|---|---|
| id | serial PK | |
| npi | varchar(10) | Synthetic NPI (9-prefix sequence, not a real NPI) |
| name | varchar(160) | Invented practice name |
| specialty | varchar(80) | One of 12 specialties |
| state | varchar(2) | US state code |

### procedures
| Column | Type | Description |
|---|---|---|
| id | serial PK | |
| code | varchar(8) | Synthetic CQ-prefixed code (never a real CPT code) |
| description | varchar(200) | Plain-language service description |
| category | varchar(60) | Evaluation & Management, Imaging, Laboratory, Surgery, Therapy, Behavioral Health, Emergency, Preventive |
| typical_charge | float | Reference charge; actual charges vary ±~25% x units |
| prior_auth_likelihood | float | Probability this procedure requires prior authorization |
| denial_propensity | float | Relative denial-scrutiny level of the procedure |

### denial_reasons
| Column | Type | Description |
|---|---|---|
| code | varchar(12) | Synthetic CQ-prefixed reason code |
| category | varchar(60) | Eligibility, Authorization, Coding, Documentation, Timely Filing, Duplicate, Medical Necessity, Coordination of Benefits |
| description | varchar(240) | What the payer said |
| root_cause | text | Why it typically happens |
| recommended_action | text | Operational countermeasure (drives denial analytics and the assistant) |

### members
| Column | Type | Description |
|---|---|---|
| member_ref | varchar(16) | MBR-NNNNNN synthetic identifier |
| age_band | varchar(8) | 0-17, 18-34, 35-49, 50-64, 65+ |
| gender | varchar(1) | F / M / X |
| plan_type | varchar(40) | HMO, PPO, EPO, HDHP, POS |

## Fact tables

### claims
| Column | Type | Description |
|---|---|---|
| claim_number | varchar(20) | CLM-YYYYMM-NNNNNN, unique |
| member_id / provider_id / payer_id / procedure_id | FK | |
| service_date | date | Date of service (2024-12 through 2026-11) |
| received_date | date | Date the payer accepted the claim (service + 0-20 days) |
| processed_date | date, null | Adjudication date; null while pending |
| charge_amount | numeric(12,2) | Billed amount (always > 0) |
| paid_amount | numeric(12,2) | Paid amount; 0 when denied or pending, <= charge otherwise |
| status | varchar(12) | paid, denied, pending |
| denial_reason_id | FK, null | Set iff status = denied (enforced by quality gates) |
| submission_channel | varchar(12) | electronic (82%), portal (13%), paper (5%) |
| prior_auth_obtained | int | 1 obtained, 0 required but not obtained, -1 not required |
| units | int | Service units (1-3) |

### claim_events
Adjudication timeline per claim: submitted -> received -> adjudicated_paid / adjudicated_denied.

### predictions
One row per claim, written by `ml/train.py`:
| Column | Description |
|---|---|
| risk_score | Model probability of denial (0-1) |
| risk_band | high / medium / low from the tuned threshold |
| top_factors | JSON list of up to 3 human-readable factors with direction (raises/lowers risk) |
| model_version | denial-lr-v1 |

### product_events
Synthetic product-usage telemetry (fictional users/accounts) powering the
Product Insights page: user_ref, account_name, feature, event, occurred_at.

## Generation and quality

- `python -m scripts.seed` generates and loads; `--claims N` controls volume (default 52,000).
- 17 quality gates (`data/validate.py`) run after every seed and in CI: volume,
  referential integrity, charge/payment ranges, status/reason consistency, date
  ordering, uniqueness, and plausible aggregate denial rate.
- The same seed always produces the same dataset (deterministic builds).
