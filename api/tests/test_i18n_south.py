"""Phase 16 · Telugu, Kannada, Malayalam: the same shopper side as Phase 15's Tamil and Hindi, in three more
languages. Picking the language, messages, fit sentences, Body Scan notes, return reasons typed in each
language (and in English letters), the account's language and the reset email."""

import re

import pytest

from conftest import signup
from fitverse_api import fitlearn, i18n
from test_stores import add_product, brand_owner, shopper

SCRIPT = {"te": re.compile(r"[ఀ-౿]"), "kn": re.compile(r"[ಀ-೿]"), "ml": re.compile(r"[ഀ-ൿ]")}
NEW = ("te", "kn", "ml")


def H(lang):
    return {"X-FitVerse-Lang": lang}


# ------------------------------------------------------------------ picking the language

@pytest.mark.parametrize("headers,want", [
    ({"X-FitVerse-Lang": "te"}, "te"), ({"X-FitVerse-Lang": "kn"}, "kn"), ({"X-FitVerse-Lang": "ml"}, "ml"),
    ({"Accept-Language": "te-IN,te;q=0.9,en;q=0.8"}, "te"), ({"Accept-Language": "kn"}, "kn"),
    ({"Accept-Language": "ml-IN"}, "ml"), ({"Accept-Language": "bn-IN"}, "en"),
    ({"X-FitVerse-Lang": "ml", "Accept-Language": "te"}, "ml"),
])
def test_the_three_new_languages_are_picked_up(app, headers, want):
    with app.test_request_context(headers=headers):
        assert i18n.lang() == want


@pytest.mark.parametrize("lang,signed_out,wrong_login", [
    ("te", "కొనసాగడానికి సైన్ ఇన్ చేయండి.", "ఈమెయిల్ లేదా పాస్‌వర్డ్ తప్పు."),
    ("kn", "ಮುಂದುವರಿಯಲು ಸೈನ್ ಇನ್ ಮಾಡಿ.", "ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಾಗಿದೆ."),
    ("ml", "തുടരാൻ സൈൻ ഇൻ ചെയ്യുക.", "ഇമെയിൽ അല്ലെങ്കിൽ പാസ്‌വേഡ് തെറ്റാണ്."),
])
def test_errors_come_back_in_each_language(client, lang, signed_out, wrong_login):
    r = client.get("/api/v1/me", headers=H(lang))
    assert r.status_code == 401 and r.get_json()["error"]["message"] == signed_out
    r = client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": "Saree2026"}, headers=H(lang))
    assert r.get_json()["error"]["message"] == wrong_login and r.get_json()["error"]["code"] == "wrong_credentials"
    r = client.post("/api/v1/auth/signup", json={"name": "Ravi", "email": "bad", "password": "Saree2026", "acceptPrivacy": True},
                    headers=H(lang))
    err = r.get_json()["error"]
    assert r.status_code == 422 and err["code"] == "invalid_input" and SCRIPT[lang].search(err["fields"]["email"])


@pytest.mark.parametrize("lang", NEW)
def test_every_catalog_entry_is_there_with_the_same_numbers(lang):
    cat = i18n.MORE[lang].MESSAGES
    assert set(cat) == set(i18n.MESSAGES)                       # nothing missing, nothing stale
    for en, text in cat.items():
        assert SCRIPT[lang].search(text), en
        assert sorted(re.findall(r"\d+", text)) == sorted(re.findall(r"\d+", en)), en
        assert not re.search(r"Body Scan|Fit Check|Fit Verified|My Measurements", text), en


def test_telugu_and_kannada_letters_are_not_mixed_up():
    # The two scripts look alike; a Kannada letter in Telugu text (or the other way) would be a typo.
    for lang, other in (("te", "kn"), ("kn", "te"), ("ml", "ta")):
        bad = re.compile({"te": r"[ఀ-౿]", "kn": r"[ಀ-೿]", "ta": r"[஀-௿]"}[other])
        for en, text in i18n.MORE[lang].MESSAGES.items():
            assert not bad.search(text), (lang, en)


def test_side_photo_prefix_and_unknown_messages():
    assert i18n.tr("Side photo: This photo is empty.", "kn") == "ಪಕ್ಕದ ಫೋಟೋ: ಈ ಫೋಟೋ ಖಾಲಿಯಾಗಿದೆ."
    assert i18n.tr("Side photo: This photo is empty.", "ml") == "വശത്തുനിന്നുള്ള ഫോട്ടോ: ഈ ഫോട്ടോ ശൂന്യമാണ്."
    assert i18n.tr("A brand-new message.", "te") == "A brand-new message."
    assert i18n.tr(None, "ml") is None


# ------------------------------------------------------------------ fit sentences

