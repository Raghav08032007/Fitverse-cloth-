"""Phase 16 evaluation: is the shopper side really in Telugu, Kannada and Malayalam, and does it still understand people?

No database, no network: the web dictionaries are read from the source files (with Phase 15's reader),
the server parts are called directly.

    python eval_phase16.py > ../docs/eval-phase16.json

1. Web words. Every words({...}) dictionary in web/src: the same keys in all six languages, the same
   {placeholders} and <tags>, the text in the right script (and no letters from a neighbouring one:
   Telugu and Kannada look alike), how much is left identical to English, and how much longer each
   language runs than English (for layout).
2. Server messages. Every catalog entry in each language, with the same numbers and no English
   feature names; every fixed message a shopper can be shown, checked per language; the reset email.
3. Fit sentences. Every zone and status, every tailor step, every learned note, in each language.
4. Body Scan notes. Every note the scan can write, with every measurement name, in each language.
5. Return reasons typed in Telugu, Kannada and Malayalam, and in English letters (labelled, written
   before running), plus every earlier labelled set (Phases 14 and 15), which must not get worse.
6. The shop widget's size badge in each language.
"""

from __future__ import annotations

import itertools
import json
import re
from pathlib import Path

import eval_phase15 as p15
from fitverse_api import fitlearn, i18n

ROOT = Path(__file__).resolve().parent
NEW = ("te", "kn", "ml")
SCRIPT = {"te": re.compile(r"[ఀ-౿]"), "kn": re.compile(r"[ಀ-೿]"), "ml": re.compile(r"[ഀ-ൿ]")}
# any Indian script that isn't this language's own (Devanagari to Malayalam)
FOREIGN = {lang: re.compile("[" + "".join(f"{a}-{b}" for a, b in (
    ("ऀ", "ॿ"), ("஀", "௿"), ("ఀ", "౿"), ("ಀ", "೿"), ("ഀ", "ൿ"))
    if not SCRIPT[lang].match(a) and not (lang == "te" and a == "ఀ") and not (lang == "kn" and a == "ಀ")
    and not (lang == "ml" and a == "ഀ")) + "]") for lang in NEW}
LATIN_WORD = re.compile(r"[A-Za-z]{4,}")
ALLOWED_LATIN = re.compile(r"\{\w+\}|</?\w+>|FitVerse[\w ·]*|WhatsApp|Google|UPI|Fit ID|QR|PDF|CSV|JPEG|PNG|NAVER|Anny|Apache-2\.0|"
                           r"Unicommerce|ClickPost|Lens|GPU|AI|XS–3XL|cm|MB")


# ------------------------------------------------------------------ 1. web words

