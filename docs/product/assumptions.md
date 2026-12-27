# Product Assumptions

Every number the product presents as an estimate traces to an assumption listed
here. None of these are validated against real-world data; they are reasonable
defaults for a synthetic demonstration, exposed in the UI wherever they apply.

| # | Assumption | Value | Where it is used | Rationale |
|---|---|---|---|---|
| A1 | Recovery rate on avoided denials | 65% | Simulator, category "est. recoverable" | Not every avoided denial becomes collected revenue; 65% is a deliberately conservative placeholder, applied to historical paid amounts (never billed charges) |
| A2 | Processing-time elasticity | 0.4 | Simulator | Each 10% denial reduction trims average processing days ~4% (fewer touches per claim) |
| A3 | Denial reduction applies linearly | — | Simulator | Reductions scale the current 24-month baseline; ignores saturation and interaction effects |
| A4 | Synthetic usage telemetry | — | Product Insights | 180 fictional users at 8 fictional accounts; adoption curves are generated, not measured |
| A5 | Risk threshold | tuned on validation month | Risk Predictions | F1-optimal threshold on a validation slice; operational teams might prefer higher recall |
| A6 | Demo authentication | two fixed demo users (analyst, read-only viewer) | Whole app | Demo-grade; production would need SSO, RBAC and audit logging (see roadmap Q3) |
| A7 | Paid ratio for modeled amounts | per procedure category | Simulator, Denial Analytics | Paid / billed on paid claims in each denied claim's procedure category; both pages use the same figure |

## Data-generation design (frozen)

The generator encodes these denial drivers: payer base rates, payer-specific
category scrutiny (2 categories per payer, 2.5-4x), a six-provider
weak-documentation cohort (2.2x), prior-auth gaps (up to 3x), paper submission
friction, HMO referral friction, high-charge review, and repeat-denial member
history. Entity-level policies are anchored to a fixed structural seed so
different data seeds sample the same world. The design was tuned during
development and then frozen before the final model evaluation (see
docs/ml-model-card.md). These are narrative devices for a realistic demo, not
validated models of how real payers behave.
