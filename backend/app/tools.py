"""Safe predefined agent tools with strict AST arithmetic evaluation and SQLite lookups."""
from __future__ import annotations

import ast
import hashlib
import json
import operator
import re
import sqlite3
from typing import Any

SAFE_BINARY_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}

SAFE_UNARY_OPS = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}

MODEL_PRICING_PER_1M = {
    "llama-3.3-70b-versatile": {"input": 0.59, "output": 0.79},
    "openai/gpt-oss-120b": {"input": 0.15, "output": 0.60},
    "llama-3.1-8b-instant": {"input": 0.05, "output": 0.08},
    "llama-3.1-70b-versatile": {"input": 0.59, "output": 0.79},
}

TOOL_SCHEMAS = [
    {
        "type": "function",
        "function": {
            "name": "document_search",
            "description": "Search the local TracePilot AI knowledge base for Sentry guides, optimization patterns, and sample incidents.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Short search query"},
                    "limit": {"type": "integer", "description": "Max docs to return (1-5)"},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "calculator",
            "description": "Safely evaluate basic arithmetic expressions (+, -, *, /, %, **, parentheses).",
            "parameters": {
                "type": "object",
                "properties": {
                    "expression": {"type": "string", "description": "Arithmetic expression"},
                },
                "required": ["expression"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "data_lookup",
            "description": "Query the local quarterly agent metrics table or model pricing estimates.",
            "parameters": {
                "type": "object",
                "properties": {
                    "dataset": {"type": "string", "enum": ["agent_metrics", "model_pricing"]},
                    "service_name": {"type": "string"},
                    "quarter": {"type": "string"},
                },
                "required": ["dataset"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "text_summarizer",
            "description": "Extract key bullet points and numeric highlights from text.",
            "parameters": {
                "type": "object",
                "properties": {
                    "text": {"type": "string"},
                    "max_bullets": {"type": "integer"},
                },
                "required": ["text"],
            },
        },
    },
]


class RecoverableToolError(RuntimeError):
    """Represents a transient retryable tool error for failure diagnostics."""


def estimate_cost_usd(model: str, input_tokens: int, output_tokens: int) -> float:
    rates = MODEL_PRICING_PER_1M.get(model.lower().strip(), {"input": 0.59, "output": 0.79})
    cost = (max(0, input_tokens) / 1_000_000) * rates["input"] + (
        max(0, output_tokens) / 1_000_000
    ) * rates["output"]
    return round(cost, 6)


def normalize_args_key(tool_name: str, args: dict[str, Any]) -> str:
    normalized = {
        k: (v.strip().lower() if isinstance(v, str) else v)
        for k, v in sorted(args.items())
    }
    raw = f"{tool_name}:{json.dumps(normalized, sort_keys=True)}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def safe_eval_math(expression: str) -> float:
    cleaned = expression.strip().replace("^", "**")
    if len(cleaned) > 160 or not cleaned:
        raise ValueError("Expression must be between 1 and 160 characters.")
    tree = ast.parse(cleaned, mode="eval")

    def _eval(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            return float(node.value)
        if isinstance(node, ast.BinOp) and type(node.op) in SAFE_BINARY_OPS:
            left = _eval(node.left)
            right = _eval(node.right)
            if isinstance(node.op, ast.Pow) and abs(right) > 100:
                raise ValueError("Exponent out of safe range.")
            if isinstance(node.op, (ast.Div, ast.Mod)) and right == 0:
                raise ValueError("Division by zero.")
            return float(SAFE_BINARY_OPS[type(node.op)](left, right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in SAFE_UNARY_OPS:
            return float(SAFE_UNARY_OPS[type(node.op)](_eval(node.operand)))
        raise ValueError(f"Unsupported syntax element: {type(node).__name__}")

    result = _eval(tree)
    return round(result, 6)


def validate_tool_args(tool_name: str, args: dict[str, Any]) -> dict[str, Any]:
    if tool_name == "document_search":
        q = str(args.get("query", "")).strip()
        if not q or len(q) > 200:
            raise ValueError("document_search requires a non-empty query up to 200 chars.")
        limit = max(1, min(5, int(args.get("limit", 3))))
        return {"query": q, "limit": limit}
    if tool_name == "calculator":
        expr = str(args.get("expression", "")).strip()
        if not expr:
            raise ValueError("calculator requires an arithmetic expression.")
        return {"expression": expr}
    if tool_name == "data_lookup":
        dataset = str(args.get("dataset", "")).strip()
        if dataset not in ("agent_metrics", "model_pricing"):
            raise ValueError("dataset must be 'agent_metrics' or 'model_pricing'.")
        out: dict[str, Any] = {"dataset": dataset}
        if args.get("service_name"):
            out["service_name"] = str(args["service_name"]).strip()[:60]
        if args.get("quarter"):
            out["quarter"] = str(args["quarter"]).strip()[:20]
        return out
    if tool_name == "text_summarizer":
        text = str(args.get("text", "")).strip()
        if len(text) < 10:
            raise ValueError("text_summarizer requires at least 10 characters of text.")
        return {"text": text[:8000], "max_bullets": max(1, min(6, int(args.get("max_bullets", 3))))}
    raise ValueError(f"Unknown tool: {tool_name}")


def execute_tool(
    conn: sqlite3.Connection,
    tool_name: str,
    args: dict[str, Any],
    compact: bool = False,
) -> dict[str, Any]:
    if tool_name == "calculator":
        return {"expression": args["expression"], "result": safe_eval_math(args["expression"])}

    if tool_name == "document_search":
        terms = [t for t in args["query"].lower().split() if len(t) >= 2][:6]
        rows = [dict(r) for r in conn.execute("SELECT * FROM knowledge_docs").fetchall()]
        scored = []
        for row in rows:
            blob = f"{row['title']} {row['summary']} {row['content']} {row['keywords']}".lower()
            score = sum(1 for term in terms if term in blob)
            if score > 0 or not terms:
                scored.append((score, row))
        scored.sort(key=lambda pair: pair[0], reverse=True)
        top = scored[: int(args.get("limit", 3))]
        return {
            "query": args["query"],
            "match_count": len(top),
            "results": [
                {
                    "id": r["id"],
                    "title": r["title"],
                    "summary": r["summary"],
                    "excerpt": (r["content"][:260] + "…") if compact and len(r["content"]) > 260 else r["content"],
                }
                for _, r in top
            ],
        }

    if tool_name == "data_lookup":
        if args["dataset"] == "model_pricing":
            return {"dataset": "model_pricing", "pricing_per_1m_usd": MODEL_PRICING_PER_1M}
        clauses: list[str] = []
        params: list[Any] = []
        if args.get("service_name"):
            clauses.append("lower(service_name) = ?")
            params.append(args["service_name"].lower())
        if args.get("quarter"):
            clauses.append("upper(quarter) = ?")
            params.append(args["quarter"].upper())
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = [
            dict(r)
            for r in conn.execute(
                f"SELECT * FROM metric_records {where} ORDER BY service_name, quarter", params
            ).fetchall()
        ]
        return {"dataset": "agent_metrics", "row_count": len(rows), "rows": rows}

    if tool_name == "text_summarizer":
        text = args["text"]
        max_bullets = int(args.get("max_bullets", 3))
        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip()) > 12]
        metrics = list(dict.fromkeys(re.findall(r"\$?\d[\d.,]*%?", text)))[:8]
        return {
            "original_word_count": len(text.split()),
            "key_metrics_detected": metrics,
            "summary_bullets": sentences[:max_bullets] or [text[:220]],
        }

    raise ValueError(f"Unsupported tool: {tool_name}")
