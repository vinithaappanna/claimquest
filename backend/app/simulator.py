"""What-if simulator for operational interventions.

Applies user-chosen reduction percentages per denial category to the current
baseline. Recovery rate and processing-time translation are explicit,
documented assumptions (see docs/product/assumptions.md), not hidden magic.
"""
from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.orm import Session

from . import analytics

RECOVERY_RATE = 0.65  # documented assumption: share of avoided denied charges actually collected
ELASTICITY_DAYS = 0.4  # each 10% denial reduction trims avg processing days ~4% (fewer touches)

VALID_CATEGORIES = {
    "Eligibility", "Authorization", "Coding", "Documentation",
    "Timely Filing", "Duplicate", "Medical Necessity", "Coordination of Benefits",
}


def run_simulation(db: Session, payload: dict) -> dict:
    reductions: dict[str, float] = payload.get("reductions", {})
    for cat, pct in reductions.items():
        if cat not in VALID_CATEGORIES:
            raise ValueError(f"unknown denial category: {cat}")
        if not 0 <= float(pct) <= 1:
            raise ValueError(f"reduction for {cat} must be between 0 and 1")

    kpi = analytics.kpi_summary(db)
    roots = analytics.root_causes(db)
    decided = kpi["claims"] - kpi["pending"]

    avoided_denials = 0.0
    avoided_charges = 0.0
    per_category = []
    for r in roots:
        pct = float(reductions.get(r["category"], 0.0))
        avoided = r["denied"] * pct
        avoided_denials += avoided
        avoided_charges += r["charges_at_stake"] * pct
        per_category.append(
            {
                "category": r["category"],
                "reduction_applied": pct,
                "denials_avoided": round(avoided, 1),
                "revenue_recovered": round(r["charges_at_stake"] * pct * RECOVERY_RATE, 2),
            }
        )

    new_denied = kpi["denied"] - avoided_denials
    new_rate = new_denied / decided if decided else 0
    recovered = avoided_charges * RECOVERY_RATE
    overall_reduction = avoided_denials / kpi["denied"] if kpi["denied"] else 0
    new_days = kpi["avg_processing_days"] * (1 - ELASTICITY_DAYS * overall_reduction)

    applied = [f"{int(p * 100)}% fewer {c.lower()} denials" for c, p in reductions.items() if p > 0]
    narrative = (
        f"Applying {', '.join(applied) if applied else 'no changes'} would avoid an estimated "
        f"{avoided_denials:,.0f} denials per 24-month period, recover about ${recovered:,.0f} "
        f"(at the {RECOVERY_RATE:.0%} recovery assumption), and move the denial rate from "
        f"{kpi['denial_rate']:.1%} to {new_rate:.1%}. Average processing time improves to "
        f"{new_days:.1f} days (from {kpi['avg_processing_days']})."
    )

    return {
        "assumptions": {
            "recovery_rate": RECOVERY_RATE,
            "processing_day_elasticity": ELASTICITY_DAYS,
            "note": "Estimates scale the current 24-month synthetic baseline linearly; real results depend on implementation quality.",
        },
        "baseline": {
            "denied": kpi["denied"],
            "denial_rate": kpi["denial_rate"],
            "avg_processing_days": kpi["avg_processing_days"],
        },
        "projected": {
            "denied": round(new_denied, 1),
            "denial_rate": round(new_rate, 4),
            "avg_processing_days": round(new_days, 1),
            "denials_avoided": round(avoided_denials, 1),
            "revenue_recovered": round(recovered, 2),
        },
        "per_category": per_category,
        "impact_table": [
            {"metric": "Denied claims", "baseline": f"{kpi['denied']:,}", "projected": f"{new_denied:,.0f}"},
            {"metric": "Denial rate", "baseline": f"{kpi['denial_rate']:.1%}", "projected": f"{new_rate:.1%}"},
            {"metric": "Revenue recovered", "baseline": "-", "projected": f"${recovered:,.0f}"},
            {"metric": "Avg processing days", "baseline": f"{kpi['avg_processing_days']}", "projected": f"{new_days:.1f}"},
        ],
        "narrative": narrative,
    }
