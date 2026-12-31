"""Shared analytical queries used by the API, assistant and simulator.

Everything here is computed from the database at request time, so dashboards
always reflect the seeded data. All values derive from synthetic claims.
"""
from __future__ import annotations

from datetime import date, timedelta

from sqlalchemy import case, func, text
from sqlalchemy.orm import Session

from .models import Claim, DenialReason, Member, Payer, Procedure, ProductEvent, Provider


def claim_scope(payer_id: int | None = None, from_d: date | None = None,
                to_d: date | None = None) -> tuple[str, dict]:
    """SQL conditions (on claims aliased ``c``) for a payer / service-date scope.
    Returns ``("", {})`` when unscoped, so existing callers are unchanged."""
    sql, params = "", {}
    if payer_id is not None:
        sql += " AND c.payer_id = :scope_payer"
        params["scope_payer"] = payer_id
    if from_d is not None:
        sql += " AND c.service_date >= :scope_from"
        params["scope_from"] = from_d
    if to_d is not None:
        sql += " AND c.service_date <= :scope_to"
        params["scope_to"] = to_d
    return sql, params


def scope_totals(db: Session, payer_id: int | None = None, from_d: date | None = None,
                 to_d: date | None = None) -> dict:
    scope, params = claim_scope(payer_id, from_d, to_d)
    row = db.execute(
        text(
            f"""
            SELECT count(*) AS claims,
                   count(*) FILTER (WHERE c.status <> 'pending') AS decided,
                   count(*) FILTER (WHERE c.status = 'denied') AS denied,
                   count(*) FILTER (WHERE c.status = 'pending') AS pending
            FROM claims c WHERE true {scope}
            """
        ),
        params,
    ).one()
    return {
        "claims": row.claims, "decided": row.decided, "denied": row.denied, "pending": row.pending,
        "denial_rate": round(row.denied / row.decided, 4) if row.decided else None,
    }


def date_bounds(db: Session) -> tuple[date, date]:
    lo, hi = db.query(func.min(Claim.service_date), func.max(Claim.service_date)).one()
    return lo, hi


def kpi_summary(db: Session, from_d: date | None = None, to_d: date | None = None) -> dict:
    lo, hi = date_bounds(db)
    from_d = from_d or lo
    to_d = to_d or hi
    span_days = (to_d - from_d).days + 1

    def aggregate(f: date, t: date) -> dict:
        row = db.execute(
            text(
                """
                SELECT count(*) AS claims,
                       count(*) FILTER (WHERE status <> 'pending') AS decided,
                       count(*) FILTER (WHERE status = 'denied') AS denied,
                       count(*) FILTER (WHERE status = 'pending') AS pending,
                       COALESCE(sum(charge_amount), 0) AS charges,
                       COALESCE(sum(paid_amount), 0) AS paid,
                       COALESCE(avg(processed_date - received_date)
                                FILTER (WHERE processed_date IS NOT NULL), 0) AS avg_days
                FROM claims WHERE service_date BETWEEN :f AND :t
                """
            ),
            {"f": f, "t": t},
        ).one()
        decided = row.decided or 0
        return {
            "claims": row.claims,
            "denied": row.denied,
            "pending": row.pending,
            "denial_rate": (row.denied / decided) if decided else 0.0,
            "total_charges": float(row.charges),
            "total_paid": float(row.paid),
            "avg_processing_days": round(float(row.avg_days), 1),
        }

    current = aggregate(from_d, to_d)
    prior_to = from_d - timedelta(days=1)
    prior_from = prior_to - timedelta(days=span_days - 1)
    # Compare only against a full prior period of the same length. A window cut
    # off by the start of the data would make growth look larger than it was.
    prior = aggregate(prior_from, prior_to) if prior_from >= lo else None

    def delta(key: str):
        if not prior or not prior.get(key):
            return None
        base = prior[key]
        return round((current[key] - base) / base, 4) if base else None

    return {
        "from": from_d.isoformat(),
        "to": to_d.isoformat(),
        **current,
        "prior_period": {"from": prior_from.isoformat(), "to": prior_to.isoformat(), **prior} if prior else None,
        # A rate moves in percentage points, not percent of itself.
        "denial_rate_change_points": round((current["denial_rate"] - prior["denial_rate"]) * 100, 1)
        if prior and current["claims"] > current["pending"] and prior["claims"] > prior["pending"] else None,
        "deltas": {k: delta(k) for k in ["claims", "denial_rate", "total_paid", "avg_processing_days"]},
    }


