"""My Wardrobe auto-tagging: what a clothing photo shows, in words the planner can use.

* Category, pattern and style: FashionCLIP (patrickjohncyh/fashion-clip, MIT code and weights),
  zero-shot. Its official ONNX export runs on CPU with onnxruntime; no torch needed. Each label
  is described by a few phrases whose text embeddings are computed once and cached.
* Colours: measured from the pixels, not guessed by the model. The garment is cut out
  (rembg, as in the Trial Room). When a person is wearing it, MediaPipe Pose narrows the area to
  where that kind of garment sits (top: shoulders to hips, bottom: hips to ankles), so the
  shirt above a pair of jeans doesn't decide the jeans' colour. The pixels are clustered in
  CIELAB and each cluster is named from a palette of everyday Indian shopping colour names.

The photo stays in memory. Accuracy on labelled Myntra photos is in docs/phase-4-report.md.
"""

from __future__ import annotations

import hashlib
import io
import json
import threading
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from .measure.geometry import MeasureError

MODEL_DIR = Path(__file__).resolve().parents[1] / "models" / "fashion-clip"
_lock = threading.Lock()
_state: dict = {}

# ------------------------------------------------------------------ vocabulary

# key: (label, kind, default style, phrases)
# kind decides how outfits are built: top + bottom, or a one-piece, plus optional layer,
# footwear and accessory.
CATEGORIES: dict[str, tuple[str, str, str, list[str]]] = {
    "tshirt": ("T-shirt", "top", "casual", ["t-shirt", "round neck t-shirt", "polo t-shirt", "graphic tee"]),
    "shirt": ("Shirt", "top", "formal", ["shirt with collar and buttons", "formal shirt", "casual shirt"]),
    "top": ("Top", "top", "casual", ["women's top", "blouse top", "women's casual top", "tunic top"]),
    "kurta": ("Kurta", "top", "ethnic", ["men's kurta", "long kurta", "ethnic kurta"]),
    "kurti": ("Kurti", "top", "ethnic", ["women's kurti", "printed kurti", "short kurti", "anarkali kurti"]),
    "sweatshirt": ("Sweatshirt", "top", "casual", ["sweatshirt", "hoodie"]),
    "dress": ("Dress", "one_piece", "casual", ["dress", "maxi dress", "women's dress"]),
    "saree": ("Saree", "one_piece", "ethnic", ["saree", "sari draped", "silk saree"]),
    "lehenga": ("Lehenga", "one_piece", "festive", ["lehenga choli", "bridal lehenga"]),
    "kurta_set": ("Kurta set", "one_piece", "ethnic", ["kurta with pyjama set", "salwar kameez set", "kurta and churidar set"]),
    "jumpsuit": ("Jumpsuit", "one_piece", "casual", ["jumpsuit", "playsuit"]),
    "jeans": ("Jeans", "bottom", "casual", ["jeans", "denim jeans"]),
    "trousers": ("Trousers", "bottom", "formal", ["trousers", "formal trousers", "chinos"]),
    "track_pants": ("Track pants", "bottom", "sports", ["track pants", "joggers"]),
    "shorts": ("Shorts", "bottom", "casual", ["shorts", "bermuda shorts"]),
    "skirt": ("Skirt", "bottom", "casual", ["skirt", "long skirt"]),
    "leggings": ("Leggings", "bottom", "casual", ["leggings", "capris", "jeggings"]),
    "salwar": ("Salwar / churidar", "bottom", "ethnic", ["salwar", "churidar", "patiala pants"]),
    "palazzo": ("Palazzo", "bottom", "casual", ["palazzo pants", "wide leg pants"]),
    "dhoti": ("Dhoti / veshti", "bottom", "ethnic", ["dhoti", "veshti", "mundu"]),
    "jacket": ("Jacket", "layer", "casual", ["jacket", "denim jacket", "bomber jacket"]),
    "blazer": ("Blazer", "layer", "formal", ["blazer", "suit jacket"]),
    "sweater": ("Sweater", "layer", "casual", ["sweater", "cardigan", "pullover"]),
    "nehru_jacket": ("Nehru jacket", "layer", "ethnic", ["nehru jacket", "waistcoat", "bandhgala vest"]),
    "shrug": ("Shrug", "layer", "casual", ["shrug", "women's shrug"]),
    "dupatta": ("Dupatta", "accessory", "ethnic", ["dupatta", "embroidered dupatta"]),
    "stole": ("Stole / scarf", "accessory", "casual", ["stole", "scarf"]),
    "casual_shoes": ("Casual shoes", "footwear", "casual", ["casual shoes", "sneakers", "loafers"]),
    "formal_shoes": ("Formal shoes", "footwear", "formal", ["formal leather shoes", "oxford shoes", "derby shoes"]),
    "sports_shoes": ("Sports shoes", "footwear", "sports", ["sports shoes", "running shoes"]),
    "heels": ("Heels", "footwear", "party", ["heels", "high heel sandals", "stilettos"]),
    "flats": ("Flats / juttis", "footwear", "casual", ["flats", "ballerina flats", "juttis", "mojari"]),
    "sandals": ("Sandals", "footwear", "casual", ["sandals", "floaters"]),
    "flip_flops": ("Flip-flops", "footwear", "casual", ["flip flops", "slippers"]),
}
KINDS = ("top", "bottom", "one_piece", "layer", "footwear", "accessory")

