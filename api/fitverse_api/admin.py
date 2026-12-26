"""Phase 11 · Admin console for FitVerse staff.

Who: users with is_admin, granted only from the server (python manage.py admin grant EMAIL).
Everyone else gets 404 from these routes, as if they didn't exist.

What staff can see is deliberately limited (DPDP: least access). Support lookup shows account
facts (dates, what features the person uses, counts) but never measurements, photos, wardrobe
pictures, faces, messages or Fit ID data. Every look-up and every change goes into the audit log.
"""

from __future__ import annotations

from datetime import timedelta
from functools import wraps

from flask import Blueprint, current_app, g, jsonify, request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, or_, select

from . import billing, gst
from .auth import current_user, send_reset_email
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .models import (AdminAction, BillingEvent, BodyProfile, Brand, CreatorListing, DemoRequest, Design, DesignReport, Invoice, Plan,
                     ReferralReward, SizeReportOptIn, StoreEvent, Subscription, Tailor, TailorOrder, User, WardrobeItem)

bp = Blueprint("admin", __name__)


def admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = current_user()
        if user is None or not user.is_admin:
            raise ApiError(404, "not_found", "Not found.")           # don't reveal that the console exists
        g.user = user
        return fn(*args, **kwargs)
    return wrapper


def audit(action: str, target: str | None = None, detail: str | None = None) -> None:
    SessionLocal.add(AdminAction(admin_id=g.user.id, admin_email=g.user.email, action=action, target=target,
                                 detail=(detail or None) and detail[:300]))


def _iso(d):
    return d.isoformat() + "Z" if d else None


def _body() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "bad_request", "Expected a JSON body.")
    return data


# ------------------------------------------------------------------ health and numbers

@bp.get("/admin/overview")
@admin_required
@limiter.limit("60 per minute")
def overview():
    now = utcnow()
    d7, d30 = now - timedelta(days=7), now - timedelta(days=30)
    month_start = billing.usage_period(Subscription(trial_ends_at=now), {"state": "free"}, now)[0]
    count = lambda q: int(SessionLocal.scalar(q) or 0)  # noqa: E731   (SUM comes back as Decimal)
    paying, mrr, past_due, trials = 0, 0, 0, 0
    for brand, sub in SessionLocal.execute(select(Brand, Subscription).outerjoin(Subscription, Subscription.brand_id == Brand.id)):
        if sub is None:
            sub = Subscription(brand_id=brand.id, trial_ends_at=brand.created_at + timedelta(days=current_app.config["TRIAL_DAYS"]))
        eff = billing.effective(brand, sub, now)
        if eff["state"] in ("active", "past_due", "cancelling"):
            paying += 1
            mrr += sub.price_paise or billing.plan(sub.plan_code).price_paise
        past_due += eff["state"] == "past_due"
        trials += eff["state"] == "trial"
    return jsonify({
        "users": {"total": count(select(func.count()).select_from(User)),
                  "new7": count(select(func.count()).select_from(User).where(User.created_at >= d7)),
                  "new30": count(select(func.count()).select_from(User).where(User.created_at >= d30)),
                  "measured": count(select(func.count(func.distinct(BodyProfile.user_id))))},
        "brands": {"total": count(select(func.count()).select_from(Brand)),
                   "active30": count(select(func.count(func.distinct(StoreEvent.brand_id))).where(StoreEvent.created_at >= d30)),
                   "paying": paying, "trials": trials, "pastDue": past_due,
                   "paused": count(select(func.count()).select_from(Brand).where(Brand.paused_at.is_not(None)))},
        "money": {"mrr": mrr,                                                  # paise, before GST
                  "thisMonth": count(select(func.sum(Invoice.taxable_paise)).where(Invoice.issued_at >= month_start)),
                  "thisMonthWithGst": count(select(func.sum(Invoice.total_paise)).where(Invoice.issued_at >= month_start)),
                  "failedPayments30": count(select(func.count()).select_from(BillingEvent).where(
                      BillingEvent.kind.in_(("payment.failed", "subscription.pending", "subscription.halted")),
                      BillingEvent.received_at >= d30))},
        "sizeChecks30": count(select(func.count()).select_from(StoreEvent).where(StoreEvent.kind == "fit_check", StoreEvent.created_at >= d30)),
        "moderation": {"openReports": count(select(func.count(func.distinct(DesignReport.design_id))).join(
            Design, Design.id == DesignReport.design_id).where(Design.hidden.is_(False)))},
        "sizeReport": {"optedIn": count(select(func.count()).select_from(SizeReportOptIn))},
        "photoJobs": dict(current_app.extensions.get("photo_jobs", {})),
        "growth": {"newDemos": count(select(func.count()).select_from(DemoRequest).where(DemoRequest.status == "new")),
                   "demos30": count(select(func.count()).select_from(DemoRequest).where(DemoRequest.created_at >= d30)),
                   "referred": count(select(func.count()).select_from(Brand).where(Brand.referred_by_id.is_not(None))),
                   "refundsOwed": count(select(func.count()).select_from(ReferralReward).where(ReferralReward.settled_at.is_(None)))},
        "payments": billing.rzp.client() is not None,
    })


