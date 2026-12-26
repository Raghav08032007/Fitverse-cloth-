"""FitVerse drop-in human parser for FASHN VTON, backed by SCHP (MIT).

FASHN VTON 1.5 (Apache-2.0) imports a package called `fashn_human_parser`. The original package
downloads a SegFormer model under NVIDIA's non-commercial licence. This package keeps the same
interface (names, 18-label scheme, `predict()` contract) but runs Self-Correction Human Parsing
(SCHP, github.com/GoGoDuck912/Self-Correction-Human-Parsing, MIT) on its ATR model, exported to
ONNX (the parsing_atr.onnx shipped with Leffa's MIT checkpoints). ATR labels are mapped onto
FASHN's labels below.

Written for FitVerse; no code from the original parser package is used.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Dict, List

import cv2
import numpy as np

__all__ = ["FashnHumanParser", "IDS_TO_LABELS", "LABELS_TO_IDS", "CATEGORY_TO_BODY_COVERAGE",
           "BODY_COVERAGE_TO_LABELS", "IDENTITY_LABELS"]

# FASHN's 18-label scheme (the interface FASHN VTON expects).
IDS_TO_LABELS: Dict[int, str] = {
    0: "background", 1: "face", 2: "hair", 3: "top", 4: "dress", 5: "skirt", 6: "pants", 7: "belt",
    8: "bag", 9: "hat", 10: "scarf", 11: "glasses", 12: "arms", 13: "hands", 14: "legs", 15: "feet",
    16: "torso", 17: "jewelry",
}
LABELS_TO_IDS: Dict[str, int] = {v: k for k, v in IDS_TO_LABELS.items()}
CATEGORY_TO_BODY_COVERAGE: Dict[str, str] = {"tops": "upper", "bottoms": "lower", "one-pieces": "full"}
BODY_COVERAGE_TO_LABELS: Dict[str, List[str]] = {
    "upper": ["top", "dress", "scarf"],
    "lower": ["skirt", "pants", "belt"],
    "full": ["top", "dress", "scarf", "skirt", "pants", "belt"],
}
IDENTITY_LABELS: List[str] = ["face", "hair", "jewelry", "bag", "glasses", "hat"]

# SCHP ATR labels -> FASHN labels.
# ATR: 0 bg, 1 hat, 2 hair, 3 sunglasses, 4 upper-clothes, 5 skirt, 6 pants, 7 dress, 8 belt,
#      9 left-shoe, 10 right-shoe, 11 face, 12 left-leg, 13 right-leg, 14 left-arm, 15 right-arm,
#      16 bag, 17 scarf.  (ATR has no separate hands, torso skin or jewelry.)
ATR_TO_FASHN = np.array([0, 9, 2, 11, 3, 5, 6, 4, 7, 15, 15, 1, 14, 14, 12, 12, 8, 10], dtype=np.uint8)

_DEFAULT_MODEL = Path(os.environ.get("SCHP_ATR_ONNX", r"C:\fitverse-ai\Leffa\ckpts\humanparsing\parsing_atr.onnx"))
INPUT = 512
MEAN = np.array([0.406, 0.456, 0.485], dtype=np.float32)  # SCHP normalisation, BGR order
STD = np.array([0.225, 0.224, 0.229], dtype=np.float32)


class FashnHumanParser:
    """Same constructor and predict() as FASHN expects; SCHP ATR underneath."""

    def __init__(self, device: str = "cpu", model_path: str | os.PathLike | None = None, **_):
        import onnxruntime as ort

        path = Path(model_path or _DEFAULT_MODEL)
        if not path.exists():
            raise FileNotFoundError(f"SCHP ATR model not found at {path}. Set SCHP_ATR_ONNX.")
        providers = ["CPUExecutionProvider"]
        if str(device).startswith("cuda") and "CUDAExecutionProvider" in ort.get_available_providers():
            providers.insert(0, "CUDAExecutionProvider")
        self.session = ort.InferenceSession(str(path), providers=providers)
        self.input_name = self.session.get_inputs()[0].name

    def predict(self, image: np.ndarray) -> np.ndarray:
        """RGB uint8 (H, W, 3) -> (H, W) uint8 label map with FASHN ids 0-17."""
        if image.ndim == 2:
            image = cv2.cvtColor(image, cv2.COLOR_GRAY2RGB)
        if image.shape[2] == 4:
            image = image[:, :, :3]
        h, w = image.shape[:2]
        # Letterbox into a 512x512 square, keeping the aspect ratio (as SCHP's affine crop does).
        k = INPUT / max(h, w)
        nh, nw = max(1, round(h * k)), max(1, round(w * k))
        top, left = (INPUT - nh) // 2, (INPUT - nw) // 2
        bgr = cv2.cvtColor(image, cv2.COLOR_RGB2BGR)
        canvas = np.zeros((INPUT, INPUT, 3), np.uint8)
        canvas[top:top + nh, left:left + nw] = cv2.resize(bgr, (nw, nh), interpolation=cv2.INTER_LINEAR)
        x = (canvas.astype(np.float32) / 255.0 - MEAN) / STD
        x = np.ascontiguousarray(x.transpose(2, 0, 1)[None])
        outputs = self.session.run(None, {self.input_name: x})
        logits = outputs[1][0] if len(outputs) > 1 else outputs[0][0]  # (C, h', w'), fused parsing head
        logits = np.stack([cv2.resize(c, (INPUT, INPUT), interpolation=cv2.INTER_LINEAR) for c in logits], axis=0)
        logits = logits[:, top:top + nh, left:left + nw]
        logits = np.stack([cv2.resize(c, (w, h), interpolation=cv2.INTER_LINEAR) for c in logits], axis=0)
        atr = np.argmax(logits, axis=0).astype(np.uint8)
        return ATR_TO_FASHN[atr]
