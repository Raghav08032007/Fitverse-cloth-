"""Phase 14 routes: what a brand's returns taught FitVerse (and the brand's say over it), the Size
Translator ("I wear M in Brand A: what's my size here?"), and a shopper's own list of sizes they
wear.

The Size Translator works through the body: the shopper's size in brand A, read against A's own
charts (with anything learned about how A really fits), gives the body that size suits; that body
is then sized against brand B like a normal Fit Check. Once enough shoppers have saved sizes in
both brands, what they actually wear is blended in (the chart counts as 4 shoppers), so it learns.
"""

from __future__ import annotations

from collections import Counter
from statistics import median

from flask import Blueprint, g, jsonify, request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, select

from . import fit as fitlib
from . import brandcharts, fitlearn
from .auth import login_required
from .db import SessionLocal
from .errors import ApiError
from .extensions import limiter
from .models import Brand, FitAdjustment, FitOptOut, Product, ProductSize, StoreEvent, WornSize

bp = Blueprint("sizes", __name__)

CHART_WEIGHT = 4            # the chart's answer counts as this many shoppers
MIN_SHOPPERS = 5            # fewer pairs than this are used but never shown as a count
BODY_KEYS = ("chest", "waist", "hip", "shoulder", "sleeve", "inseam")
STANDARD = {label: dict(zip(BODY_KEYS, vals)) for label, *vals in fitlib.STANDARD_BODY_SIZES}
STANDARD_ORDER = [label for label, *_ in fitlib.STANDARD_BODY_SIZES]


def family(category: str) -> str:
    return "bottoms" if category in fitlearn.BOTTOMS else "tops"


def _json() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(415, "invalid_input", "Send JSON.")
    return data


# ------------------------------------------------------------------ the brand's side

def _my_brand() -> Brand:
    from .stores import _my_brand as mine
    return mine()


def _row_out(r: FitAdjustment, names: dict[int, str], off: set) -> dict:
    return {"category": r.category, "categoryLabel": fitlib.CATEGORY_LABEL.get(r.category, r.category),
            "productId": r.product_id, "productName": names.get(r.product_id) if r.product_id else None,
            "zones": r.zones, "applied": r.delta_cm, "estimate": r.estimate_cm, "low": r.low_cm, "high": r.high_cm,
            "items": r.items, "smaller": r.smaller, "bigger": r.bigger, "since": r.valid_from.isoformat() + "Z",
            "optedOut": (r.category, r.product_id or 0, r.zones) in off}


def learning_page(b: Brand) -> dict:
    rows = list(SessionLocal.scalars(select(FitAdjustment).where(FitAdjustment.brand_id == b.id).order_by(FitAdjustment.valid_from.desc())))
    names = {p.id: p.name for p in SessionLocal.scalars(select(Product).where(Product.brand_id == b.id))}
    off = {(o.category, o.product_key, o.zones) for o in SessionLocal.scalars(select(FitOptOut).where(FitOptOut.brand_id == b.id))}
    current = [r for r in rows if r.valid_to is None]
    current.sort(key=lambda r: (r.category, r.product_id or 0, r.zones))
    changes = [r for r in rows if r.delta_cm or r.valid_to][:12]
    return {"enabled": b.fit_learning, "sizeReference": b.size_reference, "minItems": fitlearn.MIN_ITEMS,
            "current": [_row_out(r, names, off) for r in current],
            "changes": [_row_out(r, names, off) | {"until": r.valid_to.isoformat() + "Z" if r.valid_to else None} for r in changes]}


@bp.get("/brand/fit-learning")
@login_required
def get_learning():
    return jsonify(learning_page(_my_brand()))


@bp.post("/brand/fit-learning/run")
@login_required
@limiter.limit("20 per hour")
def run_learning():
    b = _my_brand()
    fitlearn.learn_brand(b)
    return jsonify(learning_page(b))


class LearnSettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool | None = None
    sizeReference: bool | None = None


