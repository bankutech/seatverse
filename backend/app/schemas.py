from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated, Any, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    PlainSerializer,
    field_validator,
    model_validator,
)


def to_utc_naive(value: datetime) -> datetime:
    """Normalise any datetime to naive UTC (the database stores UTC without tz)."""
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def iso_utc(value: datetime) -> str:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


UtcDT = Annotated[datetime, AfterValidator(to_utc_naive), PlainSerializer(iso_utc, return_type=str)]


class ApiModel(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")


# ----------------------------------------------------------------------------- auth
class RegisterIn(ApiModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(min_length=1, max_length=60)

    @field_validator("display_name")
    @classmethod
    def _clean_name(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("display_name must not be empty")
        return cleaned


class LoginIn(ApiModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserOut(ApiModel):
    id: int
    email: EmailStr
    display_name: str
    role: str
    created_at: UtcDT


class TokenOut(ApiModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: UtcDT
    user: UserOut


# ----------------------------------------------------------------------------- venues
class VenueCreate(ApiModel):
    slug: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,78}$")
    name: str = Field(min_length=2, max_length=120)
    city: str = Field(min_length=1, max_length=80)
    country: str = Field(min_length=1, max_length=80)
    venue_type: Literal["arena", "stadium", "cinema", "theatre", "auditorium", "hall", "custom"]
    description: str = Field(default="", max_length=2000)
    config: dict[str, Any]
    model_url: str | None = Field(default=None, max_length=500, pattern=r"^(/assets/|/models/)[A-Za-z0-9_./-]+\.glb$")
    data_confidence: Literal["geometry_simulation", "estimated", "surveyed"] = "geometry_simulation"


class VenueUpdate(ApiModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    city: str | None = Field(default=None, min_length=1, max_length=80)
    country: str | None = Field(default=None, min_length=1, max_length=80)
    venue_type: Literal["arena", "stadium", "cinema", "theatre", "auditorium", "hall", "custom"] | None = None
    description: str | None = Field(default=None, max_length=2000)
    config: dict[str, Any] | None = None
    model_url: str | None = Field(default=None, max_length=500, pattern=r"^(/assets/|/models/)[A-Za-z0-9_./-]+\.glb$")
    data_confidence: Literal["geometry_simulation", "estimated", "surveyed"] | None = None


class VenueSummaryOut(ApiModel):
    id: int
    slug: str
    name: str
    city: str
    country: str
    venue_type: str
    description: str
    capacity: int
    data_confidence: str
    event_count: int = 0


class VenueOut(VenueSummaryOut):
    config: dict[str, Any]
    model_url: str | None = None
    sections: list[dict[str, Any]] = []
    levels: list[dict[str, Any]] = []
    created_at: UtcDT
    updated_at: UtcDT


# ----------------------------------------------------------------------------- events
class PriceCategoryIn(ApiModel):
    key: str = Field(pattern=r"^[a-z0-9_]{1,24}$")
    name: str = Field(min_length=1, max_length=60)
    price_cents: int = Field(ge=0, le=10_000_000)
    color: str = Field(default="#E9A13B", pattern=r"^#[0-9a-fA-F]{6}$")
    sort_order: int = Field(default=0, ge=0, le=100)


class EventCreate(ApiModel):
    venue_id: int
    slug: str | None = Field(default=None, pattern=r"^[a-z0-9][a-z0-9-]{2,98}$")
    title: str = Field(min_length=2, max_length=160)
    category: Literal["concert", "sport", "cinema", "theatre", "talk", "comedy", "other"]
    performer: str = Field(default="", max_length=120)
    description: str = Field(default="", max_length=4000)
    starts_at: UtcDT
    doors_open_at: UtcDT | None = None
    currency: Literal["USD", "EUR", "GBP", "INR", "AUD", "CAD"] = "USD"
    layout: dict[str, Any] = Field(default_factory=dict)
    price_categories: list[PriceCategoryIn] = Field(min_length=1, max_length=8)
    status: Literal["draft", "published"] = "draft"

    @field_validator("price_categories")
    @classmethod
    def _unique_keys(cls, value: list[PriceCategoryIn]) -> list[PriceCategoryIn]:
        keys = [item.key for item in value]
        if len(keys) != len(set(keys)):
            raise ValueError("price category keys must be unique")
        return value

    @model_validator(mode="after")
    def _doors_before_start(self) -> "EventCreate":
        if self.doors_open_at is not None and self.doors_open_at > self.starts_at:
            raise ValueError("doors_open_at must not be after starts_at")
        return self


class EventUpdate(ApiModel):
    title: str | None = Field(default=None, min_length=2, max_length=160)
    category: Literal["concert", "sport", "cinema", "theatre", "talk", "comedy", "other"] | None = None
    performer: str | None = Field(default=None, max_length=120)
    description: str | None = Field(default=None, max_length=4000)
    starts_at: UtcDT | None = None
    doors_open_at: UtcDT | None = None
    currency: Literal["USD", "EUR", "GBP", "INR", "AUD", "CAD"] | None = None
    layout: dict[str, Any] | None = None
    price_categories: list[PriceCategoryIn] | None = Field(default=None, min_length=1, max_length=8)


class PriceCategoryOut(ApiModel):
    key: str
    name: str
    price_cents: int
    color: str
    sort_order: int


class EventSummaryOut(ApiModel):
    id: int
    slug: str
    title: str
    category: str
    performer: str
    starts_at: UtcDT
    doors_open_at: UtcDT | None = None
    status: str
    currency: str
    venue: VenueSummaryOut
    price_from_cents: int | None = None
    price_to_cents: int | None = None
    seats_total: int = 0
    seats_available: int = 0
    inventory_version: int = 1
    categories: list[str] = []
    now_showing: bool = False
    certificate: str = ""
    runtime_minutes: int | None = None
    languages: list[str] = []
    formats: list[str] = []


class EventDetailOut(EventSummaryOut):
    description: str
    layout: dict[str, Any]
    venue: VenueOut
    price_categories: list[PriceCategoryOut]
    resolved_config: dict[str, Any]
    stats: dict[str, Any]
    created_at: UtcDT
    updated_at: UtcDT


class SeatOut(ApiModel):
    id: int
    code: str
    section_code: str
    section_name: str
    level_id: str
    tier: str
    row_index: int
    row_label: str
    seat_number: int
    x: float
    y: float
    z: float
    rot_y: float
    elevation: float
    price_category_key: str
    price_cents: int
    status: str
    accessible: bool
    sightline: dict[str, Any] | None = None


class InventoryOut(ApiModel):
    event_id: int
    inventory_version: int
    currency: str
    config: dict[str, Any]
    price_categories: list[PriceCategoryOut]
    sections: list[dict[str, Any]]
    seats: list[SeatOut]


# ----------------------------------------------------------------------------- booking
class ReservationCreate(ApiModel):
    seat_ids: list[int] = Field(min_length=1, max_length=10)

    @field_validator("seat_ids")
    @classmethod
    def _unique(cls, value: list[int]) -> list[int]:
        if len(set(value)) != len(value):
            raise ValueError("seat_ids must not contain duplicates")
        return value


class ReservationOut(ApiModel):
    id: int
    event_id: int
    seat_id: int
    status: str
    expires_at: UtcDT


class ReservationBatchOut(ApiModel):
    event_id: int
    expires_at: UtcDT
    reservations: list[ReservationOut]


class BookingCreate(ApiModel):
    reservation_ids: list[int] = Field(min_length=1, max_length=10)

    @field_validator("reservation_ids")
    @classmethod
    def _unique(cls, value: list[int]) -> list[int]:
        if len(set(value)) != len(value):
            raise ValueError("reservation_ids must not contain duplicates")
        return value


class BookingSeatOut(ApiModel):
    seat_id: int
    seat_code: str
    section_code: str
    section_name: str
    row_label: str
    seat_number: int
    price_cents: int


class BookingOut(ApiModel):
    id: int
    reference: str
    status: str
    subtotal_cents: int
    fees_cents: int
    total_cents: int
    currency: str
    payment_provider: str
    created_at: UtcDT
    event: EventSummaryOut
    seats: list[BookingSeatOut]
    checked_in_at: UtcDT | None = None
    holder_name: str = ""
    holder_email: str = ""
    ticket_token: str = ""


class MessageOut(ApiModel):
    message: str


class LayoutPreviewOut(ApiModel):
    total_seats: int
    accessible_seats: int
    sections: list[dict[str, Any]]
    levels: list[dict[str, Any]]
    sample_seats: list[dict[str, Any]]
    resolved_config: dict[str, Any]
