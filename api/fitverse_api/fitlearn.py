"""Size advice learns (Phase 14): fine-tune each brand's size advice from its own returns.

The signal: among shoppers who bought the size FitVerse suggested, how many sent it back as too
small and how many as too big. If a brand's kurtas come back "too tight" far more often than "too
loose", they fit smaller than the size chart says (a chart measured loosely, a fabric that's
cut close), and the advice should allow for it.

The model. For a shopper who bought the suggested size, how far the garment's ease sits from the
middle of the comfortable range is spread over about half a size either way (the engine picks the
nearest size), blurred by Body Scan error: u ~ Uniform(-h, h) + Normal(0, sigma), h = half the
chart's size step. If the garment really is delta cm bigger than the chart says (negative =
smaller), the shopper's real ease is u + delta - o, where o is any adjustment FitVerse was already
making when they shopped. They return it as too small when that falls below -T_small, as too big
above +T_big, each with probability q (not everyone returns a garment that's a bit off).

T comes from what's normal: the share of "too small" and "too big" returns among sized items at
other brands in the same category (or a default while there are too few), leaving out brands
already known to fit off their charts, and kept within half to double the default. delta gets a cautious
prior (Normal(0, 2 cm)), and the posterior is worked out on a grid. Advice changes only when the
whole 95% range is on one side of zero (and of what's already applied) and the estimate is at least
0.75 cm, in half-cm steps, never by more than 4 cm. Because the model is simpler than real shoppers,
its ranges are widened by a quasi-likelihood factor of 1.5 (checked in eval_phase14.py).

Lengths (sleeve, inseam) are learned the same way from "too short" and "too long" returns.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from statistics import median

from sqlalchemy import select

from .db import SessionLocal, utcnow
from .models import Brand, FitAdjustment, FitOptOut, Product, ProductSize, Sale

ROUND = ("chest", "waist", "hip")
LENGTH = ("sleeve", "inseam")
BOTTOMS = ("trousers", "jeans")
Q = 0.5                     # share of shoppers who return a garment that's beyond their tolerance
SIGMA = {"round": 1.5, "length": 1.0}          # Body Scan error, cm
DEFAULT_RATE = {"round": (0.03, 0.03), "length": (0.01, 0.01)}  # normal too-small / too-big share
PRIOR_SD = 2.0              # cm, for a brand's category
PRODUCT_SD = 1.5            # cm, how far one product may differ from its category
MIN_ITEMS = 30              # sized items before anything is shown
MIN_PRODUCT_ITEMS = 40      # before a product gets its own figure
BASELINE_MIN = 500          # pooled sized items at other brands before their rates replace the default
MAX_CM = 4.0
MIN_CHANGE_CM = 0.75         # smaller than this barely moves anyone's size, and is more likely the model than the brand
OVERDISPERSION = 1.5         # the model is simpler than real shoppers: widen its ranges (quasi-likelihood)
WINDOW_DAYS = 365
GRID = [round(-8 + 0.05 * i, 2) for i in range(321)]


# ------------------------------------------------------------------ return reasons

_NOT = r"(?<!not )(?<!n't )(?<!no )"
_WORDS = {
    "short": [r"too short", r"short(er)? (in|at) (length|the sleeves?|sleeves?|legs?)", r"sleeves? (are |were |is )?short",
              r"length (is |was )?(too )?(short|less)", r"chhota length", r"kam lamba"],
    "long": [r"too long", r"long(er)? (in|at) (length|the sleeves?|sleeves?|legs?)", r"sleeves? (are |were |is )?long",
             r"length (is |was )?(too )?(long|more)", r"zyada lamba", r"bahut lamba"],
    "small": [r"tight", r"too small", r"small(er)?\b", r"snug", r"narrow", r"chh?ota", r"tang", r"size up", r"didn'?t fit .*(chest|waist|hip)",
              r"could(n'?t| not) (button|close|zip)", r"fitted too", r"one size (up|bigger)", r"runs small"],
    "large": [r"loose", r"too (big|large)", r"\bbig(ger)?\b", r"\blarge\b", r"baggy", r"oversized?", r"bada", r"dh?ee?la", r"size down",
              r"wide", r"one size (down|smaller)", r"runs (big|large)", r"hanging"],
}
# Indian scripts and their English-letter forms (Tanglish, Hinglish, Tenglish, Kanglish, Manglish).
# These languages put "not" after the word: as the next word ("டைட் இல்லை", "टाइट नहीं", "ಟೈಟ್ ಆಗಿಲ್ಲ"),
# after a little "-ly" word ("tight ga ledu"), or joined on ("ಚಿಕ್ಕದಲ್ಲ", "വലുതല്ല", "బిగుతుగాలేదు").
# No \b: Indic vowel signs aren't word letters to re. Borrowed words lose their final virama when
# they take an ending (ലൂസ് -> ലൂസാണ്, ಟೈಟ್ -> ಟೈಟಾಗಿದೆ), so those patterns stop before it.
_NEG_WORD = (r"नहीं|नही|இல்ல|లేదు|కాదు|ಇಲ್ಲ|ಅಲ್ಲ|ಆಗಿಲ್ಲ|ಆಗಲ್ಲ|ഇല്ല|അല്ല|ആയില്ല"
             r"|illa|ledu|ledhu|kaadu|alla|aagilla|agilla")
_NEG_JOINED = r"ಲ್ಲ|ല്ല|లేదు"
_AFTER_NOT = r"(?!\S*?(" + _NEG_JOINED + r")|\S*\s+((ga|gaa|aa|-a)\s+)?(" + _NEG_WORD + r"))"
_INDIC = {
    "short": [r"लंबाई (में )?(कम|छोटी)", r"(आस्तीन|बाजू|बाँह) (बहुत )?छोटी", r"छोटी लंबाई",
              r"நீளம் (குறைவு|கம்மி|போதவில்லை|பத்தல|போதல)", r"குட்டை", r"neelam (kammi|kuraivu|pathala|kurav|kuranj)", r"kuttai",
              r"పొడవు (తక్కువ|సరిపోలేదు|చాలలేదు)", r"పొట్టి", r"podavu (takkuva|thakkuva|saripoledu)", r"potti",
              r"ಉದ್ದ (ಕಡಿಮೆ|ಸಾಲದು|ಸಾಲುತ್ತಿಲ್ಲ)", r"ಗಿಡ್ಡ", r"udda (kadime|saaladu|saladu)", r"gidda",
              r"നീളം (കുറവ|കുറഞ്ഞ|പോരാ|തികയുന്നില്ല)", r"നീളക്കുറവ"],
    "long": [r"लंबाई (में )?(ज़्यादा|ज्यादा|अधिक)", r"(बहुत|ज़्यादा|ज्यादा) लंब[ाीे]", r"(आस्तीन|बाजू) (बहुत )?लंबी",
             r"நீளம் (அதிகம்|ஜாஸ்தி|ரொம்ப)", r"ரொம்ப நீள", r"நீளமா", r"romba neelam", r"neelam (adhigam|jaasthi|jasthi|kooduthal|kuduthal|koodi)",
             r"పొడవు (ఎక్కువ|జాస్తి)", r"చాలా పొడవు", r"పొడవుగా", r"podavu (ekkuva|jaasthi|jasthi)", r"chala podavu",
             r"ಉದ್ದ (ಹೆಚ್ಚು|ಜಾಸ್ತಿ)", r"ತುಂಬಾ ಉದ್ದ", r"ಉದ್ದವಾಗಿ", r"udda (jaasti|jasti|hechchu|hechu)", r"thumba udda",
             r"നീളം (കൂടുതൽ|കൂടി|കൂടുതലാ)", r"നീളക്കൂടുതൽ", r"വളരെ നീള"],
    "small": [r"तंग", r"टाइट", r"छोट[ाीे]", r"कस[ाीे] ", r"இறுக்க", r"டைட்", r"சிறிய", r"சின்ன", r"பத்தல", r"பத்தவில்லை",
              r"chinna", r"pathala", r"pathale", r"irukk?am",
              r"బిగుతు", r"బిగువు", r"టైట", r"చిన్నగా", r"చిన్నది", r"bigutu", r"biguvu",
              r"ಬಿಗಿ", r"ಟೈಟ", r"ಚಿಕ್ಕದ", r"ಸಣ್ಣದ", r"\bbigi", r"chikkad", r"sannad",
              r"ഇറുക", r"ടൈറ്റ", r"ചെറുത", r"iruki", r"cheruth"],
    "large": [r"ढील[ाीे]", r"बड़[ाीे]", r"बड[ाीे]", r"लूज़?", r"தளர்", r"லூஸ்", r"லூசா", r"பெரிய", r"பெரிசு", r"பெருசு", r"பெருசா",
              r"தொள", r"perus", r"periy", r"thalarv",
              r"వదులు", r"లూజ", r"పెద్దగా", r"పెద్దది", r"vadulu", r"pedda",
              r"ಸಡಿಲ", r"ಲೂಸ", r"ದೊಡ್ಡದ", r"sadila", r"doddad",
              r"അയഞ്ഞ", r"അയവ", r"ലൂസ", r"വലുത", r"ayanj", r"ayav", r"valuth"],
}
# English words get the after-check too: "tight ga ledu", "loose alla".
_PAT = {k: [re.compile(_NOT + p + _AFTER_NOT) for p in v] + [re.compile(p + _AFTER_NOT) for p in _INDIC[k]] for k, v in _WORDS.items()}
FITS = ("small", "large", "short", "long", "other")


def fit_direction(reason: str | None, fit: str | None = None) -> str | None:
    """small | large | short | long when a return was about fit; "other" when it gives a reason that
    isn't (colour, damage, changed mind); None when there's no reason at all. A structured fit value
    wins over the text."""
    if fit in FITS:
        return fit
    text = (reason or "").strip().lower()
    if not text:
        return None
    for kind in ("short", "long", "small", "large"):      # lengths first: "too short" isn't "small"
        if any(p.search(text) for p in _PAT[kind]):
            return kind
    return "other"


# ------------------------------------------------------------------ the model (pure functions)

def _G(z: float) -> float:
    return z * 0.5 * (1 + math.erf(z / math.sqrt(2))) + math.exp(-z * z / 2) / math.sqrt(2 * math.pi)


def cdf(x: float, h: float, sigma: float) -> float:
    """P(u <= x) for u ~ Uniform(-h, h) + Normal(0, sigma)."""
    return max(0.0, min(1.0, sigma / (2 * h) * (_G((x + h) / sigma) - _G((x - h) / sigma))))


def threshold(rate: float, h: float, sigma: float) -> float:
    """T with q * P(u < -T) = rate (bisection)."""
    target = min(max(rate / Q, 1e-6), 0.49)
    lo, hi = 0.0, h + 8 * sigma
    for _ in range(60):
        mid = (lo + hi) / 2
        if cdf(-mid, h, sigma) > target:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


@dataclass
class Estimate:
    mean: float
    low: float
    high: float
    items: int
    smaller: int
    bigger: int


def posterior(groups: list[tuple[float, int, int, int]], h: float, sigma: float, t_small: float, t_big: float,
              prior_mean: float = 0.0, prior_sd: float = PRIOR_SD) -> Estimate:
    """groups: (offset applied when sold, kept, returned smaller, returned bigger)."""
    logp = []
    for d in GRID:
        lp = -0.5 * ((d - prior_mean) / prior_sd) ** 2
        for o, kept, small, big in groups:
            e = d - o
            ps = max(1e-9, Q * cdf(-t_small - e, h, sigma))
            pb = max(1e-9, Q * (1 - cdf(t_big - e, h, sigma)))
            lp += small * math.log(ps) + big * math.log(pb) + kept * math.log(max(1e-9, 1 - ps - pb))
        logp.append(lp)
    prior = [-0.5 * ((d - prior_mean) / prior_sd) ** 2 for d in GRID]
    logp = [pr + (v - pr) / OVERDISPERSION for v, pr in zip(logp, prior)]
    top = max(logp)
    w = [math.exp(v - top) for v in logp]
    total = sum(w)
    w = [v / total for v in w]
    mean = sum(d * p for d, p in zip(GRID, w))
    acc, low, high = 0.0, GRID[0], GRID[-1]
    for d, p in zip(GRID, w):
        if acc < 0.025 <= acc + p:
            low = d
        if acc < 0.975 <= acc + p:
            high = d
        acc += p
    n = sum(k + s + b for _, k, s, b in groups)
    return Estimate(round(mean, 2), low, high, n, sum(s for _, _, s, _ in groups), sum(b for *_, b in groups))


def decide(est: Estimate, current: float = 0.0) -> float:
    """What to apply: keep the current adjustment while the 95% range still includes it; otherwise
    move to the estimate (half-cm steps, at most 4 cm), or back to 0 when the range includes 0."""
    if est.items < MIN_ITEMS or est.low <= current <= est.high:
        return current
    if est.low <= 0 <= est.high or abs(est.mean) < MIN_CHANGE_CM:
        return 0.0
    return max(-MAX_CM, min(MAX_CM, round(est.mean * 2) / 2))


def half_step(charts: list[list[dict]], zones: str, category: str) -> float:
    """Half the typical size step of the main zone across a family's charts."""
    if zones == "round":
        keys = ("waist", "hip") if category in BOTTOMS else ("chest", "waist")
    else:
        keys = ("inseam",) if category in BOTTOMS else ("sleeve",)
    steps = []
    for chart in charts:
        for k in keys:
            vals = [s[k] for s in chart if s.get(k) is not None]
            if len(vals) >= 2:
                steps += [abs(b - a) for a, b in zip(vals, vals[1:]) if b != a]
                break
    lo = 1.0 if zones == "round" else 0.5
    return max(lo, min(5.0, median(steps) / 2)) if steps else (3.0 if zones == "round" else 1.0)


