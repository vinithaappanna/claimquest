"""Minimal demo authentication.

Sample credentials come from the environment (documented defaults for local
demo). Tokens are HMAC-signed, timestamped payloads verified on each request.
This is demo-grade auth for a portfolio app, not a production identity system;
the PRD lists SSO/RBAC as a roadmap item.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from . import config

_bearer = HTTPBearer(auto_error=False)


def _sign(payload_b64: str) -> str:
    return hmac.new(config.SECRET_KEY.encode(), payload_b64.encode(), hashlib.sha256).hexdigest()


def issue_token(username: str) -> str:
    payload = {"sub": username, "iat": int(time.time()), "exp": int(time.time()) + config.TOKEN_TTL_SECONDS}
    payload_b64 = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    return f"{payload_b64}.{_sign(payload_b64)}"


def verify_token(token: str) -> str:
    try:
        payload_b64, sig = token.split(".", 1)
    except ValueError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Malformed token")
    if not hmac.compare_digest(_sign(payload_b64), sig):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token signature")
    padded = payload_b64 + "=" * (-len(payload_b64) % 4)
    payload = json.loads(base64.urlsafe_b64decode(padded.encode()))
    if payload.get("exp", 0) < time.time():
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token expired")
    return payload["sub"]


def check_credentials(username: str, password: str) -> bool:
    return hmac.compare_digest(username, config.DEMO_USERNAME) and hmac.compare_digest(
        password, config.DEMO_PASSWORD
    )


def require_user(creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> str:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing bearer token")
    return verify_token(creds.credentials)
