"""Phase 14 evaluation: does size advice learn, and does the Size Translator get sizes right?

Everything here is simulated with the real size engine (fit.py), the real learning model
(fitlearn.py) and the real translator functions (sizes.py). No database, no network.

    python eval_phase14.py > ../docs/eval-phase14.json

1. Learning from returns. Brands sell kurtas whose real measurements differ from their size chart by
   a hidden amount (half of them not at all). Shoppers are sized by Body Scan (1.5 cm error) against
   the chart plus whatever FitVerse has learned so far. Each shopper's real fit (true body against
   the true garment, with a personal tolerance) decides whether they return it as too small or too
   big; some return for other reasons, some give no reason. Learning runs after every month.
   Measured: is the change found, in the right direction and size; how often does a true chart get
   changed anyway; and in a fresh month, how many shoppers get their right size and how many send
   it back for fit, with and without learning. Repeated with shoppers who return more or less often
   than the model assumes.
2. Reading return reasons: labelled phrases, including Hinglish, negations and non-fit reasons.
3. Size Translator: brands with different grading and vanity sizing (and some charts that misstate
   the garment). A shopper's known size in one brand is translated to another and compared with the
   size that truly fits them there.
"""

from __future__ import annotations

import json
import random
import time
from collections import Counter
from types import SimpleNamespace

from fitverse_api import fit as fitlib
from fitverse_api import fitlearn as L
from fitverse_api import sizes as T

ROUND = ("chest", "waist", "hip")
CAT = "kurta"
RANGES = fitlib.ranges(CAT)
LABELS = ["XS", "S", "M", "L", "XL", "XXL", "3XL"]


def body(rnd: random.Random) -> dict:
    chest = rnd.gauss(96, 9)
    return {"chest": chest, "waist": chest - rnd.gauss(10, 5), "hip": chest + rnd.gauss(3, 4),
            "shoulder": 0.43 * chest + rnd.gauss(0, 1.2), "sleeve": rnd.gauss(59, 2.5)}


def measured(b: dict, rnd: random.Random) -> dict:
    return {k: v + rnd.gauss(0, 1.5 if k in ROUND else 1.0) for k, v in b.items()}


def chart(rnd: random.Random, step: float | None = None, base: float | None = None) -> list[tuple[str, dict]]:
    """A brand's kurta chart: standard grading with its own step and starting point."""
    step = step if step is not None else rnd.uniform(5, 7)
    base = base if base is not None else rnd.uniform(-2, 2)
    out = []
    for i, lab in enumerate(LABELS):
        cb = 80 + base + i * step                     # the body this size is made for: chest
        body_ = {"chest": cb, "waist": cb - 10, "hip": cb + 3, "shoulder": 0.43 * cb, "sleeve": 57 + i * 1.0}
        out.append((lab, {z: round(body_[z] + (lo + hi) / 2, 1) for z, (lo, hi) in RANGES.items()}))
    return out


def true_best(b: dict, ch: list, delta: float) -> str:
    best, _ = fitlib.recommend(b, [(lab, L.apply(g, {"round": delta})) for lab, g in ch], CAT)
    return best.label


SMALL_WORDS = ["Too tight", "too small", "tight at chest", "chhota hai", "need one size up", "couldn't button it", "snug at hips"]
BIG_WORDS = ["Too loose", "too big", "baggy", "bada hai", "oversized", "loose at the waist", "one size down please"]
OTHER_WORDS = ["colour not as shown", "damaged", "changed my mind", "late delivery", "fabric quality poor", "wrong item sent"]


def outcome(b: dict, g: dict, rnd: random.Random, q: float) -> str | None:
    """How a shopper's real fit turns out: 'small' | 'large' | 'other' (returned, another reason) | None (kept)."""
    tol = rnd.uniform(1, 4)
    under = max(RANGES[z][0] - (g[z] - b[z]) for z in ROUND)    # cm tighter than comfortable, worst zone
    over = max((g[z] - b[z]) - RANGES[z][1] for z in ROUND)
    if under > tol and rnd.random() < q:
        return "small"
    if under <= tol and over > tol + 2 and rnd.random() < q:  # a bit of extra room bothers people less than tightness
        return "large"
    if rnd.random() < 0.06:
        return "other"
    return None


