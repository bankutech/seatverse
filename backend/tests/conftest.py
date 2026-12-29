from __future__ import annotations

import os
import re
from datetime import timedelta
from typing import Any
from urllib.parse import urlparse

import pytest

TEST_DB_URL = os.environ.get(
    "SEATVERSE_TEST_DATABASE_URL", "postgresql+pg8000://seatverse@127.0.0.1:5433/seatverse_test"
)
if TEST_DB_URL.startswith("postgresql"):
    test_database_name = urlparse(TEST_DB_URL.replace("postgresql+pg8000://", "postgresql://")).path.lstrip("/")
    if not re.fullmatch(r"seatverse_test(?:_[A-Za-z0-9_]+)?", test_database_name):
        raise RuntimeError("Refusing to run destructive tests against a non-test PostgreSQL database.")
elif TEST_DB_URL not in {"sqlite://", "sqlite:///:memory:"}:
    raise RuntimeError("Tests require an explicitly disposable database.")
os.environ["DATABASE_URL"] = TEST_DB_URL
os.environ["ENVIRONMENT"] = "test"
os.environ["JWT_SECRET"] = "test-secret-for-seatverse-unit-tests-0123456789"
os.environ["RATE_LIMIT_ENABLED"] = "false"
os.environ["PAYMENT_PROVIDER"] = "demo"
os.environ["RESERVATION_TTL_SECONDS"] = "120"
os.environ["STATIC_DIR"] = ""


def _ensure_database(url: str) -> None:
    if not url.startswith("postgresql"):
        return
    import pg8000.native

    parsed = urlparse(url.replace("postgresql+pg8000://", "postgresql://"))
    database = parsed.path.lstrip("/")
    connection = pg8000.native.Connection(
        user=parsed.username or "seatverse",
        password=parsed.password or None,
        host=parsed.hostname or "127.0.0.1",
        port=parsed.port or 5432,
        database="postgres",
    )
    try:
        exists = connection.run("SELECT 1 FROM pg_database WHERE datname = :name", name=database)
        if not exists:
            connection.run(f'CREATE DATABASE "{database}"')
    finally:
        connection.close()


_ensure_database(TEST_DB_URL)

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import delete, update  # noqa: E402

from app.database import Base, SessionLocal, engine  # noqa: E402
from app.cinema_models import Feedback, Review, SavedFilm, Screening, Trial, Film  # noqa: E402
from app.main import app  # noqa: E402
from app.metrics import metrics  # noqa: E402
from app.models import (  # noqa: E402
    AuditLog,
    Booking,
    BookingSeat,
    Event,
    IdempotencyRecord,
    PaymentIntent,
    PaymentWebhookEvent,
    PriceCategory,
    Reservation,
    RevokedToken,
    Seat,
    User,
    Venue,
    utcnow,
)
from app.rate_limit import limiter  # noqa: E402
from app.routers.events import clear_inventory_cache  # noqa: E402


def _clean_tables() -> None:
    with SessionLocal() as session:
        for model in (
            Feedback, Review, SavedFilm, Screening, Trial, Film,
            IdempotencyRecord,
            PaymentWebhookEvent,
            PaymentIntent,
            RevokedToken,
            BookingSeat,
            Reservation,
            Booking,
            Seat,
            PriceCategory,
            Event,
            Venue,
            AuditLog,
            User,
        ):
            session.execute(delete(model))
        session.commit()


@pytest.fixture(scope="session", autouse=True)
def _schema():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield


@pytest.fixture(autouse=True)
def _clean_db():
    limiter.reset()
    metrics.reset()
    # The inventory body cache is keyed by (event_id, inventory_version). Wiping the
    # tables restarts event ids and versions, so the cache must be dropped with them.
    clear_inventory_cache()
    _clean_tables()
    yield
    _clean_tables()
    clear_inventory_cache()
    metrics.reset()


@pytest.fixture
def client():
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


