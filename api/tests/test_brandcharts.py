"""Phase 17 · Your size at brands that aren't on FitVerse: reading a chart as the brand prints it,
sizing a shopper against it, shoppers saying what they wear there, learning how it really fits,
the Size Translator to and from it, and the admin console where staff copy charts in."""

import json
import random
from pathlib import Path

import pytest

import manage
from conftest import signup
from fitverse_api import brandcharts as bc
from fitverse_api.db import SessionLocal
from fitverse_api.models import AdminAction, PublishedChart, WornSize
from test_stores import BODY, SHIRT, add_product, brand_owner, shopper

STAFF = "charts.staff@example.com"
SEED = json.loads((Path(bc.__file__).parent / "data" / "published_charts.json").read_text(encoding="utf-8"))
RANGRITI_BODY = {"height": 160, "chest": 87.5, "waist": 77.5, "hip": 98, "shoulder": 36, "sleeve": 55}    # middle of Rangriti M (34)

KURTA = {
    "brandName": "Test Looms", "brandWebsite": "https://testlooms.example.in", "title": "Women's kurtas", "category": "kurti",
    "audience": "women", "measure": "body", "unit": "in", "flat": False,
    "rows": [{"label": "S", "Bust": "34", "Waist": "28", "Hips": "37"}, {"label": "M", "Bust": "36", "Waist": "30", "Hips": "39"},
             {"label": "L", "Bust": "38", "Waist": "32", "Hips": "41"}, {"label": "XL", "Bust": "40", "Waist": "34", "Hips": "43"}],
    "sourceUrl": "https://testlooms.example.in/size-guide", "copiedOn": "2026-12-21T00:00:00Z", "status": "live",
}


def staff(app):
    c = app.test_client()
    signup(c, email=STAFF, name="Staff Person")
    assert manage.main(["admin", "grant", STAFF], app) == 0
    return c


def seeded(app):
    with app.app_context():
        out = bc.seed()
        SessionLocal.remove()
    return out


def chart_slug(app, title):
    with app.app_context():
        c = SessionLocal.query(PublishedChart).filter_by(title=title).one()
        s = bc.slug(c)
        SessionLocal.remove()
    return s


# ------------------------------------------------------------------ reading a chart as printed

@pytest.mark.parametrize("raw,unit,expect", [
    ("32-33", "in", (82.5, 81.3, 83.8)), ("81-84", "cm", (82.5, 81.0, 84.0)), ("30¾", "in", (78.1, 78.1, 78.1)),
    ("36 1/2", "in", (92.7, 92.7, 92.7)), ("87", "cm", (87.0, 87.0, 87.0)), (102.5, "cm", (102.5, 102.5, 102.5)),
    ("81 – 84", "cm", (82.5, 81.0, 84.0)), ("38 to 40", "in", (99.1, 96.5, 101.6)), ("40\"", "in", (101.6, 101.6, 101.6)),
    ("abc", "cm", None), ("", "cm", None), (None, "cm", None), ("40-38", "in", None), ("1-2-3", "cm", None),
])
def test_cells_are_read_as_printed(raw, unit, expect):
    assert bc.parse_value(raw, unit) == expect


@pytest.mark.parametrize("heading,zone", [
    ("Bust", "chest"), ("Best For Body Bust", "chest"), ("Bust (cm)", "chest"), ("To fit chest", "chest"), ("Hips (in)", "hip"),
    ("Waist", "waist"), ("Sleeve Length", "sleeve"), ("Across Shoulder", "shoulder"), ("Inside leg", "inseam"),
    ("Front Length", None), ("Neck", None), ("Standard Size", None),
])
def test_headings_are_understood(heading, zone):
    assert bc.column(heading) == zone


def test_every_seeded_chart_reads_cleanly_and_both_printed_units_agree():
    """The copies were checked against the page's other unit: within the rounding of printed inch fractions."""
    for ch in SEED["charts"]:
        cm, problems, warnings = bc.normalise(ch["rows"], ch["unit"], ch["measure"], False, ch["category"])
        assert not problems and not warnings, (ch["title"], problems, warnings)
        other, p2, _ = bc.normalise(ch["printedOtherUnit"]["rows"], "in", ch["measure"], False, ch["category"])
        assert not p2 and [r["label"] for r in other] == [r["label"] for r in cm]
        for a, b in zip(cm, other):
            for z in a:
                if z != "label":
                    assert abs(a[z] - b[z]) <= 0.7, (ch["title"], a["label"], z, a[z], b[z])


