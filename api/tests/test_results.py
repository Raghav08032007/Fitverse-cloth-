"""Phase 13 · Brand results: size-check outcomes, shops reporting sales (API, CSV), returns linked to
orders, the month's figures in Indian time, "returns avoided" with an honest range, and the email."""

from datetime import datetime, timedelta

import pytest
from sqlalchemy import select, text

import manage
from conftest import signup
from fitverse_api import fit as fitlib
from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.models import Sale, StoreEvent
from fitverse_api.results import diff_range, month_bounds, month_of, previous_month, returns_avoided, wilson
from test_billing import _sql
from test_stores import BODY, SHIRT, add_product, brand_owner, shopper


def sk(client):
    return client.post("/api/v1/brand/keys", json={"kind": "sk", "mode": "test"}).get_json()["secret"]


def auth(key):
    return {"Authorization": f"Bearer {key}"}


def owner_with_key(client, email="owner@example.com", name="Trichy Threads"):
    b = brand_owner(client, email, name)
    add_product(client)
    return b, sk(client)


def upload(client, text_, name="orders.csv"):
    import io
    return client.post("/api/v1/brand/sales/import", data={"file": (io.BytesIO(text_.encode()), name)},
                       content_type="multipart/form-data", headers={"X-FitVerse": "1"})


def this_month():
    return month_of(utcnow())


# ------------------------------------------------------------------ size check outcomes

def _fits(body):
    sizes = [(s["label"], s) for s in SHIRT["sizes"]]
    return fitlib.recommend(body, sizes, "kurta", "regular")


@pytest.mark.parametrize("body,expect", [
    ({"chest": 92, "waist": 86, "hip": 94, "shoulder": 42, "sleeve": 59.5}, ("green", "amber")),
    ({"chest": 118, "waist": 112, "hip": 120, "shoulder": 47, "sleeve": 62}, ("red:above",)),    # bigger than L
    ({"chest": 70, "waist": 62, "hip": 72, "shoulder": 34, "sleeve": 52}, ("red:below",)),        # smaller than S
    ({"chest": 98, "waist": 110, "hip": 96, "shoulder": 42, "sleeve": 59.5}, ("red:above", "red:between")),
])
def test_size_check_outcome(body, expect):
    best, fits = _fits(body)
    assert fitlib.outcome(best, fits) in expect


def test_a_size_check_records_its_outcome(client, app):
    b = brand_owner(client)
    add_product(client)
    shopper(client, body={**BODY, "chest": 125, "waist": 118, "hip": 126})          # bigger than the chart
    assert client.post(f"/api/v1/p/{b['slug']}/{SHIRT['sku']}/fit", json={}).status_code == 200
    with app.app_context():
        assert SessionLocal.scalar(select(StoreEvent.detail).where(StoreEvent.kind == "fit_check")) == "red:above"
        SessionLocal.remove()


# ------------------------------------------------------------------ reporting sales

ORDER = {"orderId": "#1001", "lines": [{"sku": SHIRT["sku"], "size": "m", "qty": 2, "price": 1499},
                                       {"sku": "NOT-IN-FITVERSE", "size": "L", "qty": 1, "price": 799}],
         "checked": {SHIRT["sku"]: "M"}}


def test_a_shop_reports_an_order_with_its_secret_key(client, app):
    _, key = owner_with_key(client)
    client.post("/api/v1/auth/logout")
    r = client.post("/api/v1/sales", json=ORDER, headers=auth(key))
    assert r.status_code == 201 and r.get_json() == {"ok": True, "lines": 2, "matched": 1, "replaced": False}
    with app.app_context():
        rows = list(SessionLocal.scalars(select(Sale).order_by(Sale.line)))
        assert [(s.sku, s.size_label, s.qty, s.amount_paise, s.checked_size, s.product_id is not None) for s in rows] == [
            (SHIRT["sku"], "M", 2, 299800, "M", True), ("NOT-IN-FITVERSE", "L", 1, 79900, None, False)]
        SessionLocal.remove()
    # a return names the order: it lands on the right line
    r = client.post("/api/v1/returns", json={"sku": SHIRT["sku"], "size": "M", "orderId": "#1001", "reason": "tight"}, headers=auth(key))
    assert r.status_code == 201 and r.get_json()["linkedToSale"] is True
    # the order is sent again (edited): the return is kept, nothing doubles
    edited = {**ORDER, "lines": [{**ORDER["lines"][0], "qty": 3}]}
    assert client.post("/api/v1/sales", json=edited, headers=auth(key)).status_code == 200
    with app.app_context():
        rows = list(SessionLocal.scalars(select(Sale)))
        assert len(rows) == 1 and rows[0].qty == 3 and rows[0].returned_qty == 1
        SessionLocal.remove()
    assert client.delete("/api/v1/sales/%231001", headers=auth(key)).get_json()["removed"] == 1


