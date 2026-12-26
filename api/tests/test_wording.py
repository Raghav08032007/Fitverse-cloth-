"""Phase 18 · Wording review: reviewers suggest wording, staff approve it, everyone sees it."""

from __future__ import annotations

import pytest

import manage
from conftest import signup
from fitverse_api import wording as W
from fitverse_api.db import SessionLocal
from fitverse_api.models import AdminAction, User, WordingSuggestion

STAFF = "wording.staff@example.com"
REVIEWER = "meena.reviewer@example.com"
H = {"X-FitVerse-Lang": "ta"}


def line(key: str, english: str) -> dict:
    return {"key": key, "english": english, "lineId": W.line_id(key, english)}


SAVE = line("save", "Save")
FITS = line("fitsYou", "Size {size} should fit you in the {name}.")
RICH = line("lead", "Do a <b>Body Scan</b> first, then pick {size}.")


def staff(app):
    c = app.test_client()
    signup(c, email=STAFF, name="Staff Person")
    assert manage.main(["admin", "grant", STAFF], app) == 0
    return c


def reviewer(app, langs="ta,hi", email=REVIEWER, name="Meena"):
    c = app.test_client()
    signup(c, email=email, name=name)
    assert manage.main(["reviewer", "grant", email, "--lang", langs], app) == 0
    return c


def suggest(c, ln=SAVE, lang="ta", before="சேமி", text="சேமிக்கவும்", **kw):
    return c.post("/api/v1/wording/suggestions", json={**ln, "lang": lang, "before": before, "text": text, **kw})


# ------------------------------------------------------------------ the line id and the checks

def test_line_ids_are_fnv1a_of_the_english_and_match_the_web_app():
    assert W.line_hash("") == "811c9dc5" and W.line_hash("a") == "e40c292c"         # published FNV-1a test values
    assert W.line_hash("சேமி") == W.line_hash("சேமி") and len(W.line_hash("சேமி")) == 8
    assert W.line_id("save", "Save") == "save~" + W.line_hash("Save")
    assert W.line_id("save", "Save") != W.line_id("save", "Save it")                # new English, new line


@pytest.mark.parametrize("english,text,ok", [
    ("Save", "சேமிக்கவும்", True),
    ("Size {size} should fit you.", "{size} சைஸ் உங்களுக்குப் பொருந்தும்.", True),
    ("Size {size} fits {name}.", "{name}-க்கு {size} பொருந்தும்.", True),                    # order may change
    ("Size {size} should fit you.", "சைஸ் உங்களுக்குப் பொருந்தும்.", False),                  # blank dropped
    ("Size {size} should fit you.", "{சைஸ்} பொருந்தும்.", False),                             # blank translated
    ("Size {size} should fit you.", "{size} {size} பொருந்தும்.", False),                       # blank twice
    ("Do a <b>Body Scan</b> first.", "முதலில் <b>பாடி ஸ்கேன்</b> செய்யுங்கள்.", True),
    ("Do a <b>Body Scan</b> first.", "முதலில் பாடி ஸ்கேன் செய்யுங்கள்.", False),               # mark dropped
    ("Do a <b>Body Scan</b> first.", "முதலில் <i>பாடி ஸ்கேன்</i>.", False),                    # different mark
    ("Do a <b>Body Scan</b> first.", "முதலில் </b>பாடி ஸ்கேன்<b>.", False),                    # marks turned round
    ("Add <b>{n}</b> to the <link>report</link>.", "<link>அறிக்கையில்</link> <b>{n}</b> சேர்க்கவும்.", True),     # phrases may swap
    ("Add <b>it</b> now.", "<b>இதை <b>இப்போது</b> சேர்.", False),                                             # a mark left open
    ("Save", "", False),
    ("Save", "x" * 1300, False),
])
def test_suggestions_must_keep_blanks_and_marks(english, text, ok):
    assert (W.problems(english, text) == []) is ok


def test_a_blank_the_built_in_translation_leaves_out_may_stay_out():
    english = "{name}'s studio"
    assert W.problems(english, "என் ஸ்டுடியோ") != []                                  # not as in the English…
    assert W.problems(english, "எனது ஸ்டுடியோ", built_in="என் ஸ்டுடியோ") == []         # …but as the app's own Tamil
    assert W.problems(english, "{nom} ஸ்டுடியோ", built_in="என் ஸ்டுடியோ") != []


def test_the_same_wording_is_not_a_suggestion():
    assert W.problems("Save", "சேமி", before="சேமி") == ["That's the same as the wording now."]


def test_review_marks_and_spaces_are_cleaned():
    assert W.clean("\u2063\u2061\u2062\u2064 சேமி \r\n") == "சேமி"
    assert W.clean("பாஸ்‌வர்ட்") == "பாஸ்‌வர்ட்"            # zero-width non-joiner is part of the word: kept


# ------------------------------------------------------------------ reviewers

