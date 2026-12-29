from __future__ import annotations

import json
import pytest
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update

from app.config import get_settings, reset_settings_cache
from app.database import SessionLocal
from app.models import Booking, Reservation, Seat, User, utcnow
from app.services.payment_flow import WEBHOOK_SIGNATURE_HEADER, compute_webhook_signature

from conftest import create_event, create_venue, decode_seats


def _future_ist(hours: int = 48) -> str:
    dt = datetime.now(timezone(timedelta(hours=5, minutes=30))) + timedelta(hours=hours)
    return dt.replace(microsecond=0).isoformat()


def _seed_movie(client, admin):
    res = client.put(
        "/api/movies/monsoon-express",
        headers=admin["headers"],
        json={
            "title": "Monsoon Express",
            "language": "Hindi",
            "origin": "IN",
            "release": "2026-01-10",
            "genre": "Drama",
            "director": "A. Sen",
            "cast": "R. Rao",
            "synopsis": "Test screening fixture.",
            "source": "SeatVerse test fixture",
            "minutes": 120,
        },
    )
    assert res.status_code == 200, res.text


def _make_admin(client):
    reg = client.post(
        "/api/auth/register",
        json={"email": "admin-scr@seatverse.dev", "password": "password1234", "display_name": "Admin"},
    )
    assert reg.status_code == 201, reg.text
    with SessionLocal() as db:
        user = db.get(User, reg.json()["user"]["id"])
        user.role = "admin"
        db.commit()
    login = client.post("/api/auth/login", json={"email": "admin-scr@seatverse.dev", "password": "password1234"})
    assert login.status_code == 200
    return {"headers": {"Authorization": f"Bearer {login.json()['access_token']}"}}


