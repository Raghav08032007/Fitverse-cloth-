"""Scores Old clothes away from web/e2e/old-clothes-eval.spec.ts's output.

For every photo × garment the clothes parser (SCHP, the engine's own) reads the original photo and
the final Trial Room picture. Outside the new garment (its drawn shape, grown 3 px so its soft edge
doesn't count), how much of the person is still the old clothes that the garment should replace?

  old clothes = top and scarf for a top; top, dress, scarf and skirt for a dress or kurta
                (trousers stay by design, and a dress below a new top's hem reads as a skirt)
  share       = old-clothes pixels outside the garment ÷ person pixels in the photo

Run with the engine's Python:  venv-fashn\\Scripts\\python ai-cloud\\eval_old_clothes.py <EVAL_OUT> [json out] [extra photo ...]
"""

import json
import os
import sys
from pathlib import Path

import cv2
import numpy as np

from fashn_human_parser import FashnHumanParser

FIX = Path(__file__).resolve().parents[1] / "web" / "e2e" / "fixtures"
TOP, DRESS, SKIRT, SCARF, ARMS = 3, 4, 5, 10, 12
LONG = {"Marigold-kurta", "Polka-dress"}


def find_photo(stem: str, extra: list[str]) -> Path:
    for p in [FIX / f"{stem}.jpg", FIX / "poses" / f"{stem}.jpg", *map(Path, extra)]:
        if p.exists() and p.stem == stem:
            return p
    raise FileNotFoundError(stem)


def old_of(seg: np.ndarray, long: bool, keep: np.ndarray) -> np.ndarray:
    if long:
        return np.isin(seg, [TOP, DRESS, SCARF, SKIRT])
    old = np.isin(seg, [TOP, SCARF])
    rows = np.nonzero(keep.any(1))[0]
    if rows.size:
        dress = seg == DRESS
        dress[rows.max():] = False
        old |= dress
    return old


def main():
    out = Path(sys.argv[1])
    dest = sys.argv[2] if len(sys.argv) > 2 else None
    extra = sys.argv[3:]
    parser = FashnHumanParser()
    states = {(Path(r["photo"]).stem, r["garment"].replace(" ", "-")): r["state"] for r in json.load(open(out / "clean.json"))}
    rows = []
    for ap in sorted(out.glob("*.alpha.png")):
        stem = ap.name[: -len(".alpha.png")]
        photo, garment = stem.split("--")
        fin = cv2.imread(str(out / f"{stem}.final.png"))
        h, w = fin.shape[:2]
        orig = cv2.resize(cv2.imread(str(find_photo(photo, extra))), (w, h), interpolation=cv2.INTER_AREA)
        keep = cv2.imread(str(ap), cv2.IMREAD_UNCHANGED)[..., 3] > 127
        outside = ~(cv2.dilate(keep.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0)
        sb = parser.predict(cv2.cvtColor(orig, cv2.COLOR_BGR2RGB))
        sa = parser.predict(cv2.cvtColor(fin, cv2.COLOR_BGR2RGB))
        person = max(1, int((sb != 0).sum()))
        long = garment in LONG
        before = int((old_of(sb, long, keep) & outside).sum()) / person
        after = int((old_of(sa, long, keep) & outside).sum()) / person
        changed = (np.abs(orig.astype(np.int16) - fin.astype(np.int16)).max(2) > 24) & outside
        skin = int(((sa == ARMS) & changed).sum()) / person
        rows.append({"photo": photo if not extra or photo not in {Path(e).stem for e in extra} else "shopper photo",
                     "garment": garment, "state": states.get((photo, garment), "?"),
                     "before": round(before, 4), "after": round(after, 4), "skin_added": round(skin, 4)})
        print(f"{photo:24s} {garment:24s} {rows[-1]['state']:6s} old clothes showing {before:6.1%} -> {after:6.1%}   skin added {skin:5.1%}")
    b = np.array([r["before"] for r in rows]); a = np.array([r["after"] for r in rows])
    seen = b >= 0.005
    summary = {
        "pairs": len(rows),
        "answered": {s: sum(r["state"] == s for r in rows) for s in ("ready", "none", "asked")},
        "pairs_with_old_clothes_showing": int(seen.sum()),
        "mean_before": round(float(b[seen].mean()), 4) if seen.any() else 0,
        "mean_after": round(float(a[seen].mean()), 4) if seen.any() else 0,
        "removed_share_of_old": round(float(1 - a[seen].sum() / max(1e-9, b[seen].sum())), 3) if seen.any() else 0,
        "pairs_below_1pct_after": int((a[seen] < 0.01).sum()),
        "pairs_worse": int((a > b + 0.002).sum()),
    }
    print(json.dumps(summary, indent=1))
    if dest:
        json.dump({"summary": summary, "rows": rows}, open(dest, "w"), indent=1)


if __name__ == "__main__":
    main()