def test_only_reviewers_can_suggest_and_only_in_their_languages(app, client):
    assert suggest(client).status_code == 401
    signup(client, email="shopper@example.com")
    r = suggest(client)
    assert r.status_code == 403 and r.get_json()["error"]["code"] == "not_a_reviewer"
    assert client.get("/api/v1/wording/review").status_code == 403
    rv = reviewer(app)
    assert rv.get("/api/v1/me").get_json()["user"]["reviewLanguages"] == ["ta", "hi"]
    r = suggest(rv, lang="ml", before="സേവ് ചെയ്യുക", text="സൂക്ഷിക്കുക")
    assert r.status_code == 403
    r = rv.post("/api/v1/wording/suggestions", json={**SAVE, "lang": "ml", "before": "x", "text": "y"}, headers=H)
    assert r.get_json()["error"]["message"] == "உங்கள் மதிப்பாய்வு மொழிகளில் மட்டுமே சொற்களைப் பரிந்துரைக்கலாம்."


def test_a_suggestion_is_saved_with_the_page_path_only(app):
    rv = reviewer(app)
    r = suggest(rv, note="More natural", page="/reset?token=SECRET#x")
    assert r.status_code == 201, r.get_json()
    s = r.get_json()["suggestion"]
    assert s["status"] == "pending" and s["text"] == "சேமிக்கவும்" and s["page"] == "/reset" and s["note"] == "More natural"
    mine = rv.get("/api/v1/wording/review").get_json()
    assert mine["languages"] == ["ta", "hi"] and [x["id"] for x in mine["suggestions"]] == [s["id"]]


def test_broken_suggestions_are_refused_in_the_reviewers_language(app):
    rv = reviewer(app)
    r = rv.post("/api/v1/wording/suggestions", json={**FITS, "lang": "ta", "before": "x", "text": "சைஸ் பொருந்தும்."}, headers=H)
    err = r.get_json()["error"]
    assert r.status_code == 422 and err["code"] == "invalid_wording"
    assert err["fields"]["text"].startswith("{size} போன்ற அடைப்புக்குறிக்குள்")
    r = suggest(rv, RICH, before="x", text="முதலில் பாடி ஸ்கேன் செய்யுங்கள், பிறகு {size}.")
    assert r.get_json()["error"]["fields"]["text"] == "Keep the marked words (<b>…</b>) as in the English text."
    assert suggest(rv, text="சேமி").get_json()["error"]["fields"]["text"] == "That's the same as the wording now."


def test_a_line_that_isnt_fitverses_is_refused(app):
    rv = reviewer(app)
    r = suggest(rv, {**SAVE, "english": "Save now"})                                # the id doesn't match the English
    assert r.status_code == 422 and "lineId" in r.get_json()["error"]["fields"]
    r = suggest(rv, {**SAVE, "lineId": "save~zzzzzzzz"})
    assert r.status_code == 422


def test_a_new_suggestion_for_the_same_line_replaces_your_pending_one(app):
    rv = reviewer(app)
    first = suggest(rv, text="சேமிக்கவும்").get_json()["suggestion"]
    second = suggest(rv, text="சேமித்திடு").get_json()["suggestion"]
    mine = {x["id"]: x["status"] for x in rv.get("/api/v1/wording/review").get_json()["suggestions"]}
    assert mine == {first["id"]: "withdrawn", second["id"]: "pending"}
    assert rv.delete(f"/api/v1/wording/suggestions/{second['id']}").status_code == 204
    assert rv.get("/api/v1/wording/review").get_json()["suggestions"][0]["status"] == "withdrawn"
    other = reviewer(app, email="ravi@example.com", name="Ravi")
    assert other.delete(f"/api/v1/wording/suggestions/{first['id']}").status_code == 404


# ------------------------------------------------------------------ staff and everyone

def test_approved_wording_goes_live_for_everyone_and_can_be_undone(app, client):
    rv = reviewer(app)
    sid = suggest(rv, note="Sounds like a button").get_json()["suggestion"]["id"]
    before = client.get("/api/v1/wording/ta").get_json()
    assert before["lines"] == {}
    st = staff(app)
    q = st.get("/api/v1/admin/wording").get_json()
    assert q["pending"] == {"ta": 1}
    item = q["suggestions"][0]
    assert item["reviewer"] == "Meena" and item["english"] == "Save" and item["before"] == "சேமி" and item["liveNow"] is None
    r = st.post(f"/api/v1/admin/wording/{sid}/approve", json={})
    assert r.status_code == 200 and r.get_json()["line"]["text"] == "சேமிக்கவும்"
    live = client.get("/api/v1/wording/ta")
    assert live.headers["Cache-Control"] == "private, max-age=60"
    assert live.get_json()["lines"] == {SAVE["lineId"]: "சேமிக்கவும்"} and live.get_json()["version"] != before["version"]
    assert client.get("/api/v1/wording/hi").get_json()["lines"] == {}                   # other languages untouched
    assert rv.get("/api/v1/wording/review").get_json()["suggestions"][0]["status"] == "approved"
    assert st.post(f"/api/v1/admin/wording/{sid}/approve", json={}).status_code == 409    # only once
    wid = st.get("/api/v1/admin/wording/live").get_json()["lines"][0]["id"]
    assert st.delete(f"/api/v1/admin/wording/live/{wid}").status_code == 204
    assert client.get("/api/v1/wording/ta").get_json()["lines"] == {}
    with app.app_context():
        actions = [a.action for a in SessionLocal.query(AdminAction).order_by(AdminAction.id)]
    assert actions[-2:] == ["approve_wording", "undo_wording"]


