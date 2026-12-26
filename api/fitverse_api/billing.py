"""Phase 11 · Brand plans, Razorpay subscriptions, usage limits and GST invoices.

Plans (prices before GST, editable in the admin console):
  Free     100 size checks a month
  Starter  ₹1,999 a month: 2,000 checks, Fit ID, the website widget
  Growth   ₹4,999 a month: 10,000 checks, insights, Size Report charts, shop plugins
New brands get Growth free for 14 days. A brand can add payment during the trial; the first
charge happens when the trial ends.

Limits are soft: above the monthly limit the widget and product pages keep working (shoppers
never see a broken page) and the brand is asked to upgrade, by a banner and one email.
What a plan gates is the Brand Hub tools (making keys, Fit ID clients, insights, chart reports).

A "size check" is a size suggestion on a product page, QR tag or the widget, or a shop reading
someone's Fit ID.
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, g, jsonify, request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from . import gst
from . import razorpay as rzp
from .auth import login_required
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .models import BillingEvent, Brand, FitIdAccess, FitIdClient, Invoice, Plan, StoreEvent, Subscription, User

bp = Blueprint("billing", __name__)

DEFAULT_PLANS = [
    {"code": "free", "name": "Free", "price_paise": 0, "check_limit": 100, "features": [], "sort": 0},
    {"code": "starter", "name": "Starter", "price_paise": 199900, "check_limit": 2000, "features": ["widget", "fitid"], "sort": 1},
    {"code": "growth", "name": "Growth", "price_paise": 499900, "check_limit": 10000,
     "features": ["widget", "fitid", "insights", "size_report", "plugins"], "sort": 2},
]
FEATURE_NAMES = {"widget": "the website widget and keys", "fitid": "Fit ID for your shop", "insights": "insights",
                 "size_report": "Size Report chart checks", "plugins": "the WooCommerce and Shopify plugins"}


# ------------------------------------------------------------------ plans and the brand's state

def plans(include_inactive: bool = False) -> list[Plan]:
    q = select(Plan).order_by(Plan.sort)
    if not include_inactive:
        q = q.where(Plan.active.is_(True))
    rows = list(SessionLocal.scalars(q))
    if not rows:                                        # a fresh database (tests): add the defaults
        for p in DEFAULT_PLANS:
            SessionLocal.merge(Plan(**p))
        SessionLocal.commit()
        rows = list(SessionLocal.scalars(q))
    return rows


def plan(code: str) -> Plan:
    p = next((x for x in plans(include_inactive=True) if x.code == code), None)
    return p or next(x for x in plans(include_inactive=True) if x.code == "free")


def subscription(brand: Brand) -> Subscription:
    s = SessionLocal.scalar(select(Subscription).where(Subscription.brand_id == brand.id))
    if s is None:
        days = current_app.config.get("TRIAL_DAYS", 14)
        s = Subscription(brand_id=brand.id, trial_ends_at=(brand.created_at or utcnow()) + timedelta(days=days))
        SessionLocal.add(s)
        try:
            SessionLocal.commit()
        except IntegrityError:                          # made by a request at the same moment
            SessionLocal.rollback()
            s = SessionLocal.scalar(select(Subscription).where(Subscription.brand_id == brand.id))
    return s


def effective(brand: Brand, sub: Subscription, now: datetime | None = None) -> dict:
    """What the brand gets right now: {plan, state, until}.
    state: paused | comp | active | past_due | cancelling | trial | free"""
    now = now or utcnow()
    grace = timedelta(days=current_app.config.get("GRACE_DAYS", 3))
    if brand.paused_at:
        return {"plan": "free", "state": "paused", "until": None}
    if sub.comp_until and now < sub.comp_until:
        return {"plan": sub.comp_plan or "growth", "state": "comp", "until": sub.comp_until}
    if sub.status in ("active", "past_due", "cancelled") and sub.current_end and now < sub.current_end + grace:
        state = "past_due" if sub.status == "past_due" else "cancelling" if (sub.status == "cancelled" or sub.cancel_at_period_end) else "active"
        return {"plan": sub.plan_code, "state": state, "until": sub.current_end}
    if now < sub.trial_ends_at:
        return {"plan": "growth", "state": "trial", "until": sub.trial_ends_at}
    if sub.status == "authorized" and now < sub.trial_ends_at + grace:
        # payment is set up and the first charge is due now: no gap while Razorpay's webhook arrives
        return {"plan": sub.plan_code, "state": "active", "until": sub.trial_ends_at + grace}
    return {"plan": "free", "state": "free", "until": None}


def usage_period(sub: Subscription, eff: dict, now: datetime | None = None) -> tuple[datetime, datetime, str]:
    """The paid billing month, or else the calendar month in Indian time. Returns (start, end, key)."""
    now = now or utcnow()
    if eff["state"] in ("active", "past_due", "cancelling") and sub.current_start and sub.current_end:
        return sub.current_start, sub.current_end, sub.current_start.strftime("p%Y%m%d")
    ist = now.replace(tzinfo=timezone.utc).astimezone(gst.IST)
    start_ist = ist.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    end_ist = (start_ist + timedelta(days=32)).replace(day=1)
    to_utc = lambda d: d.astimezone(timezone.utc).replace(tzinfo=None)  # noqa: E731
    return to_utc(start_ist), to_utc(end_ist), start_ist.strftime("m%Y%m")


def size_checks(brand_id: int, start: datetime, end: datetime) -> int:
    pages = SessionLocal.scalar(select(func.count()).select_from(StoreEvent).where(
        StoreEvent.brand_id == brand_id, StoreEvent.kind == "fit_check",
        StoreEvent.created_at >= start, StoreEvent.created_at < end)) or 0
    fitid = SessionLocal.scalar(select(func.count()).select_from(FitIdAccess).join(
        FitIdClient, FitIdClient.client_id == FitIdAccess.client_id).where(
        FitIdClient.brand_id == brand_id, FitIdAccess.at >= start, FitIdAccess.at < end)) or 0
    return pages + fitid


def status(brand: Brand) -> dict:
    sub = subscription(brand)
    eff = effective(brand, sub)
    p = plan(eff["plan"])
    start, end, _ = usage_period(sub, eff)
    used = size_checks(brand.id, start, end)
    return {"sub": sub, "eff": eff, "plan": p, "used": used, "limit": p.check_limit, "start": start, "end": end}


def require_feature(brand: Brand, feature: str) -> None:
    """Brand Hub tools by plan. Existing keys, clients and widgets keep working after a downgrade."""
    sub = subscription(brand)
    eff = effective(brand, sub)
    if feature in plan(eff["plan"]).features:
        return
    needed = next((p for p in plans() if feature in p.features), None)
    name = needed.name if needed else "a paid"
    raise ApiError(403, "upgrade_required", f"{FEATURE_NAMES.get(feature, feature).capitalize()} come with the {name} plan.",
                   {"plan": needed.code if needed else ""})


def note_size_check(brand_id: int) -> None:
    """After a size check: if the brand has just gone over its limit, email the owner once per period."""
    brand = SessionLocal.get(Brand, brand_id)
    if not brand:
        return
    st = status(brand)
    sub = st["sub"]
    _, _, key = usage_period(sub, st["eff"])
    if st["used"] < st["limit"] or sub.limit_emailed_for == key:
        return
    sub.limit_emailed_for = key
    SessionLocal.commit()
    owner = SessionLocal.get(User, brand.owner_id)
    nxt = next((p for p in plans() if p.check_limit > st["limit"]), None)
    from .mailer import send
    send(owner.email, f"{brand.name} has used this month's {st['limit']:,} size checks",
         f"Hi {owner.name.split()[0]},\n\nShoppers have used all {st['limit']:,} size checks in your "
         f"{st['plan'].name} plan this month. Your product pages and widget keep working: nobody sees a broken page.\n\n"
         + (f"The {nxt.name} plan includes {nxt.check_limit:,} a month: {current_app.config['WEB_ORIGIN']}/brand?tab=billing\n\n" if nxt else "")
         + "— FitVerse")


# ------------------------------------------------------------------ invoices

def seller() -> dict:
    cfg = current_app.config
    return {"name": cfg["SELLER_LEGAL_NAME"], "address": cfg["SELLER_ADDRESS"], "gstin": cfg["SELLER_GSTIN"] or None,
            "stateCode": cfg["SELLER_STATE_CODE"], "state": gst.STATES.get(cfg["SELLER_STATE_CODE"], "")}


def gst_rate() -> float:
    """No GSTIN = not registered for GST: no tax is charged or shown."""
    return current_app.config["GST_RATE"] if current_app.config.get("SELLER_GSTIN") else 0.0


def buyer(brand: Brand) -> dict:
    return {"name": brand.legal_name or brand.name, "gstin": brand.gstin, "stateCode": brand.state_code,
            "state": gst.STATES.get(brand.state_code or "", ""), "address": brand.billing_address}


def issue_invoice(brand: Brand, plan_code: str, amount_paise: int, payment_id: str | None,
                  period: tuple[datetime | None, datetime | None]) -> Invoice:
    """An invoice for a payment that has happened. The amount charged is the truth: the tax is
    worked out from the plan price, and if the two disagree (a price changed meanwhile) the
    taxable value is worked back from the amount, so the invoice always adds up to what was paid."""
    rate = gst_rate()
    s, b = seller(), buyer(brand)
    p = plan(plan_code)
    taxable = p.price_paise
    tax = gst.split(taxable, rate, s["stateCode"], b["stateCode"])
    if tax["total"] != amount_paise:
        taxable = round(amount_paise * 100 / (100 + rate)) if rate else amount_paise
        tax = gst.split(taxable, rate, s["stateCode"], b["stateCode"])
        diff = amount_paise - tax["total"]               # at most a paisa or two of rounding
        taxable += diff
        tax["total"] += diff
    now = utcnow()
    inv = Invoice(number=gst.next_invoice_number(now), brand_id=brand.id, plan_code=p.code,
                  description=f"FitVerse {p.name} plan, monthly subscription", period_start=period[0], period_end=period[1],
                  taxable_paise=taxable, cgst_paise=tax["cgst"], sgst_paise=tax["sgst"], igst_paise=tax["igst"],
                  total_paise=tax["total"], gst_rate=rate, sac=current_app.config["SAC_CODE"] if rate else None,
                  place_of_supply=b["stateCode"], seller=s, buyer=b, razorpay_payment_id=payment_id, issued_at=now)
    SessionLocal.add(inv)
    return inv


def invoice_out(inv: Invoice) -> dict:
    return {
        "number": inv.number, "title": "Tax invoice" if inv.gst_rate else "Invoice", "issuedAt": inv.issued_at.isoformat() + "Z",
        "description": inv.description, "plan": inv.plan_code,
        "periodStart": inv.period_start.isoformat() + "Z" if inv.period_start else None,
        "periodEnd": inv.period_end.isoformat() + "Z" if inv.period_end else None,
        "taxable": inv.taxable_paise, "cgst": inv.cgst_paise, "sgst": inv.sgst_paise, "igst": inv.igst_paise,
        "total": inv.total_paise, "gstRate": inv.gst_rate, "sac": inv.sac,
        "placeOfSupply": {"code": inv.place_of_supply, "name": gst.STATES.get(inv.place_of_supply or "", "")},
        "seller": inv.seller, "buyer": inv.buyer, "paymentRef": inv.razorpay_payment_id,
        "totalInWords": rupees_in_words(inv.total_paise),
    }


_ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
         "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"]
_TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"]


def _words(n: int) -> str:
    """Indian system: thousand, lakh, crore."""
    if n < 20:
        return _ONES[n]
    if n < 100:
        return _TENS[n // 10] + ("-" + _ONES[n % 10] if n % 10 else "")
    if n < 1000:
        return _ONES[n // 100] + " hundred" + (" " + _words(n % 100) if n % 100 else "")
    for size, name in ((10_000_000, "crore"), (100_000, "lakh"), (1000, "thousand")):
        if n >= size:
            return _words(n // size) + " " + name + (" " + _words(n % size) if n % size else "")
    return ""


def rupees_in_words(paise: int) -> str:
    r, p = divmod(paise, 100)
    out = "Rupees " + (_words(r) or "zero")
    if p:
        out += " and " + _words(p) + " paise"
    return out[0].upper() + out[1:] + " only"


# ------------------------------------------------------------------ Razorpay

def _razorpay_plan_id(cli: rzp.Razorpay, p: Plan, amount: int) -> str:
    known = dict(p.razorpay_plans or {})
    if str(amount) not in known:
        known[str(amount)] = cli.create_plan(f"FitVerse {p.name}", amount, f"{p.check_limit:,} size checks a month")
        p.razorpay_plans = known
        SessionLocal.commit()
    return known[str(amount)]


def _plan_for_razorpay_id(rid: str | None) -> str | None:
    for p in plans(include_inactive=True):
        if rid and rid in (p.razorpay_plans or {}).values():
            return p.code
    return None


def _ts(v) -> datetime | None:
    return datetime.fromtimestamp(int(v), timezone.utc).replace(tzinfo=None) if v else None


def process_webhook(body: bytes, signature: str | None, event_id: str | None) -> tuple[int, str]:
    """Checks the signature, records the event once, and updates the brand's subscription."""
    if not rzp.verify_webhook(body, signature, rzp.webhook_secret()):
        return 400, "bad signature"
    try:
        data = json.loads(body)
    except ValueError:
        return 400, "bad json"
    kind = str(data.get("event", ""))[:40]
    payload = data.get("payload") or {}
    sub_e = (payload.get("subscription") or {}).get("entity") or {}
    pay_e = (payload.get("payment") or {}).get("entity") or {}
    eid = (event_id or f"{kind}:{sub_e.get('id')}:{pay_e.get('id')}:{data.get('created_at')}")[:60]
    sub = SessionLocal.scalar(select(Subscription).where(Subscription.razorpay_subscription_id == sub_e.get("id"))) if sub_e.get("id") else None
    brand_id = sub.brand_id if sub else None
    SessionLocal.add(BillingEvent(event_id=eid, kind=kind, brand_id=brand_id, subscription_ref=sub_e.get("id"),
                                  payment_ref=pay_e.get("id"), amount_paise=pay_e.get("amount")))
    try:
        SessionLocal.flush()
    except IntegrityError:                               # Razorpay sent this one before
        SessionLocal.rollback()
        return 200, "already done"
    if sub is None:
        SessionLocal.commit()
        return 200, "not ours"
    brand = SessionLocal.get(Brand, sub.brand_id)
    paid_plan = _plan_for_razorpay_id(sub_e.get("plan_id"))
    if sub_e.get("current_start"):
        sub.current_start, sub.current_end = _ts(sub_e.get("current_start")), _ts(sub_e.get("current_end"))
    if kind in ("subscription.authenticated", "subscription.activated", "subscription.charged", "subscription.resumed"):
        if kind != "subscription.authenticated":
            sub.status = "active"
        elif sub.status in ("none", "pending"):
            sub.status = "authorized"                    # payment set up; first charge when the trial ends
            sub.payment_url = None
        if paid_plan:
            sub.plan_code = paid_plan
            if sub.scheduled_plan == paid_plan:
                sub.scheduled_plan = None
    elif kind in ("subscription.pending", "subscription.halted"):
        sub.status = "past_due"
    elif kind in ("subscription.cancelled", "subscription.completed"):
        sub.status = "cancelled"
    elif kind == "subscription.paused":
        sub.status = "past_due"
    inv = None
    if kind == "subscription.charged" and pay_e.get("id") and pay_e.get("amount"):
        inv = issue_invoice(brand, sub.plan_code, int(pay_e["amount"]), pay_e["id"], (sub.current_start, sub.current_end))
    SessionLocal.commit()
    if inv:
        _email_invoice(brand, inv)
        from .growth import reward_referrer
        reward_referrer(brand)                           # first payment of a referred brand: thank the referrer
    return 200, "ok"


