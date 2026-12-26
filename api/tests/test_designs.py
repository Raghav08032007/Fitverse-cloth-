"""Phase 7 · Design Studio, Spec Sheet, Trend Board."""

import io
from datetime import timedelta

import pytest
from PIL import Image

from fitverse_api import design_spec as ds
from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.designs import DESIGN_MEDIA, rising_scores
from fitverse_api.models import Design, DesignVote

from conftest import signup

HDR = {"X-FitVerse": "1"}
BODY_B = {"height": 172, "neck": 38, "shoulder": 44, "chest": 100, "waist": 88, "hip": 102, "sleeve": 62, "torso": 50, "outseam": 106}
BODY_C = {"height": 150, "neck": 32, "shoulder": 35, "chest": 84, "waist": 70, "hip": 92, "sleeve": 52, "torso": 43, "outseam": 92}
KURTA = {"template": "kurta", "color": "#1e2747", "print": {"kind": "buta", "color": "#f0e2c0"}}


def m(spec: dict) -> dict:
    return {x["key"]: x["value"] for x in spec["measurements"]}


def fabric(spec: dict) -> dict:
    return {f["width"]: f["metres"] for f in spec["fabric"]}


# ------------------------------------------------------------------ spec maths, against hand calculations

def test_spec_kurta_regular_hand_calculated():
    s = ds.spec({"template": "kurta"}, BODY_B)
    v = m(s)
    # ease regular (10, 12, 12): 100+10, 88+12, 102+12; shoulder 44+1
    assert (v["chest"], v["waist"], v["hip"], v["shoulder"]) == (110.0, 100.0, 114.0, 45.0)
    # S = 50 − 0.09·172 = 34.52; F = 34.52 + 106 = 140.52; knee = F·(0.72−0.18)/0.82 = 92.537; +4 cm to HPS
    assert v["length"] == 96.5
    assert v["hem"] == 114.0                      # straight: hem = finished hip
    assert v["slit"] == 42.5                      # knee 92.537 − hip 50
    assert v["sleeve"] == 46.5                    # 62 × 0.75
    assert v["bicep"] == 38.0                     # 0.33·100 + 5
    assert v["opening"] == 26.0                   # 38 + (0.18·100 + 4 − 38)·0.75
    assert v["armhole"] == 47.0                   # 38 + 9
    assert v["neckWidth"] == 13.7                 # 38/3 + 1
    assert (v["neckFront"], v["neckBack"]) == (9.0, 3.0)
    # 140 cm: two panels 2·(114/2+3)=120 fit across → 100.54 cm; sleeves 2·41 fit → +49.5;
    # 1.5004 m × 1.08 (cotton) + 0.25 = 1.870 → 2.0.  110 cm: panels in two rows → 2.956 → 3.0
    assert fabric(s) == {110: 3.0, 140: 2.0}
    est = {x["key"] for x in s["measurements"] if x["estimated"]}
    assert est == {"bicep", "armhole", "opening"}


def test_spec_flared_sleeveless_dress_hand_calculated():
    s = ds.spec({"template": "dress", "silhouette": "flared", "fit": "slim", "level": 4, "sleeve": 0,
                 "neckline": "v", "fabric": "georgette"}, BODY_B)
    v = m(s)
    assert (v["chest"], v["waist"], v["hip"], v["shoulder"]) == (105.0, 93.0, 110.0, 44.0)   # dress slim (5, 5, 8)
    assert v["length"] == 118.8                   # calf = 140.52·0.67/0.82 = 114.816, + 4
    assert v["hem"] == 220.0                      # 110 × 2.0
    assert "sleeve" not in v and v["armhole"] == 43.0   # 0.33·100 + 3 + 7, with facing
    assert v["neckFront"] == 16.0 and "slit" not in v
    # nested flared panels: 105/2 + 220/2 + 6 = 168.5 → two rows of 122.816 → 2.456 + 0.25 → 2.75 (no shrink)
    assert fabric(s) == {110: 2.75, 140: 2.75}


