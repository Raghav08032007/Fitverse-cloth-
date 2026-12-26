"""Fit Check engine: a shopper's body against a product's real garment measurements.

ease = garment − body (cm). Each garment category has a comfortable ease range per zone for a
"regular" cut; slim and relaxed styles shift the ranges. A zone below its range is snug, above
it relaxed. Every size gets a misfit score (how far outside the ranges, snug counted double
because tight is what people return), and the lowest misfit is recommended.

The fit score (0–100) of a size is 100 minus scaled misfit. Green (≥ 85, every key zone in range)
qualifies for Fit Verified. Alteration advice is given when one zone is off by a small amount
a tailor can fix.
"""

from __future__ import annotations

from dataclasses import dataclass

CATEGORIES = {
    # zone: (low, high) comfortable ease in cm for a regular cut
    "shirt": {"chest": (6, 14), "waist": (6, 18), "shoulder": (-1.0, 2.5), "sleeve": (-1.5, 3.0)},
    "tshirt": {"chest": (4, 12), "waist": (4, 16), "shoulder": (-1.5, 2.5)},
    "kurta": {"chest": (6, 14), "waist": (6, 18), "hip": (4, 16), "shoulder": (-1.0, 2.5), "sleeve": (-2.0, 3.0)},
    "kurti": {"chest": (4, 10), "waist": (4, 12), "hip": (4, 14), "shoulder": (-1.0, 2.0)},
    "blouse": {"chest": (1, 5), "waist": (1, 6), "shoulder": (-1.0, 1.5)},
    "dress": {"chest": (3, 10), "waist": (3, 12), "hip": (3, 14), "shoulder": (-1.0, 2.0)},
    "trousers": {"waist": (1, 4), "hip": (3, 10), "inseam": (-2.0, 3.0)},
    "jeans": {"waist": (0, 3), "hip": (1, 7), "inseam": (-2.0, 4.0)},
}
CATEGORY_LABEL = {"shirt": "Shirt", "tshirt": "T-shirt", "kurta": "Kurta", "kurti": "Kurti", "blouse": "Blouse",
                  "dress": "Dress", "trousers": "Trousers", "jeans": "Jeans"}
STYLE_SHIFT = {"slim": -2.0, "regular": 0.0, "relaxed": 3.0}
# length measurements are compared directly with these body fields
BODY_FIELD = {"chest": "chest", "waist": "waist", "hip": "hip", "shoulder": "shoulder", "sleeve": "sleeve", "inseam": "inseam"}
ZONE_LABEL = {"chest": "chest", "waist": "waist", "hip": "hips", "shoulder": "shoulders", "sleeve": "sleeves", "inseam": "leg length"}
# Zones a tailor can easily alter, and how much (cm) is reasonable.
ALTERABLE = {"waist": 6, "hip": 4, "sleeve": 4, "inseam": 6, "chest": 3}


@dataclass
class ZoneFit:
    zone: str
    ease: float
    status: str  # snug | ideal | relaxed
    off_by: float  # cm outside the comfortable range (0 when ideal)


@dataclass
class SizeFit:
    label: str
    zones: list[ZoneFit]
    misfit: float
    score: int
    verdict: str  # green | amber | red


# Bulk Fitting's built-in chart: adult body sizes (cm) with the middle of the comfortable ease
# range added, so every zone of a standard body sits in the middle of its range. Uniform suppliers'
# own charts (typed in) are better when the organiser has one.
STANDARD_BODY_SIZES = [
    # label, chest, waist, hip, shoulder, sleeve, inseam
    ("XS", 80, 66, 86, 37.0, 56.0, 74), ("S", 86, 72, 92, 38.5, 57.0, 75), ("M", 92, 78, 98, 40.0, 58.0, 76),
    ("L", 98, 84, 104, 41.5, 59.0, 77), ("XL", 104, 90, 110, 43.0, 60.0, 78), ("XXL", 110, 96, 116, 44.5, 61.0, 79),
    ("3XL", 116, 102, 122, 46.0, 62.0, 80),
]


def standard_chart(category: str, style: str = "regular") -> list[dict]:
    """Garment measurements for each size of the built-in chart."""
    rg = ranges(category, style)
    out = []
    for label, *vals in STANDARD_BODY_SIZES:
        body = dict(zip(("chest", "waist", "hip", "shoulder", "sleeve", "inseam"), vals))
        row = {"label": label}
        for zone, (lo, hi) in rg.items():
            row[zone] = round(body[zone] + (lo + hi) / 2, 1)
        out.append(row)
    return out


def ranges(category: str, style: str = "regular") -> dict[str, tuple[float, float]]:
    base = CATEGORIES.get(category)
    if base is None:
        raise ValueError(f"unknown category {category}")
    shift = STYLE_SHIFT.get(style, 0.0)
    out = {}
    for zone, (lo, hi) in base.items():
        if zone in ("shoulder", "sleeve", "inseam"):  # lengths don't change with the cut
            out[zone] = (lo, hi)
        else:
            out[zone] = (lo + shift, hi + shift)
    return out


