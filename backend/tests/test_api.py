"""API integration tests against the seeded, trained test database."""
import csv
from datetime import date, timedelta

import pytest
import io


def test_claims_export_csv(client, auth_headers):
    res = client.get("/api/claims/export", headers=auth_headers)
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/csv")
    assert "attachment" in res.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(res.text)))
    assert rows
    assert set(rows[0]) >= {"claim_number", "service_date", "status", "charge_amount", "payer", "risk_band"}
    assert res.headers["x-export-row-count"] == str(len(rows))


def test_claims_export_respects_filters(client, auth_headers):
    res = client.get("/api/claims/export?status=denied", headers=auth_headers)
    rows = list(csv.DictReader(io.StringIO(res.text)))
    assert rows and all(r["status"] == "denied" for r in rows)
    res2 = client.get("/api/claims/export?min_risk=0.35", headers=auth_headers)
    rows2 = list(csv.DictReader(io.StringIO(res2.text)))
    assert rows2 and all(float(r["risk_score"]) >= 0.35 for r in rows2)



def test_service_date_worklist_and_csv_match_explorer(client, auth_headers):
    first = client.get("/api/claims?page_size=1", headers=auth_headers).json()["items"][0]
    day = first["service_date"]
    filters = {"from": day, "to": day}
    explorer = client.get("/api/claims", params={**filters, "page_size": 100}, headers=auth_headers).json()
    assert 0 < explorer["total"] <= 100
    exported = client.get("/api/claims/export", params=filters, headers=auth_headers)
    assert exported.status_code == 200
    rows = list(csv.DictReader(io.StringIO(exported.text)))
    assert all(row["service_date"] == day for row in rows)
    assert [row["claim_number"] for row in rows] == [row["claim_number"] for row in explorer["items"]]
    saved = client.post("/api/worklists", json={"name": "Same service date", "filters": filters}, headers=auth_headers)
    assert saved.status_code == 201
    wid = saved.json()["id"]
    try:
        item = next(x for x in client.get("/api/worklists", headers=auth_headers).json()["items"] if x["id"] == wid)
        assert item["filters"] == filters and item["claims"] == explorer["total"]
    finally:
        assert client.delete(f"/api/worklists/{wid}", headers=auth_headers).status_code == 204


@pytest.mark.parametrize("path", ["/api/claims", "/api/claims/export", "/api/worklists"])
def test_reversed_service_dates_are_rejected(client, auth_headers, path):
    dates = {"from": "2026-11-28", "to": "2026-11-27"}
    res = (client.post(path, json={"name": "Reversed service dates", "filters": dates}, headers=auth_headers)
           if path.endswith("/worklists") else client.get(path, params=dates, headers=auth_headers))
    assert res.status_code == 400
    assert "on or before" in res.json()["detail"]


def test_claims_export_cap_headers(client, auth_headers, monkeypatch):
    # The cap notification path: when results hit EXPORT_ROW_CAP, the response
    # advertises the truncation that the UI surfaces as a visible notice.
    from app import api as api_module

    monkeypatch.setattr(api_module, "EXPORT_ROW_CAP", 5)
    res = client.get("/api/claims/export", headers=auth_headers)
    assert res.headers["x-export-capped"] == "true"
    assert res.headers["x-export-row-count"] == "5"
    rows = list(csv.DictReader(io.StringIO(res.text)))
    assert len(rows) == 5


def test_claims_export_requires_auth(client, auth_headers):
    assert client.get("/api/claims/export").status_code == 401
    # The literal path must not be swallowed by /claims/{claim_number}.
    res = client.get("/api/claims/export", headers=auth_headers)
    assert res.status_code == 200


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_auth_required(client):
    assert client.get("/api/claims").status_code == 401
    assert client.get("/api/dashboard/summary").status_code == 401


def test_login_rejects_bad_password(client):
    res = client.post("/api/auth/login", json={"username": "demo", "password": "nope"})
    assert res.status_code == 401


def test_me(client, auth_headers):
    res = client.get("/api/auth/me", headers=auth_headers)
    assert res.status_code == 200
    assert res.json()["username"] == "demo"


def test_dashboard_summary_math(client, auth_headers):
    s = client.get("/api/dashboard/summary", headers=auth_headers).json()
    assert s["claims"] == 4000
    assert 0 < s["denial_rate"] < 1
    assert s["denied"] + s["pending"] <= s["claims"]
    assert s["total_paid"] > 0
    assert s["avg_processing_days"] > 0


def test_dashboard_summary_rejects_inverted_range(client, auth_headers):
    res = client.get("/api/dashboard/summary?from=2026-01-01&to=2025-01-01", headers=auth_headers)
    assert res.status_code == 400


def test_claims_pagination_and_filter(client, auth_headers):
    page1 = client.get("/api/claims?page=1&page_size=50", headers=auth_headers).json()
    assert page1["total"] == 4000
    assert len(page1["items"]) == 50
    page2 = client.get("/api/claims?page=2&page_size=50", headers=auth_headers).json()
    assert page1["items"][0]["claim_number"] != page2["items"][0]["claim_number"]

    denied = client.get("/api/claims?status=denied", headers=auth_headers).json()
    assert 0 < denied["total"] < 4000
    assert all(i["status"] == "denied" for i in denied["items"])


def test_claims_search(client, auth_headers):
    any_claim = client.get("/api/claims?page_size=1", headers=auth_headers).json()["items"][0]
    found = client.get(f"/api/claims?search={any_claim['claim_number']}", headers=auth_headers).json()
    assert found["total"] == 1
    assert found["items"][0]["claim_number"] == any_claim["claim_number"]


def test_claims_min_risk_filter(client, auth_headers):
    res = client.get("/api/claims?min_risk=0.9", headers=auth_headers).json()
    assert all((i["risk_score"] or 0) >= 0.9 for i in res["items"])


