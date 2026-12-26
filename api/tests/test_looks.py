"""Phase 6 · Complete Look: skin tone and face shape, styling rules, saved looks, looks on boards."""

import base64
import io
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from fitverse_api import look_analysis as la
from fitverse_api import look_style as style
from fitverse_api.looks import LOOK_MEDIA
from fitverse_api.wardrobe_tagger import PALETTE

from conftest import signup
from test_wardrobe import _add

FIXTURES = Path(__file__).resolve().parents[2] / "web" / "e2e" / "fixtures"
UP = {"X-FitVerse": "1"}


# ------------------------------------------------------------------ analysis

def test_tone_bands_are_ordered_and_cover_the_scale():
    assert la.TONE_BANDS == sorted(la.TONE_BANDS, reverse=True)
    assert la.tone_of(90)[0] == 1 and la.tone_of(10)[0] == 10
    assert la.tone_of(66)[0] == 3 and la.tone_of(66)[1] == [2, 3, 4]
    assert la.tone_of(5)[1] == [9, 10]


def test_white_balance_undoes_a_warm_bulb_on_the_eye_whites():
    rgb = np.asarray(Image.open(FIXTURES / "face-colour-3.jpg").convert("RGB"))
    lm = la.landmarks(rgb)
    warm = la._srgb(la._lin(rgb.astype(float)) * np.array([1.25, 1.0, 0.7])).astype(np.uint8)
    gains, info = la.white_balance(warm, lm)
    assert info["used"] and info["cast"] == "warm"
    assert gains[0] < 0.95 and gains[2] > 1.05  # red down, blue up


def test_analysis_of_a_colour_face_photo():
    r = la.analyse((FIXTURES / "face-colour-3.jpg").read_bytes())
    assert 1 <= r["tone"] <= 10 and r["tone"] in r["nearTones"]
    assert r["faceShape"] in style.FACE_TIPS and len(r["shapeScores"]) == 3
    assert set(r["ratios"]) == {"length", "forehead", "jaw", "chin"}
    assert abs(r["yaw"]) < 20
    assert r["credit"].startswith("Monk Skin Tone Scale")


def test_a_deeper_skin_reads_deeper_than_a_lighter_one():
    deep = la.analyse((FIXTURES / "face-colour-1.jpg").read_bytes())
    light = la.analyse((FIXTURES / "face-colour-4.jpg").read_bytes())
    assert deep["tone"] >= light["tone"] + 4


def test_black_and_white_photo_is_refused():
    img = Image.open(FIXTURES / "face-colour-3.jpg").convert("L").convert("RGB")
    buf = io.BytesIO(); img.save(buf, "JPEG")
    with pytest.raises(la.MeasureError) as e:
        la.analyse(buf.getvalue())
    assert e.value.code == "grey_photo"


def test_no_face_is_refused():
    buf = io.BytesIO(); Image.new("RGB", (400, 400), (200, 180, 160)).save(buf, "JPEG")
    with pytest.raises(la.MeasureError) as e:
        la.analyse(buf.getvalue())
    assert e.value.code == "no_face"


def test_face_shape_rules_on_textbook_ratios():
    pick = lambda **r: style_shape(r)  # noqa: E731
    assert pick(length=1.2, forehead=0.9, jaw=0.86, chin=0.62) in ("round", "square")
    assert pick(length=1.62, forehead=0.9, jaw=0.82, chin=0.56) == "oblong"
    assert pick(length=1.3, forehead=0.97, jaw=0.68, chin=0.38) == "heart"
    assert pick(length=1.36, forehead=0.78, jaw=0.7, chin=0.42) == "diamond"
    assert pick(length=1.42, forehead=0.89, jaw=0.76, chin=0.5) == "oval"


def style_shape(r):
    return la.face_shape(r)[0][0]


# ------------------------------------------------------------------ styling rules

@pytest.mark.parametrize("answers,expected", [
    ({"veins": "green", "metal": "gold", "sun": "tans"}, "warm"),
    ({"veins": "blue", "metal": "silver", "sun": "burns"}, "cool"),
    ({"veins": "green", "metal": "silver", "sun": "both"}, "neutral"),
    ({"veins": "both", "metal": "gold", "sun": "tans"}, "warm"),
    ({"veins": "blue", "metal": "gold", "sun": "burns"}, "neutral"),
])
def test_undertone_quiz(answers, expected):
    assert style.undertone_from_answers(answers) == expected