@pytest.mark.parametrize("lang,good,two", [
    ("te", "అన్నిచోట్లా సౌకర్యంగా ఉంది.", "నడుము దగ్గర వదులు, చేతి పొడవు తక్కువ."),
    ("kn", "ಎಲ್ಲೆಡೆ ಆರಾಮವಾಗಿದೆ.", "ಸೊಂಟದಲ್ಲಿ ಸಡಿಲ, ತೋಳಿನ ಉದ್ದ ಕಡಿಮೆ."),
    ("ml", "എല്ലായിടത്തും സുഖകരം.", "അരക്കെട്ടിൽ അയവ്, കൈയുടെ നീളം കുറവ്."),
])
def test_fit_summaries_read_naturally(lang, good, two):
    assert i18n.fit_summary([], lang) == good
    assert i18n.fit_summary([("waist", "relaxed"), ("sleeve", "snug")], lang) == two


def test_tailor_advice_in_each_language():
    steps = [("take_in", "waist", 2.0), ("let_down", "inseam", 1.5)]
    assert i18n.fit_alteration(steps, False, "te") == "దర్జీ సరిచేయగలరు: నడుమును 2 సెం.మీ. తగ్గించవచ్చు, కాలి పొడవును 1.5 సెం.మీ. పెంచవచ్చు."
    assert i18n.fit_alteration(steps, False, "kn") == "ದರ್ಜಿ ಸರಿಪಡಿಸಬಹುದು: ಸೊಂಟವನ್ನು 2 ಸೆಂ.ಮೀ. ಕಡಿಮೆ ಮಾಡಬಹುದು, ಕಾಲಿನ ಉದ್ದವನ್ನು 1.5 ಸೆಂ.ಮೀ. ಹೆಚ್ಚಿಸಬಹುದು."
    ml = i18n.fit_alteration(steps, True, "ml")
    assert ml.startswith("തയ്യൽക്കാരന് ശരിയാക്കാം: അരക്കെട്ട് 2 സെ.മീ. കുറയ്ക്കാം") and "തുന്നലിൽ" in ml


def test_learned_notes_join_two_parts_the_way_each_language_does():
    # Kannada and Malayalam say "both A and B" with a suffix on each part; Telugu lists them.
    assert "ಚಿಕ್ಕದಾಗಿಯೂ" in i18n.fit_note(-2, 1.5, "kn") and "ಹೆಚ್ಚಾಗಿಯೂ" in i18n.fit_note(-2, 1.5, "kn")
    assert "ചെറുതായും" in i18n.fit_note(-2, 1.5, "ml") and "കൂടുതലായും" in i18n.fit_note(-2, 1.5, "ml")
    assert "ചെറുതായിഉം" not in i18n.fit_note(-2, 1.5, "ml")
    assert i18n.fit_note(-2, 0, "te") == "కొన్నవారి ప్రకారం ఇది సుమారు 2 సెం.మీ. చిన్నగా ఉంటుంది; దాన్ని లెక్కలోకి తీసుకున్నాము."
    assert i18n.fit_note(0, 0, "ml") is None


@pytest.mark.parametrize("lang,word", [("te", "బిగుతు"), ("kn", "ಬಿಗಿ"), ("ml", "ഇറുക്കം")])
def test_the_product_fit_check_answers_in_each_language(client, lang, word):
    brand_owner(client)
    add_product(client)
    shopper(client)
    body = client.post("/api/v1/p/trichy-threads/KUR-001/fit", json={}, headers=H(lang)).get_json()
    assert body["recommended"]["size"] == "M"
    small = next(s for s in body["sizes"] if s["size"] == "S")
    assert word in small["summary"] and not re.search(r"[A-Za-z]{3,}", small["summary"])


# ------------------------------------------------------------------ Body Scan notes

@pytest.mark.parametrize("lang,arms,changed", [
    ("te", "ఛాతీ, నడుము", "ఛాతీ, నడుము, హిప్ కొలతల్లో"),
    ("kn", "ಎದೆ, ಸೊಂಟ", "ಎದೆ, ಸೊಂಟ, ಹಿಪ್ ಅಳತೆಗಳಲ್ಲಿ"),
    ("ml", "നെഞ്ച്, അരക്കെട്ട്", "നെഞ്ച്, അരക്കെട്ട്, ഹിപ്പ്"),
])
def test_scan_notes_name_the_measurements(lang, arms, changed):
    a = i18n.scan_note("Your arms were close to your body, so chest and waist were measured between them. "
                       "Check these, or scan again with arms a little away.", lang)
    c = i18n.scan_note("Your chest, waist and hips changed between photos, so check them.", lang)
    h = i18n.scan_note("Your height was estimated as 171 cm (about ±5 cm). Every measurement scales with height, "
                       "so type your real height for accurate sizes.", lang)
    assert arms in a and changed in c and "171" in h and "±5" in h
    for t in (a, c, h):
        assert SCRIPT[lang].search(t) and not re.search(r"[A-Za-z]{3,}", t)


