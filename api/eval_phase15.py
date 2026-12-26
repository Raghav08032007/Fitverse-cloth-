"""Phase 15 evaluation: is the shopper side really in Tamil and Hindi, and does it still understand people?

No database, no network: the web dictionaries are read from the source files, the server parts are
called directly.

    python eval_phase15.py > ../docs/eval-phase15.json

1. Web words. Every words({en, ta, hi}) dictionary in web/src: the same keys in all three languages,
   the same {placeholders} and <tags> in each translation, the text really in Tamil / Devanagari
   script, and how much is left identical to English (brand names and sizes are allowed).
2. Server messages. Every fixed message a shopper can be shown (errors raised in the shopper-facing
   API modules and the validators) checked against the catalog, and every catalog entry checked
   for the same numbers and no English feature names.
3. Fit sentences. Every zone and status, every tailor step, every learned note, in both languages:
   no English words or unfilled {placeholders} left.
4. Body Scan notes. Every note the scan can write, with every measurement name, in both languages.
5. Return reasons typed in Tamil, Hindi, Tanglish and Hinglish (labelled, written separately from
   the patterns), plus the English and Hinglish set from Phase 14, which must not get worse.
"""

from __future__ import annotations

import itertools
import json
import re
from pathlib import Path

from fitverse_api import fitlearn, i18n

ROOT = Path(__file__).resolve().parent
WEB = ROOT.parent / "web" / "src"
TAMIL = re.compile(r"[஀-௿]")
DEVANAGARI = re.compile(r"[ऀ-ॿ]")
SCRIPT = {"ta": TAMIL, "hi": DEVANAGARI}
# allowed to stay as they are in any language: names, sizes, units and symbols
KEEP = re.compile(r"^(FitVerse[\w ·]*|Fit ID|[A-Z0-9]{1,4}|[\d\s.,:%₹+±×/–—-]*|cm|in|kg|\{\w+\}.*|.{0,2})$")


# ------------------------------------------------------------------ 1. reading words({...}) out of TypeScript

def _tokens(src: str, i: int):
    """Yield (kind, value) from position i: strings, names, punctuation. Stops at the matching close."""
    n = len(src)
    while i < n:
        c = src[i]
        if c.isspace():
            i += 1
        elif src.startswith("//", i):
            i = src.index("\n", i)
        elif src.startswith("/*", i):
            i = src.index("*/", i) + 2
        elif c in "'\"`":
            j, out = i + 1, []
            while src[j] != c:
                if src[j] == "\\":
                    out.append({"n": "\n", "t": "\t"}.get(src[j + 1], src[j + 1]))
                    j += 2
                else:
                    out.append(src[j])
                    j += 1
            yield "str", "".join(out), j + 1
            i = j + 1
        elif c.isalnum() or c in "_$":
            j = i
            while j < n and (src[j].isalnum() or src[j] in "_$."):
                j += 1
            yield "name", src[i:j], j
            i = j
        else:
            yield "punct", c, i + 1
            i += 1


def _next(src: str, i: int):
    return next(_tokens(src, i), ("end", None, len(src)))


def _object(src: str, i: int) -> tuple[dict, int]:
    """Parse a {key: 'string' | {...}} literal starting at the '{' at i. Returns (object, index after '}')."""
    out, key, j = {}, None, i + 1
    while True:
        kind, val, j = _next(src, j)
        if kind == "end":
            raise ValueError("unclosed object")
        if kind == "punct" and val == "}":
            return out, j
        if kind == "punct" and val in ",:":
            continue
        if key is None:
            key = val
            continue
        if kind == "punct" and val == "{":
            out[key], j = _object(src, j - 1)
        elif kind == "str":
            out[key] = val
        else:
            out[key] = f"<non-literal {val}>"
        key = None


def web_dictionaries() -> list[dict]:
    found = []
    for path in sorted(WEB.rglob("*.ts*")):
        src = path.read_text(encoding="utf-8")
        for m in re.finditer(r"(?:const|export const)\s+(\w+)\s*=\s*words\(\{", src):
            try:
                obj, _ = _object(src, m.end() - 1)
            except (ValueError, IndexError) as e:
                found.append({"file": str(path.relative_to(WEB)), "name": m.group(1), "error": repr(e)})
                continue
            found.append({"file": str(path.relative_to(WEB)).replace("\\", "/"), "name": m.group(1), "words": obj})
    return found


