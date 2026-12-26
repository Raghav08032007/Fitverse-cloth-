"""Phase 15 · Tamil and Hindi: the shopper side answers in the shopper's language. Messages, fit sentences,
Body Scan notes, return reasons typed in Tamil or Hindi, the account's language, and the reset email."""

import re

import pytest

from conftest import signup
from fitverse_api import fitlearn, i18n
from fitverse_api.fit import SizeFit, ZoneFit, alteration, summary
from test_stores import add_product, brand_owner, shopper

TA = {"X-FitVerse-Lang": "ta"}
HI = {"X-FitVerse-Lang": "hi"}
TAMIL = re.compile(r"[஀-௿]")
DEVANAGARI = re.compile(r"[ऀ-ॿ]")


# ------------------------------------------------------------------ picking the language

def test_header_then_browser_then_english(app):
    for headers, want in [({"X-FitVerse-Lang": "ta"}, "ta"), ({"X-FitVerse-Lang": "hi"}, "hi"),
                          ({"X-FitVerse-Lang": "fr"}, "en"), ({"Accept-Language": "hi-IN,hi;q=0.9,en;q=0.8"}, "hi"),
                          ({"Accept-Language": "ta"}, "ta"), ({"Accept-Language": "de-DE"}, "en"), ({}, "en"),
                          ({"X-FitVerse-Lang": "en", "Accept-Language": "ta"}, "en")]:
        with app.test_request_context(headers=headers):
            assert i18n.lang() == want, headers


def test_errors_come_back_in_the_shoppers_language(client):
    r = client.get("/api/v1/me", headers=TA)
    assert r.status_code == 401 and r.get_json()["error"]["message"] == "தொடர உள்நுழையவும்."
    r = client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": "Saree2026"}, headers=HI)
    assert r.get_json()["error"]["message"] == "ईमेल या पासवर्ड गलत है।"
    # field messages too, and the error code never changes
    r = client.post("/api/v1/auth/signup", json={"name": "Asha", "email": "bad", "password": "Saree2026", "acceptPrivacy": True}, headers=TA)
    err = r.get_json()["error"]
    assert r.status_code == 422 and err["code"] == "invalid_input" and TAMIL.search(err["fields"]["email"])
    en = client.post("/api/v1/auth/signup", json={"name": "Asha", "email": "bad", "password": "Saree2026", "acceptPrivacy": True})
    assert en.get_json()["error"]["code"] == err["code"] and not TAMIL.search(en.get_json()["error"]["fields"]["email"])


def test_responses_say_they_vary_by_language(client):
    vary = client.get("/api/v1/auth/session").headers.get("Vary", "")
    assert "X-FitVerse-Lang" in vary and "Accept-Language" in vary


def test_every_catalog_entry_has_both_languages_and_the_same_numbers():
    for en, (ta, hi) in i18n.MESSAGES.items():
        assert TAMIL.search(ta) and DEVANAGARI.search(hi), en
        nums = sorted(re.findall(r"\d+", en))
        assert sorted(re.findall(r"\d+", ta)) == nums and sorted(re.findall(r"\d+", hi)) == nums, en
        assert not re.search(r"\b(Body Scan|Fit Check|Fit Verified|My Measurements)\b", ta + hi), en


def test_unknown_messages_stay_english_rather_than_breaking():
    assert i18n.tr("A brand-new message.", "ta") == "A brand-new message."
    assert i18n.tr(None, "hi") is None
    assert i18n.tr("Side photo: That photo is empty.", "ta") == "பக்கவாட்டுப் படம்: அந்தப் படம் காலியாக உள்ளது."


# ------------------------------------------------------------------ fit sentences

def _fit(**zones):
    zs = [ZoneFit(zone=z, ease=0, status=s, off_by=0 if s == "ideal" else 1.5) for z, s in zones.items()]
    return SizeFit(label="M", zones=zs, misfit=0, score=70, verdict="amber")


@pytest.mark.parametrize("zones,ta,hi", [
    ({}, "எல்லா இடத்திலும் வசதியாக உள்ளது.", "हर जगह आरामदायक।"),
    ({"chest": "snug"}, "மார்பில் இறுக்கம்.", "छाती पर तंग।"),
    ({"waist": "relaxed", "sleeve": "snug"}, "இடுப்பில் தளர்வு, கை நீளம் குறைவு.", "कमर पर ढीला, आस्तीन छोटी।"),
])
def test_fit_summaries_read_naturally(zones, ta, hi):
    f = _fit(**{z: s for z, s in zones.items()}, **({} if zones else {"chest": "ideal"}))
    assert summary(f, "ta") == ta and summary(f, "hi") == hi
    assert not TAMIL.search(summary(f, "en"))