# ------------------------------------------------------------------ brands and billing

def _brand_row(brand: Brand, sub: Subscription | None) -> dict:
    sub = sub or billing.subscription(brand)
    eff = billing.effective(brand, sub)
    owner = SessionLocal.get(User, brand.owner_id)
    return {"id": brand.id, "name": brand.name, "slug": brand.slug, "city": brand.city, "createdAt": _iso(brand.created_at),
            "owner": owner.email if owner else None, "plan": eff["plan"], "state": eff["state"], "until": _iso(eff["until"]),
            "subscription": sub.status, "chosenPlan": sub.plan_code, "paused": brand.paused_at is not None,
            "pauseReason": brand.pause_reason}


@bp.get("/admin/brands")
@admin_required
def brands():
    q = (request.args.get("q") or "").strip()
    stmt = select(Brand, Subscription).outerjoin(Subscription, Subscription.brand_id == Brand.id).order_by(Brand.id.desc()).limit(200)
    if q:
        like = f"%{q}%"
        stmt = stmt.join(User, User.id == Brand.owner_id).where(or_(Brand.name.like(like), Brand.slug.like(like), User.email.like(like)))
    rows = [_brand_row(b, s) for b, s in SessionLocal.execute(stmt)]
    state = request.args.get("state")
    if state:
        rows = [r for r in rows if r["state"] == state]
    return jsonify({"brands": rows})


def _brand_or_404(bid: int) -> Brand:
    b = SessionLocal.get(Brand, bid)
    if b is None:
        raise ApiError(404, "not_found", "No such brand.")
    return b


@bp.get("/admin/brands/<int:bid>")
@admin_required
def brand_detail(bid: int):
    b = _brand_or_404(bid)
    audit("view_brand", f"brand:{b.id}")
    SessionLocal.commit()
    return jsonify({"brand": _detail_out(b)})


def _detail_out(b: Brand) -> dict:
    out = _brand_row(b, None)
    st = billing.status(b)
    out["usage"] = {"used": st["used"], "limit": st["limit"], "from": _iso(st["start"]), "to": _iso(st["end"])}
    out["billing"] = {"legalName": b.legal_name, "gstin": b.gstin, "state": gst.STATES.get(b.state_code or "", ""),
                      "address": b.billing_address, "trialEndsAt": _iso(st["sub"].trial_ends_at),
                      "compUntil": _iso(st["sub"].comp_until), "compPlan": st["sub"].comp_plan,
                      "razorpay": st["sub"].razorpay_subscription_id, "periodEnd": _iso(st["sub"].current_end)}
    out["invoices"] = [{"number": i.number, "issuedAt": _iso(i.issued_at), "total": i.total_paise, "plan": i.plan_code}
                       for i in SessionLocal.scalars(select(Invoice).where(Invoice.brand_id == b.id).order_by(Invoice.id.desc()).limit(24))]
    ref = SessionLocal.get(Brand, b.referred_by_id) if b.referred_by_id else None
    out["referral"] = {"code": b.referral_code, "referredBy": ref.name if ref else None,
                       "brought": SessionLocal.scalar(select(func.count()).select_from(Brand).where(Brand.referred_by_id == b.id)) or 0,
                       "rewards": [{"id": r.id, "brand": r.referred_name, "kind": r.kind, "days": r.days, "at": _iso(r.created_at),
                                    "settled": r.settled_at is not None}
                                   for r in SessionLocal.scalars(select(ReferralReward).where(ReferralReward.referrer_id == b.id))]}
    out["events"] = [{"kind": e.kind, "at": _iso(e.received_at), "amount": e.amount_paise}
                     for e in SessionLocal.scalars(select(BillingEvent).where(BillingEvent.brand_id == b.id).order_by(BillingEvent.id.desc()).limit(20))]
    return out


class DaysIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    days: int = Field(ge=1, le=365)
    plan: str | None = None
    note: str = Field(min_length=3, max_length=200)


@bp.post("/admin/brands/<int:bid>/trial")
@admin_required
def extend_trial(bid: int):
    b = _brand_or_404(bid)
    body = DaysIn.model_validate(_body())
    sub = billing.subscription(b)
    sub.trial_ends_at = max(sub.trial_ends_at, utcnow()) + timedelta(days=body.days)
    audit("extend_trial", f"brand:{b.id}", f"+{body.days} days to {sub.trial_ends_at:%d %b %Y}: {body.note}")
    SessionLocal.commit()
    return jsonify({"brand": _detail_out(b)})


@bp.post("/admin/brands/<int:bid>/credit")
@admin_required
def give_credit(bid: int):
    """Credit as free time on a plan: the brand gets that plan without being charged until the date.
    (Razorpay subscriptions can't carry a money balance, so credit is given in days.)"""
    b = _brand_or_404(bid)
    body = DaysIn.model_validate(_body())
    code = body.plan or "growth"
    if code not in {p.code for p in billing.plans() if p.price_paise > 0}:
        raise ApiError(422, "invalid_input", "Choose a paid plan.", {"plan": "Choose Starter or Growth."})
    sub = billing.subscription(b)
    sub.comp_until = max(sub.comp_until or utcnow(), utcnow()) + timedelta(days=body.days)
    sub.comp_plan = code
    audit("give_credit", f"brand:{b.id}", f"{code} free for {body.days} days to {sub.comp_until:%d %b %Y}: {body.note}")
    SessionLocal.commit()
    return jsonify({"brand": _detail_out(b)})


class PauseIn(BaseModel):
    paused: bool
    reason: str = Field(default="", max_length=200)


@bp.post("/admin/brands/<int:bid>/pause")
@admin_required
def pause(bid: int):
    b = _brand_or_404(bid)
    body = PauseIn.model_validate(_body())
    if body.paused and len(body.reason.strip()) < 3:
        raise ApiError(422, "invalid_input", "Say why the brand is paused.", {"reason": "Give a reason (the brand sees it)."})
    b.paused_at, b.pause_reason = (utcnow(), body.reason.strip()) if body.paused else (None, None)
    audit("pause_brand" if body.paused else "unpause_brand", f"brand:{b.id}", body.reason or None)
    SessionLocal.commit()
    return jsonify({"brand": _detail_out(b)})


@bp.get("/admin/plans")
@admin_required
def get_plans():
    return jsonify({"plans": [{"code": p.code, "name": p.name, "priceInr": p.price_paise // 100, "checks": p.check_limit,
                               "features": p.features, "active": p.active} for p in billing.plans(include_inactive=True)]})


class PlanIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(min_length=2, max_length=40)
    priceInr: int = Field(ge=0, le=500000)          # whole rupees: then 9% is always whole paise (see gst.py)
    checks: int = Field(ge=0, le=10_000_000)
    active: bool = True


@bp.put("/admin/plans/<code>")
@admin_required
def put_plan(code: str):
    p = SessionLocal.get(Plan, code)
    if p is None:
        raise ApiError(404, "not_found", "No such plan.")
    body = PlanIn.model_validate(_body())
    if code == "free" and (body.priceInr or not body.active):
        raise ApiError(422, "invalid_input", "The Free plan stays free and available.", {"priceInr": "Free is ₹0."})
    before = f"{p.name} ₹{p.price_paise // 100} {p.check_limit} checks {'on' if p.active else 'off'}"
    p.name, p.price_paise, p.check_limit, p.active = body.name.strip(), body.priceInr * 100, body.checks, body.active
    audit("edit_plan", f"plan:{code}", f"{before} → {p.name} ₹{body.priceInr} {p.check_limit} checks {'on' if p.active else 'off'}")
    SessionLocal.commit()
    return get_plans.__wrapped__()


@bp.get("/admin/invoices")
@admin_required
def invoices():
    rows = SessionLocal.execute(select(Invoice, Brand.name).outerjoin(Brand, Brand.id == Invoice.brand_id)
                                .order_by(Invoice.id.desc()).limit(200))
    return jsonify({"invoices": [{"number": i.number, "brand": name or i.buyer.get("name"), "issuedAt": _iso(i.issued_at),
                                  "taxable": i.taxable_paise, "gst": i.cgst_paise + i.sgst_paise + i.igst_paise,
                                  "total": i.total_paise} for i, name in rows]})


