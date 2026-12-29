from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import client_ip, require_organizer
from ..geometry import generate_layout, parse_venue_config, resolve_event_config
from ..models import User, Venue
from ..rate_limit import rate_limit
from ..schemas import LayoutPreviewOut, VenueCreate, VenueOut, VenueSummaryOut, VenueUpdate
from ..services.audit import record_audit
from ..services.catalog import venue_detail, venue_summaries
from ..services.inventory import InventoryError

router = APIRouter(prefix="/venues", tags=["venues"])


class PreviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    config: dict[str, Any]
    layout: dict[str, Any] = Field(default_factory=dict)


def _config_error(exc: ValidationError) -> HTTPException:
    errors = []
    for error in exc.errors()[:20]:
        errors.append({"loc": [str(part) for part in error.get("loc", ())], "msg": str(error.get("msg"))})
    first = errors[0] if errors else {"loc": [], "msg": "Invalid configuration"}
    location = ".".join(first["loc"])
    message = f"{location}: {first['msg']}" if location else first["msg"]
    return HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        detail={"code": "invalid_venue_config", "message": message, "errors": errors},
    )


@router.get("", response_model=list[VenueSummaryOut])
def list_venues(
    q: str | None = Query(default=None, max_length=80),
    venue_type: str | None = Query(default=None, max_length=24),
    limit: int = Query(default=50, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    statement = select(Venue).order_by(Venue.name).limit(limit)
    if q and q.strip():
        term = q.strip()
        statement = statement.where(
            or_(Venue.name.icontains(term, autoescape=True), Venue.city.icontains(term, autoescape=True))
        )
    if venue_type:
        statement = statement.where(Venue.venue_type == venue_type)
    venues = db.execute(statement).scalars().all()
    return venue_summaries(db, list(venues))


@router.post(
    "/preview",
    response_model=LayoutPreviewOut,
    dependencies=[Depends(require_organizer), Depends(rate_limit("write", "booking_rate_limit_per_minute"))],
)
def preview_config(payload: PreviewIn) -> dict[str, Any]:
    """Generate a layout preview (no database writes) for the venue builder."""
    try:
        resolved = resolve_event_config(payload.config, payload.layout).model_dump()
        layout = generate_layout(parse_venue_config(resolved))
    except ValidationError as exc:
        raise _config_error(exc) from exc
    except InventoryError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": "invalid_venue_config", "message": str(exc)},
        ) from exc
    counts = layout.counts()
    return {
        "total_seats": counts["total_seats"],
        "accessible_seats": counts["accessible_seats"],
        "sections": layout.sections,
        "levels": [
            {
                "id": level["id"],
                "section_count": sum(1 for s in layout.sections if s["level_id"] == level["id"]),
                "seat_count": counts["by_level"].get(level["id"], 0),
            }
            for level in resolved["levels"]
        ],
        "sample_seats": layout.seats[:80],
        "resolved_config": resolved,
    }


@router.get("/{slug}", response_model=VenueOut)
def get_venue(slug: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    venue = db.execute(select(Venue).where(Venue.slug == slug)).scalar_one_or_none()
    if venue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "venue_not_found", "message": "Venue not found."},
        )
    return venue_detail(db, venue)


@router.post(
    "",
    response_model=VenueOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("write", "booking_rate_limit_per_minute"))],
)
def create_venue(
    payload: VenueCreate,
    request: Request,
    user: User = Depends(require_organizer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        config = parse_venue_config(payload.config)
        layout = generate_layout(config)
    except ValidationError as exc:
        raise _config_error(exc) from exc
    if not layout.seats:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail={"code": "invalid_venue_config", "message": "The venue configuration produces no seats."},
        )
    venue = Venue(
        slug=payload.slug,
        name=payload.name,
        city=payload.city,
        country=payload.country,
        venue_type=payload.venue_type,
        description=payload.description,
        capacity=len(layout.seats),
        config=config.model_dump(),
        data_confidence=payload.data_confidence,
        model_url=payload.model_url,
        created_by=user.id,
    )
    db.add(venue)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "slug_taken", "message": "A venue with this slug already exists."},
        ) from None
    record_audit(
        db,
        action="venue.created",
        entity_type="venue",
        entity_id=venue.id,
        actor_user_id=user.id,
        details={"slug": venue.slug, "capacity": venue.capacity},
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(venue)
    return venue_detail(db, venue)


@router.put("/{venue_id}", response_model=VenueOut)
def update_venue(
    venue_id: int,
    payload: VenueUpdate,
    request: Request,
    user: User = Depends(require_organizer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    venue = db.get(Venue, venue_id)
    if venue is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "venue_not_found", "message": "Venue not found."},
        )
    if venue.created_by != user.id and user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "forbidden", "message": "You can only edit venues that you created."},
        )
    updates = payload.model_dump(exclude_unset=True)
    if updates.get("config") is not None:
        try:
            config = parse_venue_config(updates["config"])
            layout = generate_layout(config)
        except ValidationError as exc:
            raise _config_error(exc) from exc
        venue.config = config.model_dump()
        venue.capacity = len(layout.seats)
        updates.pop("config")
    for field, value in updates.items():
        if value is not None:
            setattr(venue, field, value)
    record_audit(
        db,
        action="venue.updated",
        entity_type="venue",
        entity_id=venue.id,
        actor_user_id=user.id,
        details={"fields": sorted(updates.keys()) + (["config"] if "config" in payload.model_fields_set else [])},
        ip_address=client_ip(request),
    )
    db.commit()
    db.refresh(venue)
    return venue_detail(db, venue)
