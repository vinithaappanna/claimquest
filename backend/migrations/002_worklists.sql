-- 002_worklists.sql — named worklists: saved explorer filter sets.
CREATE TABLE IF NOT EXISTS worklists (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL UNIQUE,
    filters JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMP NOT NULL DEFAULT now()
);
