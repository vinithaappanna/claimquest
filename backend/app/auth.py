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


ROLES = ("analyst", "viewer")


def issue_token(username: str, role: str = "viewer") -> str:
    if role not in ROLES:
        raise ValueError(f"unknown role: {role}")
    payload = {"sub": username, "role": role, "iat": int(time.time()), "exp": int(time.time()) + config.TOKEN_TTL_SECONDS}
    payload_b64 = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    return f"{payload_b64}.{_sign(payload_b64)}"


def decode_token(token: str) -> dict:
    try:
        payload_b64, sig = token.split(".", 1)
    except ValueError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Malformed token")
    if not hmac.compare_digest(_sign(payload_b64), sig):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token signature")
    try:
        padded = payload_b64 + "=" * (-len(payload_b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded.encode()))
        if not isinstance(payload, dict) or not isinstance(payload.get("sub"), str):
            raise ValueError("bad payload")
    except (ValueError, UnicodeDecodeError):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Malformed token")
    if payload.get("exp", 0) < time.time():
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token expired")
    # Tokens without a valid role (issued before roles existed) get the least privilege.
    if payload.get("role") not in ROLES:
        payload["role"] = "viewer"
    return payload


def verify_token(token: str) -> str:
    return decode_token(token)["sub"]


def check_credentials(username: str, password: str) -> str | None:
    """Return the role for valid credentials, else None."""
    for user, pw, role in (
        (config.DEMO_USERNAME, config.DEMO_PASSWORD, "analyst"),
        (config.VIEWER_USERNAME, config.VIEWER_PASSWORD, "viewer"),
    ):
        # Evaluate both comparisons (no short circuit) to keep timing uniform.
        ok_user = hmac.compare_digest(username.encode(), user.encode())
        ok_pw = hmac.compare_digest(password.encode(), pw.encode())
        if ok_user and ok_pw:
            return role
    return None


def require_user(creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> str:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing bearer token")
    return verify_token(creds.credentials)


def require_analyst(creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> str:
    """Write actions (worklist changes, CSV export) need the analyst role."""
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing bearer token")
    payload = decode_token(creds.credentials)
    if payload["role"] != "analyst":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This action needs the analyst role; the viewer role is read-only")
    return payload["sub"]


def current_role(creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> str:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing bearer token")
    return decode_token(creds.credentials)["role"]
