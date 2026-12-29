"""Pending payment intent, HMAC webhook, and compensation/refund state machine.

Network payment gateway calls run strictly *outside* database row-lock transactions.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
from datetime import timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models import Booking, BookingSeat, Event, PaymentIntent, PaymentWebhookEvent, Reservation, Seat, utcnow
from ..payments import IntentRequest, PaymentGateway, RefundRequest
from ..security import new_booking_reference
from .audit import record_audit
from .booking import BookingError, _bump_inventory, _ensure_on_sale, cancel_booking, expire_reservations

WEBHOOK_SIGNATURE_HEADER = "X-SeatVerse-Signature"


def _new_intent_ref() -> str:
    return "PI-" + secrets.token_hex(8).upper()


def compute_webhook_signature(secret: str, raw_body: bytes) -> str:
    return hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()


def verify_webhook_signature(secret: str, raw_body: bytes, header_value: str | None) -> bool:
    if not secret or not header_value:
        return False
    provided = header_value.strip().lower()
    if provided.startswith("sha256="):
        provided = provided[7:]
    expected = compute_webhook_signature(secret, raw_body)
    return hmac.compare_digest(provided, expected)


def create_payment_intent(
    db: Session,
    *,
    user_id: int,
    reservation_ids: list[int],
    gateway: PaymentGateway,
    idempotency_key: str | None = None,
    ip_address: str | None = None,
) -> PaymentIntent:
    """Create a pending PaymentIntent from active holds, calling the gateway outside DB locks."""
    sorted_ids = sorted(set(reservation_ids))
    if idempotency_key:
        existing = db.scalar(
            select(PaymentIntent).where(
                PaymentIntent.user_id == user_id,
                PaymentIntent.idempotency_key == idempotency_key,
            )
        )
        if existing is not None:
            if sorted(existing.reservation_ids) != sorted_ids:
                raise BookingError(
                    409,
                    "idempotency_conflict",
                    "Idempotency-Key was already used with different reservations.",
                )
            return existing

    expire_reservations(db)
    db.rollback()
    now = utcnow()
    reservations = (
        db.execute(
            select(Reservation)
            .where(Reservation.id.in_(sorted_ids))
            .order_by(Reservation.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        .scalars()
        .all()
    )
    if len(reservations) != len(sorted_ids) or any(r.user_id != user_id for r in reservations):
        db.rollback()
        raise BookingError(404, "reservation_not_found", "Reservation not found.")
    if len({r.event_id for r in reservations}) != 1:
        db.rollback()
        raise BookingError(400, "mixed_events", "All reservations in one payment must belong to the same event.")

    inactive = [r.id for r in reservations if r.status != "active" or r.expires_at <= now]
    if inactive:
        db.rollback()
        raise BookingError(
            409,
            "reservation_expired",
            "Your seat hold expired or was released. Select seats again.",
            {"reservation_ids": inactive},
        )

    seat_ids = [r.seat_id for r in reservations]
    seats = (
        db.execute(
            select(Seat).where(Seat.id.in_(seat_ids)).order_by(Seat.id).with_for_update()
        )
        .scalars()
        .all()
    )
    seats_by_id = {s.id: s for s in seats}
    if any(sid not in seats_by_id or seats_by_id[sid].status != "reserved" for sid in seat_ids):
        db.rollback()
        raise BookingError(409, "seats_unavailable", "One or more held seats are no longer reserved.")

    event = db.get(Event, reservations[0].event_id)
    assert event is not None
    _ensure_on_sale(event)

    # Prevent multiple active/completed payment intents against the same reservations.
    existing_intents = db.scalars(
        select(PaymentIntent).where(
            PaymentIntent.event_id == event.id,
            PaymentIntent.status.in_(("pending", "authorized", "succeeded", "refund_pending")),
        ).with_for_update()
    ).all()
    for other in existing_intents:
        if set(other.reservation_ids) & set(sorted_ids):
            db.rollback()
            raise BookingError(
                409,
                "payment_intent_exists",
                "An active or completed payment intent already exists for one or more of these holds.",
            )

    amount_cents = sum(seats_by_id[sid].price_cents for sid in seat_ids)
    expires_at = min(r.expires_at for r in reservations)
    intent = PaymentIntent(
        intent_ref=_new_intent_ref(),
        user_id=user_id,
        event_id=event.id,
        reservation_ids=sorted_ids,
        amount_cents=amount_cents,
        currency=event.currency,
        provider=gateway.name,
        status="pending",
        idempotency_key=idempotency_key,
        expires_at=expires_at,
        created_at=now,
        updated_at=now,
    )
    db.add(intent)
    record_audit(
        db,
        action="payment_intent.created",
        entity_type="payment_intent",
        entity_id=intent.intent_ref,
        actor_user_id=user_id,
        details={"event_id": event.id, "amount_cents": amount_cents, "reservation_ids": sorted_ids},
        ip_address=ip_address,
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if idempotency_key:
            existing = db.scalar(
                select(PaymentIntent).where(
                    PaymentIntent.user_id == user_id,
                    PaymentIntent.idempotency_key == idempotency_key,
                )
            )
            if existing is not None:
                if sorted(existing.reservation_ids) != sorted_ids:
                    raise BookingError(
                        409,
                        "idempotency_conflict",
                        "Idempotency-Key was already used with different reservations.",
                    )
                return existing
        raise

    intent_id = intent.id
    intent_ref = intent.intent_ref
    currency = intent.currency
    event_title = event.title

    # Network call executes strictly outside any DB row lock.
    gw_result = gateway.create_intent(
        IntentRequest(
            intent_ref=intent_ref,
            amount_cents=amount_cents,
            currency=currency,
            description=f"{event_title} - {len(seat_ids)} seat(s)",
        )
    )

    refreshed = db.execute(
        select(PaymentIntent).where(PaymentIntent.id == intent_id).with_for_update()
    ).scalar_one()
    if gw_result.accepted:
        refreshed.provider_intent_id = gw_result.provider_intent_id
        refreshed.provider = gw_result.provider
    else:
        refreshed.status = "failed"
        refreshed.failure_reason = gw_result.message or "Payment gateway rejected intent creation."
    refreshed.updated_at = utcnow()
    db.commit()
    return refreshed


def process_webhook_event(
    db: Session,
    *,
    provider: str,
    event_id: str,
    event_type: str,
    intent_ref: str,
    raw_body: bytes,
    gateway: PaymentGateway,
    failure_reason: str | None = None,
    provider_intent_id: str | None = None,
    amount_cents: int | None = None,
    currency: str | None = None,
) -> dict[str, Any]:
    """Process a signed payment webhook idempotently, handling late auth with automatic refund."""
    payload_hash = hashlib.sha256(raw_body).hexdigest()
    existing_wh = db.scalar(
        select(PaymentWebhookEvent).where(
            PaymentWebhookEvent.provider == provider,
            PaymentWebhookEvent.event_id == event_id,
        )
    )
    if existing_wh is not None:
        if existing_wh.payload_hash != payload_hash:
            raise BookingError(
                409,
                "webhook_payload_conflict",
                "Duplicate webhook event_id received with altered payload.",
            )
        return {"received": True, "duplicate": True, "event_id": event_id}

    webhook = PaymentWebhookEvent(
        provider=provider,
        event_id=event_id,
        intent_ref=intent_ref,
        event_type=event_type,
        payload_hash=payload_hash,
        received_at=utcnow(),
    )
    db.add(webhook)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        existing_wh = db.scalar(
            select(PaymentWebhookEvent).where(
                PaymentWebhookEvent.provider == provider,
                PaymentWebhookEvent.event_id == event_id,
            )
        )
        if existing_wh is not None and existing_wh.payload_hash != payload_hash:
            raise BookingError(
                409,
                "webhook_payload_conflict",
                "Duplicate webhook event_id received with altered payload.",
            )
        return {"received": True, "duplicate": True, "event_id": event_id}

    intent = db.execute(
        select(PaymentIntent).where(PaymentIntent.intent_ref == intent_ref).with_for_update()
    ).scalar_one_or_none()
    if intent is None:
        webhook.processed_at = utcnow()
        db.commit()
        return {"received": True, "duplicate": False, "status": "intent_not_found"}

    if intent.provider != provider:
        db.rollback()
        raise BookingError(409, "provider_mismatch", "Webhook provider does not match payment intent provider.")
    if provider_intent_id and intent.provider_intent_id and provider_intent_id != intent.provider_intent_id:
        db.rollback()
        raise BookingError(409, "provider_intent_mismatch", "Webhook provider_intent_id does not match.")
    if amount_cents is not None and amount_cents != intent.amount_cents:
        db.rollback()
        raise BookingError(409, "amount_mismatch", "Webhook amount does not match payment intent amount.")
    if currency is not None and currency.upper() != intent.currency.upper():
        db.rollback()
        raise BookingError(409, "currency_mismatch", "Webhook currency does not match payment intent currency.")

    now = utcnow()
    needs_auto_refund: tuple[int, str, int, str, str] | None = None

    if event_type == "payment.succeeded":
        if intent.status == "succeeded":
            webhook.processed_at = now
            db.commit()
            return {"received": True, "duplicate": False, "status": "already_succeeded", "intent_ref": intent.intent_ref}
        if intent.status in ("refunded", "refund_pending", "cancelled"):
            webhook.processed_at = now
            record_audit(
                db,
                action="payment_intent.late_success_ignored",
                entity_type="payment_intent",
                entity_id=intent.intent_ref,
                actor_user_id=intent.user_id,
                details={"event_id": event_id, "current_status": intent.status},
            )
            db.commit()
            return {"received": True, "duplicate": False, "status": intent.status, "intent_ref": intent.intent_ref}

        reservations = (
            db.execute(
                select(Reservation)
                .where(Reservation.id.in_(intent.reservation_ids))
                .order_by(Reservation.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalars()
            .all()
        )
        hold_valid = (
            len(reservations) == len(intent.reservation_ids)
            and all(r.status == "active" and r.expires_at > now for r in reservations)
        )
        if not hold_valid:
            # Late authorization: hold expired or was released before payment succeeded -> compensate via refund.
            intent.status = "refund_pending"
            intent.failure_reason = "late_authorization_hold_expired"
            intent.updated_at = now
            webhook.processed_at = now
            record_audit(
                db,
                action="payment_intent.late_auth_refund_pending",
                entity_type="payment_intent",
                entity_id=intent.intent_ref,
                actor_user_id=intent.user_id,
                details={"event_id": event_id},
            )
            needs_auto_refund = (
                intent.id,
                intent.provider_intent_id or intent.intent_ref,
                intent.amount_cents,
                intent.currency,
                "late_authorization_hold_expired",
            )
            db.commit()
        else:
            seat_ids = [r.seat_id for r in reservations]
            seats = (
                db.execute(
                    select(Seat).where(Seat.id.in_(seat_ids)).order_by(Seat.id).with_for_update().execution_options(populate_existing=True)
                )
                .scalars()
                .all()
            )
            seats_by_id = {s.id: s for s in seats}
            if any(sid not in seats_by_id or seats_by_id[sid].status != "reserved" for sid in seat_ids):
                intent.status = "refund_pending"
                intent.failure_reason = "late_authorization_seat_conflict"
                intent.updated_at = now
                webhook.processed_at = now
                needs_auto_refund = (
                    intent.id,
                    intent.provider_intent_id or intent.intent_ref,
                    intent.amount_cents,
                    intent.currency,
                    "late_authorization_seat_conflict",
                )
                db.commit()
            else:
                booking = Booking(
                    reference=new_booking_reference(),
                    event_id=intent.event_id,
                    user_id=intent.user_id,
                    status="confirmed",
                    subtotal_cents=intent.amount_cents,
                    fees_cents=0,
                    total_cents=intent.amount_cents,
                    currency=intent.currency,
                    payment_provider=intent.provider,
                    created_at=now,
                )
                db.add(booking)
                db.flush()
                for res in reservations:
                    seat = seats_by_id[res.seat_id]
                    seat.status = "sold"
                    seat.updated_at = now
                    res.status = "converted"
                    res.booking_id = booking.id
                    res.updated_at = now
                    db.add(
                        BookingSeat(
                            booking_id=booking.id,
                            seat_id=seat.id,
                            seat_code=seat.code,
                            section_code=seat.section_code,
                            section_name=seat.section_name,
                            row_label=seat.row_label,
                            seat_number=seat.seat_number,
                            price_cents=seat.price_cents,
                        )
                    )
                _bump_inventory(db, intent.event_id)
                intent.status = "succeeded"
                intent.booking_id = booking.id
                intent.updated_at = now
                webhook.processed_at = now
                record_audit(
                    db,
                    action="payment_intent.succeeded",
                    entity_type="payment_intent",
                    entity_id=intent.intent_ref,
                    actor_user_id=intent.user_id,
                    details={"booking_reference": booking.reference, "event_id": event_id},
                )
                db.commit()
                return {
                    "received": True,
                    "duplicate": False,
                    "status": "succeeded",
                    "intent_ref": intent.intent_ref,
                    "booking_reference": booking.reference,
                }

    elif event_type == "payment.failed":
        if intent.status in ("pending", "authorized"):
            intent.status = "failed"
            intent.failure_reason = failure_reason or "payment_failed"
            intent.updated_at = now
        webhook.processed_at = now
        record_audit(
            db,
            action="payment_intent.failed",
            entity_type="payment_intent",
            entity_id=intent.intent_ref,
            actor_user_id=intent.user_id,
            details={"reason": intent.failure_reason, "event_id": event_id},
        )
        db.commit()
        return {"received": True, "duplicate": False, "status": intent.status, "intent_ref": intent.intent_ref}

    elif event_type == "payment.refunded":
        if intent.status in ("succeeded", "refund_pending"):
            if intent.booking_id is not None:
                booking = db.get(Booking, intent.booking_id, with_for_update=True)
                if booking is not None and booking.status == "confirmed":
                    cancel_booking(db, booking)
            intent.status = "refunded"
            intent.updated_at = now
        webhook.processed_at = now
        db.commit()
        return {"received": True, "duplicate": False, "status": intent.status, "intent_ref": intent.intent_ref}

    else:
        webhook.processed_at = now
        db.commit()
        return {"received": True, "duplicate": False, "status": "ignored"}

    if needs_auto_refund is not None:
        intent_pk, provider_id, amount_cents, currency, reason = needs_auto_refund
        refund_result = gateway.refund(
            RefundRequest(
                provider_intent_id=provider_id,
                amount_cents=amount_cents,
                currency=currency,
                reason=reason,
            )
        )
        if refund_result.refunded:
            row = db.execute(
                select(PaymentIntent).where(PaymentIntent.id == intent_pk).with_for_update()
            ).scalar_one()
            row.status = "refunded"
            row.updated_at = utcnow()
            record_audit(
                db,
                action="payment_intent.auto_refunded",
                entity_type="payment_intent",
                entity_id=row.intent_ref,
                actor_user_id=row.user_id,
                details={"refund_reference": refund_result.refund_reference, "reason": reason},
            )
            db.commit()
            return {"received": True, "duplicate": False, "status": "refunded", "reason": reason, "intent_ref": row.intent_ref}
        return {"received": True, "duplicate": False, "status": "refund_pending", "reason": reason}

    return {"received": True, "duplicate": False, "status": "ok"}


def refund_payment_intent(
    db: Session,
    *,
    intent: PaymentIntent,
    gateway: PaymentGateway,
    actor_user_id: int,
    reason: str = "customer_cancelled",
) -> PaymentIntent:
    """Cancel linked booking if confirmed and refund outside the DB row lock."""
    db.refresh(intent, with_for_update=True)
    if intent.status == "refunded":
        db.rollback()
        return intent
    if intent.status not in ("succeeded", "refund_pending"):
        db.rollback()
        raise BookingError(409, "not_refundable", f"Payment intent in status '{intent.status}' cannot be refunded.")

    if intent.booking_id is not None:
        booking = db.get(Booking, intent.booking_id)
        if booking is not None and booking.status == "confirmed":
            if booking.checked_in_at is not None:
                db.rollback()
                raise BookingError(409, "checked_in", "Tickets were already used at the door.")
            cancel_booking(db, booking)

    intent.status = "refund_pending"
    intent.failure_reason = reason
    intent.updated_at = utcnow()
    intent_pk = intent.id
    intent_ref = intent.intent_ref
    provider_id = intent.provider_intent_id or intent_ref
    amount_cents = intent.amount_cents
    currency = intent.currency
    db.commit()

    result = gateway.refund(
        RefundRequest(
            provider_intent_id=provider_id,
            amount_cents=amount_cents,
            currency=currency,
            reason=reason,
        )
    )
    row = db.execute(select(PaymentIntent).where(PaymentIntent.id == intent_pk).with_for_update()).scalar_one()
    if result.refunded:
        row.status = "refunded"
        record_audit(
            db,
            action="payment_intent.refunded",
            entity_type="payment_intent",
            entity_id=row.intent_ref,
            actor_user_id=actor_user_id,
            details={"refund_reference": result.refund_reference, "reason": reason},
        )
    row.updated_at = utcnow()
    db.commit()
    return row
