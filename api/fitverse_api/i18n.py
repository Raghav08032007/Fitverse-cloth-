"""Shopper languages: English, Tamil, Hindi, Telugu, Kannada and Malayalam.

The web app says which language it is showing with the X-FitVerse-Lang header; other callers
fall back to Accept-Language, then English. Brand-facing text stays in English.

Two kinds of text are translated here:
  * sentences the fit engine builds (fit summary, tailor advice, the "runs small" note), built
    from parts per language, because word order differs (all five put the verb last);
  * fixed messages shoppers can see (errors, the forgot-password answer), looked up by their
    English text, so the code that raises them stays as it is. Anything not listed stays English.

Tamil and Hindi live in this file; Telugu, Kannada and Malayalam each have a file of their own
(lang_te.py, lang_kn.py, lang_ml.py) with the same parts, merged in at the bottom.
"""

from __future__ import annotations

from flask import has_request_context, request

LANGS = ("en", "ta", "hi", "te", "kn", "ml")


def lang() -> str:
    """The language of the current request."""
    if not has_request_context():
        return "en"
    asked = (request.headers.get("X-FitVerse-Lang") or "").strip().lower()[:2]
    if asked in LANGS:
        return asked
    return request.accept_languages.best_match(LANGS, default="en") or "en"


def clean(code: str | None) -> str:
    code = (code or "").strip().lower()[:2]
    return code if code in LANGS else "en"


def cm(n: float) -> str:
    return f"{n:g}"


# ------------------------------------------------------------------ fit sentences
# Per zone: how to name it in each grammatical slot the sentences need.
#   at:   "at the chest" (place)       obj:  the zone as the thing being altered
ZONES = {
    "ta": {
        "chest": {"at": "மார்பில்", "obj": "மார்பை"},
        "waist": {"at": "இடுப்பில்", "obj": "இடுப்பை"},
        "hip": {"at": "ஹிப்பில்", "obj": "ஹிப்பை"},
        "shoulder": {"at": "தோளில்", "obj": "தோளை"},
        "sleeve": {"name": "கை நீளம்", "obj": "கை நீளத்தை"},
        "inseam": {"name": "கால் நீளம்", "obj": "கால் நீளத்தை"},
    },
    "hi": {
        "chest": {"at": "छाती पर", "obj": "छाती"},
        "waist": {"at": "कमर पर", "obj": "कमर"},
        "hip": {"at": "कूल्हों पर", "obj": "कूल्हे"},
        "shoulder": {"at": "कंधों पर", "obj": "कंधे"},
        "sleeve": {"name": "आस्तीन", "obj": "आस्तीन"},
        "inseam": {"name": "पैरों की लंबाई", "obj": "लंबाई"},
    },
}
ZONES["en"] = {
    "chest": {"at": "at the chest", "obj": "the chest"},
    "waist": {"at": "at the waist", "obj": "the waist"},
    "hip": {"at": "at the hips", "obj": "the hips"},
    "shoulder": {"at": "at the shoulders", "obj": "the shoulders"},
    "sleeve": {"name": "sleeves", "obj": "the sleeves"},
    "inseam": {"name": "leg length", "obj": "the leg length"},
}
LENGTH_ZONES = ("sleeve", "inseam")

FIT = {
    "ta": {
        "all_good": "எல்லா இடத்திலும் வசதியாக உள்ளது.",
        "snug": "{at} இறுக்கம்", "relaxed": "{at} தளர்வு",
        "short": "{name} குறைவு", "long": "{name} அதிகம்",
        "join": ", ", "end": ".",
        "take_in": "{obj} {n} செ.மீ. குறைக்கலாம்", "let_out": "{obj} {n} செ.மீ. தளர்த்தலாம்",
        "shorten": "{obj} {n} செ.மீ. குறைக்கலாம்", "let_down": "{obj} {n} செ.மீ. நீட்டலாம்",
        "tailor": "தையல்காரர் சரிசெய்யலாம்: {steps}{allowance}.", "steps_join": ", ",
        "allowance": " (தையல் மடிப்பில் கூடுதல் துணி இருந்தால்)",
        "runs_small": "சுமார் {n} செ.மீ. சிறியதாக", "runs_big": "சுமார் {n} செ.மீ. பெரியதாக",
        "runs_short": "நீளத்தில் சுமார் {n} செ.மீ. குறைவாக", "runs_long": "நீளத்தில் சுமார் {n} செ.மீ. அதிகமாக",
        "note": "வாங்கியவர்கள் சொல்வதன்படி இது {parts} உள்ளது; அதைக் கணக்கில் எடுத்துள்ளோம்.", "parts_join": " ",
    },
    "hi": {
        "all_good": "हर जगह आरामदायक।",
        "snug": "{at} तंग", "relaxed": "{at} ढीला",
        "short": "{name} छोटी", "long": "{name} ज़्यादा",
        "join": ", ", "end": "।",
        "take_in": "{obj} {n} सेमी कम करवाएँ", "let_out": "{obj} {n} सेमी बढ़वाएँ",
        "shorten": "{obj} {n} सेमी कम करवाएँ", "let_down": "{obj} {n} सेमी बढ़वाएँ",
        "tailor": "दर्ज़ी ठीक कर सकता है: {steps}{allowance}।", "steps_join": " और ",
        "allowance": " (अगर सिलाई में अतिरिक्त कपड़ा हो)",
        "runs_small": "लगभग {n} सेमी छोटा आता है", "runs_big": "लगभग {n} सेमी बड़ा आता है",
        "runs_short": "लंबाई में लगभग {n} सेमी कम है", "runs_long": "लंबाई में लगभग {n} सेमी ज़्यादा है",
        "note": "खरीदारों के अनुसार यह {parts}, इसलिए हमने इसका ध्यान रखा है।", "parts_join": " और ",
    },
}
FIT["en"] = {
    "all_good": "Comfortable everywhere.",
    "snug": "snug {at}", "relaxed": "relaxed {at}",
    "short": "snug at the {name}", "long": "relaxed at the {name}",
    "join": ", ", "end": ".",
    "take_in": "take in {obj} by {n} cm", "let_out": "let out {obj} by {n} cm",
    "shorten": "shorten {obj} by {n} cm", "let_down": "let down {obj} by {n} cm",
    "tailor": "A tailor can {steps}{allowance}.", "steps_join": " and ",
    "allowance": " (if the seam allowance allows)",
    "runs_small": "runs about {n} cm small", "runs_big": "runs about {n} cm big",
    "runs_short": "comes up about {n} cm short", "runs_long": "comes up about {n} cm long",
    "note": "Shoppers say this {parts}, so we've allowed for it.", "parts_join": " and ",
}
# "Too short" for leg length has a line of its own: Hindi says "कम" there (feminine noun, but not "छोटी").
SHORT_INSEAM = {"hi": "{name} कम"}
# The parts reviewers can change; join and end marks stay as they are.
FIT_PARTS = ("all_good", "snug", "relaxed", "short", "short_inseam", "long", "take_in", "let_out", "shorten", "let_down",
             "tailor", "allowance", "runs_small", "runs_big", "runs_short", "runs_long", "note")