PATTERNS: dict[str, list[str]] = {
    "solid": ["solid plain", "solid colour"],
    "striped": ["striped", "stripes"],
    "checked": ["checked", "checks plaid"],
    "printed": ["printed", "graphic print"],
    "floral": ["floral print", "flowers"],
    "embroidered": ["embroidered", "zari work", "embellished"],
}

STYLES: dict[str, list[str]] = {
    "casual": ["casual everyday wear"],
    "formal": ["formal office wear"],
    "ethnic": ["traditional indian ethnic wear"],
    "festive": ["festive wedding wear", "party wear with embellishment"],
    "sports": ["sportswear for running and gym"],
    "party": ["party wear"],
}

# Colour names shoppers use, with a reference shade and a family for matching outfits.
# family: neutral colours go with everything; hue (degrees) drives harmony checks.
PALETTE: dict[str, tuple[str, str]] = {
    "black": ("#1b1b1d", "neutral"), "charcoal": ("#3d4046", "neutral"), "grey": ("#8b8e93", "neutral"),
    "silver": ("#c4c6c9", "neutral"), "white": ("#f6f6f3", "neutral"), "off-white": ("#eee8da", "neutral"),
    "cream": ("#f0e2c0", "neutral"), "beige": ("#d6c2a0", "neutral"), "khaki": ("#b0a079", "neutral"),
    "tan": ("#bf9668", "brown"), "brown": ("#6b4a33", "brown"), "rust": ("#a8471d", "orange"),
    "orange": ("#ef8a2f", "orange"), "peach": ("#f3b597", "orange"), "mustard": ("#cf9f1f", "yellow"),
    "yellow": ("#f2d23c", "yellow"), "gold": ("#c2a046", "yellow"), "olive": ("#66682e", "green"),
    "green": ("#2f8a4f", "green"), "mint": ("#a6d9bd", "green"), "teal": ("#137474", "teal"),
    "turquoise": ("#35b2c1", "teal"), "light blue": ("#c3d8ee", "blue"), "sky blue": ("#8bbde6", "blue"), "blue": ("#2e5daf", "blue"),
    "navy": ("#1e2747", "blue"), "lavender": ("#b7a5d8", "purple"), "purple": ("#663a95", "purple"),
    "magenta": ("#bf1e63", "pink"), "pink": ("#efa1bb", "pink"), "light pink": ("#f3cfd6", "pink"), "red": ("#c42a2a", "red"),
    "maroon": ("#6a1b26", "red"),
}
NEUTRALS = {k for k, (_, fam) in PALETTE.items() if fam == "neutral"}


