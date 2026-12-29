from __future__ import annotations

import math

import pytest
from pydantic import ValidationError

from app.geometry import generate_layout, parse_venue_config
from app.geometry.layout import row_label
from app.seed_presets import VENUES


def straight_config(**section_overrides):
    section = {
        "code": "A",
        "name": "Centre",
        "tier": "standard",
        "layout": {"kind": "straight", "origin": [0, 4], "angle": 0},
        "rows": 3,
        "seats_per_row": 6,
        "seat_pitch": 0.6,
        "row_depth": 1.0,
        "row_rise": 0.3,
        "elevation": 0.2,
    }
    section.update(section_overrides)
    return {
        "schema_version": "1.0",
        "type": "hall",
        "dimensions": {"width": 20, "depth": 20, "height": 9},
        "levels": [{"id": "main", "name": "Main", "sections": [section]}],
        "enclosure": {"shape": "rect", "half_width": 10, "half_depth": 10, "wall_height": 8, "roof": False, "roof_height": 8},
    }


def test_row_labels():
    assert row_label(0, "numbers") == "1"
    assert row_label(25, "letters") == "Z"
    assert row_label(26, "letters") == "AA"
    assert row_label(27, "letters") == "AB"


def test_straight_layout_positions_and_facing():
    result = generate_layout(straight_config())
    assert len(result.seats) == 18
    first_row = [s for s in result.seats if s["row_index"] == 0]
    assert first_row[0]["x"] == pytest.approx(-1.5)
    assert first_row[-1]["x"] == pytest.approx(1.5)
    assert all(s["z"] == pytest.approx(4.0) for s in first_row)
    assert first_row[0]["rot_y"] == pytest.approx(math.pi, abs=1e-3)  # faces -Z, toward the stage
    # Rows move away from the stage (+Z) and rise
    row_two = [s for s in result.seats if s["row_index"] == 2]
    assert all(s["z"] == pytest.approx(6.0) for s in row_two)
    assert all(s["y"] == pytest.approx(0.8) for s in row_two)
    assert result.seats[0]["code"] == "A-R01-S001"
    assert result.seats[-1]["code"] == "A-R03-S006"


def test_straight_layout_aisles_and_accessibility():
    result = generate_layout(
        straight_config(aisles_after=[3], accessible=[{"row": 1, "ordinals": [1, 6]}])
    )
    row = [s for s in result.seats if s["row_index"] == 0]
    gap = row[3]["x"] - row[2]["x"]
    normal_gap = row[1]["x"] - row[0]["x"]
    assert gap == pytest.approx(normal_gap + 1.3)
    accessible = {s["code"] for s in result.seats if s["accessible"]}
    assert accessible == {"A-R01-S001", "A-R01-S006"}


def test_reverse_numbering_and_letters():
    result = generate_layout(straight_config(numbering={"start": 10, "step": 2, "direction": "rtl"}, row_labels="letters"))
    row = [s for s in result.seats if s["row_index"] == 0]
    assert row[0]["seat_number"] == 20
    assert row[0]["code"] == "A-R01-S020"
    assert row[0]["row_label"] == "A"
    assert result.seats[-1]["row_label"] == "C"


def test_straight_layout_rotated_heading():
    config = straight_config()
    config["levels"][0]["sections"][0]["layout"] = {"kind": "straight", "origin": [0, 4], "angle": 90}
    result = generate_layout(config)
    seat = result.seats[0]
    # Facing +X: forward = (sin(rot_y), cos(rot_y)) = (1, 0)
    assert math.sin(seat["rot_y"]) == pytest.approx(1.0, abs=2e-3)
    assert math.cos(seat["rot_y"]) == pytest.approx(0.0, abs=2e-3)
    # Rows move away from the stage along -X
    back = [s for s in result.seats if s["row_index"] == 1]
    assert all(s["x"] == pytest.approx(-1.0) for s in back)


def arc_config(**overrides):
    section = {
        "code": "101",
        "name": "Arc",
        "tier": "standard",
        "layout": {"kind": "arc", "center": [0, 0], "inner_radius": 10, "start_angle": 170, "end_angle": 190},
        "rows": 2,
        "seats_per_row": 5,
        "row_depth": 1.0,
        "row_rise": 0.35,
        "elevation": 1.0,
    }
    section.update(overrides)
    return {
        "schema_version": "1.0",
        "type": "theatre",
        "dimensions": {"width": 30, "depth": 30, "height": 10},
        "levels": [{"id": "main", "name": "Main", "sections": [section]}],
        "enclosure": {"shape": "rect", "half_width": 15, "half_depth": 15, "wall_height": 10, "roof": True, "roof_height": 10},
    }


def test_arc_layout_is_on_circle_and_faces_center():
    result = generate_layout(arc_config())
    assert len(result.seats) == 10
    for seat in result.seats:
        radius = math.hypot(seat["x"], seat["z"])
        expected = 10.0 + seat["row_index"] * 1.0
        assert radius == pytest.approx(expected, abs=1e-3)
        # Facing vector points back to the arc center
        fx, fz = math.sin(seat["rot_y"]), math.cos(seat["rot_y"])
        to_center_x, to_center_z = -seat["x"] / radius, -seat["z"] / radius
        assert fx == pytest.approx(to_center_x, abs=1e-3)
        assert fz == pytest.approx(to_center_z, abs=1e-3)
    # theta = 180 sits on +Z (in front of a stage placed at -Z)
    middle = [s for s in result.seats if s["row_index"] == 0][2]
    assert middle["z"] == pytest.approx(10.0, abs=1e-2)
    assert middle["x"] == pytest.approx(0.0, abs=1e-2)


