"""Feature construction for the denial-risk model.

Shared between training and scoring so both see identical encodings.
Features are deliberately explainable: payer, procedure category, channel,
prior-auth status, charge level and timing. No leakage: payer/procedure denial
propensities are computed on the training window only (target encoding).
"""
from __future__ import annotations

from datetime import date

import numpy as np
import pandas as pd
from sqlalchemy import text
from sqlalchemy.orm import Session

CATEGORICAL = ["payer_name", "category", "submission_channel", "plan_type", "age_band"]
NUMERIC = ["log_charge", "units", "days_to_receive", "service_month", "prior_auth_obtained",
           "auth_gap", "payer_denial_rate_te", "category_denial_rate_te", "procedure_denial_rate_te",
           "payer_category_denial_rate_te", "member_denial_rate_te", "provider_denial_rate_te"]


def load_claims_frame(db: Session, decided_only: bool = True) -> pd.DataFrame:
    where = "WHERE c.status <> 'pending'" if decided_only else ""
    rows = db.execute(
        text(
            f"""
            SELECT c.id, c.claim_number, c.status, c.charge_amount::float AS charge_amount,
                   c.units, c.submission_channel, c.prior_auth_obtained, c.service_date,
                   c.received_date,
                   p.name AS payer_name, pv.name AS provider_name, pc.code AS procedure_code,
                   pc.category, m.plan_type, m.age_band, m.member_ref
            FROM claims c
            JOIN payers p ON p.id = c.payer_id
            JOIN providers pv ON pv.id = c.provider_id
            JOIN procedures pc ON pc.id = c.procedure_id
            JOIN members m ON m.id = c.member_id
            {where}
            """
        )
    ).all()
    df = pd.DataFrame([dict(r._mapping) for r in rows])
    return derive_features(df)


def derive_features(df: pd.DataFrame) -> pd.DataFrame:
    if df.empty:
        return df
    df["days_to_receive"] = (pd.to_datetime(df["received_date"]) - pd.to_datetime(df["service_date"])).dt.days
    df["service_month"] = pd.to_datetime(df["service_date"]).dt.year * 12 + pd.to_datetime(df["service_date"]).dt.month
    df["log_charge"] = np.log1p(df["charge_amount"].astype(float))
    df["auth_gap"] = (df["prior_auth_obtained"] == 0).astype(float)
    df["payer_category"] = df["payer_name"] + " | " + df["category"]
    df["denied"] = (df["status"] == "denied").astype(int)
    return df


def load_independent_frame(n_claims: int, seed: int) -> pd.DataFrame:
    """Generate a fully independent dataset (different RNG stream, same frozen
    generator design) for honest final evaluation after development."""
    from data.generate import generate_claims

    data = generate_claims(n_claims, seed=seed)
    providers = {p["npi"]: p for p in data["providers"]}
    procs = {p["code"]: p for p in data["procedures"]}
    members = {m["member_ref"]: m for m in data["members"]}
    rows = []
    for c in data["claims"]:
        if c["status"] == "pending":
            continue
        proc = procs[c["procedure_code"]]
        mem = members[c["member_ref"]]
        rows.append(
            {
                "id": -1,
                "claim_number": c["claim_number"],
                "status": c["status"],
                "charge_amount": float(c["charge_amount"]),
                "units": c["units"],
                "submission_channel": c["submission_channel"],
                "prior_auth_obtained": c["prior_auth_obtained"],
                "service_date": c["service_date"],
                "received_date": c["received_date"],
                "payer_name": c["payer_name"],
                "provider_name": providers[c["provider_npi"]]["name"],
                "procedure_code": proc["code"],
                "category": proc["category"],
                "plan_type": mem["plan_type"],
                "age_band": mem["age_band"],
                "member_ref": mem["member_ref"],
            }
        )
    return derive_features(pd.DataFrame(rows))


def add_target_encodings(train: pd.DataFrame, other: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    """Smoothed target encoding fit on the training window only (no leakage)."""
    global_rate = train["denied"].mean() if len(train) else 0.1
    stats: dict[str, dict] = {"global_rate": float(global_rate)}

    def encode(col: str, out_col: str, smoothing: int = 40):
        agg = train.groupby(col)["denied"].agg(["sum", "count"])
        enc = (agg["sum"] + global_rate * smoothing) / (agg["count"] + smoothing)
        stats[out_col] = enc.to_dict()
        for df in (train, other):
            df[out_col] = df[col].map(enc).fillna(global_rate).astype(float)

    encode("payer_name", "payer_denial_rate_te")
    encode("category", "category_denial_rate_te")
    encode("procedure_code", "procedure_denial_rate_te", smoothing=25)
    encode("payer_category", "payer_category_denial_rate_te", smoothing=60)
    encode("member_ref", "member_denial_rate_te", smoothing=15)
    encode("provider_name", "provider_denial_rate_te", smoothing=40)
    return train, other, stats


def temporal_split(df: pd.DataFrame, test_months: int = 3) -> tuple[pd.DataFrame, pd.DataFrame]:
    cutoff = df["service_month"].max() - test_months + 1
    return df[df["service_month"] < cutoff].copy(), df[df["service_month"] >= cutoff].copy()
