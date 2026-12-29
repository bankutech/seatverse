"""One reversible clearance correction for the original Aurora demo.

Run offline. The command is read-only unless --apply is supplied. The bowl
and middle floor stay fixed. Never change a position with a booking or hold.
"""

import argparse
from copy import deepcopy
from sqlalchemy import select

from .database import SessionLocal
from .models import Event, Seat, AuditLog, BookingSeat, Reservation
from .geometry import generate_layout, parse_venue_config
from .services.inventory import resolved_config
from .recheck_views import recheck_event

OLD = (11.5, 0.58)
NEW = (11.1, 0.545)


def revise(apply=False, reverse=False):
    before, after = (NEW, OLD) if reverse else (OLD, NEW)
    with SessionLocal.begin() as db:
        event = db.scalars(
            select(Event)
            .where(Event.slug == "aurora-afterglow-world-tour")
            .with_for_update()
        ).one()
        snapshot = deepcopy(event.venue_snapshot)
        blocks = {
            s["code"]: s for level in snapshot["levels"] for s in level["sections"]
        }
        if blocks["F-B"]["seat_pitch"] != 0.58:
            raise ValueError("Not the original demo floor")
        for code, side in [("F-A", -1), ("F-C", 1)]:
            block = blocks[code]
            if (
                block["layout"]["origin"] != [side * before[0], -23.5]
                or block["seat_pitch"] != before[1]
            ):
                raise ValueError("Unexpected layout version or already applied")
            block["layout"]["origin"][0] = side * after[0]
            block["seat_pitch"] = after[1]

        def positions(snapshot):
            config = parse_venue_config(resolved_config(snapshot, event.layout))
            return {
                s["code"]: (s["x"], s["z"])
                for s in generate_layout(config).seats
                if s["section_code"] in ("F-A", "F-C")
            }

        previous, updated = positions(event.venue_snapshot), positions(snapshot)
        rows = db.scalars(
            select(Seat)
            .where(Seat.event_id == event.id, Seat.section_code.in_(["F-A", "F-C"]))
            .order_by(Seat.id)
            .with_for_update()
        ).all()
        if (
            len(rows) != 576
            or {s.code: (s.x, s.z) for s in rows} != previous
            or updated.keys() != previous.keys()
        ):
            raise ValueError("Stored coordinates do not match the expected layout")
        for table in (BookingSeat, Reservation):
            if (
                db.scalar(
                    select(table.id)
                    .where(table.seat_id.in_([s.id for s in rows]))
                    .limit(1)
                )
                is not None
            ):
                raise ValueError(
                    "Protected sales or reservation history. Create a future layout instead."
                )
        print("Checked", len(rows), "demo floor positions", before, "to", after)
        if apply:
            event.venue_snapshot = snapshot
            for row in rows:
                row.x, row.z = updated[row.code]
            event.inventory_version += 1
            db.add(
                AuditLog(
                    action="demo.layout.clearance",
                    entity_type="event",
                    entity_id=str(event.id),
                    details={"from": before, "to": after, "blocks": ["F-A", "F-C"]},
                )
            )
            db.flush()
            recheck_event(db, event.id, True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--reverse", action="store_true")
    args = parser.parse_args()
    revise(args.apply, args.reverse)
