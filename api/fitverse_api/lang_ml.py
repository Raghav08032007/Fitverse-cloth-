"""Malayalam shopper text. Merged into i18n.py; same keys and slots as the Tamil and Hindi text there."""

ZONES = {
    "chest": {"at": "നെഞ്ചിൽ", "obj": "നെഞ്ച്"},
    "waist": {"at": "അരക്കെട്ടിൽ", "obj": "അരക്കെട്ട്"},
    "hip": {"at": "ഹിപ്പിൽ", "obj": "ഹിപ്പ്"},
    "shoulder": {"at": "തോളിൽ", "obj": "തോൾ"},
    "sleeve": {"name": "കൈയുടെ നീളം", "obj": "കൈയുടെ നീളം"},
    "inseam": {"name": "കാലിന്റെ നീളം", "obj": "കാലിന്റെ നീളം"},
}

FIT = {
    "all_good": "എല്ലായിടത്തും സുഖകരം.",
    "snug": "{at} ഇറുക്കം", "relaxed": "{at} അയവ്",
    "short": "{name} കുറവ്", "long": "{name} കൂടുതൽ",
    "join": ", ", "end": ".",
    "take_in": "{obj} {n} സെ.മീ. കുറയ്ക്കാം", "let_out": "{obj} {n} സെ.മീ. അയയ്ക്കാം",
    "shorten": "{obj} {n} സെ.മീ. കുറയ്ക്കാം", "let_down": "{obj} {n} സെ.മീ. കൂട്ടാം",
    "tailor": "തയ്യൽക്കാരന് ശരിയാക്കാം: {steps}{allowance}.", "steps_join": ", ",
    "allowance": " (തുന്നലിൽ അധിക തുണി ഉണ്ടെങ്കിൽ)",
    "runs_small": "ഏകദേശം {n} സെ.മീ. ചെറുതായി", "runs_big": "ഏകദേശം {n} സെ.മീ. വലുതായി",
    "runs_short": "നീളത്തിൽ ഏകദേശം {n} സെ.മീ. കുറവായി", "runs_long": "നീളത്തിൽ ഏകദേശം {n} സെ.മീ. കൂടുതലായി",
    "note": "വാങ്ങിയവർ പറയുന്നതനുസരിച്ച് ഇത് {parts} വരുന്നു; അത് കണക്കിലെടുത്തിട്ടുണ്ട്.", "parts_join": " ",
}

SIDE_PREFIX = "വശത്തുനിന്നുള്ള ഫോട്ടോ: "

NOTE_NAMES = {"chest": "നെഞ്ച്", "waist": "അരക്കെട്ട്", "hip": "ഹിപ്പ്", "hips": "ഹിപ്പ്", "neck": "കഴുത്ത്", "thigh": "തുട", "shoulder": "തോൾ",
              "sleeve": "കൈയുടെ നീളം", "torso": "ഉടലിന്റെ നീളം", "inseam": "അകംകാൽ നീളം", "outseam": "പുറംകാൽ നീളം", "height": "ഉയരം"}

# Same order as i18n.SCAN_NOTES
SCAN_NOTES = [
    "വശത്തുനിന്നുള്ള ഫോട്ടോ ഇല്ല: ആഴം ഊഹിച്ചതാണ്, അതിനാൽ ചുറ്റളവുകൾക്ക് ഉറപ്പ് കുറവാണ്.",
    "നിങ്ങളുടെ കൈകൾ ശരീരത്തോട് ചേർന്നിരുന്നതിനാൽ, {list} കൈകൾക്കിടയിൽ വച്ചാണ് അളന്നത്. ഇവ പരിശോധിക്കുക, അല്ലെങ്കിൽ കൈകൾ അല്പം അകറ്റി വീണ്ടും സ്കാൻ ചെയ്യുക.",
    "നിങ്ങളുടെ കാലുകൾക്കിടയിലെ വിടവ് കണ്ടില്ല; അകംകാൽ നീളം ഒഴിവാക്കി.",
    "ഫോട്ടോകൾക്കിടയിൽ നിങ്ങളുടെ {list} മാറി; അവ പരിശോധിക്കുക.",
    "ഫോട്ടോയിൽ നിന്ന് നിങ്ങളുടെ ഉയരം {n} സെ.മീ. എന്ന് കണക്കാക്കി (ഏകദേശം ±{m} സെ.മീ.). കൂടുതൽ കൃത്യമായ സൈസുകൾക്ക് യഥാർത്ഥ ഉയരം ടൈപ്പ് ചെയ്യുക.",
    "നിങ്ങളുടെ ഉയരം {n} സെ.മീ. എന്ന് കണക്കാക്കി (ഏകദേശം ±{m} സെ.മീ.). ഓരോ അളവും ഉയരത്തെ ആശ്രയിച്ചാണ്, അതിനാൽ ശരിയായ സൈസുകൾക്ക് യഥാർത്ഥ ഉയരം ടൈപ്പ് ചെയ്യുക.",
]