def monthly_trend(db: Session, scope: tuple[str, dict] = ("", {})) -> list[dict]:
    rows = db.execute(
        text(
            f"""
            SELECT date_trunc('month', service_date)::date AS month,
                   count(*) AS claims,
                   count(*) FILTER (WHERE status = 'denied') AS denied,
                   count(*) FILTER (WHERE status <> 'pending') AS decided,
                   COALESCE(sum(paid_amount), 0) AS paid,
                   COALESCE(sum(charge_amount), 0) AS charges,
                   COALESCE(avg(processed_date - received_date)
                            FILTER (WHERE processed_date IS NOT NULL), 0) AS avg_days
            FROM claims c WHERE true {scope[0]} GROUP BY 1 ORDER BY 1
            """
        ),
        scope[1],
    ).all()
    return [
        {
            "month": r.month.isoformat(),
            "claims": r.claims,
            "denied": r.denied,
            "decided": r.decided,
            "denial_rate": round(r.denied / r.decided, 4) if r.decided else 0,
            "paid": float(r.paid),
            "charges": float(r.charges),
            "avg_processing_days": round(float(r.avg_days), 1),
        }
        for r in rows
    ]


def denials_by_reason(db: Session, limit: int = 12, payer: str | None = None,
                      scope: tuple[str, dict] = ("", {})) -> list[dict]:
    rows = db.execute(
        text(
            f"""
            SELECT dr.code, dr.description, dr.category, dr.root_cause, dr.recommended_action,
                   count(*) AS denied, sum(count(*)) OVER () AS total_denied,
                   COALESCE(sum(c.charge_amount), 0) AS charges_at_stake
            FROM claims c JOIN denial_reasons dr ON dr.id = c.denial_reason_id
            JOIN payers p ON p.id = c.payer_id
            WHERE c.status = 'denied' AND (:payer IS NULL OR p.name = :payer) {scope[0]}
            GROUP BY dr.id, dr.code, dr.description, dr.category, dr.root_cause, dr.recommended_action
            ORDER BY denied DESC, dr.code LIMIT :lim
            """
        ),
        {"lim": limit, "payer": payer, **scope[1]},
    ).all()
    return [
        {
            "code": r.code, "description": r.description, "category": r.category,
            "root_cause": r.root_cause, "recommended_action": r.recommended_action,
            "denied": r.denied, "share": round(r.denied / r.total_denied, 4),
            "charges_at_stake": float(r.charges_at_stake),
        }
        for r in rows
    ]


def denials_by_payer(db: Session, scope: tuple[str, dict] = ("", {})) -> list[dict]:
    rows = db.execute(
        text(
            f"""
            SELECT p.name, p.payer_type,
                   count(*) AS claims,
                   count(*) FILTER (WHERE c.status <> 'pending') AS decided,
                   count(*) FILTER (WHERE c.status = 'denied') AS denied,
                   COALESCE(sum(c.paid_amount), 0) AS paid,
                   COALESCE(avg(c.processed_date - c.received_date)
                            FILTER (WHERE c.processed_date IS NOT NULL), 0) AS avg_days
            FROM claims c JOIN payers p ON p.id = c.payer_id
            WHERE true {scope[0]}
            GROUP BY p.id, p.name, p.payer_type ORDER BY claims DESC
            """
        ),
        scope[1],
    ).all()
    return [
        {
            "payer": r.name, "payer_type": r.payer_type, "claims": r.claims,
            "denied": r.denied,
            "decided": r.decided,
            "denial_rate": round(r.denied / r.decided, 4) if r.decided else 0,
            "paid": float(r.paid), "avg_processing_days": round(float(r.avg_days), 1),
        }
        for r in rows
    ]


