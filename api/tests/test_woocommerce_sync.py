"""Phase 22 · WooCommerce orders: the plugin sends an order's whole current state (its returns so far,
with their reasons) every time it changes, so retries, repeats and late messages can't double up or
go missing, deleted refunds are undone, and cancelled, failed or deleted orders are removed."""

from sqlalchemy import func, select

from fitverse_api.db import SessionLocal
from fitverse_api.models import Sale, StoreEvent
from test_results import auth, owner_with_key
from test_stores import SHIRT


def state(ref="W-1", returned=0, reason=None, qty=1, **extra):
    line = {"sku": SHIRT["sku"], "size": "M", "qty": qty, "price": 1499, "returned": returned}
    if reason is not None:
        line["returnReason"] = reason
    return {"orderId": ref, "source": "woocommerce", "returnsIncluded": True, "lines": [line],
            "checked": {SHIRT["sku"]: "M"}, **extra}


def rows(app, ref="W-1"):
    with app.app_context():
        out = [(s.qty, s.returned_qty, s.return_fit, s.source) for s in
               SessionLocal.scalars(select(Sale).where(Sale.order_ref == ref).order_by(Sale.line))]
        SessionLocal.remove()
        return out


def return_events(app):
    with app.app_context():
        n = SessionLocal.scalar(select(func.count()).select_from(StoreEvent).where(StoreEvent.kind == "return"))
        SessionLocal.remove()
        return n


def test_sending_the_same_state_again_never_doubles_a_return(client, app):
    _, key = owner_with_key(client)
    assert client.post("/api/v1/sales", json=state(), headers=auth(key)).status_code == 201
    for _ in range(3):                                            # refund made: sent, retried, sent again on "completed"
        r = client.post("/api/v1/sales", json=state(returned=1, reason="Too tight at the chest"), headers=auth(key))
        assert r.status_code == 200 and r.get_json()["returned"] == 1
    assert rows(app) == [(1, 1, "small", "woocommerce")]
    assert return_events(app) == 1                                 # Insights hears about the return once


def test_a_second_refund_adds_and_a_deleted_refund_is_undone(client, app):
    _, key = owner_with_key(client)
    client.post("/api/v1/sales", json=state(qty=2, returned=1, reason="too big"), headers=auth(key))
    assert rows(app) == [(2, 1, "large", "woocommerce")]
    client.post("/api/v1/sales", json=state(qty=2, returned=2, reason="too big"), headers=auth(key))
    assert rows(app) == [(2, 2, "large", "woocommerce")] and return_events(app) == 2
    client.post("/api/v1/sales", json=state(qty=2, returned=0), headers=auth(key))    # the shop deleted both refunds
    assert rows(app) == [(2, 0, None, "woocommerce")]


def test_returns_count_no_more_than_were_bought_and_the_shops_own_fit_wins(client, app):
    _, key = owner_with_key(client)
    s = state(returned=5, reason="colour faded")
    s["lines"][0]["returnFit"] = "short"
    client.post("/api/v1/sales", json=s, headers=auth(key))
    assert rows(app) == [(1, 1, "short", "woocommerce")]
    client.post("/api/v1/sales", json=state(returned=1, reason="colour faded"), headers=auth(key))
    assert rows(app) == [(1, 1, "other", "woocommerce")]          # a reason that isn't about fit
    client.post("/api/v1/sales", json=state(returned=1), headers=auth(key))
    assert rows(app) == [(1, 1, None, "woocommerce")]             # refunded with no reason given


def test_reasons_in_indian_languages_are_read_for_fit(client, app):
    _, key = owner_with_key(client)
    cases = [("बहुत टाइट है", "small"), ("ரொம்ப பெரிசு", "large"), ("చాలా బిగుతుగా ఉంది", "small"), ("ದೊಡ್ಡದು", "large"),
             ("വളരെ ഇറുക്കം", "small"), ("fit nahi hua, chhota hai", "small"), ("too short in length", "short"), ("wrong colour", "other")]
    for i, (reason, fit) in enumerate(cases):
        client.post("/api/v1/sales", json=state(ref=f"L-{i}", returned=1, reason=reason), headers=auth(key))
        assert rows(app, f"L-{i}")[0][2] == fit, reason


def test_two_lines_of_the_same_size_share_the_returns(client, app):
    _, key = owner_with_key(client)
    two = {"orderId": "W-2", "returnsIncluded": True, "source": "woocommerce", "lines": [
        {"sku": SHIRT["sku"], "size": "M", "price": 1499, "returned": 1, "returnReason": "tight"},
        {"sku": SHIRT["sku"], "size": "M", "price": 1499, "returned": 0}]}
    for _ in range(2):
        client.post("/api/v1/sales", json=two, headers=auth(key))
    assert [r[1] for r in rows(app, "W-2")] == [1, 0] and return_events(app) == 1


def test_a_void_order_is_removed_and_a_void_unknown_order_is_fine(client, app):
    _, key = owner_with_key(client)
    client.post("/api/v1/sales", json=state(returned=1, reason="tight"), headers=auth(key))
    r = client.post("/api/v1/sales", json={"orderId": "W-1", "state": "void"}, headers=auth(key))
    assert r.status_code == 200 and r.get_json()["removed"] == 1 and rows(app) == []
    r = client.post("/api/v1/sales", json={"orderId": "NEVER-SENT", "state": "void"}, headers=auth(key))
    assert r.status_code == 200 and r.get_json()["removed"] == 0


def test_a_paid_order_still_needs_lines_and_a_known_state(client):
    _, key = owner_with_key(client)
    assert client.post("/api/v1/sales", json={"orderId": "W-9", "returnsIncluded": True, "lines": []}, headers=auth(key)).status_code == 422
    assert client.post("/api/v1/sales", json={**state(), "state": "maybe"}, headers=auth(key)).status_code == 422
    assert client.post("/api/v1/sales", json=state(returned=-1), headers=auth(key)).status_code == 422
    client.post("/api/v1/auth/logout")
    assert client.post("/api/v1/sales", json={"orderId": "W-9", "state": "void"}).status_code == 401


def test_without_returns_included_the_old_behaviour_stays(client, app):
    """Older plugin versions send the order, then each return on its own: that still works."""
    _, key = owner_with_key(client)
    old = {"orderId": "O-1", "source": "woocommerce", "lines": [{"sku": SHIRT["sku"], "size": "M", "price": 1499}]}
    client.post("/api/v1/sales", json=old, headers=auth(key))
    client.post("/api/v1/returns", json={"sku": SHIRT["sku"], "size": "M", "orderId": "O-1", "reason": "tight"}, headers=auth(key))
    client.post("/api/v1/sales", json=old, headers=auth(key))
    assert rows(app, "O-1") == [(1, 1, "small", "woocommerce")]


def test_shops_on_one_shared_host_each_get_their_own_allowance(client):
    """Shared hosting: many shops leave from one address. One shop's busy minute mustn't refuse another's orders."""
    _, key_a = owner_with_key(client, "a@shop.in", "Amma Silks")
    client.post("/api/v1/auth/logout")
    _, key_b = owner_with_key(client, "b@shop.in", "Bala Cottons")
    client.post("/api/v1/auth/logout")
    codes = [client.delete(f"/api/v1/sales/X{i}", headers=auth(key_a)).status_code for i in range(121)]
    assert codes[:120] == [200] * 120 and codes[120] == 429
    assert client.delete("/api/v1/sales/X1", headers=auth(key_b)).status_code == 200
