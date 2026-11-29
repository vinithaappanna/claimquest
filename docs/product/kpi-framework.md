# KPI Framework and Experimentation Plan

## North Star
**Recovered revenue per active account per month** — the dollar outcome the
product exists to move. In the demo it is represented by the simulator's
recovered-revenue estimate and the dashboard's reimbursement trend.

## Metric tree

### Outcome metrics (business)
| KPI | Definition | Source in app |
|---|---|---|
| Denial rate | denied / decided claims | Dashboard, Insights |
| Recovered revenue (projected) | avoided denied charges x 65% | Simulator |
| Avg processing days | processed - received | Dashboard, Insights |
| Reimbursement | sum of paid_amount | Dashboard |

### Product metrics (usage, synthetic telemetry)
| KPI | Definition | Source |
|---|---|---|
| WAU | distinct users in trailing 7 days | Insights |
| Feature adoption | distinct users of feature / total | Insights |
| Core funnel | dashboard → explorer → risk → simulator | Insights |
| Assistant growth | monthly distinct assistant users | Insights |

### Guardrail metrics
- Prediction precision must stay above the deny-rate base rate by 1.5x
  (checked on the independent holdout in the model card).
- Assistant fallback rate (LLM failures) — must stay visible, never silent.
- Zero quality-gate failures on every seed (CI enforces).

## Experimentation plan
| # | Hypothesis | Design | Primary metric | Guardrail |
|---|---|---|---|---|
| E1 | Risk-ranked queues beat age-sorted queues | 50/50 user split on default queue sort | % high-risk claims actioned within 2 days | total claims actioned does not drop |
| E2 | Assistant answers with an attached table drive more follow-up exploration | answer ± table variant | explorer sessions per assistant user | answer correctness rating |
| E3 | Showing assumptions next to simulator output increases manager trust | assumptions panel above vs below results | simulator → shared/exported plans | time-to-complete simulation |

In this demo the telemetry is synthetic, so the plan documents the operating
rhythm rather than reporting real experiment results.
