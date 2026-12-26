"""Phase 13 · Brand results: what FitVerse did for a brand this month.

Shops report their orders (secret-key API, the WooCommerce plugin, or a CSV export from Shopify or
anywhere else). Each order line carries the size the shopper's FitVerse check suggested for that
product on the shop's own site, if they checked. That lets a brand compare what sized and unsized
shoppers bought and returned. No customer details are ever sent or kept: only the shop's order
number, product, size, quantity and price.

"Returns avoided" is an estimate with a 95% range (Newcombe's method for a difference of two
proportions). It is shown only with enough orders on both sides, and only claimed when the whole
range is above zero. Shoppers who check their size may differ in other ways too; the page says so.
"""

from __future__ import annotations

import csv
import io
import math
import re
from datetime import datetime, timedelta, timezone

from flask import Blueprint, current_app, g, jsonify, request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import case, delete, distinct, func, select

from . import billing, gst
from .fitlearn import fit_direction
from .auth import login_required
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import SHOP_ADDRESS_LIMIT, limiter, shop_key_or_address
from .models import Brand, FitVerification, Product, ProductSize, ResultsEmail, Sale, StoreEvent, User

bp = Blueprint("results", __name__)

MIN_EACH_SIDE = 30          # order lines needed on each side before "returns avoided" is shown
RETURNS_SETTLE_DAYS = 30    # returns can still arrive this long after the month ends
MAX_LINES = 100
CSV_MAX_BYTES = 5 * 1024 * 1024
CSV_MAX_ROWS = 20_000
SIZE_RE = re.compile(r"^[A-Za-z0-9.+/ -]{1,12}$")


# ------------------------------------------------------------------ months (Indian time)

def month_bounds(month: str) -> tuple[datetime, datetime]:
    """'2026-12' -> (start, end) as naive UTC, for the calendar month in Indian time."""
    if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", month or ""):
        raise ApiError(422, "invalid_input", "Month must look like 2026-12.")
    y, m = map(int, month.split("-"))
    start = datetime(y, m, 1, tzinfo=gst.IST)
    end = datetime(y + (m == 12), m % 12 + 1, 1, tzinfo=gst.IST)
    to_utc = lambda d: d.astimezone(timezone.utc).replace(tzinfo=None)  # noqa: E731
    return to_utc(start), to_utc(end)


def month_of(at: datetime) -> str:
    return at.replace(tzinfo=timezone.utc).astimezone(gst.IST).strftime("%Y-%m")


def previous_month(month: str) -> str:
    y, m = map(int, month.split("-"))
    return f"{y - (m == 1)}-{(m - 2) % 12 + 1:02d}"


# ------------------------------------------------------------------ statistics

def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return 0.0, 1.0
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0.0, c - h), min(1.0, c + h)


def diff_range(k1: int, n1: int, k2: int, n2: int) -> tuple[float, float, float]:
    """p1 - p2 with its 95% range (Newcombe hybrid score, method 10): good with small counts."""
    p1, p2 = k1 / n1, k2 / n2
    l1, u1 = wilson(k1, n1)
    l2, u2 = wilson(k2, n2)
    d = p1 - p2
    lo = d - math.sqrt((p1 - l1) ** 2 + (u2 - p2) ** 2)
    hi = d + math.sqrt((u1 - p1) ** 2 + (p2 - l2) ** 2)
    return d, lo, hi


def returns_avoided(sized_items: int, sized_returned: int, other_items: int, other_returned: int, cost_inr: int) -> dict:
    """Unsized return rate minus sized return rate, applied to the sized items."""
    out = {"sizedItems": sized_items, "sizedReturned": sized_returned, "otherItems": other_items, "otherReturned": other_returned,
           "sizedRate": sized_returned / sized_items if sized_items else None,
           "otherRate": other_returned / other_items if other_items else None,
           "enough": sized_items >= MIN_EACH_SIDE and other_items >= MIN_EACH_SIDE, "minEachSide": MIN_EACH_SIDE}
    if not out["enough"]:
        return {**out, "verdict": "not_enough"}
    d, lo, hi = diff_range(other_returned, other_items, sized_returned, sized_items)
    est, low, high = d * sized_items, lo * sized_items, hi * sized_items
    verdict = "fewer" if lo > 0 else "more" if hi < 0 else "unclear"
    return {**out, "verdict": verdict, "avoided": round(est, 1), "avoidedLow": round(low, 1), "avoidedHigh": round(high, 1),
            "savedInr": round(max(0.0, est) * cost_inr), "savedLowInr": round(max(0.0, low) * cost_inr),
            "rateDiff": d, "rateDiffLow": lo, "rateDiffHigh": hi}


