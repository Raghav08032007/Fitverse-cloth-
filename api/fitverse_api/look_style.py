"""Phase 6 · Complete Look: styling rules.

Pure functions over plain values, so they are easy to test:
  undertone_from_answers   three quick questions → warm / neutral / cool
  colours_for              clothing colours, lipstick shades, hair colours and metal that suit
                           a skin depth (light / medium / deep) and undertone
  face_tips                glasses frames, earrings and hairstyles for a face shape
  suggest_look             makeup, hair, metal and accessories for an outfit and an occasion

The rules follow common colour-analysis and stylist guidance (warm undertones with earthy and
golden colours, cool undertones with jewel tones and silver; contrast and depth decide how
bold a colour can go). They are advice, not measurements; each suggestion says why.
"""

from __future__ import annotations

from .planner import OCCASIONS, colour_pair
from .wardrobe_tagger import NEUTRALS, PALETTE

DEPTHS = ("light", "medium", "deep")
UNDERTONES = ("warm", "neutral", "cool")


def depth_of(tone: int) -> str:
    return "light" if tone <= 3 else "medium" if tone <= 6 else "deep"


# ------------------------------------------------------------------ undertone quiz

QUIZ = [
    {"key": "veins", "question": "Look at the veins on the inside of your wrist in daylight. They look…",
     "options": [{"value": "green", "label": "Greenish", "lean": "warm"}, {"value": "blue", "label": "Blue or purple", "lean": "cool"},
                 {"value": "both", "label": "Hard to say", "lean": "neutral"}]},
    {"key": "metal", "question": "Which jewellery makes your skin look brighter?",
     "options": [{"value": "gold", "label": "Gold", "lean": "warm"}, {"value": "silver", "label": "Silver", "lean": "cool"},
                 {"value": "both", "label": "Both look good", "lean": "neutral"}]},
    {"key": "sun", "question": "In strong sun, your skin usually…",
     "options": [{"value": "tans", "label": "Tans easily", "lean": "warm"}, {"value": "burns", "label": "Turns pink or burns", "lean": "cool"},
                 {"value": "both", "label": "Burns, then tans", "lean": "neutral"}]},
]


def undertone_from_answers(answers: dict[str, str]) -> str:
    """Majority of the answers' leanings; a tie or a split goes to neutral."""
    leans = []
    for q in QUIZ:
        v = answers.get(q["key"])
        opt = next((o for o in q["options"] if o["value"] == v), None)
        if opt is None:
            raise ValueError(f"Answer the question: {q['question']}")
        leans.append(opt["lean"])
    warm, cool = leans.count("warm"), leans.count("cool")
    if warm >= 2 and cool == 0 or warm == 3:
        return "warm"
    if cool >= 2 and warm == 0 or cool == 3:
        return "cool"
    return "neutral"


# ------------------------------------------------------------------ colours that suit you

# Clothing colours (names from the wardrobe palette, so they match wardrobe tags)
_CLOTHES = {
    "warm": ["mustard", "rust", "olive", "peach", "orange", "teal", "gold", "cream", "brown", "maroon"],
    "cool": ["blue", "navy", "purple", "magenta", "pink", "teal", "lavender", "white", "grey", "red"],
    "neutral": ["teal", "maroon", "pink", "navy", "green", "off-white", "mustard", "purple", "blue", "peach"],
}
_AVOID = {
    "warm": ["silver", "light blue", "lavender"],
    "cool": ["orange", "mustard", "khaki"],
    "neutral": [],
}
# Depth decides how strong: light skin looks best in mid-tones, deep skin carries saturated and
# very light colours well, medium skin wears most.
_DEPTH_BOOST = {
    "light": {"peach", "light pink", "light blue", "lavender", "mint", "sky blue", "teal", "navy"},
    "medium": {"teal", "maroon", "mustard", "green", "magenta", "rust", "navy"},
    "deep": {"yellow", "white", "magenta", "turquoise", "green", "orange", "blue", "red", "gold"},
}
_DEPTH_AVOID = {"light": {"yellow"}, "medium": set(), "deep": {"brown", "khaki", "beige"}}

