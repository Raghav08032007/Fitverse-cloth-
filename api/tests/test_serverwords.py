"""Phase 19 · Server sentences reviewers can improve: messages, fit sentences, scan notes, emails."""

from __future__ import annotations

import itertools
import re

import pytest
from flask import g

from fitverse_api import i18n, serverwords as SW
from fitverse_api import wording as W
from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.fit import ZONE_LABEL
from fitverse_api.models import WordingLine
from test_wording import reviewer, staff

LANGS = i18n.LANGS
WRONG = "Email or password is incorrect."


def server_line(key: str, english: str) -> dict:
    return {"key": key, "english": english, "lineId": W.line_id(key, english)}


def approve_directly(app, lang: str, key: str, english: str, text: str) -> None:
    with app.app_context():
        SessionLocal.add(WordingLine(lang=lang, line_id=W.line_id(key, english), key=key, english=english,
                                     before="", text=text, approved_by="test", updated_at=utcnow()))
        SessionLocal.commit()
        SW.refresh()


def unmarked_index(text: str) -> list[int]:
    return [int(m.replace(SW.ZERO, "0").replace(SW.ONE, "1"), 2)
            for m in re.findall(f"{SW.START}([{SW.ZERO}{SW.ONE}]+){SW.END}", text)]


# ------------------------------------------------------------------ the catalog

def test_every_server_line_has_one_id_and_every_translation_keeps_the_blanks(app):
    with app.app_context():
        lines = SW.catalog()
        assert len(lines) > 130
        assert len({ln.id for ln in lines}) == len(lines)
        assert {ln.group for ln in lines} == set(SW.GROUPS)
        for ln in lines:
            assert ln.key.startswith("api.") and ln.english == ln.english.strip()
            for lang, built in ln.built.items():
                assert W.problems(ln.english, built) == [], (ln.key, ln.english, lang, built)
        # messages in every language; names only where there's a translation
        msgs = [ln for ln in lines if ln.group == "msg"]
        assert all(set(ln.built) == set(LANGS) for ln in msgs)
        assert all("en" not in ln.built for ln in lines if ln.group == "name")


def test_scan_note_english_is_read_from_the_patterns(app):
    for pattern, *_ in i18n.SCAN_NOTES:
        english = SW._english_scan(pattern)
        assert "\\" not in english and "(?P" not in english
        filled = english.format(list="chest, waist", n="162", m="4")
        assert re.fullmatch(pattern, filled), english


# ------------------------------------------------------------------ nothing changes until staff approve

def _old_summary(off, lang):
    if lang == "en":
        if not off:
            return "Comfortable everywhere."
        t = ", ".join(f"{st} at the {ZONE_LABEL[z]}" for z, st in off)
        return t[0].upper() + t[1:] + "."
    f, zs = i18n.FIT[lang], i18n.ZONES[lang]
    if not off:
        return f["all_good"]
    parts = []
    for z, st in off:
        if z in i18n.LENGTH_ZONES:
            key = "short" if st == "snug" else "long"
            tmpl = "{name} कम" if lang == "hi" and key == "short" and z == "inseam" else f[key]
            parts.append(tmpl.format(name=zs[z]["name"]))
        else:
            parts.append(f[st].format(at=zs[z]["at"]))
    return f["join"].join(parts) + f["end"]


def _old_alteration(steps, allowance, lang):
    if lang == "en":
        words = [f"{a.replace('_', ' ')} the {ZONE_LABEL[z]} by {n:g} cm" for a, z, n in steps]
        return "A tailor can " + " and ".join(words) + (" (if the seam allowance allows)" if allowance else "") + "."
    f, zs = i18n.FIT[lang], i18n.ZONES[lang]
    text = f["steps_join"].join(f[a].format(obj=zs[z]["obj"], n=f"{n:g}") for a, z, n in steps)
    return f["tailor"].format(steps=text, allowance=f["allowance"] if allowance else "")


