"""Synthetic bodies with exactly known measurements, for testing the measurement maths.

Each body is drawn as front and side silhouettes (elliptical cross-sections) with pose
landmarks, in the capture pose (arms 22–30° away from the body). Noise can be added to the
landmarks, the silhouette edges and the typed height, to imitate a real detector and user.

What this can and can't prove: it checks scaling, level finding, the ellipse maths and
robustness to noise. It can't check how close real torsos are to ellipses, or MediaPipe's
own error on real photos. That needs people measured with a tape.
"""

from __future__ import annotations

from dataclasses import dataclass
from math import radians, tan

import cv2
import numpy as np

from .geometry import CAL, Pose, ellipse_perimeter

W_IMG, H_IMG = 900, 1400


@dataclass
class Body:
    height: float
    shoulder: float
    chest_w: float
    chest_d: float
    waist_w: float
    waist_d: float
    hip_w: float
    hip_d: float
    arm_angle: float

    @property
    def truth(self) -> dict[str, float]:
        H = self.height
        return {
            "chest": ellipse_perimeter(self.chest_w, self.chest_d) * CAL["chest"],
            "waist": ellipse_perimeter(self.waist_w, self.waist_d) * CAL["waist"],
            "hip": ellipse_perimeter(self.hip_w, self.hip_d) * CAL["hip"],
            "shoulder": self.shoulder,
            "sleeve": (0.186 + 0.146) * H,
            "torso": (0.47 - 0.18) * H,
            "inseam": (0.955 - 0.53) * H,
            "outseam": (1.0 - 0.38) * H,
            # neck at its narrowest in the measured band (55%..15% from shoulder line 0.18 to mouth 0.10): f = 0.136
            "neck": ellipse_perimeter(2 * _interp(0.136, [(0.130, 6.0), (0.165, 6.5)]),
                                      2 * _interp(0.136, [(0.130, 5.5), (0.17, 6.5)])) * CAL["neck"],
            # thigh at 8% from the crotch (0.53) to the knee (0.72): f = 0.5452
            "thigh": ellipse_perimeter(2 * _interp(0.5452, [(0.53, self.hip_w / 4 - 0.6), (0.72, 5.5)]),
                                       2 * _interp(0.5452, [(0.53, self.hip_d / 2 * 0.95), (0.72, 6.0)])),
        }


def random_body(rng: np.random.Generator) -> Body:
    """Random adult with realistic proportions: waist narrower than chest and hips."""
    height = rng.uniform(148, 192)
    k = height / 170
    shoulder = rng.uniform(35, 44) * k
    chest_w = rng.uniform(0.78, 0.95) * shoulder
    hip_w = rng.uniform(0.85, 1.08) * shoulder
    waist_w = min(chest_w, hip_w) - rng.uniform(2.5, 8) * k
    chest_d = rng.uniform(0.65, 0.85) * chest_w
    hip_d = rng.uniform(0.68, 0.85) * hip_w
    waist_d = min(chest_d, hip_d) * rng.uniform(0.85, 1.0)
    return Body(height=height, shoulder=shoulder, chest_w=chest_w, chest_d=chest_d, waist_w=waist_w,
                waist_d=waist_d, hip_w=hip_w, hip_d=hip_d, arm_angle=rng.uniform(22, 30))


def _interp(y, pts):
    ys, vs = zip(*pts)
    return float(np.interp(y, ys, vs))