def _email_invoice(brand: Brand, inv: Invoice) -> None:
    owner = SessionLocal.get(User, brand.owner_id)
    if not owner:
        return
    from urllib.parse import quote

    from .mailer import send
    link = f"{current_app.config['WEB_ORIGIN']}/brand/invoices/{quote(inv.number, safe='')}"
    send(owner.email, f"FitVerse invoice {inv.number}: {gst.rupees(inv.total_paise)} paid",
         f"Hi {owner.name.split()[0]},\n\nThank you: we received {gst.rupees(inv.total_paise)} for your FitVerse "
         f"{plan(inv.plan_code).name} plan.\n\nYour invoice {inv.number}: {link}\n(Open it and choose Print to save a PDF.)\n\n— FitVerse")


def cancel_for_deleted_account(user_id: int) -> None:
    """A brand owner deleting their account: stop Razorpay charging them (immediately)."""
    b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == user_id))
    sub = b and SessionLocal.scalar(select(Subscription).where(Subscription.brand_id == b.id))
    if sub and sub.razorpay_subscription_id and sub.status in ("pending", "authorized", "active", "past_due"):
        cli = rzp.client()
        if cli:
            cli.cancel(sub.razorpay_subscription_id, at_cycle_end=False)


# ------------------------------------------------------------------ brand endpoints