def _old_note(r, ln, lang):
    if lang == "en":
        parts = []
        if r:
            parts.append(f"runs about {abs(r):g} cm {'small' if r < 0 else 'big'}")
        if ln:
            parts.append(f"comes up about {abs(ln):g} cm {'short' if ln < 0 else 'long'}")
        return ("Shoppers say this " + " and ".join(parts) + ", so we've allowed for it.") if parts else None
    f = i18n.FIT[lang]
    parts = []
    if r:
        parts.append(f["runs_small" if r < 0 else "runs_big"].format(n=f"{abs(r):g}"))
    if ln:
        parts.append(f["runs_short" if ln < 0 else "runs_long"].format(n=f"{abs(ln):g}"))
    if not parts:
        return None
    if len(parts) > 1 and lang in i18n.BOTH:
        parts = [i18n.BOTH[lang](p) for p in parts]
    return f["note"].format(parts=f["parts_join"].join(parts))


def test_every_fit_sentence_reads_exactly_as_before_in_every_language(app):
    zones = list(i18n.ZONES["en"])
    checked = 0
    with app.test_request_context():
        for lang in LANGS:
            for k in range(4):
                for combo in itertools.combinations(zones, k):
                    for statuses in itertools.product(("snug", "relaxed"), repeat=k):
                        off = list(zip(combo, statuses))
                        assert i18n.fit_summary(off, lang) == _old_summary(off, lang), (lang, off)
                        checked += 1
            for z1, z2 in itertools.combinations(zones, 2):
                for n in (1.0, 2.5):
                    a1 = ("shorten", "let_down") if z1 in i18n.LENGTH_ZONES else ("take_in", "let_out")
                    a2 = ("shorten", "let_down") if z2 in i18n.LENGTH_ZONES else ("take_in", "let_out")
                    for x, y in itertools.product(a1, a2):
                        for steps in ([(x, z1, n)], [(x, z1, n), (y, z2, n)]):
                            allow = any(a in ("let_out", "let_down") for a, _, _ in steps)
                            assert i18n.fit_alteration(steps, allow, lang) == _old_alteration(steps, allow, lang)
                            checked += 1
            for r, ln in itertools.product((-2, 0, 1.5), (-1, 0, 3)):
                assert i18n.fit_note(r, ln, lang) == _old_note(r, ln, lang)
                checked += 1
    assert checked == 2892                                                       # 233 summaries, 240 tailor fixes, 9 notes per language


def test_messages_and_scan_notes_read_as_before(app):
    with app.test_request_context():
        for en, (ta, hi) in i18n.MESSAGES.items():
            assert i18n.tr(en, "en") == en and i18n.tr(en, "ta") == ta and i18n.tr(en, "hi") == hi
            assert i18n.tr(en, "ml") == i18n.MORE["ml"].MESSAGES.get(en, en)
        assert i18n.tr("Some brand-only message.", "ta") == "Some brand-only message."
        assert i18n.tr("Side photo: Please stand upright, facing the camera.", "ta") == \
            "பக்கவாட்டுப் படம்: கேமராவைப் பார்த்து நேராக நில்லுங்கள்."
        note = "Your height was estimated as 162 cm (about ±4 cm). Every measurement scales with height, so type your real height for accurate sizes."
        assert i18n.scan_note(note, "en") == note
        assert i18n.scan_note("Your chest and hips changed between photos, so check them.", "ta") == \
            "படங்களுக்கு இடையில் உங்கள் மார்பு, ஹிப் மாறியது; அவற்றைச் சரிபாருங்கள்."
        assert i18n.reset_email("hi") == i18n.RESET_EMAIL["hi"]


# ------------------------------------------------------------------ approved wording replaces it

def test_an_approved_message_reaches_shoppers_in_that_language_only(app, client):
    rv, st = reviewer(app, "ta"), staff(app)
    r = rv.post("/api/v1/wording/suggestions", json={**server_line("api.msg", WRONG), "lang": "ta",
                "before": i18n.MESSAGES[WRONG][0], "text": "மின்னஞ்சலோ கடவுச்சொல்லோ சரியில்லை.", "page": "/signin"})
    assert r.status_code == 201, r.get_json()
    sid = r.get_json()["suggestion"]["id"]
    assert st.post(f"/api/v1/admin/wording/{sid}/approve", json={}).status_code == 200

    def login(lang):
        return client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": "Wrong2026"},
                           headers={"X-FitVerse-Lang": lang}).get_json()["error"]["message"]
    assert login("ta") == "மின்னஞ்சலோ கடவுச்சொல்லோ சரியில்லை."
    assert login("hi") == i18n.MESSAGES[WRONG][1] and login("en") == WRONG
    # the app's own word list never carries server lines
    assert client.get("/api/v1/wording/ta").get_json()["lines"] == {}
    # undo: back to the built-in message straight away
    wid = st.get("/api/v1/admin/wording/live").get_json()["lines"][0]["id"]
    assert st.delete(f"/api/v1/admin/wording/live/{wid}").status_code == 204
    assert login("ta") == i18n.MESSAGES[WRONG][0]