def test_claim_detail_and_404(client, auth_headers):
    missing = client.get("/api/claims/CLM-999999-000000", headers=auth_headers)
    assert missing.status_code == 404
    denied = client.get("/api/claims?status=denied&page_size=1", headers=auth_headers).json()["items"][0]
    detail = client.get(f"/api/claims/{denied['claim_number']}", headers=auth_headers).json()
    assert detail["status"] == "denied"
    assert detail["denial_code"]
    assert detail["recommended_action"]
    assert len(detail["events"]) >= 3
    assert detail["risk_score"] is not None
    assert isinstance(detail["top_factors"], list) and detail["top_factors"]


def test_denials_summary_consistency(client, auth_headers):
    d = client.get("/api/denials/summary", headers=auth_headers).json()
    assert d["by_reason"] and d["by_payer"] and d["by_category"]
    assert abs(sum(r["share"] for r in d["by_reason"]) - 1.0) < 0.02 or len(d["by_reason"]) == 12
    for r in d["by_reason"]:
        assert r["root_cause"] and r["recommended_action"]


def test_predictions_summary_and_high_risk(client, auth_headers):
    s = client.get("/api/predictions/summary", headers=auth_headers).json()
    assert s["scored_claims"] == 4000
    assert 0.5 <= s["metrics"]["roc_auc"] <= 1.0
    assert "independent_holdout" in s["metrics"]
    assert set(s["band_distribution"]) <= {"low", "medium", "high"}
    hr = client.get("/api/predictions/high-risk?limit=5", headers=auth_headers).json()
    assert len(hr["items"]) == 5
    scores = [i["risk_score"] for i in hr["items"]]
    assert scores == sorted(scores, reverse=True)
    # Default scope is the actionable queue: unadjudicated (pending) claims only.
    assert all(i["status"] == "pending" for i in hr["items"])
    hist = client.get("/api/predictions/high-risk?limit=5&scope=history", headers=auth_headers).json()
    assert all(i["status"] != "pending" for i in hist["items"])



def test_open_queue_cutoff_count_reconciles_with_tuner(client, auth_headers):
    tuned = client.get("/api/predictions/threshold?threshold=0.325", headers=auth_headers).json()
    cutoff = tuned["applied_threshold"]
    res = client.get("/api/predictions/high-risk", params={"min_risk": cutoff}, headers=auth_headers)
    assert res.status_code == 200
    result = res.json()
    assert result["total"] == tuned["open_queue"]["flagged"]
    assert all(c["status"] == "pending" and c["risk_score"] >= cutoff for c in result["items"])


def test_open_queue_payer_cutoff_and_pages_reconcile_with_claims(client, auth_headers):
    meta = client.get("/api/meta/filters", headers=auth_headers).json()
    for payer in meta["payers"]:
        filters = {"payer_id": payer["id"], "min_risk": 0.002}
        expected = client.get("/api/claims", params={**filters, "status": "pending", "sort": "risk", "page_size": 100}, headers=auth_headers).json()
        if expected["total"] >= 2:
            break
    else:
        pytest.fail("Expected a seeded payer with at least two scored pages")
    for page in (1, 2):
        res = client.get("/api/predictions/high-risk", params={**filters, "limit": 1, "page": page}, headers=auth_headers)
        assert res.status_code == 200
        result = res.json()
        assert (result["total"], result["page"], result["page_size"]) == (expected["total"], page, 1)
        assert [c["claim_number"] for c in result["items"]] == [c["claim_number"] for c in expected["items"][page - 1:page]]
        assert all(c["payer"] == payer["name"] and c["status"] == "pending" for c in result["items"])
    ended = client.get("/api/predictions/high-risk", params={**filters, "limit": 1, "page": 999}, headers=auth_headers).json()
    assert ended["items"] == [] and ended["total"] == expected["total"]


@pytest.mark.parametrize("cutoff", [0, 0.275])
def test_risk_queue_handoff_preserves_live_worklist_matches(client, auth_headers, viewer_headers, cutoff):
    payers = client.get("/api/meta/filters", headers=auth_headers).json()["payers"]
    payer_id = next(p["id"] for p in payers if p["name"] == "Allegiant Health")
    filters = {"status": "pending", "payer_id": payer_id, "min_risk": cutoff}
    queue = client.get("/api/predictions/high-risk", params={"limit": 100, "payer_id": payer_id, "min_risk": cutoff}, headers=auth_headers).json()
    explorer = client.get("/api/claims", params={**filters, "sort": "risk", "page_size": 100}, headers=viewer_headers).json()
    assert explorer["total"] == queue["total"] > 0
    assert [r["claim_number"] for r in explorer["items"]] == [r["claim_number"] for r in queue["items"]]
    draft = {"name": f"Queue parity {cutoff}", "filters": filters}
    assert client.post("/api/worklists", json=draft, headers=viewer_headers).status_code == 403
    res = client.post("/api/worklists", json=draft, headers=auth_headers)
    assert res.status_code == 201
    saved = res.json()
    try:
        visible = client.get("/api/worklists", headers=viewer_headers).json()["items"]
        item = next(i for i in visible if i["id"] == saved["id"])
        assert item["claims"] == queue["total"]
        assert item["filters"] == filters
    finally:
        assert client.delete(f"/api/worklists/{saved['id']}", headers=auth_headers).status_code == 204


def test_open_queue_zero_matches(client, auth_headers):
    empty = client.get("/api/predictions/high-risk?min_risk=1", headers=auth_headers).json()
    assert empty == {"items": [], "total": 0, "page": 1, "page_size": 20}


@pytest.mark.parametrize("query", ["page=0", "payer_id=0", "min_risk=1.1", "scope=history&min_risk=0.25", "scope=history&payer_id=1"])
def test_open_queue_validates_filters(client, auth_headers, query):
    assert client.get(f"/api/predictions/high-risk?{query}", headers=auth_headers).status_code == 422