def apply(garment: dict, offsets: dict) -> dict:
    """A size's measurements as they really fit, after what's been learned."""
    out = dict(garment)
    for zones, keys in (("round", ROUND), ("length", LENGTH)):
        d = offsets.get(zones) or 0.0
        if d:
            for k in keys:
                if out.get(k) is not None:
                    out[k] = round(out[k] + d, 1)
    return out


def note(offsets: dict, language: str | None = None) -> str | None:
    from . import i18n
    language = language or i18n.lang()
    r, ln = offsets.get("round") or 0, offsets.get("length") or 0
    return i18n.fit_note(r, ln, language)


# ------------------------------------------------------------------ with the database

def _current_rows(brand_id: int) -> list[FitAdjustment]:
    return list(SessionLocal.scalars(select(FitAdjustment).where(FitAdjustment.brand_id == brand_id, FitAdjustment.valid_to.is_(None))))


def _optouts(brand_id: int) -> set[tuple[str, int, str]]:
    return {(o.category, o.product_key, o.zones) for o in SessionLocal.scalars(select(FitOptOut).where(FitOptOut.brand_id == brand_id))}


def offsets_for(p: Product, brand: Brand | None = None) -> dict:
    """What to allow for when advising on this product now: {"round": cm, "length": cm}."""
    brand = brand or SessionLocal.get(Brand, p.brand_id)
    if not brand or not brand.fit_learning:
        return {}
    off = _optouts(brand.id)
    rows = [r for r in _current_rows(brand.id) if r.category == p.category and r.product_id in (None, p.id)]
    out = {}
    for zones in ("round", "length"):
        if (p.category, 0, zones) in off or (p.category, p.id, zones) in off:
            continue
        mine = [r for r in rows if r.zones == zones and r.product_id == p.id]
        fam = [r for r in rows if r.zones == zones and r.product_id is None]
        row = (mine or fam or [None])[0]
        if row and row.delta_cm:
            out[zones] = row.delta_cm
    return out


