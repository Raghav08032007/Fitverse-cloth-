"""Body Scan, My Measurements and the Live Trial Room's garment cut-out.

Photos are read from the request into memory, analysed, and dropped in a `finally` block.
They are never written to disk, logged or stored. Only the resulting numbers are saved.
"""

from flask import Blueprint, current_app, g, jsonify, request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select

from .auth import login_required
from .db import SessionLocal
from .errors import ApiError
from .extensions import limiter
from .i18n import scan_note
from .measure.geometry import MeasureError
from .models import MEASUREMENT_FIELDS, BodyProfile

bp = Blueprint("measurements", __name__)

MAX_PHOTO_BYTES = 8 * 1024 * 1024
RANGES = {
    "height": (90, 230), "neck": (25, 60), "thigh": (30, 95), "shoulder": (25, 65), "chest": (50, 170), "waist": (40, 170), "hip": (55, 180),
    "sleeve": (35, 90), "torso": (25, 80), "inseam": (40, 110), "outseam": (60, 140),
}
LABELS = {
    "height": "Height", "neck": "Neck", "thigh": "Thigh", "shoulder": "Shoulder width", "chest": "Chest", "waist": "Waist", "hip": "Hips",
    "sleeve": "Sleeve length", "torso": "Torso length", "inseam": "Inseam", "outseam": "Outseam",
}


class ManualIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    values: dict[str, object] = Field(default_factory=dict)  # checked per field below
    source: str = "manual"


def _read_photo(field: str, required: bool = True) -> bytes | None:
    f = request.files.get(field)
    if f is None or not f.filename and not f.mimetype:
        if required:
            raise ApiError(422, "invalid_input", "Please add both photos.", {field: "This photo is missing."})
        return None
    data = f.stream.read(MAX_PHOTO_BYTES + 1)
    if len(data) > MAX_PHOTO_BYTES:
        raise ApiError(413, "too_large", "Photos must be under 8 MB.", {field: "This photo is too large."})
    if not data:
        raise ApiError(422, "invalid_input", "That photo is empty.", {field: "This photo is empty."})
    return data


def _read_photos(field: str, required: bool = False, limit: int = 3) -> list[bytes]:
    files = request.files.getlist(field)[:limit]
    if not files:
        if required:
            raise ApiError(422, "invalid_input", "Please add both photos.", {field: "This photo is missing."})
        return []
    out = []
    for f in files:
        data = f.stream.read(MAX_PHOTO_BYTES + 1)
        if len(data) > MAX_PHOTO_BYTES:
            raise ApiError(413, "too_large", "Photos must be under 8 MB.", {field: "This photo is too large."})
        if not data:
            raise ApiError(422, "invalid_input", "That photo is empty.", {field: "This photo is empty."})
        out.append(data)
    return out


def _check_values(values: dict[str, float | None], need_height: bool) -> dict[str, float]:
    clean, fields = {}, {}
    for key, v in values.items():
        if key not in RANGES or v is None:
            continue
        lo, hi = RANGES[key]
        try:
            v = float(v)
        except (TypeError, ValueError):
            fields[key] = "Enter a number."
            continue
        if not lo <= v <= hi:
            fields[key] = f"{LABELS[key]} should be between {lo} and {hi} cm."
            continue
        clean[key] = round(v, 1)
    if need_height and "height" not in clean and "height" not in fields:
        fields["height"] = "Enter your height."
    if fields:
        raise ApiError(422, "invalid_input", "Please check the highlighted measurements.", fields)
    return clean


def _latest(user_id: int) -> BodyProfile | None:
    return SessionLocal.scalar(
        select(BodyProfile).where(BodyProfile.user_id == user_id).order_by(BodyProfile.id.desc()).limit(1))


