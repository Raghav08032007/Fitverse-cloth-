"""Phase 9 · India Size Report: opt-in only, groups of about 50+, monthly-fixed noise, no singling out,
and a fixed monthly privacy budget for brand chart reports."""

from datetime import date, timedelta

import numpy as np

from conftest import signup
from fitverse_api import sizereport as sr
from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.models import BodyProfile, SizeReportOptIn, User

rng = np.random.default_rng(9)


def people(n, region="south", sizes_of="women", opt_in=True, chest=None, start=0):
    """n people with measurements; opted in unless told otherwise."""
    for i in range(start, start + n):
        u = User(email=f"p{i}-{region}-{sizes_of}@eval.example", name=f"P {i}", password_hash="x", privacy_accepted_at=utcnow())
        SessionLocal.add(u)
        SessionLocal.flush()
        c = chest if chest is not None else float(rng.normal(90, 7))
        SessionLocal.add(BodyProfile(user_id=u.id, source="manual", height=float(rng.normal(158, 6)), chest=c, waist=c - 12, hip=c + 6))
        if opt_in:
            SessionLocal.add(SizeReportOptIn(user_id=u.id, region=region, sizes_of=sizes_of))
    SessionLocal.commit()


def groups(client):
    return {(g["sizesOf"], g["region"]): g for g in client.get("/api/v1/size-report").get_json()["groups"]}


def test_opting_in_and_out(client):
    signup(client)
    r = client.get("/api/v1/me/size-report").get_json()
    assert r["optIn"] is None and "south" in r["regions"]
    assert client.put("/api/v1/me/size-report", json={"region": "mars", "sizesOf": "women"}).status_code == 422
    assert client.put("/api/v1/me/size-report", json={"region": "south", "sizesOf": "kids"}).status_code == 422
    assert client.put("/api/v1/me/size-report", json={"region": "south", "sizesOf": "women", "ageBand": "99"}).status_code == 422
    r = client.put("/api/v1/me/size-report", json={"region": "south", "sizesOf": "women", "ageBand": "25-34"})
    assert r.get_json()["optIn"]["region"] == "south"
    assert client.put("/api/v1/me/size-report", json={"region": "north", "sizesOf": "women"}).get_json()["optIn"]["region"] == "north"
    assert client.delete("/api/v1/me/size-report").status_code == 204
    assert client.get("/api/v1/me/size-report").get_json()["optIn"] is None


def test_small_groups_are_hidden(client):
    people(30, "south", "women")
    people(200, "north", "men", opt_in=False)           # measured but not opted in: never counted
    assert groups(client) == {}
    people(50, "south", "women", start=30)              # 80 now
    g = groups(client)
    assert set(g) == {("women", None), ("women", "south")}
    s = g[("women", "south")]
    assert 60 <= s["people"] <= 100 and s["people"] % 10 == 0 and abs(sum(x["share"] for x in s["sizes"]) - 100) < 0.5
    assert s["median"] == {}                           # under 200: sizes only, medians need 200


def test_whether_a_group_shows_is_decided_on_the_noisy_count(app):
    """At exactly 50 people the group sometimes shows and sometimes doesn't, month by month: the
    true count never decides alone, so a group appearing doesn't reveal that person #50 joined."""
    with app.app_context():
        bodies = [{"chest": float(c), "waist": float(c) - 12, "hip": float(c) + 6} for c in rng.normal(90, 6, 50)]
        shown = [sr.group(bodies, "women|east", date(2030, m, 1)) is not None for m in range(1, 13)] +                 [sr.group(bodies, "women|east", date(2031, m, 1)) is not None for m in range(1, 13)]
    assert 0 < sum(shown) < 24


def test_medians_from_200_people_are_close(client):
    people(220, "central", "men")
    g = groups(client)[("men", "central")]
    true = float(np.median([b["chest"] for _, _, b in sr.population(region="central")]))
    assert abs(g["median"]["chest"] - true) <= 3 and isinstance(g["median"]["chest"], int)


def test_noise_is_fixed_for_the_month(client, app):
    people(120, "west", "men")
    a, b = groups(client), groups(client)
    assert a == b                                      # asking again doesn't give fresh noise
    with app.app_context():
        bodies = [body for _, _, body in sr.population(region="west")]
        today = sr.group(bodies, "men|west", date.today())
        days = [sr.group(bodies, "men|west", date.today() - timedelta(days=31 * d)) for d in range(1, 13)]
    assert today["sizes"] == a[("men", "west")]["sizes"] and today["people"] == a[("men", "west")]["people"]
    assert any(d["sizes"] != today["sizes"] for d in days)                    # a new release each month


