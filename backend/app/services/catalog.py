from __future__ import annotations

from collections import defaultdict
from typing import Any

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from ..cinema_models import Screening
from ..models import Event, PriceCategory, Seat, Venue
from ..security import sign_ticket_token
from .inventory import resolved_config
from ..schemas import iso_utc

SEAT_STATUS_KEYS = ("available", "reserved", "sold", "unavailable")


def _venue_counts(db: Session, venue_ids: list[int]) -> dict[int, int]:
    if not venue_ids:
        return {}
    rows = db.execute(
        select(Event.venue_id, func.count(Event.id))
        .where(Event.venue_id.in_(venue_ids), Event.status == "published")
        .group_by(Event.venue_id)
    ).all()
    return {venue_id: count for venue_id, count in rows}


def venue_summary(venue: Venue, event_count: int = 0) -> dict[str, Any]:
    return {
        "id": venue.id,
        "slug": venue.slug,
        "name": venue.name,
        "city": venue.city,
        "country": venue.country,
        "venue_type": venue.venue_type,
        "description": venue.description,
        "capacity": venue.capacity,
        "data_confidence": venue.data_confidence,
        "event_count": event_count,
    }


def venue_summaries(db: Session, venues: list[Venue]) -> list[dict[str, Any]]:
    counts = _venue_counts(db, [venue.id for venue in venues])
    return [venue_summary(venue, counts.get(venue.id, 0)) for venue in venues]


def _venue_detail_from_base(base: dict[str, Any], venue: Venue) -> dict[str, Any]:
    config = venue.config or {}
    levels = []
    sections = []
    for level in config.get("levels", []):
        level_seats = 0
        active_sections = 0
        for section in level.get("sections", []):
            if section.get("disabled"):
                continue
            seat_count = int(section["rows"]) * int(section["seats_per_row"])
            level_seats += seat_count
            active_sections += 1
            sections.append(
                {
                    "code": section["code"],
                    "name": section["name"],
                    "level_id": level["id"],
                    "tier": section.get("price_tier") or section.get("tier", "standard"),
                    "kind": section["layout"]["kind"],
                    "rows": section["rows"],
                    "seats_per_row": section["seats_per_row"],
                    "seat_count": seat_count,
                }
            )
        levels.append(
            {
                "id": level["id"],
                "name": level["name"],
                "elevation": level.get("elevation", 0.0),
                "section_count": active_sections,
                "seat_count": level_seats,
            }
        )
    detail = dict(base)
    detail.update(
        {
            "config": config,
            "model_url": venue.model_url,
            "sections": sections,
            "levels": levels,
            "created_at": venue.created_at,
            "updated_at": venue.updated_at,
        }
    )
    return detail


def venue_detail(db: Session, venue: Venue) -> dict[str, Any]:
    base = venue_summaries(db, [venue])[0]
    return _venue_detail_from_base(base, venue)


def _seat_stats(db: Session, event_ids: list[int]) -> dict[int, dict[str, int]]:
    stats: dict[int, dict[str, int]] = {
        event_id: {"total": 0, "available": 0, "reserved": 0, "sold": 0, "unavailable": 0} for event_id in event_ids
    }
    if not event_ids:
        return stats
    rows = db.execute(
        select(Seat.event_id, Seat.status, func.count(Seat.id))
        .where(Seat.event_id.in_(event_ids))
        .group_by(Seat.event_id, Seat.status)
    ).all()
    for event_id, status, count in rows:
        bucket = stats[event_id]
        bucket["total"] += count
        if status in bucket:
            bucket[status] += count
    return stats


def event_summaries(db: Session, events: list[Event]) -> list[dict[str, Any]]:
    if not events:
        return []
    event_ids = [event.id for event in events]
    stats = _seat_stats(db, event_ids)
    venue_ids = sorted({event.venue_id for event in events})
    venue_rows = db.execute(select(Venue).where(Venue.id.in_(venue_ids))).scalars().all()
    counts = _venue_counts(db, venue_ids)
    venues = {venue.id: venue_summary(venue, counts.get(venue.id, 0)) for venue in venue_rows}
    screening_ids = [event.id for event in events if event.category == "cinema"]
    locations = {
        row.event_id: {"name": row.cinema, "city": row.city, "country": "India"}
        for row in db.execute(select(Screening.event_id, Screening.cinema, Screening.city)
                              .where(Screening.event_id.in_(screening_ids)))
    } if screening_ids else {}
    categories_by_event: dict[int, list[PriceCategory]] = defaultdict(list)
    for category in db.execute(
        select(PriceCategory)
        .where(PriceCategory.event_id.in_(event_ids))
        .order_by(PriceCategory.event_id, PriceCategory.sort_order)
    ).scalars().all():
        categories_by_event[category.event_id].append(category)
    output = []
    for event in events:
        event_categories = categories_by_event.get(event.id, [])
        prices = [category.price_cents for category in event_categories]
        stat = stats.get(event.id, {})
        layout = event.layout if isinstance(event.layout, dict) else {}
        output.append(
            {
                "id": event.id,
                "slug": event.slug,
                "title": event.title,
                "category": event.category,
                "performer": event.performer,
                "starts_at": iso_utc(event.starts_at),
                "doors_open_at": iso_utc(event.doors_open_at) if event.doors_open_at else None,
                "status": event.status,
                "currency": event.currency,
                "venue": {**venues[event.venue_id], **locations.get(event.id, {})},
                "price_from_cents": min(prices) if prices else None,
                "price_to_cents": max(prices) if prices else None,
                "seats_total": stat.get("total", 0),
                "seats_available": stat.get("available", 0),
                "inventory_version": event.inventory_version,
                "categories": [category.key for category in event_categories],
                "now_showing": event.slug != "night-train-to-oslo" and bool(layout.get("now_showing", False)),
                "certificate": str(layout.get("certificate", ""))[:16],
                "runtime_minutes": int(layout["runtime_minutes"]) if isinstance(layout.get("runtime_minutes"), int) else None,
                "languages": [str(x) for x in layout.get("languages", []) if isinstance(x, str)],
                "formats": [str(x) for x in layout.get("formats", []) if isinstance(x, str)],
            }
        )
    return output


