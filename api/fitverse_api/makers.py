"""Phase 8 · Maker Network and Creator Shop.

Maker Network: a brand (from Brand Hub) asks the designer of a Trend Board design to let them
produce it: quantity, pieces per size and what they'll pay the designer. The designer accepts or
declines. Once accepted, the brand gets graded spec sheets (XS–XXL) and the designer's email,
and the design shows "In production with <brand>".

Creator Shop: a designer lists a published design as a paid template. While listed it can't be
remixed for free. A buyer requests it; the designer replies with how to pay (e.g. a UPI ID), then
marks it paid, and the buyer gets their own copy, which they can stitch or edit but not publish.
No money passes through FitVerse in v1.
"""

from __future__ import annotations

import secrets

from flask import Blueprint, g, jsonify, request
from sqlalchemy import func, select

from . import design_spec as ds
from .storage import DESIGNS
from .auth import current_user, login_required
from .db import SessionLocal, utcnow
from .designs import MAX_DESIGNS, _board_design, _first_name, listings, summary
from .errors import ApiError
from .extensions import limiter
from .models import Brand, CreatorListing, Design, DesignVote, ListingRequest, ProductionRequest, User

bp = Blueprint("makers", __name__)

SIZE_LABELS = ds.SIZE_LABELS
MAX_PIECES = 100_000


def _json() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "bad_request", "Expected a JSON body.")
    return data


def _text(v, n: int) -> str | None:
    t = " ".join(str(v or "").split())
    return t[:n] or None


def _int(v, lo: int, hi: int, what: str) -> int:
    if isinstance(v, bool) or not isinstance(v, int) or not lo <= v <= hi:
        raise ApiError(422, "invalid_input", f"{what} must be a whole number from {lo:,} to {hi:,}.")
    return v


def _my_brand() -> Brand:
    b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == g.user.id))
    if b is None:
        raise ApiError(404, "no_brand", "Set up your brand in Brand Hub first.")
    return b


def _design_brief(d: Design) -> dict:
    return {"id": d.id, "name": d.name, "template": d.params["template"], "params": d.params, "summary": summary(d.params),
            "thumb": f"/api/v1/designs/{d.id}/thumb?v={d.thumb[-12:-4]}" if d.thumb and d.published_at and not d.hidden else None}


# ------------------------------------------------------------------ Maker Network

def _pr_out(r: ProductionRequest, d: Design, b: Brand, as_brand: bool) -> dict:
    out = {"id": r.id, "design": _design_brief(d), "brand": {"name": b.name, "city": b.city, "slug": b.slug},
           "quantity": r.quantity, "sizes": r.sizes, "offerInr": r.offer_inr, "message": r.message, "status": r.status,
           "reply": r.reply, "createdAt": r.created_at.isoformat() + "Z",
           "respondedAt": r.responded_at.isoformat() + "Z" if r.responded_at else None}
    designer = SessionLocal.get(User, d.user_id)
    out["designer"] = _first_name(designer)
    if as_brand and r.status == "accepted" and designer:
        out["designerEmail"] = designer.email      # shared because the designer accepted
    return out


@bp.post("/trends/<int:did>/production-requests")
@login_required
@limiter.limit("60 per hour")
def request_production(did: int):
    d = _board_design(did)
    b = _my_brand()
    if d.user_id == g.user.id:
        raise ApiError(422, "own_design", "That's your own design.")
    data = _json()
    sizes_in = data.get("sizes")
    if not isinstance(sizes_in, dict) or not sizes_in:
        raise ApiError(422, "invalid_input", "Say how many pieces of each size.")
    sizes = {}
    for label, n in sizes_in.items():
        if label not in SIZE_LABELS:
            raise ApiError(422, "invalid_input", f"Sizes are {', '.join(SIZE_LABELS)}.")
        n = _int(n, 0, MAX_PIECES, f"Pieces of {label}")
        if n:
            sizes[label] = n
    qty = sum(sizes.values())
    if not 1 <= qty <= MAX_PIECES:
        raise ApiError(422, "invalid_input", "Ask for at least one piece.")
    offer = _int(data.get("offerInr"), 100, 10_000_000, "The offer (₹)")
    open_req = SessionLocal.scalar(select(ProductionRequest).where(
        ProductionRequest.design_id == d.id, ProductionRequest.brand_id == b.id, ProductionRequest.status == "sent"))
    if open_req:
        raise ApiError(409, "exists", "You already have a request waiting on this design.")
    r = ProductionRequest(design_id=d.id, brand_id=b.id, quantity=qty, sizes=sizes, offer_inr=offer,
                          message=_text(data.get("message"), 500), status="sent")
    SessionLocal.add(r)
    SessionLocal.commit()
    return jsonify({"request": _pr_out(r, d, b, as_brand=True)}), 201