# translations that leave a placeholder out on purpose (space in the menu bar)
SHORTER_ON_PURPOSE = {("components/Nav.tsx:W", "ta", "studio")}


def _marks(text: str) -> tuple[list, list]:
    return sorted(re.findall(r"\{(\w+)\}", text)), sorted(re.findall(r"</?(\w+)>", text))


def eval_web() -> dict:
    dicts = web_dictionaries()
    totals = {"dictionaries": len(dicts), "englishStrings": 0, "keyMismatches": [], "placeholderMismatches": [],
              "tagMismatches": [], "wrongScript": [], "sameAsEnglish": {"ta": [], "hi": []}, "parseErrors": []}
    for d in dicts:
        if "error" in d:
            totals["parseErrors"].append(d)
            continue
        w, where = d["words"], f'{d["file"]}:{d["name"]}'
        en = w.get("en", {})
        totals["englishStrings"] += len(en)
        for lang in ("ta", "hi"):
            other = w.get(lang, {})
            if set(other) != set(en):
                totals["keyMismatches"].append({"at": where, "lang": lang, "missing": sorted(set(en) - set(other)),
                                                "extra": sorted(set(other) - set(en))})
            for k, e in en.items():
                t = other.get(k)
                if t is None:
                    continue
                pe, ge = _marks(e)
                pt, gt = _marks(t)
                if pe != pt and (where, lang, k) not in SHORTER_ON_PURPOSE:
                    totals["placeholderMismatches"].append({"at": where, "lang": lang, "key": k, "en": pe, lang: pt})
                if ge != gt:
                    totals["tagMismatches"].append({"at": where, "lang": lang, "key": k, "en": ge, lang: gt})
                if t == e:
                    if not KEEP.match(e.strip()):
                        totals["sameAsEnglish"][lang].append(f"{where} {k}: {e[:40]}")
                elif re.search(r"[A-Za-z]{4,}", re.sub(r"\{\w+\}|</?\w+>|FitVerse|WhatsApp|Google|UPI|Fit ID|QR|PDF|CSV|cm|Body Scan", "", t)) \
                        and not SCRIPT[lang].search(t):
                    totals["wrongScript"].append(f"{where} {lang} {k}: {t[:40]}")
    n = totals["englishStrings"]
    for lang in ("ta", "hi"):
        totals[f"translated_{lang}"] = round(1 - len(totals["sameAsEnglish"][lang]) / max(1, n), 4)
    totals["ok"] = not (totals["keyMismatches"] or totals["placeholderMismatches"] or totals["tagMismatches"]
                        or totals["parseErrors"] or totals["wrongScript"])
    return totals


# ------------------------------------------------------------------ 2. server messages

SHOPPER_MODULES = ["auth.py", "measurements.py", "stores.py", "sizes.py", "tryon.py", "looks.py", "wardrobe.py",
                   "fitid.py", "schemas.py", "errors.py", "__init__.py", "scan.py", "accessory.py"]


def raised_messages() -> dict[str, list[str]]:
    """Fixed English messages in shopper-facing modules: ApiError(...) texts, validator ValueErrors and tr(...) calls."""
    pat = re.compile(r"""(?:ApiError\(\s*\d+\s*,\s*"[\w_]+"\s*,\s*|ValueError\(\s*|tr\(\s*|message=\s*)(["'])((?:(?!\1).)+)\1""")
    out: dict[str, list[str]] = {}
    for name in SHOPPER_MODULES:
        p = ROOT / "fitverse_api" / name
        if not p.exists():
            continue
        for m in pat.finditer(p.read_text(encoding="utf-8")):
            msg = m.group(2)
            if "{" in msg or not msg[:1].isupper():
                continue                          # built from values: handled by its own template (or not a sentence)
            out.setdefault(msg, []).append(name)
    return out


DEV_ONLY = {"Expected a JSON body.", "Send JSON.", "Send JSON with Content-Type: application/json.", "Missing upload header.",
            "The 3D body service isn't running. Start it with start-anny.bat in C:/fitverse-ai."}
SHOPPER_FITID = {"This Fit ID request isn't valid. Go back to the store and try again.",
                 "That sign-in has expired. Go back to the store and try again.", "That store isn't connected.",
                 "This shop's FitVerse account is paused."}