def _my_brand() -> Brand:
    b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == g.user.id))
    if b is None:
        raise ApiError(404, "no_brand", "Create your brand first.")
    return b


def _iso(d: datetime | None) -> str | None:
    return d.isoformat() + "Z" if d else None


def billing_out(brand: Brand) -> dict:
    st = status(brand)
    sub, eff = st["sub"], st["eff"]
    rate = gst_rate()
    cli_on = rzp.client() is not None
    return {
        "plan": eff["plan"], "state": eff["state"], "until": _iso(eff["until"]),
        "trialEndsAt": _iso(sub.trial_ends_at), "chosenPlan": sub.plan_code if sub.status != "none" else None,
        "subscription": sub.status, "scheduledPlan": sub.scheduled_plan, "cancelAtPeriodEnd": sub.cancel_at_period_end,
        "paymentUrl": sub.payment_url if sub.status == "pending" else None, "pauseReason": brand.pause_reason,
        "usage": {"used": st["used"], "limit": st["limit"], "from": _iso(st["start"]), "to": _iso(st["end"]),
                  "over": st["used"] >= st["limit"]},
        "features": st["plan"].features,
        "plans": [{"code": p.code, "name": p.name, "price": p.price_paise, "priceWithGst": gst.with_gst(p.price_paise, rate),
                   "checks": p.check_limit, "features": p.features} for p in plans()],
        "gstRate": rate, "payments": cli_on,
        "details": {"legalName": brand.legal_name, "gstin": brand.gstin, "stateCode": brand.state_code,
                    "address": brand.billing_address},
        "states": [{"code": k, "name": v} for k, v in sorted(gst.STATES.items(), key=lambda kv: kv[1])],
        "invoices": [{"number": i.number, "issuedAt": _iso(i.issued_at), "total": i.total_paise, "plan": i.plan_code}
                     for i in SessionLocal.scalars(select(Invoice).where(Invoice.brand_id == brand.id).order_by(Invoice.id.desc()).limit(36))],
    }