# Lipsticks: name, hex, finish idea (per depth × undertone)
LIPSTICKS = {
    ("light", "warm"): [("Peach nude", "#d39a83"), ("Coral", "#e0705a"), ("Warm red", "#c1302a"), ("Terracotta", "#b5563f")],
    ("light", "neutral"): [("Rose nude", "#c98f88"), ("Dusty rose", "#bb6a74"), ("Classic red", "#b8262f"), ("Berry", "#94304d")],
    ("light", "cool"): [("Pink nude", "#d4a0a3"), ("Rose", "#c25a7c"), ("Blue red", "#a91c3a"), ("Raspberry", "#a32a5a")],
    ("medium", "warm"): [("Caramel nude", "#a96c52"), ("Terracotta", "#a44e36"), ("Brick red", "#962b22"), ("Burnt orange", "#b8462a")],
    ("medium", "neutral"): [("Mauve nude", "#a2675f"), ("Rosewood", "#8f4a4c"), ("Cherry red", "#a0202c"), ("Berry", "#86294a")],
    ("medium", "cool"): [("Mauve", "#a06473"), ("Berry", "#8a2a4c"), ("Ruby", "#9b1b33"), ("Plum", "#6e2a4a")],
    ("deep", "warm"): [("Chocolate nude", "#7a4a35"), ("Brick", "#7e2a1e"), ("Orange red", "#c03a1e"), ("Bronze", "#8a4b2a")],
    ("deep", "neutral"): [("Cocoa nude", "#6e4236"), ("Wine", "#6b1a2e"), ("True red", "#a8182a"), ("Deep berry", "#701f42")],
    ("deep", "cool"): [("Plum", "#5e2340"), ("Wine", "#6b1a2e"), ("Fuchsia", "#b0186a"), ("Deep berry", "#7a1f45")],
}

# Hair colours for the Trial Room's Hair Colour tool, by undertone
HAIR = {
    "warm": [("Copper", "#9a4a22"), ("Golden brown", "#7a5230"), ("Caramel highlights", "#a8743f"), ("Mahogany", "#5e2a1c")],
    "cool": [("Burgundy", "#5c1628"), ("Ash brown", "#5a4a42"), ("Plum", "#4a2238"), ("Blue black", "#1a1c26")],
    "neutral": [("Chocolate brown", "#4a2e22"), ("Mahogany", "#5e2a1c"), ("Burgundy", "#5c1628"), ("Soft black", "#231d1b")],
}

METAL = {"warm": "gold", "cool": "silver", "neutral": "gold or silver"}


def colours_for(depth: str, undertone: str) -> dict:
    if depth not in DEPTHS or undertone not in UNDERTONES:
        raise ValueError("Unknown skin depth or undertone.")
    base = list(_CLOTHES[undertone])
    boost = [c for c in _DEPTH_BOOST[depth] if c not in base and c not in _AVOID[undertone]]
    picks = [c for c in base if c not in _DEPTH_AVOID[depth]][:8] + sorted(boost)[: 10 - min(8, len(base))]
    avoid = sorted(set(_AVOID[undertone]) | (_DEPTH_AVOID[depth] - set(picks)))
    why = {
        "warm": "Warm undertones glow in earthy, golden and spicy colours; icy pastels can look grey on you.",
        "cool": "Cool undertones shine in jewel tones, blues and berry shades; orange-yellows can look sallow.",
        "neutral": "Neutral undertones can wear both warm and cool colours; muted jewel tones are especially good.",
    }[undertone]
    depth_why = {
        "light": "With lighter skin, mid-tones and soft colours keep you in focus.",
        "medium": "Medium skin carries rich, earthy and jewel colours well.",
        "deep": "Deep skin carries saturated brights and crisp white beautifully.",
    }[depth]
    return {
        "clothes": [{"name": c, "hex": PALETTE[c][0]} for c in picks],
        "avoid": [{"name": c, "hex": PALETTE[c][0]} for c in avoid if c in PALETTE],
        "lipsticks": [{"name": n, "hex": h} for n, h in LIPSTICKS[(depth, undertone)]],
        "hair": [{"name": n, "hex": h} for n, h in HAIR[undertone]],
        "metal": METAL[undertone],
        "why": f"{why} {depth_why}",
    }


