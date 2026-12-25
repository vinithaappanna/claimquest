"""Model evaluation contract: metrics exist, are honest, and predictions cover the data."""
import json
import os

from app import config
from sqlalchemy import text

from app.db import SessionLocal


def test_metrics_file_and_independent_holdout(trained_db):
    path = os.path.join(config.MODEL_DIR, "metrics.json")
    assert os.path.exists(path)
    with open(path) as fh:
        m = json.load(fh)
    for key in ["precision", "recall", "f1", "roc_auc", "pr_auc", "threshold", "independent_holdout"]:
        assert key in m
    assert 0.5 <= m["roc_auc"] <= 1.0
    holdout = m["independent_holdout"]
    assert holdout["seed"] != 42
    assert holdout["rows"] > 1000
    assert 0.5 <= holdout["roc_auc"] <= 1.0
    assert "evaluation_note" in m and "frozen" in m["evaluation_note"]


def test_predictions_cover_all_claims(trained_db):
    db = SessionLocal()
    try:
        claims = db.scalar(text("SELECT count(*) FROM claims"))
        preds = db.scalar(text("SELECT count(*) FROM predictions"))
        assert claims == preds
        bands = {r[0] for r in db.execute(text("SELECT DISTINCT risk_band FROM predictions"))}
        assert bands <= {"low", "medium", "high"}
        scores = db.scalar(text("SELECT count(*) FROM predictions WHERE risk_score < 0 OR risk_score > 1"))
        assert scores == 0
        # every prediction carries at least one human-readable factor
        empty = db.scalar(text("SELECT count(*) FROM predictions WHERE top_factors IN ('[]', '')"))
        assert empty == 0
    finally:
        db.close()


def test_high_risk_enrichment(trained_db):
    """High-band claims should be denied more often than low-band claims."""
    db = SessionLocal()
    try:
        rates = dict(
            db.execute(
                text(
                    "SELECT pr.risk_band, avg((c.status='denied')::int) "
                    "FROM predictions pr JOIN claims c ON c.id=pr.claim_id "
                    "WHERE c.status <> 'pending' GROUP BY 1"
                )
            ).all()
        )
        assert rates["high"] > rates["low"]
    finally:
        db.close()


def test_payer_calibration_counts_and_readings():
    import numpy as np

    from ml.train import payer_calibration

    payers = ["B"] * 100 + ["A"] * 100 + ["C"] * 100
    y = np.array(([1] * 20 + [0] * 80) * 3)
    proba = np.array([0.2] * 100 + [0.6] * 100 + [0.02] * 100)
    rows = payer_calibration(payers, y, proba)
    assert [r["payer"] for r in rows] == ["A", "B", "C"]
    assert [r["reading"] for r in rows] == ["over", "within", "under"]
    for r in rows:
        assert r["claims"] == 100 and r["denied"] == 20 and r["observed_rate"] == 0.2
        assert r["observed_low"] < 0.2 < r["observed_high"]
