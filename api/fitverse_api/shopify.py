"""Shopify connection (Phase 20): a brand's own Shopify shop sends FitVerse its orders, refunds and
returns, so Results and size learning no longer need CSV exports.

How it works:
  * The brand types its shop address in the Brand Hub and approves FitVerse on Shopify
    (OAuth "authorization code" grant, scopes read_orders and read_returns). The callback checks
    Shopify's signature, the state FitVerse handed out, and the shop address.
  * Shopify sends webhooks (listed in plugins/shopify/.../shopify.app.toml): orders/create,
    orders/updated, orders/cancelled, refunds/create, returns/approve, returns/close, returns/cancel,
    app/uninstalled, and the three privacy topics. Each is signed with the app secret.
  * For every order event FitVerse reads the whole order again through the GraphQL Admin API (new
    public apps must use GraphQL), with its refunds and returns, so the result never depends on the
    order events arrive in, and a refund plus a return of the same item is counted once.
  * "Bring in the last 60 days" reads older orders the same way (60 days is what read_orders allows).
  * No customer details are kept: only the order number, product, size, quantity, price, whether
    the shopper checked their size with FitVerse, and returns with their fit reason.

Without app keys in development, `Simulator` stands in for Shopify (approval page, tokens, GraphQL,
signed webhooks). It is never used in production.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import requests
from cryptography.fernet import Fernet, InvalidToken
from flask import Blueprint, current_app, g, jsonify, redirect, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from sqlalchemy import delete, select

from .auth import login_required
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .fitlearn import fit_direction
from .models import Brand, Sale, ShopifyConnection, ShopifyEvent, ShopifyOrder

bp = Blueprint("shopify", __name__)

SCOPES = "read_orders,read_returns"
SHOP_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9\-]*\.myshopify\.com$")
BACKFILL_DAYS = 60
TOPICS = {"orders/create", "orders/updated", "orders/cancelled", "refunds/create", "returns/approve",
          "returns/close", "returns/cancel", "returns/decline", "app/uninstalled",
          "customers/data_request", "customers/redact", "shop/redact"}
SIM_SECRET = "dev-shopify-simulator-only"


class ShopifyError(Exception):
    pass


# ------------------------------------------------------------------ settings and secrets

def _cfg(name: str, default: str = "") -> str:
    return current_app.config.get(name) or default


def simulated() -> bool:
    return not _cfg("SHOPIFY_API_KEY") and not current_app.config.get("PRODUCTION")


def enabled() -> bool:
    return bool(_cfg("SHOPIFY_API_KEY") and _cfg("SHOPIFY_API_SECRET")) or simulated()


def api_key() -> str:
    return _cfg("SHOPIFY_API_KEY") or ("sim-client-id" if simulated() else "")


def secrets_to_try() -> list[str]:
    """The app secret, and the previous one while Shopify rotates it (up to an hour)."""
    if simulated():
        return [SIM_SECRET]
    return [s for s in (_cfg("SHOPIFY_API_SECRET"), _cfg("SHOPIFY_API_SECRET_OLD")) if s]


def _fernet() -> Fernet:
    key = hashlib.sha256(("shopify-token:" + current_app.config["SECRET_KEY"]).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def seal(text: str | None) -> str | None:
    return _fernet().encrypt(text.encode()).decode() if text else None


def unseal(text: str | None) -> str | None:
    if not text:
        return None
    try:
        return _fernet().decrypt(text.encode()).decode()
    except InvalidToken:
        return None


def callback_url() -> str:
    return _cfg("WEB_ORIGIN").rstrip("/") + "/api/v1/shopify/callback"


# ------------------------------------------------------------------ signatures

def query_hmac(params: dict[str, str], secret: str) -> str:
    """Shopify's signature on the install/callback query: every parameter except hmac, sorted,
    joined as k=v&k=v, HMAC-SHA256 with the app secret, in hex."""
    msg = "&".join(f"{k}={v}" for k, v in sorted((k, v) for k, v in params.items() if k not in ("hmac", "signature")))
    return hmac.new(secret.encode(), msg.encode(), hashlib.sha256).hexdigest()


def query_ok(params: dict[str, str]) -> bool:
    given = params.get("hmac") or ""
    return bool(given) and any(hmac.compare_digest(query_hmac(params, s), given) for s in secrets_to_try())


def body_hmac(body: bytes, secret: str) -> str:
    """X-Shopify-Hmac-Sha256: HMAC-SHA256 of the raw body with the app secret, base64."""
    return base64.b64encode(hmac.new(secret.encode(), body, hashlib.sha256).digest()).decode()


def webhook_ok(body: bytes, given: str | None) -> bool:
    return bool(given) and any(hmac.compare_digest(body_hmac(body, s), given.strip()) for s in secrets_to_try())


def _state_serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="shopify-connect")


# ------------------------------------------------------------------ talking to Shopify

ORDER_FIELDS = """
  id name createdAt cancelledAt
  customAttributes { key value }
  lineItems(first: 100) { nodes { id sku name variantTitle quantity originalUnitPriceSet { shopMoney { amount } } } }
  refunds(first: 50) { id refundLineItems(first: 100) { nodes { id quantity lineItem { id } } } }
  returns(first: 20) { nodes { id status returnLineItems(first: 100) { nodes {
    ... on ReturnLineItem { id quantity returnReason returnReasonNote customerNote
      returnReasonDefinition { handle name } fulfillmentLineItem { lineItem { id } } } } } } }
