"""Seed the database with synthetic data and run quality gates.

Usage:
    python -m scripts.seed                  # uses SEED_CLAIMS (default 52000)
    python -m scripts.seed --claims 5000    # smaller dataset for tests/CI
    python -m scripts.seed --force          # wipe and reseed
"""
from __future__ import annotations

import argparse

from sqlalchemy import func, text

from app import config
from app.db import SessionLocal
from app.models import (
    Claim,
    ClaimEvent,
    DenialReason,
    Member,
    Payer,
    Prediction,
    Procedure,
    ProductEvent,
    Provider,
)
from data import generate, validate


def seed(n_claims: int, seed_value: int, force: bool = False) -> dict:
    db = SessionLocal()
    try:
        existing = db.scalar(func.count(Claim.id)) or 0
        if existing and not force:
            print(f"database already holds {existing} claims; use --force to reseed")
            return {"claims": existing, "seeded": False}
        if existing and force:
            for table in [Prediction, ClaimEvent, Claim, ProductEvent, Member, Provider, Procedure, DenialReason, Payer]:
                db.query(table).delete()
            db.commit()

        data = generate.generate_claims(n_claims, seed=seed_value)

        payer_ids, provider_ids, proc_ids, reason_ids, member_ids = {}, {}, {}, {}, {}
        for row in data["payers"]:
            obj = Payer(**row)
            db.add(obj)
            db.flush()
            payer_ids[row["name"]] = obj.id
        for row in data["providers"]:
            obj = Provider(**row)
            db.add(obj)
            db.flush()
            provider_ids[row["npi"]] = obj.id
        for row in data["procedures"]:
            obj = Procedure(**row)
            db.add(obj)
            db.flush()
            proc_ids[row["code"]] = obj.id
        for row in data["denial_reasons"]:
            obj = DenialReason(**row)
            db.add(obj)
            db.flush()
            reason_ids[row["code"]] = obj.id
        for row in data["members"]:
            obj = Member(**row)
            db.add(obj)
            db.flush()
            member_ids[row["member_ref"]] = obj.id

        claim_pk_by_seq: list[int] = []
        batch = []
        for row in data["claims"]:
            batch.append(
                Claim(
                    claim_number=row["claim_number"],
                    member_id=member_ids[row["member_ref"]],
                    provider_id=provider_ids[row["provider_npi"]],
                    payer_id=payer_ids[row["payer_name"]],
                    procedure_id=proc_ids[row["procedure_code"]],
                    service_date=row["service_date"],
                    received_date=row["received_date"],
                    processed_date=row["processed_date"],
                    charge_amount=row["charge_amount"],
                    paid_amount=row["paid_amount"],
                    status=row["status"],
                    denial_reason_id=reason_ids.get(row["denial_reason_code"]),
                    submission_channel=row["submission_channel"],
                    prior_auth_obtained=row["prior_auth_obtained"],
                    units=row["units"],
                )
            )
            if len(batch) >= 2000:
                db.add_all(batch)
                db.flush()
                claim_pk_by_seq.extend(c.id for c in batch)
                batch = []
        if batch:
            db.add_all(batch)
            db.flush()
            claim_pk_by_seq.extend(c.id for c in batch)

        event_batch = [
            ClaimEvent(claim_id=claim_pk_by_seq[idx], event_type=et, event_date=d, note=note)
            for idx, et, d, note in data["claim_events"]
        ]
        for i in range(0, len(event_batch), 5000):
            db.add_all(event_batch[i : i + 5000])
            db.flush()

        for row in generate.generate_product_events():
            db.add(ProductEvent(**row))
        db.commit()

        validate.run_all(db, min_claims=min(1000, n_claims))
        total = db.scalar(func.count(Claim.id))
        print(f"seeded {total} claims, {len(data['claim_events'])} claim events, product telemetry included")
        return {"claims": total, "seeded": True}
    finally:
        db.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--claims", type=int, default=config.SEED_CLAIMS)
    parser.add_argument("--seed", type=int, default=config.SEED_RANDOM_SEED)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    seed(args.claims, args.seed, force=args.force)


if __name__ == "__main__":
    main()
