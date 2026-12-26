"""Kannada shopper text. Merged into i18n.py; same keys and slots as the Tamil and Hindi text there."""

ZONES = {
    "chest": {"at": "ಎದೆಯಲ್ಲಿ", "obj": "ಎದೆಯನ್ನು"},
    "waist": {"at": "ಸೊಂಟದಲ್ಲಿ", "obj": "ಸೊಂಟವನ್ನು"},
    "hip": {"at": "ಹಿಪ್‌ನಲ್ಲಿ", "obj": "ಹಿಪ್ ಅನ್ನು"},
    "shoulder": {"at": "ಭುಜದಲ್ಲಿ", "obj": "ಭುಜವನ್ನು"},
    "sleeve": {"name": "ತೋಳಿನ ಉದ್ದ", "obj": "ತೋಳಿನ ಉದ್ದವನ್ನು"},
    "inseam": {"name": "ಕಾಲಿನ ಉದ್ದ", "obj": "ಕಾಲಿನ ಉದ್ದವನ್ನು"},
}

FIT = {
    "all_good": "ಎಲ್ಲೆಡೆ ಆರಾಮವಾಗಿದೆ.",
    "snug": "{at} ಬಿಗಿ", "relaxed": "{at} ಸಡಿಲ",
    "short": "{name} ಕಡಿಮೆ", "long": "{name} ಹೆಚ್ಚು",
    "join": ", ", "end": ".",
    "take_in": "{obj} {n} ಸೆಂ.ಮೀ. ಕಡಿಮೆ ಮಾಡಬಹುದು", "let_out": "{obj} {n} ಸೆಂ.ಮೀ. ಸಡಿಲಿಸಬಹುದು",
    "shorten": "{obj} {n} ಸೆಂ.ಮೀ. ಕಡಿಮೆ ಮಾಡಬಹುದು", "let_down": "{obj} {n} ಸೆಂ.ಮೀ. ಹೆಚ್ಚಿಸಬಹುದು",
    "tailor": "ದರ್ಜಿ ಸರಿಪಡಿಸಬಹುದು: {steps}{allowance}.", "steps_join": ", ",
    "allowance": " (ಹೊಲಿಗೆಯಲ್ಲಿ ಹೆಚ್ಚುವರಿ ಬಟ್ಟೆ ಇದ್ದರೆ)",
    "runs_small": "ಸುಮಾರು {n} ಸೆಂ.ಮೀ. ಚಿಕ್ಕದಾಗಿ", "runs_big": "ಸುಮಾರು {n} ಸೆಂ.ಮೀ. ದೊಡ್ಡದಾಗಿ",
    "runs_short": "ಉದ್ದದಲ್ಲಿ ಸುಮಾರು {n} ಸೆಂ.ಮೀ. ಕಡಿಮೆಯಾಗಿ", "runs_long": "ಉದ್ದದಲ್ಲಿ ಸುಮಾರು {n} ಸೆಂ.ಮೀ. ಹೆಚ್ಚಾಗಿ",
    "note": "ಖರೀದಿಸಿದವರ ಪ್ರಕಾರ ಇದು {parts} ಇದೆ; ಅದನ್ನು ಲೆಕ್ಕಕ್ಕೆ ತೆಗೆದುಕೊಂಡಿದ್ದೇವೆ.", "parts_join": " ",
}

SIDE_PREFIX = "ಪಕ್ಕದ ಫೋಟೋ: "

NOTE_NAMES = {"chest": "ಎದೆ", "waist": "ಸೊಂಟ", "hip": "ಹಿಪ್", "hips": "ಹಿಪ್", "neck": "ಕುತ್ತಿಗೆ", "thigh": "ತೊಡೆ", "shoulder": "ಭುಜ",
              "sleeve": "ತೋಳಿನ ಉದ್ದ", "torso": "ದೇಹದ ಉದ್ದ", "inseam": "ಒಳಗಿನ ಕಾಲಿನ ಉದ್ದ", "outseam": "ಹೊರಗಿನ ಕಾಲಿನ ಉದ್ದ", "height": "ಎತ್ತರ"}