@bp.get("/brand/billing")
@login_required
def get_billing():
    return jsonify(billing_out(_my_brand()))


class DetailsIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    legalName: str = Field(min_length=2, max_length=120)
    gstin: str | None = Field(default=None, max_length=20)
    stateCode: str = Field(min_length=2, max_length=2)
    address: str = Field(min_length=8, max_length=300)


@bp.put("/brand/billing/details")
@login_required
def put_details():
    brand = _my_brand()
    body = DetailsIn.model_validate(request.get_json(silent=True) or {})
    fields = {}
    if body.stateCode not in gst.STATES:
        fields["stateCode"] = "Choose your state."
    g_in = (body.gstin or "").strip().upper().replace(" ", "")
    if g_in:
        problem = gst.check_gstin(g_in)
        if problem:
            fields["gstin"] = problem
        elif g_in[:2] != body.stateCode:
            fields["gstin"] = f"This GSTIN is registered in {gst.STATES[g_in[:2]]}, not the state you chose."
    if fields:
        raise ApiError(422, "invalid_input", "Please check the highlighted fields.", fields)
    brand.legal_name, brand.gstin, brand.state_code = body.legalName.strip(), g_in or None, body.stateCode
    brand.billing_address = body.address.strip()
    SessionLocal.commit()
    return jsonify(billing_out(brand))


