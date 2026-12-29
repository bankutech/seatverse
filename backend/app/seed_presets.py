"""Demonstration venues and events for SeatVerse 3D.

Every venue here is described only through the universal venue schema
(schema_version 1.0). None of the geometry is hardcoded in application code.
All venues are procedurally generated models, not surveyed or photographic data.
"""

from __future__ import annotations

from typing import Any


def _bowl(
    *,
    code_start: int,
    count: int,
    theta_start: float,
    theta_end: float,
    tiers: list[str],
    center: tuple[float, float],
    inner_radius: float,
    rows: int,
    seats_per_row: int,
    row_depth: float,
    row_rise: float,
    elevation: float,
    aisles_after: list[int],
    accessibility: list[dict[str, Any]] | None = None,
    name_prefix: str = "Section",
) -> list[dict[str, Any]]:
    assert len(tiers) == count
    step = (theta_end - theta_start) / count
    sections = []
    for index in range(count):
        start = theta_start + index * step
        code = str(code_start + index)
        sections.append(
            {
                "code": code,
                "name": f"{name_prefix} {code}",
                "tier": tiers[index],
                "layout": {
                    "kind": "arc",
                    "center": [center[0], center[1]],
                    "inner_radius": inner_radius,
                    "start_angle": round(start, 3),
                    "end_angle": round(start + step, 3),
                },
                "rows": rows,
                "seats_per_row": seats_per_row,
                "aisles_after": aisles_after,
                "aisle_width": 1.3,
                "row_depth": row_depth,
                "row_rise": row_rise,
                "elevation": elevation,
                "accessible": accessibility or [],
            }
        )
    return sections


