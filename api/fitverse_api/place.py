"""Place mode: furniture, electronics, appliances and decor that shoppers see in 3D and place in their room
at true size.

A brand adds a product with its real width, depth and height (all required), then uploads a 3D model
(GLB). The Brand Hub uploader cleans, compresses and scales it in the brand's browser; this module reads
the file itself and measures it from the geometry, so a model that isn't at true size, isn't standing on
the floor, or has different proportions from the product can't reach shoppers unnoticed. Models stay a
draft until the brand approves them. Rooms are saved as positions only (no photos) and opened by link.
"""
from __future__ import annotations

import hashlib
import io
import json
import re
import secrets
import struct

import numpy as np
from flask import Blueprint, g, jsonify, request
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import select

from .storage import PLACE
from .auth import current_user, login_required
from .db import SessionLocal, utcnow
from .errors import ApiError
from .extensions import limiter
from .models import Brand, PlaceProduct, PlaceRoom
from .stores import _json, _my_brand

bp = Blueprint("place", __name__)

KINDS = {  # kind -> default mount
    "sofa": "floor", "chair": "floor", "bed": "floor", "table": "floor", "wardrobe": "floor",
    "drawers": "floor", "shelf": "floor", "fridge": "floor", "washer": "floor", "tv": "wall",
    "monitor": "table", "ac": "wall", "lamp": "floor", "mirror": "wall", "frame": "wall", "decor": "table",
    "other": "floor",
}
MOUNTS = ("floor", "wall", "table")
ROLES = ("door", "drawer", "lid", "recline", "screen", "lamp")
MODEL_MAX = 15 * 1024 * 1024        # what the server accepts
MOBILE_MAX = 5 * 1024 * 1024        # what loads quickly on a phone
SCALE_OK = 0.02                     # each side within 2% of the product's size counts as true size
PROPORTION_FLAG = 0.05              # more than 5% off on any side: the brand must look and confirm
PROPORTION_REJECT = 0.25            # more than 25%: the wrong model, or the wrong units
ALLOWED_EXT = {"EXT_meshopt_compression", "KHR_mesh_quantization", "KHR_draco_mesh_compression",
               "KHR_texture_basisu", "KHR_texture_transform", "KHR_materials_emissive_strength",
               "KHR_materials_transmission", "KHR_materials_ior", "KHR_materials_volume",
               "KHR_materials_clearcoat", "KHR_materials_sheen", "KHR_materials_specular",
               "KHR_materials_unlit", "EXT_texture_webp"}


# ------------------------------------------------------------------ reading a GLB

class ModelProblem(Exception):
    pass


_NORM = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}


def _node_matrix(n: dict) -> np.ndarray:
    if "matrix" in n:
        return np.array(n["matrix"], dtype=float).reshape(4, 4).T          # glTF stores column-major
    t = np.array(n.get("translation", [0, 0, 0]), dtype=float)
    x, y, z, w = n.get("rotation", [0, 0, 0, 1])
    s = np.array(n.get("scale", [1, 1, 1]), dtype=float)
    r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    m = np.eye(4)
    m[:3, :3] = r * s
    m[:3, 3] = t
    return m


