import pytest

BASE = "/api/practice/standard"
HEADERS = {"X-Requested-With": "SeatVerse"}


@pytest.mark.parametrize(
    "room", ["standard", "imax", "dolby", "4dx", "screenx", "recliner"]
)
def test_rooms(client, room):
    seats = client.get("/api/practice/" + room).json()["seats"]
    assert len(seats) == len({s["code"] for s in seats}) >= 100
    assert all(s["priceCents"] > 0 for s in seats)


def test_guest_isolation(client):
    assert client.get(BASE + "?shared=true").status_code in (401, 403)
    data = client.get(BASE).json()

    def hold(ids):
        return client.post(BASE + "/hold", json={"ids": ids}, headers=HEADERS)

    for ids in ([1, 1], [0], [99999], list(range(1, 12))):
        assert hold(ids).status_code == 422
    first = hold([1, 2]).json()
    assert first["amount"] == sum(s["priceCents"] for s in data["seats"][:2])
    assert hold([2, 1]).json() == first
    assert hold([2]).status_code == 409
    url = BASE + "/" + first["reference"] + "/confirm"
    assert client.post(url, headers=HEADERS).json()["state"] == "complete"
    assert client.post(url, headers=HEADERS).json()["state"] == "complete"
    client.cookies.clear()
    assert client.get(BASE).json()["busy"] == {}
    assert client.post(url, headers=HEADERS).status_code == 404
    assert hold([1, 2]).json()["reference"] != first["reference"]


def test_catalogue_and_moderation(client, attendee, attendee_two):
    from conftest import future_iso, promote, register_user

    film = "/api/movies/sample"
    customer = attendee["headers"]
    viewer = attendee_two["headers"]
    staff = register_user(client, "cinema@example.com")["headers"]
    promote("cinema@example.com", "admin")
    metadata = dict(
        title="Fixture",
        origin="IN",
        language="Bengali",
        director="Fixture",
        cast="Test",
        release="2020-08-08",
        synopsis="Test",
        source="Test",
        genre="Drama",
    )
    assert client.put(film, headers=customer, json=metadata).status_code == 403
    assert (
        client.put(film, headers=staff, json={**metadata, "origin": "DE"}).status_code
        == 422
    )
    assert client.put(film, headers=staff, json=metadata).is_success
    assert client.put(film + "/saved", headers=customer).json()["saved"]
    for stars in [4, 5]:
        assert client.put(
            film + "/review", headers=customer, json={"stars": stars}
        ).is_success
    (rev,) = client.get(film, headers=viewer).json()["reviews"]
    assert rev["stars"] == 5
    url = "/api/reviews/" + str(rev["id"])
    assert client.post(url + "/hide", headers=viewer).status_code == 403
    for action in ["helpful", "helpful", "report"]:
        assert client.post(url + "/" + action, headers=viewer).is_success
    entry = client.get(film, headers=staff).json()["reviews"][0]
    assert entry["reports"] == entry["helpful"] == 1
    assert client.post(url + "/hide", headers=staff).is_success
    assert not client.get(film, headers=customer).json()["reviews"]
    assert (
        client.put(film + "/review", headers=customer, json={"stars": 2}).status_code
        == 409
    )
    assert (
        client.get("/api/movies", headers=viewer).json()["films"][0]["average"] is None
    )
    assert client.post(url + "/restore", headers=staff).is_success
    assert client.delete(film + "/review", headers=customer).is_success
    screening = dict(
        cinema="Test",
        city="Kolkata",
        room="A",
        starts=future_iso(),
        address="Fixture",
        format="Standard",
        language="Bengali",
        link="https://in.bookmyshow.com/",
    )
    for link in [
        "https://in.bookmyshow.com.fake.example/",
        "https://[",
        "https://in.bookmyshow.com:99",
    ]:
        assert (
            client.post(
                film + "/showtimes", headers=staff, json={**screening, "link": link}
            ).status_code
            == 422
        )
    assert client.post(film + "/showtimes", headers=staff, json=screening).is_success
    assert (
        client.post(film + "/showtimes", headers=staff, json=screening).status_code
        == 409
    )
    assert client.post(
        film + "/showtimes", headers=staff,
        json={**screening, "city": "KOLKATA", "cinema": "test", "room": "a"},
    ).status_code == 409
    (show,) = client.get("/api/showtimes").json()
    assert client.delete("/api/showtimes/" + str(show["id"]), headers=staff).is_success


def test_cross_section_visibility():
    from app.geometry.sightlines import SightlineIndex, SightTargets, evaluate_sightline

    origin = dict(code="C", x=0, y=3, z=0, rot_y=0)
    target = SightTargets(primary={"point": [0, 0, 12], "label": "Stage"}, secondary=[])
    blocker = dict(code="A", x=0, y=1.5, z=6)
    assert (
        evaluate_sightline(origin, target, SightlineIndex([origin], []))["quality"]
        == "clear"
    )
    assert evaluate_sightline(origin, target, SightlineIndex([origin, blocker], []))[
        "blockers"
    ] == ["seat:A"]
