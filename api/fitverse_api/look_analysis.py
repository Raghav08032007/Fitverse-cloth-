"""Phase 6 · Complete Look: skin tone and face shape from one face photo.

Everything runs on the server in memory; the photo is not stored. Only the results (a tone
number, an undertone word, a face shape and a few ratios) are saved, and only if the person
chooses to.

Skin tone (an estimate the person confirms)
  1. MediaPipe Face Landmarker (Apache-2.0) finds the face; the selfie multiclass segmenter
     (Apache-2.0) marks which pixels are face skin, so hair, glasses and beards are left out.
  2. Light colour check from the whites of the eyes. Only a strong warm (bulb) or cool (tube
     light) cast is corrected, along the warm-cool axis of real light sources: eye whites are
     often a little pink or yellow themselves, so small or pink-green differences are ignored.
  3. Skin is sampled on the cheeks and forehead; shine and shadows are dropped; the median
     lightness gives the nearest tone of the Monk Skin Tone scale (Monk, Ellis. "Monk Skin
     Tone Scale", 2019, skintone.google; CC BY 4.0). Photographed skin is darker and redder
     than the scale's swatches, so the lightness bands were fitted on development photos.
     A phone camera evens out brightness, so a single photo gives the tone to about ±1-2
     steps: the app shows its estimate and the person picks the tone that matches.
  Undertone (warm / neutral / cool) is not read from the photo: on the development photos
  the skin's hue did not separate warm from neutral at all. Three quick questions decide it
  instead (see look_style.undertone_from_answers).

Face shape
  The face outline from the landmarks is turned upright and measured at the forehead,
  cheekbones, jaw and chin; the ratios give oval, round, square, heart, oblong or diamond.
  Face shape is a styling convention rather than a measurement with a right answer, so the
  closest shapes are given with the ratios.
"""

from __future__ import annotations

import io
import math
import threading

import cv2
import numpy as np
from PIL import Image, ImageOps

from .measure.geometry import MeasureError

# Monk Skin Tone scale, tones 1 (lightest) to 10 (deepest). CC BY 4.0, Google / Dr. Ellis Monk.
MST = ["#f6ede4", "#f3e7db", "#f7ead0", "#eadaba", "#d7bd96", "#a07e56", "#825c43", "#604134", "#3a312a", "#292420"]
MST_CREDIT = 'Monk Skin Tone Scale by Dr. Ellis Monk and Google, CC BY 4.0 (skintone.google)'

# The sclera in a well-exposed daylight photo: a slightly warm off-white (sRGB).
SCLERA_REF = np.array([222.0, 212.0, 204.0])
WB_DEADBAND = 7.0   # b* units: smaller differences are the eye's own colour, not the light
# Photo lightness (L*, median of lit skin) where each Monk tone starts, fitted on development photos.
TONE_BANDS = [72.0, 68.0, 65.0, 61.0, 56.0, 50.0, 42.0, 32.0, 24.0]

# Face mesh index sets (MediaPipe Face Landmarker, 478 points)
FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
             148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
EYE_R = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7]
EYE_L = [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249]
IRIS_R, IRIS_L = (468, [469, 470, 471, 472]), (473, [474, 475, 476, 477])
# skin patches: right cheek, left cheek, forehead (centre, radius as a share of face width)
PATCHES = [(205, 0.07), (425, 0.07), (151, 0.06)]

_lock = threading.Lock()


# ------------------------------------------------------------------ colour helpers

def _lin(rgb: np.ndarray) -> np.ndarray:
    c = rgb / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def _srgb(lin: np.ndarray) -> np.ndarray:
    lin = np.clip(lin, 0, 1)
    return 255.0 * np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)


def lab(rgb: np.ndarray) -> np.ndarray:
    """sRGB (…,3) floats 0..255 → CIELAB (D65), L 0..100."""
    lin = _lin(np.asarray(rgb, float))
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = lin @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def hex_rgb(h: str) -> np.ndarray:
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)


def rgb_hex(c) -> str:
    c = np.clip(np.round(c), 0, 255).astype(int)
    return "#%02x%02x%02x" % tuple(c)




def tone_of(L: float) -> tuple[int, list[int]]:
    """Monk tone (1..10) from photographed skin lightness, and the tones either side."""
    t = 1 + sum(1 for edge in TONE_BANDS if L < edge)
    return t, [x for x in (t - 1, t, t + 1) if 1 <= x <= 10]


