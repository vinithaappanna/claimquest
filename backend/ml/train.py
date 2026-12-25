"""Train and evaluate the denial-risk model, then score open claims.

Logistic regression is a deliberate choice: calibrated probabilities and
per-claim factor explanations (coefficient x value contributions) matter more
for a revenue-cycle workflow than a small AUC gain from an opaque model.
Evaluation uses a temporal split (last 3 months = test), matching how the
model would really be used. Metrics: precision, recall, F1, ROC-AUC, PR-AUC.

Usage: python -m ml.train
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sqlalchemy import text

from app import config
from app.db import SessionLocal
from ml.features import (
    CATEGORICAL,
    NUMERIC,
    add_target_encodings,
    load_claims_frame,
    load_independent_frame,
    temporal_split,
)

MODEL_VERSION = "denial-lr-v1"


def build_pipeline() -> Pipeline:
    pre = ColumnTransformer(
        [
            ("cat", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL),
            ("num", StandardScaler(), NUMERIC),
        ]
    )
    return Pipeline(
        [
            ("pre", pre),
            ("clf", LogisticRegression(max_iter=1000, C=1.0)),
        ]
    )


def feature_names(pipe: Pipeline) -> list[str]:
    pre: ColumnTransformer = pipe.named_steps["pre"]
    cat_names = list(pre.named_transformers_["cat"].get_feature_names_out(CATEGORICAL))
    return cat_names + NUMERIC


def _column_labels(names: list[str]) -> np.ndarray:
    """Map each transformed column to a stable group label."""
    labels = []
    for name in names:
        if name.startswith("payer_name_"):
            labels.append("Payer: " + name.replace("payer_name_", ""))
        elif name.startswith("category_"):
            labels.append("Procedure category: " + name.replace("category_", ""))
        elif name.startswith("submission_channel_"):
            labels.append("Channel: " + name.replace("submission_channel_", ""))
        elif name.startswith("plan_type_"):
            labels.append("Plan type: " + name.replace("plan_type_", ""))
        elif name.startswith("age_band_"):
            labels.append("Member age band: " + name.replace("age_band_", ""))
        elif name in ("prior_auth_obtained", "auth_gap"):
            labels.append("Prior authorization not obtained")
        elif name in ("charge_amount", "log_charge"):
            labels.append("Charge amount")
        elif name == "payer_denial_rate_te":
            labels.append("Payer's historical denial rate")
        elif name == "category_denial_rate_te":
            labels.append("Category's historical denial rate")
        elif name == "procedure_denial_rate_te":
            labels.append("Procedure's historical denial rate")
        elif name == "payer_category_denial_rate_te":
            labels.append("Payer scrutiny of this category")
        elif name == "member_denial_rate_te":
            labels.append("Member's claim history")
        elif name == "provider_denial_rate_te":
            labels.append("Provider's documentation track record")
        elif name == "days_to_receive":
            labels.append("Days from service to submission")
        elif name == "service_month":
            labels.append("Service month")
        else:
            labels.append(name.replace("_", " "))
    return np.array(labels)


def top_factors_batch(pipe: Pipeline, df: pd.DataFrame, k: int = 3) -> list[list[dict]]:
    """Vectorized per-claim explanations: coefficient x transformed value,
    grouped to human-readable factors. Positive = pushes toward denial."""
    pre: ColumnTransformer = pipe.named_steps["pre"]
    clf: LogisticRegression = pipe.named_steps["clf"]
    xt = pre.transform(df)
    contrib = np.asarray(xt.multiply(clf.coef_[0]).todense()) if hasattr(xt, "multiply") else xt * clf.coef_[0]
    labels = _column_labels(feature_names(pipe))
    unique_labels, inverse = np.unique(labels, return_inverse=True)
    n_groups = len(unique_labels)
    group_mat = np.zeros((contrib.shape[1], n_groups))
    group_mat[np.arange(contrib.shape[1]), inverse] = 1.0
    grouped = contrib @ group_mat
    results: list[list[dict]] = []
    charges = df["charge_amount"].to_numpy() if "charge_amount" in df else None
    for i in range(grouped.shape[0]):
        row_vals = grouped[i]
        top_idx = np.argpartition(-row_vals, min(k, n_groups - 1))[:k]
        top_idx = top_idx[np.argsort(-row_vals[top_idx])]
        factors = []
        for gi in top_idx:
            val = float(row_vals[gi])
            if val == 0:
                continue
            label = str(unique_labels[gi])
            if label == "Charge amount" and charges is not None:
                label = f"Charge amount ${charges[i]:,.0f}"
            factors.append({"factor": label,
                            "direction": "raises risk" if val > 0 else "lowers risk",
                            "weight": round(abs(val), 3)})
        if not factors:
            factors = [{"factor": "No dominant factor; close to the dataset average profile",
                        "direction": "neutral", "weight": 0.0}]
        results.append(factors)
    return results


def risk_band(score: float, threshold: float = 0.2) -> str:
    if score >= threshold:
        return "high"
    if score >= threshold * 0.55:
        return "medium"
    return "low"


INDEPENDENT_EVAL_SEED = 90210


def _classification_metrics(y: np.ndarray, proba: np.ndarray, threshold: float) -> dict:
    pred = (proba >= threshold).astype(int)
    tn, fp, fn, tp = confusion_matrix(y, pred).ravel()
    return {
        "positive_rate": round(float(y.mean()), 4),
        "precision": round(float(precision_score(y, pred)), 4),
        "recall": round(float(recall_score(y, pred)), 4),
        "f1": round(float(f1_score(y, pred)), 4),
        "roc_auc": round(float(roc_auc_score(y, proba)), 4),
        "pr_auc": round(float(average_precision_score(y, proba)), 4),
        "confusion_matrix": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
    }


def payer_calibration(payers, y: np.ndarray, proba: np.ndarray) -> list[dict]:
    """Mean predicted risk vs observed denial rate per payer, with a 95% Wilson
    interval on the observed rate. Descriptive only: nothing is recalibrated."""
    z = 1.959964
    payers = np.asarray(payers)
    rows = []
    for name in sorted(set(payers.tolist())):
        mask = payers == name
        n, denied = int(mask.sum()), int(y[mask].sum())
        observed, predicted = denied / n, float(proba[mask].mean())
        centre = (observed + z * z / (2 * n)) / (1 + z * z / n)
        half = z * np.sqrt(observed * (1 - observed) / n + z * z / (4 * n * n)) / (1 + z * z / n)
        low, high = max(0.0, float(centre - half)), min(1.0, float(centre + half))
        rows.append({
            "payer": name, "claims": n, "denied": denied,
            "mean_predicted": round(predicted, 4), "observed_rate": round(observed, 4),
            "observed_low": round(low, 4), "observed_high": round(high, 4),
            "reading": "over" if predicted > high else "under" if predicted < low else "within",
        })
    return rows


def train() -> dict:
    db = SessionLocal()
    try:
        df = load_claims_frame(db, decided_only=True)
        if len(df) < 1000:
            raise SystemExit("not enough decided claims to train; seed first")
        train_df, test_df = temporal_split(df)
        train_df, test_df, te_stats = add_target_encodings(train_df, test_df)

        pipe = build_pipeline()

        # Threshold tuning on the last month of the training window (validation),
        # never on the test window.
        fit_df, valid_df = temporal_split(train_df, test_months=1)
        pipe.fit(fit_df[CATEGORICAL + NUMERIC], fit_df["denied"])
        valid_proba = pipe.predict_proba(valid_df[CATEGORICAL + NUMERIC])[:, 1]
        vy = valid_df["denied"].to_numpy()
        best_t, best_f1 = 0.2, 0.0
        for t in np.arange(0.05, 0.51, 0.025):
            f1 = f1_score(vy, (valid_proba >= t).astype(int))
            if f1 > best_f1:
                best_f1, best_t = f1, float(t)

        # Refit on the full training window with the chosen threshold.
        pipe.fit(train_df[CATEGORICAL + NUMERIC], train_df["denied"])
        # Development metrics on the seed-42 temporal split. The generator was
        # tuned while inspecting this split, so these are development results.
        proba = pipe.predict_proba(test_df[CATEGORICAL + NUMERIC])[:, 1]
        y = test_df["denied"].to_numpy()
        dev = _classification_metrics(y, proba, best_t)

        # Threshold trade-off curve for the Risk page tuner. Computed on the
        # DEVELOPMENT split only (labeled as such in the UI). The holdout is
        # never used to pick or display alternative thresholds.
        curve = []
        for t in np.arange(0.05, 0.6001, 0.025):
            pred = (proba >= t).astype(int)
            flagged = int(pred.sum())
            tp = int(((pred == 1) & (y == 1)).sum())
            prec = tp / flagged if flagged else 0.0
            rec = tp / int(y.sum()) if int(y.sum()) else 0.0
            f1v = 2 * prec * rec / (prec + rec) if (prec + rec) else 0.0
            curve.append({"threshold": round(float(t), 3), "flagged_share": round(flagged / len(y), 4),
                          "precision": round(prec, 4), "recall": round(rec, 4), "f1": round(f1v, 4)})

        # Final evaluation on an independent holdout: a fresh dataset from the
        # FROZEN generator design with a different RNG seed, never inspected
        # during development or threshold tuning.
        ind = load_independent_frame(n_claims=len(df), seed=INDEPENDENT_EVAL_SEED)
        _, ind, _ = add_target_encodings(train_df.copy(), ind)
        ind_proba = pipe.predict_proba(ind[CATEGORICAL + NUMERIC])[:, 1]
        iy = ind["denied"].to_numpy()
        final = _classification_metrics(iy, ind_proba, best_t)

        metrics = {
            "model_version": MODEL_VERSION,
            "trained_at": datetime.now(timezone.utc).isoformat(),
            "train_rows": int(len(train_df)),
            "test_rows": int(len(test_df)),
            "test_window": "last 3 service months of the seed-42 dataset (temporal split)",
            "threshold": round(best_t, 3),
            "positive_rate_test": dev["positive_rate"],
            "precision": dev["precision"],
            "recall": dev["recall"],
            "f1": dev["f1"],
            "roc_auc": dev["roc_auc"],
            "pr_auc": dev["pr_auc"],
            "confusion_matrix": dev["confusion_matrix"],
            "dev_threshold_curve": curve,
            # Development split only, like the curve above.
            "dev_payer_calibration": payer_calibration(test_df["payer_name"], y, proba),
            "independent_holdout": {
                "seed": INDEPENDENT_EVAL_SEED,
                "rows": int(len(ind)),
                **final,
            },
            "evaluation_note": (
                "The synthetic generator was tuned during development while inspecting the seed-42 "
                "temporal split, so top-level metrics are development results only. During the first "
                "independent-seed evaluation, entity-level policies (payer scrutiny assignments, weak-"
                "documentation providers) were found to re-randomize per seed, which tests a policy-"
                "shifted world rather than an independent sample; policies were anchored to entities "
                "via a fixed structural seed (disclosed in docs/ml-model-card.md), and the generator "
                "was then frozen. independent_holdout reports the final evaluation on a fresh claim "
                "sample of the same world from a different RNG seed, not used for any tuning."
            ),
        }

        # Global feature importance from absolute coefficients, grouped per feature.
        names = feature_names(pipe)
        coefs = pipe.named_steps["clf"].coef_[0]
        grouped: dict[str, float] = {}
        for n, c in zip(names, coefs):
            base = n.split("_")[0] if not n.startswith(tuple(CATEGORICAL)) else n
            key = n if n in NUMERIC else "_".join(n.split("_")[:-1]) if n.startswith("age_band") else n.rsplit("_", 1)[0]
            grouped[key] = grouped.get(key, 0.0) + abs(float(c))
        importance = sorted(
            ({"feature": k, "importance": round(v, 4)} for k, v in grouped.items()),
            key=lambda d: -d["importance"],
        )[:10]
        metrics["feature_importance"] = importance

        os.makedirs(config.MODEL_DIR, exist_ok=True)
        joblib.dump({"pipeline": pipe, "te_stats": te_stats, "version": MODEL_VERSION},
                    os.path.join(config.MODEL_DIR, "model.joblib"))
        with open(os.path.join(config.MODEL_DIR, "metrics.json"), "w") as fh:
            json.dump(metrics, fh, indent=2)

        # Score every decided claim (portfolio demo: show risk on the explorer)
        # plus pending claims, using encodings fit on training data.
        full = load_claims_frame(db, decided_only=False)
        _, full, _ = add_target_encodings(train_df.copy(), full)
        full_proba = pipe.predict_proba(full[CATEGORICAL + NUMERIC])[:, 1]
        full["risk_score"] = full_proba
        all_factors = top_factors_batch(pipe, full[CATEGORICAL + NUMERIC].reset_index(drop=True))

        db.execute(text("DELETE FROM predictions"))
        db.commit()
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        records = []
        ids = full["id"].to_numpy()
        scores = full["risk_score"].to_numpy()
        for i in range(len(full)):
            records.append(
                {
                    "claim_id": int(ids[i]),
                    "model_version": MODEL_VERSION,
                    "risk_score": round(float(scores[i]), 4),
                    "risk_band": risk_band(float(scores[i]), best_t),
                    "top_factors": json.dumps(all_factors[i]),
                    "scored_at": now,
                }
            )
            if len(records) >= 5000:
                db.execute(
                    text(
                        "INSERT INTO predictions (claim_id, model_version, risk_score, risk_band, top_factors, scored_at) "
                        "VALUES (:claim_id, :model_version, :risk_score, :risk_band, :top_factors, :scored_at)"
                    ),
                    records,
                )
                db.commit()
                records = []
        if records:
            db.execute(
                text(
                    "INSERT INTO predictions (claim_id, model_version, risk_score, risk_band, top_factors, scored_at) "
                    "VALUES (:claim_id, :model_version, :risk_score, :risk_band, :top_factors, :scored_at)"
                ),
                records,
            )
            db.commit()

        print(json.dumps({k: metrics[k] for k in ["precision", "recall", "f1", "roc_auc", "pr_auc", "train_rows", "test_rows"]}, indent=2))
        print(f"scored {len(full)} claims into predictions table")
        return metrics
    finally:
        db.close()


if __name__ == "__main__":
    train()