def render(b: Body, rng: np.random.Generator, noise: bool = True):
    """Returns front_mask, front_pose, side_mask, side_pose, typed_height."""
    h_px = rng.uniform(1050, 1300)
    s = h_px / b.height  # px per cm
    top = rng.uniform(40, H_IMG - h_px - 30)
    H = h_px

    def Y(f):  # fraction of height → pixel row
        return top + f * H

    cx = W_IMG / 2 + rng.uniform(-40, 40)
    sh_half = b.shoulder / 1.1 / 2 * s   # landmark spacing = shoulder / 1.1 (see geometry)
    torso_half = [
        (0.130, 6.0 * s), (0.165, 6.5 * s), (0.19, b.shoulder / 2 * 1.12 * s), (0.235, b.chest_w / 2 * 0.97 * s),
        (0.27, b.chest_w / 2 * s), (0.38, b.waist_w / 2 * s), (0.50, b.hip_w / 2 * s), (0.53, b.hip_w / 2 * 0.97 * s),
    ]
    side_half = [
        (0.130, 5.5 * s), (0.17, 6.5 * s), (0.22, b.chest_d / 2 * 0.9 * s), (0.27, b.chest_d / 2 * s),
        (0.38, b.waist_d / 2 * s), (0.50, b.hip_d / 2 * s), (0.53, b.hip_d / 2 * 0.95 * s),
        (0.72, 6.0 * s), (0.955, 4.0 * s), (1.0, 4.0 * s),
    ]

    front = np.zeros((H_IMG, W_IMG), np.uint8)
    side = np.zeros((H_IMG, W_IMG), np.uint8)
    yy = np.arange(H_IMG)
    # head
    cv2.ellipse(front, (int(cx), int(Y(0.065))), (int(7.5 * s), int(0.067 * H)), 0, 0, 360, 1, -1)
    cv2.ellipse(side, (int(cx), int(Y(0.065))), (int(9.5 * s), int(0.067 * H)), 0, 0, 360, 1, -1)
    for y in yy:
        f = (y - top) / H
        if 0.13 <= f <= 0.53:
            hw = _interp(f, torso_half)
            front[y, int(cx - hw): int(cx + hw) + 1] = 1
        if 0.53 < f <= 1.0:
            thigh = b.hip_w / 4 * s
            hw = _interp(f, [(0.53, thigh - 0.6 * s), (0.72, 5.5 * s), (0.955, 3.5 * s), (1.0, 3.5 * s)])
            for leg in (-1, 1):
                c = cx + leg * thigh
                front[y, int(c - hw): int(c + hw) + 1] = 1
        if 0.13 <= f <= 1.0:
            hd = _interp(f, side_half)
            fwd = 12 * s if f > 0.97 else 0
            side[y, int(cx - hd): int(cx + hd + fwd) + 1] = 1

    # arms (front: angled away; side: hanging inside the torso depth)
    up, fore = 0.186 * H, 0.146 * H
    ang = radians(b.arm_angle)
    lm_f = np.zeros((33, 3))
    lm_s = np.zeros((33, 3))
    for side_sign, (i_sh, i_el, i_wr) in ((-1, (12, 14, 16)), (1, (11, 13, 15))):
        shx, shy = cx + side_sign * sh_half, Y(0.18)
        elx, ely = shx + side_sign * up * np.sin(ang), shy + up * np.cos(ang)
        wrx, wry = elx + side_sign * fore * np.sin(ang), ely + fore * np.cos(ang)
        cv2.line(front, (int(shx), int(shy)), (int(elx), int(ely)), 1, int(8.5 * s))
        cv2.line(front, (int(elx), int(ely)), (int(wrx), int(wry)), 1, int(6.5 * s))
        lm_f[i_sh], lm_f[i_el], lm_f[i_wr] = (shx, shy, .99), (elx, ely, .99), (wrx, wry, .99)
        lm_s[i_sh], lm_s[i_el], lm_s[i_wr] = (cx + side_sign * 1.0 * s, shy, .99), (cx, ely, .9), (cx + 2 * s, wry, .9)
    cv2.line(side, (int(cx), int(Y(0.18))), (int(cx), int(Y(0.18) + up + fore)), 1, int(7 * s))

    for i, (sx, f) in {23: (1, 0.47), 24: (-1, 0.47), 25: (1, 0.72), 26: (-1, 0.72), 27: (1, 0.955), 28: (-1, 0.955)}.items():
        lm_f[i] = (cx + sx * b.hip_w / 4 * s, Y(f), .99)
        lm_s[i] = (cx + sx * 0.5 * s, Y(f), .99)
    for i, (sx, f) in {29: (1, 0.993), 30: (-1, 0.993), 31: (1, 0.996), 32: (-1, 0.996)}.items():
        lm_f[i] = (cx + sx * b.hip_w / 4 * s, Y(f), .99)        # heels and toes
        lm_s[i] = (cx + (12 * s if i >= 31 else 0), Y(f), .99)
    lm_f[9], lm_f[10] = (cx - 2.5 * s, Y(0.10), .99), (cx + 2.5 * s, Y(0.10), .99)   # mouth corners
    lm_s[9], lm_s[10] = (cx + 8 * s, Y(0.10), .99), (cx + 8 * s, Y(0.10), .99)
    lm_f[0] = (cx, Y(0.07), .99)
    lm_s[0] = (cx + 8 * s, Y(0.07), .99)

    typed = b.height
    if noise:
        sigma = 0.004 * H  # landmark jitter ≈ 0.4% of body height (≈ 5 px)
        lm_f[:, :2] += rng.normal(0, sigma, (33, 2))
        lm_s[:, :2] += rng.normal(0, sigma, (33, 2))
        front, side = _edge_noise(front, rng), _edge_noise(side, rng)
        typed = round(b.height + rng.normal(0, 0.7))  # people type whole centimetres
    return front.astype(bool), Pose(lm_f), side.astype(bool), Pose(lm_s), typed


def _edge_noise(mask: np.ndarray, rng) -> np.ndarray:
    k = int(rng.integers(0, 3))
    if k:
        kernel = np.ones((2 * k + 1, 2 * k + 1), np.uint8)
        mask = cv2.dilate(mask, kernel) if rng.random() < 0.5 else cv2.erode(mask, kernel)
    blurred = cv2.GaussianBlur(mask.astype(np.float32), (5, 5), 1.2)
    return (blurred + rng.normal(0, 0.08, mask.shape) > 0.5).astype(np.uint8)
