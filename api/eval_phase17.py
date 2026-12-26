"""Phase 17 evaluation: brands' published size charts, copied by hand, sizing shoppers who aren't on a FitVerse shop.

Everything runs on the real code (brandcharts.py, fit.py) and the three charts really copied from the
brands' pages (data/published_charts.json). No database, no network.

    python eval_phase17.py > ../docs/eval-phase17.json

1. Copying: each chart was copied in one unit and the page's other unit was copied too. Read both
   and compare every number (the two must agree within the rounding of printed inch fractions).
2. Your size from the chart: shoppers whose body a chart says belongs to a size (anywhere inside that
   size's share of the chart) are sized by FitVerse, first measured exactly, then by a Body Scan
   (1.5 cm error). Right = the size the chart itself gives for that body. Also: shoppers within 1 cm
   of the line between two sizes, where both should be offered.
3. Learning from shoppers' reports: a chart whose clothes really run small or large by a hidden amount
   (or not at all). Body Scan shoppers say what they wear there and how it fits; learning runs.
   Measured: how often a true chart is changed anyway, how often a real difference is found, and
   whether the change is the right size and direction.
4. Catching copying mistakes: the real charts, broken the ways people break them when copying, and
   clean charts (the real ones, their other-unit copies and 400 made-up but sensible ones), to count
   both mistakes caught and false alarms.
"""

from __future__ import annotations

import json
import random
import re
import statistics as st
import time
from pathlib import Path
from types import SimpleNamespace

from fitverse_api import brandcharts as bc
from fitverse_api import fit as fitlib

SEED = json.loads((Path(__file__).parent / "fitverse_api" / "data" / "published_charts.json").read_text(encoding="utf-8"))
ROUND = ("chest", "waist", "hip")
SCAN_SD = 1.5


def chart_of(ch: dict, learned_cm: float = 0.0) -> SimpleNamespace:
    sizes, problems, _ = bc.normalise(ch["rows"], ch["unit"], ch["measure"], False, ch["category"])
    assert not problems, problems
    return SimpleNamespace(sizes=sizes, category=ch["category"], measure=ch["measure"], learned_cm=learned_cm, title=ch["title"])


def pct(a: int, b: int) -> float | None:
    return round(100 * a / b, 1) if b else None


# --------------------------------------------------------------------------- 1. copying

def copying() -> dict:
    out, diffs = [], []
    for ch in SEED["charts"]:
        cm, _, _ = bc.normalise(ch["rows"], ch["unit"], ch["measure"], False, ch["category"])
        other, _, _ = bc.normalise(ch["printedOtherUnit"]["rows"], ch["printedOtherUnit"].get("unit", "in"), ch["measure"], False, ch["category"])
        d = [abs(a[z] - b[z]) for a, b in zip(cm, other) for z in a if z != "label"]
        diffs += d
        out.append({"chart": f"{ch['brand']} · {ch['title']}", "sizes": len(cm), "numbersCompared": len(d),
                    "meanDifferenceCm": round(st.mean(d), 2), "largestDifferenceCm": round(max(d), 2),
                    "within0_5cm": pct(sum(x <= 0.5 for x in d), len(d))})
    return {"charts": out, "numbersCompared": len(diffs), "meanDifferenceCm": round(st.mean(diffs), 2),
            "largestDifferenceCm": round(max(diffs), 2), "within0_5cm": pct(sum(x <= 0.5 for x in diffs), len(diffs)),
            "within1cm": pct(sum(x <= 1.0 for x in diffs), len(diffs))}


# --------------------------------------------------------------------------- 2. your size from the chart

def bodies(chart: SimpleNamespace, rnd: random.Random, n: int, near_line: bool = False):
    """(body, the size the chart gives it, the neighbouring size if near a line)."""
    s = chart.sizes
    main = "chest" if all("chest" in r for r in s) else "waist"
    for _ in range(n):
        i = rnd.randrange(len(s))
        if near_line:
            j = i + rnd.choice([-1, 1])
            if not 0 <= j < len(s):
                j = i - (j - i)
            line = (s[i][main] + s[j][main]) / 2
            f = abs(line - s[i][main]) / max(abs(s[j][main] - s[i][main]), 1e-6)
            t = rnd.uniform(max(0.0, f - 1 / max(abs(s[j][main] - s[i][main]), 1)), f)   # within 1 cm of the line, on i's side
        else:
            j, u = None, rnd.uniform(-0.49, 0.49)               # anywhere in this size's share of the chart
        body = {}
        for z in ROUND:
            if z not in s[i]:
                continue
            if near_line:
                body[z] = s[i][z] + t * (s[j][z] - s[i][z]) * 0.999
            else:
                k = i + (1 if u > 0 else -1)                     # the neighbour on the side the body moves to
                nb = s[k] if 0 <= k < len(s) else s[i - (k - i)]
                body[z] = s[i][z] + u * abs(nb[z] - s[i][z])
        yield body, s[i]["label"], (s[j]["label"] if j is not None else None)