def denials_by_category(db: Session, scope: tuple[str, dict] = ("", {})) -> list[dict]:
    rows = db.execute(
        text(
            f"""
            SELECT pc.category,
                   count(*) AS claims,
                   count(*) FILTER (WHERE c.status <> 'pending') AS decided,
                   count(*) FILTER (WHERE c.status = 'denied') AS denied
            FROM claims c JOIN procedures pc ON pc.id = c.procedure_id
            WHERE true {scope[0]}
            GROUP BY pc.category ORDER BY denied DESC
            """
        ),
        scope[1],
    ).all()
    return [
        {"category": r.category, "claims": r.claims, "decided": r.decided, "denied": r.denied,
         "denial_rate": round(r.denied / r.decided, 4) if r.decided else 0}
        for r in rows
    ]


def root_causes(db: Session, scope: tuple[str, dict] = ("", {})) -> list[dict]:
    # Amount basis: historical paid amounts, never billed charges. The paid
    # ratio comes from paid claims in the same procedure category; denied
    # billed charges are scaled by it before the 65% recovery assumption.
    overall = db.execute(
        text(
            "SELECT (sum(paid_amount) / NULLIF(sum(charge_amount), 0))::float "
            "FROM claims WHERE status = 'paid'"
        )
    ).scalar() or 0.6
    rows = db.execute(
        text(
            f"""
            WITH paid_ratio AS (
                SELECT pc.category AS proc_cat,
                       (sum(c.paid_amount) / NULLIF(sum(c.charge_amount), 0))::float AS ratio
                FROM claims c JOIN procedures pc ON pc.id = c.procedure_id
                WHERE c.status = 'paid'
                GROUP BY pc.category
            )
            SELECT dr.category, count(*) AS denied,
                   COALESCE(sum(c.charge_amount), 0) AS charges_at_stake,
                   COALESCE(sum(c.charge_amount * COALESCE(pr.ratio, :overall)), 0) * 0.65 AS est_recoverable
            FROM claims c
            JOIN denial_reasons dr ON dr.id = c.denial_reason_id
            JOIN procedures pc ON pc.id = c.procedure_id
            LEFT JOIN paid_ratio pr ON pr.proc_cat = pc.category
            WHERE true {scope[0]}
            GROUP BY dr.category ORDER BY denied DESC
            """
        ),
        {"overall": float(overall), **scope[1]},
    ).all()
    return [
        {"category": r.category, "denied": r.denied,
         "charges_at_stake": float(r.charges_at_stake),
         # Hypothetical modeled collectible amount, paid-amount basis x 65%.
         "est_recoverable": round(float(r.est_recoverable), 2)}
        for r in rows
    ]


def payer_kpi(db: Session, payer: str) -> dict | None:
    """Headline metrics for one payer (used by assistant follow-ups)."""
    row = db.execute(
        text(
            """
            SELECT count(*) AS claims,
                   count(*) FILTER (WHERE c.status <> 'pending') AS decided,
                   count(*) FILTER (WHERE c.status = 'denied') AS denied,
                   count(*) FILTER (WHERE c.status = 'pending') AS pending,
                   COALESCE(sum(c.charge_amount), 0) AS charges,
                   COALESCE(sum(c.paid_amount), 0) AS paid,
                   COALESCE(avg(c.processed_date - c.received_date)
                            FILTER (WHERE c.processed_date IS NOT NULL), 0) AS avg_days
            FROM claims c JOIN payers p ON p.id = c.payer_id
            WHERE p.name = :payer
            """
        ),
        {"payer": payer},
    ).one()
    if not row.claims:
        return None
    decided = row.decided or 0
    return {
        "claims": row.claims,
        "denied": row.denied,
        "pending": row.pending,
        "denial_rate": round(row.denied / decided, 4) if decided else 0.0,
        "total_charges": float(row.charges),
        "total_paid": float(row.paid),
        "avg_processing_days": round(float(row.avg_days), 1),
    }


