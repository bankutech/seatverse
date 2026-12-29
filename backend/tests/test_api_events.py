from __future__ import annotations

from conftest import (
    create_event,
    create_venue,
    decode_seats,
    future_iso,
    register_user,
    tiny_config,
)


def test_venue_preview_generates_layout(client, organizer):
    response = client.post("/api/venues/preview", json={"config": tiny_config()}, headers=organizer["headers"])
    assert response.status_code == 200
    body = response.json()
    assert body["total_seats"] == 24
    assert body["accessible_seats"] == 2
    assert body["sections"][0]["code"] == "A"
    assert len(body["sample_seats"]) == 24
    assert body["resolved_config"]["schema_version"] == "1.0"


def test_venue_preview_hides_errors(client, organizer):
    bad = tiny_config()
    bad["levels"][0]["sections"][0]["rows"] = 0
    response = client.post("/api/venues/preview", json={"config": bad}, headers=organizer["headers"])
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "invalid_venue_config"


def test_venue_create_validation_and_conflict(client, organizer):
    bad = tiny_config()
    bad["levels"][0]["sections"][0]["layout"]["end_angle"] = 10
    bad["levels"][0]["sections"][0]["layout"]["start_angle"] = 20
    payload = {
        "slug": "bad-hall",
        "name": "Bad Hall",
        "city": "X",
        "country": "Y",
        "venue_type": "hall",
        "config": bad,
    }
    response = client.post("/api/venues", json=payload, headers=organizer["headers"])
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "invalid_venue_config"

    venue = create_venue(client, organizer, slug="unique-hall")
    assert venue["capacity"] == 24
    duplicate = client.post(
        "/api/venues",
        json={"slug": "unique-hall", "name": "Again", "city": "X", "country": "Y", "venue_type": "hall", "config": tiny_config()},
        headers=organizer["headers"],
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["detail"]["code"] == "slug_taken"


def test_venue_update_recomputes_capacity(client, organizer):
    venue = create_venue(client, organizer, slug="update-hall")
    config = tiny_config()
    config["levels"][0]["sections"][0]["rows"] = 2
    response = client.put(f"/api/venues/{venue['id']}", json={"name": "Renamed Hall", "config": config}, headers=organizer["headers"])
    assert response.status_code == 200
    assert response.json()["name"] == "Renamed Hall"
    assert response.json()["capacity"] == 12
    assert response.json()["sections"][0]["seat_count"] == 12


def test_venue_listing_and_detail(client, organizer):
    create_venue(client, organizer, slug="listed-hall")
    listing = client.get("/api/venues")
    assert listing.status_code == 200
    assert [v["slug"] for v in listing.json()] == ["listed-hall"]
    detail = client.get("/api/venues/listed-hall")
    assert detail.status_code == 200
    assert detail.json()["levels"][0]["seat_count"] == 24
    assert client.get("/api/venues/missing").status_code == 404


def test_event_creation_builds_inventory(client, organizer):
    venue = create_venue(client, organizer, slug="inventory-hall")
    event = create_event(client, organizer, venue["id"])
    assert event["stats"]["total"] == 24
    assert event["stats"]["available"] == 24
    assert event["stats"]["accessible"] == 2
    assert event["venue"]["slug"] == "inventory-hall"
    assert event["resolved_config"]["stage"]["label"] == "Stage"
    assert event["slug"] == "test-night"

    seats_response = client.get(f"/api/events/{event['id']}/seats")
    assert seats_response.status_code == 200
    assert seats_response.headers["etag"].startswith('"inv-')
    payload = seats_response.json()
    assert payload["columns"][0] == "id"
    assert len(payload["seats"]) == 24
    seats = decode_seats(payload)
    first = seats[0]
    assert first["code"] == "A-R01-S001"
    assert first["status"] == "available"
    assert first["accessible"] is True
    assert first["priceCents"] == 5000
    assert first["sightline"]["source"] == "geometry_simulation"
    assert first["sightline"]["quality"] == "clear"
    assert first["sightline"]["distance_m"] > 0

    etag = seats_response.headers["etag"]
    not_modified = client.get(f"/api/events/{event['id']}/seats", headers={"If-None-Match": etag})
    assert not_modified.status_code == 304


def test_event_slug_is_generated_and_unique(client, organizer):
    venue = create_venue(client, organizer, slug="slug-hall")
    first = create_event(client, organizer, venue["id"], title="Same Title")
    second = create_event(client, organizer, venue["id"], title="Same Title")
    assert first["slug"] == "same-title"
    assert second["slug"] == "same-title-2"


def test_event_listing_filters(client, organizer):
    venue = create_venue(client, organizer, slug="filter-hall")
    concert = create_event(client, organizer, venue["id"], title="Rock Show")
    draft = create_event(client, organizer, venue["id"], title="Draft Show", status="draft")
    listing = client.get("/api/events").json()
    assert [e["id"] for e in listing] == [concert["id"]]
    assert listing[0]["seats_total"] == 24
    assert listing[0]["seats_available"] == 24
    assert listing[0]["price_from_cents"] == 5000
    assert listing[0]["venue"]["slug"] == "filter-hall"
    assert client.get("/api/events?category=sport").json() == []
    assert [e["id"] for e in client.get("/api/events?q=rock").json()] == [concert["id"]]
    assert [e["id"] for e in client.get("/api/events?venue=filter-hall").json()] == [concert["id"]]
    assert client.get("/api/events?include_past=true").status_code == 200
    assert draft["status"] == "draft"


def test_draft_event_is_private(client, organizer):
    venue = create_venue(client, organizer, slug="draft-hall")
    event = create_event(client, organizer, venue["id"], title="Secret Show", status="draft")
    assert client.get(f"/api/events/{event['slug']}").status_code == 404
    assert client.get(f"/api/events/{event['id']}/seats").status_code == 404
    mine = client.get(f"/api/events/{event['slug']}", headers=organizer["headers"])
    assert mine.status_code == 200
    assert client.get(f"/api/events/{event['id']}/seats", headers=organizer["headers"]).status_code == 200

    published = client.patch(f"/api/events/{event['id']}/status", json={"status": "published"}, headers=organizer["headers"])
    assert published.status_code == 200
    assert client.get(f"/api/events/{event['slug']}").status_code == 200


def test_attendee_cannot_create_or_manage_events(client, attendee, organizer):
    venue = create_venue(client, organizer, slug="locked-hall")
    event = create_event(client, organizer, venue["id"])
    payload = {
        "venue_id": venue["id"],
        "title": "Hacked",
        "category": "concert",
        "starts_at": future_iso(),
        "price_categories": [{"key": "standard", "name": "Standard", "price_cents": 100}],
    }
    assert client.post("/api/events", json=payload, headers=attendee["headers"]).status_code == 403

    other = register_user(client, "other-organizer@example.com")
    from conftest import promote

    promote("other-organizer@example.com", "organizer")
    assert client.put(f"/api/events/{event['id']}", json={"title": "Taken"}, headers=other["headers"]).status_code == 403
    assert client.patch(f"/api/events/{event['id']}/status", json={"status": "cancelled"}, headers=other["headers"]).status_code == 403


def test_event_requires_matching_price_tier(client, organizer):
    venue = create_venue(client, organizer, slug="tier-hall")
    payload = {
        "venue_id": venue["id"],
        "title": "Wrong Tiers",
        "category": "concert",
        "starts_at": future_iso(),
        "price_categories": [{"key": "vip", "name": "VIP", "price_cents": 10000}],
    }
    response = client.post("/api/events", json=payload, headers=organizer["headers"])
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "inventory_invalid"
    assert "standard" in response.json()["detail"]["message"]


def test_event_layout_overrides_and_holdbacks(client, organizer):
    venue = create_venue(client, organizer, slug="override-hall")
    event = create_event(
        client,
        organizer,
        venue["id"],
        title="Overridden",
        layout={
            "disabled_sections": ["A"],
            "extra_sections": [
                {
                    "level_id": "main",
                    "code": "PIT",
                    "name": "Pit",
                    "tier": "standard",
                    "layout": {"kind": "straight", "origin": [0, 2.5], "angle": 0},
                    "rows": 1,
                    "seats_per_row": 4,
                    "row_rise": 0,
                    "elevation": 0.0,
                }
            ],
            "holdbacks": ["PIT-R01-S002"],
        },
    )
    assert event["stats"]["total"] == 4
    seats = decode_seats(client.get(f"/api/events/{event['id']}/seats").json())
    statuses = {seat["code"]: seat["status"] for seat in seats}
    assert statuses["PIT-R01-S002"] == "unavailable"
    assert statuses["PIT-R01-S001"] == "available"
    # The underlying venue model is untouched
    venue_after = client.get("/api/venues/override-hall").json()
    assert venue_after["capacity"] == 24


def test_event_update_regenerates_inventory_and_locks_after_sale(client, organizer, attendee):
    venue = create_venue(client, organizer, slug="edit-hall")
    event = create_event(client, organizer, venue["id"], title="Editable")
    assert event["inventory_version"] == 1

    renamed = client.put(f"/api/events/{event['id']}", json={"title": "Editable Night"}, headers=organizer["headers"])
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Editable Night"
    assert renamed.json()["inventory_version"] == 1

    new_prices = [{"key": "standard", "name": "Standard", "price_cents": 7500}]
    repriced = client.put(f"/api/events/{event['id']}", json={"price_categories": new_prices}, headers=organizer["headers"])
    assert repriced.status_code == 200
    assert repriced.json()["inventory_version"] == 2
    seats = decode_seats(client.get(f"/api/events/{event['id']}/seats").json())
    assert all(seat["priceCents"] == 7500 for seat in seats)

    # Hold a seat, then try to change the layout: must be refused
    seat_id = seats[0]["id"]
    hold = client.post(f"/api/events/{event['id']}/reservations", json={"seat_ids": [seat_id]}, headers=attendee["headers"])
    assert hold.status_code == 201
    blocked = client.put(
        f"/api/events/{event['id']}",
        json={"layout": {"holdbacks": ["A-R01-S001"]}},
        headers=organizer["headers"],
    )
    assert blocked.status_code == 409
    assert blocked.json()["detail"]["code"] == "inventory_locked"
    regen = client.post(f"/api/events/{event['id']}/inventory/regenerate", headers=organizer["headers"])
    assert regen.status_code == 409


def test_event_validation_errors(client, organizer):
    venue = create_venue(client, organizer, slug="valid-hall")
    base = {
        "venue_id": venue["id"],
        "title": "Bad Event",
        "category": "concert",
        "starts_at": future_iso(),
        "price_categories": [{"key": "standard", "name": "Standard", "price_cents": 5000}],
    }
    too_late_doors = dict(base, doors_open_at=future_iso(9))
    assert client.post("/api/events", json=too_late_doors, headers=organizer["headers"]).status_code == 422
    duplicate_keys = dict(
        base,
        price_categories=[
            {"key": "standard", "name": "A", "price_cents": 100},
            {"key": "standard", "name": "B", "price_cents": 200},
        ],
    )
    assert client.post("/api/events", json=duplicate_keys, headers=organizer["headers"]).status_code == 422
    missing_venue = dict(base, venue_id=9999)
    assert client.post("/api/events", json=missing_venue, headers=organizer["headers"]).status_code == 404
    bad_category = dict(base, category="wrestling")
    assert client.post("/api/events", json=bad_category, headers=organizer["headers"]).status_code == 422


def test_my_events_and_venues(client, organizer):
    venue = create_venue(client, organizer, slug="mine-hall")
    create_event(client, organizer, venue["id"], title="Mine One", status="draft")
    events = client.get("/api/me/events", headers=organizer["headers"])
    assert events.status_code == 200
    assert [e["title"] for e in events.json()] == ["Mine One"]
    venues = client.get("/api/me/venues", headers=organizer["headers"])
    assert [v["slug"] for v in venues.json()] == ["mine-hall"]


def test_cinema_event_exposes_languages_formats_and_showtimes(client, organizer):
    venue = create_venue(client, organizer, slug="cinema-meta-hall")
    event = create_event(
        client,
        organizer,
        venue["id"],
        title="Cinema Feature",
        layout={
            "now_showing": True,
            "certificate": "U/A",
            "runtime_minutes": 140,
            "languages": ["English", "Hindi"],
            "formats": ["2D", "IMAX"],
            "trailer_youtube_id": "uYPbbksJxIg",
            "showtimes": [{"id": "1800-hi", "time": "06:00 PM", "language": "Hindi", "format": "imax", "format_label": "IMAX", "screen": "Audi 1"}],
        },
    )
    assert event["now_showing"] is True
    assert event["certificate"] == "U/A"
    assert event["runtime_minutes"] == 140
    assert event["languages"] == ["English", "Hindi"]
    assert event["formats"] == ["2D", "IMAX"]
    assert event["layout"]["trailer_youtube_id"] == "uYPbbksJxIg"
    assert len(event["layout"]["showtimes"]) == 1
