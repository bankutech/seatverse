from __future__ import annotations

import json
import logging

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.config import Settings, get_settings
from app.database import SessionLocal
from app.logging_config import JsonLogFormatter, redact_headers
from app.main import app
from app.models import Booking, Reservation, RevokedToken
from app.routers import events as events_router
from app.routers.events import clear_inventory_cache
from conftest import decode_seats, promote, register_user


def test_cookie_auth_and_csrf_protection(client, tiny_event):
    register_user(client, "cookie-buyer@example.com", password="password123", name="Cookie Buyer")
    seat_id = tiny_event["seats"][0]["id"]
    event_id = tiny_event["event"]["id"]

    with TestClient(app, raise_server_exceptions=False) as cookie_client:
        login = cookie_client.post(
            "/api/auth/login",
            json={"email": "cookie-buyer@example.com", "password": "password123"},
        )
        assert login.status_code == 200
        set_cookie = login.headers.get("set-cookie", "")
        assert "sv_access_token=" in set_cookie
        assert "httponly" in set_cookie.lower()
        assert "samesite=lax" in set_cookie.lower()
        assert "path=/api" in set_cookie.lower()

        # Safe GET works via HttpOnly cookie without Authorization header or CSRF header
        me = cookie_client.get("/api/auth/me")
        assert me.status_code == 200
        assert me.json()["email"] == "cookie-buyer@example.com"

        # Cookie-authenticated write WITHOUT X-Requested-With or allowed Origin is rejected
        no_csrf = cookie_client.post(f"/api/events/{event_id}/reservations", json={"seat_ids": [seat_id]})
        assert no_csrf.status_code == 403
        assert no_csrf.json()["detail"]["code"] == "csrf_required"

        # Cookie-authenticated write with disallowed Origin is also rejected
        bad_origin = cookie_client.post(
            f"/api/events/{event_id}/reservations",
            json={"seat_ids": [seat_id]},
            headers={"Origin": "https://evil.example"},
        )
        assert bad_origin.status_code == 403
        assert bad_origin.json()["detail"]["code"] == "csrf_required"

        # Cookie-authenticated write WITH X-Requested-With passes CSRF and succeeds
        with_csrf = cookie_client.post(
            f"/api/events/{event_id}/reservations",
            json={"seat_ids": [seat_id]},
            headers={"X-Requested-With": "SeatVerse"},
        )
        assert with_csrf.status_code == 201
        res_id = with_csrf.json()["reservations"][0]["id"]

        # Cookie-authenticated write WITH configured Origin also passes CSRF
        release = cookie_client.delete(
            f"/api/reservations/{res_id}",
            headers={"Origin": "http://127.0.0.1:5173"},
        )
        assert release.status_code == 204


def test_logout_revokes_bearer_and_cookie_tokens(client):
    account = register_user(client, "logout-user@example.com", password="password123")

    # Bearer token works before logout
    assert client.get("/api/auth/me", headers=account["headers"]).status_code == 200

    # Logout revokes the Bearer token in DB
    out = client.post("/api/auth/logout", headers=account["headers"])
    assert out.status_code == 204
    assert client.get("/api/auth/me", headers=account["headers"]).status_code == 401

    with SessionLocal() as session:
        assert session.execute(select(func.count(RevokedToken.id))).scalar_one() == 1

    # Cookie session is also revoked server-side even if the raw cookie is replayed
    with TestClient(app, raise_server_exceptions=False) as cookie_client:
        login = cookie_client.post(
            "/api/auth/login",
            json={"email": "logout-user@example.com", "password": "password123"},
        )
        assert login.status_code == 200
        cookie_token = cookie_client.cookies.get("sv_access_token")
        assert cookie_token

        # Cookie-authenticated logout without CSRF header/origin must be rejected
        csrf_blocked = cookie_client.post("/api/auth/logout")
        assert csrf_blocked.status_code == 403
        assert csrf_blocked.json()["detail"]["code"] == "csrf_required"
        assert cookie_client.get("/api/auth/me").status_code == 200

        cookie_logout = cookie_client.post("/api/auth/logout", headers={"X-Requested-With": "SeatVerse"})
        assert cookie_logout.status_code == 204
        assert cookie_client.get("/api/auth/me").status_code == 401

    replayed = client.get("/api/auth/me", headers={"Cookie": f"sv_access_token={cookie_token}"})
    assert replayed.status_code == 401


