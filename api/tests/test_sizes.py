"""Phase 14 · Size advice learns: reading why things came back, learning how a brand really fits from
its returns (and the brand's say over it), the Size Translator, and a shopper's own list of sizes."""

import random

import pytest
from sqlalchemy import select

import manage
from conftest import signup
from fitverse_api import fitlearn
from fitverse_api.db import SessionLocal
from fitverse_api.models import FitAdjustment, Sale, StoreEvent, WornSize
from test_results import auth, owner_with_key, upload
from test_stores import BODY, SHIRT, add_product, brand_owner, shopper

def login(client, email):
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/auth/login", json={"email": email, "password": "Saree2026"}).status_code == 200


BORDER = {**BODY, "chest": 88, "waist": 78, "hip": 92}      # S on the chart; M once the kurta runs 2 cm small


# ------------------------------------------------------------------ why it came back

@pytest.mark.parametrize("reason,fit,expect", [
    ("Too tight at the chest", None, "small"), ("size up needed", None, "small"), ("chhota hai", None, "small"),
    ("couldn't button it", None, "small"), ("very loose", None, "large"), ("Bada hai", None, "large"),
    ("too big", None, "large"), ("baggy around the waist", None, "large"), ("sleeves are short", None, "short"),
    ("Too long", None, "long"), ("not tight, colour faded", None, "other"), ("changed my mind", None, "other"),
    ("damaged in transit", None, "other"), ("", None, None), (None, None, None), ("whatever", "small", "small"),
])
def test_return_reasons_are_read(reason, fit, expect):
    assert fitlearn.fit_direction(reason, fit) == expect


# ------------------------------------------------------------------ the model

def _simulate(true_cm, n, seed=1, h=3.0, s=1.5):
    ts = fitlearn.threshold(0.03, h, s)
    rnd = random.Random(seed)
    k = sm = bg = 0
    for _ in range(n):
        u = rnd.uniform(-h, h) + rnd.gauss(0, s) + true_cm
        if u < -ts and rnd.random() < fitlearn.Q:
            sm += 1
        elif u > ts and rnd.random() < fitlearn.Q:
            bg += 1
        else:
            k += 1
    return fitlearn.posterior([(0.0, k, sm, bg)], h, s, ts, ts)


def test_the_model_finds_a_real_shift_and_leaves_a_true_chart_alone():
    small = _simulate(-2.0, 600)
    assert small.high < 0 and -3 < small.mean < -1 and fitlearn.decide(small) in (-1.5, -2.0, -2.5)
    big = _simulate(+2.5, 600, seed=2)
    assert big.low > 0 and fitlearn.decide(big) in (2.0, 2.5, 3.0)
    for seed in range(5):
        assert fitlearn.decide(_simulate(0.0, 600, seed=10 + seed)) == 0.0


def test_too_few_items_change_nothing_and_advice_never_jumps_far():
    assert fitlearn.decide(fitlearn.Estimate(-3.0, -4.0, -2.0, 20, 15, 0)) == 0.0
    assert fitlearn.decide(fitlearn.Estimate(-7.5, -8.0, -7.0, 500, 200, 0)) == -4.0
    # while the range still includes what's applied, it stays (no flapping)
    assert fitlearn.decide(fitlearn.Estimate(-1.6, -2.2, -1.0, 400, 30, 10), current=-2.0) == -2.0


def test_offsets_change_only_the_right_measurements():
    g = {"chest": 104, "waist": 98, "hip": 106, "shoulder": 42, "sleeve": 59.5}
    out = fitlearn.apply(g, {"round": -2.0, "length": 1.0})
    assert out == {"chest": 102, "waist": 96, "hip": 104, "shoulder": 42, "sleeve": 60.5}
    assert fitlearn.note({"round": -2.0}) == "Shoppers say this runs about 2 cm small, so we've allowed for it."
    assert fitlearn.note({}) is None


# ------------------------------------------------------------------ learning from a brand's returns

def _sales(client, key, n, small=0, big=0, other=0, size="M", prefix="O", reason_small="too tight at chest"):
    """n sized orders of one kurta in `size`; some returned, with reasons."""
    for i in range(n):
        ref = f"{prefix}{i}"
        r = client.post("/api/v1/sales", json={"orderId": ref, "lines": [{"sku": SHIRT["sku"], "size": size, "price": 1499}],
                                                "checked": {SHIRT["sku"]: size}}, headers=auth(key))
        assert r.status_code == 201, r.get_json()
        why = reason_small if i < small else "too loose" if i < small + big else "colour not as shown" if i < small + big + other else None
        if why:
            assert client.post("/api/v1/returns", json={"sku": SHIRT["sku"], "size": size, "orderId": ref, "reason": why},
                               headers=auth(key)).get_json()["linkedToSale"]


