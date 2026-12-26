"""Failure intelligence and analytics aggregations computed from SQLite runs."""
from __future__ import annotations

import sqlite3
from typing import Any

from .db import fetch_runs


def compute_diagnostics(conn: sqlite3.Connection) -> dict[str, Any]:
    runs = fetch_runs(conn, limit=250)
    findings: list[dict[str, Any]] = []

    failed_runs = [r for r in runs if r["failed_tool_calls_count"] > 0]
    total_failed = sum(r["failed_tool_calls_count"] for r in runs)
    total_dups = sum(r["duplicate_calls_count"] for r in runs)
    total_retries = sum(r["retry_count"] for r in runs)
    total_cache_hits = sum(r["cache_hits_count"] for r in runs)

    if failed_runs:
        findings.append(
            {
                "id": "finding-tool-failures",
                "category": "tool_failure",
                "severity": "high" if total_failed >= 3 else "medium",
                "title": "Recoverable & terminal tool call failures detected",
                "description": f"{total_failed} failed tool call(s) across {len(failed_runs)} run(s).",
                "recommendation": "Validate arguments before invocation and bound retries for transient errors.",
                "affected_runs": [r["id"] for r in failed_runs[:8]],
                "occurrences": total_failed,
            }
        )

    dup_runs = [r for r in runs if r["duplicate_calls_count"] > r["cache_hits_count"]]
    if dup_runs:
        findings.append(
            {
                "id": "finding-repeated-calls",
                "category": "repeated_call",
                "severity": "medium",
                "title": "Uncached repeated tool invocations observed",
                "description": f"{total_dups - total_cache_hits} uncached duplicate tool call(s) detected.",
                "recommendation": "Enable SHA-256 argument-normalized caching in Optimized Mode.",
                "affected_runs": [r["id"] for r in dup_runs[:8]],
                "occurrences": total_dups - total_cache_hits,
            }
        )

    return {
        "summary": {
            "runs_analyzed": len(runs),
            "total_findings": len(findings),
            "failed_tool_calls": total_failed,
            "duplicate_calls": total_dups,
            "total_retries": total_retries,
            "cache_hits": total_cache_hits,
        },
        "findings": findings,
    }
