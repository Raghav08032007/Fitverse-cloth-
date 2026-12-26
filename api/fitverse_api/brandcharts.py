"""Phase 17 · Your size at brands that aren't on FitVerse.

Brands publish size charts on their own websites. FitVerse staff copy them by hand into the admin
console, exactly as printed (inches or cm, ranges like "32-33", body or garment measurements),
with the page they came from and the date. Nothing is fetched automatically.

How a chart is used. A BODY chart ("best for body bust 34-35") says which body each size is made
for; it becomes garment measurements by adding the middle of the category's comfortable ease, so
a body at the middle of a size's range sits at the middle of that size's comfort range and the
Fit Check engine can size it like any product. A GARMENT chart is used as it is (doubled first if
the brand measured the garment flat).

How it learns. Shoppers can say what they wear at a brand and how it fits ("M, a bit tight"). Those
with a Body Scan tell us how the chart really fits: if many people whose bodies are inside M's
range still find M tight, the garments run smaller than the chart. For one chart, with true offset
d (cm, round zones), a shopper whose chart ease at the main zone is e feels it as
    tight when e + d + noise < low,  loose when e + d + noise > high,  fine otherwise,
noise ~ Normal(0, 2.1) (Body Scan error and personal taste). The posterior of d on a grid, with a
cautious Normal(0, 2) prior and the Phase 14 overdispersion factor, changes the advice only when
the whole 95% range is on one side of zero and the estimate is at least 0.75 cm (half-cm steps, at
most 4 cm), and only after 10 such reports. Shoppers without a Body Scan still help through the
Size Translator's shopper pairs (sizes.py).
"""

from __future__ import annotations

import math
import re
from datetime import datetime

from flask import Blueprint, g, jsonify, request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import func, select

from . import fit as fitlib
from . import fitlearn
from .auth import login_required
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .models import BodyProfile, ChartBrand, PublishedChart, WornSize

bp = Blueprint("brandcharts", __name__)

ZONES = ("chest", "waist", "hip", "shoulder", "sleeve", "inseam")
ROUND = fitlearn.ROUND
ALIASES = {
    "chest": "chest", "bust": "chest", "body bust": "chest", "body chest": "chest",
    "waist": "waist", "body waist": "waist",
    "hip": "hip", "hips": "hip", "seat": "hip", "body hips": "hip",
    "shoulder": "shoulder", "shoulders": "shoulder", "across shoulder": "shoulder",
    "sleeve": "sleeve", "sleeve length": "sleeve",
    "inseam": "inseam", "inside leg": "inseam", "inner leg": "inseam",
}
# What a sane measurement looks like (cm), to catch inches typed as cm and typing slips.
PLAUSIBLE = {"chest": (60, 175), "waist": (45, 170), "hip": (60, 185), "shoulder": (28, 62), "sleeve": (15, 95), "inseam": (45, 105)}
FRACTION = {"¼": 0.25, "½": 0.5, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125}
IN = 2.54

MIN_REPORTS = 10            # Body Scan reports on one chart before it can learn
SIGMA = 2.1                 # cm: Body Scan error (1.5) and personal taste (1.5) together
PRIOR_SD = 2.0
GRID = fitlearn.GRID


def _iso(d):
    return d.isoformat() + "Z" if d else None


# ------------------------------------------------------------------ reading a chart as printed

def _number(s: str) -> float | None:
    s = s.strip()
    for sym, v in FRACTION.items():
        if sym in s:
            head = s.replace(sym, "").strip()
            try:
                return (float(head) if head else 0.0) + v
            except ValueError:
                return None
    m = re.fullmatch(r"(\d+)\s+(\d)/(\d)", s)                 # "36 1/2"
    if m:
        return int(m.group(1)) + int(m.group(2)) / int(m.group(3))
    try:
        return float(s)
    except ValueError:
        return None


def parse_value(raw, unit: str) -> tuple[float, float, float] | None:
    """A printed cell ("32-33", "30¾", 87, "36 1/2") as (middle, low, high) in cm."""
    if raw is None:
        return None
    s = str(raw).strip().replace("–", "-").replace("—", "-").replace(" to ", "-")
    s = re.sub(r"(cm|in|inches|\")$", "", s).strip()
    if not s:
        return None
    parts = [p for p in re.split(r"\s*-\s*", s) if p]
    nums = [_number(p) for p in parts]
    if not nums or any(n is None for n in nums) or len(nums) > 2:
        return None
    lo, hi = (nums[0], nums[-1])
    if hi < lo:
        return None
    k = IN if unit == "in" else 1.0
    return round((lo + hi) / 2 * k, 1), round(lo * k, 1), round(hi * k, 1)


