"""Synthetic claims data generator.

Produces a deterministic, internally consistent dataset: claim volume grows
over 24 months with seasonality, denial probability is driven by payer x
procedure x prior-auth x channel interactions, and paid amounts follow
procedure-level contract rates. Deterministic seed => reproducible builds.

No real patient, provider, payer or code data is used. See dictionary.md.
"""
from __future__ import annotations

import math
import random
from datetime import date, datetime, timedelta

from .dimensions import (
    AGE_BAND_WEIGHTS,
    AGE_BANDS,
    DENIAL_REASONS,
    PAYERS,
    PLAN_TYPES,
    PROCEDURES,
    PROVIDER_NAMES,
    SPECIALTIES,
    STATES,
    SUBMISSION_CHANNEL_WEIGHTS,
    SUBMISSION_CHANNELS,
    SYNTHETIC_ACCOUNTS,
    FEATURES_TRACKED,
)

SERVICE_START = date(2024, 12, 1)
SERVICE_MONTHS = 24  # through 2026-11


def _month_add(d: date, months: int) -> date:
    y = d.year + (d.month - 1 + months) // 12
    m = (d.month - 1 + months) % 12 + 1
    return date(y, m, 1)


def month_index(d: date) -> int:
    return (d.year - SERVICE_START.year) * 12 + (d.month - SERVICE_START.month)


def build_members(rng: random.Random, n: int = 9000) -> list[dict]:
    members = []
    for i in range(n):
        members.append(
            {
                "member_ref": f"MBR-{i + 1:06d}",
                "age_band": rng.choices(AGE_BANDS, AGE_BAND_WEIGHTS)[0],
                "gender": rng.choices(["F", "M", "X"], [0.51, 0.48, 0.01])[0],
                "plan_type": rng.choice(PLAN_TYPES),
            }
        )
    return members


def build_providers() -> list[dict]:
    providers = []
    for i, name in enumerate(PROVIDER_NAMES):
        providers.append(
            {
                "npi": f"9{i + 1:09d}"[:10],
                "name": name,
                "specialty": SPECIALTIES[i % len(SPECIALTIES)],
                "state": STATES[i % len(STATES)],
            }
        )
    return providers


def build_procedures() -> list[dict]:
    return [
        {
            "code": code,
            "description": desc,
            "category": cat,
            "typical_charge": charge,
            "prior_auth_likelihood": pa,
            "denial_propensity": dp,
        }
        for code, desc, cat, charge, pa, dp in PROCEDURES
    ]


def build_payers() -> list[dict]:
    return [
        {"name": n, "payer_type": t, "base_denial_rate": d, "avg_processing_days": p}
        for n, t, d, p in PAYERS
    ]


def build_denial_reasons() -> list[dict]:
    return [
        {"code": c, "category": cat, "description": d, "root_cause": rc, "recommended_action": ra}
        for c, cat, d, rc, ra in DENIAL_REASONS
    ]


def _seasonality(month: int) -> float:
    """January and March peaks, summer trough — typical ambulatory pattern."""
    return {1: 1.12, 2: 0.98, 3: 1.10, 4: 1.02, 5: 0.97, 6: 0.92,
            7: 0.88, 8: 0.90, 9: 0.96, 10: 1.05, 11: 1.03, 12: 1.00}[month]


def _denial_probability(payer: dict, proc: dict, prior_auth: int, channel: str,
                        member_plan: str, charge_ratio: float, member_prior_denials: int,
                        scrutiny_mult: float, sloppy_provider: bool) -> float:
    p = payer["base_denial_rate"] * (0.55 + 1.5 * proc["denial_propensity"])
    p *= scrutiny_mult  # payer-specific scrutiny of certain categories
    if sloppy_provider:
        p *= 2.2  # provider with chronically weak documentation
    if prior_auth == 0:
        p *= 1.0 + 3.0 * proc["prior_auth_likelihood"]  # needed auth, skipped it
    if channel == "paper":
        p += 0.035
    elif channel == "portal":
        p += 0.010
    if member_plan == "HMO":
        p += 0.012  # referral friction
    if charge_ratio > 3.0:
        p += 0.08  # unusually high charge triggers review
    p += min(member_prior_denials, 4) * 0.05  # repeat documentation problems
    return min(p, 0.65)


