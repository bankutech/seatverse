from __future__ import annotations

import asyncio
import re
import threading
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from datetime import timedelta

from sqlalchemy import func, select, update

from app.database import SessionLocal
from app.models import AuditLog, Booking, BookingSeat, Event, Reservation, Seat, User, utcnow
from app.security import hash_password
from app.payments import DemoPaymentGateway
from app.services.booking import BookingError, confirm_booking, release_reservation, reserve_seats
from conftest import create_event, create_venue, decode_seats


def _available(seats: list[dict], count: int) -> list[dict]:
    return [seat for seat in seats if seat["status"] == "available"][:count]


def _seat_statuses(client, event_id: int) -> dict[int, str]:
    payload = client.get(f"/api/events/{event_id}/seats").json()
    return {seat["id"]: seat["status"] for seat in decode_seats(payload)}


def test_full_booking_flow(client, attendee, attendee_two, tiny_event):
    event_id = tiny_event["event"]["id"]
    chosen = _available(tiny_event["seats"], 2)
    seat_ids = [seat["id"] for seat in chosen]

    hold = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": seat_ids}, headers=attendee["headers"])
    assert hold.status_code == 201, hold.text
    hold_body = hold.json()
    assert len(hold_body["reservations"]) == 2
    reservation_ids = [item["id"] for item in hold_body["reservations"]]
    assert all(item["status"] == "active" for item in hold_body["reservations"])

    statuses = _seat_statuses(client, event_id)
    assert all(statuses[seat_id] == "reserved" for seat_id in seat_ids)

    # A second customer cannot hold the same seats while the first holds them
    conflict = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": seat_ids}, headers=attendee_two["headers"])
    assert conflict.status_code == 409
    assert conflict.json()["detail"]["code"] == "seats_unavailable"
    assert sorted(conflict.json()["detail"]["seat_ids"]) == sorted(seat_ids)

    # Another customer also cannot book someone else's reservation
    stolen = client.post("/api/bookings", json={"reservation_ids": reservation_ids}, headers=attendee_two["headers"])
    assert stolen.status_code == 404

    booking = client.post("/api/bookings", json={"reservation_ids": reservation_ids}, headers=attendee["headers"])
    assert booking.status_code == 201, booking.text
    body = booking.json()
    assert re.fullmatch(r"SV-[A-Z2-9]{8}", body["reference"])
    assert body["status"] == "confirmed"
    assert body["total_cents"] == 10000
    assert body["subtotal_cents"] == 10000
    assert body["payment_provider"] == "demo"
    assert len(body["seats"]) == 2
    assert body["event"]["id"] == event_id
    assert body["event"]["venue"]["slug"] == "test-hall"

    statuses = _seat_statuses(client, event_id)
    assert all(statuses[seat_id] == "sold" for seat_id in seat_ids)

    # Idempotency: converting the same reservations again must fail, never double-book
    again = client.post("/api/bookings", json={"reservation_ids": reservation_ids}, headers=attendee["headers"])
    assert again.status_code == 409
    assert again.json()["detail"]["code"] == "reservation_expired"

    history = client.get("/api/me/bookings", headers=attendee["headers"])
    assert history.status_code == 200
    assert [item["reference"] for item in history.json()] == [body["reference"]]

    fetched = client.get(f"/api/bookings/{body['reference']}", headers=attendee["headers"])
    assert fetched.status_code == 200
    assert fetched.json()["reference"] == body["reference"]
    assert client.get(f"/api/bookings/{body['reference']}", headers=attendee_two["headers"]).status_code == 404
    assert client.get(f"/api/bookings/{body['reference']}").status_code == 401

    with SessionLocal() as session:
        assert session.execute(select(func.count(Booking.id))).scalar_one() == 1
        assert session.execute(select(func.count(BookingSeat.id))).scalar_one() == 2
        sold = session.execute(select(func.count(Seat.id)).where(Seat.event_id == event_id, Seat.status == "sold")).scalar_one()
        assert sold == 2
        actions = set(session.execute(select(AuditLog.action)).scalars().all())
        assert {"reservation.created", "booking.confirmed"} <= actions