@bp.put("/brand/fit-learning/settings")
@login_required
def learning_settings():
    b = _my_brand()
    body = LearnSettingsIn.model_validate(_json())
    if body.enabled is not None:
        b.fit_learning = body.enabled
    if body.sizeReference is not None:
        b.size_reference = body.sizeReference
    SessionLocal.commit()
    return jsonify(learning_page(b))


class OptOutIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category: str = Field(pattern="^[a-z]{2,20}$")
    productId: int | None = None
    zones: str = Field(pattern="^(round|length)$")
    off: bool


@bp.put("/brand/fit-learning/optout")
@login_required
def learning_optout():
    b = _my_brand()
    body = OptOutIn.model_validate(_json())
    if body.productId:
        p = SessionLocal.get(Product, body.productId)
        if not p or p.brand_id != b.id:
            raise ApiError(404, "not_found", "Product not found.")
    key = body.productId or 0
    SessionLocal.execute(delete(FitOptOut).where(FitOptOut.brand_id == b.id, FitOptOut.category == body.category,
                                                 FitOptOut.product_key == key, FitOptOut.zones == body.zones))
    if body.off:
        SessionLocal.add(FitOptOut(brand_id=b.id, category=body.category, product_key=key, zones=body.zones))
    SessionLocal.commit()
    return jsonify(learning_page(b))


# ------------------------------------------------------------------ Size Translator

def _charts(products: list[Product]) -> dict[int, list[tuple[str, dict]]]:
    out: dict[int, list[tuple[str, dict]]] = {}
    if not products:
        return out
    for s in SessionLocal.scalars(select(ProductSize).where(ProductSize.product_id.in_([p.id for p in products])).order_by(ProductSize.position)):
        out.setdefault(s.product_id, []).append((s.label, s.values()))
    return out


def _labels_in_order(charts: list[list[tuple[str, dict]]]) -> list[str]:
    seen: dict[str, list[int]] = {}
    for chart in charts:
        for i, (label, _) in enumerate(chart):
            seen.setdefault(label.upper(), []).append(i)
    return sorted(seen, key=lambda k: (median(seen[k]), k))


def reference_brands() -> list[dict]:
    brands = list(SessionLocal.scalars(select(Brand).where(Brand.size_reference.is_(True), Brand.paused_at.is_(None)).order_by(Brand.name)))
    if not brands:
        return []
    products = list(SessionLocal.scalars(select(Product).where(Product.brand_id.in_([b.id for b in brands]), Product.active.is_(True))))
    charts = _charts(products)
    out = []
    for b in brands:
        cats: dict[str, list[list]] = {}
        for p in products:
            if p.brand_id == b.id and charts.get(p.id):
                cats.setdefault(p.category, []).append(charts[p.id])
        if cats:
            out.append({"slug": b.slug, "name": b.name,
                        "categories": [{"category": c, "label": fitlib.CATEGORY_LABEL.get(c, c), "sizes": _labels_in_order(v)}
                                       for c, v in sorted(cats.items())]})
    return out


def body_from_size(charts: list[tuple[list[tuple[str, dict]], str, dict]], size: str, category: str, fit: str = "good") -> dict:
    """The body a size suits, from one or more of a brand's charts (chart, fit style, learned offsets).
    fit: how the size feels to the shopper (small = tight on them, so they're bigger than it suits)."""
    per_zone: dict[str, list[float]] = {}
    steps: list[float] = []
    for chart, style, offsets in charts:
        labels = [lab.upper() for lab, _ in chart]
        if size.upper() not in labels:
            continue
        i = labels.index(size.upper())
        g = fitlearn.apply(chart[i][1], offsets)
        for zone, (lo, hi) in fitlib.ranges(category, style).items():
            if g.get(zone) is not None:
                per_zone.setdefault(zone, []).append(g[zone] - (lo + hi) / 2)
        main = "waist" if category in fitlearn.BOTTOMS else "chest"
        vals = [v.get(main) for _, v in chart if v.get(main) is not None]
        steps += [abs(b - a) for a, b in zip(vals, vals[1:]) if b != a]
    body = {z: round(median(v), 1) for z, v in per_zone.items()}
    if fit in ("small", "large") and body:
        # "M is tight on me": somewhere between M and L, nearer L (a half size would land on the line)
        shift = (median(steps) * 0.75 if steps else 4.5) * (1 if fit == "small" else -1)
        for z in fitlearn.ROUND:
            if z in body:
                body[z] = round(body[z] + shift, 1)
    return body


