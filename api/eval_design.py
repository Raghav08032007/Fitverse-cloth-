"""Phase 7 · Describe it: accuracy of sentence → design settings.

Each phrase is labelled with the settings a person would expect (only the ones it mentions).
DEV phrases were used while writing the parser; HELD_OUT phrases were written and labelled
before the parser was run on them, and the parser was not changed for them.

    python eval_design.py            # both sets, per-field precision and recall
"""

from __future__ import annotations

import sys

from fitverse_api.design_spec import describe
from fitverse_api.wardrobe_tagger import PALETTE

C = {k: v[0] for k, v in PALETTE.items()}

DEV = [
    ("short kurta, boat neck, elbow sleeves, indigo block print", dict(template="kurti", neckline="boat", sleeve=0.5, color=C["navy"], print="buta")),
    ("white buta on maroon silk anarkali with gold border, full sleeves", dict(template="kurta", silhouette="flared", fabric="silk", sleeve=1.0, color=C["maroon"], print="buta", printColor=C["white"], border=True)),
    ("navy shirt with mandarin collar, relaxed fit, checks", dict(template="shirt", neckline="mandarin", fit="relaxed", color=C["navy"], print="checks")),
    ("red kurti with yellow polka dots", dict(template="kurti", color=C["red"], print="polka", printColor=C["yellow"])),
    ("sleeveless mustard linen dress, knee length", dict(template="dress", sleeve=0.0, level=3.0, fabric="linen", color=C["mustard"])),
    ("pink cotton kurta", dict(template="kurta", fabric="cotton", color=C["pink"])),
    ("a v neck blouse with puff sleeves", dict(template="blouse", neckline="v", sleeveStyle="puff")),
    ("ankle length flared anarkali in teal georgette", dict(template="kurta", silhouette="flared", level=5.0, fabric="georgette", color=C["teal"])),
    ("black chanderi kurta with silver border", dict(template="kurta", fabric="chanderi", color=C["black"], border=True)),
    ("striped cotton shirt, slim fit, full sleeves", dict(template="shirt", print="stripes", fabric="cotton", fit="slim", sleeve=1.0)),
    ("cream ikat kurti, three quarter sleeves", dict(template="kurti", print="ikat", color=C["cream"], sleeve=0.75)),
    ("square neck dress with short sleeves", dict(template="dress", neckline="square", sleeve=0.25)),
    ("green paisley print a-line kurta", dict(template="kurta", print="paisley", silhouette="a_line", color=C["green"])),
    ("sweetheart neckline blouse in red silk", dict(template="blouse", neckline="sweetheart", fabric="silk", color=C["red"])),
    ("keyhole neck kurta in rust rayon", dict(template="kurta", neckline="keyhole", fabric="rayon", color=C["rust"])),
    ("calf length kurta with side slits", dict(template="kurta", level=4.0, slits=True)),
    ("floral midi dress with bell sleeves", dict(template="dress", print="floral", level=4.0, sleeveStyle="bell")),
    ("loose white linen shirt", dict(template="shirt", fit="relaxed", color=C["white"], fabric="linen")),
    ("lavender georgette kurti with cap sleeves", dict(template="kurti", fabric="georgette", color=C["lavender"], sleeve=0.12)),
    ("crop blouse, boat neck, elbow sleeves", dict(template="blouse", level=-0.6, neckline="boat", sleeve=0.5)),
    ("orange khadi kurta, round neck", dict(template="kurta", color=C["orange"], fabric="cotton", neckline="round")),
    ("maroon dress with gold motifs", dict(template="dress", color=C["maroon"], print="buta", printColor=C["gold"])),
    ("thigh length straight kurti", dict(template="kurti", level=2.0, silhouette="straight")),
    ("purple satin blouse", dict(template="blouse", color=C["purple"], fabric="silk")),
    ("sky blue checked shirt with collar", dict(template="shirt", color=C["sky blue"], print="checks", neckline="collar")),
    ("mint kurta without slits", dict(template="kurta", color=C["mint"], slits=False)),
    ("full sleeve navy kurta with zari border", dict(template="kurta", sleeve=1.0, color=C["navy"], border=True)),
    ("yellow dress with white polka dots", dict(template="dress", color=C["yellow"], print="polka", printColor=C["white"])),
    ("olive linen kurta, relaxed, elbow sleeves", dict(template="kurta", color=C["olive"], fabric="linen", fit="relaxed", sleeve=0.5)),
    ("peach floral kurti", dict(template="kurti", color=C["peach"], print="floral")),
    ("beige plain cotton shirt", dict(template="shirt", color=C["beige"], print="none", fabric="cotton")),
    ("magenta silk kurta with gold border and full sleeves", dict(template="kurta", color=C["magenta"], fabric="silk", border=True, sleeve=1.0)),
    ("fitted blouse with three-quarter sleeves", dict(template="blouse", fit="slim", sleeve=0.75)),
    ("dress in turquoise, umbrella cut", dict(template="dress", color=C["turquoise"], silhouette="flared")),
    ("brown kurta, v neck, sleeveless", dict(template="kurta", color=C["brown"], neckline="v", sleeve=0.0)),
    ("hip length kurti in grey", dict(template="kurti", level=1.0, color=C["grey"])),
    ("white shirt with blue stripes", dict(template="shirt", color=C["white"], print="stripes", printColor=C["blue"])),
    ("charcoal mandarin collar kurta", dict(template="kurta", color=C["charcoal"], neckline="mandarin")),
    ("ivory chanderi anarkali", dict(template="kurta", color=C["off-white"], fabric="chanderi", silhouette="flared")),
    ("light pink round neck dress with short sleeves", dict(template="dress", color=C["light pink"], neckline="round", sleeve=0.25)),
]

