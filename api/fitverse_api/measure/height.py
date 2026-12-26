"""Estimate a person's height from one photo, when they don't know or don't type it.

Two body features are nearly the same size in every adult, and both give centimetres per pixel
at the face; the body's height in pixels then gives the height:
  • the iris: about 11.7 mm across (sd ≈ 0.5 mm, ~4%), but only ~6–12 px in a full-body photo;
  • the distance between the pupils: about 6.3 cm (sd ≈ 0.36 cm, ~6%), ~6× more pixels.
Each estimate's uncertainty (population spread + one pixel of landmark error) sets its weight,
and the two are combined by inverse-variance weighting. The head is cropped at full resolution
and enlarged before landmarking. Typical result for a phone photo at 2–3 m: ±5–7% (≈ ±9–12 cm).
That is fine for a first guess; typing the real height is always more accurate.
"""

from __future__ import annotations

import atexit
import threading
from pathlib import Path

import cv2
import numpy as np

from .geometry import MeasureError, Pose, body_extent

MODEL = Path(__file__).resolve().parents[2] / "models" / "face_landmarker.task"
IRIS_MM = 11.7
MIN_IRIS_PX = 7.0
_lock = threading.Lock()
_face = None

# MediaPipe face mesh with iris: 468 left-iris centre, 469–472 edge; 473 right centre, 474–477 edge
LEFT_IRIS = (469, 470, 471, 472)
RIGHT_IRIS = (474, 475, 476, 477)


def _get():
    global _face
    if _face is None:
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision

        if not MODEL.exists():
            raise RuntimeError(f"Face model missing at {MODEL}. See README for the download command.")
        opts = vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(MODEL)),
                                            running_mode=vision.RunningMode.IMAGE, num_faces=1)
        _face = (mp, vision.FaceLandmarker.create_from_options(opts))
        atexit.register(_close_quietly)
    return _face


def _close_quietly():
    # Python stops MediaPipe's worker threads before atexit runs; keep shutdown quiet.
    if _face is not None:
        lm = _face[1]
        try:
            lm.close()
        except Exception:
            pass
        lm.close = lambda: None


IPD_CM, IPD_SD = 6.3, 0.36


def iris_diameter_px(img_bgr: np.ndarray, pose: Pose) -> float:
    return face_scale_px(img_bgr, pose)[0]


def face_scale_px(img_bgr: np.ndarray, pose: Pose) -> tuple[float, float]:
    """(iris diameter, pupil distance) in pixels of the original image, from an enlarged
    crop around the head."""
    mp, landmarker = _get()
    h, w = img_bgr.shape[:2]
    nose = pose.p(0)
    shoulder_span = abs(pose.p(11)[0] - pose.p(12)[0])
    half = max(40, int(0.75 * shoulder_span))
    x0, y0 = max(0, int(nose[0] - half)), max(0, int(nose[1] - half * 1.1))
    x1, y1 = min(w, int(nose[0] + half)), min(h, int(nose[1] + half * 0.9))
    crop = img_bgr[y0:y1, x0:x1]
    if crop.size == 0:
        raise MeasureError("face_hidden", "We couldn't see your face to estimate your height. Please type your height.")
    k = max(1.0, 512 / max(crop.shape[:2]))
    big = cv2.resize(crop, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC)
    rgb = cv2.cvtColor(big, cv2.COLOR_BGR2RGB)
    with _lock:
        res = landmarker.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    if not res.face_landmarks or len(res.face_landmarks[0]) < 478:
        raise MeasureError("face_hidden", "We couldn't see your eyes clearly enough to estimate your height. Please type your height.")
    lm = res.face_landmarks[0]
    bw, bh = big.shape[1], big.shape[0]

    def diameter(idx):
        pts = np.array([[lm[i].x * bw, lm[i].y * bh] for i in idx])
        # edge points come as two opposite pairs; horizontal pair is the most reliable
        horiz = np.linalg.norm(pts[0] - pts[2])
        vert = np.linalg.norm(pts[1] - pts[3])
        return max(horiz, vert)

    d = float(np.median([diameter(LEFT_IRIS), diameter(RIGHT_IRIS)])) / k
    ipd = float(np.hypot(lm[468].x * bw - lm[473].x * bw, lm[468].y * bh - lm[473].y * bh)) / k
    return d, ipd


def estimate_height(img_bgr: np.ndarray, mask: np.ndarray, pose: Pose) -> tuple[float, float]:
    """Returns (height_cm, uncertainty_cm)."""
    d, ipd = face_scale_px(img_bgr, pose)
    if d < MIN_IRIS_PX * 0.7 and ipd < 25:
        raise MeasureError("too_far_for_height", "You're too far away for us to estimate your height from the photo. Please type your height.")
    top, bottom = body_extent(mask, pose)
    body_px = bottom - top + 1
    # Two independent estimates, each with its relative uncertainty (spread + 1 px error).
    h_iris = body_px * (IRIS_MM / 10) / d
    r_iris = ((0.5 / 11.7) ** 2 + (1.0 / d) ** 2) ** 0.5
    h_ipd = body_px * IPD_CM / ipd
    r_ipd = ((IPD_SD / IPD_CM) ** 2 + (1.0 / ipd) ** 2) ** 0.5
    w_iris, w_ipd = 1 / r_iris ** 2, 1 / r_ipd ** 2
    height = (h_iris * w_iris + h_ipd * w_ipd) / (w_iris + w_ipd)
    rel = (1 / (w_iris + w_ipd)) ** 0.5
    if not 120 <= height <= 215:
        raise MeasureError("height_unclear", "We couldn't estimate a believable height from this photo. Please type your height.")
    return round(height, 1), round(height * rel, 1)