"""
Q_ORDER = "query FitVerseOrder($id: ID!) { order(id: $id) { %s } }" % ORDER_FIELDS
Q_ORDERS = ("query FitVerseOrders($after: String, $query: String) { orders(first: 25, after: $after, query: $query, sortKey: CREATED_AT) "
            "{ nodes { %s } pageInfo { hasNextPage endCursor } } }" % ORDER_FIELDS)


class Client:
    """The GraphQL Admin API of one shop, refreshing the expiring offline token when needed."""

    def __init__(self, conn: ShopifyConnection):
        self.conn = conn

    def token(self) -> str:
        c = self.conn
        if c.token_expires_at and c.token_expires_at - timedelta(minutes=5) <= utcnow():
            refresh = unseal(c.refresh_enc)
            if not refresh:
                raise ShopifyError("Shopify access has expired. Connect the shop again.")
            store_tokens(c, exchange(c.shop, {"grant_type": "refresh_token", "refresh_token": refresh}))
        tok = unseal(c.token_enc)
        if not tok:
            raise ShopifyError("Shopify access has ended. Connect the shop again.")
        return tok

    def graphql(self, query: str, variables: dict) -> dict:
        if simulated():
            return Simulator.graphql(self.conn.shop, query, variables)
        version = _cfg("SHOPIFY_API_VERSION", "2026-10")
        try:
            r = requests.post(f"https://{self.conn.shop}/admin/api/{version}/graphql.json", timeout=20,
                              json={"query": query, "variables": variables},
                              headers={"X-Shopify-Access-Token": self.token(), "Content-Type": "application/json"})
        except requests.RequestException:
            raise ShopifyError("Couldn't reach Shopify. Try again in a minute.")
        if r.status_code == 401:
            raise ShopifyError("Shopify refused FitVerse's access. Connect the shop again.")
        if r.status_code >= 400:
            raise ShopifyError(f"Shopify answered {r.status_code}.")
        data = r.json()
        if data.get("errors"):
            raise ShopifyError("Shopify couldn't answer: " + str(data["errors"])[:200])
        return data["data"]


def exchange(shop: str, fields: dict) -> dict:
    """POST /admin/oauth/access_token: a code (first time) or a refresh token for an offline token."""
    body = {"client_id": api_key(), "client_secret": secrets_to_try()[0], "expiring": "1", **fields}
    if simulated():
        return Simulator.token(shop, body)
    try:
        r = requests.post(f"https://{shop}/admin/oauth/access_token", data=body, headers={"Accept": "application/json"}, timeout=20)
    except requests.RequestException:
        raise ShopifyError("Couldn't reach Shopify. Try again in a minute.")
    if r.status_code >= 400:
        raise ShopifyError("Shopify didn't accept the approval. Try connecting again.")
    return r.json()


def store_tokens(c: ShopifyConnection, t: dict) -> None:
    now = utcnow()
    c.token_enc = seal(t["access_token"])
    c.token_expires_at = now + timedelta(seconds=int(t["expires_in"])) if t.get("expires_in") else None
    if t.get("refresh_token"):
        c.refresh_enc = seal(t["refresh_token"])
        c.refresh_expires_at = now + timedelta(seconds=int(t.get("refresh_token_expires_in") or 0)) if t.get("refresh_token_expires_in") else None
    if t.get("scope"):
        c.scopes = t["scope"][:200]


# ------------------------------------------------------------------ reading an order

def gid_number(gid: str | int | None) -> int | None:
    """'gid://shopify/Order/450789469' -> 450789469."""
    if gid is None:
        return None
    m = re.search(r"(\d+)$", str(gid))
    return int(m.group(1)) if m else None


FIT_HANDLES = {
    "small": ("too-small", "too-tight", "runs-small", "size-too-small", "tight"),
    "large": ("too-large", "too-big", "too-loose", "runs-large", "runs-big", "size-too-large", "loose"),
    "short": ("too-short",),
    "long": ("too-long",),
}


def return_fit(item: dict) -> str | None:
    """small | large | short | long | other | None from a Shopify return line: the shop's own reason
    (returnReasonDefinition), the older fixed reason, and any note."""
    reason = (item.get("returnReason") or "").upper()
    if reason == "SIZE_TOO_SMALL":
        return "small"
    if reason == "SIZE_TOO_LARGE":
        return "large"
    d = item.get("returnReasonDefinition") or {}
    handle = (d.get("handle") or "").lower()
    for kind, handles in FIT_HANDLES.items():
        if any(h == handle or handle.startswith(h + "-") for h in handles):
            return kind
    text = " ".join(x for x in (d.get("name"), item.get("returnReasonNote"), item.get("customerNote")) if x)
    found = fit_direction(text)
    if found:
        return found
    return "other" if (reason and reason != "UNKNOWN") or handle else None


def read_order(o: dict, products: dict) -> dict:
    """A GraphQL order -> {ref, at, cancelled, lines:[{sku,size,qty,price,checked,returned,returnFit}], skipped}."""
    from .results import _fitverse_attr, _line_problem, _shopify_line
    checked = {}
    for a in o.get("customAttributes") or []:
        if (a.get("key") or "").strip().lower() == "_fitverse":
            checked = _fitverse_attr(f"_fitverse: {a.get('value') or ''}")
    refunded: dict[int, int] = {}
    for rf in o.get("refunds") or []:
        for n in (rf.get("refundLineItems") or {}).get("nodes") or []:
            lid = gid_number((n.get("lineItem") or {}).get("id"))
            refunded[lid] = refunded.get(lid, 0) + int(n.get("quantity") or 0)
    returned: dict[int, int] = {}
    fits: dict[int, str] = {}
    for rt in (o.get("returns") or {}).get("nodes") or []:
        if (rt.get("status") or "").upper() in ("CANCELED", "CANCELLED", "DECLINED", "REQUESTED"):
            continue                                        # only returns the shop accepted
        for n in (rt.get("returnLineItems") or {}).get("nodes") or []:
            lid = gid_number(((n.get("fulfillmentLineItem") or {}).get("lineItem") or {}).get("id"))
            if lid is None:
                continue
            returned[lid] = returned.get(lid, 0) + int(n.get("quantity") or 0)
            f = return_fit(n)
            if f and (fits.get(lid) in (None, "other")):
                fits[lid] = f
    lines, skipped = [], []
    for li in (o.get("lineItems") or {}).get("nodes") or []:
        lid = gid_number(li.get("id"))
        sku, size = _shopify_line(li.get("sku") or "", li.get("name") or "", products)
        if not size and li.get("variantTitle"):
            size = li["variantTitle"].split("/")[-1].strip().upper() or None
        qty = int(li.get("quantity") or 0)
        try:
            price = float(((li.get("originalUnitPriceSet") or {}).get("shopMoney") or {}).get("amount"))
        except (TypeError, ValueError):
            price = None
        problem = _line_problem(o.get("name"), sku, size, qty, price)
        if problem:
            skipped.append(f"{o.get('name')}: {li.get('name') or sku}: {problem}")
            continue
        back = min(qty, max(refunded.get(lid, 0), returned.get(lid, 0)))
        lines.append({"sku": sku, "size": size.upper(), "qty": qty, "price": price, "checked": checked.get(sku.upper()),
                      "returned": back, "returnFit": fits.get(lid) if back else None})
    at = o.get("createdAt")
    try:
        at = datetime.fromisoformat(at.replace("Z", "+00:00")).astimezone(timezone.utc).replace(tzinfo=None) if at else utcnow()
    except ValueError:
        at = utcnow()
    return {"ref": (o.get("name") or "").strip()[:64], "at": at, "cancelled": bool(o.get("cancelledAt")), "lines": lines, "skipped": skipped}


def save(conn: ShopifyConnection, o: dict, products: dict | None = None) -> dict:
    """Store one Shopify order as sales, with Shopify's own count of returns (not added to earlier ones)."""
    from .results import _product_index, apply_returns, save_order
    products = products if products is not None else _product_index(conn.brand_id)
    r = read_order(o, products)
    oid = gid_number(o.get("id"))
    if oid and r["ref"]:
        m = SessionLocal.scalar(select(ShopifyOrder).where(ShopifyOrder.brand_id == conn.brand_id, ShopifyOrder.order_id == oid))
        if m is None:
            SessionLocal.add(ShopifyOrder(brand_id=conn.brand_id, order_id=oid, name=r["ref"]))
            conn.orders_seen += 1
        else:
            m.name, m.updated_at = r["ref"], utcnow()
    if not r["ref"]:
        return {"saved": False, "reason": "no order number"}
    if r["cancelled"] or not r["lines"]:
        SessionLocal.execute(delete(Sale).where(Sale.brand_id == conn.brand_id, Sale.order_ref == r["ref"]))
        return {"saved": False, "cancelled": r["cancelled"], "skipped": r["skipped"]}
    brand = SessionLocal.get(Brand, conn.brand_id)
    out = save_order(brand, r["ref"], r["at"], r["lines"], "shopify", products)
    apply_returns(conn.brand_id, r["ref"], r["lines"])
    return {"saved": True, **out, "skipped": r["skipped"]}