@bp.post("/measurements/scan")
@login_required
@limiter.limit("30 per minute")
def scan():
    from .measure import detector, geometry, height as height_est

    typed = request.form.get("heightCm", "").strip()
    height = _check_values({"height": typed}, need_height=True)["height"] if typed else None
    estimated = None  # (height, ± cm) when the height came from the photo
    fronts = sides = None
    try:
        # Up to 3 photos per view: each front/side pair is measured and the median is kept,
        # which averages out pose and outline noise (see eval_phase1.py, part F).
        fronts = _read_photos("front", required=True)
        sides = _read_photos("side")
        results = []
        for i, fb in enumerate(fronts):
            img = detector.decode(fb)
            try:
                fmask, fpose = detector.detect(img)
            except MeasureError as e:
                if len(fronts) > 1 and results:
                    continue  # one blurred frame out of three is fine
                raise
            if height is None:
                estimated = height_est.estimate_height(img, fmask, fpose)
                height = estimated[0]
            smask = spose = None
            if sides:
                try:
                    smask, spose = detector.detect(detector.decode(sides[min(i, len(sides) - 1)]))
                except MeasureError as e:
                    raise MeasureError(e.code, "Side photo: " + e.message)
            results.append(geometry.measure(fmask, fpose, height, smask, spose))
        result = geometry.combine(results)
    except MeasureError as e:
        raise ApiError(422, e.code, e.message)
    finally:
        # Drop every reference to the photos and decoded pixels.
        fronts = sides = None

    values = {k: v for k, v in result.values.items() if k in RANGES}
    values["height"] = height
    # Clamp to plausible human ranges; anything outside is flagged low confidence.
    conf = dict(result.confidence)
    notes = list(result.notes)
    if estimated:
        conf["height"] = "low"
        notes.insert(0, f"Your height was estimated from the photo as {estimated[0]:.0f} cm (about ±{estimated[1]:.0f} cm). "
                        "Type your real height for more accurate sizes.")
    for k, v in list(values.items()):
        lo, hi = RANGES[k]
        if not lo <= v <= hi:
            values[k] = min(max(v, lo), hi)
            conf[k] = "low"
    profile = BodyProfile(user_id=g.user.id, source="scan", confidence=conf, **values)
    SessionLocal.add(profile)
    SessionLocal.commit()
    return jsonify({"profile": profile.to_public(), "notes": [scan_note(n) for n in notes],
                    "heightEstimate": {"cm": estimated[0], "plusMinus": estimated[1]} if estimated else None}), 201


@bp.post("/measurements/scan360")
@login_required
@limiter.limit("12 per minute")
def scan360():
    """360° Body Scan: 8–16 frames of a slow turn, each with its turn angle (degrees).
    Frames stay in memory and are dropped after measuring, like the 2-photo scan."""
    from .measure import detector, geometry, height as height_est, scan360 as s360

    typed = request.form.get("heightCm", "").strip()
    height = _check_values({"height": typed}, need_height=True)["height"] if typed else None
    try:
        yaws = [float(v) for v in request.form.get("yaws", "").split(",") if v.strip()]
    except ValueError:
        raise ApiError(422, "invalid_input", "Turn angles must be numbers.")
    frames_raw = _read_photos("frame", required=True, limit=16)
    if len(frames_raw) != len(yaws):
        raise ApiError(422, "invalid_input", "Each frame needs its turn angle.")
    estimated = None
    frames = []
    try:
        for data in frames_raw:
            img = detector.decode(data)
            try:
                frames.append((img, *detector.detect(img)))
            except MeasureError:
                frames.append(None)
        keep = [(f, y) for f, y in zip(frames, yaws) if f is not None]
        if len(keep) < s360.MIN_FRAMES:
            raise MeasureError("turn_incomplete", "We couldn't see you clearly in enough of the turn. Stand back so your whole "
                                                  "body is in view, in good light, and turn slowly.")
        if height is None:
            # Height from the face (iris + eye spacing) in the most front-facing frame.
            fi = min(range(len(keep)), key=lambda i: abs(((keep[i][1] + 180) % 360) - 180))
            img, mask, pose = keep[fi][0]
            estimated = height_est.estimate_height(img, mask, pose)
            height = estimated[0]
        mp = [(m, p) for (_, m, p), _ in keep]
        ys = [y for _, y in keep]
        circ = s360.measure_turn(mp, ys, height)
        try:
            lengths = s360.lengths_from_turn(mp, ys, height)
        except MeasureError:
            lengths = geometry.Result({}, {}, [])
    except MeasureError as e:
        raise ApiError(422, e.code, e.message)
    finally:
        frames_raw = frames = None

    values = {k: v for k, v in lengths.values.items() if k in RANGES}
    conf = dict(lengths.confidence)
    values.update(circ.values)
    conf.update(circ.confidence)
    values["height"] = height
    notes = [n for n in lengths.notes if "side photo" not in n and "arms were close" not in n] + circ.notes
    if estimated:
        conf["height"] = "low"
        notes.insert(0, f"Your height was estimated as {estimated[0]:.0f} cm (about ±{estimated[1]:.0f} cm). Every measurement "
                        "scales with height, so type your real height for accurate sizes.")
    for k, v in list(values.items()):
        lo, hi = RANGES[k]
        if not lo <= v <= hi:
            values[k] = min(max(v, lo), hi)
            conf[k] = "low"
    profile = BodyProfile(user_id=g.user.id, source="scan", confidence=conf, **values)
    SessionLocal.add(profile)
    SessionLocal.commit()
    return jsonify({"profile": profile.to_public(), "notes": [scan_note(n) for n in notes], "frames": len(keep),
                    "heightEstimate": {"cm": estimated[0], "plusMinus": estimated[1]} if estimated else None}), 201