def where(msg: str, files: list[str]) -> str:
    """Which part of the product shows this message."""
    if msg in DEV_ONLY:
        return "developer only"
    if msg in SHOPPER_FITID:
        return "shopper"
    if set(files) <= {"wardrobe.py", "looks.py"}:
        return "Wardrobe and Looks (not in Phase 15)"
    if set(files) <= {"stores.py", "fitid.py"} or "Razorpay" in msg:
        return "Brand Hub (English by design)"
    return "shopper"


def eval_server() -> dict:
    raised = raised_messages()
    groups: dict[str, dict] = {}
    for m, f in raised.items():
        g = groups.setdefault(where(m, f), {"found": 0, "translated": 0, "missing": []})
        g["found"] += 1
        if m in i18n.MESSAGES:
            g["translated"] += 1
        else:
            g["missing"].append(m)
    for g in groups.values():
        g["coverage"] = round(g["translated"] / g["found"], 4)

    bad = []
    for en, (ta, hi) in i18n.MESSAGES.items():
        if not (TAMIL.search(ta) and DEVANAGARI.search(hi)):
            bad.append(("script", en))
        if sorted(re.findall(r"\d+", en)) != sorted(re.findall(r"\d+", ta)) or sorted(re.findall(r"\d+", en)) != sorted(re.findall(r"\d+", hi)):
            bad.append(("numbers", en))
        if re.search(r"Body Scan|Fit Check|Fit Verified|My Measurements|Size Translator", ta + hi):
            bad.append(("english feature name", en))
    return {"catalogEntries": len(i18n.MESSAGES), "messagesFound": len(raised),
            "byWhereShown": {k: groups[k] for k in sorted(groups)}, "catalogProblems": bad,
            "resetEmail": {lang: bool(SCRIPT[lang].search(i18n.RESET_EMAIL[lang][1])) and "{link}" in i18n.RESET_EMAIL[lang][1]
                           for lang in ("ta", "hi")}}


# ------------------------------------------------------------------ 3 and 4. sentences built from parts

LATIN = re.compile(r"[A-Za-z]{3,}")


def eval_sentences() -> dict:
    zones = list(i18n.ZONES["ta"])
    checked, problems = 0, []

    def check(lang, text, what):
        nonlocal checked
        checked += 1
        if text is None or "{" in text or LATIN.search(text) or not SCRIPT[lang].search(text):
            problems.append({"lang": lang, "what": what, "text": text})

    for lang in ("ta", "hi"):
        check(lang, i18n.fit_summary([], lang), "all good")
        for z, s in itertools.product(zones, ("snug", "relaxed")):
            check(lang, i18n.fit_summary([(z, s)], lang), f"{z} {s}")
        for (z1, s1), (z2, s2) in itertools.combinations(itertools.product(zones, ("snug", "relaxed")), 2):
            if z1 != z2:
                check(lang, i18n.fit_summary([(z1, s1), (z2, s2)], lang), f"{z1} {s1} + {z2} {s2}")
        for a, z in itertools.product(("take_in", "let_out", "shorten", "let_down"), zones):
            for allowance in (False, True):
                check(lang, i18n.fit_alteration([(a, z, 1.5)], allowance, lang), f"{a} {z}")
        for r, ln in itertools.product((-3, -1.5, 0, 2), (-2, 0, 1.5)):
            if r or ln:
                check(lang, i18n.fit_note(r, ln, lang), f"note {r} {ln}")

    samples = ["No side photo: depths were estimated, so circumferences are less certain.",
               "We couldn't see the gap between your legs; inseam was skipped."]
    names = list(i18n.NOTE_NAMES["ta"])
    for k in range(1, 4):
        for combo in itertools.combinations(["chest", "waist", "hips", "thigh", "neck"], k):
            listed = combo[0] if k == 1 else ", ".join(combo[:-1]) + " and " + combo[-1]
            samples.append(f"Your arms were close to your body, so {listed} were measured between them. "
                           "Check these, or scan again with arms a little away.")
            samples.append(f"Your {listed} changed between photos, so check them.")
    for n, m in ((150, 3), (171, 5), (188, 4)):
        samples.append(f"Your height was estimated from the photo as {n} cm (about ±{m} cm). Type your real height for more accurate sizes.")
        samples.append(f"Your height was estimated as {n} cm (about ±{m} cm). Every measurement scales with height, so type your real height for accurate sizes.")
    note_problems = []
    for s in samples:
        for lang in ("ta", "hi"):
            t = i18n.scan_note(s, lang)
            if t == s or LATIN.search(t) or not SCRIPT[lang].search(t):
                note_problems.append({"lang": lang, "note": s, "got": t})
    return {"fitSentencesChecked": checked, "fitSentenceProblems": problems,
            "scanNotesChecked": len(samples) * 2, "scanNoteProblems": note_problems, "measurementNames": len(names)}


