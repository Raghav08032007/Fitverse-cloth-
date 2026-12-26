import io
import os
import tempfile

import cv2
import numpy as np
import pytest

from conftest import signup
from fitverse_api.measure import detector, synthetic

HDR = {"X-FitVerse": "1"}


def jpeg(img: np.ndarray, pad_to: int = 0) -> bytes:
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, 95])
    data = buf.tobytes()
    if pad_to > len(data):  # trailing bytes after the JPEG end marker are ignored by decoders
        data += os.urandom(pad_to - len(data))
    return data


@pytest.fixture()
def fake_detector(monkeypatch):
    """Replace MediaPipe with a synthetic body of known size (front call, then side call)."""
    rng = np.random.default_rng(7)
    body = synthetic.random_body(rng)
    fm, fp, sm, sp, _ = synthetic.render(body, rng, noise=False)
    calls = iter([(fm, fp), (sm, sp)])
    monkeypatch.setattr(detector, "detect", lambda img: next(calls))
    return body


def scan(client, front=b"x", side=b"y", height="170"):
    data = {"heightCm": height}
    if front is not None:
        data["front"] = (io.BytesIO(front), "front.jpg")
    if side is not None:
        data["side"] = (io.BytesIO(side), "side.jpg")
    return client.post("/api/v1/measurements/scan", data=data, headers=HDR, content_type="multipart/form-data")


def plain_photo():
    return jpeg(np.full((800, 600, 3), 210, np.uint8))


def test_scan_needs_sign_in(client):
    assert scan(client).status_code == 401


def test_upload_without_header_is_refused(client):
    signup(client)
    r = client.post("/api/v1/measurements/scan", data={"heightCm": "170"}, content_type="multipart/form-data")
    assert r.status_code == 403


def test_scan_saves_numbers_close_to_truth(client, fake_detector):
    signup(client)
    body = fake_detector
    r = scan(client, plain_photo(), plain_photo(), str(round(body.height)))
    assert r.status_code == 201, r.get_json()
    values = r.get_json()["profile"]["values"]
    for k in ("chest", "waist", "hip"):
        assert abs(values[k] - body.truth[k]) < 3.0, (k, values[k], body.truth[k])
    current = client.get("/api/v1/measurements").get_json()
    assert current["profile"]["values"]["chest"] == values["chest"] and current["history"] == 1


def test_photo_without_person_is_explained(client):
    signup(client)
    r = scan(client, plain_photo(), plain_photo())
    assert r.status_code == 422
    assert r.get_json()["error"]["code"] == "no_person"


@pytest.mark.parametrize("height,ok", [("170", True), ("89", False), ("231", False), ("abc", False), ("", False)])
def test_height_is_validated(client, monkeypatch, height, ok):
    signup(client)
    rng = np.random.default_rng(3)
    fm, fp, sm, sp, _ = synthetic.render(synthetic.random_body(rng), rng, noise=False)
    calls = iter([(fm, fp), (sm, sp)])
    monkeypatch.setattr(detector, "detect", lambda img: next(calls))
    r = scan(client, plain_photo(), plain_photo(), height)
    assert (r.status_code == 201) == ok, r.get_json()


def test_missing_front_photo(client):
    signup(client)
    r = scan(client, front=None, side=plain_photo())          # a real side photo: a fake one is refused first (Phase 27)
    assert r.status_code == 422 and r.get_json()["error"]["fields"]["front"]


def test_not_an_image(client):
    signup(client)
    r = scan(client, b"%PDF-1.4 not an image", plain_photo())
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "bad_image"


def test_photos_never_touch_the_disk(client):
    """While the server handles a 2 MB photo upload, nothing may be opened in the temp folder
    (werkzeug spools uploads over 500 KB to disk by default). The test client itself encodes
    the upload through a temp file, so opens from werkzeug/test.py are ignored."""
    import sys
    import traceback

    signup(client)
    detector._get()
    tmp = tempfile.gettempdir().lower()
    opened = []
    active = [True]

    def hook(event, args):
        if active[0] and event == "open" and args and isinstance(args[0], str) and args[0].lower().startswith(tmp):
            stack = "".join(traceback.format_stack(limit=25))
            if "stream_encode_multipart" not in stack:  # the test client building the upload
                opened.append(args[0])

    sys.addaudithook(hook)  # audit hooks can't be removed; `active` turns it off after
    try:
        big = jpeg(np.full((800, 600, 3), 210, np.uint8), pad_to=2_000_000)
        scan(client, big, big)
    finally:
        active[0] = False
    assert not opened, opened