# ------------------------------------------------------------------ reporting sales

def _store_brand() -> tuple[Brand, str]:
    """A secret key (the shop's server) or the signed-in owner."""
    from .stores import _brand_for_store_request
    by_key = request.headers.get("Authorization", "").startswith("Bearer ")
    return _brand_for_store_request(), "api" if by_key else "owner"


class LineIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    sku: str = Field(min_length=1, max_length=64)
    size: str = Field(min_length=1, max_length=12)
    qty: int = Field(default=1, ge=1, le=1000)
    price: float = Field(ge=0, le=10_000_000)                 # per unit, in rupees
    checkedSize: str | None = Field(default=None, max_length=12)
    # With returnsIncluded: how many of this line the shop has taken back so far, and why (free text,
    # read for fit), or the shop's own fit value. Sent whole every time, so repeats can't double up.
    returned: int = Field(default=0, ge=0, le=1000)
    returnReason: str | None = Field(default=None, max_length=120)
    returnFit: str | None = Field(default=None, pattern="^(small|large|short|long|other)$")

    @field_validator("size", "checkedSize")
    @classmethod
    def _size(cls, v):
        if v is None:
            return v
        v = v.strip().upper()
        if not v:
            return None
        if not SIZE_RE.match(v):
            raise ValueError("Use the size label, like M or 32.")
        return v


class SaleIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    orderId: str = Field(min_length=1, max_length=64)
    orderedAt: datetime | None = None
    lines: list[LineIn] = Field(default_factory=list, max_length=MAX_LINES)
    checked: dict[str, str] | None = None                     # sku -> size, as the widget remembered it
    source: str | None = None
    # Phase 22: the shop sends the order's whole current state each time it changes.
    #   state "void": cancelled, failed, deleted or trashed: FitVerse removes the order.
    #   returnsIncluded: each line's `returned` is the total so far (not one more return).
    state: str = Field(default="paid", pattern="^(paid|void)$")
    returnsIncluded: bool = False


def _product_index(brand_id: int) -> dict[str, tuple[int, set[str]]]:
    rows = SessionLocal.execute(select(Product.id, Product.sku, ProductSize.label).outerjoin(
        ProductSize, ProductSize.product_id == Product.id).where(Product.brand_id == brand_id)).all()
    out: dict[str, tuple[int, set[str]]] = {}
    for pid, sku, label in rows:
        out.setdefault(sku.upper(), (pid, set()))[1].add((label or "").upper())
    return out


def _naive_utc(d: datetime | None) -> datetime:
    if d is None:
        return utcnow()
    return d.astimezone(timezone.utc).replace(tzinfo=None) if d.tzinfo else d


def save_order(brand: Brand, order_ref: str, ordered_at: datetime, lines: list[dict], source: str,
               products: dict | None = None) -> dict:
    """Insert or replace one order's lines. Returns already reported for a line (same sku and size)
    are kept, so a shop can safely send an order again after editing it."""
    products = products if products is not None else _product_index(brand.id)
    order_ref = order_ref.strip()[:64]
    old = list(SessionLocal.scalars(select(Sale).where(Sale.brand_id == brand.id, Sale.order_ref == order_ref)))
    # returns so far, totalled per product and size (an order can hold the same size on two lines),
    # then shared out again over the new lines
    kept: dict[tuple[str, str], list] = {}
    for s in old:
        if s.returned_qty:
            k = kept.setdefault((s.sku.upper(), s.size_label), [0, s.returned_at, s.return_fit])
            k[0] += s.returned_qty
            k[1] = max(k[1], s.returned_at) if k[1] and s.returned_at else (k[1] or s.returned_at)
            k[2] = k[2] or s.return_fit
    SessionLocal.execute(delete(Sale).where(Sale.brand_id == brand.id, Sale.order_ref == order_ref))
    SessionLocal.flush()
    matched = 0
    for i, ln in enumerate(lines, start=1):
        sku = ln["sku"].strip()[:64]
        pid, _labels = products.get(sku.upper(), (None, set()))
        matched += pid is not None
        left = kept.get((sku.upper(), ln["size"]), [0, None, None])
        take = min(left[0], ln["qty"])
        left[0] -= take
        SessionLocal.add(Sale(brand_id=brand.id, order_ref=order_ref, line=i, product_id=pid, sku=sku, size_label=ln["size"],
                              qty=ln["qty"], amount_paise=round(ln["price"] * 100) * ln["qty"], checked_size=ln.get("checked"),
                              returned_qty=take, returned_at=left[1] if take else None,
                              return_fit=(ln.get("returnFit") or left[2]) if (take or ln.get("returnFit")) else None,
                              source=source, ordered_at=ordered_at))
    return {"lines": len(lines), "matched": matched, "replaced": bool(old)}


