"""Phase 11 · Plans, Razorpay subscriptions (through the development simulator), GST invoices, limits."""

import json
import threading
from datetime import datetime, timedelta

import pytest
from sqlalchemy import select, text

from conftest import signup
from fitverse_api import billing, gst
from fitverse_api import razorpay as rzp
from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.models import Invoice, InvoiceCounter, Subscription
from test_stores import BODY, SHIRT, add_product, brand_owner

TN_GSTIN = "33AAPFU0939F1Z" + gst.gstin_checksum("33AAPFU0939F1Z")     # a well-formed Tamil Nadu GSTIN
MH_GSTIN = "27AAPFU0939F1ZV"                                           # real, published GSTIN (Maharashtra)
DETAILS = {"legalName": "Trichy Threads Pvt Ltd", "stateCode": "33", "address": "4 NSB Road, Tiruchirappalli 620002"}


@pytest.fixture()
def gst_on(app, monkeypatch):
    """The seller is GST-registered in Tamil Nadu (without a GSTIN, no GST is charged)."""
    monkeypatch.setitem(app.config, "SELLER_GSTIN", TN_GSTIN)
    monkeypatch.setitem(app.config, "SELLER_STATE_CODE", "33")


def _sql(app, q, **kw):
    with app.extensions["engine"].begin() as c:
        return c.execute(text(q), kw)


def _end_trial(app):
    """The 14 days are over (the subscription row may not exist yet: it is made from brands.created_at)."""
    _sql(app, "UPDATE brands SET created_at = :t", t=utcnow() - timedelta(days=app.config["TRIAL_DAYS"] + 1))
    _sql(app, "UPDATE subscriptions SET trial_ends_at = :t", t=utcnow() - timedelta(days=1))


def _subscribe(client, plan="starter", details=DETAILS):
    assert client.put("/api/v1/brand/billing/details", json=details).status_code == 200
    r = client.post("/api/v1/brand/billing/subscribe", json={"plan": plan})
    assert r.status_code == 200, r.get_json()
    url = r.get_json()["url"]
    assert "/dev/razorpay/" in url
    return url.rsplit("/", 1)[1]


def _pay(client, sid, outcome="paid"):
    r = client.post(f"/api/v1/dev/razorpay/{sid}/{outcome}")
    assert r.status_code == 200, r.get_json()
    return r.get_json()


# ------------------------------------------------------------------ GST maths

@pytest.mark.parametrize("price,same,cgst,igst,total", [
    (199900, True, 17991, 0, 235882),          # Starter, Tamil Nadu buyer: 9% + 9%
    (199900, False, 0, 35982, 235882),         # Starter, another state: 18% IGST, same total
    (499900, True, 44991, 0, 589882),
    (499900, False, 0, 89982, 589882),
    (100, True, 9, 0, 118),
    (150, True, 14, 0, 178),                   # 13.5 paise rounds half up to 14 for each half
])
def test_gst_split(price, same, cgst, igst, total):
    t = gst.split(price, 18, "33", "33" if same else "27")
    assert (t["cgst"], t["sgst"], t["igst"], t["total"]) == (cgst, cgst, igst, total)


def test_whole_rupee_prices_cost_the_same_in_every_state():
    for rupees_ in range(1, 20001, 7):
        p = rupees_ * 100
        assert gst.split(p, 18, "33", "33")["total"] == gst.split(p, 18, "33", "07")["total"] == gst.with_gst(p, 18)


def test_no_gstin_means_no_gst():
    assert gst.split(199900, 0, "33", "33") == {"cgst": 0, "sgst": 0, "igst": 0, "total": 199900}
    assert gst.with_gst(199900, 0) == 199900


def test_gstin_checks():
    assert gst.check_gstin(MH_GSTIN) is None
    assert gst.check_gstin(TN_GSTIN) is None
    assert gst.check_gstin("27AAPFU0939F1ZW")              # wrong check character
    assert gst.check_gstin("27AAPFU0939F1YV")              # 14th must be Z
    assert gst.check_gstin("99AAPFU0939F1ZV")              # no such state
    assert gst.check_gstin("27AAPF0939F1ZV")               # too short


