"""HTTP API surface. All routes except /api/health and /api/auth/* require a
bearer token from the demo login."""
from __future__ import annotations

import csv
import io
import json
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from . import analytics, appeal, assistant, auth
from .db import get_db
from .simulator import run_simulation

router = APIRouter(prefix="/api")


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=200)


class AssistantContext(BaseModel):
    last_intent: str | None = Field(default=None, max_length=40)
    payer: str | None = Field(default=None, max_length=120)


class AssistantRequest(BaseModel):
    question: str = Field(min_length=3, max_length=1000)
    # Previous turn's intent/entities, echoed back by the client so follow-up
    # questions ("what about Meridian?", "break that down by month") resolve.
    context: AssistantContext | None = None


class SimulatorRequest(BaseModel):
    reductions: dict[str, float] = Field(default_factory=dict)


class WorklistIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    filters: dict = Field(default_factory=dict)


@router.get("/health")
def health():
    return {"status": "ok"}


@router.post("/auth/login")
def login(body: LoginRequest):
    role = auth.check_credentials(body.username, body.password)
    if role is None:
        raise HTTPException(401, "Invalid username or password")
    return {"token": auth.issue_token(body.username, role), "user": {"username": body.username, "role": role}}


@router.get("/auth/me")
def me(user: str = Depends(auth.require_user), role: str = Depends(auth.current_role)):
    return {"username": user, "role": role}


@router.get("/meta/filters")
def meta_filters(db: Session = Depends(get_db), _: str = Depends(auth.require_user)):
    return analytics.filter_meta(db)


@router.get("/dashboard/summary")
def dashboard_summary(
    from_d: date | None = Query(None, alias="from"),
    to_d: date | None = Query(None, alias="to"),
    db: Session = Depends(get_db),
    _: str = Depends(auth.require_user),
):
    if from_d and to_d and from_d > to_d:
        raise HTTPException(400, "from must be on or before to")
    return analytics.kpi_summary(db, from_d, to_d)


@router.get("/dashboard/trend")
def dashboard_trend(db: Session = Depends(get_db), _: str = Depends(auth.require_user)):
    return analytics.monthly_trend(db)


CLAIM_SORTS = {
    "service_date": "c.service_date",
    "charge_amount": "c.charge_amount",
    "paid_amount": "c.paid_amount",
    "risk": "pr.risk_score",
}

def claim_filter_clauses(
    search: str | None,
    status: str | None,
    payer_id: int | None,
    category: str | None,
    from_d: date | None,
    to_d: date | None,
    min_risk: float | None,
    denial_code: str | None = None,
) -> tuple[list[str], dict]:
    clauses, params = [], {}
    if search:
        clauses.append("(c.claim_number ILIKE :q OR pc.code ILIKE :q OR pc.description ILIKE :q OR m.member_ref ILIKE :q)")
        params["q"] = f"%{search}%"
    if status:
        clauses.append("c.status = :status")
        params["status"] = status
    if payer_id:
        clauses.append("c.payer_id = :payer_id")
        params["payer_id"] = payer_id
    if category:
        clauses.append("pc.category = :category")
        params["category"] = category
    if from_d:
        clauses.append("c.service_date >= :from_d")
        params["from_d"] = from_d
    if to_d:
        clauses.append("c.service_date <= :to_d")
        params["to_d"] = to_d
    if min_risk is not None:
        clauses.append("pr.risk_score >= :min_risk")
        params["min_risk"] = min_risk
    if denial_code:
        clauses.append("c.denial_reason_id = (SELECT id FROM denial_reasons WHERE code = :denial_code)")
        params["denial_code"] = denial_code
    return clauses, params


CLAIMS_FROM = """
    FROM claims c
    JOIN payers p ON p.id = c.payer_id
    JOIN providers pv ON pv.id = c.provider_id
    JOIN procedures pc ON pc.id = c.procedure_id
    JOIN members m ON m.id = c.member_id
    LEFT JOIN predictions pr ON pr.claim_id = c.id
"""


def _validate_service_range(from_d: date | None, to_d: date | None) -> None:
    if from_d and to_d and from_d > to_d:
        raise HTTPException(400, "Service date from must be on or before service date to")