def test_a_brand_whose_kurtas_run_small_gets_advice_that_allows_for_it(client, app):
    b, key = owner_with_key(client)
    _sales(client, key, 120, small=28, big=1, other=6)
    page = client.post("/api/v1/brand/fit-learning/run").get_json()
    row = next(r for r in page["current"] if r["zones"] == "round" and r["productId"] is None)
    assert row["applied"] < 0 and row["high"] < 0 and row["smaller"] == 28 and row["bigger"] == 1
    assert row["items"] == 120 and page["enabled"] is True
    applied = row["applied"]

    shopper(client, email="border@example.com", body=BORDER)
    r = client.post(f"/api/v1/p/{b['slug']}/{SHIRT['sku']}/fit", json={}).get_json()
    if applied <= -2.0:
        assert r["recommended"]["size"] == "M"
    assert r["learned"] == f"Shoppers say this runs about {abs(applied):g} cm small, so we've allowed for it."

    # the brand can say no, for the category ...
    client.post("/api/v1/auth/logout")
    login(client, "owner@example.com")
    page = client.put("/api/v1/brand/fit-learning/optout", json={"category": "kurta", "zones": "round", "off": True}).get_json()
    assert page["current"][0]["optedOut"] is True
    shopper(client, email="border2@example.com", body=BORDER)
    r = client.post(f"/api/v1/p/{b['slug']}/{SHIRT['sku']}/fit", json={}).get_json()
    assert r["recommended"]["size"] == "S" and r["learned"] is None
    # ... or altogether
    client.post("/api/v1/auth/logout")
    login(client, "owner@example.com")
    client.put("/api/v1/brand/fit-learning/optout", json={"category": "kurta", "zones": "round", "off": False})
    assert client.put("/api/v1/brand/fit-learning/settings", json={"enabled": False}).get_json()["enabled"] is False
    shopper(client, email="border3@example.com", body=BORDER)
    assert client.post(f"/api/v1/p/{b['slug']}/{SHIRT['sku']}/fit", json={}).get_json()["learned"] is None


def test_a_true_size_chart_is_left_alone(client):
    _, key = owner_with_key(client)
    _sales(client, key, 150, small=4, big=5, other=10)
    page = client.post("/api/v1/brand/fit-learning/run").get_json()
    assert all(r["applied"] == 0 for r in page["current"])


def test_orders_after_a_change_are_judged_against_the_new_advice(client, app):
    """Once advice allows for 'runs small', fewer come back tight. That mustn't undo the change."""
    _, key = owner_with_key(client)
    _sales(client, key, 120, small=28, big=1)
    first = client.post("/api/v1/brand/fit-learning/run").get_json()["current"][0]["applied"]
    assert first < 0
    _sales(client, key, 200, small=6, big=6, prefix="N")          # balanced, now that advice allows for it
    again = client.post("/api/v1/brand/fit-learning/run").get_json()
    assert again["current"][0]["applied"] == first
    with app.app_context():
        assert SessionLocal.query(FitAdjustment).filter(FitAdjustment.valid_to.is_(None)).count() == 1
        SessionLocal.remove()


def test_return_reasons_come_in_from_csv_and_survive_resending(client, app):
    _, key = owner_with_key(client)
    csv = "order_id,date,sku,size,qty,price,checked_size,returned,return_reason\n" \
          f"C1,2026-12-01,{SHIRT['sku']},M,1,1499,M,1,Too tight\n" \
          f"C2,2026-12-01,{SHIRT['sku']},M,1,1499,M,1,arrived torn\n" \
          f"C3,2026-12-01,{SHIRT['sku']},M,1,1499,M,0,\n"
    assert upload(client, csv).status_code == 200
    r = client.post("/api/v1/returns", json={"sku": SHIRT["sku"], "size": "M", "orderId": "C3", "fit": "long"}, headers=auth(key))
    assert r.get_json()["fit"] == "long"
    client.post("/api/v1/sales", json={"orderId": "C3", "lines": [{"sku": SHIRT["sku"], "size": "M", "price": 1499}],
                                       "checked": {SHIRT["sku"]: "M"}}, headers=auth(key))
    with app.app_context():
        got = dict(SessionLocal.execute(select(Sale.order_ref, Sale.return_fit)).all())
        assert got == {"C1": "small", "C2": "other", "C3": "long"}
        SessionLocal.remove()


def test_fit_learning_is_the_brands_own(client):
    assert client.get("/api/v1/brand/fit-learning").status_code == 401
    signup(client, email="nobrand@example.com", name="N")
    assert client.get("/api/v1/brand/fit-learning").status_code == 404
    client.post("/api/v1/auth/logout")
    owner_with_key(client, email="b@example.com", name="Other Shop")
    other = add_product(client, {**SHIRT, "sku": "OTH-1"})
    client.post("/api/v1/auth/logout")
    owner_with_key(client, email="a@example.com", name="A Shop")
    r = client.put("/api/v1/brand/fit-learning/optout", json={"category": "kurta", "productId": other["id"], "zones": "round", "off": True})
    assert r.status_code == 404
    assert client.put("/api/v1/brand/fit-learning/optout", json={"category": "kurta", "zones": "sideways", "off": True}).status_code == 422