def test_mistakes_in_a_copied_chart_are_caught():
    ok = KURTA["rows"]
    assert bc.normalise(ok, "in", "body", False, "kurti")[1] == []
    _, p, _ = bc.normalise(ok, "cm", "body", False, "kurti")                       # inches typed as cm
    assert any("looks wrong" in x for x in p)
    _, p, _ = bc.normalise([ok[1], ok[0]] + ok[2:], "in", "body", False, "kurti")    # sizes out of order
    assert any("smallest to largest" in x for x in p)
    _, p, _ = bc.normalise([ok[0], {**ok[1], "label": "s"}], "in", "body", False, "kurti")
    assert any("twice" in x for x in p)
    _, p, _ = bc.normalise([ok[0]], "in", "body", False, "kurti")
    assert any("at least two" in x for x in p)
    _, p, _ = bc.normalise([{"label": "S", "Front Length": "40"}, {"label": "M", "Front Length": "41"}], "in", "body", False, "kurti")
    assert any("none of the measurements" in x for x in p)
    _, p, _ = bc.normalise([{"label": "S", "Bust": "3x"}, ok[1]], "in", "body", False, "kurti")
    assert any("can't read" in x for x in p)
    gap = {k: v for k, v in ok[1].items() if k != "Bust"}                          # one number left out
    _, p, _ = bc.normalise([ok[0], gap] + ok[2:], "in", "body", False, "kurti")
    assert any("Size M has no chest" in x for x in p)
    _, _, w = bc.normalise([ok[0], {**ok[1], "Bust": "34"}, ok[2]], "in", "body", False, "kurti")
    assert any("the same" in x for x in w)
    assert bc.normalise(ok, "in", "body", False, "saree")[1] == ["Unknown kind of garment: saree."]


def test_flat_garment_widths_are_doubled():
    rows = [{"label": "S", "Chest": "50", "Waist": "46"}, {"label": "M", "Chest": "53", "Waist": "49"}]
    cm, p, _ = bc.normalise(rows, "cm", "garment", True, "tshirt")
    assert not p and cm[0]["chest"] == 100 and cm[1]["waist"] == 98


# ------------------------------------------------------------------ sizing a shopper against it

def test_a_body_chart_sizes_the_body_it_was_made_for(app):
    seeded(app)
    with app.app_context():
        for ch in SessionLocal.query(PublishedChart).all():
            for s in ch.sizes:                                       # a body at the middle of each size gets that size
                body = {z: v for z, v in s.items() if z != "label"}
                got = bc.size_for(body, ch)
                assert got["size"] == s["label"] and got["verdict"] == "green", (ch.title, s, got)
            first, last = ch.sizes[0], ch.sizes[-1]
            tiny = {z: v - 15 for z, v in first.items() if z != "label"}
            huge = {z: v + 15 for z, v in last.items() if z != "label"}
            assert bc.size_for(tiny, ch)["outside"] == "below" and bc.size_for(huge, ch)["outside"] == "above"
        SessionLocal.remove()


def test_between_two_sizes_both_are_offered(app):
    seeded(app)
    with app.app_context():
        ch = SessionLocal.query(PublishedChart).filter_by(title="Women's dresses").one()
        s10, s12 = ch.sizes[2], ch.sizes[3]                         # 10 and 12
        body = {z: (s10[z] + s12[z]) / 2 for z in ("chest", "waist", "hip")}
        got = bc.size_for(body, ch)
        assert {got["size"], got["alternative"]} == {"10", "12"}
        SessionLocal.remove()


def test_my_brand_sizes(client, app):
    seeded(app)
    signup(client, email="meera@example.com", name="Meera")
    r = client.get("/api/v1/me/brand-sizes").get_json()
    assert r["hasBody"] is False and len(r["charts"]) == 3 and all(c["yours"] is None for c in r["charts"])
    c0 = r["charts"][0]
    assert c0["source"].startswith("https://") and c0["copiedOn"].startswith("2026-12-21") and c0["sizes"]
    assert client.put("/api/v1/measurements", json={"values": RANGRITI_BODY}).status_code == 200
    r = client.get("/api/v1/me/brand-sizes").get_json()
    by = {c["title"]: c for c in r["charts"]}
    assert r["hasBody"] and by["Women's kurtas"]["yours"]["size"] == "M (34)"
    assert by["Women's kurtas"]["brand"] == "Rangriti" and by["Women's dresses"]["brand"] == "Marks & Spencer India"
    assert all(c["yours"]["size"] in c["sizes"] for c in r["charts"])
    assert client.get("/api/v1/brand-charts").status_code == 200
    client.post("/api/v1/auth/logout")
    assert client.get("/api/v1/me/brand-sizes").status_code == 401


