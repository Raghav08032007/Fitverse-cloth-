"""Phase 19 · Server sentences reviewers can improve: accuracy and precision.

Writes docs/eval-phase19.json. Measures, on the real code and the real translations:
 1. Lines: every server sentence and part has one id, and the web app computes the same id
    (scripts/wording-check.mjs runs the web app's own rules).
 2. Nothing changes until staff approve: every fit sentence, tailor fix and "runs small" note in
    every language, every message and every Body Scan note, compared with the code before Phase 19.
 3. The checks: false alarms on the server's own 6 languages of translations, and broken suggestions
    caught by the web app and by the server (the same 9 kinds of mistake as Phase 18).
 4. Reach: with an approved wording for every line in every language, does each one show up in the
    sentences shoppers get? (Words that fill blanks must show inside the sentence.)
 5. Marks: in review mode, does every marked piece name the right line, and do the marks add nothing
    else (the text without them is exactly what shoppers see)?
"""

from __future__ import annotations

import itertools
import json
import random
import re
import sys
import time
from pathlib import Path

from eval_phase18 import breakages, server_problems, web_check

ROOT = Path(__file__).resolve().parent.parent


def outputs(i18n, langs):
    """Every server sentence the code can produce (with sample numbers), per language."""
    zones = list(i18n.ZONES["en"])
    out = []
    for lang in langs:
        for k in range(3):
            for combo in itertools.combinations(zones, k):
                for st in itertools.product(("snug", "relaxed"), repeat=k):
                    out.append((lang, "fit summary", i18n.fit_summary(list(zip(combo, st)), lang)))
        for z1, z2 in itertools.combinations(zones, 2):
            a1 = ("shorten", "let_down") if z1 in i18n.LENGTH_ZONES else ("take_in", "let_out")
            a2 = ("shorten", "let_down") if z2 in i18n.LENGTH_ZONES else ("take_in", "let_out")
            for x, y in itertools.product(a1, a2):
                for steps in ([(x, z1, 2.0)], [(x, z1, 2.0), (y, z2, 1.5)]):
                    allow = any(a in ("let_out", "let_down") for a, _, _ in steps)
                    out.append((lang, "tailor fix", i18n.fit_alteration(steps, allow, lang)))
        for r, ln in itertools.product((-2, 0, 1.5), (-1, 0, 3)):
            n = i18n.fit_note(r, ln, lang)
            if n:
                out.append((lang, "runs small note", n))
        for en in i18n.MESSAGES:
            out.append((lang, "message", i18n.tr(en, lang)))
        out.append((lang, "message", i18n.tr("Side photo: Please stand upright, facing the camera.", lang)))
        for words in (["chest"], ["chest", "waist"], ["hip"], ["hips", "neck", "thigh"], ["sleeve", "torso", "inseam", "outseam", "shoulder", "height"]):
            lst = ", ".join(words[:-1]) + (" and " if len(words) > 1 else "") + words[-1]
            for pattern, *_ in i18n.SCAN_NOTES:
                from fitverse_api.serverwords import _english_scan
                note = _english_scan(pattern).format(list=lst, n="162", m="4")
                out.append((lang, "Body Scan note", i18n.scan_note(note, lang)))
        subject, body = i18n.reset_email(lang)
        out.append((lang, "email", subject))
        out.append((lang, "email", body))
    return out