def test_the_daily_command_learns_for_every_brand(client, app, capsys):
    _, key = owner_with_key(client)
    _sales(client, key, 120, small=28, big=1)
    assert manage.main(["fit", "learn"], app=app) == 0
    assert '"changed": 1' in capsys.readouterr().out


# ------------------------------------------------------------------ Size Translator

ROOMY = {**SHIRT, "sku": "ROOMY-1", "name": "Roomy kurta",              # this brand's sizes come up a size bigger
         "sizes": [{"label": "S", "chest": 104, "waist": 98, "hip": 106, "shoulder": 42, "sleeve": 59.5},
                   {"label": "M", "chest": 110, "waist": 104, "hip": 112, "shoulder": 44, "sleeve": 61},
                   {"label": "L", "chest": 116, "waist": 110, "hip": 118, "shoulder": 46, "sleeve": 62.5}]}


def _two_brands(client):
    a = brand_owner(client, "a@example.com", "Akka Kurtas")
    add_product(client)
    client.post("/api/v1/auth/logout")
    b = brand_owner(client, "b@example.com", "Big Roomy")
    add_product(client, ROOMY)
    client.post("/api/v1/auth/logout")
    return a, b


def test_m_in_one_brand_is_s_in_a_roomier_one(client, app):
    a, b = _two_brands(client)
    r = client.post("/api/v1/size-translator", json={"from": {"brand": a["slug"], "category": "kurta", "size": "M"},
                                                       "to": {"brand": b["slug"], "sku": "ROOMY-1"}})
    assert r.status_code == 200, r.get_json()
    out = r.get_json()
    assert out["size"] == "S" and out["chartSize"] == "S" and out["shoppers"] is None and out["product"] == "Roomy kurta"
    back = client.post("/api/v1/size-translator", json={"from": {"brand": b["slug"], "category": "kurta", "size": "S"},
                                                        "to": {"brand": a["slug"], "category": "kurta"}}).get_json()
    assert back["size"] == "M"
    # "M fits me tight there" means a size up
    tight = client.post("/api/v1/size-translator", json={"from": {"brand": a["slug"], "category": "kurta", "size": "M", "fit": "small"},
                                                         "to": {"brand": b["slug"], "sku": "ROOMY-1"}}).get_json()
    assert tight["size"] == "M"
    std = client.post("/api/v1/size-translator", json={"from": {"brand": "standard", "category": "kurta", "size": "L"},
                                                       "to": {"brand": a["slug"], "sku": SHIRT["sku"]}}).get_json()
    assert std["size"] in ("M", "L")
    with app.app_context():
        assert SessionLocal.query(StoreEvent).filter(StoreEvent.kind == "translate").count() == 4
        SessionLocal.remove()


def test_translator_refuses_what_it_cant_know(client):
    a, b = _two_brands(client)
    t = {"brand": b["slug"], "sku": "ROOMY-1"}
    assert client.post("/api/v1/size-translator", json={"from": {"brand": a["slug"], "category": "kurta", "size": "XXXL"}, "to": t}).status_code == 422
    assert client.post("/api/v1/size-translator", json={"from": {"brand": "nobody", "category": "kurta", "size": "M"}, "to": t}).status_code == 404
    assert client.post("/api/v1/size-translator", json={"from": {"brand": a["slug"], "size": "M"}, "to": {"brand": b["slug"]}}).status_code == 422
    assert client.post("/api/v1/size-translator", data="from=x").status_code == 415
    # a brand that doesn't want to be named as a reference
    login(client, "a@example.com")
    assert client.put("/api/v1/brand/fit-learning/settings", json={"sizeReference": False}).get_json()["sizeReference"] is False
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/size-translator", json={"from": {"brand": a["slug"], "category": "kurta", "size": "M"}, "to": t}).status_code == 404
    names = [x["slug"] for x in client.get("/api/v1/size-translator/brands").get_json()["brands"]]
    assert a["slug"] not in names and b["slug"] in names


def test_the_translator_learns_what_shoppers_really_wear(client):
    a, b = _two_brands(client)
    # 6 shoppers say M at Akka and M at Big Roomy both fit them (the charts say S)
    for i in range(6):
        signup(client, email=f"s{i}@example.com", name="S")
        for brand in (a, b):
            assert client.put("/api/v1/me/sizes", json={"brand": brand["slug"], "category": "kurta", "size": "M"}).status_code == 200
        client.post("/api/v1/auth/logout")
    out = client.post("/api/v1/size-translator", json={"from": {"brand": a["slug"], "category": "kurta", "size": "M"},
                                                         "to": {"brand": b["slug"], "sku": "ROOMY-1"}}).get_json()
    assert out["size"] == "M" and out["chartSize"] == "S" and out["shoppers"] == 6