def sync_order(conn: ShopifyConnection, order_id: int) -> dict:
    data = Client(conn).graphql(Q_ORDER, {"id": f"gid://shopify/Order/{order_id}"})
    o = data.get("order")
    if not o:
        return {"saved": False, "reason": "order not found"}
    return save(conn, o)


def backfill(conn: ShopifyConnection, days: int = BACKFILL_DAYS, max_pages: int = 40) -> dict:
    """The last `days` days of orders, 25 at a time."""
    from .results import _product_index
    since = (utcnow() - timedelta(days=days)).strftime("%Y-%m-%d")
    products = _product_index(conn.brand_id)
    client, after, pages = Client(conn), None, 0
    totals = {"orders": 0, "saved": 0, "cancelled": 0, "lines": 0, "matched": 0, "skipped": []}
    while pages < max_pages:
        data = client.graphql(Q_ORDERS, {"after": after, "query": f"created_at:>={since}"})["orders"]
        for o in data["nodes"]:
            r = save(conn, o, products)
            totals["orders"] += 1
            totals["saved"] += bool(r.get("saved"))
            totals["cancelled"] += bool(r.get("cancelled"))
            totals["lines"] += r.get("lines", 0)
            totals["matched"] += r.get("matched", 0)
            totals["skipped"] += r.get("skipped", [])
        SessionLocal.commit()
        pages += 1
        if not data["pageInfo"]["hasNextPage"]:
            break
        after = data["pageInfo"]["endCursor"]
    conn.last_sync_at = utcnow()
    SessionLocal.commit()
    totals["skipped"] = totals["skipped"][:10]
    totals["complete"] = pages < max_pages
    return totals


