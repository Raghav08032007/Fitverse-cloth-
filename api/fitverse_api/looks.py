"""Phase 6 · Complete Look.

Colours That Suit You: a face photo gives an estimated skin tone (Monk scale) and face shape;
three questions give the undertone; the user confirms the tone. Only those results are saved
(the face photo is not).
Face Shape Tips: glasses frames, earrings and hairstyles for the face shape.
Complete Look: makeup, hair colour, metal and accessories suggested for an outfit and an
occasion; looks saved from the Trial Room (with the photo the user chooses to save), compared
side by side and shared on a Family Board.
"""

from __future__ import annotations

import base64
import binascii
import io
import json
import secrets
from pathlib import Path

from flask import Blueprint, g, jsonify, request
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from sqlalchemy import func, select

from . import look_style as style
from .storage import LOOKS
from .auth import current_user, login_required
from .db import SessionLocal
from .errors import ApiError
from .extensions import limiter
from .look_analysis import MST, MST_CREDIT
from .measure.geometry import MeasureError
from .models import BoardEntry, FamilyBoard, SavedLook, StyleProfile, WardrobeItem
from .planner import OCCASIONS
from .wardrobe_tagger import PALETTE

bp = Blueprint("looks", __name__)
LOOK_MEDIA = Path(__file__).resolve().parents[1] / "media" / "looks"
LOOK_MEDIA.mkdir(parents=True, exist_ok=True)
MAX_PHOTO_BYTES = 8 * 1024 * 1024
MAX_LOOKS = 200
SHAPES = ("oval", "round", "square", "heart", "oblong", "diamond")
HEX = r"^#[0-9a-fA-F]{6}$"


def _json() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "bad_request", "Expected a JSON body.")
    return data


def _photo() -> bytes:
    f = request.files.get("photo")
    if f is None:
        raise ApiError(422, "invalid_input", "Add a photo of your face.", {"photo": "This photo is missing."})
    data = f.stream.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise ApiError(413, "too_large", "Photos must be under 8 MB.", {"photo": "This photo is too large."})
    if not data:
        raise ApiError(422, "invalid_input", "That photo is empty.", {"photo": "This photo is empty."})
    return data


# ------------------------------------------------------------------ Colours That Suit You

@bp.get("/looks/basics")
def basics():
    """The Monk scale, the undertone questions and the occasions, for the Style page."""
    return jsonify({"tones": [{"tone": i + 1, "hex": h} for i, h in enumerate(MST)], "credit": MST_CREDIT,
                    "quiz": style.QUIZ, "shapes": list(SHAPES),
                    "occasions": [{"key": k, "label": c.label} for k, c in OCCASIONS.items()]})


@bp.post("/looks/analyse")
@limiter.limit("20 per minute")
def analyse():
    """A face photo → estimated tone, face shape and face-shape tips. Open to visitors; the
    photo stays in memory and is not stored."""
    from . import look_analysis

    data = _photo()
    try:
        r = look_analysis.analyse(data)
    except MeasureError as e:
        raise ApiError(422, e.code, e.message)
    finally:
        data = None
    r["faceTips"] = style.face_tips(r["faceShape"])
    return jsonify(r)


class ColoursIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    tone: int = Field(ge=1, le=10)
    undertone: str | None = None
    answers: dict[str, str] | None = None

    def resolved(self) -> str:
        if self.answers:
            return style.undertone_from_answers(self.answers)
        if self.undertone in style.UNDERTONES:
            return self.undertone
        raise ValueError("Answer the three questions about your undertone.")


@bp.post("/looks/colours")
def colours():
    try:
        body = ColoursIn.model_validate(_json())
        under = body.resolved()
    except (ValidationError, ValueError) as e:
        raise ApiError(422, "invalid_input", _msg(e))
    depth = style.depth_of(body.tone)
    return jsonify({"tone": body.tone, "depth": depth, "undertone": under, **style.colours_for(depth, under)})


def _msg(e: Exception) -> str:
    if isinstance(e, ValidationError):
        err = e.errors()[0]
        return f"{'.'.join(str(x) for x in err['loc'])}: {err['msg']}"
    return str(e)