def test_authoritative_screenings_independent_inventory_and_mixed_event_guards(client, organizer, attendee):
    admin = _make_admin(client)
    _seed_movie(client, admin)
    venue = create_venue(client, organizer, slug="auth-screen-hall")

    s1 = client.post(
        "/api/movies/monsoon-express/showtimes",
        headers=admin["headers"],
        json={
            "cinema": "Metro One",
            "city": "Kolkata",
            "room": "Audi 1",
            "starts": _future_ist(30),
            "language": "Hindi",
            "format": "standard",
            "address": "1 Park St",
            "venue_id": venue["id"],
            "price_cents": 25000,
            "currency": "INR",
            "create_bookable_event": True,
        },
    )
    assert s1.status_code == 200, s1.text
    b1 = s1.json()
    assert b1["bookable"] is True
    assert b1["event_id"] is not None
    assert b1["event_slug"].startswith("scr-monsoon-express-")
    public_venue = client.get("/api/events/" + b1["event_slug"]).json()["venue"]
    assert (public_venue["name"], public_venue["city"]) == ("Metro One", "Kolkata")

    # Case-insensitive overlap in same room rejected
    overlap = client.post(
        "/api/movies/monsoon-express/showtimes",
        headers=admin["headers"],
        json={
            "cinema": "metro one",
            "city": "kolkata",
            "room": "audi 1",
            "starts": _future_ist(31),
            "language": "Hindi",
            "format": "standard",
            "address": "1 Park St",
            "venue_id": venue["id"],
            "price_cents": 25000,
            "currency": "INR",
            "create_bookable_event": True,
        },
    )
    assert overlap.status_code == 409

    # Second screening in Audi 2 gets its own independent Event & inventory
    s2 = client.post(
        "/api/movies/monsoon-express/showtimes",
        headers=admin["headers"],
        json={
            "cinema": "Metro One",
            "city": "Kolkata",
            "room": "Audi 2",
            "starts": _future_ist(30),
            "language": "Hindi",
            "format": "imax",
            "address": "1 Park St",
            "venue_id": venue["id"],
            "price_cents": 45000,
            "currency": "INR",
            "create_bookable_event": True,
        },
    )
    assert s2.status_code == 200, s2.text
    b2 = s2.json()
    assert b2["event_id"] != b1["event_id"]

    # Non-bookable partner listing remains distinct
    partner = client.post(
        "/api/movies/monsoon-express/showtimes",
        headers=admin["headers"],
        json={
            "cinema": "Partner Hall",
            "city": "Mumbai",
            "room": "Screen 3",
            "starts": _future_ist(36),
            "language": "Hindi",
            "format": "standard",
            "address": "2 Marine Dr",
            "link": "https://in.bookmyshow.com/example",
        },
    )
    assert partner.status_code == 200
    assert partner.json()["bookable"] is False

    seats1 = decode_seats(client.get(f"/api/events/{b1['event_id']}/seats").json())
    seats2 = decode_seats(client.get(f"/api/events/{b2['event_id']}/seats").json())
    same_code_1 = next(s for s in seats1 if s["code"] == "A-R01-S001")
    same_code_2 = next(s for s in seats2 if s["code"] == "A-R01-S001")
    assert same_code_1["id"] != same_code_2["id"]

    # Mixed seat IDs rejected
    mixed = client.post(
        f"/api/events/{b1['event_id']}/reservations",
        headers=attendee["headers"],
        json={"seat_ids": [same_code_1["id"], same_code_2["id"]]},
    )
    assert mixed.status_code == 404

    # Same seat code can be held and booked independently on both screenings
    r1 = client.post(
        f"/api/events/{b1['event_id']}/reservations",
        headers=attendee["headers"],
        json={"seat_ids": [same_code_1["id"]]},
    )
    r2 = client.post(
        f"/api/events/{b2['event_id']}/reservations",
        headers=attendee["headers"],
        json={"seat_ids": [same_code_2["id"]]},
    )
    assert r1.status_code == 201 and r2.status_code == 201

    # Mixed reservation IDs across screenings rejected at booking
    res1_id = r1.json()["reservations"][0]["id"]
    res2_id = r2.json()["reservations"][0]["id"]
    mixed_book = client.post(
        "/api/bookings",
        headers=attendee["headers"],
        json={"reservation_ids": [res1_id, res2_id]},
    )
    assert mixed_book.status_code == 400

    # Confirm screening 1 booking, then withdrawing screening 1 must fail (409)
    bk1 = client.post("/api/bookings", headers=attendee["headers"], json={"reservation_ids": [res1_id]})
    assert bk1.status_code == 201
    assert client.delete(f"/api/showtimes/{b1['id']}", headers=admin["headers"]).status_code == 409

    # Screening detail exposes immutable snapshot and event linkage
    detail = client.get(f"/api/screenings/{b1['id']}").json()
    assert detail["bookable"] is True
    assert detail["event_slug"] == b1["event_slug"]
    assert detail["screening_snapshot"]["price_cents"] == 25000