# ------------------------------------------------------------------ webhooks

def handle_webhook(body: bytes, headers) -> tuple[int, str]:
    """Verify, de-duplicate and act on one webhook. Returns (HTTP status, what happened)."""
    if not secrets_to_try():
        return 500, "no app secret set"
    if not webhook_ok(body, headers.get("X-Shopify-Hmac-Sha256")):
        return 401, "bad signature"
    topic = (headers.get("X-Shopify-Topic") or "").strip().lower()
    shop = (headers.get("X-Shopify-Shop-Domain") or "").strip().lower()
    wid = (headers.get("X-Shopify-Webhook-Id") or "").strip()[:80]
    try:
        payload = json.loads(body or b"{}")
    except ValueError:
        return 400, "not JSON"
    if not isinstance(payload, dict):
        return 400, "not a JSON object"
    if wid:
        if SessionLocal.scalar(select(ShopifyEvent.id).where(ShopifyEvent.webhook_id == wid)):
            return 200, "already handled"
        SessionLocal.add(ShopifyEvent(webhook_id=wid, topic=topic[:40], shop=shop[:120]))
    conn = SessionLocal.scalar(select(ShopifyConnection).where(ShopifyConnection.shop == shop))
    result = "ignored"
    if topic == "shop/redact":
        result = redact_shop(shop)
    elif topic == "customers/redact":
        result = "nothing to delete: FitVerse keeps no Shopify customer details"
        if conn:
            ids = [i for i in (gid_number(x) for x in payload.get("orders_to_redact") or []) if i]
            if ids:
                SessionLocal.execute(delete(ShopifyOrder).where(ShopifyOrder.brand_id == conn.brand_id, ShopifyOrder.order_id.in_(ids)))
                result = f"forgot {len(ids)} order ids; sales keep no customer details"
    elif topic == "customers/data_request":
        result = "FitVerse keeps no Shopify customer details to send"
    elif conn is None or conn.status != "active":
        result = "shop not connected"
    elif topic == "app/uninstalled":
        conn.status, conn.token_enc, conn.refresh_enc, conn.token_expires_at = "uninstalled", None, None, None
        result = "uninstalled"
    elif topic in TOPICS:
        order_id = gid_number(payload.get("order_id") or (payload.get("order") or {}).get("id")
                              or (payload.get("id") if topic.startswith("orders/") else None))
        if order_id:
            try:
                r = sync_order(conn, order_id)
                result = "saved" if r.get("saved") else ("cancelled" if r.get("cancelled") else r.get("reason", "no lines"))
                conn.last_error = None
            except ShopifyError as e:
                conn.last_error = str(e)[:300]
                SessionLocal.commit()
                return 503, str(e)                       # Shopify retries later
        conn.last_event_at = utcnow()
    SessionLocal.commit()
    return 200, result