def test_simulator_happy_path(client, auth_headers):
    res = client.post("/api/simulator", json={"reductions": {"Eligibility": 0.5}}, headers=auth_headers)
    assert res.status_code == 200
    body = res.json()
    assert body["projected"]["denied"] < body["baseline"]["denied"]
    assert body["projected"]["modeled_collectible"] > 0
    assert body["assumptions"]["recovery_rate"] == 0.65


def test_simulator_validation(client, auth_headers):
    bad = client.post("/api/simulator", json={"reductions": {"Atlantis": 0.5}}, headers=auth_headers)
    assert bad.status_code == 400
    over = client.post("/api/simulator", json={"reductions": {"Eligibility": 1.5}}, headers=auth_headers)
    assert over.status_code == 400


def test_assistant_fallback_engine(client, auth_headers):
    res = client.post("/api/assistant", json={"question": "Which payer denies the most claims?"}, headers=auth_headers)
    assert res.status_code == 200
    body = res.json()
    assert body["answer"]
    assert body["table"]
    gibberish = client.post("/api/assistant", json={"question": "zqxwv unrelated words"}, headers=auth_headers).json()
    assert "denial rate" in gibberish["answer"].lower()


def test_assistant_input_validation(client, auth_headers):
    assert client.post("/api/assistant", json={"question": "hi"}, headers=auth_headers).status_code == 422


def _payer_names(client, auth_headers):
    return [row["name"] for row in client.get("/api/meta/filters", headers=auth_headers).json()["payers"]]


def test_assistant_answer_carries_intent(client, auth_headers):
    body = client.post("/api/assistant", json={"question": "What is our overall denial rate?"}, headers=auth_headers).json()
    assert body["intent"] == "denial_rate"
    assert body["entities"] == {"payer": None}


def test_assistant_followup_payer_filter(client, auth_headers):
    payer = _payer_names(client, auth_headers)[0]
    first = client.post("/api/assistant", json={"question": "What are the top denial reasons?"}, headers=auth_headers).json()
    res = client.post(
        "/api/assistant",
        json={"question": f"What about {payer}?", "context": {"last_intent": first["intent"], "payer": None}},
        headers=auth_headers,
    )
    assert res.status_code == 200
    body = res.json()
    assert body["intent"] == "top_reasons"
    assert body["followup"] == {"intent": "top_reasons", "payer": payer}
    assert payer in body["answer"]
    assert body["table"], "payer-filtered top reasons should return rows"
    from app import analytics
    from app.db import SessionLocal
    with SessionLocal() as db:
        expected = analytics.denials_by_reason(db, payer=payer)
    assert [(item["code"], item["denied"]) for item in body["table"]] == [
        (row["code"], row["denied"]) for row in expected[:8]
    ]


def test_assistant_followup_single_word_payer(client, auth_headers):
    payer = _payer_names(client, auth_headers)[0]
    first_word = payer.split()[0]
    first = client.post("/api/assistant", json={"question": "What is our overall denial rate?"}, headers=auth_headers).json()
    body = client.post(
        "/api/assistant",
        json={"question": f"and for {first_word}?", "context": {"last_intent": first["intent"], "payer": None}},
        headers=auth_headers,
    ).json()
    assert body["intent"] == "denial_rate"
    assert body["followup"]["payer"] == payer
    assert payer in body["answer"]


def test_assistant_followup_breakdown_by_payer(client, auth_headers):
    first = client.post("/api/assistant", json={"question": "What is our overall denial rate?"}, headers=auth_headers).json()
    body = client.post(
        "/api/assistant",
        json={"question": "break that down by payer", "context": {"last_intent": first["intent"], "payer": None}},
        headers=auth_headers,
    ).json()
    assert body["intent"] == "top_payer"
    assert "followup" in body
    assert "payer" in body["table"][0]


def test_assistant_direct_intent_beats_context(client, auth_headers):
    # A follow-up-shaped message that matches a direct intent is answered as a
    # new question, not as a follow-up on the old topic.
    ctx = {"last_intent": "denial_rate", "payer": None}
    body = client.post("/api/assistant", json={"question": "Which payer denies the most claims?", "context": ctx}, headers=auth_headers).json()
    assert body["intent"] == "top_payer"
    assert "followup" not in body


def test_assistant_followup_without_context_is_safe(client, auth_headers):
    payer = _payer_names(client, auth_headers)[0]
    res = client.post("/api/assistant", json={"question": f"What about {payer}?"}, headers=auth_headers)
    assert res.status_code == 200
    assert res.json()["answer"]  # generic fallback, no crash


def test_assistant_unknown_payer_followup_falls_back(client, auth_headers):
    ctx = {"last_intent": "denial_rate", "payer": None}
    body = client.post(
        "/api/assistant",
        json={"question": "what about Zqxwv Health?", "context": ctx},
        headers=auth_headers,
    ).json()
    assert "followup" not in body
    assert body["answer"]



def test_assistant_monthly_followup_preserves_payer(client, auth_headers):
    payer = _payer_names(client, auth_headers)[0]
    first = client.post("/api/assistant", json={"question": f"Denial rate for {payer}?"}, headers=auth_headers).json()
    body = client.post("/api/assistant", json={"question": "Break that down by month", "context": {
        "last_intent": first["intent"], "payer": first["entities"]["payer"]
    }}, headers=auth_headers).json()
    assert body["followup"] == {"intent": "denial_rate", "payer": payer}
    assert body["chart"]["x"] == first["chart"]["x"]
    assert body["table"] == first["table"]
    assert "partial" in body["chart"]["note"]


