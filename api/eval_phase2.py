"""Phase 2 (Fit Check & Stores) evaluation: how right are the sizes, and how safe is Fit Verified?

Simulation, so the true answer is known:
- 20,000 shoppers with realistic Indian adult proportions (true body measurements).
- Each product has a graded size chart (real garment measurements) in one of 8 categories.
- What FitVerse sees is the true body plus Body Scan error, taken from the Phase 1 results:
  ~1 cm typical error, and 10% of scans with arms against the body (~5 cm on chest/waist/hip).
"True best size" = the engine's pick with the true body; "FitVerse size" = its pick with the
scanned body. A generic S/M/L chest-only chart is the baseline shoppers use today.

Reported:
A. Size accuracy: FitVerse size == true best size (and within one size).
B. Precision per size: of shoppers told "size X", how many truly are size X.
C. Fit Verified precision: of codes issued (green with scanned body), how many items truly fit
   (no snug zone with the true body). This is what the free-exchange guarantee costs a brand.
D. Baseline: generic chest-only size chart vs the true best size.
"""

import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from fitverse_api import fit  # noqa: E402

rng = np.random.default_rng(2026)
LABELS = ["XS", "S", "M", "L", "XL", "XXL"]


def body():
    chest = rng.normal(96, 9)
    return {
        "chest": chest,
        "waist": chest - rng.uniform(6, 20),
        "hip": chest + rng.normal(3, 5),
        "shoulder": 41 + (chest - 96) * 0.18 + rng.normal(0, 1.5),
        "sleeve": rng.normal(59, 2.5),
        "inseam": rng.normal(77, 4),
    }


def chart(category):
    """A graded chart: 6 sizes, chest/waist/hip steps of 5–6 cm, built around a brand's base M."""
    lo, hi = fit.CATEGORIES[category].get("chest", (4, 12))
    base = 96 + (lo + hi) / 2 + rng.normal(0, 3)  # where the brand puts its M
    step = rng.uniform(5, 6)
    sizes = []
    for i, label in enumerate(LABELS):
        k = i - 2
        wl, wh = fit.CATEGORIES[category].get("waist", (4, 14))
        sizes.append((label, {
            "chest": base + k * step,
            "waist": base - 13 + (wl + wh) / 2 - (lo + hi) / 2 + k * step,
            "hip": base + 3 + k * step,
            "shoulder": 41 + k * 1.2 + rng.normal(0, 0.5),
            "sleeve": 59 + k * 0.8,
            "inseam": 77 + k * 0.5 + rng.normal(0, 1),
        }))
    return sizes


def scanned(true):
    """Returns (scanned body, flagged). Arms-against-body scans are flagged "check this"."""
    noisy = dict(true)
    arms_close = rng.random() < 0.10
    for k in noisy:
        sd = 1.0
        if arms_close and k in ("chest", "waist", "hip"):
            sd = 5.0
        if k == "inseam":
            sd = 2.5
        noisy[k] = true[k] + rng.normal(0, sd)
    return noisy, arms_close


def generic_size(true):
    """Common chest-only chart (inches → letter), what most shoppers use today."""
    chest_in = true["chest"] / 2.54
    for limit, label in [(34, "XS"), (37, "S"), (40, "M"), (43, "L"), (46, "XL")]:
        if chest_in <= limit:
            return label
    return "XXL"


def truly_fits(true, garment, category, style):
    f = fit.fit_size(true, garment, category, style)
    return all(z.status != "snug" for z in f.zones) and f.misfit < 4


def main():
    cats = list(fit.CATEGORIES)
    n = 20000  # large enough that Fit Verified precision (a few % of checks) is stable
    same = within1 = 0
    told = {}  # label -> [correct, total]
    issued = fits_ok = 0
    green = green_ok = 0
    base_same = base_n = 0
    for i in range(n):
        cat = cats[i % len(cats)]
        style = ["slim", "regular", "relaxed"][rng.integers(0, 3)]
        true = body()
        sizes = chart(cat)
        truth, _ = fit.recommend(true, sizes, cat, style)
        seen, flagged = scanned(true)
        pick, fits = fit.recommend(seen, sizes, cat, style)
        same += pick.label == truth.label
        within1 += abs(LABELS.index(pick.label) - LABELS.index(truth.label)) <= 1
        t = told.setdefault(pick.label, [0, 0])
        t[0] += pick.label == truth.label
        t[1] += 1
        garment = dict(sizes)[pick.label]
        if pick.verdict == "green":  # what a plain "green = guaranteed" rule would do
            green += 1
            green_ok += truly_fits(true, garment, cat, style)
        if fit.verifiable(pick, cat, style) and not flagged:  # FitVerse's rule
            issued += 1
            fits_ok += truly_fits(true, garment, cat, style)
        if cat in ("shirt", "tshirt", "kurta"):
            base_n += 1
            base_same += generic_size(true) == truth.label

    print(f"Phase 2 evaluation: {n} simulated shoppers x products, 8 categories, scan error from Phase 1\n")
    print("A. Size accuracy")
    print(f"   FitVerse size = true best size: {same / n:.1%}   within one size: {within1 / n:.1%}")
    print("\nB. Precision per recommended size (of shoppers told size X, share truly size X)")
    for label in LABELS:
        if label in told:
            c, t = told[label]
            print(f"   {label:<4} {c / t:6.1%}   ({t} shoppers)")
    macro = np.mean([c / t for c, t in told.values()])
    print(f"   macro average precision: {macro:.1%}")
    print("\nC. Fit Verified")
    print(f"   naive rule (any green size): issued {green / n:.1%}, precision {green_ok / max(1, green):.1%}")
    print(f"   FitVerse rule (margin + no 'check this'): issued {issued / n:.1%} of Fit Checks")
    print(f"   precision (item truly fits): {fits_ok / max(1, issued):.1%}   -> expected free exchanges: {1 - fits_ok / max(1, issued):.1%} of verified orders")
    print("\nD. Baseline: generic chest-only S/M/L chart (tops)")
    print(f"   generic chart = true best size: {base_same / max(1, base_n):.1%}   vs FitVerse on the same products: see A")


if __name__ == "__main__":
    main()