def test_drafts_are_never_shown(client, app):
    seeded(app)
    with app.app_context():
        SessionLocal.query(PublishedChart).filter_by(title="Women's tops").one().status = "draft"
        SessionLocal.commit()
        draft = bc.slug(SessionLocal.query(PublishedChart).filter_by(title="Women's tops").one())
        SessionLocal.remove()
    shopper(client)
    titles = [c["title"] for c in client.get("/api/v1/me/brand-sizes").get_json()["charts"]]
    assert "Women's tops" not in titles and len(titles) == 2
    assert all(b["slug"] != draft for b in client.get("/api/v1/size-translator/brands").get_json()["brands"])
    r = client.put("/api/v1/me/sizes", json={"brand": draft, "category": "shirt", "size": "10", "fit": "good"})
    assert r.status_code == 404


# ------------------------------------------------------------------ shoppers saying what they wear there

def test_a_shopper_reports_their_size(client, app):
    seeded(app)
    slug = chart_slug(app, "Women's kurtas")
    shopper(client, body=RANGRITI_BODY)
    r = client.put("/api/v1/me/sizes", json={"brand": slug, "category": "dress", "size": "l (36)", "fit": "small"})
    assert r.status_code == 200, r.get_json()
    w = [x for x in r.get_json()["sizes"] if x["brand"] == slug][0]
    assert w["category"] == "kurti" and w["size"] == "L (36)" and w["brandName"] == "Rangriti · Women's kurtas"
    mine = {c["slug"]: c for c in client.get("/api/v1/me/brand-sizes").get_json()["charts"]}
    assert mine[slug]["reported"]["size"] == "L (36)" and mine[slug]["reported"]["fit"] == "small"
    # changing it keeps one row; a size that isn't on the chart is refused
    client.put("/api/v1/me/sizes", json={"brand": slug, "category": "kurti", "size": "M (34)", "fit": "good"})
    assert client.put("/api/v1/me/sizes", json={"brand": slug, "category": "kurti", "size": "XXL", "fit": "good"}).status_code == 422
    with app.app_context():
        assert SessionLocal.query(WornSize).filter(WornSize.brand_key < 0).count() == 1
        SessionLocal.remove()
    assert client.put("/api/v1/me/sizes", json={"brand": "pub:999999", "category": "kurti", "size": "M", "fit": "good"}).status_code == 404
    assert client.put("/api/v1/me/sizes", json={"brand": "pub:abc", "category": "kurti", "size": "M", "fit": "good"}).status_code == 404


# ------------------------------------------------------------------ learning how a chart really fits

def _sim(true_cm: float, n: int, seed: int) -> list[tuple[float, float, float, str]]:
    """Shoppers pick the size nearest their body on a body chart (chest step 5 cm), then say how it feels."""
    rnd = random.Random(seed)
    lo, hi = 4.0, 10.0
    out = []
    for _ in range(n):
        e = 7.0 + rnd.uniform(-2.5, 2.5) + rnd.gauss(0, 1.5)        # chart ease they got, around the middle of the range
        felt = e + true_cm + rnd.gauss(0, bc.SIGMA)
        out.append((e, lo, hi, "small" if felt < lo else "large" if felt > hi else "good"))
    return out


def test_learning_finds_a_real_difference_and_leaves_a_true_chart_alone():
    assert bc.learn(_sim(0.0, 80, 1))["applied"] == 0
    small = bc.learn(_sim(-3.0, 80, 2))
    assert small["high"] < 0 and small["applied"] in (-2.0, -2.5, -3.0, -3.5)
    big = bc.learn(_sim(2.5, 80, 3))
    assert big["low"] > 0 and big["applied"] in (1.5, 2.0, 2.5, 3.0)
    few = bc.learn(_sim(-3.0, bc.MIN_REPORTS - 1, 4))
    assert few["applied"] == 0 and few["reports"] == bc.MIN_REPORTS - 1
    assert abs(bc.learn(_sim(-9.0, 400, 5))["applied"]) <= 4.0             # never more than 4 cm


