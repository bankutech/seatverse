"""Structured JSON logging and sensitive-header redaction for SeatVerse."""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Iterable, Mapping
from contextvars import ContextVar
from datetime import datetime, timezone
from typing import Any

REDACTED = "[REDACTED]"

SENSITIVE_HEADERS = frozenset(
    {
        "authorization",
        "proxy-authorization",
        "cookie",
        "set-cookie",
        "x-api-key",
        "x-auth-token",
        "x-csrf-token",
        "x-seatverse-signature",
    }
)

_SENSITIVE_NAME_MARKERS = ("token", "secret", "password", "credential", "cookie", "signature")
_BEARER_RE = re.compile(r"(?i)(Bearer\s+)[^\s,;\"']+")
_COOKIE_TOKEN_RE = re.compile(r"(?i)(sv_access_token\s*=\s*)([^;\s\"']+)")
_HEADER_LINE_RE = re.compile(
    r"(?i)((?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-csrf-token)\s*[:=]\s*)([^\r\n;]+)"
)

request_id_ctx: ContextVar[str | None] = ContextVar("request_id", default=None)


def is_sensitive_header(name: str) -> bool:
    lower = name.strip().lower()
    if lower in SENSITIVE_HEADERS:
        return True
    return any(marker in lower for marker in _SENSITIVE_NAME_MARKERS)


def redact_headers(headers: Mapping[str, str] | Iterable[tuple[str, str]]) -> dict[str, str]:
    items = headers.items() if isinstance(headers, Mapping) else headers
    redacted: dict[str, str] = {}
    for name, value in items:
        key = str(name)
        redacted[key] = REDACTED if is_sensitive_header(key) else str(value)
    return redacted


def redact_sensitive_text(text: str) -> str:
    text = _BEARER_RE.sub(rf"\1{REDACTED}", text)
    text = _COOKIE_TOKEN_RE.sub(rf"\1{REDACTED}", text)
    text = _HEADER_LINE_RE.sub(rf"\1{REDACTED}", text)
    return text


class RequestContextFilter(logging.Filter):
    """Attach the active request_id from ContextVar to log records."""

    def filter(self, record: logging.LogRecord) -> bool:
        if getattr(record, "request_id", None) is None:
            ctx_id = request_id_ctx.get()
            if ctx_id is not None:
                record.request_id = ctx_id
        return True


class JsonLogFormatter(logging.Formatter):
    """Format log records as single-line JSON with redacted sensitive headers."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(record.created, tz=timezone.utc)
            .isoformat()
            .replace("+00:00", "Z"),
            "level": record.levelname,
            "logger": record.name,
            "message": redact_sensitive_text(record.getMessage()),
        }
        request_id = getattr(record, "request_id", None) or request_id_ctx.get()
        if request_id is not None:
            payload["request_id"] = request_id
        for field in ("method", "path", "status", "duration_ms", "client_ip"):
            value = getattr(record, field, None)
            if value is not None:
                payload[field] = value
        headers = getattr(record, "headers", None)
        if headers is not None:
            payload["headers"] = redact_headers(headers)
        if record.exc_info:
            payload["exc_info"] = redact_sensitive_text(self.formatException(record.exc_info))
        return json.dumps(payload, separators=(",", ":"), default=str)


def configure_logging(level: int = logging.INFO) -> None:
    """Configure structured JSON logging on the root logger."""
    root = logging.getLogger()
    root.setLevel(level)
    formatter = JsonLogFormatter()
    context_filter = RequestContextFilter()

    has_stream_handler = False
    for handler in root.handlers:
        if type(handler).__name__ == "LogCaptureHandler":
            handler.addFilter(context_filter)
            continue
        if isinstance(handler, logging.StreamHandler):
            handler.setFormatter(formatter)
            handler.addFilter(context_filter)
            has_stream_handler = True

    if not has_stream_handler:
        handler = logging.StreamHandler()
        handler.setFormatter(formatter)
        handler.addFilter(context_filter)
        root.addHandler(handler)