def inspect_glb(data: bytes) -> dict:
    """Size (metres) of everything the default scene draws, from the geometry's own bounds, plus the
    named parts a brand can make interactive. Raises ModelProblem with a plain reason."""
    if len(data) < 20 or data[:4] != b"glTF":
        raise ModelProblem("This isn't a GLB file. Export the model as .glb (binary glTF).")
    version, length = struct.unpack_from("<II", data, 4)
    if version != 2 or length != len(data):
        raise ModelProblem("This GLB file is damaged or not glTF 2.0.")
    clen, ctype = struct.unpack_from("<II", data, 12)
    if ctype != 0x4E4F534A or 20 + clen > len(data):
        raise ModelProblem("This GLB file is damaged.")
    try:
        gltf = json.loads(data[20:20 + clen].decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ModelProblem("This GLB file is damaged.")
    unknown = set(gltf.get("extensionsRequired", [])) - ALLOWED_EXT
    if unknown:
        raise ModelProblem(f"The model needs {', '.join(sorted(unknown))}, which phones can't show. Export it without that.")
    nodes, meshes, accessors = gltf.get("nodes", []), gltf.get("meshes", []), gltf.get("accessors", [])
    scenes = gltf.get("scenes", [])
    if not meshes or not scenes:
        raise ModelProblem("The model has nothing to show.")
    roots = scenes[gltf.get("scene", 0)].get("nodes", [])
    lo, hi = np.full(3, np.inf), np.full(3, -np.inf)
    names, triangles, seen = [], 0, set()

    def walk(i: int, parent: np.ndarray, depth: int):
        nonlocal lo, hi, triangles
        if depth > 64 or i in seen or i >= len(nodes):
            raise ModelProblem("The model's parts are tangled (a loop in its node tree).")
        seen.add(i)
        n = nodes[i]
        m = parent @ _node_matrix(n)
        if n.get("name"):
            names.append(str(n["name"])[:64])
        if "mesh" in n:
            for prim in meshes[n["mesh"]].get("primitives", []):
                a = accessors[prim["attributes"]["POSITION"]]
                if "min" not in a or "max" not in a:
                    raise ModelProblem("The model is missing its size information. Re-export it.")
                amin, amax = np.array(a["min"], float), np.array(a["max"], float)
                if a.get("normalized") and a.get("componentType") in _NORM:
                    amin, amax = amin / _NORM[a["componentType"]], amax / _NORM[a["componentType"]]
                corners = np.array([[x, y, z, 1] for x in (amin[0], amax[0]) for y in (amin[1], amax[1])
                                    for z in (amin[2], amax[2])])
                world = (m @ corners.T).T[:, :3]
                lo, hi = np.minimum(lo, world.min(0)), np.maximum(hi, world.max(0))
                if "indices" in prim:
                    triangles += accessors[prim["indices"]].get("count", 0) // 3
                else:
                    triangles += a.get("count", 0) // 3
        for c in n.get("children", []):
            walk(c, m, depth + 1)

    for r in roots:
        walk(r, np.eye(4), 0)
    if not np.all(np.isfinite(lo)):
        raise ModelProblem("The model has nothing to show.")
    size = hi - lo
    return {"min": lo.round(4).tolist(), "max": hi.round(4).tolist(),
            "sizeCm": {"w": round(float(size[0]) * 100, 1), "h": round(float(size[1]) * 100, 1), "d": round(float(size[2]) * 100, 1)},
            "nodes": names[:200], "triangles": int(triangles),
            "meshopt": "EXT_meshopt_compression" in gltf.get("extensionsUsed", []),
            "materials": [str(m.get("name", ""))[:40] for m in gltf.get("materials", [])][:50]}


def check_model(info: dict, p: PlaceProduct, nbytes: int) -> dict:
    """Compare the model's measured size with the product's real size."""
    s = info["sizeCm"]
    want = {"w": p.width_cm, "h": p.height_cm, "d": p.depth_cm}
    ratio = {k: round(s[k] / want[k], 4) for k in want}
    worst = max(abs(r - 1) for r in ratio.values())
    lo, hi = info["min"], info["max"]
    centre_off = max(abs(lo[0] + hi[0]) / 2, abs(lo[2] + hi[2]) / 2) * 100
    return {**info, "ratio": ratio, "worstPct": round(worst * 100, 1), "trueSize": worst <= SCALE_OK,
            "proportionsOff": worst > PROPORTION_FLAG, "baseCm": round(lo[1] * 100, 1),
            "centreOffCm": round(centre_off, 1), "bytes": nbytes, "mobileOk": nbytes <= MOBILE_MAX}


def _refuse_bad_check(c: dict):
    if c["worstPct"] > PROPORTION_REJECT * 100:
        r = c["ratio"]
        raise ApiError(422, "wrong_size", (
            f"The model is {c['sizeCm']['w']:g} × {c['sizeCm']['d']:g} × {c['sizeCm']['h']:g} cm, far from the product's "
            f"size. Check the model is the right product, or upload it with the Brand Hub uploader, which scales it."),
            {"model": f"Width ×{r['w']}, depth ×{r['d']}, height ×{r['h']}."})
    if abs(c["baseCm"]) > 1.0:
        raise ApiError(422, "not_on_floor", f"The model's base is {c['baseCm']:g} cm off the floor. Upload it with the Brand Hub uploader, which sets it on the floor.")
    if c["centreOffCm"] > 2.0:
        raise ApiError(422, "not_centred", "The model isn't centred. Upload it with the Brand Hub uploader, which centres it.")


# ------------------------------------------------------------------ input

class PlaceIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    sku: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=2, max_length=120)
    kind: str
    mount: str | None = None
    widthCm: float = Field(ge=1, le=1500)
    depthCm: float = Field(ge=0.5, le=1500)
    heightCm: float = Field(ge=1, le=600)
    priceInr: int | None = Field(default=None, ge=0, le=100_000_000)
    screenInches: float | None = Field(default=None, ge=5, le=150)

    @field_validator("sku")
    @classmethod
    def _sku(cls, v: str) -> str:
        v = v.strip()
        if not re.fullmatch(r"[A-Za-z0-9._-]+", v):
            raise ValueError("Use letters, numbers, dots, dashes or underscores.")
        return v

    @field_validator("kind")
    @classmethod
    def _kind(cls, v: str) -> str:
        if v not in KINDS:
            raise ValueError("Choose what kind of product this is.")
        return v

    @field_validator("mount")
    @classmethod
    def _mount(cls, v):
        if v is not None and v not in MOUNTS:
            raise ValueError("Choose floor, wall or table.")
        return v


class PartIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    node: str = Field(min_length=1, max_length=64)
    role: str
    label: str | None = Field(default=None, max_length=40)
    hinge: str | None = None                     # door, lid, recline: which edge it turns on
    angle: float | None = Field(default=None, ge=5, le=180)
    slideCm: float | None = Field(default=None, ge=2, le=150)
    light: str | None = None                     # lamp: warm | cool

    @field_validator("role")
    @classmethod
    def _role(cls, v):
        if v not in ROLES:
            raise ValueError("Choose door, drawer, lid, recline, screen or lamp.")
        return v

    @field_validator("hinge")
    @classmethod
    def _hinge(cls, v):
        if v is not None and v not in ("left", "right", "top", "bottom", "back"):
            raise ValueError("Choose the edge it turns on.")
        return v


class HotspotIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    label: str = Field(min_length=1, max_length=40)
    text: str = Field(default="", max_length=240)
    pos: list[float] = Field(min_length=3, max_length=3)


class VariantIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(min_length=1, max_length=40)
    color: str = Field(pattern=r"^#[0-9a-fA-F]{6}$")
    material: str | None = Field(default=None, max_length=40)


class SpecIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    label: str = Field(min_length=1, max_length=40)
    value: str = Field(min_length=1, max_length=80)


class SetupIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    parts: list[PartIn] = Field(default_factory=list, max_length=30)
    hotspots: list[HotspotIn] = Field(default_factory=list, max_length=20)
    variants: list[VariantIn] = Field(default_factory=list, max_length=10)
    specs: list[SpecIn] = Field(default_factory=list, max_length=20)


# ------------------------------------------------------------------ output

def _drop(name: str | None):
    """Delete an old file; if it's still open (being downloaded, on Windows), leave it rather than fail."""
    PLACE.delete(name)


def _media(name: str | None) -> str | None:
    return f"/api/v1/place/media/{name}" if name else None


