"""Phase 5 · Accessory Try-On: an accessory photo → cut-out parts with anchor points.

* Cut-out: IS-Net (DIS, Apache-2.0, via rembg), which keeps thin chains and earring hooks
  (u2net fills in a necklace's middle) at ~1.6 GB of RAM (BiRefNet-lite needed ~11.6 GB).
* Type: FashionCLIP zero-shot (MIT), from phrases for each accessory, including Indian jewellery
  (jhumka, mangalsutra, kada, nath, maang tikka).
* Parts: an earring pair is split into the left and right earring; a jewellery set into its
  necklace and its earrings (connected pieces of the cut-out, by size and position).
* Anchors, as fractions of each part's own image:
    glasses   lens centres (left/right) → placed on the eye centres; symmetry tells an
              angled product photo from a front view
    earring   hook (top) → hangs from the earlobe; swings from there
    necklace  the two chain ends (top left/right) → the sides of the neck; lowest point
    pendant   hook (top); no chain in the photo, so the browser draws one
    watch     dial centre and dial width; the strap runs top to bottom
    ring / bangle / nose pin / maang tikka: centre (tikka: hook at the top)
The photo stays in memory; nothing is stored.
"""

from __future__ import annotations

import base64
import io

import cv2
import numpy as np
from PIL import Image

from .measure.geometry import MeasureError

KINDS: dict[str, tuple[str, list[str]]] = {
    "glasses": ("Glasses", ["sunglasses", "eyeglasses", "spectacles frame"]),
    "earrings": ("Earrings", ["pair of earrings", "jhumka earrings", "stud earrings", "hoop earrings", "drop earrings"]),
    "necklace": ("Necklace", ["necklace", "chain necklace", "beaded necklace", "mangalsutra"]),
    "pendant": ("Pendant", ["pendant", "locket pendant", "pendant charm without chain"]),
    "set": ("Jewellery set", ["jewellery set with necklace and earrings", "bridal jewellery set"]),
    "watch": ("Watch", ["wrist watch", "analog watch", "smart watch"]),
    "ring": ("Ring", ["finger ring", "diamond ring", "gold ring", "engagement ring"]),
    "bangle": ("Bangles", ["bangles", "set of bangles", "bracelet", "chain bracelet for the wrist", "kada", "cuff bracelet"]),
    "nosepin": ("Nose pin", ["tiny nose stud for a nose piercing", "nose ring nath"]),
    "tikka": ("Maang tikka", ["maang tikka worn on the forehead hair parting"]),
}
# where each part goes on the body
PLACE = {"glasses": "eyes", "earring": "ears", "necklace": "neck", "pendant": "neck", "watch": "wrist",
         "ring": "finger", "bangle": "wrist", "nosepin": "nose", "tikka": "forehead"}
MAX_SIDE = 1024


def classify(img: Image.Image) -> tuple[str, float, list[dict]]:
    from . import wardrobe_tagger as wt
    with wt._lock:
        emb = wt.image_embedding(img)
        p = wt._classify(emb, {k: v[1] for k, v in KINDS.items()})
    kind = max(p, key=p.get)
    top = sorted(p.items(), key=lambda kv: -kv[1])[:3]
    return kind, p[kind], [{"kind": k, "label": KINDS[k][0], "p": round(v, 3)} for k, v in top]