def _say(key: str, english: str, built: str, language: str, marked: bool = True) -> str:
    from .serverwords import say
    return say(key, english, built, language, marked=marked)


def _part(language: str, part: str, **values) -> str:
    """A fit-sentence part with its blanks filled; approved wording if there is any."""
    from .serverwords import fill
    built = FIT[language][part]
    return fill(_say(f"api.fit.{part}", FIT["en"][part], built, language), built, **values)


def _zone(language: str, zone: str, slot: str) -> str:
    """A zone word that fills a blank (never marked: a tap opens the sentence)."""
    return _say(f"api.zone.{zone}.{slot}", ZONES["en"][zone][slot], ZONES[language][zone][slot], language, marked=False)


def _cap(text: str) -> str:
    """Capital first letter (English), skipping review marks."""
    i = len(text) - len(text.lstrip("\u2061\u2062\u2063\u2064"))
    return text[:i] + text[i:i + 1].upper() + text[i + 1:]


def fit_summary(off: list[tuple[str, str]], language: str) -> str:
    """off: [(zone, status)] for zones that aren't ideal."""
    f = FIT[language]
    if not off:
        return _part(language, "all_good")
    parts = []
    for zone, status in off:
        if zone in LENGTH_ZONES:
            part = ("short_inseam" if zone == "inseam" else "short") if status == "snug" else "long"
            parts.append(_part(language, part, name=_zone(language, zone, "name")))
        else:
            parts.append(_part(language, status, at=_zone(language, zone, "at")))
    return _cap(f["join"].join(parts) + f["end"])


def fit_alteration(steps: list[tuple[str, str, float]], allowance: bool, language: str) -> str:
    """steps: [(action, zone, cm)] with action take_in | let_out | shorten | let_down."""
    f = FIT[language]
    text = f["steps_join"].join(_part(language, a, obj=_zone(language, zone, "obj"), n=cm(n)) for a, zone, n in steps)
    return _part(language, "tailor", steps=text, allowance=_part(language, "allowance") if allowance else "")


def fit_note(round_cm: float, length_cm: float, language: str) -> str | None:
    f = FIT[language]
    parts = []
    if round_cm:
        parts.append(_part(language, "runs_small" if round_cm < 0 else "runs_big", n=cm(abs(round_cm))))
    if length_cm:
        parts.append(_part(language, "runs_short" if length_cm < 0 else "runs_long", n=cm(abs(length_cm))))
    if not parts:
        return None
    if len(parts) > 1 and language in BOTH:
        parts = [BOTH[language](p) for p in parts]
    return _part(language, "note", parts=f["parts_join"].join(parts))


# "both A and B" by a suffix on each part, as Tamil (-உம்), Kannada (-ಊ) and Malayalam (-ഉം) do:
# "சிறியதாகவும் ... அதிகமாகவும்", "ಚಿಕ್ಕದಾಗಿಯೂ ... ಹೆಚ್ಚಾಗಿಯೂ", "ചെറുതായും ... കൂടുതലായും".
BOTH = {
    "ta": lambda p: p + "வும்",
    "kn": lambda p: p + "ಯೂ",
    "ml": lambda p: (p[:-1] if p.endswith("ി") else p) + "ും",       # -ആയി + ഉം = -ആയും
}