def _profile_out(p: StyleProfile | None) -> dict | None:
    if p is None:
        return None
    depth = style.depth_of(p.tone)
    out = {"tone": p.tone, "toneHex": MST[p.tone - 1], "toneEstimate": p.tone_estimate, "depth": depth,
           "undertone": p.undertone, "answers": p.answers, "faceShape": p.face_shape, "ratios": p.ratios,
           "updatedAt": p.updated_at.isoformat() + "Z", **style.colours_for(depth, p.undertone)}
    if p.face_shape:
        out["faceTips"] = style.face_tips(p.face_shape)
    return out


def _profile(user_id: int) -> StyleProfile | None:
    return SessionLocal.scalar(select(StyleProfile).where(StyleProfile.user_id == user_id))


class ProfileIn(ColoursIn):
    toneEstimate: int | None = Field(default=None, ge=1, le=10)
    faceShape: str | None = None
    ratios: dict[str, float] | None = None

    @field_validator("faceShape")
    @classmethod
    def _shape(cls, v):
        if v is not None and v not in SHAPES:
            raise ValueError("Unknown face shape.")
        return v


@bp.get("/looks/profile")
@login_required
def get_profile():
    return jsonify({"profile": _profile_out(_profile(g.user.id))})


@bp.put("/looks/profile")
@login_required
def put_profile():
    try:
        body = ProfileIn.model_validate(_json())
        under = body.resolved()
    except (ValidationError, ValueError) as e:
        raise ApiError(422, "invalid_input", _msg(e))
    p = _profile(g.user.id) or StyleProfile(user_id=g.user.id)
    p.tone, p.undertone = body.tone, under
    p.tone_estimate = body.toneEstimate if body.toneEstimate is not None else p.tone_estimate
    p.answers = body.answers or p.answers
    if body.faceShape:
        p.face_shape = body.faceShape
        p.ratios = {k: round(float(v), 3) for k, v in (body.ratios or {}).items()
                    if k in ("length", "forehead", "jaw", "chin")} or None
    SessionLocal.add(p)
    SessionLocal.commit()
    return jsonify({"profile": _profile_out(p)})


@bp.delete("/looks/profile")
@login_required
def delete_profile():
    p = _profile(g.user.id)
    if p is not None:
        SessionLocal.delete(p)
        SessionLocal.commit()
    return "", 204


# ------------------------------------------------------------------ Complete Look suggestions

class SuggestIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    occasion: str
    colors: list[str] = Field(default_factory=list, max_length=6)
    itemIds: list[int] = Field(default_factory=list, max_length=6)
    tone: int | None = Field(default=None, ge=1, le=10)
    undertone: str | None = None


@bp.post("/looks/suggest")
@limiter.limit("60 per minute")
def suggest():
    """Makeup, hair colour, metal and accessories for an outfit and an occasion. Uses the
    signed-in user's style profile when there is one."""
    try:
        body = SuggestIn.model_validate(_json())
    except ValidationError as e:
        raise ApiError(422, "invalid_input", _msg(e))
    colours = [c.strip().lower() for c in body.colors]
    user = current_user()
    if body.itemIds:
        if user is None:
            raise ApiError(401, "unauthorized", "Sign in to use pieces from your wardrobe.")
        items = list(SessionLocal.scalars(select(WardrobeItem).where(WardrobeItem.id.in_(body.itemIds),
                                                                     WardrobeItem.user_id == user.id)))
        if len(items) != len(set(body.itemIds)):
            raise ApiError(422, "invalid_input", "Pick pieces from your own wardrobe.")
        order = {"one_piece": 0, "top": 1, "layer": 2, "bottom": 3, "footwear": 4, "accessory": 5}
        for it in sorted(items, key=lambda x: order.get(x.kind, 9)):
            colours += [c["name"] for c in (it.colors or [])[:2]]
    colours = list(dict.fromkeys(c for c in colours if c in PALETTE))
    prof = _profile(user.id) if user else None
    depth = style.depth_of(body.tone) if body.tone else (style.depth_of(prof.tone) if prof else None)
    under = body.undertone if body.undertone in style.UNDERTONES else (prof.undertone if prof else None)
    try:
        out = style.suggest_look(colours, body.occasion, depth, under)
    except ValueError as e:
        raise ApiError(422, "invalid_input", str(e))
    out["personal"] = bool(depth and under)
    out["outfit"] = [{"name": c, "hex": PALETTE[c][0]} for c in colours]
    return jsonify(out)


# ------------------------------------------------------------------ saved looks