def test_manual_entry_and_edit_history(client):
    signup(client)
    r = client.put("/api/v1/measurements", json={"values": {"height": 165, "chest": 90, "waist": 76}})
    assert r.status_code == 200
    p = r.get_json()["profile"]
    assert p["source"] == "manual" and p["values"]["chest"] == 90 and p["confidence"]["chest"] == "you"
    r = client.put("/api/v1/measurements", json={"values": {"waist": 78.5}})
    p = r.get_json()["profile"]
    assert p["source"] == "edited" and p["values"]["waist"] == 78.5 and p["values"]["chest"] == 90
    assert len(client.get("/api/v1/measurements/history").get_json()["profiles"]) == 2


@pytest.mark.parametrize("values,field", [
    ({"height": 165, "chest": 300}, "chest"),
    ({"height": 40}, "height"),
    ({"chest": 90}, "height"),
    ({"height": 165, "waist": "abc"}, "waist"),
])
def test_manual_entry_rejects_impossible_numbers(client, values, field):
    signup(client)
    r = client.put("/api/v1/measurements", json={"values": values})
    assert r.status_code == 422 and field in r.get_json()["error"]["fields"]


def test_delete_measurements_and_account_cascade(client, app):
    signup(client)
    client.put("/api/v1/measurements", json={"values": {"height": 165, "chest": 90}})
    assert client.delete("/api/v1/measurements").status_code == 204
    assert client.get("/api/v1/measurements").get_json()["profile"] is None
    client.put("/api/v1/measurements", json={"values": {"height": 165, "chest": 90}})
    client.delete("/api/v1/me", json={"password": "Saree2026"})
    from sqlalchemy import text
    with app.extensions["engine"].connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM body_profiles")).scalar() == 0


def test_users_cannot_see_each_other(client, app):
    signup(client, email="a@example.com")
    client.put("/api/v1/measurements", json={"values": {"height": 165, "chest": 90}})
    client.post("/api/v1/auth/logout")
    signup(client, email="b@example.com")
    assert client.get("/api/v1/measurements").get_json()["profile"] is None


def garment_photo(bg=(245, 245, 245), color=(40, 60, 200)):
    g = np.full((600, 500, 3), bg, np.uint8)
    pts = np.array([[150, 60], [350, 60], [460, 160], [400, 210], [360, 170], [360, 560], [140, 560], [140, 170], [100, 210], [40, 160]])
    cv2.fillPoly(g, [pts], color)
    return jpeg(g)


def test_garment_cutout_works_for_visitors(client):
    r = client.post("/api/v1/trial/garment", data={"photo": (io.BytesIO(garment_photo()), "kurta.jpg")},
                    headers=HDR, content_type="multipart/form-data")
    assert r.status_code == 200, r.get_json()
    body = r.get_json()
    assert body["image"].startswith("data:image/png;base64,")
    a = body["anchors"]
    assert 0.4 < a["torsoWidth"] < 0.7 and 0.9 < a["aspect"] < 1.4


def test_garment_cutout_rejects_non_images(client):
    r = client.post("/api/v1/trial/garment", data={"photo": (io.BytesIO(b"hello"), "x.jpg")},
                    headers=HDR, content_type="multipart/form-data")
    assert r.status_code == 422


# ---------------------------------------------------------------- Realistic Try-On (Leffa service faked)

class _Resp:
    def __init__(self, status, content=b""):
        self.status_code, self.content = status, content


def _realistic(client):
    return client.post("/api/v1/trial/realistic", headers=HDR, content_type="multipart/form-data",
                       data={"person": (io.BytesIO(plain_photo()), "p.jpg"), "garment": (io.BytesIO(plain_photo()), "g.jpg"),
                             "category": "kurta"})