def test_approved_fit_parts_keep_their_spacing_and_fill_their_blanks(app):
    approve_directly(app, "ta", "api.fit.allowance", i18n.FIT["en"]["allowance"].strip(), "(தையலில் துணி மீதம் இருந்தால்)")
    approve_directly(app, "en", "api.fit.snug", "snug {at}", "a little tight {at}")
    approve_directly(app, "en", "api.zone.chest.at", "at the chest", "across the chest")
    with app.test_request_context():
        out = i18n.fit_alteration([("let_out", "waist", 2.0)], True, "ta")
        assert out.endswith(" (தையலில் துணி மீதம் இருந்தால்).")                 # the space before it is kept
        assert i18n.fit_summary([("chest", "snug")], "en") == "A little tight across the chest."
        assert i18n.fit_summary([("chest", "snug")], "hi") == _old_summary([("chest", "snug")], "hi")


def test_wording_that_cant_be_filled_falls_back_to_the_built_in_text(app):
    approve_directly(app, "ta", "api.fit.snug", "snug {at}", "{at} {oops")                # can't pass the checks; still safe
    with app.test_request_context():
        assert i18n.fit_summary([("waist", "snug")], "ta") == _old_summary([("waist", "snug")], "ta")


def test_an_approved_email_and_scan_note(app):
    approve_directly(app, "ta", "api.email.reset.subject", i18n.RESET_EMAIL["en"][0], "FitVerse கடவுச்சொல்லை மாற்ற")
    english = SW._english_scan(i18n.SCAN_NOTES[3][0])
    approve_directly(app, "ta", "api.scan", english, "{list} படங்களுக்கு இடையில் மாறியது; சரிபாருங்கள்.")
    with app.test_request_context():
        assert i18n.reset_email("ta")[0] == "FitVerse கடவுச்சொல்லை மாற்ற"
        assert i18n.scan_note("Your waist changed between photos, so check them.", "ta") == "இடுப்பு படங்களுக்கு இடையில் மாறியது; சரிபாருங்கள்."


# ------------------------------------------------------------------ review marks

def test_reviewers_get_marks_that_name_the_line(app, client):
    rv = reviewer(app, "ta")
    body = {"email": "nobody@example.com", "password": "Wrong2026"}
    marked = rv.post("/api/v1/auth/login", json=body, headers={"X-FitVerse-Lang": "ta", "X-FitVerse-Review": "1"}).get_json()
    msg = marked["error"]["message"]
    [i] = unmarked_index(msg)
    assert SW.catalog()[i].english == WRONG
    assert W.clean(msg) == i18n.MESSAGES[WRONG][0]                                       # marks are all that's added
    # not in review mode, not a reviewer, or not their language: plain text
    plain = [rv.post("/api/v1/auth/login", json=body, headers={"X-FitVerse-Lang": "ta"}),
             client.post("/api/v1/auth/login", json=body, headers={"X-FitVerse-Lang": "ta", "X-FitVerse-Review": "1"}),
             rv.post("/api/v1/auth/login", json=body, headers={"X-FitVerse-Lang": "hi", "X-FitVerse-Review": "1"})]
    assert all(SW.START not in p.get_json()["error"]["message"] for p in plain)


def test_words_in_blanks_and_emails_are_never_marked(app):
    with app.test_request_context(headers={"X-FitVerse-Review": "1"}):
        g._fv_review_langs = {"ta"}
        text = i18n.fit_summary([("chest", "snug"), ("sleeve", "relaxed")], "ta")
        idx = unmarked_index(text)
        assert [SW.catalog()[i].key for i in idx] == ["api.fit.snug", "api.fit.long"]      # the zone words aren't marked
        assert all(SW.START not in t for t in i18n.reset_email("ta"))