def test_spec_blouse_on_the_standard_body_hand_calculated():
    body, filled = ds.complete_body(None)
    assert set(filled) == set(ds.STANDARD_M)
    s = ds.spec({"template": "blouse"}, body)
    v = m(s)
    assert (v["chest"], v["waist"], v["shoulder"]) == (94.0, 80.0, 38.0) and "hip" not in v
    # S = 46 − 14.4 = 31.6; under-bust = 31.6·0.6 = 18.96; level −0.4 → 18.96 + 12.64·0.6 = 26.544; + 4
    assert v["length"] == 30.5
    assert v["hem"] == 80.0
    assert v["sleeve"] == 14.0 and v["opening"] == 31.1   # 34.7 + (20.2 − 34.7)·0.25 = 31.075
    assert v["neckBack"] == 8.0
    assert fabric(s) == {110: 1.0, 140: 1.0}      # 51.54 cm × 1.08 + 0.25 = 0.807 → 1.0


def test_spec_a_line_kurti_between_levels_with_bell_sleeves():
    s = ds.spec({"template": "kurti", "silhouette": "a_line", "level": 1.5, "sleeve": 0.5, "sleeveStyle": "bell",
                 "fit": "relaxed", "fabric": "silk"}, BODY_C)
    v = m(s)
    # S = 43 − 13.5 = 29.5; F = 121.5; thigh = 121.5·0.42/0.82 = 62.232; level 1.5 = (43 + 62.232)/2 = 52.616; + 4
    assert v["length"] == 56.6
    assert (v["chest"], v["hip"], v["shoulder"]) == (100.0, 110.0, 37.0)
    assert v["hem"] == 129.3                      # 110 × (1 + 0.35·0.5) = 129.25, half-way to the full A-line flare
    assert v["opening"] == 43.9                   # (35.72 + (19.12 − 35.72)·0.5) × 1.6 = 43.872
    assert "slit" not in v                        # A-line: no slits
    # a-line panels 50 + 64.625 + 6 = 120.6 fit 140 in one row: 60.6 + 29 = 89.6 → 1.146 → 1.25; 110: two rows → 1.75 → 2.0
    assert fabric(s) == {110: 2.0, 140: 1.25}


@pytest.mark.parametrize("body", [BODY_B, BODY_C, ds.STANDARD_M])
def test_lengths_rise_with_the_hem_level_and_stay_in_body_order(body):
    lv = ds.body_levels(body)
    seq = [lv[k] for k in sorted(lv)]
    assert all(a < b for a, b in zip(seq, seq[1:]))
    # the ankle is above the floor: shoulder→floor minus 4.5% of the height
    floor = body["torso"] - 0.09 * body["height"] + body["outseam"]
    assert lv[5.0] < floor
    assert ds.level_cm(body, 2.5) == pytest.approx((lv[2.0] + lv[3.0]) / 2)


def test_missing_measurements_are_filled_and_named():
    body, filled = ds.complete_body({"height": 176, "chest": 99})
    assert set(filled) == {"neck", "shoulder", "waist", "hip", "sleeve", "torso", "outseam"}
    assert body["waist"] == pytest.approx(76 * 99 / 90) and body["sleeve"] == pytest.approx(56 * 1.1)


def test_params_are_checked_and_completed():
    p = ds.validate({"template": "dress"})
    assert p["silhouette"] == "a_line" and p["slits"] is False and p["neckDepth"] == 9.0
    assert ds.validate({"template": "kurta", "level": 9})["level"] == 5.0        # clamped to the kurta's range
    assert ds.validate({"template": "blouse", "silhouette": "flared"})["silhouette"] == "fitted"
    assert ds.validate({"template": "kurta", "sleeve": 0, "sleeveStyle": "puff"})["sleeveStyle"] == "straight"
    for bad in ({"template": "saree"}, {"template": "kurta", "neckline": "turtle"}, {"template": "kurta", "color": "blue"},
                {"template": "kurta", "print": {"kind": "camo"}}, {"template": "kurta", "neckDepth": 40},
                {"template": "kurta", "sleeve": 1.5}, {"template": "kurta", "silhouette": "mermaid"}):
        with pytest.raises(Exception):
            ds.validate(bad)


# ------------------------------------------------------------------ Describe it

