"""Test fixtures: an isolated PostgreSQL test database, seeded small and trained once.

Requires a reachable PostgreSQL (same server the app uses). The test database
name is derived from DATABASE_URL with suffix '_test'.
"""
from __future__ import annotations

import os
import urllib.parse

import psycopg2
import pytest

BASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql+psycopg2://claimquest:claimquest@localhost:5432/claimquest"
)


def _test_url() -> str:
    parts = urllib.parse.urlsplit(BASE_URL.replace("+psycopg2", ""))
    db = parts.path.rsplit("/", 1)[-1] + "_test"
    query = parts.query
    if "host=" in query:  # unix-socket style
        return f"postgresql+psycopg2://{parts.username or 'postgres'}@/{db}?{query}"
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, f"/{db}", query, ""))


os.environ["DATABASE_URL"] = _test_url()
os.environ["CLAIMQUEST_DEMO_USERNAME"] = "demo"
os.environ["CLAIMQUEST_DEMO_PASSWORD"] = "claimquest-demo"
os.environ["CLAIMQUEST_SECRET_KEY"] = "test-secret-key"
os.environ["CLAIMQUEST_MODEL_DIR"] = "/tmp/claimquest-test-model"

from app import config  # noqa: E402
from scripts import init_db, seed  # noqa: E402


def _admin_conn():
    parts = urllib.parse.urlsplit(BASE_URL.replace("+psycopg2", ""))
    query = dict(q.split("=", 1) for q in parts.query.split("&") if "=" in q)
    kwargs = {"user": parts.username or "postgres", "dbname": "postgres"}
    if parts.hostname:
        kwargs["host"] = parts.hostname
        kwargs["port"] = parts.port or 5432
        if parts.password:
            kwargs["password"] = parts.password
    elif "host" in query:
        kwargs["host"] = query["host"]
    return psycopg2.connect(**kwargs)


@pytest.fixture(scope="session")
def test_db():
    dbname = urllib.parse.urlsplit(os.environ["DATABASE_URL"].replace("+psycopg2", "")).path.strip("/")
    conn = _admin_conn()
    conn.autocommit = True
    with conn.cursor() as cur:
        cur.execute(f"DROP DATABASE IF EXISTS {dbname}")
        cur.execute(f"CREATE DATABASE {dbname}")
    conn.close()
    init_db.apply_all()
    seed.seed(4000, seed_value=42, force=True)
    yield os.environ["DATABASE_URL"]


@pytest.fixture(scope="session")
def trained_db(test_db):
    from ml import train

    train.train()
    return test_db


@pytest.fixture()
def client(trained_db):
    from fastapi.testclient import TestClient

    from app.main import app

    with TestClient(app) as c:
        yield c


@pytest.fixture()
def token(client):
    res = client.post("/api/auth/login", json={"username": "demo", "password": "claimquest-demo"})
    assert res.status_code == 200, res.text
    return res.json()["token"]


@pytest.fixture()
def auth_headers(token):
    return {"Authorization": f"Bearer {token}"}
