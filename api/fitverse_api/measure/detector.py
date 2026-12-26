"""MediaPipe Pose Landmarker (heavy): landmarks + body segmentation mask for one photo.

Images arrive as bytes and stay in memory: they are decoded, analysed and dropped. Nothing
is written to disk or logged.
"""

from __future__ import annotations

import atexit
import threading
from pathlib import Path

import cv2
import numpy as np

from .geometry import MeasureError, Pose

MODEL = Path(__file__).resolve().parents[2] / "models" / "pose_landmarker_heavy.task"
MAX_SIDE = 1600
_lock = threading.Lock()
_landmarker = None


def _get():
    global _landmarker
    if _landmarker is None:
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision

        if not MODEL.exists():
            raise RuntimeError(f"Pose model missing at {MODEL}. See README for the download command.")
        opts = vision.PoseLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=str(MODEL)),
            running_mode=vision.RunningMode.IMAGE,
            num_poses=1,
            output_segmentation_masks=True,
            min_pose_detection_confidence=0.5,
        )
        _landmarker = (mp, vision.PoseLandmarker.create_from_options(opts))
        atexit.register(_close_quietly)  # close before interpreter teardown, not during it
    return _landmarker


def _close_quietly():
    # Python stops MediaPipe's worker threads before atexit runs, so close() may fail here.
    # Swallow that, and make the later __del__ call a no-op so shutdown stays quiet.
    if _landmarker is not None:
        lm = _landmarker[1]
        try:
            lm.close()
        except Exception:
            pass
        lm.close = lambda: None


def decode(data: bytes) -> np.ndarray:
    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise MeasureError("bad_image", "That file isn't a photo we can read. Use a JPEG or PNG.")
    h, w = img.shape[:2]
    if max(h, w) > MAX_SIDE:
        f = MAX_SIDE / max(h, w)
        img = cv2.resize(img, (int(w * f), int(h * f)), interpolation=cv2.INTER_AREA)
    return img


def largest_component(mask: np.ndarray) -> np.ndarray:
    n, labels, stats, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8), connectivity=8)
    if n <= 1:
        return mask
    biggest = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    return labels == biggest


def detect(img_bgr: np.ndarray) -> tuple[np.ndarray, Pose]:
    mp, landmarker = _get()
    rgb = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2RGB)
    image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
    with _lock:
        result = landmarker.detect(image)
    if not result.pose_landmarks:
        raise MeasureError("no_person", "We couldn't find a person in the photo. Stand in good light with your whole body in view.")
    h, w = img_bgr.shape[:2]
    lm = np.array([[p.x * w, p.y * h, p.visibility if p.visibility is not None else 1.0]
                   for p in result.pose_landmarks[0]], dtype=float)
    mask = result.segmentation_masks[0].numpy_view()
    mask = np.squeeze(mask) > 0.5
    mask = cv2.morphologyEx(mask.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)).astype(bool)
    return largest_component(mask), Pose(lm)
