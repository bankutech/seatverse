"""Seed demonstration data.

Usage (from backend/, with the venv active):
    python -m app.seed            # seed if the database is empty
    python -m app.seed --reset    # drop SeatVerse tables, recreate them and seed again
"""

from __future__ import annotations

import argparse
import random
import time
from datetime import timedelta
from typing import Any

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.orm import Session

from .database import Base, SessionLocal, engine
from .geometry import generate_layout, parse_venue_config
from .models import AuditLog, Booking, BookingSeat, Event, PriceCategory, Reservation, Seat, User, Venue, utcnow
from .security import hash_password, new_booking_reference
from .seed_presets import DEMO_USERS, EVENTS, VENUES
from .services.inventory import build_rows, resolved_config


def reset_tables(session: Session) -> None:
    for model in (BookingSeat, Reservation, Booking, Seat, PriceCategory, Event, Venue, AuditLog, User):
        session.execute(delete(model))
    session.commit()


def _create_demo_booking(session: Session, user: User, event: Event) -> str | None:
    seats = (
        session.execute(
            select(Seat)
            .where(
                Seat.event_id == event.id,
                Seat.section_code == "F-B",
                Seat.row_index == 4,
                Seat.status == "available",
            )
            .order_by(Seat.seat_number)
            .limit(2)
        )
        .scalars()
        .all()
    )
    if len(seats) < 2:
        return None
    now = utcnow()
    created = now - timedelta(days=2)
    subtotal = sum(seat.price_cents for seat in seats)
    booking = Booking(
        reference=new_booking_reference(),
        event_id=event.id,
        user_id=user.id,
        status="confirmed",
        subtotal_cents=subtotal,
        fees_cents=0,
        total_cents=subtotal,
        currency=event.currency,
        payment_provider="demo",
        created_at=created,
    )
    session.add(booking)
    session.flush()
    for seat in seats:
        seat.status = "sold"
        session.add(
            Reservation(
                event_id=event.id,
                user_id=user.id,
                seat_id=seat.id,
                status="converted",
                expires_at=created,
                booking_id=booking.id,
                created_at=created,
                updated_at=created,
            )
        )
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
    session.flush()
    return booking.reference