# ------------------------------------------------------------------ models

def _face_model():
    from .measure.height import _get
    return _get()


def _segment(rgb: np.ndarray) -> np.ndarray:
    import mediapipe as mp
    from .wardrobe_tagger import _segmenter
    m = _segmenter().segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    return np.squeeze(m.category_mask.numpy_view()).copy()


def landmarks(rgb: np.ndarray) -> np.ndarray | None:
    """478 face landmarks in pixels (x, y, z·W), or None."""
    mp, model = _face_model()
    res = model.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    if not res.face_landmarks:
        return None
    H, W = rgb.shape[:2]
    return np.array([[p.x * W, p.y * H, p.z * W] for p in res.face_landmarks[0]])


def decode(data: bytes, max_side: int = 1280) -> np.ndarray:
    try:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(data))).convert("RGB")
    except Exception:
        raise MeasureError("bad_image", "We couldn't open that photo. Try a JPG or PNG.")
    img.thumbnail((max_side, max_side))
    return np.asarray(img)


# ------------------------------------------------------------------ white balance

def _poly_mask(shape, pts: np.ndarray) -> np.ndarray:
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(m, [np.round(pts[:, :2]).astype(np.int32)], 1)
    return m.astype(bool)


def sclera_pixels(rgb: np.ndarray, lm: np.ndarray) -> np.ndarray:
    """The whites of both eyes: inside each eye outline, outside the iris, bright and grey."""
    out = []
    for eye, (ic, ring) in ((EYE_R, IRIS_R), (EYE_L, IRIS_L)):
        pts = lm[eye]
        w = np.linalg.norm(lm[eye[0], :2] - lm[eye[8], :2])
        h = np.linalg.norm(lm[eye[4], :2] - lm[eye[12], :2])
        if w < 8 or h / max(w, 1) < 0.16:  # closed or too small
            continue
        inside = _poly_mask(rgb.shape, pts)
        # shrink away from the lids and lashes
        inside = cv2.erode(inside.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=max(1, int(h * 0.12))).astype(bool)
        r = np.mean([np.linalg.norm(lm[k, :2] - lm[ic, :2]) for k in ring]) * 1.25
        yy, xx = np.mgrid[:rgb.shape[0], :rgb.shape[1]]
        iris = (xx - lm[ic, 0]) ** 2 + (yy - lm[ic, 1]) ** 2 < r * r
        px = rgb[inside & ~iris].astype(float)
        if len(px) < 12:
            continue
        mx, mn = px.max(1), px.min(1)
        sat = (mx - mn) / np.maximum(mx, 1)
        bright = mx >= np.percentile(mx, 45)
        keep = px[(sat < np.percentile(sat, 60)) & bright & (mx < 252)]
        if len(keep) >= 6:
            out.append(keep)
    return np.concatenate(out) if out else np.zeros((0, 3))


def _wb_gains(r: float) -> np.ndarray:
    """Warm-cool light change: red up and blue down together (or the reverse)."""
    return np.array([r, 1.0, 1.0 / r])


def white_balance(rgb: np.ndarray, lm: np.ndarray) -> tuple[np.ndarray, dict]:
    """Gains (linear light) that undo a strong warm or cool cast, judged from the eye whites."""
    sc = sclera_pixels(rgb, lm)
    if len(sc) < 12:
        return np.ones(3), {"used": False, "cast": "unknown", "why": "Eyes not open enough to check the light."}
    med_rgb = np.median(sc, 0)
    sc_lab = lab(med_rgb)
    if sc_lab[0] < 30 or abs(sc_lab[1]) > 14:
        # too dark to judge, or reddened eyes: leave the colour as it is
        return np.ones(3), {"used": False, "cast": "unknown", "why": "The whites of your eyes weren't clear enough to check the light."}
    ref_b = float(lab(SCLERA_REF)[2])
    db = float(sc_lab[2]) - ref_b
    if abs(db) < WB_DEADBAND:
        return np.ones(3), {"used": True, "cast": "neutral", "sclera": rgb_hex(med_rgb)}
    lin = _lin(med_rgb)
    lo, hi = 0.6, 1.6
    for _ in range(30):  # find r so the corrected eye white has the reference yellowness
        r = (lo + hi) / 2
        b = float(lab(_srgb(lin * _wb_gains(r)))[2])
        if b > ref_b:
            hi = r
        else:
            lo = r
    g = _wb_gains((lo + hi) / 2)
    return g, {"used": True, "cast": "warm" if db > 0 else "cool", "sclera": rgb_hex(med_rgb), "gain": round((lo + hi) / 2, 3)}


