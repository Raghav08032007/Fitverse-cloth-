"""Cloth photo → cut-out garment (transparent PNG) + anchor points for the trial room.

Background removal uses rembg (MIT) with two models:
  fast: u2net (Apache-2.0), ~0.5 s on CPU, for instant Trial Room uploads;
  best: BiRefNet-lite (MIT), ~7 s on CPU, for shop product photos and Lens links.
Measured on 16 garment photos (eval in docs/phase-3-report.md): mean IoU 98.4% vs 99.8%,
worst photo 96.2% vs 99.5%. The photo stays in memory and is not stored.

Anchor points, as fractions of the cut-out's width/height:
  neck        top centre of the garment
  shoulderY   the row where the body of the garment reaches full shoulder width
  torsoWidth  garment width at mid-chest, without sleeves (what sits on the body)
  hemY        bottom of the garment
These let the browser pin the garment to the wearer's shoulders and hips.

Garment from a model photo: most store pictures show the garment on a model, and the plain
cut-out of that is the whole person, face included. When a person is in the picture
(skin or hair in the cut-out, or legs clearly in view), the try-on engine's /garment keeps only the top or dress and fills
in where hair or hands covered it (ai-cloud/worn_garment.py). With the engine off, a rougher
version runs here: MediaPipe's selfie model's "clothes" class (Apache-2.0), cut at the hips
for a top (except cloth of the top's colour); spots covered by hands stay open.
"""

from __future__ import annotations

import base64
import io
import threading

import cv2
import numpy as np
from PIL import Image

from .geometry import MeasureError

_lock = threading.Lock()
_sessions: dict = {}
MAX_SIDE = 1200
# fine: IS-Net (DIS, Apache-2.0): keeps thin chains and hooks, ~1.0 GB peak RAM on CPU, for
# jewellery. best: BiRefNet-lite (garment IoU 99.9%) needs 6.7-11.6 GB of RAM on CPU because of
# its 1024x1024 activations, so a production server without a GPU or 16 GB uses u2net instead
# (IoU 98.6%, 0.7 GB). Set CUTOUT_BEST=birefnet-general-lite on a server that can hold it.
def _best_model() -> str:
    from ..config import Config
    return Config.CUTOUT_BEST


MODELS = {"fast": "u2net", "fine": "isnet-general-use"}


def ort_options():
    """ONNX Runtime settings shared by every model on the server."""
    import os

    import onnxruntime as ort
    so = ort.SessionOptions()
    # The memory pool keeps the largest photo's working memory for ever: off, u2net peaks at 0.7 GB
    # instead of 1.1 GB and IS-Net at 1.0 GB instead of 1.7 GB, at the same speed (Phase 10).
    so.enable_cpu_mem_arena = False
    so.enable_mem_pattern = False
    so.log_severity_level = 3
    # Production sets ORT_THREADS=1: a photo job then uses one core and the other stays free for
    # page requests (Phase 10 load test: with all cores, 2% photo uploads made p95 3.6-8 s).
    threads = int(os.environ.get("ORT_THREADS", "0") or 0)
    if threads:
        so.intra_op_num_threads = threads
        so.inter_op_num_threads = 1
    return so


def _rembg(quality: str = "fast"):
    name = _best_model() if quality == "best" else MODELS.get(quality, "u2net")
    if name not in _sessions:
        from rembg import new_session
        _sessions[name] = new_session(name, sess_opts=ort_options())
    return _sessions[name]


def cutout_alpha(img: Image.Image, quality: str = "fast") -> np.ndarray:
    from rembg import remove
    with _lock:
        out = remove(img, session=_rembg(quality), only_mask=True)
    return np.array(out.convert("L"))


def _row_runs(mask: np.ndarray, y: int) -> list[tuple[int, int]]:
    row = mask[y].astype(np.int8)
    diff = np.diff(np.concatenate([[0], row, [0]]))
    starts, ends = np.flatnonzero(diff == 1), np.flatnonzero(diff == -1) - 1
    return list(zip(starts.tolist(), ends.tolist()))


