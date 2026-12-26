"""Cache the expensive per-photo model outputs (FashionCLIP embedding, cut-out mask, pose) for
eval_data/myntra/<split>, so tagging rules can be tuned and re-scored in seconds.

  python eval_cache.py dev
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

from fitverse_api import wardrobe_tagger as wt
from fitverse_api.measure.garment import cutout_alpha

split = sys.argv[1] if len(sys.argv) > 1 else "dev"
root = Path(__file__).parent / "eval_data" / "myntra" / split
out = root / "cache"
out.mkdir(exist_ok=True)
items = json.loads((root / "labels.json").read_text())
for n, it in enumerate(items):
    f = out / (it["file"] + ".npz")
    if f.exists():
        continue
    img = Image.open(root / it["file"]).convert("RGB")
    rgb = np.asarray(img)
    emb = wt.image_embedding(img)
    alpha = cutout_alpha(img, "fast")
    pose = wt.find_person(rgb)
    np.savez_compressed(f, emb=emb, alpha=alpha, lm=pose.lm if pose is not None else np.zeros((0, 3)))
    if n % 50 == 0:
        print(split, n, flush=True)
print("done", split)