@bp.get("/production-requests")
@login_required
def production_requests():
    """role=designer: requests for my designs; role=brand: requests my brand sent."""
    role = request.args.get("role", "designer")
    if role == "brand":
        b = _my_brand()
        rows = SessionLocal.execute(select(ProductionRequest, Design).join(Design, Design.id == ProductionRequest.design_id)
                                    .where(ProductionRequest.brand_id == b.id).order_by(ProductionRequest.id.desc())).all()
        return jsonify({"requests": [_pr_out(r, d, b, as_brand=True) for r, d in rows]})
    if role != "designer":
        raise ApiError(422, "invalid_input", "role is designer or brand.")
    rows = SessionLocal.execute(select(ProductionRequest, Design, Brand).join(Design, Design.id == ProductionRequest.design_id)
                                .join(Brand, Brand.id == ProductionRequest.brand_id)
                                .where(Design.user_id == g.user.id).order_by(ProductionRequest.id.desc())).all()
    return jsonify({"requests": [_pr_out(r, d, b, as_brand=False) for r, d, b in rows]})


def _pr_for(rid: int) -> tuple[ProductionRequest, Design, Brand, bool]:
    r = SessionLocal.get(ProductionRequest, rid)
    if r is None:
        raise ApiError(404, "not_found", "That request doesn't exist.")
    d, b = SessionLocal.get(Design, r.design_id), SessionLocal.get(Brand, r.brand_id)
    if d.user_id == g.user.id:
        return r, d, b, False
    if b.owner_id == g.user.id:
        return r, d, b, True
    raise ApiError(404, "not_found", "That request doesn't exist.")


@bp.post("/production-requests/<int:rid>/<action>")
@login_required
def respond(rid: int, action: str):
    r, d, b, as_brand = _pr_for(rid)
    if action not in ("accept", "decline", "withdraw"):
        raise ApiError(404, "not_found", "Unknown action.")
    if (action == "withdraw") != as_brand:
        raise ApiError(403, "forbidden", "Only the brand can withdraw; only the designer can accept or decline.")
    if r.status != "sent":
        raise ApiError(409, "answered", "This request has already been answered.")
    r.status = {"accept": "accepted", "decline": "declined", "withdraw": "withdrawn"}[action]
    r.reply = _text((request.get_json(silent=True) or {}).get("reply"), 300)
    r.responded_at = utcnow()
    SessionLocal.commit()
    return jsonify({"request": _pr_out(r, d, b, as_brand)})


@bp.get("/production-requests/<int:rid>/spec")
@login_required
def production_spec(rid: int):
    """Graded spec sheets for every size the brand asked for (accepted requests only)."""
    r, d, b, as_brand = _pr_for(rid)
    if r.status != "accepted":
        raise ApiError(403, "not_accepted", "Spec sheets open once the designer accepts.")
    labels = [s for s in SIZE_LABELS if s in r.sizes]
    return jsonify({"design": _design_brief(d), "brand": b.name, "designer": _first_name(SessionLocal.get(User, d.user_id)),
                    "sizes": [{"label": s, "pieces": r.sizes[s], "body": {k: ds.r1(v) for k, v in ds.graded_body(s).items()},
                               "spec": ds.spec(d.params, ds.graded_body(s))} for s in labels]})


@bp.get("/designs/<int:did>/production")
def in_production(did: int):
    """Public credit line: brands producing this design (accepted requests)."""
    d = _board_design(did)
    names = SessionLocal.scalars(select(Brand.name).join(ProductionRequest, ProductionRequest.brand_id == Brand.id)
                                 .where(ProductionRequest.design_id == d.id, ProductionRequest.status == "accepted")).all()
    return jsonify({"brands": sorted(set(names))})


# ------------------------------------------------------------------ Creator Shop

