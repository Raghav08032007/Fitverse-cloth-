"""Phase 2 · Fit Check & Stores.

Brand Hub (owners): brand, products with real garment measurements, product photo cut-out,
CSV import, QR Trial Tags, API keys, returns and insights.
Shoppers: public product page, Fit Check against their saved measurements, Fit Verified codes.
Stores: a 2-line widget (publishable key, allowed domains only) and a secret-key API to look
up and redeem Fit Verified codes at the return desk.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import secrets
import string
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlparse

from flask import Blueprint, g, jsonify, request
from flask_cors import cross_origin
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, func, select

from . import fit as fitlib
from . import fitlearn
from . import cache
from .storage import PRODUCTS
from .auth import current_user, login_required
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import SHOP_ADDRESS_LIMIT, limiter, shop_key_or_address
from .measure.geometry import MeasureError
from .models import (GARMENT_FIELDS, ApiKey, BodyProfile, Brand, FitVerification, Product, ProductSize,
                     StoreEvent)

bp = Blueprint("stores", __name__)
MEDIA = Path(__file__).resolve().parents[1] / "media"
MEDIA.mkdir(exist_ok=True)
GARMENT_RANGE = (5, 220)
_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no 0/O/1/I


def _code(n: int) -> str:
    return "".join(secrets.choice(_CODE_ALPHABET) for _ in range(n))


def _slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:40] or "shop"


def _hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def _json() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "bad_request", "Expected a JSON body.")
    return data


def event(brand_id: int, kind: str, product_id: int | None = None, source: str | None = None,
          size: str | None = None, detail: str | None = None, key_id: int | None = None, user_id: int | None = None):
    SessionLocal.add(StoreEvent(brand_id=brand_id, product_id=product_id, kind=kind, source=source,
                                size_label=size, detail=(detail or None) and detail[:120], key_id=key_id, user_id=user_id))


# ------------------------------------------------------------------ schemas

class BrandIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(min_length=2, max_length=80)
    city: str | None = Field(default=None, max_length=60)
    exchangeDays: int = Field(default=15, ge=0, le=90)

    @field_validator("name")
    @classmethod
    def _n(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("Enter your brand or shop name.")
        return v


class SizeIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    label: str = Field(min_length=1, max_length=12)
    chest: float | None = None
    waist: float | None = None
    hip: float | None = None
    shoulder: float | None = None
    sleeve: float | None = None
    length: float | None = None
    inseam: float | None = None

    @field_validator("chest", "waist", "hip", "shoulder", "sleeve", "length", "inseam")
    @classmethod
    def _range(cls, v):
        if v is not None and not GARMENT_RANGE[0] <= v <= GARMENT_RANGE[1]:
            raise ValueError(f"Garment measurements must be between {GARMENT_RANGE[0]} and {GARMENT_RANGE[1]} cm.")
        return v


class ProductIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    sku: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=2, max_length=120)
    category: str
    fitStyle: str = "regular"
    priceInr: int | None = Field(default=None, ge=0, le=10_000_000)
    active: bool = True
    sizes: list[SizeIn] = Field(default_factory=list, max_length=20)

    @field_validator("sku")
    @classmethod
    def _sku(cls, v: str) -> str:
        v = v.strip()
        if not re.fullmatch(r"[A-Za-z0-9._-]+", v):
            raise ValueError("Use letters, numbers, dots, dashes or underscores.")
        return v

    @field_validator("category")
    @classmethod
    def _cat(cls, v: str) -> str:
        if v not in fitlib.CATEGORIES:
            raise ValueError("Choose a category.")
        return v

    @field_validator("fitStyle")
    @classmethod
    def _style(cls, v: str) -> str:
        if v not in fitlib.STYLE_SHIFT:
            raise ValueError("Choose slim, regular or relaxed.")
        return v

    @field_validator("sizes")
    @classmethod
    def _sizes(cls, v: list[SizeIn]) -> list[SizeIn]:
        labels = [s.label.strip().upper() for s in v]
        if len(set(labels)) != len(labels):
            raise ValueError("Each size label can appear once.")
        return v


# ------------------------------------------------------------------ helpers

def _my_brand(required: bool = True) -> Brand | None:
    b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == g.user.id))
    if b is None and required:
        raise ApiError(404, "no_brand", "Create your brand first.")
    return b


def _product_out(p: Product, sizes: list[ProductSize], brand: Brand, full: bool = True) -> dict:
    out = {
        "id": p.id, "sku": p.sku, "name": p.name, "category": p.category,
        "categoryLabel": fitlib.CATEGORY_LABEL[p.category], "fitStyle": p.fit_style, "priceInr": p.price_inr,
        "active": p.active, "tagCode": p.tag_code, "brand": brand.to_public(),
        "image": f"/api/v1/media/{p.image}" if p.image else None, "anchors": p.anchors,
        "sizes": [{"label": s.label, **s.values()} for s in sizes],
        "path": f"/p/{brand.slug}/{p.sku}",
    }
    if not full:
        out.pop("anchors")
    return out


def _sizes_of(p: Product) -> list[ProductSize]:
    return list(SessionLocal.scalars(select(ProductSize).where(ProductSize.product_id == p.id).order_by(ProductSize.position)))


def _set_sizes(p: Product, sizes: list[SizeIn]):
    SessionLocal.execute(delete(ProductSize).where(ProductSize.product_id == p.id))
    for i, s in enumerate(sizes):
        SessionLocal.add(ProductSize(product_id=p.id, position=i, label=s.label.strip().upper(),
                                     **{f: getattr(s, f) for f in GARMENT_FIELDS}))


def _public_product(slug: str, sku: str) -> tuple[Brand, Product]:
    brand = SessionLocal.scalar(select(Brand).where(Brand.slug == slug))
    p = brand and SessionLocal.scalar(select(Product).where(Product.brand_id == brand.id, Product.sku == sku))
    if not brand or not p or not p.active or brand.paused_at:     # a paused brand's pages answer like gone
        raise ApiError(404, "not_found", "We couldn't find that product.")
    return brand, p


def _key_from_header(kind: str = "sk") -> ApiKey | None:
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        return None
    k = SessionLocal.scalar(select(ApiKey).where(ApiKey.key_hash == _hash(auth[7:].strip())))
    if not k or k.revoked_at or k.kind != kind:
        raise ApiError(401, "bad_key", "That API key isn't valid.")
    k.usage += 1
    g.store_key = k                                   # for the shop feed status (shopfeed.py)
    return k


def _origin_allowed(k: ApiKey, origin: str) -> bool:
    host = (urlparse(origin).hostname or "").lower()
    if not host:
        return False
    if k.mode == "test" and host in ("localhost", "127.0.0.1"):
        return True
    for d in k.domains or []:
        d = d.lower().lstrip(".")
        if host == d or host.endswith("." + d):
            return True
    return False


# ------------------------------------------------------------------ Brand Hub

@bp.get("/brand")
@login_required
def my_brand():
    b = _my_brand(required=False)
    return jsonify({"brand": b.to_public() if b else None})


@bp.post("/brand")
@login_required
def create_brand():
    if _my_brand(required=False):
        raise ApiError(409, "brand_exists", "You already have a brand.")
    body = BrandIn.model_validate(_json())
    base = _slugify(body.name)
    slug, n = base, 1
    while SessionLocal.scalar(select(Brand.id).where(Brand.slug == slug)):
        n += 1
        slug = f"{base}-{n}"
    b = Brand(owner_id=g.user.id, name=body.name, slug=slug, city=body.city, exchange_days=body.exchangeDays)
    SessionLocal.add(b)
    SessionLocal.commit()
    from .growth import apply_referral
    apply_referral(b, (request.get_json(silent=True) or {}).get("ref"))   # invite link: longer trial
    return jsonify({"brand": b.to_public()}), 201


@bp.patch("/brand")
@login_required
def update_brand():
    b = _my_brand()
    body = BrandIn.model_validate(_json())
    b.name, b.city, b.exchange_days = body.name, body.city, body.exchangeDays
    SessionLocal.commit()
    return jsonify({"brand": b.to_public()})


@bp.get("/brand/products")
@login_required
def list_products():
    b = _my_brand()
    ps = SessionLocal.scalars(select(Product).where(Product.brand_id == b.id).order_by(Product.id.desc()))
    return jsonify({"products": [_product_out(p, _sizes_of(p), b, full=False) for p in ps]})


@bp.post("/brand/products")
@login_required
def create_product():
    b = _my_brand()
    body = ProductIn.model_validate(_json())
    if SessionLocal.scalar(select(Product.id).where(Product.brand_id == b.id, Product.sku == body.sku)):
        raise ApiError(409, "sku_taken", "You already have a product with this SKU.", {"sku": "This SKU is taken."})
    p = Product(brand_id=b.id, sku=body.sku, name=body.name, category=body.category, fit_style=body.fitStyle,
                price_inr=body.priceInr, active=body.active, tag_code=_code(8))
    SessionLocal.add(p)
    SessionLocal.flush()
    _set_sizes(p, body.sizes)
    SessionLocal.commit()
    return jsonify({"product": _product_out(p, _sizes_of(p), b)}), 201


def _owned(pid: int) -> tuple[Brand, Product]:
    b = _my_brand()
    p = SessionLocal.get(Product, pid)
    if not p or p.brand_id != b.id:
        raise ApiError(404, "not_found", "Product not found.")
    return b, p


@bp.get("/brand/products/<int:pid>")
@login_required
def get_product(pid: int):
    b, p = _owned(pid)
    return jsonify({"product": _product_out(p, _sizes_of(p), b)})


@bp.put("/brand/products/<int:pid>")
@login_required
def update_product(pid: int):
    b, p = _owned(pid)
    body = ProductIn.model_validate(_json())
    clash = SessionLocal.scalar(select(Product.id).where(Product.brand_id == b.id, Product.sku == body.sku, Product.id != p.id))
    if clash:
        raise ApiError(409, "sku_taken", "You already have a product with this SKU.", {"sku": "This SKU is taken."})
    p.sku, p.name, p.category, p.fit_style, p.price_inr, p.active = (
        body.sku, body.name, body.category, body.fitStyle, body.priceInr, body.active)
    _set_sizes(p, body.sizes)
    SessionLocal.commit()
    return jsonify({"product": _product_out(p, _sizes_of(p), b)})


@bp.delete("/brand/products/<int:pid>")
@login_required
def delete_product(pid: int):
    _, p = _owned(pid)
    if p.image:
        PRODUCTS.delete(p.image)
    SessionLocal.delete(p)
    SessionLocal.commit()
    return "", 204


@bp.post("/brand/products/<int:pid>/photo")
@login_required
@limiter.limit("30 per minute")
def product_photo(pid: int):
    """Shop Scan: a photo of the garment (on a hanger or flat) becomes the product's cut-out."""
    import base64

    from .measure import garment

    b, p = _owned(pid)
    f = request.files.get("photo")
    if not f:
        raise ApiError(422, "invalid_input", "Add a photo.", {"photo": "Add a photo."})
    data = f.stream.read(8 * 1024 * 1024 + 1)
    if len(data) > 8 * 1024 * 1024:
        raise ApiError(413, "too_large", "Photos must be under 8 MB.")
    try:
        result = garment.process(data, quality="best")  # BiRefNet: product photos deserve the sharpest edges
    except MeasureError as e:
        raise ApiError(422, e.code, e.message)
    png = base64.b64decode(result["image"].split(",", 1)[1])
    name = f"p{p.id}-{secrets.token_hex(4)}.png"
    PRODUCTS.put(name, png, "image/png")
    if p.image:
        PRODUCTS.delete(p.image)
    p.image, p.anchors = name, result["anchors"]
    SessionLocal.commit()
    return jsonify({"product": _product_out(p, _sizes_of(p), b)})


