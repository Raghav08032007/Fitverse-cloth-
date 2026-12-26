"""Phase 7 · Design Studio: what a design is, and how it becomes a tailor's spec.

A design is stored body-independently, so a design on the Trend Board fits whoever makes it:
  * the hem is a *level* on the body (waist, hip, thigh, knee, calf, ankle), not centimetres;
  * sleeves are a fraction of the wearer's own sleeve length (0 = sleeveless, 1 = full);
  * necklines are centimetres (a neckline's depth hardly depends on body size).

spec() turns a design plus a body (the user's latest measurements, or a standard size M when
they have none) into finished garment measurements, cutting notes and the fabric to buy.

Body levels. Measurements give shoulder→hip ("torso", to the hip-joint line) and waist→floor
("outseam"). With height H, the shoulder line sits 0.18·H below the top of the head and the
waist 0.38·H (see measure/synthetic.py), so
    shoulder→waist  S = torso − 0.09·H          (hip line 0.47·H, waist 0.38·H)
    shoulder→floor  F = S + outseam
Levels below the hip are placed in proportion along F at their usual fraction of height
(thigh 0.60, knee 0.72, calf 0.85, ankle 0.955). Garment lengths are given from the highest
point of the shoulder next to the neck (HPS), which is HPS_RISE cm above the shoulder line,
the way a tailor measures a kurta.
"""

from __future__ import annotations

import math
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .wardrobe_tagger import PALETTE

# ------------------------------------------------------------------ the catalogue

TEMPLATES = {
    # key: label, allowed hem levels (min, max), default level, default neckline, default sleeve, silhouettes
    "kurta": {"label": "Kurta", "levels": (2.0, 5.0), "level": 3.0, "neckline": "round", "sleeve": 0.75,
              "silhouettes": ("straight", "a_line", "flared"), "slits": True},
    "kurti": {"label": "Short kurti", "levels": (1.0, 2.6), "level": 2.0, "neckline": "round", "sleeve": 0.5,
              "silhouettes": ("straight", "a_line"), "slits": True},
    "blouse": {"label": "Blouse", "levels": (-1.0, 0.0), "level": -0.4, "neckline": "round", "sleeve": 0.25,
               "silhouettes": ("fitted",), "slits": False},
    "shirt": {"label": "Shirt", "levels": (1.0, 2.2), "level": 1.5, "neckline": "collar", "sleeve": 1.0,
              "silhouettes": ("straight",), "slits": False},
    "dress": {"label": "A-line dress", "levels": (2.0, 5.0), "level": 3.0, "neckline": "round", "sleeve": 0.25,
              "silhouettes": ("a_line", "flared"), "slits": False},
}
NECKLINES = {  # key: label, default front depth (cm)
    "round": ("Round", 9.0), "v": ("V-neck", 16.0), "boat": ("Boat", 5.0), "square": ("Square", 12.0),
    "sweetheart": ("Sweetheart", 13.0), "mandarin": ("Mandarin collar", 3.0), "collar": ("Shirt collar", 2.0),
    "keyhole": ("Keyhole", 8.0),
}
SLEEVES = {  # named sleeve lengths as a fraction of the wearer's sleeve length
    "none": ("Sleeveless", 0.0), "cap": ("Cap", 0.12), "short": ("Short", 0.25), "elbow": ("Elbow", 0.5),
    "three_quarter": ("Three-quarter", 0.75), "full": ("Full", 1.0),
}
SLEEVE_STYLES = {"straight": "Straight", "puff": "Puff", "bell": "Bell"}
FITS = {"slim": "Slim", "regular": "Regular", "relaxed": "Relaxed"}
SILHOUETTES = {"straight": "Straight", "a_line": "A-line", "flared": "Flared (Anarkali)", "fitted": "Fitted"}
FABRICS = {  # key: label, shrinks when washed (allowance), sheen 0..1, stiffness 0..1 (for drawing)
    "cotton": ("Cotton", 0.08, 0.05, 0.6), "linen": ("Linen", 0.08, 0.05, 0.8), "silk": ("Silk", 0.0, 0.7, 0.4),
    "rayon": ("Rayon", 0.04, 0.2, 0.2), "georgette": ("Georgette", 0.0, 0.25, 0.1), "chanderi": ("Chanderi", 0.03, 0.45, 0.5),
}
PRINTS = {"none": "Plain", "stripes": "Stripes", "checks": "Checks", "polka": "Polka dots", "buta": "Block-print buta",
          "paisley": "Paisley", "ikat": "Ikat", "floral": "Floral"}