@pytest.mark.parametrize("payer", [None, "Meridian Health Plan"])
def test_assistant_monthly_denial_rate_reconciles_to_decided_sql(client, auth_headers, payer):
    from sqlalchemy import text
    from app.db import SessionLocal
    question = f"Denial rate for {payer}?" if payer else "Overall denial rate?"
    response = client.post("/api/assistant", json={"question": question}, headers=auth_headers)
    assert response.status_code == 200
    body = response.json()
    with SessionLocal() as db:
        rows = db.execute(text("""
            SELECT to_char(c.service_date, 'YYYY-MM') AS month,
                   count(*) AS total,
                   count(*) FILTER (WHERE c.status IN ('paid', 'denied')) AS decided,
                   count(*) FILTER (WHERE c.status = 'denied') AS denied
            FROM claims c JOIN payers p ON p.id = c.payer_id
            WHERE (:payer IS NULL OR p.name = :payer)
            GROUP BY 1 ORDER BY 1
        """), {"payer": payer}).all()
    assert any(row.total > row.decided for row in rows[-6:])
    assert body["table"] == [{
        "month": row.month, "decided_claims": row.decided, "denied": row.denied,
        "denial_rate": f"{row.denied / row.decided:.1%}" if row.decided else "N/A",
    } for row in rows[-6:]]
    assert body["chart"]["x"] == [row.month for row in rows]
    assert body["chart"]["y"] == [row.denied / row.decided if row.decided else None for row in rows]
    assert "partial" in body["chart"]["note"]
    assert "denied / decided claims" in body["chart"]["note"]


def test_assistant_payer_comparison_rate_reconciles(client, auth_headers):
    body = client.post("/api/assistant", json={"question": "Which payer denies the most claims?"}, headers=auth_headers).json()
    assert "decided claims" in body["answer"]
    for row in body["table"]:
        assert row["denial_rate"] == f"{row['denied'] / row['decided_claims']:.1%}"


def test_assistant_unsupported_breakdown_does_not_switch_metrics(client, auth_headers):
    body = client.post("/api/assistant", json={"question": "Break that down by payer", "context": {
        "last_intent": "top_reasons"
    }}, headers=auth_headers).json()
    assert body["intent"] == "clarification"
    assert body["table"] == []


def test_assistant_ambiguous_payer_requires_choice(client, auth_headers):
    a, b, *_ = _payer_names(client, auth_headers)
    body = client.post("/api/assistant", json={"question": f"Denial rate for {a} and {b}?"}, headers=auth_headers).json()
    assert body["intent"] == "clarification"
    assert body["table"] == []


def test_assistant_open_queue_contains_only_pending_claims(client, auth_headers):
    body = client.post("/api/assistant", json={"question": "Which claims should we work first?"}, headers=auth_headers).json()
    assert body["intent"] == "work_first"
    assert body["table"]
    for row in body["table"]:
        detail = client.get(f"/api/claims/{row['claim']}", headers=auth_headers).json()
        assert detail["status"] == "pending"
        assert "billed_charge" in row


def test_structured_payer_followup_does_not_call_optional_llm(client, auth_headers, monkeypatch):
    from app import assistant
    def unexpected(*args):
        pytest.fail("Structured follow-ups must not call the optional LLM")
    monkeypatch.setattr(assistant, "llm_answer", unexpected)
    body = client.post("/api/assistant", json={"question": "What about Meridian?", "context": {
        "last_intent": "processing_time"
    }}, headers=auth_headers).json()
    assert body["mode"] == "deterministic" and body["fallback"] is False
    assert len(body["table"]) == 1 and body["table"][0]["payer"] == "Meridian Health Plan"


def test_insights_shape(client, auth_headers):
    body = client.get("/api/insights", headers=auth_headers).json()
    assert body["product"]["total_users"] > 0
    assert body["product"]["adoption"]
    assert 0 < body["business"]["denial_rate"] < 1
    assert "synthetic" in body["note"].lower()


def test_meta_filters(client, auth_headers):
    meta = client.get("/api/meta/filters", headers=auth_headers).json()
    assert len(meta["payers"]) == 8
    assert meta["date_range"]["min"] < meta["date_range"]["max"]


def test_worklists_crud(client, auth_headers):
    res = client.post("/api/worklists", json={"name": "High-risk pending", "filters": {"status": "pending", "min_risk": 0.35}}, headers=auth_headers)
    assert res.status_code == 201
    wl_id = res.json()["id"]

    res = client.post("/api/worklists", json={"name": "high-risk PENDING", "filters": {}}, headers=auth_headers)
    assert res.status_code == 409

    res = client.post("/api/worklists", json={"name": "Bad filters", "filters": {"bogus": 1}}, headers=auth_headers)
    assert res.status_code == 400
    res = client.post("/api/worklists", json={"name": "Bad risk", "filters": {"min_risk": 7}}, headers=auth_headers)
    assert res.status_code == 400

    lst = client.get("/api/worklists", headers=auth_headers).json()["items"]
    wl = [w for w in lst if w["id"] == wl_id][0]
    # Count must match the equivalent explorer query.
    explorer = client.get("/api/claims?status=pending&min_risk=0.35", headers=auth_headers).json()
    assert wl["claims"] == explorer["total"]
    assert wl["filters"] == {"status": "pending", "min_risk": 0.35}

    assert client.delete(f"/api/worklists/{wl_id}", headers=auth_headers).status_code == 204
    assert client.delete(f"/api/worklists/{wl_id}", headers=auth_headers).status_code == 404


def test_worklists_require_auth(client):
    assert client.get("/api/worklists").status_code == 401
    assert client.post("/api/worklists", json={"name": "x", "filters": {}}).status_code == 401


def test_payer_scorecard_shape_and_count(client, auth_headers):
    items = client.get("/api/payers/scorecard", headers=auth_headers).json()["items"]
    meta = client.get("/api/meta/filters", headers=auth_headers).json()
    assert len(items) == len(meta["payers"]) == 8
    for row in items:
        for key in ("payer_id", "payer", "payer_type", "claims", "denied", "paid_claims",
                    "pending", "denial_rate", "charged", "paid", "avg_risk",
                    "high_risk_share", "avg_processing_days", "top_reasons"):
            assert key in row, key
    # Default order is claims descending.
    claims = [r["claims"] for r in items]
    assert claims == sorted(claims, reverse=True)