def test_money_in_words_and_figures():
    assert gst.rupees(235882) == "₹2,358.82"
    assert gst.rupees(12345678900) == "₹12,34,56,789.00"
    assert billing.rupees_in_words(235882) == "Rupees two thousand three hundred fifty-eight and eighty-two paise only"
    assert billing.rupees_in_words(1234567800) == "Rupees one crore twenty-three lakh forty-five thousand six hundred seventy-eight only"
    assert billing.rupees_in_words(0) == "Rupees zero only"


def test_financial_year_turns_at_midnight_indian_time():
    assert gst.financial_year(datetime(2027, 3, 31, 18, 29)) == "26-27"     # 23:59 IST, 31 March
    assert gst.financial_year(datetime(2027, 3, 31, 18, 30)) == "27-28"     # 00:00 IST, 1 April
    assert gst.financial_year(datetime(2026, 12, 18)) == "26-27"


def test_invoice_numbers_have_no_gaps_or_repeats_under_load(app):
    """Twelve payments at once: twelve different numbers, 1 to 12. A rolled-back one gives its number back."""
    at, got, errors = datetime(2026, 12, 18, 6), [], []

    def take(rollback=False):
        with app.app_context():
            try:
                n = gst.next_invoice_number(at)
                if rollback:
                    SessionLocal.rollback()
                else:
                    SessionLocal.commit()
                    got.append(n)
            except Exception as e:      # noqa: BLE001
                errors.append(e)
            finally:
                SessionLocal.remove()

    threads = [threading.Thread(target=take, kwargs={"rollback": i == 5}) for i in range(13)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert not errors
    assert sorted(got) == [f"FV/26-27/{i:05d}" for i in range(1, 13)]
    with app.app_context():
        assert SessionLocal.get(InvoiceCounter, "26-27").last == 12
        SessionLocal.remove()


# ------------------------------------------------------------------ plans, trial, details

def test_new_brand_gets_a_growth_trial(client):
    brand_owner(client)
    b = client.get("/api/v1/brand/billing").get_json()
    assert (b["plan"], b["state"], b["subscription"]) == ("growth", "trial", "none")
    assert b["usage"] == {**b["usage"], "used": 0, "limit": 10000, "over": False}
    assert [p["code"] for p in b["plans"]] == ["free", "starter", "growth"]
    assert b["payments"] is True and b["gstRate"] == 0                      # simulator on, seller not registered


def test_billing_details_are_checked(client):
    brand_owner(client)
    bad = client.put("/api/v1/brand/billing/details", json={**DETAILS, "gstin": "27AAPFU0939F1ZW"})
    assert bad.status_code == 422 and "gstin" in bad.get_json()["error"]["fields"]
    other_state = client.put("/api/v1/brand/billing/details", json={**DETAILS, "gstin": MH_GSTIN})
    assert other_state.status_code == 422 and "Maharashtra" in other_state.get_json()["error"]["fields"]["gstin"]
    assert client.put("/api/v1/brand/billing/details", json={**DETAILS, "stateCode": "99"}).status_code == 422
    ok = client.put("/api/v1/brand/billing/details", json={**DETAILS, "stateCode": "27", "gstin": "27aapfu 0939f1zv"})
    assert ok.status_code == 200 and ok.get_json()["details"]["gstin"] == MH_GSTIN


def test_subscribe_needs_details_and_a_paid_plan(client):
    brand_owner(client)
    assert client.post("/api/v1/brand/billing/subscribe", json={"plan": "growth"}).get_json()["error"]["code"] == "details_needed"
    client.put("/api/v1/brand/billing/details", json=DETAILS)
    assert client.post("/api/v1/brand/billing/subscribe", json={"plan": "free"}).status_code == 422
    assert client.post("/api/v1/brand/billing/subscribe", json={"plan": "platinum"}).status_code == 422


def test_payments_off_in_production_without_keys(client, app, monkeypatch):
    brand_owner(client)
    client.put("/api/v1/brand/billing/details", json=DETAILS)
    monkeypatch.setitem(app.config, "PRODUCTION", True)
    r = client.post("/api/v1/brand/billing/subscribe", json={"plan": "starter"})
    assert r.status_code == 503 and r.get_json()["error"]["code"] == "payments_off"


# ------------------------------------------------------------------ the whole paid journey

def test_trial_subscribe_charge_invoice_journey(client, app, gst_on):
    brand_owner(client)
    sid = _subscribe(client, "starter")
    assert rzp.Simulator._subs[sid]["start_at"]                              # first charge when the trial ends
    b = _pay(client, sid)                                                    # card set up during the trial
    assert (b["subscription"], b["plan"], b["state"]) == ("authorized", "growth", "trial")
    assert not b["invoices"]                                                 # nothing charged yet

    outbox = app.extensions.setdefault("outbox", [])
    outbox.clear()
    b = _pay(client, sid)                                                    # the trial ends: first charge
    assert (b["subscription"], b["plan"], b["state"]) == ("active", "starter", "active")
    assert b["usage"]["limit"] == 2000 and b["features"] == ["widget", "fitid"]
    assert len(b["invoices"]) == 1 and b["invoices"][0]["total"] == 235882
    number = b["invoices"][0]["number"]
    assert number.startswith("FV/") and len(number) <= 16
    assert len(outbox) == 1 and number.replace("/", "%2F") in outbox[0].get_content() and "₹2,358.82" in outbox[0]["subject"]

    inv = client.get(f"/api/v1/brand/invoices/{number}").get_json()["invoice"]
    assert inv["title"] == "Tax invoice"
    assert (inv["taxable"], inv["cgst"], inv["sgst"], inv["igst"], inv["total"]) == (199900, 17991, 17991, 0, 235882)
    assert inv["sac"] == "998315" and inv["placeOfSupply"]["name"] == "Tamil Nadu"
    assert inv["seller"]["gstin"] == TN_GSTIN and inv["buyer"]["name"] == DETAILS["legalName"]
    assert inv["totalInWords"].startswith("Rupees two thousand three hundred fifty-eight")

    # someone else can't open it
    other = app.test_client()
    signup(other, email="nosy@example.com", name="Nosy Parker")
    assert other.get(f"/api/v1/brand/invoices/{number}").status_code == 404


def test_other_state_buyer_pays_igst(client, gst_on):
    brand_owner(client)
    sid = _subscribe(client, "growth", {**DETAILS, "stateCode": "27", "gstin": MH_GSTIN})
    _pay(client, sid)
    b = _pay(client, sid)
    inv = client.get(f"/api/v1/brand/invoices/{b['invoices'][0]['number']}").get_json()["invoice"]
    assert (inv["cgst"], inv["sgst"], inv["igst"], inv["total"]) == (0, 0, 89982, 589882)
    assert inv["buyer"]["gstin"] == MH_GSTIN and inv["placeOfSupply"]["name"] == "Maharashtra"


def test_without_seller_gstin_the_invoice_has_no_tax(client):
    brand_owner(client)
    _end_trial(client.application)
    sid = _subscribe(client, "starter")
    assert rzp.Simulator._subs[sid]["start_at"] is None                     # trial over: charged straight away
    b = _pay(client, sid)
    inv = client.get(f"/api/v1/brand/invoices/{b['invoices'][0]['number']}").get_json()["invoice"]
    assert inv["title"] == "Invoice" and inv["total"] == inv["taxable"] == 199900 and inv["sac"] is None


def test_failed_payment_grace_then_free(client, app):
    brand_owner(client)
    _end_trial(app)
    sid = _subscribe(client, "growth")
    _pay(client, sid)
    b = _pay(client, sid, "fail")
    assert (b["subscription"], b["state"], b["plan"]) == ("past_due", "past_due", "growth")   # still works while Razorpay retries
    assert client.get("/api/v1/brand/insights").status_code == 200
    _sql(app, "UPDATE subscriptions SET current_end = :t", t=utcnow() - timedelta(days=app.config["GRACE_DAYS"], hours=1))
    b = client.get("/api/v1/brand/billing").get_json()
    assert (b["state"], b["plan"]) == ("free", "free")
    assert client.get("/api/v1/brand/insights").get_json()["error"]["code"] == "upgrade_required"


def test_card_set_up_in_trial_has_no_gap_before_the_first_charge(client, app):
    brand_owner(client)
    sid = _subscribe(client, "starter")
    _pay(client, sid)                                                        # authorized
    _sql(app, "UPDATE subscriptions SET trial_ends_at = :t", t=utcnow() - timedelta(hours=2))
    b = client.get("/api/v1/brand/billing").get_json()
    assert (b["plan"], b["state"]) == ("starter", "active")


def test_cancel_runs_to_the_end_of_the_paid_month(client, app):
    brand_owner(client)
    _end_trial(app)
    sid = _subscribe(client, "starter")
    _pay(client, sid)
    b = client.post("/api/v1/brand/billing/cancel").get_json()
    assert b["cancelAtPeriodEnd"] is True and b["state"] == "cancelling" and b["plan"] == "starter"
    assert rzp.Simulator._subs[sid]["status"] == "cancelled"
    assert client.post("/api/v1/brand/billing/cancel").status_code in (200, 409)


def test_cancel_before_any_charge_stops_at_once(client):
    brand_owner(client)
    sid = _subscribe(client, "starter")
    b = client.post("/api/v1/brand/billing/cancel").get_json()
    assert b["subscription"] == "none" and b["state"] == "trial"
    assert client.post("/api/v1/brand/billing/cancel").status_code == 409


def test_upgrade_takes_effect_at_the_next_cycle(client, app):
    brand_owner(client)
    _end_trial(app)
    sid = _subscribe(client, "starter")
    _pay(client, sid)
    r = client.post("/api/v1/brand/billing/subscribe", json={"plan": "growth"})
    assert r.status_code == 200 and r.get_json()["scheduledPlan"] == "growth" and r.get_json()["plan"] == "starter"
    assert client.post("/api/v1/brand/billing/subscribe", json={"plan": "growth"}).status_code == 200   # idempotent-ish
    b = _pay(client, sid)                                                    # next month, charged at the Growth price
    assert (b["plan"], b["scheduledPlan"]) == ("growth", None)
    assert b["invoices"][0]["total"] == 499900
    assert client.post("/api/v1/brand/billing/subscribe", json={"plan": "growth"}).get_json()["error"]["code"] == "same_plan"


def test_pending_payment_page_is_reused(client):
    brand_owner(client)
    sid = _subscribe(client, "starter")
    again = client.post("/api/v1/brand/billing/subscribe", json={"plan": "starter"}).get_json()
    assert again["url"].endswith(sid)
    switched = client.post("/api/v1/brand/billing/subscribe", json={"plan": "growth"}).get_json()
    assert not switched["url"].endswith(sid) and rzp.Simulator._subs[sid]["status"] == "cancelled"


# ------------------------------------------------------------------ webhook safety

def _hook(client, body: bytes, sig: str | None, eid="evt_1"):
    h = {"X-Razorpay-Event-Id": eid}
    if sig is not None:
        h["X-Razorpay-Signature"] = sig
    return client.post("/api/v1/billing/razorpay/webhook", data=body, headers=h, content_type="application/json")


def test_webhook_rejects_bad_signatures(client):
    brand_owner(client)
    sid = _subscribe(client, "starter")
    body, _ = rzp.Simulator.webhook_for(sid, "paid")
    assert _hook(client, body, None).status_code == 400
    assert _hook(client, body, rzp.sign(body, "wrong-secret")).status_code == 400
    assert _hook(client, body + b" ", rzp.sign(body, rzp.SIM_WEBHOOK_SECRET)).status_code == 400   # body changed
    assert client.get("/api/v1/brand/billing").get_json()["subscription"] == "pending"


def test_webhook_replay_is_harmless(client, app):
    brand_owner(client)
    _end_trial(app)
    sid = _subscribe(client, "starter")
    body, _ = rzp.Simulator.webhook_for(sid, "paid")
    sig = rzp.sign(body, rzp.SIM_WEBHOOK_SECRET)
    for _ in range(3):                                                       # Razorpay retries
        assert _hook(client, body, sig, eid="evt_same").status_code == 200
    assert len(client.get("/api/v1/brand/billing").get_json()["invoices"]) == 1


def test_production_webhook_needs_the_configured_secret(client, app, monkeypatch):
    monkeypatch.setitem(app.config, "PRODUCTION", True)
    body = json.dumps({"event": "subscription.charged", "payload": {}}).encode()
    assert _hook(client, body, rzp.sign(body, rzp.SIM_WEBHOOK_SECRET)).status_code == 400   # simulator secret refused
    assert _hook(client, body, rzp.sign(body, "")).status_code == 400


def test_dev_payment_page_is_owner_only_and_off_in_production(client, app, monkeypatch):
    brand_owner(client)
    sid = _subscribe(client, "starter")
    other = app.test_client()
    signup(other, email="nosy@example.com", name="Nosy Parker")
    assert other.post(f"/api/v1/dev/razorpay/{sid}/paid").status_code == 404
    monkeypatch.setitem(app.config, "PRODUCTION", True)
    assert client.post(f"/api/v1/dev/razorpay/{sid}/paid").status_code == 404


# ------------------------------------------------------------------ limits and gates

def test_over_the_limit_keeps_working_and_emails_once(client, app):
    owner = brand_owner(client)
    add_product(client)
    _end_trial(app)
    client.get("/api/v1/brand/billing")                                      # plans are seeded on first use in tests
    _sql(app, "UPDATE plans SET check_limit = 2 WHERE code = 'free'")
    outbox = app.extensions.setdefault("outbox", [])
    outbox.clear()
    client.post("/api/v1/auth/logout")
    signup(client, email="shopper@example.com", name="Shopper")
    client.put("/api/v1/measurements", json={"values": BODY})
    for _ in range(4):
        assert client.post(f"/api/v1/p/{owner['slug']}/{SHIRT['sku']}/fit", json={}).status_code == 200   # shoppers never blocked
    warned = [m for m in outbox if "size checks" in m["subject"]]
    assert len(warned) == 1 and warned[0]["to"] == "owner@example.com" and "Starter" in warned[0].get_content()
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/login", json={"email": "owner@example.com", "password": "Saree2026"})
    u = client.get("/api/v1/brand/billing").get_json()["usage"]
    assert u["used"] == 4 and u["over"] is True


def test_plan_gates_brand_hub_tools(client, app):
    brand_owner(client)
    assert client.post("/api/v1/brand/keys", json={"kind": "sk", "mode": "test"}).status_code == 201   # trial = Growth
    _end_trial(app)
    gates = {
        ("POST", "/api/v1/brand/keys", "starter"): {"kind": "sk", "mode": "test"},
        ("POST", "/api/v1/brand/fitid", "starter"): {"name": "Site", "kind": "public", "scopes": ["size"], "origins": ["https://a.in"]},
        ("GET", "/api/v1/brand/insights", "growth"): None,
        ("GET", "/api/v1/brand/size-report", "growth"): None,
    }
    for (method, url, needs), body in gates.items():
        r = client.open(url, method=method, json=body)
        assert r.status_code == 403, url
        err = r.get_json()["error"]
        assert err["code"] == "upgrade_required" and err["fields"]["plan"] == needs, url
    assert client.get("/api/v1/brand/keys").status_code == 200              # existing keys still listed


def test_starter_unlocks_keys_but_not_insights(client, app):
    brand_owner(client)
    _end_trial(app)
    sid = _subscribe(client, "starter")
    _pay(client, sid)
    assert client.post("/api/v1/brand/keys", json={"kind": "sk", "mode": "test"}).status_code == 201
    assert client.get("/api/v1/brand/insights").status_code == 403


# ------------------------------------------------------------------ account deletion

def test_deleting_the_account_stops_razorpay_first(client, app):
    brand_owner(client)
    _end_trial(app)
    sid = _subscribe(client, "starter")
    b = _pay(client, sid)
    number = b["invoices"][0]["number"]
    assert client.delete("/api/v1/me", json={"password": "Saree2026"}).status_code == 204
    assert rzp.Simulator._subs[sid]["status"] == "cancelled"
    with app.app_context():
        inv = SessionLocal.scalar(select(Invoice).where(Invoice.number == number))
        assert inv is not None and inv.brand_id is None                     # kept for GST records, unlinked
        assert SessionLocal.scalar(select(Subscription)) is None
        SessionLocal.remove()


def test_if_razorpay_is_down_nothing_is_deleted(client, app, monkeypatch):
    brand_owner(client)
    _end_trial(app)
    sid = _subscribe(client, "starter")
    _pay(client, sid)

    def down(self, *a, **k):
        raise rzp.RazorpayError("Razorpay is down", 502)
    monkeypatch.setattr(rzp.Simulator, "cancel", down)
    r = client.delete("/api/v1/me", json={"password": "Saree2026"})
    assert r.status_code == 503 and r.get_json()["error"]["code"] == "billing_busy"
    assert client.get("/api/v1/brand/billing").status_code == 200           # account and brand still there