def test_realistic_needs_sign_in(client):
    assert _realistic(client).status_code == 401


def test_realistic_returns_the_generated_photo(client, monkeypatch):
    import requests
    seen = {}

    def fake_post(url, files=None, data=None, headers=None, timeout=None):
        seen.update(url=url, category=data["category"], kind=data["kind"], files=sorted(files))
        return _Resp(200, b"\xff\xd8fake-jpeg")

    monkeypatch.setattr(requests, "post", fake_post)
    signup(client)
    r = _realistic(client)
    assert r.status_code == 200 and r.get_json()["image"].startswith("data:image/jpeg;base64,")
    assert seen["url"].endswith("/tryon") and seen["category"] == "dresses" and seen["files"] == ["garment", "person"]
    assert seen["kind"] == "kurta"  # so the engine draws it over the trousers, not as a dress


@pytest.mark.parametrize("behaviour,code", [("offline", "tryon_offline"), (503, "tryon_loading"), (500, "tryon_failed")])
def test_realistic_explains_service_problems(client, monkeypatch, behaviour, code):
    import requests

    def fake_post(*a, **kw):
        if behaviour == "offline":
            raise requests.ConnectionError("down")
        return _Resp(behaviour)

    monkeypatch.setattr(requests, "post", fake_post)
    signup(client)
    r = _realistic(client)
    assert r.get_json()["error"]["code"] == code


def test_three_photos_per_view_are_combined(client, monkeypatch):
    """Three front/side pairs of the same body: the median is saved, neck and thigh included."""
    rng = np.random.default_rng(9)
    body = synthetic.random_body(rng)
    renders = [synthetic.render(body, rng, noise=True) for _ in range(3)]
    calls = iter([x for fm, fp, sm, sp, _ in renders for x in ((fm, fp), (sm, sp))])
    monkeypatch.setattr(detector, "detect", lambda img: next(calls))
    signup(client)
    photo = plain_photo()
    r = client.post("/api/v1/measurements/scan", headers=HDR, content_type="multipart/form-data",
                    data={"heightCm": str(round(body.height)),
                          "front": [(io.BytesIO(photo), f"f{i}.jpg") for i in range(3)],
                          "side": [(io.BytesIO(photo), f"s{i}.jpg") for i in range(3)]})
    assert r.status_code == 201, r.get_json()
    v = r.get_json()["profile"]["values"]
    for k in ("chest", "waist", "hip", "neck", "thigh"):
        assert k in v and abs(v[k] - body.truth[k]) < 4.0, (k, v.get(k), body.truth[k])


def test_engine_ready_check_is_quiet_and_cached(client, app, monkeypatch):
    """Before an AI picture starts by itself the Trial Room asks if the engine is up: no error
    either way, and the engine is asked at most every 20 s."""
    import requests

    from fitverse_api import measurements as m

    calls = []

    class _H:
        status_code = 200
        def json(self):
            return {"ready": True}

    def fake_get(url, headers=None, timeout=None):
        calls.append(url)
        if "down" in url:
            raise requests.ConnectionError()
        return _H()

    monkeypatch.setattr(requests, "get", fake_get)
    monkeypatch.setitem(app.config, "TRYON_URL", "http://engine-up:5201")
    monkeypatch.setattr(m, "_READY", {"at": 0.0, "url": "", "ready": False})
    assert client.get("/api/v1/trial/realistic/ready", headers=HDR).status_code == 401
    signup(client)
    assert client.get("/api/v1/trial/realistic/ready", headers=HDR).get_json() == {"ready": True}
    assert client.get("/api/v1/trial/realistic/ready", headers=HDR).get_json() == {"ready": True}
    assert calls == ["http://engine-up:5201/health"]           # the second answer came from the cache
    monkeypatch.setitem(app.config, "TRYON_URL", "http://engine-down:5201")
    r = client.get("/api/v1/trial/realistic/ready", headers=HDR)
    assert r.status_code == 200 and r.get_json() == {"ready": False}
    monkeypatch.setitem(app.config, "TRYON_URL", "")
    assert client.get("/api/v1/trial/realistic/ready", headers=HDR).get_json() == {"ready": False}