def test_english_sentences_are_unchanged():
    assert summary(_fit(chest="snug"), "en") == "Snug at the chest."
    assert alteration(_fit(waist="relaxed"), "en") == "A tailor can take in the waist by 1.5 cm."
    assert alteration(_fit(waist="relaxed"), "ta").startswith("தையல்காரர் சரிசெய்யலாம்: ")


def test_tailor_advice_in_each_language():
    steps = [("take_in", "waist", 2.0), ("shorten", "sleeve", 1.5)]
    ta, hi = i18n.fit_alteration(steps, True, "ta"), i18n.fit_alteration(steps, True, "hi")
    assert "2" in ta and "1.5" in ta and ta.startswith("தையல்காரர்") and "மடிப்பில்" in ta
    assert "2" in hi and "1.5" in hi and hi.startswith("दर्ज़ी") and " और " in hi and hi.endswith("।")


def test_learned_fit_notes_in_each_language():
    assert i18n.fit_note(-2, 0, "ta") == "வாங்கியவர்கள் சொல்வதன்படி இது சுமார் 2 செ.மீ. சிறியதாக உள்ளது; அதைக் கணக்கில் எடுத்துள்ளோம்."
    both = i18n.fit_note(-2, 1.5, "ta")
    assert "சிறியதாகவும்" in both and "அதிகமாகவும்" in both
    assert i18n.fit_note(2, 0, "hi").startswith("खरीदारों के अनुसार यह लगभग 2 सेमी बड़ा आता है")
    assert i18n.fit_note(0, 0, "hi") is None


def test_the_product_fit_check_answers_in_tamil(client):
    brand_owner(client)
    add_product(client)
    shopper(client)
    body = client.post("/api/v1/p/trichy-threads/KUR-001/fit", json={}, headers=TA).get_json()
    assert body["recommended"]["size"] == "M"                       # the advice itself doesn't change
    small = next(s for s in body["sizes"] if s["size"] == "S")
    assert TAMIL.search(small["summary"]) and "இறுக்கம்" in small["summary"]
    en = client.post("/api/v1/p/trichy-threads/KUR-001/fit", json={}).get_json()
    assert [s["verdict"] for s in en["sizes"]] == [s["verdict"] for s in body["sizes"]]
    r = client.post("/api/v1/p/trichy-threads/KUR-001/verify", json={"size": "S"}, headers=HI)
    assert r.status_code == 409 and r.get_json()["error"]["message"] == "फ़िट वेरिफ़ाइड के लिए उस साइज़ का हरा फ़िट चेक चाहिए।"


def test_fit_check_without_measurements_points_to_body_scan_in_hindi(client):
    brand_owner(client)
    add_product(client)
    r = client.post("/api/v1/p/trichy-threads/KUR-001/fit", json={}, headers=HI)
    assert r.get_json()["error"]["code"] == "no_measurements" and "बॉडी स्कैन" in r.get_json()["error"]["message"]


# ------------------------------------------------------------------ Body Scan notes

@pytest.mark.parametrize("note,ta_has,hi_has", [
    ("No side photo: depths were estimated, so circumferences are less certain.", "பக்கவாட்டுப் படம் இல்லை", "साइड फ़ोटो नहीं"),
    ("Your arms were close to your body, so chest and waist were measured between them. Check these, or scan again with arms a little away.",
     "மார்பு, இடுப்பு", "छाती, कमर"),
    ("We couldn't see the gap between your legs; inseam was skipped.", "உள் கால் நீளம்", "अंदरूनी लंबाई"),
    ("Your chest, waist and hips changed between photos, so check them.", "மார்பு, இடுப்பு, ஹிப்", "छाती, कमर, कूल्हे"),
    ("Your height was estimated from the photo as 168 cm (about ±4 cm). Type your real height for more accurate sizes.", "168", "168"),
    ("Your height was estimated as 171 cm (about ±5 cm). Every measurement scales with height, so type your real height for accurate sizes.", "±5", "±5"),
])
def test_scan_notes_are_translated_with_names_and_numbers(note, ta_has, hi_has):
    ta, hi = i18n.scan_note(note, "ta"), i18n.scan_note(note, "hi")
    assert ta_has in ta and TAMIL.search(ta) and not re.search(r"[A-Za-z]{3,}", ta)
    assert hi_has in hi and DEVANAGARI.search(hi) and not re.search(r"[A-Za-z]{3,}", hi)
    assert i18n.scan_note(note, "en") == note


