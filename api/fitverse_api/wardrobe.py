"""Phase 4 · Wardrobe & Occasions.

My Wardrobe: photograph your own clothes; the background is removed and the piece is tagged
(category, colours, pattern, style). You can correct any tag. Tops also get Trial Room anchors,
so you can try your own clothes on in the Live Trial Room.
Occasion Planner: occasions on a calendar (office, wedding, temple, festival, trip...), outfit
suggestions from your wardrobe that pass the dress code, a packing list for trips, and a wear
log so the same people don't see the same outfit twice.
Family Board: one link per event for the family. Signed-in members add looks from their own
wardrobe; anyone with the link votes for each person's look; the board checks the family's
colours go together.

Privacy: only cut-outs of clothing are stored. A photo with a person in it is tagged in memory
and kept as tags only (no picture is saved).
"""

from __future__ import annotations

import datetime as dt
import hashlib
import io
import secrets
from datetime import date, datetime, timedelta
from pathlib import Path

import cv2
import numpy as np
from flask import Blueprint, current_app, g, jsonify, request
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, func, select

from . import planner
from .storage import WARDROBE
from .auth import current_user, login_required
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .measure.geometry import MeasureError
from .models import BoardEntry, BoardVote, FamilyBoard, Occasion, SavedLook, User, WardrobeItem, WearLog
from .wardrobe_tagger import CATEGORIES, PALETTE, PATTERNS, STYLES

bp = Blueprint("wardrobe", __name__)
WARDROBE_MEDIA = Path(__file__).resolve().parents[1] / "media" / "wardrobe"
WARDROBE_MEDIA.mkdir(parents=True, exist_ok=True)
MAX_ITEMS = 500
VOTER_COOKIE = "fv_voter"


def _json() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "bad_request", "Expected a JSON body.")
    return data


def _colour_names(v: list[str] | None) -> list[str]:
    out = []
    for c in v or []:
        c = str(c).strip().lower()
        if c not in PALETTE:
            raise ValueError(f"Unknown colour: {c}")
        if c not in out:
            out.append(c)
    return out[:6]


# ------------------------------------------------------------------ My Wardrobe

@bp.get("/wardrobe/vocabulary")
def vocabulary():
    from .wardrobe_tagger import vocabulary as v
    out = v()
    out["occasions"] = [{"key": k, "label": c.label, "tip": c.tip} for k, c in planner.OCCASIONS.items()]
    return jsonify(out)


def _items(user_id: int) -> list[WardrobeItem]:
    return list(SessionLocal.scalars(select(WardrobeItem).where(WardrobeItem.user_id == user_id)
                                     .order_by(WardrobeItem.created_at.desc(), WardrobeItem.id.desc())))


def _item(iid: int) -> WardrobeItem:
    it = SessionLocal.get(WardrobeItem, iid)
    if it is None or it.user_id != g.user.id:
        raise ApiError(404, "not_found", "That piece isn't in your wardrobe.")
    return it


@bp.get("/wardrobe/items")
@login_required
def list_items():
    items = _items(g.user.id)
    kind = request.args.get("kind")
    if kind:
        items = [i for i in items if i.kind == kind]
    return jsonify({"items": [i.to_public() for i in items]})


def _crop_png(rgb: np.ndarray, alpha: np.ndarray) -> tuple[bytes, np.ndarray]:
    mask = alpha > 127
    mask = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)).astype(bool)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    if n > 1:
        mask = labels == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    ys, xs = np.nonzero(mask)
    if ys.size < 500:
        raise MeasureError("no_garment", "We couldn't find a garment in that photo. Use a photo of one item on a plain background.")
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    rgba = np.dstack([rgb, np.where(mask, alpha, 0).astype(np.uint8)])[y0:y1, x0:x1]
    img = Image.fromarray(rgba, "RGBA")
    if max(img.size) > 900:
        img.thumbnail((900, 900))
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue(), mask