@pytest.mark.parametrize("text,want", [
    ("short kurta, boat neck, elbow sleeves, indigo block print",
     {"template": "kurti", "neckline": "boat", "sleeve": 0.5, "color": "#1e2747", "print": {"kind": "buta"}}),
    ("white buta on maroon silk anarkali with gold border, full sleeves",
     {"template": "kurta", "silhouette": "flared", "fabric": "silk", "sleeve": 1.0, "color": "#6a1b26",
      "print": {"kind": "buta", "color": "#f6f6f3"}, "border": {"on": True, "color": "#c2a046"}}),
    ("navy shirt with mandarin collar, relaxed fit, checks",
     {"template": "shirt", "neckline": "mandarin", "fit": "relaxed", "color": "#1e2747", "print": {"kind": "checks"}}),
    ("red kurti with yellow polka dots", {"template": "kurti", "color": "#c42a2a", "print": {"kind": "polka", "color": "#f2d23c"}}),
])
def test_describe(text, want):
    got = ds.describe(text)
    assert got["params"] == want
    assert got["notUnderstood"] == []


def test_describe_api(client):
    r = client.post("/api/v1/designs/describe", json={"text": "sleeveless mustard linen dress, knee length"})
    assert r.status_code == 200
    p = r.get_json()["params"]
    assert p == {"template": "dress", "sleeve": 0.0, "level": 3.0, "fabric": "linen", "color": "#cf9f1f"}
    r = client.post("/api/v1/designs/describe", json={"text": "something nice for tuesday"})
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "not_understood"
    assert client.post("/api/v1/designs/describe", json={"text": "x" * 400}).status_code == 422


def test_options_are_public(client):
    o = client.get("/api/v1/designs/options").get_json()
    assert [t["key"] for t in o["templates"]] == ["kurta", "kurti", "blouse", "shirt", "dress"]
    assert {"round", "v", "boat"} <= {n["key"] for n in o["necklines"]}
    assert len(o["colours"]) > 20


# ------------------------------------------------------------------ my designs

