"""Phase 7 · Design Studio, Spec Sheet and Trend Board.

Design Studio: designs are saved as body-independent settings (design_spec.DesignParams) with a
front-view picture drawn by the browser. Describe it turns a sentence into settings.
Spec Sheet: a design plus the user's latest measurements → finished measurements and fabric.
Trend Board: people publish designs; signed-in people vote, remix (copy into their own studio)
and report. Three reports from different people hide a design until its owner changes it.
Brands see which garments, necklines, sleeves, colours and prints are rising.
"""

from __future__ import annotations

import io
import math
import secrets
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path

from flask import Blueprint, g, jsonify, request
from PIL import Image
from pydantic import ValidationError
from sqlalchemy import delete, func, select

from . import design_spec as ds
from .storage import DESIGNS
from .auth import current_user, login_required
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .models import BodyProfile, Brand, CreatorListing, Design, DesignReport, DesignVote, User

bp = Blueprint("designs", __name__)
DESIGN_MEDIA = Path(__file__).resolve().parents[1] / "media" / "designs"
DESIGN_MEDIA.mkdir(parents=True, exist_ok=True)
MAX_DESIGNS = 300
MAX_THUMB_BYTES = 3 * 1024 * 1024
HIDE_AFTER_REPORTS = 3
REPORT_REASONS = ("offensive", "copied", "spam", "other")
RISING_HALF_LIFE_H = 48.0
RISING_WINDOW_DAYS = 14


def _json() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "bad_request", "Expected a JSON body.")
    return data


def _msg(e: Exception) -> str:
    if isinstance(e, ValidationError):
        err = e.errors()[0]
        where = ".".join(str(x) for x in err["loc"])
        return f"{where}: {err['msg']}" if where else str(err["msg"]).removeprefix("Value error, ")
    return str(e)


def _params(raw) -> dict:
    if not isinstance(raw, dict):
        raise ApiError(422, "invalid_input", "The design settings are missing.")
    try:
        return ds.validate(raw)
    except ValidationError as e:
        raise ApiError(422, "invalid_input", _msg(e))


def _name(raw) -> str:
    n = " ".join(str(raw or "").split())
    if not 1 <= len(n) <= 60:
        raise ApiError(422, "invalid_input", "Give the design a name of 1 to 60 characters.", {"name": "1 to 60 characters."})
    return n


def _first_name(u: User | None) -> str:
    return (u.name.split()[0] if u and u.name.strip() else "Someone")[:40]


def _visible(d: Design | None, user: User | None) -> bool:
    """Owners always see their designs; others only published ones that aren't hidden."""
    if d is None:
        return False
    if user is not None and d.user_id == user.id:
        return True
    return d.published_at is not None and not d.hidden


def _mine(did: int) -> Design:
    d = SessionLocal.get(Design, did)
    if d is None or d.user_id != g.user.id:
        raise ApiError(404, "not_found", "That design doesn't exist.")
    return d


def _vote_counts(ids: list[int]) -> dict[int, int]:
    if not ids:
        return {}
    rows = SessionLocal.execute(select(DesignVote.design_id, func.count()).where(DesignVote.design_id.in_(ids))
                                .group_by(DesignVote.design_id))
    return {i: n for i, n in rows}


def _out(d: Design, votes: int = 0, voted: bool = False, author: str | None = None, remix_name: str | None = None,
         mine: bool = False) -> dict:
    p = d.params
    out = {"id": d.id, "name": d.name, "params": p, "template": p["template"],
           "summary": summary(p), "thumb": f"/api/v1/designs/{d.id}/thumb?v={d.thumb[-12:-4]}" if d.thumb else None,
           "published": d.published_at is not None,
           "publishedAt": d.published_at.isoformat() + "Z" if d.published_at else None,
           "votes": votes, "voted": voted, "remixOf": d.remix_of, "remixOfName": remix_name, "bought": d.bought,
           "createdAt": d.created_at.isoformat() + "Z", "updatedAt": d.updated_at.isoformat() + "Z"}
    if author is not None:
        out["author"] = author
    if mine:
        out["mine"] = True
        out["hidden"] = d.hidden
    return out


def listings(ids: list[int]) -> dict[int, CreatorListing]:
    """Active Creator Shop listings of these designs."""
    if not ids:
        return {}
    return {x.design_id: x for x in SessionLocal.scalars(select(CreatorListing).where(
        CreatorListing.design_id.in_(ids), CreatorListing.active.is_(True)))}


