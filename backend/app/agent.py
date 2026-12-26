"""Groq Llama agent runner with Baseline vs Optimized modes and Sentry Agent Tracing."""
from __future__ import annotations

import json
import sqlite3
import time
import uuid
from datetime import datetime, timezone
from typing import Any

from .config import Settings
from .db import save_run_with_spans
from .sentry_setup import TraceCollector, sanitize_text
from .tools import (
    TOOL_SCHEMAS,
    RecoverableToolError,
    estimate_cost_usd,
    execute_tool,
    normalize_args_key,
    validate_tool_args,
)

BASELINE_PROMPT = (
    "You are TracePilot Research Agent in BASELINE mode. "
    "Use document_search, calculator, data_lookup, and text_summarizer thoroughly. "
    "Always verify arithmetic with calculator and cross-check related documents before answering. "
    "Clearly label estimated API costs."
)

OPTIMIZED_PROMPT = (
    "You are TracePilot Research Agent (optimized). "
    "Make minimum necessary tool calls without repeating identical queries. "
    "Use calculator for math, data_lookup for metrics, document_search for guides, then answer concisely."
)


def run_agent(
    conn: sqlite3.Connection,
    settings: Settings,
    *,
    task: str,
    mode: str = "baseline",
    conversation_id: str | None = None,
    simulate_failure: bool = False,
    experiment_id: str | None = None,
) -> dict[str, Any]:
    if not settings.groq_api_key:
        raise RuntimeError("GROQ_API_KEY is required on the Python FastAPI backend.")

    from groq import Groq

    client = Groq(api_key=settings.groq_api_key, timeout=settings.request_timeout_s)
    run_id = f"run_{uuid.uuid4().hex[:12]}"
    conv_id = (conversation_id or f"conv_{uuid.uuid4().hex[:10]}").strip()
    is_optimized = mode == "optimized"
    max_steps = 5 if is_optimized else 8
    max_retries = 1 if is_optimized else 3

    collector = TraceCollector(run_id=run_id)
    tool_cache: dict[str, dict[str, Any]] = {}
    seen_keys: set[str] = set()
    failure_triggered = False

    input_tokens = 0
    output_tokens = 0
    tool_calls_count = 0
    failed_tool_calls = 0
    retry_count = 0
    cache_hits = 0
    duplicate_calls = 0
    response_model = settings.groq_model
    final_answer = ""
    status = "ok"
    error_message: str | None = None

    messages: list[dict[str, Any]] = [
        {"role": "system", "content": OPTIMIZED_PROMPT if is_optimized else BASELINE_PROMPT},
        {"role": "user", "content": task},
    ]

    created_at = datetime.now(timezone.utc).isoformat()
    start_perf = time.perf_counter()

    with collector.span(
        name="invoke_agent tracepilot_research_agent",
        op="gen_ai.invoke_agent",
        parent_span_id=None,
        input_preview=task,
        attributes={
            "gen_ai.operation.name": "invoke_agent",
            "gen_ai.agent.name": "tracepilot_research_agent",
            "gen_ai.provider.name": "groq",
            "gen_ai.request.model": settings.groq_model,
            "gen_ai.conversation.id": conv_id,
            "tracepilot.mode": mode,
            "tracepilot.simulate_failure": simulate_failure,
        },
    ) as root:
        try:
            for step in range(max_steps):
                with collector.span(
                    name=f"chat {settings.groq_model}",
                    op="gen_ai.chat",
                    parent_span_id=root.span_id,
                    input_preview=f"Step {step + 1} ({mode})",
                    attributes={
                        "gen_ai.operation.name": "chat",
                        "gen_ai.agent.name": "tracepilot_research_agent",
                        "gen_ai.provider.name": "groq",
                        "gen_ai.request.model": settings.groq_model,
                        "gen_ai.conversation.id": conv_id,
                    },
                ) as chat_ctx:
                    resp = client.chat.completions.create(
                        model=settings.groq_model,
                        messages=messages,
                        tools=TOOL_SCHEMAS,
                        tool_choice="auto",
                        temperature=0.2,
                    )
                    usage = resp.usage
                    turn_in = int(getattr(usage, "prompt_tokens", 0) or 0)
                    turn_out = int(getattr(usage, "completion_tokens", 0) or 0)
                    input_tokens += turn_in
                    output_tokens += turn_out
                    response_model = getattr(resp, "model", None) or settings.groq_model
                    chat_ctx.set_attributes(
                        {
                            "gen_ai.response.model": response_model,
                            "gen_ai.usage.input_tokens": turn_in,
                            "gen_ai.usage.output_tokens": turn_out,
                        }
                    )
                    msg = resp.choices[0].message
                    tool_calls = msg.tool_calls or []
                    chat_ctx.set_output_preview(
                        f"Requested tools: {', '.join(tc.function.name for tc in tool_calls)}"
                        if tool_calls
                        else (msg.content or "")
                    )

                if not tool_calls:
                    final_answer = (msg.content or "").strip() or "Completed."
                    break

                messages.append(
                    {
                        "role": "assistant",
                        "content": msg.content,
                        "tool_calls": [
                            {
                                "id": tc.id,
                                "type": "function",
                                "function": {"name": tc.function.name, "arguments": tc.function.arguments},
                            }
                            for tc in tool_calls
                        ],
                    }
                )

                for tc in tool_calls:
                    tool_calls_count += 1
                    try:
                        args = json.loads(tc.function.arguments or "{}")
                    except json.JSONDecodeError:
                        args = {}
                    args_key = normalize_args_key(tc.function.name, args)
                    is_dup = args_key in seen_keys
                    if is_dup:
                        duplicate_calls += 1
                    seen_keys.add(args_key)

                    if is_optimized and args_key in tool_cache:
                        cache_hits += 1
                        cached = tool_cache[args_key]
                        with collector.span(
                            name=f"execute_tool {tc.function.name} (cache hit)",
                            op="gen_ai.execute_tool",
                            parent_span_id=root.span_id,
                            input_preview=json.dumps(args),
                            attributes={
                                "gen_ai.operation.name": "execute_tool",
                                "gen_ai.tool.name": tc.function.name,
                                "gen_ai.conversation.id": conv_id,
                                "tracepilot.cache_hit": True,
                            },
                        ) as tool_ctx:
                            tool_ctx.set_output_preview(json.dumps(cached))
                        messages.append({"role": "tool", "tool_call_id": tc.id, "content": json.dumps(cached)})
                        continue

                    result: dict[str, Any] | None = None
                    last_err: Exception | None = None
                    for attempt in range(max_retries + 1):
                        if attempt > 0:
                            retry_count += 1
                        try:
                            with collector.span(
                                name=f"execute_tool {tc.function.name}",
                                op="gen_ai.execute_tool",
                                parent_span_id=root.span_id,
                                input_preview=json.dumps(args),
                                attributes={
                                    "gen_ai.operation.name": "execute_tool",
                                    "gen_ai.tool.name": tc.function.name,
                                    "gen_ai.conversation.id": conv_id,
                                    "tracepilot.retry_attempt": attempt,
                                },
                            ) as tool_ctx:
                                validated = validate_tool_args(tc.function.name, args) if is_optimized else args
                                if (
                                    simulate_failure
                                    and not failure_triggered
                                    and tc.function.name in ("data_lookup", "document_search")
                                ):
                                    failure_triggered = True
                                    time.sleep(0.05 if is_optimized else 0.1)
                                    raise RecoverableToolError(
                                        f"Simulated transient HTTP 429 on sample {tc.function.name} endpoint."
                                    )
                                result = execute_tool(conn, tc.function.name, validated, compact=is_optimized)
                                tool_ctx.set_output_preview(json.dumps(result))
                            break
                        except Exception as exc:
                            failed_tool_calls += 1
                            last_err = exc
                            if not isinstance(exc, RecoverableToolError) or attempt >= max_retries:
                                break
                            time.sleep(0.06 if is_optimized else 0.14)

                    if result is not None:
                        tool_cache[args_key] = result
                        messages.append({"role": "tool", "tool_call_id": tc.id, "content": json.dumps(result)})
                    else:
                        status = "partial"
                        messages.append(
                            {"role": "tool", "tool_call_id": tc.id, "content": json.dumps({"error": str(last_err)})}
                        )

            if not final_answer:
                final_answer = "Reached maximum step limit before producing a final response."
                status = "partial"

            root.set_attributes(
                {
                    "gen_ai.response.model": response_model,
                    "gen_ai.usage.input_tokens": input_tokens,
                    "gen_ai.usage.output_tokens": output_tokens,
                }
            )
            root.set_output_preview(final_answer)
        except Exception as exc:
            status = "error"
            error_message = sanitize_text(str(exc), 500)
            final_answer = f"Agent execution failed: {error_message}"
            root.set_status("error", error_message)

    latency_ms = round(max(1.0, (time.perf_counter() - start_perf) * 1000.0), 1)
    total_tokens = input_tokens + output_tokens
    estimated_cost = estimate_cost_usd(response_model, input_tokens, output_tokens)

    run_record: dict[str, Any] = {
        "id": run_id,
        "trace_id": collector.trace_id,
        "conversation_id": conv_id,
        "task": sanitize_text(task, 2000),
        "mode": mode,
        "provider": "groq",
        "model": response_model,
        "status": status,
        "final_answer": final_answer,
        "latency_ms": latency_ms,
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "total_tokens": total_tokens,
        "estimated_cost_usd": estimated_cost,
        "tool_calls_count": tool_calls_count,
        "failed_tool_calls_count": failed_tool_calls,
        "retry_count": retry_count,
        "cache_hits_count": cache_hits,
        "duplicate_calls_count": duplicate_calls,
        "experiment_id": experiment_id,
        "simulate_failure": simulate_failure,
        "error_message": error_message,
        "created_at": created_at,
    }
    save_run_with_spans(conn, run_record, collector.spans)
    run_record["spans"] = collector.spans
    return run_record