def place_out(p: PlaceProduct, brand: Brand, owner: bool = False) -> dict:
    out = {"id": p.id, "sku": p.sku, "name": p.name, "kind": p.kind, "mount": p.mount,
           "widthCm": p.width_cm, "depthCm": p.depth_cm, "heightCm": p.height_cm, "priceInr": p.price_inr,
           "screenInches": p.screen_inches, "model": _media(p.model_file), "arModel": _media(p.ar_file or p.model_file), "photo": _media(p.photo),
           "parts": p.parts or [], "hotspots": p.hotspots or [], "variants": p.variants or [], "specs": p.specs or [],
           "brand": brand.to_public(), "path": f"/place/{brand.slug}/{p.sku}"}
    if owner:
        out.update({"status": p.status, "check": p.model_check, "modelBytes": p.model_bytes,
                    "approvedAt": p.approved_at.isoformat() + "Z" if p.approved_at else None})
    return out


def _owned(pid: int) -> tuple[Brand, PlaceProduct]:
    b = _my_brand()
    p = SessionLocal.get(PlaceProduct, pid)
    if not p or p.brand_id != b.id:
        raise ApiError(404, "not_found", "Product not found.")
    return b, p


def _apply(p: PlaceProduct, body: PlaceIn):
    p.sku, p.name, p.kind = body.sku, body.name, body.kind
    p.mount = body.mount or KINDS[body.kind]
    p.width_cm, p.depth_cm, p.height_cm = round(body.widthCm, 1), round(body.depthCm, 1), round(body.heightCm, 1)
    p.price_inr, p.screen_inches = body.priceInr, body.screenInches


# ------------------------------------------------------------------ brand endpoints

@bp.get("/brand/place-products")
@login_required
def list_mine():
    b = _my_brand()
    rows = SessionLocal.scalars(select(PlaceProduct).where(PlaceProduct.brand_id == b.id).order_by(PlaceProduct.id.desc()))
    return jsonify({"products": [place_out(p, b, owner=True) for p in rows]})


@bp.post("/brand/place-products")
@login_required
def create():
    b = _my_brand()
    body = PlaceIn.model_validate(_json())
    if SessionLocal.scalar(select(PlaceProduct.id).where(PlaceProduct.brand_id == b.id, PlaceProduct.sku == body.sku)):
        raise ApiError(409, "sku_taken", "You already have a product with this SKU.", {"sku": "Already used."})
    p = PlaceProduct(brand_id=b.id, status="draft")
    _apply(p, body)
    SessionLocal.add(p)
    SessionLocal.commit()
    return jsonify({"product": place_out(p, b, owner=True)}), 201


@bp.put("/brand/place-products/<int:pid>")
@login_required
def update(pid: int):
    b, p = _owned(pid)
    body = PlaceIn.model_validate(_json())
    clash = SessionLocal.scalar(select(PlaceProduct.id).where(PlaceProduct.brand_id == b.id, PlaceProduct.sku == body.sku,
                                                              PlaceProduct.id != p.id))
    if clash:
        raise ApiError(409, "sku_taken", "You already have a product with this SKU.", {"sku": "Already used."})
    size_changed = (round(body.widthCm, 1), round(body.depthCm, 1), round(body.heightCm, 1)) != (p.width_cm, p.depth_cm, p.height_cm)
    _apply(p, body)
    if size_changed and p.model_check:
        # The model was made for the old size: measure again, and shoppers stop seeing it until re-approved.
        p.model_check = check_model(p.model_check, p, p.model_bytes or 0)
        p.status, p.approved_at = "draft", None
    SessionLocal.commit()
    return jsonify({"product": place_out(p, b, owner=True)})


@bp.delete("/brand/place-products/<int:pid>")
@login_required
def delete(pid: int):
    _, p = _owned(pid)
    for f in (p.model_file, p.ar_file, p.photo):
        _drop(f)
    SessionLocal.delete(p)
    SessionLocal.commit()
    return "", 204