def payer_monthly_trend(db: Session, payer: str) -> list[dict]:
    rows = db.execute(
        text(
            """
            SELECT date_trunc('month', c.service_date)::date AS month,
                   count(*) AS claims,
                   count(*) FILTER (WHERE c.status = 'denied') AS denied,
                   count(*) FILTER (WHERE c.status <> 'pending') AS decided
            FROM claims c JOIN payers p ON p.id = c.payer_id
            WHERE p.name = :payer
            GROUP BY 1 ORDER BY 1
            """
        ),
        {"payer": payer},
    ).all()
    return [
        {
            "month": r.month.isoformat(),
            "claims": r.claims,
            "denied": r.denied,
            "decided": r.decided,
            "denial_rate": round(r.denied / r.decided, 4) if r.decided else 0,
        }
        for r in rows
    ]


def denial_trend(db: Session, scope: tuple[str, dict] = ("", {})) -> list[dict]:
    trend = monthly_trend(db, scope)
    return [{"month": t["month"], "denial_rate": t["denial_rate"] if t["decided"] else None,
             "denied": t["denied"], "decided": t["decided"]} for t in trend]


def filter_meta(db: Session) -> dict:
    payers = db.query(Payer.id, Payer.name).order_by(Payer.name).all()
    providers = db.query(Provider.id, Provider.name).order_by(Provider.name).all()
    categories = [r[0] for r in db.query(Procedure.category).distinct().order_by(Procedure.category)]
    lo, hi = date_bounds(db)
    reasons = db.query(DenialReason.code, DenialReason.description).order_by(DenialReason.code).all()
    return {
        "denial_reasons": [{"code": r.code, "description": r.description} for r in reasons],
        "payers": [{"id": p.id, "name": p.name} for p in payers],
        "providers": [{"id": p.id, "name": p.name} for p in providers],
        "procedure_categories": categories,
        "statuses": ["paid", "denied", "pending"],
        "date_range": {"min": lo.isoformat(), "max": hi.isoformat()},
    }


def product_insights(db: Session) -> dict:
    rows = db.execute(
        text(
            """
            WITH bounds AS (
                SELECT max(occurred_at) AS latest, max(occurred_at) - interval '7 days' AS wk
                FROM product_events
            ),
            weekly AS (
                SELECT count(DISTINCT user_ref) AS wau FROM product_events, bounds
                WHERE occurred_at >= bounds.wk
            ),
            prev_weekly AS (
                SELECT count(DISTINCT user_ref) AS prev_wau FROM product_events, bounds
                WHERE occurred_at >= bounds.wk - interval '7 days' AND occurred_at < bounds.wk
            ),
            adoption AS (
                SELECT feature, count(DISTINCT user_ref) AS users, count(*) AS events
                FROM product_events GROUP BY feature
            )
            SELECT (SELECT wau FROM weekly) AS wau, (SELECT prev_wau FROM prev_weekly) AS prev_wau,
                   (SELECT count(DISTINCT user_ref) FROM product_events) AS total_users,
                   (SELECT count(DISTINCT account_name) FROM product_events) AS accounts
            """
        )
    ).one()
    adoption_rows = db.execute(
        text(
            "SELECT feature, count(DISTINCT user_ref) AS users, count(*) AS events "
            "FROM product_events GROUP BY feature ORDER BY users DESC"
        )
    ).all()
    total_users = rows.total_users or 1
    monthly_assistant = db.execute(
        text(
            "SELECT date_trunc('month', occurred_at)::date AS month, count(DISTINCT user_ref) AS users "
            "FROM product_events WHERE feature = 'assistant' GROUP BY 1 ORDER BY 1"
        )
    ).all()
    funnel = db.execute(
        text(
            """
            SELECT count(DISTINCT user_ref) FILTER (WHERE feature = 'dashboard') AS dashboard,
                   count(DISTINCT user_ref) FILTER (WHERE feature = 'claims_explorer') AS explorer,
                   count(DISTINCT user_ref) FILTER (WHERE feature = 'risk_predictions') AS risk,
                   count(DISTINCT user_ref) FILTER (WHERE feature = 'simulator') AS simulator
            FROM product_events
            """
        )
    ).one()
    return {
        "wau": rows.wau,
        "prev_wau": rows.prev_wau,
        "wau_change": round((rows.wau - rows.prev_wau) / rows.prev_wau, 4) if rows.prev_wau else None,
        "total_users": rows.total_users,
        "accounts": rows.accounts,
        "adoption": [
            {"feature": r.feature, "users": r.users, "events": r.events,
             "adoption_rate": round(r.users / total_users, 4)}
            for r in adoption_rows
        ],
        "assistant_monthly_users": [{"month": r.month.isoformat(), "users": r.users} for r in monthly_assistant],
        "funnel": {"dashboard": funnel.dashboard, "claims_explorer": funnel.explorer,
                   "risk_predictions": funnel.risk, "simulator": funnel.simulator},
    }