# ------------------------------------------------------------------ return reasons

@pytest.mark.parametrize("reason,expect", [
    ("చాలా బిగుతుగా ఉంది", "small"), ("వదులుగా ఉంది", "large"), ("పొడవు తక్కువగా ఉంది", "short"), ("చాలా పొడవుగా ఉంది", "long"),
    ("ತುಂಬಾ ಬಿಗಿಯಾಗಿದೆ", "small"), ("ದೊಡ್ಡದಾಗಿದೆ", "large"), ("ಉದ್ದ ಕಡಿಮೆ", "short"), ("ಉದ್ದ ಜಾಸ್ತಿ", "long"),
    ("ഇറുക്കമാണ്", "small"), ("ലൂസാണ്", "large"), ("നീളം കുറവാണ്", "short"), ("നീളം കൂടുതലാണ്", "long"),
    ("chala tight ga undi", "small"), ("udda kadime", "short"), ("valuthaanu", "large"),
])
def test_return_reasons_in_telugu_kannada_malayalam(reason, expect):
    assert fitlearn.fit_direction(reason, None) == expect


@pytest.mark.parametrize("reason", [
    "బిగుతుగా లేదు, రంగు పోయింది",          # Telugu: "not" as the next word
    "ಬಿಗಿಯಾಗಿಲ್ಲ, ಬಣ್ಣ ಹೋಗಿದೆ",            # Kannada: joined on
    "ಟೈಟ್ ಆಗಿಲ್ಲ, ಡಿಸೈನ್ ಬೇರೆ",            # Kannada: in the next word
    "വലുതല്ല, ഡിസൈൻ മാറിപ്പോയി",           # Malayalam: joined on
    "tight ga ledu, color poyindi",       # after a little "-ly" word
    "loose alla, design maari",
])
def test_not_after_the_word_means_it_was_not_a_fit_problem(reason):
    assert fitlearn.fit_direction(reason, None) == "other"


def test_tamil_is_still_not_read_as_malayalam():
    # "irukku" (Tamil "it is") must not look like Malayalam "iruki" (tight).
    assert fitlearn.fit_direction("loose-a irukku", None) == "large"
    assert fitlearn.fit_direction("perusa irukku", None) == "large"


# ------------------------------------------------------------------ the account's language

@pytest.mark.parametrize("lang", NEW)
def test_signup_and_settings_keep_the_new_languages(client, lang):
    r = client.post("/api/v1/auth/signup", json={"name": "Ravi", "email": f"r-{lang}@example.com", "password": "Saree2026",
                                                 "acceptPrivacy": True, "language": lang})
    assert r.status_code == 201 and r.get_json()["user"]["language"] == lang
    other = next(x for x in NEW if x != lang)
    assert client.patch("/api/v1/me", json={"language": other}).get_json()["user"]["language"] == other
    assert client.patch("/api/v1/me", json={"language": "bn"}).status_code == 422


@pytest.mark.parametrize("name", ["రవి కుమార్", "ಶ್ರೀನಿವಾಸ", "ശ്രീക്കുട്ടി", "ലക്ഷ്മി", "ಕೃಷ್ಣ"])
def test_names_in_the_new_scripts_are_accepted(client, name):
    r = signup(client, email="n@example.com", name=name)
    assert r.status_code == 201, r.get_json()
    assert r.get_json()["user"]["name"] == name


@pytest.mark.parametrize("lang,subject,hello", [
    ("te", "మీ FitVerse పాస్‌వర్డ్ మార్చండి", "నమస్కారం రవి"),
    ("kn", "ನಿಮ್ಮ FitVerse ಪಾಸ್‌ವರ್ಡ್ ಬದಲಿಸಿ", "ನಮಸ್ಕಾರ ರವಿ"),
    ("ml", "നിങ്ങളുടെ FitVerse പാസ്‌വേഡ് മാറ്റുക", "നമസ്കാരം രവി"),
])
def test_reset_email_in_the_accounts_language(client, app, lang, subject, hello):
    client.post("/api/v1/auth/signup", json={"name": "രവി" if lang == "ml" else ("ರವಿ" if lang == "kn" else "రవి"),
                                             "email": "ravi@example.com", "password": "Saree2026", "acceptPrivacy": True,
                                             "language": lang})
    client.post("/api/v1/auth/logout")
    outbox = app.extensions.setdefault("outbox", [])
    outbox.clear()
    client.post("/api/v1/auth/forgot", json={"email": "ravi@example.com"}, headers=H("en"))
    mail = outbox[-1]
    assert mail["subject"] == subject and hello in mail.get_content() and "/reset" in mail.get_content()