def standard_body(size: str, fit: str = "good") -> dict:
    body = dict(STANDARD.get(size.upper(), {}))
    if body and fit in ("small", "large"):
        for z in fitlearn.ROUND:
            body[z] += 4.5 if fit == "small" else -4.5
    return body


def size_in(body: dict, chart: list[tuple[str, dict]], category: str, style: str, offsets: dict) -> tuple[str | None, str | None]:
    """The best size for the body, and the size next to it if the answer is close (±1.5 cm)."""
    sized = [(lab, fitlearn.apply(v, offsets)) for lab, v in chart]
    best, _ = fitlib.recommend(body, sized, category, style)
    if not best:
        return None, None
    alt = None
    for d in (-1.5, 1.5):
        nb = {k: (v + d if k in fitlearn.ROUND else v) for k, v in body.items()}
        other, _ = fitlib.recommend(nb, sized, category, style)
        if other and other.label != best.label:
            alt = other.label
    return best.label, alt


def shopper_pairs(src_key: int, src_cat: str, size: str, dst_brand_id: int, dst_cat: str) -> Counter:
    """What shoppers who wear `size` at the source (and say it fits) wear at the target brand."""
    users = {w.user_id for w in SessionLocal.scalars(select(WornSize).where(
        WornSize.brand_key == src_key, WornSize.size_label == size.upper(), WornSize.fit == "good")) if family(w.category) == family(src_cat)}
    if not users:
        return Counter()
    rows = SessionLocal.scalars(select(WornSize).where(WornSize.brand_key == dst_brand_id, WornSize.fit == "good", WornSize.user_id.in_(users)))
    return Counter(w.size_label for w in rows if family(w.category) == family(dst_cat))


def blend(chart_answer: str | None, pairs: Counter, allowed: list[str]) -> tuple[str | None, int]:
    votes = Counter({k: v for k, v in pairs.items() if k in allowed})
    n = sum(votes.values())
    if chart_answer:
        votes[chart_answer] += CHART_WEIGHT
    if not votes:
        return None, 0
    top = max(votes.values())
    winners = [k for k, v in votes.items() if v == top]
    return (chart_answer if chart_answer in winners else winners[0]), n


class FromIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    brand: str = Field(min_length=1, max_length=60)        # a brand slug, or "standard"
    category: str = Field(default="kurta", pattern="^[a-z]{2,20}$")
    size: str = Field(min_length=1, max_length=12)
    fit: str = Field(default="good", pattern="^(good|small|large)$")

    @field_validator("size")
    @classmethod
    def _up(cls, v: str) -> str:
        return v.strip().upper()


class ToIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    brand: str = Field(min_length=1, max_length=60)
    sku: str | None = Field(default=None, max_length=60)
    category: str | None = Field(default=None, pattern="^[a-z]{2,20}$")


class TranslateIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    from_: FromIn = Field(alias="from")
    to: ToIn


def _brand(slug: str, reference: bool = False) -> Brand:
    b = SessionLocal.scalar(select(Brand).where(Brand.slug == slug))
    if not b or b.paused_at or (reference and not b.size_reference):
        raise ApiError(404, "not_found", "We don't know that brand's sizes.")
    return b


