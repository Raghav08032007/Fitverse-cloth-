"""Phase 5 · Accessory Try-On: parts and anchors from accessory photos (drawn, with known geometry)."""

import io

import numpy as np
import pytest
from PIL import Image, ImageDraw

from fitverse_api import accessory as acc


def photo(draw_fn, size=(600, 600)):
    im = Image.new("RGB", size, (250, 250, 250))
    draw_fn(ImageDraw.Draw(im))
    buf = io.BytesIO()
    im.save(buf, format="PNG")
    return buf.getvalue()


def glasses(d):
    d.ellipse([90, 220, 270, 360], fill=(30, 40, 35), outline=(150, 120, 40), width=8)
    d.ellipse([330, 220, 510, 360], fill=(30, 40, 35), outline=(150, 120, 40), width=8)
    d.line([270, 260, 330, 260], fill=(150, 120, 40), width=8)
    d.line([40, 240, 90, 250], fill=(150, 120, 40), width=6)
    d.line([510, 250, 560, 240], fill=(150, 120, 40), width=6)


def earring_pair(d):
    for cx in (180, 420):
        d.line([cx, 100, cx, 160], fill=(180, 140, 40), width=6)
        d.ellipse([cx - 40, 160, cx + 40, 300], fill=(190, 150, 50))
        d.ellipse([cx - 14, 300, cx + 14, 340], fill=(240, 235, 225))


def watch(d):
    d.rectangle([255, 20, 345, 200], fill=(80, 50, 30))
    d.rectangle([255, 400, 345, 580], fill=(80, 50, 30))
    d.ellipse([200, 200, 400, 400], fill=(170, 175, 180))
    d.ellipse([220, 220, 380, 380], fill=(20, 30, 50))


def necklace(d):
    d.line([60, 40, 300, 420, 540, 40], fill=(190, 150, 50), width=10, joint="curve")
    d.polygon([(270, 410), (330, 410), (300, 500)], fill=(20, 120, 60))


def jewellery_set(d):
    d.line([60, 30, 300, 330, 540, 30], fill=(190, 150, 50), width=10, joint="curve")
    d.ellipse([270, 320, 330, 380], fill=(190, 30, 50))
    for cx in (120, 480):
        d.line([cx, 440, cx, 470], fill=(190, 150, 50), width=5)
        d.ellipse([cx - 22, 470, cx + 22, 540], fill=(190, 150, 50))


def run(draw_fn, kind, size=(600, 600)):
    from fitverse_api.measure import garment
    img = Image.open(io.BytesIO(photo(draw_fn, size))).convert("RGB")
    rgb = np.asarray(img)
    # anchors and splitting only: use a clean mask instead of the cut-out model
    alpha = ((rgb.astype(int).sum(2) < 690) * 255).astype(np.uint8)
    return acc.parts_for(kind, rgb, alpha)


def test_glasses_lens_centres():
    parts = run(glasses, "glasses")
    assert len(parts) == 1 and parts[0]["role"] == "glasses" and parts[0]["place"] == "eyes"
    a = parts[0]["anchors"]
    x0, y0, w, h = parts[0]["box"]
    lx, ly = x0 + a["lensL"][0] * w, y0 + a["lensL"][1] * h
    rx, ry = x0 + a["lensR"][0] * w, y0 + a["lensR"][1] * h
    assert abs(lx - 180) < 12 and abs(ly - 290) < 12
    assert abs(rx - 420) < 12 and abs(ry - 290) < 12
    assert a["symmetry"] > 0.9


def test_an_earring_pair_is_split_into_left_and_right_with_hooks_at_the_top():
    parts = run(earring_pair, "earrings")
    assert [p["role"] for p in parts] == ["earring", "earring"]
    assert [p["side"] for p in parts] == ["left", "right"]
    for p in parts:
        hx, hy = p["anchors"]["hook"]
        assert abs(hx - 0.5) < 0.15 and hy < 0.05


def test_watch_dial_found_between_the_straps():
    a = run(watch, "watch")[0]["anchors"]
    assert abs(a["dial"][1] - 0.5) < 0.06 and a["dialW"] > 0.85


def test_sideways_watch_photo_is_turned_upright():
    def sideways(d):
        d.rectangle([20, 255, 200, 345], fill=(80, 50, 30))
        d.rectangle([400, 255, 580, 345], fill=(80, 50, 30))
        d.ellipse([200, 200, 400, 400], fill=(20, 30, 50))
    p = run(sideways, "watch")[0]
    assert p["anchors"]["aspect"] > 1.3  # now taller than wide


def test_necklace_chain_ends_are_the_top_corners():
    a = run(necklace, "necklace")[0]["anchors"]
    assert a["endL"][0] < 0.1 and a["endR"][0] > 0.9
    assert a["endL"][1] < 0.1 and a["endR"][1] < 0.1
    assert a["hasChain"] is True


def test_jewellery_set_becomes_necklace_plus_earrings():
    parts = run(jewellery_set, "set")
    assert [p["role"] for p in parts] == ["necklace", "earring", "earring"]
    assert parts[1]["side"] == "left" and parts[2]["side"] == "right"


def test_empty_photo_is_refused():
    with pytest.raises(acc.MeasureError):
        acc.parts_for("ring", np.zeros((50, 50, 3), np.uint8), np.zeros((50, 50), np.uint8))


def test_accessory_endpoint_cuts_out_and_types_glasses(client):
    data = {"photo": (io.BytesIO(photo(glasses)), "glasses.png")}
    r = client.post("/api/v1/trial/accessory", data=data, headers={"X-FitVerse": "1"}, content_type="multipart/form-data")
    assert r.status_code == 200, r.get_json()
    out = r.get_json()
    assert out["kind"] == "glasses", out["alternatives"]
    assert out["parts"][0]["image"].startswith("data:image/png;base64,")


def test_accessory_endpoint_honours_a_chosen_type(client):
    data = {"photo": (io.BytesIO(photo(earring_pair)), "e.png"), "kind": "earrings"}
    r = client.post("/api/v1/trial/accessory", data=data, headers={"X-FitVerse": "1"}, content_type="multipart/form-data")
    assert r.status_code == 200
    assert [p["role"] for p in r.get_json()["parts"]] == ["earring", "earring"]


def test_accessory_endpoint_needs_the_upload_header(client):
    r = client.post("/api/v1/trial/accessory", data={"photo": (io.BytesIO(photo(glasses)), "g.png")}, content_type="multipart/form-data")
    assert r.status_code == 403
