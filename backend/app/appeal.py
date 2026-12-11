"""Deterministic, documentation-only appeal drafts for the synthetic demo."""
from datetime import date

from pydantic import BaseModel


class AppealDraft(BaseModel):
    template_version: str
    checklist: list[str]
    letter: str


# Deliberate allowlist: never branch into medical necessity, coverage,
# clinical assertions, or every denial a payer happens to label documentation.
_TEMPLATES = {
    "CQD01": (
        "Confirm which signed records the denial notice requests.",
        "[List signed records verified against the denial notice.]",
    ),
    "CQD02": (
        "Confirm the operative report is signed and matches the service date.",
        "[List the verified operative report, if available.]",
    ),
}


def is_supported(status: str, denial_code: str | None) -> bool:
    return status == "denied" and denial_code in _TEMPLATES


def build_draft(claim_number: str, service_date: date, payer: str, denial_code: str) -> AppealDraft:
    review_step, placeholder = _TEMPLATES[denial_code]
    return AppealDraft(
        template_version="documentation-v1",
        checklist=[
            "Check the denial notice for the appeal deadline and submission channel.",
            review_step,
            "Have a reviewer verify the facts and replace placeholders before any submission.",
        ],
        letter=(
            "SYNTHETIC DEMO • DRAFT FOR HUMAN REVIEW • DO NOT SEND\n\n"
            f"To: {payer} appeals team\n"
            f"Re: Documentation review for claim {claim_number}\n"
            f"Service date: {service_date.isoformat()} | Recorded denial code: {denial_code}\n\n"
            "We request review of the recorded documentation denial. Please confirm whether the "
            "verified records listed below address the documentation requested.\n\n"
            f"Records for reviewer to confirm: {placeholder}\n\n"
            "Sincerely,\n[Reviewer name and department]"
        ),
    )
