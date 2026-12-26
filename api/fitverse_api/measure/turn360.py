"""360° Body Scan maths: tape measurements from the person's outline seen from many angles.

A tape measure around the chest follows the *convex outline* of that cross-section (it bridges
any hollows). Cauchy's formula says the perimeter of a convex shape equals π × its mean width
over all viewing directions. The camera sees the outline width at each angle as the person turns,
so averaging those widths over the turn gives the tape length directly, with no guess about the
body's depth or shape (the 2-photo scan has to assume an ellipse).

The width seen from angle θ equals the width from θ + 180°, so angles are folded onto [0°, 180°).
Widths are fitted with a short Fourier series in 2θ (least squares, robust to uneven spacing and
angle noise); its constant term is the mean width.

Only numpy here, so the evaluation can run it inside the Anny environment too.
"""

from __future__ import annotations

import numpy as np


def coverage_gap(angles: np.ndarray) -> float:
    """Largest gap (degrees) between viewing angles once folded onto [0°, 180°)."""
    th = np.sort(np.mod(np.degrees(np.asarray(angles, float)), 180.0))
    if th.size == 0:
        return 180.0
    gaps = np.diff(np.concatenate([th, [th[0] + 180.0]]))
    return float(gaps.max())


def mean_width(angles: np.ndarray, widths: np.ndarray) -> float:
    """Mean outline width over all directions."""
    th = np.asarray(angles, float)
    w = np.asarray(widths, float)
    ok = np.isfinite(w) & (w > 0)
    th, w = th[ok], w[ok]
    if w.size == 0:
        return float("nan")
    if w.size >= 7:
        # w(θ) ≈ c0 + c1·cos2θ + s1·sin2θ + c2·cos4θ + s2·sin4θ ; mean over θ is c0
        X = np.stack([np.ones_like(th), np.cos(2 * th), np.sin(2 * th), np.cos(4 * th), np.sin(4 * th)], axis=1)
        coef, *_ = np.linalg.lstsq(X, w, rcond=None)
        # One wrong width (a hand, a bag) shouldn't pull the fit: refit without big residuals.
        res = w - X @ coef
        keep = np.abs(res) < 3 * max(1e-6, np.median(np.abs(res)) * 1.4826) + 1e-9
        if keep.sum() >= 7 and keep.sum() < w.size:
            coef, *_ = np.linalg.lstsq(X[keep], w[keep], rcond=None)
        return float(coef[0])
    if w.size >= 3:
        # w² of an ellipse is A + B·cos2θ + C·sin2θ; fit, then average w over θ numerically
        X = np.stack([np.ones_like(th), np.cos(2 * th), np.sin(2 * th)], axis=1)
        coef, *_ = np.linalg.lstsq(X, w ** 2, rcond=None)
        grid = np.linspace(0, np.pi, 180, endpoint=False)
        w2 = coef[0] + coef[1] * np.cos(2 * grid) + coef[2] * np.sin(2 * grid)
        return float(np.mean(np.sqrt(np.clip(w2, 1e-9, None))))
    return float(np.mean(w))


def tape_length(angles: np.ndarray, widths: np.ndarray) -> float:
    """Circumference a tape would read, from outline widths seen at the given angles (radians)."""
    return float(np.pi * mean_width(angles, widths))
