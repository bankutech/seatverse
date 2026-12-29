"""Reservation and booking transactions.

Concurrency model
-----------------
* Seat rows are locked with SELECT ... FOR UPDATE (PostgreSQL) for the duration of
  the transaction, so concurrent requests serialise on the same seat.
* A partial unique index on reservations(seat_id) WHERE status = 'active' is the
  database-level backstop: even without row locks (SQLite, or a bug), two active
  reservations for one seat cannot exist.
* Seats are only sold by converting active reservations inside one transaction, and
  booking_seats.seat_id is UNIQUE, so a seat can never be sold twice.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta
from typing import Any

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..models import Booking, BookingSeat, Event, Reservation, Seat, User, utcnow
from ..payments import ChargeRequest, PaymentGateway
from ..security import new_booking_reference


def _bump_inventory(session: Session, event_id: int) -> None:
    """Advance the event's inventory version so ETag clients and live sockets see the change."""
    session.execute(
        update(Event).where(Event.id == event_id).values(inventory_version=Event.inventory_version + 1)
    )


class BookingError(Exception):
    def __init__(self, status_code: int, code: str, message: str, extra: dict[str, Any] | None = None):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.extra = extra or {}

    def detail(self) -> dict[str, Any]:
        return {"code": self.code, "message": self.message, **self.extra}


def expire_reservations(session: Session, event_id: int | None = None) -> dict[int, list[tuple[int, str]]]:
    """Release every active reservation whose hold has run out.

    Returns seat changes grouped by event id: {event_id: [(seat_id, 'available'), ...]}.
    """
    now = utcnow()
    query = select(Reservation).where(Reservation.status == "active", Reservation.expires_at <= now).order_by(Reservation.id).with_for_update(skip_locked=True)
    if event_id is not None:
        query = query.where(Reservation.event_id == event_id)
    expired = session.execute(query).scalars().all()
    if not expired:
        return {}
    changes: dict[int, list[tuple[int, str]]] = defaultdict(list)
    seat_ids = sorted({reservation.seat_id for reservation in expired})
    seats = {
        seat.id: seat
        for seat in session.execute(select(Seat).where(Seat.id.in_(seat_ids)).order_by(Seat.id).with_for_update()).scalars().all()
    }
    for reservation in expired:
        reservation.status = "expired"
        reservation.updated_at = now
        seat = seats.get(reservation.seat_id)
        if seat is not None and seat.status == "reserved":
            seat.status = "available"
            seat.updated_at = now
            changes[reservation.event_id].append((seat.id, "available"))
    for event_id in changes:
        _bump_inventory(session, event_id)
    session.commit()
    return changes


def _ensure_on_sale(event: Event) -> None:
    if event.status != "published":
        raise BookingError(409, "event_not_on_sale", "This event is not on sale.")
    if event.starts_at <= utcnow():
        raise BookingError(409, "event_started", "Sales closed when the event started.")


def cancel_booking(session: Session, booking: Booking) -> list[int]:
    """Void a booking and put its seats back on sale. Caller commits."""
    session.refresh(booking, with_for_update=True)
    if booking.status == "cancelled":
        raise BookingError(409, "already_cancelled", "This booking is already cancelled.")
    if booking.checked_in_at is not None:
        raise BookingError(409, "checked_in", "These tickets were already used at the door.")
    seat_ids = sorted(line.seat_id for line in booking.seats)
    for seat in session.execute(select(Seat).where(Seat.id.in_(seat_ids)).order_by(Seat.id).with_for_update()).scalars():
        seat.status = "available"
        seat.updated_at = utcnow()
    for line in booking.seats:
        line.released = True
    booking.status = "cancelled"
    _bump_inventory(session, booking.event_id)
    return seat_ids


