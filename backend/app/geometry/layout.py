"""Procedural seat layout generator.

Conventions (all angles in degrees at the config boundary, radians internally):
- The venue floor datum is y = 0. +X is the audience's right when facing the stage
  from the back of the house, -Z points toward an end stage.
- "arc" / "ring": theta = 0 points from the layout center toward -Z (the stage side).
  Seat position = center + r * (sin(theta), -cos(theta)). Seats face the layout center
  (or away from it for ring.facing == "outward").
- "straight": `angle` is the heading toward the stage (0 faces -Z). Row 1 is centered
  on `origin`; following rows move backwards (away from the stage) and rise.
- Seat numbers grow along increasing theta (arcs/rings) or along the audience's right
  (straight), unless numbering.direction == "rtl".
- rot_y is a Three.js rotation around +Y. A seat model faces +Z at rot_y = 0, so its
  forward vector is (sin(rot_y), 0, cos(rot_y)).
"""

from __future__ import annotations

import copy
import math
from dataclasses import dataclass, field
from typing import Any

from .schema import (
    ArcLayout,
    RingLayout,
    SectionSpec,
    StraightLayout,
    VenueConfig,
    parse_venue_config,
)


def normalize_angle(radians: float) -> float:
    """Wrap an angle to (-pi, pi]."""
    value = (radians + math.pi) % (2.0 * math.pi) - math.pi
    return math.pi if value == -math.pi else value


def row_label(index: int, scheme: str) -> str:
    """0-based row index -> label. 'numbers' -> 1, 2, 3; 'letters' -> A..Z, AA, AB.."""
    if scheme == "letters":
        number = index
        letters = ""
        while True:
            number, remainder = divmod(number, 26)
            letters = chr(65 + remainder) + letters
            if number == 0:
                break
            number -= 1
        return letters
    return str(index + 1)


def seat_code(section_code: str, row_index: int, seat_number: int) -> str:
    return f"{section_code}-R{row_index + 1:02d}-S{seat_number:03d}"


@dataclass
class LayoutResult:
    seats: list[dict[str, Any]] = field(default_factory=list)
    sections: list[dict[str, Any]] = field(default_factory=list)

    def counts(self) -> dict[str, Any]:
        by_section: dict[str, int] = {}
        by_level: dict[str, int] = {}
        accessible = 0
        for seat in self.seats:
            by_section[seat["section_code"]] = by_section.get(seat["section_code"], 0) + 1
            by_level[seat["level_id"]] = by_level.get(seat["level_id"], 0) + 1
            if seat["accessible"]:
                accessible += 1
        return {
            "total_seats": len(self.seats),
            "accessible_seats": accessible,
            "by_section": by_section,
            "by_level": by_level,
        }


def layout_summary(result: LayoutResult) -> dict[str, Any]:
    counts = result.counts()
    return {
        "total_seats": counts["total_seats"],
        "accessible_seats": counts["accessible_seats"],
        "sections": [
            {
                "code": section["code"],
                "name": section["name"],
                "level_id": section["level_id"],
                "tier": section["tier"],
                "rows": section["rows"],
                "seats_per_row": section["seats_per_row"],
                "seat_count": section["seat_count"],
                "accessibility": section["accessibility"],
            }
            for section in result.sections
        ],
        "levels": [
            {
                "id": level_id,
                "section_count": sum(1 for s in result.sections if s["level_id"] == level_id),
                "seat_count": count,
            }
            for level_id, count in counts["by_level"].items()
        ],
    }


