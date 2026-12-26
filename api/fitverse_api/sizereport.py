"""India Size Report: how Indian bodies spread across sizes, from people who opted in.

Privacy rules, all enforced here:
- Only people with a SizeReportOptIn row are counted; opting out removes them from the next report.
- Every published figure is differentially private. Size shares come from a noisy count per size
  (Laplace, epsilon EPSILON); a person is in exactly one size, so the whole histogram costs EPSILON.
  The head count and the "is this group big enough to show" decision are taken from the sum of
  those noisy counts, so they cost nothing more. Medians come from a noisy 1-cm histogram per
  measurement (EPSILON each), and only for groups of about MIN_MEDIAN or more.
- A person is in two public groups (their region, and All India), so one monthly release costs one
  person at most 2 x (1 size histogram + 4 body histograms) x EPSILON = 10.
- Brand chart reports have their own budget: per brand and month at most BRAND_CHARTS distinct
  size charts are analysed (a ledger in the database, so deleting and re-adding products doesn't
  reset it), each with Laplace noise of scale BRAND_CHARTS / BRAND_EPSILON, so one brand learns
  at most BRAND_EPSILON = 2 about any person per month.
- The report is monthly: the noise is fixed for the month (seeded from the secret key, the group
  and the month), so asking again and again can't average it away.
"""

import hashlib
import hmac
import json
from datetime import date

import numpy as np
from flask import Blueprint, current_app, g, jsonify, request
from pydantic import BaseModel, ConfigDict, field_validator
from sqlalchemy import func, select

from . import fit as fitlib
from .auth import login_required
from .db import SessionLocal
from .errors import ApiError
from .extensions import limiter
from .models import BodyProfile, Brand, Product, ProductSize, SizeReportChart, SizeReportOptIn

bp = Blueprint("sizereport", __name__)

MIN_GROUP = 50       # a group is shown when its noisy head count reaches this
MIN_MEDIAN = 200     # below this a private median is too rough (typical error 2.6 cm at 50, 0.7 cm at 200)
EPSILON = 1.0
BRAND_MIN = 200      # people needed (noisy, from the public report) before a brand sees its chart report
BRAND_CHARTS = 20    # distinct size charts a brand can have analysed per month
BRAND_EPSILON = 2.0  # total, per brand per month
REGIONS = {"south": "South", "north": "North", "east": "East", "west": "West", "central": "Central", "northeast": "North-East"}
SIZES_OF = {"women": "Women's sizes", "men": "Men's sizes"}
AGE_BANDS = ("18-24", "25-34", "35-44", "45-54", "55+")
LABELS = [s[0] for s in fitlib.STANDARD_BODY_SIZES]
ZONES = ("chest", "waist", "hip", "height")


# ------------------------------------------------------------------ opting in

class OptIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    region: str
    sizesOf: str
    ageBand: str | None = None

    @field_validator("region")
    @classmethod
    def _r(cls, v):
        if v not in REGIONS:
            raise ValueError("Pick a region.")
        return v

    @field_validator("sizesOf")
    @classmethod
    def _s(cls, v):
        if v not in SIZES_OF:
            raise ValueError("Pick women's or men's sizes.")
        return v

    @field_validator("ageBand")
    @classmethod
    def _a(cls, v):
        if v not in (None, "", *AGE_BANDS):
            raise ValueError("Pick an age band.")
        return v or None


def _optin_out(o: SizeReportOptIn | None):
    return {"region": o.region, "sizesOf": o.sizes_of, "ageBand": o.age_band, "since": o.created_at.isoformat() + "Z"} if o else None


@bp.get("/me/size-report")
@login_required
def my_optin():
    o = SessionLocal.scalar(select(SizeReportOptIn).where(SizeReportOptIn.user_id == g.user.id))
    return jsonify({"optIn": _optin_out(o), "regions": REGIONS, "sizesOf": SIZES_OF, "ageBands": AGE_BANDS})


@bp.put("/me/size-report")
@login_required
def set_optin():
    body = OptIn.model_validate(request.get_json(silent=True) or {})
    o = SessionLocal.scalar(select(SizeReportOptIn).where(SizeReportOptIn.user_id == g.user.id))
    if o is None:
        o = SizeReportOptIn(user_id=g.user.id, region=body.region, sizes_of=body.sizesOf, age_band=body.ageBand)
        SessionLocal.add(o)
    else:
        o.region, o.sizes_of, o.age_band = body.region, body.sizesOf, body.ageBand
    SessionLocal.commit()
    return jsonify({"optIn": _optin_out(o)})


@bp.delete("/me/size-report")
@login_required
def leave():
    SessionLocal.execute(SizeReportOptIn.__table__.delete().where(SizeReportOptIn.user_id == g.user.id))
    SessionLocal.commit()
    return "", 204


