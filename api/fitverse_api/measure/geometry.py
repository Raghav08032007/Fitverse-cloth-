"""Body measurements from a front and a side body mask plus pose landmarks.

Pure geometry: no model calls, so it can be tested on synthetic bodies with known answers.

How it works
1. Scale: the person's height in pixels (top of head to soles, from the mask) against the
   height they typed gives centimetres per pixel.
2. Levels: shoulder and hip landmarks fix the torso. The chest, waist and hip lines are
   searched inside fixed bands of that torso (widest chest, narrowest waist, widest hip).
3. Widths come from the front mask and depths from the side mask, at the same relative
   height. A missing side photo falls back to typical depth-to-width ratios.
4. Circumference: the cross-section is treated as an ellipse with half-width a and
   half-depth b, using Ramanujan's perimeter formula (more accurate than 2π√((a²+b²)/2)).
5. Lengths (sleeve, torso, inseam, outseam) come from landmark distances.
CAL holds per-measurement calibration factors: 1.0 until fitted on tape-measured people.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from math import hypot, pi, sqrt

import numpy as np

# MediaPipe Pose landmark indices
NOSE, L_SH, R_SH, L_EL, R_EL, L_WR, R_WR = 0, 11, 12, 13, 14, 15, 16
L_HIP, R_HIP, L_KNEE, R_KNEE, L_ANK, R_ANK = 23, 24, 25, 26, 27, 28
MOUTH_L, MOUTH_R = 9, 10

# Chest, waist, hip and neck: real torsos are squarer than an ellipse, so an ellipse through the
# front width and side depth reads short. Factors fitted on 100 realistic 3D bodies (Anny) and
# checked on 100 others (eval_scan360.py): error 4–6.5 cm → 1.4–1.9 cm. Lengths stay 1.0 until
# fitted on tape-measured people.
CAL = {"shoulder": 1.0, "chest": 1.081, "waist": 1.067, "hip": 1.046, "neck": 1.028, "sleeve": 1.0,
       "torso": 1.0, "inseam": 1.0, "outseam": 1.0}

# Depth / width ratios used only when no side photo is given (adult averages).
FALLBACK_DEPTH = {"chest": 0.74, "waist": 0.72, "hip": 0.80}

# Search bands as fractions of the shoulder→hip-joint distance (0 = shoulders, 1 = hips).
# The chest band starts below the armpit so the arms and deltoids never count as chest.
BANDS = {"chest": (0.25, 0.45), "waist": (0.50, 0.90), "hip": (0.85, 1.30)}


class MeasureError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


@dataclass
class Pose:
    """Landmarks in pixel coordinates: array (33, 3) of x, y, visibility."""
    lm: np.ndarray

    def p(self, i: int) -> tuple[float, float]:
        return float(self.lm[i, 0]), float(self.lm[i, 1])

    def mid(self, i: int, j: int) -> tuple[float, float]:
        (x1, y1), (x2, y2) = self.p(i), self.p(j)
        return (x1 + x2) / 2, (y1 + y2) / 2

    def vis(self, *idx: int) -> float:
        return float(min(self.lm[i, 2] for i in idx))


@dataclass
class Result:
    values: dict[str, float]
    confidence: dict[str, str]
    notes: list[str] = field(default_factory=list)


def ellipse_perimeter(width: float, depth: float) -> float:
    a, b = width / 2, depth / 2
    return pi * (3 * (a + b) - sqrt((3 * a + b) * (a + 3 * b)))


def extent(mask: np.ndarray) -> tuple[int, int]:
    rows = np.flatnonzero(mask.any(axis=1))
    if rows.size == 0:
        raise MeasureError("no_person", "We couldn't find a person in the photo.")
    return int(rows[0]), int(rows[-1])


L_HEEL, R_HEEL, L_TOE, R_TOE = 29, 30, 31, 32


def body_extent(mask: np.ndarray, pose: "Pose") -> tuple[int, int]:
    """Top of the head and the soles, in rows, using the body's own landmarks.

    The plain mask extent breaks when the outline bleeds into the floor, a shadow or furniture
    touching the photo edge. Here the head top is searched only in the columns above the face,
    and the soles come from the heel/toe landmarks (plus a thin sole), falling back to the mask
    under the ankles. Raises not_full_body if the head or feet are cut off by the frame."""
    h, w = mask.shape
    span = max(20.0, abs(pose.p(11)[0] - pose.p(12)[0]))
    nx = pose.p(0)[0]
    c0, c1 = int(max(0, nx - 0.55 * span)), int(min(w, nx + 0.55 * span))
    head_rows = np.flatnonzero(mask[:, c0:c1].any(axis=1))
    sh_y = min(pose.p(11)[1], pose.p(12)[1])
    head_rows = head_rows[head_rows < sh_y]
    if head_rows.size == 0:
        raise MeasureError("no_person", "We couldn't find a person in the photo.")
    top = int(head_rows[0])
    feet = [pose.p(i)[1] for i in (L_HEEL, R_HEEL, L_TOE, R_TOE) if pose.lm.shape[0] > i and pose.lm[i, 2] > 0.3]
    if feet:
        lowest = max(feet)
        bottom = int(round(lowest + 0.006 * (lowest - top)))
        cut = lowest >= h - 2
    else:
        if pose.vis(L_ANK, R_ANK) < 0.4:
            raise MeasureError("not_full_body", "We couldn't see your feet. Step back so your whole body, head to feet, is in the photo.")
        ax = sorted([pose.p(L_ANK)[0], pose.p(R_ANK)[0]])
        a0, a1 = int(max(0, ax[0] - 0.3 * span)), int(min(w, ax[1] + 0.3 * span))
        rows = np.flatnonzero(mask[:, a0:a1].any(axis=1))
        bottom = int(rows[-1]) if rows.size else int(max(pose.p(L_ANK)[1], pose.p(R_ANK)[1]))
        cut = bottom >= h - 2
    if top <= 1:
        raise MeasureError("not_full_body", "The top of your head is cut off. Step back or tilt the phone down a little.")
    if cut:
        raise MeasureError("not_full_body", "Your feet are cut off. Step back or tilt the phone up a little.")
    return top, bottom


def run_at(mask: np.ndarray, y: int, cx: float) -> tuple[int, int] | None:
    """The continuous run of body pixels on row y that contains column cx."""
    h, w = mask.shape
    if not 0 <= y < h:
        return None
    row = mask[y]
    x = int(round(cx))
    if not 0 <= x < w:
        return None
    if not row[x]:
        # tolerate a centre a few pixels off the body (thin gaps, noisy edges)
        near = np.flatnonzero(row[max(0, x - 6): x + 7])
        if near.size == 0:
            return None
        x = max(0, x - 6) + int(near[np.argmin(np.abs(near - 6))])
    left = x
    while left > 0 and row[left - 1]:
        left -= 1
    right = x
    while right < w - 1 and row[right + 1]:
        right += 1
    return left, right


def arm_x(pose: "Pose", y: float, chain: tuple[int, int, int]) -> float | None:
    """x of an arm's centre line at row y (shoulder→elbow→wrist), or None if not at that row."""
    pts = [pose.p(i) for i in chain]
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        lo, hi = sorted((y1, y2))
        if lo <= y <= hi and hi > lo:
            return x1 + (y - y1) / (y2 - y1) * (x2 - x1)
    return None


