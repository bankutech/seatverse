"""India catalogue. Only staff-approved records can publish links."""

from datetime import datetime, timezone, date, timedelta
from urllib.parse import urlsplit
from collections import Counter
from copy import deepcopy
import os
import re
import secrets
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, ConfigDict, field_validator
from sqlalchemy import select, delete, func
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session
from ..cinema_models import Film, Review, Feedback, Screening, SavedFilm
from ..models import Booking, Event, PriceCategory, User, Venue, utcnow
from ..deps import get_current_user, get_optional_user, require_admin
from ..database import get_db
from ..rate_limit import rate_limit
from ..services.inventory import create_inventory
from ..services.audit import record_audit


def _canon(value: str) -> str:
    return " ".join(value.strip().lower().split())

router = APIRouter(tags=["Indian cinema"])
limited = Depends(rate_limit("cinema", "booking_rate_limit_per_minute"))
DB = Depends(get_db)
member = Depends(get_current_user)
admin = Depends(require_admin)


class Movie(BaseModel):
    model_config = ConfigDict(
        extra="forbid", str_strip_whitespace=True, str_max_length=1800
    )
    title: str = Field(min_length=1, max_length=160)
    language: str = Field(min_length=1, max_length=60)
    origin: str = Field(pattern="^IN$")
    release: date
    genre: str
    director: str
    cast: str
    synopsis: str
    source: str = Field(min_length=3)
    music: str = ""
    production: str = ""
    certification: str = ""
    minutes: int | None = Field(default=None, gt=0, le=900)
    trailer: str = Field(default="", pattern="^([A-Za-z0-9_-]{11})?$")
    poster: str = ""
    backdrop: str = ""
    website: str = ""

    @field_validator("poster", "backdrop", "website")
    @classmethod
    def safe_url(cls, url):
        if url and (
            not url.startswith("https://") or not urlsplit(url).hostname or "\\" in url
        ):
            raise ValueError("Use an HTTPS address")
        return url


