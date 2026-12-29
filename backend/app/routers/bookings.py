from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from ..config import get_settings
from ..database import get_db
from ..deps import client_ip, get_current_user, require_organizer
from ..models import Booking, Event, Reservation, User, Venue, utcnow
from ..payments import get_gateway
from ..rate_limit import rate_limit
from ..realtime import manager, seat_update_message
from ..schemas import (
    BookingCreate,
    BookingOut,
    EventSummaryOut,
    ReservationBatchOut,
    ReservationCreate,
    ReservationOut,
    VenueSummaryOut,
)
from ..services.audit import record_audit
from ..services.booking import BookingError, confirm_booking, expire_reservations, release_reservation, reserve_seats
from ..services.catalog import booking_dict, booking_dicts, event_summaries, venue_summaries
from ..services.idempotency import hash_request, lookup_idempotency, normalize_key, store_idempotency
from .desk import manages

router = APIRouter(tags=["booking"])


@router.post(
    "/events/{event_id}/reservations",
    response_model=ReservationBatchOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("booking", "booking_rate_limit_per_minute"))],
)
def create_reservations(
    event_id: int,
    payload: ReservationCreate,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    settings = get_settings()
    if settings.is_production or settings.payment_provider != "demo":
        raise HTTPException(503, "Direct checkout is unavailable. Use a confirmed partner link or the practice room.")
    if len(payload.seat_ids) > settings.max_seats_per_booking:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "too_many_seats",
                "message": f"You can hold at most {settings.max_seats_per_booking} seats at once.",
            },
        )
    idem_key = normalize_key(idempotency_key)
    req_hash = hash_request({"event_id": event_id, "seat_ids": payload.seat_ids}) if idem_key else ""
    if idem_key:
        existing = lookup_idempotency(
            db, user_id=user.id, scope=f"reservations:{event_id}", key=idem_key, request_hash=req_hash
        )
        if existing is not None:
            return existing.response_body

    try:
        reservations, expires_at = reserve_seats(
            db,
            event_id=event_id,
            user_id=user.id,
            seat_ids=payload.seat_ids,
            ttl_seconds=settings.reservation_ttl_seconds,
            max_held=settings.max_seats_per_booking,
            commit=False,
        )
    except BookingError as exc:
        if idem_key and exc.status_code == status.HTTP_409_CONFLICT:
            existing = lookup_idempotency(
                db, user_id=user.id, scope=f"reservations:{event_id}", key=idem_key, request_hash=req_hash
            )
            if existing is not None:
                return existing.response_body
        raise
    record_audit(
        db,
        action="reservation.created",
        entity_type="reservation",
        entity_id=event_id,
        actor_user_id=user.id,
        details={"reservation_ids": [r.id for r in reservations], "seat_ids": payload.seat_ids},
        ip_address=client_ip(request),
    )
    result = {
        "event_id": event_id,
        "expires_at": expires_at.isoformat() + "Z",
        "reservations": [ReservationOut.model_validate(r).model_dump(mode="json") for r in reservations],
    }
    if idem_key:
        store_idempotency(
            db,
            user_id=user.id,
            scope=f"reservations:{event_id}",
            key=idem_key,
            request_hash=req_hash,
            status_code=status.HTTP_201_CREATED,
            response_body=result,
        )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if idem_key:
            existing = lookup_idempotency(
                db, user_id=user.id, scope=f"reservations:{event_id}", key=idem_key, request_hash=req_hash
            )
            if existing is not None:
                return existing.response_body
        raise
    manager.notify(
        event_id,
        seat_update_message([(seat_id, "reserved") for seat_id in payload.seat_ids]),
    )
    return result


