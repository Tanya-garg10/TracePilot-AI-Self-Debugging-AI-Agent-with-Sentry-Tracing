"""SQLite persistence layer for TracePilot AI Python backend."""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any


def connect_db(db_path: str) -> sqlite3.Connection:
    if db_path != ":memory:":
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    initialize_schema(conn)
    seed_reference_corpus(conn)
    return conn


def initialize_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS conversations (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS runs (
          id TEXT PRIMARY KEY,
          trace_id TEXT NOT NULL,
          conversation_id TEXT NOT NULL,
          task TEXT NOT NULL,
          mode TEXT NOT NULL,
          provider TEXT NOT NULL,
          model TEXT NOT NULL,
          status TEXT NOT NULL,
          final_answer TEXT NOT NULL,
          latency_ms REAL NOT NULL,
          input_tokens INTEGER NOT NULL,
          output_tokens INTEGER NOT NULL,
          total_tokens INTEGER NOT NULL,
          estimated_cost_usd REAL NOT NULL,
          tool_calls_count INTEGER NOT NULL,
          failed_tool_calls_count INTEGER NOT NULL,
          retry_count INTEGER NOT NULL,
          cache_hits_count INTEGER NOT NULL,
          duplicate_calls_count INTEGER NOT NULL,
          experiment_id TEXT,
          simulate_failure INTEGER NOT NULL DEFAULT 0,
          error_message TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS spans (
          id TEXT PRIMARY KEY,
          run_id TEXT NOT NULL,
          trace_id TEXT NOT NULL,
          span_id TEXT NOT NULL,
          parent_span_id TEXT,
          name TEXT NOT NULL,
          op TEXT NOT NULL,
          status TEXT NOT NULL,
          start_offset_ms REAL NOT NULL,
          duration_ms REAL NOT NULL,
          start_time_iso TEXT NOT NULL,
          end_time_iso TEXT NOT NULL,
          attributes_json TEXT NOT NULL,
          input_preview TEXT NOT NULL,
          output_preview TEXT NOT NULL,
          error_message TEXT,
          FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS experiments (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          task TEXT NOT NULL,
          simulate_failure INTEGER NOT NULL DEFAULT 0,
          baseline_run_id TEXT NOT NULL,
          optimized_run_id TEXT NOT NULL,
          strategies_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS knowledge_docs (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          category TEXT NOT NULL,
          summary TEXT NOT NULL,
          content TEXT NOT NULL,
          keywords TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS metric_records (
          id TEXT PRIMARY KEY,
          service_name TEXT NOT NULL,
          quarter TEXT NOT NULL,
          requests_k REAL NOT NULL,
          avg_latency_ms REAL NOT NULL,
          error_rate_pct REAL NOT NULL,
          monthly_cost_usd REAL NOT NULL,
          sla_target_pct REAL NOT NULL,
          notes TEXT NOT NULL
        );
        """
    )
    conn.commit()


def seed_reference_corpus(conn: sqlite3.Connection) -> None:
    """Seeds only reference documents and lookup records—never fake execution runs."""
    doc_count = conn.execute("SELECT COUNT(*) FROM knowledge_docs").fetchone()[0]
    if doc_count == 0:
        docs = [
            (
                "kb-sentry-genai",
                "Sentry GenAI Span Conventions",
                "observability",
                "Official span naming and attribute conventions for AI Agent Tracing in Sentry.",
                "Sentry Agent Tracing uses gen_ai.invoke_agent parent spans, gen_ai.chat child model spans, and gen_ai.execute_tool child tool spans with gen_ai.agent.name, gen_ai.operation.name, gen_ai.provider.name, gen_ai.request.model, gen_ai.response.model, gen_ai.usage.input_tokens, gen_ai.usage.output_tokens, gen_ai.tool.name, and gen_ai.conversation.id.",
                "sentry, span, tracing, gen_ai, invoke_agent, chat, execute_tool, conversation",
                "2026-10-15",
            ),
            (
                "kb-prompt-caching",
                "Reducing Token Waste in Multi-Step Agents",
                "optimization",
                "Patterns for lowering input token growth across iterative tool loops.",
                "Argument-normalized tool result caching, compact system prompts, and bounded step limits eliminate repeated tool round trips and reduce avoidable input token overhead.",
                "tokens, optimization, caching, prompt bloat, context, loop, cost",
                "2026-10-18",
            ),
            (
                "kb-retry-policy",
                "Bounded Retry Policies & Tool Validation",
                "reliability",
                "Preventing retry storms and cascading latency from transient tool failures.",
                "Validate arguments before executing tools, classify errors as retryable vs terminal, cap retries at 1-2 attempts with short backoff, and log attempt counts on Sentry child spans.",
                "retry, timeout, validation, 429, error, failure, schema",
                "2026-10-20",
            ),
            (
                "kb-incident-q3",
                "Postmortem: Support Agent Loop Incident (Reference Sample)",
                "incidents",
                "Safe sample incident report illustrating duplicate calls and missing stop conditions.",
                "A reference load test entered a 6-step loop repeating identical lookups, raising latency from 1.9s to 6.4s and input tokens from 1,450 to 4,820. Adding SHA-256 caching and a 5-step cap restored latency to 1.6s.",
                "incident, postmortem, loop, q3, latency, billing, duplicate",
                "2026-11-05",
            ),
        ]
        conn.executemany(
            """
            INSERT INTO knowledge_docs (id, title, category, summary, content, keywords, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            docs,
        )

    metric_count = conn.execute("SELECT COUNT(*) FROM metric_records").fetchone()[0]
    if metric_count == 0:
        records = [
            ("m-search-q1", "search-agent", "Q1-2026", 142.5, 1180, 3.2, 412.50, 99.0, "Baseline prompt template"),
            ("m-search-q4", "search-agent", "Q4-2026", 310.2, 765, 0.6, 304.20, 99.5, "Full Sentry Agent Tracing active"),
            ("m-billing-q3", "billing-agent", "Q3-2026", 102.8, 890, 1.2, 224.30, 99.5, "Added SHA-256 cache key and step limit"),
            ("m-billing-q4", "billing-agent", "Q4-2026", 124.5, 795, 0.7, 208.90, 99.5, "Post-optimization steady state"),
        ]
        conn.executemany(
            """
            INSERT INTO metric_records (id, service_name, quarter, requests_k, avg_latency_ms, error_rate_pct, monthly_cost_usd, sla_target_pct, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            records,
        )
    conn.commit()


def save_run_with_spans(conn: sqlite3.Connection, run: dict[str, Any], spans: list[dict[str, Any]]) -> None:
    conn.execute(
        """
        INSERT INTO runs (
          id, trace_id, conversation_id, task, mode, provider, model, status,
          final_answer, latency_ms, input_tokens, output_tokens, total_tokens,
          estimated_cost_usd, tool_calls_count, failed_tool_calls_count,
          retry_count, cache_hits_count, duplicate_calls_count, experiment_id,
          simulate_failure, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            run["id"],
            run["trace_id"],
            run["conversation_id"],
            run["task"],
            run["mode"],
            run["provider"],
            run["model"],
            run["status"],
            run["final_answer"],
            run["latency_ms"],
            run["input_tokens"],
            run["output_tokens"],
            run["total_tokens"],
            run["estimated_cost_usd"],
            run["tool_calls_count"],
            run["failed_tool_calls_count"],
            run["retry_count"],
            run["cache_hits_count"],
            run["duplicate_calls_count"],
            run["experiment_id"],
            1 if run["simulate_failure"] else 0,
            run["error_message"],
            run["created_at"],
        ),
    )
    for s in spans:
        conn.execute(
            """
            INSERT INTO spans (
              id, run_id, trace_id, span_id, parent_span_id, name, op, status,
              start_offset_ms, duration_ms, start_time_iso, end_time_iso,
              attributes_json, input_preview, output_preview, error_message
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                s["id"],
                s["run_id"],
                s["trace_id"],
                s["span_id"],
                s["parent_span_id"],
                s["name"],
                s["op"],
                s["status"],
                s["start_offset_ms"],
                s["duration_ms"],
                s["start_time_iso"],
                s["end_time_iso"],
                json.dumps(s["attributes"]),
                s["input_preview"],
                s["output_preview"],
                s["error_message"],
            ),
        )
    conn.commit()


def fetch_runs(conn: sqlite3.Connection, limit: int = 100) -> list[dict[str, Any]]:
    rows = conn.execute(
        "SELECT * FROM runs ORDER BY created_at DESC LIMIT ?", (max(1, min(limit, 250)),)
    ).fetchall()
    return [dict(r) for r in rows]


def fetch_run_with_spans(conn: sqlite3.Connection, run_id: str) -> dict[str, Any] | None:
    row = conn.execute("SELECT * FROM runs WHERE id = ?", (run_id,)).fetchone()
    if not row:
        return None
    run = dict(row)
    run["simulate_failure"] = bool(run["simulate_failure"])
    span_rows = conn.execute(
        "SELECT * FROM spans WHERE run_id = ? ORDER BY start_offset_ms ASC", (run_id,)
    ).fetchall()
    spans = []
    for sr in span_rows:
        sd = dict(sr)
        sd["attributes"] = json.loads(sd.pop("attributes_json") or "{}")
        spans.append(sd)
    run["spans"] = spans
    return run