CSV_COLUMNS = ["sku", "name", "category", "fit_style", "price_inr", "size", *GARMENT_FIELDS]


@bp.post("/brand/products/import")
@login_required
@limiter.limit("10 per minute")
def import_csv():
    """One row per size: sku,name,category,fit_style,price_inr,size,chest,waist,hip,shoulder,sleeve,length,inseam"""
    b = _my_brand()
    f = request.files.get("file")
    if not f:
        raise ApiError(422, "invalid_input", "Choose a CSV file.", {"file": "Choose a CSV file."})
    text = f.stream.read(2 * 1024 * 1024).decode("utf-8-sig", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    missing = {"sku", "name", "category", "size"} - {(c or "").strip().lower() for c in reader.fieldnames or []}
    if missing:
        raise ApiError(422, "bad_csv", f"The CSV needs these columns: {', '.join(sorted(missing))}.")
    grouped: dict[str, dict] = {}
    errors = []
    for i, raw in enumerate(reader, start=2):
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw.items()}
        sku = row.get("sku", "")
        try:
            size = {"label": row["size"]}
            for fld in GARMENT_FIELDS:
                if row.get(fld):
                    size[fld] = float(row[fld])
            item = grouped.setdefault(sku, {"sku": sku, "name": row.get("name", ""), "category": row.get("category", "").lower(),
                                            "fitStyle": (row.get("fit_style") or "regular").lower(),
                                            "priceInr": int(float(row["price_inr"])) if row.get("price_inr") else None, "sizes": []})
            item["sizes"].append(size)
        except (ValueError, KeyError) as e:
            errors.append({"row": i, "error": f"Row {i}: {e}"})
    created = updated = 0
    for sku, item in grouped.items():
        try:
            body = ProductIn.model_validate(item)
        except Exception as e:  # pydantic ValidationError
            first = getattr(e, "errors", lambda: [{"msg": str(e)}])()[0]
            errors.append({"row": sku, "error": f"{sku}: {first.get('msg', 'invalid')}".replace("Value error, ", "")})
            continue
        p = SessionLocal.scalar(select(Product).where(Product.brand_id == b.id, Product.sku == body.sku))
        if p:
            p.name, p.category, p.fit_style, p.price_inr = body.name, body.category, body.fitStyle, body.priceInr
            updated += 1
        else:
            p = Product(brand_id=b.id, sku=body.sku, name=body.name, category=body.category, fit_style=body.fitStyle,
                        price_inr=body.priceInr, tag_code=_code(8))
            SessionLocal.add(p)
            SessionLocal.flush()
            created += 1
        _set_sizes(p, body.sizes)
    SessionLocal.commit()
    return jsonify({"created": created, "updated": updated, "errors": errors})


