"""Phase 12 · Winning brands: public plans, Book a demo, referrals and rewards, the set-up checklist."""

from datetime import timedelta

import pytest
from sqlalchemy import select, text

from conftest import signup
from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.models import Brand, DemoRequest, ReferralReward
from test_billing import DETAILS, _pay, _sql, _subscribe
from test_stores import BODY, SHIRT, add_product

DEMO = {"name": "Priya Raman", "email": "priya@silkhouse.in", "phone": "98430 12345", "company": "Silk House",
        "city": "Madurai", "website": "silkhouse.in", "catalogue": "50-500", "sells": "both", "message": "Mostly sarees and blouses."}


def owner(client, email, brand, ref=None):
    client.post("/api/v1/auth/logout")
    signup(client, email=email, name=f"{brand} Owner")
    r = client.post("/api/v1/brand", json={"name": brand, "city": "Trichy", **({"ref": ref} if ref else {})})
    assert r.status_code == 201, r.get_json()
    return r.get_json()["brand"]


def code_of(client):
    return client.get("/api/v1/brand/referrals").get_json()["code"]


# ------------------------------------------------------------------ public plans

def test_public_plans_need_no_account(client):
    r = client.get("/api/v1/plans").get_json()
    assert [p["code"] for p in r["plans"]] == ["free", "starter", "growth"]
    assert r["plans"][1]["price"] == 199900 and r["trialDays"] == 14 and r["referredTrialDays"] == 30


# ------------------------------------------------------------------ book a demo

def test_book_a_demo_is_saved_and_staff_are_emailed(client, app, monkeypatch):
    monkeypatch.setitem(app.config, "SALES_EMAIL", "sales@fitverse.in")
    app.extensions.setdefault("outbox", []).clear()
    r = client.post("/api/v1/demo-requests", json=DEMO)
    assert r.status_code == 201 and "one working day" in r.get_json()["message"]
    with app.app_context():
        d = SessionLocal.scalar(select(DemoRequest))
        assert (d.company, d.email, d.catalogue, d.sells, d.status) == ("Silk House", "priya@silkhouse.in", "50-500", "both", "new")
        SessionLocal.remove()
    mail = app.extensions["outbox"]
    assert len(mail) == 1 and mail[0]["To"] == "sales@fitverse.in" and "Silk House" in mail[0]["Subject"]
    assert "/admin?tab=demos" in mail[0].get_content()


def test_demo_form_checks_input(client):
    for bad in ({**DEMO, "email": "not-an-email"}, {**DEMO, "company": "x"}, {**DEMO, "phone": "12ab"}, {**DEMO, "name": ""}):
        assert client.post("/api/v1/demo-requests", json=bad).status_code == 422
    r = client.post("/api/v1/demo-requests", json={**DEMO, "email": "other@shop.in", "catalogue": "lots", "sells": "?", "phone": ""})
    assert r.status_code == 201                                 # unknown choices are dropped, not refused


def test_bots_get_the_same_answer_and_nothing_is_kept(client, app):
    r = client.post("/api/v1/demo-requests", json={**DEMO, "nickname": "bot"})
    assert r.status_code == 201
    with app.app_context():
        assert SessionLocal.scalar(select(DemoRequest)) is None
        SessionLocal.remove()


def test_demo_requests_are_rate_limited(client):
    codes = [client.post("/api/v1/demo-requests", json={**DEMO, "email": f"p{i}@shop.in"}).status_code for i in range(7)]
    assert codes[:5] == [201] * 5 and codes[5] == 429
    from fitverse_api.extensions import limiter
    limiter.reset()
    same = [client.post("/api/v1/demo-requests", json=DEMO).status_code for _ in range(4)]
    assert same[:3] == [201] * 3 and same[3] == 429             # one email address: 3 a day


def test_blank_emails_from_different_visitors_do_not_block_each_other(client):
    blank = {**DEMO, "email": ""}
    for ip in ("10.0.0.1", "10.0.0.2", "10.0.0.3", "10.0.0.4"):
        assert client.post("/api/v1/demo-requests", json=blank, environ_base={"REMOTE_ADDR": ip}).status_code == 422
    ok = client.post("/api/v1/demo-requests", json={**blank, "email": "late@shop.in"}, environ_base={"REMOTE_ADDR": "10.0.0.5"})
    assert ok.status_code == 201
    for _ in range(4):                                          # mistakes don't use up a visitor's 3 bookings
        assert client.post("/api/v1/demo-requests", json=blank, environ_base={"REMOTE_ADDR": "10.0.0.6"}).status_code == 422
    assert client.post("/api/v1/demo-requests", json={**blank, "email": "fixed@shop.in"}, environ_base={"REMOTE_ADDR": "10.0.0.6"}).status_code == 201


# ------------------------------------------------------------------ referrals