def eval_web() -> dict:
    dicts = p15.web_dictionaries()
    out = {"dictionaries": len(dicts), "englishStrings": 0, "parseErrors": [], "byLanguage": {}}
    per = {lang: {"keyMismatches": [], "placeholderMismatches": [], "tagMismatches": [], "wrongScript": [],
                  "otherScriptLetters": [], "sameAsEnglish": [], "chars": 0} for lang in NEW}
    en_chars = 0
    for d in dicts:
        if "error" in d:
            out["parseErrors"].append(d)
            continue
        w, where = d["words"], f'{d["file"]}:{d["name"]}'
        en = w.get("en", {})
        out["englishStrings"] += len(en)
        en_chars += sum(len(v) for v in en.values())
        for lang in NEW:
            r, other = per[lang], w.get(lang, {})
            if set(other) != set(en):
                r["keyMismatches"].append({"at": where, "missing": sorted(set(en) - set(other)), "extra": sorted(set(other) - set(en))})
            for k, e in en.items():
                t = other.get(k)
                if t is None:
                    continue
                r["chars"] += len(t)
                pe, ge = p15._marks(e)
                pt, gt = p15._marks(t)
                if pe != pt and (where, "ta", k) not in p15.SHORTER_ON_PURPOSE:
                    r["placeholderMismatches"].append({"at": where, "key": k, "en": pe, lang: pt})
                if ge != gt:
                    r["tagMismatches"].append({"at": where, "key": k, "en": ge, lang: gt})
                if FOREIGN[lang].search(t):
                    r["otherScriptLetters"].append(f"{where} {k}: {t[:40]}")
                if t == e:
                    if not p15.KEEP.match(e.strip()):
                        r["sameAsEnglish"].append(f"{where} {k}: {e[:40]}")
                elif LATIN_WORD.search(ALLOWED_LATIN.sub("", t)) and not SCRIPT[lang].search(t):
                    r["wrongScript"].append(f"{where} {k}: {t[:40]}")
    n = out["englishStrings"]
    ok = not out["parseErrors"]
    for lang in NEW:
        r = per[lang]
        r["translated"] = round(1 - len(r["sameAsEnglish"]) / max(1, n), 4)
        r["lengthVsEnglish"] = round(r.pop("chars") / max(1, en_chars), 2)
        ok = ok and not (r["keyMismatches"] or r["placeholderMismatches"] or r["tagMismatches"] or r["wrongScript"]
                         or r["otherScriptLetters"])
        out["byLanguage"][lang] = r
    out["ok"] = ok
    return out


# ------------------------------------------------------------------ 2. server messages

FEATURE_NAMES = re.compile(r"Body Scan|Fit Check|Fit Verified|My Measurements|Size Translator|Trial Room")


def eval_server() -> dict:
    raised = p15.raised_messages()
    shopper = [m for m, files in raised.items() if p15.where(m, files) == "shopper"]
    out = {"catalogEntries": len(i18n.MESSAGES), "shopperMessagesFound": len(shopper), "byLanguage": {}}
    for lang in NEW:
        cat = i18n.MORE[lang].MESSAGES
        problems = []
        for en in i18n.MESSAGES:
            t = cat.get(en)
            if t is None:
                problems.append(("missing", en))
                continue
            if not SCRIPT[lang].search(t) or FOREIGN[lang].search(t):
                problems.append(("script", en))
            if sorted(re.findall(r"\d+", en)) != sorted(re.findall(r"\d+", t)):
                problems.append(("numbers", en))
            if FEATURE_NAMES.search(t):
                problems.append(("english feature name", en))
        extra = sorted(set(cat) - set(i18n.MESSAGES))
        missing_shown = [m for m in shopper if i18n.tr(m, lang) == m]
        subject, body = i18n.RESET_EMAIL[lang]
        out["byLanguage"][lang] = {
            "catalogTranslated": sum(1 for en in i18n.MESSAGES if en in cat), "catalogProblems": problems, "extraEntries": extra,
            "shopperMessagesTranslated": len(shopper) - len(missing_shown), "shopperMessagesMissing": missing_shown,
            "resetEmailOk": bool(SCRIPT[lang].search(subject) and SCRIPT[lang].search(body)) and "{link}" in body and "{first}" in body,
        }
    out["ok"] = all(not v["catalogProblems"] and not v["extraEntries"] and not v["shopperMessagesMissing"] and v["resetEmailOk"]
                    for v in out["byLanguage"].values())
    return out


# ------------------------------------------------------------------ 3 and 4. sentences built from parts

LATIN = re.compile(r"[A-Za-z]{3,}")


def _bad(lang: str, text: str | None) -> bool:
    return text is None or "{" in text or bool(LATIN.search(text)) or not SCRIPT[lang].search(text) or bool(FOREIGN[lang].search(text))