@bp.post("/wardrobe/items")
@login_required
@limiter.limit("40 per minute")
def add_item():
    """Photo → cut-out + tags. A photo of someone wearing the piece is tagged but not stored."""
    from .measure import garment
    from . import wardrobe_tagger as wt

    if SessionLocal.scalar(select(func.count()).select_from(WardrobeItem).where(WardrobeItem.user_id == g.user.id)) >= MAX_ITEMS:
        raise ApiError(422, "wardrobe_full", f"Your wardrobe holds up to {MAX_ITEMS} pieces.")
    f = request.files.get("photo")
    if not f:
        raise ApiError(422, "invalid_input", "Add a photo.", {"photo": "Add a photo."})
    data = f.stream.read(10 * 1024 * 1024 + 1)
    if len(data) > 10 * 1024 * 1024:
        raise ApiError(413, "too_large", "Photos must be under 10 MB.")
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
        img = img.convert("RGB")
    except Exception:
        raise ApiError(422, "bad_image", "That file isn't a photo we can read. Use a JPEG or PNG.")
    if max(img.size) > 1200:
        img.thumbnail((1200, 1200))
    rgb = np.asarray(img)
    try:
        alpha = garment.cutout_alpha(img, "fast")
        pose = wt.find_person(rgb)
        tags = wt.tag(img, alpha=alpha, pose=pose)
        person = wt.has_person(rgb, alpha, pose)
        png, mask = (None, None) if person else _crop_png(rgb, alpha)
    except MeasureError as e:
        raise ApiError(422, e.code, e.message)
    anchors = None
    if png and tags["kind"] in ("top", "one_piece", "layer"):
        try:
            anchors = garment.anchors(mask)
            x, y, w, h = anchors["box"]
            anchors["box"] = [0, 0, w, h]
        except MeasureError:
            anchors = None
    name = (request.form.get("name") or "").strip()[:80]
    if not name:
        main = tags["colors"][0]["name"] if tags["colors"] else ""
        name = f"{main.capitalize()} {tags['label'].lower()}".strip()
    item = WardrobeItem(user_id=g.user.id, name=name, category=tags["category"], kind=tags["kind"], style=tags["style"],
                        pattern=tags["pattern"], colors=tags["colors"], anchors=anchors,
                        auto_tags={k: tags[k] for k in ("category", "style", "pattern")} | {
                            "colors": [c["name"] for c in tags["colors"]], "confidence": tags["confidence"]})
    if png:
        item.image = f"w{g.user.id}-{secrets.token_hex(8)}.png"
        WARDROBE.put(item.image, png, "image/png")
    SessionLocal.add(item)
    SessionLocal.commit()
    out = item.to_public()
    out["alternatives"] = tags["alternatives"]
    out["personPhoto"] = person
    return jsonify({"item": out}), 201


@bp.get("/wardrobe/items/<int:iid>/image")
@login_required
def item_image(iid: int):
    it = _item(iid)
    if not it.image:
        raise ApiError(404, "not_found", "No picture for this piece.")
    resp = WARDROBE.serve(it.image, "image/png", max_age=3600)
    resp.headers["Cache-Control"] = "private, max-age=3600"
    return resp


@bp.delete("/wardrobe/items/<int:iid>/image")
@login_required
def delete_item_image(iid: int):
    """Keep the piece and its tags, drop its picture (e.g. a photo that shows you wearing it)."""
    it = _item(iid)
    if it.image:
        WARDROBE.delete(it.image)
    it.image, it.anchors = None, None
    SessionLocal.commit()
    return jsonify({"item": it.to_public()})