@router.get("/claims")
def list_claims(
    search: str | None = Query(None, max_length=80),
    status: Literal["paid", "denied", "pending"] | None = None,
    payer_id: int | None = None,
    category: str | None = Query(None, max_length=60),
    from_d: date | None = Query(None, alias="from"),
    to_d: date | None = Query(None, alias="to"),
    min_risk: float | None = Query(None, ge=0, le=1),
    denial_code: str | None = Query(None, max_length=12),
    sort: str = Query("service_date"),
    order: Literal["asc", "desc"] = "desc",
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    db: Session = Depends(get_db),
    _: str = Depends(auth.require_user),
):
    _validate_service_range(from_d, to_d)
    clauses, params = claim_filter_clauses(search, status, payer_id, category, from_d, to_d, min_risk, denial_code)
    where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    order_col = CLAIM_SORTS.get(sort, "c.service_date")

    base = CLAIMS_FROM + where
    total = db.execute(text(f"SELECT count(*) {base}"), params).scalar()
    rows = db.execute(
        text(
            f"""
            SELECT c.claim_number, c.service_date, c.status, c.charge_amount::float AS charge,
                   c.paid_amount::float AS paid, p.name AS payer, pv.name AS provider,
                   pc.code AS procedure_code, pc.description AS procedure, pc.category,
                   m.member_ref, pr.risk_score, pr.risk_band
            {base}
            ORDER BY {order_col} {order.upper()} NULLS LAST, c.claim_number
            LIMIT :limit OFFSET :offset
            """
        ),
        {**params, "limit": page_size, "offset": (page - 1) * page_size},
    ).all()
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [dict(r._mapping) for r in rows],
    }


EXPORT_ROW_CAP = 10_000  # documented in the UI; keeps exports fast and files manageable


@router.get("/claims/export")
def export_claims(
    search: str | None = Query(None, max_length=80),
    status: Literal["paid", "denied", "pending"] | None = None,
    payer_id: int | None = None,
    category: str | None = Query(None, max_length=60),
    from_d: date | None = Query(None, alias="from"),
    to_d: date | None = Query(None, alias="to"),
    min_risk: float | None = Query(None, ge=0, le=1),
    denial_code: str | None = Query(None, max_length=12),
    db: Session = Depends(get_db),
    actor: str = Depends(auth.require_analyst),
):
    """CSV export of the current explorer filter set. Capped at 10,000 rows
    (documented in the UI); the cap keeps exports fast and files manageable."""
    _validate_service_range(from_d, to_d)
    clauses, params = claim_filter_clauses(search, status, payer_id, category, from_d, to_d, min_risk, denial_code)
    where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
    rows = db.execute(
        text(
            f"""
            SELECT c.claim_number, c.service_date, c.received_date, c.processed_date, c.status,
                   c.charge_amount::float AS charge, c.paid_amount::float AS paid,
                   p.name AS payer, pv.name AS provider,
                   pc.code AS procedure_code, pc.description AS procedure, pc.category,
                   m.member_ref, pr.risk_score, pr.risk_band
            {CLAIMS_FROM}
            {where}
            ORDER BY c.service_date DESC, c.claim_number
            LIMIT :cap
            """
        ),
        {**params, "cap": EXPORT_ROW_CAP},
    ).all()

    applied = {k: v for k, v in {
        "search": search, "status": status, "payer_id": payer_id, "category": category,
        "from": from_d.isoformat() if from_d else None, "to": to_d.isoformat() if to_d else None,
        "min_risk": min_risk, "denial_code": denial_code,
    }.items() if v not in (None, "")}
    _audit(db, actor, "claims.export", {"filters": applied, "rows": len(rows), "capped": len(rows) >= EXPORT_ROW_CAP})

    def generate():
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow([
            "claim_number", "service_date", "received_date", "processed_date", "status",
            "charge_amount", "paid_amount", "payer", "provider", "procedure_code",
            "procedure", "category", "member_ref", "risk_score", "risk_band",
        ])
        yield buf.getvalue()
        for r in rows:
            buf.seek(0); buf.truncate(0)
            writer.writerow([
                r.claim_number, r.service_date, r.received_date, r.processed_date, r.status,
                f"{r.charge:.2f}", f"{(r.paid or 0):.2f}", r.payer, r.provider,
                r.procedure_code, r.procedure, r.category, r.member_ref,
                "" if r.risk_score is None else f"{r.risk_score:.3f}", r.risk_band or "",
            ])
            yield buf.getvalue()

    filename = f"claimquest-claims-{date.today().isoformat()}.csv"
    return StreamingResponse(
        generate(),
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Export-Row-Count": str(len(rows)),
            "X-Export-Capped": "true" if len(rows) >= EXPORT_ROW_CAP else "false",
        },
    )