# Same order as i18n.SCAN_NOTES
SCAN_NOTES = [
    "ಪಕ್ಕದ ಫೋಟೋ ಇಲ್ಲ: ಆಳವನ್ನು ಅಂದಾಜಿಸಲಾಗಿದೆ, ಹಾಗಾಗಿ ಸುತ್ತಳತೆಗಳು ಕಡಿಮೆ ಖಚಿತ.",
    "ನಿಮ್ಮ ಕೈಗಳು ದೇಹಕ್ಕೆ ಹತ್ತಿರವಿದ್ದ ಕಾರಣ, {list} ಕೈಗಳ ನಡುವೆ ಅಳೆಯಲಾಗಿದೆ. ಇವನ್ನು ಪರಿಶೀಲಿಸಿ, ಅಥವಾ ಕೈಗಳನ್ನು ಸ್ವಲ್ಪ ದೂರವಿಟ್ಟು ಮತ್ತೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.",
    "ನಿಮ್ಮ ಕಾಲುಗಳ ನಡುವಿನ ಅಂತರ ಕಾಣಲಿಲ್ಲ; ಒಳಗಿನ ಕಾಲಿನ ಉದ್ದವನ್ನು ಬಿಡಲಾಗಿದೆ.",
    "ಫೋಟೋಗಳ ನಡುವೆ ನಿಮ್ಮ {list} ಅಳತೆಗಳಲ್ಲಿ ಬದಲಾವಣೆ ಕಂಡುಬಂದಿದೆ; ಅವನ್ನು ಪರಿಶೀಲಿಸಿ.",
    "ಫೋಟೋದಿಂದ ನಿಮ್ಮ ಎತ್ತರ {n} ಸೆಂ.ಮೀ. ಎಂದು ಅಂದಾಜಿಸಲಾಗಿದೆ (ಸುಮಾರು ±{m} ಸೆಂ.ಮೀ.). ಇನ್ನೂ ನಿಖರ ಸೈಜ್‌ಗಳಿಗಾಗಿ ನಿಮ್ಮ ನಿಜವಾದ ಎತ್ತರ ಟೈಪ್ ಮಾಡಿ.",
    "ನಿಮ್ಮ ಎತ್ತರ {n} ಸೆಂ.ಮೀ. ಎಂದು ಅಂದಾಜಿಸಲಾಗಿದೆ (ಸುಮಾರು ±{m} ಸೆಂ.ಮೀ.). ಪ್ರತಿ ಅಳತೆಯೂ ಎತ್ತರವನ್ನು ಅವಲಂಬಿಸಿದೆ, ಹಾಗಾಗಿ ಸರಿಯಾದ ಸೈಜ್‌ಗಳಿಗಾಗಿ ನಿಮ್ಮ ನಿಜವಾದ ಎತ್ತರ ಟೈಪ್ ಮಾಡಿ.",
]

RESET_EMAIL = (
    "ನಿಮ್ಮ FitVerse ಪಾಸ್‌ವರ್ಡ್ ಬದಲಿಸಿ",
    "ನಮಸ್ಕಾರ {first},\n\nನಿಮ್ಮ FitVerse ಪಾಸ್‌ವರ್ಡ್ ಬದಲಿಸಲು ಯಾರೋ (ನೀವೇ ಎಂದು ಆಶಿಸುತ್ತೇವೆ) ಕೇಳಿದ್ದಾರೆ. "
    "ಹೊಸದನ್ನು ಆಯ್ಕೆಮಾಡಲು 30 ನಿಮಿಷಗಳೊಳಗೆ ಈ ಲಿಂಕ್ ತೆರೆಯಿರಿ:\n\n{link}\n\n"
    "ಅದು ನೀವಲ್ಲದಿದ್ದರೆ, ಈ ಇಮೇಲ್ ಅನ್ನು ನಿರ್ಲಕ್ಷಿಸಿ: ನಿಮ್ಮ ಪಾಸ್‌ವರ್ಡ್ ಬದಲಾಗುವುದಿಲ್ಲ.\n\nFitVerse",
)