# ------------------------------------------------------------------ 5. return reasons

# written as shoppers write them; labelled before running
INDIC_REASONS = [
    # Tamil
    ("ரொம்ப இறுக்கமா இருக்கு", "small"), ("இறுக்கமாக உள்ளது", "small"), ("சின்னதா இருக்கு", "small"), ("சிறியதாக உள்ளது", "small"),
    ("மார்பில் டைட்டா இருக்கு", "small"), ("ரொம்ப தளர்வா இருக்கு", "large"), ("பெருசா இருக்கு", "large"), ("பெரியதாக உள்ளது", "large"),
    ("லூசா இருக்கு", "large"), ("நீளம் குறைவு", "short"), ("கை நீளம் குட்டையா இருக்கு", "short"), ("ரொம்ப நீளமா இருக்கு", "long"),
    ("நீளம் அதிகம்", "long"), ("நிறம் பிடிக்கவில்லை", "other"), ("துணி கிழிந்திருந்தது", "other"), ("இறுக்கம் இல்லை, நிறம் போச்சு", "other"),
    # Hindi
    ("बहुत टाइट है", "small"), ("तंग है", "small"), ("छोटा है", "small"), ("छाती पर छोटा पड़ रहा है", "small"), ("बहुत ढीला है", "large"),
    ("बड़ा है", "large"), ("लूज़ है", "large"), ("लंबाई कम है", "short"), ("आस्तीन छोटी है", "short"), ("बहुत लंबा है", "long"),
    ("लंबाई ज़्यादा है", "long"), ("रंग पसंद नहीं आया", "other"), ("कपड़ा फटा हुआ था", "other"), ("टाइट नहीं है, रंग उतर गया", "other"),
    ("गलत प्रोडक्ट आया", "other"),
    # Tanglish and Hinglish
    ("tight-a irukku", "small"), ("romba tight", "small"), ("chinnadha irukku", "small"), ("perusa irukku", "large"),
    ("loose-a irukku", "large"), ("bahut tight hai", "small"), ("chhota pad raha hai", "small"), ("dheela hai", "large"),
    ("bahut bada hai", "large"), ("colour pidikkala", "other"), ("rang accha nahi", "other"),
]
# Phase 14's labelled English and Hinglish set
ENGLISH_REASONS = [
    ("Too tight at the chest", "small"), ("size up needed", "small"), ("chhota hai", "small"), ("couldn't button it", "small"),
    ("very loose", "large"), ("Bada hai", "large"), ("too big", "large"), ("baggy around the waist", "large"),
    ("sleeves are short", "short"), ("Too long", "long"), ("not tight, colour faded", "other"), ("changed my mind", "other"),
    ("damaged in transit", "other"), ("ordered two sizes, kept one", "other"), ("runs small", "small"), ("a bit snug", "small"),
    ("way too large", "large"), ("length is short", "short"), ("too short in the sleeves", "short"), ("hangs too long", "long"),
]


def eval_reasons() -> dict:
    def run(rows):
        wrong = [(r, want, fitlearn.fit_direction(r, None)) for r, want in rows if fitlearn.fit_direction(r, None) != want]
        fit_rows = [(r, w) for r, w in rows if w != "other"]
        called_fit = [(r, w) for r, w in rows if fitlearn.fit_direction(r, None) not in ("other", None)]
        right_fit = sum(1 for r, w in called_fit if fitlearn.fit_direction(r, None) == w)
        return {"n": len(rows), "accuracy": round(1 - len(wrong) / len(rows), 4),
                "precisionOfFitCalls": round(right_fit / max(1, len(called_fit)), 4),
                "recallOfFitReasons": round(sum(1 for r, w in fit_rows if fitlearn.fit_direction(r, None) == w) / max(1, len(fit_rows)), 4),
                "wrong": [{"reason": r, "want": w, "got": g} for r, w, g in wrong]}
    return {"tamilHindiTanglish": run(INDIC_REASONS), "englishHinglish": run(ENGLISH_REASONS)}


if __name__ == "__main__":
    out = {"web": eval_web(), "server": eval_server(), "sentences": eval_sentences(), "returnReasons": eval_reasons()}
    print(json.dumps(out, indent=2, ensure_ascii=False))
