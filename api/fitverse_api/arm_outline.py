"""Arm outline for the Trial Room's photo mode: where each arm is, sleeve and all.

The body segmenter marks the shirt and the arm in its sleeve as one class, so a new top's body
panel used to cover an arm hanging beside a turned body like a board. Here SAM 2.1 tiny
(facebook/sam2.1-hiera-tiny, Apache-2.0 code and weights; ONNX export onnx-community/
sam2.1-hiera-tiny-ONNX, Apache-2.0) outlines each arm from the pose points the browser already
found: the upper arm, elbow and forearm are "this", the middle of the torso is "not this".

An outline is only kept when it looks like an arm: it must run along the shoulder → elbow →
wrist line and stay inside a capsule around it. Where the jacket's arms and body are one
cloth, SAM takes the whole jacket; that fails the check and the arm is skipped (the Trial Room
then draws as before). The kept outline is clipped to the capsule.

Runs on the CPU (about 6–7 s for the image encoder on a laptop), once per photo. The photo stays
in memory and is dropped when the request ends.
"""

from __future__ import annotations

import base64
import os
import threading
from pathlib import Path

import cv2
import numpy as np

from .measure.geometry import MeasureError

MODEL_DIR = Path(__file__).resolve().parents[1] / "models" / "sam2.1-hiera-tiny" / "onnx"
_lock = threading.Lock()
_state: dict = {}
SIDE = 1024                    # the encoder's input
OUT_MAX = 512                  # longest side of the returned mask
ARMS = {"left": (11, 13, 15), "right": (12, 14, 16)}   # MediaPipe: shoulder, elbow, wrist
MIN_IOU = 0.6                  # SAM's own score for its best mask
MIN_INSIDE = 0.85              # share of the outline inside the arm's capsule
MIN_ALONG = 0.7                # share of points along shoulder → elbow → wrist the outline covers


