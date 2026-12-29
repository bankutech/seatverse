"""Venue configuration schema (schema_version 1.0).

The same structure is consumed by the frontend renderer, so this module is the
authoritative validation layer for user-provided venue JSON.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MAX_VENUE_SEATS = 60_000
MAX_ABS_COORD = 500.0
CODE_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$"

Vec2 = tuple[float, float]
Vec3 = tuple[float, float, float]


class SchemaModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Numbering(SchemaModel):
    start: int = Field(default=1, ge=1, le=9999)
    step: int = Field(default=1, ge=1, le=100)
    direction: Literal["ltr", "rtl"] = "ltr"


class AccessibleGroup(SchemaModel):
    row: int = Field(ge=1, description="1-based row index inside the section")
    ordinals: list[int] = Field(min_length=1, max_length=200)


class ArcLayout(SchemaModel):
    kind: Literal["arc"]
    center: Vec2 = (0.0, 0.0)
    inner_radius: float = Field(gt=0, le=MAX_ABS_COORD)
    start_angle: float = Field(ge=-360, le=720)
    end_angle: float = Field(ge=-360, le=720)

    @model_validator(mode="after")
    def _span(self) -> "ArcLayout":
        span = self.end_angle - self.start_angle
        if span <= 0 or span > 360.5:
            raise ValueError("arc end_angle must be greater than start_angle and span at most 360 degrees")
        return self


class StraightLayout(SchemaModel):
    kind: Literal["straight"]
    origin: Vec2
    angle: float = Field(default=0.0, ge=-360, le=720, description="Heading toward the stage; 0 faces -Z")


class RingLayout(SchemaModel):
    kind: Literal["ring"]
    center: Vec2 = (0.0, 0.0)
    inner_radius: float = Field(gt=0, le=MAX_ABS_COORD)
    start_angle: float = Field(default=0.0, ge=-360, le=720)
    end_angle: float = Field(default=360.0, ge=-360, le=720)
    facing: Literal["inward", "outward"] = "inward"

    @model_validator(mode="after")
    def _span(self) -> "RingLayout":
        span = self.end_angle - self.start_angle
        if span <= 0 or span > 360.5:
            raise ValueError("ring end_angle must be greater than start_angle and span at most 360 degrees")
        return self


SectionLayout = Annotated[Union[ArcLayout, StraightLayout, RingLayout], Field(discriminator="kind")]


class SectionSpec(SchemaModel):
    code: str = Field(pattern=CODE_PATTERN)
    name: str = Field(min_length=1, max_length=80)
    tier: str = Field(default="standard", min_length=1, max_length=24)
    price_tier: str | None = Field(default=None, min_length=1, max_length=24)
    layout: SectionLayout
    rows: int = Field(ge=1, le=100)
    seats_per_row: int = Field(ge=1, le=160)
    numbering: Numbering = Numbering()
    row_labels: Literal["numbers", "letters"] = "numbers"
    aisles_after: list[int] = Field(default_factory=list, max_length=20)
    aisle_width: float = Field(default=1.3, ge=0.6, le=4.0)
    seat_pitch: float = Field(default=0.64, ge=0.4, le=1.2)
    row_depth: float = Field(default=0.95, ge=0.6, le=2.0)
    row_rise: float = Field(default=0.36, ge=0.0, le=1.2)
    elevation: float = Field(default=0.0, ge=0.0, le=120.0)
    accessible: list[AccessibleGroup] = Field(default_factory=list, max_length=20)
    disabled: bool = False

    @field_validator("aisles_after")
    @classmethod
    def _aisles_unique(cls, value: list[int]) -> list[int]:
        return sorted(set(value))

    @model_validator(mode="after")
    def _aisles_in_range(self) -> "SectionSpec":
        for ordinal in self.aisles_after:
            if ordinal < 1 or ordinal >= self.seats_per_row:
                raise ValueError(
                    f"section {self.code}: aisle ordinal {ordinal} must be between 1 and seats_per_row - 1"
                )
        for group in self.accessible:
            if group.row < 1 or group.row > self.rows:
                raise ValueError(f"section {self.code}: accessible row {group.row} is outside the section")
            for ordinal in group.ordinals:
                if ordinal < 1 or ordinal > self.seats_per_row:
                    raise ValueError(
                        f"section {self.code}: accessible ordinal {ordinal} is outside the row"
                    )
        if isinstance(self.layout, RingLayout) and self.layout.end_angle - self.layout.start_angle >= 360:
            minimum = 8
            if self.seats_per_row < minimum:
                raise ValueError(f"section {self.code}: a full ring needs at least {minimum} seats per row")
        return self

    @property
    def effective_price_tier(self) -> str:
        return self.price_tier or self.tier


class LevelSpec(SchemaModel):
    id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$")
    name: str = Field(min_length=1, max_length=60)
    elevation: float = Field(default=0.0, ge=-5.0, le=120.0)
    sections: list[SectionSpec] = Field(min_length=1, max_length=80)


class StageSpec(SchemaModel):
    label: str = Field(default="Stage", max_length=60)
    shape: Literal["rect", "round", "thrust"] = "rect"
    center: Vec3 = (0.0, 0.0, -20.0)
    width: float = Field(gt=0, le=150)
    depth: float = Field(gt=0, le=120)
    height: float = Field(default=1.2, ge=0, le=20)
    focus_height: float = Field(default=1.0, ge=0, le=6, description="Target height above the stage floor")
    led_backdrop: bool = True


class FieldSpec(SchemaModel):
    label: str = Field(default="Field", max_length=60)
    shape: Literal["oval", "rect", "circle"] = "oval"
    center: Vec2 = (0.0, 0.0)
    radius_x: float = Field(default=60.0, gt=0, le=200)
    radius_z: float = Field(default=55.0, gt=0, le=200)
    radius: float = Field(default=30.0, gt=0, le=200)
    half_width: float = Field(default=40.0, gt=0, le=200)
    half_depth: float = Field(default=55.0, gt=0, le=200)
    surface: Literal["pitch", "turf", "clay", "court", "ice"] = "turf"


class ScreenSpec(SchemaModel):
    id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$")
    label: str = Field(max_length=60)
    kind: Literal["led", "projection", "scoreboard"] = "led"
    center: Vec3
    width: float = Field(gt=0, le=120)
    height: float = Field(gt=0, le=80)
    normal: Vec3 = (0.0, 0.0, 1.0)
    curvature: float = Field(default=0.0, ge=0.0, le=3.0)
    aspect_ratio: str | None = Field(default=None, max_length=24)


class ObstructionSpec(SchemaModel):
    id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$")
    label: str = Field(max_length=80)
    kind: Literal["balcony_overhang", "pillar", "roof_truss", "wall", "other"] = "other"
    min: Vec3
    max: Vec3

    @model_validator(mode="after")
    def _ordered(self) -> "ObstructionSpec":
        for axis in range(3):
            if self.min[axis] > self.max[axis]:
                raise ValueError(f"obstruction {self.id}: min must be <= max on every axis")
        return self


class EnclosureSpec(SchemaModel):
    shape: Literal["oval", "rect", "bowl"] = "oval"
    half_width: float = Field(default=40.0, gt=0, le=250)
    half_depth: float = Field(default=40.0, gt=0, le=250)
    wall_height: float = Field(default=24.0, gt=0, le=120)
    roof: bool = True
    roof_height: float = Field(default=30.0, gt=0, le=120)
    shell_color: str = Field(default="#1a242a", pattern=r"^#[0-9a-fA-F]{6}$")


class Dimensions(SchemaModel):
    width: float = Field(gt=0, le=500)
    depth: float = Field(gt=0, le=500)
    height: float = Field(gt=0, le=150)


class VenueConfig(SchemaModel):
    schema_version: Literal["1.0"] = "1.0"
    type: Literal["arena", "stadium", "cinema", "theatre", "auditorium", "hall", "custom"]
    units: Literal["meters"] = "meters"
    dimensions: Dimensions
    focus: Vec3 | None = None
    stage: StageSpec | None = None
    field: FieldSpec | None = None
    screens: list[ScreenSpec] = Field(default_factory=list, max_length=12)
    levels: list[LevelSpec] = Field(min_length=1, max_length=12)
    obstructions: list[ObstructionSpec] = Field(default_factory=list, max_length=64)
    enclosure: EnclosureSpec
    notes: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def _cross_checks(self) -> "VenueConfig":
        section_codes: set[str] = set()
        level_ids: set[str] = set()
        total = 0
        for level in self.levels:
            if level.id in level_ids:
                raise ValueError(f"duplicate level id '{level.id}'")
            level_ids.add(level.id)
            for section in level.sections:
                if section.code in section_codes:
                    raise ValueError(f"duplicate section code '{section.code}'")
                section_codes.add(section.code)
                if not section.disabled:
                    total += section.rows * section.seats_per_row
        if total > MAX_VENUE_SEATS:
            raise ValueError(f"venue defines {total} seats; the limit is {MAX_VENUE_SEATS}")
        screen_ids: set[str] = set()
        for screen in self.screens:
            if screen.id in screen_ids:
                raise ValueError(f"duplicate screen id '{screen.id}'")
            screen_ids.add(screen.id)
        obstruction_ids: set[str] = set()
        for obstruction in self.obstructions:
            if obstruction.id in obstruction_ids:
                raise ValueError(f"duplicate obstruction id '{obstruction.id}'")
            obstruction_ids.add(obstruction.id)
        return self

    @model_validator(mode="after")
    def _focus_default(self) -> "VenueConfig":
        if self.focus is None:
            if self.stage is not None:
                cx, cy, cz = self.stage.center
                self.focus = (cx, cy + self.stage.height + self.stage.focus_height, cz)
            elif self.screens and not (self.field and self.screens[0].kind == "scoreboard"):
                self.focus = self.screens[0].center
            elif self.field is not None:
                self.focus = (self.field.center[0], 0.8, self.field.center[1])
            else:
                self.focus = (0.0, 1.0, 0.0)
        return self


def parse_venue_config(data: dict[str, Any] | VenueConfig) -> VenueConfig:
    if isinstance(data, VenueConfig):
        return data
    if not isinstance(data, dict):
        raise ValueError("venue config must be a JSON object")
    return VenueConfig.model_validate(data)