def _look_out(lk: SavedLook, photo_url: str | None = None) -> dict:
    return {"id": lk.id, "name": lk.name, "occasion": lk.occasion,
            "occasionLabel": OCCASIONS[lk.occasion].label if lk.occasion in OCCASIONS else None,
            "itemIds": lk.item_ids, "accessories": lk.accessories, "hair": lk.hair, "makeup": lk.makeup,
            "photo": photo_url if photo_url is not None else (f"/api/v1/looks/saved/{lk.id}/photo" if lk.photo else None),
            "createdAt": lk.created_at.isoformat() + "Z"}


def _mine(lid: int) -> SavedLook:
    lk = SessionLocal.get(SavedLook, lid)
    if lk is None or lk.user_id != g.user.id:
        raise ApiError(404, "not_found", "That look doesn't exist.")
    return lk


class HairIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    shade: str = Field(min_length=1, max_length=40)
    hex: str = Field(pattern=HEX)
    style: str = Field(pattern=r"^(full|highlights|ombre)$")
    strength: float = Field(ge=0, le=1)


class Swatch(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(min_length=1, max_length=40)
    hex: str = Field(pattern=HEX)


class MakeupIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    lipstick: Swatch | None = None
    finish: str = Field(default="satin", pattern=r"^(matte|satin|gloss)$")
    kajal: bool = False
    liner: str = Field(default="none", pattern=r"^(none|thin|winged)$")
    shadow: Swatch | None = None
    blush: Swatch | None = None
    bindi: Swatch | None = None
    intensity: float = Field(default=0.7, ge=0, le=1)


class AccIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=1, max_length=80)
    kind: str = Field(min_length=1, max_length=20)


class LookIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(min_length=1, max_length=60)
    occasion: str | None = None
    itemIds: list[int] = Field(default_factory=list, max_length=8)
    accessories: list[AccIn] = Field(default_factory=list, max_length=10)
    hair: HairIn | None = None
    makeup: MakeupIn | None = None

    @field_validator("occasion")
    @classmethod
    def _occ(cls, v):
        if v is not None and v not in OCCASIONS:
            raise ValueError("Unknown occasion.")
        return v

    @field_validator("name")
    @classmethod
    def _name(cls, v):
        v = " ".join(v.split())
        if not v:
            raise ValueError("Give the look a name.")
        return v


def _decode_photo(data: bytes) -> bytes:
    """Re-encode the saved look photo as a JPEG (drops metadata, caps the size)."""
    try:
        img = Image.open(io.BytesIO(data)).convert("RGB")
    except Exception:
        raise ApiError(422, "invalid_input", "We couldn't open that photo.")
    img.thumbnail((1280, 1280))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=88)
    return buf.getvalue()


@bp.get("/looks/saved")
@login_required
def list_looks():
    rows = SessionLocal.scalars(select(SavedLook).where(SavedLook.user_id == g.user.id)
                                .order_by(SavedLook.created_at.desc(), SavedLook.id.desc()))
    return jsonify({"looks": [_look_out(x) for x in rows]})


