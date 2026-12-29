"""Geometric sightline estimation.

Every value produced here is derived from the venue configuration (stage, field,
screens and obstruction boxes). It is a geometry simulation, not a measurement and
not a photographically validated view. Results are labelled with
source = "geometry_simulation".
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Iterable

from .schema import VenueConfig

EYE_HEIGHT_M = 1.15  # seated eye height above the seat's floor elevation
SIGHTLINE_SOURCE = "geometry_simulation"


@dataclass
class SightTargets:
    primary: dict[str, Any]
    secondary: list[dict[str, Any]] = field(default_factory=list)

    @property
    def all(self) -> list[dict[str, Any]]:
        return [self.primary, *self.secondary]


def _point(label: str, x: float, y: float, z: float) -> dict[str, Any]:
    return {"label": label, "point": [round(float(x), 3), round(float(y), 3), round(float(z), 3)]}


def viewing_targets(config: VenueConfig) -> SightTargets:
    """Pick the primary viewing target and secondary sample points for the event."""
    stage = config.stage
    if stage is not None:
        cx, cy, cz = stage.center
        top = cy + stage.height
        primary = _point("Stage centre", cx, top + stage.focus_height, cz)
        secondary = [
            _point("Stage left", cx - stage.width * 0.3, top + stage.focus_height, cz),
            _point("Stage right", cx + stage.width * 0.3, top + stage.focus_height, cz),
            _point("Downstage centre", cx, top + stage.focus_height, cz + stage.depth * 0.35),
        ]
        if config.screens:
            screen = config.screens[0]
            secondary.append(_point(screen.label, *screen.center))
        return SightTargets(primary=primary, secondary=secondary)

    if config.screens and not (config.field and config.screens[0].kind == "scoreboard"):
        main = config.screens[0]
        sx, sy, sz = main.center
        primary = _point(main.label, sx, sy, sz)
        secondary = [
            _point(f"{main.label} top left", sx - main.width * 0.35, sy + main.height * 0.35, sz),
            _point(f"{main.label} top right", sx + main.width * 0.35, sy + main.height * 0.35, sz),
            _point(f"{main.label} bottom left", sx - main.width * 0.35, sy - main.height * 0.35, sz),
            _point(f"{main.label} bottom right", sx + main.width * 0.35, sy - main.height * 0.35, sz),
        ]
        return SightTargets(primary=primary, secondary=secondary)

    field_spec = config.field
    if field_spec is not None:
        fx, fz = field_spec.center
        primary = _point(f"{field_spec.label} centre", fx, 0.6, fz)
        if field_spec.shape == "oval":
            rx, rz = field_spec.radius_x * 0.45, field_spec.radius_z * 0.45
        elif field_spec.shape == "circle":
            rx = rz = field_spec.radius * 0.45
        else:
            rx, rz = field_spec.half_width * 0.45, field_spec.half_depth * 0.45
        secondary = [
            _point(f"{field_spec.label} near left", fx - rx, 0.6, fz + rz),
            _point(f"{field_spec.label} near right", fx + rx, 0.6, fz + rz),
            _point(f"{field_spec.label} far left", fx - rx, 0.6, fz - rz),
            _point(f"{field_spec.label} far right", fx + rx, 0.6, fz - rz),
        ]
        return SightTargets(primary=primary, secondary=secondary)

    fx, fy, fz = config.focus or (0.0, 1.0, 0.0)
    return SightTargets(primary=_point("Focus", fx, fy, fz), secondary=[])


def segment_intersects_aabb(
    origin: tuple[float, float, float],
    target: tuple[float, float, float],
    box_min: tuple[float, float, float],
    box_max: tuple[float, float, float],
) -> bool:
    """Slab test: does the closed segment origin->target pass through the AABB?"""
    tmin, tmax = 0.0, 1.0
    for axis in range(3):
        direction = target[axis] - origin[axis]
        if abs(direction) < 1e-12:
            if origin[axis] < box_min[axis] or origin[axis] > box_max[axis]:
                return False
            continue
        t1 = (box_min[axis] - origin[axis]) / direction
        t2 = (box_max[axis] - origin[axis]) / direction
        if t1 > t2:
            t1, t2 = t2, t1
        if t1 > tmin:
            tmin = t1
        if t2 < tmax:
            tmax = t2
        if tmin > tmax:
            return False
    return True


class SightlineIndex:
    """Index seat bounds in two-metre cells, including a half-step margin.

    Sampling the segment at most one metre apart then visits a cell for
    every potential hit. The final test uses the original, unpadded bounds.
    """
    def __init__(self, seats, obstacles):
        self.obstacles = obstacles
        self.cells = {}
        for box in seat_obstruction_boxes(seats, half_width=0.34):
            _, lo, hi = box
            for x in range(math.floor((lo[0] - .5)/2), math.floor((hi[0] + .5)/2)+1):
                for z in range(math.floor((lo[2] - .5)/2), math.floor((hi[2] + .5)/2)+1):
                    self.cells.setdefault((x, z), []).append(box)

    def hits(self, eye, point):
        dx, _, dz = (b-a for a, b in zip(eye, point))
        steps = max(1, math.ceil(max(abs(dx), abs(dz))))
        seen = set()
        hits = _blocking_ids(eye, point, self.obstacles)
        previous = None
        for i in range(steps+1):
            t = i / steps
            cell = (math.floor((eye[0]+dx*t)/2), math.floor((eye[2]+dz*t)/2))
            if cell == previous:
                continue
            previous = cell
            for code, lo, hi in self.cells.get(cell, ()):
                if code in seen:
                    continue
                seen.add(code)
                if hi[1] < min(eye[1], point[1]) or lo[1] > max(eye[1], point[1]):
                    continue
                if segment_intersects_aabb(eye, point, lo, hi):
                    hits.append(code)
        return hits


def _blocking_ids(
    eye: tuple[float, float, float],
    point: tuple[float, float, float],
    boxes: Iterable[tuple[str, tuple[float, float, float], tuple[float, float, float]]] | SightlineIndex,
) -> list[str]:
    if isinstance(boxes, SightlineIndex):
        return boxes.hits(eye, point)
    return [box_id for box_id, box_min, box_max in boxes if segment_intersects_aabb(eye, point, box_min, box_max)]


def evaluate_sightline(
    seat: dict[str, Any],
    targets: SightTargets,
    obstruction_boxes: Iterable[tuple[str, tuple[float, float, float], tuple[float, float, float]]] | SightlineIndex,
    eye_height: float = EYE_HEIGHT_M,
) -> dict[str, Any]:
    """Estimate what a seated person sees. `seat` needs x, y, z, rot_y."""
    boxes = obstruction_boxes if isinstance(obstruction_boxes, SightlineIndex) else list(obstruction_boxes)
    eye = (
        float(seat["x"]),
        float(seat["y"]) + eye_height,
        float(seat["z"]),
    )
    primary_point = tuple(targets.primary["point"])
    dx = primary_point[0] - eye[0]
    dz = primary_point[2] - eye[2]
    horizontal = math.hypot(dx, dz)
    distance = max(horizontal, 1e-6)
    elevation_deg = math.degrees(math.atan2(primary_point[1] - eye[1], distance))
    rot_y = float(seat["rot_y"])
    facing_x, facing_z = math.sin(rot_y), math.cos(rot_y)  # forward
    right_x, right_z = -math.cos(rot_y), math.sin(rot_y)  # forward x up
    dir_x, dir_z = dx / distance, dz / distance
    lateral = dir_x * right_x + dir_z * right_z
    ahead = dir_x * facing_x + dir_z * facing_z
    # Positive offset = the target sits to the seated viewer's right.
    offset_deg = math.degrees(math.atan2(lateral, ahead))

    own = "seat:" + str(seat.get("code", ""))
    primary_blockers = [hit for hit in _blocking_ids(eye, primary_point, boxes) if hit != own]
    blocked = 1 if primary_blockers else 0
    blocker_labels: set[str] = set(primary_blockers)
    total = 1
    for target in targets.secondary:
        total += 1
        hits = [hit for hit in _blocking_ids(eye, tuple(target["point"]), boxes) if hit != own]
        if hits:
            blocked += 1
            blocker_labels.update(hits)

    if primary_blockers:
        quality = "obstructed"
    elif blocked > 0:
        quality = "partial"
    else:
        quality = "clear"

    rating = 5
    is_large_field = targets.primary["label"].lower() in {"field", "oval", "pitch", "field centre", "oval centre", "pitch centre"} or targets.primary["label"].lower().startswith("centre ")
    far_cutoff = 85.0 if is_large_field else 30.0
    very_far_cutoff = 115.0 if is_large_field else 52.0
    if distance > far_cutoff:
        rating -= 1
    if distance > very_far_cutoff:
        rating -= 1
    if abs(offset_deg) > 30.0:
        rating -= 1
    if abs(offset_deg) > 60.0:
        rating -= 1
    if distance < 12.0 and abs(offset_deg) > 35.0:
        rating -= 1
    if abs(elevation_deg) > 25.0:
        rating -= 1
    if abs(elevation_deg) > 33.0:
        rating -= 1
    if quality == "partial":
        rating -= 1
    if quality == "obstructed":
        rating = 1
    rating = max(1, min(5, rating))

    return {
        "source": SIGHTLINE_SOURCE,
        "distance_m": round(horizontal, 2),
        "elevation_deg": round(elevation_deg, 1),
        "offset_deg": round(offset_deg, 1),
        "quality": quality,
        "rating": rating,
        "blocked_targets": blocked,
        "total_targets": total,
        "blockers": sorted(blocker_labels),
        "primary_target": targets.primary["label"],
        "eye_height_m": eye_height,
    }


def obstruction_list(config: VenueConfig) -> list[tuple[str, tuple[float, float, float], tuple[float, float, float]]]:
    return [(item.id, item.min, item.max) for item in config.obstructions]


def seat_obstruction_boxes(
    seats: Iterable[dict[str, Any]],
    half_width: float = 0.24,
    back_height: float = 1.12,
) -> list[tuple[str, tuple[float, float, float], tuple[float, float, float]]]:
    """Build lightweight AABB boxes for seated viewers/backs to detect foreground sightline blocks."""
    boxes: list[tuple[str, tuple[float, float, float], tuple[float, float, float]]] = []
    for s in seats:
        x, y, z = float(s["x"]), float(s["y"]), float(s["z"])
        code = str(s.get("code", "seat"))
        boxes.append((
            f"seat:{code}",
            (x - half_width, y + 0.35, z - half_width),
            (x + half_width, y + back_height, z + half_width),
        ))
    return boxes
