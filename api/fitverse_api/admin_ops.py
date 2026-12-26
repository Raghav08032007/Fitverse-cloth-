"""Phase 27 · Admin console: launch operations.

- Operations: background jobs (dead letters, retry), cache and storage health.
- Realism QA: a checklist per release, with sample try-ons, size views, accessories and Place/AR
  placements, each marked pass or fail with a note. A release can be signed off only when every
  check has passed.
- Analytics: per brand, return rate before FitVerse vs after, conversion with vs without a size
  check, the size-advice accuracy trend, and AI try-on GPU cost vs revenue.

Staff see counts and rates only, never a shopper's measurements or photos (as in admin.py).
"""

from __future__ import annotations

from datetime import timedelta

from flask import Blueprint, current_app, g, jsonify
from sqlalchemy import case, distinct, func, select

from . import cache, jobs, storage
from .admin import _body, _iso, admin_required, audit
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .models import Brand, Invoice, QaCheck, QaRelease, Sale, StoreEvent, UsageDaily
from .results import month_bounds, month_of, previous_month, wilson

bp = Blueprint("admin_ops", __name__)


# ------------------------------------------------------------------ operations

@bp.get("/admin/ops")
@admin_required
@limiter.limit("60 per minute")
def ops():
    return jsonify({"jobs": jobs.summary(), "cache": cache.stats(), "storage": storage.backend(),
                    "photoJobs": dict(current_app.extensions.get("photo_jobs", {}))})


@bp.post("/admin/jobs/<int:jid>/retry")
@admin_required
def retry_job(jid: int):
    if not jobs.retry(jid):
        raise ApiError(404, "not_found", "No dead job with that number.")
    audit("retry_job", f"job:{jid}")
    SessionLocal.commit()
    return jsonify({"jobs": jobs.summary()})


# ------------------------------------------------------------------ Realism QA

# What a reviewer opens and what "pass" means. Tours aren't built yet, so they have no checks.
CHECKLIST = [
    ("tryon", "Kurta on a slim and a broad body", "/trial-room", "The kurta follows shoulders and hips, the edges sit on the body, no gaps at the sides."),
    ("tryon", "Shirt while turning 45° each way", "/trial-room", "The shirt wraps round the body; it doesn't flatten or slide off when turning."),
    ("tryon", "Long sleeves with arms raised and bent", "/trial-room", "Sleeves bend at the elbow and end at the wrist; no sleeve floats away from the arm."),
    ("tryon", "Dark garment in a dim room", "/trial-room", "Fabric keeps its colour and folds; no glowing edges or halo round the person."),
    ("sizes", "Compare sizes S and XL on the same shopper", "/trial-room?size=S", "XL is visibly wider and longer; the divider shows both cleanly; the verdicts match the size panel."),
    ("sizes", "Fit map on a tight and a loose size", "/trial-room", "Snug zones show red, ideal green, loose blue, on the right body parts."),
    ("accessories", "Earrings and necklace while turning the head", "/trial-room", "They stay attached at the ears and collarbone; no jitter when still."),
    ("accessories", "Glasses", "/trial-room", "They sit on the nose and stay put through a head turn."),
    ("ai", "AI try-on keeps the garment's colour and print", "/trial-room", "Colour and print match the product photo; the face and hands are unchanged."),
    ("place", "Sofa 210 cm in Room planner", "/room", "The measuring tape reads 210 cm (±2 cm); it rests on the floor; no overlap with walls or other furniture."),
    ("place", "Fridge: open and close the doors", "/room", "Door buttons say what they do and the doors move; nothing passes through the wall."),
    ("ar", "AR on an Android phone (Scene Viewer)", "/room", "The model appears at real size on the floor; it can't be resized."),
    ("ar", "AR on an iPhone (Quick Look)", "/room", "The model appears at real size on the floor."),
]


def _check_out(c: QaCheck) -> dict:
    return {"id": c.id, "area": c.area, "item": c.item, "how": c.how, "link": c.link, "status": c.status, "note": c.note,
            "reviewedBy": c.reviewed_by, "reviewedAt": _iso(c.reviewed_at)}


def _release_out(r: QaRelease, checks: list[QaCheck] | None = None) -> dict:
    checks = checks if checks is not None else SessionLocal.scalars(
        select(QaCheck).where(QaCheck.release_id == r.id).order_by(QaCheck.id)).all()
    counts = {s: sum(c.status == s for c in checks) for s in ("todo", "pass", "fail")}
    return {"id": r.id, "name": r.name, "createdBy": r.created_by, "createdAt": _iso(r.created_at),
            "signedOffBy": r.signed_off_by, "signedOffAt": _iso(r.signed_off_at), "counts": counts,
            "ready": counts["pass"] == len(checks) and len(checks) > 0, "checks": [_check_out(c) for c in checks]}


