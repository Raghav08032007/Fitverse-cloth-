"""Server sentences that reviewers can improve (Phase 19).

Everything the server translates for shoppers is listed here as a line:
  * fixed messages (errors, the forgot-password answer), looked up by their English;
  * the parts fit sentences are built from ("snug {at}", "A tailor can {steps}{allowance}."),
    and the words that fill their blanks (zone names, measurement names);
  * Body Scan notes, and the reset-password email.

A line is "key~hash of its English", the same scheme as the web app's lines, so approved
wording lives in the same table (WordingLine, keys starting "api."). `say()` returns the approved
wording when there is one and the built-in text otherwise.

In review mode (header X-FitVerse-Review: 1 from a reviewer of that language) each line starts
with invisible marks giving its number in the catalog: U+2063 U+2064, then the number in binary
as U+2061/U+2062, then U+2064. The web app's own marks have no U+2064 after the first U+2063,
so the two can't be mixed up. Words that fill a blank are never marked (a tap on the sentence
should open the sentence); reviewers reach them in the list of server sentences. Emails are never
marked.
"""

from __future__ import annotations

import re
import time
from dataclasses import dataclass, field

from flask import current_app, g, has_app_context, has_request_context, request

START, END, ZERO, ONE = "\u2063\u2064", "\u2064", "\u2061", "\u2062"
REFRESH_SECONDS = 60

GROUPS = {
    "msg": "Messages",
    "fit": "Fit sentences",
    "zone": "Words in fit sentences",
    "name": "Measurement names",
    "scan": "Body Scan notes",
    "email": "Emails",
}

# What each blank stands for, shown to the reviewer next to the English.
BLANKS = {
    "at": "{at} is where it fits, such as 'at the chest'.",
    "name": "{name} is a length, such as 'sleeves'.",
    "obj": "{obj} is the part the tailor changes, such as 'the waist'.",
    "n": "{n} is a number.",
    "m": "{m} is a number.",
    "steps": "{steps} is the tailor's steps, such as 'take in the waist by 2 cm'.",
    "allowance": "{allowance} is the seam note below, or nothing.",
    "parts": "{parts} is how it runs, such as 'runs about 2 cm small'.",
    "list": "{list} is a list of measurements, such as 'chest, waist'.",
    "first": "{first} is the person's first name.",
    "link": "{link} is the reset link.",
}
HINTS = {
    "zone": "A word that fills a blank in fit sentences, such as 'Snug at the chest'.",
    "name": "A measurement name used inside Body Scan notes.",
    "api.fit.allowance": "Added after the tailor's steps when the seam must be let out.",
    "api.fit.short": "Said when a length (sleeves) is too short.",
    "api.fit.short_inseam": "Said when the leg length is too short.",
    "api.fit.long": "Said when a length is too long.",
    "api.side": "Put before a message about the side photo.",
}


@dataclass(frozen=True)
class Line:
    key: str
    english: str
    built: dict = field(compare=False)      # language -> built-in text (trimmed)
    group: str = "msg"

    @property
    def id(self) -> str:
        from .wording import line_id
        return line_id(self.key, self.english)

    def hint(self) -> str:
        parts = [HINTS.get(self.key) or HINTS.get(self.group) or ""]
        parts += [BLANKS[b] for b in dict.fromkeys(re.findall(r"\{(\w+)\}", self.english)) if b in BLANKS]
        return " ".join(p for p in parts if p)


_catalog: list[Line] | None = None
_by_id: dict[str, int] = {}


def _english_scan(pattern: str) -> str:
    """'Your (?P<list>.+) changed\\.' -> 'Your {list} changed.'"""
    text = re.sub(r"\(\?P<(\w+)>(?:[^()\\]|\\.)*\)", r"{\1}", pattern)
    return re.sub(r"\\(.)", r"\1", text)