def seed(reset: bool = False) -> dict[str, Any]:
    from .config import get_settings
    if get_settings().is_production or not get_settings().demo_users_enabled:
        raise RuntimeError("Demonstration accounts are disabled in this environment.")
    started = time.perf_counter()
    if not reset:
        Base.metadata.create_all(bind=engine)
        with SessionLocal() as probe:
            if probe.execute(select(func.count(User.id))).scalar_one() > 0:
                return {"skipped": True, "reason": "database already contains users"}

    prepared_venues = {}
    for spec in VENUES:
        config = parse_venue_config(spec["config"])
        prepared_venues[spec["slug"]] = (config, len(generate_layout(config).seats))

    prepared_rows = {}
    for spec in EVENTS:
        config, _ = prepared_venues[spec["venue_slug"]]
        tiers = [
            PriceCategory(key=item["key"], name=item["name"], price_cents=item["price_cents"],
                          color=item["color"], sort_order=item.get("sort_order", index))
            for index, item in enumerate(spec["price_categories"])
        ]
        resolved = resolved_config(config.model_dump(), spec["layout"])
        rows, _ = build_rows(resolved, tiers, holdbacks=spec["layout"].get("holdbacks", []))
        prepared_rows[spec["slug"]] = rows

    if reset:
        Base.metadata.drop_all(bind=engine)
        Base.metadata.create_all(bind=engine)

    with SessionLocal() as session:
        if not reset and session.execute(select(func.count(User.id))).scalar_one() > 0:
            return {"skipped": True, "reason": "database already contains users"} 

        users: dict[str, User] = {}
        for spec in DEMO_USERS:
            user = User(
                email=spec["email"],
                password_hash=hash_password(spec["password"]),
                display_name=spec["display_name"],
                role=spec["role"],
            )
            session.add(user)
            users[spec["role"]] = user
        session.flush()
        organizer = users["organizer"]
        attendee = users["attendee"]

        venues: dict[str, Venue] = {}
        for spec in VENUES:
            config, capacity = prepared_venues[spec["slug"]]
            venue = Venue(
                slug=spec["slug"],
                name=spec["name"],
                city=spec["city"],
                country=spec["country"],
                venue_type=spec["venue_type"],
                description=spec["description"],
                capacity=capacity,
                config=config.model_dump(),
                data_confidence=spec.get("data_confidence", "geometry_simulation"),
                created_by=organizer.id,
            )
            session.add(venue)
            venues[spec["slug"]] = venue
        session.flush()

        base_day = utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
        events: dict[str, Event] = {}
        summary: list[dict[str, Any]] = []
        for spec in EVENTS:
            venue = venues[spec["venue_slug"]]
            starts_at = base_day + timedelta(
                days=spec["starts_in_days"], hours=spec["start_hour"], minutes=spec["start_minute"]
            )
            doors = starts_at - timedelta(minutes=spec["doors_minutes_before"])
            event = Event(
                slug=spec["slug"],
                venue_id=venue.id,
                venue_snapshot=venue.config,
                title=spec["title"],
                category=spec["category"],
                performer=spec["performer"],
                description=spec["description"],
                starts_at=starts_at,
                doors_open_at=doors,
                status="published",
                currency=spec["currency"],
                layout=spec["layout"],
                created_by=organizer.id,
            )
            session.add(event)
            session.flush()
            events[event.slug] = event

            categories: list[PriceCategory] = []
            for index, item in enumerate(spec["price_categories"]):
                category = PriceCategory(
                    event_id=event.id,
                    key=item["key"],
                    name=item["name"],
                    price_cents=item["price_cents"],
                    color=item["color"],
                    sort_order=item.get("sort_order", index),
                )
                session.add(category)
                categories.append(category)
            session.flush()

            rows = prepared_rows.pop(event.slug)
            count = len(rows)
            updated_at = utcnow()
            for row in rows:
                row["event_id"] = event.id
                row["updated_at"] = updated_at
            for offset in range(0, count, 500):
                session.execute(insert(Seat).values(rows[offset:offset + 500]))

            # Demonstration box-office sales: mark a deterministic share as sold.
            rng = random.Random(f"seatverse-sold:{event.slug}")
            available = session.execute(
                select(Seat.id, Seat.accessible).where(Seat.event_id == event.id, Seat.status == "available")
            ).all()
            pool = [row.id for row in available if not row.accessible]
            rng.shuffle(pool)
            sold_ids = pool[: int(len(pool) * spec.get("sold_fraction", 0.12))]
            for start in range(0, len(sold_ids), 500):
                chunk = sold_ids[start : start + 500]
                session.execute(update(Seat).where(Seat.id.in_(chunk)).values(status="sold"))
            session.flush()
            summary.append({"event": event.slug, "seats": count, "sold": len(sold_ids)})

        demo_ref = _create_demo_booking(session, attendee, events[EVENTS[0]["slug"]])
        session.commit()
        elapsed = time.perf_counter() - started
        return {
            "skipped": False,
            "venues": len(venues),
            "events": summary,
            "demo_booking_reference": demo_ref,
            "seconds": round(elapsed, 2),
        }


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed SeatVerse 3D demonstration data.")
    parser.add_argument("--reset", action="store_true", help="Drop and recreate SeatVerse tables before seeding.")
    args = parser.parse_args()
    result = seed(reset=args.reset)
    if result.get("skipped"):
        print("Database already seeded. Use --reset to rebuild the demonstration data.")
        return
    print(f"Seeded {result['venues']} venues in {result['seconds']}s")
    for item in result["events"]:
        print(f"  {item['event']}: {item['seats']} seats ({item['sold']} pre-sold)")
    if result.get("demo_booking_reference"):
        print(f"Demo booking reference: {result['demo_booking_reference']}")


if __name__ == "__main__":
    main()