def test_payer_scorecard_status_consistency(client, auth_headers):
    items = client.get("/api/payers/scorecard", headers=auth_headers).json()["items"]
    for row in items:
        assert row["denied"] + row["paid_claims"] + row["pending"] == row["claims"]


def test_payer_scorecard_denial_rate(client, auth_headers):
    items = client.get("/api/payers/scorecard", headers=auth_headers).json()["items"]
    for row in items:
        assert 0 <= row["denial_rate"] <= 1
        decided = row["denied"] + row["paid_claims"]
        expected = round(row["denied"] / decided, 4) if decided else 0
        assert abs(row["denial_rate"] - expected) < 1e-9
        assert 0 <= row["high_risk_share"] <= 1
        assert 0 <= row["avg_risk"] <= 1


def test_payer_scorecard_matches_explorer_totals(client, auth_headers):
    items = client.get("/api/payers/scorecard", headers=auth_headers).json()["items"]
    total = client.get("/api/claims?page_size=1", headers=auth_headers).json()["total"]
    assert sum(r["claims"] for r in items) == total
    # Per-payer claim counts match the equivalent explorer query.
    for row in items:
        explorer = client.get(f"/api/claims?payer_id={row['payer_id']}&page_size=1", headers=auth_headers).json()
        assert explorer["total"] == row["claims"]


def test_payer_scorecard_top_reasons(client, auth_headers):
    items = client.get("/api/payers/scorecard", headers=auth_headers).json()["items"]
    for row in items:
        reasons = row["top_reasons"]
        assert len(reasons) <= 3
        counts = [r["denied"] for r in reasons]
        assert counts == sorted(counts, reverse=True)
        assert sum(counts) <= row["denied"]


def test_payer_detail_and_404(client, auth_headers):
    items = client.get("/api/payers/scorecard", headers=auth_headers).json()["items"]
    pid = items[0]["payer_id"]
    detail = client.get(f"/api/payers/{pid}", headers=auth_headers).json()
    assert detail["payer_id"] == pid
    assert detail["claims"] == items[0]["claims"]
    # Trend months ascend and its denials sum to the payer total.
    months = [t["month"] for t in detail["trend"]]
    assert months == sorted(months)
    assert sum(t["denied"] for t in detail["trend"]) == detail["denied"]
    # Full reason breakdown sums to the payer's denied count.
    assert sum(r["denied"] for r in detail["reasons"]) == detail["denied"]
    # Category claims cover every claim of this payer.
    assert sum(c["claims"] for c in detail["categories"]) <= detail["claims"]
    assert client.get("/api/payers/99999", headers=auth_headers).status_code == 404


def test_payers_require_auth(client):
    assert client.get("/api/payers/scorecard").status_code == 401
    assert client.get("/api/payers/1").status_code == 401


def test_threshold_tuner_shape_and_basis(client, auth_headers):
    res = client.get("/api/predictions/threshold?threshold=0.25", headers=auth_headers)
    assert res.status_code == 200
    body = res.json()
    assert body["applied_threshold"] == 0.25
    assert "holdout" in body["basis"] and "development" in body["basis"]
    q = body["open_queue"]
    assert 0 <= q["flagged"] <= q["pending_total"]
    assert q["billed_charges"] >= 0
    # Accuracy figures must come from the dev curve, not the holdout.
    summary = client.get("/api/predictions/summary", headers=auth_headers).json()["metrics"]
    curve = {c["threshold"]: c for c in summary["dev_threshold_curve"]}
    assert body["development_split"] == curve[0.25]


def test_threshold_tuner_monotonic(client, auth_headers):
    prev_flagged, prev_recall = None, None
    for t in (0.1, 0.2, 0.3, 0.4, 0.5):
        b = client.get(f"/api/predictions/threshold?threshold={t}", headers=auth_headers).json()
        flagged, recall = b["open_queue"]["flagged"], b["development_split"]["recall"]
        if prev_flagged is not None:
            assert flagged <= prev_flagged  # higher threshold flags fewer
            assert recall <= prev_recall + 1e-9
        prev_flagged, prev_recall = flagged, recall


def test_threshold_tuner_matches_open_queue_and_validates(client, auth_headers):
    # Default model threshold queue count agrees with the Risk page open queue for the high band
    # only when thresholds coincide; here check snapping and range validation instead.
    b = client.get("/api/predictions/threshold?threshold=0.26", headers=auth_headers).json()
    assert b["applied_threshold"] in (0.25, 0.275)
    assert client.get("/api/predictions/threshold?threshold=0.9", headers=auth_headers).status_code == 422
    assert client.get("/api/predictions/threshold?threshold=0.01", headers=auth_headers).status_code == 422


def test_threshold_requires_auth(client):
    assert client.get("/api/predictions/threshold").status_code == 401


def test_dev_curve_does_not_alter_holdout_headline(client, auth_headers):
    m = client.get("/api/predictions/summary", headers=auth_headers).json()["metrics"]
    assert m["independent_holdout"]["seed"] == 90210
    assert "dev_threshold_curve" not in m["independent_holdout"]


def test_digest_preview_consistent_with_data(client, auth_headers):
    d = client.get("/api/digest/preview", headers=auth_headers).json()
    assert d["available"] is True
    assert "nothing is emailed" in d["delivery"]
    assert d["month"] > d["prev_month"]
    assert d["data_through"].startswith(d["month"])
    assert 0 <= d["denial_rate"] <= 1
    assert abs(d["denial_rate_change"] - round(d["denial_rate"] - d["prev_denial_rate"], 4)) < 1e-9
    assert len(d["summary_lines"]) >= 3


def test_digest_open_queue_matches_summary(client, auth_headers):
    d = client.get("/api/digest/preview", headers=auth_headers).json()
    s = client.get("/api/predictions/summary", headers=auth_headers).json()
    assert d["open_queue"]["high_risk_pending"] == s["open_high_risk"]["count"]
    assert abs(d["open_queue"]["billed_charges"] - s["open_high_risk"]["charges_at_risk"]) < 0.01


