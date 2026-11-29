"""Quality gates pass on the seeded test database."""
from app.db import SessionLocal
from data import validate


def test_all_gates_pass(test_db):
    db = SessionLocal()
    try:
        checks = validate.run_checks(db, min_claims=1000)
        failures = [(n, d) for n, ok, d in checks if not ok]
        assert not failures, f"failing gates: {failures}"
        assert len(checks) >= 15
    finally:
        db.close()


def test_gate_detects_bad_data(test_db):
    """A deliberately corrupted row must fail at least one gate."""
    from sqlalchemy import text

    db = SessionLocal()
    try:
        db.execute(text("UPDATE claims SET paid_amount = 5 WHERE status='denied' AND id = (SELECT min(id) FROM claims WHERE status='denied')"))
        db.commit()
        checks = dict((n, ok) for n, ok, _ in validate.run_checks(db, min_claims=1000))
        assert checks["claims.denied_unpaid"] is False
        db.rollback()
    finally:
        db.close()