def _sleeve(mask: np.ndarray, side: str, torso_left: int, torso_right: int, top: int, h: int, armpit: int) -> dict | None:
    """One sleeve, described along its own axis.

    A sleeve is the part of the garment's upper half that sticks out past the torso. Its pixels'
    principal axis (PCA) gives the sleeve direction, so diagonal flat-lay sleeves are handled.
    Returns root centre (at the body), tip centre (the cuff), half-widths at both ends and the
    unit vector across the sleeve, all in pixels."""
    w = mask.shape[1]
    margin = max(2, int(0.02 * w))
    # Only rows above the armpit: lower down, a flared skirt also sticks out past the torso.
    upper = mask[top: top + armpit]
    if side == "left":
        region, x_off = upper[:, : max(0, torso_left - margin)], 0
    else:
        region, x_off = upper[:, torso_right + margin:], torso_right + margin
    if region.size == 0:
        return None
    ys, xs = np.nonzero(region)
    if ys.size < 0.004 * mask.sum():
        return None
    pts = np.stack([xs + x_off, ys + top], axis=1).astype(float)
    c = pts.mean(axis=0)
    evals, evecs = np.linalg.eigh(np.cov((pts - c).T))
    u = evecs[:, int(np.argmax(evals))]
    outward = -1.0 if side == "left" else 1.0
    if u[0] * outward < 0:
        u = -u
    n = np.array([-u[1], u[0]])
    t = (pts - c) @ u
    v = (pts - c) @ n
    t0, t1 = np.percentile(t, 1), np.percentile(t, 99)
    span = max(1e-6, t1 - t0)

    def end(sel):
        vv = v[sel]
        lo, hi = np.percentile(vv, 3), np.percentile(vv, 97)
        return (lo + hi) / 2, (hi - lo) / 2

    root_mid, root_half = end(t <= t0 + 0.18 * span)
    tip_mid, tip_half = end(t >= t1 - 0.18 * span)
    root = c + u * t0 + n * root_mid
    tip = c + u * t1 + n * tip_mid
    return {"root": root, "tip": tip, "rootHalf": float(root_half), "tipHalf": float(tip_half), "across": n}


def anchors(mask: np.ndarray) -> dict:
    ys, xs = np.nonzero(mask)
    if ys.size < 500:
        raise MeasureError("no_garment", "We couldn't find a garment in that photo. Use a photo of one item on a plain background.")
    top, bottom, left, right = ys.min(), ys.max(), xs.min(), xs.max()
    h, w = bottom - top + 1, right - left + 1
    widths = np.array([mask[y].sum() for y in range(top, bottom + 1)], dtype=float)
    # Torso: the run through the centre in the 30–60% band, where sleeves have usually ended.
    cx_all = float(xs.mean())
    lefts, rights = [], []
    for y in range(top + int(0.30 * h), top + int(0.60 * h) + 1):
        row = mask[y]
        c = int(round(cx_all))
        if not row[c]:
            continue
        l = c
        while l > 0 and row[l - 1]:
            l -= 1
        r = c
        while r < mask.shape[1] - 1 and row[r + 1]:
            r += 1
        lefts.append(l)
        rights.append(r)
    if lefts:
        torso_left, torso_right = int(np.median(lefts)), int(np.median(rights))
    else:
        torso_left, torso_right = left + int(0.2 * w), right - int(0.2 * w)
    torso_w = float(torso_right - torso_left + 1)
    reach = np.flatnonzero(widths >= 0.85 * torso_w)
    shoulder_row = int(reach[0]) if reach.size else int(0.12 * h)

    # Armpit: below the first row the sleeves make wider than the torso, the first row that is
    # back to torso width. No wide row in the top half means a sleeveless garment.
    wide = np.flatnonzero(widths[: int(0.5 * h)] > 1.15 * torso_w)
    if wide.size:
        back = np.flatnonzero(widths[wide[0]:] <= 1.08 * torso_w)
        armpit = min(int(wide[0] + back[0]) if back.size else int(0.4 * h), int(0.5 * h))
    else:
        armpit = 0
    sleeves = {}
    for side in ("left", "right"):
        sl = _sleeve(mask, side, torso_left, torso_right, top, h, armpit)
        if sl:
            # Positions as fractions of the cut-out box; widths as fractions of its width.
            sleeves[side] = {
                "rootX": round(float((sl["root"][0] - left) / w), 4), "rootY": round(float((sl["root"][1] - top) / h), 4),
                "tipX": round(float((sl["tip"][0] - left) / w), 4), "tipY": round(float((sl["tip"][1] - top) / h), 4),
                "rootHalf": round(sl["rootHalf"] / w, 4), "tipHalf": round(sl["tipHalf"] / w, 4),
                "acrossX": round(float(sl["across"][0]), 4), "acrossY": round(float(sl["across"][1]), 4),
            }

    return {
        "box": [int(left), int(top), int(w), int(h)],
        "neckX": round(float((cx_all - left) / w), 4),
        "shoulderY": round(float(shoulder_row / h), 4),
        "torsoWidth": round(float(torso_w / w), 4),
        "torsoLeft": round(float((torso_left - left) / w), 4),
        "torsoRight": round(float((torso_right - left) / w), 4),
        "sleeves": sleeves,
        "armpitY": round(float(armpit / h), 4) if sleeves else 0.0,
        "hemY": 1.0,
        "aspect": round(float(h / w), 4),
    }


def _engine_garment(img: Image.Image):
    """The try-on engine's garment-from-model-photo, or None when it's off or can't answer."""
    from flask import current_app, has_app_context
    if not has_app_context() or not current_app.config.get("TRYON_URL"):
        return None
    import requests

    from ..measurements import _tryon_headers
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    try:
        r = requests.post(f"{current_app.config['TRYON_URL']}/garment", files={"photo": ("garment.jpg", buf.getvalue(), "image/jpeg")},
                          headers=_tryon_headers(), timeout=30)
    except requests.RequestException:
        return None
    if r.status_code == 204:
        return "none"
    if r.status_code != 200 or not r.headers.get("Content-Type", "").startswith("image/png"):
        return None
    try:
        out = Image.open(io.BytesIO(r.content)).convert("RGBA")
    except Exception:
        return None
    if out.size != img.size:
        return None
    kind = r.headers.get("X-Garment-Kind", "top")
    return out, kind if kind in ("top", "dress") else "top"


