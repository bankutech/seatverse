from fastapi.testclient import TestClient

from app import main
from app.config import get_settings


def test_static_delivery_serves_binary_models_and_rejects_missing_assets(tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<html>SeatVerse test shell</html>", encoding="utf-8")
    (tmp_path / "models").mkdir()
    (tmp_path / "models" / "seat.glb").write_bytes(b"glTF-test")
    config = get_settings().model_copy(update={"static_dir": str(tmp_path)})
    monkeypatch.setattr(main, "get_settings", lambda: config)
    client = TestClient(main.create_app())

    valid = client.get("/models/seat.glb")
    assert valid.status_code == 200
    assert valid.headers["content-type"].startswith("model/gltf-binary")
    assert valid.content == b"glTF-test"

    missing = client.get("/models/missing.glb")
    assert missing.status_code == 404
    assert missing.json()["detail"]["code"] == "asset_not_found"

    deep = client.get("/events/sample/explore")
    assert deep.status_code == 200
    assert "SeatVerse test shell" in deep.text
    assert deep.headers["cache-control"] == "no-cache"