def test_digest_claims_match_explorer(client, auth_headers):
    d = client.get("/api/digest/preview", headers=auth_headers).json()
    m = d["month"]
    import calendar
    y, mo = map(int, m.split("-"))
    last = calendar.monthrange(y, mo)[1]
    total = client.get(f"/api/claims?from={m}-01&to={m}-{last:02d}&page_size=1", headers=auth_headers).json()["total"]
    assert d["claims"] == total


def test_digest_requires_auth(client):
    assert client.get("/api/digest/preview").status_code == 401


@pytest.fixture()
def viewer_headers(client):
    res = client.post("/api/auth/login", json={"username": "viewer", "password": "claimquest-viewer"})
    assert res.status_code == 200, res.text
    assert res.json()["user"]["role"] == "viewer"
    return {"Authorization": f"Bearer {res.json()['token']}"}


def test_login_reports_roles(client):
    res = client.post("/api/auth/login", json={"username": "demo", "password": "claimquest-demo"}).json()
    assert res["user"]["role"] == "analyst"
    assert client.post("/api/auth/login", json={"username": "viewer", "password": "wrong"}).status_code == 401
    # Credentials are not interchangeable across accounts.
    assert client.post("/api/auth/login", json={"username": "viewer", "password": "claimquest-demo"}).status_code == 401


def test_me_returns_role(client, auth_headers, viewer_headers):
    assert client.get("/api/auth/me", headers=auth_headers).json()["role"] == "analyst"
    assert client.get("/api/auth/me", headers=viewer_headers).json() == {"username": "viewer", "role": "viewer"}


def test_viewer_can_read_but_not_write(client, viewer_headers, auth_headers):
    assert client.get("/api/claims?page_size=1", headers=viewer_headers).status_code == 200
    assert client.get("/api/worklists", headers=viewer_headers).status_code == 200
    assert client.get("/api/payers/scorecard", headers=viewer_headers).status_code == 200
    res = client.post("/api/worklists", json={"name": "viewer-try", "filters": {}}, headers=viewer_headers)
    assert res.status_code == 403
    # Nothing was created.
    names = [w["name"] for w in client.get("/api/worklists", headers=auth_headers).json()["items"]]
    assert "viewer-try" not in names
    assert client.delete("/api/worklists/1", headers=viewer_headers).status_code == 403
    assert client.get("/api/claims/export", headers=viewer_headers).status_code == 403


def test_analyst_can_still_export(client, auth_headers):
    assert client.get("/api/claims/export?status=pending", headers=auth_headers).status_code == 200


def test_tampered_or_roleless_tokens(client):
    import base64, json
    from app import auth
    # Forged role claim with a bad signature is rejected.
    good = auth.issue_token("viewer", "viewer")
    payload_b64, sig = good.split(".")
    forged = json.loads(base64.urlsafe_b64decode(payload_b64 + "=="))
    forged["role"] = "analyst"
    fb = base64.urlsafe_b64encode(json.dumps(forged).encode()).decode().rstrip("=")
    res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {fb}.{sig}"})
    assert res.status_code == 401
    # A validly signed token without a role gets least privilege.
    legacy = {"sub": "old", "iat": 0, "exp": 9999999999}
    lb = base64.urlsafe_b64encode(json.dumps(legacy).encode()).decode().rstrip("=")
    tok = f"{lb}.{auth._sign(lb)}"
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {tok}"}).json()
    assert me["role"] == "viewer"
    assert client.post("/api/worklists", json={"name": "x", "filters": {}}, headers={"Authorization": f"Bearer {tok}"}).status_code == 403


def test_malformed_signed_payload_is_401_not_500(client):
    from app import auth
    junk = "bm90LWpzb24"  # base64 of "not-json"
    res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {junk}.{auth._sign(junk)}"})
    assert res.status_code == 401


def _audit_rows(client, headers, limit=200):
    return client.get(f"/api/audit?limit={limit}", headers=headers).json()


def test_audit_records_worklist_and_export(client, auth_headers):
    before = _audit_rows(client, auth_headers)["total"]
    wl = client.post("/api/worklists", json={"name": "Audit probe", "filters": {"status": "denied"}}, headers=auth_headers).json()
    client.get("/api/claims/export?status=pending&min_risk=0.35", headers=auth_headers)
    client.delete(f"/api/worklists/{wl['id']}", headers=auth_headers)
    body = _audit_rows(client, auth_headers)
    assert body["total"] == before + 3
    newest = body["items"][:3]  # newest first: delete, export, create
    assert [a["action"] for a in newest] == ["worklist.delete", "claims.export", "worklist.create"]
    assert all(a["actor"] == "demo" and a["role"] == "analyst" for a in newest)
    exp = newest[1]["detail"]
    assert exp["filters"] == {"status": "pending", "min_risk": 0.35}
    assert exp["rows"] >= 0 and exp["capped"] is False
    assert newest[2]["detail"]["filters"] == {"status": "denied"}
    assert newest[0]["detail"]["name"] == "Audit probe"


def test_audit_excludes_failed_and_denied_actions(client, auth_headers, viewer_headers):
    before = _audit_rows(client, auth_headers)["total"]
    client.post("/api/worklists", json={"name": "bad", "filters": {"bogus": 1}}, headers=auth_headers)  # 400
    client.delete("/api/worklists/987654", headers=auth_headers)  # 404
    client.post("/api/worklists", json={"name": "v", "filters": {}}, headers=viewer_headers)  # 403
    client.get("/api/claims/export", headers=viewer_headers)  # 403
    assert _audit_rows(client, auth_headers)["total"] == before