LEVELS = [(-1.0, "under the bust"), (0.0, "waist"), (1.0, "hip"), (2.0, "mid-thigh"), (3.0, "knee"), (4.0, "calf"), (5.0, "ankle")]
LEVEL_FRACTION = {-1.0: 0.30, 0.0: 0.38, 1.0: 0.47, 2.0: 0.60, 3.0: 0.72, 4.0: 0.85, 5.0: 0.955}
HPS_RISE = 4.0
FABRIC_WIDTHS = (110, 140)

# Ease (finished − body, cm) for chest, waist, hip.
EASE = {
    "blouse": {"slim": (2, 2, 2), "regular": (4, 4, 4), "relaxed": (6, 6, 6)},
    "dress": {"slim": (5, 5, 8), "regular": (8, 8, 12), "relaxed": (14, 14, 18)},
    "default": {"slim": (6, 8, 8), "regular": (10, 12, 12), "relaxed": (16, 18, 18)},
}
SHOULDER_EASE = {"slim": 0.0, "regular": 1.0, "relaxed": 2.0}
SLEEVE_EASE = {"slim": 3.0, "regular": 5.0, "relaxed": 8.0}
FLARE = {"straight": 1.0, "fitted": 1.0, "a_line": 1.35, "flared": 2.0}

# A standard women's size M (cm), used when the user has no measurements yet.
STANDARD_M = {"height": 160.0, "neck": 34.0, "shoulder": 37.0, "chest": 90.0, "waist": 76.0, "hip": 98.0,
              "sleeve": 56.0, "torso": 46.0, "outseam": 99.0}

# Standard grading from size M (Maker Network production specs): girths 5 cm a size, neck 1,
# shoulder 1.2, sleeve and torso 0.5. Height and leg length stay the same across sizes.
SIZE_LABELS = ("XS", "S", "M", "L", "XL", "XXL")
GRADE_STEP = {"chest": 5.0, "waist": 5.0, "hip": 5.0, "neck": 1.0, "shoulder": 1.2, "sleeve": 0.5, "torso": 0.5}


def graded_body(label: str) -> dict:
    """The standard body for one size, graded from STANDARD_M."""
    k = SIZE_LABELS.index(label) - SIZE_LABELS.index("M")
    return {f: v + GRADE_STEP.get(f, 0.0) * k for f, v in STANDARD_M.items()}


HEX = r"^#[0-9a-fA-F]{6}$"


# ------------------------------------------------------------------ validation

class PrintIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    kind: str = "none"
    color: str = Field(default="#f0e2c0", pattern=HEX)
    scale: float = Field(default=1.0, ge=0.5, le=2.0)

    @field_validator("kind")
    @classmethod
    def _kind(cls, v):
        if v not in PRINTS:
            raise ValueError("Unknown print.")
        return v


class BorderIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    on: bool = False
    color: str = Field(default="#c2a046", pattern=HEX)
    width: float = Field(default=5.0, ge=2.0, le=12.0)