# English message -> this language. Only messages a shopper can meet (see i18n.MESSAGES).
MESSAGES = {
    'Please check the highlighted fields.':
        'ಗುರುತಿಸಿದ ಜಾಗಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
    'This field is required.':
        'ಇದು ಕಡ್ಡಾಯ.',
    'This is too short.':
        'ಇದು ತುಂಬಾ ಚಿಕ್ಕದು.',
    'This is too long.':
        'ಇದು ತುಂಬಾ ಉದ್ದವಾಗಿದೆ.',
    'Enter a valid email address.':
        'ಸರಿಯಾದ ಇಮೇಲ್ ವಿಳಾಸ ನಮೂದಿಸಿ.',
    'Too many attempts. Please wait a minute and try again.':
        'ಹಲವು ಬಾರಿ ಪ್ರಯತ್ನಿಸಿದ್ದೀರಿ. ಒಂದು ನಿಮಿಷ ಕಾದು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    'Something went wrong on our side. Please try again.':
        'ನಮ್ಮ ಕಡೆ ಏನೋ ತಪ್ಪಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    'Please sign in to continue.':
        'ಮುಂದುವರಿಯಲು ಸೈನ್ ಇನ್ ಮಾಡಿ.',
    'Not found.':
        'ಸಿಗಲಿಲ್ಲ.',
    'Email or password is incorrect.':
        'ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್\u200cವರ್ಡ್ ತಪ್ಪಾಗಿದೆ.',
    'An account with this email already exists.':
        'ಈ ಇಮೇಲ್\u200cನಲ್ಲಿ ಈಗಾಗಲೇ ಒಂದು ಖಾತೆ ಇದೆ.',
    'This email is already registered. Try signing in.':
        'ಈ ಇಮೇಲ್ ಈಗಾಗಲೇ ನೋಂದಣಿಯಾಗಿದೆ. ಸೈನ್ ಇನ್ ಮಾಡಿ ನೋಡಿ.',
    "That password doesn't match.":
        'ಆ ಪಾಸ್\u200cವರ್ಡ್ ಹೊಂದಿಕೆಯಾಗುತ್ತಿಲ್ಲ.',
    'Wrong password.':
        'ತಪ್ಪು ಪಾಸ್\u200cವರ್ಡ್.',
    "If that email has a FitVerse account, we've sent a link to reset the password.":
        'ಆ ಇಮೇಲ್\u200cಗೆ FitVerse ಖಾತೆ ಇದ್ದರೆ, ಪಾಸ್\u200cವರ್ಡ್ ಬದಲಿಸಲು ಲಿಂಕ್ ಕಳುಹಿಸಿದ್ದೇವೆ.',
    'This link has expired. Ask for a new one.':
        'ಈ ಲಿಂಕ್\u200cನ ಅವಧಿ ಮುಗಿದಿದೆ. ಹೊಸದನ್ನು ಕೇಳಿ.',
    "This link isn't valid. Ask for a new one.":
        'ಈ ಲಿಂಕ್ ಸರಿಯಾಗಿಲ್ಲ. ಹೊಸದನ್ನು ಕೇಳಿ.',
    'This link has already been used. Ask for a new one.':
        'ಈ ಲಿಂಕ್ ಈಗಾಗಲೇ ಬಳಸಲಾಗಿದೆ. ಹೊಸದನ್ನು ಕೇಳಿ.',
    'Use at least one letter and one number.':
        'ಕನಿಷ್ಠ ಒಂದು ಅಕ್ಷರ ಮತ್ತು ಒಂದು ಅಂಕಿ ಬಳಸಿ.',
    'Please accept the privacy promise to continue.':
        'ಮುಂದುವರಿಯಲು ಗೌಪ್ಯತಾ ಭರವಸೆಯನ್ನು ಒಪ್ಪಿಕೊಳ್ಳಿ.',
    'Please tell us your name.':
        'ದಯವಿಟ್ಟು ನಿಮ್ಮ ಹೆಸರು ತಿಳಿಸಿ.',
    "Name can't contain hidden or control characters.":
        'ಹೆಸರಿನಲ್ಲಿ ಅಡಗಿದ ಅಥವಾ ನಿಯಂತ್ರಣ ಅಕ್ಷರಗಳು ಇರಬಾರದು.',
    'The name needs 1 to 60 characters.':
        'ಹೆಸರಿನಲ್ಲಿ 1 ರಿಂದ 60 ಅಕ್ಷರಗಳಿರಬೇಕು.',
    'Please add both photos.':
        'ಎರಡೂ ಫೋಟೋಗಳನ್ನು ಸೇರಿಸಿ.',
    'That photo is empty.':
        'ಆ ಫೋಟೋ ಖಾಲಿಯಾಗಿದೆ.',
    'Photos must be under 8 MB.':
        'ಫೋಟೋಗಳು 8 MB ಗಿಂತ ಚಿಕ್ಕದಾಗಿರಬೇಕು.',
    'Photos must be under 10 MB.':
        'ಫೋಟೋಗಳು 10 MB ಗಿಂತ ಚಿಕ್ಕದಾಗಿರಬೇಕು.',
    'Add a photo.':
        'ಒಂದು ಫೋಟೋ ಸೇರಿಸಿ.',
    'Add a photo of your face.':
        'ನಿಮ್ಮ ಮುಖದ ಫೋಟೋ ಸೇರಿಸಿ.',
    "We couldn't open that photo.":
        'ಆ ಫೋಟೋ ತೆರೆಯಲಾಗಲಿಲ್ಲ.',
    "The photo isn't valid.":
        'ಈ ಫೋಟೋ ಸರಿಯಾಗಿಲ್ಲ.',
    "That file isn't a photo we can read. Use a JPEG or PNG.":
        'ಈ ಫೈಲ್ ಅನ್ನು ನಮಗೆ ಓದಲಾಗಲಿಲ್ಲ. JPEG ಅಥವಾ PNG ಫೋಟೋ ಬಳಸಿ.',
    'Turn angles must be numbers.':
        'ತಿರುಗುವ ಕೋನಗಳು ಸಂಖ್ಯೆಗಳಾಗಿರಬೇಕು.',
    'Each frame needs its turn angle.':
        'ಪ್ರತಿ ಫ್ರೇಮ್\u200cಗೆ ಅದರ ತಿರುಗುವ ಕೋನ ಬೇಕು.',
    'Scan or type your measurements first.':
        'ಮೊದಲು ನಿಮ್ಮ ಅಳತೆಗಳನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ಅಥವಾ ಟೈಪ್ ಮಾಡಿ.',
    'Do a Body Scan first, so we know your measurements.':
        'ನಿಮ್ಮ ಅಳತೆಗಳು ತಿಳಿಯಲು ಮೊದಲು ಬಾಡಿ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.',
    'Product not found.':
        'ಉತ್ಪನ್ನ ಸಿಗಲಿಲ್ಲ.',
    "We couldn't find that product.":
        'ಆ ಉತ್ಪನ್ನ ಸಿಗಲಿಲ್ಲ.',
    'This product has no size chart yet.':
        'ಈ ಉತ್ಪನ್ನಕ್ಕೆ ಇನ್ನೂ ಸೈಜ್ ಚಾರ್ಟ್ ಇಲ್ಲ.',
    'That product has no size chart yet.':
        'ಆ ಉತ್ಪನ್ನಕ್ಕೆ ಇನ್ನೂ ಸೈಜ್ ಚಾರ್ಟ್ ಇಲ್ಲ.',
    'Your measurements and this size chart have nothing in common to compare.':
        'ನಿಮ್ಮ ಅಳತೆಗಳು ಮತ್ತು ಈ ಸೈಜ್ ಚಾರ್ಟ್ ನಡುವೆ ಹೋಲಿಸಲು ಸಾಮಾನ್ಯ ಅಳತೆ ಯಾವುದೂ ಇಲ್ಲ.',
    "This shop's FitVerse account is paused.":
        'ಈ ಅಂಗಡಿಯ FitVerse ಖಾತೆಯನ್ನು ತಡೆಹಿಡಿಯಲಾಗಿದೆ.',
    "This tag isn't linked to a product any more.":
        'ಈ ಟ್ಯಾಗ್ ಈಗ ಯಾವ ಉತ್ಪನ್ನಕ್ಕೂ ಲಿಂಕ್ ಆಗಿಲ್ಲ.',
    "Choose one of this product's sizes.":
        'ಈ ಉತ್ಪನ್ನದ ಸೈಜ್\u200cಗಳಲ್ಲಿ ಒಂದನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
    'Fit Verified needs a green Fit Check for that size.':
        'ಫಿಟ್ ವೆರಿಫೈಡ್\u200cಗೆ ಆ ಸೈಜ್\u200cಗೆ ಹಸಿರು ಫಿಟ್ ಚೆಕ್ ಬೇಕು.',
    'This size fits, but too close to its limits for us to guarantee it.':
        'ಈ ಸೈಜ್ ಹೊಂದುತ್ತದೆ, ಆದರೆ ಖಾತರಿ ನೀಡಲಾಗದಷ್ಟು ಅದರ ಮಿತಿಗೆ ಹತ್ತಿರದಲ್ಲಿದೆ.',
    "Some of your measurements are marked 'check this'. Confirm them in My Measurements first.":
        "ನಿಮ್ಮ ಕೆಲವು ಅಳತೆಗಳನ್ನು 'ಪರಿಶೀಲಿಸಿ' ಎಂದು ಗುರುತಿಸಲಾಗಿದೆ. ಮೊದಲು ನನ್ನ ಅಳತೆಗಳು ಪುಟದಲ್ಲಿ ಅವನ್ನು ದೃಢೀಕರಿಸಿ.",
    "We don't know that brand's sizes.":
        'ಆ ಬ್ರ್ಯಾಂಡ್\u200cನ ಸೈಜ್\u200cಗಳು ನಮಗೆ ಗೊತ್ತಿಲ್ಲ.',
    "We don't know that size there. Pick one from the list.":
        'ಅಲ್ಲಿ ಆ ಸೈಜ್ ನಮಗೆ ಗೊತ್ತಿಲ್ಲ. ಪಟ್ಟಿಯಿಂದ ಒಂದನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
    'Say which product or category to size.':
        'ಯಾವ ಉತ್ಪನ್ನಕ್ಕೆ ಅಥವಾ ಯಾವ ಬಗೆಗೆ ಸೈಜ್ ಬೇಕು ಎಂದು ತಿಳಿಸಿ.',
    'Those two kinds of garment have no measurements in common.':
        'ಆ ಎರಡು ಬಗೆಯ ಉಡುಪುಗಳಿಗೆ ಸಾಮಾನ್ಯ ಅಳತೆಗಳಿಲ್ಲ.',
    'Pick a kind of garment from the list.':
        'ಪಟ್ಟಿಯಿಂದ ಉಡುಪಿನ ಬಗೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ.',
    'Pick a standard size from the list.':
        'ಪಟ್ಟಿಯಿಂದ ಒಂದು ಪ್ರಮಾಣಿತ ಸೈಜ್ ಆಯ್ಕೆಮಾಡಿ.',
    "That's 50 sizes already. Remove one first.":
        'ಈಗಾಗಲೇ 50 ಸೈಜ್\u200cಗಳಿವೆ. ಮೊದಲು ಒಂದನ್ನು ತೆಗೆದುಹಾಕಿ.',
    "Realistic try-on isn't running right now. Please try again later.":
        'ನೈಜ ಟ್ರೈ-ಆನ್ ಈಗ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ. ನಂತರ ಪ್ರಯತ್ನಿಸಿ.',
    'Realistic try-on is still starting up. Try again in a minute.':
        'ನೈಜ ಟ್ರೈ-ಆನ್ ಇನ್ನೂ ಶುರುವಾಗುತ್ತಿದೆ. ಒಂದು ನಿಮಿಷದ ನಂತರ ಪ್ರಯತ್ನಿಸಿ.',
    "Realistic try-on isn't available yet.":
        'ನೈಜ ಟ್ರೈ-ಆನ್ ಇನ್ನೂ ಲಭ್ಯವಿಲ್ಲ.',
    "We couldn't make a realistic picture from these photos.":
        'ಈ ಫೋಟೋಗಳಿಂದ ನೈಜ ಚಿತ್ರ ಮಾಡಲಾಗಲಿಲ್ಲ.',
    "We couldn't start a realistic picture from these photos.":
        'ಈ ಫೋಟೋಗಳಿಂದ ನೈಜ ಚಿತ್ರ ಶುರು ಮಾಡಲಾಗಲಿಲ್ಲ.',
    "Realistic try-on isn't running right now.":
        'ನೈಜ ಟ್ರೈ-ಆನ್ ಈಗ ಕೆಲಸ ಮಾಡುತ್ತಿಲ್ಲ.',
    'No such try-on.':
        'ಅಂತಹ ಟ್ರೈ-ಆನ್ ಇಲ್ಲ.',
    'This try-on has expired.':
        'ಈ ಟ್ರೈ-ಆನ್\u200cನ ಅವಧಿ ಮುಗಿದಿದೆ.',
    "The 3D body isn't available yet.":
        '3D ದೇಹ ಇನ್ನೂ ಲಭ್ಯವಿಲ್ಲ.',
    'Lots of people are trying things on right now. Try again in a few seconds.':
        'ಈಗ ತುಂಬಾ ಜನ ಟ್ರೈ ಮಾಡುತ್ತಿದ್ದಾರೆ. ಕೆಲವು ಸೆಕೆಂಡುಗಳ ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    "This Fit ID request isn't valid. Go back to the store and try again.":
        'ಈ ಫಿಟ್ ಐಡಿ ವಿನಂತಿ ಸರಿಯಾಗಿಲ್ಲ. ಅಂಗಡಿಗೆ ಹಿಂತಿರುಗಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    'That sign-in has expired. Go back to the store and try again.':
        'ಆ ಸೈನ್-ಇನ್\u200cನ ಅವಧಿ ಮುಗಿದಿದೆ. ಅಂಗಡಿಗೆ ಹಿಂತಿರುಗಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    "That store isn't connected.":
        'ಆ ಅಂಗಡಿ ಸಂಪರ್ಕಗೊಂಡಿಲ್ಲ.',
    "We couldn't find a person in the photo. Stand in good light with your whole body in view.":
        'ಫೋಟೋದಲ್ಲಿ ಯಾರೂ ಕಾಣಲಿಲ್ಲ. ಒಳ್ಳೆಯ ಬೆಳಕಿನಲ್ಲಿ, ಇಡೀ ದೇಹ ಕಾಣುವಂತೆ ನಿಲ್ಲಿ.',
    "We couldn't find a person in the photo.":
        'ಫೋಟೋದಲ್ಲಿ ಯಾರೂ ಕಾಣಲಿಲ್ಲ.',
    "We couldn't see your feet. Step back so your whole body, head to feet, is in the photo.":
        'ನಿಮ್ಮ ಪಾದಗಳು ಕಾಣಲಿಲ್ಲ. ತಲೆಯಿಂದ ಪಾದದವರೆಗೆ ಇಡೀ ದೇಹ ಫೋಟೋದಲ್ಲಿ ಬರುವಂತೆ ಹಿಂದೆ ಸರಿಯಿರಿ.',
    'The top of your head is cut off. Step back or tilt the phone down a little.':
        'ನಿಮ್ಮ ತಲೆಯ ಮೇಲ್ಭಾಗ ಕತ್ತರಿಸಿದೆ. ಹಿಂದೆ ಸರಿಯಿರಿ ಅಥವಾ ಫೋನ್ ಅನ್ನು ಸ್ವಲ್ಪ ಕೆಳಗೆ ಬಾಗಿಸಿ.',
    'Your feet are cut off. Step back or tilt the phone up a little.':
        'ನಿಮ್ಮ ಪಾದಗಳು ಕತ್ತರಿಸಿವೆ. ಹಿಂದೆ ಸರಿಯಿರಿ ಅಥವಾ ಫೋನ್ ಅನ್ನು ಸ್ವಲ್ಪ ಮೇಲೆ ಬಾಗಿಸಿ.',
    "We couldn't see your shoulders and hips clearly. Stand facing the camera in fitted clothes.":
        'ನಿಮ್ಮ ಭುಜ ಮತ್ತು ಹಿಪ್ ಸ್ಪಷ್ಟವಾಗಿ ಕಾಣಲಿಲ್ಲ. ಮೈಗೆ ಹೊಂದುವ ಉಡುಪಿನಲ್ಲಿ ಕ್ಯಾಮೆರಾ ಕಡೆ ನೋಡುತ್ತಾ ನಿಲ್ಲಿ.',
    'Please stand upright, facing the camera.':
        'ಕ್ಯಾಮೆರಾ ಕಡೆ ನೋಡುತ್ತಾ ನೇರವಾಗಿ ನಿಲ್ಲಿ.',
    'Keep your arms slightly away from your body so we can see your waist and hips.':
        'ನಿಮ್ಮ ಸೊಂಟ ಮತ್ತು ಹಿಪ್ ಕಾಣುವಂತೆ ಕೈಗಳನ್ನು ದೇಹದಿಂದ ಸ್ವಲ್ಪ ದೂರ ಇಡಿ.',
    'The second photo should be from the side. Turn 90° and try again.':
        'ಎರಡನೇ ಫೋಟೋ ಪಕ್ಕದಿಂದ ಇರಬೇಕು. 90° ತಿರುಗಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    "We couldn't see your face to estimate your height. Please type your height.":
        'ನಿಮ್ಮ ಎತ್ತರ ಅಂದಾಜಿಸಲು ನಿಮ್ಮ ಮುಖ ಕಾಣಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಎತ್ತರ ಟೈಪ್ ಮಾಡಿ.',
    "We couldn't see your eyes clearly enough to estimate your height. Please type your height.":
        'ನಿಮ್ಮ ಎತ್ತರ ಅಂದಾಜಿಸುವಷ್ಟು ಸ್ಪಷ್ಟವಾಗಿ ನಿಮ್ಮ ಕಣ್ಣುಗಳು ಕಾಣಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಎತ್ತರ ಟೈಪ್ ಮಾಡಿ.',
    "You're too far away for us to estimate your height from the photo. Please type your height.":
        'ಫೋಟೋದಿಂದ ನಿಮ್ಮ ಎತ್ತರ ಅಂದಾಜಿಸಲಾಗದಷ್ಟು ದೂರದಲ್ಲಿದ್ದೀರಿ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಎತ್ತರ ಟೈಪ್ ಮಾಡಿ.',
    "We couldn't estimate a believable height from this photo. Please type your height.":
        'ಈ ಫೋಟೋದಿಂದ ನಂಬಲರ್ಹ ಎತ್ತರ ಅಂದಾಜಿಸಲಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಎತ್ತರ ಟೈಪ್ ಮಾಡಿ.',
    "We didn't get enough clear views of you turning. Stand back so your whole body is in view, and turn slowly all the way round.":
        'ನೀವು ತಿರುಗುವಾಗ ಸಾಕಷ್ಟು ಸ್ಪಷ್ಟ ನೋಟಗಳು ಸಿಗಲಿಲ್ಲ. ಇಡೀ ದೇಹ ಕಾಣುವಂತೆ ಹಿಂದೆ ನಿಂತು, ನಿಧಾನವಾಗಿ ಪೂರ್ತಿ ಒಂದು ಸುತ್ತು ತಿರುಗಿ.',
    'Part of the turn was missed. Turn slowly, a full circle, and keep your arms out.':
        'ತಿರುಗುವಿಕೆಯ ಒಂದು ಭಾಗ ತಪ್ಪಿಹೋಯಿತು. ಕೈಗಳನ್ನು ಚಾಚಿ, ನಿಧಾನವಾಗಿ ಪೂರ್ತಿ ಸುತ್ತು ತಿರುಗಿ.',
    "We couldn't measure your body from the turn. Keep your arms out to the sides, at shoulder height, and turn slowly.":
        'ತಿರುಗುವಿಕೆಯಿಂದ ನಿಮ್ಮ ದೇಹವನ್ನು ಅಳೆಯಲಾಗಲಿಲ್ಲ. ಕೈಗಳನ್ನು ಭುಜದ ಎತ್ತರದಲ್ಲಿ ಪಕ್ಕಕ್ಕೆ ಚಾಚಿ, ನಿಧಾನವಾಗಿ ತಿರುಗಿ.',
    'This photo is missing.':
        'ಈ ಫೋಟೋ ಇಲ್ಲ.',
    'This photo is too large.':
        'ಈ ಫೋಟೋ ತುಂಬಾ ದೊಡ್ಡದಾಗಿದೆ.',
    'This photo is empty.':
        'ಈ ಫೋಟೋ ಖಾಲಿಯಾಗಿದೆ.',
    'Please check the highlighted measurements.':
        'ಗುರುತಿಸಿದ ಅಳತೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.',
}

