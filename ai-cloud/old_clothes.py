"""Old clothes away: clears the shopper's own clothes where they peek out around the new garment in
the Live Trial Room, and fills those spots in with LaMa (big-lama, Apache-2.0, github.com/advimman/lama;
TorchScript export from github.com/enesmsahin/simple-lama-inpainting, Apache-2.0).

Input: the shopper's photo, the new garment's shape as the Live view drew it (white = cloth), and the
garment's category. Output: an RGBA patch the size of the photo: colour = the filled-in picture,
alpha = where to lay it over the photo. Everything stays in memory.

Which clothes are "old" (FASHN labels from the SCHP parser):
  - a top: the old top and scarf, and a dress only above the new top's hem (below it, a dress reads
    as a skirt, which is better than bare legs made up by the fill);
  - a dress or a long top: top, dress, scarf and skirt. Trousers always stay: under a kurta they
    belong there, and below a dress the fill can't make up legs.
"""

from __future__ import annotations

import cv2
import numpy as np

# FASHN label ids (fashn_human_parser.LABELS_TO_IDS)
FACE, HAIR, TOP, DRESS, SKIRT, PANTS, SCARF, HANDS = 1, 2, 3, 4, 5, 6, 10, 13
SIDE = 512


def _disk(r: int) -> np.ndarray:
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


LEGS = ((23, 25, 27), (24, 26, 28))  # MediaPipe pose: hip, knee, ankle


def leg_mask(shape, pts: np.ndarray, torso_len: float) -> np.ndarray:
    """Each seen leg as a tube hip → knee → ankle (bool)."""
    h, w = shape
    m = np.zeros((h, w), np.uint8)
    radius = (0.13 * torso_len, 0.09 * torso_len, 0.07 * torso_len)
    for chain in LEGS:
        for j in range(2):
            a, b = chain[j], chain[j + 1]
            if pts[a, 2] < 0.3 or pts[b, 2] < 0.3:
                break
            A, B = pts[a, :2], pts[b, :2]
            r = int(round((radius[j] + radius[j + 1]) / 2))
            cv2.line(m, (int(A[0]), int(A[1])), (int(B[0]), int(B[1])), 1, thickness=max(2, 2 * r))
            cv2.circle(m, (int(B[0]), int(B[1])), int(radius[j + 1]), 1, -1)
    return m > 0


def erase_mask(seg: np.ndarray, keep: np.ndarray, category: str, pts: np.ndarray | None = None) -> np.ndarray:
    """Where the old clothes show: uint8 0/255, the size of the photo.

    The erase reaches r px under the new cloth's edge, so no fringe of the old colour is left
    between the two, and r px past the old clothes' own edge (the parser's edge is a little in).
    Under a dress or kurta the legs below its hem are never cleared, whatever the parser calls them:
    it read a man's dark trousers under a long coat as the coat, and his legs vanished."""
    h, w = seg.shape
    r = max(3, round(0.006 * max(h, w)))
    k = keep > 127
    if category == "dresses":
        old = np.isin(seg, [TOP, DRESS, SCARF, SKIRT])
    else:
        old = np.isin(seg, [TOP, SCARF])
        rows = np.nonzero(k.any(1))[0]
        if rows.size:
            dress = seg == DRESS
            dress[rows.max() + r:] = False
            old |= dress
    m = cv2.dilate(old.astype(np.uint8), _disk(r)) > 0
    m &= ~(cv2.erode(k.astype(np.uint8), _disk(r)) > 0)
    m &= ~np.isin(seg, [FACE, HAIR])
    if category == "dresses" and pts is not None:
        rows = np.nonzero(k.any(1))[0]
        sh, hp = (pts[11, :2] + pts[12, :2]) / 2, (pts[23, :2] + pts[24, :2]) / 2
        tl = float(np.hypot(*(hp - sh)))
        if rows.size and tl > 0:
            legs = leg_mask(m.shape, pts, tl)
            legs[: rows.max()] = False
            m &= ~legs
    m = m.astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    small = max(12, int(0.0002 * h * w))
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] < small:
            m[lab == i] = 0
    return m * 255