# ------------------------------------------------------------------ face shape tips

FACE_TIPS = {
    "oval": {"about": "Balanced length and width: most styles suit you.",
             "frames": ["Most frames, including square, aviator and cat-eye"],
             "earrings": ["Almost any: studs, jhumkas, hoops, drops"],
             "hair": ["Most cuts; try long layers, a lob or a sleek bun", "Short: a textured crop or classic side part"]},
    "round": {"about": "Width and length are close, with soft curves at the jaw.",
              "frames": ["Rectangular or square frames add angles", "Avoid small round frames"],
              "earrings": ["Long drops and linear jhumkas lengthen the face", "Avoid big round hoops"],
              "hair": ["Long layers past the chin, a side part, volume on top", "Short: height on top with shorter sides"]},
    "square": {"about": "A strong, wide jaw, about as wide as the forehead.",
               "frames": ["Round or oval frames soften the angles", "Avoid boxy frames"],
               "earrings": ["Hoops, round studs and curved chandbalis", "Avoid square or geometric drops"],
               "hair": ["Soft waves, side-swept bangs, layers around the jaw", "Short: a textured top with a soft fringe"]},
    "heart": {"about": "A wider forehead and cheekbones narrowing to a pointed chin.",
              "frames": ["Bottom-heavy, rimless or aviator frames", "Avoid heavy top-line frames"],
              "earrings": ["Earrings wider at the bottom: jhumkas, chandeliers, teardrops"],
              "hair": ["A chin-length bob, side bangs, volume at the jaw", "Short: a longer fringe swept to the side"]},
    "oblong": {"about": "Longer than it is wide, with a straight cheek line.",
               "frames": ["Tall, oversized or decorative frames", "Avoid narrow, small frames"],
               "earrings": ["Studs, short wide drops and big hoops", "Avoid very long linear earrings"],
               "hair": ["Bangs and waves at the sides add width", "Avoid very long straight hair; short: fuller sides"]},
    "diamond": {"about": "Wide cheekbones with a narrower forehead and chin.",
                "frames": ["Oval, cat-eye or rimless frames", "Avoid narrow frames"],
                "earrings": ["Studs, teardrops and chandbalis wider at the bottom"],
                "hair": ["A side-swept fringe and chin-length layers", "Short: fuller at the forehead"]},
}


def face_tips(shape: str) -> dict:
    if shape not in FACE_TIPS:
        raise ValueError("Unknown face shape.")
    return {"shape": shape, **FACE_TIPS[shape]}


# ------------------------------------------------------------------ a complete look for an outfit

# How bold the makeup goes for each occasion (0 natural .. 3 dramatic) and the accessories that
# suit it (Trial Room sample ids from Phase 5).
_OCCASION_LOOK = {
    "office": (0, ["watch"]), "interview": (0, ["watch"]),
    "wedding": (3, ["jhumka", "tikka", "kundan", "bangles"]), "temple": (1, ["jhumka", "bangles"]),
    "festival": (2, ["jhumka", "bangles", "nosepin"]), "party": (3, ["jhumka", "ring"]),
    "casual": (1, ["aviators", "watch"]), "travel": (0, ["aviators", "watch"]),
}
_EYES = ["Kajal only", "Kajal and thin liner", "Winged liner and soft shimmer", "Winged liner and shimmer shadow"]