class DesignParams(BaseModel):
    """Everything the Design Studio can change. Unknown keys are dropped; values are checked."""
    model_config = ConfigDict(extra="ignore")
    template: str
    neckline: str | None = None
    neckDepth: float | None = Field(default=None, ge=2.0, le=25.0)
    backDepth: float | None = Field(default=None, ge=2.0, le=25.0)
    sleeve: float | None = Field(default=None, ge=0.0, le=1.0)
    sleeveStyle: str = "straight"
    level: float | None = None
    fit: str = "regular"
    silhouette: str | None = None
    slits: bool | None = None
    fabric: str = "cotton"
    color: str = Field(default="#2e5daf", pattern=HEX)
    print: PrintIn = Field(default_factory=PrintIn)
    border: BorderIn = Field(default_factory=BorderIn)

    @model_validator(mode="after")
    def _fill(self):
        t = TEMPLATES.get(self.template)
        if t is None:
            raise ValueError(f"Unknown garment. Choose one of: {', '.join(TEMPLATES)}.")
        for name, val, allowed in (("neckline", self.neckline, NECKLINES), ("sleeveStyle", self.sleeveStyle, SLEEVE_STYLES),
                                   ("fit", self.fit, FITS), ("fabric", self.fabric, FABRICS)):
            if val is not None and val not in allowed:
                raise ValueError(f"Unknown {name}: {val}.")
        self.neckline = self.neckline or t["neckline"]
        if self.neckDepth is None:
            self.neckDepth = NECKLINES[self.neckline][1]
        if self.backDepth is None:
            self.backDepth = 8.0 if self.template == "blouse" else 3.0
        if self.sleeve is None:
            self.sleeve = t["sleeve"]
        lo, hi = t["levels"]
        self.level = t["level"] if self.level is None else min(hi, max(lo, float(self.level)))
        if self.silhouette is None or self.silhouette not in t["silhouettes"]:
            if self.silhouette is not None and self.silhouette not in SILHOUETTES:
                raise ValueError(f"Unknown silhouette: {self.silhouette}.")
            self.silhouette = t["silhouettes"][0]
        if not t["slits"] or self.silhouette != "straight" or self.level <= 1.0:
            self.slits = False
        elif self.slits is None:
            self.slits = True
        if self.sleeve == 0.0:
            self.sleeveStyle = "straight"
        self.neckDepth, self.backDepth = round(self.neckDepth, 1), round(self.backDepth, 1)
        self.sleeve, self.level = round(self.sleeve, 3), round(self.level, 3)
        return self


def validate(params: dict) -> dict:
    return DesignParams.model_validate(params).model_dump()


# ------------------------------------------------------------------ the body

def body_levels(b: dict) -> dict[float, float]:
    """Vertical distance (cm) from the shoulder line to each named level."""
    H = b["height"]
    S = b["torso"] - 0.09 * H
    F = S + b["outseam"]
    out = {-1.0: S * (0.30 - 0.18) / (0.38 - 0.18), 0.0: S, 1.0: b["torso"]}
    for lv in (2.0, 3.0, 4.0, 5.0):
        out[lv] = F * (LEVEL_FRACTION[lv] - 0.18) / (1 - 0.18)
    return out


def level_cm(b: dict, level: float) -> float:
    """Shoulder line → a (fractional) level, interpolated between named levels."""
    lv = body_levels(b)
    keys = sorted(lv)
    level = min(keys[-1], max(keys[0], level))
    for a, c in zip(keys, keys[1:]):
        if level <= c:
            return lv[a] + (lv[c] - lv[a]) * (level - a) / (c - a)
    return lv[keys[-1]]


def level_name(level: float) -> str:
    near = min(LEVELS, key=lambda x: abs(x[0] - level))
    d = level - near[0]
    if abs(d) < 0.15:
        return near[1]
    return f"{'below' if d > 0 else 'above'} the {near[1]}"


def complete_body(values: dict | None) -> tuple[dict, list[str]]:
    """The user's measurements, with missing ones filled in from a standard size M scaled to
    their height. Returns the body and the names of the values that were filled in."""
    values = {k: float(v) for k, v in (values or {}).items() if v}
    if not values.get("height"):
        return dict(STANDARD_M), list(STANDARD_M)
    k = values["height"] / STANDARD_M["height"]
    filled = []
    body = dict(values)
    for key, std in STANDARD_M.items():
        if not body.get(key):
            # lengths scale with height; girths from the chest if we have it
            if key in ("chest", "waist", "hip", "neck", "shoulder") and values.get("chest"):
                body[key] = std * values["chest"] / STANDARD_M["chest"]
            else:
                body[key] = std * k
            filled.append(key)
    return body, filled


