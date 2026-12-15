"""AI assistant: natural-language answers over the claims dataset.

Follow-ups: the client echoes back each answer's intent and entities as
`context`; follow-up questions ("what about Meridian?", "break that down by
payer") resolve deterministically against that context before any LLM call.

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
from calendar import monthrange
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


def _rate_label(denied: int, decided: int) -> str:
    return f"{denied / decided:.1%}" if decided else "N/A"


def _answer_denial_rate(db: Session, payer: str | None = None) -> dict:
    kpi = analytics.payer_kpi(db, payer) if payer else analytics.kpi_summary(db)
    if not kpi or not kpi["claims"]:
        return {"answer": "No claims in this scope yet.", "table": [], "chart": None}
    trend = analytics.payer_monthly_trend(db, payer) if payer else analytics.monthly_trend(db)
    _, latest = analytics.date_bounds(db)
    partial = latest.day < monthrange(latest.year, latest.month)[1]
    scope = payer or "All payers"
    overall = _rate_label(kpi["denied"], kpi["claims"] - kpi["pending"])
    return {
        "answer": (
            f"{scope}: {overall} denial rate among decided claims. "
            f"{kpi['denied']:,} denied, {kpi['pending']:,} pending, {kpi['claims']:,} total."
        ),
        "table": [{"month": t["month"][:7], "decided_claims": t["decided"], "denied": t["denied"],
                   "denial_rate": _rate_label(t["denied"], t["decided"])} for t in trend[-6:]],
        "chart": {"type": "line", "title": f"Monthly denial rate: {scope}", "format": "percent",
                  "x": [t["month"][:7] for t in trend],
                  "y": [t["denied"] / t["decided"] if t["decided"] else None for t in trend],
                  "note": f"Service dates through {latest.isoformat()}. "
                          + (f"{latest:%B %Y} is partial. " if partial else "")
                          + "Denial rate = denied / decided claims. Pending claims are excluded."},
    }


def _answer_top_payer(db: Session) -> dict:
    rows = analytics.denials_by_payer(db)
    if not rows:
        return {"answer": "No claims in this scope yet.", "table": [], "chart": None}
    decided = [r for r in rows if r["decided"]]
    if not decided:
        return {"answer": "No decided claims to compare yet.", "table": [], "chart": None}
    worst = max(decided, key=lambda r: r["denied"] / r["decided"])
    most = max(rows, key=lambda r: r["denied"])
    return {
        "answer": (
            f"{worst['payer']} has the highest denial rate at {_rate_label(worst['denied'], worst['decided'])} "
            f"({worst['denied']:,} of {worst['decided']:,} decided claims). By raw volume, {most['payer']} "
            f"denies the most claims ({most['denied']:,})."
        ),
        "table": [{"payer": r["payer"], "decided_claims": r["decided"], "denied": r["denied"],
                   "denial_rate": _rate_label(r["denied"], r["decided"]),
                   "avg_days": r["avg_processing_days"]} for r in rows],
        "chart": {"type": "bar", "title": "Denial rate by payer", "format": "percent",
                  "x": [r["payer"] for r in rows],
                  "y": [r["denied"] / r["decided"] if r["decided"] else None for r in rows],
                  "note": "Denial rate = denied / decided claims. Pending claims are excluded."},
    }


def _answer_top_reasons(db: Session, payer: str | None = None) -> dict:
    rows = analytics.denials_by_reason(db, limit=8, payer=payer)
    if not rows:
        return {"answer": "No recorded denials in this scope yet.", "table": [], "chart": None}
    top = rows[:3]
    actions = " ".join(f"For {r['category'].lower()} denials ({r['description'].lower()}): {r['recommended_action']}" for r in top[:2])
    top_desc = ", ".join(r["description"].lower() + " (" + format(r["denied"], ",") + ")" for r in top)
    scope = f" for {payer}" if payer else ""
    return {
        "answer": (
            f"The top denial reasons{scope} are {top_desc}. "
            f"{actions}"
        ),
        "table": [{"code": r["code"], "reason": r["description"], "category": r["category"],
                   "denied": r["denied"], "share": f"{r['share']:.1%}",
                   "billed_charges": _fmt_money(r["charges_at_stake"])} for r in rows],
        "chart": {"type": "bar", "title": f"Top denial reasons{scope}",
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
        "chart": {"type": "bar", "title": "Modeled collectible by denial category (hypothetical)", "format": "currency",
                  "x": [r["category"] for r in roots], "y": [r["est_recoverable"] for r in roots],
                  "note": "Hypothetical scenario estimate - historical paid-amount basis x 65% recovery "
                          "assumption; not realized revenue. Billed charges are not collectible revenue."},
    }


def _answer_processing_time(db: Session, payer: str | None = None) -> dict:
    rows = analytics.denials_by_payer(db)
    if payer:
        rows = [r for r in rows if r["payer"] == payer]
    if not rows:
        return {"answer": "No claims in this scope yet.", "table": [], "chart": None}
    if payer:
        value = rows[0]["avg_processing_days"]
        return {
            "answer": f"{payer} averages {value:g} days from receipt to processing for processed claims.",
            "table": [{"payer": payer, "avg_processing_days": value}], "chart": None,
        }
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
        "chart": {"type": "bar", "title": "Denial rate by procedure category", "format": "percent",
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
            WHERE c.status = 'pending'
            ORDER BY pr.risk_score DESC, c.claim_number LIMIT 8
            """
        )
    ).all()
    if not rows:
        return {"answer": "No scored pending claims are available in the open queue.", "table": [], "chart": None}
    return {
        "answer": (
            f"These {len(rows)} pending claims have the highest model scores for documentation review. "
            "Scores are illustrative, not coverage or care decisions. Billed charges are not collectible revenue."
        ),
        "table": [{"claim": r.claim_number, "payer": r.payer, "billed_charge": _fmt_money(r.charge),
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
    ("work_first", r"work first|prioriti[sz]e|highest risk|which claims", _answer_work_first),
    ("simulator", r"what.if|cutting|reduce|half|simulat", _answer_simulator_hint),
    ("top_payer", r"which payer|payer.*denies|worst payer|denies the most", _answer_top_payer),
    ("top_reasons", r"top (?:denial )?reasons|denial reasons|root cause|why.*denied", _answer_top_reasons),
    ("revenue_at_stake", r"revenue|at stake|recover|dollar|\$", _answer_revenue_at_stake),
    ("processing_time", r"processing time|how long|slowest|fastest", _answer_processing_time),
    ("categories", r"categor|procedure|specialty", _answer_categories),
    ("denial_rate", r"denial rate|trend|over time|\bmonthly\b", _answer_denial_rate),
]

PAYER_TOPICS = {"denial_rate", "top_reasons", "processing_time"}
FOLLOWUP = re.compile(r"^(?:what about|how about|and for|and what about)\s+(.+?)[?.!]*$")
BREAKDOWN = re.compile(r"^(?:break (?:that|it) down by|show (?:that|it) by|by)\s+(\w+)[?.!]*$")


def _payer_matches(db: Session, q: str) -> set[str]:
    names = [r[0] for r in db.execute(text("SELECT name FROM payers")).all()]
    return {name for name in names if any(
        re.search(rf"(?<!\w){re.escape(alias)}(?!\w)", q)
        for alias in (name.lower(), name.split()[0].lower())
    )}


def _run_intent(db: Session, intent: str, q: str, payer: str | None = None,
                followup: bool = False) -> dict:
    handler = next(h for name, _, h in INTENTS if name == intent)
    if handler is _answer_simulator_hint:
        result = handler(db, q)
    elif intent in PAYER_TOPICS:
        result = handler(db, payer=payer)
    else:
        result = handler(db)
    return {**result, "intent": intent, "entities": {"payer": payer},
            **({"followup": {"intent": intent, "payer": payer}} if followup else {})}


def _clarify(message: str) -> dict:
    return {"answer": message, "table": [], "chart": None, "intent": "clarification",
            "entities": {"payer": None}}


def _resolve(db: Session, q: str, context: dict | None) -> dict | None:
    last = (context or {}).get("last_intent")
    prior_payer = (context or {}).get("payer")
    payers = _payer_matches(db, q)
    follow = FOLLOWUP.fullmatch(q)
    breakdown = BREAKDOWN.fullmatch(q)
    if len(payers) > 1:
        return _clarify("I can filter to one synthetic payer at a time. Which payer should I use?")
    payer = next(iter(payers), None)
    if breakdown:
        if prior_payer and prior_payer not in _payer_matches(db, prior_payer.lower()):
            return _clarify("The previous payer is no longer available. Start with a new payer question.")
        target = breakdown.group(1)
        if last == "denial_rate" and target in {"month", "months"}:
            return _run_intent(db, last, q, payer=prior_payer, followup=True)
        if last == "denial_rate" and not prior_payer and target in {"payer", "payers"}:
            return _run_intent(db, "top_payer", q, followup=True)
        return _clarify("That breakdown isn't supported for this topic. Try 'denial rate by payer' or ask for a payer's top denial reasons.")
    if follow:
        if not payer or follow.group(1).strip() not in {payer.lower(), payer.split()[0].lower()}:
            return _clarify("Name one payer in this synthetic dataset, such as Meridian Health Plan or Cascade Blue.")
        if last not in PAYER_TOPICS and last != "top_payer":
            return _clarify("Start with a denial rate, top denial reasons, or processing time question, then ask about another payer.")
        return _run_intent(db, "denial_rate" if last == "top_payer" else last, q, payer, followup=True)
    if not payer and re.search(r"denial rate by payers?\b", q):
        return _run_intent(db, "top_payer", q)
    for name, pattern, _ in INTENTS:
        if re.search(pattern, q):
            if payer and name not in PAYER_TOPICS:
                return _clarify("That payer-specific question isn't supported. Try its denial rate, top denial reasons, or processing time.")
            if name in PAYER_TOPICS or name in {"top_payer", "work_first"}:
                if name in PAYER_TOPICS and not payer and re.search(r"\b(?:for|at)\s+[a-z]", q):
                    return _clarify("I couldn't identify a synthetic payer. Try a name such as Meridian Health Plan or ask for the overall metric.")
                return _run_intent(db, name, q, payer)
            return None
    return None


def _default_answer(db: Session, q: str) -> dict:
    for name, pattern, _ in INTENTS:
        if re.search(pattern, q):
            return _run_intent(db, name, q)
    kpi = analytics.kpi_summary(db)
    return {
        "answer": (
            f"This synthetic dataset has {kpi['claims']:,} claims and a {kpi['denial_rate']:.1%} denial rate. "
            "Try asking about denial trends, top denial reasons, processing times, or which claims to work first."
        ),
        "table": [], "chart": None, "intent": "fallback", "entities": {"payer": None},
    }


def deterministic_answer(db: Session, question: str, context: dict | None = None) -> dict:
    q = question.strip().lower()
    return _resolve(db, q, context) or _default_answer(db, q)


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
        "with one administrative action, never a coverage or care recommendation. Label the data synthetic. "
        "Billed charges are not collectible revenue. Label modeled amounts hypothetical and disclose the "
        "historical paid-amount basis and 65% recovery assumption for modeled collectible amounts."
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


def answer(db: Session, question: str, context: dict | None = None) -> dict:
    q = question.strip().lower()
    structured = _resolve(db, q, context)
    if structured is not None:
        return {**structured, "mode": "deterministic", "fallback": False}
    via_llm = llm_answer(db, question)
    if via_llm is not None:
        return {**via_llm, "fallback": False, "intent": "llm", "entities": {"payer": None}}
    return {**_default_answer(db, q), "mode": "deterministic", "fallback": bool(config.LLM_API_KEY)}