def reserve_seats(
    session: Session,
    *,
    event_id: int,
    user_id: int,
    seat_ids: list[int],
    ttl_seconds: int,
    max_held: int = 10,
    commit: bool = True,
) -> tuple[list[Reservation], Any]:
    """Temporarily reserve available seats for one user. Atomic: all or nothing."""
    expire_reservations(session, event_id)
    event = session.get(Event, event_id)
    if event is None:
        raise BookingError(404, "event_not_found", "Event not found.")
    _ensure_on_sale(event)
    session.rollback()  # start a clean transaction for the locking reads

    now = utcnow()
    expires_at = now + timedelta(seconds=ttl_seconds)
    try:
        # serialises one buyer's parallel requests so the cap holds
        session.execute(select(User.id).where(User.id == user_id).with_for_update())
        held = session.scalar(
            select(func.count(Reservation.id)).where(
                Reservation.user_id == user_id, Reservation.event_id == event_id, Reservation.status == "active"
            )
        )
        if held + len(seat_ids) > max_held:
            session.rollback()
            raise BookingError(
                409,
                "hold_limit",
                f"You can hold {max_held} seats per event. You already have {held}. Check out or release those first.",
            )
        statement = (
            select(Seat)
            .where(Seat.event_id == event_id, Seat.id.in_(seat_ids))
            .order_by(Seat.id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        seats = session.execute(statement).scalars().all()
        by_id = {seat.id: seat for seat in seats}
        missing = [seat_id for seat_id in seat_ids if seat_id not in by_id]
        if missing:
            session.rollback()
            raise BookingError(
                404,
                "seats_not_found",
                "Some seats do not belong to this event.",
                {"seat_ids": missing},
            )
        unavailable = [seat_id for seat_id in seat_ids if by_id[seat_id].status != "available"]
        if unavailable:
            session.rollback()
            raise BookingError(
                409,
                "seats_unavailable",
                "One or more seats are no longer available. Choose different seats.",
                {"seat_ids": unavailable},
            )
        created: list[Reservation] = []
        for seat_id in seat_ids:
            seat = by_id[seat_id]
            seat.status = "reserved"
            seat.updated_at = now
            reservation = Reservation(
                event_id=event_id,
                user_id=user_id,
                seat_id=seat_id,
                status="active",
                expires_at=expires_at,
                created_at=now,
                updated_at=now,
            )
            session.add(reservation)
            created.append(reservation)
        _bump_inventory(session, event_id)
        if commit:
            session.commit()
        else:
            session.flush()
        return created, expires_at
    except IntegrityError as exc:
        # Partial unique index caught a concurrent hold on the same seat.
        session.rollback()
        raise BookingError(
            409,
            "seats_unavailable",
            "One or more seats were just taken by another customer. Choose different seats.",
            {"seat_ids": seat_ids},
        ) from exc


def release_reservation(session: Session, *, user_id: int, reservation_id: int) -> Reservation:
    reservation = session.execute(
        select(Reservation).where(Reservation.id == reservation_id, Reservation.user_id == user_id)
        .with_for_update().execution_options(populate_existing=True)
    ).scalar_one_or_none()
    if reservation is None:
        raise BookingError(404, "reservation_not_found", "Reservation not found.")
    now = utcnow()
    if reservation.status == "active":
        seat = session.execute(
            select(Seat).where(Seat.id == reservation.seat_id).with_for_update()
        ).scalar_one_or_none()
        reservation.status = "released"
        reservation.updated_at = now
        if seat is not None and seat.status == "reserved":
            seat.status = "available"
            seat.updated_at = now
        _bump_inventory(session, reservation.event_id)
        session.commit()
    elif reservation.status in ("expired", "released"):
        session.rollback()
        return reservation
    else:
        session.rollback()
        raise BookingError(409, "reservation_converted", "This reservation is already part of a booking.")
    return reservation


def confirm_booking(
    session: Session,
    *,
    user_id: int,
    reservation_ids: list[int],
    gateway: PaymentGateway,
    commit: bool = True,
) -> Booking:
    """Convert active, unexpired reservations into a confirmed booking."""
    expire_reservations(session)
    session.rollback()
    now = utcnow()
    try:
        reservations = (
            session.execute(
                select(Reservation)
                .where(Reservation.id.in_(reservation_ids))
                .order_by(Reservation.id)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
            .scalars()
            .all()
        )
        by_id = {reservation.id: reservation for reservation in reservations}
        if len(by_id) != len(reservation_ids) or any(r.user_id != user_id for r in reservations):
            session.rollback()
            raise BookingError(404, "reservation_not_found", "Reservation not found.")
        if len({r.event_id for r in reservations}) != 1:
            session.rollback()
            raise BookingError(400, "mixed_events", "All reservations in one booking must belong to the same event.")

        inactive = [reservation.id for reservation in reservations if reservation.status != "active"]
        expired = [
            reservation.id
            for reservation in reservations
            if reservation.status == "active" and reservation.expires_at <= now
        ]
        if inactive or expired:
            session.rollback()
            expire_reservations(session)
            raise BookingError(
                409,
                "reservation_expired",
                "Your seat hold expired or was released. Select the seats again.",
                {"reservation_ids": inactive + expired},
            )

        seat_ids = [reservation.seat_id for reservation in reservations]
        seats = (
            session.execute(
                select(Seat).where(Seat.id.in_(seat_ids)).order_by(Seat.id).with_for_update().execution_options(populate_existing=True)
            )
            .scalars()
            .all()
        )
        seats_by_id = {seat.id: seat for seat in seats}
        not_held = [
            seat_id for seat_id in seat_ids if seat_id not in seats_by_id or seats_by_id[seat_id].status != "reserved"
        ]
        if not_held:
            session.rollback()
            raise BookingError(
                409,
                "seats_unavailable",
                "One or more reserved seats are no longer available.",
                {"seat_ids": not_held},
            )

        event = session.get(Event, reservations[0].event_id)
        assert event is not None
        _ensure_on_sale(event)
        subtotal = sum(seats_by_id[seat_id].price_cents for seat_id in seat_ids)
        fees = 0
        total = subtotal + fees
        reference = new_booking_reference()
        charge = gateway.charge(
            ChargeRequest(
                amount_cents=total,
                currency=event.currency,
                reference=reference,
                description=f"{event.title} - {len(seat_ids)} seat(s)",
            )
        )
        if not charge.approved:
            session.rollback()
            raise BookingError(402, "payment_declined", charge.message or "Payment was declined.")

        booking = Booking(
            reference=reference,
            event_id=event.id,
            user_id=user_id,
            status="confirmed",
            subtotal_cents=subtotal,
            fees_cents=fees,
            total_cents=total,
            currency=event.currency,
            payment_provider=charge.provider,
            created_at=now,
        )
        session.add(booking)
        session.flush()
        for reservation in reservations:
            seat = seats_by_id[reservation.seat_id]
            seat.status = "sold"
            seat.updated_at = now
            reservation.status = "converted"
            reservation.booking_id = booking.id
            reservation.updated_at = now
            session.add(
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
        _bump_inventory(session, event.id)
        if commit:
            session.commit()
        else:
            session.flush()
        return booking
    except IntegrityError as exc:
        session.rollback()
        raise BookingError(
            409,
            "booking_conflict",
            "A seat in this booking was taken by another customer. Select seats again.",
        ) from exc