# ------------------------------------------------------------------ API keys

@bp.get("/brand/keys")
@login_required
def list_keys():
    b = _my_brand()
    ks = SessionLocal.scalars(select(ApiKey).where(ApiKey.brand_id == b.id).order_by(ApiKey.id.desc()))
    return jsonify({"keys": [k.to_public() for k in ks]})


class KeyIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    kind: str
    mode: str = "test"
    domains: list[str] = Field(default_factory=list, max_length=10)

    @field_validator("domains")
    @classmethod
    def _d(cls, v: list[str]) -> list[str]:
        out = []
        for d in v:
            d = d.strip().lower()
            d = re.sub(r"^https?://", "", d).split("/")[0]
            if d and not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}|localhost", d):
                raise ValueError(f"{d} isn't a domain like shop.example.in")
            if d:
                out.append(d)
        return out


@bp.post("/brand/keys")
@login_required
def create_key():
    b = _my_brand()
    from .billing import require_feature
    require_feature(b, "widget")                  # keys already made keep working after a downgrade
    body = KeyIn.model_validate(_json())
    if body.kind not in ("pk", "sk") or body.mode not in ("live", "test"):
        raise ApiError(422, "invalid_input", "Choose a key type.")
    if body.kind == "pk" and body.mode == "live" and not body.domains:
        raise ApiError(422, "invalid_input", "Add the website domain the widget will run on.",
                       {"domains": "Add at least one domain, like shop.example.in."})
    raw = f"{body.kind}_{body.mode}_{secrets.token_urlsafe(24)}"
    k = ApiKey(brand_id=b.id, kind=body.kind, mode=body.mode, key_hash=_hash(raw), last4=raw[-4:], domains=body.domains)
    SessionLocal.add(k)
    SessionLocal.commit()
    return jsonify({"key": k.to_public(), "secret": raw}), 201