@bp.get("/admin/qa")
@admin_required
def qa_list():
    rows = SessionLocal.scalars(select(QaRelease).order_by(QaRelease.id.desc()).limit(20)).all()
    return jsonify({"releases": [_release_out(r) for r in rows], "toursNote": "Tours aren't built yet, so they have no checks."})


@bp.post("/admin/qa")
@admin_required
def qa_new():
    name = " ".join(str(_body().get("name", "")).split())[:40]
    if len(name) < 2:
        raise ApiError(422, "invalid_input", "Name the release, e.g. 2027.01.", {"name": "At least 2 characters."})
    r = QaRelease(name=name, created_by=g.user.email)
    SessionLocal.add(r)
    SessionLocal.flush()
    for area, item, link, how in CHECKLIST:
        SessionLocal.add(QaCheck(release_id=r.id, area=area, item=item, link=link, how=how))
    audit("qa_release", f"qa:{r.id}", name)
    SessionLocal.commit()
    return jsonify({"release": _release_out(r)}), 201


@bp.patch("/admin/qa/checks/<int:cid>")
@admin_required
def qa_mark(cid: int):
    c = SessionLocal.get(QaCheck, cid)
    if c is None:
        raise ApiError(404, "not_found", "No such check.")
    r = SessionLocal.get(QaRelease, c.release_id)
    if r.signed_off_at:
        raise ApiError(409, "signed_off", "This release is signed off; start a new one.")
    body = _body()
    status = body.get("status")
    if status not in ("todo", "pass", "fail"):
        raise ApiError(422, "invalid_input", "Choose pass, fail or to do.", {"status": "pass, fail or todo"})
    note = " ".join(str(body.get("note") or "").split())[:300] or None
    if status == "fail" and not note:
        raise ApiError(422, "invalid_input", "Say what was wrong, so it can be fixed.", {"note": "Needed for a fail."})
    c.status, c.note = status, note
    c.reviewed_by, c.reviewed_at = (g.user.email, utcnow()) if status != "todo" else (None, None)
    SessionLocal.commit()
    return jsonify({"release": _release_out(r)})


@bp.post("/admin/qa/<int:rid>/sign-off")
@admin_required
def qa_sign_off(rid: int):
    r = SessionLocal.get(QaRelease, rid)
    if r is None:
        raise ApiError(404, "not_found", "No such release.")
    out = _release_out(r)
    if not out["ready"]:
        raise ApiError(409, "not_ready", f"{out['counts']['todo']} to check and {out['counts']['fail']} failed. Every check must pass first.")
    r.signed_off_by, r.signed_off_at = g.user.email, utcnow()
    audit("qa_sign_off", f"qa:{r.id}", r.name)
    SessionLocal.commit()
    return jsonify({"release": _release_out(r)})


# ------------------------------------------------------------------ analytics

SIZE_REASONS = ("small", "large", "short", "long")
MIN_ITEMS = 30          # fewer items than this on a side: no rate is shown (too noisy to act on)


def _rate(k: int, n: int) -> dict:
    if n < MIN_ITEMS:
        return {"items": n, "returned": k, "rate": None, "low": None, "high": None}
    lo, hi = wilson(k, n)
    return {"items": n, "returned": k, "rate": k / n, "low": lo, "high": hi}


def _months(n: int) -> list[str]:
    m = [month_of(utcnow())]
    while len(m) < n:
        m.insert(0, previous_month(m[0]))
    return m