def reason_for(kind: str, rnd: random.Random) -> str:
    if rnd.random() < 0.15:
        return ""                                             # no reason given
    return rnd.choice({"small": SMALL_WORDS, "large": BIG_WORDS, "other": OTHER_WORDS}[kind])


def month_of_sales(brand: dict, n: int, rnd: random.Random, q: float) -> list:
    lines = []
    sized = [(lab, L.apply(g, {"round": brand["applied"]})) for lab, g in brand["chart"]]
    true_g = {lab: L.apply(g, {"round": brand["delta"]}) for lab, g in brand["chart"]}
    for _ in range(n):
        b = body(rnd)
        best, _ = fitlib.recommend(measured(b, rnd), sized, CAT)
        kind = outcome(b, true_g[best.label], rnd, q)
        fit = L.fit_direction(reason_for(kind, rnd)) if kind else None
        lines.append(SimpleNamespace(qty=1, returned_qty=1 if kind else 0, return_fit=fit, o=brand["applied"]))
    return lines


def learn(brands: list[dict], months: int, per_month: dict, rnd: random.Random, q: float) -> None:
    for _ in range(months):
        for br in brands:
            br["lines"] += month_of_sales(br, per_month[br["size"]], rnd, q)
        # the normal too-small / too-big share, from sales with no adjustment (all brands pooled)
        # (leaving out brands already known to fit off their charts, as fitlearn.baseline does)
        believed = [br for br in brands if br["applied"] == 0]
        pool = [s for br in believed for s in br["lines"] if s.o == 0]
        tot = L._outcomes(pool)["round"]
        for br in brands:
            own = L._outcomes([s for s in br["lines"] if s.o == 0])["round"] if br["applied"] == 0 else (0, 0, 0)
            kept, sm, bg = (tot[i] - own[i] for i in range(3))
            rs, rb = L.baseline_rates(sm, bg, kept + sm + bg, "round")
            h = L.half_step([[g for _, g in br["chart"]]], "round", CAT)
            ts, tb = L.threshold(rs, h, L.SIGMA["round"]), L.threshold(rb, h, L.SIGMA["round"])
            groups = {}
            for s in br["lines"]:
                groups.setdefault(s.o, []).append(s)
            est = L.posterior([(o, *L._outcomes(v)["round"]) for o, v in groups.items()], h, L.SIGMA["round"], ts, tb)
            new = L.decide(est, br["applied"])
            if new != br["applied"]:
                br["changes"] += 1
            br["applied"], br["est"] = new, est
            br["ever"] = br["ever"] or new != 0


def fresh_month(br: dict, n: int, rnd: random.Random, q: float, use: float) -> dict:
    sized = [(lab, L.apply(g, {"round": use})) for lab, g in br["chart"]]
    true_g = {lab: L.apply(g, {"round": br["delta"]}) for lab, g in br["chart"]}
    right = fit_back = 0
    for _ in range(n):
        b = body(rnd)
        best, _ = fitlib.recommend(measured(b, rnd), sized, CAT)
        right += best.label == true_best(b, br["chart"], br["delta"])
        fit_back += outcome(b, true_g[best.label], rnd, q) in ("small", "large")
    return {"right": right, "fit_back": fit_back, "n": n}