def _hex_to_rgb(h: str) -> np.ndarray:
    return np.array([int(h[i: i + 2], 16) for i in (1, 3, 5)], dtype=np.uint8)


def _to_lab(rgb: np.ndarray) -> np.ndarray:
    """uint8 RGB (N,3) → CIELAB float (N,3) with L in 0..100."""
    lab = cv2.cvtColor(rgb.reshape(-1, 1, 3).astype(np.uint8), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(float)
    lab[:, 0] *= 100 / 255
    lab[:, 1:] -= 128
    return lab


_PAL_NAMES = list(PALETTE)
_PAL_LAB = _to_lab(np.stack([_hex_to_rgb(PALETTE[n][0]) for n in _PAL_NAMES]))


def name_colour(lab: np.ndarray) -> str:
    """Nearest palette name to one CIELAB colour. Hue and chroma count much more than
    lightness, so a muted navy in shade isn't called charcoal (tuned on the dev photos)."""
    d = lab[None, :] - _PAL_LAB
    dist = np.sqrt(d[:, 0] ** 2 * 0.35 + (d[:, 1] ** 2 + d[:, 2] ** 2) * 3.0)
    return _PAL_NAMES[int(np.argmin(dist))]


# ------------------------------------------------------------------ FashionCLIP

def _session():
    if "sess" not in _state:
        import onnxruntime as ort
        from tokenizers import Tokenizer
        model = MODEL_DIR / "model.onnx"
        if not model.exists():
            raise RuntimeError(f"FashionCLIP model missing at {model}. See README for the download command.")
        from .measure.garment import ort_options
        so = ort_options()                     # see there: less RAM, one core per job in production
        _state["sess"] = ort.InferenceSession(str(model), so, providers=["CPUExecutionProvider"])
        tok = Tokenizer.from_file(str(MODEL_DIR / "tokenizer.json"))
        tok.enable_padding(pad_id=49407, pad_token="<|endoftext|>")
        tok.enable_truncation(77)
        _state["tok"] = tok
    return _state["sess"], _state["tok"]


def _text_embeddings(phrases: list[str]) -> np.ndarray:
    key = hashlib.sha1("\n".join(phrases).encode()).hexdigest()[:16]
    cache = MODEL_DIR / f"text-{key}.npy"
    if cache.exists():
        return np.load(cache)
    sess, tok = _session()
    enc = tok.encode_batch(phrases)
    ids = np.array([e.ids for e in enc], dtype=np.int64)
    mask = np.array([e.attention_mask for e in enc], dtype=np.int64)
    dummy = np.zeros((1, 3, 224, 224), dtype=np.float32)
    out = sess.run(["text_embeds"], {"input_ids": ids, "attention_mask": mask, "pixel_values": dummy})[0]
    out = out / np.linalg.norm(out, axis=1, keepdims=True)
    np.save(cache, out)
    return out


_MEAN = np.array([0.48145466, 0.4578275, 0.40821073], dtype=np.float32)
_STD = np.array([0.26862954, 0.26130258, 0.27577711], dtype=np.float32)


def _pixels(img: Image.Image) -> np.ndarray:
    """Pad to a square on white (so long garments aren't cropped), resize to 224."""
    w, h = img.size
    s = max(w, h)
    canvas = Image.new("RGB", (s, s), (255, 255, 255))
    canvas.paste(img, ((s - w) // 2, (s - h) // 2))
    arr = np.asarray(canvas.resize((224, 224), Image.BICUBIC), dtype=np.float32) / 255.0
    arr = (arr - _MEAN) / _STD
    return arr.transpose(2, 0, 1)[None]


def image_embedding(img: Image.Image) -> np.ndarray:
    sess, _ = _session()
    ids = np.array([[49406, 49407]], dtype=np.int64)
    out = sess.run(["image_embeds"], {"input_ids": ids, "attention_mask": np.ones_like(ids),
                                      "pixel_values": _pixels(img)})[0][0]
    return out / np.linalg.norm(out)


def _classify(emb: np.ndarray, labels: dict[str, list[str]], template: str = "a photo of a {}") -> dict[str, float]:
    """Zero-shot: softmax over labels of the mean similarity of each label's phrases."""
    keys, phrases, owner = list(labels), [], []
    for i, k in enumerate(keys):
        for p in labels[k]:
            phrases.append(template.format(p))
            owner.append(i)
    sims = _text_embeddings(phrases) @ emb
    owner = np.array(owner)
    score = np.array([sims[owner == i].mean() for i in range(len(keys))]) * 100.0  # CLIP logit scale
    p = np.exp(score - score.max())
    p /= p.sum()
    return dict(zip(keys, p.tolist()))


# ------------------------------------------------------------------ colours

SKIN_LIMIT = 0.04  # share of the cut-out that is skin or hair; above this a person is in the photo


def _segmenter():
    if "seg" not in _state:
        from mediapipe.tasks.python import BaseOptions, vision
        model = MODEL_DIR.parent / "selfie_multiclass_256x256.tflite"
        _state["seg"] = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
            base_options=BaseOptions(model_asset_path=str(model)), output_category_mask=True))
        import atexit
        atexit.register(_close_segmenter)
    return _state["seg"]


def _close_segmenter():
    # Same as the pose detector: close before interpreter teardown, and make __del__ a no-op.
    seg = _state.get("seg")
    if seg is not None:
        try:
            seg.close()
        except Exception:
            pass
        seg.close = lambda: None


def skin_share(rgb: np.ndarray, alpha: np.ndarray) -> float:
    """Share of the cut-out that MediaPipe's selfie multiclass model (Apache-2.0) calls hair,
    body skin or face skin. Catches a pair of jeans photographed on someone's legs, which pose
    detection misses because no face or shoulders are in view."""
    import mediapipe as mp
    with _lock:
        m = _segmenter().segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    cat = np.squeeze(m.category_mask.numpy_view())
    fg = alpha > 127
    return float((((cat == 1) | (cat == 2) | (cat == 3)) & fg).sum() / max(1, fg.sum()))


def has_person(rgb: np.ndarray, alpha: np.ndarray, pose=None) -> bool:
    return pose is not None or skin_share(rgb, alpha) > SKIN_LIMIT


def find_person(rgb: np.ndarray):
    """The wearer's pose, or None for a flat-lay / hanger photo."""
    from .measure import detector
    from .measure.geometry import L_HIP, L_KNEE, L_SH, R_HIP, R_KNEE, R_SH
    try:
        _, pose = detector.detect(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR))
    except Exception:
        return None
    seen = sum(1 for i in (L_SH, R_SH, L_HIP, R_HIP, L_KNEE, R_KNEE) if pose.lm[i, 2] > 0.7)
    return pose if seen >= 3 else None


