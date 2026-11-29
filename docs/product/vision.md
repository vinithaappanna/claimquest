# ClaimQuest: Product Vision and Strategy

## Vision
Revenue-cycle teams lose meaningful revenue to claim denials they only discover
weeks after the fact. ClaimQuest turns raw claims data into a prioritized,
explainable work queue: what is being denied, why, what it costs, and which
operational fix buys the most recovery.

## Problem
- Denials are discovered late (post-adjudication) and worked reactively.
- Denial reasons are heterogeneous; payer reason codes are labels, and the operational causes behind them stay hidden.
- Teams cannot size interventions, so prevention loses to rework every quarter.

## Target customers
Mid-size provider groups and regional health networks (50-500 providers) with
an in-house revenue-cycle team but no data-science staff. Buyer: VP Revenue
Cycle. Users: denial analysts, billing managers, practice administrators.

## Strategy
1. **Wedge**: denial visibility (dashboard + denial analytics) — immediate value
   from data the customer already has.
2. **Differentiation**: explainable prediction. Every risk score carries the
   factors behind it; no black box.
3. **Expansion**: what-if planning (simulator) and natural-language access
   (assistant) move ClaimQuest from reporting to decision support.
4. **Moat over time**: root-cause/action knowledge base refined per customer
   (in this demo, represented by the 16-reason synthetic knowledge base).

## Success measures (see kpi-framework.md)
- Outcome: denial-rate reduction and recovered revenue at customer accounts.
- Product: weekly active users, feature adoption (risk review and simulator),
  assistant answer usefulness.

## Scope guardrails
- Synthetic data only in this repository; no PHI, ever.
- Estimates are labeled with their assumptions; the product never presents a
  projection as a measurement.