def test_quiz_needs_every_answer():
    with pytest.raises(ValueError):
        style.undertone_from_answers({"veins": "green"})


@pytest.mark.parametrize("depth", style.DEPTHS)
@pytest.mark.parametrize("under", style.UNDERTONES)
def test_colours_are_real_palette_names_and_never_also_avoided(depth, under):
    out = style.colours_for(depth, under)
    picks = {c["name"] for c in out["clothes"]}
    assert 6 <= len(picks) <= 10 and picks <= set(PALETTE)
    assert not picks & {c["name"] for c in out["avoid"]}
    assert len(out["lipsticks"]) == 4 and all(l["hex"].startswith("#") for l in out["lipsticks"])
    assert out["metal"] in ("gold", "silver", "gold or silver")


def test_warm_and_cool_get_different_palettes_and_metals():
    w, c = style.colours_for("medium", "warm"), style.colours_for("medium", "cool")
    assert w["metal"] == "gold" and c["metal"] == "silver"
    assert "mustard" in {x["name"] for x in w["clothes"]} and "mustard" in {x["name"] for x in c["avoid"]}


@pytest.mark.parametrize("shape", list(style.FACE_TIPS))
def test_every_face_shape_has_tips(shape):
    t = style.face_tips(shape)
    assert t["frames"] and t["earrings"] and t["hair"]


def test_office_look_is_natural_and_wedding_look_is_bold():
    office = style.suggest_look(["navy", "white"], "office", "medium", "warm")
    wedding = style.suggest_look(["maroon", "gold"], "wedding", "medium", "warm")
    assert office["makeup"]["lipstick"]["name"] == style.LIPSTICKS[("medium", "warm")][0][0]  # the nude
    assert office["makeup"]["liner"] == "none" and office["makeup"]["bindi"] is False
    assert wedding["makeup"]["liner"] == "winged" and wedding["makeup"]["bindi"] is True
    assert wedding["metal"] == "gold" and "jhumka" in wedding["accessories"]


def test_a_loud_red_outfit_gets_a_quiet_lip_at_a_festival():
    out = style.suggest_look(["red"], "festival", "deep", "cool")
    assert out["makeup"]["lipstick"]["name"] == style.LIPSTICKS[("deep", "cool")][0][0]
    assert "lets the red outfit lead" in out["reasons"][0]


def test_cool_outfit_gets_silver():
    assert style.suggest_look(["navy", "lavender"], "party", "light", "neutral")["metal"] == "silver"


def test_unknown_occasion_or_no_colours_is_refused():
    with pytest.raises(ValueError):
        style.suggest_look(["red"], "moon landing")
    with pytest.raises(ValueError):
        style.suggest_look(["not-a-colour"], "office")


# ------------------------------------------------------------------ endpoints

def _photo(name):
    return {"photo": (io.BytesIO((FIXTURES / name).read_bytes()), name)}


def test_analyse_endpoint_returns_tone_shape_and_tips(client):
    r = client.post("/api/v1/looks/analyse", data=_photo("face-colour-2.jpg"), headers=UP, content_type="multipart/form-data")
    assert r.status_code == 200, r.get_json()
    out = r.get_json()
    assert out["faceTips"]["shape"] == out["faceShape"]
    assert out["toneHex"] == la.MST[out["tone"] - 1]


def test_analyse_endpoint_needs_the_upload_header_and_a_face(client):
    assert client.post("/api/v1/looks/analyse", data=_photo("face-colour-2.jpg"), content_type="multipart/form-data").status_code == 403
    buf = io.BytesIO(); Image.new("RGB", (300, 300), "white").save(buf, "JPEG"); buf.seek(0)
    r = client.post("/api/v1/looks/analyse", data={"photo": (buf, "x.jpg")}, headers=UP, content_type="multipart/form-data")
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "no_face"