def eval_learning(q: float, sizes_: tuple, n_brands: int, months: int, seed: int) -> dict:
    rnd = random.Random(seed)
    per_month = {"small": 50, "medium": 150, "large": 500}
    deltas = [0.0] * 4 + [-4.0, -3.0, -2.0, -1.0, 1.0, 2.0, 3.0, 4.0]          # half of brands: a true chart
    brands = []
    for size in sizes_:
        for i in range(n_brands):
            brands.append({"size": size, "chart": chart(rnd), "delta": deltas[i % len(deltas)] if i % 2 else 0.0,
                           "applied": 0.0, "lines": [], "changes": 0, "ever": False, "est": None})
    learn(brands, months, per_month, rnd, q)
    out = {}
    for size in sizes_:
        bs = [b for b in brands if b["size"] == size]
        true_ok = [b for b in bs if b["delta"] == 0]
        off = [b for b in bs if b["delta"] != 0]
        big_off = [b for b in off if abs(b["delta"]) >= 2]
        applied = [b for b in off if b["applied"] != 0]
        before = {"right": 0, "fit_back": 0, "n": 0}
        after = {"right": 0, "fit_back": 0, "n": 0}
        before_off, after_off = dict(before), dict(before)
        for b in bs:
            r1 = random.Random(seed * 1000 + id(b) % 997)
            state = r1.getstate()
            x = fresh_month(b, 400, r1, q, 0.0)
            r1.setstate(state)                                   # the same shoppers, with learning
            y = fresh_month(b, 400, r1, q, b["applied"])
            for k in before:
                before[k] += x[k]
                after[k] += y[k]
                if b["delta"] != 0:
                    before_off[k] += x[k]
                    after_off[k] += y[k]
        cover = [b for b in bs if b["est"] and b["est"].low <= b["delta"] <= b["est"].high]
        out[size] = {
            "brands": len(bs), "sized_items_per_month": per_month[size], "months": months,
            "true_chart_left_alone": f"{sum(b['applied'] == 0 for b in true_ok)}/{len(true_ok)}",
            "true_chart_ever_changed": f"{sum(b['ever'] for b in true_ok)}/{len(true_ok)}",
            "misstated_chart_found": f"{len(applied)}/{len(off)}",
            "misstated_by_2cm_or_more_found": f"{sum(b['applied'] != 0 for b in big_off)}/{len(big_off)}",
            "right_direction_when_changed": round(sum((b["applied"] > 0) == (b["delta"] > 0) for b in applied) / max(1, len(applied)), 3),
            "average_error_cm_misstated": {"before": round(sum(abs(b["delta"]) for b in off) / len(off), 2),
                                           "after": round(sum(abs(b["delta"] - b["applied"]) for b in off) / len(off), 2)},
            "range_holds_true_value": round(len(cover) / len(bs), 3),
            "changes_per_brand": round(sum(b["changes"] for b in bs) / len(bs), 2),
            "fresh_month_all_brands": {
                "right_size_before": round(before["right"] / before["n"], 4), "right_size_after": round(after["right"] / after["n"], 4),
                "fit_returns_before": round(before["fit_back"] / before["n"], 4), "fit_returns_after": round(after["fit_back"] / after["n"], 4)},
            "fresh_month_misstated_brands": {
                "right_size_before": round(before_off["right"] / before_off["n"], 4), "right_size_after": round(after_off["right"] / after_off["n"], 4),
                "fit_returns_before": round(before_off["fit_back"] / before_off["n"], 4), "fit_returns_after": round(after_off["fit_back"] / after_off["n"], 4)},
        }
    return out


# ------------------------------------------------------------------ return reasons

LABELLED = [
    ("Too tight", "small"), ("too small for me", "small"), ("tight at the chest", "small"), ("Size chhota hai", "small"),
    ("chota", "small"), ("need a size up", "small"), ("couldn't close the buttons", "small"), ("narrow at shoulders", "small"),
    ("fits snug, uncomfortable", "small"), ("runs small", "small"), ("thoda tang hai", "small"), ("smaller than expected", "small"),
    ("Too loose", "large"), ("too big", "large"), ("very baggy", "large"), ("bada hai", "large"), ("dheela hai", "large"),
    ("oversized fit not for me", "large"), ("loose around waist", "large"), ("size down needed", "large"), ("too wide", "large"),
    ("runs large", "large"), ("bigger than the chart", "large"), ("it's hanging on me", "large"),
    ("sleeves are short", "short"), ("too short", "short"), ("length is short", "short"), ("shorter in length than shown", "short"),
    ("kam lamba", "short"), ("too long", "long"), ("sleeves are long", "long"), ("length is too long", "long"), ("bahut lamba", "long"),
    ("colour not as shown", "other"), ("damaged in transit", "other"), ("changed my mind", "other"), ("wrong item delivered", "other"),
    ("fabric is rough", "other"), ("late delivery", "other"), ("not tight, just didn't like the print", "other"),
    ("not loose, colour faded", "other"), ("ordered by mistake", "other"), ("better price elsewhere", "other"),
    ("stitching came off", "other"), ("gift not liked", "other"), ("quality poor", "other"),
    ("doesn't fit", "other"), ("fit issue", "other"),               # fit, but no direction: can't tell which way, so left out
]