def redact_shop(shop: str) -> str:
    """48 hours after uninstalling, Shopify asks for the shop's data to be deleted."""
    conn = SessionLocal.scalar(select(ShopifyConnection).where(ShopifyConnection.shop == shop))
    if conn is None:
        return "nothing stored"
    SessionLocal.execute(delete(Sale).where(Sale.brand_id == conn.brand_id, Sale.source == "shopify"))
    SessionLocal.execute(delete(ShopifyOrder).where(ShopifyOrder.brand_id == conn.brand_id))
    SessionLocal.delete(conn)
    return "deleted the shop's orders and connection"


def prune_events(days: int = 7) -> int:
    n = SessionLocal.execute(delete(ShopifyEvent).where(ShopifyEvent.received_at < utcnow() - timedelta(days=days))).rowcount
    SessionLocal.commit()
    return n or 0


# ------------------------------------------------------------------ routes

def conn_out(c: ShopifyConnection | None) -> dict:
    base = {"available": enabled(), "simulated": simulated()}
    if c is None:
        return {**base, "connected": False}
    iso = lambda d: d.replace(tzinfo=timezone.utc).isoformat() if d else None  # noqa: E731
    return {**base, "connected": c.status == "active", "status": c.status, "shop": c.shop, "connectedAt": iso(c.connected_at),
            "lastEventAt": iso(c.last_event_at), "lastSyncAt": iso(c.last_sync_at), "ordersSeen": c.orders_seen,
            "problem": c.last_error}


def _brand() -> Brand:
    from .stores import _my_brand
    return _my_brand()


def _mine() -> ShopifyConnection | None:
    return SessionLocal.scalar(select(ShopifyConnection).where(ShopifyConnection.brand_id == _brand().id))


@bp.get("/brand/shopify")
@login_required
def status():
    return jsonify(conn_out(_mine()))


@bp.post("/brand/shopify/connect")
@login_required
@limiter.limit("20 per hour")
def connect():
    brand = _brand()
    if not enabled():
        raise ApiError(404, "not_available", "The Shopify connection isn't switched on yet.")
    shop = ((request.get_json(silent=True) or {}).get("shop") or "").strip().lower()
    shop = re.sub(r"^https?://", "", shop).split("/")[0]
    if shop and "." not in shop:
        shop += ".myshopify.com"
    if not SHOP_RE.match(shop):
        raise ApiError(422, "invalid_input", "Please check the highlighted fields.",
                       {"shop": "Use your shop's Shopify address, like yourshop.myshopify.com."})
    taken = SessionLocal.scalar(select(ShopifyConnection).where(ShopifyConnection.shop == shop, ShopifyConnection.brand_id != brand.id))
    if taken and taken.status == "active":
        raise ApiError(409, "shop_taken", "That shop is already connected to another FitVerse brand.")
    nonce = secrets.token_urlsafe(12)
    state = _state_serializer().dumps({"b": brand.id, "s": shop, "n": nonce})
    params = {"client_id": api_key(), "scope": SCOPES, "redirect_uri": callback_url(), "state": state}
    if simulated():
        url = _cfg("WEB_ORIGIN").rstrip("/") + "/dev/shopify/authorize?" + urlencode({**params, "shop": shop})
    else:
        url = f"https://{shop}/admin/oauth/authorize?" + urlencode(params)
    return jsonify({"url": url})