def test_release_reservation_frees_the_seat(client, attendee, tiny_event):
    event_id = tiny_event["event"]["id"]
    seat_id = _available(tiny_event["seats"], 1)[0]["id"]
    hold = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": [seat_id]}, headers=attendee["headers"])
    reservation_id = hold.json()["reservations"][0]["id"]
    assert _seat_statuses(client, event_id)[seat_id] == "reserved"

    released = client.delete(f"/api/reservations/{reservation_id}", headers=attendee["headers"])
    assert released.status_code == 204
    assert _seat_statuses(client, event_id)[seat_id] == "available"

    # Releasing again is harmless and does not touch a sold seat
    assert client.delete(f"/api/reservations/{reservation_id}", headers=attendee["headers"]).status_code == 204

    hold = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": [seat_id]}, headers=attendee["headers"])
    reservation_id = hold.json()["reservations"][0]["id"]
    assert client.post("/api/bookings", json={"reservation_ids": [reservation_id]}, headers=attendee["headers"]).status_code == 201
    late_release = client.delete(f"/api/reservations/{reservation_id}", headers=attendee["headers"])
    assert late_release.status_code == 409
    assert _seat_statuses(client, event_id)[seat_id] == "sold"


def test_release_cannot_overwrite_concurrently_confirmed_reservation(client, attendee, tiny_event):
    import pytest

    event_id = tiny_event["event"]["id"]
    seat_id = _available(tiny_event["seats"], 1)[0]["id"]
    user_id = attendee["user"]["id"]
    response = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": [seat_id]}, headers=attendee["headers"])
    assert response.status_code == 201
    reservation_id = response.json()["reservations"][0]["id"]
    locked = threading.Event()
    proceed = threading.Event()
    releasing = threading.Event()

    class ControlledDemoGateway(DemoPaymentGateway):
        def charge(self, request):
            locked.set()
            assert proceed.wait(10)
            return super().charge(request)

    def confirm():
        with SessionLocal() as session:
            return confirm_booking(session, user_id=user_id, reservation_ids=[reservation_id], gateway=ControlledDemoGateway()).id

    def release():
        with SessionLocal() as session:
            releasing.set()
            try:
                release_reservation(session, user_id=user_id, reservation_id=reservation_id)
                return "released"
            except BookingError as error:
                return error.code

    with ThreadPoolExecutor(max_workers=2) as pool:
        confirmation = pool.submit(confirm)
        assert locked.wait(10)
        releasing_job = pool.submit(release)
        assert releasing.wait(5)
        try:
            with pytest.raises(TimeoutError):
                releasing_job.result(timeout=0.2)
        finally:
            proceed.set()
        booking_id = confirmation.result(timeout=10)
        assert releasing_job.result(timeout=10) == "reservation_converted"

    with SessionLocal() as session:
        assert session.get(Reservation, reservation_id).status == "converted"
        assert session.get(Seat, seat_id).status == "sold"
        assert session.get(Booking, booking_id).status == "confirmed"


def test_foreign_and_unknown_reservations_are_protected(client, attendee, attendee_two, tiny_event):
    event_id = tiny_event["event"]["id"]
    seat_id = _available(tiny_event["seats"], 1)[0]["id"]
    hold = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": [seat_id]}, headers=attendee["headers"])
    reservation_id = hold.json()["reservations"][0]["id"]
    assert client.delete(f"/api/reservations/{reservation_id}", headers=attendee_two["headers"]).status_code == 404
    assert client.post("/api/bookings", json={"reservation_ids": [999999]}, headers=attendee["headers"]).status_code == 404


def test_expired_reservation_is_released_and_cannot_be_booked(client, attendee, tiny_event):
    event_id = tiny_event["event"]["id"]
    seat_id = _available(tiny_event["seats"], 1)[0]["id"]
    hold = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": [seat_id]}, headers=attendee["headers"])
    reservation_id = hold.json()["reservations"][0]["id"]

    with SessionLocal() as session:
        session.execute(
            update(Reservation).where(Reservation.id == reservation_id).values(expires_at=utcnow() - timedelta(seconds=5))
        )
        session.commit()

    expired = client.post("/api/bookings", json={"reservation_ids": [reservation_id]}, headers=attendee["headers"])
    assert expired.status_code == 409
    assert expired.json()["detail"]["code"] == "reservation_expired"
    assert _seat_statuses(client, event_id)[seat_id] == "available"

    with SessionLocal() as session:
        reservation = session.get(Reservation, reservation_id)
        assert reservation.status == "expired"
        assert session.get(Seat, seat_id).status == "available"
        assert session.execute(select(func.count(Booking.id))).scalar_one() == 0

    # The seat can be held again by another customer
    rehold = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": [seat_id]}, headers=attendee["headers"])
    assert rehold.status_code == 201