def _rough_garment(rgb: np.ndarray, alpha: np.ndarray, pose):
    """Without the engine: the selfie model's clothes inside the cut-out. A top stops at the hips,
    except cloth of its own colour; when the thighs are the top's colour too, it's a dress or long kurta."""
    import mediapipe as mp

    from .. import wardrobe_tagger as wt
    from .geometry import L_HIP, L_KNEE, L_SH, R_HIP, R_KNEE, R_SH
    with wt._lock:
        res = wt._segmenter().segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    clothes = (np.squeeze(res.category_mask.numpy_view()) == 4) & (alpha > 127)
    kind = "top"
    if pose is not None and pose.vis(L_SH, R_SH, L_HIP, R_HIP) > 0.5:
        sh, hip = pose.mid(L_SH, R_SH)[1], pose.mid(L_HIP, R_HIP)[1]
        torso = max(1.0, hip - sh)
        knee = pose.mid(L_KNEE, R_KNEE)[1] if pose.vis(L_KNEE, R_KNEE) > 0.3 else hip + torso
        lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
        ys = np.arange(rgb.shape[0])[:, None]
        chest = clothes & (ys > sh + 0.2 * torso) & (ys < sh + 0.6 * torso)
        thigh = clothes & (ys > hip + 0.2 * torso) & (ys < knee)
        tone = np.median(lab[chest], 0) if chest.sum() > 50 else None
        if tone is not None and thigh.sum() > 50 and np.linalg.norm(tone - np.median(lab[thigh], 0)) < 18:
            kind = "dress"
        elif tone is not None:
            # below the hips, only cloth the colour of the top (a long top yes, the jeans no)
            clothes &= (ys < hip) | ((np.linalg.norm(lab - tone, axis=2) < 22) & (ys < hip + 0.5 * torso))
        else:
            clothes &= ys < hip + 0.1 * torso
    return np.where(clothes, alpha, 0).astype(np.uint8), kind


def _worn(img: Image.Image, alpha: np.ndarray):
    """A person in the picture? -> (worn, pose). Needs real skin or hair in the cut-out, or legs
    clearly in view: the pose finder also "sees" people on dress forms and in printed tees (2 of 24
    pictures in the store test), but with no skin (0.0-0.1% on every garment-only picture, 18-67% on
    the model photos) and no legs (knees and ankles 0.0-0.26 sure); a model in opaque tights with
    the face out of frame has no skin showing but her knees and ankles at 0.6-0.99."""
    from .. import wardrobe_tagger as wt
    from .geometry import L_ANK, L_KNEE, R_ANK, R_KNEE
    rgb = np.array(img)
    pose = wt.find_person(rgb)
    if wt.skin_share(rgb, alpha) > wt.SKIN_LIMIT:
        return True, pose
    legs = pose is not None and max(pose.lm[L_KNEE, 2], pose.lm[R_KNEE, 2]) > 0.8 and max(pose.lm[L_ANK, 2], pose.lm[R_ANK, 2]) > 0.8
    return (True, pose) if legs else (False, None)


def process(data: bytes, quality: str = "fast", worn_ok: bool = True) -> dict:
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception:
        raise MeasureError("bad_image", "That file isn't a photo we can read. Use a JPEG or PNG.")
    img = img.convert("RGB")
    if max(img.size) > MAX_SIDE:
        img.thumbnail((MAX_SIDE, MAX_SIDE))
    alpha = cutout_alpha(img, quality)
    worn, kind, filled = False, None, None
    from flask import current_app, has_app_context
    if worn_ok and (not has_app_context() or current_app.config.get("GARMENT_FROM_MODEL", True)):
        worn, pose = _worn(img, alpha)
    if worn:
        got = _engine_garment(img)
        if isinstance(got, tuple):
            out, kind = got
            img, alpha, filled = out.convert("RGB"), np.array(out.getchannel("A")), "engine"
        elif got is None:
            alpha, kind = _rough_garment(np.array(img), alpha, pose)
            filled = "rough"
        if (alpha > 127).sum() < 0.01 * alpha.size:
            raise MeasureError("no_garment", "We couldn't find the garment in that picture. Try a picture of the garment by itself.")
    mask = alpha > 127
    mask = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)).astype(bool)
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    if n > 1:
        mask = labels == 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    a = anchors(mask)
    x, y, w, h = a["box"]
    rgba = np.dstack([np.array(img), np.where(mask, alpha, 0).astype(np.uint8)])[y: y + h, x: x + w]
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, format="PNG", optimize=True)
    a["box"] = [0, 0, w, h]
    out = {"image": "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode(), "anchors": a}
    if worn:
        # kind: what the AI picture should be told; filled: who took the model out (engine | rough)
        out.update(worn=True, kind=kind, filled=filled)
    return out
