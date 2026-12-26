"""Phase 11 · Admin console: only staff, least access, everything in the audit log."""

import re
from datetime import timedelta

from sqlalchemy import select, text

import manage
from conftest import signup
from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.models import AdminAction, User
from test_billing import DETAILS, _end_trial, _pay, _subscribe
from test_stores import BODY, SHIRT, add_product, brand_owner
from test_tailors import TRICHY, shop

STAFF = "staff@fitverse.in"
NEAR = f"/api/v1/tailors?lat={TRICHY[0]}&lng={TRICHY[1]}"


def _admin(app):
    c = app.test_client()
    signup(c, email=STAFF, name="Staff Person")
    assert manage.main(["admin", "grant", STAFF], app) == 0
    return c


def _admin_routes(app):
    for r in app.url_map.iter_rules():
        if r.rule.startswith("/api/v1/admin"):
            for m in sorted(r.methods - {"HEAD", "OPTIONS"}):
                yield m, re.sub(r"<int:\w+>", "1", r.rule).replace("<code>", "free").replace("<kind>", "tailor")


def test_console_is_invisible_to_everyone_else(app):
    anon, person = app.test_client(), app.test_client()
    signup(person, email="asha@example.com", name="Asha Raman")
    routes = list(_admin_routes(app))
    assert len(routes) >= 14
    for method, url in routes:
        for c in (anon, person):
            r = c.open(url, method=method, json={} if method != "GET" else None)
            assert r.status_code == 404, f"{method} {url} -> {r.status_code}"
    assert person.get("/api/v1/auth/session").get_json()["user"]["isAdmin"] is False


def test_manage_grant_revoke_list(app, capsys):
    c = _admin(app)
    assert c.get("/api/v1/auth/session").get_json()["user"]["isAdmin"] is True
    assert manage.main(["admin", "list"], app) == 0 and STAFF in capsys.readouterr().out
    assert manage.main(["admin", "grant", "nobody@example.com"], app) == 1
    assert manage.main(["admin", "revoke", STAFF], app) == 0
    assert c.get("/api/v1/admin/overview").status_code in (401, 404)      # signed out everywhere at once
    with app.app_context():
        acts = [a.action for a in SessionLocal.scalars(select(AdminAction).order_by(AdminAction.id))]
        assert acts == ["grant_admin", "revoke_admin"]
        SessionLocal.remove()


def test_overview_numbers(client, app):
    brand_owner(client)
    add_product(client)
    _end_trial(app)
    sid = _subscribe(client, "starter")
    _pay(client, sid)
    a = _admin(app)
    o = a.get("/api/v1/admin/overview").get_json()
    assert o["users"]["total"] == 2 and o["users"]["new7"] == 2
    assert o["brands"] == {**o["brands"], "total": 1, "paying": 1, "trials": 0, "pastDue": 0, "paused": 0}
    assert o["money"]["mrr"] == 199900 and o["money"]["thisMonth"] == 199900
    assert o["photoJobs"]["capacity"] >= 1 and o["photoJobs"]["running"] == 0
    _pay(client, sid, "fail")
    o = a.get("/api/v1/admin/overview").get_json()
    assert o["brands"]["pastDue"] == 1 and o["money"]["failedPayments30"] == 1


def test_brand_trial_credit_and_pause(client, app):
    owner = brand_owner(client)
    add_product(client)
    _end_trial(app)
    a = _admin(app)
    rows = a.get("/api/v1/admin/brands?q=trichy").get_json()["brands"]
    assert len(rows) == 1 and rows[0]["state"] == "free" and rows[0]["owner"] == "owner@example.com"
    bid = rows[0]["id"]
    assert a.get("/api/v1/admin/brands?q=nomatch").get_json()["brands"] == []

    assert a.post(f"/api/v1/admin/brands/{bid}/trial", json={"days": 7}).status_code == 422          # a note is required
    b = a.post(f"/api/v1/admin/brands/{bid}/trial", json={"days": 7, "note": "asked at the expo"}).get_json()["brand"]
    assert b["state"] == "trial" and client.get("/api/v1/brand/billing").get_json()["state"] == "trial"

    b = a.post(f"/api/v1/admin/brands/{bid}/credit", json={"days": 30, "plan": "starter", "note": "outage refund"}).get_json()["brand"]
    assert (b["state"], b["plan"]) == ("comp", "starter")
    assert a.post(f"/api/v1/admin/brands/{bid}/credit", json={"days": 30, "plan": "free", "note": "x y z"}).status_code == 422

    assert a.post(f"/api/v1/admin/brands/{bid}/pause", json={"paused": True}).status_code == 422      # reason required
    b = a.post(f"/api/v1/admin/brands/{bid}/pause", json={"paused": True, "reason": "Fake products reported"}).get_json()["brand"]
    assert b["paused"] is True and b["state"] == "paused"
    # paused: shoppers can't open its pages, the widget won't start, and the brand sees why
    shopper = app.test_client()
    assert shopper.get(f"/api/v1/p/{owner['slug']}/{SHIRT['sku']}").status_code == 404
    assert client.get("/api/v1/brand/billing").get_json()["pauseReason"] == "Fake products reported"
    assert client.post("/api/v1/brand/billing/subscribe", json={"plan": "starter"}).status_code == 403
    a.post(f"/api/v1/admin/brands/{bid}/pause", json={"paused": False})
    assert shopper.get(f"/api/v1/p/{owner['slug']}/{SHIRT['sku']}").status_code == 200

    log = a.get("/api/v1/admin/audit").get_json()["actions"]                 # newest first
    acts = [x["action"] for x in log]
    assert acts[:4] == ["unpause_brand", "pause_brand", "give_credit", "extend_trial"]
    assert next(x for x in log if x["action"] == "give_credit")["detail"].endswith("outage refund")
    assert all(x["admin"] == STAFF for x in log if x["action"] != "grant_admin")


