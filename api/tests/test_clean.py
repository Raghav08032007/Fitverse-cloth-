"""Old clothes away (photo mode): /trial/clean passes the photo, the new garment's shape and the
pose points to the try-on engine and hands its PNG patch back. The engine's own work (old_clothes.py)
is tested with the engine; here: the route's checks and how it answers for each engine reply."""

import io
import json

import cv2
import numpy as np
import requests

HDR = {"X-FitVerse": "1"}
POINTS = json.dumps([[0.5, 0.1 + i * 0.02, 0.9] for i in range(33)])


def _png(w=64, h=96, v=0):
    return cv2.imencode(".png", np.full((h, w, 4), v, np.uint8))[1].tobytes()


def _jpeg(w=64, h=96):
    return cv2.imencode(".jpg", np.full((h, w, 3), 128, np.uint8))[1].tobytes()


def _post(client, points=POINTS, keep=True, category="tshirt"):
    data = {"points": points, "category": category, "photo": (io.BytesIO(_jpeg()), "p.jpg")}
    if keep:
        data["keep"] = (io.BytesIO(_png()), "k.png")
    return client.post("/api/v1/trial/clean", data=data, headers=HDR, content_type="multipart/form-data")


class _R:
    def __init__(self, status, body=b"", ctype="image/png"):
        self.status_code, self.content, self.headers = status, body, {"Content-Type": ctype}


def test_off_without_an_engine(client, app, monkeypatch):
    monkeypatch.setitem(app.config, "TRYON_URL", "")
    r = _post(client)
    assert r.status_code == 503 and r.get_json()["error"]["code"] == "clean_unavailable"


def test_checks_points_and_shape(client, app, monkeypatch):
    monkeypatch.setitem(app.config, "TRYON_URL", "http://engine:5201")
    monkeypatch.setattr(requests, "post", lambda *a, **k: _R(200, _png()))
    assert _post(client, points="null").get_json()["error"]["code"] == "invalid_points"
    assert _post(client, points=json.dumps([[0.1, 0.2]] * 5)).get_json()["error"]["code"] == "invalid_points"
    r = _post(client, keep=False)
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "missing_shape"


def test_passes_the_patch_through(client, app, monkeypatch):
    seen = {}

    def fake_post(url, files=None, data=None, headers=None, timeout=None):
        seen.update(url=url, data=data, files=sorted(files))
        return _R(200, _png(v=200))

    monkeypatch.setitem(app.config, "TRYON_URL", "http://engine:5201")
    monkeypatch.setattr(requests, "post", fake_post)
    r = _post(client, category="kurta")
    assert r.status_code == 200 and r.mimetype == "image/png" and r.data == _png(v=200)
    assert r.headers["Cache-Control"] == "no-store"
    assert seen["url"] == "http://engine:5201/clean" and seen["files"] == ["keep", "person"]
    assert seen["data"]["category"] == "dresses"                       # a kurta is a long garment
    assert len(json.loads(seen["data"]["points"])) == 33


def test_engine_answers(client, app, monkeypatch):
    monkeypatch.setitem(app.config, "TRYON_URL", "http://engine:5201")
    replies = iter([_R(204, b"", ""), _R(409, b"{}", "application/json"), _R(500, b"{}", "application/json"),
                    _R(200, b"<html>", "text/html")])
    monkeypatch.setattr(requests, "post", lambda *a, **k: next(replies))
    assert _post(client).status_code == 204                           # none of the old clothes shows
    assert _post(client).get_json()["error"]["code"] == "clean_busy"
    assert _post(client).get_json()["error"]["code"] == "clean_unavailable"
    assert _post(client).get_json()["error"]["code"] == "clean_unavailable"   # never passes on a non-PNG

    def down(*a, **k):
        raise requests.ConnectionError()

    monkeypatch.setattr(requests, "post", down)
    assert _post(client).get_json()["error"]["code"] == "clean_unavailable"


def test_rejects_a_non_image_shape(client, app, monkeypatch):
    monkeypatch.setitem(app.config, "TRYON_URL", "http://engine:5201")
    data = {"points": POINTS, "photo": (io.BytesIO(_jpeg()), "p.jpg"), "keep": (io.BytesIO(b"not a picture"), "k.png")}
    r = client.post("/api/v1/trial/clean", data=data, headers=HDR, content_type="multipart/form-data")
    assert r.status_code == 422