def test_expiry_sweeper_function_releases_seats(tiny_event, attendee):
    from app.main import _expire_once

    event_id = tiny_event["event"]["id"]
    seat = _available(tiny_event["seats"], 1)[0]
    with SessionLocal() as session:
        reservation = Reservation(
            event_id=event_id,
            user_id=attendee["user"]["id"],
            seat_id=seat["id"],
            status="active",
            expires_at=utcnow() - timedelta(seconds=1),
        )
        session.add(reservation)
        session.execute(update(Seat).where(Seat.id == seat["id"]).values(status="reserved"))
        session.commit()
        reservation_id = reservation.id

    changes = _expire_once()
    assert changes[event_id] == [(seat["id"], "available")]
    with SessionLocal() as session:
        assert session.get(Reservation, reservation_id).status == "expired"
        assert session.get(Seat, seat["id"]).status == "available"


def test_reservation_input_validation(client, attendee, tiny_event):
    event_id = tiny_event["event"]["id"]
    seats = _available(tiny_event["seats"], 11)
    ids = [seat["id"] for seat in seats]
    assert client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": []}, headers=attendee["headers"]).status_code == 422
    assert client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": ids[:2] + ids[:1]}, headers=attendee["headers"]).status_code == 422
    too_many = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": ids}, headers=attendee["headers"])
    assert too_many.status_code == 422
    assert client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": [999999]}, headers=attendee["headers"]).status_code == 404
    assert client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": "1,2"}, headers=attendee["headers"]).status_code == 422

    # Holding and booking 10 seats succeeds end-to-end
    hold_ten = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": ids[:10]}, headers=attendee["headers"])
    assert hold_ten.status_code == 201, hold_ten.text
    res_ids = [item["id"] for item in hold_ten.json()["reservations"]]
    assert len(res_ids) == 10
    book_ten = client.post("/api/bookings", json={"reservation_ids": res_ids}, headers=attendee["headers"])
    assert book_ten.status_code == 201, book_ten.text
    assert len(book_ten.json()["seats"]) == 10


def test_unavailable_seats_cannot_be_reserved(client, organizer, attendee):
    venue = create_venue(client, organizer, slug="held-hall")
    event = create_event(
        client,
        organizer,
        venue["id"],
        layout={"holdbacks": ["A-R01-S001"]},
    )
    seats = decode_seats(client.get(f"/api/events/{event['id']}/seats").json())
    held = next(seat for seat in seats if seat["code"] == "A-R01-S001")
    response = client.post(
        f"/api/events/{event['id']}/reservations", json={"seat_ids": [held["id"]]}, headers=attendee["headers"]
    )
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "seats_unavailable"


def test_reservation_batch_is_all_or_nothing(client, attendee, tiny_event):
    event_id = tiny_event["event"]["id"]
    first, second = _available(tiny_event["seats"], 2)
    with SessionLocal() as session:
        # A real sale bumps the event's inventory_version in the same transaction, which
        # invalidates the cached inventory body; do the same here.
        session.execute(update(Seat).where(Seat.id == second["id"]).values(status="sold"))
        session.execute(update(Event).where(Event.id == event_id).values(inventory_version=Event.inventory_version + 1))
        session.commit()
    response = client.post(
        f"/api/events/{event_id}/reservations",
        json={"seat_ids": [first["id"], second["id"]]},
        headers=attendee["headers"],
    )
    assert response.status_code == 409
    statuses = _seat_statuses(client, event_id)
    assert statuses[first["id"]] == "available"
    assert statuses[second["id"]] == "sold"