def translate(src: FromIn, dst: ToIn, record: bool = True) -> dict:
    # the body the shopper's known size suits
    src_chart = brandcharts.from_slug(src.brand)
    if src.brand == "standard":
        src_key, src_cat, body = 0, src.category, standard_body(src.size, src.fit)
    elif src_chart is not None:                      # a brand's published chart (Phase 17)
        src_cat = src_chart.category
        body = body_from_size([(brandcharts.garment_chart(src_chart), "regular", {})], src.size, src_cat, src.fit)
        src_key = brandcharts.key(src_chart)
    else:
        sb = _brand(src.brand, reference=True)
        prods = list(SessionLocal.scalars(select(Product).where(Product.brand_id == sb.id, Product.category == src.category, Product.active.is_(True))))
        charts = _charts(prods)
        body = body_from_size([(charts[p.id], p.fit_style, fitlearn.offsets_for(p, sb)) for p in prods if charts.get(p.id)],
                              src.size, src.category, src.fit)
        src_key, src_cat = sb.id, src.category
    if not body:
        raise ApiError(422, "invalid_input", "We don't know that size there. Pick one from the list.", {"size": "Not in that brand's charts."})
    dst_chart = brandcharts.from_slug(dst.brand)
    if dst_chart is not None:
        return _to_published(body, dst_chart, src_key, src_cat, src.size)
    # the target: one product, or the brand's products in a category
    tb = _brand(dst.brand)
    q = select(Product).where(Product.brand_id == tb.id, Product.active.is_(True))
    if dst.sku:
        q = q.where(Product.sku == dst.sku)
    elif dst.category:
        q = q.where(Product.category == dst.category)
    else:
        raise ApiError(422, "invalid_input", "Say which product or category to size.", {"to": "Give a sku or a category."})
    prods = list(SessionLocal.scalars(q))
    charts = _charts(prods)
    prods = [p for p in prods if charts.get(p.id)]
    if not prods:
        raise ApiError(404, "not_found", "That product has no size chart yet.")
    answers, alts = Counter(), Counter()
    for p in prods:
        best, alt = size_in(body, charts[p.id], p.category, p.fit_style, fitlearn.offsets_for(p, tb))
        if best:
            answers[best] += 1
        if alt:
            alts[alt] += 1
    if not answers:
        raise ApiError(409, "not_comparable", "Those two kinds of garment have no measurements in common.")
    chart_answer = answers.most_common(1)[0][0]
    allowed = _labels_in_order([charts[p.id] for p in prods])
    size, n = blend(chart_answer, shopper_pairs(src_key, src_cat, src.size, tb.id, prods[0].category), allowed)
    alt = alts.most_common(1)[0][0] if alts else None
    if alt == size:
        alt = None
    if record:
        SessionLocal.add(StoreEvent(brand_id=tb.id, product_id=prods[0].id if dst.sku else None, kind="translate",
                                    source="widget" if request.args.get("src") == "widget" else "link", size_label=size,
                                    detail=f"from {src.brand}"[:120]))
        SessionLocal.commit()
    return {"size": size, "sure": alt is None, "alternative": alt, "chartSize": chart_answer,
            "shoppers": n if n >= MIN_SHOPPERS else None, "brand": tb.name, "category": prods[0].category,
            "product": prods[0].name if dst.sku else None, "basis": "garment"}


def _to_published(body: dict, chart, src_key: int, src_cat: str, src_size: str) -> dict:
    """Sizing against a brand's published chart (it isn't on FitVerse, so nothing is recorded for it)."""
    from .models import ChartBrand
    best, alt = brandcharts.pick(body, brandcharts.garment_chart(chart), chart.category)
    if not best:
        raise ApiError(409, "not_comparable", "Those two kinds of garment have no measurements in common.")
    size, n = blend(best, shopper_pairs(src_key, src_cat, src_size, brandcharts.key(chart), chart.category), brandcharts.labels(chart))
    brand = SessionLocal.get(ChartBrand, chart.brand_id)
    return {"size": size, "sure": alt is None or alt == size, "alternative": alt if alt != size else None, "chartSize": best,
            "shoppers": n if n >= MIN_SHOPPERS else None, "brand": brand.name, "category": chart.category, "product": None,
            "basis": "published", "chartTitle": chart.title, "source": chart.source_url,
            "copiedOn": chart.copied_on.isoformat() + "Z"}