def _png(rgba: np.ndarray) -> str:
    buf = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(buf, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def _components(mask: np.ndarray, min_frac: float = 0.03) -> list[dict]:
    """Connected pieces bigger than min_frac of the largest, after joining near-touching bits
    (a chain's links, a jhumka's bells) so one piece of jewellery stays one piece."""
    k = max(3, int(0.012 * max(mask.shape)))
    joined = cv2.dilate(mask.astype(np.uint8), np.ones((k, k), np.uint8))
    n, labels, stats, cents = cv2.connectedComponentsWithStats(joined, connectivity=8)
    if n <= 1:
        return []
    biggest = stats[1:, cv2.CC_STAT_AREA].max()
    out = []
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < min_frac * biggest:
            continue
        x, y, w, h = stats[i, :4]
        out.append({"mask": (labels == i) & mask, "box": (int(x), int(y), int(w), int(h)),
                    "area": int(stats[i, cv2.CC_STAT_AREA]), "cx": float(cents[i][0]), "cy": float(cents[i][1])})
    return sorted(out, key=lambda c: -c["area"])


def _crop(rgb: np.ndarray, alpha: np.ndarray, m: np.ndarray, pad: int = 4) -> tuple[np.ndarray, tuple[int, int, int, int]]:
    ys, xs = np.nonzero(m)
    y0, y1 = max(0, ys.min() - pad), min(m.shape[0], ys.max() + pad + 1)
    x0, x1 = max(0, xs.min() - pad), min(m.shape[1], xs.max() + pad + 1)
    a = np.where(m, alpha, 0).astype(np.uint8)
    return np.dstack([rgb, a])[y0:y1, x0:x1], (int(x0), int(y0), int(x1 - x0), int(y1 - y0))


def _hook(m: np.ndarray) -> tuple[float, float]:
    """Top-most point of a piece (centre of its first rows), as fractions of its box."""
    ys, xs = np.nonzero(m)
    h, w = m.shape
    top = ys.min()
    band = xs[ys <= top + max(2, int(0.03 * h))]
    return float(np.median(band)) / w, float(top) / h


def _lenses(m: np.ndarray):
    """The two lenses: the two biggest solid blobs once thin frame lines and temple arms are
    opened away. Returns [(x0, x1, cx, cy, area), ...] left to right, or None."""
    h, w = m.shape
    k = max(5, int(0.07 * w)) | 1
    opened = cv2.morphologyEx(m.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    n, labels, stats, cents = cv2.connectedComponentsWithStats(opened, connectivity=8)
    if n < 3:
        return None
    order = 1 + np.argsort(-stats[1:, cv2.CC_STAT_AREA])
    a, b = order[0], order[1]
    if stats[b, cv2.CC_STAT_AREA] < 0.15 * stats[a, cv2.CC_STAT_AREA]:
        return None
    out = []
    for i in (a, b):
        x, y, bw, bh, area = stats[i]
        out.append((int(x), int(x + bw), float(cents[i][0]), float(cents[i][1]), int(area)))
    return sorted(out, key=lambda t: t[2])


def straighten_glasses(rgba: np.ndarray) -> np.ndarray:
    """An angled product photo shows the near lens wider than the far one. Stretch each side
    sideways so both lenses are equally wide: close to a front view, which is how glasses sit
    on a face seen from the front."""
    m = rgba[..., 3] > 127
    L = _lenses(m)
    if not L:
        return rgba
    (l0, l1, *_), (r0, r1, *_) = L
    wl, wr = max(1, l1 - l0), max(1, r1 - r0)
    if min(wl, wr) / max(wl, wr) > 0.85 or l1 > r0:
        return rgba
    target = max(wl, wr)
    h, w = m.shape
    sl, sr = target / wl, target / wr
    # source x → destination x, piecewise linear: outer part and lens scale together per side
    src = np.array([0, l0, l1, r0, r1, w], float)
    dst = np.array([0, l0 * sl, l0 * sl + wl * sl, 0, 0, 0], float)
    dst[3] = dst[2] + (r0 - l1)
    dst[4] = dst[3] + wr * sr
    dst[5] = dst[4] + (w - r1) * sr
    W = int(round(dst[5]))
    xs = np.interp(np.arange(W), dst, src).astype(np.float32)
    mapx = np.tile(xs, (h, 1))
    mapy = np.tile(np.arange(h, dtype=np.float32)[:, None], (1, W))
    return cv2.remap(rgba, mapx, mapy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)


def _glasses(m: np.ndarray) -> dict:
    h, w = m.shape
    L = _lenses(m)
    if L:
        (l0, l1, lcx, lcy, la), (r0, r1, rcx, rcy, ra) = L
        sym = min(l1 - l0, r1 - r0) / max(1, max(l1 - l0, r1 - r0))
        return {"lensL": [round(lcx / w, 4), round(lcy / h, 4)], "lensR": [round(rcx / w, 4), round(rcy / h, 4)],
                "bridgeX": round((l1 + r0) / 2 / w, 4), "symmetry": round(float(sym), 3)}
    # Lenses not separable (a wrap-around frame, or an angled photo where the far lens hides
    # behind the near one): split at the middle; an angled photo shows up as lopsided halves.
    ys, xs = np.nonzero(m)
    cy = float((ys.min() + ys.max()) / 2) / h
    left, right = m[:, : w // 2].sum(), m[:, w // 2:].sum()
    sym = float(min(left, right) / max(1, max(left, right)))
    return {"lensL": [0.27, round(cy, 4)], "lensR": [0.73, round(cy, 4)], "bridgeX": 0.5, "symmetry": round(sym, 3)}


def _watch(m: np.ndarray) -> dict:
    h, w = m.shape
    widths = m.sum(1).astype(float)
    k = max(3, h // 25)
    sm = np.convolve(widths, np.ones(k) / k, mode="same")
    core = slice(int(0.2 * h), int(0.8 * h))
    y = int(np.argmax(sm[core])) + int(0.2 * h)
    return {"dial": [0.5, round(y / h, 4)], "dialW": round(float(sm[y]) / w, 4)}


def _necklace(m: np.ndarray) -> dict:
    h, w = m.shape
    ys, xs = np.nonzero(m)
    top_band = ys <= ys.min() + max(3, int(0.15 * h))
    tx, ty = xs[top_band], ys[top_band]
    # the two ends of the chain: the outermost points of its top band (a clasp at the top centre
    # is not an end; the chain leaves the photo's top at its left and right extremes)
    def end(pick):
        i = pick(tx)
        sel = tx == i
        return [round(float(i) / w, 4), round(float(ty[sel].min()) / h, 4)]
    end_l, end_r = end(np.min), end(np.max)
    # chain present if the top band spans much of the width
    spread = (tx.max() - tx.min()) / w if tx.size else 0
    return {"endL": end_l, "endR": end_r, "bottom": [round(float(np.median(xs[ys >= ys.max() - 3])) / w, 4), 1.0],
            "hasChain": bool(spread > 0.45)}


def _part(role: str, rgb, alpha, m) -> dict:
    rgba, box = _crop(rgb, alpha, m)
    if role == "glasses":
        rgba = straighten_glasses(rgba)
    pm = rgba[..., 3] > 127
    anchors: dict = {"aspect": round(pm.shape[0] / max(1, pm.shape[1]), 4)}
    if role == "glasses":
        anchors |= _glasses(pm)
    elif role in ("earring", "pendant", "tikka"):
        hx, hy = _hook(pm)
        anchors |= {"hook": [round(hx, 4), round(hy, 4)]}
    elif role == "necklace":
        anchors |= _necklace(pm)
    elif role == "watch":
        anchors |= _watch(pm)
    else:
        anchors |= {"centre": [0.5, 0.5]}
    return {"role": role, "place": PLACE[role], "image": _png(rgba), "anchors": anchors, "box": list(box)}


def parts_for(kind: str, rgb: np.ndarray, alpha: np.ndarray) -> list[dict]:
    mask = alpha > 127
    comps = _components(mask)
    if not comps:
        raise MeasureError("no_accessory", "We couldn't find the accessory in that photo. Use a product photo on a plain background.")
    if kind == "glasses":
        return [_part("glasses", rgb, alpha, mask)]
    if kind == "watch":
        # an upright watch has its strap top to bottom; turn a sideways photo upright
        x, y, w, h = comps[0]["box"]
        m0 = comps[0]["mask"]
        if w > 1.3 * h:
            rgb, alpha, m0 = np.rot90(rgb), np.rot90(alpha), np.rot90(m0)
        return [_part("watch", np.ascontiguousarray(rgb), np.ascontiguousarray(alpha), m0)]
    if kind in ("ring", "bangle", "nosepin", "tikka", "pendant", "necklace"):
        role = {"ring": "ring", "bangle": "bangle", "nosepin": "nosepin", "tikka": "tikka", "pendant": "pendant", "necklace": "necklace"}[kind]
        return [_part(role, rgb, alpha, comps[0]["mask"])]
    if kind == "earrings":
        # a pair: the two biggest similar pieces; one alone is worn on both ears (mirrored)
        pair = [c for c in comps[:2] if c["area"] > 0.4 * comps[0]["area"]]
        pair.sort(key=lambda c: c["cx"])
        return [_part("earring", rgb, alpha, c["mask"]) | {"side": side}
                for c, side in zip(pair, ("left", "right") if len(pair) == 2 else ("both",))]
    if kind == "set":
        out = [_part("necklace", rgb, alpha, comps[0]["mask"])]
        small = [c for c in comps[1:] if c["area"] < 0.6 * comps[0]["area"]]
        # earrings: the two most alike small pieces (similar size)
        best = None
        for i in range(len(small)):
            for j in range(i + 1, len(small)):
                a, b = small[i]["area"], small[j]["area"]
                r = min(a, b) / max(a, b)
                if r > 0.5 and (best is None or r > best[0]):
                    best = (r, small[i], small[j])
        if best:
            pair = sorted(best[1:], key=lambda c: c["cx"])
            out += [_part("earring", rgb, alpha, c["mask"]) | {"side": s} for c, s in zip(pair, ("left", "right"))]
        return out
    raise MeasureError("bad_kind", "Unknown accessory type.")


def add_missed_pieces(rgb: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """IS-Net keeps the main object and can drop small separate pieces (the earrings beside a
    set's necklace). Product photos have a plain background, so pixels that differ from the
    border colour find those pieces; any sizeable one the cut-out missed is added back.
    Skipped when the border isn't plain."""
    h, w = alpha.shape
    border = np.concatenate([rgb[:4].reshape(-1, 3), rgb[-4:].reshape(-1, 3), rgb[:, :4].reshape(-1, 3), rgb[:, -4:].reshape(-1, 3)]).astype(float)
    if border.std(0).max() > 14:
        return alpha
    bg = np.median(border, 0)
    diff = np.sqrt(((rgb.astype(float) - bg) ** 2).sum(2))
    fg = cv2.morphologyEx((diff > 28).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    have = cv2.dilate((alpha > 127).astype(np.uint8), np.ones((9, 9), np.uint8))
    n, labels, stats, _ = cv2.connectedComponentsWithStats(fg, connectivity=8)
    out = alpha.copy()
    for i in range(1, n):
        area = stats[i, cv2.CC_STAT_AREA]
        if area < 0.002 * h * w:
            continue
        piece = labels == i
        if (have[piece] > 0).mean() > 0.3:
            continue  # already part of the cut-out
        out[piece] = 255
    return out


def process(data: bytes, kind: str | None = None) -> dict:
    from .measure.garment import cutout_alpha
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception:
        raise MeasureError("bad_image", "That file isn't a photo we can read. Use a JPEG or PNG.")
    img = img.convert("RGB")
    if max(img.size) > MAX_SIDE:
        img.thumbnail((MAX_SIDE, MAX_SIDE))
    guessed, conf, alts = classify(img)
    kind = kind if kind in KINDS else guessed
    alpha = cutout_alpha(img, "fine")
    rgb = np.asarray(img)
    alpha = add_missed_pieces(rgb, alpha)
    parts = parts_for(kind, rgb, alpha)
    notes = []
    if kind == "glasses" and parts[0]["anchors"].get("symmetry", 1) < 0.8:
        notes.append("This looks like an angled photo of the glasses. A straight front view fits your face best.")
    return {"kind": kind, "label": KINDS[kind][0], "confidence": round(conf if kind == guessed else 1.0, 3),
            "alternatives": alts, "parts": parts, "notes": notes}
