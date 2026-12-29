from __future__ import annotations

import hashlib
import json
from datetime import timedelta
from typing import Any

from fastapi import HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..models import IdempotencyRecord, utcnow

DEFAULT_TTL_HOURS = 24


def hash_request(payload: Any) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def normalize_key(raw: str | None) -> str | None:
    if raw is None:
        return None
    cleaned = raw.strip()
    if not cleaned:
        return None
    if len(cleaned) > 128:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "invalid_idempotency_key", "message": "Idempotency-Key must be at most 128 characters."},
        )
    return cleaned


def lookup_idempotency(
    db: Session, *, user_id: int, scope: str, key: str, request_hash: str
) -> IdempotencyRecord | None:
    now = utcnow()
    record = db.execute(
        select(IdempotencyRecord).where(
            IdempotencyRecord.user_id == user_id,
            IdempotencyRecord.scope == scope,
            IdempotencyRecord.key == key,
        )
    ).scalar_one_or_none()
    if record is None:
        return None
    if record.expires_at <= now:
        db.delete(record)
        db.flush()
        return None
    if record.request_hash != request_hash:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "idempotency_conflict",
                "message": "Idempotency-Key was already used with a different request payload.",
            },
        )
    return record


def purge_expired_idempotency(db: Session) -> int:
    """Remove expired idempotency records. Intended for periodic background maintenance."""
    now = utcnow()
    result = db.execute(delete(IdempotencyRecord).where(IdempotencyRecord.expires_at <= now))
    return int(result.rowcount or 0)


def store_idempotency(
    db: Session,
    *,
    user_id: int,
    scope: str,
    key: str,
    request_hash: str,
    status_code: int,
    response_body: dict[str, Any],
) -> None:
    now = utcnow()
    db.add(
        IdempotencyRecord(
            user_id=user_id,
            scope=scope,
            key=key,
            request_hash=request_hash,
            status_code=status_code,
            response_body=response_body,
            expires_at=now + timedelta(hours=DEFAULT_TTL_HOURS),
        )
    )