def test_basics_and_colours_need_no_account(client):
    b = client.get("/api/v1/looks/basics").get_json()
    assert len(b["tones"]) == 10 and len(b["quiz"]) == 3
    r = client.post("/api/v1/looks/colours", json={"tone": 6, "answers": {"veins": "green", "metal": "gold", "sun": "tans"}})
    assert r.status_code == 200 and r.get_json()["undertone"] == "warm" and r.get_json()["depth"] == "medium"
    assert client.post("/api/v1/looks/colours", json={"tone": 11, "undertone": "warm"}).status_code == 422
    assert client.post("/api/v1/looks/colours", json={"tone": 4}).status_code == 422


def test_style_profile_saves_only_results(client):
    assert client.get("/api/v1/looks/profile").status_code == 401
    signup(client)
    assert client.get("/api/v1/looks/profile").get_json()["profile"] is None
    r = client.put("/api/v1/looks/profile", json={"tone": 7, "toneEstimate": 6, "answers": {"veins": "blue", "metal": "silver", "sun": "burns"},
                                                  "faceShape": "heart", "ratios": {"length": 1.3, "jaw": 0.7, "evil": 3}})
    p = r.get_json()["profile"]
    assert r.status_code == 200 and p["undertone"] == "cool" and p["depth"] == "deep" and p["toneEstimate"] == 6
    assert p["faceTips"]["shape"] == "heart" and p["ratios"] == {"length": 1.3, "jaw": 0.7}
    assert p["metal"] == "silver" and p["lipsticks"]
    assert client.put("/api/v1/looks/profile", json={"tone": 7, "undertone": "warm", "faceShape": "egg"}).status_code == 422
    assert client.delete("/api/v1/looks/profile").status_code == 204
    assert client.get("/api/v1/looks/profile").get_json()["profile"] is None


def test_suggest_uses_profile_and_wardrobe_pieces(client):
    r = client.post("/api/v1/looks/suggest", json={"occasion": "wedding", "colors": ["maroon", "gold"]})
    assert r.status_code == 200 and r.get_json()["personal"] is False
    signup(client)
    client.put("/api/v1/looks/profile", json={"tone": 8, "undertone": "cool"})
    saree = _add("asha@example.com", "saree", "teal")
    out = client.post("/api/v1/looks/suggest", json={"occasion": "festival", "itemIds": [saree]}).get_json()
    assert out["personal"] is True and out["outfit"][0]["name"] == "teal"
    assert out["makeup"]["lipstick"]["name"] in {n for n, _ in style.LIPSTICKS[("deep", "cool")]}
    assert out["metal"] == "silver"
    assert client.post("/api/v1/looks/suggest", json={"occasion": "festival", "itemIds": [99999]}).status_code == 422


LOOK = {"name": "Sangeet night", "occasion": "wedding", "accessories": [{"id": "sample-jhumka", "name": "Gold jhumkas", "kind": "earrings"}],
        "hair": {"shade": "Burgundy", "hex": "#5c1628", "style": "highlights", "strength": 0.6},
        "makeup": {"lipstick": {"name": "Brick red", "hex": "#962b22"}, "finish": "matte", "kajal": True, "liner": "winged",
                   "bindi": {"name": "Red", "hex": "#b3121f"}}}


def _png_data_url():
    buf = io.BytesIO(); Image.new("RGB", (64, 80), (180, 60, 60)).save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def test_saved_looks_crud_with_photo(client):
    signup(client)
    k = _add("asha@example.com", "lehenga", "maroon")
    r = client.post("/api/v1/looks/saved", json={**LOOK, "itemIds": [k], "photo": _png_data_url()})
    assert r.status_code == 201, r.get_json()
    look = r.get_json()["look"]
    assert look["photo"] and look["makeup"]["liner"] == "winged" and look["occasionLabel"] == "Wedding"
    photo = client.get(look["photo"])
    assert photo.status_code == 200 and photo.mimetype == "image/jpeg"
    photo.close()  # Windows can't delete a file that is still being sent
    assert len(client.get("/api/v1/looks/saved").get_json()["looks"]) == 1
    assert client.patch(f"/api/v1/looks/saved/{look['id']}", json={"name": "Sangeet"}).get_json()["look"]["name"] == "Sangeet"
    # drop the photo, keep the look
    files_before = set(LOOK_MEDIA.iterdir())
    assert client.delete(f"/api/v1/looks/saved/{look['id']}/photo").get_json()["look"]["photo"] is None
    assert len(set(LOOK_MEDIA.iterdir())) == len(files_before) - 1
    assert client.delete(f"/api/v1/looks/saved/{look['id']}").status_code == 204
    assert client.get(f"/api/v1/looks/saved/{look['id']}").status_code == 404