def _sessions():
    with _lock:
        if "enc" not in _state:
            import onnxruntime as ort
            enc, dec = MODEL_DIR / "vision_encoder.onnx", MODEL_DIR / "prompt_encoder_mask_decoder.onnx"
            if not enc.exists() or not dec.exists():
                raise MeasureError("arms_unavailable", "Arm outlines aren't set up on this server.")
            so = ort.SessionOptions()
            so.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            # half the cores: on all of them the encoder starved everything else on the machine
            # for ~8 s (other requests, and in testing the browser beside it)
            so.intra_op_num_threads = max(1, (os.cpu_count() or 2) // 2)
            so.inter_op_num_threads = 1
            _state["enc"] = ort.InferenceSession(str(enc), so, providers=["CPUExecutionProvider"])
            _state["dec"] = ort.InferenceSession(str(dec), so, providers=["CPUExecutionProvider"])
        return _state["enc"], _state["dec"]


def available() -> bool:
    return (MODEL_DIR / "vision_encoder.onnx").exists()


def _points(raw) -> np.ndarray:
    """33 MediaPipe pose points as [x, y, visibility], x and y from 0 to 1."""
    try:
        p = np.asarray(raw, dtype=np.float32)
    except (TypeError, ValueError):
        raise MeasureError("invalid_points", "Body points are missing.")
    if p.ndim != 2 or p.shape[0] < 25 or p.shape[1] < 2 or not np.isfinite(p).all():
        raise MeasureError("invalid_points", "Body points are missing.")
    if p.shape[1] == 2:
        p = np.hstack([p, np.ones((p.shape[0], 1), np.float32)])
    return p[:, :3]


def _capsule(shape, chain: list[tuple[float, float]], r: float) -> np.ndarray:
    m = np.zeros(shape, np.uint8)
    for a, b in zip(chain, chain[1:]):
        cv2.line(m, (round(a[0]), round(a[1])), (round(b[0]), round(b[1])), 255, max(1, round(2 * r)), cv2.LINE_AA)
    for q in chain:
        cv2.circle(m, (round(q[0]), round(q[1])), max(1, round(r)), 255, -1, cv2.LINE_AA)
    return m > 127


def outline(photo: bytes, raw_points) -> dict:
    """Arm masks for one photo: {w, h, mask (PNG, base64; red = left arm, green = right arm),
    arms: {left: {ok, score, inside, along}, right: {...}}}. Left/right are MediaPipe's (the
    person's own)."""
    pts = _points(raw_points)
    img = cv2.imdecode(np.frombuffer(photo, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise MeasureError("bad_image", "That photo couldn't be read.")
    h, w = img.shape[:2]
    P = pts.copy()
    P[:, 0] *= w
    P[:, 1] *= h

    sh = (P[11, :2] + P[12, :2]) / 2
    hip = (P[23, :2] + P[24, :2]) / 2
    torso_len = float(np.hypot(*(hip - sh)))
    if torso_len < 0.05 * max(w, h):
        raise MeasureError("too_small", "The person is too small in this photo.")
    core = (P[11, :2] + P[12, :2] + P[23, :2] + P[24, :2]) / 4

    # scale so the longest side is OUT_MAX for the masks we work on
    s = min(1.0, OUT_MAX / max(w, h))
    ow, oh = max(1, round(w * s)), max(1, round(h * s))

    enc, dec = _sessions()
    x = cv2.resize(cv2.cvtColor(img, cv2.COLOR_BGR2RGB), (SIDE, SIDE), interpolation=cv2.INTER_LINEAR).astype(np.float32) / 255
    x = ((x - (0.485, 0.456, 0.406)) / (0.229, 0.224, 0.225)).transpose(2, 0, 1)[None].astype(np.float32)
    with _lock:
        emb = enc.run(None, {"pixel_values": x})

    out = np.zeros((oh, ow, 3), np.uint8)
    report: dict = {}
    for ch, (side, (iS, iE, iW)) in enumerate(ARMS.items()):
        S, E, Wr = P[iS], P[iE], P[iW]
        if S[2] < 0.3 or E[2] < 0.12:
            report[side] = {"ok": False, "why": "arm not seen"}
            continue
        prompt = [((S[0] + E[0]) / 2, (S[1] + E[1]) / 2), (E[0], E[1])]
        chain = [(S[0], S[1]), (E[0], E[1])]
        if Wr[2] >= 0.12:
            prompt.append(((E[0] + Wr[0]) / 2, (E[1] + Wr[1]) / 2))
            d = Wr[:2] - E[:2]
            n = float(np.hypot(*d)) or 1.0
            chain += [(Wr[0], Wr[1]), tuple(Wr[:2] + d / n * 0.22 * torso_len)]   # the hand past the wrist
        labels = [1] * len(prompt) + [0]
        prompt.append((core[0], core[1]))
        feeds = {
            "input_points": np.array([[[[px * SIDE / w, py * SIDE / h] for px, py in prompt]]], np.float32),
            "input_labels": np.array([[labels]], np.int64),
            "input_boxes": np.zeros((1, 0, 4), np.float32),
            "image_embeddings.0": emb[0], "image_embeddings.1": emb[1], "image_embeddings.2": emb[2],
        }
        with _lock:
            iou, masks, _ = dec.run(None, feeds)
        k = int(np.argmax(iou[0, 0]))
        logit = cv2.resize(masks[0, 0, k], (ow, oh), interpolation=cv2.INTER_LINEAR)
        m = logit > 0
        cap = _capsule((oh, ow), [(cx * s, cy * s) for cx, cy in chain], 0.24 * torso_len * s)
        area = int(m.sum())
        inside = float((m & cap).sum() / area) if area else 0.0
        # along: the outline covers the arm's own line (from a bit below the shoulder joint, which
        # sits inside the torso, to the wrist), with a few pixels' grace for a thin arm
        grace = cv2.dilate(m.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
        line = [(S[:2] + (E[:2] - S[:2]) * t) for t in np.linspace(0.25, 1, 10)]
        if Wr[2] >= 0.12:
            line += [(E[:2] + (Wr[:2] - E[:2]) * t) for t in np.linspace(0.1, 0.9, 9)]
        hits = [grace[min(oh - 1, max(0, round(q[1] * s))), min(ow - 1, max(0, round(q[0] * s)))] for q in line]
        along = float(np.mean(hits))
        score = float(iou[0, 0, k])
        ok = score >= MIN_IOU and inside >= MIN_INSIDE and along >= MIN_ALONG
        report[side] = {"ok": ok, "score": round(score, 3), "inside": round(inside, 3), "along": round(along, 3)}
        if ok:
            # one solid arm: the largest piece inside the capsule, holes filled (faint speckles
            # elsewhere punched small holes in the cloth)
            core_m = cv2.morphologyEx((m & cap).astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
            n, lab, st, _ = cv2.connectedComponentsWithStats(core_m, connectivity=8)
            if n < 2:
                report[side]["ok"] = False
                continue
            solid = (lab == 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)
            cnts, _ = cv2.findContours(solid, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            cv2.drawContours(solid, cnts, -1, 1, -1)
            keep = cv2.dilate(solid, np.ones((3, 3), np.uint8)) > 0
            soft = (1 / (1 + np.exp(-np.clip(logit, -12, 12) * 2))) * cap * keep
            soft[solid > 0] = 1.0
            out[:, :, 2 - ch] = np.round(soft * 255).astype(np.uint8)   # BGR: left → red, right → green

    ok_png, png = cv2.imencode(".png", out)
    return {"w": ow, "h": oh, "mask": base64.b64encode(png.tobytes()).decode() if ok_png else "", "arms": report}