def apply_returns(brand_id: int, order_ref: str, lines: list[dict], products: dict | None = None,
                  log_source: str | None = None) -> dict:
    """Set each saved line's returns to the shop's own total (lines[i]["returned"], ["returnFit"]),
    in the order save_order stored them. With log_source, a return that is new (the total went up)
    is also logged for Insights, once."""
    SessionLocal.flush()
    rows = list(SessionLocal.scalars(select(Sale).where(Sale.brand_id == brand_id, Sale.order_ref == order_ref.strip()[:64]).order_by(Sale.line)))
    returned, fits = 0, []
    for s, ln in zip(rows, lines):
        back = max(0, min(int(ln.get("returned") or 0), s.qty))
        if s.returned_qty != back:
            s.returned_at = (s.returned_at or utcnow()) if back else None
        if log_source and back > (ln.get("_was") or 0) and s.product_id:
            from .stores import event
            event(brand_id, "return", s.product_id, None, s.size_label, ln.get("returnReason"))
        s.returned_qty, s.return_fit = back, (ln.get("returnFit") if back else None)
        returned += back
        fits.append(s.return_fit)
    return {"returned": returned, "returnFits": fits}


@bp.post("/sales")
@limiter.limit("600 per minute", key_func=shop_key_or_address)
@limiter.limit(SHOP_ADDRESS_LIMIT)
def report_sale():
    brand, how = _store_brand()
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "bad_request", "Expected a JSON body.")
    body = SaleIn.model_validate(data)
    ref = body.orderId.strip()[:64]
    if body.state == "void":
        n = SessionLocal.execute(delete(Sale).where(Sale.brand_id == brand.id, Sale.order_ref == ref)).rowcount
        SessionLocal.commit()
        return jsonify({"ok": True, "removed": n or 0}), 200
    if not body.lines:
        raise ApiError(422, "invalid_input", "Please check the highlighted fields.", {"lines": "Send at least one line."})
    checked = {k.strip().upper(): v.strip().upper() for k, v in (body.checked or {}).items() if isinstance(v, str) and v.strip()}
    lines = [{"sku": ln.sku, "size": ln.size, "qty": ln.qty, "price": ln.price,
              "checked": ln.checkedSize or checked.get(ln.sku.strip().upper())} for ln in body.lines]
    src = body.source if body.source in ("woocommerce", "api") else "api"
    was: dict[tuple[str, str], int] = {}
    if body.returnsIncluded:                                   # returns already counted, per product and size
        for s in SessionLocal.scalars(select(Sale).where(Sale.brand_id == brand.id, Sale.order_ref == ref)):
            k = (s.sku.upper(), s.size_label)
            was[k] = was.get(k, 0) + s.returned_qty
    r = save_order(brand, ref, _naive_utc(body.orderedAt), lines, src)
    if body.returnsIncluded:
        for ln, src_ln in zip(lines, body.lines):
            back = min(src_ln.returned, ln["qty"])
            k = (ln["sku"].strip().upper(), ln["size"])
            ln["_was"] = min(was.get(k, 0), back)             # share what was already counted over the lines
            was[k] = was.get(k, 0) - ln["_was"]
            ln["returned"], ln["returnReason"] = back, src_ln.returnReason
            ln["returnFit"] = fit_direction(src_ln.returnReason, src_ln.returnFit) if back else None
        r.update(apply_returns(brand.id, ref, lines, log_source=src))
    SessionLocal.commit()
    return jsonify({"ok": True, **r}), 200 if r["replaced"] else 201


@bp.delete("/sales/<path:order_ref>")
@limiter.limit("120 per minute", key_func=shop_key_or_address)
@limiter.limit(SHOP_ADDRESS_LIMIT)
def cancel_sale(order_ref: str):
    """A cancelled order: its lines are removed."""
    brand, _ = _store_brand()
    n = SessionLocal.execute(delete(Sale).where(Sale.brand_id == brand.id, Sale.order_ref == order_ref.strip())).rowcount
    SessionLocal.commit()
    return jsonify({"ok": True, "removed": n or 0})