# --------------------------------------------------------------------------- Aurora Arena
def aurora_arena_config() -> dict[str, Any]:
    floor = [
        {
            "code": "F-A",
            "name": "Floor A",
            "tier": "plus",
            "layout": {"kind": "straight", "origin": [-11.1, -23.5], "angle": 0},
            "rows": 18,
            "seats_per_row": 16,
            "numbering": {"start": 1, "step": 1, "direction": "ltr"},
            "aisles_after": [8],
            "seat_pitch": 0.545,
            "row_depth": 0.95,
            "row_rise": 0.0,
            "elevation": 0.2,
            "accessible": [{"row": 18, "ordinals": [1, 2]}],
        },
        {
            "code": "F-B",
            "name": "Floor B",
            "tier": "premium",
            "layout": {"kind": "straight", "origin": [0, -24.2], "angle": 0},
            "rows": 20,
            "seats_per_row": 18,
            "aisles_after": [9],
            "seat_pitch": 0.58,
            "row_depth": 0.95,
            "row_rise": 0.0,
            "elevation": 0.2,
            "accessible": [{"row": 20, "ordinals": [9, 10]}],
        },
        {
            "code": "F-C",
            "name": "Floor C",
            "tier": "plus",
            "layout": {"kind": "straight", "origin": [11.1, -23.5], "angle": 0},
            "rows": 18,
            "seats_per_row": 16,
            "aisles_after": [8],
            "seat_pitch": 0.545,
            "row_depth": 0.95,
            "row_rise": 0.0,
            "elevation": 0.2,
            "accessible": [{"row": 18, "ordinals": [15, 16]}],
        },
        {
            "code": "F-REAR",
            "name": "Rear Floor",
            "tier": "standard",
            "layout": {"kind": "straight", "origin": [0, -0.5], "angle": 0},
            "rows": 14,
            "seats_per_row": 26,
            "aisles_after": [9, 17],
            "seat_pitch": 0.64,
            "row_depth": 0.95,
            "row_rise": 0.08,
            "elevation": 0.2,
            "accessible": [{"row": 1, "ordinals": [1, 2, 25, 26]}],
        },
    ]
    lower = _bowl(
        code_start=101,
        count=10,
        theta_start=52.0,
        theta_end=308.0,
        tiers=["premium", "plus", "plus", "standard", "standard", "standard", "standard", "plus", "plus", "premium"],
        center=(0.0, -5.0),
        inner_radius=21.0,
        rows=18,
        seats_per_row=16,
        row_depth=0.95,
        row_rise=0.34,
        elevation=0.9,
        aisles_after=[8],
        name_prefix="Section",
    )
    lower[0]["accessible"] = [{"row": 1, "ordinals": [1, 16]}]
    lower[9]["accessible"] = [{"row": 1, "ordinals": [1, 16]}]
    upper = _bowl(
        code_start=201,
        count=10,
        theta_start=62.0,
        theta_end=298.0,
        tiers=["value", "value", "standard", "standard", "standard", "standard", "standard", "standard", "value", "value"],
        center=(0.0, -5.0),
        inner_radius=41.5,
        rows=16,
        seats_per_row=26,
        row_depth=0.95,
        row_rise=0.36,
        elevation=11.5,
        aisles_after=[9, 17],
        name_prefix="Upper",
    )
    upper[0]["accessible"] = [{"row": 1, "ordinals": [1, 26]}]
    upper[9]["accessible"] = [{"row": 1, "ordinals": [1, 26]}]
    return {
        "schema_version": "1.0",
        "type": "arena",
        "units": "meters",
        "dimensions": {"width": 120, "depth": 120, "height": 34},
        "stage": {
            "label": "Main stage",
            "shape": "rect",
            "center": [0, 0, -33],
            "width": 36,
            "depth": 14,
            "height": 1.4,
            "focus_height": 1.0,
            "led_backdrop": True,
        },
        "screens": [
            {
                "id": "main-led",
                "label": "Main LED wall",
                "kind": "led",
                "center": [0, 10.5, -39.7],
                "width": 28,
                "height": 11.5,
                "normal": [0, 0, 1],
            },
            {
                "id": "side-left",
                "label": "Left side screen",
                "kind": "led",
                "center": [-25.5, 12.5, -22.5],
                "width": 12,
                "height": 8.5,
                "normal": [0.6, 0, 0.8],
            },
            {
                "id": "side-right",
                "label": "Right side screen",
                "kind": "led",
                "center": [25.5, 12.5, -22.5],
                "width": 12,
                "height": 8.5,
                "normal": [-0.6, 0, 0.8],
            },
        ],
        "levels": [
            {"id": "floor", "name": "Floor", "elevation": 0.0, "sections": floor},
            {"id": "lower", "name": "Lower bowl", "elevation": 0.9, "sections": lower},
            {"id": "upper", "name": "Upper bowl", "elevation": 11.5, "sections": upper},
        ],
        "obstructions": [
            {
                "id": "pa-left",
                "label": "Left PA tower",
                "kind": "pillar",
                "min": [-20.4, 0, -25.8],
                "max": [-19.0, 13.5, -24.4],
            },
            {
                "id": "pa-right",
                "label": "Right PA tower",
                "kind": "pillar",
                "min": [19.0, 0, -25.8],
                "max": [20.4, 13.5, -24.4],
            },
            {
                "id": "roof-truss",
                "label": "Roof truss array",
                "kind": "roof_truss",
                "min": [-30, 26.5, -20],
                "max": [30, 29, 12],
            },
        ],
        "enclosure": {
            "shape": "oval",
            "half_width": 60,
            "half_depth": 58,
            "wall_height": 26,
            "roof": True,
            "roof_height": 30,
            "shell_color": "#162026",
        },
        "notes": "Procedural demonstration model. Not surveyed. Sightlines are geometry simulations.",
    }