def main() -> None:
    t0 = time.time()
    from fitverse_api import create_app, i18n
    from fitverse_api import serverwords as SW
    from fitverse_api import wording as W
    from tests.test_serverwords import _old_alteration, _old_note, _old_summary

    app = create_app()
    langs = i18n.LANGS
    with app.test_request_context():
        SW.overrides = lambda: {}                                     # the built-in text only (no database)
        lines = SW.catalog()

        # 1. ids, web and server
        web = web_check([{"key": ln.key, "english": ln.english, "text": None} for ln in lines])
        agree = sum(1 for ln, w in zip(lines, web) if w["id"] == ln.id)
        by_group = {g: sum(1 for ln in lines if ln.group == g) for g in SW.GROUPS}
        translations = sum(len(ln.built) for ln in lines)

        # 2. unchanged until approved
        zones = list(i18n.ZONES["en"])
        same = total = 0
        for lang in langs:
            for k in range(4):
                for combo in itertools.combinations(zones, k):
                    for st in itertools.product(("snug", "relaxed"), repeat=k):
                        off = list(zip(combo, st))
                        total += 1
                        same += i18n.fit_summary(off, lang) == _old_summary(off, lang)
            for z1, z2 in itertools.combinations(zones, 2):
                a1 = ("shorten", "let_down") if z1 in i18n.LENGTH_ZONES else ("take_in", "let_out")
                a2 = ("shorten", "let_down") if z2 in i18n.LENGTH_ZONES else ("take_in", "let_out")
                for x, y in itertools.product(a1, a2):
                    for steps in ([(x, z1, 1.0)], [(x, z1, 2.5), (y, z2, 2.5)]):
                        allow = any(a in ("let_out", "let_down") for a, _, _ in steps)
                        total += 1
                        same += i18n.fit_alteration(steps, allow, lang) == _old_alteration(steps, allow, lang)
            for r, ln in itertools.product((-2, 0, 1.5), (-1, 0, 3)):
                total += 1
                same += i18n.fit_note(r, ln, lang) == _old_note(r, ln, lang)
            for en, pair in i18n.MESSAGES.items():
                total += 1
                old = en if lang == "en" else (i18n.MORE[lang].MESSAGES.get(en, en) if lang in i18n.MORE else pair[langs.index(lang) - 1])
                same += i18n.tr(en, lang) == old
            total += 1
            same += i18n.reset_email(lang) == tuple(i18n.RESET_EMAIL[lang])

        # 3. checks: false alarms on real translations; broken suggestions caught by web and server
        real = [(ln, lang, built) for ln in lines for lang, built in ln.built.items()]
        false_alarms = [{"key": ln.key, "lang": lang, "english": ln.english, "text": built}
                        for ln, lang, built in real if W.problems(ln.english, built)]
        rnd = random.Random(19)
        broken = [(ln.english, kind, text) for ln, lang, built in real for kind, text in breakages(ln.english, built, rnd)]
        webr = web_check([{"key": "x", "english": e, "text": t} for e, _, t in broken])
        kinds: dict[str, list[int]] = {}
        disagree = 0
        for (e, kind, t), w in zip(broken, webr):
            s = server_problems(e, t)
            k = kinds.setdefault(kind, [0, 0, 0])
            k[0] += 1
            k[1] += bool(w["problems"])
            k[2] += bool(s)
            disagree += bool(w["problems"]) != bool(s)

        # 4. reach: every line approved at once, each with a tag only it has
        tags = {}
        fake = {}
        for i, ln in enumerate(lines):
            for lang, built in ln.built.items():
                tag = f"⟦{i}⟧"
                tags[(lang, i)] = tag
                fake[(lang, ln.id)] = tag + built
        SW.overrides = lambda: fake
        produced = outputs(i18n, langs)
        text_by_lang: dict[str, str] = {}
        for lang, _, t in produced:
            text_by_lang[lang] = text_by_lang.get(lang, "") + "\n" + t
        reach = {"lines": 0, "reached": 0, "missed": []}
        for (lang, i), tag in tags.items():
            reach["lines"] += 1
            if tag in text_by_lang[lang]:
                reach["reached"] += 1
            else:
                reach["missed"].append({"lang": lang, "key": lines[i].key, "english": lines[i].english})

        # 5. marks: review mode on, every language reviewed
        SW.overrides = lambda: {}
        from flask import g
        g._fv_review_langs = set(langs)
        from flask import request
        request.headers = {**request.headers, "X-FitVerse-Review": "1"}     # review mode for this request
        marked = outputs(i18n, langs)
        g._fv_review_langs = set()
        request.headers = {k: v for k, v in request.headers.items() if k != "X-FitVerse-Review"}
        plain = outputs(i18n, langs)
        pieces = right = clean_same = 0
        wrong = []
        unmarked_kinds: dict[str, int] = {}
        mark_re = re.compile(f"{SW.START}([{SW.ZERO}{SW.ONE}]+){SW.END}")
        for (lang, kind, m), (_, _, p) in zip(marked, plain):
            clean_same += re.sub("[\u2061-\u2064]", "", m) == p
            found = list(mark_re.finditer(m))
            if not found and kind != "email":
                unmarked_kinds[kind] = unmarked_kinds.get(kind, 0) + 1
            for f in found:
                pieces += 1
                ln = lines[int(f.group(1).replace(SW.ZERO, "0").replace(SW.ONE, "1"), 2)]
                built = ln.built.get(lang, "")
                start = re.split(r"\{\w+\}", built)[0]                     # its text up to the first blank
                after = re.sub("[\u2061-\u2064]", "", m[f.end():])
                after = after.lstrip()                                       # a part may keep its leading space, as built
                if after[:len(start)].lower() == start.lower():              # English sentences get a capital first letter
                    right += 1
                else:
                    wrong.append({"lang": lang, "kind": kind, "line": ln.english, "text": p[:80]})
        email_marks = sum(1 for (lang, kind, m) in marked if kind == "email" and SW.START in m)

    out = {
        "phase": 19, "what": "Server sentences reviewers can improve",
        "lines": {"serverLines": len(lines), "byGroup": by_group, "translations": translations,
                  "idsAgreeWebAndServer": agree, "idsAgreePct": round(100 * agree / len(lines), 2),
                  "differentLinesSharingAnId": len(lines) - len({ln.id for ln in lines})},
        "unchangedUntilApproved": {"sentencesCompared": total, "identical": same, "identicalPct": round(100 * same / total, 2)},
        "check": {"realTranslations": len(real), "falseAlarms": len(false_alarms), "falseAlarmExamples": false_alarms[:10],
                  "broken": len(broken),
                  "caughtByWebPct": round(100 * sum(v[1] for v in kinds.values()) / len(broken), 2),
                  "caughtByServerPct": round(100 * sum(v[2] for v in kinds.values()) / len(broken), 2),
                  "byKind": {k: {"tried": v[0], "web": round(100 * v[1] / v[0], 1), "server": round(100 * v[2] / v[0], 1)} for k, v in kinds.items()},
                  "webAndServerDisagree": disagree},
        "reach": {"lineLanguages": reach["lines"], "reachedShoppers": reach["reached"],
                  "reachedPct": round(100 * reach["reached"] / reach["lines"], 2), "missed": reach["missed"][:20]},
        "marks": {"sentences": len(marked), "markedPieces": pieces, "nameTheRightLine": right,
                  "rightPct": round(100 * right / pieces, 2) if pieces else None, "wrong": wrong[:10],
                  "textWithoutMarksIdentical": clean_same, "identicalPct": round(100 * clean_same / len(marked), 2),
                  "sentencesWithNoMark": unmarked_kinds, "emailsMarked": email_marks},
        "seconds": round(time.time() - t0, 1),
    }
    text = json.dumps(out, indent=2, ensure_ascii=False)
    (ROOT / "docs" / "eval-phase19.json").write_text(text + "\n", encoding="utf-8")
    print(text)


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    sys.path.insert(0, str(Path(__file__).resolve().parent / "tests"))
    main()
