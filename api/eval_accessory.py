"""Phase 5 accessory-type accuracy on labelled Myntra photos (eval_data/myntra_acc/<split>).

  python eval_accessory.py dev | test
"""
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image

from fitverse_api import accessory as acc
from fitverse_api import wardrobe_tagger as wt

TRUE = {"Sunglasses": ["glasses"], "Earrings": ["earrings"], "Necklace and Chains": ["necklace", "pendant"],
        "Pendant": ["pendant", "necklace"], "Watches": ["watch"], "Ring": ["ring"], "Bangle": ["bangle"],
        "Bracelet": ["bangle"], "Jewellery Set": ["set"]}


def embeddings(split):
    root = Path(__file__).parent / "eval_data" / "myntra_acc" / split
    items = json.loads((root / "labels.json").read_text())
    cache = root / "emb.npy"
    if cache.exists():
        E = np.load(cache)
    else:
        E = np.stack([wt.image_embedding(Image.open(root / it["file"]).convert("RGB")) for it in items])
        np.save(cache, E)
    return items, E


def score(split, kinds=None):
    items, E = embeddings(split)
    kinds = kinds or {k: v[1] for k, v in acc.KINDS.items()}
    ok = 0
    conf = Counter()
    per = Counter(); per_ok = Counter()
    probs = []
    for it, e in zip(items, E):
        p = wt._classify(e, kinds)
        k = max(p, key=p.get)
        good = k in TRUE[it["articleType"]]
        ok += good
        per[it["articleType"]] += 1; per_ok[it["articleType"]] += good
        probs.append((p[k], good))
        if not good:
            conf[(it["articleType"], k)] += 1
    n = len(items)
    print(f"{split}: {ok}/{n} = {ok / n:.1%}")
    print("  per type:", {t: f"{per_ok[t]}/{per[t]}" for t in per})
    print("  confusions:", conf.most_common(8))
    for thr in (0.5, 0.8):
        sel = [g for c, g in probs if c >= thr]
        print(f"  confidence >= {thr}: precision {np.mean(sel):.1%} on {len(sel) / n:.0%}")
    return ok / n


if __name__ == "__main__":
    score(sys.argv[1] if len(sys.argv) > 1 else "dev")