def _audit(db: Session, actor: str, action: str, detail: dict) -> None:
    """Append one audit row. Only analysts reach write routes, so role is analyst."""
    db.execute(
        text("INSERT INTO audit_log (at, actor, role, action, detail) "
             "VALUES (now() AT TIME ZONE 'UTC', :a, 'analyst', :act, CAST(:d AS jsonb))"),
        {"a": actor, "act": action, "d": json.dumps(detail)},
    )
    db.commit()


WORKLIST_FILTER_KEYS = {"search", "status", "payer_id", "category", "from", "to", "min_risk", "denial_code"}


def _worklist_clauses(filters: dict) -> tuple[list[str], dict]:
    try:
        payer_id = int(filters["payer_id"]) if filters.get("payer_id") not in (None, "") else None
        min_risk = float(filters["min_risk"]) if filters.get("min_risk") not in (None, "") else None
        from_d = date.fromisoformat(str(filters["from"])) if filters.get("from") else None
        to_d = date.fromisoformat(str(filters["to"])) if filters.get("to") else None
    except (ValueError, TypeError):
        raise HTTPException(400, "invalid filter values in worklist")
    status = filters.get("status") or None
    if status not in (None, "paid", "denied", "pending"):
        raise HTTPException(400, "invalid status in worklist")
    if min_risk is not None and not 0 <= min_risk <= 1:
        raise HTTPException(400, "min_risk must be between 0 and 1")
    return claim_filter_clauses(
        filters.get("search") or None, status, payer_id,
        filters.get("category") or None, from_d, to_d, min_risk,
        str(filters["denial_code"])[:12] if filters.get("denial_code") else None,
    )


@router.get("/worklists")
def list_worklists(db: Session = Depends(get_db), _: str = Depends(auth.require_user)):
    rows = db.execute(
        text("SELECT id, name, filters, created_at FROM worklists ORDER BY name")
    ).all()
    items = []
    for r in rows:
        clauses, params = _worklist_clauses(dict(r.filters))
        where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        count = db.execute(text(f"SELECT count(*) {CLAIMS_FROM} {where}"), params).scalar()
        items.append({
            "id": r.id, "name": r.name, "filters": dict(r.filters),
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "claims": count,
        })
    return {"items": items}


@router.post("/worklists", status_code=201)
def create_worklist(body: WorklistIn, db: Session = Depends(get_db), actor: str = Depends(auth.require_analyst)):
    unknown = set(body.filters) - WORKLIST_FILTER_KEYS
    if unknown:
        raise HTTPException(400, f"unknown filter keys: {sorted(unknown)}")
    _, params = _worklist_clauses(body.filters)  # validates values
    _validate_service_range(params.get("from_d"), params.get("to_d"))
    name = body.name.strip()
    exists = db.execute(text("SELECT 1 FROM worklists WHERE lower(name) = lower(:n)"), {"n": name}).scalar()
    if exists:
        raise HTTPException(409, "a worklist with this name already exists")
    row = db.execute(
        text("INSERT INTO worklists (name, filters) VALUES (:n, :f) RETURNING id, created_at"),
        {"n": name, "f": json.dumps(body.filters)},
    ).one()
    db.commit()
    _audit(db, actor, "worklist.create", {"worklist_id": row.id, "name": name, "filters": body.filters})
    return {"id": row.id, "name": name, "filters": body.filters, "created_at": row.created_at.isoformat()}


