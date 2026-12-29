from __future__ import annotations

import gzip
import hashlib
import json
import re
import threading
from collections import OrderedDict
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from ..database import get_db
from ..deps import client_ip, get_optional_user, require_organizer
from ..metrics import metrics
from ..models import Booking, Event, PriceCategory, Reservation, Seat, User, Venue, utcnow
from ..rate_limit import rate_limit
from ..realtime import manager, seat_update_message
from ..schemas import EventCreate, EventDetailOut, EventSummaryOut, EventUpdate
from ..services.audit import record_audit
from ..services.booking import cancel_booking
from ..services.catalog import event_detail, event_summaries
from ..services.inventory import InventoryError, create_inventory, resolved_config

router = APIRouter(prefix="/events", tags=["events"])


@dataclass(frozen=True)
class _StaticEventInventory:
    seat_ids: tuple[int, ...]
    seat_prefixes: tuple[bytes, ...]
    seat_suffixes: tuple[bytes, ...]
    header_before_version: bytes
    header_after_version: bytes


@dataclass(frozen=True)
class _CachedInventory:
    raw: bytes
    gzip_body: bytes | None = None


_GZIP_MIN_BYTES = 1024
_GZIP_COMPRESS_LEVEL = 5

_STATUS_JSON: dict[str, bytes] = {
    "available": b',"available"',
    "reserved": b',"reserved"',
    "sold": b',"sold"',
    "unavailable": b',"unavailable"',
}

# Serialised inventory bodies keyed by (event_id, inventory_version), plus static geometry/config
# fragments keyed by (event_id, layout_signature) so holds/releases only re-query (id, status).
# Both raw and pre-compressed gzip bytes are stored so GZipMiddleware never re-compresses hot payloads.
_INVENTORY_CACHE: "OrderedDict[tuple[int, int], _CachedInventory]" = OrderedDict()
_STATIC_CACHE: "OrderedDict[tuple[int, str], _StaticEventInventory]" = OrderedDict()
_INVENTORY_CACHE_LOCK = threading.Lock()
_INVENTORY_CACHE_MAX = 8
_STATIC_CACHE_MAX = 8


def accepts_gzip(header: str) -> bool:
    """Return True iff an Accept-Encoding header permits gzip (respecting q=0 per RFC 9110)."""
    if not header:
        return False
    for part in header.split(","):
        token_and_params = part.strip().lower().split(";")
        encoding = token_and_params[0].strip()
        if encoding != "gzip":
            continue
        q = 1.0
        for param in token_and_params[1:]:
            param = param.strip()
            if param.startswith("q="):
                try:
                    q = float(param[2:].strip())
                except ValueError:
                    q = 0.0
                break
        return q > 0.0
    return False


def _accepts_gzip(request: Request) -> bool:
    return accepts_gzip(request.headers.get("accept-encoding", ""))


def _cache_get(key: tuple[int, int]) -> _CachedInventory | None:
    with _INVENTORY_CACHE_LOCK:
        entry = _INVENTORY_CACHE.get(key)
        if entry is not None:
            _INVENTORY_CACHE.move_to_end(key)
        return entry


def _cache_put(key: tuple[int, int], raw: bytes, gzip_body: bytes | None = None) -> _CachedInventory:
    entry = _CachedInventory(raw=raw, gzip_body=gzip_body)
    with _INVENTORY_CACHE_LOCK:
        _INVENTORY_CACHE[key] = entry
        _INVENTORY_CACHE.move_to_end(key)
        while len(_INVENTORY_CACHE) > _INVENTORY_CACHE_MAX:
            _INVENTORY_CACHE.popitem(last=False)
    return entry