# ------------------------------------------------------------------ the spec

def r1(x: float) -> float:
    return round(x + 1e-9, 1)


def _ceil_quarter(m: float) -> float:
    return math.ceil(m * 4 - 1e-9) / 4


def spec(params: dict, body: dict) -> dict:
    """Finished garment measurements (cm), cutting notes and fabric for one body."""
    p = DesignParams.model_validate(params)
    t = TEMPLATES[p.template]
    ease = EASE.get(p.template, EASE["default"])[p.fit]
    chest_f = body["chest"] + ease[0]
    waist_f = body["waist"] + ease[1]
    hip_f = body["hip"] + ease[2]
    reaches_hip = p.level >= 1.0
    length = level_cm(body, p.level) + HPS_RISE
    shoulder_f = body["shoulder"] + SHOULDER_EASE[p.fit]
    flare = FLARE[p.silhouette]
    if reaches_hip:
        # The hem flares out from the hip in proportion to how far below the hip it falls.
        hem_f = hip_f * flare if p.level >= 2.0 else hip_f * (1 + (flare - 1) * (p.level - 1.0))
    else:
        hem_f = waist_f
    slit = level_cm(body, p.level) - level_cm(body, 1.0) if p.slits else 0.0

    rows = [
        ("chest", "Chest (all round)", body["chest"], ease[0], chest_f),
        ("waist", "Waist (all round)", body["waist"], ease[1], waist_f),
    ]
    if reaches_hip:
        rows.append(("hip", "Hip (all round)", body["hip"], ease[2], hip_f))
    rows.append(("shoulder", "Shoulder width", body["shoulder"], SHOULDER_EASE[p.fit], shoulder_f))
    rows.append(("length", f"Length from shoulder, at the {level_name(p.level)}", None, None, length))
    rows.append(("hem", "Hem (all round)", None, None, hem_f))

    est = {"bicep", "armhole", "opening"}  # worked out from the chest, not measured
    sleeve_cm = body["sleeve"] * p.sleeve
    bicep = 0.33 * body["chest"]
    if p.sleeve > 0:
        bicep_f = bicep + SLEEVE_EASE[p.fit]
        wrist_f = 0.18 * body["chest"] + 4.0
        # sleeve opening narrows from the bicep (at the shoulder) to the wrist (full length)
        opening = bicep_f + (wrist_f - bicep_f) * min(1.0, p.sleeve / 1.0)
        if p.sleeveStyle == "bell":
            opening *= 1.6
        armhole = bicep_f + 9.0
        rows += [("sleeve", "Sleeve length from the shoulder", body["sleeve"], None, sleeve_cm),
                 ("bicep", "Sleeve width at the upper arm (all round)", bicep, SLEEVE_EASE[p.fit], bicep_f),
                 ("opening", "Sleeve opening (all round)", None, None, opening),
                 ("armhole", "Armhole (all round)", None, None, armhole)]
    else:
        bicep_f = opening = 0.0
        rows.append(("armhole", "Armhole (all round), with facing", None, None, bicep + SLEEVE_EASE[p.fit] + 7.0))

    neck_w = shoulder_f * 0.6 if p.neckline == "boat" else body["neck"] / 3 + (4.0 if p.neckline == "square" else 1.0)
    rows += [("neckWidth", "Neck width (across)", None, None, neck_w),
             ("neckFront", f"Front neck depth ({NECKLINES[p.neckline][0].lower()})", None, None, p.neckDepth),
             ("neckBack", "Back neck depth", None, None, p.backDepth)]
    if p.neckline in ("mandarin", "collar"):
        rows.append(("collar", "Collar band length", body["neck"], 2.0 if p.neckline == "mandarin" else 2.5,
                     body["neck"] + (2.0 if p.neckline == "mandarin" else 2.5)))
    if p.neckline == "keyhole":
        rows.append(("keyhole", "Keyhole opening below the neck", None, None, 10.0))
    if slit > 0:
        rows.append(("slit", "Side slits (from the hem up)", None, None, slit))

    fabric = {w: fabric_needed(p, chest_f, hip_f if reaches_hip else waist_f, hem_f, length, bicep_f, opening, sleeve_cm, w)
              for w in FABRIC_WIDTHS}

    measurements = [{"key": k, "label": lab, "tamil": TAMIL.get(k), "body": r1(b) if b is not None else None,
                     "ease": r1(e) if e is not None else None, "value": r1(v), "estimated": k in est}
                    for k, lab, b, e, v in rows]
    notes = [f"{SILHOUETTES[p.silhouette]} {t['label'].lower()}, {FITS[p.fit].lower()} fit, in {FABRICS[p.fabric][0].lower()}."]
    if p.sleeve > 0:
        notes.append(f"{SLEEVE_STYLES[p.sleeveStyle]} sleeves, {sleeve_label(p.sleeve).lower()} ({r1(sleeve_cm)} cm).")
    else:
        notes.append("Sleeveless: finish the armholes with a facing.")
    if p.print.kind != "none":
        notes.append(f"{PRINTS[p.print.kind]} print in {colour_name(p.print.color)} on {colour_name(p.color)}.")
    else:
        notes.append(f"Plain {colour_name(p.color)}.")
    if p.border.on:
        notes.append(f"{colour_name(p.border.color).capitalize()} border, {r1(p.border.width)} cm, on the hem"
                     + (" and sleeves." if p.sleeve > 0 else "."))
    if p.slits:
        notes.append(f"Side slits {r1(slit)} cm, from the hem up to the hip.")
    if p.neckline == "keyhole":
        notes.append("Keyhole: a 10 cm opening at the centre front, closed with a loop and button.")
    if FABRICS[p.fabric][1] > 0:
        notes.append(f"{FABRICS[p.fabric][0]} shrinks: wash the fabric before cutting (fabric amount includes {round(FABRICS[p.fabric][1] * 100)}% extra).")
    return {"measurements": measurements, "fabric": [{"width": w, "metres": m} for w, m in fabric.items()], "notes": notes,
            "seamAllowance": 1.5, "hemAllowance": 2.5}