def test_invite_link_gives_a_30_day_trial(client, app):
    owner(client, "a@shop.in", "Amma Silks")
    code = code_of(client)
    assert len(code) == 8 and code == code_of(client)           # stable
    assert client.get(f"/api/v1/referrals/{code.lower()}").get_json()["brand"] == "Amma Silks"
    assert client.get("/api/v1/referrals/NOPE1234").status_code == 404
    owner(client, "b@shop.in", "Bala Cottons", ref=code)
    b = client.get("/api/v1/brand/billing").get_json()
    days = (__import__("datetime").datetime.fromisoformat(b["trialEndsAt"].rstrip("Z")) - utcnow()).days
    assert 29 <= days <= 30 and b["state"] == "trial"
    owner(client, "c@shop.in", "Chola Weaves", ref="BADCODE9")   # a wrong code: normal trial, no error
    b = client.get("/api/v1/brand/billing").get_json()
    assert (__import__("datetime").datetime.fromisoformat(b["trialEndsAt"].rstrip("Z")) - utcnow()).days in (13, 14)
    client.post("/api/v1/auth/login", json={"email": "a@shop.in", "password": "Saree2026"})
    joined = client.get("/api/v1/brand/referrals").get_json()["joined"]
    assert [j["name"] for j in joined] == ["Bala Cottons"] and joined[0]["paying"] is False


def test_paused_brands_codes_do_not_work(client, app):
    owner(client, "a@shop.in", "Amma Silks")
    code = code_of(client)
    _sql(app, "UPDATE brands SET paused_at = :t", t=utcnow())
    assert client.get(f"/api/v1/referrals/{code}").status_code == 404


def _end_trial_for(app, name):
    _sql(app, "UPDATE brands SET created_at = :t WHERE name = :n", t=utcnow() - timedelta(days=40), n=name)
    _sql(app, "UPDATE subscriptions s JOIN brands b ON b.id = s.brand_id SET s.trial_ends_at = :t WHERE b.name = :n",
         t=utcnow() - timedelta(days=1), n=name)


def test_reward_free_time_when_the_referrer_is_not_paying(client, app):
    owner(client, "a@shop.in", "Amma Silks")
    code = code_of(client)
    _end_trial_for(app, "Amma Silks")
    client.get("/api/v1/brand/billing")
    owner(client, "b@shop.in", "Bala Cottons", ref=code)
    sid = _subscribe(client, "starter")
    _pay(client, sid)                                           # authorized during the trial: not paid yet
    with app.app_context():
        assert SessionLocal.scalar(select(ReferralReward)) is None
        SessionLocal.remove()
    app.extensions.setdefault("outbox", []).clear()
    _pay(client, sid)                                           # first real charge
    _pay(client, sid)                                           # second month: no second reward
    with app.app_context():
        rs = list(SessionLocal.scalars(select(ReferralReward)))
        assert len(rs) == 1 and rs[0].kind == "free_time" and rs[0].settled_at is not None
        SessionLocal.remove()
    thanks = [m for m in app.extensions["outbox"] if "with your link" in m["Subject"]]
    assert len(thanks) == 1 and thanks[0]["To"] == "a@shop.in"
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/login", json={"email": "a@shop.in", "password": "Saree2026"})
    b = client.get("/api/v1/brand/billing").get_json()
    assert (b["state"], b["plan"]) == ("comp", "growth")
    r = client.get("/api/v1/brand/referrals").get_json()
    assert r["joined"][0]["paying"] is True and r["rewards"][0]["kind"] == "free_time"


def test_reward_is_a_refund_when_the_referrer_pays(client, app):
    owner(client, "a@shop.in", "Amma Silks")
    code = code_of(client)
    _end_trial_for(app, "Amma Silks")
    sid_a = _subscribe(client, "starter")
    _pay(client, sid_a)                                         # Amma pays
    owner(client, "b@shop.in", "Bala Cottons", ref=code)
    _end_trial_for(app, "Bala Cottons")
    sid_b = _subscribe(client, "growth")
    _pay(client, sid_b)
    with app.app_context():
        r = SessionLocal.scalar(select(ReferralReward))
        assert r.kind == "refund" and r.settled_at is None and r.referred_name == "Bala Cottons"
        SessionLocal.remove()
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/login", json={"email": "a@shop.in", "password": "Saree2026"})
    assert client.get("/api/v1/brand/billing").get_json()["state"] == "active"   # nothing changes for Razorpay


def test_rewards_are_capped_per_year(client, app, monkeypatch):
    monkeypatch.setitem(app.config, "REFERRAL_REWARDS_PER_YEAR", 2)
    owner(client, "a@shop.in", "Amma Silks")
    code = code_of(client)
    for i in range(3):
        owner(client, f"r{i}@shop.in", f"Referred {i}", ref=code)
        _end_trial_for(app, f"Referred {i}")
        _pay(client, _subscribe(client, "starter"))
    with app.app_context():
        assert SessionLocal.scalar(text("SELECT COUNT(*) FROM referral_rewards")) == 2
        SessionLocal.remove()


def test_cannot_refer_yourself_by_code_on_your_own_brand(client, app):
    owner(client, "a@shop.in", "Amma Silks")
    code = code_of(client)
    with app.app_context():
        from fitverse_api.growth import apply_referral
        b = SessionLocal.scalar(select(Brand))
        apply_referral(b, code)
        assert b.referred_by_id is None
        SessionLocal.remove()