# --------------------------------------------------------------------------- Meridian Stadium
def meridian_stadium_config() -> dict[str, Any]:
    lower = _bowl(
        code_start=101,
        count=14,
        theta_start=0.0,
        theta_end=360.0,
        tiers=["standard", "standard", "standard", "standard", "premium", "premium", "premium", "premium", "standard", "standard", "standard", "standard", "standard", "standard"],
        center=(0.0, 0.0),
        inner_radius=74.0,
        rows=20,
        seats_per_row=52,
        row_depth=0.9,
        row_rise=0.32,
        elevation=0.6,
        aisles_after=[9, 18, 27, 36, 45],
        name_prefix="Lower",
    )
    lower[0]["accessible"] = [{"row": 1, "ordinals": [1, 2, 51, 52]}]
    lower[7]["accessible"] = [{"row": 1, "ordinals": [1, 2, 51, 52]}]
    upper = _bowl(
        code_start=201,
        count=12,
        theta_start=0.0,
        theta_end=360.0,
        tiers=["value"] * 12,
        center=(0.0, 0.0),
        inner_radius=100.0,
        rows=10,
        seats_per_row=80,
        row_depth=0.9,
        row_rise=0.38,
        elevation=12.0,
        aisles_after=[10, 20, 30, 40, 50, 60, 70],
        name_prefix="Upper",
    )
    upper[0]["accessible"] = [{"row": 1, "ordinals": [1, 2, 79, 80]}]
    upper[6]["accessible"] = [{"row": 1, "ordinals": [1, 2, 79, 80]}]
    return {
        "schema_version": "1.0",
        "type": "stadium",
        "units": "meters",
        "dimensions": {"width": 230, "depth": 230, "height": 36},
        "field": {
            "label": "Oval",
            "shape": "oval",
            "center": [0, 0],
            "radius_x": 62,
            "radius_z": 68,
            "surface": "turf",
        },
        "screens": [
            {
                "id": "north-board",
                "label": "North scoreboard",
                "kind": "scoreboard",
                "center": [0, 17, -103],
                "width": 22,
                "height": 11,
                "normal": [0, -0.25, 1],
            },
            {
                "id": "south-board",
                "label": "South scoreboard",
                "kind": "scoreboard",
                "center": [0, 17, 103],
                "width": 22,
                "height": 11,
                "normal": [0, -0.25, -1],
            },
        ],
        "levels": [
            {"id": "lower", "name": "Lower bowl", "elevation": 0.6, "sections": lower},
            {"id": "upper", "name": "Upper bowl", "elevation": 12.0, "sections": upper},
        ],
        "obstructions": [],
        "enclosure": {
            "shape": "oval",
            "half_width": 114,
            "half_depth": 114,
            "wall_height": 27,
            "roof": False,
            "roof_height": 34,
            "shell_color": "#18222a",
        },
        "notes": "Procedural demonstration stadium. Field and bowl are generated from config.",
    }


# --------------------------------------------------------------------------- Lumen Cinema
def lumen_cinema_config() -> dict[str, Any]:
    def block(code: str, name: str, tier: str, origin: list[float], rows: int, seats: int, accessible: list[dict[str, Any]]) -> dict[str, Any]:
        return {
            "code": code,
            "name": name,
            "tier": tier,
            "layout": {"kind": "straight", "origin": origin, "angle": 0},
            "rows": rows,
            "seats_per_row": seats,
            "aisles_after": [],
            "seat_pitch": 0.78,
            "row_depth": 1.15,
            "row_rise": 0.38,
            "elevation": 0.35,
            "accessible": accessible,
        }

    return {
        "schema_version": "1.0",
        "type": "cinema",
        "units": "meters",
        "dimensions": {"width": 24, "depth": 30, "height": 14},
        "screens": [
            {
                "id": "screen-1",
                "label": "Screen 1",
                "kind": "projection",
                "center": [0, 5.8, -14.2],
                "width": 16.0,
                "height": 7.4,
                "normal": [0, 0, 1],
            }
        ],
        "levels": [
            {
                "id": "stalls",
                "name": "Auditorium",
                "elevation": 0.35,
                "sections": [
                    block("L", "Left block", "standard", [-7.75, -4.8], 12, 6, [{"row": 1, "ordinals": [1]}]),
                    block("C", "Centre block", "premium", [0, -5.2], 14, 10, [{"row": 1, "ordinals": [1, 2, 9, 10]}]),
                    block("R", "Right block", "standard", [7.75, -4.8], 12, 6, [{"row": 1, "ordinals": [6]}]),
                ],
            }
        ],
        "obstructions": [],
        "enclosure": {
            "shape": "rect",
            "half_width": 12.0,
            "half_depth": 15.0,
            "wall_height": 13.8,
            "roof": True,
            "roof_height": 14.4,
            "shell_color": "#1b1f27",
        },
        "notes": "Grand multiplex cinema hall sized for Standard, 1.90:1 IMAX, Dolby Cinema, and 270-degree ScreenX.",
    }


