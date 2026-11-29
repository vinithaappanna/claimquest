"""Data quality gates for the synthetic dataset.

Each check returns (name, passed, detail). `run_all` raises SystemExit(1) if
any gate fails so pipelines and CI stop on bad data.
"""
from __future__ import annotations

from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.models import Claim, DenialReason, Member, Payer, Procedure, Provider


def run_checks(db: Session, min_claims: int = 1000) -> list[tuple[str, bool, str]]:
    checks: list[tuple[str, bool, str]] = []

    def add(name: str, passed: bool, detail: str):
        checks.append((name, bool(passed), detail))

    n_claims = db.scalar(func.count(Claim.id)) or 0
    add("claims.volume", n_claims >= min_claims, f"{n_claims} claims (min {min_claims})")

    for table, col, label in [
        (Payer, Payer.id, "payers"), (Provider, Provider.id, "providers"),
        (Procedure, Procedure.id, "procedures"), (DenialReason, DenialReason.id, "denial_reasons"),
        (Member, Member.id, "members"),
    ]:
        n = db.scalar(func.count(col)) or 0
        add(f"{label}.populated", n > 0, f"{n} rows")

    orphans = db.scalar(
        text(
            "SELECT count(*) FROM claims c LEFT JOIN payers p ON p.id=c.payer_id "
            "LEFT JOIN providers pr ON pr.id=c.provider_id "
            "LEFT JOIN procedures pc ON pc.id=c.procedure_id "
            "LEFT JOIN members m ON m.id=c.member_id "
            "WHERE p.id IS NULL OR pr.id IS NULL OR pc.id IS NULL OR m.id IS NULL"
        )
    )
    add("claims.referential_integrity", orphans == 0, f"{orphans} orphan claims")

    bad = db.scalar(text("SELECT count(*) FROM claims WHERE charge_amount <= 0"))
    add("claims.charge_positive", bad == 0, f"{bad} non-positive charges")

    bad = db.scalar(text("SELECT count(*) FROM claims WHERE paid_amount < 0 OR paid_amount > charge_amount"))
    add("claims.paid_within_charge", bad == 0, f"{bad} out of range")

    bad = db.scalar(text("SELECT count(*) FROM claims WHERE status='denied' AND paid_amount <> 0"))
    add("claims.denied_unpaid", bad == 0, f"{bad} denied claims with payment")

    bad = db.scalar(text("SELECT count(*) FROM claims WHERE status='denied' AND denial_reason_id IS NULL"))
    add("claims.denied_have_reason", bad == 0, f"{bad} denied claims missing reason")

    bad = db.scalar(text("SELECT count(*) FROM claims WHERE status <> 'denied' AND denial_reason_id IS NOT NULL"))
    add("claims.nondenied_no_reason", bad == 0, f"{bad} non-denied claims carrying a reason")

    bad = db.scalar(text("SELECT count(*) FROM claims WHERE received_date < service_date"))
    add("claims.date_order", bad == 0, f"{bad} received before service")

    bad = db.scalar(text("SELECT count(*) FROM claims WHERE processed_date IS NOT NULL AND processed_date < received_date"))
    add("claims.processed_after_received", bad == 0, f"{bad} processed before received")

    dupes = db.scalar(text("SELECT count(*) FROM (SELECT claim_number FROM claims GROUP BY 1 HAVING count(*) > 1) d"))
    add("claims.unique_number", dupes == 0, f"{dupes} duplicate claim numbers")

    pending = db.scalar(text("SELECT count(*) FROM claims WHERE status='pending' AND processed_date IS NOT NULL"))
    add("claims.pending_unprocessed", pending == 0, f"{pending} pending claims already processed")

    rates = db.execute(
        text("SELECT status, count(*) FROM claims GROUP BY 1")
    ).all()
    summary = ", ".join(f"{s}: {c}" for s, c in sorted(rates))
    denied = next((c for s, c in rates if s == "denied"), 0)
    decided = n_claims - next((c for s, c in rates if s == "pending"), 0)
    rate = denied / decided if decided else 0
    add("claims.denial_rate_plausible", 0.03 <= rate <= 0.30, f"denial rate {rate:.1%} ({summary})")

    return checks


def run_all(db: Session, min_claims: int = 1000) -> bool:
    checks = run_checks(db, min_claims=min_claims)
    ok = True
    for name, passed, detail in checks:
        print(f"{'PASS' if passed else 'FAIL'}  {name:36s} {detail}")
        ok = ok and passed
    if not ok:
        raise SystemExit(1)
    return True
