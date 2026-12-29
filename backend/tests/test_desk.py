from conftest import promote, register_user


def _buy(client, who, event, seats):
    held = client.post(f"/api/events/{event['id']}/reservations", json={"seat_ids": seats}, headers=who["headers"]).json()
    ids = [r["id"] for r in held["reservations"]]
    return client.post("/api/bookings", json={"reservation_ids": ids}, headers=who["headers"]).json()


def test_cancel_frees_seats_for_resale(client, attendee, attendee_two, tiny_event):
    event, seat = tiny_event["event"], tiny_event["seats"][0]["id"]
    ref = _buy(client, attendee, event, [seat])["reference"]
    assert client.post(f"/api/bookings/{ref}/cancel", headers=attendee_two["headers"]).status_code == 404
    assert client.post(f"/api/bookings/{ref}/cancel", headers=attendee["headers"]).json()["status"] == "cancelled"
    assert _buy(client, attendee_two, event, [seat])["status"] == "confirmed"


def test_door_admits_once_and_roles_are_guarded(client, attendee, organizer, tiny_event):
    ref = _buy(client, attendee, tiny_event["event"], [tiny_event["seats"][1]["id"]])["reference"]
    assert client.post(f"/api/bookings/{ref}/check-in", headers=attendee["headers"]).status_code == 403
    assert client.post(f"/api/bookings/{ref}/check-in", headers=organizer["headers"]).status_code == 200
    assert client.post(f"/api/bookings/{ref}/check-in", headers=organizer["headers"]).status_code == 409
    assert client.get("/api/desk", headers=organizer["headers"]).json()["sales"][0]["tickets"] == 1
    assert client.get("/api/admin/users", headers=organizer["headers"]).status_code == 403
    boss = register_user(client, "boss@example.com")
    promote("boss@example.com", "admin")
    me = boss["user"]["id"]
    assert client.patch(f"/api/admin/users/{me}", json={"role": "attendee"}, headers=boss["headers"]).status_code == 409


def test_hold_cap_and_cancelled_event(client, attendee, organizer, tiny_event):
    event, seats = tiny_event["event"], [s["id"] for s in tiny_event["seats"]]
    url = f"/api/events/{event['id']}/reservations"
    assert client.post(url, json={"seat_ids": seats[:10]}, headers=attendee["headers"]).status_code == 201
    assert client.post(url, json={"seat_ids": seats[10:11]}, headers=attendee["headers"]).json()["detail"]["code"] == "hold_limit"
    status = client.patch(f"/api/events/{event['id']}/status", json={"status": "cancelled"}, headers=organizer["headers"])
    assert status.status_code == 200
    again = client.patch(f"/api/events/{event['id']}/status", json={"status": "published"}, headers=organizer["headers"])
    assert again.status_code == 409
    assert client.post(url, json={"seat_ids": seats[11:12]}, headers=attendee["headers"]).status_code == 409