@pytest.mark.parametrize("via_callback", [False, True])
def test_payment_intent_webhook_replay_and_refund_state_machine(via_callback, client, organizer, attendee, attendee_two, monkeypatch):
    monkeypatch.setenv("PAYMENT_WEBHOOK_SECRET", "whsec_test_secret_123456")
    reset_settings_cache()
    try:
        venue = create_venue(client, organizer, slug="pay-hall")
        event = create_event(client, organizer, venue["id"])
        seats = decode_seats(client.get(f"/api/events/{event['id']}/seats").json())
        target = seats[0]

        hold = client.post(
            f"/api/events/{event['id']}/reservations",
            headers=attendee["headers"],
            json={"seat_ids": [target["id"]]},
        )
        assert hold.status_code == 201
        res_id = hold.json()["reservations"][0]["id"]

        # Create pending intent (idempotent)
        p1 = client.post(
            "/api/payments/intents",
            headers={**attendee["headers"], "Idempotency-Key": "pi-key-1"},
            json={"reservation_ids": [res_id]},
        )
        p2 = client.post(
            "/api/payments/intents",
            headers={**attendee["headers"], "Idempotency-Key": "pi-key-1"},
            json={"reservation_ids": [res_id]},
        )
        assert p1.status_code == 201 and p2.status_code == 201
        assert p1.json()["intent_ref"] == p2.json()["intent_ref"]
        assert p1.json()["status"] == "pending"
        intent_ref = p1.json()["intent_ref"]

        # Cross-user access denied
        assert client.get(f"/api/payments/intents/{intent_ref}", headers=attendee_two["headers"]).status_code == 404
        assert client.post(f"/api/payments/intents/{intent_ref}/refund", headers=attendee_two["headers"]).status_code == 404

        # Invalid/missing webhook signature rejected (401)
        body_ok = json.dumps({"event_id": "wh_evt_1", "event_type": "payment.succeeded", "intent_ref": intent_ref}).encode()
        assert client.post("/api/payments/webhooks/demo", content=body_ok, headers={"Content-Type": "application/json"}).status_code == 401
        assert client.post(
            "/api/payments/webhooks/demo",
            content=body_ok,
            headers={"Content-Type": "application/json", WEBHOOK_SIGNATURE_HEADER: "deadbeef"},
        ).status_code == 401

        # Signed webhook confirms booking & sells seat
        sig = compute_webhook_signature("whsec_test_secret_123456", body_ok)
        wh1 = client.post(
            "/api/payments/webhooks/demo",
            content=body_ok,
            headers={"Content-Type": "application/json", WEBHOOK_SIGNATURE_HEADER: f"sha256={sig}"},
        )
        assert wh1.status_code == 200
        assert wh1.json()["status"] == "succeeded"
        assert wh1.json()["duplicate"] is False

        # Replayed webhook is deduplicated
        wh2 = client.post(
            "/api/payments/webhooks/demo",
            content=body_ok,
            headers={"Content-Type": "application/json", WEBHOOK_SIGNATURE_HEADER: sig},
        )
        assert wh2.status_code == 200
        assert wh2.json()["duplicate"] is True

        # Refund cancels booking and returns seat to available
        if via_callback:
            body = json.dumps(dict(json.loads(body_ok), event_id="refund_callback_1", event_type="payment.refunded")).encode()
            ref = client.post("/api/payments/webhooks/demo", content=body,
                              headers={WEBHOOK_SIGNATURE_HEADER: compute_webhook_signature(get_settings().payment_webhook_secret, body)})
        else:
            ref = client.post(f"/api/payments/intents/{intent_ref}/refund", headers=attendee["headers"])
        assert ref.status_code == 200
        assert ref.json()["status"] == "refunded"
        with SessionLocal() as db:
            seat = db.get(Seat, target["id"])
            assert seat.status == "available"
            bk = db.scalar(select(Booking).where(Booking.event_id == event["id"]))
            assert bk.status == "cancelled"
    finally:
        reset_settings_cache()


def test_late_authorization_triggers_auto_refund(client, organizer, attendee, monkeypatch):
    monkeypatch.setenv("PAYMENT_WEBHOOK_SECRET", "whsec_late_secret_987654")
    reset_settings_cache()
    try:
        venue = create_venue(client, organizer, slug="late-hall")
        event = create_event(client, organizer, venue["id"])
        seats = decode_seats(client.get(f"/api/events/{event['id']}/seats").json())
        target = seats[0]

        hold = client.post(
            f"/api/events/{event['id']}/reservations",
            headers=attendee["headers"],
            json={"seat_ids": [target["id"]]},
        )
        res_id = hold.json()["reservations"][0]["id"]
        pi = client.post(
            "/api/payments/intents",
            headers=attendee["headers"],
            json={"reservation_ids": [res_id]},
        )
        intent_ref = pi.json()["intent_ref"]

        # Simulate hold expiration before webhook arrives
        with SessionLocal() as db:
            db.execute(
                update(Reservation).where(Reservation.id == res_id).values(expires_at=utcnow() - timedelta(minutes=1))
            )
            db.commit()

        payload = json.dumps({"event_id": "wh_late_1", "event_type": "payment.succeeded", "intent_ref": intent_ref}).encode()
        sig = compute_webhook_signature("whsec_late_secret_987654", payload)
        wh = client.post(
            "/api/payments/webhooks/demo",
            content=payload,
            headers={"Content-Type": "application/json", WEBHOOK_SIGNATURE_HEADER: sig},
        )
        assert wh.status_code == 200
        assert wh.json()["status"] == "refunded"
        assert wh.json()["reason"] == "late_authorization_hold_expired"

        assert get_settings().payment_webhook_secret == "whsec_late_secret_987654"
    finally:
        reset_settings_cache()