def sizing() -> dict:
    rnd = random.Random(17)
    out = []
    tot = {"n": 0, "exact": 0, "scanExact": 0, "scanRightOrOffered": 0, "offeredTwo": 0, "nearN": 0, "nearBoth": 0, "nearRightFirst": 0}
    for ch in SEED["charts"]:
        c = chart_of(ch)
        n = exact = scan_exact = scan_ok = two = 0
        for body, truth, _ in bodies(c, rnd, 600):
            r = bc.size_for(body, c)
            exact += r["size"] == truth
            scanned = {k: v + rnd.gauss(0, SCAN_SD) for k, v in body.items()}
            r2 = bc.size_for(scanned, c)
            scan_exact += r2["size"] == truth
            scan_ok += truth in (r2["size"], r2["alternative"])
            two += r2["alternative"] is not None
            n += 1
        near = both = first = 0
        for body, truth, other in bodies(c, rnd, 300, near_line=True):
            r = bc.size_for(body, c)
            near += 1
            both += {r["size"], r["alternative"]} == {truth, other}
            first += r["size"] == truth
        out.append({"chart": f"{ch['brand']} · {ch['title']}", "shoppers": n,
                    "exactMeasurementsRightSize": pct(exact, n),
                    "bodyScanRightSize": pct(scan_exact, n),
                    "bodyScanRightSizeOrTheOneOffered": pct(scan_ok, n),
                    "bodyScanTwoSizesOffered": pct(two, n),
                    "within1cmOfALine": near, "bothSizesOffered": pct(both, near), "nearerSizeFirst": pct(first, near)})
        for k, v in (("n", n), ("exact", exact), ("scanExact", scan_exact), ("scanRightOrOffered", scan_ok), ("offeredTwo", two),
                     ("nearN", near), ("nearBoth", both), ("nearRightFirst", first)):
            tot[k] += v
    return {"charts": out, "all": {
        "shoppers": tot["n"],
        "exactMeasurementsRightSize": pct(tot["exact"], tot["n"]),
        "bodyScanRightSize": pct(tot["scanExact"], tot["n"]),
        "bodyScanRightSizeOrTheOneOffered": pct(tot["scanRightOrOffered"], tot["n"]),
        "bodyScanTwoSizesOffered": pct(tot["offeredTwo"], tot["n"]),
        "within1cmOfALine": tot["nearN"], "bothSizesOffered": pct(tot["nearBoth"], tot["nearN"]),
        "nearerSizeFirst": pct(tot["nearRightFirst"], tot["nearN"])}}


# --------------------------------------------------------------------------- 3. learning

def learning() -> dict:
    rnd = random.Random(1717)
    ch = SEED["charts"][0]                                            # Rangriti kurtas
    c = chart_of(ch)
    sized = dict(bc.garment_chart(c, learned=False))
    lo, hi = fitlib.ranges(c.category)["chest"]
    labels = [s["label"] for s in c.sizes]
    runs = 300
    rows = []
    for true in (0.0, 1.0, -1.0, 2.0, -2.0, 3.0, -3.0):
        for n in (5, 10, 20, 40, 80):
            changed = right = close = 0
            errs = []
            for _ in range(runs):
                reports = []
                for body, _, _ in bodies(c, rnd, n):
                    scanned = {k: v + rnd.gauss(0, SCAN_SD) for k, v in body.items()}
                    wear = bc.size_for(scanned, c)["size"]
                    if rnd.random() < 0.25:                           # some wear the size next to it
                        k = labels.index(wear) + rnd.choice([-1, 1])
                        wear = labels[min(max(k, 0), len(labels) - 1)]
                    real = sized[wear]["chest"] + true - body["chest"] + rnd.gauss(0, 1.5)   # personal taste
                    felt = "small" if real < lo else "large" if real > hi else "good"
                    reports.append((sized[wear]["chest"] - scanned["chest"], lo, hi, felt))
                res = bc.learn(reports)
                a = res["applied"]
                if a:
                    changed += 1
                    right += (a > 0) == (true > 0) and true != 0
                    close += abs(a - true) <= 1.0
                errs.append(abs(a - true))
            rows.append({"trueDifferenceCm": true, "reports": n, "runs": runs,
                         "changedPct": pct(changed, runs),
                         "rightDirectionWhenChangedPct": pct(right, changed) if true else None,
                         "within1cmWhenChangedPct": pct(close, changed),
                         "meanErrorAfterLearningCm": round(st.mean(errs), 2)})
    falses = [r for r in rows if r["trueDifferenceCm"] == 0]
    real = [r for r in rows if r["trueDifferenceCm"] != 0 and r["reports"] >= 20]
    return {"chart": f"{ch['brand']} · {ch['title']}", "rows": rows,
            "summary": {"trueChartChangedPct": {str(r["reports"]): r["changedPct"] for r in falses},
                        "realDifferenceFoundPct_20plusReports": round(st.mean(r["changedPct"] for r in real), 1),
                        "rightDirectionWhenChangedPct_20plusReports": round(st.mean(r["rightDirectionWhenChangedPct"] for r in real if r["rightDirectionWhenChangedPct"] is not None), 1),
                        "changedWithFewerThan10Reports": max(r["changedPct"] for r in rows if r["reports"] < 10)}}