def _pick_denial_reason(rng: random.Random, proc: dict, prior_auth: int) -> dict:
    if prior_auth == 0 and proc["prior_auth_likelihood"] >= 0.5 and rng.random() < 0.55:
        pool = [r for r in DENIAL_REASONS if r[1] == "Authorization"]
    else:
        pool = list(DENIAL_REASONS)
    weights = []
    for r in pool:
        w = 1.0
        if r[1] == "Eligibility":
            w = 1.6
        elif r[1] == "Coding":
            w = 1.3
        elif r[1] == "Timely Filing":
            w = 0.5
        elif r[1] == "Medical Necessity" and proc["denial_propensity"] >= 0.15:
            w = 1.7
        weights.append(w)
    chosen = rng.choices(pool, weights)[0]
    return {"code": chosen[0], "category": chosen[1], "description": chosen[2],
            "root_cause": chosen[3], "recommended_action": chosen[4]}


def generate_claims(n_claims: int, seed: int = 42) -> dict:
    """Return dict of table -> list of row dicts. Deterministic for a seed."""
    rng = random.Random(seed)
    payers = build_payers()
    providers = build_providers()
    procedures = build_procedures()
    denial_reasons = build_denial_reasons()
    members = build_members(rng)

    # Procedures weighted toward high-volume ambulatory codes.
    proc_weights = [1.0 / (1.0 + p["typical_charge"] / 400.0) for p in procedures]
    payer_weights = [0.18, 0.16, 0.14, 0.12, 0.13, 0.11, 0.09, 0.07]

    # Monthly volumes with growth + seasonality, normalized to n_claims.
    raw = []
    for m in range(SERVICE_MONTHS):
        first = _month_add(SERVICE_START, m)
        growth = 1.0 + 0.021 * m
        raw.append(growth * _seasonality(first.month) * (1 + rng.uniform(-0.04, 0.04)))
    total = sum(raw)
    monthly = [max(1, round(n_claims * r / total)) for r in raw]
    monthly[-1] += n_claims - sum(monthly)

    # Entity-level policies are properties of the payers/providers, not of the
    # claim sample: they are drawn from a FIXED structural seed so a different
    # data seed yields an independent sample of the same world, not a new world.
    struct = random.Random(20241201)
    categories = sorted({p["category"] for p in procedures})
    scrutiny: dict[str, dict[str, float]] = {}
    for payer in payers:
        cats = struct.sample(categories, 2)
        scrutiny[payer["name"]] = {c: struct.uniform(2.5, 4.0) for c in cats}

    # A handful of providers have chronically weak documentation practices.
    sloppy_npis = set(struct.sample([p["npi"] for p in providers], 6))

    claims, events = [], []
    claim_seq = 0
    member_denials: dict[str, int] = {}
    for m, count in enumerate(monthly):
        first = _month_add(SERVICE_START, m)
        if m == SERVICE_MONTHS - 1:
            last_day = 28  # partial final month of the data window
        else:
            nxt = _month_add(first, 1)
            last_day = (nxt - timedelta(days=1)).day
        for _ in range(count):
            claim_seq += 1
            payer = rng.choices(payers, payer_weights)[0]
            proc = rng.choices(procedures, proc_weights)[0]
            provider = rng.choice(providers)
            member = rng.choice(members)
            day = rng.randint(1, last_day)
            service = date(first.year, first.month, min(day, 28))
            received = service + timedelta(days=min(rng.expovariate(1 / 3.0) + 0.5, 20))

            needs_auth = rng.random() < proc["prior_auth_likelihood"]
            prior_auth = 1 if (needs_auth and rng.random() < 0.82) else (0 if needs_auth else -1)
            channel = rng.choices(SUBMISSION_CHANNELS, SUBMISSION_CHANNEL_WEIGHTS)[0]

            units = rng.choice([1, 1, 1, 1, 2, 2, 3])
            charge = round(proc["typical_charge"] * rng.uniform(0.82, 1.28) * units, 2)

            denied = rng.random() < _denial_probability(
                payer, proc, prior_auth, channel, member["plan_type"],
                charge_ratio=charge / (proc["typical_charge"] * units),
                member_prior_denials=member_denials.get(member["member_ref"], 0),
                scrutiny_mult=scrutiny[payer["name"]].get(proc["category"], 1.0),
                sloppy_provider=provider["npi"] in sloppy_npis,
            )
            if denied:
                member_denials[member["member_ref"]] = member_denials.get(member["member_ref"], 0) + 1
            # Recent claims may still be in process.
            is_recent = service >= date(2026, 11, 12)
            pending = is_recent and rng.random() < 0.35
            if pending:
                status, paid, reason, processed = "pending", 0.0, None, None
            elif denied:
                status, processed = "denied", received + timedelta(days=max(2, rng.gauss(payer["avg_processing_days"], 3)))
                paid, reason = 0.0, _pick_denial_reason(rng, proc, prior_auth)
            else:
                status = "paid"
                processed = received + timedelta(days=max(2, rng.gauss(payer["avg_processing_days"], 3)))
                paid = round(charge * rng.uniform(0.62, 0.97), 2)
                reason = None

            claims.append(
                {
                    "claim_number": f"CLM-{service:%Y%m}-{claim_seq:06d}",
                    "member_ref": member["member_ref"],
                    "provider_npi": provider["npi"],
                    "payer_name": payer["name"],
                    "procedure_code": proc["code"],
                    "service_date": service,
                    "received_date": received,
                    "processed_date": processed,
                    "charge_amount": charge,
                    "paid_amount": paid,
                    "status": status,
                    "denial_reason_code": reason["code"] if reason else None,
                    "submission_channel": channel,
                    "prior_auth_obtained": prior_auth,
                    "units": units,
                }
            )
            events.append((claim_seq - 1, "submitted", service, "Claim submitted to payer"))
            events.append((claim_seq - 1, "received", received, "Accepted by payer clearinghouse"))
            if processed:
                events.append((claim_seq - 1, f"adjudicated_{'denied' if status == 'denied' else 'paid'}",
                               processed, "Payer adjudication complete"))

    return {
        "payers": payers,
        "providers": providers,
        "procedures": procedures,
        "denial_reasons": denial_reasons,
        "members": members,
        "claims": claims,
        "claim_events": events,
    }


