"""Phase 24 · Shop feed status: is a shop's server really sending its orders?

Every call a shop's server makes with its secret key to the order endpoints (orders, removals,
returns, and the plugin's "Check connection") is noted per brand and source: when, which plugin
version and site, whether FitVerse accepted it, and what went wrong if not. The Brand Hub shows it,
so a brand trying the WooCommerce plugin on its live shop can see orders arriving, or why not.

Nothing about customers is kept: the site address and plugin version come from the plugin's own
headers, and the last order number is the shop's.
"""

from __future__ import annotations

import re
from datetime import timedelta, timezone

from flask import Blueprint, g, jsonify, request
from sqlalchemy import func, select

from .auth import login_required
from .db import SessionLocal, utcnow
from .extensions import SHOP_ADDRESS_LIMIT, limiter, shop_key_or_address
from .models import Sale, ShopFeed

bp = Blueprint("shopfeed", __name__)

LATEST = {"woocommerce": "1.2.0"}                  # the plugin version brands should run
OLD_LOSES = {"woocommerce": "1.2.0"}               # below this, refunds and cancellations can be lost
QUIET_DAYS = 3
FEED_PATHS = re.compile(r"^/api/v1/(sales(/.*)?|returns)$")
UA = re.compile(r"FitVerse-(WooCommerce|Shopify)/(\d+(?:\.\d+){0,3})", re.I)


def _version_tuple(v: str | None) -> tuple:
    try:
        return tuple(int(x) for x in (v or "0").split("."))
    except ValueError:
        return (0,)


def _source_and_version() -> tuple[str, str | None]:
    m = UA.search(request.headers.get("User-Agent", ""))
    if m:
        return m.group(1).lower(), m.group(2)
    return "api", None


def _site() -> str | None:
    raw = (request.headers.get("X-FitVerse-Site") or "").strip().lower()
    raw = re.sub(r"^https?://", "", raw).split("/")[0]
    return raw[:120] if re.fullmatch(r"[a-z0-9.\-]+(:\d+)?", raw or "-") else None


def _problem(resp) -> str:
    try:
        body = resp.get_json(silent=True) or {}
    except Exception:                                  # noqa: BLE001
        body = {}
    err = body.get("error") if isinstance(body.get("error"), dict) else {}
    msg = err.get("message") or f"FitVerse answered {resp.status_code}."
    fields = err.get("fields") or {}
    if isinstance(fields, dict) and fields:
        msg += " " + "; ".join(f"{k}: {v}" for k, v in list(fields.items())[:3])
    return msg[:300]


@bp.after_app_request
def note_feed(resp):
    """After an order call signed with a secret key: note it on the brand's feed."""
    k = g.get("store_key")
    if k is None or not FEED_PATHS.match(request.path) or request.method not in ("POST", "DELETE"):
        return resp
    try:
        if resp.status_code >= 400:
            SessionLocal.rollback()                    # the call's own work failed; note the failure on its own
        source, version = _source_and_version()
        f = SessionLocal.scalar(select(ShopFeed).where(ShopFeed.brand_id == k.brand_id, ShopFeed.source == source))
        now = utcnow()
        if f is None:
            f = ShopFeed(brand_id=k.brand_id, source=source, first_seen_at=now, messages=0, errors=0)
            SessionLocal.add(f)
        f.last_seen_at, f.messages = now, (f.messages or 0) + 1
        f.version = version or f.version
        f.site = _site() or f.site
        f.key_mode = k.mode
        if resp.status_code < 400:
            f.last_ok_at = now
            f.last_error = None                          # the newest message went through: no longer failing
            if request.path == "/api/v1/sales/ping":
                f.last_check_at = now
            elif request.path == "/api/v1/sales" and request.method == "POST":
                body = request.get_json(silent=True) or {}
                if isinstance(body, dict) and body.get("state", "paid") == "paid" and body.get("orderId"):
                    f.last_order_at, f.last_order_ref = now, str(body["orderId"])[:64]
        elif resp.status_code != 429:                  # "too many" is retried by the plugin: not a fault
            f.errors = (f.errors or 0) + 1
            f.last_error, f.last_error_at = _problem(resp), now
        SessionLocal.commit()
    except Exception:                                  # noqa: BLE001  -- the status must never break an order call
        SessionLocal.rollback()
    return resp


@bp.post("/sales/ping")
@limiter.limit("30 per minute", key_func=shop_key_or_address)
@limiter.limit(SHOP_ADDRESS_LIMIT)
def ping():
    """The plugin's "Check connection": is the key right, and which brand is it for? Changes nothing."""
    from .stores import _key_from_header
    from .errors import ApiError
    from .models import Brand
    k = _key_from_header("sk")
    if k is None:
        raise ApiError(401, "bad_key", "Send your secret key.")
    b = SessionLocal.get(Brand, k.brand_id)
    source, version = _source_and_version()
    latest = LATEST.get(source)
    SessionLocal.commit()
    return jsonify({"ok": True, "brand": b.name, "mode": k.mode, "latest": latest,
                    "update": bool(latest and version and _version_tuple(version) < _version_tuple(latest))})


def _iso(d):
    return d.replace(tzinfo=timezone.utc).isoformat() if d else None


def feed_out(f: ShopFeed) -> dict:
    now = utcnow()
    since = now - timedelta(days=7)
    orders = SessionLocal.scalar(select(func.count(func.distinct(Sale.order_ref))).where(
        Sale.brand_id == f.brand_id, Sale.source == f.source, Sale.ordered_at >= since)) or 0
    returns = SessionLocal.scalar(select(func.coalesce(func.sum(Sale.returned_qty), 0)).where(
        Sale.brand_id == f.brand_id, Sale.source == f.source, Sale.returned_at >= since)) or 0
    warnings = []
    failing = bool(f.last_error)                       # cleared by the next message that goes through
    if failing:
        warnings.append("failing")
    if f.source in OLD_LOSES and f.version and _version_tuple(f.version) < _version_tuple(OLD_LOSES[f.source]):
        warnings.append("old_plugin")
    if f.last_order_at and now - f.last_seen_at > timedelta(days=QUIET_DAYS):
        warnings.append("quiet")
    if f.key_mode == "test":
        warnings.append("test_key")
    status = "failing" if failing else ("quiet" if "quiet" in warnings else ("checked" if not f.last_order_at else "arriving"))
    return {"source": f.source, "version": f.version, "latest": LATEST.get(f.source), "site": f.site, "keyMode": f.key_mode,
            "status": status, "warnings": warnings, "firstSeenAt": _iso(f.first_seen_at), "lastSeenAt": _iso(f.last_seen_at),
            "lastOrderAt": _iso(f.last_order_at), "lastOrderRef": f.last_order_ref, "lastCheckAt": _iso(f.last_check_at),
            "messages": f.messages, "errors": f.errors, "lastError": f.last_error if failing else None,
            "lastErrorAt": _iso(f.last_error_at), "ordersLast7": int(orders), "returnsLast7": int(returns)}


@bp.get("/brand/shop-feeds")
@login_required
def feeds():
    from .stores import _my_brand
    b = _my_brand()
    rows = list(SessionLocal.scalars(select(ShopFeed).where(ShopFeed.brand_id == b.id).order_by(ShopFeed.source)))
    return jsonify({"feeds": [feed_out(f) for f in rows], "latest": LATEST})