def _sale(x: CreatorListing | None) -> dict | None:
    return {"listingId": x.id, "priceInr": x.price_inr, "note": x.note} if x else None


def summary(p: dict) -> str:
    t = ds.TEMPLATES[p["template"]]["label"]
    bits = [ds.colour_name(p["color"]).capitalize(), ds.FABRICS[p["fabric"]][0].lower()]
    if p["print"]["kind"] != "none":
        bits.append(ds.PRINTS[p["print"]["kind"]].lower())
    sleeve = ds.sleeve_label(p["sleeve"]).lower() + (" sleeves" if p["sleeve"] > 0 and "sleeveless" not in ds.sleeve_label(p["sleeve"]).lower() else "")
    return f"{' '.join(bits[:2])} {t.lower()}" + (f", {bits[2]}" if len(bits) > 2 else "") + \
        f", {ds.NECKLINES[p['neckline']][0].lower()}, {sleeve}, to the {ds.level_name(p['level'])}"


# ------------------------------------------------------------------ catalogue and Describe it

@bp.get("/designs/options")
def options():
    return jsonify(ds.options())


@bp.post("/designs/describe")
@limiter.limit("60 per minute")
def describe():
    text = str(_json().get("text") or "").strip()
    if not 2 <= len(text) <= 300:
        raise ApiError(422, "invalid_input", "Describe the garment in a few words (up to 300 characters).", {"text": "2 to 300 characters."})
    r = ds.describe(text)
    if not r["params"]:
        raise ApiError(422, "not_understood", "We didn't recognise a garment, neckline, sleeve, colour or print in that. Try \"blue cotton kurta with a boat neck\".")
    return jsonify(r)


# ------------------------------------------------------------------ my designs

@bp.get("/designs")
@login_required
def list_designs():
    rows = list(SessionLocal.scalars(select(Design).where(Design.user_id == g.user.id)
                                     .order_by(Design.updated_at.desc(), Design.id.desc())))
    votes = _vote_counts([d.id for d in rows])
    sale = listings([d.id for d in rows])
    return jsonify({"designs": [{**_out(d, votes.get(d.id, 0), mine=True), "forSale": _sale(sale.get(d.id))} for d in rows]})


@bp.post("/designs")
@login_required
@limiter.limit("120 per hour")
def create_design():
    data = _json()
    params, name = _params(data.get("params")), _name(data.get("name"))
    if SessionLocal.scalar(select(func.count()).select_from(Design).where(Design.user_id == g.user.id)) >= MAX_DESIGNS:
        raise ApiError(422, "too_many", f"You can keep up to {MAX_DESIGNS} designs. Delete some first.")
    d = Design(user_id=g.user.id, name=name, params=params)
    SessionLocal.add(d)
    SessionLocal.commit()
    return jsonify({"design": _out(d, mine=True)}), 201


@bp.get("/designs/<int:did>")
@login_required
def get_design(did: int):
    d = _mine(did)
    return jsonify({"design": _out(d, _vote_counts([d.id]).get(d.id, 0), mine=True)})


@bp.patch("/designs/<int:did>")
@login_required
def update_design(did: int):
    d = _mine(did)
    data = _json()
    if "name" in data:
        d.name = _name(data["name"])
    if "params" in data:
        new = _params(data["params"])
        if new != d.params:
            d.params = new
            d.hidden = False  # the owner changed it: it goes back on the board until reported again
            SessionLocal.execute(delete(DesignReport).where(DesignReport.design_id == d.id))
    d.updated_at = utcnow()
    SessionLocal.commit()
    return jsonify({"design": _out(d, _vote_counts([d.id]).get(d.id, 0), mine=True)})


@bp.delete("/designs/<int:did>")
@login_required
def delete_design(did: int):
    d = _mine(did)
    if d.thumb:
        DESIGNS.delete(d.thumb)
    SessionLocal.delete(d)
    SessionLocal.commit()
    return "", 204