def test_reports_teach_the_chart_and_move_the_advice(client, app):
    seeded(app)
    slug = chart_slug(app, "Women's kurtas")
    # 14 shoppers measured at the middle of M say M is tight: the kurtas run small
    for i in range(14):
        shopper(client, email=f"kurta{i}@example.com", body={**RANGRITI_BODY, "chest": 87.5 + (i % 3 - 1) * 0.8})
        assert client.put("/api/v1/me/sizes", json={"brand": slug, "category": "kurti", "size": "M (34)", "fit": "small"}).status_code == 200
    assert manage.main(["fit", "learn"], app) == 0
    with app.app_context():
        ch = SessionLocal.query(PublishedChart).filter_by(title="Women's kurtas").one()
        assert ch.learned_reports == 14 and ch.learned_cm < 0 and ch.learned_high < 0
        SessionLocal.remove()
    shopper(client, email="new@example.com", body=RANGRITI_BODY)
    c = {x["slug"]: x for x in client.get("/api/v1/me/brand-sizes").get_json()["charts"]}[slug]
    assert c["learned"] is True and c["yours"]["size"] == "L (36)"      # one up, because M runs small


def test_editing_the_chart_forgets_what_was_learned(app):
    seeded(app)
    c = staff(app)
    with app.app_context():
        ch = SessionLocal.query(PublishedChart).filter_by(title="Women's kurtas").one()
        ch.learned_cm = -2.0
        SessionLocal.commit()
        cid = ch.id
        SessionLocal.remove()
    item = [x for x in c.get("/api/v1/admin/brand-charts").get_json()["charts"] if x["id"] == cid][0]
    body = {"brandName": item["brand"], "brandWebsite": item["brandWebsite"], "title": item["title"], "category": item["category"],
            "audience": item["audience"], "measure": item["measure"], "unit": item["unit"], "flat": item["flat"], "rows": item["rows"],
            "fitNote": item["fitNote"], "sourceUrl": item["source"], "copiedOn": item["copiedOn"], "status": "live"}
    assert c.put(f"/api/v1/admin/brand-charts/{cid}", json=body).get_json()["chart"]["learning"]["applied"] == -2.0   # same chart: kept
    body["rows"] = [{**r, "Best For Body Bust": r["Best For Body Bust"]} for r in body["rows"][:-1]]
    assert c.put(f"/api/v1/admin/brand-charts/{cid}", json=body).get_json()["chart"]["learning"]["applied"] == 0      # new chart: forgotten


# ------------------------------------------------------------------ the Size Translator, to and from a published chart

def test_translator_lists_published_charts_and_sizes_to_and_from_them(client, app):
    seeded(app)
    kurta, dress = chart_slug(app, "Women's kurtas"), chart_slug(app, "Women's dresses")
    brands = client.get("/api/v1/size-translator/brands").get_json()["brands"]
    pub = [b for b in brands if b.get("published")]
    assert len(pub) == 3 and {b["name"] for b in pub} >= {"Rangriti · Women's kurtas", "Marks & Spencer India · Women's dresses"}
    # standard M → the M&S dress size (published target)
    r = client.post("/api/v1/size-translator", json={"from": {"brand": "standard", "category": "dress", "size": "M"}, "to": {"brand": dress}})
    assert r.status_code == 200, r.get_json()
    t = r.get_json()
    assert t["basis"] == "published" and t["size"] in ("10", "12", "14") and t["source"].startswith("https://www.marksandspencer.in")
    # a Rangriti kurta size → a FitVerse brand's kurta
    owner = brand_owner(client)
    add_product(client, {**SHIRT, "sku": "KUR-1", "name": "Cotton kurti", "category": "kurti", "sizes": [
        {"label": "S", "chest": 92, "waist": 84, "hip": 98, "shoulder": 35}, {"label": "M", "chest": 97, "waist": 89, "hip": 103, "shoulder": 36},
        {"label": "L", "chest": 102, "waist": 94, "hip": 108, "shoulder": 37}]})
    r = client.post("/api/v1/size-translator", json={"from": {"brand": kurta, "category": "kurti", "size": "M (34)"},
                                                     "to": {"brand": owner["slug"], "category": "kurti"}})
    assert r.status_code == 200 and r.get_json()["size"] == "M" and r.get_json()["basis"] == "garment", r.get_json()
    # a size that isn't on the chart
    r = client.post("/api/v1/size-translator", json={"from": {"brand": kurta, "category": "kurti", "size": "XXL (40)"}, "to": {"brand": dress}})
    assert r.status_code == 422


