from __future__ import annotations

from typing import Any, Iterable

from pydantic import ValidationError
from sqlalchemy import insert
from sqlalchemy.orm import Session

from ..geometry import evaluate_sightline, generate_layout, parse_venue_config, resolve_event_config, viewing_targets
from ..geometry.sightlines import obstruction_list, SightlineIndex
from ..models import Event, PriceCategory, Seat, utcnow


class InventoryError(ValueError):
    """Raised when an event layout cannot be turned into seat inventory."""


def build_rows(
    config: Any,
    price_categories: Iterable[PriceCategory],
    *,
    holdbacks: Iterable[str] = (),
    with_sightlines: bool = True,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Compute Seat column dictionaries for a resolved configuration."""
    venue = parse_venue_config(config)
    layout = generate_layout(venue)
    if not layout.seats:
        raise InventoryError("The venue configuration produces no seats.")

    tiers = {category.key: category for category in price_categories}
    missing: dict[str, list[str]] = {}
    for seat in layout.seats:
        if seat["tier"] not in tiers:
            missing.setdefault(seat["tier"], [])
            if seat["section_code"] not in missing[seat["tier"]]:
                missing[seat["tier"]].append(seat["section_code"])
    if missing:
        parts = [f"'{tier}' (sections {', '.join(sorted(codes))})" for tier, codes in sorted(missing.items())]
        raise InventoryError(
            "These price tiers are used by sections but not defined by the event: " + "; ".join(parts) + "."
        )

    targets = viewing_targets(venue) if with_sightlines else None
    boxes = SightlineIndex(layout.seats, obstruction_list(venue)) if targets else []
    held = set(holdbacks)
    now = utcnow()
    rows: list[dict[str, Any]] = []
    for seat in layout.seats:
        category = tiers[seat["tier"]]
        sightline = evaluate_sightline(seat, targets, boxes) if targets is not None else None
        rows.append(
            {
                "event_id": None,  # filled by the caller
                "code": seat["code"],
                "section_code": seat["section_code"],
                "section_name": seat["section_name"],
                "level_id": seat["level_id"],
                "tier": seat["tier"],
                "row_index": seat["row_index"],
                "row_label": seat["row_label"],
                "seat_number": seat["seat_number"],
                "x": seat["x"],
                "y": seat["y"],
                "z": seat["z"],
                "rot_y": seat["rot_y"],
                "elevation": seat["elevation"],
                "price_category_key": category.key,
                "price_cents": category.price_cents,
                "status": "unavailable" if seat["code"] in held else "available",
                "accessible": seat["accessible"],
                "sightline": sightline,
                "updated_at": now,
            }
        )
    return rows, layout.sections


def resolved_config(venue_config: dict[str, Any], event_layout: dict[str, Any] | None) -> dict[str, Any]:
    """Merge event overrides over the venue config and validate the result."""
    try:
        return resolve_event_config(venue_config, event_layout).model_dump()
    except ValidationError as exc:
        raise InventoryError("Event layout override is invalid: " + _format_validation(exc)) from exc


def _format_validation(exc: ValidationError) -> str:
    messages = []
    for error in exc.errors()[:6]:
        location = ".".join(str(part) for part in error.get("loc", ()))
        messages.append(f"{location}: {error.get('msg')}" if location else str(error.get("msg")))
    return "; ".join(messages)


def create_inventory(
    session: Session,
    *,
    event_id: int,
    venue_config: dict[str, Any],
    event_layout: dict[str, Any] | None,
    price_categories: Iterable[PriceCategory],
    holdbacks: Iterable[str] = (),
) -> tuple[int, list[dict[str, Any]], dict[str, Any]]:
    """Generate and insert the seat inventory for an event. Returns (count, sections, config)."""
    resolved = resolved_config(venue_config, event_layout)
    rows, sections = build_rows(resolved, price_categories, holdbacks=holdbacks)
    for row in rows:
        row["event_id"] = event_id
    event = session.get(Event, event_id)
    if event:
        event.venue_snapshot = venue_config
    session.execute(insert(Seat), rows)
    return len(rows), sections, resolved