def _square(mask: np.ndarray):
    ys, xs = np.nonzero(mask)
    h, w = mask.shape
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    pad = int(0.12 * max(y1 - y0, x1 - x0)) + 16
    s = min(max(h, w), max(y1 - y0, x1 - x0) + 2 * pad)
    cy, cx = (y0 + y1) // 2, (x0 + x1) // 2
    y0 = int(np.clip(cy - s // 2, 0, max(0, h - s))); x0 = int(np.clip(cx - s // 2, 0, max(0, w - s)))
    return y0, min(h, y0 + s), x0, min(w, x0 + s)


def inpaint(model, rgb: np.ndarray, hole: np.ndarray, device: str = "cuda") -> np.ndarray:
    """LaMa on a square crop around the hole (resized to 512), pasted back: RGB uint8."""
    import torch

    y0, y1, x0, x1 = _square(hole)
    crop, cm = rgb[y0:y1, x0:x1], hole[y0:y1, x0:x1]
    ch, cw = crop.shape[:2]
    a = cv2.resize(crop, (SIDE, SIDE), interpolation=cv2.INTER_AREA if max(ch, cw) > SIDE else cv2.INTER_CUBIC)
    b = (cv2.resize(cm, (SIDE, SIDE), interpolation=cv2.INTER_NEAREST) > 0).astype(np.float32)
    b = cv2.dilate(b, _disk(2))
    with torch.inference_mode():
        x = torch.from_numpy(a).permute(2, 0, 1)[None].float().div(255).to(device)
        k = torch.from_numpy(b)[None, None].to(device)
        y = model(x, k)[0].permute(1, 2, 0).clamp(0, 1).mul(255).byte().cpu().numpy()
    out = rgb.copy()
    out[y0:y1, x0:x1] = cv2.resize(y, (cw, ch), interpolation=cv2.INTER_CUBIC)
    return out


ARMS = ((11, 13, 15), (12, 14, 16))  # MediaPipe pose: shoulder, elbow, wrist
ARM_SKIN = 12  # FASHN "arms" (ATR's left/right arm: bare skin, hands included)


def _skin_colour(rgb: np.ndarray, seg: np.ndarray, m: np.ndarray, keep: np.ndarray):
    """The shopper's own skin colour (median), from bare arms and hands, else the face."""
    free = (m == 0) & (keep <= 127)
    for label in (ARM_SKIN, FACE):
        px = rgb[(seg == label) & free]
        if len(px) >= 150:
            return np.median(px, axis=0).astype(np.float32)
    return None


def _tubes(pts: np.ndarray, torso_len: float):
    """Tapered tubes (joint A, joint B, radius at A, radius at B) for the neck and each seen arm."""
    out = []
    if min(pts[9, 2], pts[10, 2], pts[11, 2], pts[12, 2]) >= 0.3:
        mouth = (pts[9, :2] + pts[10, :2]) / 2
        sh = (pts[11, :2] + pts[12, :2]) / 2
        out.append((mouth + 0.25 * (sh - mouth), sh, 0.12 * torso_len, 0.13 * torso_len))
    radius = (0.105 * torso_len, 0.082 * torso_len, 0.062 * torso_len)
    for chain in ARMS:
        if pts[chain[0], 2] < 0.3 or pts[chain[1], 2] < 0.2:
            continue
        joints = [chain[0], chain[1]] + ([chain[2]] if pts[chain[2], 2] >= 0.2 else [])
        for j in range(len(joints) - 1):
            out.append((pts[joints[j], :2], pts[joints[j + 1], :2], radius[j], radius[j + 1]))
    return out


def arm_field(shape, pts: np.ndarray, torso_len: float):
    """Neck and arms as tapered tubes: (inside 0..1, across 0..1 from the axis to the side)."""
    h, w = shape
    inside = np.zeros((h, w), np.float32)
    across = np.ones((h, w), np.float32)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    for A, B, rA, rB in _tubes(pts, torso_len):
        d = B - A
        L2 = float(d @ d) or 1.0
        t = np.clip(((xx - A[0]) * d[0] + (yy - A[1]) * d[1]) / L2, 0, 1)
        px, py = A[0] + t * d[0], A[1] + t * d[1]
        dist = np.hypot(xx - px, yy - py)
        r = rA + (rB - rA) * t
        q = dist / r
        soft = np.clip((1.0 - q) * r / 1.5 + 0.5, 0, 1)  # ~1.5 px soft edge
        better = soft > inside
        inside = np.where(better, soft, inside)
        across = np.where(better, np.clip(q, 0, 1), across)
    return inside, across


def paint_arms(out: np.ndarray, rgb: np.ndarray, seg: np.ndarray, m: np.ndarray, keep: np.ndarray, pts: np.ndarray | None):
    """Where an old sleeve or collar covered an arm or the neck, the cleared spot gets skin back: the shopper's skin
    colour, rounded across (darker toward the sides), with the photo's light and shade at that
    spot. Only inside the cleared area and inside the person (never over the background)."""
    if pts is None:
        return out, 0.0
    h, w = m.shape
    sh = (pts[11, :2] + pts[12, :2]) / 2
    hp = (pts[23, :2] + pts[24, :2]) / 2
    torso_len = float(np.hypot(*(hp - sh)))
    if torso_len < 0.05 * max(h, w):
        return out, 0.0
    skin = _skin_colour(rgb, seg, m, keep)
    if skin is None:
        return out, 0.0
    # work only on the box around the cleared area (the whole photo took ~1 s)
    ys, xs = np.nonzero(m)
    pad = int(0.1 * torso_len) + 4
    y0, y1 = max(0, ys.min() - pad), min(h, ys.max() + pad + 1)
    x0, x1 = max(0, xs.min() - pad), min(w, xs.max() + pad + 1)
    shifted = pts.copy()
    shifted[:, 0] -= x0; shifted[:, 1] -= y0
    inside, across = arm_field((y1 - y0, x1 - x0), shifted, torso_len)
    person = cv2.erode((seg[y0:y1, x0:x1] != 0).astype(np.uint8), _disk(1)).astype(np.float32)
    a = inside * (m[y0:y1, x0:x1] > 0) * person
    if a.max() == 0:
        return out, 0.0
    # the light falling on the old sleeve (blurred: its folds and print must not show)
    lum = cv2.cvtColor(rgb[y0:y1, x0:x1], cv2.COLOR_RGB2GRAY).astype(np.float32)
    zone = a > 0.5
    ref = np.median(lum[zone]) if zone.any() else 128.0
    light = cv2.GaussianBlur(lum, (0, 0), max(2.0, 0.05 * torso_len)) / max(ref, 1.0)
    light = np.clip(light, 0.7, 1.2) ** 0.6
    round_ = 1.0 - 0.32 * across ** 2
    arm = skin[None, None, :] * (round_ * light)[..., None]
    rng = np.random.default_rng(7)
    arm += rng.normal(0, 1.6, arm.shape).astype(np.float32)  # a little grain, like the photo's own
    arm = np.clip(arm, 0, 255)
    res = out.copy()
    box = res[y0:y1, x0:x1].astype(np.float32)
    res[y0:y1, x0:x1] = (box * (1 - a[..., None]) + arm * a[..., None]).astype(np.uint8)
    return res, float((a > 0.5).sum() / (h * w))


def clean(model, parser, rgb: np.ndarray, keep: np.ndarray, category: str, device: str = "cuda", pts: np.ndarray | None = None):
    """-> (RGBA patch uint8 or None if nothing of the old clothes shows, share cleared, share given arms).
    pts: pose landmarks in pixels (x, y, visibility), 33 rows, or None."""
    h, w = rgb.shape[:2]
    k = min(1.0, 768 / max(h, w))  # the parser works at 512 anyway; label map scaled back up
    small = cv2.resize(rgb, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA) if k < 1 else rgb
    seg = cv2.resize(parser.predict(small), (w, h), interpolation=cv2.INTER_NEAREST) if k < 1 else parser.predict(rgb)
    m = erase_mask(seg, keep, category, pts)
    share = float((m > 0).mean())
    if share == 0:
        return None, 0.0, 0.0
    # The fill sees neither the old clothes under the new garment nor the new garment itself
    # (both are holes to it), so it builds the spots from what's around: wall, skin, trousers.
    r = max(3, round(0.006 * max(h, w)))
    hole = m | ((cv2.erode((keep > 127).astype(np.uint8), _disk(r)) > 0).astype(np.uint8) * 255)
    filled = inpaint(model, rgb, hole, device)
    filled, arms = paint_arms(filled, rgb, seg, m, keep, pts)
    soft = cv2.GaussianBlur(m.astype(np.float32), (0, 0), max(1.0, r / 3))
    alpha = np.clip(soft * 1.3, 0, 255).astype(np.uint8)
    filled[alpha == 0] = 0  # nothing to lay there: blank compresses (a 1.8 MB patch became a fraction)
    return np.dstack([filled, alpha]), share, arms
