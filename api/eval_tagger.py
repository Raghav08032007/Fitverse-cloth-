"""My Wardrobe auto-tag accuracy on labelled Myntra product photos (eval_data/myntra/<split>).

  python eval_tagger.py dev      # tune on this
  python eval_tagger.py test     # report this (never tuned on)

The photos are fetched by the download script in docs/phase-4-report.md and are not shipped.
"""

from __future__ import annotations

import json
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from PIL import Image

from fitverse_api import wardrobe_tagger as wt

# Dataset articleType → accepted FitVerse categories (first is the exact match).
CAT = {
    "Tshirts": ["tshirt"], "Shirts": ["shirt"], "Tops": ["top", "kurti"], "Kurtas": ["kurta", "kurti"],
    "Kurtis": ["kurti", "kurta", "top"], "Tunics": ["top", "kurti"], "Dresses": ["dress"], "Sarees": ["saree"],
    "Kurta Sets": ["kurta_set"], "Lehenga Choli": ["lehenga"], "Jeans": ["jeans"], "Trousers": ["trousers"],
    "Track Pants": ["track_pants"], "Shorts": ["shorts"], "Skirts": ["skirt"], "Leggings": ["leggings"],
    "Capris": ["leggings", "trousers"], "Patiala": ["salwar"], "Churidar": ["salwar", "leggings"],
    "Salwar": ["salwar"], "Palazzos": ["palazzo"], "Sweatshirts": ["sweatshirt"], "Sweaters": ["sweater"],
    "Jackets": ["jacket"], "Blazers": ["blazer"], "Nehru Jackets": ["nehru_jacket"], "Waistcoat": ["nehru_jacket"],
    "Shrug": ["shrug"], "Dupatta": ["dupatta", "stole"], "Stoles": ["stole", "dupatta"], "Scarves": ["stole"],
    "Casual Shoes": ["casual_shoes"], "Formal Shoes": ["formal_shoes"], "Sports Shoes": ["sports_shoes", "casual_shoes"],
    "Heels": ["heels"], "Flats": ["flats"], "Sandals": ["sandals"], "Flip Flops": ["flip_flops"],
    "Jumpsuit": ["jumpsuit"], "Salwar and Dupatta": ["salwar"],
}
# Dataset baseColour → accepted palette names (first = exact).
COL = {
    "Black": ["black", "charcoal"], "White": ["white", "off-white", "silver"], "Blue": ["blue", "sky blue", "light blue", "navy", "turquoise"],
    "Brown": ["brown", "tan", "rust"], "Grey": ["grey", "charcoal", "silver"], "Red": ["red", "maroon", "magenta"],
    "Green": ["green", "olive", "teal", "mint"], "Pink": ["pink", "light pink", "magenta", "peach"], "Navy Blue": ["navy", "blue"],
    "Purple": ["purple", "lavender", "magenta"], "Silver": ["silver", "grey"], "Yellow": ["yellow", "mustard", "gold"],
    "Beige": ["beige", "cream", "khaki", "tan", "off-white"], "Gold": ["gold", "mustard", "yellow"], "Maroon": ["maroon", "red"],
    "Orange": ["orange", "rust", "peach"], "Olive": ["olive", "green", "khaki"], "Cream": ["cream", "off-white", "beige", "white"],
    "Charcoal": ["charcoal", "grey", "black"], "Peach": ["peach", "pink", "orange"], "Off White": ["off-white", "cream", "white"],
    "Lavender": ["lavender", "purple"], "Grey Melange": ["grey", "charcoal", "silver"], "Khaki": ["khaki", "beige", "olive", "tan"],
    "Magenta": ["magenta", "pink", "purple"], "Teal": ["teal", "turquoise", "green", "blue"], "Tan": ["tan", "brown", "beige", "khaki"],
    "Mustard": ["mustard", "yellow", "gold"], "Turquoise Blue": ["turquoise", "teal", "sky blue", "blue"],
    "Rust": ["rust", "orange", "brown", "red"], "Burgundy": ["maroon", "red"], "Skin": ["peach", "beige", "pink"],
    "Nude": ["peach", "beige", "pink"], "Mauve": ["lavender", "pink", "purple"], "Sea Green": ["green", "teal", "mint"],
    "Rose": ["pink", "red"], "Steel": ["grey", "silver"], "Coffee Brown": ["brown"], "Mushroom Brown": ["brown", "tan", "khaki"],
    "Taupe": ["khaki", "brown", "grey", "beige"], "Lime Green": ["green", "yellow"], "Fluorescent Green": ["green", "yellow"],
    "Bronze": ["brown", "gold", "rust"], "Copper": ["rust", "brown", "orange"],
}
STYLE = {"Casual": ["casual"], "Formal": ["formal"], "Ethnic": ["ethnic", "festive"], "Sports": ["sports"],
         "Party": ["party", "festive"], "Smart Casual": ["casual", "formal"], "Travel": ["casual"]}


def main(split: str):
    root = Path(__file__).parent / "eval_data" / "myntra" / split
    items = json.loads((root / "labels.json").read_text())
    per_type = defaultdict(lambda: [0, 0])
    conf_rows = []
    n = cat_ok = kind_ok = col_n = col_ok = col_exact = sty_n = sty_ok = 0
    confusion = Counter()
    t0 = time.time()
    for it in items:
        if it["articleType"] not in CAT:
            continue
        img = Image.open(root / it["file"]).convert("RGB")
        r = wt.tag(img)
        want = CAT[it["articleType"]]
        ok = r["category"] in want
        n += 1
        cat_ok += ok
        kind_ok += wt.CATEGORIES[r["category"]][1] == wt.CATEGORIES[want[0]][1]
        per_type[it["articleType"]][0] += ok
        per_type[it["articleType"]][1] += 1
        conf_rows.append((r["confidence"]["category"], ok))
        if not ok:
            confusion[(it["articleType"], r["category"])] += 1
        if it["baseColour"] in COL:
            col_n += 1
            main_col = r["colors"][0]["name"]
            col_ok += main_col in COL[it["baseColour"]]
            col_exact += main_col == COL[it["baseColour"]][0]
        if it["usage"] in STYLE:
            sty_n += 1
            sty_ok += r["style"] in STYLE[it["usage"]]
    dt = time.time() - t0
    print(f"{split}: {n} photos, {dt / max(1, n):.2f} s each")
    print(f"category {cat_ok / n:.1%}   kind (top/bottom/…) {kind_ok / n:.1%}")
    print(f"main colour (family) {col_ok / col_n:.1%}   exact name {col_exact / col_n:.1%}   (n={col_n})")
    print(f"style {sty_ok / sty_n:.1%} (n={sty_n})")
    conf_rows.sort(key=lambda x: -x[0])
    for thr in (0.3, 0.5, 0.7, 0.9):
        sel = [ok for c, ok in conf_rows if c >= thr]
        if sel:
            print(f"  confidence >= {thr}: precision {np.mean(sel):.1%}, coverage {len(sel) / n:.1%}")
    print("per type:", {t: f"{a}/{b}" for t, (a, b) in sorted(per_type.items())})
    print("top confusions:", confusion.most_common(12))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "dev")