def test_readiness_probe(client):
    res = client.get("/api/ready")
    assert res.status_code == 200
    body = res.json()
    assert body["ready"] is True
    assert body["database"] == "ok"
    assert body["payment_provider"] == "demo"


def test_screening_withdrawal_cancels_event_and_blocks_pending_payment(client, organizer, attendee):
    admin = _make_admin(client)
    _seed_movie(client, admin)
    venue = create_venue(client, organizer, slug="withdraw-hall")

    s = client.post(
        "/api/movies/monsoon-express/showtimes",
        headers=admin["headers"],
        json={
            "cinema": "Aurora Cinema",
            "city": "Pune",
            "room": "Audi 1",
            "starts": _future_ist(48),
            "language": "Hindi",
            "format": "standard",
            "address": "10 MG Rd",
            "venue_id": venue["id"],
            "price_cents": 30000,
            "currency": "INR",
            "create_bookable_event": True,
        },
    ).json()

    # Canonical whitespace/case overlap rejected
    dup = client.post(
        "/api/movies/monsoon-express/showtimes",
        headers=admin["headers"],
        json={
            "cinema": "  aurora   cinema ",
            "city": "PUNE",
            "room": "audi   1",
            "starts": _future_ist(49),
            "language": "Hindi",
            "format": "standard",
            "address": "10 MG Rd",
            "venue_id": venue["id"],
            "price_cents": 30000,
            "currency": "INR",
            "create_bookable_event": True,
        },
    )
    assert dup.status_code == 409

    seats = decode_seats(client.get(f"/api/events/{s['event_id']}/seats").json())
    hold = client.post(
        f"/api/events/{s['event_id']}/reservations",
        headers=attendee["headers"],
        json={"seat_ids": [seats[0]["id"]]},
    )
    assert hold.status_code == 201
    res_id = hold.json()["reservations"][0]["id"]

    # Create pending payment intent -> withdrawal must be blocked (409)
    pi = client.post("/api/payments/intents", headers=attendee["headers"], json={"reservation_ids": [res_id]})
    assert pi.status_code == 201
    assert client.delete(f"/api/showtimes/{s['id']}", headers=admin["headers"]).status_code == 409

    # Create a second screening with only an active hold (no payment intent) -> withdraw cancels event & releases hold
    s2 = client.post(
        "/api/movies/monsoon-express/showtimes",
        headers=admin["headers"],
        json={
            "cinema": "Aurora Cinema",
            "city": "Pune",
            "room": "Audi 2",
            "starts": _future_ist(48),
            "language": "Hindi",
            "format": "standard",
            "address": "10 MG Rd",
            "venue_id": venue["id"],
            "price_cents": 30000,
            "currency": "INR",
            "create_bookable_event": True,
        },
    ).json()
    seats2 = decode_seats(client.get(f"/api/events/{s2['event_id']}/seats").json())
    h2 = client.post(
        f"/api/events/{s2['event_id']}/reservations",
        headers=attendee["headers"],
        json={"seat_ids": [seats2[0]["id"]]},
    )
    assert h2.status_code == 201
    w2 = client.delete(f"/api/showtimes/{s2['id']}", headers=admin["headers"])
    assert w2.status_code == 200
    assert w2.json()["event_cancelled"] is True
    assert client.post(
        f"/api/events/{s2['event_id']}/reservations",
        headers=attendee["headers"],
        json={"seat_ids": [seats2[0]["id"]]},
    ).status_code == 409


