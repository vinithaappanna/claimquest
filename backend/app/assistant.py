"""AI assistant: natural-language answers over the claims dataset.

Two modes:
- Deterministic analytics engine (default, no external calls): parses the
  question into an intent and answers from live SQL aggregations. Always
  available, auditable, and safe for a demo dataset.
- LLM mode (optional): when LLM_API_KEY is configured, the question plus a
  compact, freshly-computed data context is sent to an OpenAI-compatible
  chat-completions endpoint. Any failure falls back to the deterministic
  engine, so the feature never breaks.
"""
from __future__ import annotations

import json
import re

import httpx
from sqlalchemy import text
from sqlalchemy.orm import Session

from . import analytics, config

SUGGESTED_QUESTIONS = [
    "What is our overall denial rate and how is it trending?",
    "Which payer denies the most claims?",
    "What are the top denial reasons and what should we do about them?",
    "Which claims should we work first this week?",
    "How much revenue is at stake from denials?",
    "How long does each payer take to process claims?",
    "Which procedure categories have the highest denial rates?",
    "How would cutting eligibility denials in half affect revenue?",
]


def _fmt_money(x: float) -> str:
    return f"${x:,.0f}"


def _answer_denial_rate(db: Session) -> dict:
    kpi = analytics.kpi_summary(db)
    trend = analytics.monthly_trend(db)
    last3 = trend[-3:]
    drift = None
    d = kpi["deltas"].get("denial_rate")
    if d is not None:
        drift = f" That is {abs(d):.1%} {'higher' if d > 0 else 'lower'} than the prior period."
    text_answer = (
        f"The current denial rate is {kpi['denial_rate']:.1%} across "
        f"{kpi['claims']:,} claims ({kpi['denied']:,} denied).{drift or ''} "
        f"Recent months: " + ", ".join(f"{t['month'][:7]} at {t['denial_rate']:.1%}" for t in last3) + "."
    )
    return {
        "answer": text_answer,
        "table": [{"month": t["month"][:7], "claims": t["claims"], "denied": t["denied"],
                   "denial_rate": f"{t['denial_rate']:.1%}"} for t in trend[-6:]],
        "chart": {"type": "line", "title": "Monthly denial rate",
                  "x": [t["month"][:7] for t in trend], "y": [t["denial_rate"] for t in trend]},
    }


def _answer_top_payer(db: Session) -> dict:
    rows = analytics.denials_by_payer(db)
    worst = max(rows, key=lambda r: r["denial_rate"])
    most = max(rows, key=lambda r: r["denied"])
    return {
        "answer": (
            f"{worst['payer']} has the highest denial rate at {worst['denial_rate']:.1%} "
            f"({worst['denied']:,} of {worst['claims']:,} claims). By raw volume, {most['payer']} "
            f"denies the most claims ({most['denied']:,})."
        ),
        "table": [{"payer": r["payer"], "claims": r["claims"], "denied": r["denied"],
                   "denial_rate": f"{r['denial_rate']:.1%}",
                   "avg_days": r["avg_processing_days"]} for r in rows],
        "chart": {"type": "bar", "title": "Denial rate by payer",
                  "x": [r["payer"] for r in rows], "y": [r["denial_rate"] for r in rows]},
    }


def _answer_top_reasons(db: Session) -> dict:
    rows = analytics.denials_by_reason(db, limit=8)
    top = rows[:3]
    actions = " ".join(f"For {r['category'].lower()} denials ({r['description'].lower()}): {r['recommended_action']}" for r in top[:2])
    top_desc = ", ".join(r["description"].lower() + " (" + format(r["denied"], ",") + ")" for r in top)
    return {
        "answer": (
            f"The top denial reasons are {top_desc}. "
            f"{actions}"
        ),
        "table": [{"code": r["code"], "reason": r["description"], "category": r["category"],
                   "denied": r["denied"], "share": f"{r['share']:.1%}",
                   "charges_at_stake": _fmt_money(r["charges_at_stake"])} for r in rows],
        "chart": {"type": "bar", "title": "Top denial reasons",
                  "x": [r["code"] for r in rows], "y": [r["denied"] for r in rows]},
    }