def catalog() -> list[Line]:
    global _catalog
    if _catalog is None:
        from . import i18n
        L, more = i18n.LANGS, i18n.MORE
        lines: list[Line] = []

        def add(key: str, english: str, built: dict, group: str) -> None:
            lines.append(Line(key, english.strip(), {k: v.strip() for k, v in built.items() if v and v.strip()}, group))

        for en, pair in i18n.MESSAGES.items():
            built = {"en": en, "ta": pair[0], "hi": pair[1]}
            built.update({c: m.MESSAGES.get(en, en) for c, m in more.items()})
            add("api.msg", en, built, "msg")
        add("api.side", i18n.SIDE_PREFIX["en"], {c: i18n.SIDE_PREFIX[c] for c in L}, "msg")
        for part in i18n.FIT_PARTS:
            add(f"api.fit.{part}", i18n.FIT["en"][part], {c: i18n.FIT[c][part] for c in L}, "fit")
        for zone, slots in i18n.ZONES["en"].items():
            for slot, en in slots.items():
                add(f"api.zone.{zone}.{slot}", en, {c: i18n.ZONES[c][zone].get(slot, "") for c in L}, "zone")
        for word in i18n.NOTE_NAMES["ta"]:
            add(f"api.name.{word}", word, {c: i18n.NOTE_NAMES[c].get(word, "") for c in L if c != "en"}, "name")
        for n, (pattern, ta, hi) in enumerate(i18n.SCAN_NOTES):
            en = _english_scan(pattern)
            add("api.scan", en, {"en": en, "ta": ta, "hi": hi, **{c: m.SCAN_NOTES[n] for c, m in more.items()}}, "scan")
        add("api.email.reset.subject", i18n.RESET_EMAIL["en"][0], {c: i18n.RESET_EMAIL[c][0] for c in L}, "email")
        add("api.email.reset.body", i18n.RESET_EMAIL["en"][1], {c: i18n.RESET_EMAIL[c][1] for c in L}, "email")
        _by_id.update({ln.id: i for i, ln in enumerate(lines)})
        _catalog = lines
    return _catalog


def find(key: str, english: str) -> Line | None:
    from .wording import line_id
    i = _index(line_id(key, english.strip()))
    return catalog()[i] if i is not None else None


def _index(lid: str) -> int | None:
    catalog()
    return _by_id.get(lid)


# ------------------------------------------------------------------ approved wording, cached per app

def _store() -> dict:
    return current_app.extensions.setdefault("fv_server_words", {"at": -1e9, "lines": {}})


def overrides() -> dict[tuple[str, str], str]:
    """(language, line id) -> approved wording, refreshed at most once a minute."""
    if not has_app_context():
        return {}
    st = _store()
    if time.monotonic() - st["at"] > REFRESH_SECONDS:
        try:
            from sqlalchemy import select

            from .db import SessionLocal
            from .models import WordingLine
            rows = SessionLocal.execute(select(WordingLine.lang, WordingLine.line_id, WordingLine.text)
                                        .where(WordingLine.key.like("api.%"))).all()
            st["lines"] = {(r.lang, r.line_id): r.text for r in rows}
        except Exception:                      # no database (a script, a broken connection): built-in text
            current_app.logger.warning("server wording not loaded", exc_info=True)
        st["at"] = time.monotonic()
    return st["lines"]


def refresh() -> None:
    """After staff approve or undo: reload on the next use (this process; others within a minute)."""
    if has_app_context():
        _store()["at"] = -1e9


# ------------------------------------------------------------------ review marks

def _marking(language: str) -> bool:
    if not has_request_context() or request.headers.get("X-FitVerse-Review") != "1":
        return False
    langs = g.get("_fv_review_langs")
    if langs is None:
        from .auth import current_user
        from .wording import langs_of
        langs = set(langs_of(current_user()))
        g._fv_review_langs = langs
    return language in langs


def mark(i: int) -> str:
    return START + format(i, "b").replace("0", ZERO).replace("1", ONE) + END


def say(key: str, english: str, built: str, language: str, *, marked: bool = True) -> str:
    """The text for a line: approved wording if any, else the built-in text, spacing kept as built."""
    from .wording import line_id
    lid = line_id(key, english.strip())
    text = overrides().get((language, lid))
    if text is not None:
        core = built.strip()
        lead, trail = built[:len(built) - len(built.lstrip())], built[len(built.rstrip()):] if core else ""
        text = lead + text + trail
    else:
        text = built
    if marked and _marking(language):
        i = _index(lid)
        if i is not None:
            text = mark(i) + text
    return text


def fill(text: str, fallback: str, **values) -> str:
    """str.format, falling back to the built-in text if approved wording somehow can't be filled."""
    try:
        return text.format(**values)
    except (KeyError, IndexError, ValueError):
        return fallback.format(**values)


def lines_for(language: str) -> list[dict]:
    """Every server line in one language, for the reviewers' list."""
    live = overrides()
    out = []
    for i, ln in enumerate(catalog()):
        built = ln.built.get(language)
        if built is None:
            continue
        out.append({"i": i, "id": ln.id, "key": ln.key, "english": ln.english, "builtIn": built,
                    "now": live.get((language, ln.id), built), "group": ln.group, "hint": ln.hint()})
    return out