def column(name: str) -> str | None:
    key = re.sub(r"\s*\((cm|in|inches)\)\s*$", "", name.strip().lower())
    key = re.sub(r"^(best for |to fit )", "", key)
    return ALIASES.get(key)


def normalise(rows: list[dict], unit: str, measure: str, flat: bool, category: str) -> tuple[list[dict], list[str], list[str]]:
    """Rows as printed → sizes in cm (middle of each range), with problems (refuse) and warnings."""
    problems: list[str] = []
    warnings: list[str] = []
    if category not in fitlib.CATEGORIES:
        return [], [f"Unknown kind of garment: {category}."], []
    used = set(fitlib.ranges(category))
    sizes: list[dict] = []
    seen: set[str] = set()
    for i, row in enumerate(rows, 1):
        label = str(row.get("label", "")).strip().upper()
        if not label:
            problems.append(f"Row {i} has no size label.")
            continue
        if label in seen:
            problems.append(f"Size {label} is in the chart twice.")
        seen.add(label)
        out = {"label": label}
        for col, raw in row.items():
            if col == "label" or raw in (None, ""):
                continue
            zone = column(col)
            if zone is None:
                continue                                        # columns we don't size by (length, neck…)
            v = parse_value(raw, unit)
            if v is None:
                problems.append(f"Size {label}: can't read {col} “{raw}”.")
                continue
            mid, lo, hi = v
            if flat and measure == "garment" and zone in ROUND:
                mid, lo, hi = mid * 2, lo * 2, hi * 2
            a, b = PLAUSIBLE[zone]
            if not a <= mid <= b:
                problems.append(f"Size {label}: {zone} {mid:g} cm looks wrong (expected {a}–{b} cm). Check the unit.")
            out[zone] = round(mid, 1)
        if not any(z in out for z in used):
            problems.append(f"Size {label} has none of the measurements a {fitlib.CATEGORY_LABEL[category].lower()} is sized by.")
        sizes.append(out)
    if len(sizes) < 2:
        problems.append("A chart needs at least two sizes.")
    for zone in ZONES:                                          # a number left out of one size, not the whole column
        have = [s for s in sizes if zone in s]
        if have and len(have) < len(sizes) and zone in used:
            missing = ", ".join(s["label"] for s in sizes if zone not in s)
            problems.append(f"Size {missing} has no {zone} measurement but the other sizes do. Copy it from the page.")
    main = "waist" if category in fitlearn.BOTTOMS else "chest"
    if main not in used or not all(main in s for s in sizes):
        main = next((z for z in ("chest", "waist", "hip") if z in used and all(z in s for s in sizes)), None)
    if main:
        vals = [s[main] for s in sizes]
        for a, b, s in zip(vals, vals[1:], sizes[1:]):
            if b < a:
                problems.append(f"{main.capitalize()} gets smaller at size {s['label']}: the sizes must go smallest to largest.")
            elif b == a:
                warnings.append(f"{main.capitalize()} is the same for size {s['label']} as the size before; check the page.")
    else:
        problems.append("Every size needs the same main measurement (chest, waist or hip).")
    return sizes, problems, warnings


def garment_chart(chart: PublishedChart, learned: bool = True) -> list[tuple[str, dict]]:
    """The chart as garment measurements the Fit Check engine sizes against."""
    rg = fitlib.ranges(chart.category)
    out = []
    for s in chart.sizes:
        gmt = {}
        for zone, (lo, hi) in rg.items():
            v = s.get(zone)
            if v is None:
                continue
            gmt[zone] = v + (lo + hi) / 2 if chart.measure == "body" else v
            if learned and zone in ROUND:
                gmt[zone] += chart.learned_cm
            gmt[zone] = round(gmt[zone], 1)
        out.append((s["label"], gmt))
    return out


def labels(chart: PublishedChart) -> list[str]:
    return [s["label"] for s in chart.sizes]


def key(chart: PublishedChart) -> int:
    """Its brand_key in worn_sizes (negative, so it never clashes with a FitVerse brand id)."""
    return -chart.id


def slug(chart: PublishedChart) -> str:
    return f"pub:{chart.id}"