def payer_scorecard(db: Session) -> list[dict]:
    """Per-payer aggregates for the scorecard page.

    Money figures are hypothetical: paid is the historical paid-amount basis
    (never billed = collectible). Risk figures come from the current model's
    stored scores (denial-lr-v1); they are model output, not outcomes.
    """
    rows = db.execute(
        text(
            """
            SELECT p.id, p.name, p.payer_type,
                   count(*) AS claims,
                   count(*) FILTER (WHERE c.status = 'denied') AS denied,
                   count(*) FILTER (WHERE c.status = 'paid') AS paid_claims,
                   count(*) FILTER (WHERE c.status = 'pending') AS pending,
                   COALESCE(sum(c.charge_amount), 0) AS charged,
                   COALESCE(sum(c.paid_amount), 0) AS paid,
                   COALESCE(avg(pr.risk_score), 0) AS avg_risk,
                   count(*) FILTER (WHERE pr.risk_band = 'high') AS high_risk,
                   COALESCE(avg(c.processed_date - c.received_date)
                            FILTER (WHERE c.processed_date IS NOT NULL), 0) AS avg_days
            FROM claims c
            JOIN payers p ON p.id = c.payer_id
            LEFT JOIN predictions pr ON pr.claim_id = c.id
            GROUP BY p.id, p.name, p.payer_type
            ORDER BY claims DESC
            """
        )
    ).all()
    reason_rows = db.execute(
        text(
            """
            SELECT c.payer_id, dr.description, count(*) AS n
            FROM claims c JOIN denial_reasons dr ON dr.id = c.denial_reason_id
            WHERE c.status = 'denied'
            GROUP BY c.payer_id, dr.description
            ORDER BY c.payer_id, n DESC, dr.description
            """
        )
    ).all()
    top: dict[int, list[dict]] = {}
    for r in reason_rows:
        bucket = top.setdefault(r.payer_id, [])
        if len(bucket) < 3:
            bucket.append({"reason": r.description, "denied": r.n})
    items = []
    for r in rows:
        decided = r.denied + r.paid_claims
        items.append(
            {
                "payer_id": r.id, "payer": r.name, "payer_type": r.payer_type,
                "claims": r.claims, "denied": r.denied, "paid_claims": r.paid_claims,
                "pending": r.pending,
                "denial_rate": round(r.denied / decided, 4) if decided else 0,
                "charged": float(r.charged), "paid": float(r.paid),
                "avg_risk": round(float(r.avg_risk), 4),
                "high_risk_share": round(r.high_risk / r.claims, 4) if r.claims else 0,
                "avg_processing_days": round(float(r.avg_days), 1),
                "top_reasons": top.get(r.id, []),
            }
        )
    return items