def _offset_at(history: list[FitAdjustment], category: str, product_id: int, zones: str, at: datetime) -> float:
    def live(r):
        return r.category == category and r.zones == zones and r.valid_from <= at and (r.valid_to is None or at < r.valid_to)
    mine = [r for r in history if live(r) and r.product_id == product_id]
    fam = [r for r in history if live(r) and r.product_id is None]
    row = (mine or fam or [None])[0]
    return row.delta_cm if row else 0.0


def _outcomes(lines: list[Sale]) -> dict[str, tuple[int, int, int]]:
    """Per zone group: (kept, smaller, bigger) over sized lines whose outcome is known."""
    out = {"round": [0, 0, 0], "length": [0, 0, 0]}
    for s in lines:
        kept = s.qty - s.returned_qty
        back = s.returned_qty
        fit = s.return_fit
        if back and fit is None:                  # a return with no reason: outcome unknown, leave those out
            back = 0
        for zones, small, big in (("round", "small", "large"), ("length", "short", "long")):
            k = kept + (back if fit not in (small, big) else 0)   # returned for another reason: it fitted
            out[zones][0] += k
            out[zones][1] += back if fit == small else 0
            out[zones][2] += back if fit == big else 0
    return {z: tuple(v) for z, v in out.items()}


def _sized_lines(brand_ids: list[int] | None, since: datetime) -> list[Sale]:
    q = select(Sale).where(Sale.product_id.is_not(None), Sale.checked_size.is_not(None), Sale.ordered_at >= since)
    if brand_ids is not None:
        q = q.where(Sale.brand_id.in_(brand_ids))
    return [s for s in SessionLocal.scalars(q) if (s.checked_size or "").upper() == s.size_label.upper()]