def test_strict_payment_intent_and_webhook_guards(client, organizer, attendee, monkeypatch):
    import time

    secret = "whsec_strict_test_999"
    monkeypatch.setenv("PAYMENT_WEBHOOK_SECRET", secret)
    reset_settings_cache()
    try:
        venue = create_venue(client, organizer, slug="strict-hall")
        event = create_event(client, organizer, venue["id"])
        seats = decode_seats(client.get(f"/api/events/{event['id']}/seats").json())
        h1 = client.post(f"/api/events/{event['id']}/reservations", headers=attendee["headers"], json={"seat_ids": [seats[0]["id"]]})
        h2 = client.post(f"/api/events/{event['id']}/reservations", headers=attendee["headers"], json={"seat_ids": [seats[1]["id"]]})
        r1 = h1.json()["reservations"][0]["id"]
        r2 = h2.json()["reservations"][0]["id"]

        pi = client.post(
            "/api/payments/intents",
            headers={**attendee["headers"], "Idempotency-Key": "strict-key-1"},
            json={"reservation_ids": [r1]},
        )
        assert pi.status_code == 201
        ref = pi.json()["intent_ref"]
        amount = pi.json()["amount_cents"]
        currency = pi.json()["currency"]

        # Same key with different hold rejected (409)
        assert client.post(
            "/api/payments/intents",
            headers={**attendee["headers"], "Idempotency-Key": "strict-key-1"},
            json={"reservation_ids": [r2]},
        ).status_code == 409

        # Second active intent for same hold under different key rejected (409)
        assert client.post(
            "/api/payments/intents",
            headers={**attendee["headers"], "Idempotency-Key": "strict-key-2"},
            json={"reservation_ids": [r1]},
        ).status_code == 409

        def post_wh(provider: str, obj, ts: str | None = None):
            raw = json.dumps(obj).encode()
            hdrs = {"Content-Type": "application/json", WEBHOOK_SIGNATURE_HEADER: compute_webhook_signature(secret, raw)}
            if ts is not None:
                hdrs["X-SeatVerse-Timestamp"] = ts
            return client.post(f"/api/payments/webhooks/{provider}", content=raw, headers=hdrs)

        # Stale timestamp rejected (401)
        assert post_wh("demo", {"event_id": "e-stale", "event_type": "payment.succeeded", "intent_ref": ref}, ts=str(int(time.time()) - 600)).status_code == 401
        # Non-object JSON rejected (400)
        assert post_wh("demo", ["not", "an", "object"]).status_code == 400
        # Schema violation rejected (422)
        assert post_wh("demo", {"event_id": "e-bad", "event_type": "payment.unknown", "intent_ref": ref}).status_code == 422
        # Wrong provider rejected (409)
        assert post_wh("other", {"event_id": "e-prov", "event_type": "payment.succeeded", "intent_ref": ref}).status_code == 409
        # Mismatched amount/currency rejected (409)
        assert post_wh("demo", {"event_id": "e-amt", "event_type": "payment.succeeded", "intent_ref": ref, "amount_cents": amount + 1}).status_code == 409
        assert post_wh("demo", {"event_id": "e-cur", "event_type": "payment.succeeded", "intent_ref": ref, "currency": "EUR" if currency != "EUR" else "USD"}).status_code == 409

        # Valid success + altered duplicate event_id rejected (409)
        ok_wh = post_wh("demo", {"event_id": "e-ok-1", "event_type": "payment.succeeded", "intent_ref": ref, "amount_cents": amount, "currency": currency})
        assert ok_wh.status_code == 200 and ok_wh.json()["status"] == "succeeded"
        altered_dup = post_wh("demo", {"event_id": "e-ok-1", "event_type": "payment.failed", "intent_ref": ref})
        assert altered_dup.status_code == 409

        # Refund then replay late success -> stays refunded, no resurrected booking
        rf = client.post(f"/api/payments/intents/{ref}/refund", headers=attendee["headers"])
        assert rf.status_code == 200 and rf.json()["status"] == "refunded"
        late = post_wh("demo", {"event_id": "e-late-after-refund", "event_type": "payment.succeeded", "intent_ref": ref})
        assert late.status_code == 200 and late.json()["status"] == "refunded"
    finally:
        reset_settings_cache()