class ItemPatch(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str | None = Field(default=None, min_length=1, max_length=80)
    category: str | None = None
    style: str | None = None
    pattern: str | None = None
    colors: list[str] | None = None

    @field_validator("category")
    @classmethod
    def _c(cls, v):
        if v is not None and v not in CATEGORIES:
            raise ValueError("Pick a category from the list.")
        return v

    @field_validator("style")
    @classmethod
    def _s(cls, v):
        if v is not None and v not in STYLES:
            raise ValueError("Pick a style from the list.")
        return v

    @field_validator("pattern")
    @classmethod
    def _p(cls, v):
        if v is not None and v not in PATTERNS:
            raise ValueError("Pick a pattern from the list.")
        return v

    @field_validator("colors")
    @classmethod
    def _col(cls, v):
        if v is None:
            return v
        out = _colour_names(v)
        if not out:
            raise ValueError("Pick at least one colour.")
        return out


@bp.patch("/wardrobe/items/<int:iid>")
@login_required
def edit_item(iid: int):
    it = _item(iid)
    body = ItemPatch.model_validate(_json())
    if body.name is not None:
        it.name = " ".join(body.name.split())
    if body.category is not None:
        it.category, it.kind = body.category, CATEGORIES[body.category][1]
    if body.style is not None:
        it.style = body.style
    if body.pattern is not None:
        it.pattern = body.pattern
    if body.colors is not None:
        old = {c["name"]: c for c in (it.colors or [])}
        it.colors = [old.get(n) or {"name": n, "hex": PALETTE[n][0], "share": 0} for n in body.colors]
    SessionLocal.commit()
    return jsonify({"item": it.to_public()})


@bp.delete("/wardrobe/items/<int:iid>")
@login_required
def delete_item(iid: int):
    it = _item(iid)
    if it.image:
        WARDROBE.delete(it.image)
    SessionLocal.delete(it)
    SessionLocal.commit()
    return "", 204


class WornIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    itemIds: list[int] = Field(min_length=1, max_length=8)
    occasion: str = "casual"
    date: dt.date | None = None
    occasionId: int | None = None

    @field_validator("occasion")
    @classmethod
    def _o(cls, v):
        if v not in planner.OCCASIONS:
            raise ValueError("Unknown occasion.")
        return v


def _log_wear(user_id: int, item_ids: list[int], kind: str, day: date, occasion_id: int | None = None):
    items = list(SessionLocal.scalars(select(WardrobeItem).where(WardrobeItem.id.in_(item_ids), WardrobeItem.user_id == user_id)))
    if len(items) != len(set(item_ids)):
        raise ApiError(422, "invalid_input", "Some of those pieces aren't in your wardrobe.")
    when = datetime.combine(day, datetime.min.time())
    for it in items:
        it.wear_count += 1
        if it.last_worn_at is None or it.last_worn_at < when:
            it.last_worn_at = when
    SessionLocal.add(WearLog(user_id=user_id, occasion_id=occasion_id, kind=kind, item_ids=sorted(set(item_ids)), worn_on=when))


@bp.post("/wardrobe/worn")
@login_required
def log_worn():
    body = WornIn.model_validate(_json())
    _log_wear(g.user.id, body.itemIds, body.occasion, body.date or date.today(), body.occasionId)
    SessionLocal.commit()
    return jsonify({"ok": True})


@bp.get("/wardrobe/insights")
@login_required
def wardrobe_insights():
    items = _items(g.user.id)
    today = date.today()
    by_kind: dict[str, int] = {}
    colours: dict[str, int] = {}
    for i in items:
        by_kind[i.kind] = by_kind.get(i.kind, 0) + 1
        if i.colors:
            colours[i.colors[0]["name"]] = colours.get(i.colors[0]["name"], 0) + 1
    idle = [i for i in items if (i.last_worn_at is None and (today - i.created_at.date()).days >= 60)
            or (i.last_worn_at and (today - i.last_worn_at.date()).days >= 90)]
    most = sorted([i for i in items if i.wear_count], key=lambda i: -i.wear_count)[:5]
    ready = {k: len(planner.suggest([i.plan_dict() for i in items], k, today, n=3)) > 0 for k in planner.OCCASIONS}
    return jsonify({"count": len(items), "byKind": by_kind, "colours": colours,
                    "idle": [i.id for i in idle], "mostWorn": [i.id for i in most], "readyFor": ready})


# ------------------------------------------------------------------ Occasion Planner

class OccasionIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    title: str = Field(min_length=2, max_length=80)
    kind: str
    startsOn: date
    endsOn: date | None = None
    theme: list[str] = []
    avoid: list[str] = []
    days: dict[str, str] = {}
    notes: str | None = Field(default=None, max_length=300)

    @field_validator("kind")
    @classmethod
    def _k(cls, v):
        if v not in planner.OCCASIONS:
            raise ValueError("Pick an occasion from the list.")
        return v

    @field_validator("theme", "avoid")
    @classmethod
    def _c(cls, v):
        return _colour_names(v)

    @field_validator("days")
    @classmethod
    def _d(cls, v):
        for k, kind in v.items():
            date.fromisoformat(k)
            if kind not in planner.OCCASIONS:
                raise ValueError("Unknown occasion for a trip day.")
        return dict(list(v.items())[:31])

    def model_post_init(self, _):
        if self.endsOn is not None:
            if self.endsOn < self.startsOn:
                raise ValueError("The end date must be on or after the start date.")
            if (self.endsOn - self.startsOn).days > 30:
                raise ValueError("Trips can be up to 31 days.")


def _occ_out(o: Occasion) -> dict:
    return {"id": o.id, "title": o.title, "kind": o.kind, "label": planner.OCCASIONS[o.kind].label,
            "startsOn": o.starts_on.date().isoformat(), "endsOn": o.ends_on.date().isoformat() if o.ends_on else None,
            "theme": o.theme or [], "avoid": o.avoid or [], "days": o.days or {}, "plan": o.plan or {},
            "notes": o.notes, "tip": planner.OCCASIONS[o.kind].tip}


def _occasion(oid: int) -> Occasion:
    o = SessionLocal.get(Occasion, oid)
    if o is None or o.user_id != g.user.id:
        raise ApiError(404, "not_found", "That occasion isn't on your calendar.")
    return o


def _apply_occasion(o: Occasion, body: OccasionIn):
    o.title, o.kind = " ".join(body.title.split()), body.kind
    o.starts_on = datetime.combine(body.startsOn, datetime.min.time())
    o.ends_on = datetime.combine(body.endsOn, datetime.min.time()) if body.endsOn and body.endsOn != body.startsOn else None
    o.theme, o.avoid, o.notes = body.theme, body.avoid, body.notes
    o.days = body.days if o.ends_on else {}


@bp.get("/occasions")
@login_required
def list_occasions():
    rows = SessionLocal.scalars(select(Occasion).where(Occasion.user_id == g.user.id).order_by(Occasion.starts_on))
    return jsonify({"occasions": [_occ_out(o) for o in rows]})


@bp.post("/occasions")
@login_required
def create_occasion():
    body = OccasionIn.model_validate(_json())
    if SessionLocal.scalar(select(func.count()).select_from(Occasion).where(Occasion.user_id == g.user.id)) >= 300:
        raise ApiError(422, "too_many", "Delete some past occasions first.")
    o = Occasion(user_id=g.user.id)
    _apply_occasion(o, body)
    SessionLocal.add(o)
    SessionLocal.commit()
    return jsonify({"occasion": _occ_out(o)}), 201


@bp.put("/occasions/<int:oid>")
@login_required
def update_occasion(oid: int):
    o = _occasion(oid)
    _apply_occasion(o, OccasionIn.model_validate(_json()))
    SessionLocal.commit()
    return jsonify({"occasion": _occ_out(o)})


@bp.delete("/occasions/<int:oid>")
@login_required
def delete_occasion(oid: int):
    SessionLocal.delete(_occasion(oid))
    SessionLocal.commit()
    return "", 204


def _wear_log(user_id: int) -> list[dict]:
    since = utcnow() - timedelta(days=60)
    rows = SessionLocal.scalars(select(WearLog).where(WearLog.user_id == user_id, WearLog.worn_on >= since))
    return [{"occasion": w.kind, "itemIds": w.item_ids, "wornOn": w.worn_on.date()} for w in rows]


def _suggestions(items: list[WardrobeItem], kind: str, day: date, theme=None, avoid=None, n=5) -> dict:
    plan_items = [i.plan_dict() for i in items]
    recent = planner.recent_outfits(_wear_log(g.user.id), kind, day)
    outfits = planner.suggest(plan_items, kind, day, n=n, theme=theme, avoid=avoid, recent=recent)
    return {"outfits": [o.to_dict() for o in outfits],
            "missing": [] if outfits else planner.missing_pieces(plan_items, kind),
            "tip": planner.OCCASIONS[kind].tip}


@bp.get("/occasions/<int:oid>/suggestions")
@login_required
def occasion_suggestions(oid: int):
    o = _occasion(oid)
    day = date.fromisoformat(request.args["date"]) if request.args.get("date") else o.starts_on.date()
    kind = (o.days or {}).get(day.isoformat(), o.kind)
    out = _suggestions(_items(g.user.id), kind, day, o.theme, o.avoid)
    out["occasion"] = kind
    return jsonify(out)


@bp.get("/outfits/today")
@login_required
def outfit_today():
    kind = request.args.get("occasion", "casual")
    if kind not in planner.OCCASIONS:
        raise ApiError(422, "invalid_input", "Unknown occasion.")
    return jsonify(_suggestions(_items(g.user.id), kind, date.today()))


@bp.get("/occasions/<int:oid>/packing")
@login_required
def packing(oid: int):
    o = _occasion(oid)
    start = o.starts_on.date()
    end = o.ends_on.date() if o.ends_on else start
    days = planner.trip_days(start, end, o.days or {}, default=o.kind)
    items = _items(g.user.id)
    try:
        rewear = max(1, min(3, int(request.args.get("topWears", 1))))
    except ValueError:
        rewear = 1
    res = planner.pack([i.plan_dict() for i in items], days, start, top_wears=rewear, theme=o.theme)
    for k, d in enumerate(res["days"]):
        d["date"] = (start + timedelta(days=k)).isoformat()
    return jsonify(res)


class PlanIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    date: dt.date
    itemIds: list[int] = Field(max_length=8)


@bp.put("/occasions/<int:oid>/plan")
@login_required
def save_plan(oid: int):
    o = _occasion(oid)
    body = PlanIn.model_validate(_json())
    owned = set(SessionLocal.scalars(select(WardrobeItem.id).where(WardrobeItem.id.in_(body.itemIds or [0]),
                                                                   WardrobeItem.user_id == g.user.id)))
    if set(body.itemIds) - owned:
        raise ApiError(422, "invalid_input", "Some of those pieces aren't in your wardrobe.")
    plan = dict(o.plan or {})
    if body.itemIds:
        plan[body.date.isoformat()] = body.itemIds
    else:
        plan.pop(body.date.isoformat(), None)
    o.plan = plan
    SessionLocal.commit()
    return jsonify({"occasion": _occ_out(o)})


@bp.post("/occasions/<int:oid>/worn")
@login_required
def occasion_worn(oid: int):
    o = _occasion(oid)
    body = _json()
    day = date.fromisoformat(body.get("date") or o.starts_on.date().isoformat())
    ids = (o.plan or {}).get(day.isoformat())
    if not ids:
        raise ApiError(422, "no_plan", "Pick an outfit for that day first.")
    kind = (o.days or {}).get(day.isoformat(), o.kind)
    _log_wear(g.user.id, ids, kind, day, o.id)
    SessionLocal.commit()
    return jsonify({"ok": True})


# ------------------------------------------------------------------ Family Board

class BoardIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    title: str = Field(min_length=2, max_length=80)
    kind: str = "wedding"
    eventOn: date | None = None
    theme: list[str] = []

    @field_validator("kind")
    @classmethod
    def _k(cls, v):
        if v not in planner.OCCASIONS:
            raise ValueError("Pick an occasion from the list.")
        return v

    @field_validator("theme")
    @classmethod
    def _c(cls, v):
        return _colour_names(v)


def _board(token: str) -> FamilyBoard:
    b = SessionLocal.scalar(select(FamilyBoard).where(FamilyBoard.token == token))
    if b is None:
        raise ApiError(404, "not_found", "This board doesn't exist or was deleted.")
    return b


def _voter_key(user: User | None) -> str | None:
    if user is not None:
        return hashlib.sha256(f"u:{user.id}".encode()).hexdigest()
    c = request.cookies.get(VOTER_COOKIE)
    return hashlib.sha256(f"c:{c}".encode()).hexdigest() if c else None


def _board_out(b: FamilyBoard, viewer: User | None) -> dict:
    entries = list(SessionLocal.scalars(select(BoardEntry).where(BoardEntry.board_id == b.id).order_by(BoardEntry.id)))
    votes = list(SessionLocal.scalars(select(BoardVote).where(BoardVote.board_id == b.id)))
    ids = {i for e in entries for i in e.item_ids}
    items = {i.id: i for i in SessionLocal.scalars(select(WardrobeItem).where(WardrobeItem.id.in_(ids or {0})))}
    look_ids = {e.look_id for e in entries if e.look_id}
    looks = {x.id: x for x in SessionLocal.scalars(select(SavedLook).where(SavedLook.id.in_(look_ids or {0})))}
    me = _voter_key(viewer)
    tally: dict[int, list[str]] = {}
    mine: dict[str, int] = {}
    for v in votes:
        tally.setdefault(v.entry_id, []).append(v.voter_name)
        if me and v.voter_key == me:
            mine[v.member] = v.entry_id
    out_entries = []
    for e in entries:
        pieces = []
        for iid in e.item_ids:
            it = items.get(iid)
            if it is None or it.user_id != e.added_by:
                continue
            pieces.append({"id": it.id, "name": it.name, "kind": it.kind, "category": it.category, "colors": it.colors or [],
                           "image": f"/api/v1/boards/{b.token}/items/{it.id}/image" if it.image else None})
        lk = looks.get(e.look_id) if e.look_id else None
        look = None
        if lk is not None and lk.user_id == e.added_by:
            look = {"id": lk.id, "name": lk.name, "makeup": lk.makeup, "hair": lk.hair, "accessories": lk.accessories,
                    "photo": f"/api/v1/boards/{b.token}/looks/{lk.id}/photo" if lk.photo else None}
        out_entries.append({"id": e.id, "member": e.member, "note": e.note, "items": pieces, "look": look,
                            "votes": len(tally.get(e.id, [])), "voters": tally.get(e.id, [])[:12],
                            "mine": viewer is not None and e.added_by == viewer.id,
                            "canRemove": viewer is not None and viewer.id in (e.added_by, b.owner_id)})
    return {"token": b.token, "title": b.title, "kind": b.kind, "label": planner.OCCASIONS[b.kind].label,
            "eventOn": b.event_on.date().isoformat() if b.event_on else None, "theme": b.theme or [],
            "closed": b.closed, "isOwner": viewer is not None and viewer.id == b.owner_id,
            "entries": out_entries, "myVotes": mine, "harmony": _harmony(b, out_entries)}


def _harmony(b: FamilyBoard, entries: list[dict]) -> dict:
    """Do the family's leading looks go together? Leading = most votes, then first added."""
    lead: dict[str, dict] = {}
    for e in entries:
        cur = lead.get(e["member"])
        if cur is None or e["votes"] > cur["votes"]:
            lead[e["member"]] = e
    mains = {}
    for m, e in lead.items():
        core = [p for p in e["items"] if p["kind"] in ("one_piece", "top", "layer", "bottom") and p["colors"]]
        if core:
            mains[m] = core[0]["colors"][0]["name"]
    clashes = []
    members = list(mains)
    for i in range(len(members)):
        for j in range(i + 1, len(members)):
            s, why = planner.colour_pair(mains[members[i]], mains[members[j]])
            if s < 0.5:
                clashes.append({"members": [members[i], members[j]], "why": why})
    theme = set(b.theme or [])
    theme_fams = {PALETTE[t][1] for t in theme}
    on_theme = [m for m, c in mains.items() if not theme or c in theme or PALETTE[c][1] in theme_fams]
    return {"palette": [{"member": m, "color": c, "hex": PALETTE[c][0]} for m, c in mains.items()],
            "clashes": clashes, "onTheme": on_theme,
            "offTheme": [m for m in mains if m not in on_theme] if theme else []}


@bp.post("/boards")
@login_required
@limiter.limit("20 per hour")
def create_board():
    body = BoardIn.model_validate(_json())
    b = FamilyBoard(owner_id=g.user.id, token=secrets.token_urlsafe(16), title=" ".join(body.title.split()),
                    kind=body.kind, theme=body.theme,
                    event_on=datetime.combine(body.eventOn, datetime.min.time()) if body.eventOn else None)
    SessionLocal.add(b)
    SessionLocal.commit()
    return jsonify({"board": _board_out(b, g.user)}), 201


@bp.get("/boards")
@login_required
def my_boards():
    joined = select(BoardEntry.board_id).where(BoardEntry.added_by == g.user.id)
    rows = SessionLocal.scalars(select(FamilyBoard).where((FamilyBoard.owner_id == g.user.id) | FamilyBoard.id.in_(joined))
                                .order_by(FamilyBoard.created_at.desc()))
    out = []
    for b in rows:
        n = SessionLocal.scalar(select(func.count()).select_from(BoardEntry).where(BoardEntry.board_id == b.id))
        out.append({"token": b.token, "title": b.title, "label": planner.OCCASIONS[b.kind].label,
                    "eventOn": b.event_on.date().isoformat() if b.event_on else None, "entries": n,
                    "isOwner": b.owner_id == g.user.id, "theme": b.theme or []})
    return jsonify({"boards": out})


@bp.get("/boards/<token>")
@limiter.limit("120 per minute")
def get_board(token: str):
    return jsonify({"board": _board_out(_board(token), current_user())})


@bp.patch("/boards/<token>")
@login_required
def update_board(token: str):
    b = _board(token)
    if b.owner_id != g.user.id:
        raise ApiError(403, "forbidden", "Only the person who made the board can change it.")
    data = _json()
    if "closed" in data:
        b.closed = bool(data["closed"])
    if "theme" in data:
        try:
            b.theme = _colour_names(data["theme"])
        except ValueError as e:
            raise ApiError(422, "invalid_input", str(e))
    if "title" in data:
        t = " ".join(str(data["title"]).split())
        if not 2 <= len(t) <= 80:
            raise ApiError(422, "invalid_input", "The title needs 2 to 80 characters.")
        b.title = t
    SessionLocal.commit()
    return jsonify({"board": _board_out(b, g.user)})


@bp.delete("/boards/<token>")
@login_required
def delete_board(token: str):
    b = _board(token)
    if b.owner_id != g.user.id:
        raise ApiError(403, "forbidden", "Only the person who made the board can delete it.")
    SessionLocal.delete(b)
    SessionLocal.commit()
    return "", 204


class EntryIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    member: str = Field(min_length=1, max_length=40)
    itemIds: list[int] = Field(default_factory=list, max_length=6)
    lookId: int | None = None   # Phase 6: a saved Complete Look
    note: str | None = Field(default=None, max_length=140)

    @field_validator("member")
    @classmethod
    def _m(cls, v):
        v = " ".join(v.split())
        if not v:
            raise ValueError("Add a name.")
        return v


@bp.post("/boards/<token>/entries")
@login_required
@limiter.limit("60 per hour")
def add_entry(token: str):
    b = _board(token)
    if b.closed:
        raise ApiError(409, "closed", "This board is closed.")
    body = EntryIn.model_validate(_json())
    if not body.itemIds and body.lookId is None:
        raise ApiError(422, "invalid_input", "Pick pieces from your wardrobe or one of your saved looks.")
    owned = set(SessionLocal.scalars(select(WardrobeItem.id).where(WardrobeItem.id.in_(body.itemIds or [0]),
                                                                   WardrobeItem.user_id == g.user.id)))
    if set(body.itemIds) - owned:
        raise ApiError(422, "invalid_input", "Pick pieces from your own wardrobe.")
    item_ids = list(dict.fromkeys(body.itemIds))
    if body.lookId is not None:
        lk = SessionLocal.get(SavedLook, body.lookId)
        if lk is None or lk.user_id != g.user.id:
            raise ApiError(422, "invalid_input", "Pick one of your own saved looks.")
        # the look's own outfit pieces come with it, so the board can check colours
        item_ids = list(dict.fromkeys(item_ids + [i for i in lk.item_ids if i in set(SessionLocal.scalars(
            select(WardrobeItem.id).where(WardrobeItem.id.in_(lk.item_ids or [0]), WardrobeItem.user_id == g.user.id)))]))[:8]
    if SessionLocal.scalar(select(func.count()).select_from(BoardEntry).where(BoardEntry.board_id == b.id)) >= 60:
        raise ApiError(422, "board_full", "This board already has 60 looks.")
    SessionLocal.add(BoardEntry(board_id=b.id, added_by=g.user.id, member=body.member, item_ids=item_ids,
                                look_id=body.lookId, note=body.note))
    SessionLocal.commit()
    return jsonify({"board": _board_out(b, g.user)}), 201


@bp.delete("/boards/<token>/entries/<int:eid>")
@login_required
def remove_entry(token: str, eid: int):
    b = _board(token)
    e = SessionLocal.get(BoardEntry, eid)
    if e is None or e.board_id != b.id:
        raise ApiError(404, "not_found", "That look isn't on this board.")
    if g.user.id not in (e.added_by, b.owner_id):
        raise ApiError(403, "forbidden", "Only the person who added it or the board's owner can remove it.")
    SessionLocal.delete(e)
    SessionLocal.commit()
    return jsonify({"board": _board_out(b, g.user)})


@bp.get("/boards/<token>/items/<int:iid>/image")
@limiter.limit("600 per minute")
def board_item_image(token: str, iid: int):
    """A piece's picture, only if it is part of a look on this board."""
    b = _board(token)
    it = SessionLocal.get(WardrobeItem, iid)
    on_board = it is not None and it.image and SessionLocal.scalar(
        select(func.count()).select_from(BoardEntry).where(BoardEntry.board_id == b.id, BoardEntry.added_by == it.user_id,
                                                         func.json_contains(BoardEntry.item_ids, str(iid))))
    if not on_board:
        raise ApiError(404, "not_found", "No such picture on this board.")
    resp = WARDROBE.serve(it.image, "image/png", max_age=600)
    resp.headers["Cache-Control"] = "private, max-age=600"
    return resp


@bp.post("/boards/<token>/votes")
@limiter.limit("60 per minute")
def vote(token: str):
    """Pick one look per family member. No account needed: a random cookie identifies the
    voter, so one device gets one pick per member (a new pick replaces the old one)."""
    b = _board(token)
    if b.closed:
        raise ApiError(409, "closed", "Voting has closed on this board.")
    data = _json()
    user = current_user()
    name = " ".join(str(data.get("name") or (user.name if user else "")).split())[:40]
    if not name:
        raise ApiError(422, "invalid_input", "Add your name so the family knows who voted.", {"name": "Add your name."})
    e = SessionLocal.get(BoardEntry, int(data.get("entryId") or 0))
    if e is None or e.board_id != b.id:
        raise ApiError(404, "not_found", "That look isn't on this board.")
    new_cookie = None
    if user is None and not request.cookies.get(VOTER_COOKIE):
        new_cookie = secrets.token_urlsafe(24)
        key = hashlib.sha256(f"c:{new_cookie}".encode()).hexdigest()
    else:
        key = _voter_key(user)
    SessionLocal.execute(delete(BoardVote).where(BoardVote.board_id == b.id, BoardVote.member == e.member,
                                                 BoardVote.voter_key == key))
    if not data.get("remove"):
        SessionLocal.add(BoardVote(board_id=b.id, entry_id=e.id, member=e.member, voter_key=key, voter_name=name))
    SessionLocal.commit()
    out = _board_out(b, user)
    if new_cookie:
        # The new cookie isn't on this request yet, so mark this voter's pick by hand.
        out["myVotes"] = {} if data.get("remove") else {e.member: e.id}
    resp = jsonify({"board": out})
    if new_cookie:
        resp.set_cookie(VOTER_COOKIE, new_cookie, max_age=180 * 86400, httponly=True, samesite="Lax",
                        secure=current_app.config["COOKIE_SECURE"], path="/api/v1/boards")
    return resp
