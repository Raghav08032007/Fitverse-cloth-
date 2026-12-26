"""360° Body Scan: measurements from a slow turn in front of the camera.

The phone keeps 8–16 frames as the person turns (arms out to the sides, at shoulder height,
so they stay above the chest), each with the turn angle the browser estimated. Per frame:
  - head top and soles (body_extent) give cm per pixel for that frame, so stepping closer or
    further during the turn doesn't matter;
  - the outline width is read at every level from the neck to below the hips, as a fraction of
    the shoulder→hip span (heights don't change as the person turns).
Per level, the widths over the turn give the tape length (turn360.tape_length). Then chest is
the fullest level in the chest band, waist the narrowest in the waist band, hip the fullest in
the hip band, neck the narrowest under the chin, as with a tape.

Lengths (shoulder, sleeve, torso, inseam, outseam, thigh) come from the frames closest to
front-on and side-on, through the 2-photo measurement.
"""

from __future__ import annotations

import numpy as np

from . import geometry
from .geometry import (BANDS, L_HIP, L_SH, MOUTH_L, MOUTH_R, R_HIP, R_SH, MeasureError, Pose, Result,
                       _band_widths, body_extent)
from .turn360 import coverage_gap, tape_length

LEVELS = {name: np.round(np.arange(lo, hi + 1e-9, 0.025), 3) for name, (lo, hi) in BANDS.items()}
NECK_LEVELS = np.round(np.arange(-0.45, -0.119, 0.025), 3)
MIN_FRAMES = 6
MAX_GAP = 50.0  # degrees (folded onto 180°): bigger gaps mean part of the turn was missed


def _frame_widths(mask: np.ndarray, pose: Pose, height_cm: float) -> dict[float, float] | None:
    """Outline width (cm) at each level for one frame, or None if the frame isn't usable."""
    if pose.vis(L_SH, R_SH, L_HIP, R_HIP) < 0.3:
        return None
    try:
        top, bottom = body_extent(mask, pose)
    except MeasureError:
        return None
    s = height_cm / (bottom - top + 1)
    sh = pose.mid(L_SH, R_SH)
    hp = pose.mid(L_HIP, R_HIP)
    torso = hp[1] - sh[1]
    if torso <= 0.1 * (bottom - top):
        return None

    def cx_at(y: float) -> float:
        t = (y - sh[1]) / torso
        return sh[0] + t * (hp[0] - sh[0])

    out: dict[float, float] = {}
    limit = 0.5 * (bottom - top)  # wider than half the body height is not a torso
    for t in [*NECK_LEVELS, *(t for ls in LEVELS.values() for t in ls)]:
        y = sh[1] + t * torso
        win = max(1, int(0.006 * (bottom - top)))
        if t < 0:  # neck: centre on the face, no arm clipping
            cx = pose.mid(MOUTH_L, MOUTH_R)[0] if pose.vis(MOUTH_L, MOUTH_R) > 0.3 else sh[0]
            rows = _band_widths(mask, y - win, y + win, lambda _y: cx, 0.35 * torso * 2)
        else:
            rows = _band_widths(mask, y - win, y + win, cx_at, limit, pose, 0.024 * (bottom - top))
        if rows:
            out[float(t)] = float(np.median([w for _, w, _ in rows])) * s
    return out


def measure_turn(frames: list[tuple[np.ndarray, Pose]], yaws_deg: list[float], height_cm: float) -> Result:
    if len(frames) != len(yaws_deg):
        raise MeasureError("bad_input", "Each frame needs its turn angle.")
    per = []
    for (mask, pose), yaw in zip(frames, yaws_deg):
        w = _frame_widths(mask, pose, height_cm)
        if w:
            per.append((np.radians(yaw), w))
    if len(per) < MIN_FRAMES:
        raise MeasureError("turn_incomplete", "We didn't get enough clear views of you turning. Stand back so your whole body "
                                              "is in view, and turn slowly all the way round.")
    gap = coverage_gap(np.array([a for a, _ in per]))
    notes: list[str] = []
    if gap > MAX_GAP:
        raise MeasureError("turn_incomplete", "Part of the turn was missed. Turn slowly, a full circle, and keep your arms out.")

    def tape_at(t: float) -> float | None:
        pts = [(a, w[t]) for a, w in per if t in w]
        if len(pts) < MIN_FRAMES or coverage_gap(np.array([a for a, _ in pts])) > MAX_GAP:
            return None
        return tape_length(np.array([a for a, _ in pts]), np.array([w for _, w in pts]))

    values: dict[str, float] = {}
    conf: dict[str, str] = {}
    for name, pick in (("chest", max), ("waist", min), ("hip", max)):
        tapes = [(t, tape_at(float(t))) for t in LEVELS[name]]
        tapes = [(t, v) for t, v in tapes if v is not None]
        if len(tapes) < 3:
            continue
        ys = np.array([v for _, v in tapes])
        # light smoothing across levels, padded with edge values
        smooth = np.convolve(np.pad(ys, (1, 1), mode="edge"), np.ones(3) / 3, mode="valid")
        values[name] = float(pick(smooth))
        conf[name] = "good"
    necks = [v for v in (tape_at(float(t)) for t in NECK_LEVELS) if v is not None]
    if len(necks) >= 2:
        values["neck"] = float(min(necks))
        conf["neck"] = "good"
    if not values:
        raise MeasureError("turn_incomplete", "We couldn't measure your body from the turn. Keep your arms out to the sides, "
                                              "at shoulder height, and turn slowly.")
    return Result({k: round(v, 1) for k, v in values.items()}, conf, notes)


def lengths_from_turn(frames: list[tuple[np.ndarray, Pose]], yaws_deg: list[float], height_cm: float) -> Result:
    """Shoulder, sleeve, torso, inseam, outseam and thigh from the frames nearest front and side."""
    y = np.array(yaws_deg, float)
    fi = int(np.argmin(np.abs(((y + 180) % 360) - 180)))                 # nearest 0°
    si = int(np.argmin(np.abs(np.abs(((y + 180) % 360) - 180) - 90)))    # nearest ±90°
    fmask, fpose = frames[fi]
    smask, spose = frames[si]
    try:
        return geometry.measure(fmask, fpose, height_cm, smask, spose)
    except MeasureError:
        return geometry.measure(fmask, fpose, height_cm)
