"""Phase 5: accessory parts and anchor points, drawn for checking by eye, plus structural checks.

  python eval_anchors.py dev 6      # 6 photos per type → montages in eval_data/myntra_acc/anchors-<split>-<type>.png

The true type is passed in, so this checks the cut-out and anchors, not the type guess.
"""
import base64
import io
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from fitverse_api import accessory as acc

KIND = {"Sunglasses": "glasses", "Earrings": "earrings", "Necklace and Chains": "necklace", "Pendant": "pendant",
        "Watches": "watch", "Ring": "ring", "Bangle": "bangle", "Bracelet": "bangle", "Jewellery Set": "set"}


def img_of(part):
    return Image.open(io.BytesIO(base64.b64decode(part["image"].split(",", 1)[1]))).convert("RGBA")


def draw(part):
    im = img_of(part)
    bg = Image.new("RGBA", im.size, (235, 235, 235, 255))
    bg.alpha_composite(im)
    d = ImageDraw.Draw(bg)
    w, h = im.size
    a = part["anchors"]
    r = max(3, w // 40)
    for key, col in (("lensL", "red"), ("lensR", "blue"), ("hook", "red"), ("endL", "red"), ("endR", "blue"),
                     ("bottom", "green"), ("dial", "red"), ("centre", "red")):
        if key in a:
            x, y = a[key][0] * w, a[key][1] * h
            d.ellipse([x - r, y - r, x + r, y + r], outline=col, width=max(2, r // 2))
    if "bridgeX" in a:
        d.line([a["bridgeX"] * w, 0, a["bridgeX"] * w, h], fill="orange", width=2)
    if "dialW" in a:
        y = a["dial"][1] * h
        d.line([w / 2 - a["dialW"] * w / 2, y, w / 2 + a["dialW"] * w / 2, y], fill="red", width=2)
    return bg


def main(split="dev", n=6):
    root = Path(__file__).parent / "eval_data" / "myntra_acc" / split
    items = json.loads((root / "labels.json").read_text())
    by = {}
    for it in items:
        by.setdefault(it["articleType"], []).append(it)
    checks = {"earring pairs found": [0, 0], "set: necklace + 2 earrings": [0, 0], "glasses front view (symmetry ≥ 0.8)": [0, 0],
              "necklace ends far apart": [0, 0]}
    for t, its in by.items():
        tiles = []
        for it in its[:n]:
            r = acc.process((root / it["file"]).read_bytes(), KIND[t])
            roles = [p["role"] for p in r["parts"]]
            if t == "Earrings":
                checks["earring pairs found"][1] += 1
                checks["earring pairs found"][0] += roles.count("earring") == 2
            if t == "Jewellery Set":
                checks["set: necklace + 2 earrings"][1] += 1
                checks["set: necklace + 2 earrings"][0] += roles == ["necklace", "earring", "earring"]
            if t == "Sunglasses":
                checks["glasses front view (symmetry ≥ 0.8)"][1] += 1
                checks["glasses front view (symmetry ≥ 0.8)"][0] += r["parts"][0]["anchors"]["symmetry"] >= 0.8
            if t == "Necklace and Chains":
                a = r["parts"][0]["anchors"]
                checks["necklace ends far apart"][1] += 1
                checks["necklace ends far apart"][0] += (a["endR"][0] - a["endL"][0]) > 0.5
            for p in r["parts"]:
                tiles.append(draw(p))
        if not tiles:
            continue
        S = 180
        cols = 8
        rows = (len(tiles) + cols - 1) // cols
        m = Image.new("RGB", (cols * S, rows * S), "white")
        for i, tl in enumerate(tiles):
            tl.thumbnail((S - 6, S - 6))
            m.paste(tl.convert("RGB"), ((i % cols) * S + 3, (i // cols) * S + 3))
        out = root.parent / f"anchors-{split}-{KIND[t]}-{t.split()[0].lower()}.png"
        m.save(out)
        print("saved", out.name, len(tiles), "parts")
    for k, (a, b) in checks.items():
        print(f"{k}: {a}/{b}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "dev", int(sys.argv[2]) if len(sys.argv) > 2 else 6)