# ------------------------------------------------------------------ reviewers' list and suggestions

def test_reviewers_list_the_server_sentences_of_their_languages(app, client):
    rv = reviewer(app, "ta")
    r = rv.get("/api/v1/wording/server-lines/ta").get_json()
    assert set(r["groups"]) == set(SW.GROUPS)
    keys = {ln["key"] for ln in r["lines"]}
    assert {"api.msg", "api.fit.tailor", "api.zone.chest.at", "api.name.chest", "api.scan", "api.email.reset.body"} <= keys
    tailor = next(ln for ln in r["lines"] if ln["key"] == "api.fit.tailor")
    assert "{steps}" in tailor["hint"] and tailor["now"] == tailor["builtIn"] == i18n.FIT["ta"]["tailor"].strip()
    assert rv.get("/api/v1/wording/server-lines/hi").status_code == 403
    signup_client = app.test_client()
    from conftest import signup
    signup(signup_client, email="plain@example.com")
    assert signup_client.get("/api/v1/wording/server-lines/ta").status_code == 403


def test_server_suggestions_are_checked_against_the_servers_own_text(app):
    rv = reviewer(app, "ta")
    # not a server line
    r = rv.post("/api/v1/wording/suggestions", json={**server_line("api.msg", "Made up message."), "lang": "ta",
                "before": "x", "text": "y"})
    assert r.status_code == 422 and "lineId" in r.get_json()["error"]["fields"]
    # the client can't loosen the blank rule by sending its own "built-in" text
    tailor = i18n.FIT["en"]["tailor"]
    r = rv.post("/api/v1/wording/suggestions", json={**server_line("api.fit.tailor", tailor), "lang": "ta",
                "before": i18n.FIT["ta"]["tailor"], "builtIn": "தையல்காரர்: {steps}.", "text": "தையல்காரர் சரிசெய்வார்: {steps}."})
    assert r.status_code == 422 and r.get_json()["error"]["code"] == "invalid_wording"
    r = rv.post("/api/v1/wording/suggestions", json={**server_line("api.fit.tailor", tailor), "lang": "ta",
                "before": i18n.FIT["ta"]["tailor"], "text": "தையல்காரர் சரிசெய்வார்: {steps}{allowance}."})
    assert r.status_code == 201
    # a name line exists only where there is a translation
    r = rv.post("/api/v1/wording/suggestions", json={**server_line("api.name.chest", "chest"), "lang": "ta",
                "before": "மார்பு", "text": "நெஞ்சு"})
    assert r.status_code == 201


@pytest.mark.parametrize("lang", LANGS)
def test_the_list_covers_every_message_shoppers_can_meet(app, lang):
    with app.app_context():
        lines = SW.lines_for(lang)
        assert sum(1 for ln in lines if ln["key"] == "api.msg") == len(i18n.MESSAGES)
        assert all(ln["now"] == ln["builtIn"] for ln in lines)


def test_the_reset_email_uses_approved_wording_and_never_carries_marks(app):
    subject = i18n.RESET_EMAIL["en"][0]
    approve_directly(app, "ta", "api.email.reset.subject", subject, "FitVerse கடவுச்சொல்லை மாற்றுங்கள் (புதியது)")
    rv = reviewer(app, "ta", email="ravi@example.com", name="Ravi")
    assert rv.patch("/api/v1/me", json={"language": "ta"}).status_code == 200
    app.extensions["outbox"] = []
    r = rv.post("/api/v1/auth/forgot", json={"email": "ravi@example.com"}, headers={"X-FitVerse-Lang": "ta", "X-FitVerse-Review": "1"})
    assert r.status_code == 200
    assert SW.START in r.get_json()["message"]                                         # the on-screen answer is marked for the reviewer
    [msg] = app.extensions["outbox"]
    assert msg["Subject"] == "FitVerse கடவுச்சொல்லை மாற்றுங்கள் (புதியது)"
    body = msg.get_body(("plain",)).get_content()
    assert not re.search("[\u2061-\u2064]", body) and "{link}" not in body                    # never marked; blanks filled