@bp.post("/looks/saved")
@login_required
@limiter.limit("60 per hour")
def save_look():
    """Save a look. Send JSON, or multipart with a `look` JSON field and an optional `photo`
    (the Trial Room picture the user chose to keep)."""
    photo = None
    if request.content_type and request.content_type.startswith("multipart/"):
        try:
            data = json.loads(request.form.get("look") or "{}")
        except json.JSONDecodeError:
            raise ApiError(400, "bad_request", "The look details aren't valid JSON.")
        if "photo" in request.files:
            photo = _decode_photo(_photo())
    else:
        data = _json()
        if data.get("photo"):  # a data URL from the Trial Room canvas
            try:
                raw = base64.b64decode(str(data["photo"]).split(",", 1)[-1], validate=True)
            except (binascii.Error, ValueError):
                raise ApiError(422, "invalid_input", "The photo isn't valid.")
            if len(raw) > MAX_PHOTO_BYTES:
                raise ApiError(413, "too_large", "Photos must be under 8 MB.")
            photo = _decode_photo(raw)
    try:
        body = LookIn.model_validate(data)
    except ValidationError as e:
        raise ApiError(422, "invalid_input", _msg(e))
    if body.itemIds:
        owned = set(SessionLocal.scalars(select(WardrobeItem.id).where(WardrobeItem.id.in_(body.itemIds),
                                                                       WardrobeItem.user_id == g.user.id)))
        if set(body.itemIds) - owned:
            raise ApiError(422, "invalid_input", "Pick pieces from your own wardrobe.")
    if not (body.itemIds or body.accessories or body.hair or body.makeup or photo):
        raise ApiError(422, "invalid_input", "A look needs something in it: an outfit, accessories, hair colour, makeup or a photo.")
    if SessionLocal.scalar(select(func.count()).select_from(SavedLook).where(SavedLook.user_id == g.user.id)) >= MAX_LOOKS:
        raise ApiError(422, "too_many", f"You can save up to {MAX_LOOKS} looks. Delete some first.")
    lk = SavedLook(user_id=g.user.id, name=body.name, occasion=body.occasion, item_ids=list(dict.fromkeys(body.itemIds)),
                   accessories=[a.model_dump() for a in body.accessories],
                   hair=body.hair.model_dump() if body.hair else None,
                   makeup=body.makeup.model_dump(exclude_none=True) if body.makeup else None)
    if photo:
        lk.photo = f"l{g.user.id}-{secrets.token_hex(8)}.jpg"
        LOOKS.put(lk.photo, photo, "image/jpeg")
    SessionLocal.add(lk)
    SessionLocal.commit()
    return jsonify({"look": _look_out(lk)}), 201


@bp.get("/looks/saved/<int:lid>")
@login_required
def get_look(lid: int):
    return jsonify({"look": _look_out(_mine(lid))})


@bp.patch("/looks/saved/<int:lid>")
@login_required
def update_look(lid: int):
    lk = _mine(lid)
    data = _json()
    if "name" in data:
        n = " ".join(str(data["name"]).split())
        if not 1 <= len(n) <= 60:
            raise ApiError(422, "invalid_input", "The name needs 1 to 60 characters.")
        lk.name = n
    if "occasion" in data:
        if data["occasion"] is not None and data["occasion"] not in OCCASIONS:
            raise ApiError(422, "invalid_input", "Unknown occasion.")
        lk.occasion = data["occasion"]
    SessionLocal.commit()
    return jsonify({"look": _look_out(lk)})


@bp.delete("/looks/saved/<int:lid>")
@login_required
def delete_look(lid: int):
    lk = _mine(lid)
    if lk.photo:
        LOOKS.delete(lk.photo)
    SessionLocal.delete(lk)
    SessionLocal.commit()
    return "", 204


@bp.delete("/looks/saved/<int:lid>/photo")
@login_required
def delete_look_photo(lid: int):
    """Keep the look's settings, drop its photo."""
    lk = _mine(lid)
    if lk.photo:
        LOOKS.delete(lk.photo)
        lk.photo = None
        SessionLocal.commit()
    return jsonify({"look": _look_out(lk)})


@bp.get("/looks/saved/<int:lid>/photo")
@login_required
def look_photo(lid: int):
    lk = _mine(lid)
    if not lk.photo:
        raise ApiError(404, "not_found", "This look has no photo.")
    resp = LOOKS.serve(lk.photo, "image/jpeg", max_age=3600)
    resp.headers["Cache-Control"] = "private, max-age=3600"
    return resp


@bp.get("/boards/<token>/looks/<int:lid>/photo")
@limiter.limit("600 per minute")
def board_look_photo(token: str, lid: int):
    """A saved look's photo, only if its owner put it on this board."""
    b = SessionLocal.scalar(select(FamilyBoard).where(FamilyBoard.token == token))
    lk = SessionLocal.get(SavedLook, lid)
    on_board = b is not None and lk is not None and lk.photo and SessionLocal.scalar(
        select(func.count()).select_from(BoardEntry).where(BoardEntry.board_id == b.id, BoardEntry.look_id == lid,
                                                         BoardEntry.added_by == lk.user_id))
    if not on_board:
        raise ApiError(404, "not_found", "No such photo on this board.")
    resp = LOOKS.serve(lk.photo, "image/jpeg", max_age=600)
    resp.headers["Cache-Control"] = "private, max-age=600"
    return resp


def media_files_for(user_id: int) -> list:
    """Look photos to delete with the account (rows cascade; files don't)."""
    return [(LOOKS, p) for p in SessionLocal.scalars(select(SavedLook.photo).where(SavedLook.user_id == user_id)) if p]