def _inventory_response(entry: _CachedInventory, key: tuple[int, int], request: Request, headers: dict[str, str]) -> Response:
    if len(entry.raw) >= _GZIP_MIN_BYTES and _accepts_gzip(request):
        gz = entry.gzip_body
        if gz is None:
            gz = gzip.compress(entry.raw, compresslevel=_GZIP_COMPRESS_LEVEL)
            _cache_put(key, entry.raw, gz)
        resp_headers = {**headers, "Content-Encoding": "gzip", "Vary": "Accept-Encoding"}
        return Response(content=gz, media_type="application/json", headers=resp_headers)
    if len(entry.raw) >= _GZIP_MIN_BYTES:
        headers = {**headers, "Vary": "Accept-Encoding"}
    return Response(content=entry.raw, media_type="application/json", headers=headers)


def _static_cache_get(key: tuple[int, str]) -> _StaticEventInventory | None:
    with _INVENTORY_CACHE_LOCK:
        entry = _STATIC_CACHE.get(key)
        if entry is not None:
            _STATIC_CACHE.move_to_end(key)
        return entry


def _static_cache_put(key: tuple[int, str], entry: _StaticEventInventory) -> None:
    with _INVENTORY_CACHE_LOCK:
        _STATIC_CACHE[key] = entry
        _STATIC_CACHE.move_to_end(key)
        while len(_STATIC_CACHE) > _STATIC_CACHE_MAX:
            _STATIC_CACHE.popitem(last=False)


def _invalidate_event_cache(event_id: int) -> None:
    with _INVENTORY_CACHE_LOCK:
        for key in [k for k in _INVENTORY_CACHE if k[0] == event_id]:
            _INVENTORY_CACHE.pop(key, None)
        for key in [k for k in _STATIC_CACHE if k[0] == event_id]:
            _STATIC_CACHE.pop(key, None)


def clear_inventory_cache() -> None:
    """Drop every cached inventory body and static layout entry. Used by tests and after a database reset."""
    with _INVENTORY_CACHE_LOCK:
        _INVENTORY_CACHE.clear()
        _STATIC_CACHE.clear()

SEAT_COLUMNS = [
    "id",
    "code",
    "section",
    "sectionName",
    "level",
    "tier",
    "row",
    "rowLabel",
    "number",
    "x",
    "y",
    "z",
    "rotY",
    "elevation",
    "priceKey",
    "priceCents",
    "status",
    "accessible",
    "sightline",
]


class EventStatusIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["draft", "published", "cancelled"]


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    slug = re.sub(r"-{2,}", "-", slug)
    return slug[:80] or "event"


def _not_found() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail={"code": "event_not_found", "message": "Event not found."},
    )


def _can_manage(user: User | None, event: Event) -> bool:
    return user is not None and (user.role == "admin" or (user.role == "organizer" and event.created_by == user.id))


def _owned_event(db: Session, user: User, event_id: int) -> Event:
    event = db.get(Event, event_id)
    if event is None:
        raise _not_found()
    if not _can_manage(user, event):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "forbidden", "message": "You can only manage events that you created."},
        )
    return event


def _inventory_error(exc: Exception) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail={"code": "inventory_invalid", "message": str(exc)},
    )


def _sales_started(db: Session, event_id: int) -> str | None:
    active = db.execute(
        select(func.count(Reservation.id)).where(Reservation.event_id == event_id, Reservation.status == "active")
    ).scalar_one()
    if active:
        return "Seats are currently on hold for this event. Wait for the holds to end and try again."
    sold = db.execute(
        select(func.count(Booking.id)).where(Booking.event_id == event_id)
    ).scalar_one()
    if sold:
        return "This event already has confirmed bookings. Create a new event to change its layout or prices."
    return None


def _apply_sections(payload: dict[str, Any]) -> list[dict[str, Any]] | None:
    categories = payload.get("price_categories")
    if categories is None:
        return None
    keys = [item["key"] if isinstance(item, dict) else item.key for item in categories]
    if len(keys) != len(set(keys)):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": "invalid_price_categories", "message": "Price category keys must be unique."},
        )
    if payload.get("doors_open_at") and payload.get("starts_at") and payload["doors_open_at"] > payload["starts_at"]:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": "invalid_dates", "message": "Doors must open before the event starts."},
        )
    return categories


