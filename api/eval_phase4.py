"""Phase 4 · Wardrobe & Occasions: accuracy and precision.

  python eval_cache.py test      # once: model outputs for the held-out photos
  python eval_phase4.py [test]

A. Auto-tagging on labelled Myntra product photos (held-out test split, never tuned on).
B. Person-photo detection (privacy): worn photos must not be stored as pictures.
C. Occasion Planner precision on real photos: wardrobes are built from the test photos with
   the *auto* tags; every suggested outfit is then re-checked against the photos' *true*
   labels. Precision = share of suggestions that really pass the dress code. Baseline: random
   outfits from the same wardrobes.
D. Packing lists: every day covered, pieces packed vs one outfit per day.
E. Upload speed (cut-out + tagging) on CPU.
"""

from __future__ import annotations

import io
import json
import random
import sys
import time
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

import numpy as np
from PIL import Image

from eval_tagger import CAT, COL, STYLE
from fitverse_api import planner
from fitverse_api import wardrobe_tagger as wt
from fitverse_api.measure.geometry import Pose

SPLIT = sys.argv[1] if len(sys.argv) > 1 else "test"
ROOT = Path(__file__).parent / "eval_data" / "myntra" / SPLIT
TRUE_STYLE = {"Casual": "casual", "Formal": "formal", "Ethnic": "ethnic", "Sports": "sports", "Party": "party",
              "Smart Casual": "casual", "Travel": "casual"}
TODAY = date(2026, 12, 1)


def load():
    rows = []
    for it in json.loads((ROOT / "labels.json").read_text()):
        f = ROOT / "cache" / (it["file"] + ".npz")
        if it["articleType"] not in CAT or not f.exists():
            continue
        z = np.load(f)
        rgb = np.asarray(Image.open(ROOT / it["file"]).convert("RGB"))
        pose = Pose(z["lm"]) if len(z["lm"]) else None
        tags = wt.tag_from(z["emb"], rgb, z["alpha"], pose)
        rows.append((it, tags, rgb, z["alpha"], pose))
    return rows


def part_a(rows):
    n = len(rows)
    cat = kind = 0
    col_n = col_ok = col_exact = 0
    sty_n = sty_ok = 0
    per_type = defaultdict(lambda: [0, 0])
    conf = []
    confusion = Counter()
    for it, t, *_ in rows:
        want = CAT[it["articleType"]]
        ok = t["category"] in want
        cat += ok
        kind += t["kind"] == wt.CATEGORIES[want[0]][1]
        per_type[it["articleType"]][0] += ok
        per_type[it["articleType"]][1] += 1
        conf.append((t["confidence"]["category"], ok))
        if not ok:
            confusion[(it["articleType"], t["category"])] += 1
        if it["baseColour"] in COL:
            col_n += 1
            col_ok += t["colors"][0]["name"] in COL[it["baseColour"]]
            col_exact += t["colors"][0]["name"] == COL[it["baseColour"]][0]
        if it["usage"] in STYLE:
            sty_n += 1
            sty_ok += t["style"] in STYLE[it["usage"]]
    print(f"\nA. Auto-tagging, {n} held-out photos, {len(per_type)} garment types")
    print(f"   category {cat / n:.1%}   kind (top/bottom/one-piece/layer/footwear/accessory) {kind / n:.1%}")
    print(f"   main colour: same colour {col_ok / col_n:.1%}, exact name {col_exact / col_n:.1%} (n={col_n})")
    print(f"   style {sty_ok / sty_n:.1%} (n={sty_n})")
    for thr in (0.5, 0.7, 0.9):
        sel = [ok for c, ok in conf if c >= thr]
        print(f"   category confidence >= {thr}: precision {np.mean(sel):.1%} on {len(sel) / n:.0%} of photos "
              f"(the rest are shown to the shopper to confirm)")
    worst = sorted(per_type.items(), key=lambda kv: kv[1][0] / kv[1][1])[:8]
    print("   weakest types:", ", ".join(f"{k} {a}/{b}" for k, (a, b) in worst))
    print("   top confusions:", confusion.most_common(8))
    return {"category": cat / n, "kind": kind / n, "colour": col_ok / col_n, "style": sty_ok / sty_n}


def part_b(rows):
    worn = flat = worn_hit = flat_hit = 0
    for it, t, rgb, alpha, pose in rows:
        person = wt.has_person(rgb, alpha, pose)
        if it["articleType"] in ("Casual Shoes", "Formal Shoes", "Sports Shoes", "Heels", "Flats", "Sandals", "Flip Flops"):
            flat += 1
            flat_hit += person
        elif it["articleType"] not in ("Stoles", "Scarves", "Dupatta"):
            worn += 1
            worn_hit += person
    print(f"\nB. Person photos (privacy)")
    print(f"   clothing photos worn by a model flagged as 'person': {worn_hit}/{worn} = {worn_hit / max(1, worn):.1%} "
          f"(these keep tags only; no picture stored)")
    print(f"   footwear product photos flagged (no person; picture dropped needlessly): {flat_hit}/{flat} = {flat_hit / max(1, flat):.1%}")
    return {"worn_recall": worn_hit / max(1, worn), "footwear_fp": flat_hit / max(1, flat)}


def truth(it, i):
    c = CAT[it["articleType"]][0]
    col = COL.get(it["baseColour"], ["multi"])[0]
    return {"id": i, "category": c, "kind": wt.CATEGORIES[c][1], "style": TRUE_STYLE.get(it["usage"], "casual"),
            "pattern": "solid", "colors": [{"name": col, "hex": "#000000", "share": 1}] if col in wt.PALETTE else [],
            "lastWornAt": None, "wearCount": 0}


