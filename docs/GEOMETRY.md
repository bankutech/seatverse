# Venue geometry and seat scoring

All dimensions in schema version 1.0 are metres. The API validates organizer-supplied JSON before saving it or generating inventory. The current supported seat layouts are straight rows, arcs, and rings. The schema also describes levels, section sizes, aisle breaks, seat pitch, row depth, rise, accessible positions, stages, fields, screens, enclosure, and axis-aligned obstruction boxes.

## Seat coordinates

`backend/app/geometry/layout.py` is the source of truth. A generated seat has a world position `(x, y, z)`, yaw, row/section identity, tier, and access flag. The client uses these values for instance transforms and for the seated camera. Event configuration can resolve supported overrides on top of venue configuration. The organizer builder currently edits the full JSON rather than exposing a dedicated control for every field.

## Sightline inputs and measurements

The seated eye point is `(seat.x, seat.y + 1.15, seat.z)`. For each primary target the API computes horizontal distance, vertical elevation angle, and signed horizontal off-axis angle using the seat's yaw. Cinema screen targets include the center and four sampled points on the screen. Stage targets include the center and points across the stage; field targets include the center and four sampled points.

Each eye-to-target segment is tested against configured AABBs with a slab intersection test. A blocked primary target is `obstructed`; an unblocked primary target with one or more blocked secondary points is `partial`; otherwise it is `clear`. These results only see explicit obstruction boxes in the model. People, loose equipment, detailed seats in preceding rows, and real venue deviations are not accounted for.

## Transparent rating rules

The current 1–5 rating starts at 5. It loses one point when horizontal distance exceeds 30 m and another when it exceeds 52 m. It loses one point when absolute off-axis angle exceeds 30° and another when it exceeds 60°. Partial obstruction loses one point. A blocked primary target sets the rating to 1. The final value is clamped to the range 1–5.

This is a simple disclosed heuristic, not a calibrated comfort score. Audio proximity, screen coverage percentage, neck tilt, and camera-based photometric measurements are not calculated. The UI calls these results geometry-simulated and does not present them as surveyed values.