@bp.get("/shopify/callback")
@limiter.limit("60 per hour")
def callback():
    """Shopify sends the shop owner back here after they approve FitVerse."""
    web = _cfg("WEB_ORIGIN").rstrip("/")
    back = lambda result: redirect(f"{web}/brand?tab=results&shopify={result}#shopify")  # noqa: E731
    params = {k: v for k, v in request.args.items()}
    shop = (params.get("shop") or "").lower()
    if not SHOP_RE.match(shop) or not query_ok(params):
        return back("bad-signature")
    try:
        ts = int(params.get("timestamp") or 0)
    except ValueError:
        ts = 0
    if abs(time.time() - ts) > 600:
        return back("expired")
    try:
        st = _state_serializer().loads(params.get("state") or "", max_age=900)
    except (BadSignature, SignatureExpired):
        return back("start-in-fitverse")              # an install that didn't start from the Brand Hub
    if st.get("s") != shop or not params.get("code"):
        return back("bad-signature")
    brand = SessionLocal.get(Brand, st.get("b"))
    if brand is None:
        return back("start-in-fitverse")
    try:
        tokens = exchange(shop, {"code": params["code"]})
    except ShopifyError:
        return back("failed")
    granted = set((tokens.get("scope") or "").split(","))
    c = SessionLocal.scalar(select(ShopifyConnection).where(ShopifyConnection.shop == shop))
    if c and c.brand_id != brand.id:                   # the shop belonged to another brand before
        if c.status == "active":
            return back("shop-taken")
        SessionLocal.delete(c)
        SessionLocal.flush()
        c = None
    old = SessionLocal.scalar(select(ShopifyConnection).where(ShopifyConnection.brand_id == brand.id))
    if old is not None and (c is None or old.id != c.id):     # a brand connects one shop at a time
        SessionLocal.delete(old)
        SessionLocal.flush()
    if c is None:
        c = ShopifyConnection(brand_id=brand.id, shop=shop)
        SessionLocal.add(c)
    store_tokens(c, tokens)
    c.status, c.connected_at, c.last_error = "active", utcnow(), None
    if not {"read_orders", "read_returns"} <= granted:
        c.last_error = "Shopify didn't grant reading returns, so return reasons won't arrive." if "read_orders" in granted else "Shopify didn't grant reading orders."
    SessionLocal.commit()
    return back("connected")


@bp.post("/brand/shopify/sync")
@login_required
@limiter.limit("6 per hour")
def sync():
    c = _mine()
    if c is None or c.status != "active":
        raise ApiError(404, "not_connected", "Connect your Shopify shop first.")
    try:
        r = backfill(c)
    except ShopifyError as e:
        c.last_error = str(e)[:300]
        SessionLocal.commit()
        raise ApiError(502, "shopify_error", str(e))
    return jsonify({"result": r, **conn_out(c)})


@bp.delete("/brand/shopify")
@login_required
def disconnect():
    """Forget the shop's access. Sales already brought in stay (they hold no customer details)."""
    c = _mine()
    if c is not None:
        SessionLocal.delete(c)
        SessionLocal.commit()
    return jsonify(conn_out(None))


@bp.post("/shopify/webhooks")
@limiter.exempt
def webhooks():
    # No per-address limit: every shop's webhooks come from Shopify's own servers, so one limit would be
    # shared by all brands and a big sale could get real orders refused (found by eval_phase20). Forged
    # messages fail the signature check first, before any database work.
    code, msg = handle_webhook(request.get_data(), request.headers)
    return jsonify({"result": msg}), code


# ------------------------------------------------------------------ development: a pretend Shopify

