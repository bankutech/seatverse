"""Recompute derived metadata from persisted positions, never reseed."""

import argparse
from sqlalchemy import select, update

from .database import SessionLocal
from .models import Event, Seat
from .geometry import parse_venue_config, viewing_targets, evaluate_sightline
from .geometry.sightlines import SightlineIndex, obstruction_list
from .services.inventory import resolved_config


def recheck(ids, apply=False):
    with SessionLocal.begin() as db:
        for event_id in sorted(set(ids)):
            recheck_event(db, event_id, apply)


def recheck_event(db, event_id, apply):
    event = db.scalars(
        select(Event).where(Event.id == event_id).with_for_update()
    ).one()
    config = parse_venue_config(
        resolved_config(event.venue_snapshot or event.venue.config, event.layout)
    )
    targets = viewing_targets(config)
    seats = (
        db.execute(
            select(
                Seat.id, Seat.code, Seat.x, Seat.y, Seat.z, Seat.rot_y, Seat.sightline
            )
            .where(Seat.event_id == event_id)
            .order_by(Seat.id)
        )
        .mappings()
        .all()
    )
    index = SightlineIndex(seats, obstruction_list(config))
    changes = []
    for seat in seats:
        view = evaluate_sightline(seat, targets, index)
        if view != seat["sightline"]:
            changes.append({"id": seat["id"], "sightline": view})
    print(event_id, len(seats), len(changes), targets.primary["label"], flush=True)
    if apply and changes:
        db.execute(update(Seat), changes)
        event.inventory_version += 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("events", nargs="+", type=int)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    recheck(args.events, args.apply)