@bp.put("/designs/<int:did>/thumb")
@login_required
@limiter.limit("300 per hour")
def put_thumb(did: int):
    """The front-view picture the Design Studio drew (PNG with transparency)."""
    d = _mine(did)
    f = request.files.get("thumb")
    if f is None:
        raise ApiError(422, "invalid_input", "The picture is missing.", {"thumb": "Missing."})
    data = f.stream.read(MAX_THUMB_BYTES + 1)
    if len(data) > MAX_THUMB_BYTES:
        raise ApiError(413, "too_large", "The picture must be under 3 MB.")
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
        img = img.convert("RGBA")
    except Exception:
        raise ApiError(422, "invalid_input", "That picture isn't a PNG or JPEG we can read.")
    img.thumbnail((900, 900))
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    old = d.thumb
    d.thumb = f"d{g.user.id}-{secrets.token_hex(8)}.png"
    DESIGNS.put(d.thumb, buf.getvalue(), "image/png")
    d.updated_at = utcnow()
    SessionLocal.commit()
    if old:
        DESIGNS.delete(old)
    return jsonify({"design": _out(d, _vote_counts([d.id]).get(d.id, 0), mine=True)})


@bp.get("/designs/<int:did>/thumb")
@limiter.limit("1200 per minute")
def get_thumb(did: int):
    d = SessionLocal.get(Design, did)
    if not _visible(d, current_user()) or not d.thumb:
        raise ApiError(404, "not_found", "No such picture.")
    # never in a shared cache: an unpublished or hidden design must vanish at once (Phase 10)
    resp = DESIGNS.serve(d.thumb, "image/png", max_age=600)
    resp.headers["Cache-Control"] = "private, max-age=600"
    return resp


# ------------------------------------------------------------------ Spec Sheet

def _latest_profile(user_id: int) -> BodyProfile | None:
    return SessionLocal.scalar(select(BodyProfile).where(BodyProfile.user_id == user_id).order_by(BodyProfile.id.desc()).limit(1))


@bp.get("/designs/<int:did>/spec")
@login_required
def design_spec(did: int):
    """Measurements to stitch this design for the signed-in user. Works for your own designs and
    for published ones (make someone's design for yourself)."""
    d = SessionLocal.get(Design, did)
    if not _visible(d, g.user):
        raise ApiError(404, "not_found", "That design doesn't exist.")
    prof = None if request.args.get("standard") else _latest_profile(g.user.id)
    values = prof.to_public()["values"] if prof else None
    body, filled = ds.complete_body(values)
    out = ds.spec(d.params, body)
    labels = {"height": "height", "neck": "neck", "shoulder": "shoulder", "chest": "chest", "waist": "waist", "hip": "hip",
              "sleeve": "sleeve length", "torso": "torso length", "outseam": "outseam"}
    return jsonify({"design": _out(d, mine=d.user_id == g.user.id), "spec": out,
                    "body": {"source": "mine" if prof else "standard", "measuredAt": prof.created_at.isoformat() + "Z" if prof else None,
                             "filled": [labels[k] for k in filled if k in labels] if prof else [],
                             "values": {k: ds.r1(v) for k, v in body.items() if k in labels}},
                    "for": g.user.name})


# ------------------------------------------------------------------ Trend Board

@bp.post("/designs/<int:did>/publish")
@login_required
def publish(did: int):
    d = _mine(did)
    if d.bought:
        raise ApiError(403, "bought", "You bought this design for your own use, so it can't be published.")
    if not d.thumb:
        raise ApiError(422, "no_picture", "Save the design once more so it has a picture, then publish it.")
    if d.published_at is None:
        d.published_at = utcnow()
    SessionLocal.commit()
    return jsonify({"design": _out(d, _vote_counts([d.id]).get(d.id, 0), mine=True)})


@bp.post("/designs/<int:did>/unpublish")
@login_required
def unpublish(did: int):
    d = _mine(did)
    d.published_at = None
    SessionLocal.commit()
    return jsonify({"design": _out(d, _vote_counts([d.id]).get(d.id, 0), mine=True)})


def rising_scores(ids: list[int], now: datetime | None = None) -> dict[int, float]:
    """Votes in the last two weeks, each worth half as much every 48 hours. A new design with a
    few votes today outranks an old one with many votes last month."""
    now = now or utcnow()
    since = now - timedelta(days=RISING_WINDOW_DAYS)
    out: dict[int, float] = {i: 0.0 for i in ids}
    if not ids:
        return out
    for did, at in SessionLocal.execute(select(DesignVote.design_id, DesignVote.created_at)
                                        .where(DesignVote.design_id.in_(ids), DesignVote.created_at >= since)):
        age_h = max(0.0, (now - at).total_seconds() / 3600)
        out[did] += 0.5 ** (age_h / RISING_HALF_LIFE_H)
    return out