def test_brand_detail_shows_billing_not_shopper_data(client, app):
    brand_owner(client)
    _end_trial(app)
    sid = _subscribe(client, "starter")
    _pay(client, sid)
    a = _admin(app)
    bid = a.get("/api/v1/admin/brands").get_json()["brands"][0]["id"]
    d = a.get(f"/api/v1/admin/brands/{bid}").get_json()["brand"]
    assert d["billing"]["legalName"] == DETAILS["legalName"] and d["billing"]["state"] == "Tamil Nadu"
    assert len(d["invoices"]) == 1 and d["events"]
    number = d["invoices"][0]["number"]
    assert a.get(f"/api/v1/brand/invoices/{number}").status_code == 200    # staff can open any invoice
    assert len(a.get("/api/v1/admin/invoices").get_json()["invoices"]) == 1


def test_plan_prices_whole_rupees_and_free_stays_free(client, app):
    brand_owner(client)
    a = _admin(app)
    plans = a.get("/api/v1/admin/plans").get_json()["plans"]
    assert [p["priceInr"] for p in plans] == [0, 1999, 4999]
    r = a.put("/api/v1/admin/plans/starter", json={"name": "Starter", "priceInr": 2499, "checks": 2500})
    assert r.status_code == 200 and r.get_json()["plans"][1]["priceInr"] == 2499
    assert a.put("/api/v1/admin/plans/starter", json={"name": "Starter", "priceInr": 2499.5, "checks": 2500}).status_code == 422
    assert a.put("/api/v1/admin/plans/free", json={"name": "Free", "priceInr": 99, "checks": 100}).status_code == 422
    assert a.put("/api/v1/admin/plans/free", json={"name": "Free", "priceInr": 0, "checks": 100, "active": False}).status_code == 422
    assert client.get("/api/v1/brand/billing").get_json()["plans"][1]["price"] == 249900
    detail = next(x for x in a.get("/api/v1/admin/audit").get_json()["actions"] if x["action"] == "edit_plan")["detail"]
    assert "₹1999" in detail and "₹2499" in detail


def test_moderation_hides_and_restores(client, app):
    t = shop(client, "tailor@example.com", "Lakshmi Tailors", TRICHY)
    a = _admin(app)
    m = a.get("/api/v1/admin/moderation").get_json()
    tid = next(x["id"] for x in m["tailors"] if x["slug"] == t["slug"])
    assert len(client.get(NEAR).get_json()["tailors"]) == 1
    a.post(f"/api/v1/admin/moderation/tailor/{tid}", json={"hidden": True, "note": "fake reviews"})
    assert client.get(NEAR).get_json()["tailors"] == []
    assert client.get(f"/api/v1/tailors/{t['slug']}").status_code == 404
    a.post(f"/api/v1/admin/moderation/tailor/{tid}", json={"hidden": False})
    assert client.get(f"/api/v1/tailors/{t['slug']}").status_code == 200
    assert a.post("/api/v1/admin/moderation/bogus/1", json={"hidden": True}).status_code == 404
    acts = [x["action"] for x in a.get("/api/v1/admin/audit").get_json()["actions"]]
    assert "hide_tailor" in acts and "restore_tailor" in acts


def test_reported_designs_show_up_for_review(client, app):
    from test_designs import create
    signup(client, email="asha@example.com", name="Asha Raman")
    d = create(client, name="Paisley kurta")
    client.post(f"/api/v1/designs/{d['id']}/publish")
    r = app.test_client()
    signup(r, email="ravi@example.com", name="Ravi Kumar")
    assert r.post(f"/api/v1/trends/{d['id']}/report", json={"reason": "copied"}).status_code in (200, 201, 204)
    a = _admin(app)
    m = a.get("/api/v1/admin/moderation").get_json()
    assert m["designs"][0]["id"] == d["id"] and m["designs"][0]["reports"] == 1 and m["designs"][0]["reasons"] == ["copied"]
    a.post(f"/api/v1/admin/moderation/design/{d['id']}", json={"hidden": True})
    assert a.get("/api/v1/admin/moderation").get_json()["designs"][0]["hidden"] is True


def test_support_lookup_shows_facts_never_data(client, app):
    signup(client, email="meena@example.com", name="Meena Kumari")
    client.put("/api/v1/measurements", json={"values": BODY})
    a = _admin(app)
    assert a.get("/api/v1/admin/support?email=").status_code == 422
    assert a.get("/api/v1/admin/support?email=ghost@example.com").get_json()["account"] is None
    acc = a.get("/api/v1/admin/support?email=Meena@Example.com").get_json()["account"]
    assert acc["email"] == "meena@example.com" and acc["has"]["measurements"] is True
    flat = str(acc)
    for v in BODY.values():                                                 # no measurement value anywhere
        assert f": {v}," not in flat and f": {v}}}" not in flat
    assert "password" not in flat.lower()

    app.extensions.setdefault("outbox", []).clear()
    assert a.post(f"/api/v1/admin/support/{acc['id']}/reset-email").status_code == 200
    assert app.extensions["outbox"][-1]["To"] == "meena@example.com"
    assert client.get("/api/v1/auth/session").get_json()["user"] is not None
    a.post(f"/api/v1/admin/support/{acc['id']}/sign-out")
    assert client.get("/api/v1/auth/session").get_json()["user"] is None      # every session ended
    acts = [x["action"] for x in a.get("/api/v1/admin/audit").get_json()["actions"]]
    assert acts.count("support_lookup") == 2 and "send_reset_email" in acts and "sign_out_everywhere" in acts