def _answer_revenue_at_stake(db: Session) -> dict:
    roots = analytics.root_causes(db)
    total = sum(r["charges_at_stake"] for r in roots)
    recoverable = sum(r["est_recoverable"] for r in roots)
    biggest = roots[0]
    return {
        "answer": (
            f"Denied claims represent {_fmt_money(total)} in billed charges (billed charges are not collectible "
            f"revenue). On the historical paid-amount basis with the documented 65% recovery assumption, the modeled "
            f"collectible amount is roughly {_fmt_money(recoverable)} - a hypothetical scenario estimate, not realized "
            f"revenue. The largest recorded reason category is {biggest['category'].lower()} with "
            f"{biggest['denied']:,} denials and {_fmt_money(biggest['est_recoverable'])} modeled collectible."
        ),
        "table": [{"category": r["category"], "denied": r["denied"],
                   "billed_charges": _fmt_money(r["charges_at_stake"]),
                   "modeled_collectible": _fmt_money(r["est_recoverable"])} for r in roots],
        "chart": {"type": "bar", "title": "Modeled collectible by denial category (hypothetical)",
                  "x": [r["category"] for r in roots], "y": [r["est_recoverable"] for r in roots],
                  "note": "Hypothetical scenario estimate - historical paid-amount basis x 65% recovery "
                          "assumption; not realized revenue. Billed charges are not collectible revenue."},
    }


def _answer_processing_time(db: Session) -> dict:
    rows = analytics.denials_by_payer(db)
    slowest = max(rows, key=lambda r: r["avg_processing_days"])
    fastest = min(rows, key=lambda r: r["avg_processing_days"])
    return {
        "answer": (
            f"{slowest['payer']} is the slowest payer at {slowest['avg_processing_days']} days average; "
            f"{fastest['payer']} is fastest at {fastest['avg_processing_days']} days. Slow payers correlate "
            f"with timely-filing risk on resubmissions."
        ),
        "table": [{"payer": r["payer"], "avg_processing_days": r["avg_processing_days"],
                   "claims": r["claims"]} for r in sorted(rows, key=lambda r: -r["avg_processing_days"])],
        "chart": {"type": "bar", "title": "Average processing days by payer",
                  "x": [r["payer"] for r in rows], "y": [r["avg_processing_days"] for r in rows]},
    }


def _answer_categories(db: Session) -> dict:
    rows = analytics.denials_by_category(db)
    worst = max(rows, key=lambda r: r["denial_rate"])
    return {
        "answer": (
            f"{worst['category']} has the highest category denial rate at {worst['denial_rate']:.1%}. "
            f"High-scrutiny categories typically need tighter documentation and prior-auth discipline."
        ),
        "table": [{"category": r["category"], "claims": r["claims"], "denied": r["denied"],
                   "denial_rate": f"{r['denial_rate']:.1%}"} for r in rows],
        "chart": {"type": "bar", "title": "Denial rate by procedure category",
                  "x": [r["category"] for r in rows], "y": [r["denial_rate"] for r in rows]},
    }


def _answer_work_first(db: Session) -> dict:
    rows = db.execute(
        text(
            """
            SELECT c.claim_number, c.charge_amount::float AS charge, p.name AS payer,
                   pr.risk_score, pr.top_factors
            FROM predictions pr JOIN claims c ON c.id = pr.claim_id
            JOIN payers p ON p.id = c.payer_id
            WHERE c.status IN ('pending', 'denied')
            ORDER BY pr.risk_score * c.charge_amount DESC LIMIT 8
            """
        )
    ).all()
    if not rows:
        return {"answer": "No scored claims are available yet. Run model training first.", "table": [], "chart": None}
    total = sum(r.charge for r in rows)
    return {
        "answer": (
            f"Prioritize the highest expected-value claims: the top 8 by denial risk x charge "
            f"carry {_fmt_money(total)} in charges. The riskiest is {rows[0].claim_number} "
            f"({_fmt_money(rows[0].charge)}, {rows[0].payer}, {rows[0].risk_score:.0%} denial risk)."
        ),
        "table": [{"claim": r.claim_number, "payer": r.payer, "charge": _fmt_money(r.charge),
                   "risk": f"{r.risk_score:.0%}",
                   "top_factor": json.loads(r.top_factors)[0]["factor"] if r.top_factors else ""} for r in rows],
        "chart": None,
    }


