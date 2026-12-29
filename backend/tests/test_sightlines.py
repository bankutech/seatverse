from __future__ import annotations

import math

import pytest

from app.geometry import evaluate_sightline, parse_venue_config, viewing_targets
from app.geometry.sightlines import EYE_HEIGHT_M, obstruction_list, segment_intersects_aabb
from app.seed_presets import VENUES


def hall_config(stage: dict | None = None, obstructions: list | None = None, screens: list | None = None):
    config = {
        "schema_version": "1.0",
        "type": "hall",
        "dimensions": {"width": 30, "depth": 40, "height": 10},
        "levels": [
            {
                "id": "main",
                "name": "Main",
                "sections": [
                    {
                        "code": "A",
                        "name": "Centre",
                        "layout": {"kind": "straight", "origin": [0, 6], "angle": 0},
                        "rows": 2,
                        "seats_per_row": 2,
                    }
                ],
            }
        ],
        "enclosure": {"shape": "rect", "half_width": 15, "half_depth": 15, "wall_height": 10, "roof": True, "roof_height": 10},
    }
    if stage is not None:
        config["stage"] = stage
    if obstructions is not None:
        config["obstructions"] = obstructions
    if screens is not None:
        config["screens"] = screens
    return config


STAGE = {"label": "Stage", "center": [0, 0, 0], "width": 10, "depth": 4, "height": 1.2, "focus_height": 1.0}


def test_segment_aabb_intersection():
    assert segment_intersects_aabb((0, 0, 10), (0, 0, 0), (-1, -1, 4), (1, 1, 6)) is True
    assert segment_intersects_aabb((5, 0, 10), (5, 0, 0), (-1, -1, 4), (1, 1, 6)) is False
    assert segment_intersects_aabb((0, 0, 10), (0, 0, 8), (-1, -1, 4), (1, 1, 6)) is False
    # Segment ends before the box, even though the infinite line crosses it
    assert segment_intersects_aabb((0, 0, 12), (0, 0, 7), (-1, -1, 4), (1, 1, 6)) is False
    # Box behind the origin
    assert segment_intersects_aabb((0, 0, 10), (0, 0, 0), (-1, -1, 12), (1, 1, 14)) is False


def test_viewing_target_priority():
    stage_config = parse_venue_config(hall_config(stage=STAGE))
    assert viewing_targets(stage_config).primary["label"] == "Stage centre"

    screen_config = parse_venue_config(
        hall_config(screens=[{"id": "s1", "label": "Screen 1", "center": [0, 3, 0], "width": 8, "height": 4.5}])
    )
    targets = viewing_targets(screen_config)
    assert targets.primary["label"] == "Screen 1"
    assert len(targets.secondary) == 4
    assert all("Screen 1" in target["label"] for target in targets.secondary)


def test_stadium_looks_across_the_field_even_with_scoreboards():
    stadium = next(v for v in VENUES if v["slug"] == "meridian-stadium")
    config = parse_venue_config(stadium["config"])
    assert config.focus == (0.0, 0.8, 0.0)
    targets = viewing_targets(config)
    assert targets.primary["label"] == "Oval centre"
    seat = {"x": 0, "y": 0.6, "z": -74, "rot_y": 0}
    assert evaluate_sightline(seat, targets, [])["offset_deg"] == 0


def test_clear_sightline_math():
    config = parse_venue_config(hall_config(stage=STAGE))
    targets = viewing_targets(config)
    seat = {"x": 0.0, "y": 0.0, "z": 10.0, "rot_y": math.pi}  # facing -Z toward the stage
    result = evaluate_sightline(seat, targets, obstruction_list(config))
    assert result["source"] == "geometry_simulation"
    assert result["quality"] == "clear"
    assert result["distance_m"] == 10.0
    target_y = 1.2 + 1.0  # stage height + focus height
    expected_elevation = math.degrees(math.atan2(target_y - EYE_HEIGHT_M, 10.0))
    assert result["elevation_deg"] == round(expected_elevation, 1)
    assert result["offset_deg"] == 0.0
    assert result["rating"] == 5
    assert result["blocked_targets"] == 0


def test_offset_angle_is_signed():
    config = parse_venue_config(hall_config(stage=STAGE))
    targets = viewing_targets(config)
    seat = {"x": 8.0, "y": 0.0, "z": 10.0, "rot_y": math.pi}
    result = evaluate_sightline(seat, targets, [])
    # Target is to the left of a seat facing -Z -> negative offset
    assert result["offset_deg"] < -30
    assert result["rating"] <= 4
    mirrored = evaluate_sightline({"x": -8.0, "y": 0.0, "z": 10.0, "rot_y": math.pi}, targets, [])
    assert mirrored["offset_deg"] == pytest.approx(-result["offset_deg"], abs=0.2)


