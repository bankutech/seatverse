from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, status

from .config import get_settings


class SlidingWindowLimiter:
    """In-process sliding-window limiter. One window per key.

    This protects a single API process. For multi-process deployments put a shared
    store (for example Redis) behind the same interface.
    """

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()
        self._last_sweep = time.monotonic()

    def check(self, key: str, limit: int, window_seconds: float = 60.0) -> float | None:
        """Return retry-after seconds if key has reached limit, without recording a hit."""
        if limit <= 0:
            return window_seconds
        now = time.monotonic()
        with self._lock:
            bucket = self._hits.get(key)
            if not bucket:
                return None
            cutoff = now - window_seconds
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if not bucket:
                del self._hits[key]
                return None
            if len(bucket) >= limit:
                return max(0.1, bucket[0] + window_seconds - now)
            return None

    def hit(self, key: str, limit: int, window_seconds: float = 60.0) -> float | None:
        """Record a hit. Returns retry-after seconds when the limit is exceeded."""
        if limit <= 0:
            return window_seconds
        now = time.monotonic()
        with self._lock:
            if now - self._last_sweep > 300 or len(self._hits) > 10_000:
                self._sweep(now, window_seconds)
            bucket = self._hits[key]
            cutoff = now - window_seconds
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                return max(0.1, bucket[0] + window_seconds - now)
            bucket.append(now)
            return None

    def _sweep(self, now: float, window_seconds: float) -> None:
        cutoff = now - window_seconds
        stale = [key for key, bucket in self._hits.items() if not bucket or bucket[-1] <= cutoff]
        for key in stale:
            del self._hits[key]
        self._last_sweep = now

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = SlidingWindowLimiter()


def client_key(request: Request) -> str:
    if get_settings().trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for")
        if forwarded:
            first = forwarded.split(",")[0].strip()
            if first:
                return first
    return request.client.host if request.client else "unknown"


def rate_limit(bucket: str, limit_setting: str):
    """Dependency factory: limits requests per client IP for the given bucket."""

    def dependency(request: Request) -> None:
        settings = get_settings()
        if not settings.rate_limit_enabled:
            return
        limit = int(getattr(settings, limit_setting))
        retry_after = limiter.hit(f"{bucket}:{client_key(request)}", limit)
        if retry_after is not None:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={"code": "rate_limited", "message": "Too many requests. Try again shortly."},
                headers={"Retry-After": str(int(retry_after) + 1)},
            )

    return dependency