@bp.delete("/brand/keys/<int:kid>")
@login_required
def revoke_key(kid: int):
    b = _my_brand()
    k = SessionLocal.get(ApiKey, kid)
    if not k or k.brand_id != b.id:
        raise ApiError(404, "not_found", "Key not found.")
    k.revoked_at = utcnow()
    SessionLocal.commit()
    return "", 204


# ------------------------------------------------------------------ public product, Fit Check, tags

@bp.get("/media/<path:name>")
def media(name: str):
    if not re.fullmatch(r"p\d+-[0-9a-f]{8}\.png", name):
        raise ApiError(404, "not_found", "Not found.")
    return PRODUCTS.serve(name, "image/png", max_age=86400, cdn=True)   # names change with every new photo


@bp.get("/t/<code>")
@limiter.limit("120 per minute")
def tag(code: str):
    """QR Trial Tag scanned in a shop."""
    p = SessionLocal.scalar(select(Product).where(Product.tag_code == code.upper()))
    if not p or not p.active:
        raise ApiError(404, "not_found", "This tag isn't linked to a product any more.")
    brand = SessionLocal.get(Brand, p.brand_id)
    event(brand.id, "qr_scan", p.id, "qr")
    SessionLocal.commit()
    return jsonify({"brand": brand.slug, "sku": p.sku})