def eval_reasons() -> dict:
    classes = ["small", "large", "short", "long", "other"]
    pred = [(want, L.fit_direction(text)) for text, want in LABELLED]
    out = {"phrases": len(LABELLED), "accuracy": round(sum(a == b for a, b in pred) / len(pred), 3), "by_class": {}}
    for c in classes:
        tp = sum(a == c and b == c for a, b in pred)
        p = sum(b == c for _, b in pred)
        r = sum(a == c for a, _ in pred)
        out["by_class"][c] = {"n": r, "precision": round(tp / p, 3) if p else None, "recall": round(tp / r, 3) if r else None}
    out["wrong"] = [{"text": t, "expected": w, "got": L.fit_direction(t)} for t, w in LABELLED if L.fit_direction(t) != w]
    out["note"] = "'doesn't fit' / 'fit issue' say nothing about direction, so they count as not-a-direction (other), as intended."
    return out


# ------------------------------------------------------------------ Size Translator

def eval_translator(seed: int) -> dict:
    rnd = random.Random(seed)
    brands = []
    for i in range(10):
        brands.append({"chart": chart(rnd, step=rnd.uniform(5, 7), base=rnd.uniform(-7, 7)),        # vanity sizing either way
                       "delta": rnd.choice([0.0, 0.0, 0.0, -2.0, 2.0])})                            # some charts misstate
    people = [body(rnd) for _ in range(5000)]

    def worn(b, br):
        lab = true_best(b, br["chart"], br["delta"])
        if rnd.random() < 0.15:                                  # people often wear a size off by one
            i = LABELS.index(lab) + rnd.choice([-1, 1])
            lab = LABELS[min(max(i, 0), len(LABELS) - 1)]
        return lab

    learners, testers = people[:2500], people[2500:]
    saved = [[worn(b, br) for br in brands] for b in learners]   # sizes the learning shoppers saved
    res = {"naive_same_label": Counter(), "chart_only": Counter(), "with_shoppers": Counter(), "body_scan": Counter()}
    n = 0
    for b in testers:
        a_i, b_i = rnd.sample(range(len(brands)), 2)
        A, B = brands[a_i], brands[b_i]
        known = worn(b, A)
        truth = true_best(b, B["chart"], B["delta"])
        ti = LABELS.index(truth)
        guess_body = T.body_from_size([(A["chart"], "regular", {})], known, CAT)
        chart_ans, _ = T.size_in(guess_body, B["chart"], CAT, "regular", {})
        pairs = Counter(s[b_i] for s in saved if s[a_i] == known)
        learned, _ = T.blend(chart_ans, pairs, LABELS)
        scan, _ = fitlib.recommend(measured(b, rnd), B["chart"], CAT)
        for name, ans in (("naive_same_label", known), ("chart_only", chart_ans), ("with_shoppers", learned), ("body_scan", scan.label)):
            res[name]["exact"] += ans == truth
            res[name]["within_one"] += abs(LABELS.index(ans) - ti) <= 1
        n += 1
    return {"brands": len(brands), "test_shoppers": n, "learning_shoppers": len(learners),
            "wrong_size_worn_rate": 0.15,
            "methods": {k: {"exact": round(v["exact"] / n, 4), "within_one": round(v["within_one"] / n, 4)} for k, v in res.items()},
            "note": ("The known size is itself wrong 15% of the time (people wear sizes off by one), so no method can be "
                     "exact for everyone. Body Scan is shown for comparison: it measures, so it doesn't inherit that error.")}


if __name__ == "__main__":
    t0 = time.time()
    out = {"learning_main_q0.5": eval_learning(0.5, ("small", "medium", "large"), 24, 6, seed=14)}
    out["learning_robustness"] = {f"shoppers_return_{int(q * 100)}pct_of_misfits": eval_learning(q, ("medium",), 24, 6, seed=140 + i)["medium"]
                                  for i, q in enumerate((0.3, 0.8))}
    out["return_reasons"] = eval_reasons()
    out["size_translator"] = eval_translator(seed=1414)
    out["seconds"] = round(time.time() - t0, 1)
    print(json.dumps(out, indent=2))