def baseline_rates(small: int, big: int, n: int, zones: str) -> tuple[float, float]:
    """The usual too-small / too-big share, from pooled counts: the default until there's enough, and
    never outside half to double the default. A quarter of shoppers sending back a well-charted
    garment as too tight is never "usual": it means the pool is full of brands that run small."""
    d_small, d_big = DEFAULT_RATE[zones]
    if n < BASELINE_MIN:
        return d_small, d_big
    clamp = lambda r, d: min(max(r, d / 2), d * 2)            # noqa: E731
    return clamp(small / n, d_small), clamp(big / n, d_big)


def _known_off(history: dict[int, list[FitAdjustment]], category: str, zones: str) -> set[int]:
    """Brands whose category is already known to fit off its chart: not "usual"."""
    return {b for b, rows in history.items()
            if any(r.valid_to is None and r.delta_cm and r.category == category and r.zones == zones and r.product_id is None for r in rows)}


def baseline(category: str, zones: str, exclude_brand: int, lines: list[Sale], products: dict[int, Product],
             history: dict[int, list[FitAdjustment]]) -> tuple[float, float, int]:
    """Usual too-small / too-big share among sized items at other brands whose charts we believe
    (sold with no adjustment, and not already known to fit off)."""
    off = _known_off(history, category, zones) | {exclude_brand}
    pool = [s for s in lines if s.brand_id not in off and products.get(s.product_id) is not None
            and products[s.product_id].category == category
            and _offset_at(history.get(s.brand_id, []), category, s.product_id, zones, s.ordered_at) == 0]
    kept, small, big = _outcomes(pool)[zones]
    n = kept + small + big
    return (*baseline_rates(small, big, n, zones), n)


