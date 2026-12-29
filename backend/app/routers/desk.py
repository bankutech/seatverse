from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from ..database import get_db
from ..deps import client_ip, get_current_user, require_admin, require_organizer
from ..models import Booking, BookingSeat, Event, User, utcnow
from ..realtime import manager, seat_update_message
from ..schemas import BookingOut, UserOut
from ..security import verify_ticket_token
from ..services.audit import record_audit
from ..models import PaymentIntent
from ..payments import get_gateway
from ..services.payment_flow import refund_payment_intent
from ..services.booking import BookingError, cancel_booking
from ..services.catalog import booking_dict, booking_dicts

router = APIRouter(tags=["desk"])


class RoleIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["attendee", "organizer", "admin"]


def manages(user: User, event: Event) -> bool:
    return user.role == "admin" or (user.role == "organizer" and event.created_by == user.id)


def _find(db: Session, reference: str) -> Booking:
    raw = reference.strip().upper()
    if raw.startswith("SV1."):
        verified = verify_ticket_token(raw)
        if verified is None:
            raise BookingError(400, "invalid_ticket_token", "Ticket QR signature is invalid or tampered.")
        raw = verified
    booking = db.scalar(select(Booking).where(Booking.reference == raw))
    if booking is None:
        raise BookingError(404, "booking_not_found", "Booking not found.")
    return booking


def _audit(db: Session, request: Request, user: User, action: str, kind: str, key: Any) -> None:
    record_audit(db, action=action, entity_type=kind, entity_id=key, actor_user_id=user.id, ip_address=client_ip(request))


@router.post("/bookings/{reference}/cancel", response_model=BookingOut)
def cancel(reference: str, request: Request, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    booking = _find(db, reference)
    staff = manages(user, booking.event)
    if not staff and booking.user_id != user.id:
        raise BookingError(404, "booking_not_found", "Booking not found.")
    if not staff and booking.event.starts_at <= utcnow():
        raise BookingError(409, "event_started", "The event has started, so this booking can't be cancelled.")
    if booking.checked_in_at:
        raise BookingError(409, "checked_in", "These tickets were already used at the door.")
    intent = db.scalar(select(PaymentIntent).where(PaymentIntent.booking_id == booking.id))
    if intent is not None and intent.status == "succeeded":
        seat_ids = [line.seat_id for line in booking.seats]
        refund_payment_intent(db, intent=intent, gateway=get_gateway(), actor_user_id=user.id)
    else:
        seat_ids = cancel_booking(db, booking)
    _audit(db, request, user, "booking.cancelled", "booking", booking.id)
    db.commit()
    manager.notify(booking.event_id, seat_update_message([(i, "available") for i in seat_ids]))
    return booking_dict(db, booking)


@router.post("/bookings/{reference}/check-in", response_model=BookingOut)
def check_in(reference: str, request: Request, user: User = Depends(require_organizer), db: Session = Depends(get_db)):
    booking = _find(db, reference)
    if not manages(user, booking.event):
        raise BookingError(404, "booking_not_found", "Booking not found.")
    db.refresh(booking, with_for_update=True)
    if booking.status != "confirmed":
        raise BookingError(409, "not_valid", "This booking is cancelled. Don't admit.")
    if booking.checked_in_at:
        raise BookingError(409, "already_used", "Already checked in. Don't admit twice.")
    booking.checked_in_at = utcnow()
    _audit(db, request, user, "booking.checked_in", "booking", booking.id)
    db.commit()
    return booking_dict(db, booking)


@router.get("/desk")
def desk(q: str = "", user: User = Depends(require_organizer), db: Session = Depends(get_db)) -> dict[str, Any]:
    mine = [] if user.role == "admin" else [Event.created_by == user.id]
    sales = db.execute(
        select(Event.title, Booking.currency, func.count(BookingSeat.id), func.sum(BookingSeat.price_cents))
        .join(Booking, Booking.event_id == Event.id)
        .join(BookingSeat, BookingSeat.booking_id == Booking.id)
        .where(Booking.status == "confirmed", *mine)
        .group_by(Event.id, Booking.currency)
        .order_by(func.sum(BookingSeat.price_cents).desc())
    ).all()
    query = (
        select(Booking)
        .join(Event)
        .join(User, User.id == Booking.user_id)
        .options(selectinload(Booking.user), selectinload(Booking.seats))
        .where(*mine)
    )
    if q.strip():
        term = q.strip()
        query = query.where(
            or_(*(col.icontains(term, autoescape=True) for col in (Booking.reference, User.email, User.display_name, Event.title)))
        )
    found = db.scalars(query.order_by(Booking.created_at.desc()).limit(50)).all()
    return {
        "sales": [{"title": t, "currency": c, "tickets": n, "revenue_cents": r} for t, c, n, r in sales],
        "bookings": booking_dicts(db, list(found)),
    }


@router.get("/admin/users", response_model=list[UserOut])
def users(_: User = Depends(require_admin), db: Session = Depends(get_db)):
    return db.scalars(select(User).order_by(User.created_at.desc()).limit(200)).all()


@router.patch("/admin/users/{user_id}", response_model=UserOut)
def set_role(user_id: int, payload: RoleIn, request: Request, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(404, {"code": "user_not_found", "message": "User not found."})
    if target.id == admin.id:
        raise HTTPException(409, {"code": "own_role", "message": "You can't change your own role."})
    target.role = payload.role
    _audit(db, request, admin, f"user.role.{payload.role}", "user", target.id)
    db.commit()
    return target
