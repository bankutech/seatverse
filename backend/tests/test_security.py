from __future__ import annotations

from app.config import get_settings


def test_api_security_headers(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "strict-origin-when-cross-origin"
    assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
    assert response.headers["cache-control"] == "no-store"


def test_cors_allows_configured_origin_only(client):
    allowed = client.options(
        "/api/events",
        headers={
            "Origin": "http://127.0.0.1:5173",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "Authorization",
        },
    )
    assert allowed.status_code == 200
    assert allowed.headers.get("access-control-allow-origin") == "http://127.0.0.1:5173"
    blocked = client.options(
        "/api/events",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
    )
    assert blocked.headers.get("access-control-allow-origin") is None


def test_validation_errors_have_consistent_shape(client, attendee):
    response = client.post("/api/auth/register", json={"email": "not-an-email", "password": "x", "display_name": ""})
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert detail["code"] == "validation_error"
    assert isinstance(detail["message"], str) and detail["message"]
    assert isinstance(detail["errors"], list)


def test_unknown_fields_are_rejected(client, attendee, tiny_event):
    response = client.post(
        f"/api/events/{tiny_event['event']['id']}/reservations",
        json={"seat_ids": [1], "price_cents": 1},
        headers=attendee["headers"],
    )
    assert response.status_code == 422
    # No raw card data fields exist anywhere in the booking contract
    response = client.post(
        "/api/bookings",
        json={"reservation_ids": [1], "card_number": "4111111111111111"},
        headers=attendee["headers"],
    )
    assert response.status_code == 422


def test_oversized_body_is_rejected(client, attendee):
    settings = get_settings()
    previous = settings.max_body_bytes
    settings.max_body_bytes = 64
    try:
        response = client.post(
            "/api/auth/login",
            json={"email": "someone@example.com", "password": "a" * 200},
        )
        assert response.status_code == 413
        assert response.json()["detail"]["code"] == "payload_too_large"
    finally:
        settings.max_body_bytes = previous


def test_unexpected_errors_do_not_leak_details(client, organizer):
    # A malformed config type that passes JSON decoding but fails inside validation
    response = client.post(
        "/api/venues",
        json={"slug": "x-hall", "name": "X", "city": "X", "country": "X", "venue_type": "hall", "config": {"levels": "nope"}},
        headers=organizer["headers"],
    )
    assert response.status_code == 422
    body = response.text
    assert "Traceback" not in body
    assert "pydantic" not in body.lower()


def test_docs_endpoint_is_available(client):
    response = client.get("/api/openapi.json")
    assert response.status_code == 200
    schema = response.json()
    assert "/api/events/{event_id}/reservations" in schema["paths"]
    assert "/api/events/{event_id}/seats" in schema["paths"]
