"""Phase 24 · Shop feed status: a brand can see whether its shop's server is really sending orders
(when, which plugin version, from which site, what went wrong), and the plugin's "Check connection"."""

from datetime import timedelta

from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.models import ShopFeed
from test_results import auth, owner_with_key
from test_stores import SHIRT

WOO = "FitVerse-WooCommerce/1.2.0"


def h(key, ua=WOO, site="https://www.kanchisilks.in/"):
    return {**auth(key), "User-Agent": ua, "X-FitVerse-Site": site}


def order(ref="K-1", **extra):
    return {"orderId": ref, "source": "woocommerce", "returnsIncluded": True,
            "lines": [{"sku": SHIRT["sku"], "size": "M", "qty": 1, "price": 1499, "returned": 0}], **extra}


def feeds(client):
    return client.get("/api/v1/brand/shop-feeds").get_json()["feeds"]


def test_nothing_until_the_shop_sends_something(client):
    owner_with_key(client)
    assert feeds(client) == []


def test_check_connection_names_the_brand_and_changes_nothing(client):
    _, key = owner_with_key(client)
    r = client.post("/api/v1/sales/ping", headers=h(key))
    assert r.status_code == 200
    assert r.get_json() == {"ok": True, "brand": "Trichy Threads", "mode": "test", "latest": "1.2.0", "update": False}
    old = client.post("/api/v1/sales/ping", headers=h(key, ua="FitVerse-WooCommerce/1.1.0")).get_json()
    assert old["update"] is True
    [f] = feeds(client)
    assert f["status"] == "checked" and f["source"] == "woocommerce" and f["site"] == "www.kanchisilks.in"
    assert f["lastCheckAt"] and f["lastOrderAt"] is None and f["ordersLast7"] == 0
    assert "test_key" in f["warnings"]


def test_check_connection_needs_a_real_secret_key(client):
    _, key = owner_with_key(client)
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/sales/ping").status_code == 401
    assert client.post("/api/v1/sales/ping", headers=h("sk_test_nope")).status_code == 401


def test_orders_arriving_show_the_last_order_and_the_weeks_counts(client):
    _, key = owner_with_key(client)
    client.post("/api/v1/sales", json=order("K-1"), headers=h(key))
    client.post("/api/v1/sales", json=order("K-2", lines=[{"sku": SHIRT["sku"], "size": "M", "qty": 2, "price": 1499,
                                                           "returned": 1, "returnReason": "tight"}]), headers=h(key))
    client.post("/api/v1/sales", json={"orderId": "K-1", "state": "void"}, headers=h(key))      # a removal isn't "the last order"
    [f] = feeds(client)
    assert f["status"] == "arriving" and f["lastOrderRef"] == "K-2" and f["version"] == "1.2.0"
    assert f["ordersLast7"] == 1 and f["returnsLast7"] == 1 and f["messages"] == 3 and f["errors"] == 0
    assert f["warnings"] == ["test_key"]


def test_a_refused_order_shows_why_until_the_next_one_goes_through(client):
    _, key = owner_with_key(client)
    bad = order("K-9", lines=[{"sku": SHIRT["sku"], "size": "M<b>", "qty": 1, "price": 1499}])
    assert client.post("/api/v1/sales", json=bad, headers=h(key)).status_code == 422
    [f] = feeds(client)
    assert f["status"] == "failing" and f["errors"] == 1 and "failing" in f["warnings"]
    assert "Please check the highlighted fields." in f["lastError"] and "lines" in f["lastError"]
    client.post("/api/v1/sales", json=order("K-10"), headers=h(key))
    [f] = feeds(client)
    assert f["status"] == "arriving" and f["lastError"] is None and f["errors"] == 1


def test_an_old_plugin_and_a_quiet_feed_are_flagged(client, app):
    _, key = owner_with_key(client)
    client.post("/api/v1/sales", json=order(), headers=h(key, ua="FitVerse-WooCommerce/1.1.0"))
    [f] = feeds(client)
    assert "old_plugin" in f["warnings"] and f["latest"] == "1.2.0"
    with app.app_context():
        row = SessionLocal.query(ShopFeed).one()
        row.last_seen_at = utcnow() - timedelta(days=4)
        SessionLocal.commit()
        SessionLocal.remove()
    [f] = feeds(client)
    assert f["status"] == "quiet" and "quiet" in f["warnings"]


def test_other_shops_and_signed_in_owners_dont_count_as_a_feed(client):
    _, key_a = owner_with_key(client, "a@shop.in", "Amma Silks")
    client.post("/api/v1/sales", json=order(), headers=h(key_a))
    client.post("/api/v1/sales", json=order("OWN-1"))                 # the owner, signed in, adds an order by hand
    assert [f["messages"] for f in feeds(client)] == [1]
    client.post("/api/v1/auth/logout")
    _, key_b = owner_with_key(client, "b@shop.in", "Bala Cottons")
    assert feeds(client) == []                                        # Bala sees none of Amma's feed
    client.post("/api/v1/sales", json=order(), headers=h(key_b, ua="curl/8.0", site="not a site!"))
    [f] = feeds(client)
    assert f["source"] == "api" and f["version"] is None and f["site"] is None


def test_the_feed_never_breaks_an_order_and_keeps_no_customer_details(client, app):
    _, key = owner_with_key(client)
    r = client.post("/api/v1/sales", json={**order(), "email": "buyer@x.in", "phone": "9876543210"}, headers=h(key))
    assert r.status_code == 201
    with app.app_context():
        row = SessionLocal.query(ShopFeed).one()
        kept = " ".join(str(getattr(row, c.name)) for c in ShopFeed.__table__.columns)
        assert "buyer@x.in" not in kept and "9876543210" not in kept
        SessionLocal.remove()