def fabric_needed(p: DesignParams, chest_f: float, lower_f: float, hem_f: float, length: float,
                  bicep_f: float, opening: float, sleeve_cm: float, width: float) -> float:
    """Metres of fabric for one fabric width, rounded up to the next 0.25 m.

    Front and back are each half the circumference plus two 1.5 cm seams, cut as long as the
    garment plus 4 cm (2.5 hem + 1.5 shoulder seam). Straight panels lie side by side; A-line
    and flared panels are trapezoids, laid head to toe so they nest. Sleeves are laid side by
    side if both fit across, else one after the other. 0.25 m covers collar, facings and
    border strips; shrinking fabrics get their shrink allowance on top.
    """
    top_w = chest_f / 2 + 3.0
    if p.silhouette in ("a_line", "flared"):
        pair = (chest_f / 2 + hem_f / 2) + 6.0
    else:
        pair = 2 * (max(chest_f, lower_f, hem_f) / 2 + 3.0)
    body_rows = math.ceil(pair / width - 1e-9)
    total = body_rows * (length + 4.0)
    if p.sleeve > 0:
        sw = max(bicep_f, opening) * (1.4 if p.sleeveStyle == "puff" else 1.0) + 3.0
        sl = sleeve_cm + 3.0
        total += sl if 2 * sw <= width else 2 * sl
    _ = top_w
    metres = total / 100 * (1 + FABRICS[p.fabric][1]) + 0.25
    return _ceil_quarter(metres)