@bp.get("/p/<slug>/<sku>")
@limiter.limit("240 per minute")
def public_product(slug: str, sku: str):
    brand, p = _public_product(slug, sku)
    src = request.args.get("src")
    event(brand.id, "view", p.id, src if src in ("link", "qr", "widget") else "link")
    SessionLocal.commit()
    return jsonify({"product": _product_out(p, _sizes_of(p), brand)})


def _latest_profile(user_id: int) -> BodyProfile | None:
    return SessionLocal.scalar(select(BodyProfile).where(BodyProfile.user_id == user_id).order_by(BodyProfile.id.desc()).limit(1))


def _fit_for(p: Product, user_id: int):
    prof = _latest_profile(user_id)
    if not prof:
        raise ApiError(409, "no_measurements", "Do a Body Scan first, so we know your measurements.")
    body = {f: getattr(prof, f) for f in ("chest", "waist", "hip", "shoulder", "sleeve", "inseam") if getattr(prof, f)}
    offsets = fitlearn.offsets_for(p)              # what this brand's returns taught us about how it really fits
    sizes = [(s.label, fitlearn.apply(s.values(), offsets)) for s in _sizes_of(p)]
    if not sizes:
        raise ApiError(409, "no_size_chart", "This product has no size chart yet.")
    best, fits = fitlib.recommend(body, sizes, p.category, p.fit_style)
    if not best:
        raise ApiError(409, "not_comparable", "Your measurements and this size chart have nothing in common to compare.")
    low = [k for k, v in (prof.confidence or {}).items() if v == "low"]
    return prof, best, fits, low


