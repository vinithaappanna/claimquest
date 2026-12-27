"""What-if simulator for operational interventions.

Applies user-chosen reduction percentages per denial category to the current
baseline. Recovery rate and processing-time translation are explicit,
documented assumptions (see docs/product/assumptions.md), not hidden magic.
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from . import analytics

RECOVERY_RATE = 0.65  # documented assumption: share of expected paid amounts actually collected after intervention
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

    # Amount basis: root_causes() prices each denied claim with the paid ratio of
    # its own procedure category (paid / billed on paid claims), times the
    # recovery rate. The simulator scales that same figure, so a 100% scenario
    # matches Denial Analytics. Billed charges are not collectible revenue.
    avoided_denials = 0.0
    avoided_billed = 0.0
    collectible = 0.0
    per_category = []
    for r in roots:
        pct = float(reductions.get(r["category"], 0.0))
        avoided = r["denied"] * pct
        billed = r["charges_at_stake"] * pct
        modeled = r["est_recoverable"] * pct
        avoided_denials += avoided
        avoided_billed += billed
        collectible += modeled
        per_category.append(
            {
                "category": r["category"],
                "recorded_denials": r["denied"],
                "reduction_applied": pct,
                "denials_avoided": round(avoided, 1),
                "avoided_billed_charges": round(billed, 2),
                "modeled_collectible": round(modeled, 2),
            }
        )

    new_denied = kpi["denied"] - avoided_denials
    new_rate = new_denied / decided if decided else 0
    overall_reduction = avoided_denials / kpi["denied"] if kpi["denied"] else 0
    new_days = kpi["avg_processing_days"] * (1 - ELASTICITY_DAYS * overall_reduction)

    applied = [f"{int(p * 100)}% fewer {c.lower()} denials" for c, p in reductions.items() if p > 0]
    narrative = (
        f"Hypothetical scenario: applying {', '.join(applied) if applied else 'no changes'} would avoid an estimated "
        f"{avoided_denials:,.0f} denials per 24-month period, with a modeled collectible amount of about ${collectible:,.0f} "
        f"(historical paid-amount basis at the {RECOVERY_RATE:.0%} recovery assumption - not billed charges), moving the "
        f"denial rate from {kpi['denial_rate']:.1%} to {new_rate:.1%}. Average processing time improves to "
        f"{new_days:.1f} days (from {kpi['avg_processing_days']}). These are scenario estimates, not realized revenue."
    )

    return {
        "assumptions": {
            "recovery_rate": RECOVERY_RATE,
            "processing_day_elasticity": ELASTICITY_DAYS,
            "amount_basis": "historical paid ratio of each denied claim's procedure category (never billed charges)",
            "note": "Hypothetical scenario estimates, not realized revenue. Amounts scale the current 24-month "
                    "synthetic baseline linearly from historical paid amounts at the documented recovery assumption; "
                    "real results depend on contracts, timely filing and appeal outcomes. Reductions in "
                    "medical-necessity denials mean better documentation and prior-authorization workflow: no "
                    "scenario restricts care, and no claim is auto-denied or auto-approved; every coverage decision "
                    "stays with humans.",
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
            "avoided_billed_charges": round(avoided_billed, 2),
            "modeled_collectible": round(collectible, 2),
        },
        "per_category": per_category,
        "impact_table": [
            {"metric": "Denied claims", "baseline": f"{kpi['denied']:,}", "projected": f"{new_denied:,.0f}"},
            {"metric": "Denial rate", "baseline": f"{kpi['denial_rate']:.1%}", "projected": f"{new_rate:.1%}"},
            {"metric": "Modeled collectible (hypothetical)", "baseline": "-", "projected": f"${collectible:,.0f}"},
            {"metric": "Avg processing days", "baseline": f"{kpi['avg_processing_days']}", "projected": f"{new_days:.1f}"},
        ],
        "narrative": narrative,
    }