def test_brand_list_shows_names_categories_and_sizes_only(client):
    a, _ = _two_brands(client)
    body = client.get("/api/v1/size-translator/brands").get_json()
    akka = next(x for x in body["brands"] if x["slug"] == a["slug"])
    assert akka == {"slug": a["slug"], "name": "Akka Kurtas", "categories": [{"category": "kurta", "label": "Kurta", "sizes": ["S", "M", "L"]}]}
    assert body["standard"]["categories"][0]["sizes"][:3] == ["XS", "S", "M"]


# ------------------------------------------------------------------ my sizes

def test_my_sizes_are_mine(client, app):
    a, _ = _two_brands(client)
    assert client.get("/api/v1/me/sizes").status_code == 401
    signup(client, email="me@example.com", name="Me")
    client.put("/api/v1/me/sizes", json={"brand": a["slug"], "category": "kurta", "size": "m"})
    r = client.put("/api/v1/me/sizes", json={"brand": a["slug"], "category": "kurta", "size": "L", "fit": "small"})   # replaces
    assert [(s["brandName"], s["size"], s["fit"]) for s in r.get_json()["sizes"]] == [("Akka Kurtas", "L", "small")]
    r = client.put("/api/v1/me/sizes", json={"brand": "standard", "category": "shirt", "size": "XL"})
    assert len(r.get_json()["sizes"]) == 2
    assert client.put("/api/v1/me/sizes", json={"brand": "standard", "category": "shirt", "size": "HUGE"}).status_code == 422
    assert client.put("/api/v1/me/sizes", json={"brand": "standard", "category": "saree", "size": "M"}).status_code == 422
    mine = r.get_json()["sizes"][0]["id"]
    client.post("/api/v1/auth/logout")
    signup(client, email="other@example.com", name="Other")
    assert client.delete(f"/api/v1/me/sizes/{mine}").status_code == 404
    client.post("/api/v1/auth/logout")
    login(client, "me@example.com")
    assert client.delete(f"/api/v1/me/sizes/{mine}").status_code == 204
    assert len(client.get("/api/v1/me/sizes").get_json()["sizes"]) == 1
    with app.app_context():
        assert SessionLocal.query(WornSize).count() == 1
        SessionLocal.remove()


def test_deleting_the_account_deletes_its_sizes(client, app):
    a, _ = _two_brands(client)
    signup(client, email="gone@example.com", name="Gone")
    client.put("/api/v1/me/sizes", json={"brand": a["slug"], "category": "kurta", "size": "M"})
    assert client.delete("/api/v1/me", json={"password": "Saree2026"}).status_code == 204
    with app.app_context():
        assert SessionLocal.query(WornSize).count() == 0
        SessionLocal.remove()


def test_brands_that_run_small_dont_make_running_small_look_normal(client, app):
    """Five earlier brands whose kurtas ran small (already allowed for) must not hide a sixth's."""
    from datetime import datetime
    from fitverse_api.models import Product
    for n in range(5):
        owner_with_key(client, email=f"early{n}@example.com", name=f"Early {n}")
        client.post("/api/v1/auth/logout")
    with app.app_context():
        for p in SessionLocal.scalars(select(Product)):
            for i in range(120):
                SessionLocal.add(Sale(brand_id=p.brand_id, order_ref=f"E{i}", line=1, product_id=p.id, sku=p.sku, size_label="M", qty=1,
                                      amount_paise=149900, checked_size="M", returned_qty=1 if i < 30 else 0,
                                      return_fit="small" if i < 30 else None, source="api", ordered_at=datetime(2026, 12, 1)))
        SessionLocal.commit()
        SessionLocal.remove()
    assert manage.main(["fit", "learn"], app=app) == 0          # all five are found to run small
    _, key = owner_with_key(client, email="sixth@example.com", name="Sixth Shop")
    _sales(client, key, 120, small=28, big=1)
    row = client.post("/api/v1/brand/fit-learning/run").get_json()["current"][0]
    assert row["applied"] < 0, row


def test_the_usual_rate_stays_plausible():
    assert fitlearn.baseline_rates(10, 10, 100, "round") == fitlearn.DEFAULT_RATE["round"]       # too few: default
    assert fitlearn.baseline_rates(250, 0, 1000, "round") == (0.06, 0.015)                      # 25% "usual" is not
    assert fitlearn.baseline_rates(40, 30, 1000, "round") == (0.04, 0.03)
