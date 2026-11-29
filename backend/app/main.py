"""ClaimQuest API entrypoint.

Run: uvicorn app.main:app --reload (from backend/, with DATABASE_URL set).
"""
from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .api import router

app = FastAPI(
    title="ClaimQuest API",
    version="1.0.0",
    description="Synthetic healthcare claims intelligence. No real patient data.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})