@bp.post("/brand/place-products/<int:pid>/model")
@login_required
@limiter.limit("120 per hour")
def upload_model(pid: int):
    b, p = _owned(pid)
    f = request.files.get("model")
    if not f:
        raise ApiError(422, "invalid_input", "Add a .glb file.", {"model": "Add a .glb file."})
    data = f.stream.read(MODEL_MAX + 1)
    if len(data) > MODEL_MAX:
        raise ApiError(413, "too_large", "3D models must be under 15 MB. The Brand Hub uploader compresses them.")
    try:
        info = inspect_glb(data)
    except ModelProblem as e:
        raise ApiError(422, "bad_model", str(e), {"model": str(e)})
    except (KeyError, IndexError, TypeError, ValueError, struct.error):
        raise ApiError(422, "bad_model", "This GLB file is damaged.", {"model": "This GLB file is damaged."})
    c = check_model(info, p, len(data))
    _refuse_bad_check(c)
    # Optional plain copy for phone AR viewers that fetch the file themselves: it must be the same model.
    ar_data = None
    af = request.files.get("ar")
    if af:
        ar_data = af.stream.read(MODEL_MAX + 1)
        if len(ar_data) > MODEL_MAX:
            raise ApiError(413, "too_large", "The AR copy must be under 15 MB.")
        try:
            ai = inspect_glb(ar_data)
        except (ModelProblem, KeyError, IndexError, TypeError, ValueError, struct.error):
            raise ApiError(422, "bad_model", "The AR copy of the model is damaged.", {"ar": "Damaged."})
        if ai["meshopt"]:
            raise ApiError(422, "bad_model", "The AR copy must be uncompressed.", {"ar": "Must be uncompressed."})
        if max(abs(ai["sizeCm"][k] - info["sizeCm"][k]) for k in "whd") > 0.5:
            raise ApiError(422, "bad_model", "The AR copy isn't the same model.", {"ar": "Different size."})
    name = f"pl{p.id}-{secrets.token_hex(4)}.glb"
    PLACE.put(name, data, "model/gltf-binary")
    _drop(p.model_file)
    _drop(p.ar_file)
    p.ar_file = None
    if ar_data:
        p.ar_file = f"pl{p.id}-{secrets.token_hex(4)}.glb"
        PLACE.put(p.ar_file, ar_data, "model/gltf-binary")
    p.model_file, p.model_bytes, p.model_check = name, len(data), c
    p.status, p.approved_at = "draft", None              # a new model is always checked by the brand first
    known = set(info["nodes"])
    p.parts = [x for x in (p.parts or []) if x.get("node") in known] or None
    SessionLocal.commit()
    return jsonify({"product": place_out(p, b, owner=True)})


@bp.post("/brand/place-products/<int:pid>/photo")
@login_required
@limiter.limit("60 per hour")
def upload_photo(pid: int):
    from PIL import Image, UnidentifiedImageError
    b, p = _owned(pid)
    f = request.files.get("photo")
    if not f:
        raise ApiError(422, "invalid_input", "Add a photo.", {"photo": "Add a photo."})
    data = f.stream.read(8 * 1024 * 1024 + 1)
    if len(data) > 8 * 1024 * 1024:
        raise ApiError(413, "too_large", "Photos must be under 8 MB.")
    try:
        im = Image.open(io.BytesIO(data))
        im.load()
    except (UnidentifiedImageError, OSError):
        raise ApiError(422, "bad_photo", "That file isn't a photo we can read.", {"photo": "Use a JPEG or PNG."})
    im = im.convert("RGB")
    im.thumbnail((1600, 1600))
    name = f"pl{p.id}-{secrets.token_hex(4)}.jpg"
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=86)
    PLACE.put(name, buf.getvalue(), "image/jpeg")
    _drop(p.photo)
    p.photo = name
    SessionLocal.commit()
    return jsonify({"product": place_out(p, b, owner=True)})