# ------------------------------------------------------------------ moderation

@bp.get("/admin/moderation")
@admin_required
def moderation():
    reported = SessionLocal.execute(
        select(Design, func.count(DesignReport.id), func.max(DesignReport.created_at))
        .join(DesignReport, DesignReport.design_id == Design.id).group_by(Design.id)
        .order_by(func.count(DesignReport.id).desc()).limit(100)).all()
    reasons = {}
    for did, reason in SessionLocal.execute(select(DesignReport.design_id, DesignReport.reason)
                                            .where(DesignReport.design_id.in_([d.id for d, _, _ in reported] or [0]))):
        reasons.setdefault(did, []).append(reason)
    designs = [{"id": d.id, "name": d.name, "hidden": d.hidden, "published": d.published_at is not None,
                "reports": n, "lastReport": _iso(last), "reasons": sorted(set(reasons.get(d.id, [])))}
               for d, n, last in reported]
    tailors = [{"id": t.id, "name": t.name, "slug": t.slug, "city": t.city, "hidden": t.hidden_at is not None,
                "createdAt": _iso(t.created_at)}
               for t in SessionLocal.scalars(select(Tailor).order_by(Tailor.hidden_at.is_(None), Tailor.id.desc()).limit(200))]
    listings = [{"id": x.id, "design": d.name, "designId": d.id, "priceInr": x.price_inr, "hidden": x.hidden_at is not None,
                 "active": x.active}
                for x, d in SessionLocal.execute(select(CreatorListing, Design).join(Design, Design.id == CreatorListing.design_id)
                                                 .order_by(CreatorListing.id.desc()).limit(200))]
    return jsonify({"designs": designs, "tailors": tailors, "listings": listings})


class ModIn(BaseModel):
    hidden: bool
    note: str = Field(default="", max_length=200)


@bp.post("/admin/moderation/<kind>/<int:oid>")
@admin_required
def moderate(kind: str, oid: int):
    body = ModIn.model_validate(_body())
    model = {"design": Design, "tailor": Tailor, "listing": CreatorListing}.get(kind)
    row = model and SessionLocal.get(model, oid)
    if row is None:
        raise ApiError(404, "not_found", "Not found.")
    if kind == "design":
        row.hidden = body.hidden
    else:
        row.hidden_at = utcnow() if body.hidden else None
    audit(("hide_" if body.hidden else "restore_") + kind, f"{kind}:{oid}", body.note or None)
    SessionLocal.commit()
    return moderation.__wrapped__()


# ------------------------------------------------------------------ support lookup

def _account(u: User) -> dict:
    """Facts that help support, never the person's data itself."""
    brand = SessionLocal.scalar(select(Brand).where(Brand.owner_id == u.id))
    tailor = SessionLocal.scalar(select(Tailor).where(Tailor.owner_id == u.id))
    return {
        "id": u.id, "name": u.name, "email": u.email, "createdAt": _iso(u.created_at),
        "privacyAcceptedAt": _iso(u.privacy_accepted_at), "isAdmin": u.is_admin,
        "has": {"measurements": bool(SessionLocal.scalar(select(func.count()).select_from(BodyProfile).where(BodyProfile.user_id == u.id))),
                "wardrobeItems": SessionLocal.scalar(select(func.count()).select_from(WardrobeItem).where(WardrobeItem.user_id == u.id)) or 0,
                "designs": SessionLocal.scalar(select(func.count()).select_from(Design).where(Design.user_id == u.id)) or 0,
                "orders": SessionLocal.scalar(select(func.count()).select_from(TailorOrder).where(TailorOrder.customer_id == u.id)) or 0,
                "sizeReport": bool(SessionLocal.scalar(select(SizeReportOptIn.id).where(SizeReportOptIn.user_id == u.id)))},
        "brand": {"id": brand.id, "name": brand.name} if brand else None,
        "tailor": {"id": tailor.id, "name": tailor.name, "hidden": tailor.hidden_at is not None} if tailor else None,
    }


@bp.get("/admin/support")
@admin_required
@limiter.limit("30 per minute")
def support_lookup():
    email = (request.args.get("email") or "").strip().lower()
    if "@" not in email:
        raise ApiError(422, "invalid_input", "Enter the person's email.", {"email": "Enter an email address."})
    u = SessionLocal.scalar(select(User).where(User.email == email))
    audit("support_lookup", f"user:{u.id}" if u else None, email if not u else None)
    SessionLocal.commit()
    return jsonify({"account": _account(u) if u else None})


