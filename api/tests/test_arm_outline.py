"""Arm outline (photo mode): SAM 2.1 tiny outlines each arm from the pose points; an outline is
kept only when it runs along the arm and stays inside a capsule around it."""

import io
from pathlib import Path

import cv2
import numpy as np
import pytest

from fitverse_api import arm_outline as arms

HDR = {"X-FitVerse": "1"}
FIXTURES = Path(__file__).resolve().parents[2] / "web" / "e2e" / "fixtures"


def _post(client, photo=b"", points="null"):
    data = {"points": points}
    if photo:
        data["photo"] = (io.BytesIO(photo), "p.jpg")
    return client.post("/api/v1/trial/arms", data=data, headers=HDR, content_type="multipart/form-data")


def _pose(path: Path):
    import mediapipe as mp
    from mediapipe.tasks.python import BaseOptions, vision

    model = Path(arms.__file__).resolve().parents[1] / "models" / "pose_landmarker_heavy.task"
    with vision.PoseLandmarker.create_from_options(vision.PoseLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(model)))) as pose:
        img = cv2.cvtColor(cv2.imread(str(path)), cv2.COLOR_BGR2RGB)
        r = pose.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=img))
    return [[q.x, q.y, q.visibility] for q in r.pose_landmarks[0]]


def _jpeg(w=64, h=96):
    return cv2.imencode(".jpg", np.full((h, w, 3), 128, np.uint8))[1].tobytes()


def test_points_are_required(client, monkeypatch):
    monkeypatch.setattr(arms, "available", lambda: True)
    r = _post(client, _jpeg(), "not json")
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "invalid_points"
    r = _post(client, _jpeg(), "[[0.5, 0.5]]")
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "invalid_points"


def test_says_so_when_the_model_is_missing(client, monkeypatch):
    monkeypatch.setattr(arms, "available", lambda: False)
    r = _post(client, b"x", "[]")
    assert r.status_code == 503 and r.get_json()["error"]["code"] == "arms_unavailable"


def test_a_person_too_small_is_refused(client, monkeypatch):
    monkeypatch.setattr(arms, "available", lambda: True)
    pts = [[0.5, 0.5, 0.9] for _ in range(33)]          # shoulders and hips on one spot
    r = _post(client, _jpeg(), __import__("json").dumps(pts))
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "too_small"


def test_capsule_covers_the_line_between_joints():
    cap = arms._capsule((100, 100), [(20, 50), (80, 50)], 10)
    assert cap[50, 20] and cap[50, 50] and cap[50, 80] and cap[42, 50]
    assert not cap[30, 50] and not cap[50, 95]


@pytest.mark.skipif(not arms.available(), reason="SAM 2.1 tiny ONNX not downloaded")
@pytest.mark.parametrize("name, want", [
    ("poses/pockets-waist-up.jpg", {"left": True, "right": True}),   # both arms beside the body
    ("poses/arms-across-tablet.jpg", {"left": False, "right": False}),  # crossed: skipped, drawn as before
])
def test_real_photos(client, name, want):
    path = FIXTURES / name
    r = _post(client, path.read_bytes(), __import__("json").dumps(_pose(path)))
    assert r.status_code == 200, r.get_json()
    body = r.get_json()
    assert {k: v["ok"] for k, v in body["arms"].items()} == want
    m = cv2.imdecode(np.frombuffer(__import__("base64").b64decode(body["mask"]), np.uint8), cv2.IMREAD_COLOR)
    assert m.shape[:2] == (body["h"], body["w"]) and max(m.shape[:2]) <= arms.OUT_MAX
    # a kept arm is one solid piece; a skipped arm leaves its channel empty
    for side, ch in (("left", 2), ("right", 1)):
        on = m[:, :, ch] > 127
        if want[side]:
            n, _, st, _ = cv2.connectedComponentsWithStats(on.astype(np.uint8))
            assert n == 2 and st[1, cv2.CC_STAT_AREA] > 0.005 * on.size
        else:
            assert not on.any()
