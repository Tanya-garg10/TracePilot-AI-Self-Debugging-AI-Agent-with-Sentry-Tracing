"""FastAPI entry point for TracePilot AI Python backend."""
from __future__ import annotations

import json
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .agent import run_agent
from .config import load_settings
from .db import connect_db, fetch_run_with_spans, fetch_runs
from .diagnostics import compute_diagnostics
from .sentry_setup import init_sentry, is_sentry_active

settings = load_settings()
init_sentry(settings.sentry_dsn, settings.sentry_environment, settings.sentry_traces_sample_rate)
conn = connect_db(settings.database_path)

app = FastAPI(title="TracePilot AI API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.allowed_origins),
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type"],
)

_rate_buckets: dict[str, deque[float]] = defaultdict(deque)


def _check_rate_limit(client_ip: str) -> None:
    now = time.monotonic()
    bucket = _rate_buckets[client_ip]
    while bucket and now - bucket[0] > 60.0:
        bucket.popleft()
    if len(bucket) >= settings.rate_limit_per_min:
        raise HTTPException(status_code=429, detail="Rate limit exceeded (20 agent runs/min).")
    bucket.append(now)


class AgentRunRequest(BaseModel):
    task: str = Field(..., min_length=3, max_length=2000)
    mode: Literal["baseline", "optimized"] = "baseline"
    conversation_id: str | None = Field(default=None, max_length=80)
    simulate_failure: bool = False


class ExperimentRunRequest(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    task: str = Field(..., min_length=3, max_length=2000)
    simulate_failure: bool = True


@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "sentry_active": is_sentry_active(),
        "backend_runtime": "Python FastAPI",
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/config/status")
def config_status() -> dict:
    return {
        "provider": "groq" if settings.groq_api_key else "unconfigured",
        "active_model": settings.groq_model if settings.groq_api_key else "none",
        "groq_configured": bool(settings.groq_api_key),
        "sentry_configured": bool(settings.sentry_dsn),
        "sentry_sample_rate": settings.sentry_traces_sample_rate,
        "database_engine": "SQLite (WAL mode)",
    }


@app.get("/api/runs")
def list_runs_endpoint(limit: int = 100) -> dict:
    return {"runs": fetch_runs(conn, limit=limit)}


@app.get("/api/runs/{run_id}")
def get_run_endpoint(run_id: str) -> dict:
    run = fetch_run_with_spans(conn, run_id)
    if not run:
        raise HTTPException(status_code=404, detail="Run not found.")
    return {"run": run}


@app.post("/api/agent/run", status_code=201)
def run_agent_endpoint(payload: AgentRunRequest, request: Request) -> dict:
    client_ip = request.client.host if request.client else "unknown"
    _check_rate_limit(client_ip)
    try:
        run = run_agent(
            conn,
            settings,
            task=payload.task,
            mode=payload.mode,
            conversation_id=payload.conversation_id,
            simulate_failure=payload.simulate_failure,
        )
        return {"run": run}
    except RuntimeError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@app.get("/api/diagnostics")
def diagnostics_endpoint() -> dict:
    return compute_diagnostics(conn)


@app.post("/api/experiments/run", status_code=201)
def run_experiment_endpoint(payload: ExperimentRunRequest, request: Request) -> dict:
    client_ip = request.client.host if request.client else "unknown"
    _check_rate_limit(client_ip)
    exp_id = f"exp_{uuid.uuid4().hex[:10]}"
    baseline = run_agent(
        conn,
        settings,
        task=payload.task,
        mode="baseline",
        conversation_id=f"{exp_id}_baseline",
        simulate_failure=payload.simulate_failure,
        experiment_id=exp_id,
    )
    optimized = run_agent(
        conn,
        settings,
        task=payload.task,
        mode="optimized",
        conversation_id=f"{exp_id}_optimized",
        simulate_failure=payload.simulate_failure,
        experiment_id=exp_id,
    )
    strategies = [
        "SHA-256 tool result cache",
        "Strict argument validation",
        "Bounded retries (max 1)",
        "Compact system prompt",
        "5-step stopping condition",
    ]
    conn.execute(
        """
        INSERT INTO experiments (id, name, task, simulate_failure, baseline_run_id, optimized_run_id, strategies_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            exp_id,
            payload.name or payload.task[:56],
            payload.task,
            1 if payload.simulate_failure else 0,
            baseline["id"],
            optimized["id"],
            json.dumps(strategies),
            datetime.now(timezone.utc).isoformat(),
        ),
    )
    conn.commit()
    return {
        "experiment": {
            "id": exp_id,
            "task": payload.task,
            "baseline_run": baseline,
            "optimized_run": optimized,
            "strategies": strategies,
        }
    }