# ------------------------------------------------------------------ the numbers

def population(region: str | None = None, sizes_of: str | None = None):
    """Latest measurements of everyone who opted in: [(region, sizes_of, body dict)]."""
    latest = (select(BodyProfile.user_id, func.max(BodyProfile.id).label("pid")).group_by(BodyProfile.user_id).subquery())
    q = (select(SizeReportOptIn, BodyProfile).join(latest, latest.c.user_id == SizeReportOptIn.user_id)
         .join(BodyProfile, BodyProfile.id == latest.c.pid))
    if region:
        q = q.where(SizeReportOptIn.region == region)
    if sizes_of:
        q = q.where(SizeReportOptIn.sizes_of == sizes_of)
    out = []
    for o, p in SessionLocal.execute(q).all():
        body = {k: getattr(p, k) for k in ("chest", "waist", "hip", "shoulder", "sleeve", "inseam", "height") if getattr(p, k) is not None}
        if "chest" in body and "waist" in body:
            out.append((o.region, o.sizes_of, body))
    return out


def standard_size(body: dict) -> str:
    """Size on FitVerse's standard body chart: the nearest standard body by chest and waist."""
    return min(fitlib.STANDARD_BODY_SIZES, key=lambda s: (body["chest"] - s[1]) ** 2 + (body["waist"] - s[2]) ** 2)[0]


def period(day: date | None = None) -> str:
    d = day or date.today()
    return f"{d.year}-{d.month:02d}"


def _rng(key: str, day: date | None = None) -> np.random.Generator:
    """Noise fixed for the month: the same question gets the same answer until the next release."""
    secret = current_app.config["SECRET_KEY"].encode()
    seed = hmac.new(secret, f"{key}|{period(day)}".encode(), hashlib.sha256).digest()
    return np.random.default_rng(int.from_bytes(seed[:8], "big"))


def noisy(n: int, key: str, day: date | None = None) -> int:
    return max(0, int(round(n + _rng(key, day).laplace(0, 1 / EPSILON))))


HIST_RANGE = {"chest": (50, 160), "waist": (40, 160), "hip": (50, 170), "height": (120, 210)}


def noisy_median(values: list[float], key: str, day: date | None = None) -> int:
    """Median from a 1-cm histogram with Laplace noise on every bin (values clamped to a fixed
    range, so the bins don't depend on the data)."""
    zone = key.rsplit("|", 1)[-1]
    lo, hi = HIST_RANGE.get(zone, (0, 250))
    counts = np.zeros(hi - lo + 1)
    for v in values:
        counts[int(round(min(max(v, lo), hi))) - lo] += 1
    # not clipped at zero: clipping adds phantom people in empty bins and drags the median to the middle
    cum = np.cumsum(counts + _rng(key, day).laplace(0, 1 / EPSILON, counts.size))
    return int(lo + np.searchsorted(cum, cum[-1] / 2))


def noisy_sizes(bodies: list[dict], key: str, day: date | None = None) -> dict[str, int]:
    """The noisy number of people in each standard size (the group's whole size histogram)."""
    counts = {s: 0 for s in LABELS}
    for b in bodies:
        counts[standard_size(b)] += 1
    return {s: noisy(c, f"{key}|{s}", day) for s, c in counts.items()}


def group(bodies: list[dict], key: str, day: date | None = None) -> dict | None:
    """One group's figures, or None if its noisy head count is too small to show."""
    if len(bodies) < MIN_GROUP // 2:
        return None    # shortcut: 7 noisy counts summing past 50 from under 25 people has odds below 1e-6
    noisy_counts = noisy_sizes(bodies, key, day)
    total = sum(noisy_counts.values())
    if total < MIN_GROUP:                       # decided on the noisy count, never the true one
        return None
    med = {}
    if total >= MIN_MEDIAN:
        for z in ZONES:
            vals = [b[z] for b in bodies if z in b]
            if vals:
                med[z] = noisy_median(vals, f"{key}|{z}", day)
    return {"people": int(round(total, -1)),                                          # shown to the nearest 10
            "sizes": [{"size": s, "share": round(100 * noisy_counts[s] / total, 1)} for s in LABELS],
            "median": med}


