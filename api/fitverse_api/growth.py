"""Phase 12 · Winning brands: public plans, "Book a demo", referrals and the set-up checklist.

Referrals: every brand has a code to share (fitverse.in/for-brands?ref=CODE). A brand that joins
through it gets a 30-day trial instead of 14. When that brand pays for the first time, the brand
that referred it earns one month free:
  - not paying yet (trial or Free): 30 days of Growth at once, nothing to do;
  - paying: owed; FitVerse staff refund one month in Razorpay and mark it done in the admin console
    (Razorpay subscriptions can't skip a month or carry a balance).
A reward needs a real payment, so referring yourself costs more than it earns. At most 12 a year.
"""

from __future__ import annotations

import re
import secrets
from datetime import timedelta

from flask import Blueprint, current_app, g, jsonify, request
from flask_limiter.util import get_remote_address
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError

from . import billing, gst
from .auth import login_required
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .models import ApiKey, Brand, DemoRequest, Product, ProductSize, ReferralReward, StoreEvent, Subscription, User

bp = Blueprint("growth", __name__)

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"      # no 0/O or 1/I/L: easy to read out on the phone


def _iso(d):
    return d.isoformat() + "Z" if d else None


# ------------------------------------------------------------------ public plans

@bp.get("/plans")
@limiter.limit("60 per minute")
def public_plans():
    rate = billing.gst_rate()
    return jsonify({
        "plans": [{"code": p.code, "name": p.name, "price": p.price_paise, "priceWithGst": gst.with_gst(p.price_paise, rate),
                   "checks": p.check_limit, "features": p.features} for p in billing.plans()],
        "gstRate": rate, "trialDays": current_app.config["TRIAL_DAYS"],
        "referredTrialDays": current_app.config["REFERRED_TRIAL_DAYS"],
    })


# ------------------------------------------------------------------ book a demo

class DemoIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    phone: str | None = Field(default=None, max_length=20)
    company: str = Field(min_length=2, max_length=80)
    city: str | None = Field(default=None, max_length=60)
    website: str | None = Field(default=None, max_length=200)
    catalogue: str | None = None
    sells: str | None = None
    message: str | None = Field(default=None, max_length=600)
    ref: str | None = Field(default=None, max_length=12)
    nickname: str | None = None            # hidden from people; only form-filling bots fill it in

    @field_validator("phone")
    @classmethod
    def _phone(cls, v):
        if not v or not v.strip():
            return None
        digits = re.sub(r"[\s\-()+]", "", v)
        if not digits.isdigit() or not 10 <= len(digits) <= 13:
            raise ValueError("Enter a 10-digit mobile number.")
        return v.strip()


def _demo_key():
    body = request.get_json(silent=True) or {}
    email = str(body.get("email", "")).strip().lower()
    # a blank email must not share one key across every visitor: count it against their address
    return f"demo:{email}" if "@" in email else f"demo-ip:{get_remote_address()}"


def purge_old_demos() -> int:
    """Privacy Policy: a demo request is deleted 12 months after it is closed, or 18 months after it was made
    if it is never closed. Run on each new request and each time staff open the list (no scheduler needed)."""
    now = utcnow()
    r = SessionLocal.execute(delete(DemoRequest).where(or_(
        DemoRequest.closed_at < now - timedelta(days=365), DemoRequest.created_at < now - timedelta(days=548))))
    return r.rowcount or 0


@bp.post("/demo-requests")
@limiter.limit(lambda: current_app.config["DEMO_RATE_LIMIT"])
@limiter.limit("3 per day", key_func=_demo_key, deduct_when=lambda r: r.status_code == 201)   # only real bookings count
def book_demo():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "bad_request", "Expected a JSON body.")
    body = DemoIn.model_validate(data)
    ok = {"ok": True, "message": "Thank you. We'll call or email you within one working day to fix a time."}
    if body.nickname:                                      # a bot: answer the same, keep nothing
        return jsonify(ok), 201
    d = DemoRequest(name=body.name.strip(), email=str(body.email).lower(), phone=body.phone, company=body.company.strip(),
                    city=(body.city or "").strip() or None, website=(body.website or "").strip() or None,
                    catalogue=body.catalogue if body.catalogue in ("<50", "50-500", "500+") else None,
                    sells=body.sells if body.sells in ("online", "shop", "both") else None,
                    message=(body.message or "").strip() or None, ref=(body.ref or "").strip().upper() or None)
    SessionLocal.add(d)
    purge_old_demos()
    SessionLocal.commit()
    to = current_app.config.get("SALES_EMAIL")
    if to:
        from .mailer import send
        send(to, f"Demo request: {d.company}{' · ' + d.city if d.city else ''}",
             f"{d.name} ({d.email}{', ' + d.phone if d.phone else ''}) asked for a demo.\n\n"
             f"Company: {d.company}\nCity: {d.city or '—'}\nWebsite: {d.website or '—'}\n"
             f"Products: {d.catalogue or '—'} · Sells: {d.sells or '—'}\n\n{d.message or ''}\n\n"
             f"Follow up: {current_app.config['WEB_ORIGIN']}/admin?tab=demos")
    return jsonify(ok), 201