def _garment_region(rgb: np.ndarray, alpha: np.ndarray, kind: str, pose) -> np.ndarray:
    """Foreground pixels where this kind of garment sits. Uses the pose when someone is
    wearing it; a flat-lay or hanger photo uses the whole cut-out."""
    from .measure.geometry import L_ANK, L_HIP, L_KNEE, L_SH, R_ANK, R_HIP, R_KNEE, R_SH
    fg = alpha > 127
    if pose is None or pose.vis(L_SH, R_SH, L_HIP, R_HIP) < 0.5:
        return fg
    h = rgb.shape[0]
    sh = pose.mid(L_SH, R_SH)[1]
    hip = pose.mid(L_HIP, R_HIP)[1]
    torso = max(1.0, hip - sh)
    knee = pose.mid(L_KNEE, R_KNEE)[1] if pose.vis(L_KNEE, R_KNEE) > 0.3 else hip + torso
    ank = pose.mid(L_ANK, R_ANK)[1] if pose.vis(L_ANK, R_ANK) > 0.3 else knee + torso
    xs = [pose.p(i)[0] for i in (L_SH, R_SH, L_HIP, R_HIP)]
    half = (max(xs) - min(xs)) / 2
    cx = sum(xs) / 4
    bands = {
        "top": (sh + 0.1 * torso, hip - 0.05 * torso, 0.8),
        "layer": (sh + 0.1 * torso, hip - 0.05 * torso, 1.0),
        "one_piece": (sh + 0.15 * torso, knee, 1.0),
        "bottom": (hip + 0.15 * torso, (knee + ank) / 2, 0.9),
        "footwear": (ank, h, 3.0),
    }
    if kind not in bands:
        return fg
    y0, y1, wf = bands[kind]
    region = np.zeros_like(fg)
    region[int(max(0, y0)): int(min(h, y1)), int(max(0, cx - wf * half * 1.2)): int(cx + wf * half * 1.2)] = True
    sel = fg & region
    return sel if sel.sum() > 400 else fg