def _listing_out(x: CreatorListing, d: Design, author: User | None, votes: int = 0, mine: bool = False,
                 my_request: ListingRequest | None = None) -> dict:
    out = {"id": x.id, "priceInr": x.price_inr, "note": x.note, "active": x.active, "design": _design_brief(d),
           "designer": _first_name(author), "votes": votes, "mine": mine, "createdAt": x.created_at.isoformat() + "Z"}
    out["myRequest"] = _req_out(my_request, x, d, as_seller=False) if my_request is not None else None
    return out


def _req_out(q: ListingRequest, x: CreatorListing, d: Design, as_seller: bool) -> dict:
    out = {"id": q.id, "listingId": x.id, "design": {"id": d.id, "name": d.name, "template": d.params["template"], "params": d.params},
           "priceInr": q.price_inr, "message": q.message, "status": q.status, "sellerNote": q.seller_note,
           "copyId": None if as_seller else q.copy_id, "createdAt": q.created_at.isoformat() + "Z",
           "updatedAt": q.updated_at.isoformat() + "Z"}
    if as_seller:
        out["buyer"] = _first_name(SessionLocal.get(User, q.buyer_id))
    else:
        out["designer"] = _first_name(SessionLocal.get(User, d.user_id))
    return out


@bp.put("/designs/<int:did>/listing")
@login_required
def put_listing(did: int):
    d = SessionLocal.get(Design, did)
    if d is None or d.user_id != g.user.id:
        raise ApiError(404, "not_found", "That design doesn't exist.")
    if d.bought or d.remix_of:
        raise ApiError(403, "not_yours_to_sell", "Only your own original designs can be sold (not remixes or bought copies).")
    if d.published_at is None or d.hidden:
        raise ApiError(409, "not_published", "Publish the design to the Trend Board first.")
    data = _json()
    price = _int(data.get("priceInr"), 19, 50_000, "The price (₹)")
    x = SessionLocal.scalar(select(CreatorListing).where(CreatorListing.design_id == d.id))
    if x is None:
        x = CreatorListing(design_id=d.id, price_inr=price)
        SessionLocal.add(x)
    x.price_inr, x.note, x.active = price, _text(data.get("note"), 200), True
    SessionLocal.commit()
    return jsonify({"listing": _listing_out(x, d, g.user, mine=True)})


@bp.delete("/designs/<int:did>/listing")
@login_required
def delete_listing(did: int):
    d = SessionLocal.get(Design, did)
    if d is None or d.user_id != g.user.id:
        raise ApiError(404, "not_found", "That design doesn't exist.")
    x = SessionLocal.scalar(select(CreatorListing).where(CreatorListing.design_id == d.id))
    if x is not None:
        x.active = False                            # keep it: open requests still point at it
        SessionLocal.commit()
    return "", 204


@bp.get("/shop")
@limiter.limit("240 per minute")
def shop():
    template = request.args.get("template") or None
    if template and template not in ds.TEMPLATES:
        raise ApiError(422, "invalid_input", "Unknown garment.")
    rows = SessionLocal.execute(select(CreatorListing, Design).join(Design, Design.id == CreatorListing.design_id)
                                .where(CreatorListing.active.is_(True), CreatorListing.hidden_at.is_(None), Design.published_at.is_not(None), Design.hidden.is_(False))
                                .order_by(CreatorListing.updated_at.desc())).all()
    if template:
        rows = [(x, d) for x, d in rows if d.params["template"] == template]
    user = current_user()
    ids = [d.id for _, d in rows]
    votes = dict(SessionLocal.execute(select(DesignVote.design_id, func.count()).where(DesignVote.design_id.in_(ids))
                                      .group_by(DesignVote.design_id)).all()) if ids else {}
    authors = {u.id: u for u in SessionLocal.scalars(select(User).where(User.id.in_({d.user_id for _, d in rows})))} if rows else {}
    mine_req = {}
    if user and rows:
        mine_req = {q.listing_id: q for q in SessionLocal.scalars(select(ListingRequest).where(
            ListingRequest.buyer_id == user.id, ListingRequest.listing_id.in_([x.id for x, _ in rows])))}
    return jsonify({"listings": [_listing_out(x, d, authors.get(d.user_id), votes.get(d.id, 0),
                                              mine=user is not None and d.user_id == user.id, my_request=mine_req.get(x.id))
                                 for x, d in rows]})