def test_account_login_throttling(client):
    register_user(client, "victim@example.com", password="correct-password")
    register_user(client, "other@example.com", password="correct-password")
    settings = get_settings()
    prev_enabled = settings.rate_limit_enabled
    prev_ip_limit = settings.auth_rate_limit_per_minute
    prev_acct_limit = settings.account_login_limit_per_minute
    settings.rate_limit_enabled = True
    settings.auth_rate_limit_per_minute = 50
    settings.account_login_limit_per_minute = 3
    try:
        # Valid login must not consume failed-attempt quota
        ok_first = client.post("/api/auth/login", json={"email": "victim@example.com", "password": "correct-password"})
        assert ok_first.status_code == 200

        for _ in range(3):
            resp = client.post("/api/auth/login", json={"email": "victim@example.com", "password": "wrong-password"})
            assert resp.status_code == 401

        throttled = client.post("/api/auth/login", json={"email": "victim@example.com", "password": "wrong-password"})
        assert throttled.status_code == 429
        assert throttled.json()["detail"]["code"] == "account_rate_limited"
        assert "Retry-After" in throttled.headers

        # Even a valid password is blocked once the account failure limit is reached
        valid_while_locked = client.post(
            "/api/auth/login", json={"email": "victim@example.com", "password": "correct-password"}
        )
        assert valid_while_locked.status_code == 429
        assert valid_while_locked.json()["detail"]["code"] == "account_rate_limited"

        # Throttling is isolated per account
        other = client.post("/api/auth/login", json={"email": "other@example.com", "password": "wrong-password"})
        assert other.status_code == 401
    finally:
        settings.rate_limit_enabled = prev_enabled
        settings.auth_rate_limit_per_minute = prev_ip_limit
        settings.account_login_limit_per_minute = prev_acct_limit


def test_idempotency_key_replay_and_conflict(client, attendee, tiny_event):
    event_id = tiny_event["event"]["id"]
    seat_1 = tiny_event["seats"][0]["id"]
    seat_2 = tiny_event["seats"][1]["id"]

    # Reservation idempotency replay returns identical payload without double-holding
    hold_headers = {**attendee["headers"], "Idempotency-Key": "hold-attempt-1"}
    first_hold = client.post(
        f"/api/events/{event_id}/reservations",
        json={"seat_ids": [seat_1]},
        headers=hold_headers,
    )
    assert first_hold.status_code == 201
    replay_hold = client.post(
        f"/api/events/{event_id}/reservations",
        json={"seat_ids": [seat_1]},
        headers=hold_headers,
    )
    assert replay_hold.status_code == 201
    assert replay_hold.json() == first_hold.json()

    # Different payload with same key -> 409 conflict
    conflict_hold = client.post(
        f"/api/events/{event_id}/reservations",
        json={"seat_ids": [seat_2]},
        headers=hold_headers,
    )
    assert conflict_hold.status_code == 409
    assert conflict_hold.json()["detail"]["code"] == "idempotency_conflict"

    # Overlong idempotency key -> 400
    bad_key = client.post(
        f"/api/events/{event_id}/reservations",
        json={"seat_ids": [seat_2]},
        headers={**attendee["headers"], "Idempotency-Key": "k" * 129},
    )
    assert bad_key.status_code == 400
    assert bad_key.json()["detail"]["code"] == "invalid_idempotency_key"

    # Booking idempotency replay returns the same confirmed booking without double-charging
    res_id = first_hold.json()["reservations"][0]["id"]
    book_headers = {**attendee["headers"], "Idempotency-Key": "book-attempt-1"}
    first_book = client.post("/api/bookings", json={"reservation_ids": [res_id]}, headers=book_headers)
    assert first_book.status_code == 201
    replay_book = client.post("/api/bookings", json={"reservation_ids": [res_id]}, headers=book_headers)
    assert replay_book.status_code == 201
    assert replay_book.json() == first_book.json()

    # Different payload with same booking key -> 409 conflict
    conflict_book = client.post("/api/bookings", json={"reservation_ids": [res_id + 999]}, headers=book_headers)
    assert conflict_book.status_code == 409
    assert conflict_book.json()["detail"]["code"] == "idempotency_conflict"

    with SessionLocal() as session:
        assert session.execute(select(func.count(Reservation.id))).scalar_one() == 1
        assert session.execute(select(func.count(Booking.id))).scalar_one() == 1