def event_stats_detail(db: Session, event: Event) -> dict[str, Any]:
    base: dict[str, Any] = {"total": 0, "available": 0, "reserved": 0, "sold": 0, "unavailable": 0, "accessible": 0}
    by_section: dict[str, dict[str, int]] = defaultdict(lambda: {"total": 0, "available": 0})
    by_category: dict[str, dict[str, int]] = defaultdict(lambda: {"total": 0, "available": 0})
    rows = db.execute(
        select(
            Seat.section_code,
            Seat.section_name,
            Seat.price_category_key,
            Seat.status,
            func.count(Seat.id),
            func.sum(case((Seat.accessible.is_(True), 1), else_=0)),
        )
        .where(Seat.event_id == event.id)
        .group_by(Seat.section_code, Seat.section_name, Seat.price_category_key, Seat.status)
    ).all()
    section_names: dict[str, str] = {}
    accessible_total = 0
    for section_code, section_name, category_key, status, count, accessible_count in rows:
        section_names[section_code] = section_name
        base["total"] += count
        if status in base:
            base[status] += count
        accessible_total += int(accessible_count or 0)
        available = count if status == "available" else 0
        by_section[section_code]["total"] += count
        by_section[section_code]["available"] += available
        by_category[category_key]["total"] += count
        by_category[category_key]["available"] += available
    base["accessible"] = accessible_total
    base["by_section"] = [
        {
            "code": code,
            "name": section_names.get(code, code),
            "total": values["total"],
            "available": values["available"],
        }
        for code, values in sorted(by_section.items())
    ]
    base["by_category"] = dict(by_category)
    return base


def event_detail(db: Session, event: Event) -> dict[str, Any]:
    summary = event_summaries(db, [event])[0]
    layout = dict(event.layout or {})
    # The legacy demo contained an unrelated third-party trailer. Preserve the
    # archived layout but never present that video as an official release.
    if event.slug == "night-train-to-oslo":
        layout.update(simulation=True, now_showing=False)
        if layout.get("trailer_youtube_id") == "uYPbbksJxIg":
            layout.pop("trailer_youtube_id")
    resolved = resolved_config(event.venue_snapshot or event.venue.config, event.layout)
    detail = dict(summary)
    detail.update(
        {
            "description": event.description,
            "layout": layout,
            "venue": _venue_detail_from_base(summary["venue"], event.venue),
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
            "resolved_config": resolved,
            "stats": event_stats_detail(db, event),
            "created_at": iso_utc(event.created_at),
            "updated_at": iso_utc(event.updated_at),
        }
    )
    return detail


def booking_dicts(db: Session, bookings: list[Any]) -> list[dict[str, Any]]:
    if not bookings:
        return []
    event_ids = sorted({booking.event_id for booking in bookings})
    events = db.execute(select(Event).where(Event.id.in_(event_ids))).scalars().all()
    summaries = {item["id"]: item for item in event_summaries(db, list(events))}
    return [
        {
            "id": booking.id,
            "reference": booking.reference,
            "status": booking.status,
            "subtotal_cents": booking.subtotal_cents,
            "fees_cents": booking.fees_cents,
            "total_cents": booking.total_cents,
            "currency": booking.currency,
            "payment_provider": booking.payment_provider,
            "created_at": iso_utc(booking.created_at),
            "event": summaries[booking.event_id],
            "checked_in_at": iso_utc(booking.checked_in_at) if booking.checked_in_at else None,
            "holder_name": booking.user.display_name,
            "holder_email": booking.user.email,
            "ticket_token": sign_ticket_token(booking.reference, booking.event_id),
            "seats": [
                {
                    "seat_id": seat.seat_id,
                    "seat_code": seat.seat_code,
                    "section_code": seat.section_code,
                    "section_name": seat.section_name,
                    "row_label": seat.row_label,
                    "seat_number": seat.seat_number,
                    "price_cents": seat.price_cents,
                }
                for seat in booking.seats
            ],
        }
        for booking in bookings
    ]


def booking_dict(db: Session, booking: Any) -> dict[str, Any]:
    return booking_dicts(db, [booking])[0]