def _answer_simulator_hint(db: Session, question: str) -> dict:
    from .simulator import run_simulation

    pct = 0.5
    m = re.search(r"(\d+)\s*%", question)
    if m:
        pct = min(int(m.group(1)), 100) / 100.0
    category = "Eligibility" if "eligib" in question.lower() else None
    payload = {"reductions": {category or "Eligibility": pct}} if category else {"reductions": {"Eligibility": pct}}
    result = run_simulation(db, payload)
    return {
        "answer": result["narrative"],
        "table": [{"metric": r["metric"], "baseline": r["baseline"], "projected": r["projected"]}
                  for r in result["impact_table"]],
        "chart": None,
    }


INTENTS = [
    (r"work first|prioriti[sz]e|highest risk|which claims", _answer_work_first),
    (r"denial rate|trend|over time|month", _answer_denial_rate),
    (r"which payer|payer.*denies|worst payer|denies the most", _answer_top_payer),
    (r"top denial reason|denial reasons|root cause|why.*denied", _answer_top_reasons),
    (r"revenue|at stake|recover|dollar|\$", _answer_revenue_at_stake),
    (r"processing time|how long|slowest|fastest|days", _answer_processing_time),
    (r"categor|procedure|specialty", _answer_categories),
    (r"what.if|cut|reduce|half|impact|simulat", _answer_simulator_hint),
]


def deterministic_answer(db: Session, question: str) -> dict:
    q = question.lower()
    for pattern, handler in INTENTS:
        if re.search(pattern, q):
            return handler(db, q) if handler is _answer_simulator_hint else handler(db)
    kpi = analytics.kpi_summary(db)
    return {
        "answer": (
            f"I can answer questions about this synthetic claims dataset. Headline: "
            f"{kpi['claims']:,} claims, {kpi['denial_rate']:.1%} denial rate, "
            f"{_fmt_money(kpi['total_paid'])} paid, {kpi['avg_processing_days']} days average processing. "
            "Try asking about denial trends, payers, top denial reasons, revenue at stake, "
            "processing times, or which claims to work first."
        ),
        "table": [],
        "chart": None,
    }


def _llm_context(db: Session) -> dict:
    return {
        "kpi": analytics.kpi_summary(db),
        "trend_last_6": analytics.monthly_trend(db)[-6:],
        "top_reasons": analytics.denials_by_reason(db, limit=5),
        "payers": analytics.denials_by_payer(db),
        "root_causes": analytics.root_causes(db),
    }


def llm_answer(db: Session, question: str) -> dict | None:
    """Call an OpenAI-compatible endpoint with a data-grounded prompt.
    Returns None on any problem so the caller falls back deterministically."""
    if not config.LLM_API_KEY:
        return None
    context = _llm_context(db)
    system = (
        "You are the ClaimQuest assistant for a synthetic healthcare claims dataset. "
        "Answer ONLY from the JSON context provided. If the answer is not in the context, say so "
        "and suggest a question the context can answer. Be concise, use specific numbers, and end "
        "with one concrete recommended action. The data is synthetic; say so if asked."
    )
    try:
        resp = httpx.post(
            f"{config.LLM_BASE_URL}/chat/completions",
            headers={"Authorization": f"Bearer {config.LLM_API_KEY}"},
            json={
                "model": config.LLM_MODEL,
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": f"Context JSON:\n{json.dumps(context)[:12000]}\n\nQuestion: {question}"},
                ],
                "temperature": 0.2,
                "max_tokens": 400,
            },
            timeout=config.LLM_TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
        content = resp.json()["choices"][0]["message"]["content"].strip()
        return {"answer": content, "table": [], "chart": None, "mode": "llm"}
    except Exception:
        return None


def answer(db: Session, question: str) -> dict:
    via_llm = llm_answer(db, question)
    if via_llm is not None:
        via_llm["fallback"] = False
        return via_llm
    result = deterministic_answer(db, question)
    result["mode"] = "deterministic"
    result["fallback"] = bool(config.LLM_API_KEY)  # key set but LLM unreachable
    return result