# wording review (Phase 18)
MESSAGES.update({
    'Keep every blank in curly brackets, such as {size}, exactly as in the English text.':
        '{size} ಅಂತಹ ಆವರಣದೊಳಗಿನ ಪ್ರತಿ ಖಾಲಿ ಜಾಗವನ್ನು ಇಂಗ್ಲಿಷ್\u200cನಲ್ಲಿರುವಂತೆಯೇ ಇಡಿ.',
    'Keep the marked words (<b>…</b>) as in the English text.':
        'ಗುರುತಿಸಿದ ಪದಗಳನ್ನು (<b>…</b>) ಇಂಗ್ಲಿಷ್\u200cನಲ್ಲಿರುವಂತೆಯೇ ಇಡಿ.',
    "That's the same as the wording now.":
        'ಇದು ಈಗಿರುವ ಪದಗಳಂತೆಯೇ ಇದೆ.',
    'You can suggest wording only for your review languages.':
        'ನಿಮ್ಮ ವಿಮರ್ಶೆಯ ಭಾಷೆಗಳಲ್ಲಿ ಮಾತ್ರ ನೀವು ಪದಗಳನ್ನು ಸೂಚಿಸಬಹುದು.',
    "This line isn't one of FitVerse's.":
        'ಈ ವಾಕ್ಯ FitVerseನದ್ದಲ್ಲ.',
})