def mark_returned(brand_id: int, order_ref: str | None, sku: str, size: str, qty: int = 1, fit: str | None = None) -> bool:
    """Called by POST /returns when it names the order. True if a sold line took the return."""
    if not order_ref:
        return False
    rows = list(SessionLocal.scalars(select(Sale).where(
        Sale.brand_id == brand_id, Sale.order_ref == order_ref.strip(), func.upper(Sale.sku) == sku.strip().upper(),
        Sale.size_label == size.strip().upper()).order_by(Sale.line)))
    left = qty
    for s in rows:
        room = s.qty - s.returned_qty
        take = min(room, left)
        if take > 0:
            s.returned_qty += take
            s.returned_at = utcnow()
            s.return_fit = fit or s.return_fit
            left -= take
    return left < qty


# ------------------------------------------------------------------ CSV import (Shopify export, or simple)

SIMPLE = ["order_id", "date", "sku", "size", "qty", "price"]


def _date(v: str) -> datetime | None:
    v = (v or "").strip()
    if not v:
        return None
    for fmt in ("%Y-%m-%d %H:%M:%S %z", "%Y-%m-%dT%H:%M:%S%z", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            d = datetime.strptime(v.replace("Z", "+0000"), fmt)
        except ValueError:
            continue
        if d.tzinfo is None:
            d = d.replace(tzinfo=gst.IST)          # a date without a zone is Indian time
        return d.astimezone(timezone.utc).replace(tzinfo=None)
    return None


def _num(v: str, default: float | None = None) -> float | None:
    v = re.sub(r"[₹,\s]|Rs\.?|INR", "", (v or ""), flags=re.I)
    try:
        return float(v)
    except ValueError:
        return default


def _fitverse_attr(note: str) -> dict[str, str]:
    """Shopify 'Note Attributes' cell: '_fitverse: KC-9:M,KC-2:L' (one attribute per line)."""
    for line in (note or "").splitlines():
        k, _, v = line.partition(":")
        if k.strip().lower() == "_fitverse":
            out = {}
            for pair in v.split(","):
                sku, _, size = pair.strip().rpartition(":")
                if sku and size:
                    out[sku.strip().upper()] = size.strip().upper()
            return out
    return {}


def _shopify_line(sku: str, name: str, products: dict) -> tuple[str, str | None]:
    """Shopify sells variants: the SKU is often 'KC-9-M' and the name 'Kurta - M' or 'Kurta - Indigo / M'.
    Returns (FitVerse product SKU, size)."""
    sku = (sku or "").strip()
    tail = name.rsplit(" - ", 1)[1] if " - " in name else ""
    options = [o.strip().upper() for o in tail.split("/") if o.strip()]
    if sku.upper() in products:
        labels = products[sku.upper()][1]
        size = next((o for o in options if o in labels), options[-1] if options else None)
        return sku, size
    for sep in ("-", "_", "/", " "):
        base, _, last = sku.rpartition(sep)
        if base and base.upper() in products and (last.upper() in products[base.upper()][1] or last.upper() in options):
            return base, last.upper()
    return sku, options[-1] if options else None


def _line_problem(ref, sku, size, qty, price) -> str | None:
    if not ref:
        return "no order number"
    if not sku:
        return "no SKU"
    if not size:
        return "no size"
    if not SIZE_RE.match(size):
        return "size not readable"
    if qty is None or qty < 1 or qty != int(qty):
        return "quantity not a whole number"
    if price is None or price < 0:
        return "price not readable"
    return None


def import_csv(brand: Brand, text: str) -> dict:
    rows = list(csv.reader(io.StringIO(text)))
    if not rows:
        raise ApiError(422, "invalid_input", "That file is empty.")
    if len(rows) > CSV_MAX_ROWS + 1:
        raise ApiError(422, "invalid_input", f"Up to {CSV_MAX_ROWS:,} rows at a time, please. Split the file by month.")
    head = [h.strip().lower() for h in rows[0]]
    col = {h: i for i, h in enumerate(head)}
    shopify = "name" in col and "lineitem sku" in col and "lineitem quantity" in col
    if not shopify and not all(h in col for h in SIMPLE):
        raise ApiError(422, "invalid_input", "We couldn't read that file. Use a Shopify order export, or columns: "
                       + ", ".join(SIMPLE) + " (and optionally checked_size, returned, return_reason).")
    products = _product_index(brand.id)
    orders: dict[str, dict] = {}
    skipped: list[str] = []

    def cell(r, name):
        i = col.get(name)
        return r[i].strip() if i is not None and i < len(r) else ""

    for n, r in enumerate(rows[1:], start=2):
        if not any(c.strip() for c in r):
            continue
        if shopify:
            ref = cell(r, "name")
            o = orders.setdefault(ref, {"at": None, "checked": {}, "lines": [], "refunded": False, "cancelled": False})
            o["at"] = o["at"] or _date(cell(r, "created at"))
            o["checked"] = o["checked"] or _fitverse_attr(cell(r, "note attributes"))
            o["refunded"] = o["refunded"] or cell(r, "financial status").lower() == "refunded"
            o["cancelled"] = o["cancelled"] or bool(cell(r, "cancelled at"))
            sku, size = _shopify_line(cell(r, "lineitem sku"), cell(r, "lineitem name"), products)
            qty, price = _num(cell(r, "lineitem quantity")), _num(cell(r, "lineitem price"))
            returned, reason = None, ""
        else:
            ref = cell(r, "order_id")
            o = orders.setdefault(ref, {"at": None, "checked": {}, "lines": [], "refunded": False, "cancelled": False})
            o["at"] = o["at"] or _date(cell(r, "date"))
            sku, size = cell(r, "sku"), (cell(r, "size").upper() or None)
            qty, price = _num(cell(r, "qty")), _num(cell(r, "price"))
            returned = _num(cell(r, "returned"), 0)
            reason = cell(r, "return_reason")
            if cell(r, "checked_size"):
                o["checked"][sku.upper()] = cell(r, "checked_size").upper()
        problem = _line_problem(ref, sku, size, qty, price)
        if problem:
            if len(skipped) < 10:
                skipped.append(f"Row {n}: {problem}")
            o["skipped"] = o.get("skipped", 0) + 1
            continue
        o["lines"].append({"sku": sku, "size": size.upper(), "qty": int(qty), "price": price, "returned": int(returned or 0),
                           "returnFit": fit_direction(reason) if returned else None})

    saved = lines = matched = cancelled = sized = 0
    for ref, o in orders.items():
        if not ref or not o["lines"]:
            continue
        if o["cancelled"]:
            SessionLocal.execute(delete(Sale).where(Sale.brand_id == brand.id, Sale.order_ref == ref))
            cancelled += 1
            continue
        if o["at"] is None:
            if len(skipped) < 10:
                skipped.append(f"Order {ref}: no readable date")
            continue
        for ln in o["lines"]:
            ln["checked"] = o["checked"].get(ln["sku"].upper())
            sized += ln["checked"] is not None
        r = save_order(brand, ref, o["at"], o["lines"], "csv", products)
        SessionLocal.flush()                                 # the new lines, so their returns can be set below
        saved += 1
        lines += r["lines"]
        matched += r["matched"]
        rows_now = list(SessionLocal.scalars(select(Sale).where(Sale.brand_id == brand.id, Sale.order_ref == ref.strip()[:64]).order_by(Sale.line)))
        for s, ln in zip(rows_now, o["lines"]):
            back = s.qty if o["refunded"] else min(s.qty, ln.get("returned", 0))
            if back > s.returned_qty:
                s.returned_qty, s.returned_at = back, s.returned_at or utcnow()
    SessionLocal.commit()
    return {"format": "shopify" if shopify else "simple", "orders": saved, "lines": lines, "matched": matched,
            "sizedLines": sized, "cancelled": cancelled, "skipped": skipped}


@bp.post("/brand/sales/import")
@login_required
@limiter.limit("20 per hour")
def import_sales():
    from .stores import _my_brand
    b = _my_brand()
    f = request.files.get("file")                       # an upload (multipart + X-FitVerse header, like photos)
    if not f:
        raise ApiError(422, "invalid_input", "Choose a CSV file to upload.")
    raw = f.read(CSV_MAX_BYTES + 1)
    if len(raw) > CSV_MAX_BYTES:
        raise ApiError(413, "too_large", "That file is over 5 MB. Export one month at a time.")
    text = raw.decode("utf-8-sig", errors="replace")
    return jsonify(import_csv(b, text))


# ------------------------------------------------------------------ the month's results

def _count(q) -> int:
    return int(SessionLocal.scalar(q) or 0)


def compute(b: Brand, month: str) -> dict:
    start, end = month_bounds(month)
    ev = lambda kind: select(func.count()).select_from(StoreEvent).where(  # noqa: E731
        StoreEvent.brand_id == b.id, StoreEvent.kind == kind, StoreEvent.created_at >= start, StoreEvent.created_at < end)
    checks = billing.size_checks(b.id, start, end)
    page_checks = _count(ev("fit_check"))
    shoppers = _count(select(func.count(distinct(StoreEvent.user_id))).where(
        StoreEvent.brand_id == b.id, StoreEvent.kind == "fit_check", StoreEvent.created_at >= start, StoreEvent.created_at < end))
    outcomes = dict(SessionLocal.execute(select(StoreEvent.detail, func.count()).where(
        StoreEvent.brand_id == b.id, StoreEvent.kind == "fit_check", StoreEvent.created_at >= start,
        StoreEvent.created_at < end).group_by(StoreEvent.detail)).all())
    fits = {"green": outcomes.get("green", 0), "amber": outcomes.get("amber", 0),
            "none": sum(v for k, v in outcomes.items() if k and k.startswith("red")),
            "unknown": outcomes.get(None, 0)}

    # sizes shoppers needed that the chart doesn't have, by product
    missing = []
    gap_rows = SessionLocal.execute(select(StoreEvent.product_id, StoreEvent.detail, func.count()).where(
        StoreEvent.brand_id == b.id, StoreEvent.kind == "fit_check", StoreEvent.detail.like("red:%"),
        StoreEvent.created_at >= start, StoreEvent.created_at < end).group_by(StoreEvent.product_id, StoreEvent.detail)).all()
    by_product: dict[int, dict] = {}
    for pid, detail, n in gap_rows:
        by_product.setdefault(pid, {"above": 0, "below": 0, "between": 0})[detail.split(":", 1)[1]] += n
    if by_product:
        prods = {p.id: p for p in SessionLocal.scalars(select(Product).where(Product.id.in_(by_product)))}
        labels: dict[int, list[str]] = {}
        for pid, label in SessionLocal.execute(select(ProductSize.product_id, ProductSize.label).where(
                ProductSize.product_id.in_(by_product)).order_by(ProductSize.product_id, ProductSize.position)).all():
            labels.setdefault(pid, []).append(label)
        for pid, c in sorted(by_product.items(), key=lambda x: -sum(x[1].values()))[:8]:
            p = prods.get(pid)
            if not p:
                continue
            ls = labels.get(pid, [])
            missing.append({"sku": p.sku, "name": p.name, **c, "total": sum(c.values()),
                            "largest": ls[-1] if ls else None, "smallest": ls[0] if ls else None})

    # sales and returns on orders placed this month
    srow = SessionLocal.execute(select(
        func.count(distinct(Sale.order_ref)), func.coalesce(func.sum(Sale.qty), 0), func.coalesce(func.sum(Sale.amount_paise), 0),
    ).where(Sale.brand_id == b.id, Sale.ordered_at >= start, Sale.ordered_at < end)).one()
    orders, items, revenue = int(srow[0] or 0), int(srow[1] or 0), int(srow[2] or 0)
    sized_orders = _count(select(func.count(distinct(Sale.order_ref))).where(
        Sale.brand_id == b.id, Sale.ordered_at >= start, Sale.ordered_at < end, Sale.checked_size.is_not(None)))

    def side(sized: bool):
        cond = Sale.checked_size.is_not(None) if sized else Sale.checked_size.is_(None)
        r = SessionLocal.execute(select(func.coalesce(func.sum(Sale.qty), 0), func.coalesce(func.sum(Sale.returned_qty), 0),
                                        func.coalesce(func.sum(Sale.amount_paise), 0)).where(
            Sale.brand_id == b.id, Sale.ordered_at >= start, Sale.ordered_at < end, cond)).one()
        return int(r[0]), int(r[1]), int(r[2])

    s_items, s_ret, s_rev = side(True)
    o_items, o_ret, _ = side(False)
    same = _count(select(func.coalesce(func.sum(Sale.qty), 0)).where(
        Sale.brand_id == b.id, Sale.ordered_at >= start, Sale.ordered_at < end, Sale.checked_size.is_not(None),
        Sale.checked_size == Sale.size_label))
    verified = _count(select(func.count()).select_from(FitVerification).join(Product, Product.id == FitVerification.product_id).where(
        Product.brand_id == b.id, FitVerification.created_at >= start, FitVerification.created_at < end))
    exchanges = _count(select(func.count()).select_from(StoreEvent).where(
        StoreEvent.brand_id == b.id, StoreEvent.kind == "return", StoreEvent.detail == "fit verified exchange",
        StoreEvent.created_at >= start, StoreEvent.created_at < end))
    views = _count(ev("view"))
    return {
        "month": month, "label": datetime(int(month[:4]), int(month[5:]), 1).strftime("%B %Y"),
        "checks": checks, "pageChecks": page_checks, "shoppers": shoppers, "views": views,
        "checkRate": page_checks / views if views else None,
        "qrScans": _count(ev("qr_scan")), "tryOns": _count(ev("try_on")),
        "fits": fits, "missing": missing,
        "sales": {"orders": orders, "items": items, "revenuePaise": revenue, "sizedOrders": sized_orders,
                  "sizedItems": s_items, "sizedRevenuePaise": s_rev,
                  "sizedShare": s_items / items if items else None,
                  "boughtSuggested": same, "boughtSuggestedShare": same / s_items if s_items else None},
        "returns": returns_avoided(s_items, s_ret, o_items, o_ret, b.return_cost_inr),
        "returnsStillOpen": utcnow() < end + timedelta(days=RETURNS_SETTLE_DAYS),
        "verified": {"issued": verified, "exchanges": exchanges},
        "returnCostInr": b.return_cost_inr,
    }


def trend(b: Brand, month: str, n: int = 6) -> list[dict]:
    """Size checks and sales for the n months up to this one (oldest first), for the small chart."""
    months = [month]
    while len(months) < n:
        months.insert(0, previous_month(months[0]))
    out = []
    for m in months:
        start, end = month_bounds(m)
        row = SessionLocal.execute(select(func.coalesce(func.sum(Sale.qty), 0), func.coalesce(func.sum(
            case((Sale.checked_size.is_not(None), Sale.qty), else_=0)), 0)).where(
            Sale.brand_id == b.id, Sale.ordered_at >= start, Sale.ordered_at < end)).one()
        out.append({"month": m, "label": datetime(int(m[:4]), int(m[5:]), 1).strftime("%b %Y"),
                    "checks": billing.size_checks(b.id, start, end), "items": int(row[0]), "sizedItems": int(row[1])})
    return out


def months_with_data(b: Brand) -> list[str]:
    firsts = [SessionLocal.scalar(select(func.min(StoreEvent.created_at)).where(StoreEvent.brand_id == b.id)),
              SessionLocal.scalar(select(func.min(Sale.ordered_at)).where(Sale.brand_id == b.id)), b.created_at]
    first = min(d for d in firsts if d)
    out, m, last = [], month_of(first), month_of(utcnow())
    while m <= last and len(out) < 36:
        out.append(m)
        y, mm = map(int, m.split("-"))
        m = f"{y + (mm == 12)}-{mm % 12 + 1:02d}"
    return out[::-1][:24]


@bp.get("/brand/results")
@login_required
def get_results():
    from .stores import _my_brand
    b = _my_brand()
    months = months_with_data(b)
    month = request.args.get("month") or months[0]
    now = compute(b, month)
    before = compute(b, previous_month(month))
    return jsonify({"results": now, "previous": before, "months": months, "trend": trend(b, month),
                    "settings": {"returnCostInr": b.return_cost_inr, "monthlyEmail": b.results_email},
                    "hasSales": SessionLocal.scalar(select(Sale.id).where(Sale.brand_id == b.id).limit(1)) is not None})


class SettingsIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    returnCostInr: int | None = Field(default=None, ge=0, le=5000)
    monthlyEmail: bool | None = None


@bp.put("/brand/results/settings")
@login_required
def results_settings():
    from .stores import _my_brand
    b = _my_brand()
    body = SettingsIn.model_validate(request.get_json(silent=True) or {})
    if body.returnCostInr is not None:
        b.return_cost_inr = body.returnCostInr
    if body.monthlyEmail is not None:
        b.results_email = body.monthlyEmail
    SessionLocal.commit()
    return jsonify({"settings": {"returnCostInr": b.return_cost_inr, "monthlyEmail": b.results_email}})


# ------------------------------------------------------------------ the monthly email

def _inr(paise: int) -> str:
    rupees = round(paise / 100)
    s = str(rupees)
    if len(s) > 3:                                         # Indian grouping: 1,23,456
        head, tail = s[:-3], s[-3:]
        head = re.sub(r"(\d)(?=(\d\d)+$)", r"\1,", head)
        s = f"{head},{tail}"
    return "₹" + s


def email_text(b: Brand, owner: User, r: dict, prev: dict) -> tuple[str, str]:
    origin = current_app.config["WEB_ORIGIN"]
    first = owner.name.split()[0] if owner.name else "there"

    def change(a, z):
        if not z:
            return ""
        d = round((a - z) / z * 100)
        return f" ({'+' if d >= 0 else ''}{d}% on {prev['label'].split()[0]})"

    lines = [f"Hi {first},", "", f"Here's what FitVerse did for {b.name} in {r['label']}.", "",
             f"• Size checks: {r['checks']:,}{change(r['checks'], prev['checks'])}"]
    if r["pageChecks"]:
        good = r["fits"]["green"] + r["fits"]["amber"]
        lines.append(f"• Shoppers who found a size that fits: {good:,} of {r['pageChecks']:,} checks")
    s = r["sales"]
    if s["items"]:
        lines.append(f"• Items sold that you told us about: {s['items']:,}, of which {s['sizedItems']:,} "
                     f"({round((s['sizedShare'] or 0) * 100)}%) went to shoppers who checked their size")
    ret = r["returns"]
    if ret["verdict"] == "fewer":
        lines.append(f"• Returns: {round(ret['sizedRate'] * 100, 1)}% for shoppers who checked their size, against "
                     f"{round(ret['otherRate'] * 100, 1)}% for the rest. About {ret['avoided']:.0f} returns avoided "
                     f"(between {ret['avoidedLow']:.0f} and {ret['avoidedHigh']:.0f}), roughly {_inr(ret['savedInr'] * 100)} saved.")
    elif ret["verdict"] in ("unclear", "more"):
        lines.append(f"• Returns: {round(ret['sizedRate'] * 100, 1)}% with a size check, {round(ret['otherRate'] * 100, 1)}% without. "
                     "Not a clear difference yet: we'll keep watching.")
    if r["missing"]:
        m = r["missing"][0]
        need = (f"bigger than {m['largest']}" if m["above"] >= max(m["below"], m["between"]) else
                f"smaller than {m['smallest']}" if m["below"] >= m["between"] else "a different shape of the same size")
        lines.append(f"• Size you're missing: {m['total']} shoppers needed {m['name']} {need}.")
    if r["verified"]["issued"]:
        lines.append(f"• Fit Verified codes given: {r['verified']['issued']}")
    lines += ["", f"See the full results: {origin}/brand?tab=results&month={r['month']}", "",
              f"To stop these emails: {origin}/brand?tab=results (Monthly email: off).", "", "— FitVerse"]
    return f"{b.name}: your FitVerse results for {r['label']}", "\n".join(lines)


def send_monthly(month: str | None = None, dry_run: bool = False) -> dict:
    """Email every active brand that wants it, once per month. Safe to run every day."""
    from .mailer import send
    month = month or previous_month(month_of(utcnow()))
    _, end = month_bounds(month)
    sent, skipped, quiet = [], 0, 0
    for b in SessionLocal.scalars(select(Brand).where(Brand.paused_at.is_(None), Brand.results_email.is_(True),
                                                      Brand.created_at < end).order_by(Brand.id)):
        if SessionLocal.scalar(select(ResultsEmail.id).where(ResultsEmail.brand_id == b.id, ResultsEmail.month == month)):
            skipped += 1
            continue
        r = compute(b, month)
        if not (r["checks"] or r["sales"]["items"] or r["qrScans"] or r["views"]):
            quiet += 1                                      # nothing happened: no email
            continue
        owner = SessionLocal.get(User, b.owner_id)
        if not owner:
            continue
        subject, text = email_text(b, owner, r, compute(b, previous_month(month)))
        if not dry_run:
            SessionLocal.add(ResultsEmail(brand_id=b.id, month=month))
            SessionLocal.commit()                           # recorded first: a crash can't send twice
            send(owner.email, subject, text)
        sent.append({"brand": b.name, "to": owner.email, "subject": subject})
    return {"month": month, "sent": sent, "alreadySent": skipped, "nothingToReport": quiet, "dryRun": dry_run}