@bp.get("/size-report")
@limiter.limit("60 per minute")
def report():
    pop = population()
    groups = []
    for so in SIZES_OF:
        everyone = [b for _, s, b in pop if s == so]
        g_all = group(everyone, f"{so}|all")
        if g_all:
            groups.append({"sizesOf": so, "label": SIZES_OF[so], "region": None, "regionLabel": "All India", **g_all})
        for r in REGIONS:
            g_r = group([b for rr, s, b in pop if s == so and rr == r], f"{so}|{r}")
            if g_r:
                groups.append({"sizesOf": so, "label": SIZES_OF[so], "region": r, "regionLabel": REGIONS[r], **g_r})
    return jsonify({"groups": groups, "minGroup": MIN_GROUP, "minMedian": MIN_MEDIAN, "epsilon": EPSILON, "month": period(),
                    "standardSizes": [{"size": s[0], "chest": s[1], "waist": s[2], "hip": s[3]} for s in fitlib.STANDARD_BODY_SIZES]})


def _chart_hash(category: str, style: str, sizes_of: str | None, chart: list) -> str:
    """Two products with the same chart (and category, fit and audience) are one question."""
    rows = sorted((label, sorted((k, round(float(v), 1)) for k, v in vals.items() if v is not None)) for label, vals in chart)
    return hashlib.sha256(json.dumps([category, style, sizes_of or "all", rows]).encode()).hexdigest()


def _public_total(sizes_of: str | None) -> int:
    """Head count from the published All-India groups: already public, so free to reuse."""
    pop = population()
    total = 0
    for so in ([sizes_of] if sizes_of else list(SIZES_OF)):
        n = sum(noisy_sizes([b for _, s, b in pop if s == so], f"{so}|all").values())
        total += n if n >= MIN_GROUP else 0           # a hidden group adds nobody
    return total


@bp.get("/brand/size-report")
@login_required
def brand_report():
    """Where this brand's charts miss: for each product, the share of opted-in people with a good
    fit (green) in some size, and how many are too small or too big for the whole chart."""
    b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == g.user.id))
    if not b:
        raise ApiError(404, "no_brand", "Set up your brand first.")
    from .billing import require_feature
    require_feature(b, "size_report")
    sizes_of = request.args.get("sizesOf") or None
    if sizes_of and sizes_of not in SIZES_OF:
        raise ApiError(422, "invalid_input", "sizesOf is women or men.")
    n_public = _public_total(sizes_of)
    base = {"minGroup": BRAND_MIN, "chartsPerMonth": BRAND_CHARTS, "epsilon": BRAND_EPSILON, "month": period()}
    if n_public < BRAND_MIN:
        return jsonify({**base, "enough": False, "products": []})
    bodies = [body for _, _, body in population(sizes_of=sizes_of)]
    products = SessionLocal.scalars(select(Product).where(Product.brand_id == b.id, Product.active.is_(True)).order_by(Product.id)).all()
    by_product: dict[int, list] = {}
    for s in SessionLocal.scalars(select(ProductSize).where(ProductSize.product_id.in_([p.id for p in products]))):
        by_product.setdefault(s.product_id, []).append(s)

    # the month's budget: charts already analysed, plus new ones while there is room
    month = period()
    spent = set(SessionLocal.scalars(select(SizeReportChart.chart_hash).where(SizeReportChart.brand_id == b.id, SizeReportChart.period == month)))
    scale = BRAND_CHARTS / BRAND_EPSILON
    results: dict[str, dict] = {}
    out = []
    for p in products[:200]:
        chart = [(s.label, s.values()) for s in sorted(by_product.get(p.id, []), key=lambda s: s.position)]
        if not chart:
            continue
        h = _chart_hash(p.category, p.fit_style, sizes_of, chart)
        if h not in spent:
            if len(spent) >= BRAND_CHARTS:
                out.append({"sku": p.sku, "name": p.name, "analysed": False})
                continue
            SessionLocal.add(SizeReportChart(brand_id=b.id, period=month, chart_hash=h))
            SessionLocal.commit()
            spent.add(h)
        if h not in results:
            green = small = big = 0
            for body in bodies:
                best, fits = fitlib.recommend(body, chart, p.category, p.fit_style)
                if best and best.verdict == "green":
                    green += 1
                elif fits and all(any(z.status == "snug" for z in f.zones) for f in fits):
                    big += 1                      # bigger than the biggest size
                elif fits and all(any(z.status == "relaxed" for z in f.zones) and not any(z.status == "snug" for z in f.zones) for f in fits):
                    small += 1
            rng = _rng(f"brand{b.id}|{h}", None)       # same chart, same month: same noise
            noisy3 = [max(0.0, c + rng.laplace(0, scale)) for c in (green, big, small)]
            results[h] = {k: round(min(100.0, 100 * v / n_public), 1) for k, v in zip(("goodFit", "tooBigForChart", "tooSmallForChart"), noisy3)}
        out.append({"sku": p.sku, "name": p.name, "analysed": True, **results[h]})
    return jsonify({**base, "enough": True, "people": int(round(n_public, -1)), "chartsUsed": len(spent), "products": out})
