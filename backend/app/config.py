"""Environment configuration for TracePilot AI Python backend."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass


@dataclass(frozen=True)
class Settings:
    sentry_dsn: str
    sentry_environment: str
    sentry_traces_sample_rate: float
    groq_api_key: str
    groq_model: str
    database_path: str
    allowed_origins: tuple[str, ...]
    request_timeout_s: float = 30.0
    rate_limit_per_min: int = 20


def load_settings() -> Settings:
    raw_rate = os.getenv("SENTRY_TRACES_SAMPLE_RATE", "1.0")
    try:
        sample_rate = max(0.0, min(1.0, float(raw_rate)))
    except ValueError:
        sample_rate = 1.0

    origins_raw = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://localhost:5173")
    origins = tuple(o.strip() for o in origins_raw.split(",") if o.strip())

    default_db = str(Path(__file__).resolve().parent.parent.parent / "data" / "tracepilot_py.db")
    return Settings(
        sentry_dsn=os.getenv("SENTRY_DSN", "").strip(),
        sentry_environment=os.getenv("SENTRY_ENVIRONMENT", "development").strip() or "development",
        sentry_traces_sample_rate=sample_rate,
        groq_api_key=os.getenv("GROQ_API_KEY", "").strip(),
        groq_model=os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile").strip() or "llama-3.3-70b-versatile",
        database_path=os.getenv("PYTHON_DATABASE_PATH", default_db).strip() or default_db,
        allowed_origins=origins,
    )