def learn_brand(brand: Brand, now: datetime | None = None, _cache: dict | None = None) -> list[dict]:
    """Work out (and save) what this brand's returns say. Returns one entry per family and product."""
    now = now or utcnow()
    since = now - timedelta(days=WINDOW_DAYS)
    cache = _cache if _cache is not None else {}
    if "lines" not in cache:
        cache["lines"] = _sized_lines(None, since)
        pids = {s.product_id for s in cache["lines"]}
        cache["products"] = {p.id: p for p in SessionLocal.scalars(select(Product).where(Product.id.in_(pids)))} if pids else {}
        hist: dict[int, list[FitAdjustment]] = {}
        for r in SessionLocal.scalars(select(FitAdjustment)):
            hist.setdefault(r.brand_id, []).append(r)
        cache["history"] = hist
    lines, products, history = cache["lines"], cache["products"], cache["history"]
    mine_hist = history.get(brand.id, [])
    my_products = {p.id: p for p in SessionLocal.scalars(select(Product).where(Product.brand_id == brand.id))}
    charts: dict[int, list[dict]] = {}
    for s in SessionLocal.scalars(select(ProductSize).where(ProductSize.product_id.in_(list(my_products) or [0])).order_by(ProductSize.position)):
        charts.setdefault(s.product_id, []).append(s.values())
    mine = [s for s in lines if s.brand_id == brand.id and s.product_id in my_products]
    current = {(r.category, r.product_id, r.zones): r for r in _current_rows(brand.id)}
    report = []
    for category in sorted({my_products[s.product_id].category for s in mine}):
        fam_lines = [s for s in mine if my_products[s.product_id].category == category]
        fam_charts = [charts.get(p.id, []) for p in my_products.values() if p.category == category]
        for zones in ("round", "length"):
            h, sigma = half_step(fam_charts, zones, category), SIGMA[zones]
            r_small, r_big, pooled = baseline(category, zones, brand.id, lines, products, history)
            ts, tb = threshold(r_small, h, sigma), threshold(r_big, h, sigma)

            def groups_of(ls):
                by_o: dict[float, list[Sale]] = {}
                for s in ls:
                    by_o.setdefault(_offset_at(mine_hist, category, s.product_id, zones, s.ordered_at), []).append(s)
                return [(o, *_outcomes(v)[zones]) for o, v in by_o.items()]

            fam = posterior(groups_of(fam_lines), h, sigma, ts, tb)
            if fam.smaller + fam.bigger == 0 and zones == "length":
                continue                          # no length returns at all: nothing to say
            cur = current.get((category, None, zones))
            applied = decide(fam, cur.delta_cm if cur else 0.0)
            _save(brand.id, category, None, zones, fam, applied, cur, now)
            report.append({"category": category, "productId": None, "zones": zones, "applied": applied, "estimate": fam})
            for pid in sorted({s.product_id for s in fam_lines}):
                pl = [s for s in fam_lines if s.product_id == pid]
                if sum(s.qty for s in pl) < MIN_PRODUCT_ITEMS:
                    continue
                est = posterior(groups_of(pl), h, sigma, ts, tb, prior_mean=fam.mean, prior_sd=PRODUCT_SD)
                pcur = current.get((category, pid, zones))
                papplied = decide(est, pcur.delta_cm if pcur else applied)
                if papplied == applied and not pcur:
                    continue                      # the product fits like the rest of its category
                _save(brand.id, category, pid, zones, est, papplied, pcur, now)
                report.append({"category": category, "productId": pid, "zones": zones, "applied": papplied, "estimate": est})
    SessionLocal.commit()
    return report