def fit_size(body: dict, garment: dict, category: str, style: str = "regular", label: str = "") -> SizeFit:
    zones, misfit = [], 0.0
    for zone, (lo, hi) in ranges(category, style).items():
        b, g = body.get(BODY_FIELD[zone]), garment.get(zone)
        if b is None or g is None:
            continue
        ease = round(g - b, 1)
        if ease < lo:
            status, off = "snug", lo - ease
            misfit += off * 2  # tight is what people return
        elif ease > hi:
            status, off = "relaxed", ease - hi
            misfit += off
        else:
            status, off = "ideal", 0.0
        zones.append(ZoneFit(zone, ease, status, round(off, 1)))
    score = max(0, min(100, round(100 - misfit * 4)))
    all_ideal = zones and all(z.status == "ideal" for z in zones)
    verdict = "green" if all_ideal and score >= 85 else "amber" if score >= 60 else "red"
    return SizeFit(label, zones, round(misfit, 2), score, verdict)


def recommend(body: dict, sizes: list[tuple[str, dict]], category: str, style: str = "regular") -> tuple[SizeFit | None, list[SizeFit]]:
    fits = [fit_size(body, g, category, style, label) for label, g in sizes]
    fits = [f for f in fits if f.zones]
    if not fits:
        return None, []
    best = min(fits, key=lambda f: (f.misfit, -f.score))
    return best, fits


def outcome(best: SizeFit, fits: list[SizeFit]) -> str:
    """How a size check ended, for the brand's results: green or amber, or, when no size fits (red),
    which way the chart falls short. fits are in the chart's order, smallest first.
      red:above    the shopper is bigger than the largest size somewhere (it's the best, and tight)
      red:below    smaller than the smallest size (it's the best, and loose)
      red:between  a size in the middle is the best but still doesn't fit (shape, not size)"""
    if best.verdict != "red":
        return best.verdict
    snug = any(z.status == "snug" for z in best.zones)
    loose = any(z.status == "relaxed" for z in best.zones)
    if best is fits[-1] and snug:
        return "red:above"
    if best is fits[0] and loose and not snug:
        return "red:below"
    return "red:between"


# Fit Verified safety margin (cm): each zone must sit this far inside its comfortable range, so
# a typical Body Scan error (~1 cm) can't turn a "fits" into a return. Tuned in eval_phase2.py.
VERIFY_MARGIN = {"chest": 1.0, "waist": 1.0, "hip": 1.0, "shoulder": 0.5, "sleeve": 0.5, "inseam": 0.75}


def verifiable(f: SizeFit, category: str, style: str = "regular") -> bool:
    """Green, and every zone at least its margin away from both edges of its range."""
    if f.verdict != "green":
        return False
    r = ranges(category, style)
    for z in f.zones:
        lo, hi = r[z.zone]
        m = min(VERIFY_MARGIN.get(z.zone, 1.0), (hi - lo) / 3)  # narrow ranges keep some room
        if not (lo + m <= z.ease <= hi - m):
            return False
    return True


def summary(f: SizeFit, language: str | None = None) -> str:
    from . import i18n
    language = language or i18n.lang()
    off = [z for z in f.zones if z.status != "ideal"]
    return i18n.fit_summary([(z.zone, z.status) for z in off], language)


def alteration_steps(f: SizeFit) -> list[tuple[str, str, float]] | None:
    """A tailor fix, when only alterable zones are off and by a fixable amount: [(action, zone, cm)]."""
    off = [z for z in f.zones if z.status != "ideal"]
    if not off or len(off) > 2:
        return None
    steps = []
    for z in off:
        limit = ALTERABLE.get(z.zone)
        if limit is None or z.off_by > limit:
            return None
        amount = max(1.0, round(z.off_by * 2) / 2)  # nearest half cm, at least 1 cm
        if z.zone in ("sleeve", "inseam"):
            steps.append(("shorten" if z.status == "relaxed" else "let_down", z.zone, amount))
        else:
            steps.append(("take_in" if z.status == "relaxed" else "let_out", z.zone, amount))
    return steps


def alteration(f: SizeFit, language: str | None = None) -> str | None:
    from . import i18n
    language = language or i18n.lang()
    steps = alteration_steps(f)
    if not steps:
        return None
    allowance = any(a in ("let_out", "let_down") for a, _, _ in steps)
    return i18n.fit_alteration(steps, allowance, language)


def to_dict(f: SizeFit, category: str | None = None, style: str = "regular") -> dict:
    return {
        "size": f.label, "score": f.score, "verdict": f.verdict, "misfit": f.misfit, "summary": summary(f),
        "verifiable": verifiable(f, category, style) if category else None,
        "alteration": alteration(f),
        "zones": [{"zone": z.zone, "ease": z.ease, "status": z.status, "offBy": z.off_by} for z in f.zones],
    }