def from_slug(s: str, live_only: bool = True) -> PublishedChart | None:
    m = re.fullmatch(r"pub:(\d{1,9})", s or "")
    if not m:
        return None
    c = SessionLocal.get(PublishedChart, int(m.group(1)))
    if c is None or (live_only and c.status != "live"):
        raise ApiError(404, "not_found", "We don't know that brand's sizes.")
    return c


def body_of(prof: BodyProfile | None) -> dict:
    if not prof:
        return {}
    return {f: getattr(prof, f) for f in ZONES if getattr(prof, f)}


def _centred(body: dict, sized: list[tuple[str, dict]], category: str):
    """Fit Check's choice, but when several sizes fit equally well (a comfort range wider than the step
    between sizes, common on body charts), the one the body sits nearest the middle of."""
    rg = fitlib.ranges(category)
    fits = [f for f in (fitlib.fit_size(body, g, category, "regular", lab) for lab, g in sized) if f.zones]
    if not fits:
        return None, []
    least = min(f.misfit for f in fits)
    tied = [f for f in fits if f.misfit - least < 0.01]
    best = min(tied, key=lambda f: sum(abs(z.ease - sum(rg[z.zone]) / 2) for z in f.zones if z.zone in ROUND or z.zone == "shoulder"))
    return best, fits


def pick(body: dict, sized: list[tuple[str, dict]], category: str) -> tuple[str | None, str | None]:
    """The best size, and the size next to it if the body is within 1.5 cm of the line between them."""
    best, _ = _centred(body, sized, category)
    if not best:
        return None, None
    alt = None
    for d in (-1.5, 1.5):
        other, _ = _centred({k: (v + d if k in ROUND else v) for k, v in body.items()}, sized, category)
        if other and other.label != best.label:
            alt = other.label
    return best.label, alt


def size_for(body: dict, chart: PublishedChart) -> dict | None:
    """The shopper's size in a published chart: best, the size next to it if close, and how it fits."""
    sized = garment_chart(chart)
    best, fits = _centred(body, sized, chart.category)
    if not best:
        return None
    _, alt = pick(body, sized, chart.category)
    outcome = fitlib.outcome(best, fits)
    return {"size": best.label, "alternative": alt if alt != best.label else None, "verdict": best.verdict,
            "outside": outcome.split(":")[1] if outcome.startswith("red:") and outcome != "red:between" else None,
            "zones": [{"zone": z.zone, "status": z.status} for z in best.zones]}


# ------------------------------------------------------------------ learning from shoppers' reports

def _phi(x: float) -> float:
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def learn(reports: list[tuple[float, float, float, str]]) -> dict:
    """reports: (chart ease at the main zone, comfort low, comfort high, fit good|small|large).
    Returns the estimate, its 95% range and the offset to apply (0 when not sure enough)."""
    logpost = []
    for d in GRID:
        lp = -0.5 * (d / PRIOR_SD) ** 2
        ll = 0.0
        for e, lo, hi, felt in reports:
            p_small = _phi((lo - (e + d)) / SIGMA)
            p_large = 1 - _phi((hi - (e + d)) / SIGMA)
            p = p_small if felt == "small" else p_large if felt == "large" else max(1 - p_small - p_large, 0.0)
            ll += math.log(max(p, 1e-12))
        logpost.append(lp + ll / fitlearn.OVERDISPERSION)
    top = max(logpost)
    w = [math.exp(v - top) for v in logpost]
    total = sum(w)
    w = [x / total for x in w]
    est = sum(d * x for d, x in zip(GRID, w))
    acc, low, high = 0.0, GRID[0], GRID[-1]
    for d, x in zip(GRID, w):
        acc += x
        if acc >= 0.025 and low == GRID[0]:
            low = d
        if acc >= 0.975:
            high = d
            break
    applied = 0.0
    if len(reports) >= MIN_REPORTS and (low > 0 or high < 0) and abs(est) >= fitlearn.MIN_CHANGE_CM:
        applied = max(-fitlearn.MAX_CM, min(fitlearn.MAX_CM, round(est * 2) / 2))
    return {"estimate": round(est, 2), "low": round(low, 2), "high": round(high, 2), "applied": applied, "reports": len(reports)}


