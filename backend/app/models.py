"""SQLAlchemy models for the ClaimQuest schema.

All data is synthetic. Members carry no names, addresses or contact details,
only coarse demographic bands, so no PHI can appear by construction.
"""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import Date, DateTime, Float, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


class Payer(Base):
    __tablename__ = "payers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    payer_type: Mapped[str] = mapped_column(String(40))  # commercial | medicare_advantage | medicaid_managed | marketplace | self_funded
    base_denial_rate: Mapped[float] = mapped_column(Float)
    avg_processing_days: Mapped[float] = mapped_column(Float)


class Provider(Base):
    __tablename__ = "providers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    npi: Mapped[str] = mapped_column(String(10), unique=True)  # synthetic NPI, not a real one
    name: Mapped[str] = mapped_column(String(160))
    specialty: Mapped[str] = mapped_column(String(80))
    state: Mapped[str] = mapped_column(String(2))


class Procedure(Base):
    __tablename__ = "procedures"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(8), unique=True)  # synthetic CPT-like code
    description: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(60))
    typical_charge: Mapped[float] = mapped_column(Float)
    prior_auth_likelihood: Mapped[float] = mapped_column(Float)  # 0-1, how often this procedure needs prior auth
    denial_propensity: Mapped[float] = mapped_column(Float)  # 0-1 relative modifier


class DenialReason(Base):
    __tablename__ = "denial_reasons"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code: Mapped[str] = mapped_column(String(12), unique=True)  # synthetic CARC-like code
    category: Mapped[str] = mapped_column(String(60))
    description: Mapped[str] = mapped_column(String(240))
    root_cause: Mapped[str] = mapped_column(Text)
    recommended_action: Mapped[str] = mapped_column(Text)


class Member(Base):
    __tablename__ = "members"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    member_ref: Mapped[str] = mapped_column(String(16), unique=True)
    age_band: Mapped[str] = mapped_column(String(8))  # 0-17, 18-34, 35-49, 50-64, 65+
    gender: Mapped[str] = mapped_column(String(1))  # F / M / X
    plan_type: Mapped[str] = mapped_column(String(40))


class Claim(Base):
    __tablename__ = "claims"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    claim_number: Mapped[str] = mapped_column(String(20), unique=True, index=True)
    member_id: Mapped[int] = mapped_column(ForeignKey("members.id"), index=True)
    provider_id: Mapped[int] = mapped_column(ForeignKey("providers.id"), index=True)
    payer_id: Mapped[int] = mapped_column(ForeignKey("payers.id"), index=True)
    procedure_id: Mapped[int] = mapped_column(ForeignKey("procedures.id"), index=True)
    service_date: Mapped[date] = mapped_column(Date, index=True)
    received_date: Mapped[date] = mapped_column(Date)
    processed_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    charge_amount: Mapped[float] = mapped_column(Numeric(12, 2))
    paid_amount: Mapped[float] = mapped_column(Numeric(12, 2))
    status: Mapped[str] = mapped_column(String(12), index=True)  # paid | denied | pending
    denial_reason_id: Mapped[int | None] = mapped_column(ForeignKey("denial_reasons.id"), nullable=True)
    submission_channel: Mapped[str] = mapped_column(String(12))  # electronic | paper | portal
    prior_auth_obtained: Mapped[int] = mapped_column(Integer)  # 1 yes, 0 no, -1 not required
    units: Mapped[int] = mapped_column(Integer, default=1)

    member: Mapped[Member] = relationship()
    provider: Mapped[Provider] = relationship()
    payer: Mapped[Payer] = relationship()
    procedure: Mapped[Procedure] = relationship()
    denial_reason: Mapped[DenialReason | None] = relationship()


class ClaimEvent(Base):
    __tablename__ = "claim_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    claim_id: Mapped[int] = mapped_column(ForeignKey("claims.id"), index=True)
    event_type: Mapped[str] = mapped_column(String(24))  # submitted | received | adjudicated_paid | adjudicated_denied
    event_date: Mapped[date] = mapped_column(Date)
    note: Mapped[str] = mapped_column(String(240), default="")


class Prediction(Base):
    __tablename__ = "predictions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    claim_id: Mapped[int] = mapped_column(ForeignKey("claims.id"), unique=True, index=True)
    model_version: Mapped[str] = mapped_column(String(24))
    risk_score: Mapped[float] = mapped_column(Float, index=True)
    risk_band: Mapped[str] = mapped_column(String(8))  # low | medium | high
    top_factors: Mapped[str] = mapped_column(Text)  # JSON list of human-readable factors
    scored_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    claim: Mapped[Claim] = relationship()


class ProductEvent(Base):
    """Synthetic product-usage telemetry powering the Product Insights page.

    These events describe fictional ClaimQuest users, not real people.
    """
    __tablename__ = "product_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_ref: Mapped[str] = mapped_column(String(16), index=True)
    account_name: Mapped[str] = mapped_column(String(80))
    feature: Mapped[str] = mapped_column(String(40), index=True)
    event: Mapped[str] = mapped_column(String(40))
    occurred_at: Mapped[datetime] = mapped_column(DateTime, index=True)