def all_brand_analytics() -> list[dict]:
    """Every brand with any size check or sale, from a few grouped queries (not a few per brand:
    with 800 brands that was 7,000 queries a page)."""
    fc = (select(StoreEvent.brand_id.label("bid"), func.min(StoreEvent.created_at).label("first"))
          .where(StoreEvent.kind == "fit_check").group_by(StoreEvent.brand_id).subquery())
    first = {bid: at for bid, at in SessionLocal.execute(select(fc.c.bid, fc.c.first))}

    def s(cond):
        return (func.coalesce(func.sum(case((cond, Sale.qty), else_=0)), 0),
                func.coalesce(func.sum(case((cond, Sale.returned_qty), else_=0)), 0))
    before, after = Sale.ordered_at < fc.c.first, Sale.ordered_at >= fc.c.first
    sized, other = Sale.checked_size.is_not(None), Sale.checked_size.is_(None)
    cols = [*s(fc.c.first.is_(None) | before), *s(after), *s(sized), *s(other & (fc.c.first.is_(None) | after))]
    sales = {r[0]: [int(x) for x in r[1:]] for r in SessionLocal.execute(
        select(Sale.brand_id, *cols).outerjoin(fc, fc.c.bid == Sale.brand_id).group_by(Sale.brand_id))}

    d90 = utcnow() - timedelta(days=90)
    people: dict[int, dict[str, int]] = {}
    for bid, kind, n in SessionLocal.execute(select(StoreEvent.brand_id, StoreEvent.kind, func.count(distinct(StoreEvent.user_id)))
                                             .where(StoreEvent.kind.in_(("view", "fit_check")), StoreEvent.created_at >= d90)
                                             .group_by(StoreEvent.brand_id, StoreEvent.kind)):
        people.setdefault(bid, {})[kind] = int(n)
    orders: dict[int, dict[bool, int]] = {}
    for bid, was_sized, n in SessionLocal.execute(select(Sale.brand_id, Sale.checked_size.is_not(None), func.count(distinct(Sale.order_ref)))
                                                  .where(Sale.ordered_at >= d90).group_by(Sale.brand_id, Sale.checked_size.is_not(None))):
        orders.setdefault(bid, {})[bool(was_sized)] = int(n)

    ids = set(first) | set(sales)
    out = []
    for b in SessionLocal.scalars(select(Brand).where(Brand.id.in_(ids)).order_by(Brand.name)) if ids else []:
        v = sales.get(b.id, [0] * 8)
        views, checkers = people.get(b.id, {}).get("view", 0), people.get(b.id, {}).get("fit_check", 0)
        sized_orders, other_orders = orders.get(b.id, {}).get(True, 0), orders.get(b.id, {}).get(False, 0)
        with_check = sized_orders / checkers if checkers >= MIN_ITEMS else None
        without = other_orders / (views - checkers) if views - checkers >= MIN_ITEMS else None
        out.append({
            "brand": b.to_public(), "since": _iso(first.get(b.id)),
            # before = orders before the brand's first size check (history they imported); after = since then
            "returns": {"beforeFitVerse": _rate(v[1], v[0]) if b.id in first else _rate(0, 0),
                        "afterFitVerse": _rate(v[3], v[2]), "sizedOrders": _rate(v[5], v[4]), "otherOrders": _rate(v[7], v[6])},
            "conversion90d": {"checkers": checkers, "sizedOrders": sized_orders, "withCheck": with_check,
                              "visitorsWithoutCheck": max(0, views - checkers), "otherOrders": other_orders, "withoutCheck": without,
                              "uplift": (with_check / without - 1) if with_check is not None and without else None,
                              "note": "Estimate: signed-in visitors only; shoppers who check sizes may already be keener to buy."},
        })
    return out


def accuracy_trend(months: int = 6) -> list[dict]:
    """Across all brands, per month: of items bought in the size FitVerse suggested, how many came
    back for a size reason (too small/large/short/long). Lower is better."""
    out = []
    for m in _months(months):
        start, end = month_bounds(m)
        r = SessionLocal.execute(select(
            func.coalesce(func.sum(Sale.qty), 0),
            func.coalesce(func.sum(case((Sale.return_fit.in_(SIZE_REASONS), Sale.returned_qty), else_=0)), 0),
        ).where(Sale.ordered_at >= start, Sale.ordered_at < end, Sale.checked_size.is_not(None),
                Sale.checked_size == Sale.size_label)).one()
        n, k = int(r[0]), int(r[1])
        out.append({"month": m, **_rate(k, n), "sizeMissRate": k / n if n >= MIN_ITEMS else None})
    return out


def gpu_cost(months: int = 6) -> list[dict]:
    per = float(current_app.config.get("GPU_COST_PER_TRYON_INR", 4))
    out = []
    for m in _months(months):
        start, end = month_bounds(m)
        tryons = int(SessionLocal.scalar(select(func.coalesce(func.sum(UsageDaily.count), 0)).where(
            UsageDaily.kind == "ai_tryon", UsageDaily.day >= start, UsageDaily.day < end)) or 0)
        revenue = int(SessionLocal.scalar(select(func.coalesce(func.sum(Invoice.taxable_paise), 0)).where(
            Invoice.issued_at >= start, Invoice.issued_at < end)) or 0) / 100
        cost = round(tryons * per, 2)
        out.append({"month": m, "aiTryOns": tryons, "gpuCostInr": cost, "revenueInr": revenue,
                    "costShare": cost / revenue if revenue else None,
                    "revenuePerTryOnInr": round(revenue / tryons, 2) if tryons else None})
    return out


@bp.get("/admin/analytics")
@admin_required
@limiter.limit("20 per minute")
def analytics():
    brands = all_brand_analytics()
    return jsonify({"brands": brands, "quietBrands": int(SessionLocal.scalar(select(func.count()).select_from(Brand)) or 0) - len(brands),
                    "accuracy": accuracy_trend(),
                    "gpu": gpu_cost(), "gpuCostPerTryOnInr": float(current_app.config.get("GPU_COST_PER_TRYON_INR", 4)),
                    "minItems": MIN_ITEMS, "at": _iso(utcnow())})