def reports_for(chart: PublishedChart) -> list[tuple[float, float, float, str]]:
    """Each Body Scan shopper's report on this chart, as (chart ease at the main zone, comfort range, fit)."""
    rows = list(SessionLocal.scalars(select(WornSize).where(WornSize.brand_key == key(chart))))
    if not rows:
        return []
    users = [w.user_id for w in rows]
    latest = dict(SessionLocal.execute(select(BodyProfile.user_id, func.max(BodyProfile.id))
                                       .where(BodyProfile.user_id.in_(users)).group_by(BodyProfile.user_id)).all())
    profiles = {p.user_id: p for p in SessionLocal.scalars(select(BodyProfile).where(BodyProfile.id.in_(latest.values() or [0])))}
    sized = dict(garment_chart(chart, learned=False))
    rg = fitlib.ranges(chart.category)
    out = []
    for w in rows:
        body = body_of(profiles.get(w.user_id))
        gmt = sized.get(w.size_label)
        if not body or not gmt:
            continue
        main = "waist" if chart.category in fitlearn.BOTTOMS else "chest"
        if main not in gmt or main not in body:
            main = next((z for z in ROUND if z in gmt and z in body and z in rg), None)
            if not main:
                continue
        lo, hi = rg[main]
        out.append((gmt[main] - body[main], lo, hi, w.fit))
    return out


def learn_chart(chart: PublishedChart, now: datetime | None = None) -> dict:
    res = learn(reports_for(chart))
    chart.learned_cm = res["applied"]
    chart.learned_estimate, chart.learned_low, chart.learned_high = res["estimate"], res["low"], res["high"]
    chart.learned_reports, chart.learned_at = res["reports"], now or utcnow()
    return res


def learn_all(now: datetime | None = None) -> dict:
    out = {}
    for c in SessionLocal.scalars(select(PublishedChart).where(PublishedChart.status == "live")):
        out[slug(c)] = learn_chart(c, now)
    SessionLocal.commit()
    return out


def seed(path: str | None = None, entered_by: str = "FitVerse staff (charts copied for Phase 17)") -> dict:
    """Load the hand-copied charts in data/published_charts.json. Charts already there (same brand
    and title) are left alone, so running it twice changes nothing."""
    import json
    from pathlib import Path
    data = json.loads(Path(path or Path(__file__).parent / "data" / "published_charts.json").read_text(encoding="utf-8"))
    added, kept = [], []
    for ch in data["charts"]:
        bslug = re.sub(r"[^a-z0-9]+", "-", ch["brand"].lower()).strip("-")
        brand = SessionLocal.scalar(select(ChartBrand).where(ChartBrand.slug == bslug))
        if brand is None:
            brand = ChartBrand(slug=bslug, name=ch["brand"], website=ch.get("website"))
            SessionLocal.add(brand)
            SessionLocal.flush()
        if SessionLocal.scalar(select(PublishedChart).where(PublishedChart.brand_id == brand.id, PublishedChart.title == ch["title"])):
            kept.append(f"{ch['brand']} · {ch['title']}")
            continue
        sizes, problems, _ = normalise(ch["rows"], ch["unit"], ch["measure"], ch.get("flat", False), ch["category"])
        if problems:
            raise ValueError(f"{ch['brand']} {ch['title']}: {problems}")
        SessionLocal.add(PublishedChart(brand_id=brand.id, title=ch["title"], category=ch["category"], audience=ch["audience"],
                                        measure=ch["measure"], unit=ch["unit"], flat=ch.get("flat", False), rows=ch["rows"], sizes=sizes,
                                        fit_note=ch.get("fitNote"), source_url=ch["source"],
                                        copied_on=datetime.fromisoformat(data["copiedOn"]), entered_by=entered_by, status="live"))
        added.append(f"{ch['brand']} · {ch['title']}")
    SessionLocal.commit()
    return {"added": added, "alreadyThere": kept}


# ------------------------------------------------------------------ for shoppers

def chart_out(c: PublishedChart, brand: ChartBrand) -> dict:
    return {"id": c.id, "slug": slug(c), "brand": brand.name, "title": c.title, "category": c.category,
            "categoryLabel": fitlib.CATEGORY_LABEL.get(c.category, c.category), "audience": c.audience,
            "measure": c.measure, "sizes": labels(c), "source": c.source_url, "copiedOn": _iso(c.copied_on),
            "fitNote": c.fit_note, "learned": bool(c.learned_cm)}


def live_charts() -> list[tuple[PublishedChart, ChartBrand]]:
    return list(SessionLocal.execute(select(PublishedChart, ChartBrand).join(ChartBrand, ChartBrand.id == PublishedChart.brand_id)
                                     .where(PublishedChart.status == "live").order_by(ChartBrand.name, PublishedChart.title)).all())