def test_metrics_endpoint_admin_rbac_and_counters(client, attendee, organizer, tiny_event):
    assert client.get("/api/metrics").status_code == 401
    assert client.get("/api/metrics", headers=attendee["headers"]).status_code == 403
    assert client.get("/api/metrics", headers=organizer["headers"]).status_code == 403

    admin = register_user(client, "admin-metrics@example.com")
    promote("admin-metrics@example.com", "admin")

    event_id = tiny_event["event"]["id"]
    # Miss then hit on seats inventory cache
    assert client.get(f"/api/events/{event_id}/seats").status_code == 200
    assert client.get(f"/api/events/{event_id}/seats").status_code == 200

    resp = client.get("/api/metrics", headers=admin["headers"])
    assert resp.status_code == 200
    body = resp.json()
    assert body["requests_total"] >= 5
    assert body["errors_4xx"] >= 3
    assert body["errors_5xx"] == 0
    assert body["latency_ms"]["samples"] == body["requests_total"]
    assert body["inventory_cache"]["misses"] >= 1
    assert body["inventory_cache"]["hits"] >= 1
    assert body["websocket_connections"] == 0


def test_health_returns_503_when_db_unavailable(client, monkeypatch):
    ok = client.get("/api/health")
    assert ok.status_code == 200
    assert ok.json() == {"status": "ok", "database": "ok"}

    class BrokenSession:
        def __enter__(self):
            raise RuntimeError("connection refused")

        def __exit__(self, *args):
            return False

    monkeypatch.setattr("app.main.SessionLocal", lambda: BrokenSession())
    degraded = client.get("/api/health")
    assert degraded.status_code == 503
    assert degraded.json() == {"status": "degraded", "database": "unavailable"}