def test_arc_aisle_creates_angular_gap():
    result = generate_layout(arc_config(aisles_after=[2]))
    row = [s for s in result.seats if s["row_index"] == 0]
    angles = [math.atan2(s["x"], s["z"]) for s in row]
    gaps = [angles[i + 1] - angles[i] for i in range(len(angles) - 1)]
    assert gaps[2] > gaps[0] * 1.5


def test_ring_layout_covers_full_circle():
    config = {
        "schema_version": "1.0",
        "type": "hall",
        "dimensions": {"width": 30, "depth": 30, "height": 10},
        "levels": [
            {
                "id": "main",
                "name": "Main",
                "sections": [
                    {
                        "code": "R",
                        "name": "Ring",
                        "layout": {"kind": "ring", "center": [0, 0], "inner_radius": 8, "facing": "inward"},
                        "rows": 2,
                        "seats_per_row": 24,
                        "row_depth": 1.0,
                        "row_rise": 0.4,
                    }
                ],
            }
        ],
        "enclosure": {"shape": "oval", "half_width": 15, "half_depth": 15, "wall_height": 10, "roof": True, "roof_height": 10},
    }
    result = generate_layout(config)
    assert len(result.seats) == 48
    row = [s for s in result.seats if s["row_index"] == 0]
    for index, seat in enumerate(row):
        theta = 2 * math.pi * (index + 0.5) / 24
        assert seat["x"] == pytest.approx(8 * math.sin(theta), abs=1e-2)
        assert seat["z"] == pytest.approx(-8 * math.cos(theta), abs=1e-2)
        fx, fz = math.sin(seat["rot_y"]), math.cos(seat["rot_y"])
        assert fx == pytest.approx(-math.sin(theta), abs=1e-3)
        assert fz == pytest.approx(math.cos(theta), abs=1e-3)


def test_section_bounds_and_summary():
    result = generate_layout(straight_config())
    section = result.sections[0]
    assert section["seat_count"] == 18
    assert section["bounds"]["min"] == pytest.approx([-1.5, 0.2, 4.0])
    assert section["bounds"]["max"] == pytest.approx([1.5, 0.8, 6.0])
    counts = result.counts()
    assert counts["total_seats"] == 18
    assert counts["by_level"] == {"main": 18}
    assert counts["accessible_seats"] == 0


def test_disabled_section_produces_no_seats():
    config = straight_config(disabled=True)
    result = generate_layout(config)
    assert result.seats == []
    assert result.sections == []


@pytest.mark.parametrize(
    "mutate",
    [
        lambda c: c["levels"][0]["sections"][0].update({"aisles_after": [6]}),
        lambda c: c["levels"][0]["sections"][0].update({"accessible": [{"row": 9, "ordinals": [1]}]}),
        lambda c: c["levels"][0]["sections"][0]["layout"].update({"start_angle": 20, "end_angle": 10}),
        lambda c: c["levels"][0]["sections"][0]["layout"].update({"start_angle": 0, "end_angle": 400}),
        lambda c: c["levels"][0]["sections"][0].update({"rows": 0}),
        lambda c: c.update({"unexpected": True}),
        lambda c: c["levels"][0]["sections"].append(dict(c["levels"][0]["sections"][0])),
    ],
)
def test_invalid_configs_are_rejected(mutate):
    config = straight_config()
    mutate(config)
    with pytest.raises(ValidationError):
        parse_venue_config(config)


def test_venue_over_seat_limit_is_rejected():
    config = straight_config()
    section = dict(config["levels"][0]["sections"][0])
    section["rows"] = 100
    section["seats_per_row"] = 160
    sections = []
    for index in range(4):
        item = dict(section)
        item["code"] = f"S{index}"
        sections.append(item)
    config["levels"][0]["sections"] = sections
    with pytest.raises(ValidationError, match="limit"):
        parse_venue_config(config)


@pytest.mark.parametrize("venue", VENUES, ids=[v["slug"] for v in VENUES])
def test_preset_venues_generate_deterministically(venue):
    first = generate_layout(venue["config"])
    second = generate_layout(venue["config"])
    assert len(first.seats) > 0
    assert first.seats == second.seats
    codes = [seat["code"] for seat in first.seats]
    assert len(codes) == len(set(codes)), "seat codes must be unique inside a venue"
    for seat in first.seats[:200]:
        assert math.isfinite(seat["x"]) and math.isfinite(seat["z"]) and math.isfinite(seat["rot_y"])
        assert seat["y"] >= 0


def test_preset_capacities_match_documented_counts():
    expected = {
        "aurora-arena": 8340,
        "meridian-stadium": 24160,
        "lumen-cinema": 284,
        "odeon-theatre": 1002,
        "helios-auditorium": 372,
    }
    actual = {venue["slug"]: len(generate_layout(venue["config"]).seats) for venue in VENUES}
    assert actual == expected