def _save(brand_id: int, category: str, product_id: int | None, zones: str, est: Estimate, applied: float,
          cur: FitAdjustment | None, now: datetime) -> None:
    fields = dict(estimate_cm=est.mean, low_cm=est.low, high_cm=est.high, items=est.items, smaller=est.smaller, bigger=est.bigger)
    if cur and cur.delta_cm == applied:
        for k, v in fields.items():               # same advice: refresh the evidence in place
            setattr(cur, k, v)
        return
    if cur:
        cur.valid_to = now
    SessionLocal.add(FitAdjustment(brand_id=brand_id, category=category, product_id=product_id, zones=zones,
                                   delta_cm=applied, valid_from=now, **fields))


def learn_all(now: datetime | None = None) -> dict:
    cache: dict = {}
    done = changed = 0
    for b in SessionLocal.scalars(select(Brand).where(Brand.paused_at.is_(None))):
        before = {(r.category, r.product_id, r.zones): r.delta_cm for r in _current_rows(b.id)}
        learn_brand(b, now, cache)
        after = {(r.category, r.product_id, r.zones): r.delta_cm for r in _current_rows(b.id)}
        done += 1
        changed += sum(1 for k, v in after.items() if before.get(k, 0.0) != v)
    return {"brands": done, "changed": changed}