@bp.get("/measurements")
@login_required
def current():
    p = _latest(g.user.id)
    count = SessionLocal.scalar(select(func.count()).select_from(BodyProfile).where(BodyProfile.user_id == g.user.id))
    return jsonify({"profile": p.to_public() if p else None, "history": count or 0})


_BODY3D: dict[int, tuple[bytes, dict]] = {}  # profile id → (GLB, fitted values); small, per process


@bp.get("/measurements/body3d")
@login_required
@limiter.limit("10 per minute")
def body3d():
    """Your measurements as a 3D body (Anny), for the viewer. The mesh is made from the numbers
    only, never from photos, and is kept in memory, not stored."""
    import base64
    import json
    import os

    import requests
    from flask import Response

    p = _latest(g.user.id)
    if p is None:
        raise ApiError(404, "no_measurements", "Scan or type your measurements first.")
    if p.id not in _BODY3D:
        want = {k: getattr(p, k) for k in ("height", "chest", "waist", "hip") if getattr(p, k)}
        url = current_app.config.get("BODY3D_URL")
        if not url:
            raise ApiError(503, "body3d_unavailable", "The 3D body isn't available yet.")
        try:
            r = requests.post(f"{url}/fit", json=want, timeout=120)
            r.raise_for_status()
            d = r.json()
        except Exception:
            raise ApiError(503, "body3d_offline", "The 3D body service isn't running. Start it with start-anny.bat in C:/fitverse-ai.")
        if len(_BODY3D) > 32:
            _BODY3D.pop(next(iter(_BODY3D)))
        _BODY3D[p.id] = (base64.b64decode(d["glb"]), d["fitted"])
    data, fitted = _BODY3D[p.id]
    resp = Response(data, mimetype="model/gltf-binary")
    resp.headers["X-Fitted"] = json.dumps(fitted)
    resp.headers["Cache-Control"] = "private, max-age=600"
    return resp


@bp.get("/measurements/history")
@login_required
def history():
    rows = SessionLocal.scalars(
        select(BodyProfile).where(BodyProfile.user_id == g.user.id).order_by(BodyProfile.id.desc()).limit(20))
    return jsonify({"profiles": [r.to_public() for r in rows]})