def test_staff_can_edit_before_approving_but_not_break_it(app):
    rv = reviewer(app)
    sid = rv.post("/api/v1/wording/suggestions", json={**FITS, "lang": "ta", "before": "{size} சைஸ் {name}-இல் பொருந்தும்.",
                                                        "text": "{name}-இல் {size} சைஸ் உங்களுக்குப் பொருந்தும்"}).get_json()["suggestion"]["id"]
    st = staff(app)
    r = st.post(f"/api/v1/admin/wording/{sid}/approve", json={"text": "{name}-இல் சைஸ் உங்களுக்குப் பொருந்தும்."})
    assert r.status_code == 422
    r = st.post(f"/api/v1/admin/wording/{sid}/approve", json={"text": "{name}-இல் {size} சைஸ் உங்களுக்குப் பொருந்தும்."})
    assert r.status_code == 200 and r.get_json()["line"]["text"].endswith("பொருந்தும்.")
    assert r.get_json()["suggestion"]["reason"].startswith("Approved with changes")


def test_rejecting_tells_the_reviewer_why(app):
    rv = reviewer(app)
    sid = suggest(rv).get_json()["suggestion"]["id"]
    st = staff(app)
    assert st.post(f"/api/v1/admin/wording/{sid}/reject", json={"reason": "Buttons use the short form"}).status_code == 200
    s = rv.get("/api/v1/wording/review").get_json()["suggestions"][0]
    assert s["status"] == "rejected" and s["reason"] == "Buttons use the short form"
    assert st.get("/api/v1/admin/wording").get_json()["suggestions"] == []
    assert st.get("/api/v1/admin/wording?status=rejected").get_json()["suggestions"][0]["id"] == sid


def test_staff_choose_reviewers_and_their_languages(app):
    st = staff(app)
    r = st.put("/api/v1/admin/reviewers", json={"email": "nobody@example.com", "languages": ["ta"]})
    assert r.status_code == 404 and r.get_json()["error"]["code"] == "no_account"
    signup(app.test_client(), email="lakshmi@example.com", name="Lakshmi")
    r = st.put("/api/v1/admin/reviewers", json={"email": "Lakshmi@Example.com", "languages": ["kn", "te", "xx"]})
    assert r.get_json()["reviewer"]["languages"] == ["te", "kn"]
    assert [x["email"] for x in st.get("/api/v1/admin/reviewers").get_json()["reviewers"]] == ["lakshmi@example.com"]
    st.put("/api/v1/admin/reviewers", json={"email": "lakshmi@example.com", "languages": []})
    assert st.get("/api/v1/admin/reviewers").get_json()["reviewers"] == []


def test_people_who_arent_staff_never_see_the_review_queue(app, client):
    rv = reviewer(app)
    for c in (client, rv):
        for method, url in (("get", "/api/v1/admin/wording"), ("post", "/api/v1/admin/wording/1/approve"),
                            ("get", "/api/v1/admin/reviewers"), ("put", "/api/v1/admin/reviewers")):
            assert getattr(c, method)(url, json={} if method != "get" else None).status_code == 404


def test_unknown_language_and_the_server_command(app, client, capsys):
    assert client.get("/api/v1/wording/xx").status_code == 404
    signup(client, email="anu@example.com", name="Anu")
    assert manage.main(["reviewer", "grant", "anu@example.com", "--lang", "ml"], app) == 0
    assert manage.main(["reviewer", "grant", "anu@example.com", "--lang", "en"], app) == 0
    assert manage.main(["reviewer", "list"], app) == 0
    assert "anu@example.com: en,ml" in capsys.readouterr().out
    assert manage.main(["reviewer", "revoke", "anu@example.com"], app) == 0
    with app.app_context():
        assert SessionLocal.query(User).filter_by(email="anu@example.com").one().review_langs is None
    with pytest.raises(SystemExit):
        manage.main(["reviewer", "grant", "anu@example.com", "--lang", "fr"], app)


def test_deleting_a_reviewers_account_keeps_the_wording_but_not_their_name(app):
    rv = reviewer(app)
    sid = suggest(rv).get_json()["suggestion"]["id"]
    assert rv.delete("/api/v1/me", json={"password": "Saree2026"}).status_code in (200, 204)
    with app.app_context():
        assert SessionLocal.get(WordingSuggestion, sid).user_id is None
    item = staff(app).get("/api/v1/admin/wording").get_json()["suggestions"][0]
    assert item["id"] == sid and item["reviewer"] is None
