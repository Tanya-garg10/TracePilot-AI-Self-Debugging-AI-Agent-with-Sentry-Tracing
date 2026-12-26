"""Unit tests for TracePilot AI Python backend core logic."""
from __future__ import annotations

import unittest

from app.db import connect_db, fetch_run_with_spans, save_run_with_spans
from app.diagnostics import compute_diagnostics
from app.sentry_setup import sanitize_text
from app.tools import execute_tool, normalize_args_key, safe_eval_math, validate_tool_args


class TracePilotPythonTests(unittest.TestCase):
    def setUp(self) -> None:
        self.conn = connect_db(":memory:")

    def tearDown(self) -> None:
        self.conn.close()

    def test_safe_eval_math(self) -> None:
        self.assertAlmostEqual(safe_eval_math("(4820 - 1450) / 4820 * 100"), 69.917012, places=4)
        self.assertEqual(safe_eval_math("2 ** 8"), 256.0)
        with self.assertRaises(ValueError):
            safe_eval_math("10 / 0")
        with self.assertRaises(ValueError):
            safe_eval_math("__import__('os').system('echo hi')")

    def test_tool_validation_and_search(self) -> None:
        args = validate_tool_args("document_search", {"query": "sentry", "limit": 2})
        res = execute_tool(self.conn, "document_search", args, compact=True)
        self.assertGreaterEqual(res["match_count"], 1)

        with self.assertRaises(ValueError):
            validate_tool_args("data_lookup", {"dataset": "invalid"})

    def test_cache_key_normalization(self) -> None:
        k1 = normalize_args_key("document_search", {"query": " Sentry ", "limit": 3})
        k2 = normalize_args_key("document_search", {"limit": 3, "query": "sentry"})
        self.assertEqual(k1, k2)

    def test_secret_sanitization(self) -> None:
        raw = "token gsk_1234567890abcdef and Bearer mySecretTokenValue"
        clean = sanitize_text(raw)
        self.assertNotIn("gsk_1234567890", clean)
        self.assertNotIn("mySecretTokenValue", clean)

    def test_sqlite_roundtrip_and_diagnostics(self) -> None:
        run = {
            "id": "run_test1",
            "trace_id": "trace_abc",
            "conversation_id": "conv_1",
            "task": "Check billing metrics",
            "mode": "baseline",
            "provider": "groq",
            "model": "llama-3.3-70b-versatile",
            "status": "ok",
            "final_answer": "Done",
            "latency_ms": 820.5,
            "input_tokens": 900,
            "output_tokens": 120,
            "total_tokens": 1020,
            "estimated_cost_usd": 0.000626,
            "tool_calls_count": 2,
            "failed_tool_calls_count": 1,
            "retry_count": 1,
            "cache_hits_count": 0,
            "duplicate_calls_count": 1,
            "experiment_id": None,
            "simulate_failure": True,
            "error_message": None,
            "created_at": "2026-12-26T00:00:00Z",
        }
        save_run_with_spans(self.conn, run, [])
        loaded = fetch_run_with_spans(self.conn, "run_test1")
        self.assertIsNotNone(loaded)
        diag = compute_diagnostics(self.conn)
        self.assertEqual(diag["summary"]["runs_analyzed"], 1)
        self.assertEqual(diag["summary"]["failed_tool_calls"], 1)


if __name__ == "__main__":
    unittest.main()