def test_concurrent_reservations_have_exactly_one_winner(tiny_event):
    """Eight customers race for the same seat through the service layer with separate DB sessions."""
    event_id = tiny_event["event"]["id"]
    seat_id = _available(tiny_event["seats"], 1)[0]["id"]

    with SessionLocal() as session:
        users = [
            User(email=f"racer{i}@example.com", password_hash=hash_password("password123"), display_name=f"Racer {i}")
            for i in range(8)
        ]
        session.add_all(users)
        session.commit()
        user_ids = [user.id for user in users]

    barrier = threading.Barrier(len(user_ids))
    outcomes: list[tuple[str, object]] = []

    def racer(user_id: int) -> tuple[str, object]:
        with SessionLocal() as session:
            barrier.wait()
            try:
                created, _ = reserve_seats(
                    session, event_id=event_id, user_id=user_id, seat_ids=[seat_id], ttl_seconds=60
                )
                return ("won", created[0].id)
            except BookingError as exc:
                return ("rejected", exc.code)

    with ThreadPoolExecutor(max_workers=len(user_ids)) as pool:
        outcomes = list(pool.map(racer, user_ids))

    winners = [outcome for outcome in outcomes if outcome[0] == "won"]
    rejected = [outcome for outcome in outcomes if outcome[0] == "rejected"]
    assert len(winners) == 1, outcomes
    assert len(rejected) == len(user_ids) - 1
    assert all(code == "seats_unavailable" for _, code in rejected)

    with SessionLocal() as session:
        active = session.execute(
            select(func.count(Reservation.id)).where(Reservation.seat_id == seat_id, Reservation.status == "active")
        ).scalar_one()
        assert active == 1
        assert session.get(Seat, seat_id).status == "reserved"


def test_concurrent_double_confirmation_creates_one_booking(client, attendee, tiny_event):
    event_id = tiny_event["event"]["id"]
    seat_id = _available(tiny_event["seats"], 1)[0]["id"]
    hold = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": [seat_id]}, headers=attendee["headers"])
    reservation_id = hold.json()["reservations"][0]["id"]

    from app.payments import get_gateway
    from app.services.booking import confirm_booking

    barrier = threading.Barrier(4)

    def confirm() -> str:
        with SessionLocal() as session:
            barrier.wait()
            try:
                confirm_booking(session, user_id=attendee["user"]["id"], reservation_ids=[reservation_id], gateway=get_gateway())
                return "ok"
            except BookingError as exc:
                return exc.code

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: confirm(), range(4)))
    assert results.count("ok") == 1, results
    with SessionLocal() as session:
        assert session.execute(select(func.count(Booking.id))).scalar_one() == 1
        assert session.execute(select(func.count(BookingSeat.id))).scalar_one() == 1
        assert session.get(Seat, seat_id).status == "sold"


def test_concurrent_overlapping_multi_seat_reservations_no_deadlock(tiny_event):
    """Overlapping multi-seat holds in opposite seat-ID order serialize cleanly without deadlocking."""
    event_id = tiny_event["event"]["id"]
    seat_ids = [seat["id"] for seat in _available(tiny_event["seats"], 4)]
    with SessionLocal() as session:
        u1 = User(email="overlap1@example.com", password_hash=hash_password("password123"), display_name="Overlap 1")
        u2 = User(email="overlap2@example.com", password_hash=hash_password("password123"), display_name="Overlap 2")
        session.add_all([u1, u2])
        session.commit()
        id1, id2 = u1.id, u2.id

    barrier = threading.Barrier(2)

    def attempt(user_id: int, batch: list[int]) -> tuple[str, object]:
        with SessionLocal() as session:
            barrier.wait()
            try:
                created, _ = reserve_seats(session, event_id=event_id, user_id=user_id, seat_ids=batch, ttl_seconds=60)
                return ("won", len(created))
            except BookingError as exc:
                return ("rejected", exc.code)

    with ThreadPoolExecutor(max_workers=2) as pool:
        fut1 = pool.submit(attempt, id1, [seat_ids[0], seat_ids[1], seat_ids[2]])
        fut2 = pool.submit(attempt, id2, [seat_ids[3], seat_ids[2], seat_ids[1], seat_ids[0]])
        outcomes = [fut1.result(), fut2.result()]

    winners = [o for o in outcomes if o[0] == "won"]
    rejected = [o for o in outcomes if o[0] == "rejected"]
    assert len(winners) == 1, outcomes
    assert len(rejected) == 1 and rejected[0][1] == "seats_unavailable"