@bp.post("/shop/<int:lid>/requests")
@login_required
@limiter.limit("60 per hour")
def buy_request(lid: int):
    x = SessionLocal.get(CreatorListing, lid)
    d = SessionLocal.get(Design, x.design_id) if x else None
    if x is None or not x.active or x.hidden_at or d is None or d.published_at is None or d.hidden:
        raise ApiError(404, "not_found", "That design isn't for sale.")
    if d.user_id == g.user.id:
        raise ApiError(422, "own_design", "That's your own design.")
    q = SessionLocal.scalar(select(ListingRequest).where(ListingRequest.listing_id == x.id, ListingRequest.buyer_id == g.user.id))
    if q is not None and q.status in ("requested", "awaiting_payment", "completed"):
        raise ApiError(409, "exists", "You've already asked for this design.")
    msg = _text(_json().get("message"), 300)
    if q is None:
        q = ListingRequest(listing_id=x.id, buyer_id=g.user.id, price_inr=x.price_inr)
        SessionLocal.add(q)
    q.status, q.message, q.price_inr, q.seller_note, q.copy_id = "requested", msg, x.price_inr, None, None
    SessionLocal.commit()
    return jsonify({"request": _req_out(q, x, d, as_seller=False)}), 201


@bp.get("/shop/requests")
@login_required
def shop_requests():
    """role=seller: requests for my designs; role=buyer: my requests."""
    role = request.args.get("role", "buyer")
    q = select(ListingRequest, CreatorListing, Design).join(CreatorListing, CreatorListing.id == ListingRequest.listing_id) \
        .join(Design, Design.id == CreatorListing.design_id)
    if role == "seller":
        q = q.where(Design.user_id == g.user.id)
    elif role == "buyer":
        q = q.where(ListingRequest.buyer_id == g.user.id)
    else:
        raise ApiError(422, "invalid_input", "role is seller or buyer.")
    rows = SessionLocal.execute(q.order_by(ListingRequest.updated_at.desc())).all()
    return jsonify({"requests": [_req_out(r, x, d, as_seller=role == "seller") for r, x, d in rows]})


def _copy_for(buyer_id: int, d: Design) -> Design:
    if SessionLocal.scalar(select(func.count()).select_from(Design).where(Design.user_id == buyer_id)) >= MAX_DESIGNS:
        raise ApiError(422, "too_many", "The buyer's studio is full.")
    c = Design(user_id=buyer_id, name=d.name[:60], params=dict(d.params), remix_of=d.id, bought=True)
    if d.thumb and DESIGNS.exists(d.thumb):
        c.thumb = f"d{buyer_id}-{secrets.token_hex(8)}.png"
        DESIGNS.copy(d.thumb, c.thumb)
    SessionLocal.add(c)
    SessionLocal.flush()
    return c


@bp.post("/shop/requests/<int:qid>/<action>")
@login_required
def answer(qid: int, action: str):
    q = SessionLocal.get(ListingRequest, qid)
    x = SessionLocal.get(CreatorListing, q.listing_id) if q else None
    d = SessionLocal.get(Design, x.design_id) if x else None
    if q is None or d is None or (d.user_id != g.user.id and q.buyer_id != g.user.id):
        raise ApiError(404, "not_found", "That request doesn't exist.")
    as_seller = d.user_id == g.user.id
    moves = {  # action: (who, from statuses, to)
        "payment": ("seller", ("requested",), "awaiting_payment"),
        "paid": ("seller", ("requested", "awaiting_payment"), "completed"),
        "decline": ("seller", ("requested", "awaiting_payment"), "declined"),
        "cancel": ("buyer", ("requested", "awaiting_payment"), "cancelled"),
    }
    if action not in moves:
        raise ApiError(404, "not_found", "Unknown action.")
    who, frm, to = moves[action]
    if (who == "seller") != as_seller:
        raise ApiError(403, "forbidden", "Only the designer can do that." if who == "seller" else "Only the buyer can cancel.")
    if q.status not in frm:
        raise ApiError(409, "bad_move", "That request can't be changed that way now.")
    note = _text((request.get_json(silent=True) or {}).get("note"), 300)
    if action == "payment" and not note:
        raise ApiError(422, "invalid_input", "Tell the buyer how to pay you, e.g. your UPI ID.")
    if note:
        q.seller_note = note
    if to == "completed":
        q.copy_id = _copy_for(q.buyer_id, d).id
    q.status = to
    q.updated_at = utcnow()
    SessionLocal.commit()
    return jsonify({"request": _req_out(q, x, d, as_seller)})


_ = listings