RESET_EMAIL = (
    "നിങ്ങളുടെ FitVerse പാസ്‌വേഡ് മാറ്റുക",
    "നമസ്കാരം {first},\n\nനിങ്ങളുടെ FitVerse പാസ്‌വേഡ് മാറ്റാൻ ആരോ (നിങ്ങൾ തന്നെയെന്ന് കരുതുന്നു) ആവശ്യപ്പെട്ടു. "
    "പുതിയത് തിരഞ്ഞെടുക്കാൻ 30 മിനിറ്റിനുള്ളിൽ ഈ ലിങ്ക് തുറക്കുക:\n\n{link}\n\n"
    "അത് നിങ്ങളല്ലെങ്കിൽ, ഈ ഇമെയിൽ അവഗണിക്കുക: നിങ്ങളുടെ പാസ്‌വേഡ് മാറില്ല.\n\nFitVerse",
)


# English message -> this language. Only messages a shopper can meet (see i18n.MESSAGES).
MESSAGES = {
    'Please check the highlighted fields.':
        'അടയാളപ്പെടുത്തിയ ഇടങ്ങൾ പരിശോധിക്കുക.',
    'This field is required.':
        'ഇത് നിർബന്ധമാണ്.',
    'This is too short.':
        'ഇത് വളരെ ചെറുതാണ്.',
    'This is too long.':
        'ഇത് വളരെ നീളമുള്ളതാണ്.',
    'Enter a valid email address.':
        'ശരിയായ ഇമെയിൽ വിലാസം നൽകുക.',
    'Too many attempts. Please wait a minute and try again.':
        'പലതവണ ശ്രമിച്ചു. ഒരു മിനിറ്റ് കാത്തിരുന്ന് വീണ്ടും ശ്രമിക്കുക.',
    'Something went wrong on our side. Please try again.':
        'ഞങ്ങളുടെ ഭാഗത്ത് എന്തോ പിശക് സംഭവിച്ചു. ദയവായി വീണ്ടും ശ്രമിക്കുക.',
    'Please sign in to continue.':
        'തുടരാൻ സൈൻ ഇൻ ചെയ്യുക.',
    'Not found.':
        'കണ്ടെത്തിയില്ല.',
    'Email or password is incorrect.':
        'ഇമെയിൽ അല്ലെങ്കിൽ പാസ്\u200cവേഡ് തെറ്റാണ്.',
    'An account with this email already exists.':
        'ഈ ഇമെയിലിൽ ഇതിനകം ഒരു അക്കൗണ്ട് ഉണ്ട്.',
    'This email is already registered. Try signing in.':
        'ഈ ഇമെയിൽ ഇതിനകം രജിസ്റ്റർ ചെയ്തിട്ടുണ്ട്. സൈൻ ഇൻ ചെയ്ത് നോക്കൂ.',
    "That password doesn't match.":
        'ആ പാസ്\u200cവേഡ് ചേരുന്നില്ല.',
    'Wrong password.':
        'തെറ്റായ പാസ്\u200cവേഡ്.',
    "If that email has a FitVerse account, we've sent a link to reset the password.":
        'ആ ഇമെയിലിന് FitVerse അക്കൗണ്ട് ഉണ്ടെങ്കിൽ, പാസ്\u200cവേഡ് മാറ്റാനുള്ള ലിങ്ക് അയച്ചിട്ടുണ്ട്.',
    'This link has expired. Ask for a new one.':
        'ഈ ലിങ്കിന്റെ കാലാവധി കഴിഞ്ഞു. പുതിയത് ആവശ്യപ്പെടുക.',
    "This link isn't valid. Ask for a new one.":
        'ഈ ലിങ്ക് ശരിയല്ല. പുതിയത് ആവശ്യപ്പെടുക.',
    'This link has already been used. Ask for a new one.':
        'ഈ ലിങ്ക് ഇതിനകം ഉപയോഗിച്ചു. പുതിയത് ആവശ്യപ്പെടുക.',
    'Use at least one letter and one number.':
        'കുറഞ്ഞത് ഒരു അക്ഷരവും ഒരു അക്കവും ഉപയോഗിക്കുക.',
    'Please accept the privacy promise to continue.':
        'തുടരാൻ സ്വകാര്യതാ ഉറപ്പ് അംഗീകരിക്കുക.',
    'Please tell us your name.':
        'ദയവായി നിങ്ങളുടെ പേര് പറയൂ.',
    "Name can't contain hidden or control characters.":
        'പേരിൽ മറഞ്ഞിരിക്കുന്നതോ നിയന്ത്രണ അക്ഷരങ്ങളോ പാടില്ല.',
    'The name needs 1 to 60 characters.':
        'പേരിൽ 1 മുതൽ 60 വരെ അക്ഷരങ്ങൾ വേണം.',
    'Please add both photos.':
        'രണ്ട് ഫോട്ടോകളും ചേർക്കുക.',
    'That photo is empty.':
        'ആ ഫോട്ടോ ശൂന്യമാണ്.',
    'Photos must be under 8 MB.':
        'ഫോട്ടോകൾ 8 MB-യിൽ താഴെയായിരിക്കണം.',
    'Photos must be under 10 MB.':
        'ഫോട്ടോകൾ 10 MB-യിൽ താഴെയായിരിക്കണം.',
    'Add a photo.':
        'ഒരു ഫോട്ടോ ചേർക്കുക.',
    'Add a photo of your face.':
        'നിങ്ങളുടെ മുഖത്തിന്റെ ഫോട്ടോ ചേർക്കുക.',
    "We couldn't open that photo.":
        'ആ ഫോട്ടോ തുറക്കാനായില്ല.',
    "The photo isn't valid.":
        'ഈ ഫോട്ടോ ശരിയല്ല.',
    "That file isn't a photo we can read. Use a JPEG or PNG.":
        'ഈ ഫയൽ ഞങ്ങൾക്ക് വായിക്കാനായില്ല. JPEG അല്ലെങ്കിൽ PNG ഫോട്ടോ ഉപയോഗിക്കുക.',
    'Turn angles must be numbers.':
        'തിരിയുന്ന കോണുകൾ സംഖ്യകളായിരിക്കണം.',
    'Each frame needs its turn angle.':
        'ഓരോ ഫ്രെയിമിനും അതിന്റെ തിരിയൽ കോൺ വേണം.',
    'Scan or type your measurements first.':
        'ആദ്യം നിങ്ങളുടെ അളവുകൾ സ്കാൻ ചെയ്യുക അല്ലെങ്കിൽ ടൈപ്പ് ചെയ്യുക.',
    'Do a Body Scan first, so we know your measurements.':
        'നിങ്ങളുടെ അളവുകൾ അറിയാൻ ആദ്യം ബോഡി സ്കാൻ ചെയ്യുക.',
    'Product not found.':
        'ഉൽപ്പന്നം കണ്ടെത്തിയില്ല.',
    "We couldn't find that product.":
        'ആ ഉൽപ്പന്നം കണ്ടെത്താനായില്ല.',
    'This product has no size chart yet.':
        'ഈ ഉൽപ്പന്നത്തിന് ഇതുവരെ സൈസ് ചാർട്ട് ഇല്ല.',
    'That product has no size chart yet.':
        'ആ ഉൽപ്പന്നത്തിന് ഇതുവരെ സൈസ് ചാർട്ട് ഇല്ല.',
    'Your measurements and this size chart have nothing in common to compare.':
        'നിങ്ങളുടെ അളവുകളും ഈ സൈസ് ചാർട്ടും തമ്മിൽ താരതമ്യം ചെയ്യാൻ പൊതുവായ അളവൊന്നുമില്ല.',
    "This shop's FitVerse account is paused.":
        'ഈ കടയുടെ FitVerse അക്കൗണ്ട് താൽക്കാലികമായി നിർത്തിവച്ചിരിക്കുന്നു.',
    "This tag isn't linked to a product any more.":
        'ഈ ടാഗ് ഇപ്പോൾ ഒരു ഉൽപ്പന്നവുമായും ബന്ധിപ്പിച്ചിട്ടില്ല.',
    "Choose one of this product's sizes.":
        'ഈ ഉൽപ്പന്നത്തിന്റെ സൈസുകളിൽ ഒന്ന് തിരഞ്ഞെടുക്കുക.',
    'Fit Verified needs a green Fit Check for that size.':
        'ഫിറ്റ് വെരിഫൈഡിന് ആ സൈസിന് പച്ച ഫിറ്റ് ചെക്ക് വേണം.',
    'This size fits, but too close to its limits for us to guarantee it.':
        'ഈ സൈസ് പാകമാണ്, പക്ഷേ ഉറപ്പ് നൽകാനാവാത്തവിധം അതിന്റെ പരിധിയോട് വളരെ അടുത്താണ്.',
    "Some of your measurements are marked 'check this'. Confirm them in My Measurements first.":
        "നിങ്ങളുടെ ചില അളവുകൾ 'പരിശോധിക്കുക' എന്ന് അടയാളപ്പെടുത്തിയിട്ടുണ്ട്. ആദ്യം എന്റെ അളവുകൾ പേജിൽ അവ സ്ഥിരീകരിക്കുക.",
    "We don't know that brand's sizes.":
        'ആ ബ്രാൻഡിന്റെ സൈസുകൾ ഞങ്ങൾക്കറിയില്ല.',
    "We don't know that size there. Pick one from the list.":
        'അവിടെ ആ സൈസ് ഞങ്ങൾക്കറിയില്ല. ലിസ്റ്റിൽ നിന്ന് ഒന്ന് തിരഞ്ഞെടുക്കുക.',
    'Say which product or category to size.':
        'ഏത് ഉൽപ്പന്നത്തിനോ ഏത് തരത്തിനോ ആണ് സൈസ് വേണ്ടതെന്ന് പറയുക.',
    'Those two kinds of garment have no measurements in common.':
        'ആ രണ്ട് തരം വസ്ത്രങ്ങൾക്കും പൊതുവായ അളവുകളില്ല.',
    'Pick a kind of garment from the list.':
        'ലിസ്റ്റിൽ നിന്ന് ഒരു വസ്ത്ര തരം തിരഞ്ഞെടുക്കുക.',
    'Pick a standard size from the list.':
        'ലിസ്റ്റിൽ നിന്ന് ഒരു സ്റ്റാൻഡേർഡ് സൈസ് തിരഞ്ഞെടുക്കുക.',
    "That's 50 sizes already. Remove one first.":
        'ഇതിനകം 50 സൈസുകളുണ്ട്. ആദ്യം ഒന്ന് നീക്കുക.',
    "Realistic try-on isn't running right now. Please try again later.":
        'യഥാർത്ഥ രൂപ ട്രൈ-ഓൺ ഇപ്പോൾ പ്രവർത്തിക്കുന്നില്ല. പിന്നീട് ശ്രമിക്കുക.',
    'Realistic try-on is still starting up. Try again in a minute.':
        'യഥാർത്ഥ രൂപ ട്രൈ-ഓൺ ഇപ്പോഴും തുടങ്ങുകയാണ്. ഒരു മിനിറ്റ് കഴിഞ്ഞ് ശ്രമിക്കുക.',
    "Realistic try-on isn't available yet.":
        'യഥാർത്ഥ രൂപ ട്രൈ-ഓൺ ഇതുവരെ ലഭ്യമല്ല.',
    "We couldn't make a realistic picture from these photos.":
        'ഈ ഫോട്ടോകളിൽ നിന്ന് യഥാർത്ഥ രൂപ ചിത്രം ഉണ്ടാക്കാനായില്ല.',
    "We couldn't start a realistic picture from these photos.":
        'ഈ ഫോട്ടോകളിൽ നിന്ന് യഥാർത്ഥ രൂപ ചിത്രം തുടങ്ങാനായില്ല.',
    "Realistic try-on isn't running right now.":
        'യഥാർത്ഥ രൂപ ട്രൈ-ഓൺ ഇപ്പോൾ പ്രവർത്തിക്കുന്നില്ല.',
    'No such try-on.':
        'അങ്ങനെയൊരു ട്രൈ-ഓൺ ഇല്ല.',
    'This try-on has expired.':
        'ഈ ട്രൈ-ഓണിന്റെ കാലാവധി കഴിഞ്ഞു.',
    "The 3D body isn't available yet.":
        '3D ശരീരം ഇതുവരെ ലഭ്യമല്ല.',
    'Lots of people are trying things on right now. Try again in a few seconds.':
        'ഇപ്പോൾ ധാരാളം പേർ ട്രൈ ചെയ്യുന്നുണ്ട്. കുറച്ച് സെക്കൻഡുകൾ കഴിഞ്ഞ് വീണ്ടും ശ്രമിക്കുക.',
    "This Fit ID request isn't valid. Go back to the store and try again.":
        'ഈ ഫിറ്റ് ഐഡി അഭ്യർത്ഥന ശരിയല്ല. കടയിലേക്ക് മടങ്ങി വീണ്ടും ശ്രമിക്കുക.',
    'That sign-in has expired. Go back to the store and try again.':
        'ആ സൈൻ-ഇന്നിന്റെ കാലാവധി കഴിഞ്ഞു. കടയിലേക്ക് മടങ്ങി വീണ്ടും ശ്രമിക്കുക.',
    "That store isn't connected.":
        'ആ കട ബന്ധിപ്പിച്ചിട്ടില്ല.',
    "We couldn't find a person in the photo. Stand in good light with your whole body in view.":
        'ഫോട്ടോയിൽ ആരെയും കണ്ടില്ല. നല്ല വെളിച്ചത്തിൽ, ശരീരം മുഴുവൻ കാണുംവിധം നിൽക്കൂ.',
    "We couldn't find a person in the photo.":
        'ഫോട്ടോയിൽ ആരെയും കണ്ടില്ല.',
    "We couldn't see your feet. Step back so your whole body, head to feet, is in the photo.":
        'നിങ്ങളുടെ കാലുകൾ കണ്ടില്ല. തല മുതൽ കാൽ വരെ ശരീരം മുഴുവൻ ഫോട്ടോയിൽ വരുംവിധം പിന്നോട്ട് മാറൂ.',
    'The top of your head is cut off. Step back or tilt the phone down a little.':
        'നിങ്ങളുടെ തലയുടെ മുകൾഭാഗം മുറിഞ്ഞുപോയി. പിന്നോട്ട് മാറൂ, അല്ലെങ്കിൽ ഫോൺ അല്പം താഴേക്ക് ചരിക്കൂ.',
    'Your feet are cut off. Step back or tilt the phone up a little.':
        'നിങ്ങളുടെ കാലുകൾ മുറിഞ്ഞുപോയി. പിന്നോട്ട് മാറൂ, അല്ലെങ്കിൽ ഫോൺ അല്പം മുകളിലേക്ക് ചരിക്കൂ.',
    "We couldn't see your shoulders and hips clearly. Stand facing the camera in fitted clothes.":
        'നിങ്ങളുടെ തോളുകളും ഹിപ്പും വ്യക്തമായി കണ്ടില്ല. ശരീരത്തോട് ചേർന്ന വസ്ത്രത്തിൽ ക്യാമറയിലേക്ക് നോക്കി നിൽക്കൂ.',
    'Please stand upright, facing the camera.':
        'ക്യാമറയിലേക്ക് നോക്കി നിവർന്ന് നിൽക്കൂ.',
    'Keep your arms slightly away from your body so we can see your waist and hips.':
        'അരക്കെട്ടും ഹിപ്പും കാണാൻ, കൈകൾ ശരീരത്തിൽ നിന്ന് അല്പം അകറ്റി വയ്ക്കൂ.',
    'The second photo should be from the side. Turn 90° and try again.':
        'രണ്ടാമത്തെ ഫോട്ടോ വശത്തുനിന്നായിരിക്കണം. 90° തിരിഞ്ഞ് വീണ്ടും ശ്രമിക്കുക.',
    "We couldn't see your face to estimate your height. Please type your height.":
        'ഉയരം കണക്കാക്കാൻ നിങ്ങളുടെ മുഖം കണ്ടില്ല. ദയവായി ഉയരം ടൈപ്പ് ചെയ്യുക.',
    "We couldn't see your eyes clearly enough to estimate your height. Please type your height.":
        'ഉയരം കണക്കാക്കാൻ തക്കവിധം കണ്ണുകൾ വ്യക്തമായി കണ്ടില്ല. ദയവായി ഉയരം ടൈപ്പ് ചെയ്യുക.',
    "You're too far away for us to estimate your height from the photo. Please type your height.":
        'ഫോട്ടോയിൽ നിന്ന് ഉയരം കണക്കാക്കാനാവാത്തത്ര ദൂരെയാണ് നിങ്ങൾ. ദയവായി ഉയരം ടൈപ്പ് ചെയ്യുക.',
    "We couldn't estimate a believable height from this photo. Please type your height.":
        'ഈ ഫോട്ടോയിൽ നിന്ന് വിശ്വസനീയമായ ഉയരം കണക്കാക്കാനായില്ല. ദയവായി ഉയരം ടൈപ്പ് ചെയ്യുക.',
    "We didn't get enough clear views of you turning. Stand back so your whole body is in view, and turn slowly all the way round.":
        'നിങ്ങൾ തിരിയുമ്പോൾ ആവശ്യത്തിന് വ്യക്തമായ ദൃശ്യങ്ങൾ കിട്ടിയില്ല. ശരീരം മുഴുവൻ കാണുംവിധം പിന്നോട്ട് നിന്ന്, പതുക്കെ ഒരു മുഴുവൻ വട്ടം തിരിയൂ.',
    'Part of the turn was missed. Turn slowly, a full circle, and keep your arms out.':
        'തിരിയലിന്റെ ഒരു ഭാഗം വിട്ടുപോയി. കൈകൾ നീട്ടി, പതുക്കെ ഒരു മുഴുവൻ വട്ടം തിരിയൂ.',
    "We couldn't measure your body from the turn. Keep your arms out to the sides, at shoulder height, and turn slowly.":
        'തിരിയലിൽ നിന്ന് ശരീരം അളക്കാനായില്ല. കൈകൾ തോളിന്റെ ഉയരത്തിൽ വശങ്ങളിലേക്ക് നീട്ടി, പതുക്കെ തിരിയൂ.',
    'This photo is missing.':
        'ഈ ഫോട്ടോ ഇല്ല.',
    'This photo is too large.':
        'ഈ ഫോട്ടോ വളരെ വലുതാണ്.',
    'This photo is empty.':
        'ഈ ഫോട്ടോ ശൂന്യമാണ്.',
    'Please check the highlighted measurements.':
        'അടയാളപ്പെടുത്തിയ അളവുകൾ പരിശോധിക്കുക.',
}

# wording review (Phase 18)
MESSAGES.update({
    'Keep every blank in curly brackets, such as {size}, exactly as in the English text.':
        '{size} പോലെ ബ്രാക്കറ്റിലുള്ള ഓരോ ഒഴിവും ഇംഗ്ലീഷിലുള്ളതുപോലെ തന്നെ വയ്ക്കുക.',
    'Keep the marked words (<b>…</b>) as in the English text.':
        'അടയാളപ്പെടുത്തിയ വാക്കുകൾ (<b>…</b>) ഇംഗ്ലീഷിലുള്ളതുപോലെ തന്നെ വയ്ക്കുക.',
    "That's the same as the wording now.":
        'ഇത് ഇപ്പോഴുള്ള വാക്കുകൾ തന്നെയാണ്.',
    'You can suggest wording only for your review languages.':
        'നിങ്ങളുടെ റിവ്യൂ ഭാഷകളിൽ മാത്രമേ വാക്കുകൾ നിർദ്ദേശിക്കാനാകൂ.',
    "This line isn't one of FitVerse's.":
        'ഈ വരി FitVerse-ന്റേതല്ല.',
})