@bp.get("/size-translator/brands")
@limiter.limit("120 per minute")
def translator_brands():
    published = [{"slug": brandcharts.slug(c), "name": f"{b.name} · {c.title}", "published": True, "source": c.source_url,
                  "categories": [{"category": c.category, "label": fitlib.CATEGORY_LABEL.get(c.category, c.category), "sizes": brandcharts.labels(c)}]}
                 for c, b in brandcharts.live_charts()]
    return jsonify({"brands": reference_brands() + published,
                    "standard": {"categories": [{"category": c, "label": fitlib.CATEGORY_LABEL[c], "sizes": STANDARD_ORDER}
                                                for c in fitlib.CATEGORIES]}})


@bp.post("/size-translator")
@limiter.limit("60 per minute")
def translator():
    body = TranslateIn.model_validate(_json())
    return jsonify(translate(body.from_, body.to))


# ------------------------------------------------------------------ my sizes

class WornIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    brand: str = Field(min_length=1, max_length=60)
    category: str = Field(pattern="^[a-z]{2,20}$")
    size: str = Field(min_length=1, max_length=12)
    fit: str = Field(default="good", pattern="^(good|small|large)$")

    @field_validator("size")
    @classmethod
    def _up(cls, v: str) -> str:
        return v.strip().upper()


def _worn_out(w: WornSize, names: dict[int, tuple[str, str]]) -> dict:
    name, slug = names.get(w.brand_key, ("Standard sizes", "standard") if w.brand_key == 0 else ("", ""))
    return {"id": w.id, "brand": slug, "brandName": name, "category": w.category,
            "categoryLabel": fitlib.CATEGORY_LABEL.get(w.category, w.category), "size": w.size_label, "fit": w.fit}


def _my_sizes() -> list[dict]:
    rows = list(SessionLocal.scalars(select(WornSize).where(WornSize.user_id == g.user.id).order_by(WornSize.updated_at.desc())))
    ids = {w.brand_key for w in rows if w.brand_key}
    names = {b.id: (b.name, b.slug) for b in SessionLocal.scalars(select(Brand).where(Brand.id.in_({i for i in ids if i > 0} or {0})))}
    for c, b in brandcharts.live_charts():
        names[brandcharts.key(c)] = (f"{b.name} · {c.title}", brandcharts.slug(c))
    return [_worn_out(w, names) for w in rows if w.brand_key >= 0 or w.brand_key in names]


@bp.get("/me/sizes")
@login_required
def my_sizes():
    return jsonify({"sizes": _my_sizes()})


@bp.put("/me/sizes")
@login_required
@limiter.limit("60 per hour")
def save_size():
    body = WornIn.model_validate(_json())
    if body.category not in fitlib.CATEGORIES:
        raise ApiError(422, "invalid_input", "Pick a kind of garment from the list.", {"category": "Unknown."})
    chart = brandcharts.from_slug(body.brand)
    if body.brand == "standard":
        brand_id, key = None, 0
        if body.size not in STANDARD:
            raise ApiError(422, "invalid_input", "Pick a standard size from the list.", {"size": "Unknown."})
    elif chart is not None:
        brand_id, key = None, brandcharts.key(chart)
        body.category = chart.category
        if body.size not in brandcharts.labels(chart):
            raise ApiError(422, "invalid_input", "Pick a size from that brand's chart.", {"size": "Unknown."})
    else:
        b = _brand(body.brand)
        brand_id, key = b.id, b.id
    w = SessionLocal.scalar(select(WornSize).where(WornSize.user_id == g.user.id, WornSize.brand_key == key, WornSize.category == body.category))
    if w is None:
        if SessionLocal.query(WornSize).filter(WornSize.user_id == g.user.id).count() >= 50:
            raise ApiError(422, "invalid_input", "That's 50 sizes already. Remove one first.")
        w = WornSize(user_id=g.user.id, brand_id=brand_id, brand_key=key, category=body.category)
        SessionLocal.add(w)
    w.size_label, w.fit = body.size, body.fit
    SessionLocal.commit()
    return jsonify({"sizes": _my_sizes()})


@bp.delete("/me/sizes/<int:wid>")
@login_required
def delete_size(wid: int):
    w = SessionLocal.get(WornSize, wid)
    if not w or w.user_id != g.user.id:
        raise ApiError(404, "not_found", "Not found.")
    SessionLocal.delete(w)
    SessionLocal.commit()
    return "", 204

