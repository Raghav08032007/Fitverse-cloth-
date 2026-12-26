"""Occasion Planner: outfits from your own wardrobe for an occasion, and a packing list for trips.

Pure functions over plain dicts so they are easy to test. An item is
  {"id", "category", "kind", "style", "pattern", "colors": [{"name", "hex", "share"}],
   "lastWornAt": date|None, "wearCount": int}
An outfit is one one-piece, or a top with a bottom, plus at most one layer, one pair of
footwear and one accessory.

Every suggestion passes the occasion's dress code (banned categories, required styles, colours
to avoid). Within that, outfits are ranked by how well the style suits the occasion, colour
harmony, pattern balance and how long since you last wore the pieces.
"""

from __future__ import annotations

import colorsys
import itertools
from dataclasses import dataclass, field
from datetime import date, timedelta

from .wardrobe_tagger import CATEGORIES, NEUTRALS, PALETTE

# ------------------------------------------------------------------ dress codes


@dataclass(frozen=True)
class DressCode:
    label: str
    styles: dict[str, float]                    # how well each style suits; missing = not allowed
    banned: frozenset[str] = frozenset()        # categories never suggested
    avoid_main: frozenset[str] = frozenset()    # colours not to wear as the main colour
    prefer_colors: frozenset[str] = frozenset() # small bonus when the outfit features these
    quiet: bool = False                         # prefer solid, muted colours (office, interview)
    tip: str = ""


_SPORTY = frozenset({"track_pants", "sports_shoes", "flip_flops", "sweatshirt"})
OCCASIONS: dict[str, DressCode] = {
    "office": DressCode("Office", {"formal": 1.0, "casual": 0.55, "ethnic": 0.7},
                        _SPORTY | {"shorts", "lehenga", "heels"}, quiet=True,
                        tip="Collared shirts, trousers, kurtas or sarees in calm colours."),
    "interview": DressCode("Interview", {"formal": 1.0, "ethnic": 0.5},
                           _SPORTY | {"shorts", "jeans", "tshirt", "lehenga", "dress", "jumpsuit", "skirt", "heels", "sandals"},
                           quiet=True, tip="Formal and plain: a solid shirt and trousers, or a simple saree."),
    "wedding": DressCode("Wedding", {"festive": 1.0, "ethnic": 0.9, "formal": 0.55, "party": 0.6},
                         _SPORTY | {"shorts", "tshirt", "jeans", "leggings"},
                         avoid_main=frozenset({"white", "black"}),
                         prefer_colors=frozenset({"maroon", "red", "gold", "mustard", "magenta", "pink", "green", "teal", "purple", "orange", "yellow"}),
                         tip="Rich festive colours. All-white and all-black are avoided at many Indian weddings."),
    "temple": DressCode("Temple", {"ethnic": 1.0, "festive": 0.8, "formal": 0.4},
                        _SPORTY | {"shorts", "skirt", "jeans", "leggings", "dress", "jumpsuit", "heels"},
                        prefer_colors=frozenset({"white", "off-white", "cream", "yellow", "orange", "gold", "maroon", "green"}),
                        tip="Traditional and covered: dhoti or veshti, kurta, saree or salwar."),
    "festival": DressCode("Festival", {"festive": 1.0, "ethnic": 1.0, "party": 0.5, "casual": 0.3},
                          _SPORTY | {"shorts"},
                          prefer_colors=frozenset({"red", "maroon", "yellow", "orange", "gold", "mustard", "green", "pink", "magenta", "purple"}),
                          tip="Bright traditional wear for Diwali, Pongal, Onam and more."),
    "party": DressCode("Party", {"party": 1.0, "festive": 0.8, "formal": 0.8, "casual": 0.55},
                       frozenset({"track_pants", "sports_shoes", "flip_flops"}),
                       tip="Dress up: darker or bolder colours, a statement piece."),
    "casual": DressCode("Day out", {"casual": 1.0, "ethnic": 0.7, "sports": 0.5, "formal": 0.4},
                        frozenset({"lehenga"}), tip="Comfortable everyday wear."),
    "travel": DressCode("Travel", {"casual": 1.0, "sports": 0.8, "ethnic": 0.5, "formal": 0.3},
                        frozenset({"lehenga", "heels", "blazer"}),
                        tip="Comfortable pieces that mix and match."),
}