def test_sales_need_a_valid_secret_key_and_stay_with_their_brand(client, app):
    _, key_a = owner_with_key(client, "a@shop.in", "Amma Silks")
    client.post("/api/v1/auth/logout")
    _, key_b = owner_with_key(client, "b@shop.in", "Bala Cottons")
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/sales", json=ORDER).status_code == 401
    assert client.post("/api/v1/sales", json=ORDER, headers=auth("sk_test_nope")).status_code == 401
    client.post("/api/v1/auth/login", json={"email": "a@shop.in", "password": "Saree2026"})
    pk = client.post("/api/v1/brand/keys", json={"kind": "pk", "mode": "test"}).get_json()["secret"]
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/sales", json=ORDER, headers=auth(pk)).status_code == 401      # a publishable key can't
    assert client.post("/api/v1/sales", json=ORDER, headers=auth(key_a)).status_code == 201
    assert client.post("/api/v1/sales", json=ORDER, headers=auth(key_b)).status_code == 201   # same order number, other shop
    assert client.delete("/api/v1/sales/%231001", headers=auth(key_b)).get_json()["removed"] == 2
    with app.app_context():
        assert SessionLocal.scalar(text("SELECT COUNT(*) FROM sales")) == 2                  # Amma's are untouched
        SessionLocal.remove()


def test_a_return_survives_resending_an_order_with_the_same_size_twice(client, app):
    _, key = owner_with_key(client)
    two = {"orderId": "D1", "lines": [{"sku": SHIRT["sku"], "size": "M", "price": 1499}, {"sku": SHIRT["sku"], "size": "M", "price": 1499}]}
    client.post("/api/v1/sales", json=two, headers=auth(key))
    client.post("/api/v1/returns", json={"sku": SHIRT["sku"], "size": "M", "orderId": "D1"}, headers=auth(key))
    for _ in range(2):
        assert client.post("/api/v1/sales", json=two, headers=auth(key)).status_code == 200
    with app.app_context():
        assert SessionLocal.scalar(text("SELECT SUM(returned_qty) FROM sales")) == 1
        SessionLocal.remove()


@pytest.mark.parametrize("bad", [
    {"orderId": "", "lines": [{"sku": "A", "size": "M", "price": 1}]},
    {"orderId": "1", "lines": []},
    {"orderId": "1", "lines": [{"sku": "A", "size": "M<script>", "price": 1}]},
    {"orderId": "1", "lines": [{"sku": "A", "size": "M", "price": -5}]},
    {"orderId": "1", "lines": [{"sku": "A", "size": "M", "qty": 0, "price": 5}]},
])
def test_sales_input_is_checked(client, bad):
    _, key = owner_with_key(client)
    assert client.post("/api/v1/sales", json=bad, headers=auth(key)).status_code == 422


# ------------------------------------------------------------------ CSV import

SHOPIFY = """Name,Email,Financial Status,Created at,Lineitem quantity,Lineitem name,Lineitem price,Lineitem sku,Note Attributes,Cancelled at
#2001,x@y.in,paid,2026-11-03 10:15:00 +0530,1,Marigold cotton kurta - M,1499.00,KUR-001-M,_fitverse: KUR-001:M,
#2001,,,,1,Marigold cotton kurta - L,1499.00,KUR-001-L,,
#2002,z@y.in,refunded,2026-11-04 18:00:00 +0530,1,Marigold cotton kurta - S,"1,499.00",KUR-001-S,,
#2003,q@y.in,paid,2026-11-05 09:00:00 +0530,2,Marigold cotton kurta - Indigo / L,1499.00,KUR-001,"_fitverse: KUR-001:L",
#2004,,paid,2026-11-06 09:00:00 +0530,1,Marigold cotton kurta - M,1499.00,KUR-001-M,,2026-11-07 10:00:00 +0530
#2005,,paid,2026-11-06 09:00:00 +0530,1,Mystery item,abc,ZZZ,,
"""