def _user_or_404(uid: int) -> User:
    u = SessionLocal.get(User, uid)
    if u is None:
        raise ApiError(404, "not_found", "No such account.")
    return u


@bp.post("/admin/support/<int:uid>/sign-out")
@admin_required
def support_sign_out(uid: int):
    u = _user_or_404(uid)
    u.token_version += 1                         # every session token of theirs stops working
    audit("sign_out_everywhere", f"user:{uid}")
    SessionLocal.commit()
    return jsonify({"account": _account(u)})


@bp.post("/admin/support/<int:uid>/reset-email")
@admin_required
@limiter.limit("10 per hour")
def support_reset_email(uid: int):
    u = _user_or_404(uid)
    send_reset_email(u)
    audit("send_reset_email", f"user:{uid}")
    SessionLocal.commit()
    return jsonify({"ok": True})


@bp.get("/admin/audit")
@admin_required
def audit_log():
    rows = SessionLocal.scalars(select(AdminAction).order_by(AdminAction.id.desc()).limit(300))
    return jsonify({"actions": [{"at": _iso(a.at), "admin": a.admin_email, "action": a.action, "target": a.target,
                                 "detail": a.detail} for a in rows]})


# ------------------------------------------------------------------ winning brands (Phase 12)

def _demo_out(d: DemoRequest) -> dict:
    return {"id": d.id, "name": d.name, "email": d.email, "phone": d.phone, "company": d.company, "city": d.city,
            "website": d.website, "catalogue": d.catalogue, "sells": d.sells, "message": d.message, "ref": d.ref,
            "status": d.status, "note": d.note, "handledBy": d.handled_by, "createdAt": _iso(d.created_at)}


@bp.get("/admin/demos")
@admin_required
def demos():
    from .growth import purge_old_demos
    if purge_old_demos():
        SessionLocal.commit()
    status = request.args.get("status") or None
    q = select(DemoRequest).order_by(DemoRequest.status != "new", DemoRequest.id.desc()).limit(300)
    if status:
        q = q.where(DemoRequest.status == status)
    rows = list(SessionLocal.scalars(q))
    audit("view_demos", None, f"{len(rows)} shown")
    SessionLocal.commit()
    return jsonify({"demos": [_demo_out(d) for d in rows]})


class DemoUpdateIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    status: str
    note: str = Field(default="", max_length=300)


@bp.post("/admin/demos/<int:did>")
@admin_required
def update_demo(did: int):
    d = SessionLocal.get(DemoRequest, did)
    if d is None:
        raise ApiError(404, "not_found", "No such request.")
    body = DemoUpdateIn.model_validate(_body())
    if body.status not in ("new", "contacted", "won", "lost"):
        raise ApiError(422, "invalid_input", "Choose a status.", {"status": "new, contacted, won or lost"})
    d.status, d.note, d.handled_by = body.status, body.note.strip() or d.note, g.user.email
    d.closed_at = utcnow() if body.status in ("won", "lost") else None
    audit("update_demo", f"demo:{d.id}", f"{body.status}{': ' + body.note if body.note else ''}")
    SessionLocal.commit()
    return jsonify({"demo": _demo_out(d)})


@bp.get("/admin/rewards")
@admin_required
def rewards():
    rows = SessionLocal.execute(select(ReferralReward, Brand).outerjoin(Brand, Brand.id == ReferralReward.referrer_id)
                                .order_by(ReferralReward.settled_at.is_not(None), ReferralReward.id.desc()).limit(200))
    return jsonify({"rewards": [{"id": r.id, "referrer": b.name if b else None, "referrerId": b.id if b else None,
                                 "brand": r.referred_name, "kind": r.kind, "days": r.days, "at": _iso(r.created_at),
                                 "settled": r.settled_at is not None, "settledBy": r.settled_by, "settledAt": _iso(r.settled_at)}
                                for r, b in rows]})


@bp.post("/admin/rewards/<int:rid>/settle")
@admin_required
def settle_reward(rid: int):
    r = SessionLocal.get(ReferralReward, rid)
    if r is None or r.kind != "refund":
        raise ApiError(404, "not_found", "No such refund.")
    if r.settled_at is None:
        r.settled_at, r.settled_by = utcnow(), g.user.email
        audit("refund_referral", f"brand:{r.referrer_id}", f"one month for bringing {r.referred_name}")
        SessionLocal.commit()
    return rewards.__wrapped__()