@bp.get("/brand-charts")
@limiter.limit("120 per minute")
def public_charts():
    return jsonify({"charts": [chart_out(c, b) for c, b in live_charts()]})


@bp.get("/me/brand-sizes")
@login_required
@limiter.limit("60 per minute")
def my_brand_sizes():
    prof = SessionLocal.scalar(select(BodyProfile).where(BodyProfile.user_id == g.user.id).order_by(BodyProfile.id.desc()).limit(1))
    body = body_of(prof)
    mine = {w.brand_key: w for w in SessionLocal.scalars(select(WornSize).where(WornSize.user_id == g.user.id, WornSize.brand_key < 0))}
    out = []
    for c, b in live_charts():
        row = chart_out(c, b)
        row["yours"] = size_for(body, c) if body else None
        w = mine.get(key(c))
        row["reported"] = {"id": w.id, "size": w.size_label, "fit": w.fit} if w else None
        out.append(row)
    return jsonify({"hasBody": bool(body), "charts": out})


# ------------------------------------------------------------------ for FitVerse staff (admin console)

class ChartIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    brandName: str = Field(min_length=2, max_length=80)
    brandWebsite: str | None = Field(default=None, max_length=200)
    title: str = Field(min_length=2, max_length=80)
    category: str = Field(pattern="^[a-z]{2,20}$")
    audience: str = Field(default="all", pattern="^(women|men|all)$")
    measure: str = Field(pattern="^(body|garment)$")
    unit: str = Field(pattern="^(cm|in)$")
    flat: bool = False
    rows: list[dict] = Field(min_length=2, max_length=30)
    fitNote: str | None = Field(default=None, max_length=300)
    sourceUrl: str = Field(min_length=10, max_length=300)
    copiedOn: datetime
    status: str = Field(default="draft", pattern="^(draft|live)$")

    @field_validator("sourceUrl")
    @classmethod
    def _url(cls, v: str) -> str:
        v = v.strip()
        if not re.match(r"^https?://[^\s/]+\.[^\s/]+", v):
            raise ValueError("Paste the address of the page you copied the chart from.")
        return v

    @field_validator("rows")
    @classmethod
    def _rows(cls, v: list[dict]) -> list[dict]:
        clean = []
        for r in v:
            if not isinstance(r, dict) or len(r) > 12:
                raise ValueError("Each row is a size and its measurements.")
            clean.append({str(k)[:30]: (str(x)[:20] if x is not None else None) for k, x in r.items()})
        return clean


def _slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "brand"


def _admin_out(c: PublishedChart, b: ChartBrand, n_reports: int) -> dict:
    return {**chart_out(c, b), "status": c.status, "unit": c.unit, "flat": c.flat, "rows": c.rows, "cm": c.sizes,
            "brandWebsite": b.website, "enteredBy": c.entered_by, "updatedAt": _iso(c.updated_at), "reportsTotal": n_reports,
            "learning": {"applied": c.learned_cm, "estimate": c.learned_estimate, "low": c.learned_low, "high": c.learned_high,
                         "bodyReports": c.learned_reports, "at": _iso(c.learned_at), "needs": MIN_REPORTS}}


def _check(body: ChartIn) -> tuple[list[dict], list[str]]:
    sizes, problems, warnings = normalise(body.rows, body.unit, body.measure, body.flat, body.category)
    if problems:
        raise ApiError(422, "invalid_chart", problems[0], {"rows": " ".join(problems[:5])})
    return sizes, warnings