def sleeve_label(f: float) -> str:
    near = min(SLEEVES.values(), key=lambda x: abs(x[1] - f))
    return near[0] if abs(near[1] - f) < 0.06 else f"{round(f * 100)}% length"


def _hex_rgb(h: str) -> tuple[int, int, int]:
    return int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)


def colour_name(hex_: str) -> str:
    """Nearest palette colour name (simple RGB distance with a weight on the green channel)."""
    r, g, b = _hex_rgb(hex_)

    def d(name):
        R, G, B = _hex_rgb(PALETTE[name][0])
        return 2 * (r - R) ** 2 + 4 * (g - G) ** 2 + 3 * (b - B) ** 2
    return min(PALETTE, key=d)


# Tamil names for the spec sheet. These are our own wording and should be checked by a
# Tamil-speaking tailor before the sheet is used in a shop.
TAMIL = {
    "chest": "மார்பு சுற்றளவு", "waist": "இடுப்பு சுற்றளவு", "hip": "சீட் சுற்றளவு", "shoulder": "தோள் அகலம்",
    "length": "மொத்த நீளம்", "hem": "கீழ் சுற்றளவு", "sleeve": "கை நீளம்", "bicep": "கை சுற்றளவு (மேல் கை)",
    "opening": "கை வாய் சுற்றளவு", "armhole": "ஆர்ம்ஹோல் சுற்றளவு", "neckWidth": "கழுத்து அகலம்",
    "neckFront": "முன் கழுத்து ஆழம்", "neckBack": "பின் கழுத்து ஆழம்", "collar": "காலர் நீளம்",
    "keyhole": "கீஹோல் திறப்பு", "slit": "பக்க வெட்டு நீளம்",
}


def options() -> dict:
    """The catalogue, for the Design Studio's controls."""
    return {
        "templates": [{"key": k, "label": v["label"], "levels": list(v["levels"]), "level": v["level"], "neckline": v["neckline"],
                       "sleeve": v["sleeve"], "silhouettes": list(v["silhouettes"]), "slits": v["slits"]} for k, v in TEMPLATES.items()],
        "necklines": [{"key": k, "label": v[0], "depth": v[1]} for k, v in NECKLINES.items()],
        "sleeves": [{"key": k, "label": v[0], "value": v[1]} for k, v in SLEEVES.items()],
        "sleeveStyles": [{"key": k, "label": v} for k, v in SLEEVE_STYLES.items()],
        "fits": [{"key": k, "label": v} for k, v in FITS.items()],
        "silhouettes": [{"key": k, "label": v} for k, v in SILHOUETTES.items()],
        "fabrics": [{"key": k, "label": v[0], "sheen": v[2], "stiffness": v[3]} for k, v in FABRICS.items()],
        "prints": [{"key": k, "label": v} for k, v in PRINTS.items()],
        "levels": [{"value": v, "label": n} for v, n in LEVELS],
        "colours": [{"name": k, "hex": v[0]} for k, v in PALETTE.items()],
    }


# ------------------------------------------------------------------ "Describe it"