def _band_widths(mask, y0, y1, cx_at, limit, pose: "Pose | None" = None, arm_half: float = 0.0):
    """Torso width per row, as (y, width, clipped).

    If the run of body pixels reaches an arm's centre line, that arm touches the body on this
    row. The run is then cut at the arm's inner edge (centre line minus half an arm's width)
    and flagged as clipped, so measuring still works when arms rest against the sides."""
    out = []
    for y in range(int(y0), int(y1) + 1):
        cx = cx_at(y)
        r = run_at(mask, y, cx)
        if r is None:
            continue
        left, right = r
        clipped = False
        if pose is not None:
            for chain in ((L_SH, L_EL, L_WR), (R_SH, R_EL, R_WR)):
                ax = arm_x(pose, y, chain)
                if ax is None or not left <= ax <= right:
                    continue
                clipped = True
                if ax < cx:
                    left = max(left, int(ax + arm_half))
                else:
                    right = min(right, int(ax - arm_half))
        width = right - left + 1
        if 0 < width <= limit:
            out.append((y, width, clipped))
    return out


def measure(front_mask: np.ndarray, front_pose: Pose, height_cm: float,
            side_mask: np.ndarray | None = None, side_pose: Pose | None = None) -> Result:
    notes: list[str] = []
    conf: dict[str, str] = {}

    if front_pose.vis(L_SH, R_SH, L_HIP, R_HIP) < 0.5:
        raise MeasureError("body_hidden", "We couldn't see your shoulders and hips clearly. Stand facing the camera in fitted clothes.")
    top, bottom = body_extent(front_mask, front_pose)
    h_px = bottom - top + 1
    s = height_cm / h_px  # cm per pixel

    sh_l, sh_r = front_pose.p(L_SH), front_pose.p(R_SH)
    sh_mid, hip_mid = front_pose.mid(L_SH, R_SH), front_pose.mid(L_HIP, R_HIP)
    torso_px = hip_mid[1] - sh_mid[1]
    if torso_px <= 0.1 * h_px:
        raise MeasureError("bad_pose", "Please stand upright, facing the camera.")
    sh_px = hypot(sh_l[0] - sh_r[0], sh_l[1] - sh_r[1])

    # Centre line from shoulder mid to hip mid, extended below the hips.
    def cx_at(y: float) -> float:
        t = (y - sh_mid[1]) / torso_px
        return sh_mid[0] + t * (hip_mid[0] - sh_mid[0])

    def band(name):
        f0, f1 = BANDS[name]
        return sh_mid[1] + f0 * torso_px, sh_mid[1] + f1 * torso_px

    # Upper limits relative to the shoulder-joint span. Real adults: chest ≤ ~1.05×, hips ≤ ~1.2×;
    # wider rows are coat flare, a hand on the hip, or arms, so they are ignored.
    limits = {"chest": 1.4 * sh_px, "waist": 1.4 * sh_px, "hip": 1.5 * sh_px}
    arm_half = 0.024 * h_px  # half an arm's width ≈ 2.4% of body height
    widths, levels, arms_close = {}, {}, set()
    for name, pick in (("chest", "max"), ("waist", "min"), ("hip", "max")):
        rows = _band_widths(front_mask, *band(name), cx_at, limits[name], front_pose, arm_half)
        clean = [r for r in rows if not r[2]]
        if len(clean) >= 3:
            rows = clean
        elif len(rows) >= 3:
            arms_close.add(name)  # measured between the arms: less certain
        else:
            raise MeasureError("arms_touching", "Keep your arms slightly away from your body so we can see your waist and hips.")
        ws = np.array([w for _, w, _ in rows], dtype=float)
        # Smooth across rows so one noisy row can't decide the answer.
        k = max(1, len(ws) // 12)
        # Pad with edge values: zero padding would fake a narrow row at each end.
        smooth = np.convolve(np.pad(ws, (k // 2, k - 1 - k // 2), mode="edge"), np.ones(k) / k, mode="valid") if k > 1 else ws
        i = int(np.argmax(smooth) if pick == "max" else np.argmin(smooth))
        widths[name] = float(smooth[i]) * s
        levels[name] = rows[i][0]

    # Depths from the side photo at the same relative height.
    depths = {}
    side_depth_at = None
    if side_mask is not None and side_pose is not None:
        s_top, s_bottom = body_extent(side_mask, side_pose)
        s_h = s_bottom - s_top + 1
        s_scale = height_cm / s_h
        side_sh = side_pose.mid(L_SH, R_SH)
        side_hip = side_pose.mid(L_HIP, R_HIP)
        front_side_ratio = abs(side_pose.p(L_SH)[0] - side_pose.p(R_SH)[0]) / max(sh_px, 1)
        if front_side_ratio > 0.55:
            raise MeasureError("side_not_side", "The second photo should be from the side. Turn 90° and try again.")

        def side_cx(y: float) -> float:
            span = side_hip[1] - side_sh[1] or 1
            t = (y - side_sh[1]) / span
            return side_sh[0] + t * (side_hip[0] - side_sh[0])

        def side_depth_at(rel: float, window_frac: float = 0.012) -> float | None:
            """Depth (cm) of the side silhouette at a relative height (0 = head top, 1 = soles)."""
            y = s_top + rel * s_h
            win = max(2, int(window_frac * s_h))
            rr = _band_widths(side_mask, y - win, y + win, side_cx, 0.5 * s_h)
            return float(np.median([w for _, w, _ in rr])) * s_scale if rr else None

        for name in ("chest", "waist", "hip"):
            rel = (levels[name] - top) / h_px
            y = s_top + rel * s_h
            window = max(2, int(0.02 * s_h))
            rows = _band_widths(side_mask, y - window, y + window, side_cx, 0.5 * s_h)
            if not rows:
                depths[name] = widths[name] * FALLBACK_DEPTH[name]
                conf[name] = "low"
                continue
            vals = sorted(w for _, w, _ in rows)
            depths[name] = float(np.median(vals)) * s_scale
            conf[name] = "good"
    else:
        notes.append("No side photo: depths were estimated, so circumferences are less certain.")
        for name in ("chest", "waist", "hip"):
            depths[name] = widths[name] * FALLBACK_DEPTH[name]
            conf[name] = "low"

    if arms_close:
        notes.append("Your arms were close to your body, so " + ", ".join(sorted(arms_close))
                     + " were measured between them. Check these, or scan again with arms a little away.")
        for name in arms_close:
            conf[name] = "low"

    values = {}
    for name in ("chest", "waist", "hip"):
        values[name] = ellipse_perimeter(widths[name], depths[name]) * CAL[name]

    values["shoulder"] = sh_px * s * 1.1 * CAL["shoulder"]
    conf["shoulder"] = "good"

    def arm(sh, el, wr):
        if front_pose.vis(sh, el, wr) < 0.5:
            return None
        (a, b), (c, d), (e, f) = front_pose.p(sh), front_pose.p(el), front_pose.p(wr)
        return hypot(c - a, d - b) + hypot(e - c, f - d)

    arms = [v for v in (arm(L_SH, L_EL, L_WR), arm(R_SH, R_EL, R_WR)) if v]
    if arms:
        values["sleeve"] = float(np.mean(arms)) * s * CAL["sleeve"]
        conf["sleeve"] = "good" if len(arms) == 2 else "low"

    values["torso"] = torso_px * s * CAL["torso"]
    conf["torso"] = "good"

    # Crotch: walk down the centre line from the hips until the legs separate.
    crotch = None
    for y in range(int(hip_mid[1]), bottom):
        x = int(round(cx_at(y)))
        if 0 <= x < front_mask.shape[1] and not front_mask[y, x]:
            crotch = y
            break
    ankle_y = front_pose.mid(L_ANK, R_ANK)[1]
    if crotch is not None and crotch < ankle_y:
        values["inseam"] = (ankle_y - crotch) * s * CAL["inseam"]
        conf["inseam"] = "good"
    else:
        notes.append("We couldn't see the gap between your legs; inseam was skipped.")
    values["outseam"] = (bottom - levels["waist"]) * s * CAL["outseam"]
    conf["outseam"] = "good"

    # Neck: the narrowest row between the chin and the shoulder line (where a tape goes round).
    if front_pose.vis(MOUTH_L, MOUTH_R) > 0.4:
        mouth = front_pose.mid(MOUTH_L, MOUTH_R)
        gap = sh_mid[1] - mouth[1]
        best = None
        for y in range(int(sh_mid[1] - 0.55 * gap), int(sh_mid[1] - 0.15 * gap) + 1):
            rr = run_at(front_mask, y, mouth[0])
            if rr is not None and (rr[1] - rr[0]) < 0.7 * sh_px and (best is None or rr[1] - rr[0] < best[1]):
                best = (y, rr[1] - rr[0])
        if best is not None:
            neck_y = best[0]
            nw = (best[1] + 1) * s
            nd = side_depth_at((neck_y - top) / h_px) if side_depth_at else None
            values["neck"] = ellipse_perimeter(nw, nd if nd else nw * 0.95) * CAL.get("neck", 1.0)
            conf["neck"] = "good" if nd else "low"

    # Thigh: just below the crotch (8% of the way to the knee), one leg.
    if crotch is not None and front_pose.vis(L_HIP, L_KNEE) > 0.4:
        knee_y = front_pose.p(L_KNEE)[1]
        thigh_y = int(crotch + 0.08 * (knee_y - crotch))
        r = run_at(front_mask, thigh_y, front_pose.p(L_HIP)[0])
        if r is not None and (r[1] - r[0]) < 0.9 * sh_px:
            tw = (r[1] - r[0] + 1) * s
            td = side_depth_at((thigh_y - top) / h_px, 0.006) if side_depth_at else None
            values["thigh"] = ellipse_perimeter(tw, td if td else tw * 1.0) * CAL.get("thigh", 1.0)
            conf["thigh"] = "good" if td else "low"

    return Result({k: round(v, 1) for k, v in values.items()}, conf, notes)


def combine(results: list[Result], spread_limit: float = 2.5) -> Result:
    """Median of several captures of the same person. A measurement whose captures disagree by
    more than spread_limit cm (circumferences; half that for lengths) is flagged 'low'."""
    if len(results) == 1:
        return results[0]
    keys = set().union(*(r.values for r in results))
    values, conf, notes = {}, {}, []
    for k in keys:
        vs = [r.values[k] for r in results if k in r.values]
        values[k] = round(float(np.median(vs)), 1)
        spread = max(vs) - min(vs) if len(vs) > 1 else 0.0
        limit = spread_limit if k in ("chest", "waist", "hip", "neck", "thigh") else spread_limit / 2
        lows = [r.confidence.get(k) == "low" for r in results if k in r.values]
        conf[k] = "low" if (spread > limit or sum(lows) * 2 > len(lows)) else "good"
    for r in results:
        for n in r.notes:
            if n not in notes:
                notes.append(n)
    shaky = sorted(k for k, c in conf.items() if c == "low" and all(r.confidence.get(k) != "low" for r in results))
    if shaky:
        notes.append(f"Your {', '.join(shaky)} changed between photos, so check them.")
    return Result(values, conf, notes)
