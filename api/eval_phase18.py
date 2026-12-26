"""Phase 18 evaluation: wording review.

    python eval_phase18.py > ../docs/eval-phase18.json

1. Line ids. Every line of shopper text in the web app (each words({...}) list in web/src) gets the
   same id in the web app (scripts/wording-check.mjs runs src/lib/wordingRules.ts) and on the server
   (wording.line_id). Measured: lines, ids that agree, and two different lines sharing an id.
2. The wording check. Every existing translation (ta, hi, te, kn, ml) is a real, correct "suggestion"
   for its English line, so it must pass: that measures false alarms. Then each is broken the ways
   people break such text (a {blank} left out, translated, doubled or added; a <b> mark left out,
   changed or turned round). Measured: broken suggestions caught, by the web app and by the server,
   and whether the two always agree.
3. Tapping text (from the browser test, if it has run): on real pages in review mode, every line on
   screen is tapped at the middle of its text, and the line found is compared with the line that is
   really there. Read from web/eval-results/phase18-tap-*.json (Playwright clears test-results on every run).
"""

from __future__ import annotations

import glob
import json
import random
import re
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path

from fitverse_api import wording as W

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
LANGS = ("en", "ta", "hi", "te", "kn", "ml")


# --------------------------------------------------------------------------- reading words({...}) lists

class Parser:
    """Just enough of JavaScript object literals for words({...}): keys, strings, nested objects."""

    def __init__(self, s: str, i: int):
        self.s, self.i = s, i

    def ws(self):
        s = self.s
        while True:
            while self.i < len(s) and s[self.i] in " \t\r\n,":
                self.i += 1
            if s.startswith("//", self.i):
                self.i = s.index("\n", self.i)
            elif s.startswith("/*", self.i):
                self.i = s.index("*/", self.i) + 2
            else:
                return

    def string(self) -> str:
        q = self.s[self.i]
        self.i += 1
        out = []
        while self.s[self.i] != q:
            c = self.s[self.i]
            if c == "\\":
                n = self.s[self.i + 1]
                if n == "u":
                    out.append(chr(int(self.s[self.i + 2:self.i + 6], 16)))
                    self.i += 6
                    continue
                out.append({"n": "\n", "t": "\t"}.get(n, n))
                self.i += 2
                continue
            if q == "`" and c == "$" and self.s[self.i + 1] == "{":
                raise ValueError("template")
            out.append(c)
            self.i += 1
        self.i += 1
        return "".join(out)

    def value(self):
        self.ws()
        c = self.s[self.i]
        if c == "{":
            return self.obj()
        if c in "'\"`":
            return self.string()
        raise ValueError(f"value at {self.i}: {self.s[self.i:self.i + 30]!r}")

    def obj(self) -> dict:
        assert self.s[self.i] == "{"
        self.i += 1
        out = {}
        while True:
            self.ws()
            if self.s[self.i] == "}":
                self.i += 1
                return out
            if self.s[self.i] in "'\"":
                key = self.string()
            else:
                m = re.compile(r"[\w$.]+").match(self.s, self.i)
                key = m.group(0)
                self.i = m.end()
            self.ws()
            assert self.s[self.i] == ":", self.s[self.i:self.i + 40]
            self.i += 1
            out[key] = self.value()


def word_lists() -> list[tuple[str, dict]]:
    out = []
    for f in sorted(glob.glob(str(WEB / "src" / "**" / "*.ts*"), recursive=True)):
        s = Path(f).read_text(encoding="utf-8")
        for m in re.finditer(r"\bwords\(\{", s):
            try:
                d = Parser(s, m.end() - 1).obj()
            except (ValueError, AssertionError, IndexError):
                continue
            if set(LANGS) <= set(d) and all(isinstance(v, str) for v in d["en"].values()):
                out.append((Path(f).relative_to(WEB).as_posix(), d))
    return out


def web_check(items: list[dict]) -> list[dict]:
    r = subprocess.run(["node", "scripts/wording-check.mjs"], cwd=WEB, input=json.dumps(items), capture_output=True,
                       text=True, encoding="utf-8", shell=sys.platform == "win32")
    if r.returncode:
        raise SystemExit(r.stderr)
    return json.loads(r.stdout)


def server_problems(english: str, text: str) -> list[str]:
    msgs = W.problems(english, W.clean(text))
    names = {"This field is required.": "empty", "This is too long.": "long",
             "Keep every blank in curly brackets, such as {size}, exactly as in the English text.": "blanks",
             "Keep the marked words (<b>…</b>) as in the English text.": "marks"}
    return sorted(names[m] for m in msgs)


# --------------------------------------------------------------------------- breaking translations

def breakages(english: str, text: str, rnd: random.Random):
    blanks = re.findall(r"\{\w+\}", text)
    tags = re.findall(r"</?\w+>", text)
    if blanks:
        b = rnd.choice(blanks)
        yield "a {blank} left out", text.replace(b, "", 1)
        yield "a {blank} translated", text.replace(b, "{பெயர்}" if b != "{பெயர்}" else "{nom}", 1)
        yield "a {blank} doubled", text.replace(b, b + " " + b, 1)
        yield "a {blank} misspelt", text.replace(b, b[:-1] + "s}", 1)
    yield "a {blank} added", text + " {size}" if "{size}" not in english else text + " {count}"
    if tags:
        t = re.search(r"<(\w+)>(.*?)</\1>", text)
        if t:
            yield "a <b> mark left out", text.replace(t.group(0), t.group(2), 1)
            yield "a <b> mark changed", text.replace(t.group(0), f"<i>{t.group(2)}</i>", 1)
            yield "<b> marks turned round", text.replace(t.group(0), f"</{t.group(1)}>{t.group(2)}<{t.group(1)}>", 1)
    else:
        yield "a <b> mark added", f"<b>{text}</b>"


