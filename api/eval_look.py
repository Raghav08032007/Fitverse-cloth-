"""Phase 6 · Complete Look: skin tone and face shape evaluation.

  python eval_look.py tone <labels.json> <photo dir>   tone vs labels (exact, ±1, light/medium/deep)
  python eval_look.py light <photo dir>                same face under warm, cool, dim and bright light
  python eval_look.py shape <photo dir>                face shape stays the same when the photo is
                                                       mirrored, rotated, scaled or re-compressed

Labels are Monk tones judged by eye (see docs/phase-6-report.md for how they were made).
"""
import io
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from fitverse_api import look_analysis as la  # noqa: E402

DEPTH = lambda t: 0 if t <= 3 else 1 if t <= 6 else 2  # noqa: E731


def photos(d):
    return sorted(p for p in Path(d).glob("*.jpg"))


def tone(labels_path, d):
    labels = json.loads(Path(labels_path).read_text())
    n = ex = near = depth = 0
    for p in photos(d):
        if p.name not in labels:
            continue
        truth = labels[p.name][0]
        try:
            r = la.analyse(p.read_bytes())
        except la.MeasureError as e:
            print(f"  {p.name[:34]:34} refused: {e.message}")
            continue
        n += 1
        ex += r["tone"] == truth
        near += abs(r["tone"] - truth) <= 1
        depth += DEPTH(r["tone"]) == DEPTH(truth)
        print(f"  {p.name[:34]:34} label {truth:2}  read {r['tone']:2}  L {r['skinL']:5}  light {r['light'].get('cast')}")
    print(f"tone: exact {ex}/{n}, within one step {near}/{n}, light/medium/deep {depth}/{n}")


def relight(rgb, gains, exposure):
    return la._srgb(la._lin(rgb.astype(float)) * np.array(gains) * exposure).astype(np.uint8)


# Warm bulb (~2900 K), cool tube light (~6500 K+), as linear-light channel gains vs daylight.
LIGHTS = {"warm bulb": (1.25, 1.0, 0.70), "cool tube": (0.86, 1.0, 1.22), "dim (-40%)": (1, 1, 1, 0.6), "bright (+30%)": (1, 1, 1, 1.3)}


def light(d):
    total = same = within1 = 0
    for p in photos(d):
        rgb = la.decode(p.read_bytes())
        try:
            base = la.analyse_rgb(rgb)["tone"]
        except la.MeasureError:
            continue
        row = []
        for name, g in LIGHTS.items():
            gains, exp = (g[:3], g[3]) if len(g) == 4 else (g, 1.0)
            try:
                t = la.analyse_rgb(relight(rgb, gains, exp))["tone"]
            except la.MeasureError:
                t = None
            total += 1
            same += t == base
            within1 += t is not None and abs(t - base) <= 1
            row.append(f"{name} {t}")
        print(f"  {p.name[:34]:34} base {base:2} | " + " | ".join(row))
    print(f"light: same tone {same}/{total}, within one step {within1}/{total}")


def shape(d):
    total = same = 0
    for p in photos(d):
        img = Image.open(p).convert("RGB")
        try:
            base = la.analyse_rgb(np.asarray(img))
        except la.MeasureError:
            continue
        if abs(base["yaw"]) > 15:
            continue
        variants = {
            "mirrored": img.transpose(Image.FLIP_LEFT_RIGHT),
            "rotated 8°": img.rotate(8, resample=Image.BICUBIC, expand=True, fillcolor=(128, 128, 128)),
            "70% size": img.resize((int(img.width * 0.7), int(img.height * 0.7))),
        }
        buf = io.BytesIO(); img.save(buf, "JPEG", quality=55); variants["JPEG q55"] = Image.open(io.BytesIO(buf.getvalue()))
        row = []
        for name, v in variants.items():
            try:
                s = la.analyse_rgb(np.asarray(v.convert("RGB")))["faceShape"]
            except la.MeasureError:
                s = None
            total += 1
            same += s == base["faceShape"]
            row.append(f"{name} {s}")
        print(f"  {p.name[:34]:34} {base['faceShape']:8} {base['ratios']} | " + " | ".join(row))
    print(f"shape: same shape {same}/{total}")


if __name__ == "__main__":
    cmd = sys.argv[1]
    {"tone": lambda: tone(sys.argv[2], sys.argv[3]), "light": lambda: light(sys.argv[2]), "shape": lambda: shape(sys.argv[2])}[cmd]()