class SubscribeIn(BaseModel):
    plan: str


@bp.post("/brand/billing/subscribe")
@login_required
@limiter.limit("10 per minute")
def subscribe():
    brand = _my_brand()
    if brand.paused_at:
        raise ApiError(403, "paused", "Your brand is paused. Write to FitVerse support.")
    code = SubscribeIn.model_validate(request.get_json(silent=True) or {}).plan
    p = next((x for x in plans() if x.code == code and x.price_paise > 0), None)
    if not p:
        raise ApiError(422, "invalid_input", "Choose Starter or Growth.", {"plan": "Choose a paid plan."})
    if not brand.state_code or not brand.legal_name or not brand.billing_address:
        raise ApiError(422, "details_needed", "Add your billing details first: they go on your GST invoice.")
    cli = rzp.client()
    if cli is None:
        raise ApiError(503, "payments_off", "Online payment isn't switched on yet. Write to FitVerse to subscribe.")
    sub = subscription(brand)
    amount = gst.with_gst(p.price_paise, gst_rate())
    try:
        rid = _razorpay_plan_id(cli, p, amount)
        if sub.status in ("active", "past_due") and sub.razorpay_subscription_id:
            if code == sub.plan_code and not sub.scheduled_plan:
                raise ApiError(409, "same_plan", f"You're already on {p.name}.")
            cli.change_plan(sub.razorpay_subscription_id, rid)
            sub.scheduled_plan = None if code == sub.plan_code else code
            SessionLocal.commit()
            return jsonify({**billing_out(brand), "changeOn": _iso(sub.current_end)})
        if sub.status in ("pending", "authorized") and sub.razorpay_subscription_id:
            if sub.status == "pending" and sub.plan_code == code and sub.payment_url:
                return jsonify({**billing_out(brand), "url": sub.payment_url})
            if sub.status == "authorized" and sub.plan_code == code:
                raise ApiError(409, "same_plan", f"You're already set up for {p.name}.")
            try:
                cli.cancel(sub.razorpay_subscription_id, at_cycle_end=False)
            except rzp.RazorpayError:
                pass                                     # an unpaid one that Razorpay already dropped
        now = utcnow()
        start_at = int(sub.trial_ends_at.replace(tzinfo=timezone.utc).timestamp()) if sub.trial_ends_at > now + timedelta(hours=1) else None
        r = cli.create_subscription(rid, {"brand_id": str(brand.id), "plan": code}, start_at)
    except rzp.RazorpayError as e:
        raise ApiError(e.status, "razorpay", str(e))
    sub.razorpay_subscription_id, sub.payment_url, sub.status = r["id"], r.get("short_url"), "pending"
    sub.plan_code, sub.price_paise, sub.amount_paise = code, p.price_paise, amount
    sub.cancel_at_period_end, sub.scheduled_plan = False, None
    SessionLocal.commit()
    return jsonify({**billing_out(brand), "url": r.get("short_url")})