def valid(items, occ):
    """Does this outfit (true labels) really pass the dress code?"""
    code = planner.OCCASIONS[occ]
    kinds = [i["kind"] for i in items]
    complete = "one_piece" in kinds or ("top" in kinds and "bottom" in kinds)
    if not complete or not all(planner.item_allowed(i, code) for i in items):
        return False
    lead = next((i for i in items if i["kind"] in ("one_piece", "top")), None)
    return not (lead and lead["colors"] and lead["colors"][0]["name"] in code.avoid_main)


def part_c(rows, trials=300, size=30):
    rng = random.Random(4)
    stats = {o: [0, 0, 0, 0, 0, 0] for o in planner.OCCASIONS}  # sugg, valid, rand, rand_valid, cases_possible, cases_found
    for _ in range(trials):
        pick = rng.sample(range(len(rows)), size)
        pred = []
        true = {}
        for i in pick:
            it, t, *_ = rows[i]
            pred.append({"id": i, "category": t["category"], "kind": t["kind"], "style": t["style"], "pattern": t["pattern"],
                         "colors": t["colors"], "lastWornAt": None, "wearCount": 0})
            true[i] = truth(it, i)
        for occ in planner.OCCASIONS:
            s = stats[occ]
            outs = planner.suggest(pred, occ, TODAY, n=5)
            for o in outs:
                s[0] += 1
                s[1] += valid([true[i] for i in o.ids], occ)
            # random baseline: a random top + bottom (or one-piece), same count
            tops = [i for i in pick if true[i]["kind"] in ("top",)]
            pool = [[i] for i in pick if pred[pick.index(i)]["kind"] == "one_piece"] + \
                   [[a, b] for a in pick for b in pick if pred[pick.index(a)]["kind"] == "top" and pred[pick.index(b)]["kind"] == "bottom"]
            for o in rng.sample(pool, min(len(pool), max(1, len(outs)))) if pool else []:
                s[2] += 1
                s[3] += valid([true[i] for i in o], occ)
            # recall: if a valid outfit exists by the true labels, did we suggest anything?
            if planner.suggest(list(true.values()), occ, TODAY, n=1):
                s[4] += 1
                s[5] += bool(outs)
    print(f"\nC. Occasion Planner on real photos ({trials} wardrobes of {size} auto-tagged pieces each)")
    print("   occasion      precision (auto tags, checked on true labels) | random outfits | found when possible")
    tot = [0] * 6
    for occ, s in stats.items():
        tot = [a + b for a, b in zip(tot, s)]
        print(f"   {occ:<12}  {s[1] / max(1, s[0]):>6.1%} of {s[0]:<5}                             | {s[3] / max(1, s[2]):>6.1%}        | {s[5] / max(1, s[4]):.1%}")
    print(f"   ALL           {tot[1] / tot[0]:>6.1%} of {tot[0]:<5}                             | {tot[3] / max(1, tot[2]):>6.1%}        | {tot[5] / max(1, tot[4]):.1%}")
    return {"precision": tot[1] / tot[0], "random": tot[3] / max(1, tot[2]), "recall": tot[5] / max(1, tot[4])}


def part_d(rows, trials=150, size=40):
    rng = random.Random(9)
    covered = days_total = packed = naive = valid_days = 0
    for _ in range(trials):
        pick = rng.sample(range(len(rows)), size)
        items, true = [], {}
        for i in pick:
            it, t, *_ = rows[i]
            items.append({"id": i, "category": t["category"], "kind": t["kind"], "style": t["style"], "pattern": t["pattern"],
                          "colors": t["colors"], "lastWornAt": None, "wearCount": 0})
            true[i] = truth(it, i)
        n = rng.randint(3, 7)
        days = ["travel"] * n
        for _ in range(rng.randint(0, 2)):
            days[rng.randrange(n)] = rng.choice(["wedding", "temple", "office", "party"])
        res = planner.pack(items, days, TODAY)
        for d in res["days"]:
            days_total += 1
            if d["itemIds"]:
                covered += 1
                valid_days += valid([true[i] for i in d["itemIds"]], d["occasion"])
        packed += len(res["packed"])
        naive += res["naive"]
    print(f"\nD. Packing lists ({trials} trips of 3–7 days, 0–2 special days, wardrobes of {size})")
    print(f"   days with an outfit {covered / days_total:.1%}; those outfits valid on true labels {valid_days / max(1, covered):.1%}")
    print(f"   pieces packed {packed / trials:.1f} per trip vs {naive / trials:.1f} for one outfit + shoes per day "
          f"({1 - packed / naive:.0%} fewer)")
    return {"coverage": covered / days_total, "valid": valid_days / max(1, covered), "saving": 1 - packed / naive}


def part_e():
    from fitverse_api.measure.garment import cutout_alpha
    fx = Path(__file__).resolve().parents[1] / "web" / "e2e" / "fixtures"
    times = []
    for f in ["garment-shirt.jpg", "garment-trousers.jpg", "garment-jacket-nosleeves.jpg"] * 2:
        t0 = time.time()
        img = Image.open(io.BytesIO((fx / f).read_bytes())).convert("RGB")
        a = cutout_alpha(img, "fast")
        rgb = np.asarray(img)
        pose = wt.find_person(rgb)
        wt.has_person(rgb, a, pose)
        wt.tag(img, alpha=a, pose=pose)
        times.append(time.time() - t0)
    print(f"\nE. Upload → cut-out + person check + tags: median {np.median(times[1:]):.2f} s on CPU (first {times[0]:.1f} s loads models)")


if __name__ == "__main__":
    rows = load()
    print(f"{len(rows)} photos in '{SPLIT}'")
    part_a(rows)
    part_b(rows)
    part_c(rows)
    part_d(rows)
    part_e()
