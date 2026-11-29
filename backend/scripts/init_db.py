"""Apply SQL migrations in order. Tracks applied versions in schema_migrations.

Usage: python -m scripts.init_db
"""
from __future__ import annotations

import pathlib

from sqlalchemy import text

from app.db import engine

MIGRATIONS_DIR = pathlib.Path(__file__).resolve().parent.parent / "migrations"


def applied_versions() -> set[str]:
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(40) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT now())"))
        return {r[0] for r in conn.execute(text("SELECT version FROM schema_migrations"))}


def apply_all() -> list[str]:
    done = applied_versions()
    applied = []
    files = sorted(MIGRATIONS_DIR.glob("*.sql"))
    for path in files:
        version = path.stem
        if version in done:
            continue
        sql = path.read_text()
        # drop comment lines first so semicolons inside comments cannot split statements
        sql = "\n".join(
            line for line in sql.splitlines() if not line.strip().startswith("--")
        )
        with engine.begin() as conn:
            for statement in sql.split(";"):
                stmt = statement.strip()
                if stmt:
                    conn.execute(text(stmt))
            conn.execute(text("INSERT INTO schema_migrations (version) VALUES (:v)"), {"v": version})
        applied.append(version)
    return applied


if __name__ == "__main__":
    result = apply_all()
    print("applied migrations:", ", ".join(result) if result else "none (up to date)")