@bp.post("/brand/billing/cancel")
@login_required
@limiter.limit("10 per minute")
def cancel():
    brand = _my_brand()
    sub = subscription(brand)
    if sub.status not in ("pending", "authorized", "active", "past_due") or not sub.razorpay_subscription_id:
        raise ApiError(409, "nothing_to_cancel", "There's no paid plan to cancel.")
    cli = rzp.client()
    if cli is None:
        raise ApiError(503, "payments_off", "Write to FitVerse support to cancel.")
    try:
        cli.cancel(sub.razorpay_subscription_id, at_cycle_end=sub.status not in ("pending", "authorized"))
    except rzp.RazorpayError as e:
        raise ApiError(e.status, "razorpay", str(e))
    if sub.status in ("pending", "authorized"):          # nothing charged yet: stop it now
        sub.status, sub.payment_url = "none", None
    else:
        sub.cancel_at_period_end = True
    SessionLocal.commit()
    return jsonify(billing_out(brand))


@bp.get("/brand/invoices/<path:number>")
@login_required
def get_invoice(number: str):
    inv = SessionLocal.scalar(select(Invoice).where(Invoice.number == number))
    mine = SessionLocal.scalar(select(Brand.id).where(Brand.owner_id == g.user.id))
    if inv is None or (inv.brand_id != mine and not g.user.is_admin):
        raise ApiError(404, "not_found", "No such invoice.")
    return jsonify({"invoice": invoice_out(inv)})


@bp.post("/billing/razorpay/webhook")
@limiter.limit("300 per minute")
def webhook():
    code, msg = process_webhook(request.get_data(), request.headers.get("X-Razorpay-Signature"),
                                request.headers.get("X-Razorpay-Event-Id"))
    return jsonify({"result": msg}), code


@bp.post("/dev/razorpay/<sid>/<outcome>")
@login_required
def dev_pay(sid: str, outcome: str):
    """Development only: the simulated Razorpay payment page reports what happened."""
    if current_app.config.get("PRODUCTION") or current_app.config.get("RAZORPAY_KEY_ID"):
        raise ApiError(404, "not_found", "Not found.")
    sub = SessionLocal.scalar(select(Subscription).where(Subscription.razorpay_subscription_id == sid))
    brand = sub and SessionLocal.get(Brand, sub.brand_id)
    if not brand or brand.owner_id != g.user.id or outcome not in ("paid", "fail", "cancel") or sid not in rzp.Simulator._subs:
        raise ApiError(404, "not_found", "No such payment.")
    body, eid = rzp.Simulator.webhook_for(sid, outcome)
    code, msg = process_webhook(body, rzp.sign(body, rzp.SIM_WEBHOOK_SECRET), eid)
    return jsonify({"result": msg, **billing_out(brand)}), code