# --------------------------------------------------------------------------- Odeon Theatre
def odeon_theatre_config() -> dict[str, Any]:
    stalls = _bowl(
        code_start=101,
        count=3,
        theta_start=138.0,
        theta_end=222.0,
        tiers=["standard", "premium", "standard"],
        center=(0.0, -15.0),
        inner_radius=18.5,
        rows=13,
        seats_per_row=14,
        row_depth=0.9,
        row_rise=0.3,
        elevation=0.3,
        aisles_after=[7],
        name_prefix="Stalls",
    )
    stalls[1]["accessible"] = [{"row": 13, "ordinals": [1, 2, 13, 14]}]
    balcony = _bowl(
        code_start=201,
        count=3,
        theta_start=144.0,
        theta_end=216.0,
        tiers=["value", "plus", "value"],
        center=(0.0, -15.0),
        inner_radius=28.5,
        rows=8,
        seats_per_row=19,
        row_depth=0.9,
        row_rise=0.4,
        elevation=6.6,
        aisles_after=[10],
        name_prefix="Balcony",
    )
    balcony[1]["accessible"] = [{"row": 1, "ordinals": [1, 19]}]
    return {
        "schema_version": "1.0",
        "type": "theatre",
        "units": "meters",
        "dimensions": {"width": 44, "depth": 44, "height": 13},
        "stage": {
            "label": "Proscenium stage",
            "shape": "thrust",
            "center": [0, 0, -15],
            "width": 14,
            "depth": 9,
            "height": 1.0,
            "focus_height": 1.2,
            "led_backdrop": False,
        },
        "levels": [
            {"id": "stalls", "name": "Stalls", "elevation": 0.3, "sections": stalls},
            {"id": "balcony", "name": "Balcony", "elevation": 6.6, "sections": balcony},
        ],
        "obstructions": [
            {
                "id": "pillar-left",
                "label": "Stalls pillar L",
                "kind": "pillar",
                "min": [-8.2, 0, -5.4],
                "max": [-7.4, 5.6, -4.6],
            },
            {
                "id": "pillar-right",
                "label": "Stalls pillar R",
                "kind": "pillar",
                "min": [7.4, 0, -5.4],
                "max": [8.2, 5.6, -4.6],
            },
            {
                "id": "balcony-soffit",
                "label": "Balcony overhang",
                "kind": "balcony_overhang",
                "min": [-11.5, 5.9, 13.5],
                "max": [11.5, 6.6, 23.0],
            },
        ],
        "enclosure": {
            "shape": "rect",
            "half_width": 22,
            "half_depth": 22,
            "wall_height": 12.5,
            "roof": True,
            "roof_height": 13,
            "shell_color": "#1d1a1e",
        },
        "notes": "Procedural proscenium theatre with a balcony tier and two sightline obstructions.",
    }


