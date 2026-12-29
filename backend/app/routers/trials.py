"""Server timed practice sessions. No foreign key or write access to ticket inventory."""

import json
import secrets
from datetime import timedelta
from functools import lru_cache
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select, text, delete
from sqlalchemy.orm import Session
from ..cinema_models import Trial
from ..models import utcnow
from ..config import get_settings
from ..database import get_db
from ..deps import get_optional_user, require_admin
from ..rate_limit import rate_limit
from ..geometry import (
    parse_venue_config,
    generate_layout,
    evaluate_sightline,
    viewing_targets,
)
from ..geometry.sightlines import SightlineIndex, obstruction_list

router = APIRouter(prefix="/practice", tags=["simulation"])
ROOMS = {
    r["key"]: r
    for r in json.loads(
        (Path(__file__).parents[1] / "reference_rooms.json").read_text("utf8")
    )
}
PRICES = {"standard": 18000, "premium": 26000, "recliner": 39000, "vip": 52000}
limit = Depends(rate_limit("practice", "booking_rate_limit_per_minute"))


@lru_cache(maxsize=6)
def room(key):
    if key not in ROOMS:
        raise HTTPException(404, "Unknown reference auditorium")
    config = parse_venue_config(ROOMS[key]["config"])
    seats = generate_layout(config).seats
    targets = viewing_targets(config)
    boxes = SightlineIndex(seats, obstruction_list(config))
    result = []
    for i, s in enumerate(seats):
        result.append(
            dict(
                id=i + 1,
                code=s["code"],
                section=s["section_code"],
                sectionName=s["section_name"],
                level=s["level_id"],
                row=s["row_index"],
                rowLabel=s["row_label"],
                number=s["seat_number"],
                x=s["x"],
                y=s["y"],
                z=s["z"],
                elevation=s["y"],
                rotY=s["rot_y"],
                priceKey=s["tier"],
                priceCents=PRICES[s["tier"]],
                tier=s["tier"],
                accessible=s["accessible"],
                status="available",
                sightline=evaluate_sightline(s, targets, boxes),
            )
        )
    return dict(config=config.model_dump(), seats=result)


def actor(
    request: Request,
    response: Response,
    shared: bool = False,
    user=Depends(get_optional_user),
):
    if (
        request.method != "GET"
        and request.headers.get("x-requested-with") != "SeatVerse"
    ):
        raise HTTPException(403, "Use the SeatVerse app")
    if shared:
        if not user or user.role != "admin":
            raise HTTPException(403, "Shared testing requires staff authorization")
        return "admin-" + str(user.id), "staff"
    token = request.cookies.get("sv_trial")
    if not token or len(token) != 43 or not token.isascii():
        token = secrets.token_urlsafe(32)
        response.set_cookie(
            "sv_trial",
            token,
            httponly=True,
            secure=get_settings().is_production,
            samesite="strict",
            path="/api/practice",
        )
    return token, token


def receipt(t):
    return dict(
        reference=t.reference,
        ids=t.selection,
        amount=t.amount,
        expires=t.expires.isoformat() + "Z",
        state=t.state,
        room=t.room,
    )


def active(db, scope, key):
    return db.scalars(
        select(Trial).where(
            Trial.scope == scope,
            Trial.room == key,
            Trial.expires > utcnow(),
            Trial.state.in_(["held", "complete"]),
        )
    ).all()


@router.get("/{key}")
def snapshot(key: str, identity=Depends(actor), db: Session = Depends(get_db)):
    who, scope = identity
    data = room(key)
    busy, mine = {}, None
    for t in active(db, scope, key):
        if t.actor == who and t.state == "held":
            mine = receipt(t)
        if t.actor != who or t.state == "complete":
            busy.update(
                {i: "reserved" if t.state == "held" else "sold" for i in t.selection}
            )
    return {
        **data,
        "busy": busy,
        "mine": mine,
        "limit": get_settings().max_seats_per_booking,
    }


class Selection(BaseModel):
    ids: list[int] = Field(min_length=1, max_length=10)


@router.post("/{key}/hold", dependencies=[limit])
def hold(
    key: str, body: Selection, identity=Depends(actor), db: Session = Depends(get_db)
):
    who, scope = identity
    seats = room(key)["seats"]
    ids = sorted(set(body.ids))
    if (
        len(ids) != len(body.ids)
        or len(ids) > get_settings().max_seats_per_booking
        or ids[0] < 1
        or ids[-1] > len(seats)
    ):
        raise HTTPException(422, "Check seat selection")
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:name))"),
        {"name": scope + ":" + key},
    )
    db.execute(delete(Trial).where(Trial.expires <= utcnow()))
    for t in active(db, scope, key):
        if t.actor == who and t.state == "held" and t.selection == ids:
            return receipt(t)
        if set(ids).intersection(t.selection) or (t.actor == who and t.state == "held"):
            raise HTTPException(409, "Seats changed. Refresh and choose again.")
    t = Trial(
        reference="DEMO-" + secrets.token_hex(12),
        scope=scope,
        actor=who,
        room=key,
        selection=ids,
        amount=sum(seats[i - 1]["priceCents"] for i in ids),
        state="held",
        expires=utcnow() + timedelta(seconds=get_settings().reservation_ttl_seconds),
    )
    db.add(t)
    db.commit()
    return receipt(t)


@router.post("/{key}/{reference}/{action}", dependencies=[limit])
def finish(
    key: str,
    reference: str,
    action: str,
    identity=Depends(actor),
    db: Session = Depends(get_db),
):
    who, scope = identity
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:name))"),
        {"name": scope + ":" + key},
    )
    t = db.get(Trial, reference, with_for_update=True)
    if not t or (t.scope, t.actor, t.room) != (scope, who, key):
        raise HTTPException(404, "Unknown demo reference")
    if t.expires <= utcnow():
        raise HTTPException(410, "Demo hold expired")
    if action == "confirm" and t.state == "complete":
        return receipt(t)
    if t.state != "held" or action not in ("confirm", "release", "decline"):
        raise HTTPException(409, "Demo hold is closed")
    t.state = {"confirm": "complete", "release": "released", "decline": "declined"}[
        action
    ]
    if action == "confirm":
        t.expires = utcnow() + timedelta(minutes=15)
    db.commit()
    return receipt(t)


@router.delete("/{key}/shared", dependencies=[Depends(require_admin)])
def reset(key: str, db: Session = Depends(get_db)):
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:name))"), {"name": "staff:" + key}
    )
    db.execute(delete(Trial).where(Trial.scope == "staff", Trial.room == key))
    db.commit()
    return {"reset": True}