_W = r"(?<![a-z])"
_E = r"(?![a-z])"
_RULES: list[tuple[str, str, object]] = [
    # (regex, field, value) — checked in order; the first match for a field wins
    (r"anarkali", "template", "kurta"), (r"anarkali", "silhouette", "flared"),
    (r"kurti|short kurta", "template", "kurti"), (r"kurta|kameez|tunic", "template", "kurta"),
    (r"blouse|choli", "template", "blouse"), (r"shirt", "template", "shirt"),
    (r"dress|frock|gown", "template", "dress"),
    (r"boat[ -]?neck|bateau", "neckline", "boat"), (r"sweetheart", "neckline", "sweetheart"),
    (r"square[ -]?neck|square", "neckline", "square"), (r"key[ -]?hole", "neckline", "keyhole"),
    (r"mandarin|chinese collar|band collar|nehru collar", "neckline", "mandarin"),
    (r"(shirt )?collar(ed)?", "neckline", "collar"), (r"v[ -]?neck|v neckline", "neckline", "v"),
    (r"round[ -]?neck|crew neck|round", "neckline", "round"),
    (r"sleeveless|no sleeves?|without sleeves", "sleeve", 0.0), (r"cap sleeves?", "sleeve", 0.12),
    (r"three[ -]quarter|3/4|¾|quarter sleeves?", "sleeve", 0.75), (r"elbow(?:[ -]length)?", "sleeve", 0.5),
    (r"full[ -]sleeves?|long sleeves?|full[ -]length sleeves?|wrist", "sleeve", 1.0),
    (r"short sleeves?|half sleeves?", "sleeve", 0.25),
    (r"puff(ed|y)?( sleeves?)?", "sleeveStyle", "puff"), (r"bell( sleeves?)?|flared sleeves?", "sleeveStyle", "bell"),
    (r"ankle[ -]?length|floor[ -]?length|maxi|ankle", "level", 5.0), (r"calf[ -]?length|midi|calf", "level", 4.0),
    (r"knee[ -]?length|knee", "level", 3.0), (r"(mid[ -]?)?thigh[ -]?length|thigh", "level", 2.0),
    (r"hip[ -]?length|hip", "level", 1.0), (r"crop(ped)?", "level", -0.6), (r"waist[ -]?length", "level", 0.0),
    (r"slim|fitted|tight|bodycon", "fit", "slim"), (r"relaxed|loose|oversized|comfort(able)? fit|baggy", "fit", "relaxed"),
    (r"regular fit", "fit", "regular"),
    (r"a[ -]line", "silhouette", "a_line"), (r"flared|umbrella|circular|twirl", "silhouette", "flared"),
    (r"straight cut|straight", "silhouette", "straight"),
    (r"no slits?|without slits?", "slits", False), (r"side slits?|slits?", "slits", True),
    (r"cotton|khadi|mul", "fabric", "cotton"), (r"linen", "fabric", "linen"), (r"silk|kanjivaram|banarasi|satin", "fabric", "silk"),
    (r"rayon|viscose", "fabric", "rayon"), (r"georgette|chiffon", "fabric", "georgette"), (r"chanderi", "fabric", "chanderi"),
    (r"block[ -]?print(ed)?|buta|booti|motifs?", "print", "buta"), (r"paisley|mango print|kalka", "print", "paisley"),
    (r"ikat|pochampally", "print", "ikat"), (r"floral|flowers?|flowery", "print", "floral"),
    (r"checks?|checked|checkered|plaid|gingham", "print", "checks"), (r"stripes?|striped|pin[ -]?stripe", "print", "stripes"),
    (r"polka[ -]dots?|polka|dots?|dotted", "print", "polka"), (r"plain|solid", "print", "none"),
    (r"(gold|golden|zari|contrast|silver)?\s*border", "border", True),
]
_STOP = {"a", "an", "the", "with", "and", "in", "of", "on", "for", "to", "neck", "neckline", "sleeves", "sleeve", "length",
         "fit", "print", "printed", "colour", "color", "fabric", "style", "cut", "make", "me", "i", "want", "like", "please",
         "some", "my", "it", "is", "be", "very", "bit", "little", "nice", "pretty", "beautiful", "lovely", "new", "one"}
_COLOUR_ALIASES = {"indigo": "navy", "wine": "maroon", "burgundy": "maroon", "ivory": "off-white", "golden": "gold",
                   "zari": "gold", "sea green": "teal", "bottle green": "green", "emerald": "green", "parrot green": "green",
                   "royal blue": "blue", "sky": "sky blue", "baby pink": "light pink", "rani pink": "magenta",
                   "rani": "magenta", "fuchsia": "magenta", "haldi": "mustard", "saffron": "orange", "kesari": "orange",
                   "lemon": "yellow", "coral": "peach", "violet": "purple", "lilac": "lavender", "chocolate": "brown",
                   "mehendi": "olive", "mehndi": "olive", "dark blue": "navy", "light green": "mint", "grey": "grey", "gray": "grey"}