def test_a_shopify_order_export_is_read(client, app):
    owner_with_key(client)
    r = upload(client, SHOPIFY).get_json()
    assert r["format"] == "shopify" and r["orders"] == 3 and r["lines"] == 4 and r["matched"] == 4
    assert r["sizedLines"] == 3 and r["cancelled"] == 1                   # #2001 (both lines) and #2003
    assert any("Row 7" in s for s in r["skipped"])
    with app.app_context():
        rows = {(s.order_ref, s.size_label): s for s in SessionLocal.scalars(select(Sale))}
        assert rows[("#2001", "M")].checked_size == "M" and rows[("#2001", "M")].sku == "KUR-001"
        assert rows[("#2001", "L")].checked_size == "M"                  # the shopper checked M, bought both
        assert rows[("#2002", "S")].returned_qty == 1                   # refunded order: returned
        assert rows[("#2003", "L")].qty == 2 and rows[("#2003", "L")].checked_size == "L"
        assert ("#2004", "M") not in rows                               # cancelled
        assert rows[("#2001", "M")].ordered_at == datetime(2026, 11, 3, 4, 45)   # Indian time to UTC
        SessionLocal.remove()
    again = upload(client, SHOPIFY).get_json()
    assert again["orders"] == 3
    with app.app_context():
        assert SessionLocal.scalar(text("SELECT COUNT(*) FROM sales")) == 4           # importing twice doesn't double
        SessionLocal.remove()


def test_a_simple_csv_and_a_wrong_file(client, app):
    owner_with_key(client)
    csv_text = "order_id,date,sku,size,qty,price,checked_size,returned\nA1,2026-11-10,KUR-001,M,1,₹1499,M,1\nA2,10/11/2026,KUR-001,L,1,1499,,0\n"
    r = upload(client, csv_text).get_json()
    assert r["format"] == "simple" and r["orders"] == 2 and r["sizedLines"] == 1
    with app.app_context():
        a1 = SessionLocal.scalar(select(Sale).where(Sale.order_ref == "A1"))
        assert a1.returned_qty == 1 and a1.amount_paise == 149900
        SessionLocal.remove()
    bad = upload(client, "foo,bar\n1,2\n")
    assert bad.status_code == 422 and "Shopify" in bad.get_json()["error"]["message"]
    raw = client.post("/api/v1/brand/sales/import", data=b"order_id,date\n", content_type="text/csv")
    assert raw.status_code == 415                                       # only an upload (forms can't forge it)


# ------------------------------------------------------------------ months and maths

def test_months_are_indian_calendar_months():
    start, end = month_bounds("2026-12")
    assert start == datetime(2026, 11, 30, 18, 30) and end == datetime(2026, 12, 31, 18, 30)
    assert month_of(datetime(2026, 11, 30, 19, 0)) == "2026-12"        # 00:30 on 1 Dec in India
    assert previous_month("2027-01") == "2026-12" and previous_month("2026-12") == "2026-11"
    with pytest.raises(Exception):
        month_bounds("2026-13")


def test_the_statistics_match_published_values():
    lo, hi = wilson(81, 263)                                           # Newcombe (1998), table I
    assert (round(lo, 4), round(hi, 4)) == (0.2553, 0.3662)
    d, lo, hi = diff_range(56, 70, 48, 80)                             # Newcombe (1998), example (a), method 10
    assert (round(d, 4), round(lo, 4), round(hi, 4)) == (0.2, 0.0524, 0.3339)


def test_returns_avoided_is_only_claimed_when_clear():
    assert returns_avoided(20, 0, 500, 100, 150)["verdict"] == "not_enough"
    clear = returns_avoided(400, 20, 400, 80, 150)                     # 5% against 20%
    assert clear["verdict"] == "fewer" and clear["avoided"] == 60 and clear["avoidedLow"] > 0
    assert clear["savedInr"] == 9000
    assert returns_avoided(100, 10, 100, 12, 150)["verdict"] == "unclear"


# ------------------------------------------------------------------ the results page