def apply_gains(rgb: np.ndarray, gains: np.ndarray) -> np.ndarray:
    return _srgb(_lin(rgb.astype(float)) * gains)


# ------------------------------------------------------------------ skin tone

def skin_pixels(rgb: np.ndarray, lm: np.ndarray, cat: np.ndarray | None) -> np.ndarray:
    H, W = rgb.shape[:2]
    face_w = np.linalg.norm(lm[454, :2] - lm[234, :2])
    yy, xx = np.mgrid[:H, :W]
    sel = np.zeros((H, W), bool)
    for idx, frac in PATCHES:
        r = face_w * frac
        sel |= (xx - lm[idx, 0]) ** 2 + (yy - lm[idx, 1]) ** 2 < r * r
    if cat is not None:
        if cat.shape != (H, W):
            cat = cv2.resize(cat, (W, H), interpolation=cv2.INTER_NEAREST)
        skin = cat == 3
        if (sel & skin).sum() > 0.4 * sel.sum():
            sel &= skin
    return rgb[sel].astype(float)


def skin_colour(px: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Median skin colour after dropping shine (brightest 12%) and shadow (darkest 30%)."""
    L = lab(px)[:, 0]
    lo, hi = np.percentile(L, 30), np.percentile(L, 88)
    keep = px[(L >= lo) & (L <= hi)]
    if len(keep) < 20:
        keep = px
    rgb = np.median(keep, 0)
    return rgb, lab(rgb)


# ------------------------------------------------------------------ face shape

SHAPES = ["oval", "round", "square", "heart", "oblong", "diamond"]


def face_ratios(lm: np.ndarray) -> dict:
    """Widths of the upright face outline at forehead, cheekbones, jaw and chin, over its length."""
    oval = lm[FACE_OVAL, :2]
    top, chin = lm[10, :2], lm[152, :2]
    axis = chin - top
    length = np.linalg.norm(axis)
    down = axis / length
    across = np.array([-down[1], down[0]])
    rel = oval - top
    t = rel @ down / length          # 0 at the top of the mesh, 1 at the chin
    s = rel @ across

    def width(at: float) -> float:
        # intersect the closed outline with the line t = at
        xs = []
        n = len(oval)
        for i in range(n):
            a, b = i, (i + 1) % n
            if (t[a] - at) * (t[b] - at) <= 0 and t[a] != t[b]:
                k = (at - t[a]) / (t[b] - t[a])
                xs.append(s[a] + k * (s[b] - s[a]))
        return float(max(xs) - min(xs)) if len(xs) >= 2 else 0.0

    cheek = max(width(x) for x in np.linspace(0.38, 0.6, 12))
    return {
        "length": round(length * 1.08 / cheek, 3),   # mesh top sits a little below the hairline
        "forehead": round(width(0.12) / cheek, 3),
        "jaw": round(width(0.8) / cheek, 3),
        "chin": round(width(0.93) / cheek, 3),
    }


def face_shape(r: dict) -> list[tuple[str, float]]:
    """Scores for each shape from the ratios (higher = closer); best first."""
    L, F, J, C = r["length"], r["forehead"], r["jaw"], r["chin"]
    long_ = np.clip((L - 1.38) / 0.12, -1, 1)          # +1 long, -1 short
    wide_jaw = np.clip((J - 0.80) / 0.08, -1, 1)        # +1 jaw as wide as cheeks
    taper = np.clip((F - J - 0.08) / 0.1, -1, 1)         # +1 forehead much wider than jaw (most faces taper a little)
    narrow_top = np.clip((0.86 - F) / 0.06, -1, 1)      # +1 forehead much narrower than cheeks
    pointed = np.clip((0.52 - C) / 0.1, -1, 1)          # +1 pointed chin
    sc = {
        "oval": 1.2 - abs(long_ - 0.2) - 0.6 * abs(wide_jaw + 0.2) - 0.5 * abs(taper - 0.2) - 0.4 * max(narrow_top, 0),
        "round": 1.0 - 1.2 * max(long_ + 0.4, 0) - 0.5 * abs(wide_jaw - 0.2) - 0.6 * max(pointed, 0) - 0.3 * abs(taper),
        "square": 1.0 - 1.0 * max(long_ + 0.1, 0) - 1.0 * max(0.6 - wide_jaw, 0) - 0.4 * max(pointed + 0.2, 0),
        "heart": 1.0 - 1.5 * max(0.8 - taper, 0) - 0.8 * max(0.3 - pointed, 0) - 0.5 * max(narrow_top, 0),
        "oblong": 1.0 - 1.4 * max(0.7 - long_, 0) - 0.4 * max(-wide_jaw - 0.2, 0),
        "diamond": 1.0 - 1.2 * max(0.5 - narrow_top, 0) - 0.6 * max(0.3 - pointed, 0) - 0.4 * max(wide_jaw, 0),
    }
    return sorted(((k, round(float(v), 3)) for k, v in sc.items()), key=lambda kv: -kv[1])


# ------------------------------------------------------------------ main

def analyse_rgb(rgb: np.ndarray) -> dict:
    with _lock:
        lm = landmarks(rgb)
        if lm is None:
            raise MeasureError("no_face", "We couldn't find a face. Face the camera in good light, without sunglasses.")
        cat = _segment(rgb)
    H, W = rgb.shape[:2]
    face_w = np.linalg.norm(lm[454, :2] - lm[234, :2])
    if face_w < 0.12 * min(H, W) and face_w < 120:
        raise MeasureError("face_small", "Come closer: your face should fill about a third of the picture.")
    # head turn (from the nose's position between the face sides) and tilt
    # head turn from the depth of the two face sides (landmark z is in the same units as x)
    yaw = math.degrees(math.atan2(lm[454, 2] - lm[234, 2], lm[454, 0] - lm[234, 0]))

    raw_px = skin_pixels(rgb, lm, cat)
    if len(raw_px) < 50:
        raise MeasureError("no_skin", "We couldn't see enough of your cheeks and forehead. Move hair or hands away from your face.")
    lab_raw = lab(raw_px)
    if float(np.median(np.hypot(lab_raw[:, 1], lab_raw[:, 2]))) < 4:
        raise MeasureError("grey_photo", "This looks like a black-and-white photo. Use a colour photo to read your skin tone.")
    gains, wb = white_balance(rgb, lm)
    px = apply_gains(raw_px, gains)
    rgb_med, lab_med = skin_colour(px)
    tone, near = tone_of(float(lab_med[0]))

    notes = []
    if not wb["used"]:
        notes.append(wb["why"] + " For the most accurate tone, face a window in daylight with your eyes open.")
    elif wb["cast"] != "neutral":
        notes.append(f"Your light is {wb['cast']}; we corrected for it. Daylight from a window gives the best reading.")
    # uneven light: the two cheeks differ a lot
    def cheek_L(idx):
        r = face_w * 0.06
        yy, xx = np.mgrid[:H, :W]
        m = (xx - lm[idx, 0]) ** 2 + (yy - lm[idx, 1]) ** 2 < r * r
        return float(np.median(lab(rgb[m].astype(float))[:, 0])) if m.any() else 0.0
    side = abs(cheek_L(205) - cheek_L(425))
    if side > 14:
        notes.append("One side of your face is in shadow. Face the light for a steadier reading.")
    raw_L = float(lab(np.median(raw_px, 0))[0])
    if raw_L < 22:
        notes.append("The photo is very dark. More light will give a more accurate tone.")
    if abs(yaw) > 18:
        notes.append("Face the camera straight on for the face shape.")

    ratios = face_ratios(lm)
    shapes = face_shape(ratios)
    depth = "light" if tone <= 3 else "medium" if tone <= 6 else "deep"
    return {
        "tone": tone, "toneHex": MST[tone - 1], "nearTones": near, "skinHex": rgb_hex(rgb_med),
        "skinL": round(float(lab_med[0]), 1), "depth": depth,
        "faceShape": shapes[0][0], "shapeScores": shapes[:3], "ratios": ratios,
        # the face outline's box as fractions of the photo (for cropping the selfie in the browser)
        "faceBox": [round(float(lm[FACE_OVAL, 0].min() / W), 4), round(float(lm[FACE_OVAL, 1].min() / H), 4),
                    round(float(np.ptp(lm[FACE_OVAL, 0]) / W), 4), round(float(np.ptp(lm[FACE_OVAL, 1]) / H), 4)],
        "light": wb, "yaw": round(yaw, 1), "notes": notes, "credit": MST_CREDIT,
    }


def analyse(data: bytes) -> dict:
    return analyse_rgb(decode(data))