def colours(rgb: np.ndarray, mask: np.ndarray, k: int = 4) -> list[dict]:
    """Main colours of the masked pixels: [{name, hex, share}], biggest first."""
    px = rgb[mask]
    if px.shape[0] < 50:
        raise MeasureError("no_garment", "We couldn't find a garment in that photo. Use a photo of one item on a plain background.")
    rng = np.random.default_rng(0)
    if px.shape[0] > 6000:
        px = px[rng.choice(px.shape[0], 6000, replace=False)]
    lab = _to_lab(px).astype(np.float32)
    crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 30, 0.5)
    k = min(k, len(lab))
    _, lbl, centers = cv2.kmeans(lab, k, None, crit, 3, cv2.KMEANS_PP_CENTERS)
    lbl = lbl.ravel()
    shares = np.bincount(lbl, minlength=k) / len(lbl)
    found: dict[str, dict] = {}
    for i in np.argsort(-shares):
        if shares[i] < 0.08:
            continue
        name = name_colour(centers[i])
        # Representative shade: median RGB of the cluster's pixels.
        med = np.median(px[lbl == i], axis=0).astype(int)
        if name in found:
            found[name]["share"] += float(shares[i])
        else:
            found[name] = {"name": name, "hex": "#%02x%02x%02x" % tuple(med), "share": float(shares[i])}
    out = sorted(found.values(), key=lambda c: -c["share"])[:3]
    for c in out:
        c["share"] = round(c["share"], 2)
    return out


# ------------------------------------------------------------------ public

_AUTO = object()


def tag(img: Image.Image, alpha: np.ndarray | None = None, pose=_AUTO) -> dict:
    """Tags for one clothing photo. `alpha` is the cut-out mask (0..255) and `pose` the
    wearer's pose (None for a flat-lay) when already known."""
    img = img.convert("RGB")
    with _lock:
        emb = image_embedding(img)
    rgb = np.asarray(img)
    if alpha is None:
        from .measure.garment import cutout_alpha
        alpha = cutout_alpha(img, "fast")
    if pose is _AUTO:
        pose = find_person(rgb)
    return tag_from(emb, rgb, alpha, pose)


