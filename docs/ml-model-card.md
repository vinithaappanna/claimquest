# Model Card: ClaimQuest Denial-Risk Model (denial-lr-v1)

## Purpose
Rank synthetic claims by their risk of denial so a revenue-cycle team can
prioritize intervention before claims age. It is a portfolio demonstration on
synthetic data, not a clinical or financial decision system.

## Data
- Training: decided (non-pending) claims from the seed-42 synthetic dataset,
  first 21 service months (~44k claims). Test: last 3 service months (~7k).
- The temporal split mirrors real deployment: train on the past, score the future.
- **No real patient data exists anywhere in this project.**

## Features (leakage-free)
Payer, procedure category, submission channel, plan type, age band (one-hot);
log charge, units, days-to-submission, service month, prior-auth status,
auth-gap indicator (numeric); smoothed target encodings of payer, category,
procedure, payer x category, member, and provider denial rates **computed on
the training window only** — never on test or holdout data.

## Model
Logistic regression (scikit-learn) inside a ColumnTransformer pipeline.
Chosen deliberately over a higher-capacity model: probability outputs and
per-claim factor explanations (coefficient x value contributions) are worth
more to a revenue-cycle workflow than a small AUC gain from an opaque model.
Threshold tuned by F1 on the last training month (validation), never on test.

## Evaluation — read this section carefully
The synthetic generator was **tuned during development** while inspecting the
seed-42 temporal split, so the development metrics below are not untouched
results. The generator design was then **frozen**, and final metrics come from
an **independent holdout**: a freshly generated 50,911-claim sample from a
different RNG seed (90210), never used for any tuning. During the first
independent-seed run, entity-level policies (payer scrutiny assignments,
weak-documentation providers) were found to re-randomize per seed; they were
anchored to entities with a fixed structural seed, disclosed here, and only
then was the final evaluation produced. No further tuning happened after the
holdout was inspected.

| Metric | Development (seed-42 temporal split) | Final (independent seed 90210) |
|---|---|---|
| Positive rate | 0.177 | 0.177 |
| ROC-AUC | 0.675 | 0.628 |
| PR-AUC | 0.328 | 0.254 |
| Precision @ 0.25 | 0.337 | 0.279 |
| Recall @ 0.25 | 0.398 | 0.326 |
| F1 @ 0.25 | 0.365 | 0.301 |

(Exact numbers regenerate deterministically via `python -m ml.train`;
`backend/ml/artifacts/metrics.json` carries both sets plus this note.)

The gap between development and holdout metrics is mostly the member-history
encoding, which cannot transfer to members that do not exist in the new sample.
Measured band enrichment shows ranking adds value over random triage within this synthetic world: high-band claims deny at a
materially higher rate than low-band claims (covered by a test).

## Calibration by payer (development split only)
Mean predicted risk against the observed denial rate on the seed-42 temporal
test split, with a 95% Wilson interval on the observed rate. The generator was
tuned while inspecting this split, so read it as a development diagnostic. It
is not the independent holdout, and no model, threshold or score was changed
because of it.

| Payer | Denied / decided | Observed | Predicted | Predicted minus observed (pts) | Observed 95% interval | Reading |
|---|---|---|---|---|---|---|
| Allegiant Health | 196 / 817 | 24.0% | 22.7% | -1.3 | 21.2% to 27.0% | Within interval |
| Brightpath Exchange | 88 / 518 | 17.0% | 16.7% | -0.3 | 14.0% to 20.5% | Within interval |
| Cascade Blue | 166 / 1,032 | 16.1% | 15.6% | -0.5 | 14.0% to 18.4% | Within interval |
| Harborline Employee Trust | 83 / 639 | 13.0% | 12.1% | -0.9 | 10.6% to 15.8% | Within interval |
| Meridian Health Plan | 260 / 1,168 | 22.3% | 19.6% | -2.6 | 20.0% to 24.7% | Predicts too low |
| Northgate Mutual | 257 / 1,267 | 20.3% | 17.5% | -2.8 | 18.2% to 22.6% | Predicts too low |
| Semora Medicare Advantage | 167 / 916 | 18.2% | 15.6% | -2.6 | 15.9% to 20.9% | Predicts too low |
| Tidewater Medicaid Managed | 185 / 753 | 24.6% | 22.2% | -2.4 | 21.6% to 27.8% | Within interval |

**All eight payers are predicted below their observed rate**, by 0.3 to 2.8
points, so on this split the scores run low overall. Northgate Mutual, Meridian
Health Plan and Semora Medicare Advantage also fall outside the observed
interval. An interval treats claims as independent, eight comparisons can
produce a miss by chance, and a matching average can hide errors at high or low
scores. The same figures are on the Risk page and are recomputed by
`python -m ml.train`.

## Limitations
- Trained and evaluated on **synthetic** data with known, hand-designed denial
  drivers. These metrics say nothing about performance on real claims; real
  deployment would require real training data, recalibration and governance.
- Logistic regression cannot capture interactions beyond the encoded ones.
- Explanations describe associations, not causes.
- The 16-18% dataset denial rate is at the high end of industry anecdotes by design.

## Fairness / responsible use
Features include coarse age bands and plan types. No protected-class outcomes
exist in synthetic data; a real deployment would need subgroup calibration
checks and a human-in-the-loop policy before any denial-related action.