def _set_price_categories(db: Session, event: Event, items: list[Any]) -> list[PriceCategory]:
    for existing in list(event.price_categories):
        db.delete(existing)
    db.flush()
    db.expire(event, ["price_categories"])
    created: list[PriceCategory] = []
    for index, item in enumerate(items):
        data = item.model_dump() if hasattr(item, "model_dump") else dict(item)
        data.setdefault("sort_order", index)
        category = PriceCategory(event_id=event.id, **data)
        db.add(category)
        created.append(category)
    db.flush()
    return created


@router.get("", response_model=list[EventSummaryOut])
def list_events(
    category: str | None = Query(default=None, max_length=32),
    q: str | None = Query(default=None, max_length=80),
    venue: str | None = Query(default=None, max_length=80),
    include_past: bool = Query(default=False),
    limit: int = Query(default=60, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    statement = select(Event).where(Event.status == "published").order_by(Event.starts_at).limit(limit)
    if not include_past:
        statement = statement.where(Event.starts_at >= utcnow())
    if category:
        statement = statement.where(Event.category == category)
    if q and q.strip():
        term = q.strip()
        statement = statement.where(
            or_(Event.title.icontains(term, autoescape=True), Event.performer.icontains(term, autoescape=True))
        )
    if venue:
        statement = statement.join(Venue, Venue.id == Event.venue_id).where(Venue.slug == venue)
    events = list(db.execute(statement).scalars().all())
    return event_summaries(db, events)


@router.get("/{slug}", response_model=EventDetailOut)
def get_event(
    slug: str,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    event = db.execute(select(Event).where(Event.slug == slug)).scalar_one_or_none()
    if event is None or (event.status != "published" and not _can_manage(user, event)):
        raise _not_found()
    return event_detail(db, event)


def _layout_signature(event: Event) -> str:
    payload = {
        "currency": event.currency,
        "layout": event.layout or {},
        "venue_config": event.venue_snapshot or event.venue.config or {},
        "price_categories": [
            [c.key, c.name, c.price_cents, c.color, c.sort_order]
            for c in event.price_categories
        ],
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _assemble_inventory_body(
    static: _StaticEventInventory,
    inventory_version: int,
    statuses: Iterable[str],
) -> bytes:
    parts: list[bytes] = [
        static.header_before_version,
        str(inventory_version).encode("ascii"),
        static.header_after_version,
    ]
    status_map = _STATUS_JSON
    for idx, (prefix, suffix, seat_status) in enumerate(zip(static.seat_prefixes, static.seat_suffixes, statuses)):
        if idx:
            parts.append(b",")
        parts.append(prefix)
        status_bytes = status_map.get(seat_status)
        if status_bytes is None:
            status_bytes = b"," + json.dumps(seat_status).encode("utf-8")
        parts.append(status_bytes)
        parts.append(suffix)
    parts.append(b"]}")
    return b"".join(parts)


def _build_static_and_body(event: Event, db: Session) -> tuple[_StaticEventInventory, bytes]:
    config = resolved_config(event.venue_snapshot or event.venue.config, event.layout)
    result = db.execute(
        select(
            Seat.id,
            Seat.code,
            Seat.section_code,
            Seat.section_name,
            Seat.level_id,
            Seat.tier,
            Seat.row_index,
            Seat.row_label,
            Seat.seat_number,
            Seat.x,
            Seat.y,
            Seat.z,
            Seat.rot_y,
            Seat.elevation,
            Seat.price_category_key,
            Seat.price_cents,
            Seat.status,
            Seat.accessible,
            Seat.sightline,
        )
        .where(Seat.event_id == event.id)
        .order_by(Seat.section_code, Seat.row_index, Seat.seat_number)
    ).all()

    meta_json = json.dumps(
        {
            "currency": event.currency,
            "columns": SEAT_COLUMNS,
            "config": config,
            "price_categories": [
                {
                    "key": category.key,
                    "name": category.name,
                    "price_cents": category.price_cents,
                    "color": category.color,
                    "sort_order": category.sort_order,
                }
                for category in event.price_categories
            ],
        },
        separators=(",", ":"),
    )
    header_before_version = f'{{"event_id":{event.id},"inventory_version":'.encode("utf-8")
    header_after_version = ("," + meta_json[1:-1] + ',"seats":[').encode("utf-8")

    seat_ids: list[int] = []
    seat_prefixes: list[bytes] = []
    seat_suffixes: list[bytes] = []
    statuses: list[str] = []
    for row in result:
        seat_ids.append(int(row[0]))
        seat_prefixes.append(json.dumps(list(row[:16]), separators=(",", ":")).encode("utf-8")[:-1])
        seat_suffixes.append(b"," + json.dumps([row[17], row[18]], separators=(",", ":")).encode("utf-8")[1:])
        statuses.append(str(row[16]))

    static = _StaticEventInventory(
        seat_ids=tuple(seat_ids),
        seat_prefixes=tuple(seat_prefixes),
        seat_suffixes=tuple(seat_suffixes),
        header_before_version=header_before_version,
        header_after_version=header_after_version,
    )
    body = _assemble_inventory_body(static, event.inventory_version, statuses)
    return static, body


@router.get("/{event_id}/seats")
def get_event_seats(
    event_id: int,
    request: Request,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> Response:
    """Full seat inventory in a compact column-oriented format. Supports ETag revalidation and pre-compressed gzip."""
    meta = db.execute(
        select(Event.id, Event.status, Event.created_by, Event.inventory_version).where(Event.id == event_id)
    ).one_or_none()
    if meta is None:
        raise _not_found()
    ev_id, ev_status, ev_created_by, ev_version = meta
    if ev_status != "published" and not (
        user is not None and (user.role == "admin" or (user.role == "organizer" and ev_created_by == user.id))
    ):
        raise _not_found()
    etag = f'"inv-{ev_id}-{ev_version}"'
    headers = {"ETag": etag, "Cache-Control": "no-cache"}
    if request.headers.get("if-none-match") == etag:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    cache_key = (ev_id, ev_version)
    cached = _cache_get(cache_key)
    if cached is not None:
        metrics.record_cache(hit=True)
        return _inventory_response(cached, cache_key, request, headers)

    metrics.record_cache(hit=False)
    event = db.execute(
        select(Event)
        .where(Event.id == ev_id)
        .options(selectinload(Event.venue), selectinload(Event.price_categories))
    ).scalar_one_or_none()
    if event is None:
        raise _not_found()
    sig = _layout_signature(event)
    static = _static_cache_get((event.id, sig))
    body: bytes | None = None
    if static is not None:
        status_rows = db.execute(
            select(Seat.id, Seat.status)
            .where(Seat.event_id == event_id)
            .order_by(Seat.section_code, Seat.row_index, Seat.seat_number)
        ).all()
        if tuple(int(row[0]) for row in status_rows) == static.seat_ids:
            body = _assemble_inventory_body(static, event.inventory_version, (str(row[1]) for row in status_rows))
        else:
            static = None

    if static is None or body is None:
        static, body = _build_static_and_body(event, db)
        _static_cache_put((event.id, sig), static)

    gz_body = (
        gzip.compress(body, compresslevel=_GZIP_COMPRESS_LEVEL)
        if len(body) >= _GZIP_MIN_BYTES and _accepts_gzip(request)
        else None
    )
    entry = _cache_put(cache_key, body, gz_body)
    return _inventory_response(entry, cache_key, request, headers)


@router.post(
    "",
    response_model=EventDetailOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("write", "booking_rate_limit_per_minute"))],
)
def create_event(
    payload: EventCreate,
    request: Request,
    user: User = Depends(require_organizer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    venue = db.get(Venue, payload.venue_id)
    if venue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "venue_not_found", "message": "Venue not found."},
        )
    base_slug = payload.slug or slugify(payload.title)
    if payload.slug:
        if db.execute(select(Event.id).where(Event.slug == payload.slug)).first():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "slug_taken", "message": "An event with this slug already exists."},
            )
        slug = payload.slug
    else:
        slug = base_slug
        suffix = 2
        while db.execute(select(Event.id).where(Event.slug == slug)).first():
            slug = f"{base_slug[:76]}-{suffix}"
            suffix += 1
    event = Event(
        slug=slug,
        venue_id=venue.id,
        title=payload.title,
        category=payload.category,
        performer=payload.performer,
        description=payload.description,
        starts_at=payload.starts_at,
        doors_open_at=payload.doors_open_at,
        status=payload.status,
        currency=payload.currency,
        layout=payload.layout or {},
        created_by=user.id,
    )
    db.add(event)
    try:
        db.flush()
        categories = _set_price_categories(db, event, list(payload.price_categories))
        holdbacks = payload.layout.get("holdbacks") if isinstance(payload.layout, dict) else None
        if holdbacks is None:
            holdbacks = []
        if not isinstance(holdbacks, list) or not all(isinstance(code, str) for code in holdbacks):
            raise InventoryError("layout.holdbacks must be a list of seat codes.")
        count, _sections, _resolved = create_inventory(
            db,
            event_id=event.id,
            venue_config=venue.config,
            event_layout=event.layout,
            price_categories=categories,
            holdbacks=holdbacks,
        )
    except InventoryError as exc:
        db.rollback()
        raise _inventory_error(exc) from exc
    except ValidationError as exc:
        db.rollback()
        raise _inventory_error(ValueError("; ".join(str(e.get("msg")) for e in exc.errors()[:4]))) from exc
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "slug_taken", "message": "An event with this slug already exists."},
        ) from None
    record_audit(
        db,
        action="event.created",
        entity_type="event",
        entity_id=event.id,
        actor_user_id=user.id,
        details={"slug": event.slug, "venue_id": venue.id, "seats": count},
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(event)
    return event_detail(db, event)


@router.put("/{event_id}", response_model=EventDetailOut)
def update_event(
    event_id: int,
    payload: EventUpdate,
    request: Request,
    user: User = Depends(require_organizer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    event = _owned_event(db, user, event_id)
    updates = payload.model_dump(exclude_unset=True)
    if "price_categories" in updates and updates["price_categories"] is None:
        updates.pop("price_categories")
    _apply_sections(updates)

    layout_changed = "layout" in updates and (updates["layout"] or {}) != (event.layout or {})
    categories_changed = "price_categories" in updates
    if layout_changed or categories_changed:
        reason = _sales_started(db, event.id)
        if reason:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "inventory_locked", "message": reason},
            )

    for field in ("title", "category", "performer", "description", "starts_at", "doors_open_at", "currency"):
        if field in updates:
            setattr(event, field, updates[field])
    if layout_changed:
        event.layout = updates["layout"] or {}
    if payload.doors_open_at is not None and event.doors_open_at and event.doors_open_at > event.starts_at:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": "invalid_dates", "message": "Doors must open before the event starts."},
        )

    if layout_changed or categories_changed:
        if categories_changed:
            _set_price_categories(db, event, list(payload.price_categories or []))
            db.refresh(event)
        holdbacks = event.layout.get("holdbacks") if isinstance(event.layout, dict) else []
        if not isinstance(holdbacks, list):
            holdbacks = []
        db.execute(delete(Seat).where(Seat.event_id == event.id))
        db.flush()
        db.expire(event, ["price_categories"])
        try:
            create_inventory(
                db,
                event_id=event.id,
                venue_config=event.venue.config,
                event_layout=event.layout,
                price_categories=list(event.price_categories),
                holdbacks=[code for code in holdbacks if isinstance(code, str)],
            )
        except InventoryError as exc:
            db.rollback()
            raise _inventory_error(exc) from exc
        except ValidationError as exc:
            db.rollback()
            raise _inventory_error(ValueError("; ".join(str(e.get("msg")) for e in exc.errors()[:4]))) from exc
        event.inventory_version += 1

    record_audit(
        db,
        action="event.updated",
        entity_type="event",
        entity_id=event.id,
        actor_user_id=user.id,
        details={"fields": sorted(payload.model_fields_set)},
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(event)
    if layout_changed or categories_changed:
        _invalidate_event_cache(event.id)
        manager.notify(event.id, {"type": "inventory_reset", "inventory_version": event.inventory_version})
    return event_detail(db, event)


@router.patch("/{event_id}/status", response_model=EventDetailOut)
def set_event_status(
    event_id: int,
    payload: EventStatusIn,
    request: Request,
    user: User = Depends(require_organizer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    event = _owned_event(db, user, event_id)
    previous = event.status
    if previous == "cancelled" and payload.status != "cancelled":
        raise HTTPException(409, {"code": "event_cancelled", "message": "A cancelled event can't go back on sale. Create a new one."})
    event.status = payload.status
    freed: list[int] = []
    if payload.status == "cancelled":
        for booking in db.scalars(select(Booking).where(Booking.event_id == event.id, Booking.status == "confirmed")):
            freed += cancel_booking(db, booking)
        active_holds = db.scalars(
            select(Reservation).where(Reservation.event_id == event.id, Reservation.status == "active").order_by(Reservation.id).with_for_update()
        ).all()
        if active_holds:
            held_seat_ids = sorted({hold.seat_id for hold in active_holds})
            seats_by_id = {
                s.id: s
                for s in db.scalars(select(Seat).where(Seat.id.in_(held_seat_ids)).order_by(Seat.id).with_for_update())
            }
            for hold in active_holds:
                hold.status = "released"
                seat = seats_by_id.get(hold.seat_id)
                if seat is not None:
                    seat.status = "available"
                    freed.append(seat.id)
        event.inventory_version = Event.inventory_version + 1
    record_audit(
        db,
        action="event.status_changed",
        entity_type="event",
        entity_id=event.id,
        actor_user_id=user.id,
        details={"from": previous, "to": payload.status},
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(event)
    if freed:
        _invalidate_event_cache(event.id)
        manager.notify(event.id, seat_update_message([(i, "available") for i in freed]))
    manager.notify(event.id, {"type": "event_status", "status": event.status})
    return event_detail(db, event)


@router.post("/{event_id}/inventory/regenerate", response_model=EventDetailOut)
def regenerate_inventory(
    event_id: int,
    request: Request,
    user: User = Depends(require_organizer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Rebuild seat inventory from the current venue configuration (only before any sales)."""
    event = _owned_event(db, user, event_id)
    reason = _sales_started(db, event.id)
    if reason:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "inventory_locked", "message": reason},
        )
    holdbacks = event.layout.get("holdbacks") if isinstance(event.layout, dict) else []
    if not isinstance(holdbacks, list):
        holdbacks = []
    db.execute(delete(Seat).where(Seat.event_id == event.id))
    db.flush()
    db.expire(event, ["price_categories"])
    try:
        count, _sections, _resolved = create_inventory(
            db,
            event_id=event.id,
            venue_config=event.venue.config,
            event_layout=event.layout,
            price_categories=list(event.price_categories),
            holdbacks=[code for code in holdbacks if isinstance(code, str)],
        )
    except InventoryError as exc:
        db.rollback()
        raise _inventory_error(exc) from exc
    except ValidationError as exc:
        db.rollback()
        raise _inventory_error(ValueError("; ".join(str(e.get("msg")) for e in exc.errors()[:4]))) from exc
    event.inventory_version += 1
    record_audit(
        db,
        action="event.inventory_regenerated",
        entity_type="event",
        entity_id=event.id,
        actor_user_id=user.id,
        details={"seats": count, "inventory_version": event.inventory_version},
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(event)
    _invalidate_event_cache(event.id)
    manager.notify(event.id, {"type": "inventory_reset", "inventory_version": event.inventory_version})
    return event_detail(db, event)