# ------------------------------------------------------------------ fixed messages
# English text -> (Tamil, Hindi). Only messages a shopper can meet.
MESSAGES: dict[str, tuple[str, str]] = {
    # general
    "Please check the highlighted fields.": ("குறிக்கப்பட்ட இடங்களைச் சரிபார்க்கவும்.", "चिह्नित जगहों को जाँच लें।"),
    "This field is required.": ("இது கட்டாயம்.", "यह ज़रूरी है।"),
    "This is too short.": ("இது மிகக் குறுகியது.", "यह बहुत छोटा है।"),
    "This is too long.": ("இது மிக நீளமானது.", "यह बहुत लंबा है।"),
    "Enter a valid email address.": ("சரியான மின்னஞ்சல் முகவரியை உள்ளிடவும்.", "सही ईमेल पता लिखें।"),
    "Too many attempts. Please wait a minute and try again.": (
        "பல முறை முயன்றுவிட்டீர்கள். ஒரு நிமிடம் கழித்து மீண்டும் முயலவும்.",
        "बहुत बार कोशिश हो गई। एक मिनट रुककर फिर कोशिश करें।"),
    "Something went wrong on our side. Please try again.": (
        "எங்கள் பக்கம் ஏதோ தவறு நடந்தது. மீண்டும் முயலவும்.",
        "हमारी तरफ़ कुछ गड़बड़ हुई। कृपया फिर कोशिश करें।"),
    "Please sign in to continue.": ("தொடர உள்நுழையவும்.", "आगे बढ़ने के लिए साइन इन करें।"),
    "Not found.": ("கிடைக்கவில்லை.", "नहीं मिला।"),
    # accounts
    "Email or password is incorrect.": ("மின்னஞ்சல் அல்லது கடவுச்சொல் தவறு.", "ईमेल या पासवर्ड गलत है।"),
    "An account with this email already exists.": (
        "இந்த மின்னஞ்சலில் ஏற்கெனவே கணக்கு உள்ளது.", "इस ईमेल से पहले से एक खाता है।"),
    "This email is already registered. Try signing in.": (
        "இந்த மின்னஞ்சல் ஏற்கெனவே பதிவு செய்யப்பட்டுள்ளது. உள்நுழைந்து பாருங்கள்.",
        "यह ईमेल पहले से रजिस्टर है। साइन इन करके देखें।"),
    "That password doesn't match.": ("அந்தக் கடவுச்சொல் பொருந்தவில்லை.", "यह पासवर्ड मेल नहीं खाता।"),
    "Wrong password.": ("தவறான கடவுச்சொல்.", "गलत पासवर्ड।"),
    "If that email has a FitVerse account, we've sent a link to reset the password.": (
        "அந்த மின்னஞ்சலுக்கு FitVerse கணக்கு இருந்தால், கடவுச்சொல்லை மாற்ற இணைப்பை அனுப்பியுள்ளோம்.",
        "अगर इस ईमेल से FitVerse खाता है, तो हमने पासवर्ड बदलने का लिंक भेज दिया है।"),
    "This link has expired. Ask for a new one.": (
        "இந்த இணைப்பின் காலம் முடிந்துவிட்டது. புதிய இணைப்பைக் கேளுங்கள்.",
        "इस लिंक की समय-सीमा खत्म हो गई। नया लिंक मँगवाएँ।"),
    "This link isn't valid. Ask for a new one.": (
        "இந்த இணைப்பு சரியானதல்ல. புதிய இணைப்பைக் கேளுங்கள்.", "यह लिंक सही नहीं है। नया लिंक मँगवाएँ।"),
    "This link has already been used. Ask for a new one.": (
        "இந்த இணைப்பு ஏற்கெனவே பயன்படுத்தப்பட்டது. புதிய இணைப்பைக் கேளுங்கள்.",
        "यह लिंक पहले ही इस्तेमाल हो चुका है। नया लिंक मँगवाएँ।"),
    "Use at least one letter and one number.": (
        "குறைந்தது ஓர் எழுத்தும் ஓர் எண்ணும் வேண்டும்.", "कम से कम एक अक्षर और एक अंक रखें।"),
    "Please accept the privacy promise to continue.": (
        "தொடர, தனியுரிமை உறுதிமொழியை ஏற்றுக்கொள்ளுங்கள்.", "आगे बढ़ने के लिए निजता का वादा स्वीकार करें।"),
    "Please tell us your name.": ("உங்கள் பெயரைச் சொல்லுங்கள்.", "कृपया अपना नाम बताएँ।"),
    "Name can't contain hidden or control characters.": (
        "பெயரில் மறைந்த அல்லது கட்டுப்பாட்டு எழுத்துகள் இருக்கக்கூடாது.", "नाम में छिपे या कंट्रोल अक्षर नहीं हो सकते।"),
    "The name needs 1 to 60 characters.": ("பெயர் 1 முதல் 60 எழுத்துகள் இருக்க வேண்டும்.", "नाम में 1 से 60 अक्षर होने चाहिए।"),
    # Body Scan and measurements
    "Please add both photos.": ("இரண்டு படங்களையும் சேர்க்கவும்.", "दोनों फ़ोटो जोड़ें।"),
    "That photo is empty.": ("அந்தப் படம் காலியாக உள்ளது.", "यह फ़ोटो खाली है।"),
    "Photos must be under 8 MB.": ("படங்கள் 8 MB-க்குக் குறைவாக இருக்க வேண்டும்.", "फ़ोटो 8 MB से छोटी होनी चाहिए।"),
    "Photos must be under 10 MB.": ("படங்கள் 10 MB-க்குக் குறைவாக இருக்க வேண்டும்.", "फ़ोटो 10 MB से छोटी होनी चाहिए।"),
    "Add a photo.": ("ஒரு படத்தைச் சேர்க்கவும்.", "एक फ़ोटो जोड़ें।"),
    "Add a photo of your face.": ("உங்கள் முகத்தின் படத்தைச் சேர்க்கவும்.", "अपने चेहरे की फ़ोटो जोड़ें।"),
    "We couldn't open that photo.": ("அந்தப் படத்தைத் திறக்க முடியவில்லை.", "हम यह फ़ोटो नहीं खोल पाए।"),
    "The photo isn't valid.": ("இந்தப் படம் சரியானதல்ல.", "यह फ़ोटो सही नहीं है।"),
    "That file isn't a photo we can read. Use a JPEG or PNG.": (
        "இந்தக் கோப்பை எங்களால் படிக்க முடியவில்லை. JPEG அல்லது PNG படத்தைப் பயன்படுத்தவும்.",
        "यह फ़ाइल हम पढ़ नहीं पाए। JPEG या PNG फ़ोटो इस्तेमाल करें।"),
    "Turn angles must be numbers.": ("சுழற்சிக் கோணங்கள் எண்களாக இருக்க வேண்டும்.", "घूमने के कोण संख्या में होने चाहिए।"),
    "Each frame needs its turn angle.": ("ஒவ்வொரு படத்துக்கும் சுழற்சிக் கோணம் தேவை.", "हर फ़्रेम का घूमने का कोण चाहिए।"),
    "Scan or type your measurements first.": (
        "முதலில் உங்கள் அளவுகளை ஸ்கேன் செய்யுங்கள் அல்லது தட்டச்சு செய்யுங்கள்.",
        "पहले अपने नाप स्कैन करें या लिखें।"),
    "Do a Body Scan first, so we know your measurements.": (
        "உங்கள் அளவுகளை அறிய முதலில் பாடி ஸ்கேன் செய்யுங்கள்.",
        "पहले बॉडी स्कैन करें, ताकि हमें आपके नाप पता हों।"),
    # fit check
    "Product not found.": ("பொருள் கிடைக்கவில்லை.", "प्रोडक्ट नहीं मिला।"),
    "We couldn't find that product.": ("அந்தப் பொருளைக் கண்டுபிடிக்க முடியவில்லை.", "हमें यह प्रोडक्ट नहीं मिला।"),
    "This product has no size chart yet.": ("இந்தப் பொருளுக்கு இன்னும் அளவு அட்டவணை இல்லை.", "इस प्रोडक्ट का अभी साइज़ चार्ट नहीं है।"),
    "That product has no size chart yet.": ("அந்தப் பொருளுக்கு இன்னும் அளவு அட்டவணை இல்லை.", "उस प्रोडक्ट का अभी साइज़ चार्ट नहीं है।"),
    "Your measurements and this size chart have nothing in common to compare.": (
        "உங்கள் அளவுகளையும் இந்த அளவு அட்டவணையையும் ஒப்பிட பொதுவான அளவு எதுவும் இல்லை.",
        "आपके नाप और इस साइज़ चार्ट में तुलना करने लायक कुछ भी एक जैसा नहीं है।"),
    "This shop's FitVerse account is paused.": (
        "இந்தக் கடையின் FitVerse கணக்கு நிறுத்தி வைக்கப்பட்டுள்ளது.", "इस दुकान का FitVerse खाता रोका गया है।"),
    "This tag isn't linked to a product any more.": (
        "இந்த அட்டை இப்போது எந்தப் பொருளுடனும் இணைக்கப்படவில்லை.", "यह टैग अब किसी प्रोडक्ट से जुड़ा नहीं है।"),
    "Choose one of this product's sizes.": ("இந்தப் பொருளின் அளவுகளில் ஒன்றைத் தேர்ந்தெடுக்கவும்.", "इस प्रोडक्ट का कोई एक साइज़ चुनें।"),
    "Fit Verified needs a green Fit Check for that size.": (
        "ஃபிட் வெரிஃபைடு பெற அந்த சைஸுக்குப் பச்சை ஃபிட் செக் தேவை.", "फ़िट वेरिफ़ाइड के लिए उस साइज़ का हरा फ़िट चेक चाहिए।"),
    "This size fits, but too close to its limits for us to guarantee it.": (
        "இந்த அளவு பொருந்துகிறது, ஆனால் உத்தரவாதம் தர முடியாத அளவுக்கு எல்லைக்கு மிக அருகில் உள்ளது.",
        "यह साइज़ फ़िट है, पर अपनी सीमा के इतना पास है कि हम गारंटी नहीं दे सकते।"),
    "Some of your measurements are marked 'check this'. Confirm them in My Measurements first.": (
        "உங்கள் சில அளவுகள் 'சரிபார்க்கவும்' எனக் குறிக்கப்பட்டுள்ளன. முதலில் என் அளவுகள் பகுதியில் உறுதிசெய்யுங்கள்.",
        "आपके कुछ नाप 'जाँच लें' के रूप में चिह्नित हैं। पहले मेरे नाप में उनकी पुष्टि करें।"),
    # Size Translator and My sizes
    "We don't know that brand's sizes.": ("அந்த பிராண்டின் அளவுகள் எங்களுக்குத் தெரியாது.", "हमें उस ब्रांड के साइज़ नहीं पता।"),
    "We don't know that size there. Pick one from the list.": (
        "அங்கே அந்த அளவு எங்களுக்குத் தெரியாது. பட்டியலிலிருந்து ஒன்றைத் தேர்ந்தெடுக்கவும்.",
        "वहाँ यह साइज़ हमें नहीं पता। सूची में से एक चुनें।"),
    "Say which product or category to size.": (
        "எந்தப் பொருளுக்கு அல்லது வகைக்கு அளவு வேண்டும் என்று சொல்லுங்கள்.",
        "बताएँ कि किस प्रोडक्ट या किस तरह के कपड़े का साइज़ चाहिए।"),
    "Those two kinds of garment have no measurements in common.": (
        "அந்த இரண்டு வகை ஆடைகளுக்கும் பொதுவான அளவு இல்லை.", "इन दो तरह के कपड़ों में कोई नाप एक जैसा नहीं है।"),
    "Pick a kind of garment from the list.": ("பட்டியலிலிருந்து ஓர் ஆடை வகையைத் தேர்ந்தெடுக்கவும்.", "सूची में से कपड़े का प्रकार चुनें।"),
    "Pick a standard size from the list.": ("பட்டியலிலிருந்து ஒரு நிலையான அளவைத் தேர்ந்தெடுக்கவும்.", "सूची में से एक स्टैंडर्ड साइज़ चुनें।"),
    "That's 50 sizes already. Remove one first.": (
        "ஏற்கெனவே 50 அளவுகள் உள்ளன. முதலில் ஒன்றை நீக்குங்கள்.", "पहले से 50 साइज़ हैं। पहले एक हटाएँ।"),
    # realistic try-on
    "Realistic try-on isn't running right now. Please try again later.": (
        "உண்மைத் தோற்ற முயற்சி இப்போது இயங்கவில்லை. பிறகு முயலவும்.",
        "असली जैसा ट्राई-ऑन अभी नहीं चल रहा। बाद में कोशिश करें।"),
    "Realistic try-on is still starting up. Try again in a minute.": (
        "உண்மைத் தோற்ற முயற்சி இன்னும் தொடங்கிக்கொண்டிருக்கிறது. ஒரு நிமிடம் கழித்து முயலவும்.",
        "असली जैसा ट्राई-ऑन अभी शुरू हो रहा है। एक मिनट बाद कोशिश करें।"),
    "Realistic try-on isn't available yet.": ("உண்மைத் தோற்ற முயற்சி இன்னும் கிடைக்கவில்லை.", "असली जैसा ट्राई-ऑन अभी उपलब्ध नहीं है।"),
    "We couldn't make a realistic picture from these photos.": (
        "இந்தப் படங்களிலிருந்து உண்மைத் தோற்றப் படத்தை உருவாக்க முடியவில்லை.",
        "इन फ़ोटो से असली जैसी तस्वीर नहीं बन पाई।"),
    "We couldn't start a realistic picture from these photos.": (
        "இந்தப் படங்களிலிருந்து உண்மைத் தோற்றப் படத்தைத் தொடங்க முடியவில்லை.",
        "इन फ़ोटो से असली जैसी तस्वीर शुरू नहीं हो पाई।"),
    "Realistic try-on isn't running right now.": (
        "உண்மைத் தோற்ற ட்ரை-ஆன் இப்போது இயங்கவில்லை.", "असली जैसा ट्राई-ऑन अभी नहीं चल रहा है।"),
    "No such try-on.": ("அப்படி ஒரு ட்ரை-ஆன் இல்லை.", "ऐसा कोई ट्राई-ऑन नहीं मिला।"),
    "This try-on has expired.": ("இந்த ட்ரை-ஆன் காலாவதியாகிவிட்டது.", "इस ट्राई-ऑन की समय-सीमा खत्म हो गई।"),
    "The 3D body isn't available yet.": ("3D உடல் இன்னும் தயாராகவில்லை.", "3D शरीर अभी उपलब्ध नहीं है।"),
    "Lots of people are trying things on right now. Try again in a few seconds.": (
        "இப்போது நிறைய பேர் ட்ரை செய்கிறார்கள். சில விநாடிகள் கழித்து மீண்டும் முயலுங்கள்.",
        "अभी बहुत लोग ट्राई कर रहे हैं। कुछ सेकंड बाद फिर कोशिश करें।"),
    # Fit ID (the shopper's side: consent and connected stores)
    "This Fit ID request isn't valid. Go back to the store and try again.": (
        "இந்த ஃபிட் ஐடி கோரிக்கை சரியானதல்ல. கடைக்குத் திரும்பிச் சென்று மீண்டும் முயலுங்கள்.",
        "यह फ़िट आईडी अनुरोध सही नहीं है। दुकान पर वापस जाकर फिर कोशिश करें।"),
    "That sign-in has expired. Go back to the store and try again.": (
        "அந்த உள்நுழைவின் காலம் முடிந்துவிட்டது. கடைக்குத் திரும்பிச் சென்று மீண்டும் முயலுங்கள்.",
        "उस साइन-इन की समय-सीमा खत्म हो गई। दुकान पर वापस जाकर फिर कोशिश करें।"),
    "That store isn't connected.": ("அந்தக் கடை இணைக்கப்படவில்லை.", "वह दुकान जुड़ी हुई नहीं है।"),
}


