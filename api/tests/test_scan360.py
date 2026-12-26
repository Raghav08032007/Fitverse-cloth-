"""360° Body Scan: the turn maths, the per-frame pipeline and the endpoint."""

from io import BytesIO

import numpy as np
import pytest

from fitverse_api.measure import geometry, scan360
from fitverse_api.measure.geometry import Pose
from fitverse_api.measure.turn360 import coverage_gap, tape_length

from conftest import signup


def ramanujan(a, b):
    return np.pi * (3 * (a + b) - np.sqrt((3 * a + b) * (a + 3 * b)))


# ------------------------------------------------------------------ maths

def test_tape_length_of_an_ellipse_from_widths():
    a, b = 16.0, 11.0  # half-width and half-depth, cm
    for k in (6, 8, 12, 16):
        th = np.arange(k) * 2 * np.pi / k + 0.3
        w = 2 * np.sqrt((a * np.cos(th)) ** 2 + (b * np.sin(th)) ** 2)
        assert abs(tape_length(th, w) - ramanujan(a, b)) < 0.6


def test_tape_length_of_a_square_ish_torso_beats_the_ellipse_guess():
    # Rounded rectangle 32 × 22 cm, corner radius 6: what a tape reads is its convex perimeter.
    W, D, r = 32.0, 22.0, 6.0
    truth = 2 * (W - 2 * r) + 2 * (D - 2 * r) + 2 * np.pi * r
    th = np.arange(12) * np.pi / 6
    # support width of a rounded rectangle at angle θ
    w = (W - 2 * r) * np.abs(np.cos(th)) + (D - 2 * r) * np.abs(np.sin(th)) + 2 * r
    # 12 views at 30° under-sample these fairly sharp corners (1.4 cm); real torsos are rounder
    # (0.7 cm on Anny bodies without noise). The ellipse through width and depth is ~12 cm short.
    assert abs(tape_length(th, w) - truth) < 1.6
    assert abs(ramanujan(W / 2, D / 2) - truth) > 5


def test_noise_and_one_bad_frame_are_tolerated():
    rng = np.random.default_rng(1)
    a, b = 15.0, 12.0
    th = np.arange(12) * np.pi / 6
    w = 2 * np.sqrt((a * np.cos(th)) ** 2 + (b * np.sin(th)) ** 2) * (1 + rng.normal(0, 0.015, 12))
    w[4] *= 1.4  # a hand in front of the body in one frame
    est = th + np.radians(rng.normal(0, 10, 12))
    assert abs(tape_length(est, w) - ramanujan(a, b)) < 2.0


def test_coverage_gap():
    assert coverage_gap(np.radians(np.arange(0, 360, 30))) == pytest.approx(30)
    assert coverage_gap(np.radians([0, 10, 20, 30])) > 140  # barely turned


# ------------------------------------------------------------------ frames

H_PX = 900
LEVELS = {  # fraction of height from the top → (half-width, half-depth) in cm
    0.13: (6.0, 5.6), 0.16: (7.0, 6.5), 0.18: (19.0, 9.0), 0.25: (16.5, 11.5), 0.30: (17.0, 12.0),
    0.36: (14.5, 10.5), 0.42: (13.8, 10.0), 0.48: (17.5, 12.5), 0.52: (18.0, 13.0), 0.56: (16.0, 12.0),
    0.60: (14.0, 11.0), 0.75: (9.0, 9.0), 0.95: (6.0, 6.0),
}
HEIGHT = 170.0


def _half(f, th):
    ks = sorted(LEVELS)
    a = np.interp(f, ks, [LEVELS[k][0] for k in ks])
    b = np.interp(f, ks, [LEVELS[k][1] for k in ks])
    return np.sqrt((a * np.cos(th)) ** 2 + (b * np.sin(th)) ** 2)