HELD_OUT = [
    ("wine colour silk blouse with elbow sleeves", dict(template="blouse", color=C["maroon"], fabric="silk", sleeve=0.5)),
    ("bottle green kurta with gold buta", dict(template="kurta", color=C["green"], print="buta", printColor=C["gold"])),
    ("knee length a-line dress, sleeveless, navy", dict(template="dress", level=3.0, silhouette="a_line", sleeve=0.0, color=C["navy"])),
    ("rani pink anarkali with full sleeves", dict(template="kurta", color=C["magenta"], silhouette="flared", sleeve=1.0)),
    ("plain white cotton kurti with a mandarin collar", dict(template="kurti", print="none", color=C["white"], fabric="cotton", neckline="mandarin")),
    ("mustard yellow kurta, boat neck, 3/4 sleeves", dict(template="kurta", color=C["mustard"], neckline="boat", sleeve=0.75)),
    ("black blouse with puffed sleeves and a deep v neck", dict(template="blouse", color=C["black"], sleeveStyle="puff", neckline="v")),
    ("checked linen shirt in khaki, half sleeves", dict(template="shirt", print="checks", fabric="linen", color=C["khaki"], sleeve=0.25)),
    ("royal blue georgette dress with bell sleeves", dict(template="dress", color=C["blue"], fabric="georgette", sleeveStyle="bell")),
    ("ankle length kurta in off-white chanderi with a golden border", dict(template="kurta", level=5.0, color=C["off-white"], fabric="chanderi", border=True)),
    ("short kurti with floral print, cap sleeves", dict(template="kurti", print="floral", sleeve=0.12)),
    ("oversized grey shirt", dict(template="shirt", fit="relaxed", color=C["grey"])),
    ("red and white striped dress", dict(template="dress", color=C["red"], print="stripes", printColor=C["white"])),
    ("sweetheart neck dress, midi, lilac", dict(template="dress", neckline="sweetheart", level=4.0, color=C["lavender"])),
    ("teal ikat kurta with side slits", dict(template="kurta", color=C["teal"], print="ikat", slits=True)),
    ("silk kurta in saffron with a square neck", dict(template="kurta", fabric="silk", color=C["orange"], neckline="square")),
    ("paisley shirt, slim fit", dict(template="shirt", print="paisley", fit="slim")),
    ("cropped blouse in gold", dict(template="blouse", level=-0.6, color=C["gold"])),
    ("emerald rayon kurti with keyhole neck", dict(template="kurti", color=C["green"], fabric="rayon", neckline="keyhole")),
    ("dotted navy dress with long sleeves", dict(template="dress", print="polka", color=C["navy"], sleeve=1.0)),
]


def flatten(params: dict) -> dict:
    out = {k: v for k, v in params.items() if k not in ("print", "border")}
    if "print" in params:
        out["print"] = params["print"]["kind"]
        if "color" in params["print"]:
            out["printColor"] = params["print"]["color"]
    if "border" in params:
        out["border"] = bool(params["border"].get("on"))
    return out


def score(rows):
    tp = fp = fn = exact = 0
    per: dict[str, list[int]] = {}
    misses = []
    for text, want in rows:
        got = flatten(describe(text)["params"])
        ok = True
        for k in set(want) | set(got):
            w, g = want.get(k), got.get(k)
            c = per.setdefault(k, [0, 0, 0])            # right, wrong-or-extra, missed
            if k in want and k in got and w == g:
                tp += 1; c[0] += 1
            else:
                ok = False
                if k in got:
                    fp += 1; c[1] += 1
                if k in want:
                    fn += 1; c[2] += 1
        exact += ok
        if not ok:
            misses.append((text, {k: (want.get(k), got.get(k)) for k in set(want) | set(got) if want.get(k) != got.get(k)}))
    return {"phrases": len(rows), "exact": exact, "precision": tp / max(1, tp + fp), "recall": tp / max(1, tp + fn),
            "per": per, "misses": misses}


def report(name, r):
    print(f"\n{name}: {r['exact']}/{r['phrases']} phrases fully right · settings precision {r['precision']:.1%} · recall {r['recall']:.1%}")
    for k, (right, wrong, missed) in sorted(r["per"].items()):
        print(f"  {k:12s} right {right:3d}  wrong/extra {wrong:2d}  missed {missed:2d}")
    for text, diff in r["misses"]:
        print(f"  MISS  {text!r}: {diff}")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    report("Dev (40)", score(DEV))
    report("Held out (20)", score(HELD_OUT))