def main() -> None:
    t0 = time.time()
    lists = word_lists()
    lines = [(f, key, d["en"][key], {L: d[L].get(key) for L in LANGS[1:]}) for f, d in lists for key in d["en"] if d["en"][key]]

    # 1. ids
    web_ids = web_check([{"key": k, "english": e, "text": None} for _, k, e, _ in lines])
    agree = sum(w["id"] == W.line_id(k, e) for w, (_, k, e, _) in zip(web_ids, lines))
    by_id: dict[str, set] = {}
    for _, k, e, _ in lines:
        by_id.setdefault(W.line_id(k, e), set()).add(e)
    shared_text = sum(1 for v in by_id.values() if len(v) == 1) and Counter(W.line_id(k, e) for _, k, e, _ in lines)
    collisions = sum(1 for v in by_id.values() if len(v) > 1)

    # 2. the check, on real translations and on broken ones
    rnd = random.Random(18)
    real, broken = [], []
    for f, k, e, tr in lines:
        for L, text in tr.items():
            if text is None:
                continue
            real.append({"file": f, "key": k, "lang": L, "english": e, "text": text})
            for kind, bad in breakages(e, text, rnd):
                broken.append({"kind": kind, "file": f, "key": k, "lang": L, "english": e, "text": bad})
    web_real = web_check([{"key": x["key"], "english": x["english"], "text": x["text"]} for x in real])
    web_bad = web_check([{"key": x["key"], "english": x["english"], "text": x["text"]} for x in broken])
    false_alarms, disagree = [], 0
    for x, w in zip(real, web_real):
        sp = server_problems(x["english"], x["text"])
        disagree += sorted(w["problems"]) != sp
        if w["problems"] or sp:
            false_alarms.append({**x, "web": w["problems"], "server": sp})
    kinds: dict[str, list[int]] = {}
    for x, w in zip(broken, web_bad):
        sp = server_problems(x["english"], x["text"])
        k = kinds.setdefault(x["kind"], [0, 0, 0])
        k[0] += 1
        k[1] += bool(w["problems"])
        k[2] += bool(sp)
        disagree += sorted(w["problems"]) != sp
    with_blanks = sum(1 for _, _, e, _ in lines if re.search(r"\{\w+\}", e))
    with_marks = sum(1 for _, _, e, _ in lines if re.search(r"<\w+>", e))

    # 3. tapping, from the browser test
    taps = [json.loads(Path(p).read_text(encoding="utf-8")) for p in sorted(glob.glob(str(WEB / "eval-results" / "phase18-tap-*.json")))]
    tap = None
    if taps:
        pages = [p for t in taps for p in t["pages"]]
        tried = sum(p["tried"] for p in pages)
        right = sum(p["right"] for p in pages)
        per = {t["project"]: {"tapped": sum(p["tried"] for p in t["pages"]), "right": sum(p["right"] for p in t["pages"])} for t in taps}
        tap = {"byDevice": per, "pages": pages, "linesTapped": tried, "rightLine": right, "rightPct": round(100 * right / tried, 1) if tried else None,
               "onScreen": sum(p["onScreen"] for p in pages), "listedOnThePage": sum(p["listed"] for p in pages)}

    out = {
        "phase": 18, "what": "Wording review",
        "lines": {"wordLists": len(lists), "englishLines": len(lines), "withBlanks": with_blanks, "withMarks": with_marks,
                  "translations": len(real), "idsAgreeWebAndServer": agree, "idsAgreePct": round(100 * agree / len(lines), 2),
                  "differentLinesSharingAnId": collisions,
                  "sameEnglishAndKeyInSeveralLists": sum(1 for v in shared_text.values() if v > 1) if shared_text else 0},
        "check": {
            "realTranslations": len(real), "falseAlarms": len(false_alarms), "falseAlarmPct": round(100 * len(false_alarms) / len(real), 2),
            "falseAlarmExamples": false_alarms[:20],
            "broken": len(broken),
            "caughtByWebPct": round(100 * sum(v[1] for v in kinds.values()) / len(broken), 2),
            "caughtByServerPct": round(100 * sum(v[2] for v in kinds.values()) / len(broken), 2),
            "byKind": {k: {"tried": v[0], "web": round(100 * v[1] / v[0], 1), "server": round(100 * v[2] / v[0], 1)} for k, v in kinds.items()},
            "webAndServerDisagree": disagree,
        },
        "tapping": tap,
        "seconds": round(time.time() - t0, 1),
    }
    text = json.dumps(out, indent=2, ensure_ascii=False)
    (ROOT / "docs" / "eval-phase18.json").write_text(text + "\n", encoding="utf-8")
    print(text)


if __name__ == "__main__":
    main()