def _register(app_bp: Blueprint) -> None:
    """Admin routes live on the admin blueprint (same 404-for-everyone-else rule and audit log)."""
    from .admin import admin_required, audit

    @app_bp.get("/admin/brand-charts")
    @admin_required
    def admin_charts():
        counts = dict(SessionLocal.execute(select(WornSize.brand_key, func.count()).where(WornSize.brand_key < 0).group_by(WornSize.brand_key)).all())
        rows = SessionLocal.execute(select(PublishedChart, ChartBrand).join(ChartBrand, ChartBrand.id == PublishedChart.brand_id)
                                    .order_by(ChartBrand.name, PublishedChart.title)).all()
        return jsonify({"charts": [_admin_out(c, b, counts.get(key(c), 0)) for c, b in rows],
                        "categories": [{"category": k, "label": v} for k, v in fitlib.CATEGORY_LABEL.items()]})

    @app_bp.post("/admin/brand-charts/check")
    @admin_required
    @limiter.limit("120 per minute")
    def admin_check():
        data = request.get_json(silent=True) or {}
        try:
            rows, unit, measure = list(data.get("rows") or []), str(data.get("unit") or "cm"), str(data.get("measure") or "body")
            sizes, problems, warnings = normalise(rows, unit, measure, bool(data.get("flat")), str(data.get("category") or ""))
        except (TypeError, AttributeError):
            raise ApiError(422, "invalid_input", "Each row is a size and its measurements.")
        return jsonify({"cm": sizes, "problems": problems, "warnings": warnings})

    def _save(c: PublishedChart | None, body: ChartIn) -> PublishedChart:
        sizes, _ = _check(body)
        bslug = _slugify(body.brandName)
        brand = SessionLocal.scalar(select(ChartBrand).where(ChartBrand.slug == bslug))
        if brand is None:
            brand = ChartBrand(slug=bslug, name=body.brandName.strip(), website=body.brandWebsite)
            SessionLocal.add(brand)
            SessionLocal.flush()
        elif body.brandWebsite:
            brand.website = body.brandWebsite
        new = c is None
        if new:
            c = PublishedChart(entered_by=g.user.email)
            SessionLocal.add(c)
        changed_chart = new or c.rows != body.rows or c.unit != body.unit or c.measure != body.measure or c.category != body.category or c.flat != body.flat
        c.brand_id, c.title, c.category, c.audience = brand.id, body.title.strip(), body.category, body.audience
        c.measure, c.unit, c.flat, c.rows, c.sizes = body.measure, body.unit, body.flat, body.rows, sizes
        c.fit_note, c.source_url, c.copied_on, c.status = body.fitNote, body.sourceUrl, body.copiedOn.replace(tzinfo=None), body.status
        if changed_chart and not new:
            c.learned_cm = 0.0                     # a new chart: what was learned was about the old one
            c.entered_by = g.user.email
        SessionLocal.flush()
        return c

    @app_bp.post("/admin/brand-charts")
    @admin_required
    @limiter.limit("60 per minute")
    def admin_create():
        body = ChartIn.model_validate(request.get_json(silent=True) or {})
        c = _save(None, body)
        audit("add_brand_chart", f"chart:{c.id}", f"{body.brandName} · {body.title} ({body.status}) from {body.sourceUrl}")
        SessionLocal.commit()
        b = SessionLocal.get(ChartBrand, c.brand_id)
        return jsonify({"chart": _admin_out(c, b, 0)}), 201

    @app_bp.put("/admin/brand-charts/<int:cid>")
    @admin_required
    @limiter.limit("60 per minute")
    def admin_update(cid: int):
        c = SessionLocal.get(PublishedChart, cid)
        if c is None:
            raise ApiError(404, "not_found", "Not found.")
        body = ChartIn.model_validate(request.get_json(silent=True) or {})
        before = c.status
        _save(c, body)
        audit("edit_brand_chart", f"chart:{c.id}", f"{body.brandName} · {body.title}: {before} → {body.status}")
        SessionLocal.commit()
        b = SessionLocal.get(ChartBrand, c.brand_id)
        n = SessionLocal.scalar(select(func.count()).select_from(WornSize).where(WornSize.brand_key == key(c))) or 0
        return jsonify({"chart": _admin_out(c, b, n)})

    @app_bp.delete("/admin/brand-charts/<int:cid>")
    @admin_required
    def admin_delete(cid: int):
        c = SessionLocal.get(PublishedChart, cid)
        if c is None:
            raise ApiError(404, "not_found", "Not found.")
        SessionLocal.query(WornSize).filter(WornSize.brand_key == key(c)).delete()   # shoppers' sizes at a chart that's gone
        audit("delete_brand_chart", f"chart:{c.id}", c.title)
        SessionLocal.delete(c)
        SessionLocal.commit()
        return "", 204

    @app_bp.post("/admin/brand-charts/learn")
    @admin_required
    @limiter.limit("10 per minute")
    def admin_learn():
        out = learn_all()
        audit("learn_brand_charts", None, f"{len(out)} charts")
        SessionLocal.commit()
        return jsonify({"results": out})


from .admin import bp as _admin_bp  # noqa: E402  (admin needs nothing from here)

_register(_admin_bp)