# ------------------------------------------------------------------ referrals

def referral_code(brand: Brand) -> str:
    """The brand's code, made on first use."""
    while not brand.referral_code:
        brand.referral_code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))
        try:
            SessionLocal.commit()
        except IntegrityError:                             # taken (1 in ~850 billion): try another
            SessionLocal.rollback()
            brand.referral_code = None
    return brand.referral_code


def brand_for_code(code: str | None) -> Brand | None:
    code = (code or "").strip().upper()
    if not re.fullmatch(r"[A-Z0-9]{6,12}", code):
        return None
    b = SessionLocal.scalar(select(Brand).where(Brand.referral_code == code))
    return b if b and not b.paused_at else None


@bp.get("/referrals/<code>")
@limiter.limit("60 per minute")
def referral_info(code: str):
    """For the "Invited by …" note on the For brands page and sign-up: the brand's public name only."""
    b = brand_for_code(code)
    if b is None:
        raise ApiError(404, "not_found", "That invite link isn't valid.")
    return jsonify({"brand": b.name, "trialDays": current_app.config["REFERRED_TRIAL_DAYS"]})


def apply_referral(new_brand: Brand, code: str | None) -> None:
    """At brand creation: remember who referred it and give the longer trial."""
    ref = brand_for_code(code)
    if ref is None or ref.id == new_brand.id or ref.owner_id == new_brand.owner_id:
        return
    new_brand.referred_by_id = ref.id
    sub = billing.subscription(new_brand)
    sub.trial_ends_at = (new_brand.created_at or utcnow()) + timedelta(days=current_app.config["REFERRED_TRIAL_DAYS"])
    SessionLocal.commit()


def reward_referrer(paid_brand: Brand) -> ReferralReward | None:
    """Called after a brand's payment is recorded. Rewards its referrer once, on the first payment."""
    if not paid_brand.referred_by_id or paid_brand.referral_rewarded_at:
        return None
    ref = SessionLocal.get(Brand, paid_brand.referred_by_id)
    paid_brand.referral_rewarded_at = utcnow()
    if ref is None:
        SessionLocal.commit()
        return None
    cfg = current_app.config
    year_ago = utcnow() - timedelta(days=365)
    given = SessionLocal.scalar(select(func.count()).select_from(ReferralReward).where(
        ReferralReward.referrer_id == ref.id, ReferralReward.created_at >= year_ago)) or 0
    if given >= cfg["REFERRAL_REWARDS_PER_YEAR"]:
        SessionLocal.commit()
        return None
    days = cfg["REFERRAL_REWARD_DAYS"]
    sub = billing.subscription(ref)
    eff = billing.effective(ref, sub)
    now = utcnow()
    if eff["state"] in ("active", "past_due"):             # paying: Razorpay keeps charging, so refund a month
        r = ReferralReward(referrer_id=ref.id, referred_id=paid_brand.id, referred_name=paid_brand.name, kind="refund", days=days)
    else:                                                  # not paying: Growth free, now
        # starts after any free or already-paid time, so no day of the reward is wasted
        paid_until = sub.current_end if eff["state"] == "cancelling" and sub.current_end else now
        start = max(sub.comp_until or now, sub.trial_ends_at if eff["state"] == "trial" else now, paid_until, now)
        sub.comp_until, sub.comp_plan = start + timedelta(days=days), "growth"
        r = ReferralReward(referrer_id=ref.id, referred_id=paid_brand.id, referred_name=paid_brand.name, kind="free_time",
                           days=days, settled_at=now, settled_by="automatic")
    SessionLocal.add(r)
    SessionLocal.commit()
    owner = SessionLocal.get(User, ref.owner_id)
    if owner:
        from .mailer import send
        what = ("Your next payment will be refunded: we'll do it within a few working days." if r.kind == "refund"
                else f"Growth is free for you until {sub.comp_until:%d %b %Y}.")
        send(owner.email, f"{paid_brand.name} joined FitVerse with your link: one month free",
             f"Hi {owner.name.split()[0]},\n\n{paid_brand.name} just became a paying FitVerse brand through your invite. "
             f"Thank you! {what}\n\nYour invite link: {cfg['WEB_ORIGIN']}/for-brands?ref={ref.referral_code}\n\n— FitVerse")
    return r