@router.delete("/worklists/{worklist_id}", status_code=204)
def delete_worklist(worklist_id: int, db: Session = Depends(get_db), actor: str = Depends(auth.require_analyst)):
    old = db.execute(text("SELECT name, filters FROM worklists WHERE id = :i"), {"i": worklist_id}).first()
    res = db.execute(text("DELETE FROM worklists WHERE id = :i"), {"i": worklist_id})
    db.commit()
    if res.rowcount == 0:
        raise HTTPException(404, "worklist not found")
    _audit(db, actor, "worklist.delete", {"worklist_id": worklist_id, "name": old.name if old else None,
                                              "filters": dict(old.filters) if old else {}})


@router.get("/audit")
def audit_log(
    limit: int = Query(50, ge=1, le=200),
    page: int = Query(1, ge=1),
    action: Literal["worklist.create", "worklist.delete", "claims.export"] | None = None,
    db: Session = Depends(get_db),
    _: str = Depends(auth.require_analyst),
):
    """Audit entries, newest first, optionally one action type. Analyst role only."""
    where = "WHERE action = :action" if action else ""
    params = {"action": action} if action else {}
    rows = db.execute(
        text(f"SELECT id, at, actor, role, action, detail FROM audit_log {where} "
             "ORDER BY id DESC LIMIT :n OFFSET :o"),
        {**params, "n": limit, "o": (page - 1) * limit},
    ).all()
    total = db.execute(text(f"SELECT count(*) FROM audit_log {where}"), params).scalar()
    return {
        "total": total,
        "page": page,
        "page_size": limit,
        "items": [
            {"id": r.id, "at": r.at.isoformat(), "actor": r.actor, "role": r.role,
             "action": r.action, "detail": dict(r.detail)}
            for r in rows
        ],
    }


@router.get("/claims/{claim_number}/appeal-draft", response_model=appeal.AppealDraft)
def claim_appeal_draft(
    claim_number: str, db: Session = Depends(get_db), _: str = Depends(auth.require_analyst),
):
    row = db.execute(text("""
        SELECT c.claim_number, c.service_date, c.status, p.name AS payer, dr.code AS denial_code
        FROM claims c
        JOIN payers p ON p.id = c.payer_id
        LEFT JOIN denial_reasons dr ON dr.id = c.denial_reason_id
        WHERE c.claim_number = :cn
    """), {"cn": claim_number}).first()
    if row is None:
        raise HTTPException(404, "Claim not found")
    if not appeal.is_supported(row.status, row.denial_code):
        raise HTTPException(409, "Drafts are available only for supported documentation denials.")
    return appeal.build_draft(row.claim_number, row.service_date, row.payer, row.denial_code)


@router.get("/claims/{claim_number}")
def claim_detail(claim_number: str, db: Session = Depends(get_db), _: str = Depends(auth.require_user)):
    row = db.execute(
        text(
            """
            SELECT c.id, c.claim_number, c.service_date, c.received_date, c.processed_date,
                   c.status, c.charge_amount::float AS charge, c.paid_amount::float AS paid,
                   c.submission_channel, c.prior_auth_obtained, c.units,
                   p.name AS payer, p.payer_type, pv.name AS provider, pv.specialty, pv.state,
                   pc.code AS procedure_code, pc.description AS procedure, pc.category,
                   m.member_ref, m.age_band, m.plan_type,
                   dr.code AS denial_code, dr.description AS denial_description,
                   dr.category AS denial_category, dr.root_cause, dr.recommended_action,
                   pr.risk_score, pr.risk_band, pr.top_factors, pr.model_version
            FROM claims c
            JOIN payers p ON p.id = c.payer_id
            JOIN providers pv ON pv.id = c.provider_id
            JOIN procedures pc ON pc.id = c.procedure_id
            JOIN members m ON m.id = c.member_id
            LEFT JOIN denial_reasons dr ON dr.id = c.denial_reason_id
            LEFT JOIN predictions pr ON pr.claim_id = c.id
            WHERE c.claim_number = :cn
            """
        ),
        {"cn": claim_number},
    ).first()
    if row is None:
        raise HTTPException(404, f"claim {claim_number} not found")
    detail = dict(row._mapping)
    if detail.get("top_factors"):
        detail["top_factors"] = json.loads(detail["top_factors"])
    events = db.execute(
        text("SELECT event_type, event_date, note FROM claim_events WHERE claim_id = :id ORDER BY event_date, id"),
        {"id": detail["id"]},
    ).all()
    detail["events"] = [dict(e._mapping) for e in events]
    detail.pop("id")
    detail["appeal_draft_available"] = appeal.is_supported(detail["status"], detail["denial_code"])
    return detail


