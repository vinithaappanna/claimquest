-- 003_audit_log.sql: who did what. Demo-grade append-only record of write
-- actions (worklist create/delete, CSV export). Details hold filters and
-- counts only, never claim rows or member data.
CREATE TABLE IF NOT EXISTS audit_log (
    id SERIAL PRIMARY KEY,
    at TIMESTAMP NOT NULL DEFAULT now(),
    actor VARCHAR(80) NOT NULL,
    role VARCHAR(16) NOT NULL,
    action VARCHAR(40) NOT NULL,
    detail JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON audit_log (at DESC);