def generate_product_events(rng_seed: int = 7, months: int = 6) -> list[dict]:
    """Synthetic product telemetry for the insights page.

    Fictional users at fictional accounts. Adoption pattern: dashboard is the
    most-used feature, assistant is newer and growing.
    """
    rng = random.Random(rng_seed)
    features = ["dashboard", "claims_explorer", "denial_analytics", "risk_predictions",
                "simulator", "assistant", "insights"]
    base_weight = [1.00, 0.62, 0.48, 0.40, 0.22, 0.15, 0.12]
    growth = [0.01, 0.02, 0.03, 0.05, 0.07, 0.16, 0.04]  # assistant adoption grows fastest
    events = []
    end = datetime(2026, 11, 29)
    users = [f"USR-{i:04d}" for i in range(1, 181)]
    tenure = {u: rng.randint(10, 180) for u in users}
    for u in users:
        account = rng.choice(SYNTHETIC_ACCOUNTS)
        active_days = rng.randint(8, 26)
        for _ in range(active_days):
            days_ago = rng.randint(0, min(tenure[u], months * 30))
            day = end - timedelta(days=days_ago)
            month_age = days_ago / 30.0
            weights = [w * (1 + g * (months - month_age)) for w, g in zip(base_weight, growth)]
            for feature in rng.sample(features, k=rng.randint(1, 3)):
                if rng.random() < weights[features.index(feature)] * 0.8:
                    events.append(
                        {
                            "user_ref": u,
                            "account_name": account,
                            "feature": feature,
                            "event": "view" if rng.random() < 0.7 else "action",
                            "occurred_at": day.replace(
                                hour=rng.randint(7, 18), minute=rng.randint(0, 59)),
                        }
                    )
    events.sort(key=lambda e: e["occurred_at"])
    return events