def render_turn(th: float):
    """Mask + landmarks of a body turned by θ, arms out at shoulder height."""
    W = 700
    s = H_PX / HEIGHT
    top = 40
    mask = np.zeros((top + H_PX + 40, W), bool)
    cx = W / 2
    for y in range(top, top + H_PX):
        f = (y - top) / H_PX
        if f < 0.12:  # head
            hw = 9.0 * np.sqrt(max(0, 1 - ((f - 0.065) / 0.066) ** 2))
        elif f > 0.53:  # two legs, side by side across the body
            leg = _half(f, th) * 0.5
            off = 5.5 * np.cos(th) * s
            for sign in (-1, 1):
                x0 = int(cx + sign * off - leg * s)
                mask[y, max(0, x0): int(cx + sign * off + leg * s)] = True
            continue
        else:
            hw = _half(f, th)
        mask[y, int(cx - hw * s): int(cx + hw * s) + 1] = True
    # arms out at shoulder height (rows 0.18–0.21), along the shoulder line
    span = 80 * abs(np.cos(th)) * s
    ya, yb = top + int(0.185 * H_PX), top + int(0.21 * H_PX)
    mask[ya:yb, int(cx - span): int(cx + span)] = True
    lm = np.zeros((33, 3))
    lm[:, 2] = 0.99

    def put(i, x, f):
        lm[i] = (x, top + f * H_PX, 0.99)
    half_sh = 19.0 * np.cos(th) * s * 0.85
    put(0, cx, 0.07); put(9, cx - 2, 0.10); put(10, cx + 2, 0.10)
    put(11, cx + half_sh, 0.19); put(12, cx - half_sh, 0.19)
    put(13, cx + span * 0.6, 0.195); put(14, cx - span * 0.6, 0.195); put(15, cx + span * 0.95, 0.195); put(16, cx - span * 0.95, 0.195)
    put(23, cx + 9 * np.cos(th) * s, 0.52); put(24, cx - 9 * np.cos(th) * s, 0.52)
    put(25, cx + 6 * s, 0.72); put(26, cx - 6 * s, 0.72); put(27, cx + 5.5 * s, 0.955); put(28, cx - 5.5 * s, 0.955)
    for i, x in ((29, 5.5), (30, -5.5), (31, 6.0), (32, -6.0)):
        put(i, cx + x * s, 0.99)
    return mask, Pose(lm)


def tape_truth(f):
    ks = sorted(LEVELS)
    a = np.interp(f, ks, [LEVELS[k][0] for k in ks])
    b = np.interp(f, ks, [LEVELS[k][1] for k in ks])
    return ramanujan(a, b)


def test_measure_turn_recovers_the_bodys_tape_lengths():
    th = np.radians(np.arange(12) * 30.0)
    frames = [render_turn(t) for t in th]
    r = scan360.measure_turn(frames, list(np.degrees(th)), HEIGHT)
    # levels: shoulder line at 0.19, hips at 0.52 → chest band 0.27–0.34, waist 0.355–0.487, hip 0.47–0.62
    fs = np.linspace(0.12, 0.65, 400)
    sh, hp = 0.19, 0.52

    def band(lo, hi):
        return fs[(fs >= sh + lo * (hp - sh)) & (fs <= sh + hi * (hp - sh))]
    chest = max(tape_truth(f) for f in band(0.25, 0.45))
    waist = min(tape_truth(f) for f in band(0.50, 0.90))
    hip = max(tape_truth(f) for f in band(0.85, 1.30))
    assert abs(r.values["chest"] - chest) < 2.0, (r.values, chest)
    assert abs(r.values["waist"] - waist) < 2.0, (r.values, waist)
    assert abs(r.values["hip"] - hip) < 2.5, (r.values, hip)
    assert r.confidence["chest"] == "good"


def test_a_half_turn_is_refused():
    th = np.radians(np.arange(5) * 15.0)
    with pytest.raises(geometry.MeasureError) as e:
        scan360.measure_turn([render_turn(t) for t in th], list(np.degrees(th)), HEIGHT)
    assert e.value.code == "turn_incomplete"


# ------------------------------------------------------------------ endpoint

def _png():
    from PIL import Image
    buf = BytesIO()
    Image.new("RGB", (40, 60), (200, 200, 200)).save(buf, format="JPEG")
    return buf.getvalue()


def test_scan360_endpoint_saves_measurements(client, monkeypatch):
    from fitverse_api.measure import detector
    th = list(np.arange(12) * 30.0)
    renders = iter([render_turn(np.radians(t)) for t in th])
    monkeypatch.setattr(detector, "decode", lambda data: np.zeros((10, 10, 3), np.uint8))
    monkeypatch.setattr(detector, "detect", lambda img: next(renders))
    signup(client)
    data = {"heightCm": str(HEIGHT), "yaws": ",".join(f"{t:.1f}" for t in th),
            "frame": [(BytesIO(_png()), f"f{i}.jpg") for i in range(12)]}
    r = client.post("/api/v1/measurements/scan360", data=data, headers={"X-FitVerse": "1"}, content_type="multipart/form-data")
    assert r.status_code == 201, r.get_json()
    v = r.get_json()["profile"]["values"]
    assert {"chest", "waist", "hip", "height"} <= set(v)
    assert v["height"] == HEIGHT
    assert client.get("/api/v1/measurements").get_json()["profile"]["values"]["chest"] == v["chest"]


def test_scan360_needs_angles_for_every_frame(client):
    signup(client)
    data = {"heightCm": "170", "yaws": "0,30", "frame": [(BytesIO(_png()), f"f{i}.jpg") for i in range(3)]}
    r = client.post("/api/v1/measurements/scan360", data=data, headers={"X-FitVerse": "1"}, content_type="multipart/form-data")
    assert r.status_code == 422


def test_scan360_needs_sign_in(client):
    r = client.post("/api/v1/measurements/scan360", data={"yaws": "0"}, headers={"X-FitVerse": "1"}, content_type="multipart/form-data")
    assert r.status_code == 401