@bp.post("/p/<slug>/<sku>/fit")
@login_required
@limiter.limit("120 per minute")
def fit_check(slug: str, sku: str):
    brand, p = _public_product(slug, sku)
    data = request.get_json(silent=True) or {}
    src = data.get("src") if data.get("src") in ("link", "qr", "widget") else "link"
    key_id = None
    if src == "widget" and data.get("key"):
        k = SessionLocal.scalar(select(ApiKey).where(ApiKey.key_hash == _hash(str(data["key"]))))
        if k and not k.revoked_at and k.brand_id == brand.id:
            k.usage += 1
            key_id = k.id
    out = _fit_result(p, brand, g.user.id)
    event(brand.id, "fit_check", p.id, src, out["recommended"]["size"], out.pop("_outcome"), key_id=key_id, user_id=g.user.id)
    SessionLocal.commit()
    from .billing import note_size_check
    note_size_check(brand.id)                     # over the plan's limit: tell the brand (never the shopper)
    return jsonify(out)


def _fit_result(p: Product, brand: Brand, user_id: int) -> dict:
    """The Fit Check answer, cached (Phase 27) under a hash of everything it depends on: the shopper's
    latest measurements, the size chart after what returns taught us, the category and fit style. Any
    change to one of those is a new key, so a cached answer is never stale."""
    prof = _latest_profile(user_id)
    if not prof:
        raise ApiError(409, "no_measurements", "Do a Body Scan first, so we know your measurements.")
    offsets = fitlearn.offsets_for(p)
    learned_offsets = fitlearn.offsets_for(p, brand)
    sizes = [(s.label, fitlearn.apply(s.values(), offsets)) for s in _sizes_of(p)]
    key = "fit:" + hashlib.sha256(json.dumps(
        [prof.id, {f: getattr(prof, f) for f in ("chest", "waist", "hip", "shoulder", "sleeve", "inseam")},
         prof.confidence, prof.source, sizes, p.category, p.fit_style, learned_offsets], sort_keys=True, default=str).encode()).hexdigest()[:32]

    def work():
        _, best, fits, low = _fit_for(p, user_id)
        return {
            "recommended": fitlib.to_dict(best, p.category, p.fit_style),
            "sizes": [fitlib.to_dict(f, p.category, p.fit_style) for f in fits],
            "basedOn": {"measuredAt": prof.created_at.isoformat() + "Z", "source": prof.source, "uncertain": low},
            "category": p.category, "fitStyle": p.fit_style,
            "learned": fitlearn.note(learned_offsets),
            "_outcome": fitlib.outcome(best, fits),
        }
    return dict(cache.cached(key, 1800, work))


@bp.post("/p/<slug>/<sku>/tried")
@limiter.limit("120 per minute")
def tried_on(slug: str, sku: str):
    brand, p = _public_product(slug, sku)
    u = current_user()
    event(brand.id, "try_on", p.id, (request.get_json(silent=True) or {}).get("src", "link")[:10], user_id=u.id if u else None)
    SessionLocal.commit()
    return "", 204


@bp.post("/p/<slug>/<sku>/verify")
@login_required
@limiter.limit("30 per minute")
def verify(slug: str, sku: str):
    """Fit Verified: only a green Fit Check for that size earns a code."""
    brand, p = _public_product(slug, sku)
    size = str(_json().get("size", "")).strip().upper()
    _, _, fits, low = _fit_for(p, g.user.id)
    f = next((x for x in fits if x.label == size), None)
    if not f:
        raise ApiError(422, "invalid_input", "Choose one of this product's sizes.")
    if f.verdict != "green":
        raise ApiError(409, "not_green", "Fit Verified needs a green Fit Check for that size.")
    if not fitlib.verifiable(f, p.category, p.fit_style):
        raise ApiError(409, "too_close", "This size fits, but too close to its limits for us to guarantee it.")
    if any(z in low for z in ("chest", "waist", "hip")):
        raise ApiError(409, "uncertain", "Some of your measurements are marked 'check this'. Confirm them in My Measurements first.")
    existing = SessionLocal.scalar(select(FitVerification).where(
        FitVerification.user_id == g.user.id, FitVerification.product_id == p.id, FitVerification.size_label == size,
        FitVerification.status == "issued"))
    v = existing or FitVerification(code=f"FV-{_code(4)}-{_code(4)}", user_id=g.user.id, product_id=p.id,
                                    size_label=size, score=f.score)
    if not existing:
        SessionLocal.add(v)
        event(brand.id, "verified", p.id, None, size, user_id=g.user.id)
    SessionLocal.commit()
    return jsonify({"verification": _verification_out(v, p, brand)}), 201 if not existing else 200


