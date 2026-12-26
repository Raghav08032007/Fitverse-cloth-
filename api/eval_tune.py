"""Fast re-scoring of tagging rules on cached model outputs (see eval_cache.py). Dev split only."""
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image

from eval_tagger import CAT, COL, STYLE
from fitverse_api import wardrobe_tagger as wt
from fitverse_api.measure.geometry import Pose

split = sys.argv[1] if len(sys.argv) > 1 else "dev"
root = Path(__file__).parent / "eval_data" / "myntra" / split
items = [it for it in json.loads((root / "labels.json").read_text()) if (root / "cache" / (it["file"] + ".npz")).exists()]
print(len(items), "cached photos")

COLOUR_PHRASES = {c: [c] for c in wt.PALETTE}


def run(colour_mode: str):
    n = cat_ok = kind_ok = col_n = col_ok = sty_ok = 0
    conf = Counter()
    for it in items:
        z = np.load(root / "cache" / (it["file"] + ".npz"))
        emb, alpha, lm = z["emb"], z["alpha"], z["lm"]
        pose = Pose(lm) if len(lm) else None
        cat_p = wt._classify(emb, {k: v[3] for k, v in wt.CATEGORIES.items()})
        cat = max(cat_p, key=cat_p.get)
        want = CAT[it["articleType"]]
        n += 1
        cat_ok += cat in want
        kind_ok += wt.CATEGORIES[cat][1] == wt.CATEGORIES[want[0]][1]
        if cat not in want:
            conf[(it["articleType"], cat)] += 1
        label = wt.CATEGORIES[cat][3][0]
        if it["baseColour"] in COL:
            col_n += 1
            if colour_mode == "pixel":
                rgb = np.asarray(Image.open(root / it["file"]).convert("RGB"))
                name = wt.colours(rgb, wt._garment_region(rgb, alpha, wt.CATEGORIES[cat][1], pose))[0]["name"]
            elif colour_mode == "clip":
                p = wt._classify(emb, {c: [f"{c} {label}"] for c in wt.PALETTE})
                name = max(p, key=p.get)
            col_ok += name in COL[it["baseColour"]]
        sty_p = wt._classify(emb, wt.STYLES, template="{}")
        pat_p = wt._classify(emb, {k: [f"{p} {label}" for p in v] for k, v in wt.PATTERNS.items()})
        sty_ok += wt._style(cat, sty_p, max(pat_p, key=pat_p.get)) in STYLE.get(it["usage"], [])
    print(f"[{colour_mode}] category {cat_ok/n:.1%} kind {kind_ok/n:.1%} colour {col_ok/max(1,col_n):.1%} style {sty_ok/n:.1%}")
    return conf


if __name__ == "__main__":
    for mode in sys.argv[2:] or ["clip", "pixel"]:
        conf = run(mode)
    print(conf.most_common(15))