# --------------------------------------------------------------------------- 4. copying mistakes

def breakages(ch: dict, rnd: random.Random):
    rows = [dict(r) for r in ch["rows"]]
    cols = [k for k in rows[0] if k != "label" and bc.column(k) in ROUND]
    main = cols[0]
    unit = ch["unit"]
    other = "in" if unit == "cm" else "cm"
    yield "wrong unit chosen", rows, other
    i = rnd.randrange(len(rows) - 1)
    r = [dict(x) for x in rows]
    r[i], r[i + 1] = r[i + 1], r[i]
    yield "two rows swapped", r, unit
    r = [dict(x) for x in rows]
    r[i + 1]["label"] = r[i]["label"]
    yield "same size label twice", r, unit
    r = [dict(x) for x in rows]
    whole = re.match(r"\d+", str(r[i][main])).group()               # the whole-number part of the first value
    r[i][main] = whole + "0"
    yield "extra digit (86 → 860)", r, unit
    r = [dict(x) for x in rows]
    r[i][main] = whole[:-1]
    yield "digit left out (86 → 8)", r, unit
    r = [dict(x) for x in rows]
    r[i][main] = "about " + str(r[i][main])
    yield "words in a number cell", r, unit
    r = [dict(x) for x in rows]
    del r[i][main]
    yield "a size missing the main measurement", r, unit
    yield "only one size copied", rows[:1], unit
    r = [dict(x) for x in rows]
    k = len(r) // 2
    v = re.match(r"\d+", str(r[k][main])).group()
    if len(v) == 2 and v[0] != v[1]:
        r[k][main] = v[::-1]
        yield "two digits swapped (86 → 68)", r, unit


def made_up(rnd: random.Random) -> tuple[dict, str]:
    """A sensible chart: 4–8 sizes, steady grading, in inches or cm, sometimes ranges."""
    unit = rnd.choice(["in", "cm"])
    k = 1 if unit == "cm" else 1 / 2.54
    n = rnd.randint(4, 8)
    chest, step = rnd.uniform(76, 92), rnd.uniform(4, 6.5)
    rows = []
    for i in range(n):
        c = chest + i * step
        w, h = c - rnd.uniform(8, 12), c + rnd.uniform(2, 6)
        cell = (lambda v: f"{v * k:.0f}-{(v + 2) * k:.0f}" if unit == "cm" else f"{v * k:.1f}") if rnd.random() < 0.4 else (lambda v: f"{v * k:.1f}")
        rows.append({"label": f"S{i}", "Bust": cell(c), "Waist": cell(w), "Hips": cell(h)})
    return {"rows": rows}, unit


def mistakes() -> dict:
    rnd = random.Random(7)
    kinds: dict[str, list[int]] = {}
    for ch in SEED["charts"]:
        for _ in range(5):
            for kind, rows, unit in breakages(ch, rnd):
                _, problems, warnings = bc.normalise(rows, unit, ch["measure"], False, ch["category"])
                kinds.setdefault(kind, [0, 0])
                kinds[kind][0] += 1
                kinds[kind][1] += bool(problems)
    clean = alarms = warned = 0
    for ch in SEED["charts"]:
        for rows, unit in ((ch["rows"], ch["unit"]), (ch["printedOtherUnit"]["rows"], ch["printedOtherUnit"].get("unit", "in"))):
            _, p, w = bc.normalise(rows, unit, ch["measure"], False, ch["category"])
            clean += 1
            alarms += bool(p)
            warned += bool(w)
    for _ in range(400):
        ch, unit = made_up(rnd)
        _, p, w = bc.normalise(ch["rows"], unit, "body", False, "kurti")
        clean += 1
        alarms += bool(p)
        warned += bool(w)
    tried = sum(v[0] for v in kinds.values())
    caught = sum(v[1] for v in kinds.values())
    return {"byKind": {k: {"tried": v[0], "caughtPct": pct(v[1], v[0])} for k, v in kinds.items()},
            "brokenCharts": tried, "caughtPct": pct(caught, tried),
            "cleanCharts": clean, "falseAlarmPct": pct(alarms, clean), "cleanWithAWarningPct": pct(warned, clean)}


def main() -> None:
    t0 = time.time()
    out = {"phase": 17, "what": "Brands' published size charts, copied by hand, sizing shoppers",
           "chartsCopied": [{"brand": c["brand"], "title": c["title"], "source": c["source"], "copiedOn": SEED["copiedOn"]} for c in SEED["charts"]],
           "copying": copying(), "yourSize": sizing(), "learning": learning(), "copyingMistakes": mistakes()}
    out["seconds"] = round(time.time() - t0, 1)
    print(json.dumps(out, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