def _emit_section(
    spec: SectionSpec,
    level_id: str,
    price_tier: str,
    result: LayoutResult,
) -> dict[str, Any]:
    layout = spec.layout
    n = spec.seats_per_row
    aisles = spec.aisles_after
    aisle_count = len(aisles)
    accessible_lookup = {
        (group.row, ordinal) for group in spec.accessible for ordinal in group.ordinals
    }

    min_xyz = [math.inf, math.inf, math.inf]
    max_xyz = [-math.inf, -math.inf, -math.inf]
    seat_count = 0
    accessible_count = 0

    for row_index in range(spec.rows):
        elevation = round(spec.elevation + row_index * spec.row_rise, 3)
        label = row_label(row_index, spec.row_labels)
        for ordinal_index in range(n):
            ordinal = ordinal_index + 1
            number_offset = ordinal_index if spec.numbering.direction == "ltr" else (n - 1 - ordinal_index)
            number = spec.numbering.start + number_offset * spec.numbering.step
            gaps_before = sum(1 for aisle in aisles if aisle <= ordinal_index)

            if isinstance(layout, (ArcLayout, RingLayout)):
                radius = layout.inner_radius + row_index * spec.row_depth
                cx, cz = layout.center
                span = math.radians(layout.end_angle - layout.start_angle)
                start = math.radians(layout.start_angle)
                gap = spec.aisle_width / max(radius, 0.5)
                usable = max(span - aisle_count * gap, 1e-4)
                pitch = usable / n
                theta = start + gaps_before * gap + pitch * (ordinal_index + 0.5)
                x = cx + radius * math.sin(theta)
                z = cz - radius * math.cos(theta)
                if isinstance(layout, RingLayout) and layout.facing == "outward":
                    rot_y = normalize_angle(math.pi - theta)
                else:
                    rot_y = normalize_angle(-theta)
            elif isinstance(layout, StraightLayout):
                heading = math.radians(layout.angle)
                fx, fz = math.sin(heading), -math.cos(heading)  # toward stage
                rx, rz = math.cos(heading), math.sin(heading)  # audience right
                usable = n * spec.seat_pitch + aisle_count * spec.aisle_width
                along = -usable / 2.0 + gaps_before * spec.aisle_width + spec.seat_pitch * (ordinal_index + 0.5)
                back = row_index * spec.row_depth
                x = layout.origin[0] + rx * along - fx * back
                z = layout.origin[1] + rz * along - fz * back
                rot_y = normalize_angle(math.pi - heading)
            else:  # pragma: no cover - discriminated union makes this unreachable
                raise TypeError(f"unsupported layout kind: {layout.kind}")

            x_r, z_r = round(x, 3), round(z, 3)
            seat = {
                "code": seat_code(spec.code, row_index, number),
                "section_code": spec.code,
                "section_name": spec.name,
                "level_id": level_id,
                "tier": price_tier,
                "row_index": row_index,
                "row_label": label,
                "seat_number": number,
                "x": x_r,
                "y": elevation,
                "z": z_r,
                "rot_y": round(rot_y, 4),
                "elevation": elevation,
                "accessible": (row_index + 1, ordinal) in accessible_lookup,
            }
            result.seats.append(seat)
            seat_count += 1
            if seat["accessible"]:
                accessible_count += 1
            for axis, value in enumerate((x_r, elevation, z_r)):
                if value < min_xyz[axis]:
                    min_xyz[axis] = value
                if value > max_xyz[axis]:
                    max_xyz[axis] = value

    return {
        "code": spec.code,
        "name": spec.name,
        "level_id": level_id,
        "tier": price_tier,
        "kind": layout.kind,
        "layout": layout.model_dump(),
        "rows": spec.rows,
        "seats_per_row": n,
        "elevation": spec.elevation,
        "row_rise": spec.row_rise,
        "row_depth": spec.row_depth,
        "seat_pitch": spec.seat_pitch,
        "aisle_width": spec.aisle_width,
        "aisles_after": aisles,
        "seat_count": seat_count,
        "accessibility": accessible_count,
        "bounds": {"min": [round(v, 3) for v in min_xyz], "max": [round(v, 3) for v in max_xyz]},
    }


def generate_layout(config: VenueConfig | dict[str, Any]) -> LayoutResult:
    """Generate every seat for a venue configuration, deterministically."""
    venue = parse_venue_config(config)
    result = LayoutResult()
    for level in venue.levels:
        for spec in level.sections:
            if spec.disabled:
                continue
            result.sections.append(_emit_section(spec, level.id, spec.effective_price_tier, result))
    return result


def resolve_event_config(venue_config: dict[str, Any], event_layout: dict[str, Any] | None) -> VenueConfig:
    """Merge an event's layout overrides on top of the venue model without mutating it.

    Supported overrides:
      stage / field / screens / focus: replace the venue value (null removes stage or field)
      disabled_sections: [section_code, ...]
      tier_overrides: {section_code: price_tier}
      extra_sections: [{level_id, ...SectionSpec}] appended to the venue
    """
    merged = copy.deepcopy(venue_config)
    overrides = event_layout or {}
    for key in ("stage", "field", "screens", "focus"):
        if key in overrides:
            merged[key] = overrides[key]
    disabled = set(overrides.get("disabled_sections") or [])
    tier_overrides: dict[str, str] = overrides.get("tier_overrides") or {}
    for level in merged.get("levels", []):
        for section in level.get("sections", []):
            if section.get("code") in disabled:
                section["disabled"] = True
            tier = tier_overrides.get(section.get("code"))
            if tier:
                section["price_tier"] = tier
    for extra in overrides.get("extra_sections") or []:
        item = dict(extra)
        level_id = item.pop("level_id", None)
        target = None
        if level_id:
            target = next((lvl for lvl in merged["levels"] if lvl["id"] == level_id), None)
        if target is None:
            target = merged["levels"][-1]
        target["sections"].append(item)
    return parse_venue_config(merged)