def test_booking_cancellation_releases_seats_for_resale(client, attendee, attendee_two, tiny_event):
    event_id = tiny_event["event"]["id"]
    seat_ids = [seat["id"] for seat in _available(tiny_event["seats"], 2)]
    hold = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": seat_ids}, headers=attendee["headers"])
    assert hold.status_code == 201
    res_ids = [r["id"] for r in hold.json()["reservations"]]
    booking = client.post("/api/bookings", json={"reservation_ids": res_ids}, headers=attendee["headers"])
    assert booking.status_code == 201
    ref = booking.json()["reference"]

    cancelled = client.post(f"/api/bookings/{ref}/cancel", headers=attendee["headers"])
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    assert all(status == "available" for sid, status in _seat_statuses(client, event_id).items() if sid in seat_ids)

    # Another buyer can now hold and book the released seats cleanly
    rehold = client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": seat_ids}, headers=attendee_two["headers"])
    assert rehold.status_code == 201
    rebook = client.post(
        "/api/bookings",
        json={"reservation_ids": [r["id"] for r in rehold.json()["reservations"]]},
        headers=attendee_two["headers"],
    )
    assert rebook.status_code == 201
    assert rebook.json()["status"] == "confirmed"


def test_reservation_from_another_event_cannot_be_mixed(client, organizer, attendee, tiny_event):
    venue = create_venue(client, organizer, slug="second-hall")
    other_event = create_event(client, organizer, venue["id"], title="Other Night")
    seat_a = _available(tiny_event["seats"], 1)[0]["id"]
    hold_a = client.post(f"/api/events/{tiny_event['event']['id']}/reservations", json={"seat_ids": [seat_a]}, headers=attendee["headers"])
    other_seats = decode_seats(client.get(f"/api/events/{other_event['id']}/seats").json())
    seat_b = _available(other_seats, 1)[0]["id"]
    hold_b = client.post(f"/api/events/{other_event['id']}/reservations", json={"seat_ids": [seat_b]}, headers=attendee["headers"])
    mixed = client.post(
        "/api/bookings",
        json={"reservation_ids": [hold_a.json()["reservations"][0]["id"], hold_b.json()["reservations"][0]["id"]]},
        headers=attendee["headers"],
    )
    assert mixed.status_code == 400
    assert mixed.json()["detail"]["code"] == "mixed_events"


def test_websocket_handshake_and_ping(client, tiny_event):
    event_id = tiny_event["event"]["id"]
    with client.websocket_connect(f"/api/ws/events/{event_id}") as ws:
        hello = ws.receive_json()
        assert hello["type"] == "hello"
        assert hello["event_id"] == event_id
        assert hello["on_sale"] is True
        assert hello["inventory_version"] == tiny_event["event"]["inventory_version"]
        ws.send_text("ping")
        assert ws.receive_json() == {"type": "pong"}


def test_connection_manager_broadcasts_only_to_room():
    from app.realtime import ConnectionManager

    class FakeSocket:
        def __init__(self) -> None:
            self.sent: list[dict] = []

        async def accept(self) -> None:
            return None

        async def send_json(self, message: dict) -> None:
            self.sent.append(message)

    async def scenario() -> None:
        manager = ConnectionManager()
        a, b, other = FakeSocket(), FakeSocket(), FakeSocket()
        await manager.connect(1, a)  # type: ignore[arg-type]
        await manager.connect(1, b)  # type: ignore[arg-type]
        await manager.connect(2, other)  # type: ignore[arg-type]
        assert manager.connection_count(1) == 2
        await manager.broadcast(1, {"type": "seat_update", "changes": []})
        assert len(a.sent) == 1 and len(b.sent) == 1 and len(other.sent) == 0
        await manager.disconnect(1, a)  # type: ignore[arg-type]
        await manager.broadcast(1, {"type": "seat_update", "changes": []})
        assert len(a.sent) == 1 and len(b.sent) == 2

    asyncio.run(scenario())