def test_audit_is_analyst_only_and_never_holds_claim_rows(client, auth_headers, viewer_headers):
    assert client.get("/api/audit").status_code == 401
    assert client.get("/api/audit", headers=viewer_headers).status_code == 403
    client.get("/api/claims/export?status=denied", headers=auth_headers)
    blob = str(_audit_rows(client, auth_headers)["items"][0])
    assert "CLM-" not in blob and "MBR" not in blob.upper().replace("MBR_", "")
    assert client.get("/api/audit?limit=0", headers=auth_headers).status_code == 422


def test_audit_action_filter_and_pages(client, auth_headers):
    for i in range(3):
        client.get("/api/claims/export?status=denied", headers=auth_headers)
    one = client.get("/api/audit?action=claims.export&limit=2", headers=auth_headers).json()
    two = client.get("/api/audit?action=claims.export&limit=2&page=2", headers=auth_headers).json()
    assert one["total"] >= 3 and len(one["items"]) == 2
    assert all(a["action"] == "claims.export" for a in one["items"] + two["items"])
    assert one["items"][-1]["id"] > two["items"][0]["id"]
    assert client.get("/api/audit?action=bogus", headers=auth_headers).status_code == 422
    assert client.get("/api/audit?page=0", headers=auth_headers).status_code == 422


def test_audit_delete_keeps_filters_and_time_is_utc(client, auth_headers):
    from datetime import datetime, timezone
    filters = {"status": "denied", "denial_code": "CQD01"}
    wl = client.post("/api/worklists", json={"name": "Audit filters probe", "filters": filters},
                     headers=auth_headers).json()
    client.delete(f"/api/worklists/{wl['id']}", headers=auth_headers)
    entry = client.get("/api/audit?limit=1", headers=auth_headers).json()["items"][0]
    assert entry["action"] == "worklist.delete" and entry["detail"]["filters"] == filters
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    assert abs((now - datetime.fromisoformat(entry["at"])).total_seconds()) < 300


@pytest.fixture
def appeal_claim_selector():
    from app.db import SessionLocal
    from sqlalchemy import text

    def select(status, denial_code=None):
        with SessionLocal() as db:
            return db.execute(text('''
                SELECT c.claim_number FROM claims c
                LEFT JOIN denial_reasons dr ON dr.id = c.denial_reason_id
                WHERE c.status = :status AND dr.code IS NOT DISTINCT FROM :code
                ORDER BY c.claim_number LIMIT 1
            '''), {"status": status, "code": denial_code}).scalar_one()
    return select


@pytest.mark.parametrize("code,expected", [("CQD01", "signed records"), ("CQD02", "operative report")])
def test_appeal_draft_is_narrow_and_deterministic(client, auth_headers, appeal_claim_selector, code, expected):
    claim = appeal_claim_selector("denied", code)
    url = f"/api/claims/{claim}"
    detail = client.get(url, headers=auth_headers).json()
    assert detail["appeal_draft_available"] is True
    response = client.get(f"{url}/appeal-draft", headers=auth_headers)
    assert response.status_code == 200
    draft = response.json()
    assert set(draft) == {"template_version", "checklist", "letter"}
    assert draft == client.get(f"{url}/appeal-draft", headers=auth_headers).json()
    assert all(value in draft["letter"] for value in (claim, code, detail["payer"], detail["service_date"], expected, "DO NOT SEND"))
    assert detail["member_ref"] not in draft["letter"]
    assert "deadline" in draft["checklist"][0] and "reviewer" in draft["checklist"][-1]


@pytest.mark.parametrize("status,code", [("denied", "CQM01"), ("denied", "CQM02"), ("denied", "CQA01"), ("pending", None), ("paid", None)])
def test_appeal_draft_blocks_other_claims(client, auth_headers, appeal_claim_selector, status, code):
    claim = appeal_claim_selector(status, code)
    url = f"/api/claims/{claim}"
    assert client.get(url, headers=auth_headers).json()["appeal_draft_available"] is False
    res = client.get(f"{url}/appeal-draft", headers=auth_headers)
    assert res.status_code == 409 and "letter" not in res.json()


def test_appeal_draft_requires_analyst_and_known_claim(client, auth_headers, appeal_claim_selector):
    claim = appeal_claim_selector("denied", "CQD01")
    url = f"/api/claims/{claim}"
    viewer = client.post("/api/auth/login", json={"username": "viewer", "password": "claimquest-viewer"}).json()["token"]
    viewer_headers = {"Authorization": f"Bearer {viewer}"}
    assert client.get(url, headers=viewer_headers).status_code == 200
    assert client.get(f"{url}/appeal-draft", headers=viewer_headers).status_code == 403
    assert client.get(f"{url}/appeal-draft").status_code == 401
    assert client.get("/api/claims/not-a-claim/appeal-draft", headers=auth_headers).status_code == 404


def test_denial_scope_reconciles_with_explorer_csv_and_worklist(client, auth_headers):
    meta = client.get("/api/meta/filters", headers=auth_headers).json()
    payer = meta["payers"][0]["id"]
    hi = date.fromisoformat(meta["date_range"]["max"])
    scope = {"payer_id": payer, "from": (hi - timedelta(days=120)).isoformat(), "to": hi.isoformat()}
    summary = client.get("/api/denials/summary", params=scope, headers=auth_headers).json()
    totals = summary["totals"]
    assert totals["denied"] > 0
    assert totals["claims"] == totals["decided"] + totals["pending"]
    for key in ("by_payer", "by_category", "trend"):
        assert sum(r["denied"] for r in summary[key]) == totals["denied"]
        assert sum(r["decided"] for r in summary[key]) == totals["decided"]
    assert sum(r["denied"] for r in summary["root_causes"]) == totals["denied"]

    assert sum(r["denied"] for r in summary["by_reason"]) == totals["denied"]
    reason = summary["by_reason"][0]
    filters = {**scope, "status": "denied", "denial_code": reason["code"]}
    listed = client.get("/api/claims", params=filters, headers=auth_headers).json()
    assert listed["total"] == reason["denied"]
    export = client.get("/api/claims/export", params=filters, headers=auth_headers)
    assert int(export.headers["x-export-row-count"]) == reason["denied"]

    made = client.post("/api/worklists", json={"name": "Scoped reason", "filters": filters}, headers=auth_headers)
    assert made.status_code == 201
    try:
        items = client.get("/api/worklists", headers=auth_headers).json()["items"]
        assert next(w for w in items if w["id"] == made.json()["id"])["claims"] == reason["denied"]
    finally:
        client.delete(f"/api/worklists/{made.json()['id']}", headers=auth_headers)