# ------------------------------------------------------------------ colour harmony


def _main(item: dict) -> str | None:
    cols = item.get("colors") or []
    return cols[0]["name"] if cols else None


def _hls(name: str) -> tuple[float, float, float]:
    h = PALETTE[name][0]
    r, g, b = (int(h[i: i + 2], 16) / 255 for i in (1, 3, 5))
    return colorsys.rgb_to_hls(r, g, b)


def colour_pair(a: str | None, b: str | None) -> tuple[float, str]:
    """How well two main colours go together, 0..1, with a reason."""
    if not a or not b or a not in PALETTE or b not in PALETTE:
        return 0.75, ""
    if a in NEUTRALS or b in NEUTRALS:
        if a == b and a in NEUTRALS:
            return 0.7, f"all {a}"
        return 1.0, "a neutral goes with anything"
    pair = {a, b}
    classics = [{"maroon", "gold"}, {"red", "gold"}, {"navy", "mustard"}, {"pink", "green"}, {"magenta", "green"},
                {"teal", "mustard"}, {"blue", "orange"}, {"purple", "gold"}, {"maroon", "mustard"}, {"navy", "peach"},
                {"brown", "sky blue"}, {"olive", "rust"}, {"red", "navy"}]
    if pair in classics:
        return 1.0, f"{a} with {b} is a classic pair"
    (h1, l1, s1), (h2, l2, s2) = _hls(a), _hls(b)
    if PALETTE[a][1] == PALETTE[b][1]:
        return (0.85, "tone on tone") if abs(l1 - l2) > 0.15 else (0.7, "very similar shades")
    d = abs(h1 - h2) * 360
    d = min(d, 360 - d)
    if d < 45:
        return 0.85, "neighbouring colours"
    if 150 <= d <= 210:
        return 0.75, "bold contrast"
    if abs(l1 - l2) > 0.35:  # a dark and a light shade usually work
        return 0.7, "light against dark"
    return 0.35, f"{a} and {b} may clash"


# ------------------------------------------------------------------ outfits


@dataclass
class Outfit:
    items: list[dict]
    score: float = 0.0
    reasons: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    @property
    def ids(self) -> list[int]:
        return [i["id"] for i in self.items]

    def to_dict(self) -> dict:
        return {"itemIds": self.ids, "score": round(self.score, 3), "reasons": self.reasons, "warnings": self.warnings}


def item_allowed(item: dict, code: DressCode) -> bool:
    if item["category"] in code.banned:
        return False
    if item["kind"] in ("footwear", "accessory"):
        return True  # footwear and accessories don't decide the dress code's style
    return item.get("style") in code.styles


def _days_since(d, today: date) -> int | None:
    if not d:
        return None
    if hasattr(d, "date"):
        d = d.date()
    return (today - d).days