@bp.put("/measurements")
@login_required
def save_manual():
    body = ManualIn.model_validate(request.get_json(silent=True) or {})
    prev = _latest(g.user.id)
    merged = {f: getattr(prev, f) for f in MEASUREMENT_FIELDS} if prev else {}
    merged.update({k: v for k, v in body.values.items() if k in RANGES})
    clean = _check_values(merged, need_height=True)
    source = "edited" if prev else "manual"
    conf = dict(prev.confidence or {}) if prev else {}
    for k in body.values:
        if k in clean:
            conf[k] = "you"  # entered or corrected by the person
    profile = BodyProfile(user_id=g.user.id, source=source, confidence=conf, **clean)
    SessionLocal.add(profile)
    SessionLocal.commit()
    return jsonify({"profile": profile.to_public()})


@bp.delete("/measurements")
@login_required
def delete_all():
    SessionLocal.execute(delete(BodyProfile).where(BodyProfile.user_id == g.user.id))
    SessionLocal.commit()
    return "", 204


@bp.post("/trial/garment")
@limiter.limit("40 per minute")
def garment_cutout():
    """Cut a garment out of its photo for the Live Trial Room. Open to visitors; not stored."""
    from .measure import garment

    data = None
    try:
        data = _read_photo("photo")
        result = garment.process(data)
    except MeasureError as e:
        raise ApiError(422, e.code, e.message)
    finally:
        data = None
    return jsonify(result)


@bp.post("/trial/accessory")
@limiter.limit("30 per minute")
def accessory_cutout():
    """Accessory Try-On: an accessory photo → its type and cut-out parts with anchor points.
    Open to visitors; the photo stays in memory and isn't stored."""
    from . import accessory

    data = None
    try:
        data = _read_photo("photo")
        result = accessory.process(data, request.form.get("kind") or None)
    except MeasureError as e:
        raise ApiError(422, e.code, e.message)
    finally:
        data = None
    return jsonify(result)


@bp.post("/trial/arms")
@limiter.limit("10 per minute")
def arm_outline():
    """Arm outline for photo mode: a photo plus its 33 pose points (JSON, 0..1) → where each arm
    is, so a new top's body panel stops covering an arm beside the body. Open to visitors; the
    photo stays in memory and isn't stored."""
    import json

    from . import arm_outline as arms

    if not arms.available():
        raise ApiError(503, "arms_unavailable", "Arm outlines aren't set up on this server.")
    try:
        points = json.loads(request.form.get("points") or "null")
    except ValueError:
        raise ApiError(422, "invalid_points", "Body points are missing.")
    data = None
    try:
        data = _read_photo("photo")
        result = arms.outline(data, points)
    except MeasureError as e:
        raise ApiError(503 if e.code == "arms_unavailable" else 422, e.code, e.message)
    finally:
        data = None
    return jsonify(result)


# ------------------------------------------------------------------ Realistic Try-On (Leffa)

LEFFA_CATEGORY = {"shirt": "upper_body", "tshirt": "upper_body", "blouse": "upper_body", "kurti": "dresses",
                  "kurta": "dresses", "dress": "dresses", "trousers": "lower_body", "jeans": "lower_body",
                  "upper_body": "upper_body", "lower_body": "lower_body", "dresses": "dresses"}


def _tryon_form():
    """Category for the engine, plus the shop's own word (kind): FASHN draws a kurta over the
    trousers only when it knows it is a kurta and not a dress. Leffa ignores kind."""
    raw = request.form.get("category", "upper_body")
    return LEFFA_CATEGORY.get(raw, "upper_body"), raw if raw in LEFFA_CATEGORY else ""


