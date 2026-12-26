"""Phase 20 · Shopify connection: orders, refunds and returns arrive from the brand's own shop."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import pytest
from sqlalchemy import select

from fitverse_api import shopify as S
from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.models import Sale, ShopifyConnection, ShopifyEvent, ShopifyOrder
from test_stores import SHIRT, add_product, brand_owner

SHOP = "trichy-threads.myshopify.com"


@pytest.fixture(autouse=True)
def _fresh_simulator():
    S.Simulator.shops.clear()
    S.Simulator.codes.clear()
    yield


def connect(client, shop=SHOP) -> dict:
    """Owner presses Connect, approves on the pretend Shopify, and comes back."""
    r = client.post("/api/v1/brand/shopify/connect", json={"shop": shop.split(".")[0]})
    assert r.status_code == 200, r.get_json()
    url = urlparse(r.get_json()["url"])
    assert url.path == "/dev/shopify/authorize"
    params = {k: v[0] for k, v in parse_qs(url.query).items()}
    assert params["scope"] == "read_orders,read_returns" and params["shop"] == shop
    nxt = client.get("/api/v1/dev/shopify/approve", query_string=params).get_json()["next"]
    cb = urlparse(nxt)
    back = client.get(cb.path, query_string=cb.query)
    assert back.status_code == 302
    return {"location": back.headers["Location"], "callback": nxt}


def shop_owner(client, app, products=True):
    brand_owner(client)
    if products:
        add_product(client)
    connect(client)


def send(client, topic, payload, shop=SHOP, wid=None):
    body, headers = S.Simulator.webhook(shop, topic, payload, wid)
    return client.post("/api/v1/shopify/webhooks", data=body, headers=headers, content_type="application/json")


def sales(app):
    with app.app_context():
        rows = SessionLocal.scalars(select(Sale).order_by(Sale.order_ref, Sale.line)).all()
        out = [{"ref": s.order_ref, "sku": s.sku, "size": s.size_label, "qty": s.qty, "paise": s.amount_paise, "checked": s.checked_size,
                "returned": s.returned_qty, "fit": s.return_fit, "source": s.source, "product": s.product_id} for s in rows]
        SessionLocal.remove()
        return out


def order(client, lines=None, sized=None):
    o = S.Simulator.place_order(SHOP, lines or [{"sku": "KUR-001-M", "title": SHIRT["name"], "size": "M", "price": 1499}], sized)
    oid = S.gid_number(o["id"])
    assert send(client, "orders/create", {"id": oid, "name": o["name"]}).get_json()["result"] == "saved"
    return oid, o


# ------------------------------------------------------------------ connecting

def test_connecting_a_shop_through_shopifys_approval(client, app):
    brand_owner(client)
    st = client.get("/api/v1/brand/shopify").get_json()
    assert st == {"available": True, "simulated": True, "connected": False}
    r = connect(client)
    assert r["location"].endswith("/brand?tab=results&shopify=connected#shopify")
    st = client.get("/api/v1/brand/shopify").get_json()
    assert st["connected"] and st["shop"] == SHOP and st["ordersSeen"] == 0 and st["problem"] is None
    with app.app_context():
        c = SessionLocal.scalar(select(ShopifyConnection))
        token = S.unseal(c.token_enc)
        assert token.startswith("simtoken_") and token not in c.token_enc               # kept encrypted
        assert c.token_expires_at > utcnow() and S.unseal(c.refresh_enc).startswith("simrefresh_")
        SessionLocal.remove()


@pytest.mark.parametrize("typed,ok", [
    ("trichy-threads", True), ("trichy-threads.myshopify.com", True), ("https://trichy-threads.myshopify.com/admin", True),
    ("trichy threads", False), ("evil.com", False), ("-bad.myshopify.com", False), ("", False),
])
def test_the_shop_address_is_checked(client, typed, ok):
    brand_owner(client)
    r = client.post("/api/v1/brand/shopify/connect", json={"shop": typed})
    assert (r.status_code == 200) == ok
    if not ok:
        assert "shop" in r.get_json()["error"]["fields"]


def test_a_callback_that_isnt_shopifys_is_refused(client, app):
    brand_owner(client)
    r = client.post("/api/v1/brand/shopify/connect", json={"shop": "trichy-threads"}).get_json()
    params = {k: v[0] for k, v in parse_qs(urlparse(r["url"]).query).items()}
    nxt = urlparse(client.get("/api/v1/dev/shopify/approve", query_string=params).get_json()["next"])
    q = {k: v[0] for k, v in parse_qs(nxt.query).items()}

    def call(**change):
        return client.get(nxt.path, query_string={**q, **change}).headers["Location"].split("shopify=")[1].split("#")[0]
    assert call(hmac="0" * 64) == "bad-signature"                                         # not signed by Shopify
    assert call(shop="other-shop.myshopify.com") == "bad-signature"                       # signature no longer matches
    stale = {**q, "timestamp": str(int(q["timestamp"]) - 3600)}
    stale["hmac"] = S.query_hmac(stale, S.SIM_SECRET)
    assert client.get(nxt.path, query_string=stale).headers["Location"].split("shopify=")[1].split("#")[0] == "expired"
    nostate = {**q, "state": "made-up"}
    nostate["hmac"] = S.query_hmac(nostate, S.SIM_SECRET)
    assert client.get(nxt.path, query_string=nostate).headers["Location"].split("shopify=")[1].split("#")[0] == "start-in-fitverse"
    assert client.get("/api/v1/brand/shopify").get_json()["connected"] is False
    assert call() == "connected"                                                           # the real one still works
    assert call() == "failed"                                                              # a code works once


def test_one_shop_belongs_to_one_brand(client, app):
    brand_owner(client)
    connect(client)
    other = app.test_client()
    brand_owner(other, email="second@example.com", name="Madurai Weaves")
    r = other.post("/api/v1/brand/shopify/connect", json={"shop": "trichy-threads"})
    assert r.status_code == 409 and r.get_json()["error"]["code"] == "shop_taken"


def test_an_expiring_token_is_refreshed_before_use(client, app):
    shop_owner(client, app)
    with app.test_request_context():
        c = SessionLocal.scalar(select(ShopifyConnection))
        before = S.unseal(c.token_enc)
        c.token_expires_at = utcnow() - timedelta(minutes=1)
        tok = S.Client(c).token()
        assert tok != before and tok.startswith("simtoken_") and c.token_expires_at > utcnow()
        c.refresh_enc = None
        c.token_expires_at = utcnow() - timedelta(minutes=1)
        with pytest.raises(S.ShopifyError):
            S.Client(c).token()
        SessionLocal.rollback()
        SessionLocal.remove()


# ------------------------------------------------------------------ orders, refunds, returns

def test_an_order_arrives_with_the_size_the_shopper_checked(client, app):
    shop_owner(client, app)
    order(client, [{"sku": "KUR-001-M", "title": SHIRT["name"], "size": "M", "qty": 2, "price": 1499},
                   {"sku": "SCARF-9", "title": "Silk scarf", "size": "FREE", "price": 499}], sized={"KUR-001": "M"})
    rows = sales(app)
    assert rows[0] == {"ref": "#1001", "sku": "KUR-001", "size": "M", "qty": 2, "paise": 299800, "checked": "M", "returned": 0,
                       "fit": None, "source": "shopify", "product": rows[0]["product"]}
    assert rows[0]["product"] is not None and rows[1]["sku"] == "SCARF-9" and rows[1]["product"] is None
    assert client.get("/api/v1/brand/shopify").get_json()["ordersSeen"] == 1


def test_a_refund_and_a_return_of_the_same_item_count_once_with_the_fit_reason(client, app):
    shop_owner(client, app)
    oid, _ = order(client, sized={"KUR-001": "M"})
    assert send(client, "refunds/create", S.Simulator.refund(SHOP, oid, 0)).get_json()["result"] == "saved"
    assert sales(app)[0]["returned"] == 1 and sales(app)[0]["fit"] is None                # money back, reason not known yet
    send(client, "returns/approve", S.Simulator.make_return(SHOP, oid, 0, handle="too-small", name="Too small"))
    row = sales(app)[0]
    assert row["returned"] == 1 and row["fit"] == "small"                                  # counted once, now with its reason
    send(client, "orders/updated", {"id": oid})                                            # a later edit keeps Shopify's count
    assert sales(app)[0]["returned"] == 1


@pytest.mark.parametrize("item,fit", [
    ({"returnReason": "SIZE_TOO_SMALL"}, "small"),
    ({"returnReason": "SIZE_TOO_LARGE"}, "large"),
    ({"returnReason": "OTHER", "returnReasonDefinition": {"handle": "too-tight", "name": "Too tight"}}, "small"),
    ({"returnReasonDefinition": {"handle": "too-loose", "name": "Too loose"}}, "large"),
    ({"returnReasonDefinition": {"handle": "too-short", "name": "Too short"}}, "short"),
    ({"returnReasonDefinition": {"handle": "too-long-sleeves", "name": "Sleeves too long"}}, "long"),
    ({"returnReason": "OTHER", "returnReasonNote": "kurta was very tight at the chest"}, "small"),
    ({"returnReason": "OTHER", "customerNote": "romba loose ah irukku"}, "large"),
    ({"returnReason": "COLOR", "returnReasonDefinition": {"handle": "color-too-bright", "name": "Colour too bright"}}, "other"),
    ({"returnReason": "DEFECTIVE"}, "other"),
    ({"returnReason": "UNKNOWN"}, None),
    ({}, None),
])
def test_return_reasons_become_fit_directions(item, fit):
    assert S.return_fit(item) == fit


def test_returns_the_shop_declined_or_cancelled_dont_count(client, app):
    shop_owner(client, app)
    oid, _ = order(client)
    send(client, "returns/decline", S.Simulator.make_return(SHOP, oid, 0, reason="SIZE_TOO_LARGE", status="DECLINED"))
    assert sales(app)[0]["returned"] == 0
    send(client, "returns/approve", S.Simulator.make_return(SHOP, oid, 0, reason="SIZE_TOO_LARGE"))
    assert sales(app)[0]["returned"] == 1 and sales(app)[0]["fit"] == "large"


def test_a_cancelled_order_is_removed(client, app):
    shop_owner(client, app)
    oid, _ = order(client)
    assert len(sales(app)) == 1
    assert send(client, "orders/cancelled", S.Simulator.cancel(SHOP, oid)).get_json()["result"] == "cancelled"
    assert sales(app) == []


def test_webhooks_must_be_signed_and_retries_are_ignored(client, app):
    shop_owner(client, app)
    o = S.Simulator.place_order(SHOP, [{"sku": "KUR-001-L", "title": "Kurta", "size": "L"}])
    body, headers = S.Simulator.webhook(SHOP, "orders/create", {"id": S.gid_number(o["id"])}, "wh-1")
    bad = {**headers, "X-Shopify-Hmac-Sha256": S.body_hmac(body, "someone-else")}
    assert client.post("/api/v1/shopify/webhooks", data=body, headers=bad, content_type="application/json").status_code == 401
    assert client.post("/api/v1/shopify/webhooks", data=body + b" ", headers=headers, content_type="application/json").status_code == 401
    assert sales(app) == []
    ok = client.post("/api/v1/shopify/webhooks", data=body, headers=headers, content_type="application/json")
    again = client.post("/api/v1/shopify/webhooks", data=body, headers=headers, content_type="application/json")
    assert ok.get_json()["result"] == "saved" and again.get_json()["result"] == "already handled"
    assert len(sales(app)) == 1
    with app.app_context():
        assert SessionLocal.scalar(select(ShopifyEvent.topic)) == "orders/create"
        SessionLocal.remove()


def test_a_shop_that_isnt_connected_is_ignored(client, app):
    o = S.Simulator.place_order("stranger.myshopify.com", [{"sku": "X-M", "size": "M"}])
    r = send(client, "orders/create", {"id": S.gid_number(o["id"])}, shop="stranger.myshopify.com")
    assert r.status_code == 200 and r.get_json()["result"] == "shop not connected" and sales(app) == []


def test_the_last_60_days_come_in_25_at_a_time(client, app):
    shop_owner(client, app)
    now = datetime.now(timezone.utc)
    for i in range(30):
        S.Simulator.place_order(SHOP, [{"sku": f"KUR-001-{'SML'[i % 3]}", "title": "Kurta", "size": "SML"[i % 3]}],
                                {"KUR-001": "M"} if i % 2 else None, at=now - timedelta(days=i))
    S.Simulator.place_order(SHOP, [{"sku": "KUR-001-M", "size": "M"}], at=now - timedelta(days=75))   # too old
    r = client.post("/api/v1/brand/shopify/sync").get_json()
    assert r["result"]["orders"] == 30 and r["result"]["saved"] == 30 and r["result"]["matched"] == 30 and r["result"]["complete"]
    assert r["ordersSeen"] == 30 and r["lastSyncAt"]
    rows = sales(app)
    assert len(rows) == 30 and sum(1 for x in rows if x["checked"]) == 15
    again = client.post("/api/v1/brand/shopify/sync").get_json()                           # running it again adds nothing
    assert again["result"]["saved"] == 30 and len(sales(app)) == 30 and again["ordersSeen"] == 30


def test_uninstalling_ends_access_and_privacy_requests_are_answered(client, app):
    shop_owner(client, app)
    oid, _ = order(client)
    assert send(client, "customers/data_request", {"shop_domain": SHOP, "customer": {"id": 1}}).status_code == 200
    r = send(client, "customers/redact", {"shop_domain": SHOP, "orders_to_redact": [oid]}).get_json()
    assert "forgot 1 order ids" in r["result"]
    with app.app_context():
        assert SessionLocal.scalar(select(ShopifyOrder)) is None
        SessionLocal.remove()
    assert send(client, "app/uninstalled", {"id": 1}).get_json()["result"] == "uninstalled"
    st = client.get("/api/v1/brand/shopify").get_json()
    assert st["connected"] is False and st["status"] == "uninstalled"
    o = S.Simulator.place_order(SHOP, [{"sku": "KUR-001-S", "size": "S"}])
    assert send(client, "orders/create", {"id": S.gid_number(o["id"])}).get_json()["result"] == "shop not connected"
    assert send(client, "shop/redact", {"shop_domain": SHOP}).get_json()["result"] == "deleted the shop's orders and connection"
    assert sales(app) == []
    assert client.get("/api/v1/brand/shopify").get_json()["connected"] is False


def test_disconnecting_keeps_the_sales_already_in(client, app):
    shop_owner(client, app)
    order(client)
    assert client.delete("/api/v1/brand/shopify").get_json()["connected"] is False
    assert len(sales(app)) == 1


def test_only_brand_owners_can_connect(client):
    from conftest import signup
    signup(client, email="shopper@example.com")
    assert client.post("/api/v1/brand/shopify/connect", json={"shop": "x"}).status_code == 404
    assert client.get("/api/v1/brand/shopify").status_code == 404