def test_one_person_cannot_be_singled_out(app):
    """The attacker knows 60 people are in the group and adds a 61st with a 3XL body. Over many
    monthly releases they guess "is the 61st in?" from the 3XL share. With Laplace noise (epsilon 1), the best
    possible guess is right at most e/(1+e) = 73 % of the time; without noise it would be 100 %."""
    with app.app_context():
        base = [{"chest": float(c), "waist": float(c) - 12, "hip": float(c) + 6} for c in rng.normal(88, 4, 60)]
        extra = {"chest": 117.0, "waist": 103.0, "hip": 123.0}            # the only 3XL
        right = 0
        days = 400
        for d in range(days):
            day = date(2000 + d // 12, d % 12 + 1, 1)       # one release per month
            is_in = d % 2 == 0
            g = sr.group(base + ([extra] if is_in else []), "women|south", day)
            three = next(x["share"] for x in g["sizes"] if x["size"] == "3XL")
            guess_in = three > 100 * 0.5 / len(base)                         # threshold at half a person
            right += guess_in == is_in
        acc = right / days
    print(f"singling-out attack accuracy over {days} releases: {acc:.1%}")
    assert acc < 0.80, acc        # far from certain (bounded by ~73 % in theory)


def test_opting_out_removes_you_from_the_next_report(client, app):
    people(70, "east", "women")
    assert ("women", "east") in groups(client)
    with app.app_context():
        before = len(sr.population(region="east"))
    first = SessionLocal.query(SizeReportOptIn.user_id).first()[0]
    SessionLocal.execute(SizeReportOptIn.__table__.delete().where(SizeReportOptIn.user_id == first))
    SessionLocal.commit()
    with app.app_context():
        after = sr.population(region="east")
    assert len(after) == before - 1
    SessionLocal.execute(SizeReportOptIn.__table__.delete().where(SizeReportOptIn.region == "east"))
    SessionLocal.commit()
    assert ("women", "east") not in groups(client)


def brand(client, email="owner@example.com"):
    signup(client, email=email, name="Owner")
    client.post("/api/v1/brand", json={"name": "Tiny Fits", "city": "Trichy"})


def product(client, sku, top_chest):
    r = client.post("/api/v1/brand/products", json={"sku": sku, "name": f"Kurti {sku}", "category": "kurti", "fitStyle": "regular",
                                                    "sizes": [{"label": "S", "chest": top_chest - 8, "waist": top_chest - 20, "hip": top_chest},
                                                              {"label": "M", "chest": top_chest, "waist": top_chest - 12, "hip": top_chest + 8}]})
    assert r.status_code == 201, r.get_json()
    return r.get_json()["product"]["id"]


def test_brand_report_shows_where_the_chart_misses(client):
    brand(client)
    product(client, "SM-1", 96)                         # a chart that stops at chest 96
    r = client.get("/api/v1/brand/size-report").get_json()
    assert r["enough"] is False and r["minGroup"] == 200 and r["products"] == []
    people(400, "south", "women", chest=104)            # all bigger than the chart
    r = client.get("/api/v1/brand/size-report").get_json()
    p = r["products"][0]
    assert r["enough"] and p["sku"] == "SM-1" and p["analysed"]
    assert p["goodFit"] < 15 and p["tooBigForChart"] > 75
    assert client.get("/api/v1/brand/size-report?sizesOf=kids").status_code == 422


def test_a_brand_has_a_fixed_monthly_budget(client):
    """20 distinct charts a month. Asking again, copying a chart, or deleting and re-adding products
    doesn't get fresh noise, so a brand can't average its way to one person's body."""
    people(220, "west", "women")
    brand(client)
    for i in range(22):
        product(client, f"K-{i}", 90 + i)               # 22 different charts
    copy = product(client, "K-COPY", 90)                # the same chart as K-0
    r = client.get("/api/v1/brand/size-report").get_json()
    by = {p["sku"]: p for p in r["products"]}
    assert r["chartsUsed"] == 20 and sum(p["analysed"] for p in by.values()) == 21     # 20 charts, K-COPY shares K-0's
    assert not by["K-20"]["analysed"] and not by["K-21"]["analysed"]
    assert {k: v for k, v in by["K-COPY"].items() if k not in ("sku", "name")} == {k: v for k, v in by["K-0"].items() if k not in ("sku", "name")}
    assert client.get("/api/v1/brand/size-report").get_json() == r                    # asking again: same answer
    # delete everything and add new charts: still no budget left this month
    for pid in [p["id"] for p in client.get("/api/v1/brand/products").get_json()["products"]]:
        client.delete(f"/api/v1/brand/products/{pid}")
    product(client, "NEW-1", 130)
    r2 = client.get("/api/v1/brand/size-report").get_json()
    assert r2["products"] == [{"sku": "NEW-1", "name": "Kurti NEW-1", "analysed": False}]
    # the women's view is a separate question and also counts against the same 20
    assert all(not p["analysed"] for p in client.get("/api/v1/brand/size-report?sizesOf=women").get_json()["products"])