def test_results_for_a_month(client, app):
    b, key = owner_with_key(client)
    shopper(client)
    for _ in range(3):
        client.post(f"/api/v1/p/{b['slug']}/{SHIRT['sku']}/fit", json={})
    client.post("/api/v1/auth/logout")
    now = utcnow().isoformat() + "Z"
    for i in range(40):                                                # 40 sized orders, 2 returned
        client.post("/api/v1/sales", headers=auth(key), json={"orderId": f"S{i}", "orderedAt": now,
                    "lines": [{"sku": SHIRT["sku"], "size": "M", "price": 1499, "checkedSize": "M"}]})
    for i in range(40):                                                # 40 others, 12 returned
        client.post("/api/v1/sales", headers=auth(key), json={"orderId": f"U{i}", "orderedAt": now,
                    "lines": [{"sku": SHIRT["sku"], "size": "L", "price": 1499}]})
    for i in range(2):
        client.post("/api/v1/returns", headers=auth(key), json={"sku": SHIRT["sku"], "size": "M", "orderId": f"S{i}"})
    for i in range(12):
        client.post("/api/v1/returns", headers=auth(key), json={"sku": SHIRT["sku"], "size": "L", "orderId": f"U{i}"})
    client.post("/api/v1/auth/login", json={"email": "owner@example.com", "password": "Saree2026"})
    r = client.get("/api/v1/brand/results").get_json()
    res = r["results"]
    assert r["months"][0] == this_month() and res["month"] == this_month() and r["hasSales"]
    assert res["pageChecks"] == 3 and res["shoppers"] == 1 and res["checks"] == 3
    assert res["sales"]["orders"] == 80 and res["sales"]["items"] == 80 and res["sales"]["sizedShare"] == 0.5
    assert res["sales"]["boughtSuggestedShare"] == 1.0
    ret = res["returns"]
    assert (ret["sizedRate"], ret["otherRate"]) == (0.05, 0.3) and ret["verdict"] == "fewer"
    assert ret["avoided"] == 10 and ret["savedInr"] == 1500 and res["returnsStillOpen"] is True
    assert r["previous"]["checks"] == 0
    assert len(r["trend"]) == 6 and r["trend"][-1] == {**r["trend"][-1], "month": this_month(), "checks": 3, "items": 80, "sizedItems": 40}
    s = client.put("/api/v1/brand/results/settings", json={"returnCostInr": 220, "monthlyEmail": False}).get_json()["settings"]
    assert s == {"returnCostInr": 220, "monthlyEmail": False}
    assert client.get("/api/v1/brand/results").get_json()["results"]["returns"]["savedInr"] == 2200
    assert client.put("/api/v1/brand/results/settings", json={"returnCostInr": -1}).status_code == 422
    assert client.get("/api/v1/brand/results?month=2026-13").status_code == 422


def test_sizes_missing_are_listed_by_product(client, app):
    b = brand_owner(client)
    add_product(client)
    for i, chest in enumerate((124, 126, 130)):
        shopper(client, email=f"big{i}@x.in", body={**BODY, "chest": chest, "waist": chest - 6, "hip": chest + 2})
        client.post(f"/api/v1/p/{b['slug']}/{SHIRT['sku']}/fit", json={})
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/login", json={"email": "owner@example.com", "password": "Saree2026"})
    m = client.get("/api/v1/brand/results").get_json()["results"]["missing"]
    assert m == [{"sku": SHIRT["sku"], "name": SHIRT["name"], "above": 3, "below": 0, "between": 0, "total": 3, "largest": "L", "smallest": "S"}]


# ------------------------------------------------------------------ the monthly email

def test_monthly_email_goes_once_and_only_with_news(client, app):
    b, key = owner_with_key(client, "a@shop.in", "Amma Silks")
    client.post("/api/v1/auth/logout")
    brand_owner(client, "quiet@shop.in", "Quiet Looms")                # nothing happened: no email
    client.post("/api/v1/auth/logout")
    brand_owner(client, "off@shop.in", "No Mail Weaves")
    client.put("/api/v1/brand/results/settings", json={"monthlyEmail": False})
    client.post("/api/v1/auth/logout")
    last = previous_month(this_month())
    start, _ = month_bounds(last)
    _sql(app, "UPDATE brands SET created_at = :t", t=start - timedelta(days=5))
    client.post("/api/v1/sales", headers=auth(key), json={"orderId": "E1", "orderedAt": (start + timedelta(days=3)).isoformat() + "Z",
                "lines": [{"sku": SHIRT["sku"], "size": "M", "price": 1499, "checkedSize": "M"}]})
    _sql(app, "INSERT INTO store_events (brand_id, kind, created_at, detail) SELECT id, 'fit_check', :t, 'green' FROM brands WHERE name <> 'Quiet Looms'",
         t=start + timedelta(days=2))
    app.extensions.setdefault("outbox", []).clear()
    assert manage.main(["results", "send", "--dry-run"], app) == 0
    assert app.extensions["outbox"] == []
    assert manage.main(["results", "send"], app) == 0
    mail = app.extensions["outbox"]
    assert [m["To"] for m in mail] == ["a@shop.in"]                    # not the quiet one, not the opted-out one
    body = mail[0].get_content()
    assert "Amma Silks" in mail[0]["Subject"] and "Size checks: 1" in body and "tab=results" in body
    assert "a@shop.in" not in body                                      # nothing personal in the text
    assert manage.main(["results", "send"], app) == 0                  # run again: nothing more
    assert len(app.extensions["outbox"]) == 1


def test_results_need_a_brand(client):
    signup(client)
    assert client.get("/api/v1/brand/results").status_code == 404
