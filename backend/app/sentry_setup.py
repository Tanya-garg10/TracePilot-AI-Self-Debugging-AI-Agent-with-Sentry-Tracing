"""Sentry Agent Tracing setup and unified GenAI span recorder."""
from __future__ import annotations

import re
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Generator

try:
    import sentry_sdk
    from sentry_sdk.integrations.fastapi import FastApiIntegration
    HAS_SENTRY = True
except ImportError:
    sentry_sdk = None  # type: ignore[assignment]
    FastApiIntegration = None  # type: ignore[assignment]
    HAS_SENTRY = False

SECRET_PATTERNS = [
    re.compile(r"gsk_[a-zA-Z0-9_-]{12,}"),
    re.compile(r"AIza[a-zA-Z0-9_-]{16,}"),
    re.compile(r"sk-[a-zA-Z0-9_-]{16,}"),
    re.compile(r"ghp_[a-zA-Z0-9]{20,}"),
    re.compile(r"Bearer\s+[a-zA-Z0-9._-]+", re.IGNORECASE),
]

_SENTRY_ACTIVE = False


def sanitize_text(value: str, max_len: int = 900) -> str:
    clean = value or ""
    for pattern in SECRET_PATTERNS:
        clean = pattern.sub("[REDACTED]", clean)
    if len(clean) > max_len:
        return f"{clean[:max_len]}… [truncated]"
    return clean


def sanitize_attributes(attrs: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for key, val in attrs.items():
        lower = key.lower()
        if any(s in lower for s in ("api_key", "authorization", "secret", "password", "token_value")):
            out[key] = "[REDACTED]"
        elif isinstance(val, str):
            out[key] = sanitize_text(val, 500)
        else:
            out[key] = val
    return out


def _before_send(event: dict[str, Any], _hint: dict[str, Any]) -> dict[str, Any]:
    req = event.get("request")
    if isinstance(req, dict):
        headers = req.get("headers")
        if isinstance(headers, dict):
            headers.pop("authorization", None)
            headers.pop("Authorization", None)
            headers.pop("cookie", None)
    if isinstance(event.get("message"), str):
        event["message"] = sanitize_text(event["message"], 1200)
    return event


def _before_send_transaction(event: dict[str, Any], _hint: dict[str, Any]) -> dict[str, Any]:
    for span in event.get("spans", []) or []:
        if isinstance(span, dict) and isinstance(span.get("description"), str):
            span["description"] = sanitize_text(span["description"], 400)
    return event


def init_sentry(dsn: str, environment: str, traces_sample_rate: float = 1.0) -> bool:
    global _SENTRY_ACTIVE
    if not dsn or not HAS_SENTRY:
        _SENTRY_ACTIVE = False
        return False

    sentry_sdk.init(
        dsn=dsn,
        environment=environment,
        traces_sample_rate=traces_sample_rate,
        send_default_pii=False,
        integrations=[FastApiIntegration(transaction_style="endpoint")],
        before_send=_before_send,
        before_send_transaction=_before_send_transaction,
    )
    _SENTRY_ACTIVE = True
    return True


def is_sentry_active() -> bool:
    return _SENTRY_ACTIVE


class SpanContext:
    def __init__(self, span_id: str, attributes: dict[str, Any]) -> None:
        self.span_id = span_id
        self.attributes = sanitize_attributes(attributes)
        self.output_preview = ""
        self.status = "ok"
        self.error_message: str | None = None

    def set_attributes(self, extra: dict[str, Any]) -> None:
        self.attributes.update(sanitize_attributes(extra))

    def set_output_preview(self, text: str) -> None:
        self.output_preview = sanitize_text(text, 900)

    def set_status(self, status: str, error_message: str | None = None) -> None:
        self.status = status
        self.error_message = sanitize_text(error_message, 500) if error_message else None


class TraceCollector:
    """Collects official Sentry GenAI spans and mirrors them to SQLite."""

    def __init__(self, run_id: str) -> None:
        self.run_id = run_id
        self.trace_id = uuid.uuid4().hex
        self.root_start = time.perf_counter()
        self.spans: list[dict[str, Any]] = []

    @contextmanager
    def span(
        self,
        *,
        name: str,
        op: str,
        parent_span_id: str | None,
        attributes: dict[str, Any],
        input_preview: str = "",
    ) -> Generator[SpanContext, None, None]:
        span_id = uuid.uuid4().hex[:16]
        start_offset_ms = round(max(0.0, (time.perf_counter() - self.root_start) * 1000.0), 2)
        start_perf = time.perf_counter()
        start_iso = datetime.now(timezone.utc).isoformat()
        ctx = SpanContext(span_id=span_id, attributes=attributes)

        sentry_cm = (
            sentry_sdk.start_span(op=op, name=name)
            if _SENTRY_ACTIVE and HAS_SENTRY
            else None
        )
        active_sentry_span = sentry_cm.__enter__() if sentry_cm else None
        if active_sentry_span:
            for k, v in ctx.attributes.items():
                if v is not None:
                    active_sentry_span.set_data(k, v)

        try:
            yield ctx
        except Exception as exc:
            ctx.set_status("error", str(exc))
            if active_sentry_span:
                active_sentry_span.set_status("internal_error")
            if _SENTRY_ACTIVE and HAS_SENTRY:
                sentry_sdk.capture_exception(exc)
            raise
        finally:
            if active_sentry_span:
                for k, v in ctx.attributes.items():
                    if v is not None:
                        active_sentry_span.set_data(k, v)
                if ctx.status == "ok":
                    active_sentry_span.set_status("ok")
            if sentry_cm:
                sentry_cm.__exit__(None, None, None)

            duration_ms = round(max(0.1, (time.perf_counter() - start_perf) * 1000.0), 2)
            end_iso = datetime.now(timezone.utc).isoformat()
            self.spans.append(
                {
                    "id": f"sp_{uuid.uuid4().hex[:12]}",
                    "run_id": self.run_id,
                    "trace_id": self.trace_id,
                    "span_id": span_id,
                    "parent_span_id": parent_span_id,
                    "name": name,
                    "op": op,
                    "status": ctx.status,
                    "start_offset_ms": start_offset_ms,
                    "duration_ms": duration_ms,
                    "start_time_iso": start_iso,
                    "end_time_iso": end_iso,
                    "attributes": ctx.attributes,
                    "input_preview": sanitize_text(input_preview, 900),
                    "output_preview": ctx.output_preview,
                    "error_message": ctx.error_message,
                }
            )