@bp.get("/brand/referrals")
@login_required
def my_referrals():
    b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == g.user.id))
    if b is None:
        raise ApiError(404, "no_brand", "Create your brand first.")
    code = referral_code(b)
    joined = []
    for x, sub in SessionLocal.execute(select(Brand, Subscription).outerjoin(Subscription, Subscription.brand_id == Brand.id)
                                       .where(Brand.referred_by_id == b.id).order_by(Brand.id.desc())):
        joined.append({"name": x.name, "joinedAt": _iso(x.created_at), "paying": x.referral_rewarded_at is not None})
    rewards = [{"brand": r.referred_name, "kind": r.kind, "days": r.days, "at": _iso(r.created_at), "settled": r.settled_at is not None}
               for r in SessionLocal.scalars(select(ReferralReward).where(ReferralReward.referrer_id == b.id).order_by(ReferralReward.id.desc()))]
    cfg = current_app.config
    return jsonify({"code": code, "link": f"{cfg['WEB_ORIGIN'].rstrip('/')}/for-brands?ref={code}", "joined": joined,
                    "rewards": rewards, "trialDays": cfg["REFERRED_TRIAL_DAYS"], "rewardDays": cfg["REFERRAL_REWARD_DAYS"],
                    "perYear": cfg["REFERRAL_REWARDS_PER_YEAR"]})


# ------------------------------------------------------------------ set-up checklist

def setup_steps(b: Brand) -> list[dict]:
    products = SessionLocal.scalar(select(func.count()).select_from(Product).where(Product.brand_id == b.id, Product.active.is_(True))) or 0
    sized = SessionLocal.scalar(
        select(func.count(func.distinct(ProductSize.product_id))).join(Product, Product.id == ProductSize.product_id)
        .where(Product.brand_id == b.id, Product.active.is_(True))) or 0
    def has(kind):
        return bool(SessionLocal.scalar(select(StoreEvent.id).where(StoreEvent.brand_id == b.id, StoreEvent.kind == kind).limit(1)))
    keys = bool(SessionLocal.scalar(select(ApiKey.id).where(ApiKey.brand_id == b.id).limit(1)))
    sub = billing.subscription(b)
    eff = billing.effective(b, sub)
    return [
        {"key": "product", "done": products > 0, "title": "Add your first product",
         "detail": "With its real garment measurements for each size, or import your catalogue as a CSV.", "tab": "products"},
        {"key": "sizes", "done": products > 0 and sized >= products, "title": "Give every product a size chart",
         "detail": f"{sized} of {products} products have one." if products else "Each product needs its sizes and measurements.", "tab": "products"},
        {"key": "try", "done": has("fit_check"), "title": "See your first size check",
         "detail": "Open one of your product pages with your own measurements, or ask a customer to.", "tab": "products"},
        {"key": "reach", "done": keys or has("qr_scan"), "title": "Put it where shoppers are",
         "detail": "Print QR Trial Tags for your shop, or add the widget to your website.", "tab": "tags"},
        {"key": "billing", "done": bool(b.legal_name and b.state_code and b.billing_address), "title": "Add your billing details",
         "detail": "Your legal name, state and GSTIN go on your invoices.", "tab": "billing"},
        {"key": "plan", "done": sub.status in ("authorized", "active", "past_due") or eff["state"] == "comp", "title": "Choose your plan",
         "detail": "Keep your tools after the trial. Payment starts only when the trial ends.", "tab": "billing"},
    ]


@bp.get("/brand/setup")
@login_required
def get_setup():
    b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == g.user.id))
    if b is None:
        raise ApiError(404, "no_brand", "Create your brand first.")
    steps = setup_steps(b)
    done = sum(s["done"] for s in steps)
    return jsonify({"steps": steps, "done": done, "total": len(steps), "dismissed": b.setup_dismissed_at is not None})


@bp.post("/brand/setup/dismiss")
@login_required
def dismiss_setup():
    b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == g.user.id))
    if b is None:
        raise ApiError(404, "no_brand", "Create your brand first.")
    show = bool((request.get_json(silent=True) or {}).get("show"))
    b.setup_dismissed_at = None if show else utcnow()
    SessionLocal.commit()
    return get_setup()