def tag_from(emb: np.ndarray, rgb: np.ndarray, alpha: np.ndarray, pose) -> dict:
    """The tagging rules, given the model outputs (also used by the evaluation)."""
    with _lock:
        cat_p = _classify(emb, {k: v[3] for k, v in CATEGORIES.items()})
        category = max(cat_p, key=cat_p.get)
        label, kind, default_style, phrases = CATEGORIES[category]
        pat_p = _classify(emb, {k: [f"{p} {phrases[0]}" for p in v] for k, v in PATTERNS.items()})
        sty_p = _classify(emb, STYLES, template="{}")
        col_p = _classify(emb, {c: [f"{c} {phrases[0]}"] for c in PALETTE})
    cols = _name_main(colours(rgb, _garment_region(rgb, alpha, kind, pose)), col_p)
    pattern = max(pat_p, key=pat_p.get)
    style = _style(category, sty_p, pattern)
    top3 = sorted(cat_p.items(), key=lambda kv: -kv[1])[:3]
    return {
        "category": category, "label": label, "kind": kind,
        "colors": cols, "pattern": pattern, "style": style,
        "confidence": {"category": round(cat_p[category], 3), "pattern": round(pat_p[pattern], 3)},
        "alternatives": [{"category": c, "label": CATEGORIES[c][0], "p": round(p, 3)} for c, p in top3],
    }


def warm_text_cache() -> int:
    """Computes every label phrase set ahead of time (run while building the server image), so
    the first wardrobe photo after a deploy takes seconds, not ~45 s. Returns how many sets."""
    from .accessory import KINDS
    sets = [{k: v[3] for k, v in CATEGORIES.items()}, STYLES, {k: v[1] for k, v in KINDS.items()}]
    for _label, _kind, _style, phrases in CATEGORIES.values():
        sets.append({k: [f"{p} {phrases[0]}" for p in v] for k, v in PATTERNS.items()})
        sets.append({c: [f"{c} {phrases[0]}"] for c in PALETTE})
    dim = _text_embeddings(["a photo of a kurta"]).shape[1]
    for i, labels in enumerate(sets):
        _classify(np.zeros(dim, dtype=np.float32), labels, template="{}" if labels is STYLES else "a photo of a {}")
    return len(sets)


def _name_main(cols: list[dict], col_p: dict[str, float]) -> list[dict]:
    """FashionCLIP names the main colour (73% vs 67% for pixels alone on the dev photos: it
    looks at the garment, not shadows or prints). The pixels keep the exact shade when a
    measured patch is the same colour family, and supply the other colours."""
    name = max(col_p, key=col_p.get)
    fam = PALETTE[name][1]
    same = [c for c in cols if c["name"] == name or (fam != "neutral" and PALETTE[c["name"]][1] == fam)]
    main = {"name": name, "hex": same[0]["hex"] if same else PALETTE[name][0],
            "share": round(max([c["share"] for c in same] or [0.0]), 2)}
    rest = [c for c in cols if c not in same and c["name"] != name and c["share"] >= 0.15]
    return [main] + rest[:2]


def _style(category: str, sty_p: dict[str, float], pattern: str) -> str:
    """The category decides most of it (a kurta is ethnic); the image can lift an ethnic
    or plain item to festive when it is embroidered or the model is confident."""
    base = CATEGORIES[category][2]
    if base in ("ethnic", "casual") and (pattern == "embroidered" or sty_p.get("festive", 0) > 0.55):
        return "festive" if base == "ethnic" or CATEGORIES[category][1] == "one_piece" else base
    return base


def tag_bytes(data: bytes) -> dict:
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception:
        raise MeasureError("bad_image", "That file isn't a photo we can read. Use a JPEG or PNG.")
    img = img.convert("RGB")
    if max(img.size) > 1200:
        img.thumbnail((1200, 1200))
    return tag(img)


def vocabulary() -> dict:
    return {
        "categories": [{"key": k, "label": v[0], "kind": v[1], "style": v[2]} for k, v in CATEGORIES.items()],
        "kinds": list(KINDS), "patterns": list(PATTERNS), "styles": list(STYLES),
        "colors": [{"name": n, "hex": h, "family": f} for n, (h, f) in PALETTE.items()],
    }


if __name__ == "__main__":  # quick manual check: python -m fitverse_api.wardrobe_tagger photo.jpg
    import sys
    print(json.dumps(tag_bytes(Path(sys.argv[1]).read_bytes()), indent=1))