def png(color=(30, 39, 71, 255), size=(300, 400)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", size, color).save(buf, "PNG")
    return buf.getvalue()


def create(client, name="Indigo buta kurta", params=KURTA, thumb=True) -> dict:
    r = client.post("/api/v1/designs", json={"name": name, "params": params})
    assert r.status_code == 201, r.get_json()
    d = r.get_json()["design"]
    if thumb:
        r = client.put(f"/api/v1/designs/{d['id']}/thumb", data={"thumb": (io.BytesIO(png()), "front.png")},
                       headers=HDR, content_type="multipart/form-data")
        assert r.status_code == 200, r.get_json()
        d = r.get_json()["design"]
    return d


def login(client, email):
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/auth/login", json={"email": email, "password": "Saree2026"}).status_code == 200


def test_designs_need_an_account_and_are_private(client):
    assert client.post("/api/v1/designs", json={"name": "x", "params": KURTA}).status_code == 401
    signup(client)
    d = create(client)
    assert d["params"]["neckline"] == "round" and d["params"]["level"] == 3.0     # filled in by the server
    assert d["summary"].startswith("Navy cotton kurta, block-print buta, round, three-quarter sleeves")
    assert d["published"] is False and d["thumb"]
    signup(client, email="ravi@example.com", name="Ravi Kumar")
    assert client.get(f"/api/v1/designs/{d['id']}").status_code == 404
    assert client.get(f"/api/v1/trends/{d['id']}").status_code == 404
    assert client.get(f"/api/v1/designs/{d['id']}/thumb").status_code == 404
    assert client.get(f"/api/v1/designs/{d['id']}/spec").status_code == 404
    assert client.patch(f"/api/v1/designs/{d['id']}", json={"name": "Mine now"}).status_code == 404
    assert client.delete(f"/api/v1/designs/{d['id']}").status_code == 404


def test_create_update_delete(client):
    signup(client)
    for bad in ({"name": "", "params": KURTA}, {"name": "x" * 61, "params": KURTA}, {"name": "ok"},
                {"name": "ok", "params": {"template": "saree"}}, {"name": "ok", "params": {**KURTA, "color": "#zzz"}}):
        assert client.post("/api/v1/designs", json=bad).status_code == 422, bad
    d = create(client, thumb=False)
    r = client.patch(f"/api/v1/designs/{d['id']}", json={"name": "  Festive   kurta ", "params": {**KURTA, "sleeve": 1}})
    assert r.status_code == 200
    assert r.get_json()["design"]["name"] == "Festive kurta" and r.get_json()["design"]["params"]["sleeve"] == 1.0
    assert client.patch(f"/api/v1/designs/{d['id']}", json={"params": {"template": "cape"}}).status_code == 422
    assert [x["id"] for x in client.get("/api/v1/designs").get_json()["designs"]] == [d["id"]]
    assert client.delete(f"/api/v1/designs/{d['id']}").status_code == 204
    assert client.get("/api/v1/designs").get_json()["designs"] == []


def test_thumbnail_upload_is_checked_and_replaced(client):
    signup(client)
    d = create(client, thumb=False)
    url = f"/api/v1/designs/{d['id']}/thumb"
    bad = client.put(url, data={"thumb": (io.BytesIO(b"not an image"), "x.png")}, headers=HDR, content_type="multipart/form-data")
    assert bad.status_code == 422
    files = set(DESIGN_MEDIA.iterdir())
    d1 = create(client, name="Second")
    first = SessionLocal.get(Design, d1["id"]).thumb
    client.put(f"/api/v1/designs/{d1['id']}/thumb", data={"thumb": (io.BytesIO(png((200, 0, 0, 255))), "f.png")},
               headers=HDR, content_type="multipart/form-data")
    SessionLocal.expire_all()
    second = SessionLocal.get(Design, d1["id"]).thumb
    assert first != second and not (DESIGN_MEDIA / first).exists() and (DESIGN_MEDIA / second).exists()
    r = client.get(f"/api/v1/designs/{d1['id']}/thumb")
    assert r.status_code == 200 and r.mimetype == "image/png" and "private" in r.headers["Cache-Control"]
    assert len(set(DESIGN_MEDIA.iterdir()) - files) == 1


# ------------------------------------------------------------------ Spec Sheet over the API

def test_spec_uses_my_latest_measurements_or_a_standard_size(client):
    signup(client)
    d = create(client, thumb=False)
    r = client.get(f"/api/v1/designs/{d['id']}/spec").get_json()
    assert r["body"]["source"] == "standard" and m(r["spec"])["chest"] == 100.0       # 90 + 10
    assert client.put("/api/v1/measurements", json={"values": BODY_B}).status_code == 200
    r = client.get(f"/api/v1/designs/{d['id']}/spec").get_json()
    assert r["body"]["source"] == "mine" and r["body"]["filled"] == []
    assert m(r["spec"])["length"] == 96.5 and m(r["spec"])["chest"] == 110.0
    assert r["spec"]["measurements"][0]["tamil"]
    r = client.get(f"/api/v1/designs/{d['id']}/spec?standard=1").get_json()
    assert r["body"]["source"] == "standard"
    # partial measurements: the missing ones are named so the sheet can say "estimated"
    # (a new user, since saving again keeps the earlier values), making Asha's published design
    client.put(f"/api/v1/designs/{d['id']}/thumb", data={"thumb": (io.BytesIO(png()), "f.png")}, headers=HDR,
               content_type="multipart/form-data")
    client.post(f"/api/v1/designs/{d['id']}/publish")
    client.post("/api/v1/auth/logout")
    signup(client, email="new@example.com", name="New")
    assert client.put("/api/v1/measurements", json={"values": {"height": 165, "chest": 95, "waist": 80, "hip": 100}}).status_code == 200
    r = client.get(f"/api/v1/designs/{d['id']}/spec").get_json()
    assert r["body"]["source"] == "mine" and "mine" not in r["design"]
    assert set(r["body"]["filled"]) == {"neck", "shoulder", "sleeve length", "torso length", "outseam"}


# ------------------------------------------------------------------ Trend Board

def test_publish_needs_a_picture_and_shows_on_the_board(client):
    signup(client)
    d = create(client, thumb=False)
    r = client.post(f"/api/v1/designs/{d['id']}/publish")
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "no_picture"
    d = create(client, name="With picture")
    assert client.post(f"/api/v1/designs/{d['id']}/publish").get_json()["design"]["published"] is True
    client.post("/api/v1/auth/logout")
    board = client.get("/api/v1/trends?sort=new").get_json()
    assert [x["id"] for x in board["designs"]] == [d["id"]] and board["designs"][0]["author"] == "Asha"
    assert "Raman" not in str(board)                                    # first names only
    t = client.get(f"/api/v1/designs/{d['id']}/thumb")
    # browser-cached for 10 min, but never by a shared cache: an unpublished or hidden design must vanish at once (Phase 10)
    assert t.status_code == 200 and t.headers["Cache-Control"] == "private, max-age=600"
    assert client.get(f"/api/v1/trends/{d['id']}").status_code == 200
    login(client, "asha@example.com")
    client.post(f"/api/v1/designs/{d['id']}/unpublish")
    client.post("/api/v1/auth/logout")
    assert client.get("/api/v1/trends").get_json()["designs"] == []
    assert client.get(f"/api/v1/trends/{d['id']}").status_code == 404


def _publish_as(client, email, name, params=KURTA) -> int:
    client.post("/api/v1/auth/logout")
    signup(client, email=email, name=name)
    d = create(client, name=f"{name}'s design", params=params)
    client.post(f"/api/v1/designs/{d['id']}/publish")
    return d["id"]


def test_votes_rank_top_and_rising(client):
    a = _publish_as(client, "a@example.com", "Anu")
    b = _publish_as(client, "b@example.com", "Bala", {**KURTA, "template": "dress"})
    # own design: no vote
    r = client.post(f"/api/v1/trends/{b}/vote")
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "own_design"
    assert client.post(f"/api/v1/trends/{a}/vote").get_json() == {"votes": 1, "voted": True}
    assert client.post(f"/api/v1/trends/{a}/vote").get_json()["votes"] == 1         # once per person
    for i in range(3):
        client.post("/api/v1/auth/logout")
        signup(client, email=f"v{i}@example.com", name=f"Voter {i}")
        client.post(f"/api/v1/trends/{b}/vote")
    # b has 3 votes, a has 1 → top: b first
    assert [x["id"] for x in client.get("/api/v1/trends?sort=top").get_json()["designs"]] == [b, a]
    # make b's votes three weeks old: still top, but no longer rising
    old = utcnow() - timedelta(days=21)
    for v in SessionLocal.query(DesignVote).filter(DesignVote.design_id == b):
        v.created_at = old
    SessionLocal.commit()
    rising = client.get("/api/v1/trends?sort=rising").get_json()["designs"]
    assert [x["id"] for x in rising] == [a, b] and rising[0]["rising"] == pytest.approx(1.0, abs=0.01)
    assert [x["id"] for x in client.get("/api/v1/trends?sort=top").get_json()["designs"]] == [b, a]
    assert [x["id"] for x in client.get("/api/v1/trends?template=dress").get_json()["designs"]] == [b]
    me = client.get("/api/v1/trends?sort=top").get_json()["designs"]
    assert me[0]["voted"] is True and me[1]["voted"] is False
    assert client.delete(f"/api/v1/trends/{b}/vote").get_json() == {"votes": 2, "voted": False}
    assert client.get("/api/v1/trends?sort=sideways").status_code == 422


def test_rising_halves_every_48_hours(client):
    a = _publish_as(client, "a@example.com", "Anu")
    now = utcnow()
    for i, hours in enumerate((0, 48, 96)):
        client.post("/api/v1/auth/logout")
        u = signup(client, email=f"r{i}@example.com", name="R").get_json()["user"]
        SessionLocal.add(DesignVote(design_id=a, user_id=u["id"], created_at=now - timedelta(hours=hours)))
        SessionLocal.commit()  # before the next request ends this session
    assert rising_scores([a], now)[a] == pytest.approx(1 + 0.5 + 0.25, abs=1e-4)  # stored times are whole seconds


def test_remix_copies_and_credits(client):
    a = _publish_as(client, "a@example.com", "Anu", {**KURTA, "neckline": "boat"})
    client.post("/api/v1/auth/logout")
    assert client.post(f"/api/v1/trends/{a}/remix").status_code == 401
    signup(client, email="b@example.com", name="Bala")
    r = client.post(f"/api/v1/trends/{a}/remix")
    assert r.status_code == 201
    mine = r.get_json()["design"]
    assert mine["remixOf"] == a and mine["name"] == "Remix of Anu's design" and mine["params"]["neckline"] == "boat"
    assert mine["published"] is False
    # my remix is mine to change; the original is untouched
    client.patch(f"/api/v1/designs/{mine['id']}", json={"params": {**mine["params"], "neckline": "v"}})
    assert client.get(f"/api/v1/trends/{a}").get_json()["design"]["params"]["neckline"] == "boat"
    client.put(f"/api/v1/designs/{mine['id']}/thumb", data={"thumb": (io.BytesIO(png()), "f.png")}, headers=HDR,
               content_type="multipart/form-data")
    client.post(f"/api/v1/designs/{mine['id']}/publish")
    t = client.get(f"/api/v1/trends/{mine['id']}").get_json()["design"]
    assert t["remixOfName"] == "Anu's design"
    assert client.get(f"/api/v1/trends/{a}").get_json()["design"]["remixes"] == 1
    # a private design can't be remixed
    login(client, "a@example.com")
    client.post(f"/api/v1/designs/{a}/unpublish")
    login(client, "b@example.com")
    assert client.post(f"/api/v1/trends/{a}/remix").status_code == 404


def test_three_reports_hide_a_design_until_its_owner_changes_it(client):
    a = _publish_as(client, "a@example.com", "Anu")
    r = client.post(f"/api/v1/trends/{a}/report", json={"reason": "offensive"})
    assert r.status_code == 422                                          # own design
    for i in range(3):
        client.post("/api/v1/auth/logout")
        signup(client, email=f"p{i}@example.com", name="P")
        assert client.post(f"/api/v1/trends/{a}/report", json={"reason": "bogus"}).status_code == 422
        r = client.post(f"/api/v1/trends/{a}/report", json={"reason": "spam"})
        client.post(f"/api/v1/trends/{a}/report", json={"reason": "spam"})   # repeat reports count once
        assert r.get_json()["hidden"] is (i == 2)
    assert client.get("/api/v1/trends").get_json()["designs"] == []
    assert client.get(f"/api/v1/trends/{a}").status_code == 404
    assert client.post(f"/api/v1/trends/{a}/vote").status_code == 404
    login(client, "a@example.com")
    assert client.get(f"/api/v1/designs/{a}").get_json()["design"]["hidden"] is True
    p = client.get(f"/api/v1/designs/{a}").get_json()["design"]["params"]
    client.patch(f"/api/v1/designs/{a}", json={"params": {**p, "color": "#c42a2a"}})
    client.post("/api/v1/auth/logout")
    assert [x["id"] for x in client.get("/api/v1/trends").get_json()["designs"]] == [a]


def test_brand_trend_summary(client):
    a = _publish_as(client, "a@example.com", "Anu", {**KURTA, "neckline": "boat", "color": "#6a1b26"})
    b = _publish_as(client, "b@example.com", "Bala", {"template": "dress", "color": "#2f8a4f"})
    for i in range(2):
        client.post("/api/v1/auth/logout")
        signup(client, email=f"v{i}@example.com", name="V")
        client.post(f"/api/v1/trends/{a}/vote")
    assert client.get("/api/v1/brand/trends").status_code == 404       # not a brand
    client.post("/api/v1/auth/logout")
    signup(client, email="owner@example.com", name="Owner")
    client.post("/api/v1/brand", json={"name": "Trichy Threads", "city": "Tiruchirappalli"})
    r = client.get("/api/v1/brand/trends").get_json()
    assert r["designs"] == 2 and r["votes"] == 2
    # a counts 1 (published) + 2 (votes) = 3 of 4; b counts 1 of 4
    assert r["breakdown"]["template"][0] == {"name": "Kurta", "share": 0.75, "count": 3}
    assert r["breakdown"]["neckline"][0]["name"] == "Boat" and r["breakdown"]["colour"][0]["name"] == "maroon"
    assert [x["id"] for x in r["rising"]] == [a, b]


def test_account_deletion_removes_design_pictures(client):
    signup(client)
    d = create(client)
    f = DESIGN_MEDIA / SessionLocal.get(Design, d["id"]).thumb
    assert f.exists()
    assert client.delete("/api/v1/me", json={"password": "Saree2026"}).status_code == 204
    assert not f.exists()