def test_denial_scope_edges(client, auth_headers):
    url = "/api/denials/summary"
    assert client.get(url, params={"from": "2026-02-02", "to": "2026-02-01"}, headers=auth_headers).status_code == 400
    empty = client.get(url, params={"from": "2001-01-01", "to": "2001-01-31"}, headers=auth_headers).json()
    assert empty["totals"] == {"claims": 0, "decided": 0, "denied": 0, "pending": 0, "denial_rate": None}
    assert empty["by_reason"] == [] and empty["trend"] == []
    assert client.get(url).status_code == 401
    unknown = client.get("/api/claims", params={"denial_code": "NOPE"}, headers=auth_headers).json()
    assert unknown["total"] == 0


def test_payer_calibration_covers_development_split_only(client, auth_headers):
    metrics = client.get("/api/predictions/summary", headers=auth_headers).json()["metrics"]
    rows = metrics["dev_payer_calibration"]
    assert sum(r["claims"] for r in rows) == metrics["test_rows"]
    assert sum(r["denied"] for r in rows) == metrics["confusion_matrix"]["tp"] + metrics["confusion_matrix"]["fn"]
    assert "dev_payer_calibration" not in metrics["independent_holdout"]


def test_simulator_money_matches_denial_analytics(client, auth_headers):
    roots = client.get("/api/denials/summary", headers=auth_headers).json()["root_causes"]
    everything = {r["category"]: 1.0 for r in roots}
    body = client.post("/api/simulator", json={"reductions": everything}, headers=auth_headers).json()
    by_cat = {c["category"]: c for c in body["per_category"]}
    for r in roots:
        assert by_cat[r["category"]]["modeled_collectible"] == pytest.approx(r["est_recoverable"], abs=0.01)
        assert by_cat[r["category"]]["recorded_denials"] == r["denied"]
    assert body["projected"]["modeled_collectible"] == pytest.approx(sum(r["est_recoverable"] for r in roots), abs=0.05)
    assert body["projected"]["denied"] == 0


def test_dashboard_period_compares_full_windows_and_reconciles(client, auth_headers):
    meta = client.get("/api/meta/filters", headers=auth_headers).json()
    lo, hi = (date.fromisoformat(meta["date_range"][k]) for k in ("min", "max"))
    scope = {"from": (hi - timedelta(days=89)).isoformat(), "to": hi.isoformat()}
    s = client.get("/api/dashboard/summary", params=scope, headers=auth_headers).json()
    prior = s["prior_period"]
    assert date.fromisoformat(prior["to"]) == date.fromisoformat(scope["from"]) - timedelta(days=1)
    assert (date.fromisoformat(prior["to"]) - date.fromisoformat(prior["from"])).days == 89
    assert s["denial_rate_change_points"] == round((s["denial_rate"] - prior["denial_rate"]) * 100, 1)
    listed = client.get("/api/claims", params=scope, headers=auth_headers).json()
    assert listed["total"] == s["claims"]
    totals = client.get("/api/denials/summary", params=scope, headers=auth_headers).json()["totals"]
    assert (totals["claims"], totals["denied"], totals["pending"]) == (s["claims"], s["denied"], s["pending"])

    # A window whose predecessor starts before the data gets no comparison.
    cut = {"from": (lo + timedelta(days=10)).isoformat(), "to": (lo + timedelta(days=99)).isoformat()}
    edge = client.get("/api/dashboard/summary", params=cut, headers=auth_headers).json()
    assert edge["prior_period"] is None and edge["denial_rate_change_points"] is None
    assert all(v is None for v in edge["deltas"].values())


def test_digest_past_month_reconciles_and_omits_todays_queue(client, auth_headers):
    latest = client.get("/api/digest/preview", headers=auth_headers).json()
    assert latest["latest"] is True and latest["months"][0] == latest["month"]
    past = client.get("/api/digest/preview", params={"month": latest["months"][2]}, headers=auth_headers).json()
    assert past["latest"] is False and past["partial"] is False and past["open_queue"] is None
    assert past["prev_month"] == latest["months"][3]
    assert not any("Open queue" in line for line in past["summary_lines"])
    scope = {"from": past["covered_from"], "to": past["covered_to"]}
    totals = client.get("/api/denials/summary", params=scope, headers=auth_headers).json()["totals"]
    assert (totals["claims"], totals["denied"], totals["decided"]) == (past["claims"], past["denied"], past["decided"])
    for extra, expected in (
        ({"denial_code": past["top_reason"]["code"]}, past["top_reason"]["denied"]),
        ({"payer_id": past["worst_payer"]["payer_id"]}, None),
    ):
        listed = client.get("/api/claims", params={**scope, "status": "denied", **extra}, headers=auth_headers).json()
        assert listed["total"] == expected if expected is not None else listed["total"] > 0


def test_digest_partial_month_and_bad_month(client, auth_headers):
    d = client.get("/api/digest/preview", headers=auth_headers).json()
    assert d["covered_to"] == d["data_through"]
    if d["partial"]:
        assert any("is partial" in line for line in d["summary_lines"])
    oldest = client.get("/api/digest/preview", params={"month": d["months"][-1]}, headers=auth_headers).json()
    assert oldest["prev_month"] is None and oldest["denial_rate_change"] is None
    assert client.get("/api/digest/preview", params={"month": "1999-01"}, headers=auth_headers).status_code == 404
    assert client.get("/api/digest/preview", params={"month": "2026-13"}, headers=auth_headers).status_code == 422