# ------------------------------------------------------------------ set-up checklist

def test_checklist_follows_real_progress(client, app):
    owner(client, "a@shop.in", "Amma Silks")
    s = client.get("/api/v1/brand/setup").get_json()
    assert (s["done"], s["total"]) == (0, 6) and not s["dismissed"]
    add_product(client)
    client.put("/api/v1/brand/billing/details", json=DETAILS)
    done = {x["key"] for x in client.get("/api/v1/brand/setup").get_json()["steps"] if x["done"]}
    assert done == {"product", "sizes", "billing"}
    client.post("/api/v1/brand/keys", json={"kind": "sk", "mode": "test"})
    me = client.get("/api/v1/brand").get_json()["brand"]
    client.put("/api/v1/measurements", json={"values": BODY})
    client.post(f"/api/v1/p/{me['slug']}/{SHIRT['sku']}/fit", json={})
    sid = _subscribe(client, "starter")
    _pay(client, sid)
    s = client.get("/api/v1/brand/setup").get_json()
    assert s["done"] == 6
    assert client.post("/api/v1/brand/setup/dismiss").get_json()["dismissed"] is True
    assert client.post("/api/v1/brand/setup/dismiss", json={"show": True}).get_json()["dismissed"] is False


def test_checklist_needs_a_brand(client):
    signup(client)
    assert client.get("/api/v1/brand/setup").status_code == 404
    assert client.get("/api/v1/brand/referrals").status_code == 404


# ------------------------------------------------------------------ admin side

def test_admin_follows_up_demos_and_settles_refunds(client, app):
    from test_admin import _admin
    client.post("/api/v1/demo-requests", json=DEMO)
    owner(client, "a@shop.in", "Amma Silks")
    code = code_of(client)
    _end_trial_for(app, "Amma Silks")
    _pay(client, _subscribe(client, "starter"))
    owner(client, "b@shop.in", "Bala Cottons", ref=code)
    _end_trial_for(app, "Bala Cottons")
    _pay(client, _subscribe(client, "starter"))

    a = _admin(app)
    o = a.get("/api/v1/admin/overview").get_json()["growth"]
    assert o == {"newDemos": 1, "demos30": 1, "referred": 1, "refundsOwed": 1}
    d = a.get("/api/v1/admin/demos").get_json()["demos"][0]
    assert d["company"] == "Silk House" and d["status"] == "new"
    assert a.post(f"/api/v1/admin/demos/{d['id']}", json={"status": "maybe"}).status_code == 422
    d = a.post(f"/api/v1/admin/demos/{d['id']}", json={"status": "contacted", "note": "Call on Monday"}).get_json()["demo"]
    assert d["status"] == "contacted" and d["handledBy"] == "staff@fitverse.in"

    rw = a.get("/api/v1/admin/rewards").get_json()["rewards"]
    assert len(rw) == 1 and rw[0]["referrer"] == "Amma Silks" and not rw[0]["settled"]
    rw = a.post(f"/api/v1/admin/rewards/{rw[0]['id']}/settle").get_json()["rewards"]
    assert rw[0]["settled"] and rw[0]["settledBy"] == "staff@fitverse.in"
    assert a.get("/api/v1/admin/overview").get_json()["growth"]["refundsOwed"] == 0
    bid = rw[0]["referrerId"]
    ref = a.get(f"/api/v1/admin/brands/{bid}").get_json()["brand"]["referral"]
    assert ref["brought"] == 1 and ref["code"] == code
    acts = [x["action"] for x in a.get("/api/v1/admin/audit").get_json()["actions"]]
    assert {"view_demos", "update_demo", "refund_referral"} <= set(acts)


@pytest.mark.parametrize("path", ["/api/v1/admin/demos", "/api/v1/admin/rewards"])
def test_growth_admin_is_staff_only(client, path):
    signup(client)
    assert client.get(path).status_code == 404


def test_old_demo_requests_are_deleted_as_the_privacy_policy_says(client, app):
    from test_admin import _admin
    for i in range(4):
        assert client.post("/api/v1/demo-requests", json={**DEMO, "email": f"d{i}@shop.in"}).status_code == 201
    now = utcnow()
    _sql(app, "UPDATE demo_requests SET status='lost', closed_at=:t WHERE email='d0@shop.in'", t=now - timedelta(days=366))  # closed a year ago: goes
    _sql(app, "UPDATE demo_requests SET status='won', closed_at=:t WHERE email='d1@shop.in'", t=now - timedelta(days=300))   # closed recently: stays
    _sql(app, "UPDATE demo_requests SET created_at=:t WHERE email='d2@shop.in'", t=now - timedelta(days=549))                # never closed, 18 months: goes
    emails = {d["email"] for d in _admin(app).get("/api/v1/admin/demos").get_json()["demos"]}
    assert emails == {"d1@shop.in", "d3@shop.in"}
