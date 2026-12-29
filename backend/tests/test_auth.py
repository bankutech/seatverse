from __future__ import annotations

from datetime import datetime, timedelta, timezone

import jwt
from sqlalchemy import select

from app.config import get_settings
from app.database import SessionLocal
from app.models import User
from conftest import create_venue, register_user, tiny_config


def test_register_returns_token_and_user(client):
    response = client.post(
        "/api/auth/register",
        json={"email": "New.User@Example.com", "password": "correct-horse", "display_name": "  New   User "},
    )
    assert response.status_code == 201
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["email"] == "new.user@example.com"
    assert body["user"]["display_name"] == "New User"
    assert body["user"]["role"] == "attendee"
    assert "password" not in body["user"]


def test_password_is_hashed_with_scrypt(client):
    register_user(client, "hash@example.com", password="super-secret-pw")
    with SessionLocal() as session:
        user = session.execute(select(User).where(User.email == "hash@example.com")).scalar_one()
        assert user.password_hash.startswith("scrypt$")
        assert "super-secret-pw" not in user.password_hash


def test_duplicate_email_is_rejected(client):
    register_user(client, "dup@example.com")
    response = client.post(
        "/api/auth/register", json={"email": "DUP@example.com", "password": "password123", "display_name": "Dup"}
    )
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "email_taken"


def test_weak_password_is_rejected(client):
    response = client.post(
        "/api/auth/register", json={"email": "weak@example.com", "password": "short", "display_name": "Weak"}
    )
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "validation_error"


def test_login_and_me(client):
    register_user(client, "login@example.com", password="password123")
    response = client.post("/api/auth/login", json={"email": "login@example.com", "password": "password123"})
    assert response.status_code == 200
    token = response.json()["access_token"]
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "login@example.com"


def test_wrong_password_is_generic_401(client):
    register_user(client, "wrong@example.com", password="password123")
    missing_user = client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "password123"})
    wrong_password = client.post("/api/auth/login", json={"email": "wrong@example.com", "password": "nope-nope"})
    assert missing_user.status_code == 401
    assert wrong_password.status_code == 401
    assert missing_user.json() == wrong_password.json()
    assert wrong_password.json()["detail"]["code"] == "invalid_credentials"


def test_protected_routes_require_token(client):
    assert client.get("/api/auth/me").status_code == 401
    assert client.get("/api/me/bookings").status_code == 401
    assert client.post("/api/events/1/reservations", json={"seat_ids": [1]}).status_code == 401


def test_tampered_and_expired_tokens_are_rejected(client):
    account = register_user(client, "tamper@example.com")
    token = account["token"]
    tampered = token[:-4] + ("AAAA" if not token.endswith("AAAA") else "BBBB")
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {tampered}"}).status_code == 401

    settings = get_settings()
    expired = jwt.encode(
        {
            "sub": str(account["user"]["id"]),
            "role": "attendee",
            "iat": int((datetime.now(timezone.utc) - timedelta(hours=2)).timestamp()),
            "exp": int((datetime.now(timezone.utc) - timedelta(hours=1)).timestamp()),
        },
        settings.jwt_secret,
        algorithm=settings.jwt_algorithm,
    )
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"}).status_code == 401


def test_role_separation(client, attendee, organizer):
    venue_payload = {
        "slug": "roles-hall",
        "name": "Roles Hall",
        "city": "X",
        "country": "Y",
        "venue_type": "hall",
        "config": tiny_config(),
    }
    forbidden = client.post("/api/venues", json=venue_payload, headers=attendee["headers"])
    assert forbidden.status_code == 403
    assert forbidden.json()["detail"]["code"] == "forbidden"
    allowed = client.post("/api/venues", json=venue_payload, headers=organizer["headers"])
    assert allowed.status_code == 201
    assert client.get("/api/me/events", headers=attendee["headers"]).status_code == 403


def test_venue_ownership_is_enforced(client, organizer):
    venue = create_venue(client, organizer, slug="owned-hall")
    second = register_user(client, "organizer2@example.com")
    from conftest import promote

    promote("organizer2@example.com", "organizer")
    response = client.put(f"/api/venues/{venue['id']}", json={"name": "Hijacked"}, headers=second["headers"])
    assert response.status_code == 403


def test_rate_limiter_blocks_login_burst(client):
    settings = get_settings()
    previous = settings.rate_limit_enabled
    settings.auth_rate_limit_per_minute = 5
    settings.rate_limit_enabled = True
    try:
        statuses = []
        for _ in range(8):
            response = client.post("/api/auth/login", json={"email": "burst@example.com", "password": "password123"})
            statuses.append(response.status_code)
        assert statuses.count(429) >= 1
        limited = client.post("/api/auth/login", json={"email": "burst@example.com", "password": "password123"})
        assert limited.status_code == 429
        assert "Retry-After" in limited.headers
        assert limited.json()["detail"]["code"] == "rate_limited"
    finally:
        settings.rate_limit_enabled = previous
        settings.auth_rate_limit_per_minute = 20