def tr(message: str | None, language: str | None = None) -> str | None:
    """A fixed shopper message in the request's language (English if it isn't listed)."""
    if not message:
        return message
    language = language or lang()
    if message.startswith(SIDE_PREFIX["en"]):          # "Side photo: <a scan message>"
        side = _say("api.side", SIDE_PREFIX["en"], SIDE_PREFIX[language], language)
        return side + (tr(message[len(SIDE_PREFIX["en"]):], language) or "")
    pair = MESSAGES.get(message)
    if pair is None:                                   # not a shopper message: as it is
        return message
    if language == "en":
        built = message
    elif language in MORE:
        built = MORE[language].MESSAGES.get(message, message)
    else:
        built = pair[LANGS.index(language) - 1]
    return _say("api.msg", message, built, language)


# ------------------------------------------------------------------ emails
RESET_EMAIL = {
    "en": ("Reset your FitVerse password",
           "Hi {first},\n\nSomeone (hopefully you) asked to reset your FitVerse password. "
           "Open this link within 30 minutes to choose a new one:\n\n{link}\n\n"
           "If it wasn't you, ignore this email: your password stays the same.\n\nFitVerse"),
    "ta": ("உங்கள் FitVerse கடவுச்சொல்லை மாற்றுங்கள்",
           "வணக்கம் {first},\n\nஉங்கள் FitVerse கடவுச்சொல்லை மாற்ற யாரோ (நீங்கள்தான் என நம்புகிறோம்) கேட்டுள்ளனர். "
           "புதிய கடவுச்சொல்லைத் தேர்ந்தெடுக்க 30 நிமிடங்களுக்குள் இந்த இணைப்பைத் திறக்கவும்:\n\n{link}\n\n"
           "இது நீங்கள் இல்லையென்றால், இந்த மின்னஞ்சலைப் புறக்கணியுங்கள்: உங்கள் கடவுச்சொல் மாறாது.\n\nFitVerse"),
    "hi": ("अपना FitVerse पासवर्ड बदलें",
           "नमस्ते {first},\n\nकिसी ने (उम्मीद है आपने) आपका FitVerse पासवर्ड बदलने को कहा है। "
           "नया पासवर्ड चुनने के लिए 30 मिनट के अंदर यह लिंक खोलें:\n\n{link}\n\n"
           "अगर यह आपने नहीं किया, तो इस ईमेल को अनदेखा करें: आपका पासवर्ड वही रहेगा।\n\nFitVerse"),
}