def _board_rows(template: str | None = None):
    q = select(Design).where(Design.published_at.is_not(None), Design.hidden.is_(False))
    rows = list(SessionLocal.scalars(q))
    if template:
        rows = [d for d in rows if d.params.get("template") == template]
    return rows


def _decorate(rows: list[Design], user: User | None) -> list[dict]:
    ids = [d.id for d in rows]
    votes = _vote_counts(ids)
    mine = set()
    if user is not None and ids:
        mine = set(SessionLocal.scalars(select(DesignVote.design_id).where(DesignVote.user_id == user.id, DesignVote.design_id.in_(ids))))
    authors = {u.id: u for u in SessionLocal.scalars(select(User).where(User.id.in_({d.user_id for d in rows})))} if rows else {}
    parents = {p.id: p for p in SessionLocal.scalars(select(Design).where(Design.id.in_({d.remix_of for d in rows if d.remix_of})))} \
        if any(d.remix_of for d in rows) else {}
    sale = listings([d.id for d in rows])
    out = []
    for d in rows:
        par = parents.get(d.remix_of)
        out.append(_out(d, votes.get(d.id, 0), d.id in mine, _first_name(authors.get(d.user_id)),
                        par.name if par is not None and _visible(par, user) else None,
                        mine=user is not None and d.user_id == user.id))
        out[-1]["forSale"] = _sale(sale.get(d.id))
    return out


@bp.get("/trends")
@limiter.limit("240 per minute")
def trends():
    sort = request.args.get("sort", "rising")
    if sort not in ("rising", "top", "new"):
        raise ApiError(422, "invalid_input", "Sort by rising, top or new.")
    template = request.args.get("template") or None
    if template and template not in ds.TEMPLATES:
        raise ApiError(422, "invalid_input", "Unknown garment.")
    try:
        limit = max(1, min(60, int(request.args.get("limit", 24))))
        offset = max(0, int(request.args.get("offset", 0)))
    except ValueError:
        raise ApiError(422, "invalid_input", "limit and offset must be numbers.")
    rows = _board_rows(template)
    ids = [d.id for d in rows]
    if sort == "rising":
        score = rising_scores(ids)
        rows.sort(key=lambda d: (-score[d.id], -d.published_at.timestamp(), -d.id))
    elif sort == "top":
        votes = _vote_counts(ids)
        rows.sort(key=lambda d: (-votes.get(d.id, 0), -d.published_at.timestamp(), -d.id))
    else:
        rows.sort(key=lambda d: (-d.published_at.timestamp(), -d.id))
    page = rows[offset: offset + limit]
    out = _decorate(page, current_user())
    if sort == "rising":
        for o in out:
            o["rising"] = round(score[o["id"]], 3)
    return jsonify({"designs": out, "total": len(rows), "sort": sort})


@bp.get("/trends/<int:did>")
def trend(did: int):
    d = SessionLocal.get(Design, did)
    user = current_user()
    if not _visible(d, user):
        raise ApiError(404, "not_found", "That design isn't on the Trend Board.")
    out = _decorate([d], user)[0]
    remixes = SessionLocal.scalar(select(func.count()).select_from(Design).where(
        Design.remix_of == d.id, Design.published_at.is_not(None), Design.hidden.is_(False)))
    out["remixes"] = remixes
    return jsonify({"design": out})


def _board_design(did: int) -> Design:
    d = SessionLocal.get(Design, did)
    if d is None or d.published_at is None or d.hidden:
        raise ApiError(404, "not_found", "That design isn't on the Trend Board.")
    return d


@bp.post("/trends/<int:did>/vote")
@login_required
@limiter.limit("300 per hour")
def vote(did: int):
    d = _board_design(did)
    if d.user_id == g.user.id:
        raise ApiError(422, "own_design", "You can't vote for your own design.")
    exists = SessionLocal.scalar(select(DesignVote).where(DesignVote.design_id == did, DesignVote.user_id == g.user.id))
    if exists is None:
        SessionLocal.add(DesignVote(design_id=did, user_id=g.user.id))
        SessionLocal.commit()
    return jsonify({"votes": _vote_counts([did]).get(did, 0), "voted": True})


@bp.delete("/trends/<int:did>/vote")
@login_required
def unvote(did: int):
    _board_design(did)
    SessionLocal.execute(delete(DesignVote).where(DesignVote.design_id == did, DesignVote.user_id == g.user.id))
    SessionLocal.commit()
    return jsonify({"votes": _vote_counts([did]).get(did, 0), "voted": False})


