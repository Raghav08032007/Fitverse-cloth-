"""Garment from a model photo: when a store picture shows someone wearing the garment, the cut-out
keeps only the garment (engine's /garment, or a rough version here when the engine is off). The
engine's own work (ai-cloud/worn_garment.py) is tested with the engine; here: when the route asks
it, and what it does with each answer. Models are swapped for stand-ins so the tests stay fast."""

import base64
import io

import cv2
import numpy as np
import pytest
import requests
from PIL import Image

from fitverse_api import wardrobe_tagger as wt
from fitverse_api.measure import garment

HDR = {"X-FitVerse": "1"}
W, H = 200, 300


def _jpeg():
    img = np.full((H, W, 3), 230, np.uint8)
    img[40:280, 40:160] = (40, 60, 200)
    return cv2.imencode(".jpg", img)[1].tobytes()


def _engine_png(box=(60, 50, 140, 200), size=(W, H)):
    a = np.zeros((size[1], size[0], 4), np.uint8)
    x0, y0, x1, y1 = box
    a[y0:y1, x0:x1] = (200, 30, 30, 255)
    buf = io.BytesIO()
    Image.fromarray(a, "RGBA").save(buf, "PNG")
    return buf.getvalue()


class _R:
    def __init__(self, status, body=b"", ctype="image/png", kind="dress"):
        self.status_code, self.content = status, body
        self.headers = {"Content-Type": ctype, "X-Garment-Kind": kind}


@pytest.fixture
def stand_ins(monkeypatch, app):
    """The plain cut-out is the whole blue block (the 'person'); the person check says yes."""
    def alpha(img, quality="fast"):
        a = np.zeros((img.height, img.width), np.uint8)
        a[40:280, 40:160] = 255
        return a
    monkeypatch.setattr(garment, "cutout_alpha", alpha)
    monkeypatch.setattr(garment, "_worn", lambda img, a: (True, None))
    monkeypatch.setitem(app.config, "TRYON_URL", "http://engine")


def _post(client):
    return client.post("/api/v1/trial/garment", data={"photo": (io.BytesIO(_jpeg()), "g.jpg")}, headers=HDR,
                       content_type="multipart/form-data")


def _size(j):
    return Image.open(io.BytesIO(base64.b64decode(j["image"].split(",")[1]))).size


def test_a_garment_picture_is_cut_out_as_before(client, stand_ins, monkeypatch):
    monkeypatch.setattr(garment, "_worn", lambda img, a: (False, None))
    monkeypatch.setattr(requests, "post", lambda *a, **k: pytest.fail("the engine isn't asked about a garment-only picture"))
    r = _post(client)
    assert r.status_code == 200
    j = r.get_json()
    assert "worn" not in j and _size(j) == (120, 240)


def test_a_model_photo_keeps_only_what_the_engine_found(client, app, stand_ins, monkeypatch):
    seen = {}

    def post(url, files=None, headers=None, timeout=None, **_):
        seen.update(url=url, headers=headers, timeout=timeout, name=files["photo"][0])
        return _R(200, _engine_png())
    monkeypatch.setitem(app.config, "TRYON_TOKEN", "k")
    monkeypatch.setattr(requests, "post", post)
    r = _post(client)
    assert r.status_code == 200
    j = r.get_json()
    assert j["worn"] is True and j["kind"] == "dress" and j["filled"] == "engine"
    assert _size(j) == (80, 150)  # the engine's garment, not the whole person
    assert seen["url"] == "http://engine/garment" and seen["headers"] == {"Authorization": "Bearer k"} and seen["timeout"] == 30


@pytest.mark.parametrize("answer", [_R(500, b"{}", "application/json"), _R(200, b"<html>", "text/html"),
                                    _R(200, _engine_png(size=(100, 100))), requests.ConnectionError()])
def test_engine_trouble_falls_back_to_the_rough_version(client, stand_ins, monkeypatch, answer):
    def post(*a, **k):
        if isinstance(answer, Exception):
            raise answer
        return answer
    monkeypatch.setattr(requests, "post", post)

    def rough(rgb, alpha, pose):
        a = np.zeros_like(alpha)
        a[40:150, 40:160] = 255  # the top half: the top without the trousers
        return a, "top"
    monkeypatch.setattr(garment, "_rough_garment", rough)
    j = _post(client).get_json()
    assert j["worn"] is True and j["kind"] == "top" and j["filled"] == "rough" and _size(j) == (120, 110)


def test_engine_off_uses_the_rough_version(client, app, stand_ins, monkeypatch):
    monkeypatch.setitem(app.config, "TRYON_URL", "")
    monkeypatch.setattr(requests, "post", lambda *a, **k: pytest.fail("no engine to ask"))
    monkeypatch.setattr(garment, "_rough_garment", lambda rgb, alpha, pose: (alpha, "top"))
    j = _post(client).get_json()
    assert j["filled"] == "rough"


def test_no_top_or_dress_in_view_keeps_the_plain_cut_out(client, stand_ins, monkeypatch):
    # e.g. jeans photographed on someone's legs: the engine finds no top or dress (204)
    monkeypatch.setattr(requests, "post", lambda *a, **k: _R(204))
    j = _post(client).get_json()
    assert j["worn"] is True and j["kind"] is None and _size(j) == (120, 240)


def test_nothing_left_says_so(client, stand_ins, monkeypatch):
    monkeypatch.setattr(requests, "post", lambda *a, **k: _R(200, _engine_png(box=(0, 0, 3, 3))))
    r = _post(client)
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "no_garment"


def _pose(knee=0.0, ankle=0.0):
    from fitverse_api.measure.geometry import L_ANK, L_KNEE, Pose
    lm = np.zeros((33, 3), np.float32)
    lm[:, 2] = 1.0
    lm[[L_KNEE, L_KNEE + 1], 2] = knee
    lm[[L_ANK, L_ANK + 1], 2] = ankle
    return Pose(lm)


def test_a_pose_without_skin_or_legs_is_not_a_person(monkeypatch):
    # the pose finder "sees" people on dress forms and in printed tees; skin or legs decide
    img, a = Image.new("RGB", (W, H)), np.zeros((H, W), np.uint8)
    monkeypatch.setattr(wt, "find_person", lambda rgb: _pose(knee=0.26, ankle=0.19))  # the dress form
    monkeypatch.setattr(wt, "skin_share", lambda rgb, a: 0.0)
    assert garment._worn(img, a) == (False, None)
    monkeypatch.setattr(wt, "find_person", lambda rgb: _pose(knee=0.99, ankle=0.87))  # tights, face out of frame
    assert garment._worn(img, a)[0] is True
    monkeypatch.setattr(wt, "find_person", lambda rgb: None)
    monkeypatch.setattr(wt, "skin_share", lambda rgb, a: 0.3)
    assert garment._worn(img, a) == (True, None)


def test_the_switch_turns_it_off(client, app, stand_ins, monkeypatch):
    monkeypatch.setitem(app.config, "GARMENT_FROM_MODEL", False)
    monkeypatch.setattr(garment, "_worn", lambda img, a: pytest.fail("not checked when off"))
    j = _post(client).get_json()
    assert "worn" not in j and _size(j) == (120, 240)