@bp.post("/trial/realistic")
@login_required
@limiter.limit("6 per minute")
def realistic_tryon():
    """A photo-realistic picture of the person wearing the garment, made by Leffa on the local
    GPU service. Both photos stay in memory, are sent only to that local service, and the
    result goes straight back to the shopper; nothing is stored."""
    import base64
    import os

    import requests

    url = _leffa_url()
    category, kind = _tryon_form()
    person = garment = None
    try:
        person = _read_photo("person")
        garment = _read_photo("garment")
        try:
            r = requests.post(f"{url}/tryon", files={"person": ("p.jpg", person), "garment": ("g.png", garment)},
                              data={"category": category, "kind": kind, "steps": request.form.get("steps", "20")},
                              headers=_tryon_headers(), timeout=300)
        except requests.RequestException:
            raise ApiError(503, "tryon_offline", "Realistic try-on isn't running right now. Please try again later.")
        if r.status_code == 503:
            raise ApiError(503, "tryon_loading", "Realistic try-on is still starting up. Try again in a minute.")
        if r.status_code in (401, 403):
            current_app.logger.error("try-on service refused the key: check TRYON_TOKEN")
            raise ApiError(503, "tryon_offline", "Realistic try-on isn't running right now. Please try again later.")
        if r.status_code != 200:
            raise ApiError(422, "tryon_failed", "We couldn't make a realistic picture from these photos.")
        from .usage import count
        count("ai_tryon", request.form.get("brand"))
        return jsonify({"image": "data:image/jpeg;base64," + base64.b64encode(r.content).decode(), "category": category})
    finally:
        person = garment = None


# Jobs: the shopper keeps using the Trial Room while the GPU works; the page polls for progress.
# Job ids are bound to the user who started them (kept in memory; results live 10 min in the
# GPU service and are never stored by FitVerse).
_JOB_OWNERS: dict[str, int] = {}


def _tryon_headers() -> dict:
    """The cloud try-on service's key (TRYON_TOKEN); none for the laptop services."""
    token = current_app.config.get("TRYON_TOKEN")
    return {"Authorization": f"Bearer {token}"} if token else {}


def _tryon_engine() -> str:
    engine = (current_app.config.get("TRYON_ENGINE") or "").lower()
    return engine or ("leffa" if ":5200" in _leffa_url() else "fashn")


def _leffa_url() -> str:
    """The try-on engine: FASHN VTON (5201) or Leffa (5200), set by TRYON_URL. Unset in
    production means the feature is off (no GPU yet)."""
    url = current_app.config.get("TRYON_URL")
    if not url:
        raise ApiError(503, "tryon_unavailable", "Realistic try-on isn't available yet.")
    return url


_READY: dict = {"at": 0.0, "url": "", "ready": False}


@bp.get("/trial/realistic/ready")
@login_required
def realistic_ready():
    """Is the try-on engine up? The Trial Room asks before starting a picture by itself, so with
    the engine off it stays on the live view quietly instead of showing an error. Cached 20 s."""
    import time

    import requests

    url = current_app.config.get("TRYON_URL") or ""
    now = time.monotonic()
    if url and (_READY["url"] != url or now - _READY["at"] > 20):
        try:
            r = requests.get(f"{url}/health", headers=_tryon_headers(), timeout=3)
            ok = r.status_code == 200 and bool(r.json().get("ready"))
        except (requests.RequestException, ValueError):
            ok = False
        _READY.update(at=now, url=url, ready=ok)
    return jsonify({"ready": bool(url) and _READY["ready"]})


@bp.post("/trial/clean")
@limiter.limit("12 per minute")
def clean_old_clothes():
    """Old clothes away (photo mode): the shopper's own clothes peeking out around the new garment
    are cleared and filled in by the try-on engine (LaMa; arms and neck get skin back). Form: photo,
    keep (PNG, the garment's shape as drawn), category (as for the AI picture), points (JSON pose
    landmarks). -> image/png patch to lay over the photo, or 204 when nothing shows. Open to
    visitors; the photos are passed through in memory, never stored. 503 when the engine is off."""
    import json

    import requests

    from . import arm_outline as arms

    url = current_app.config.get("TRYON_URL")
    if not url:
        raise ApiError(503, "clean_unavailable", "Old clothes away isn't available right now.")
    category, _kind = _tryon_form()
    try:
        raw = json.loads(request.form.get("points") or "null")
        pts = arms._points(raw)
    except (ValueError, TypeError, MeasureError):
        raise ApiError(422, "invalid_points", "Body points are missing or malformed.")
    photo = keep = None
    try:
        photo = _read_photo("photo")
        f = request.files.get("keep")
        keep = f.read() if f else b""
        if not keep:
            raise ApiError(422, "missing_shape", "The garment's shape is missing.")
        try:
            r = requests.post(f"{url}/clean", files={"person": ("p.jpg", photo), "keep": ("k.png", keep)},
                              data={"category": category, "points": json.dumps(pts.tolist())},
                              headers=_tryon_headers(), timeout=30)
        except requests.RequestException:
            raise ApiError(503, "clean_unavailable", "Old clothes away isn't available right now.")
        if r.status_code == 204:
            return "", 204
        if r.status_code == 409:
            raise ApiError(503, "clean_busy", "The engine is busy; your own clothes stay for now.")
        if r.status_code != 200 or r.headers.get("Content-Type", "").split(";")[0] != "image/png":
            raise ApiError(503, "clean_unavailable", "Old clothes away isn't available right now.")
        resp = current_app.response_class(r.content, mimetype="image/png")
        resp.headers["Cache-Control"] = "no-store"
        return resp
    finally:
        photo = keep = None