def test_cors_allows_credentials_and_hardening_headers(client):
    preflight = client.options(
        "/api/bookings",
        headers={
            "Origin": "http://127.0.0.1:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Authorization, Content-Type, Idempotency-Key, X-Requested-With",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"
    assert preflight.headers.get("access-control-allow-credentials") == "true"
    allowed = preflight.headers.get("access-control-allow-headers", "").lower()
    for expected in ("authorization", "content-type", "idempotency-key", "x-requested-with"):
        assert expected in allowed


def test_structured_json_logging_request_id_and_redaction(client, caplog):
    formatter = JsonLogFormatter()
    with caplog.at_level(logging.INFO, logger="seatverse.access"):
        resp = client.get(
            "/api/health",
            headers={
                "X-Request-ID": "req-abc-123",
                "Authorization": "Bearer top-secret-jwt-token",
                "Cookie": "sv_access_token=top-secret-cookie",
                "X-API-Key": "top-secret-api-key",
            },
        )
    assert resp.status_code == 200
    assert resp.headers["x-request-id"] == "req-abc-123"

    access_records = [r for r in caplog.records if r.name == "seatverse.access" and getattr(r, "request_id", None) == "req-abc-123"]
    assert len(access_records) == 1
    formatted = formatter.format(access_records[0])
    parsed = json.loads(formatted)
    assert parsed["request_id"] == "req-abc-123"
    assert parsed["method"] == "GET"
    assert parsed["path"] == "/api/health"
    assert parsed["status"] == 200
    assert isinstance(parsed["duration_ms"], (int, float))
    assert parsed["headers"]["authorization"] == "[REDACTED]"
    assert parsed["headers"]["cookie"] == "[REDACTED]"
    assert parsed["headers"]["x-api-key"] == "[REDACTED]"
    assert "top-secret" not in formatted

    # Unsafe X-Request-ID with disallowed characters is replaced rather than echoed
    sanitized = client.get("/api/health", headers={"X-Request-ID": "bad value <script>"})
    assert sanitized.headers["x-request-id"] != "bad value <script>"
    assert len(sanitized.headers["x-request-id"]) >= 16

    redacted = redact_headers({"Authorization": "Bearer abc", "Content-Type": "application/json", "Set-Cookie": "a=b"})
    assert redacted["Authorization"] == "[REDACTED]"
    assert redacted["Set-Cookie"] == "[REDACTED]"
    assert redacted["Content-Type"] == "application/json"


def test_two_tier_inventory_cache_reuses_static_geometry(client, attendee, tiny_event, monkeypatch):
    event_id = tiny_event["event"]["id"]
    clear_inventory_cache()

    # Cold fetch populates both static and full-body cache
    first = client.get(f"/api/events/{event_id}/seats")
    assert first.status_code == 200
    first_payload = first.json()
    assert len(first_payload["seats"]) == 24

    # Second fetch hits full-body cache
    second = client.get(f"/api/events/{event_id}/seats")
    assert second.status_code == 200
    assert second.content == first.content

    # Reserve a seat -> bumps inventory_version (body cache miss, static cache MUST hit!)
    seat_id = tiny_event["seats"][0]["id"]
    hold = client.post(
        f"/api/events/{event_id}/reservations",
        json={"seat_ids": [seat_id]},
        headers=attendee["headers"],
    )
    assert hold.status_code == 201

    def _fail_resolved_config(*_args, **_kwargs):
        raise AssertionError("resolved_config should not be recomputed when static cache hits")

    monkeypatch.setattr(events_router, "resolved_config", _fail_resolved_config)

    third = client.get(f"/api/events/{event_id}/seats")
    assert third.status_code == 200
    third_payload = third.json()
    assert third_payload["inventory_version"] == first_payload["inventory_version"] + 1
    assert third_payload["columns"] == first_payload["columns"]
    assert third_payload["config"] == first_payload["config"]
    assert third_payload["price_categories"] == first_payload["price_categories"]

    seats_by_id = {s["id"]: s for s in decode_seats(third_payload)}
    assert seats_by_id[seat_id]["status"] == "reserved"
    assert seats_by_id[tiny_event["seats"][1]["id"]]["status"] == "available"
    assert seats_by_id[seat_id]["sightline"] == tiny_event["seats"][0]["sightline"]

    # clear_inventory_cache() clears both full-body and static caches
    clear_inventory_cache()
    assert len(events_router._INVENTORY_CACHE) == 0
    assert len(events_router._STATIC_CACHE) == 0


def test_production_config_validation():
    import pytest

    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        Settings(environment="production", payment_provider="stripe", jwt_secret="dev-only-change-me-0123456789012345").validate_for_runtime()
    with pytest.raises(RuntimeError, match="PAYMENT_PROVIDER"):
        Settings(environment="production", payment_provider="demo", jwt_secret="x" * 40).validate_for_runtime()
    with pytest.raises(RuntimeError, match="CORS_ORIGINS"):
        Settings(environment="production", payment_provider="stripe", jwt_secret="x" * 40, cors_origins="*").validate_for_runtime()


def test_production_rejects_unimplemented_payment_providers():
    import pytest

    for provider in ("stripe", "razorpay", "unconfigured", "typo"):
        with pytest.raises(RuntimeError, match="PAYMENT_PROVIDER has no implemented production gateway"):
            Settings(environment="production", payment_provider=provider, jwt_secret="x" * 40, cors_origins="https://seatverse.example").validate_for_runtime()


def test_precompressed_gzip_inventory_cache(client, tiny_event, monkeypatch):
    import gzip as gzip_mod

    event_id = tiny_event["event"]["id"]
    clear_inventory_cache()

    compress_calls = 0
    real_compress = gzip_mod.compress

    def _counting_compress(data, *args, **kwargs):
        nonlocal compress_calls
        compress_calls += 1
        return real_compress(data, *args, **kwargs)

    monkeypatch.setattr(events_router.gzip, "compress", _counting_compress)

    raw_resp = client.get(f"/api/events/{event_id}/seats", headers={"Accept-Encoding": "identity"})
    assert raw_resp.status_code == 200
    assert len(raw_resp.content) >= 1024
    assert raw_resp.headers.get("content-encoding") is None
    assert "accept-encoding" in raw_resp.headers.get("vary", "").lower()
    assert compress_calls == 0

    gz_first = client.get(f"/api/events/{event_id}/seats", headers={"Accept-Encoding": "gzip"})
    assert gz_first.status_code == 200
    assert gz_first.headers.get("content-encoding") == "gzip"
    assert "accept-encoding" in gz_first.headers.get("vary", "").lower()
    assert gz_first.json() == raw_resp.json()
    assert compress_calls == 1

    gz_second = client.get(f"/api/events/{event_id}/seats", headers={"Accept-Encoding": "gzip"})
    assert gz_second.status_code == 200
    assert gz_second.headers.get("content-encoding") == "gzip"
    assert gz_second.json() == raw_resp.json()
    # Second gzip hit must reuse the pre-compressed buffer without calling gzip.compress again
    assert compress_calls == 1


def test_maintenance_sweep_purges_expired_rows_only():
    from datetime import timedelta

    from app.main import _maintenance_once
    from app.models import IdempotencyRecord, User, utcnow

    now = utcnow()
    with SessionLocal() as session:
        user = User(email="sweep-owner@example.com", password_hash="x", display_name="Sweep", role="attendee")
        session.add(user)
        session.flush()
        session.add_all(
            [
                RevokedToken(jti="expired-jti", expires_at=now - timedelta(minutes=5)),
                RevokedToken(jti="active-jti", expires_at=now + timedelta(hours=1)),
                IdempotencyRecord(
                    user_id=user.id,
                    scope="test",
                    key="expired-key",
                    request_hash="a" * 64,
                    status_code=201,
                    response_body={},
                    expires_at=now - timedelta(minutes=5),
                ),
                IdempotencyRecord(
                    user_id=user.id,
                    scope="test",
                    key="active-key",
                    request_hash="b" * 64,
                    status_code=201,
                    response_body={},
                    expires_at=now + timedelta(hours=1),
                ),
            ]
        )
        session.commit()

    _maintenance_once()

    with SessionLocal() as session:
        jtis = set(session.scalars(select(RevokedToken.jti)).all())
        keys = set(session.scalars(select(IdempotencyRecord.key)).all())
        assert "expired-jti" not in jtis
        assert "active-jti" in jtis
        assert "expired-key" not in keys
        assert "active-key" in keys


def test_search_escapes_sql_like_wildcards(client, tiny_event):
    # '%' and '_' should be matched literally, not treated as SQL wildcards
    events_resp = client.get("/api/events", params={"q": "%"})
    assert events_resp.status_code == 200
    assert events_resp.json() == []

    venues_resp = client.get("/api/venues", params={"q": "_"})
    assert venues_resp.status_code == 200
    assert venues_resp.json() == []


def test_websocket_broadcast_isolates_broken_clients():
    import asyncio

    from app.realtime import ConnectionManager

    class GoodSocket:
        def __init__(self) -> None:
            self.messages: list[str] = []

        async def accept(self) -> None:
            pass

        async def send_text(self, payload: str) -> None:
            self.messages.append(payload)

    class BrokenSocket:
        async def accept(self) -> None:
            pass

        async def send_text(self, _payload: str) -> None:
            raise RuntimeError("socket closed")

    async def _run() -> None:
        mgr = ConnectionManager()
        good = GoodSocket()
        broken = BrokenSocket()
        await mgr.connect(99, good)  # type: ignore[arg-type]
        await mgr.connect(99, broken)  # type: ignore[arg-type]
        assert mgr.connection_count(99) == 2

        await mgr.broadcast(99, {"type": "seat_update", "changes": [{"seat_id": 1, "status": "sold"}]})
        assert len(good.messages) == 1
        assert json.loads(good.messages[0])["type"] == "seat_update"
        assert mgr.connection_count(99) == 1

    asyncio.run(_run())


def test_accept_encoding_respects_q_zero(client, tiny_event):
    event_id = tiny_event["event"]["id"]
    clear_inventory_cache()

    refused = client.get(f"/api/events/{event_id}/seats", headers={"Accept-Encoding": "gzip;q=0"})
    assert refused.status_code == 200
    assert refused.headers.get("content-encoding") is None
    vary_tokens = [t.strip().lower() for t in refused.headers.get("vary", "").split(",") if t.strip()]
    assert vary_tokens.count("accept-encoding") == 1

    refused_alt = client.get(
        f"/api/events/{event_id}/seats",
        headers={"Accept-Encoding": "gzip; q=0.0, identity;q=1"},
    )
    assert refused_alt.status_code == 200
    assert refused_alt.headers.get("content-encoding") is None

    allowed = client.get(f"/api/events/{event_id}/seats", headers={"Accept-Encoding": "gzip;q=0.5"})
    assert allowed.status_code == 200
    assert allowed.headers.get("content-encoding") == "gzip"


def test_idempotency_and_mutation_share_single_atomic_transaction(client, attendee, tiny_event, monkeypatch):
    from sqlalchemy.exc import IntegrityError

    from app.routers import bookings as bookings_router

    event_id = tiny_event["event"]["id"]
    seat_1 = tiny_event["seats"][0]["id"]

    # Simulate an IntegrityError thrown by store_idempotency during commit of reservation
    def _boom_store(*_args, **_kwargs):
        raise IntegrityError("INSERT INTO idempotency_records", {}, Exception("duplicate key"))

    real_store = bookings_router.store_idempotency
    monkeypatch.setattr(bookings_router, "store_idempotency", _boom_store)

    # Because reserve_seats(..., commit=False) runs in the same transaction, a failure after it
    # must NOT leave a committed reservation or reserved seat behind.
    res = client.post(
        f"/api/events/{event_id}/reservations",
        json={"seat_ids": [seat_1]},
        headers={**attendee["headers"], "Idempotency-Key": "atomic-hold-1"},
    )
    assert res.status_code == 500
    with SessionLocal() as session:
        assert session.execute(select(func.count(Reservation.id))).scalar_one() == 0

    # Restore real store_idempotency and verify the seat is still reservable and replays cleanly
    monkeypatch.setattr(bookings_router, "store_idempotency", real_store)
    ok = client.post(
        f"/api/events/{event_id}/reservations",
        json={"seat_ids": [seat_1]},
        headers={**attendee["headers"], "Idempotency-Key": "atomic-hold-1"},
    )
    assert ok.status_code == 201
    assert ok.json()["reservations"][0]["seat_id"] == seat_1


def test_idempotency_replay_when_race_hits_booking_conflict(client, attendee, tiny_event, monkeypatch):
    from app.routers import bookings as bookings_router
    from app.services.booking import BookingError

    event_id = tiny_event["event"]["id"]
    seat_1 = tiny_event["seats"][0]["id"]

    # First call commits reservation + idempotency record normally
    first = client.post(
        f"/api/events/{event_id}/reservations",
        json={"seat_ids": [seat_1]},
        headers={**attendee["headers"], "Idempotency-Key": "race-hold-1"},
    )
    assert first.status_code == 201

    # Simulate a concurrent loser whose initial lookup saw None, then reserve_seats raised 409
    real_lookup = bookings_router.lookup_idempotency
    calls = 0

    def _lookup_once_none(*args, **kwargs):
        nonlocal calls
        calls += 1
        if calls == 1:
            return None
        return real_lookup(*args, **kwargs)

    def _raise_conflict(*_args, **_kwargs):
        raise BookingError(409, "seats_unavailable", "Seat taken by concurrent winner.")

    monkeypatch.setattr(bookings_router, "lookup_idempotency", _lookup_once_none)
    monkeypatch.setattr(bookings_router, "reserve_seats", _raise_conflict)

    replayed = client.post(
        f"/api/events/{event_id}/reservations",
        json={"seat_ids": [seat_1]},
        headers={**attendee["headers"], "Idempotency-Key": "race-hold-1"},
    )
    assert replayed.status_code == 201
    assert replayed.json() == first.json()
    assert calls == 2
