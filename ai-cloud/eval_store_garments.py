"""Scores the Store garments test from web/e2e/store-garments-eval.spec.ts's output.

For every photo × store garment the clothes parser (SCHP, the engine's own) reads the original photo
and the final Trial Room picture, inside and outside the cloth's drawn shape:

  looks like clothing  share of the drawn cloth the parser reads as top, dress, skirt or scarf
  someone else         share of the drawn cloth read as face, hair or bare skin where the shopper's
                       own photo had none there: a model's head, arms or neck carried along with
                       the garment (the shopper's own hands in front of the cloth don't count)
  old clothes showing  as in eval_old_clothes.py: the shopper's own top (and dress/skirt under a long
                       garment) still showing outside the new garment, share of the person
  covered / spill      the Trial Room's own numbers (alignStats): how much of the torso the cloth
                       covers, and how much of the cloth falls off the body

Run with the engine's Python:  venv-fashn\\Scripts\\python ai-cloud\\eval_store_garments.py <EVAL_OUT> [json out] [extra photo ...]
"""

import json
import sys
from pathlib import Path

import cv2
import numpy as np

from eval_old_clothes import find_photo, old_of
from fashn_human_parser import FashnHumanParser

FACE, HAIR, TOP, DRESS, SKIRT, SCARF, ARMS, HANDS, LEGS, TORSO = 1, 2, 3, 4, 5, 10, 12, 13, 14, 16
CLOTHING = [TOP, DRESS, SKIRT, SCARF]
SOMEONE = [FACE, HAIR, ARMS, HANDS, LEGS, TORSO]
LONG = {"kurta-on-dress-form", "model-saree", "model-red-dress", "model-sweater-dress-no-face"}


def main():
    out = Path(sys.argv[1])
    dest = sys.argv[2] if len(sys.argv) > 2 else None
    extra = sys.argv[3:]
    data = json.load(open(out / "store.json"))
    cuts = data["cuts"]
    meta = {(Path(r["photo"]).stem, r["garment"]): r for r in data["rows"]}
    parser = FashnHumanParser()
    rows = []
    for ap in sorted(out.glob("*.alpha.png")):
        stem = ap.name[: -len(".alpha.png")]
        photo, garment = stem.split("--")
        fin = cv2.imread(str(out / f"{stem}.final.png"))
        h, w = fin.shape[:2]
        orig = cv2.resize(cv2.imread(str(find_photo(photo, extra))), (w, h), interpolation=cv2.INTER_AREA)
        cloth = cv2.imread(str(ap), cv2.IMREAD_UNCHANGED)[..., 3] > 127
        if cloth.sum() < 100:
            continue
        inside = cv2.erode(cloth.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0  # the cloth's soft edge doesn't count
        outside = ~(cv2.dilate(cloth.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0)
        sb = parser.predict(cv2.cvtColor(orig, cv2.COLOR_BGR2RGB))
        sa = parser.predict(cv2.cvtColor(fin, cv2.COLOR_BGR2RGB))
        n = max(1, int(inside.sum()))
        clothing = int((np.isin(sa, CLOTHING) & inside).sum()) / n
        own = cv2.dilate(np.isin(sb, SOMEONE).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
        someone = int((np.isin(sa, SOMEONE) & inside & ~own).sum()) / n
        face = int(((sa == FACE) & inside & ~own).sum()) / n
        person = max(1, int((sb != 0).sum()))
        long = garment in LONG or (cuts.get(garment) or {}).get("kind") == "dress"
        before = int((old_of(sb, long, cloth) & outside).sum()) / person
        after = int((old_of(sa, long, cloth) & outside).sum()) / person
        m = meta.get((photo, garment), {})
        al = m.get("align") or {}
        cut = cuts.get(garment) or {}
        rows.append({"photo": "shopper photo" if extra and photo in {Path(e).stem for e in extra} else photo,
                     "garment": garment, "picture": "model photo" if garment.startswith("model-") else "garment only",
                     "worn": bool(cut.get("worn")), "filled": cut.get("filled"), "clean": m.get("clean"),
                     "clothing": round(clothing, 4), "someone": round(someone, 4), "face": round(face, 4),
                     "old_before": round(before, 4), "old_after": round(after, 4),
                     "covered": al.get("covered"), "spill": al.get("spill")})
        r = rows[-1]
        print(f"{photo:22s} {garment:28s} clothing {clothing:6.1%}  someone {someone:6.1%} (face {face:5.1%})  "
              f"old {before:5.1%}->{after:5.1%}  covered {r['covered']}  spill {r['spill']}")

    def stats(rs):
        if not rs:
            return {}
        f = lambda k: np.array([r[k] for r in rs if r[k] is not None], float)
        return {
            "pairs": len(rs),
            "clothing_mean": round(float(f("clothing").mean()), 3),
            "someone_mean": round(float(f("someone").mean()), 4),
            "pairs_with_a_face": int((f("face") > 0.005).sum()),
            "pairs_someone_over_5pct": int((f("someone") > 0.05).sum()),
            "old_after_mean": round(float(f("old_after").mean()), 4),
            "covered_mean": round(float(f("covered").mean()), 3) if f("covered").size else None,
            "spill_mean": round(float(f("spill").mean()), 3) if f("spill").size else None,
        }
    summary = {"all": stats(rows),
               "garment only": stats([r for r in rows if r["picture"] == "garment only"]),
               "model photo": stats([r for r in rows if r["picture"] == "model photo"]),
               "by garment": {g: stats([r for r in rows if r["garment"] == g]) for g in sorted({r["garment"] for r in rows})},
               "cuts": cuts}
    print(json.dumps({k: v for k, v in summary.items() if k != "by garment"}, indent=1))
    if dest:
        json.dump({"summary": summary, "rows": rows}, open(dest, "w"), indent=1)


if __name__ == "__main__":
    main()