@bp.post("/trial/realistic/jobs")
@login_required
@limiter.limit("6 per minute")
def realistic_job():
    import requests

    category, kind = _tryon_form()
    # Leffa's reference acceleration lost the garment colour in testing (eval_phase3.py), so it
    # stays off; "fast" just uses fewer steps.
    fast = "0"
    fast_steps = "20" if _tryon_engine() == "fashn" else "16"  # FASHN recommends 20 for fast
    steps = fast_steps if request.form.get("quality", "fast") == "fast" else "30"
    person = garment = None
    try:
        person = _read_photo("person")
        garment = _read_photo("garment")
        try:
            r = requests.post(f"{_leffa_url()}/jobs", files={"person": ("p.jpg", person), "garment": ("g.png", garment)},
                              data={"category": category, "kind": kind, "steps": steps, "fast": fast},
                              headers=_tryon_headers(), timeout=30)
        except requests.RequestException:
            raise ApiError(503, "tryon_offline", "Realistic try-on isn't running right now. Please try again later.")
        if r.status_code == 503:
            raise ApiError(503, "tryon_loading", "Realistic try-on is still starting up. Try again in a minute.")
        if r.status_code in (401, 403):
            current_app.logger.error("try-on service refused the key: check TRYON_TOKEN")
            raise ApiError(503, "tryon_offline", "Realistic try-on isn't running right now. Please try again later.")
        if r.status_code != 202:
            raise ApiError(422, "tryon_failed", "We couldn't start a realistic picture from these photos.")
        job = r.json()
        if len(_JOB_OWNERS) > 5000:                # never-polled jobs: forget the oldest (they expire in the GPU service anyway)
            for old in list(_JOB_OWNERS)[:1000]:
                _JOB_OWNERS.pop(old, None)
        _JOB_OWNERS[job["id"]] = g.user.id
        from .usage import count
        count("ai_tryon", request.form.get("brand"))
        return jsonify({"id": job["id"], "position": job["position"]}), 202
    finally:
        person = garment = None


@bp.get("/trial/realistic/jobs/<jid>")
@login_required
def realistic_job_status(jid: str):
    import base64

    import requests

    if _JOB_OWNERS.get(jid) != g.user.id:
        raise ApiError(404, "not_found", "No such try-on.")
    try:
        s = requests.get(f"{_leffa_url()}/jobs/{jid}", headers=_tryon_headers(), timeout=10)
    except requests.RequestException:
        raise ApiError(503, "tryon_offline", "Realistic try-on isn't running right now.")
    if s.status_code == 404:
        _JOB_OWNERS.pop(jid, None)
        raise ApiError(404, "not_found", "This try-on has expired.")
    st = s.json()
    out = {"status": st["status"], "position": st["position"], "progress": st["progress"], "eta": st["eta"]}
    if st["status"] == "done":
        img = requests.get(f"{_leffa_url()}/jobs/{jid}/result", headers=_tryon_headers(), timeout=30)
        out["image"] = "data:image/jpeg;base64," + base64.b64encode(img.content).decode()
    elif st["status"] == "failed":
        out["error"] = "We couldn't make a realistic picture from these photos. Try a clearer, full-body photo."
    return jsonify(out)
