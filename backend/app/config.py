"""Runtime configuration, sourced entirely from environment variables.

Nothing secret is hardcoded here. Demo defaults exist so a fresh clone runs
locally with zero setup; every value can be overridden via the environment.
"""
from __future__ import annotations

import os


def _get(name: str, default: str) -> str:
    value = os.environ.get(name, "").strip()
    return value if value else default


DATABASE_URL = _get(
    "DATABASE_URL",
    "postgresql+psycopg2://claimquest:claimquest@localhost:5432/claimquest",
)

# Demo credentials (sample only, documented in README). Override in real deployments.
DEMO_USERNAME = _get("CLAIMQUEST_DEMO_USERNAME", "demo")
DEMO_PASSWORD = _get("CLAIMQUEST_DEMO_PASSWORD", "claimquest-demo")

# Second demo account with the read-only "viewer" role (demo-grade RBAC).
VIEWER_USERNAME = _get("CLAIMQUEST_VIEWER_USERNAME", "viewer")
VIEWER_PASSWORD = _get("CLAIMQUEST_VIEWER_PASSWORD", "claimquest-viewer")

# Token signing secret. A weak default keeps local dev zero-config; override for real use.
SECRET_KEY = _get("CLAIMQUEST_SECRET_KEY", "change-me-in-production")
TOKEN_TTL_SECONDS = int(_get("CLAIMQUEST_TOKEN_TTL_SECONDS", str(12 * 3600)))

# Seeding
SEED_CLAIMS = int(_get("SEED_CLAIMS", "52000"))
SEED_RANDOM_SEED = int(_get("SEED_RANDOM_SEED", "42"))

# Optional LLM for the assistant. Empty key -> deterministic fallback engine.
LLM_API_KEY = _get("LLM_API_KEY", "")
LLM_BASE_URL = _get("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
LLM_MODEL = _get("LLM_MODEL", "gpt-4o-mini")
LLM_TIMEOUT_SECONDS = float(_get("LLM_TIMEOUT_SECONDS", "20"))

MODEL_DIR = os.environ.get(
    "CLAIMQUEST_MODEL_DIR",
    os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "ml", "artifacts"),
)