@bp.put("/brand/place-products/<int:pid>/setup")
@login_required
def setup(pid: int):
    b, p = _owned(pid)
    body = SetupIn.model_validate(_json())
    known = set((p.model_check or {}).get("nodes", []))
    for i, part in enumerate(body.parts):
        if part.node not in known:
            raise ApiError(422, "invalid_input", f"The model has no part called “{part.node}”.", {f"parts.{i}.node": "Not in the model."})
        if part.role in ("door", "lid", "recline") and not part.hinge:
            raise ApiError(422, "invalid_input", "Choose the edge it turns on.", {f"parts.{i}.hinge": "Choose an edge."})
        if part.role == "drawer" and not part.slideCm:
            raise ApiError(422, "invalid_input", "Say how far the drawer slides out.", {f"parts.{i}.slideCm": "Add a distance."})
    p.parts = [x.model_dump(exclude_none=True) for x in body.parts] or None
    p.hotspots = [x.model_dump() for x in body.hotspots] or None
    p.variants = [x.model_dump(exclude_none=True) for x in body.variants] or None
    p.specs = [x.model_dump() for x in body.specs] or None
    SessionLocal.commit()
    return jsonify({"product": place_out(p, b, owner=True)})


@bp.post("/brand/place-products/<int:pid>/approve")
@login_required
def approve(pid: int):
    b, p = _owned(pid)
    if not p.model_file or not p.model_check:
        raise ApiError(422, "no_model", "Upload the 3D model first.")
    data = request.get_json(silent=True) or {}
    if p.model_check.get("proportionsOff") and not data.get("confirmProportions"):
        raise ApiError(422, "check_proportions", (
            f"The model's shape is up to {p.model_check['worstPct']:g}% off the product's size. Look at it next to "
            f"the photo, and confirm if it's right."))
    p.status, p.approved_at = "live", utcnow()
    SessionLocal.commit()
    return jsonify({"product": place_out(p, b, owner=True)})


@bp.post("/brand/place-products/<int:pid>/unpublish")
@login_required
def unpublish(pid: int):
    b, p = _owned(pid)
    p.status, p.approved_at = "draft", None
    SessionLocal.commit()
    return jsonify({"product": place_out(p, b, owner=True)})


# ------------------------------------------------------------------ public

@bp.get("/place/media/<name>")
def media(name: str):
    if not re.fullmatch(r"pl\d+-[0-9a-f]{8}\.(glb|jpg)", name):
        raise ApiError(404, "not_found", "Not found.")
    pid = int(name[2:name.index("-")])
    p = SessionLocal.get(PlaceProduct, pid)
    if not p or name not in (p.model_file, p.ar_file, p.photo):
        raise ApiError(404, "not_found", "Not found.")
    if p.status != "live":                      # a draft model is only for its brand
        u = current_user()
        b = SessionLocal.get(Brand, p.brand_id)
        if not u or not b or b.owner_id != u.id:
            raise ApiError(404, "not_found", "Not found.")
    mimetype = "model/gltf-binary" if name.endswith(".glb") else "image/jpeg"
    live = p.status == "live"
    # live models: an hour at the CDN edge, so a withdrawn product is gone within the hour; drafts never shared
    return PLACE.serve(name, mimetype, max_age=3600 if live else 0, cdn=live)


def _brand_by_slug(slug: str) -> Brand:
    b = SessionLocal.scalar(select(Brand).where(Brand.slug == slug))
    if not b:
        raise ApiError(404, "not_found", "Shop not found.")
    return b


@bp.get("/place/<slug>")
@limiter.limit("240 per minute")
def brand_live(slug: str):
    b = _brand_by_slug(slug)
    rows = SessionLocal.scalars(select(PlaceProduct).where(PlaceProduct.brand_id == b.id, PlaceProduct.status == "live")
                                .order_by(PlaceProduct.name))
    return jsonify({"brand": b.to_public(), "products": [place_out(p, b) for p in rows]})


@bp.get("/place/<slug>/<sku>")
@limiter.limit("240 per minute")
def public_one(slug: str, sku: str):
    b = _brand_by_slug(slug)
    p = SessionLocal.scalar(select(PlaceProduct).where(PlaceProduct.brand_id == b.id, PlaceProduct.sku == sku))
    if not p or p.status != "live":
        raise ApiError(404, "not_found", "This product isn't available to view yet.")
    return jsonify({"product": place_out(p, b)})


class ItemIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    product: int = Field(ge=1)
    x: float = Field(ge=-2000, le=2000)            # cm from the room's centre
    z: float = Field(ge=-2000, le=2000)
    y: float = Field(default=0, ge=0, le=600)      # cm above the floor (wall items)
    rot: float = Field(default=0, ge=-360, le=360)
    on: str = Field(default="floor", pattern=r"^(floor|wall)$")
    state: dict = Field(default_factory=dict)

    @field_validator("state")
    @classmethod
    def _state(cls, v: dict) -> dict:
        if len(json.dumps(v)) > 400:
            raise ValueError("Too much state.")
        return v


class RoomIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    name: str = Field(default="My room", min_length=1, max_length=80)
    width: float = Field(ge=150, le=2000)
    length: float = Field(ge=150, le=2000)
    height: float = Field(default=280, ge=200, le=600)
    items: list[ItemIn] = Field(default_factory=list, max_length=30)


def _check_items(items: list[ItemIn]) -> list[dict]:
    ids = {i.product for i in items}
    live = set(SessionLocal.scalars(select(PlaceProduct.id).where(PlaceProduct.id.in_(ids), PlaceProduct.status == "live"))) if ids else set()
    for n, i in enumerate(items):
        if i.product not in live:
            raise ApiError(422, "invalid_input", "One of the products isn't available any more.", {f"items.{n}.product": "Not available."})
    return [i.model_dump() for i in items]


def _room_out(r: PlaceRoom) -> dict:
    ids = {i["product"] for i in r.items}
    prods = {p.id: p for p in SessionLocal.scalars(select(PlaceProduct).where(PlaceProduct.id.in_(ids)))} if ids else {}
    brands = {b.id: b for b in SessionLocal.scalars(select(Brand).where(Brand.id.in_({p.brand_id for p in prods.values()})))} if prods else {}
    items, gone = [], 0
    for i in r.items:
        p = prods.get(i["product"])
        if not p or p.status != "live":
            gone += 1
            continue
        items.append({**i, "item": place_out(p, brands[p.brand_id])})
    return {"shareId": r.share_id, "name": r.name, "room": r.room, "items": items, "missing": gone,
            "path": f"/room/{r.share_id}"}


@bp.post("/place/rooms")
@limiter.limit("30 per hour")
def save_room():
    body = RoomIn.model_validate(_json())
    key = secrets.token_urlsafe(18)
    u = current_user()
    r = PlaceRoom(share_id=secrets.token_urlsafe(9)[:12], user_id=u.id if u else None, name=body.name,
                  room={"width": body.width, "length": body.length, "height": body.height},
                  items=_check_items(body.items), edit_hash=hashlib.sha256(key.encode()).hexdigest())
    SessionLocal.add(r)
    SessionLocal.commit()
    return jsonify({**_room_out(r), "editKey": key}), 201


@bp.get("/place/rooms/<share_id>")
@limiter.limit("240 per minute")
def get_room(share_id: str):
    r = SessionLocal.scalar(select(PlaceRoom).where(PlaceRoom.share_id == share_id))
    if not r:
        raise ApiError(404, "not_found", "This room link doesn't work any more.")
    return jsonify(_room_out(r))


@bp.put("/place/rooms/<share_id>")
@limiter.limit("120 per hour")
def update_room(share_id: str):
    r = SessionLocal.scalar(select(PlaceRoom).where(PlaceRoom.share_id == share_id))
    key = request.headers.get("X-Room-Key", "")
    if not r or not secrets.compare_digest(hashlib.sha256(key.encode()).hexdigest(), r.edit_hash):
        raise ApiError(404, "not_found", "This room can't be changed from here. Save a copy instead.")
    body = RoomIn.model_validate(_json())
    r.name, r.room = body.name, {"width": body.width, "length": body.length, "height": body.height}
    r.items = _check_items(body.items)
    SessionLocal.commit()
    return jsonify(_room_out(r))