@router.get("/payers/scorecard")
def payer_scorecard(db: Session = Depends(get_db), _: str = Depends(auth.require_user)):
    return {"items": analytics.payer_scorecard(db)}


@router.get("/payers/{payer_id}")
def payer_detail(payer_id: int, db: Session = Depends(get_db), _: str = Depends(auth.require_user)):
    detail = analytics.payer_detail(db, payer_id)
    if detail is None:
        raise HTTPException(404, "payer not found")
    return detail


@router.get("/digest/preview")
def digest_preview(
    month: str | None = Query(None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
    db: Session = Depends(get_db),
    _: str = Depends(auth.require_user),
):
    digest = analytics.digest_preview(db, month)
    if digest is None:
        raise HTTPException(404, "No claims in that service month")
    return digest


@router.get("/denials/summary")
def denials_summary(
    payer_id: int | None = Query(None, ge=1),
    from_d: date | None = Query(None, alias="from"),
    to_d: date | None = Query(None, alias="to"),
    db: Session = Depends(get_db),
    _: str = Depends(auth.require_user),
):
    """Denial analytics for an optional payer and inclusive service-date scope."""
    _validate_service_range(from_d, to_d)
    scope = analytics.claim_scope(payer_id, from_d, to_d)
    return {
        "totals": analytics.scope_totals(db, payer_id, from_d, to_d),
        "by_reason": analytics.denials_by_reason(db, limit=100, scope=scope),  # every reason, so rows add up
        "by_payer": analytics.denials_by_payer(db, scope),
        "by_category": analytics.denials_by_category(db, scope),
        "root_causes": analytics.root_causes(db, scope),
        "trend": analytics.denial_trend(db, scope),
    }


@router.get("/predictions/summary")
def predictions_summary(db: Session = Depends(get_db), _: str = Depends(auth.require_user)):
    import os

    from . import config

    metrics = {}
    path = os.path.join(config.MODEL_DIR, "metrics.json")
    if os.path.exists(path):
        with open(path) as fh:
            metrics = json.load(fh)
    bands = db.execute(
        text("SELECT risk_band, count(*) FROM predictions GROUP BY risk_band")
    ).all()
    scored = db.execute(text("SELECT count(*) FROM predictions")).scalar() or 0
    high_value = db.execute(
        text(
            """
            SELECT count(*) AS n, COALESCE(sum(c.charge_amount), 0)::float AS charges
            FROM predictions pr JOIN claims c ON c.id = pr.claim_id
            WHERE pr.risk_band = 'high' AND c.status = 'pending'
            """
        )
    ).one()
    return {
        "metrics": metrics,
        "scored_claims": scored,
        "band_distribution": {b.risk_band: b.count for b in bands},
        # Actionable queue = pending claims only. Adjudicated claims (paid/denied)
        # are scored retrospectively and must not be presented as an open worklist.
        "open_high_risk": {"count": high_value.n, "charges_at_risk": high_value.charges},
    }


@router.get("/predictions/threshold")
def predictions_threshold(
    threshold: float = Query(0.25, ge=0.05, le=0.6),
    db: Session = Depends(get_db),
    _: str = Depends(auth.require_user),
):
    """Threshold what-if: workload on the open (pending) queue plus the
    development-split precision/recall trade-off at the nearest curve point.
    Accuracy numbers come from the development split, never the holdout."""
    import os

    from . import config

    path = os.path.join(config.MODEL_DIR, "metrics.json")
    curve = []
    if os.path.exists(path):
        with open(path) as fh:
            curve = json.load(fh).get("dev_threshold_curve", [])
    if not curve:
        raise HTTPException(503, "threshold curve unavailable; retrain the model")
    point = min(curve, key=lambda c: abs(c["threshold"] - threshold))
    row = db.execute(
        text(
            """
            SELECT count(*) AS n, COALESCE(sum(c.charge_amount), 0)::float AS charges
            FROM predictions pr JOIN claims c ON c.id = pr.claim_id
            WHERE c.status = 'pending' AND pr.risk_score >= :t
            """
        ),
        {"t": point["threshold"]},
    ).one()
    pending = db.execute(text("SELECT count(*) FROM claims WHERE status = 'pending'")).scalar() or 0
    return {
        "applied_threshold": point["threshold"],
        "open_queue": {
            "flagged": row.n, "pending_total": pending,
            "flagged_share": round(row.n / pending, 4) if pending else 0,
            "billed_charges": row.charges,
        },
        "development_split": point,
        "basis": "development split (seed-42 temporal); holdout metrics are reported separately and not used for threshold choice",
    }


@router.get("/predictions/high-risk")
def high_risk(
    limit: int = Query(20, ge=1, le=100),
    scope: Literal["open", "history"] = "open",
    page: int = Query(1, ge=1, le=100000),
    payer_id: int | None = Query(None, ge=1),
    min_risk: float | None = Query(None, ge=0, le=1),
    db: Session = Depends(get_db),
    _: str = Depends(auth.require_user),
):
    # History remains illustrative and does not accept actionable queue filters.
    if scope == "history" and (payer_id is not None or min_risk is not None):
        raise HTTPException(422, "Payer and threshold filters apply only to the open queue")
    clauses = ["c.status = 'pending'" if scope == "open" else "c.status <> 'pending'"]
    params = {}
    if payer_id is not None:
        clauses.append("c.payer_id = :payer_id")
        params["payer_id"] = payer_id
    if min_risk is not None:
        clauses.append("pr.risk_score >= :min_risk")
        params["min_risk"] = min_risk
    base = f"""
        FROM predictions pr JOIN claims c ON c.id = pr.claim_id
        JOIN payers p ON p.id = c.payer_id
        JOIN procedures pc ON pc.id = c.procedure_id
        WHERE {' AND '.join(clauses)}
    """
    total = db.execute(text(f"SELECT count(*) {base}"), params).scalar_one()
    rows = db.execute(
        text(f"""
            SELECT c.claim_number, c.service_date, c.status, c.charge_amount::float AS charge,
                   p.name AS payer, pc.description AS procedure, pr.risk_score, pr.risk_band, pr.top_factors
            {base}
            ORDER BY pr.risk_score DESC, c.claim_number ASC
            LIMIT :lim OFFSET :offset
        """),
        {**params, "lim": limit, "offset": (page - 1) * limit},
    ).all()
    items = []
    for r in rows:
        d = dict(r._mapping)
        d["top_factors"] = json.loads(d["top_factors"]) if d["top_factors"] else []
        items.append(d)
    return {"items": items, "total": total, "page": page, "page_size": limit}


@router.post("/simulator")
def simulator(body: SimulatorRequest, db: Session = Depends(get_db), _: str = Depends(auth.require_user)):
    try:
        return run_simulation(db, body.model_dump())
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@router.get("/assistant/suggestions")
def assistant_suggestions(_: str = Depends(auth.require_user)):
    return {"questions": assistant.SUGGESTED_QUESTIONS}


@router.post("/assistant")
def assistant_ask(body: AssistantRequest, db: Session = Depends(get_db), _: str = Depends(auth.require_user)):
    context = body.context.model_dump() if body.context else None
    return assistant.answer(db, body.question, context)


@router.get("/insights")
def insights(db: Session = Depends(get_db), _: str = Depends(auth.require_user)):
    product = analytics.product_insights(db)
    kpi = analytics.kpi_summary(db)
    return {
        "product": product,
        "business": {
            "denial_rate": kpi["denial_rate"],
            "denial_rate_delta": kpi["deltas"].get("denial_rate"),
            "total_paid": kpi["total_paid"],
            "avg_processing_days": kpi["avg_processing_days"],
            "avg_processing_delta": kpi["deltas"].get("avg_processing_days"),
        },
        "note": "Usage telemetry is synthetic, generated to demonstrate the insights capability.",
    }