def eval_sentences() -> dict:
    zones = list(i18n.ZONES["ta"])
    checked, problems = 0, []

    def check(lang, text, what):
        nonlocal checked
        checked += 1
        if _bad(lang, text):
            problems.append({"lang": lang, "what": what, "text": text})

    for lang in NEW:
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
        for lang in NEW:
            t = i18n.scan_note(s, lang)
            if t == s or _bad(lang, t):
                note_problems.append({"lang": lang, "note": s, "got": t})
    names = {lang: sorted(set(i18n.NOTE_NAMES["ta"]) - set(i18n.NOTE_NAMES[lang])) for lang in NEW}
    examples = {lang: {"summary": i18n.fit_summary([("chest", "snug"), ("sleeve", "relaxed")], lang),
                       "tailor": i18n.fit_alteration([("take_in", "waist", 2), ("let_down", "inseam", 1.5)], True, lang),
                       "note": i18n.fit_note(-2, 1.5, lang)} for lang in NEW}
    return {"fitSentencesChecked": checked, "fitSentenceProblems": problems,
            "scanNotesChecked": len(samples) * len(NEW), "scanNoteProblems": note_problems, "missingMeasurementNames": names,
            "examples": examples,
            "ok": not problems and not note_problems and not any(names.values())}


# ------------------------------------------------------------------ 5. return reasons

# written as shoppers write them; labelled before running
SOUTH_REASONS = [
    # Telugu
    ("చాలా బిగుతుగా ఉంది", "small"), ("ఛాతీ దగ్గర టైట్‌గా ఉంది", "small"), ("సైజు చిన్నగా ఉంది", "small"), ("చిన్నది అయింది", "small"),
    ("చాలా వదులుగా ఉంది", "large"), ("పెద్దగా ఉంది", "large"), ("లూజ్‌గా ఉంది", "large"), ("పెద్దది వచ్చింది", "large"),
    ("పొడవు తక్కువగా ఉంది", "short"), ("చేతులు పొట్టిగా ఉన్నాయి", "short"), ("చాలా పొడవుగా ఉంది", "long"), ("పొడవు ఎక్కువ", "long"),
    ("రంగు నచ్చలేదు", "other"), ("బట్ట చిరిగి ఉంది", "other"), ("బిగుతుగా లేదు, రంగు పోయింది", "other"), ("వేరే వస్తువు వచ్చింది", "other"),
    # Kannada
    ("ತುಂಬಾ ಬಿಗಿಯಾಗಿದೆ", "small"), ("ಎದೆಯಲ್ಲಿ ಟೈಟ್ ಆಗಿದೆ", "small"), ("ಚಿಕ್ಕದಾಗಿದೆ", "small"), ("ಸಣ್ಣದಾಯಿತು", "small"),
    ("ತುಂಬಾ ಸಡಿಲವಾಗಿದೆ", "large"), ("ದೊಡ್ಡದಾಗಿದೆ", "large"), ("ಲೂಸ್ ಆಗಿದೆ", "large"),
    ("ಉದ್ದ ಕಡಿಮೆ ಇದೆ", "short"), ("ತೋಳು ಗಿಡ್ಡವಾಗಿದೆ", "short"), ("ತುಂಬಾ ಉದ್ದವಾಗಿದೆ", "long"), ("ಉದ್ದ ಜಾಸ್ತಿ", "long"),
    ("ಬಣ್ಣ ಇಷ್ಟವಾಗಲಿಲ್ಲ", "other"), ("ಬಟ್ಟೆ ಹರಿದಿತ್ತು", "other"), ("ಬಿಗಿಯಾಗಿಲ್ಲ, ಬಣ್ಣ ಹೋಗಿದೆ", "other"), ("ಟೈಟ್ ಆಗಿಲ್ಲ, ಡಿಸೈನ್ ಬೇರೆ ಬಂತು", "other"),
    # Malayalam
    ("വല്ലാതെ ഇറുക്കമാണ്", "small"), ("നെഞ്ചിൽ ടൈറ്റാണ്", "small"), ("ചെറുതാണ്", "small"), ("സൈസ് ചെറുതായിപ്പോയി", "small"),
    ("വളരെ അയഞ്ഞതാണ്", "large"), ("വലുതാണ്", "large"), ("ലൂസാണ്", "large"),
    ("നീളം കുറവാണ്", "short"), ("കൈയുടെ നീളം പോരാ", "short"), ("വളരെ നീളമുണ്ട്", "long"), ("നീളം കൂടുതലാണ്", "long"),
    ("നിറം ഇഷ്ടപ്പെട്ടില്ല", "other"), ("തുണി കീറിയിരുന്നു", "other"), ("ഇറുക്കമില്ല, നിറം പോയി", "other"), ("വലുതല്ല, ഡിസൈൻ മാറിപ്പോയി", "other"),
]
ROMAN_REASONS = [
    # Tenglish
    ("chala tight ga undi", "small"), ("chinnaga undi", "small"), ("vadulu ga undi", "large"), ("peddaga undi", "large"),
    ("podavu takkuva", "short"), ("podavu ekkuva undi", "long"), ("tight ga ledu, color poyindi", "other"), ("rangu nachaledu", "other"),
    # Kanglish
    ("thumba bigi ide", "small"), ("chikkadaagide", "small"), ("sadila aagide", "large"), ("doddadaagide", "large"),
    ("udda kadime", "short"), ("udda jaasti ide", "long"), ("bigi aagilla, colour hogide", "other"),
    # Manglish
    ("valare tight aanu", "small"), ("cheruthaanu", "small"), ("valuthaanu", "large"), ("loose aanu", "large"),
    ("neelam kuravaanu", "short"), ("neelam kooduthal aanu", "long"), ("loose alla, design maari", "other"), ("niram ishtappettilla", "other"),
]


