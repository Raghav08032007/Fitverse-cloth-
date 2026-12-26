"""Garment from a model photo: stores mostly show clothes on a model, and a plain cut-out of that
picture is the whole person, face and all. This keeps only the garment and fills in the spots the
model's hair, hands or arms covered, with LaMa (Apache-2.0, see old_clothes.py).

Input: the store picture (RGB). Output: an RGBA picture the size of the input (alpha = garment),
and what it is ("top" or "dress"), or None when no garment of either kind is in view.

Which labels are the garment (FASHN labels from the SCHP parser):
  - a top: top (shirts, tees, jackets, kurtis above the knee read as top);
  - a dress: dress, plus a skirt, top and scarf that touch it (a saree reads as some mix of these).
Trousers, belts, bags and jewellery are never part of it.
"""

from __future__ import annotations

import cv2
import numpy as np
import old_clothes

FACE, HAIR, TOP, DRESS, SKIRT, PANTS, BELT, BAG, HAT, SCARF, GLASSES, ARMS, HANDS, LEGS, FEET, TORSO, JEWELRY = range(1, 18)
COVER = (HAIR, ARMS, HANDS, JEWELRY, BAG, SCARF, BELT)  # what may lie in front of the garment


def garment_mask(seg: np.ndarray) -> tuple[np.ndarray | None, str]:
    top, dress = seg == TOP, (seg == DRESS) | (seg == SKIRT)
    if dress.sum() > top.sum():
        kind, m = "dress", dress | top | (seg == SCARF)
    else:
        kind, m = "top", top
    if m.sum() < 0.01 * seg.size:
        return None, ""
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
    big = stats[1:, cv2.CC_STAT_AREA].max()
    # the main piece, and pieces of it split off by an arm or hair (a tenth of it or more)
    main = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    near = cv2.dilate((lab == main).astype(np.uint8), old_clothes._disk(max(4, int(0.03 * max(seg.shape))))).astype(bool)
    keep = [i for i in range(1, n) if i == main or (stats[i, cv2.CC_STAT_AREA] >= 0.1 * big and near[lab == i].any())]
    return np.isin(lab, keep), kind


def _boxed(m: np.ndarray, front: np.ndarray, d: int, axis: int) -> np.ndarray:
    """Runs of hair/hands/arms (nothing else) with garment at both ends, at most d long."""
    n = m.shape[axis]
    idx = np.broadcast_to(np.arange(n).reshape((1, n) if axis == 1 else (n, 1)), m.shape)
    stop = ~front  # anything that ends a run: garment, skin, background...
    last = np.maximum.accumulate(np.where(stop, idx, -1), axis=axis)
    nxt = np.flip(np.minimum.accumulate(np.flip(np.where(stop, idx, n), axis), axis=axis), axis)
    ok_l = np.take_along_axis(m, np.clip(last, 0, n - 1), axis=axis) & (last >= 0)
    ok_r = np.take_along_axis(m, np.clip(nxt, 0, n - 1), axis=axis) & (nxt < n)
    return front & ok_l & ok_r & (nxt - last - 1 <= d)


def _holes(m: np.ndarray) -> np.ndarray:
    """Gaps the garment closes all the way round (not touching the picture's edge)."""
    n, lab, stats, _ = cv2.connectedComponentsWithStats((~m).astype(np.uint8), connectivity=4)
    h, w = m.shape
    inner = [i for i in range(1, n) if stats[i, 0] > 0 and stats[i, 1] > 0
             and stats[i, 0] + stats[i, 2] < w and stats[i, 1] + stats[i, 3] < h]
    return np.isin(lab, inner)


def covered(seg: np.ndarray, m: np.ndarray) -> np.ndarray:
    """Hair, hands and arms lying in front of the garment: a run of them along a row or column with
    garment at both ends and nothing else between (at most a quarter of the garment's size), or
    holes the garment closes round. An arm hanging beside the body, or hair above a strapless
    neckline, meets skin or background on one side, so it stays as it is."""
    ys, xs = np.nonzero(m)
    d = max(8, int(0.25 * max(np.ptp(xs), np.ptp(ys))))
    front = np.isin(seg, COVER)
    holes = _holes(m)
    return _boxed(m, front, d, 1) | _boxed(m, front, d, 0) | holes


def extract(model, parser, rgb: np.ndarray, device: str = "cuda"):
    """-> (RGBA uint8 HxWx4 | None, kind, covered share of the garment)."""
    h, w = rgb.shape[:2]
    k = min(1.0, 768 / max(h, w))
    small = cv2.resize(rgb, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA) if k < 1 else rgb
    seg = parser.predict(small)
    if k < 1:
        seg = cv2.resize(seg.astype(np.uint8), (w, h), interpolation=cv2.INTER_NEAREST)
    m, kind = garment_mask(seg)
    if m is None:
        return None, "", 0.0
    hole = covered(seg, m)
    out = rgb
    if hole.any():
        # the parser's edge sits a pixel or two inside the cloth: let the fill reach past the hand's edge
        r = max(2, round(0.004 * max(h, w)))
        grow = cv2.dilate(hole.astype(np.uint8), old_clothes._disk(r)).astype(bool) & (m | hole)
        # LaMa copies from round the hole: blank the rest of the person near the garment too, so
        # the fill is made from cloth (and background), not from the hand that was there
        near = cv2.dilate((m | grow).astype(np.uint8), old_clothes._disk(6 * r)).astype(bool)
        out = old_clothes.inpaint(model, rgb, grow | (near & (seg > 0) & ~m), device)
        hole = grow
    alpha = (m | hole).astype(np.uint8) * 255
    alpha = cv2.morphologyEx(alpha, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    alpha = cv2.GaussianBlur(alpha, (3, 3), 0)
    rgba = np.dstack([out, alpha])
    rgba[alpha == 0, :3] = 0
    return rgba, kind, float(hole.sum() / max(1, (m | hole).sum()))