def reset_email(language: str) -> tuple[str, str]:
    """(subject, body) of the reset-password email; approved wording if any. Never marked."""
    language = clean(language)
    subject, body = RESET_EMAIL[language]
    return (_say("api.email.reset.subject", RESET_EMAIL["en"][0], subject, language, marked=False),
            _say("api.email.reset.body", RESET_EMAIL["en"][1], body, language, marked=False))


# ------------------------------------------------------------------ Body Scan errors and notes
MESSAGES.update({
    "That file isn't a photo we can read. Use a JPEG or PNG.": MESSAGES["That file isn't a photo we can read. Use a JPEG or PNG."],
    "We couldn't find a person in the photo. Stand in good light with your whole body in view.": (
        "படத்தில் ஒருவரையும் காண முடியவில்லை. நல்ல வெளிச்சத்தில், முழு உடலும் தெரியும்படி நில்லுங்கள்.",
        "फ़ोटो में कोई व्यक्ति नहीं दिखा। अच्छी रोशनी में, पूरा शरीर दिखे ऐसे खड़े हों।"),
    "We couldn't find a person in the photo.": ("படத்தில் ஒருவரையும் காண முடியவில்லை.", "फ़ोटो में कोई व्यक्ति नहीं दिखा।"),
    "We couldn't see your feet. Step back so your whole body, head to feet, is in the photo.": (
        "உங்கள் பாதங்கள் தெரியவில்லை. தலை முதல் பாதம் வரை முழு உடலும் படத்தில் வரும்படி பின்னால் செல்லுங்கள்.",
        "आपके पैर नहीं दिखे। पीछे हटें ताकि सिर से पैर तक पूरा शरीर फ़ोटो में आए।"),
    "The top of your head is cut off. Step back or tilt the phone down a little.": (
        "உங்கள் தலையின் மேல் பகுதி வெட்டப்பட்டுள்ளது. பின்னால் செல்லுங்கள் அல்லது போனைச் சற்றுக் கீழே சாயுங்கள்.",
        "आपके सिर का ऊपरी हिस्सा कट गया है। पीछे हटें या फ़ोन थोड़ा नीचे झुकाएँ।"),
    "Your feet are cut off. Step back or tilt the phone up a little.": (
        "உங்கள் பாதங்கள் வெட்டப்பட்டுள்ளன. பின்னால் செல்லுங்கள் அல்லது போனைச் சற்று மேலே சாயுங்கள்.",
        "आपके पैर कट गए हैं। पीछे हटें या फ़ोन थोड़ा ऊपर झुकाएँ।"),
    "We couldn't see your shoulders and hips clearly. Stand facing the camera in fitted clothes.": (
        "உங்கள் தோள்களும் ஹிப்பும் தெளிவாகத் தெரியவில்லை. உடலோடு ஒட்டிய ஆடையில் கேமராவைப் பார்த்து நில்லுங்கள்.",
        "आपके कंधे और कूल्हे साफ़ नहीं दिखे। फ़िट कपड़ों में कैमरे की ओर मुँह करके खड़े हों।"),
    "Please stand upright, facing the camera.": ("கேமராவைப் பார்த்து நேராக நில்லுங்கள்.", "कैमरे की ओर मुँह करके सीधे खड़े हों।"),
    "Keep your arms slightly away from your body so we can see your waist and hips.": (
        "இடுப்பும் ஹிப்பும் தெரிய, கைகளை உடலிலிருந்து சற்று விலக்கி வையுங்கள்.",
        "हाथों को शरीर से थोड़ा दूर रखें ताकि आपकी कमर और कूल्हे दिखें।"),
    "The second photo should be from the side. Turn 90° and try again.": (
        "இரண்டாவது படம் பக்கவாட்டில் இருக்க வேண்டும். 90° திரும்பி மீண்டும் முயலுங்கள்.",
        "दूसरी फ़ोटो साइड से होनी चाहिए। 90° घूमकर फिर कोशिश करें।"),
    "We couldn't see your face to estimate your height. Please type your height.": (
        "உயரத்தைக் கணிக்க உங்கள் முகம் தெரியவில்லை. உங்கள் உயரத்தைத் தட்டச்சு செய்யுங்கள்.",
        "लंबाई का अंदाज़ा लगाने के लिए आपका चेहरा नहीं दिखा। अपनी लंबाई लिखें।"),
    "We couldn't see your eyes clearly enough to estimate your height. Please type your height.": (
        "உயரத்தைக் கணிக்கும் அளவுக்கு உங்கள் கண்கள் தெளிவாகத் தெரியவில்லை. உங்கள் உயரத்தைத் தட்டச்சு செய்யுங்கள்.",
        "लंबाई का अंदाज़ा लगाने लायक आपकी आँखें साफ़ नहीं दिखीं। अपनी लंबाई लिखें।"),
    "You're too far away for us to estimate your height from the photo. Please type your height.": (
        "படத்திலிருந்து உயரத்தைக் கணிக்க முடியாத அளவுக்குத் தொலைவில் இருக்கிறீர்கள். உங்கள் உயரத்தைத் தட்டச்சு செய்யுங்கள்.",
        "आप इतनी दूर हैं कि फ़ोटो से लंबाई का अंदाज़ा नहीं लग सकता। अपनी लंबाई लिखें।"),
    "We couldn't estimate a believable height from this photo. Please type your height.": (
        "இந்தப் படத்திலிருந்து நம்பத்தகுந்த உயரத்தைக் கணிக்க முடியவில்லை. உங்கள் உயரத்தைத் தட்டச்சு செய்யுங்கள்.",
        "इस फ़ोटो से सही लगने वाली लंबाई का अंदाज़ा नहीं लग पाया। अपनी लंबाई लिखें।"),
    "We didn't get enough clear views of you turning. Stand back so your whole body is in view, and turn slowly all the way round.": (
        "நீங்கள் சுழலும்போது போதுமான தெளிவான காட்சிகள் கிடைக்கவில்லை. முழு உடலும் தெரியும்படி பின்னால் நின்று, மெதுவாக முழுவதும் சுழலுங்கள்.",
        "घूमते समय आपके साफ़ दृश्य काफ़ी नहीं मिले। पीछे हटें ताकि पूरा शरीर दिखे, और धीरे-धीरे पूरा घूमें।"),
    "Part of the turn was missed. Turn slowly, a full circle, and keep your arms out.": (
        "சுழற்சியின் ஒரு பகுதி தவறிவிட்டது. கைகளை விரித்தபடி மெதுவாக முழு வட்டம் சுழலுங்கள்.",
        "घूमने का कुछ हिस्सा छूट गया। हाथ फैलाकर धीरे-धीरे पूरा चक्कर लगाएँ।"),
    "We couldn't measure your body from the turn. Keep your arms out to the sides, at shoulder height, and turn slowly.": (
        "சுழற்சியிலிருந்து உங்கள் உடலை அளக்க முடியவில்லை. கைகளைத் தோள் உயரத்தில் பக்கவாட்டில் விரித்து, மெதுவாகச் சுழலுங்கள்.",
        "घूमने से आपका शरीर नापा नहीं जा सका। हाथ कंधे की ऊँचाई पर बगल में फैलाएँ और धीरे-धीरे घूमें।"),
    "This photo is missing.": ("இந்தப் படம் இல்லை.", "यह फ़ोटो नहीं है।"),
    "This photo is too large.": ("இந்தப் படம் மிகப் பெரியது.", "यह फ़ोटो बहुत बड़ी है।"),
    "This photo is empty.": ("இந்தப் படம் காலியாக உள்ளது.", "यह फ़ोटो खाली है।"),
    "Please check the highlighted measurements.": ("குறிக்கப்பட்ட அளவுகளைச் சரிபார்க்கவும்.", "चिह्नित नापों को जाँच लें।"),
})
SIDE_PREFIX = {"en": "Side photo: ", "ta": "பக்கவாட்டுப் படம்: ", "hi": "साइड फ़ोटो: "}