def score_outfit(items: list[dict], code: DressCode, today: date, theme: frozenset[str] = frozenset(),
                 avoid: frozenset[str] = frozenset(), recent: set[frozenset] | None = None) -> Outfit | None:
    """None when the outfit breaks the dress code; otherwise a scored Outfit."""
    o = Outfit(items)
    if not all(item_allowed(i, code) for i in items):
        return None
    core = [i for i in items if i["kind"] in ("top", "bottom", "one_piece", "layer")]
    mains = [_main(i) for i in core]
    avoid_all = code.avoid_main | avoid
    # The piece that covers most of the body sets the look; don't let it be an avoided colour.
    lead = next((i for i in core if i["kind"] in ("one_piece", "top")), core[0])
    if _main(lead) in avoid_all:
        return None
    if all(m in avoid_all for m in mains if m):
        return None

    # 1. style suits the occasion (the weakest core piece counts most)
    fits = [code.styles[i["style"]] for i in core]
    style_s = 0.6 * min(fits) + 0.4 * sum(fits) / len(fits)
    if min(fits) >= 0.9:
        o.reasons.append(f"{core[0]['style'].capitalize()} wear suits {code.label.lower()}")
    # pieces of very different formality look odd together (formal shirt + track pants)
    styles = {i["style"] for i in core}
    if {"formal", "sports"} <= styles or {"festive", "sports"} <= styles:
        style_s *= 0.5
        o.warnings.append("Mixes sportswear with dressy pieces")

    # 2. colour harmony between the main pieces
    harm, why = 1.0, ""
    for a, b in itertools.combinations([m for m in mains if m], 2):
        s, r = colour_pair(a, b)
        if s < harm:
            harm, why = s, r
        elif s >= 1.0 and not why:
            why = r
    if harm < 0.5:
        o.warnings.append(why.capitalize())
    elif why and harm >= 0.85:
        o.reasons.append(why.capitalize())

    # 3. patterns: one busy piece is a statement, two compete
    busy = [i for i in core if i.get("pattern") not in (None, "solid")]
    pattern_s = 1.0 if len(busy) <= 1 else 0.6
    if len(busy) > 1:
        o.warnings.append("Two patterned pieces")
    if code.quiet:
        loud = [m for m in mains if m in {"magenta", "orange", "yellow", "red", "turquoise"}]
        pattern_s *= 0.85 if busy else 1.0
        pattern_s *= 0.8 if loud else 1.0

    # 4. colours the occasion or the family theme asks for
    feat = set(m for m in mains if m)
    for i in core:
        feat |= {c["name"] for c in (i.get("colors") or [])[1:]}
    bonus = 0.0
    if code.prefer_colors & feat:
        bonus += 0.05
    if theme:
        hit = theme & feat
        fam_hit = {PALETTE[t][1] for t in theme if t in PALETTE} & {PALETTE[f][1] for f in feat if f in PALETTE} - {"neutral"}
        if hit:
            bonus += 0.15
            o.reasons.append("Matches the theme: " + ", ".join(sorted(hit)))
        elif fam_hit:
            bonus += 0.08
            o.reasons.append("Close to the theme colours")

    # 5. freshness: pieces you haven't worn lately; never the exact outfit worn recently
    core_ids = frozenset(i["id"] for i in core)
    if recent and any(core_ids <= r for r in recent):
        return None
    gaps = [_days_since(i.get("lastWornAt"), today) for i in core]
    fresh = [1.0 if g is None or g >= 14 else 0.3 + 0.7 * max(0, g) / 14 for g in gaps]
    fresh_s = sum(fresh) / len(fresh)
    never = [i for i, g in zip(core, gaps) if g is None and not i.get("wearCount")]
    if never:
        o.reasons.append("Wears something you haven't worn yet")

    o.score = 0.4 * style_s + 0.3 * harm + 0.1 * pattern_s + 0.2 * fresh_s + bonus
    return o


def _extras(base: list[dict], pool: dict[str, list[dict]], code: DressCode, today, theme, avoid) -> list[dict]:
    """Add the layer / footwear / accessory that improves the outfit most (if any)."""
    best = list(base)
    cur = score_outfit(best, code, today, theme, avoid)
    for kind in ("layer", "accessory", "footwear"):
        top = None
        for x in pool.get(kind, []):
            if kind == "accessory" and not any(i["category"] in ("kurti", "kurta", "kurta_set", "salwar", "lehenga") for i in best):
                continue
            o = score_outfit(best + [x], code, today, theme, avoid)
            if o is None:
                continue
            # footwear completes an outfit, so take the best allowed pair even at equal score
            gain = o.score - (cur.score if cur else 0) + (0.05 if kind == "footwear" else 0.0)
            if gain > 0 and (top is None or o.score > top[0].score):
                top = (o, x)
        if top:
            best.append(top[1])
            cur = top[0]
    return best


def suggest(items: list[dict], occasion: str, today: date | None = None, n: int = 5,
            theme: list[str] | None = None, avoid: list[str] | None = None,
            recent: set[frozenset] | None = None) -> list[Outfit]:
    """Up to n different outfits for the occasion, best first."""
    code = OCCASIONS[occasion]
    today = today or date.today()
    theme_s, avoid_s = frozenset(theme or []), frozenset(avoid or [])
    pool: dict[str, list[dict]] = {}
    for i in items:
        if item_allowed(i, code):
            pool.setdefault(i["kind"], []).append(i)
    bases = [[o] for o in pool.get("one_piece", [])]
    bases += [[t, b] for t in pool.get("top", []) for b in pool.get("bottom", [])]
    scored = []
    for b in bases:
        o = score_outfit(b, code, today, theme_s, avoid_s, recent)
        if o:
            scored.append(o)
    scored.sort(key=lambda o: -o.score)
    picked: list[Outfit] = []
    uses: dict[int, int] = {}
    for o in scored:
        # variety: each piece at most twice across the suggestions
        if any(uses.get(i, 0) >= 2 for i in o.ids):
            continue
        full = score_outfit(_extras(o.items, pool, code, today, theme_s, avoid_s), code, today, theme_s, avoid_s, recent)
        picked.append(full or o)
        for i in o.ids:
            uses[i] = uses.get(i, 0) + 1
        if len(picked) >= n:
            break
    return picked