def test_saved_look_validation(client):
    signup(client)
    assert client.post("/api/v1/looks/saved", json={"name": "Empty"}).status_code == 422
    assert client.post("/api/v1/looks/saved", json={**LOOK, "hair": {**LOOK["hair"], "hex": "red"}}).status_code == 422
    assert client.post("/api/v1/looks/saved", json={**LOOK, "occasion": "moon"}).status_code == 422
    assert client.post("/api/v1/looks/saved", json={**LOOK, "photo": "data:image/png;base64,@@@"}).status_code == 422
    # someone else's wardrobe piece
    other = signup(client, email="ravi@example.com", name="Ravi") and _add("ravi@example.com", "kurta", "gold")
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/login", json={"email": "asha@example.com", "password": "Saree2026"})
    assert client.post("/api/v1/looks/saved", json={**LOOK, "itemIds": [other]}).status_code == 422


def test_saved_look_with_multipart_photo(client):
    signup(client)
    import json
    buf = io.BytesIO((FIXTURES / "face-colour-2.jpg").read_bytes())
    r = client.post("/api/v1/looks/saved", data={"look": json.dumps(LOOK), "photo": (buf, "me.jpg")}, headers=UP,
                    content_type="multipart/form-data")
    assert r.status_code == 201 and r.get_json()["look"]["photo"]


def test_other_people_cannot_see_my_looks(client):
    signup(client)
    lid = client.post("/api/v1/looks/saved", json={**LOOK, "photo": _png_data_url()}).get_json()["look"]["id"]
    client.post("/api/v1/auth/logout")
    signup(client, email="ravi@example.com", name="Ravi")
    assert client.get(f"/api/v1/looks/saved/{lid}").status_code == 404
    assert client.get(f"/api/v1/looks/saved/{lid}/photo").status_code == 404
    assert client.delete(f"/api/v1/looks/saved/{lid}").status_code == 404


def test_a_saved_look_goes_on_a_family_board(client, app):
    signup(client)
    k = _add("asha@example.com", "saree", "maroon")
    lid = client.post("/api/v1/looks/saved", json={**LOOK, "itemIds": [k], "photo": _png_data_url()}).get_json()["look"]["id"]
    token = client.post("/api/v1/boards", json={"title": "Priya's wedding", "kind": "wedding"}).get_json()["board"]["token"]
    r = client.post(f"/api/v1/boards/{token}/entries", json={"member": "Asha", "lookId": lid})
    assert r.status_code == 201, r.get_json()
    e = r.get_json()["board"]["entries"][0]
    assert e["look"]["name"] == "Sangeet night" and e["items"][0]["colors"][0]["name"] == "maroon"  # pieces came with it
    assert client.post(f"/api/v1/boards/{token}/entries", json={"member": "Asha"}).status_code == 422
    with app.test_client() as anon:
        seen = anon.get(e["look"]["photo"])
        assert seen.status_code == 200  # visible to the family via the board link
        seen.close()
        assert anon.get(f"/api/v1/boards/{token}/looks/{lid + 1}/photo").status_code == 404
    # Ravi can't put Asha's look on the board
    client.post("/api/v1/auth/logout")
    signup(client, email="ravi@example.com", name="Ravi")
    assert client.post(f"/api/v1/boards/{token}/entries", json={"member": "Ravi", "lookId": lid}).status_code == 422
    # deleting the look takes it off the board
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/login", json={"email": "asha@example.com", "password": "Saree2026"})
    client.delete(f"/api/v1/looks/saved/{lid}")
    assert client.get(f"/api/v1/boards/{token}").get_json()["board"]["entries"] == []


def test_deleting_the_account_removes_look_photos(client):
    signup(client)
    look = client.post("/api/v1/looks/saved", json={**LOOK, "photo": _png_data_url()}).get_json()["look"]
    from fitverse_api.db import SessionLocal
    from fitverse_api.models import SavedLook
    f = LOOK_MEDIA / SessionLocal.get(SavedLook, look["id"]).photo
    assert f.exists()
    assert client.delete("/api/v1/me", json={"password": "Saree2026"}).status_code == 204
    assert not f.exists()