# Measurement names inside scan notes (they arrive as English words in a list)
NOTE_NAMES = {
    "ta": {"chest": "மார்பு", "waist": "இடுப்பு", "hip": "ஹிப்", "hips": "ஹிப்", "neck": "கழுத்து", "thigh": "தொடை", "shoulder": "தோள்",
           "sleeve": "கை நீளம்", "torso": "உடல் நீளம்", "inseam": "உள் கால் நீளம்", "outseam": "வெளிக் கால் நீளம்", "height": "உயரம்"},
    "hi": {"chest": "छाती", "waist": "कमर", "hip": "कूल्हे", "hips": "कूल्हे", "neck": "गर्दन", "thigh": "जाँघ", "shoulder": "कंधे",
           "sleeve": "आस्तीन", "torso": "धड़", "inseam": "अंदरूनी लंबाई", "outseam": "बाहरी लंबाई", "height": "कद"},
}
SCAN_NOTES = [
    (r"No side photo: depths were estimated, so circumferences are less certain\.",
     "பக்கவாட்டுப் படம் இல்லை: ஆழம் கணிக்கப்பட்டது, அதனால் சுற்றளவுகள் குறைவான உறுதியுடன் உள்ளன.",
     "साइड फ़ोटो नहीं: गहराई का अंदाज़ा लगाया गया, इसलिए घेरे के नाप कम पक्के हैं।"),
    (r"Your arms were close to your body, so (?P<list>.+) were measured between them\. Check these, or scan again with arms a little away\.",
     "உங்கள் கைகள் உடலுக்கு நெருக்கமாக இருந்ததால், {list} கைகளுக்கு இடையில் அளக்கப்பட்டது. இவற்றைச் சரிபாருங்கள், அல்லது கைகளைச் சற்று விலக்கி மீண்டும் ஸ்கேன் செய்யுங்கள்.",
     "आपके हाथ शरीर के पास थे, इसलिए ये नाप हाथों के बीच से लिए गए: {list}। इन्हें जाँच लें, या हाथ थोड़ा दूर रखकर फिर स्कैन करें।"),
    (r"We couldn't see the gap between your legs; inseam was skipped\.",
     "உங்கள் கால்களுக்கு இடையிலான இடைவெளி தெரியவில்லை; உள் கால் நீளம் விடப்பட்டது.",
     "आपके पैरों के बीच की जगह नहीं दिखी; अंदरूनी लंबाई छोड़ दी गई।"),
    (r"Your (?P<list>.+) changed between photos, so check them\.",
     "படங்களுக்கு இடையில் உங்கள் {list} மாறியது; அவற்றைச் சரிபாருங்கள்.",
     "फ़ोटो के बीच इन नापों में फ़र्क आया: {list}। इन्हें जाँच लें।"),
    (r"Your height was estimated from the photo as (?P<n>\d+) cm \(about ±(?P<m>\d+) cm\)\. Type your real height for more accurate sizes\.",
     "படத்திலிருந்து உங்கள் உயரம் {n} செ.மீ. என்று கணிக்கப்பட்டது (சுமார் ±{m} செ.மீ.). இன்னும் துல்லியமான சைஸுக்கு உங்கள் உண்மையான உயரத்தைத் தட்டச்சு செய்யுங்கள்.",
     "फ़ोटो से आपकी लंबाई {n} सेमी आँकी गई (लगभग ±{m} सेमी)। ज़्यादा सटीक साइज़ के लिए अपनी असली लंबाई लिखें।"),
    (r"Your height was estimated as (?P<n>\d+) cm \(about ±(?P<m>\d+) cm\)\. Every measurement scales with height, so type your real height for accurate sizes\.",
     "உங்கள் உயரம் {n} செ.மீ. என்று கணிக்கப்பட்டது (சுமார் ±{m} செ.மீ.). ஒவ்வோர் அளவும் உயரத்தைப் பொறுத்தது, அதனால் சரியான சைஸுக்கு உங்கள் உண்மையான உயரத்தைத் தட்டச்சு செய்யுங்கள்.",
     "आपकी लंबाई {n} सेमी आँकी गई (लगभग ±{m} सेमी)। हर नाप लंबाई के हिसाब से बदलता है, इसलिए सही साइज़ के लिए अपनी असली लंबाई लिखें।"),
]