def payer_detail(db: Session, payer_id: int) -> dict | None:
    """Drill-down for one payer: scorecard row plus full reason breakdown,
    monthly trend and denial-heavy procedure categories."""
    if db.get(Payer, payer_id) is None:
        return None
    base = next((r for r in payer_scorecard(db) if r["payer_id"] == payer_id), None)
    if base is None:  # payer exists but has no claims in the store
        base = {
            "payer_id": payer_id, "claims": 0, "denied": 0, "paid_claims": 0,
            "pending": 0, "denial_rate": 0, "charged": 0.0, "paid": 0.0,
            "avg_risk": 0.0, "high_risk_share": 0.0, "avg_processing_days": 0.0,
            "top_reasons": [],
        }
    reasons = db.execute(
        text(
            """
            SELECT dr.code, dr.description, dr.category, count(*) AS n
            FROM claims c JOIN denial_reasons dr ON dr.id = c.denial_reason_id
            WHERE c.status = 'denied' AND c.payer_id = :p
            GROUP BY dr.code, dr.description, dr.category
            ORDER BY n DESC, dr.description
            """
        ),
        {"p": payer_id},
    ).all()
    trend = db.execute(
        text(
            """
            SELECT to_char(date_trunc('month', c.service_date), 'YYYY-MM') AS month,
                   count(*) AS claims,
                   count(*) FILTER (WHERE c.status = 'denied') AS denied
            FROM claims c WHERE c.payer_id = :p
            GROUP BY 1 ORDER BY 1
            """
        ),
        {"p": payer_id},
    ).all()
    categories = db.execute(
        text(
            """
            SELECT pr.category,
                   count(*) AS claims,
                   count(*) FILTER (WHERE c.status = 'denied') AS denied
            FROM claims c JOIN procedures pr ON pr.id = c.procedure_id
            WHERE c.payer_id = :p
            GROUP BY pr.category
            ORDER BY denied DESC, claims DESC
            LIMIT 6
            """
        ),
        {"p": payer_id},
    ).all()
    return {
        **base,
        "reasons": [
            {"code": r.code, "reason": r.description, "category": r.category, "denied": r.n}
            for r in reasons
        ],
        "trend": [{"month": r.month, "claims": r.claims, "denied": r.denied} for r in trend],
        "categories": [
            {"category": r.category, "claims": r.claims, "denied": r.denied} for r in categories
        ],
    }


