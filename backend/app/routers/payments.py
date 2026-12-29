"""Pending payment intent, signed webhook, and refund API endpoints."""

from __future__ import annotations

import json
import time
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import get_db
from ..deps import client_ip, get_current_user
from ..models import Event, PaymentIntent, User, utcnow
from ..payments import get_gateway
from ..rate_limit import rate_limit
from ..services.idempotency import normalize_key
from ..services.payment_flow import (
    WEBHOOK_SIGNATURE_HEADER,
    create_payment_intent,
    process_webhook_event,
    refund_payment_intent,
    verify_webhook_signature,
)

router = APIRouter(prefix="/payments", tags=["payments"])

WEBHOOK_TIMESTAMP_HEADER = "X-SeatVerse-Timestamp"
WEBHOOK_MAX_SKEW_SECONDS = 300


class PaymentIntentCreateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    reservation_ids: list[int] = Field(min_length=1, max_length=10)


class WebhookPayloadIn(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    event_id: str = Field(min_length=1, max_length=128)
    event_type: Literal["payment.succeeded", "payment.failed", "payment.refunded"]
    intent_ref: str = Field(min_length=1, max_length=40)
    provider_intent_id: str | None = Field(default=None, max_length=80)
    amount_cents: int | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    failure_reason: str | None = Field(default=None, max_length=240)


def _serialize_intent(intent: PaymentIntent) -> dict[str, Any]:
    return {
        "intent_ref": intent.intent_ref,
        "event_id": intent.event_id,
        "booking_id": intent.booking_id,
        "reservation_ids": intent.reservation_ids,
        "amount_cents": intent.amount_cents,
        "currency": intent.currency,
        "provider": intent.provider,
        "provider_intent_id": intent.provider_intent_id,
        "status": "expired" if intent.status == "pending" and intent.expires_at <= utcnow() else intent.status,
        "failure_reason": intent.failure_reason,
        "expires_at": intent.expires_at.isoformat() + "Z",
        "created_at": intent.created_at.isoformat() + "Z",
    }


@router.post(
    "/intents",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("payment_intent", "booking_rate_limit_per_minute"))],
)
def create_intent(
    payload: PaymentIntentCreateIn,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    settings = get_settings()
    if settings.is_production or settings.payment_provider != "demo":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "payment_unavailable", "message": "Direct payment intents are disabled in this environment."},
        )
    idem_key = normalize_key(idempotency_key)
    intent = create_payment_intent(
        db,
        user_id=user.id,
        reservation_ids=payload.reservation_ids,
        gateway=get_gateway(),
        idempotency_key=idem_key,
        ip_address=client_ip(request),
    )
    return _serialize_intent(intent)


@router.get("/intents/{intent_ref}")
def get_intent(
    intent_ref: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    intent = db.scalar(select(PaymentIntent).where(PaymentIntent.intent_ref == intent_ref.strip().upper()))
    if intent is None or (intent.user_id != user.id and user.role != "admin"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "payment_intent_not_found", "message": "Payment intent not found."},
        )
    return _serialize_intent(intent)


@router.post("/intents/{intent_ref}/refund")
def refund_intent(
    intent_ref: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    intent = db.scalar(select(PaymentIntent).where(PaymentIntent.intent_ref == intent_ref.strip().upper()))
    if intent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "payment_intent_not_found", "message": "Payment intent not found."},
        )
    event = db.get(Event, intent.event_id)
    is_staff = user.role == "admin" or (user.role == "organizer" and event is not None and event.created_by == user.id)
    if intent.user_id != user.id and not is_staff:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "payment_intent_not_found", "message": "Payment intent not found."},
        )
    updated = refund_payment_intent(db, intent=intent, gateway=get_gateway(), actor_user_id=user.id)
    return _serialize_intent(updated)


@router.post("/webhooks/{provider}")
async def payment_webhook(
    provider: str,
    request: Request,
    signature: str | None = Header(default=None, alias=WEBHOOK_SIGNATURE_HEADER),
    timestamp: str | None = Header(default=None, alias=WEBHOOK_TIMESTAMP_HEADER),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    settings = get_settings()
    if not settings.payment_webhook_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "webhook_unconfigured", "message": "Webhook verification secret is not configured."},
        )
    if timestamp is not None:
        try:
            ts = int(timestamp.strip())
        except ValueError:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "stale_webhook_timestamp", "message": "Invalid webhook timestamp."},
            )
        if abs(int(time.time()) - ts) > WEBHOOK_MAX_SKEW_SECONDS:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "stale_webhook_timestamp", "message": "Webhook timestamp outside allowed window."},
            )
    raw_body = await request.body()
    if not verify_webhook_signature(settings.payment_webhook_secret, raw_body, signature):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "invalid_signature", "message": "Webhook signature verification failed."},
        )
    try:
        parsed_raw = json.loads(raw_body.decode("utf-8"))
        if not isinstance(parsed_raw, dict):
            raise ValueError("must be object")
        payload = WebhookPayloadIn.model_validate(parsed_raw)
    except ValidationError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": "invalid_payload", "message": "Webhook payload failed schema validation."},
        )
    except (UnicodeDecodeError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "invalid_payload", "message": "Webhook payload must be a valid JSON object matching schema."},
        )
    return process_webhook_event(
        db,
        provider=provider.strip().lower(),
        event_id=payload.event_id,
        event_type=payload.event_type,
        intent_ref=payload.intent_ref.upper(),
        raw_body=raw_body,
        gateway=get_gateway(),
        failure_reason=payload.failure_reason,
        provider_intent_id=payload.provider_intent_id,
        amount_cents=payload.amount_cents,
        currency=payload.currency,
    )