@router.delete("/reservations/{reservation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_reservation(
    reservation_id: int,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    reservation = release_reservation(db, user_id=user.id, reservation_id=reservation_id)
    record_audit(
        db,
        action="reservation.released",
        entity_type="reservation",
        entity_id=reservation.id,
        actor_user_id=user.id,
        details={"seat_id": reservation.seat_id, "event_id": reservation.event_id},
        ip_address=client_ip(request),
    )
    db.commit()
    if reservation.status == "released":
        manager.notify(reservation.event_id, seat_update_message([(reservation.seat_id, "available")]))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me/reservations", response_model=list[ReservationOut])
def my_reservations(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[Reservation]:
    expire_reservations(db)
    now = utcnow()
    statement = (
        select(Reservation)
        .where(Reservation.user_id == user.id, Reservation.status == "active", Reservation.expires_at > now)
        .order_by(Reservation.expires_at)
    )
    return list(db.execute(statement).scalars().all())


@router.post(
    "/bookings",
    response_model=BookingOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("booking", "booking_rate_limit_per_minute"))],
)
def create_booking(
    payload: BookingCreate,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    settings = get_settings()
    if settings.is_production or settings.payment_provider != "demo":
        raise HTTPException(503, "Direct checkout is unavailable. Use a confirmed partner link or the practice room.")
    if len(payload.reservation_ids) > settings.max_seats_per_booking:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={
                "code": "too_many_seats",
                "message": f"You can book at most {settings.max_seats_per_booking} seats at once.",
            },
        )
    idem_key = normalize_key(idempotency_key)
    req_hash = hash_request({"reservation_ids": sorted(payload.reservation_ids)}) if idem_key else ""
    if idem_key:
        existing = lookup_idempotency(
            db, user_id=user.id, scope="bookings:create", key=idem_key, request_hash=req_hash
        )
        if existing is not None:
            return existing.response_body

    try:
        booking = confirm_booking(
            db,
            user_id=user.id,
            reservation_ids=payload.reservation_ids,
            gateway=get_gateway(),
            commit=False,
        )
    except BookingError as exc:
        if idem_key and exc.status_code == status.HTTP_409_CONFLICT:
            existing = lookup_idempotency(
                db, user_id=user.id, scope="bookings:create", key=idem_key, request_hash=req_hash
            )
            if existing is not None:
                return existing.response_body
        raise
    record_audit(
        db,
        action="booking.confirmed",
        entity_type="booking",
        entity_id=booking.id,
        actor_user_id=user.id,
        details={
            "reference": booking.reference,
            "event_id": booking.event_id,
            "total_cents": booking.total_cents,
            "seats": [seat.seat_code for seat in booking.seats],
        },
        ip_address=client_ip(request),
    )
    result = booking_dict(db, booking)
    if idem_key:
        store_idempotency(
            db,
            user_id=user.id,
            scope="bookings:create",
            key=idem_key,
            request_hash=req_hash,
            status_code=status.HTTP_201_CREATED,
            response_body=result,
        )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if idem_key:
            existing = lookup_idempotency(
                db, user_id=user.id, scope="bookings:create", key=idem_key, request_hash=req_hash
            )
            if existing is not None:
                return existing.response_body
        raise
    manager.notify(
        booking.event_id,
        seat_update_message([(seat.seat_id, "sold") for seat in booking.seats]),
    )
    return result


@router.get("/me/bookings", response_model=list[BookingOut])
def my_bookings(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    bookings = (
        db.execute(
            select(Booking)
            .where(Booking.user_id == user.id)
            .options(selectinload(Booking.user), selectinload(Booking.seats))
            .order_by(Booking.created_at.desc())
        )
        .scalars()
        .all()
    )
    return booking_dicts(db, list(bookings))


@router.get("/bookings/{reference}", response_model=BookingOut)
def get_booking(
    reference: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    booking = db.execute(
        select(Booking)
        .where(Booking.reference == reference.upper())
        .options(selectinload(Booking.user), selectinload(Booking.seats), selectinload(Booking.event))
    ).scalar_one_or_none()
    if booking is None or (booking.user_id != user.id and not manages(user, booking.event)):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "booking_not_found", "message": "Booking not found."},
        )
    return booking_dict(db, booking)


@router.get("/me/events", response_model=list[EventSummaryOut])
def my_events(user: User = Depends(require_organizer), db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    statement = select(Event).order_by(Event.starts_at.desc())
    if user.role != "admin":
        statement = statement.where(Event.created_by == user.id)
    events = list(db.execute(statement).scalars().all())
    return event_summaries(db, events)


@router.get("/me/venues", response_model=list[VenueSummaryOut])
def my_venues(user: User = Depends(require_organizer), db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    statement = select(Venue).order_by(Venue.name)
    if user.role != "admin":
        statement = statement.where(Venue.created_by == user.id)
    venues = list(db.execute(statement).scalars().all())
    return venue_summaries(db, venues)


__all__ = ["BookingError", "router"]