def test_a_new_scan_note_passes_through_in_english():
    assert i18n.scan_note("Something new happened.", "ta") == "Something new happened."


# ------------------------------------------------------------------ return reasons typed in Tamil or Hindi

@pytest.mark.parametrize("reason,expect", [
    ("ரொம்ப இறுக்கமா இருக்கு", "small"), ("சின்னதா இருக்கு", "small"), ("தளர்வா இருக்கு", "large"),
    ("பெருசா இருக்கு", "large"), ("நீளம் குறைவு", "short"), ("ரொம்ப நீளமா இருக்கு", "long"),
    ("बहुत टाइट है", "small"), ("छोटा है", "small"), ("बहुत ढीला है", "large"), ("बड़ा है", "large"),
    ("लंबाई कम है", "short"), ("बहुत लंबा है", "long"), ("tight-a irukku", "small"), ("perusa irukku", "large"),
    ("टाइट नहीं है, रंग उतर गया", "other"), ("இறுக்கம் இல்லை, நிறம் போச்சு", "other"), ("रंग पसंद नहीं आया", "other"),
])
def test_return_reasons_in_tamil_hindi_and_tanglish(reason, expect):
    assert fitlearn.fit_direction(reason, None) == expect


# ------------------------------------------------------------------ the account's language

def test_signup_keeps_a_chosen_language_and_leaves_it_blank_otherwise(client):
    r = client.post("/api/v1/auth/signup", json={"name": "மீனா", "email": "meena@example.com", "password": "Saree2026",
                                                 "acceptPrivacy": True, "language": "ta"})
    assert r.status_code == 201 and r.get_json()["user"]["language"] == "ta"
    client.post("/api/v1/auth/logout")
    assert signup(client, email="asha@example.com").get_json()["user"]["language"] is None
    bad = client.post("/api/v1/auth/signup", json={"name": "X", "email": "x@example.com", "password": "Saree2026",
                                                   "acceptPrivacy": True, "language": "fr"})
    assert bad.status_code == 422


def test_changing_language_alone_keeps_the_name(client):
    signup(client)
    r = client.patch("/api/v1/me", json={"language": "hi"})
    assert r.status_code == 200 and r.get_json()["user"] == {**r.get_json()["user"], "language": "hi", "name": "Asha Raman"}
    r = client.patch("/api/v1/me", json={"name": "Asha R"})
    assert r.get_json()["user"]["language"] == "hi" and r.get_json()["user"]["name"] == "Asha R"
    assert client.patch("/api/v1/me", json={"language": "xx"}).status_code == 422
    assert client.get("/api/v1/me").get_json()["user"]["language"] == "hi"


@pytest.mark.parametrize("name", ["மீனா சுந்தரம்", "प्रिया शर्मा", "ஸ்ரீ", "क्षत्रिय", "श्‍रीया"])
def test_names_in_tamil_and_hindi_are_accepted(client, name):
    r = signup(client, email="n@example.com", name=name)
    assert r.status_code == 201, r.get_json()
    assert r.get_json()["user"]["name"] == name


@pytest.mark.parametrize("password,ok", [("சேலைபட்டு2026", True), ("साड़ी2026सूती", True), ("12345678", False), ("சேலைபட்டுசேலை", False)])
def test_passwords_may_use_tamil_or_hindi_letters(client, password, ok):
    r = signup(client, email="p@example.com", password=password)
    assert (r.status_code == 201) is ok, r.get_json()
    if ok:
        client.post("/api/v1/auth/logout")
        assert client.post("/api/v1/auth/login", json={"email": "p@example.com", "password": password}).status_code == 200


def test_reset_email_uses_the_accounts_language_not_the_browsers(client, app):
    client.post("/api/v1/auth/signup", json={"name": "மீனா", "email": "meena@example.com", "password": "Saree2026",
                                             "acceptPrivacy": True, "language": "ta"})
    client.post("/api/v1/auth/logout")
    outbox = app.extensions.setdefault("outbox", [])
    outbox.clear()
    r = client.post("/api/v1/auth/forgot", json={"email": "meena@example.com"}, headers=HI)
    assert DEVANAGARI.search(r.get_json()["message"])                 # the page's answer: the page's language
    mail = outbox[-1]
    assert mail["subject"] == "உங்கள் FitVerse கடவுச்சொல்லை மாற்றுங்கள்" and "வணக்கம் மீனா" in mail.get_content()
    signup(client, email="asha@example.com")
    client.post("/api/v1/auth/logout")
    client.post("/api/v1/auth/forgot", json={"email": "asha@example.com"}, headers=TA)
    assert outbox[-1]["subject"] == "Reset your FitVerse password"   # no language chosen: English