def _run(rows):
    got = [(r, want, fitlearn.fit_direction(r, None)) for r, want in rows]
    wrong = [(r, w, g) for r, w, g in got if g != w]
    called_fit = [(w, g) for _, w, g in got if g not in ("other", None)]
    fit_rows = [(w, g) for _, w, g in got if w != "other"]
    return {"n": len(rows), "accuracy": round(1 - len(wrong) / len(rows), 4),
            "precisionOfFitCalls": round(sum(1 for w, g in called_fit if w == g) / max(1, len(called_fit)), 4),
            "recallOfFitReasons": round(sum(1 for w, g in fit_rows if w == g) / max(1, len(fit_rows)), 4),
            "wrong": [{"reason": r, "want": w, "got": g} for r, w, g in wrong]}


def eval_reasons() -> dict:
    out = {"teluguKannadaMalayalam": _run(SOUTH_REASONS), "englishLetters": _run(ROMAN_REASONS),
           "phase15TamilHindi": _run(p15.INDIC_REASONS), "phase14EnglishHinglish": _run(p15.ENGLISH_REASONS)}
    out["noRegression"] = out["phase15TamilHindi"]["accuracy"] == 1.0 and out["phase14EnglishHinglish"]["accuracy"] == 1.0
    return out


# ------------------------------------------------------------------ 6. widget badge

def eval_widget() -> dict:
    src = (ROOT.parent / "web" / "public" / "widget.js").read_text(encoding="utf-8")
    m = re.search(r"var LANGS = \{(.*?)\}", src)
    badges = dict(re.findall(r"(\w+): '([^']*)'", m.group(1))) if m else {}
    return {lang: bool(badges.get(lang)) and bool(SCRIPT[lang].search(badges[lang])) for lang in NEW}


if __name__ == "__main__":
    out = {"web": eval_web(), "server": eval_server(), "sentences": eval_sentences(), "returnReasons": eval_reasons(),
           "widgetBadge": eval_widget()}
    out["ok"] = out["web"]["ok"] and out["server"]["ok"] and out["sentences"]["ok"] and out["returnReasons"]["noRegression"] \
        and all(out["widgetBadge"].values())
    print(json.dumps(out, indent=2, ensure_ascii=False))