def missing_pieces(items: list[dict], occasion: str) -> list[str]:
    """What to buy when nothing in the wardrobe passes the dress code."""
    code = OCCASIONS[occasion]
    allowed = [i for i in items if item_allowed(i, code)]
    kinds = {i["kind"] for i in allowed}
    if "one_piece" in kinds or {"top", "bottom"} <= kinds:
        return []
    want = [k for k, (lbl, kind, sty, _) in CATEGORIES.items()
            if kind in ("top", "bottom", "one_piece") and k not in code.banned and code.styles.get(sty, 0) >= 0.9]
    if "top" in kinds:
        want = [k for k in want if CATEGORIES[k][1] == "bottom"]
    elif "bottom" in kinds:
        want = [k for k in want if CATEGORIES[k][1] == "top"]
    return [CATEGORIES[k][0] for k in want[:4]]


# ------------------------------------------------------------------ packing


def pack(items: list[dict], days: list[str], today: date | None = None, top_wears: int = 1,
         bottom_wears: int = 3, theme: list[str] | None = None) -> dict:
    """A trip: one outfit per day (each day has its own occasion), packing as few pieces as
    possible. Tops and one-pieces are worn top_wears times, bottoms up to bottom_wears, and
    footwear is reused freely. Prefers pieces that are already packed.

    Returns {"days": [{"occasion", "itemIds"} | {"occasion", "missing"}], "packed": [ids], "naive": int}
    """
    today = today or date.today()
    used: dict[int, int] = {}
    packed: list[int] = []
    plan = []
    limits = {"top": top_wears, "one_piece": top_wears, "bottom": bottom_wears, "layer": 99, "footwear": 99, "accessory": 99}
    # Hardest days first (fewest valid outfits), so a wedding day isn't left without its kurta.
    order = sorted(range(len(days)), key=lambda d: len(suggest(items, days[d], today, n=50, theme=theme)))
    result: dict[int, dict] = {}
    for d in order:
        occ = days[d]
        avail = [i for i in items if used.get(i["id"], 0) < limits[i["kind"]]]
        options = suggest(avail, occ, today, n=30, theme=theme)
        if not options:
            result[d] = {"occasion": occ, "itemIds": [], "missing": missing_pieces(items, occ) or ["fresh outfit"]}
            continue

        def cost(o: Outfit) -> float:
            new = sum(1 for i in o.ids if i not in packed)
            return o.score - 0.12 * new

        best = max(options, key=cost)
        for i in best.ids:
            used[i] = used.get(i, 0) + 1
            if i not in packed:
                packed.append(i)
        result[d] = {"occasion": occ, "itemIds": best.ids, "reasons": best.reasons}
    plan = [result[d] for d in range(len(days))]
    # Naive packing: a separate top and bottom (or one-piece) and shoes for every day.
    naive = 2 * len(days) + 1
    return {"days": plan, "packed": packed, "naive": naive}


def recent_outfits(wear_log: list[dict], occasion: str, today: date, days: int = 30) -> set[frozenset]:
    """Outfits worn for this kind of occasion in the last `days` days, so the same people
    don't see the same outfit twice."""
    out = set()
    for w in wear_log:
        if w["occasion"] == occasion and (today - w["wornOn"]).days <= days:
            out.add(frozenset(w["itemIds"]))
    return out


def trip_days(start: date, end: date, special: dict[str, str] | None = None, default: str = "travel") -> list[str]:
    n = (end - start).days + 1
    special = special or {}
    return [special.get((start + timedelta(days=i)).isoformat(), default) for i in range(max(1, n))]