def _verification_out(v: FitVerification, p: Product, brand: Brand) -> dict:
    expires = v.created_at + timedelta(days=brand.exchange_days)
    return {"code": v.code, "size": v.size_label, "score": v.score, "status": v.status,
            "issuedAt": v.created_at.isoformat() + "Z", "exchangeUntil": expires.isoformat() + "Z",
            "valid": v.status == "issued" and utcnow() <= expires,
            "product": {"sku": p.sku, "name": p.name}, "brand": brand.to_public()}


@bp.get("/me/verifications")
@login_required
def my_verifications():
    rows = SessionLocal.execute(select(FitVerification, Product, Brand).join(Product, Product.id == FitVerification.product_id)
                                .join(Brand, Brand.id == Product.brand_id).where(FitVerification.user_id == g.user.id)
                                .order_by(FitVerification.id.desc())).all()
    return jsonify({"verifications": [_verification_out(v, p, b) for v, p, b in rows]})


def _brand_for_store_request() -> Brand:
    """The brand behind this request: its owner signed in, or a secret key in the header."""
    k = _key_from_header("sk")
    if k:
        return SessionLocal.get(Brand, k.brand_id)
    u = current_user()
    if not u:
        raise ApiError(401, "not_signed_in", "Sign in, or send your secret key.")
    b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == u.id))
    if not b:
        raise ApiError(404, "no_brand", "Create your brand first.")
    return b


@bp.get("/verifications/<code>")
@limiter.limit("60 per minute")
def lookup_verification(code: str):
    brand = _brand_for_store_request()
    row = SessionLocal.execute(select(FitVerification, Product).join(Product, Product.id == FitVerification.product_id)
                               .where(FitVerification.code == code.strip().upper())).first()
    if not row or row[1].brand_id != brand.id:
        SessionLocal.commit()
        raise ApiError(404, "not_found", "No Fit Verified code like that for your brand.")
    v, p = row
    SessionLocal.commit()
    return jsonify({"verification": _verification_out(v, p, brand)})


@bp.post("/verifications/<code>/redeem")
@limiter.limit("30 per minute")
def redeem_verification(code: str):
    brand = _brand_for_store_request()
    row = SessionLocal.execute(select(FitVerification, Product).join(Product, Product.id == FitVerification.product_id)
                               .where(FitVerification.code == code.strip().upper())).first()
    if not row or row[1].brand_id != brand.id:
        raise ApiError(404, "not_found", "No Fit Verified code like that for your brand.")
    v, p = row
    out = _verification_out(v, p, brand)
    if not out["valid"]:
        raise ApiError(409, "not_valid", "This code was already used or its exchange window has ended.")
    v.status, v.redeemed_at = "redeemed", utcnow()
    event(brand.id, "return", p.id, None, v.size_label, "fit verified exchange")
    SessionLocal.commit()
    return jsonify({"verification": _verification_out(v, p, brand)})


class ReturnIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    sku: str
    size: str = Field(min_length=1, max_length=12)
    reason: str = Field(default="", max_length=120)
    orderId: str | None = Field(default=None, max_length=64)   # links the return to a reported sale
    qty: int = Field(default=1, ge=1, le=1000)
    fit: str | None = Field(default=None, pattern="^(small|large|short|long|other)$")  # why, if the shop knows


@bp.post("/returns")
@limiter.limit("120 per minute", key_func=shop_key_or_address)
@limiter.limit(SHOP_ADDRESS_LIMIT)
def report_return():
    brand = _brand_for_store_request()
    body = ReturnIn.model_validate(_json())
    p = SessionLocal.scalar(select(Product).where(Product.brand_id == brand.id, Product.sku == body.sku))
    if not p:
        raise ApiError(404, "not_found", "No product with that SKU.")
    event(brand.id, "return", p.id, None, body.size.upper(), body.reason)
    from .results import mark_returned
    fit = fitlearn.fit_direction(body.reason, body.fit)
    linked = mark_returned(brand.id, body.orderId, body.sku, body.size, body.qty, fit)
    SessionLocal.commit()
    return jsonify({"ok": True, "linkedToSale": linked, "fit": fit}), 201