def _hex_lum(h: str) -> float:
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _metal_for(outfit: list[str], undertone: str | None) -> tuple[str, str]:
    warm = sum(1 for c in outfit if PALETTE.get(c, ("", ""))[1] in ("yellow", "orange", "brown", "red") or c in ("gold", "cream", "beige", "olive", "maroon"))
    cool = sum(1 for c in outfit if PALETTE.get(c, ("", ""))[1] in ("blue", "purple", "teal", "pink") or c in ("silver", "grey", "white", "charcoal"))
    if warm > cool:
        return "gold", "gold picks up the warm colours of the outfit"
    if cool > warm:
        return "silver", "silver suits the cool colours of the outfit"
    if undertone == "cool":
        return "silver", "silver suits your cool undertone"
    return "gold", "gold suits " + ("your warm undertone" if undertone == "warm" else "this outfit")


def suggest_look(outfit_colours: list[str], occasion: str, depth: str | None = None, undertone: str | None = None) -> dict:
    """Makeup, hair, metal and accessories for an outfit (its colour names, main first) and an occasion."""
    if occasion not in OCCASIONS:
        raise ValueError("Unknown occasion.")
    outfit = [c for c in outfit_colours if c in PALETTE]
    if not outfit:
        raise ValueError("Add the outfit's colours.")
    main = outfit[0]
    boldness, accessories = _OCCASION_LOOK[occasion]
    shades = LIPSTICKS[(depth or "medium", undertone or "neutral")]
    reasons = []

    # Lipstick: natural occasions → the nude; bold occasions → red/berry, unless the outfit is
    # already loud in red or pink (then the nude, so the two don't compete).
    main_fam = PALETTE[main][1]
    loud = main_fam in ("red", "pink") and main not in NEUTRALS
    if boldness == 0 or (loud and boldness < 3):
        lip = shades[0]
        reasons.append(f"{lip[0]} keeps it polished" + (f" and lets the {main} outfit lead" if loud else " for the occasion"))
    elif loud:
        lip = min(shades[2:], key=lambda s: abs(_hex_lum(s[1]) - _hex_lum(PALETTE[main][0])))
        reasons.append(f"{lip[0]} matches the {main} for a coordinated bridal-style look")
    elif boldness == 1:
        lip = shades[1]
        reasons.append(f"{lip[0]} adds colour without competing with the {main}")
    else:
        lip = shades[2]
        reasons.append(f"{lip[0]} is a classic with {main}" if colour_pair(main, "red")[0] >= 0.7 else f"{lip[0]} gives a festive finish")
    metal, metal_why = _metal_for(outfit, undertone)
    reasons.append(metal_why.capitalize())

    # Eyeshadow: a shimmer in the metal for festive looks, or a soft brown otherwise
    shadow = {"gold": ("Gold shimmer", "#b8913f"), "silver": ("Silver shimmer", "#a9adb3")}[metal] if boldness >= 2 else ("Soft brown", "#8a6a55")
    blush = ("Peach", "#e39a7d") if (undertone or "neutral") == "warm" else ("Rose", "#d98a95") if undertone == "cool" else ("Soft coral", "#df8f80")
    return {
        "occasion": occasion, "label": OCCASIONS[occasion].label,
        "makeup": {
            "lipstick": {"name": lip[0], "hex": lip[1], "finish": "gloss" if occasion == "party" else "matte" if boldness >= 2 else "satin"},
            "eyes": _EYES[boldness], "kajal": True, "liner": "winged" if boldness >= 2 else "thin" if boldness == 1 else "none",
            "shadow": {"name": shadow[0], "hex": shadow[1]} if boldness >= 1 else None,
            "blush": {"name": blush[0], "hex": blush[1]},
            "bindi": occasion in ("wedding", "temple", "festival"),
        },
        "metal": metal,
        "accessories": accessories,
        "hair": [{"name": n, "hex": h} for n, h in HAIR[undertone or "neutral"][:2]],
        "reasons": reasons,
    }