def _colour_terms() -> list[tuple[str, str]]:
    terms = {k: k for k in PALETTE} | _COLOUR_ALIASES
    return sorted(terms.items(), key=lambda kv: -len(kv[0]))   # longest first: "light blue" before "blue"


def describe(text: str) -> dict:
    """A sentence → design settings. Returns the settings found, the phrases understood, and
    the words that were not understood (so the UI can say so)."""
    raw = text.lower().replace("’", "'")
    s = " " + re.sub(r"[^a-z0-9/¾\- ]+", " ", raw) + " "
    out: dict = {}
    understood: list[str] = []
    used = [False] * len(s)

    def take(m):
        for i in range(m.start(), m.end()):
            used[i] = True
        understood.append(m.group(0).strip())

    # Colours: "<colour> print/motifs/dots on <colour>", "<colour> border", else the first colour is the garment.
    colours = []
    for term, name in _colour_terms():
        for m in re.finditer(_W + re.escape(term) + _E, s):
            if any(used[m.start():m.end()]):
                continue
            colours.append((m.start(), m.end(), name))
            for i in range(m.start(), m.end()):
                used[i] = True
    colours.sort()
    # Two colour words in a row name one shade ("mustard yellow", "navy blue"): keep the first.
    merged = []
    for c in colours:
        if merged and not s[merged[-1][1]:c[0]].strip():
            merged[-1] = (merged[-1][0], c[1], merged[-1][2])
        else:
            merged.append(c)
    colours = merged
    garment_colour = None
    for a, b, name in colours:
        after = s[b:b + 22]
        understood.append(s[a:b].strip())
        if re.match(r"\s*(and\s+\w+\s+)?(zari\s+)?border", after):
            out.setdefault("border", {"on": True, "color": PALETTE[name][0]})
        elif re.match(r"\s*(block[ -]?print|buta|booti|motif|print|polka|dot|stripe|check|paisley|floral|flower|ikat)", after):
            # "white buta on maroon": the motif colour. "indigo block print": the cloth itself.
            on_other = any(re.search(r"\bon\s+(?:an?\s+)?$", s[:a2]) for a2, _, _ in colours if a2 > b)
            if on_other or garment_colour is not None:
                out.setdefault("printColor", PALETTE[name][0])
            else:
                garment_colour = name
        elif garment_colour is None:
            garment_colour = name
        else:
            out.setdefault("printColor", PALETTE[name][0])
    if garment_colour:
        out["color"] = PALETTE[garment_colour][0]

    for pat, field, value in _RULES:
        for m in re.finditer(_W + "(?:" + pat + ")" + _E, s):
            # "anarkali" sets the garment and its flare; a border's colour word was read above.
            if any(used[m.start():m.end()]) and m.group(0) != "anarkali" and field != "border":
                continue
            if field == "border":
                b = out.get("border") or {"on": True}
                b["on"] = True
                if "gold" in m.group(0) or "zari" in m.group(0):
                    b.setdefault("color", PALETTE["gold"][0])
                if "silver" in m.group(0):
                    b.setdefault("color", PALETTE["silver"][0])
                out["border"] = b
            elif field not in out:
                out[field] = value
            take(m)
            break

    params: dict = {}
    for k in ("template", "neckline", "sleeve", "sleeveStyle", "level", "fit", "silhouette", "slits", "fabric", "color", "border"):
        if k in out:
            params[k] = out[k]
    if "print" in out or "printColor" in out:
        params["print"] = {"kind": out.get("print", "buta")}
        if "printColor" in out:
            params["print"]["color"] = out["printColor"]
    leftovers = [w for i, w in _words(s) if not any(used[i:i + len(w)]) and w not in _STOP and not w.isdigit()]
    return {"params": params, "understood": list(dict.fromkeys(u for u in understood if u)), "notUnderstood": list(dict.fromkeys(leftovers))}


def _words(s: str):
    for m in re.finditer(r"[a-z/¾\-]+", s):
        yield m.start(), m.group(0)