# ------------------------------------------------------------------ widget and insights

@bp.post("/widget/session")
@cross_origin(origins="*", supports_credentials=False, methods=["POST"], allow_headers=["Content-Type"])
@limiter.limit("240 per minute")
def widget_session():
    """The widget checks its publishable key against the page's origin before showing."""
    data = _json()
    raw, origin = str(data.get("key", "")), str(data.get("origin", ""))
    k = SessionLocal.scalar(select(ApiKey).where(ApiKey.key_hash == _hash(raw)))
    if not k or k.revoked_at or k.kind != "pk":
        raise ApiError(401, "bad_key", "This FitVerse key isn't valid.")
    if not _origin_allowed(k, origin):
        raise ApiError(403, "domain_not_allowed", "This website isn't on the key's allowed domains.")
    brand = SessionLocal.get(Brand, k.brand_id)
    if brand.paused_at:
        raise ApiError(403, "brand_paused", "This shop's FitVerse account is paused.")
    k.usage += 1
    SessionLocal.commit()
    return jsonify({"brand": brand.slug, "mode": k.mode})


@bp.get("/brand/insights")
@login_required
def insights():
    b = _my_brand()
    from .billing import require_feature
    require_feature(b, "insights")
    since = utcnow() - timedelta(days=int(request.args.get("days", 30)))
    base = select(StoreEvent).where(StoreEvent.brand_id == b.id, StoreEvent.created_at >= since)
    totals = dict(SessionLocal.execute(select(StoreEvent.kind, func.count()).where(
        StoreEvent.brand_id == b.id, StoreEvent.created_at >= since).group_by(StoreEvent.kind)).all())
    per = {}
    for pid, kind, n in SessionLocal.execute(select(StoreEvent.product_id, StoreEvent.kind, func.count()).where(
            StoreEvent.brand_id == b.id, StoreEvent.created_at >= since).group_by(StoreEvent.product_id, StoreEvent.kind)).all():
        per.setdefault(pid, {})[kind] = n
    names = {p.id: (p.sku, p.name) for p in SessionLocal.scalars(select(Product).where(Product.brand_id == b.id))}
    products = [{"sku": names[pid][0], "name": names[pid][1], **counts} for pid, counts in per.items() if pid in names]
    returns_by_size = dict(SessionLocal.execute(select(StoreEvent.size_label, func.count()).where(
        StoreEvent.brand_id == b.id, StoreEvent.kind == "return", StoreEvent.created_at >= since).group_by(StoreEvent.size_label)).all())
    recommended = dict(SessionLocal.execute(select(StoreEvent.size_label, func.count()).where(
        StoreEvent.brand_id == b.id, StoreEvent.kind == "fit_check", StoreEvent.created_at >= since).group_by(StoreEvent.size_label)).all())
    sources = dict(SessionLocal.execute(select(StoreEvent.source, func.count()).where(
        StoreEvent.brand_id == b.id, StoreEvent.kind == "view", StoreEvent.created_at >= since).group_by(StoreEvent.source)).all())
    reasons = [r for (r,) in SessionLocal.execute(base.with_only_columns(StoreEvent.detail).where(
        StoreEvent.kind == "return", StoreEvent.detail.is_not(None)).limit(50)).all()]
    usage = SessionLocal.scalar(select(func.coalesce(func.sum(ApiKey.usage), 0)).where(ApiKey.brand_id == b.id))
    return jsonify({"totals": totals, "products": products, "returnsBySize": returns_by_size,
                    "recommendedSizes": recommended, "viewSources": sources, "returnReasons": reasons, "apiUsage": int(usage)})