@bp.post("/trends/<int:did>/remix")
@login_required
@limiter.limit("120 per hour")
def remix(did: int):
    """Copy a published design into your own studio, credited to the original."""
    src = _board_design(did)
    if src.user_id != g.user.id and listings([src.id]):
        raise ApiError(403, "for_sale", "This design is sold in the Creator Shop, so it can't be remixed for free.")
    if SessionLocal.scalar(select(func.count()).select_from(Design).where(Design.user_id == g.user.id)) >= MAX_DESIGNS:
        raise ApiError(422, "too_many", f"You can keep up to {MAX_DESIGNS} designs. Delete some first.")
    d = Design(user_id=g.user.id, name=f"Remix of {src.name}"[:60], params=dict(src.params), remix_of=src.id)
    SessionLocal.add(d)
    SessionLocal.commit()
    return jsonify({"design": _out(d, mine=True, remix_name=src.name)}), 201


@bp.post("/trends/<int:did>/report")
@login_required
@limiter.limit("30 per hour")
def report(did: int):
    d = _board_design(did)
    reason = str(_json().get("reason") or "")
    if reason not in REPORT_REASONS:
        raise ApiError(422, "invalid_input", f"Choose a reason: {', '.join(REPORT_REASONS)}.")
    if d.user_id == g.user.id:
        raise ApiError(422, "own_design", "That's your own design: unpublish or delete it instead.")
    if SessionLocal.scalar(select(DesignReport).where(DesignReport.design_id == did, DesignReport.user_id == g.user.id)) is None:
        SessionLocal.add(DesignReport(design_id=did, user_id=g.user.id, reason=reason))
        SessionLocal.flush()
    n = SessionLocal.scalar(select(func.count()).select_from(DesignReport).where(DesignReport.design_id == did))
    if n >= HIDE_AFTER_REPORTS:
        d.hidden = True
    SessionLocal.commit()
    return jsonify({"reported": True, "hidden": d.hidden})


# ------------------------------------------------------------------ for brands

@bp.get("/brand/trends")
@login_required
def brand_trends():
    """What shoppers are designing and voting for in the last 30 days, for brand owners.
    Each published design counts once, plus once per vote it received in the window."""
    if SessionLocal.scalar(select(Brand).where(Brand.owner_id == g.user.id)) is None:
        raise ApiError(404, "no_brand", "Create your brand first.")
    now = utcnow()
    since = now - timedelta(days=30)
    rows = _board_rows()
    ids = [d.id for d in rows]
    recent = Counter()
    if ids:
        for did, n in SessionLocal.execute(select(DesignVote.design_id, func.count()).where(
                DesignVote.design_id.in_(ids), DesignVote.created_at >= since).group_by(DesignVote.design_id)):
            recent[did] = n
    rows = [d for d in rows if d.published_at >= since or recent[d.id]]
    weight = {d.id: (1 if d.published_at >= since else 0) + recent[d.id] for d in rows}
    total = sum(weight.values()) or 1
    tallies: dict[str, Counter] = {k: Counter() for k in ("template", "neckline", "sleeve", "colour", "print", "fabric", "silhouette")}
    for d in rows:
        p, w = d.params, weight[d.id]
        tallies["template"][ds.TEMPLATES[p["template"]]["label"]] += w
        tallies["neckline"][ds.NECKLINES[p["neckline"]][0]] += w
        tallies["sleeve"][ds.sleeve_label(p["sleeve"])] += w
        tallies["colour"][ds.colour_name(p["color"])] += w
        tallies["print"][ds.PRINTS[p["print"]["kind"]]] += w
        tallies["fabric"][ds.FABRICS[p["fabric"]][0]] += w
        tallies["silhouette"][ds.SILHOUETTES[p["silhouette"]]] += w
    score = rising_scores(ids, now)
    top = sorted(rows, key=lambda d: (-score.get(d.id, 0), -recent[d.id], -d.id))[:6]
    return jsonify({
        "since": since.isoformat() + "Z", "designs": len(rows), "votes": sum(recent.values()),
        "breakdown": {k: [{"name": n, "share": round(c / total, 3), "count": c} for n, c in t.most_common(6)] for k, t in tallies.items()},
        "rising": _decorate(top, None),
    })


def media_files_for(user_id: int) -> list:
    """Design pictures to delete with the account (rows cascade; files don't)."""
    return [(DESIGNS, p) for p in SessionLocal.scalars(select(Design.thumb).where(Design.user_id == user_id)) if p]


_ = math