class Show(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    cinema: str = Field(min_length=1, max_length=120)
    city: str = Field(min_length=1, max_length=80)
    room: str = Field(min_length=1, max_length=60)
    starts: datetime
    language: str = Field(min_length=1, max_length=60)
    format: str = Field(min_length=1, max_length=60)
    address: str = Field(min_length=1, max_length=300)
    facilities: str = Field(default="", max_length=400)
    access: str = Field(default="", max_length=400)
    link: str = Field(default="", max_length=1024)
    venue_id: int | None = None
    price_cents: int | None = Field(default=None, ge=0, le=10_000_000)
    currency: Literal["USD", "EUR", "GBP", "INR", "AUD", "CAD"] = "INR"
    create_bookable_event: bool = False


class Opinion(BaseModel):
    stars: int = Field(ge=1, le=5)
    body: str = Field(default="", max_length=2000)


def film(db, slug):
    item = db.get(Film, slug)
    if not item:
        raise HTTPException(404, "Film unavailable")
    return item


def public(item):
    return dict(
        slug=item.slug,
        title=item.title,
        release=item.release,
        language=item.language,
        **item.details,
    )


@router.put("/movies/{slug}", dependencies=[admin, limited])
def publish(slug: str, body: Movie, db: Session = DB):
    if not re.fullmatch("[a-z0-9-]{1,100}", slug):
        raise HTTPException(422, "Use a stable lowercase film slug")
    record = Film(
        slug=slug,
        title=body.title,
        language=body.language,
        release=body.release.isoformat(),
        details=body.model_dump(exclude={"title", "language", "release"}),
    )
    db.merge(record)
    db.commit()
    return public(record)


@router.post("/movies/{slug}/showtimes", dependencies=[limited])
def schedule(slug: str, body: Show, user=admin, db: Session = DB):
    item = film(db, slug)
    if not body.starts.tzinfo:
        raise HTTPException(422, "Provide the cinema time zone")
    start = body.starts.astimezone(timezone.utc).replace(tzinfo=None)
    if (
        start <= utcnow()
        or (start + timedelta(hours=5, minutes=30)).date().isoformat() < item.release
    ):
        raise HTTPException(422, "Choose a future screening after release")
    if body.link:
        try:
            url = urlsplit(body.link)
            if url.port not in (None, 443) or "@" in url.netloc:
                raise ValueError
        except ValueError:
            raise HTTPException(422, "Invalid booking link")
        allowed = {
            "in.bookmyshow.com",
            *os.getenv("CINEMA_PARTNER_HOSTS", "").lower().split(","),
        }
        if (
            url.scheme != "https"
            or not url.hostname
            or url.hostname not in allowed
            or url.username
            or "\\" in body.link
        ):
            raise HTTPException(422, "Use an approved cinema booking domain")
    db.execute(
        select(User).where(User.role == "admin").order_by(User.id).with_for_update()
    )
    if body.venue_id is not None:
        locked_venue = db.execute(select(Venue).where(Venue.id == body.venue_id).with_for_update()).scalar_one_or_none()
        if locked_venue is None:
            raise HTTPException(404, "Venue not found")
    duration = item.details.get("minutes") or 180
    canon_city, canon_cinema, canon_room = _canon(body.city), _canon(body.cinema), _canon(body.room)
    window_candidates = db.scalars(
        select(Screening).where(
            Screening.starts < start + timedelta(minutes=duration),
            Screening.starts > start - timedelta(minutes=900),
        )
    )
    for old in window_candidates:
        same_alias = (
            _canon(old.city) == canon_city
            and _canon(old.cinema) == canon_cinema
            and _canon(old.room) == canon_room
        )
        same_venue_room = (
            body.venue_id is not None
            and old.venue_id == body.venue_id
            and _canon(old.room) == canon_room
        )
        if (same_alias or same_venue_room) and old.starts + timedelta(minutes=old.details.get("duration", 180)) > start:
            raise HTTPException(409, "Room already scheduled")
    event_id: int | None = None
    ev_slug: str | None = None
    venue_id: int | None = None
    screening_snapshot: dict | None = None
    if body.create_bookable_event:
        if body.venue_id is None or body.price_cents is None:
            raise HTTPException(422, "Bookable screenings require venue_id and price_cents")
        venue = db.get(Venue, body.venue_id)
        if venue is None:
            raise HTTPException(404, "Venue not found")
        venue_id = venue.id
        ev_slug = f"scr-{slug[:40]}-{secrets.token_hex(4)}"
        tiers_in_venue = sorted({
            str(sec.get("price_tier") or sec.get("tier") or "standard")
            for lvl in venue.config.get("levels", [])
            for sec in lvl.get("sections", [])
            if not sec.get("disabled")
        }) or ["standard"]
        ev = Event(
            slug=ev_slug,
            venue_id=venue.id,
            venue_snapshot=deepcopy(venue.config),
            title=f"{item.title} — {body.cinema} ({body.room})",
            category="cinema",
            performer=item.details.get("director", ""),
            description=item.details.get("synopsis", ""),
            starts_at=start,
            doors_open_at=start - timedelta(minutes=20),
            status="published",
            currency=body.currency,
            layout={
                "screening_format": body.format,
                "language": body.language,
                "room": body.room,
                "cinema": body.cinema,
                "city": body.city,
            },
            created_by=user.id,
        )
        db.add(ev)
        db.flush()
        categories = [
            PriceCategory(
                event_id=ev.id,
                key=tier,
                name=tier.replace("_", " ").title(),
                price_cents=body.price_cents,
                color="#E9A13B" if i == 0 else "#6FA8A0",
                sort_order=i,
            )
            for i, tier in enumerate(tiers_in_venue)
        ]
        db.add_all(categories)
        db.flush()
        create_inventory(db, event_id=ev.id, venue_config=venue.config, event_layout={}, price_categories=categories)
        event_id = ev.id
        screening_snapshot = {
            "venue_id": venue.id,
            "venue_slug": venue.slug,
            "venue_name": venue.name,
            "city": body.city,
            "cinema": body.cinema,
            "room": body.room,
            "format": body.format,
            "language": body.language,
            "starts": start.isoformat() + "Z",
            "duration": duration,
            "price_cents": body.price_cents,
            "currency": body.currency,
        }

    event = Screening(
        film=slug,
        owner=user.id,
        cinema=body.cinema,
        room=body.room,
        city=body.city,
        starts=start,
        event_id=event_id,
        venue_id=venue_id,
        price_cents=body.price_cents,
        screening_snapshot=screening_snapshot,
        details={
            **body.model_dump(exclude={"starts", "city", "cinema", "room", "venue_id", "price_cents", "currency", "create_bookable_event"}),
            "duration": duration,
            "currency": body.currency,
        },
    )
    db.add(event)
    db.commit()
    return {
        "id": event.id,
        "event_id": event.event_id,
        "event_slug": ev_slug if event.event_id else None,
        "bookable": bool(event.event_id),
    }


@router.get("/screenings/{show_id}")
def get_screening(show_id: int, db: Session = DB):
    s = db.get(Screening, show_id)
    if s is None:
        raise HTTPException(404, "Screening unavailable")
    linked = db.get(Event, s.event_id) if s.event_id else None
    return dict(
        id=s.id,
        slug=s.film,
        city=s.city,
        cinema=s.cinema,
        room=s.room,
        starts=s.starts.isoformat() + "Z",
        event_id=s.event_id,
        event_slug=linked.slug if linked else None,
        venue_id=s.venue_id,
        price_cents=s.price_cents,
        bookable=bool(s.event_id and linked and linked.status == "published"),
        screening_snapshot=s.screening_snapshot,
        **s.details,
    )


@router.delete("/showtimes/{show_id}", dependencies=[admin])
def withdraw(show_id: int, user=admin, db: Session = DB):
    from ..models import PaymentIntent, Reservation, Seat

    screening = db.execute(select(Screening).where(Screening.id == show_id).with_for_update()).scalar_one_or_none()
    if screening is None:
        raise HTTPException(404, "Screening unavailable")
    ev_cancelled_id: int | None = None
    released_seat_ids: list[int] = []
    if screening.event_id is not None:
        ev = db.execute(select(Event).where(Event.id == screening.event_id).with_for_update()).scalar_one_or_none()
        confirmed = db.scalar(
            select(func.count(Booking.id)).where(
                Booking.event_id == screening.event_id,
                Booking.status == "confirmed",
            )
        ) or 0
        if confirmed > 0:
            raise HTTPException(409, "Cannot withdraw a screening with confirmed bookings")
        active_intents = db.scalar(
            select(func.count(PaymentIntent.id)).where(
                PaymentIntent.event_id == screening.event_id,
                PaymentIntent.status.in_(("pending", "authorized", "succeeded", "refund_pending")),
            )
        ) or 0
        if active_intents > 0:
            raise HTTPException(409, "Cannot withdraw a screening with pending or completed payment intents")
        if ev is not None:
            now = utcnow()
            active_res = list(
                db.scalars(
                    select(Reservation)
                    .where(Reservation.event_id == ev.id, Reservation.status == "active")
                    .with_for_update()
                )
            )
            seat_ids = [r.seat_id for r in active_res]
            for r in active_res:
                r.status = "released"
                r.updated_at = now
            if seat_ids:
                released_seat_ids = list(seat_ids)
                for seat in db.scalars(select(Seat).where(Seat.id.in_(seat_ids)).with_for_update()):
                    if seat.status == "reserved":
                        seat.status = "available"
                        seat.updated_at = now
            ev.status = "cancelled"
            ev.inventory_version = (ev.inventory_version or 1) + 1
            ev.updated_at = now
            ev_cancelled_id = ev.id
    record_audit(
        db,
        action="screening.withdrawn",
        entity_type="screening",
        entity_id=show_id,
        actor_user_id=user.id,
        details={"film": screening.film, "event_id": screening.event_id},
    )
    db.execute(delete(Screening).where(Screening.id == show_id))
    db.commit()
    if ev_cancelled_id is not None and released_seat_ids:
        from ..realtime import manager, seat_update_message
        manager.notify(ev_cancelled_id, seat_update_message([(sid, "available") for sid in released_seat_ids]))
    return {"removed": show_id, "event_cancelled": screening.event_id is not None}


def listings(db):
    rows = list(
        db.scalars(
            select(Screening)
            .where(Screening.starts > utcnow())
            .order_by(Screening.starts)
        )
    )
    event_ids = [s.event_id for s in rows if s.event_id]
    event_map = (
        {e.id: e for e in db.scalars(select(Event).where(Event.id.in_(event_ids)))}
        if event_ids
        else {}
    )
    return [
        dict(
            id=s.id,
            slug=s.film,
            city=s.city,
            cinema=s.cinema,
            room=s.room,
            starts=s.starts.isoformat() + "Z",
            event_id=s.event_id,
            event_slug=event_map[s.event_id].slug if s.event_id in event_map else None,
            venue_id=s.venue_id,
            price_cents=s.price_cents,
            bookable=bool(s.event_id in event_map and event_map[s.event_id].status == "published"),
            screening_snapshot=s.screening_snapshot,
            **s.details,
        )
        for s in rows
    ]


@router.get("/showtimes")
def shows(db: Session = DB):
    return listings(db)


@router.get("/movies")
def catalogue(db: Session = DB, user=Depends(get_optional_user)):
    ratings = {}
    for slug, stars in db.execute(
        select(Review.film, Review.stars).where(Review.hidden.is_(False))
    ):
        ratings.setdefault(slug, []).append(stars)
    saved = (
        set(db.scalars(select(SavedFilm.film).where(SavedFilm.viewer == user.id)))
        if user
        else set()
    )
    films = []
    for m in db.scalars(select(Film).order_by(Film.release.desc(), Film.slug)):
        votes = ratings.get(m.slug, [])
        films.append(
            dict(
                **public(m),
                count=len(votes),
                average=round(sum(votes) / len(votes), 1) if votes else None,
                histogram=Counter(votes),
                saved=m.slug in saved,
            )
        )
    return {"films": films, "shows": listings(db)}


@router.get("/movies/{slug}")
def detail(slug: str, db: Session = DB, user=Depends(get_optional_user)):
    item = film(db, slug)
    staff = user and user.role == "admin"
    results = []
    entries = db.execute(
        select(Review, User.display_name)
        .join(User, User.id == Review.author)
        .where(Review.film == slug)
        .order_by(Review.created.desc())
    )
    for rev, name in entries:
        if rev.hidden and not staff:
            continue
        votes = db.scalars(select(Feedback).where(Feedback.review == rev.id)).all()
        results.append(
            dict(
                id=rev.id,
                stars=rev.stars,
                body=rev.body,
                name=name,
                hidden=rev.hidden,
                mine=bool(user and user.id == rev.author),
                created=rev.created.isoformat() + "Z",
                helpful=sum(v.kind == "helpful" for v in votes),
                reports=sum(v.kind == "report" for v in votes) if staff else None,
            )
        )
    return {**public(item), "reviews": results}


@router.put("/movies/{slug}/saved")
def toggle(slug: str, user=member, db: Session = DB):
    film(db, slug)
    old = db.get(SavedFilm, (slug, user.id))
    if old:
        db.delete(old)
    else:
        db.execute(
            insert(SavedFilm).values(film=slug, viewer=user.id).on_conflict_do_nothing()
        )
    db.commit()
    return {"saved": not old}


@router.put("/movies/{slug}/review", dependencies=[limited])
def review(slug: str, body: Opinion, user=member, db: Session = DB):
    film(db, slug)
    data = {"stars": body.stars, "body": body.body.strip()}
    stmt = insert(Review).values(author=user.id, film=slug, **data)
    result = db.execute(
        stmt.on_conflict_do_update(
            index_elements=["film", "author"], set_=data, where=Review.hidden.is_(False)
        )
    )
    if not result.rowcount:
        raise HTTPException(409, "Review is under moderation")
    db.commit()
    return {"saved": True}


@router.delete("/movies/{slug}/review")
def remove(slug: str, user=member, db: Session = DB):
    db.execute(delete(Review).where(Review.author == user.id, Review.film == slug))
    db.commit()
    return {"removed": True}


@router.post("/reviews/{rid}/{kind}", dependencies=[limited])
def feedback(rid: int, kind: str, user=member, db: Session = DB):
    rev = db.get(Review, rid)
    if not rev:
        raise HTTPException(404, "Review unavailable")
    if kind in ("hide", "restore"):
        if user.role != "admin":
            raise HTTPException(403, "Admin only")
        rev.hidden = kind == "hide"
    elif kind in ("helpful", "report") and not rev.hidden and rev.author != user.id:
        db.execute(
            insert(Feedback)
            .values(review=rid, viewer=user.id, kind=kind)
            .on_conflict_do_nothing()
        )
    else:
        raise HTTPException(422, "Invalid review action")
    db.commit()
    return {"saved": True}