def _names(text: str, language: str) -> str:
    import re
    parts = [p for p in re.split(r",\s*|\s+and\s+", text) if p]
    words = [_say(f"api.name.{p.strip()}", p.strip(), NOTE_NAMES[language][p.strip()], language, marked=False)
             if p.strip() in NOTE_NAMES[language] else p.strip() for p in parts]
    return ", ".join(words)


def scan_note(note: str, language: str | None = None) -> str:
    """A note shown after a Body Scan, in the request's language."""
    import re
    from .serverwords import _english_scan, fill
    language = language or lang()
    for n, (pattern, ta, hi) in enumerate(SCAN_NOTES):
        m = re.fullmatch(pattern, note)
        if m:
            english = _english_scan(pattern)
            if language == "en":
                built, vals = english, m.groupdict()
            else:
                built = MORE[language].SCAN_NOTES[n] if language in MORE else (ta, hi)[LANGS.index(language) - 1]
                vals = {k: (_names(v, language) if k == "list" else v) for k, v in m.groupdict().items()}
            return fill(_say("api.scan", english, built, language), built, **vals)
    return note


# ------------------------------------------------------------------ Telugu, Kannada, Malayalam
from . import lang_kn, lang_ml, lang_te  # noqa: E402  (they need nothing from here)


# ------------------------------------------------------------------ wording review (Phase 18)
MESSAGES.update({
    'Keep every blank in curly brackets, such as {size}, exactly as in the English text.': ('{size} போன்ற அடைப்புக்குறிக்குள் உள்ள ஒவ்வொரு இடத்தையும் ஆங்கிலத்தில் உள்ளபடியே வைத்திருங்கள்.', '{size} जैसी कोष्ठक वाली हर खाली जगह को अंग्रेज़ी की तरह ही रखें।'),
    'Keep the marked words (<b>…</b>) as in the English text.': ('குறிக்கப்பட்ட சொற்களை (<b>…</b>) ஆங்கிலத்தில் உள்ளபடியே வைத்திருங்கள்.', 'चिह्नित शब्दों (<b>…</b>) को अंग्रेज़ी की तरह ही रखें।'),
    "That's the same as the wording now.": ('இது இப்போதுள்ள சொற்களைப் போலவே உள்ளது.', 'यह अभी के शब्दों जैसा ही है।'),
    'You can suggest wording only for your review languages.': ('உங்கள் மதிப்பாய்வு மொழிகளில் மட்டுமே சொற்களைப் பரிந்துரைக்கலாம்.', 'आप सिर्फ़ अपनी समीक्षा वाली भाषाओं में शब्द सुझा सकते हैं।'),
    "This line isn't one of FitVerse's.": ('இந்த வரி FitVerse-இல் உள்ளதல்ல.', 'यह पंक्ति FitVerse की नहीं है।'),
})

MORE = {"te": lang_te, "kn": lang_kn, "ml": lang_ml}
for _code, _m in MORE.items():
    ZONES[_code] = _m.ZONES
    FIT[_code] = _m.FIT
    NOTE_NAMES[_code] = _m.NOTE_NAMES
    RESET_EMAIL[_code] = _m.RESET_EMAIL
    SIDE_PREFIX[_code] = _m.SIDE_PREFIX
for _code in LANGS:
    FIT[_code]["short_inseam"] = SHORT_INSEAM.get(_code, FIT[_code]["short"])