# ------------------------------------------------------------------ the admin console

def test_staff_add_check_publish_and_delete_a_chart(app):
    c = staff(app)
    ck = c.post("/api/v1/admin/brand-charts/check", json={"rows": KURTA["rows"], "unit": "in", "measure": "body", "category": "kurti"}).get_json()
    assert not ck["problems"] and ck["cm"][1]["chest"] == 91.4
    bad = c.post("/api/v1/admin/brand-charts/check", json={"rows": KURTA["rows"], "unit": "cm", "measure": "body", "category": "kurti"}).get_json()
    assert bad["problems"]
    r = c.post("/api/v1/admin/brand-charts", json={**KURTA, "unit": "cm"})
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "invalid_chart"
    assert c.post("/api/v1/admin/brand-charts", json={**KURTA, "sourceUrl": "my notes"}).status_code == 422
    r = c.post("/api/v1/admin/brand-charts", json={**KURTA, "status": "draft"})
    assert r.status_code == 201
    made = r.get_json()["chart"]
    assert made["status"] == "draft" and made["enteredBy"] == STAFF and made["sizes"] == ["S", "M", "L", "XL"]
    shop = app.test_client()
    signup(shop, email="buyer@example.com", name="Buyer")
    assert shop.get("/api/v1/me/brand-sizes").get_json()["charts"] == []
    r = c.put(f"/api/v1/admin/brand-charts/{made['id']}", json=KURTA)
    assert r.status_code == 200 and r.get_json()["chart"]["status"] == "live"
    assert [x["title"] for x in shop.get("/api/v1/me/brand-sizes").get_json()["charts"]] == ["Women's kurtas"]
    # a second chart for the same brand reuses it
    c.post("/api/v1/admin/brand-charts", json={**KURTA, "title": "Women's dresses", "category": "dress"})
    lst = c.get("/api/v1/admin/brand-charts").get_json()
    assert len(lst["charts"]) == 2 and len({x["brand"] for x in lst["charts"]}) == 1 and lst["categories"]
    # a shopper's saved size goes when the chart is deleted
    assert shop.put("/api/v1/me/sizes", json={"brand": f"pub:{made['id']}", "category": "kurti", "size": "M", "fit": "good"}).status_code == 200
    assert c.delete(f"/api/v1/admin/brand-charts/{made['id']}").status_code == 204
    assert shop.get("/api/v1/me/sizes").get_json()["sizes"] == []
    assert c.post("/api/v1/admin/brand-charts/learn").status_code == 200
    with app.app_context():
        acts = [a.action for a in SessionLocal.query(AdminAction).order_by(AdminAction.id)]
        assert acts[-5:] == ["add_brand_chart", "edit_brand_chart", "add_brand_chart", "delete_brand_chart", "learn_brand_charts"]
        SessionLocal.remove()


def test_non_staff_cannot_touch_charts(client, app):
    signup(client, email="asha@example.com", name="Asha")
    for method, url in [("GET", "/api/v1/admin/brand-charts"), ("POST", "/api/v1/admin/brand-charts"), ("POST", "/api/v1/admin/brand-charts/check"),
                        ("PUT", "/api/v1/admin/brand-charts/1"), ("DELETE", "/api/v1/admin/brand-charts/1"), ("POST", "/api/v1/admin/brand-charts/learn")]:
        assert client.open(url, method=method, json=KURTA).status_code == 404


def test_seed_is_safe_to_repeat_and_charts_command(app, capsys):
    first = seeded(app)
    assert len(first["added"]) == 3 and not first["alreadyThere"]
    assert manage.main(["charts", "seed"], app) == 0
    assert '"added": []' in capsys.readouterr().out
    assert manage.main(["charts", "learn"], app) == 0


def test_account_deletion_removes_reported_sizes(client, app):
    seeded(app)
    slug = chart_slug(app, "Women's kurtas")
    shopper(client, body=RANGRITI_BODY)
    client.put("/api/v1/me/sizes", json={"brand": slug, "category": "kurti", "size": "M (34)", "fit": "good"})
    assert client.delete("/api/v1/me", json={"password": "Saree2026"}).status_code == 204
    with app.app_context():
        assert SessionLocal.query(WornSize).count() == 0
        SessionLocal.remove()