# --------------------------------------------------------------------------- Helios Auditorium
def helios_auditorium_config() -> dict[str, Any]:
    return {
        "schema_version": "1.0",
        "type": "auditorium",
        "units": "meters",
        "dimensions": {"width": 21, "depth": 26, "height": 9},
        "stage": {
            "label": "Lecture stage",
            "shape": "rect",
            "center": [0, 0, -9.5],
            "width": 10,
            "depth": 4,
            "height": 0.45,
            "focus_height": 1.3,
            "led_backdrop": False,
        },
        "screens": [
            {
                "id": "projector",
                "label": "Projection screen",
                "kind": "projection",
                "center": [0, 3.4, -11.85],
                "width": 6.4,
                "height": 3.6,
                "normal": [0, 0, 1],
            }
        ],
        "levels": [
            {
                "id": "orchestra",
                "name": "Orchestra",
                "elevation": 0.15,
                "sections": [
                    {
                        "code": "B-L",
                        "name": "Side left",
                        "tier": "value",
                        "layout": {"kind": "straight", "origin": [-7.0, -5.4], "angle": 0},
                        "rows": 11,
                        "seats_per_row": 6,
                        "seat_pitch": 0.64,
                        "row_depth": 0.95,
                        "row_rise": 0.28,
                        "elevation": 0.15,
                        "accessible": [{"row": 1, "ordinals": [1, 6]}],
                    },
                    {
                        "code": "A",
                        "name": "Centre block",
                        "tier": "standard",
                        "layout": {"kind": "straight", "origin": [0, -5.8], "angle": 0},
                        "rows": 12,
                        "seats_per_row": 12,
                        "aisles_after": [6],
                        "seat_pitch": 0.64,
                        "row_depth": 0.95,
                        "row_rise": 0.28,
                        "elevation": 0.15,
                        "accessible": [{"row": 1, "ordinals": [1, 12]}],
                    },
                    {
                        "code": "B-R",
                        "name": "Side right",
                        "tier": "value",
                        "layout": {"kind": "straight", "origin": [7.0, -5.4], "angle": 0},
                        "rows": 11,
                        "seats_per_row": 6,
                        "seat_pitch": 0.64,
                        "row_depth": 0.95,
                        "row_rise": 0.28,
                        "elevation": 0.15,
                        "accessible": [{"row": 1, "ordinals": [1, 6]}],
                    },
                ],
            },
            {
                "id": "rear",
                "name": "Rear tier",
                "elevation": 3.51,
                "sections": [
                    {
                        "code": "C",
                        "name": "Rear block",
                        "tier": "value",
                        "layout": {"kind": "straight", "origin": [0, 7.5], "angle": 0},
                        "rows": 6,
                        "seats_per_row": 16,
                        "aisles_after": [8],
                        "seat_pitch": 0.64,
                        "row_depth": 0.95,
                        "row_rise": 0.28,
                        "elevation": 3.51,
                        "accessible": [{"row": 1, "ordinals": [1, 16]}],
                    }
                ],
            },
        ],
        "obstructions": [],
        "enclosure": {
            "shape": "rect",
            "half_width": 10.5,
            "half_depth": 13,
            "wall_height": 8.5,
            "roof": True,
            "roof_height": 8.8,
            "shell_color": "#182028",
        },
        "notes": "Procedural university auditorium with a rear tier.",
    }


VENUES: list[dict[str, Any]] = [
    {
        "slug": "aurora-arena",
        "name": "Aurora Arena",
        "city": "Lisbon",
        "country": "Portugal",
        "venue_type": "arena",
        "description": "A 8,300-seat indoor concert arena with a floor pit, two bowl tiers, a 36 m stage and three LED screens.",
        "data_confidence": "geometry_simulation",
        "config": aurora_arena_config(),
    },
    {
        "slug": "meridian-stadium",
        "name": "Meridian Oval",
        "city": "Manchester",
        "country": "United Kingdom",
        "venue_type": "stadium",
        "description": "An oval cricket and football ground with two continuous tiers and a turf outfield.",
        "data_confidence": "geometry_simulation",
        "config": meridian_stadium_config(),
    },
    {
        "slug": "lumen-cinema",
        "name": "Lumen Cinema",
        "city": "Utrecht",
        "country": "Netherlands",
        "venue_type": "cinema",
        "description": "A grand multiplex auditorium with three stadium-raked seating blocks and a 16 m Standard / 22.2 m IMAX / 270° ScreenX projection canvas.",
        "data_confidence": "geometry_simulation",
        "config": lumen_cinema_config(),
    },
    {
        "slug": "odeon-theatre",
        "name": "Odeon Playhouse",
        "city": "Dublin",
        "country": "Ireland",
        "venue_type": "theatre",
        "description": "A proscenium playhouse with curved stalls, a balcony tier and two structural pillars.",
        "data_confidence": "geometry_simulation",
        "config": odeon_theatre_config(),
    },
    {
        "slug": "helios-auditorium",
        "name": "Helios Auditorium",
        "city": "Aarhus",
        "country": "Denmark",
        "venue_type": "auditorium",
        "description": "A university auditorium with straight raked rows, a side gallery and a rear tier.",
        "data_confidence": "geometry_simulation",
        "config": helios_auditorium_config(),
    },
]