def digest_preview(db: Session, month: str | None = None) -> dict:
    """In-app digest preview for one service month (default: the latest) against
    the month before. A month is partial when the data starts or ends inside it.

    Nothing is emailed or scheduled. Denial rate = denied / decided (paid +
    denied) claims. Money is billed charges on pending claims, not collectible.
    """
    months = db.execute(
        text(
            """
            SELECT to_char(date_trunc('month', service_date), 'YYYY-MM') AS m,
                   count(*) AS claims,
                   count(*) FILTER (WHERE status = 'denied') AS denied,
                   count(*) FILTER (WHERE status <> 'pending') AS decided,
                   count(*) FILTER (WHERE status = 'pending') AS pending
            FROM claims GROUP BY 1 ORDER BY 1 DESC
            """
        )
    ).all()
    if not months:
        return {"available": False}
    available = [r.m for r in months]
    month = month or available[0]
    if month not in available:
        return None
    index = available.index(month)
    cur = months[index]
    prev = months[index + 1] if index + 1 < len(months) else None
    latest = index == 0
    first_day, data_through = date_bounds(db)
    start = date.fromisoformat(f"{month}-01")
    end = (start + timedelta(days=32)).replace(day=1) - timedelta(days=1)
    partial = first_day > start or data_through < end
    covered_from, covered_to = max(start, first_day), min(end, data_through)

    def rate(r):
        return round(r.denied / r.decided, 4) if r and r.decided else None

    cur_rate, prev_rate = rate(cur), rate(prev)
    worst = db.execute(
        text(
            """
            SELECT p.id, p.name, count(*) FILTER (WHERE c.status='denied')::float
                   / NULLIF(count(*) FILTER (WHERE c.status<>'pending'), 0) AS r,
                   count(*) FILTER (WHERE c.status<>'pending') AS decided
            FROM claims c JOIN payers p ON p.id = c.payer_id
            WHERE to_char(date_trunc('month', c.service_date), 'YYYY-MM') = :m
            GROUP BY p.id, p.name HAVING count(*) FILTER (WHERE c.status<>'pending') >= 30
            ORDER BY r DESC NULLS LAST LIMIT 1
            """
        ),
        {"m": cur.m},
    ).first()
    reason = db.execute(
        text(
            """
            SELECT dr.code, dr.description, count(*) AS n
            FROM claims c JOIN denial_reasons dr ON dr.id = c.denial_reason_id
            WHERE c.status='denied'
              AND to_char(date_trunc('month', c.service_date), 'YYYY-MM') = :m
            GROUP BY dr.code, dr.description ORDER BY n DESC, dr.description LIMIT 1
            """
        ),
        {"m": cur.m},
    ).first()
    queue = db.execute(
        text(
            """
            SELECT count(*) AS n, COALESCE(sum(c.charge_amount), 0)::float AS charges
            FROM predictions pr JOIN claims c ON c.id = pr.claim_id
            WHERE c.status='pending' AND pr.risk_band='high'
            """
        )
    ).one()
    change = round(cur_rate - prev_rate, 4) if cur_rate is not None and prev_rate is not None else None
    lines = [f"{cur.m}: {cur.claims:,} claims, denial rate {cur_rate:.1%} ({cur.denied:,} of {cur.decided:,} decided)"
             if cur_rate is not None else f"{cur.m}: {cur.claims:,} claims, no decided claims yet"]
    if change is not None:
        lines[0] += f", {change * 100:+.1f} pts vs {prev.m}"
    notes = []
    if partial:
        notes.append(f"{cur.m} is partial: claims cover {covered_from.isoformat()} to {covered_to.isoformat()}")
    if cur.pending:
        notes.append(f"{cur.pending:,} claims from {cur.m} are still pending, so the denial rate can still change")
    lines.extend(notes)
    if worst and worst.r is not None:
        lines.append(f"Highest denial rate in {cur.m}: {worst.name} at {worst.r:.1%} ({worst.decided:,} decided claims)")
    if reason:
        lines.append(f"Top denial reason in {cur.m}: {reason.description} ({reason.n:,} claims)")
    # The queue is today's pending work, so an earlier month's digest leaves it out.
    if latest:
        lines.append(f"Open queue now, all months: {queue.n:,} high-risk pending claims, ${queue.charges:,.0f} billed (model scores, not collectible revenue)")
    return {
        "available": True, "data_through": data_through.isoformat(), "month": cur.m, "months": available, "latest": latest,
        "partial": partial, "covered_from": covered_from.isoformat(), "covered_to": covered_to.isoformat(),
        "denied": cur.denied, "decided": cur.decided, "pending": cur.pending, "prev_month": prev.m if prev else None,
        "claims": cur.claims, "denial_rate": cur_rate, "prev_denial_rate": prev_rate,
        "denial_rate_change": change,
        "worst_payer": {"payer_id": worst.id, "payer": worst.name, "denial_rate": round(worst.r, 4), "decided": worst.decided} if worst and worst.r is not None else None,
        "top_reason": {"code": reason.code, "reason": reason.description, "denied": reason.n} if reason else None,
        "open_queue": {"high_risk_pending": queue.n, "billed_charges": queue.charges} if latest else None,
        "summary_lines": lines,
        "delivery": "preview only: nothing is emailed or scheduled",
    }