def test_pillar_blocks_primary_target():
    config = parse_venue_config(
        hall_config(
            stage=STAGE,
            obstructions=[
                {"id": "pillar", "label": "Pillar", "kind": "pillar", "min": [-0.4, 0, 4], "max": [0.4, 4, 4.8]}
            ],
        )
    )
    targets = viewing_targets(config)
    boxes = obstruction_list(config)
    blocked = evaluate_sightline({"x": 0.0, "y": 0.0, "z": 10.0, "rot_y": math.pi}, targets, boxes)
    assert blocked["quality"] == "obstructed"
    assert blocked["rating"] == 1


def test_steep_vertical_angle_penalizes_rating():
    config = parse_venue_config(hall_config(stage=STAGE))
    targets = viewing_targets(config)
    # Very close to high target -> steep upward angle (> 33 deg)
    steep = evaluate_sightline({"x": 0.0, "y": -1.5, "z": 2.0, "rot_y": math.pi}, targets, [])
    assert steep["elevation_deg"] > 33.0
    assert steep["rating"] <= 3


def test_foreground_seat_obstruction_boxes():
    from app.geometry.sightlines import seat_obstruction_boxes

    config = parse_venue_config(hall_config(stage=STAGE))
    targets = viewing_targets(config)
    front_seat = {"code": "A-1-1", "x": 0.0, "y": 0.8, "z": 5.0, "rot_y": math.pi}
    boxes = seat_obstruction_boxes([front_seat])
    rear = evaluate_sightline({"x": 0.0, "y": 0.0, "z": 10.0, "rot_y": math.pi}, targets, boxes)
    assert rear["quality"] == "obstructed"
    assert "seat:A-1-1" in rear["blockers"]
    # A seat clear of the pillar still sees the stage
    clear = evaluate_sightline({"x": 5.0, "y": 0.0, "z": 10.0, "rot_y": math.pi}, targets, boxes)
    assert clear["quality"] != "obstructed"


def test_partial_when_only_secondary_target_blocked():
    # Tall thin board blocks stage-left and downstage samples but not the stage centre
    config = parse_venue_config(
        hall_config(
            stage=STAGE,
            obstructions=[{"id": "screen", "label": "Floating screen", "kind": "other", "min": [1.5, 0, 4.4], "max": [3.2, 6, 4.8]}],
        )
    )
    targets = viewing_targets(config)
    result = evaluate_sightline({"x": 0.0, "y": 0.0, "z": 10.0, "rot_y": math.pi}, targets, obstruction_list(config))
    assert result["quality"] == "partial"
    assert result["blocked_targets"] >= 1
    assert result["rating"] <= 4


def test_rating_falls_with_distance():
    config = parse_venue_config(hall_config(stage=STAGE))
    targets = viewing_targets(config)
    near = evaluate_sightline({"x": 0.0, "y": 0.0, "z": 8.0, "rot_y": math.pi}, targets, [])
    far = evaluate_sightline({"x": 0.0, "y": 6.0, "z": 60.0, "rot_y": math.pi}, targets, [])
    assert near["rating"] == 5
    assert far["rating"] < near["rating"]
    assert far["distance_m"] == 60.0


def test_theatre_pillars_obstruct_some_seats():
    theatre = next(v for v in VENUES if v["slug"] == "odeon-theatre")
    config = parse_venue_config(theatre["config"])
    targets = viewing_targets(config)
    boxes = obstruction_list(config)
    from app.geometry import generate_layout

    seats = generate_layout(config).seats
    qualities = {"clear": 0, "partial": 0, "obstructed": 0}
    for seat in seats:
        result = evaluate_sightline(seat, targets, boxes)
        qualities[result["quality"]] += 1
    assert qualities["clear"] > 0
    assert qualities["partial"] + qualities["obstructed"] > 0, "expected the pillars to affect some sightlines"


def test_arena_upper_bowl_is_farther_than_lower_bowl():
    arena = next(v for v in VENUES if v["slug"] == "aurora-arena")
    config = parse_venue_config(arena["config"])
    targets = viewing_targets(config)
    boxes = obstruction_list(config)
    from app.geometry import generate_layout

    seats = generate_layout(config).seats
    lower = next(s for s in seats if s["section_code"] == "105")
    upper = next(s for s in seats if s["section_code"] == "205")
    lower_result = evaluate_sightline(lower, targets, boxes)
    upper_result = evaluate_sightline(upper, targets, boxes)
    assert upper_result["distance_m"] > lower_result["distance_m"]
    assert upper_result["elevation_deg"] < lower_result["elevation_deg"]
