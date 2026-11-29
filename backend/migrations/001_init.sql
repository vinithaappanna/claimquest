-- 001_init.sql — initial ClaimQuest schema (PostgreSQL).
-- All contents are synthetic; members carry demographic bands only, never PHI.

CREATE TABLE IF NOT EXISTS payers (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL UNIQUE,
    payer_type VARCHAR(40) NOT NULL,
    base_denial_rate DOUBLE PRECISION NOT NULL,
    avg_processing_days DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS providers (
    id SERIAL PRIMARY KEY,
    npi VARCHAR(10) NOT NULL UNIQUE,
    name VARCHAR(160) NOT NULL,
    specialty VARCHAR(80) NOT NULL,
    state VARCHAR(2) NOT NULL
);

CREATE TABLE IF NOT EXISTS procedures (
    id SERIAL PRIMARY KEY,
    code VARCHAR(8) NOT NULL UNIQUE,
    description VARCHAR(200) NOT NULL,
    category VARCHAR(60) NOT NULL,
    typical_charge DOUBLE PRECISION NOT NULL,
    prior_auth_likelihood DOUBLE PRECISION NOT NULL,
    denial_propensity DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS denial_reasons (
    id SERIAL PRIMARY KEY,
    code VARCHAR(12) NOT NULL UNIQUE,
    category VARCHAR(60) NOT NULL,
    description VARCHAR(240) NOT NULL,
    root_cause TEXT NOT NULL,
    recommended_action TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
    id SERIAL PRIMARY KEY,
    member_ref VARCHAR(16) NOT NULL UNIQUE,
    age_band VARCHAR(8) NOT NULL,
    gender VARCHAR(1) NOT NULL,
    plan_type VARCHAR(40) NOT NULL
);

CREATE TABLE IF NOT EXISTS claims (
    id SERIAL PRIMARY KEY,
    claim_number VARCHAR(20) NOT NULL UNIQUE,
    member_id INTEGER NOT NULL REFERENCES members(id),
    provider_id INTEGER NOT NULL REFERENCES providers(id),
    payer_id INTEGER NOT NULL REFERENCES payers(id),
    procedure_id INTEGER NOT NULL REFERENCES procedures(id),
    service_date DATE NOT NULL,
    received_date DATE NOT NULL,
    processed_date DATE,
    charge_amount NUMERIC(12,2) NOT NULL,
    paid_amount NUMERIC(12,2) NOT NULL,
    status VARCHAR(12) NOT NULL,
    denial_reason_id INTEGER REFERENCES denial_reasons(id),
    submission_channel VARCHAR(12) NOT NULL,
    prior_auth_obtained INTEGER NOT NULL,
    units INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_claims_claim_number ON claims (claim_number);
CREATE INDEX IF NOT EXISTS ix_claims_member ON claims (member_id);
CREATE INDEX IF NOT EXISTS ix_claims_provider ON claims (provider_id);
CREATE INDEX IF NOT EXISTS ix_claims_payer ON claims (payer_id);
CREATE INDEX IF NOT EXISTS ix_claims_procedure ON claims (procedure_id);
CREATE INDEX IF NOT EXISTS ix_claims_service_date ON claims (service_date);
CREATE INDEX IF NOT EXISTS ix_claims_status ON claims (status);

CREATE TABLE IF NOT EXISTS claim_events (
    id SERIAL PRIMARY KEY,
    claim_id INTEGER NOT NULL REFERENCES claims(id),
    event_type VARCHAR(24) NOT NULL,
    event_date DATE NOT NULL,
    note VARCHAR(240) NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_claim_events_claim ON claim_events (claim_id);

CREATE TABLE IF NOT EXISTS predictions (
    id SERIAL PRIMARY KEY,
    claim_id INTEGER NOT NULL UNIQUE REFERENCES claims(id),
    model_version VARCHAR(24) NOT NULL,
    risk_score DOUBLE PRECISION NOT NULL,
    risk_band VARCHAR(8) NOT NULL,
    top_factors TEXT NOT NULL,
    scored_at TIMESTAMP NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_predictions_score ON predictions (risk_score);

CREATE TABLE IF NOT EXISTS product_events (
    id SERIAL PRIMARY KEY,
    user_ref VARCHAR(16) NOT NULL,
    account_name VARCHAR(80) NOT NULL,
    feature VARCHAR(40) NOT NULL,
    event VARCHAR(40) NOT NULL,
    occurred_at TIMESTAMP NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_product_events_user ON product_events (user_ref);
CREATE INDEX IF NOT EXISTS ix_product_events_feature ON product_events (feature);
CREATE INDEX IF NOT EXISTS ix_product_events_time ON product_events (occurred_at);