def register_user(client: TestClient, email: str, password: str = "password123", name: str = "Test User") -> dict[str, Any]:
    response = client.post("/api/auth/register", json={"email": email, "password": password, "display_name": name})
    assert response.status_code == 201, response.text
    client.cookies.clear()
    body = response.json()
    return {"token": body["access_token"], "user": body["user"], "headers": {"Authorization": f"Bearer {body['access_token']}"}}


def promote(email: str, role: str) -> None:
    with SessionLocal() as session:
        session.execute(update(User).where(User.email == email).values(role=role))
        session.commit()


@pytest.fixture
def attendee(client):
    return register_user(client, "attendee@example.com", name="Ada Attendee")


@pytest.fixture
def attendee_two(client):
    return register_user(client, "attendee2@example.com", name="Ben Buyer")


@pytest.fixture
def organizer(client):
    account = register_user(client, "organizer@example.com", name="Olive Organizer")
    promote("organizer@example.com", "organizer")
    return account


def tiny_config() -> dict[str, Any]:
    """A 24-seat hall used by API and booking tests."""
    return {
        "schema_version": "1.0",
        "type": "hall",
        "units": "meters",
        "dimensions": {"width": 20, "depth": 20, "height": 9},
        "stage": {"label": "Stage", "shape": "rect", "center": [0, 0, 0], "width": 8, "depth": 3, "height": 1.0},
        "levels": [
            {
                "id": "main",
                "name": "Main floor",
                "elevation": 0.2,
                "sections": [
                    {
                        "code": "A",
                        "name": "Centre",
                        "tier": "standard",
                        "layout": {"kind": "straight", "origin": [0, 4], "angle": 0},
                        "rows": 4,
                        "seats_per_row": 6,
                        "seat_pitch": 0.6,
                        "row_depth": 1.0,
                        "row_rise": 0.3,
                        "elevation": 0.2,
                        "accessible": [{"row": 1, "ordinals": [1, 6]}],
                    }
                ],
            }
        ],
        "obstructions": [],
        "enclosure": {
            "shape": "rect",
            "half_width": 10,
            "half_depth": 10,
            "wall_height": 8,
            "roof": True,
            "roof_height": 8,
        },
    }


def create_venue(client: TestClient, organizer: dict[str, Any], slug: str = "test-hall", config: dict[str, Any] | None = None) -> dict[str, Any]:
    response = client.post(
        "/api/venues",
        json={
            "slug": slug,
            "name": "Test Hall",
            "city": "Testville",
            "country": "Testland",
            "venue_type": "hall",
            "description": "A hall for tests.",
            "config": config or tiny_config(),
        },
        headers=organizer["headers"],
    )
    assert response.status_code == 201, response.text
    return response.json()


def future_iso(days: int = 7, hours: int = 0) -> str:
    return (utcnow() + timedelta(days=days, hours=hours)).isoformat() + "Z"


def create_event(
    client: TestClient,
    organizer: dict[str, Any],
    venue_id: int,
    *,
    title: str = "Test Night",
    status: str = "published",
    layout: dict[str, Any] | None = None,
    price_categories: list[dict[str, Any]] | None = None,
    seats_per_row: int | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "venue_id": venue_id,
        "title": title,
        "category": "concert",
        "performer": "Test Act",
        "description": "An event created by the test suite.",
        "starts_at": future_iso(),
        "doors_open_at": future_iso(6, 23),
        "currency": "USD",
        "layout": layout or {},
        "price_categories": price_categories or [{"key": "standard", "name": "Standard", "price_cents": 5000}],
        "status": status,
    }
    response = client.post("/api/events", json=payload, headers=organizer["headers"])
    assert response.status_code == 201, response.text
    return response.json()


def decode_seats(payload: dict[str, Any]) -> list[dict[str, Any]]:
    columns = payload["columns"]
    return [dict(zip(columns, row)) for row in payload["seats"]]


@pytest.fixture
def tiny_event(client, organizer):
    venue = create_venue(client, organizer)
    event = create_event(client, organizer, venue["id"])
    seats_response = client.get(f"/api/events/{event['id']}/seats")
    assert seats_response.status_code == 200
    seats = decode_seats(seats_response.json())
    return {"venue": venue, "event": event, "seats": seats}
