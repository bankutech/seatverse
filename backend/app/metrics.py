from __future__ import annotations

import math
import threading
from collections import deque
from typing import Any


class AppMetrics:
    """In-process observability metrics (rolling latency percentiles, errors, cache hit rate)."""

    def __init__(self, max_samples: int = 2000) -> None:
        self._lock = threading.Lock()
        self._latencies_ms: deque[float] = deque(maxlen=max_samples)
        self._requests_total = 0
        self._errors_4xx = 0
        self._errors_5xx = 0
        self._cache_hits = 0
        self._cache_misses = 0

    def record_request(self, status_code: int, duration_ms: float) -> None:
        with self._lock:
            self._requests_total += 1
            self._latencies_ms.append(duration_ms)
            if 400 <= status_code < 500:
                self._errors_4xx += 1
            elif status_code >= 500:
                self._errors_5xx += 1

    def record_cache(self, *, hit: bool) -> None:
        with self._lock:
            if hit:
                self._cache_hits += 1
            else:
                self._cache_misses += 1

    def snapshot(self, *, websocket_connections: int = 0) -> dict[str, Any]:
        with self._lock:
            samples = sorted(self._latencies_ms)
            total_cache = self._cache_hits + self._cache_misses
            return {
                "requests_total": self._requests_total,
                "errors_4xx": self._errors_4xx,
                "errors_5xx": self._errors_5xx,
                "error_rate_5xx": round(self._errors_5xx / self._requests_total, 4) if self._requests_total else 0.0,
                "latency_ms": {
                    "samples": len(samples),
                    "p50": _percentile(samples, 0.50),
                    "p95": _percentile(samples, 0.95),
                    "p99": _percentile(samples, 0.99),
                },
                "inventory_cache": {
                    "hits": self._cache_hits,
                    "misses": self._cache_misses,
                    "hit_rate": round(self._cache_hits / total_cache, 4) if total_cache else 0.0,
                },
                "websocket_connections": websocket_connections,
            }

    def reset(self) -> None:
        with self._lock:
            self._latencies_ms.clear()
            self._requests_total = 0
            self._errors_4xx = 0
            self._errors_5xx = 0
            self._cache_hits = 0
            self._cache_misses = 0


def _percentile(sorted_values: list[float], pct: float) -> float:
    if not sorted_values:
        return 0.0
    index = max(0, min(len(sorted_values) - 1, math.ceil(pct * len(sorted_values)) - 1))
    return round(sorted_values[index], 2)


metrics = AppMetrics()