class Simulator:
    """Stands in for Shopify in development and tests: an approval page, tokens, the GraphQL
    queries FitVerse sends, and signed webhooks. Shops live in memory."""
    shops: dict[str, dict] = {}
    codes: dict[str, str] = {}
    _ids = iter(range(5_000_000_000, 10**12))

    @classmethod
    def shop(cls, name: str) -> dict:
        return cls.shops.setdefault(name, {"orders": {}, "number": 1000, "tokens": set()})

    @classmethod
    def approve(cls, params: dict) -> str:
        """The owner pressed Allow: the callback address Shopify would send them to."""
        shop = params["shop"]
        code = secrets.token_hex(8)
        cls.codes[code] = shop
        back = {"code": code, "shop": shop, "state": params.get("state", ""), "timestamp": str(int(time.time()))}
        back["hmac"] = query_hmac(back, SIM_SECRET)
        return params["redirect_uri"] + "?" + urlencode(back)

    @classmethod
    def token(cls, shop: str, body: dict) -> dict:
        if body.get("client_secret") != SIM_SECRET:
            raise ShopifyError("wrong secret")
        if body.get("grant_type") == "refresh_token":
            if not str(body.get("refresh_token", "")).startswith("simrefresh_"):
                raise ShopifyError("bad refresh token")
        elif cls.codes.pop(body.get("code", ""), None) != shop:
            raise ShopifyError("bad code")
        tok = "simtoken_" + secrets.token_hex(8)
        cls.shop(shop)["tokens"].add(tok)
        return {"access_token": tok, "scope": SCOPES, "expires_in": 3600, "refresh_token": "simrefresh_" + secrets.token_hex(8),
                "refresh_token_expires_in": 7_776_000}

    @classmethod
    def place_order(cls, shop: str, lines: list[dict], fitverse: dict[str, str] | None = None, at: datetime | None = None) -> dict:
        """lines: [{sku, title, size, qty, price}]; fitverse: {SKU: size} as the widget's cart note."""
        s = cls.shop(shop)
        s["number"] += 1
        oid = next(cls._ids)
        order = {"id": f"gid://shopify/Order/{oid}", "name": f"#{s['number']}",
                 "createdAt": (at or datetime.now(timezone.utc)).strftime("%Y-%m-%dT%H:%M:%SZ"), "cancelledAt": None,
                 "customAttributes": [{"key": "_fitverse", "value": ",".join(f"{k}:{v}" for k, v in fitverse.items())}] if fitverse else [],
                 "lineItems": {"nodes": [{"id": f"gid://shopify/LineItem/{next(cls._ids)}", "sku": ln["sku"],
                                          "name": f"{ln.get('title', 'Item')} - {ln['size']}", "variantTitle": ln["size"],
                                          "quantity": ln.get("qty", 1), "originalUnitPriceSet": {"shopMoney": {"amount": str(ln.get("price", 999))}}}
                                         for ln in lines]},
                 "refunds": [], "returns": {"nodes": []}}
        s["orders"][oid] = order
        return order

    @classmethod
    def refund(cls, shop: str, oid: int, line_index: int, qty: int = 1) -> dict:
        o = cls.shop(shop)["orders"][oid]
        li = o["lineItems"]["nodes"][line_index]
        rf = {"id": f"gid://shopify/Refund/{next(cls._ids)}", "refundLineItems": {"nodes": [
            {"id": f"gid://shopify/RefundLineItem/{next(cls._ids)}", "quantity": qty, "lineItem": {"id": li["id"]}}]}}
        o["refunds"].append(rf)
        return {"id": gid_number(rf["id"]), "order_id": oid,
                "refund_line_items": [{"line_item_id": gid_number(li["id"]), "quantity": qty, "line_item": {"sku": li["sku"]}}]}

    @classmethod
    def make_return(cls, shop: str, oid: int, line_index: int, qty: int = 1, reason: str = "OTHER", handle: str | None = None,
                    name: str | None = None, note: str = "", status: str = "OPEN") -> dict:
        o = cls.shop(shop)["orders"][oid]
        li = o["lineItems"]["nodes"][line_index]
        rt = {"id": f"gid://shopify/Return/{next(cls._ids)}", "status": status, "returnLineItems": {"nodes": [{
            "id": f"gid://shopify/ReturnLineItem/{next(cls._ids)}", "quantity": qty, "returnReason": reason, "returnReasonNote": note,
            "customerNote": None, "returnReasonDefinition": {"handle": handle, "name": name or handle} if handle else None,
            "fulfillmentLineItem": {"lineItem": {"id": li["id"]}}}]}}
        o["returns"]["nodes"].append(rt)
        return {"id": gid_number(rt["id"]), "status": status.lower(), "order": {"id": oid}, "return_line_items": []}

    @classmethod
    def cancel(cls, shop: str, oid: int) -> dict:
        o = cls.shop(shop)["orders"][oid]
        o["cancelledAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        return {"id": oid, "name": o["name"], "cancelled_at": o["cancelledAt"]}

    @classmethod
    def graphql(cls, shop: str, query: str, variables: dict) -> dict:
        s = cls.shop(shop)
        if "FitVerseOrders(" in query:
            since = (variables.get("query") or "").removeprefix("created_at:>=")
            ids = sorted(i for i, o in s["orders"].items() if o["createdAt"][:10] >= since)
            start = int(variables.get("after") or 0)
            page = ids[start:start + 25]
            return {"orders": {"nodes": [s["orders"][i] for i in page],
                               "pageInfo": {"hasNextPage": start + 25 < len(ids), "endCursor": str(start + 25)}}}
        if "FitVerseOrder(" in query:
            return {"order": s["orders"].get(gid_number(variables.get("id")))}
        raise ShopifyError("the simulator doesn't know that query")

    @classmethod
    def webhook(cls, shop: str, topic: str, payload: dict, wid: str | None = None) -> tuple[bytes, dict]:
        body = json.dumps(payload).encode()
        return body, {"X-Shopify-Topic": topic, "X-Shopify-Shop-Domain": shop, "X-Shopify-Webhook-Id": wid or secrets.token_hex(12),
                      "X-Shopify-Hmac-Sha256": body_hmac(body, SIM_SECRET), "X-Shopify-API-Version": "2026-10"}


@bp.get("/dev/shopify/approve")
@login_required
def dev_approve():
    """Development only: the pretend Shopify approval page's Allow button."""
    if not simulated():
        raise ApiError(404, "not_found", "Not found.")
    params = {k: v for k, v in request.args.items()}
    if not SHOP_RE.match(params.get("shop", "")) or params.get("redirect_uri") != callback_url():
        raise ApiError(422, "invalid_input", "That approval link isn't right.")
    return jsonify({"next": Simulator.approve(params)})


@bp.post("/dev/shopify/event")
@login_required
def dev_event():
    """Development only: make something happen in the pretend shop, sent as a signed webhook."""
    if not simulated():
        raise ApiError(404, "not_found", "Not found.")
    c = _mine()
    if c is None:
        raise ApiError(404, "not_connected", "Connect your Shopify shop first.")
    b = request.get_json(silent=True) or {}
    kind = b.get("kind")
    if kind == "order":
        from .models import Product, ProductSize
        prods = SessionLocal.execute(select(Product.sku, Product.name, Product.price_inr, ProductSize.label).join(
            ProductSize, ProductSize.product_id == Product.id).where(Product.brand_id == c.brand_id).limit(40)).all()
        if not prods:
            raise ApiError(422, "no_products", "Add a product with sizes first.")
        p = prods[secrets.randbelow(len(prods))]
        sized = bool(b.get("sized", True))
        o = Simulator.place_order(c.shop, [{"sku": f"{p.sku}-{p.label}", "title": p.name, "size": p.label, "qty": 1, "price": p.price_inr or 999}],
                                  {p.sku: p.label} if sized else None)
        topic, payload = "orders/create", {"id": gid_number(o["id"]), "name": o["name"]}
    else:
        orders = Simulator.shop(c.shop)["orders"]
        if not orders:
            raise ApiError(422, "no_orders", "Place a pretend order first.")
        oid = max(orders)
        if kind == "refund":
            topic, payload = "refunds/create", Simulator.refund(c.shop, oid, 0)
        elif kind == "return":
            fit = b.get("fit") or "small"
            handles = {"small": "too-small", "large": "too-large", "other": "color"}
            topic, payload = "returns/approve", Simulator.make_return(c.shop, oid, 0, handle=handles.get(fit, "color"))
        elif kind == "cancel":
            topic, payload = "orders/cancelled", Simulator.cancel(c.shop, oid)
        else:
            raise ApiError(422, "invalid_input", "Unknown event.")
    body, headers = Simulator.webhook(c.shop, topic, payload)
    code, msg = handle_webhook(body, headers)
    return jsonify({"topic": topic, "result": msg, **conn_out(c)}), 200 if code == 200 else 502