EVENTS: list[dict[str, Any]] = [
    {
        "slug": "aurora-afterglow-world-tour",
        "venue_slug": "aurora-arena",
        "title": "Aurora Afterglow — World Tour",
        "category": "concert",
        "performer": "Vela Nova",
        "description": (
            "Vela Nova bring the Afterglow tour to Aurora Arena for one night: a full stage production "
            "with a 28 m LED wall, runway thrust and a 360-degree light rig. Floor seats put you inside "
            "the production; the upper bowl shows the whole choreography."
        ),
        "starts_in_days": 18,
        "start_hour": 19,
        "start_minute": 30,
        "doors_minutes_before": 90,
        "currency": "USD",
        "layout": {"holdbacks": ["F-A-R01-S001", "F-A-R01-S002", "F-C-R01-S015", "F-C-R01-S016"]},
        "price_categories": [
            {"key": "premium", "name": "Front floor & bowl sides", "price_cents": 18900, "color": "#E9A13B", "sort_order": 0},
            {"key": "plus", "name": "Floor sides & side bowl", "price_cents": 12900, "color": "#6FA8A0", "sort_order": 1},
            {"key": "standard", "name": "Rear floor & lower centre", "price_cents": 8900, "color": "#7C8FA6", "sort_order": 2},
            {"key": "value", "name": "Upper bowl", "price_cents": 5900, "color": "#8C7BB8", "sort_order": 3},
        ],
        "sold_fraction": 0.14,
    },
    {
        "slug": "meridian-test-day-three",
        "venue_slug": "meridian-stadium",
        "title": "Meridian Test — Day Three",
        "category": "sport",
        "performer": "Meridian Cricket Festival",
        "description": (
            "Day three of the Meridian Test. Play starts at 09:30 from the Pavilion End. "
            "Lower bowl seats sit close to the rope; upper bowl seats give the full oval view for the afternoon session."
        ),
        "starts_in_days": 32,
        "start_hour": 9,
        "start_minute": 30,
        "doors_minutes_before": 60,
        "currency": "USD",
        "layout": {},
        "price_categories": [
            {"key": "premium", "name": "Lower centre", "price_cents": 9500, "color": "#E9A13B", "sort_order": 0},
            {"key": "standard", "name": "Lower bowl", "price_cents": 5500, "color": "#6FA8A0", "sort_order": 1},
            {"key": "value", "name": "Upper bowl", "price_cents": 2800, "color": "#8C7BB8", "sort_order": 2},
        ],
        "sold_fraction": 0.09,
    },
    {
        "slug": "night-train-to-oslo",
        "venue_slug": "lumen-cinema",
        "title": "Night Train to Oslo",
        "category": "cinema",
        "performer": "Director: Ines Halvorsen",
        "description": (
            "A 35 mm restoration of the 1994 Nordic road film. One screening only, followed by a recorded "
            "conversation with the cinematographer. The centre block sits on the projector's axis."
        ),
        "starts_in_days": 6,
        "start_hour": 20,
        "start_minute": 0,
        "doors_minutes_before": 30,
        "currency": "USD",
        "layout": {
            "now_showing": False,
            "certificate": "U/A",
            "runtime_minutes": 138,
            "languages": ["English", "Hindi"],
            "formats": ["2D", "3D", "IMAX", "Dolby", "ScreenX"],
            "simulation": True,
            "showtimes": [
                {"id": "1030-en-2d", "time": "10:30 AM", "language": "English", "format": "standard", "format_label": "2D", "screen": "Audi 1", "status": "available"},
                {"id": "1345-hi-3d", "time": "01:45 PM", "language": "Hindi", "format": "dolby", "format_label": "Dolby 3D", "screen": "Audi 2", "status": "filling_fast"},
                {"id": "1815-en-imax", "time": "06:15 PM", "language": "English", "format": "imax", "format_label": "IMAX 3D", "screen": "IMAX Hall", "status": "available"},
                {"id": "2000-hi-imax", "time": "08:00 PM", "language": "Hindi", "format": "imax", "format_label": "IMAX 2D", "screen": "IMAX Hall", "status": "filling_fast"},
                {"id": "2145-en-sx", "time": "09:45 PM", "language": "English", "format": "screenx", "format_label": "ScreenX", "screen": "ScreenX Audi", "status": "available"},
            ],
        },
        "price_categories": [
            {"key": "premium", "name": "Centre block", "price_cents": 1800, "color": "#E9A13B", "sort_order": 0},
            {"key": "standard", "name": "Side blocks", "price_cents": 1400, "color": "#6FA8A0", "sort_order": 1},
        ],
        "sold_fraction": 0.2,
    },
    {
        "slug": "the-glass-menagerie",
        "venue_slug": "odeon-theatre",
        "title": "The Glass Menagerie",
        "category": "theatre",
        "performer": "Odeon Playhouse Company",
        "description": (
            "Tennessee Williams' memory play staged in the round of the Odeon's proscenium. "
            "Stalls centre gives the closest view of the stage; the balcony reads the full set. "
            "Check the sightline note on the side stalls: two pillars stand in the front aisle."
        ),
        "starts_in_days": 12,
        "start_hour": 19,
        "start_minute": 0,
        "doors_minutes_before": 45,
        "currency": "USD",
        "layout": {},
        "price_categories": [
            {"key": "premium", "name": "Stalls centre", "price_cents": 8500, "color": "#E9A13B", "sort_order": 0},
            {"key": "plus", "name": "Balcony centre", "price_cents": 6500, "color": "#C98F6B", "sort_order": 1},
            {"key": "standard", "name": "Stalls sides", "price_cents": 4500, "color": "#6FA8A0", "sort_order": 2},
            {"key": "value", "name": "Balcony sides", "price_cents": 3200, "color": "#8C7BB8", "sort_order": 3},
        ],
        "sold_fraction": 0.23,
    },
    {
        "slug": "designing-the-invisible-lecture",
        "venue_slug": "helios-auditorium",
        "title": "Designing the Invisible: A Distinguished Lecture",
        "category": "talk",
        "performer": "Prof. Amara Okafor",
        "description": (
            "The annual Helios lecture on architecture, acoustics and the unseen systems inside public buildings. "
            "Doors open 30 minutes before the talk. The rear tier has the clearest line to the projection screen."
        ),
        "starts_in_days": 4,
        "start_hour": 17,
        "start_minute": 0,
        "doors_minutes_before": 30,
        "currency": "USD",
        "layout": {},
        "price_categories": [
            {"key": "standard", "name": "Centre block", "price_cents": 1500, "color": "#E9A13B", "sort_order": 0},
            {"key": "value", "name": "Sides & rear tier", "price_cents": 800, "color": "#6FA8A0", "sort_order": 1},
        ],
        "sold_fraction": 0.16,
    },
]

DEMO_USERS = [
    {"email": "demo@seatverse.dev", "password": "demo1234", "display_name": "Demo Attendee", "role": "attendee"},
    {"email": "organizer@seatverse.dev", "password": "organizer1234", "display_name": "Demo Organizer", "role": "organizer"},
    {"email": "admin@seatverse.dev", "password": "admin1234", "display_name": "Demo Admin", "role": "admin"},
]
