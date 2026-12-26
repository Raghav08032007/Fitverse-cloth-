"""Telugu shopper text. Merged into i18n.py; same keys and slots as the Tamil and Hindi text there."""

ZONES = {
    "chest": {"at": "ఛాతీ దగ్గర", "obj": "ఛాతీని"},
    "waist": {"at": "నడుము దగ్గర", "obj": "నడుమును"},
    "hip": {"at": "హిప్ దగ్గర", "obj": "హిప్‌ను"},
    "shoulder": {"at": "భుజాల దగ్గర", "obj": "భుజాలను"},
    "sleeve": {"name": "చేతి పొడవు", "obj": "చేతి పొడవును"},
    "inseam": {"name": "కాలి పొడవు", "obj": "కాలి పొడవును"},
}

FIT = {
    "all_good": "అన్నిచోట్లా సౌకర్యంగా ఉంది.",
    "snug": "{at} బిగుతు", "relaxed": "{at} వదులు",
    "short": "{name} తక్కువ", "long": "{name} ఎక్కువ",
    "join": ", ", "end": ".",
    "take_in": "{obj} {n} సెం.మీ. తగ్గించవచ్చు", "let_out": "{obj} {n} సెం.మీ. పెంచవచ్చు",
    "shorten": "{obj} {n} సెం.మీ. తగ్గించవచ్చు", "let_down": "{obj} {n} సెం.మీ. పెంచవచ్చు",
    "tailor": "దర్జీ సరిచేయగలరు: {steps}{allowance}.", "steps_join": ", ",
    "allowance": " (కుట్టులో అదనపు బట్ట ఉంటే)",
    "runs_small": "సుమారు {n} సెం.మీ. చిన్నగా", "runs_big": "సుమారు {n} సెం.మీ. పెద్దగా",
    "runs_short": "పొడవులో సుమారు {n} సెం.మీ. తక్కువగా", "runs_long": "పొడవులో సుమారు {n} సెం.మీ. ఎక్కువగా",
    "note": "కొన్నవారి ప్రకారం ఇది {parts} ఉంటుంది; దాన్ని లెక్కలోకి తీసుకున్నాము.", "parts_join": ", ",
}

SIDE_PREFIX = "పక్క ఫోటో: "

NOTE_NAMES = {"chest": "ఛాతీ", "waist": "నడుము", "hip": "హిప్", "hips": "హిప్", "neck": "మెడ", "thigh": "తొడ", "shoulder": "భుజాలు",
              "sleeve": "చేతి పొడవు", "torso": "శరీరం పొడవు", "inseam": "లోపలి కాలి పొడవు", "outseam": "బయటి కాలి పొడవు", "height": "ఎత్తు"}

# Same order as i18n.SCAN_NOTES
SCAN_NOTES = [
    "పక్క ఫోటో లేదు: లోతు అంచనా వేయబడింది, కాబట్టి చుట్టుకొలతలు తక్కువ ఖచ్చితంగా ఉన్నాయి.",
    "మీ చేతులు శరీరానికి దగ్గరగా ఉన్నందున, {list} కొలతలు చేతుల మధ్య నుండి తీసుకోబడ్డాయి. వీటిని సరిచూడండి, లేదా చేతులు కొంచెం దూరంగా ఉంచి మళ్ళీ స్కాన్ చేయండి.",
    "మీ కాళ్ళ మధ్య ఖాళీ కనిపించలేదు; లోపలి కాలి పొడవు వదిలేయబడింది.",
    "ఫోటోల మధ్య మీ {list} కొలతల్లో మార్పు వచ్చింది; వాటిని సరిచూడండి.",
    "ఫోటో నుండి మీ ఎత్తు {n} సెం.మీ. అని అంచనా వేయబడింది (సుమారు ±{m} సెం.మీ.). మరింత ఖచ్చితమైన సైజుల కోసం మీ అసలు ఎత్తు టైప్ చేయండి.",
    "మీ ఎత్తు {n} సెం.మీ. అని అంచనా వేయబడింది (సుమారు ±{m} సెం.మీ.). ప్రతి కొలత ఎత్తుపై ఆధారపడుతుంది, కాబట్టి సరైన సైజుల కోసం మీ అసలు ఎత్తు టైప్ చేయండి.",
]

RESET_EMAIL = (
    "మీ FitVerse పాస్‌వర్డ్ మార్చండి",
    "నమస్కారం {first},\n\nమీ FitVerse పాస్‌వర్డ్ మార్చమని ఎవరో (మీరేనని ఆశిస్తున్నాము) అడిగారు. "
    "కొత్తది ఎంచుకోవడానికి 30 నిమిషాల్లో ఈ లింక్ తెరవండి:\n\n{link}\n\n"
    "అది మీరు కాకపోతే, ఈ ఈమెయిల్‌ను పట్టించుకోకండి: మీ పాస్‌వర్డ్ మారదు.\n\nFitVerse",
)


# English message -> this language. Only messages a shopper can meet (see i18n.MESSAGES).
MESSAGES = {
    'Please check the highlighted fields.':
        'గుర్తించిన చోట్లను సరిచూడండి.',
    'This field is required.':
        'ఇది తప్పనిసరి.',
    'This is too short.':
        'ఇది చాలా చిన్నది.',
    'This is too long.':
        'ఇది చాలా పొడవైనది.',
    'Enter a valid email address.':
        'సరైన ఈమెయిల్ చిరునామా ఇవ్వండి.',
    'Too many attempts. Please wait a minute and try again.':
        'చాలాసార్లు ప్రయత్నించారు. ఒక నిమిషం ఆగి మళ్ళీ ప్రయత్నించండి.',
    'Something went wrong on our side. Please try again.':
        'మా వైపు ఏదో తప్పు జరిగింది. దయచేసి మళ్ళీ ప్రయత్నించండి.',
    'Please sign in to continue.':
        'కొనసాగడానికి సైన్ ఇన్ చేయండి.',
    'Not found.':
        'దొరకలేదు.',
    'Email or password is incorrect.':
        'ఈమెయిల్ లేదా పాస్\u200cవర్డ్ తప్పు.',
    'An account with this email already exists.':
        'ఈ ఈమెయిల్\u200cతో ఇప్పటికే ఒక ఖాతా ఉంది.',
    'This email is already registered. Try signing in.':
        'ఈ ఈమెయిల్ ఇప్పటికే నమోదైంది. సైన్ ఇన్ చేసి చూడండి.',
    "That password doesn't match.":
        'ఆ పాస్\u200cవర్డ్ సరిపోలలేదు.',
    'Wrong password.':
        'తప్పు పాస్\u200cవర్డ్.',
    "If that email has a FitVerse account, we've sent a link to reset the password.":
        'ఆ ఈమెయిల్\u200cకు FitVerse ఖాతా ఉంటే, పాస్\u200cవర్డ్ మార్చడానికి లింక్ పంపాము.',
    'This link has expired. Ask for a new one.':
        'ఈ లింక్ గడువు ముగిసింది. కొత్తది అడగండి.',
    "This link isn't valid. Ask for a new one.":
        'ఈ లింక్ సరైనది కాదు. కొత్తది అడగండి.',
    'This link has already been used. Ask for a new one.':
        'ఈ లింక్ ఇప్పటికే వాడబడింది. కొత్తది అడగండి.',
    'Use at least one letter and one number.':
        'కనీసం ఒక అక్షరం, ఒక అంకె వాడండి.',
    'Please accept the privacy promise to continue.':
        'కొనసాగడానికి గోప్యతా హామీని అంగీకరించండి.',
    'Please tell us your name.':
        'దయచేసి మీ పేరు చెప్పండి.',
    "Name can't contain hidden or control characters.":
        'పేరులో దాగిన లేదా నియంత్రణ అక్షరాలు ఉండకూడదు.',
    'The name needs 1 to 60 characters.':
        'పేరులో 1 నుండి 60 అక్షరాలు ఉండాలి.',
    'Please add both photos.':
        'రెండు ఫోటోలూ చేర్చండి.',
    'That photo is empty.':
        'ఆ ఫోటో ఖాళీగా ఉంది.',
    'Photos must be under 8 MB.':
        'ఫోటోలు 8 MB కంటే చిన్నవిగా ఉండాలి.',
    'Photos must be under 10 MB.':
        'ఫోటోలు 10 MB కంటే చిన్నవిగా ఉండాలి.',
    'Add a photo.':
        'ఒక ఫోటో చేర్చండి.',
    'Add a photo of your face.':
        'మీ ముఖం ఫోటో చేర్చండి.',
    "We couldn't open that photo.":
        'ఆ ఫోటో తెరవలేకపోయాము.',
    "The photo isn't valid.":
        'ఈ ఫోటో సరైనది కాదు.',
    "That file isn't a photo we can read. Use a JPEG or PNG.":
        'ఈ ఫైల్\u200cను మేము చదవలేకపోయాము. JPEG లేదా PNG ఫోటో వాడండి.',
    'Turn angles must be numbers.':
        'తిరిగిన కోణాలు సంఖ్యలుగా ఉండాలి.',
    'Each frame needs its turn angle.':
        'ప్రతి ఫ్రేమ్\u200cకు దాని తిరిగిన కోణం కావాలి.',
    'Scan or type your measurements first.':
        'ముందు మీ కొలతలు స్కాన్ చేయండి లేదా టైప్ చేయండి.',
    'Do a Body Scan first, so we know your measurements.':
        'మీ కొలతలు తెలియడానికి ముందు బాడీ స్కాన్ చేయండి.',
    'Product not found.':
        'ఉత్పత్తి దొరకలేదు.',
    "We couldn't find that product.":
        'ఆ ఉత్పత్తి దొరకలేదు.',
    'This product has no size chart yet.':
        'ఈ ఉత్పత్తికి ఇంకా సైజు చార్ట్ లేదు.',
    'That product has no size chart yet.':
        'ఆ ఉత్పత్తికి ఇంకా సైజు చార్ట్ లేదు.',
    'Your measurements and this size chart have nothing in common to compare.':
        'మీ కొలతలు, ఈ సైజు చార్ట్ మధ్య పోల్చడానికి ఉమ్మడి కొలత ఏదీ లేదు.',
    "This shop's FitVerse account is paused.":
        'ఈ దుకాణం FitVerse ఖాతా నిలిపివేయబడింది.',
    "This tag isn't linked to a product any more.":
        'ఈ ట్యాగ్ ఇప్పుడు ఏ ఉత్పత్తికీ లింక్ కాలేదు.',
    "Choose one of this product's sizes.":
        'ఈ ఉత్పత్తి సైజులలో ఒకటి ఎంచుకోండి.',
    'Fit Verified needs a green Fit Check for that size.':
        'ఫిట్ వెరిఫైడ్ కోసం ఆ సైజుకు ఆకుపచ్చ ఫిట్ చెక్ కావాలి.',
    'This size fits, but too close to its limits for us to guarantee it.':
        'ఈ సైజు సరిపోతుంది, కానీ హామీ ఇవ్వలేనంతగా దాని పరిమితులకు దగ్గరగా ఉంది.',
    "Some of your measurements are marked 'check this'. Confirm them in My Measurements first.":
        "మీ కొన్ని కొలతలు 'సరిచూడండి' అని గుర్తించబడ్డాయి. ముందు నా కొలతలులో వాటిని నిర్ధారించండి.",
    "We don't know that brand's sizes.":
        'ఆ బ్రాండ్ సైజులు మాకు తెలియవు.',
    "We don't know that size there. Pick one from the list.":
        'అక్కడ ఆ సైజు మాకు తెలియదు. జాబితా నుండి ఒకటి ఎంచుకోండి.',
    'Say which product or category to size.':
        'ఏ ఉత్పత్తికి లేదా ఏ రకానికి సైజు కావాలో చెప్పండి.',
    'Those two kinds of garment have no measurements in common.':
        'ఆ రెండు రకాల దుస్తులకు ఉమ్మడి కొలతలు లేవు.',
    'Pick a kind of garment from the list.':
        'జాబితా నుండి దుస్తుల రకం ఎంచుకోండి.',
    'Pick a standard size from the list.':
        'జాబితా నుండి ఒక ప్రామాణిక సైజు ఎంచుకోండి.',
    "That's 50 sizes already. Remove one first.":
        'ఇప్పటికే 50 సైజులు ఉన్నాయి. ముందు ఒకటి తీసివేయండి.',
    "Realistic try-on isn't running right now. Please try again later.":
        'అసలు లాంటి ట్రై-ఆన్ ఇప్పుడు పనిచేయడం లేదు. తర్వాత ప్రయత్నించండి.',
    'Realistic try-on is still starting up. Try again in a minute.':
        'అసలు లాంటి ట్రై-ఆన్ ఇంకా ప్రారంభమవుతోంది. ఒక నిమిషం తర్వాత ప్రయత్నించండి.',
    "Realistic try-on isn't available yet.":
        'అసలు లాంటి ట్రై-ఆన్ ఇంకా అందుబాటులో లేదు.',
    "We couldn't make a realistic picture from these photos.":
        'ఈ ఫోటోల నుండి అసలు లాంటి చిత్రం చేయలేకపోయాము.',
    "We couldn't start a realistic picture from these photos.":
        'ఈ ఫోటోల నుండి అసలు లాంటి చిత్రం ప్రారంభించలేకపోయాము.',
    "Realistic try-on isn't running right now.":
        'అసలు లాంటి ట్రై-ఆన్ ఇప్పుడు పనిచేయడం లేదు.',
    'No such try-on.':
        'అలాంటి ట్రై-ఆన్ లేదు.',
    'This try-on has expired.':
        'ఈ ట్రై-ఆన్ గడువు ముగిసింది.',
    "The 3D body isn't available yet.":
        '3D శరీరం ఇంకా అందుబాటులో లేదు.',
    'Lots of people are trying things on right now. Try again in a few seconds.':
        'ఇప్పుడు చాలా మంది ట్రై చేస్తున్నారు. కొన్ని సెకన్ల తర్వాత మళ్ళీ ప్రయత్నించండి.',
    "This Fit ID request isn't valid. Go back to the store and try again.":
        'ఈ ఫిట్ ఐడీ అభ్యర్థన సరైనది కాదు. దుకాణానికి తిరిగి వెళ్ళి మళ్ళీ ప్రయత్నించండి.',
    'That sign-in has expired. Go back to the store and try again.':
        'ఆ సైన్-ఇన్ గడువు ముగిసింది. దుకాణానికి తిరిగి వెళ్ళి మళ్ళీ ప్రయత్నించండి.',
    "That store isn't connected.":
        'ఆ దుకాణం కనెక్ట్ కాలేదు.',
    "We couldn't find a person in the photo. Stand in good light with your whole body in view.":
        'ఫోటోలో ఎవరూ కనిపించలేదు. మంచి వెలుతురులో, శరీరం మొత్తం కనిపించేలా నిలబడండి.',
    "We couldn't find a person in the photo.":
        'ఫోటోలో ఎవరూ కనిపించలేదు.',
    "We couldn't see your feet. Step back so your whole body, head to feet, is in the photo.":
        'మీ పాదాలు కనిపించలేదు. తల నుండి పాదం వరకు శరీరం మొత్తం ఫోటోలో వచ్చేలా వెనక్కి జరగండి.',
    'The top of your head is cut off. Step back or tilt the phone down a little.':
        'మీ తల పై భాగం కట్ అయింది. వెనక్కి జరగండి లేదా ఫోన్\u200cను కొంచెం కిందికి వంచండి.',
    'Your feet are cut off. Step back or tilt the phone up a little.':
        'మీ పాదాలు కట్ అయ్యాయి. వెనక్కి జరగండి లేదా ఫోన్\u200cను కొంచెం పైకి వంచండి.',
    "We couldn't see your shoulders and hips clearly. Stand facing the camera in fitted clothes.":
        'మీ భుజాలు, హిప్ స్పష్టంగా కనిపించలేదు. బిగుతైన దుస్తుల్లో కెమెరా వైపు చూస్తూ నిలబడండి.',
    'Please stand upright, facing the camera.':
        'కెమెరా వైపు చూస్తూ నిటారుగా నిలబడండి.',
    'Keep your arms slightly away from your body so we can see your waist and hips.':
        'మీ నడుము, హిప్ కనిపించేలా చేతులను శరీరం నుండి కొంచెం దూరంగా ఉంచండి.',
    'The second photo should be from the side. Turn 90° and try again.':
        'రెండవ ఫోటో పక్క నుండి ఉండాలి. 90° తిరిగి మళ్ళీ ప్రయత్నించండి.',
    "We couldn't see your face to estimate your height. Please type your height.":
        'మీ ఎత్తు అంచనా వేయడానికి మీ ముఖం కనిపించలేదు. దయచేసి మీ ఎత్తు టైప్ చేయండి.',
    "We couldn't see your eyes clearly enough to estimate your height. Please type your height.":
        'మీ ఎత్తు అంచనా వేసేంత స్పష్టంగా మీ కళ్ళు కనిపించలేదు. దయచేసి మీ ఎత్తు టైప్ చేయండి.',
    "You're too far away for us to estimate your height from the photo. Please type your height.":
        'ఫోటో నుండి మీ ఎత్తు అంచనా వేయలేనంత దూరంలో ఉన్నారు. దయచేసి మీ ఎత్తు టైప్ చేయండి.',
    "We couldn't estimate a believable height from this photo. Please type your height.":
        'ఈ ఫోటో నుండి నమ్మదగిన ఎత్తు అంచనా వేయలేకపోయాము. దయచేసి మీ ఎత్తు టైప్ చేయండి.',
    "We didn't get enough clear views of you turning. Stand back so your whole body is in view, and turn slowly all the way round.":
        'మీరు తిరుగుతున్నప్పుడు తగినన్ని స్పష్టమైన దృశ్యాలు రాలేదు. శరీరం మొత్తం కనిపించేలా వెనక్కి నిలబడి, నెమ్మదిగా పూర్తిగా ఒక చుట్టు తిరగండి.',
    'Part of the turn was missed. Turn slowly, a full circle, and keep your arms out.':
        'తిరగడంలో కొంత భాగం తప్పిపోయింది. చేతులు చాపి, నెమ్మదిగా పూర్తి చుట్టు తిరగండి.',
    "We couldn't measure your body from the turn. Keep your arms out to the sides, at shoulder height, and turn slowly.":
        'తిరగడం నుండి మీ శరీరాన్ని కొలవలేకపోయాము. చేతులను భుజాల ఎత్తులో పక్కలకు చాపి, నెమ్మదిగా తిరగండి.',
    'This photo is missing.':
        'ఈ ఫోటో లేదు.',
    'This photo is too large.':
        'ఈ ఫోటో చాలా పెద్దది.',
    'This photo is empty.':
        'ఈ ఫోటో ఖాళీగా ఉంది.',
    'Please check the highlighted measurements.':
        'గుర్తించిన కొలతలను సరిచూడండి.',
}

# wording review (Phase 18)
MESSAGES.update({
    'Keep every blank in curly brackets, such as {size}, exactly as in the English text.':
        '{size} లాంటి బ్రాకెట్లలోని ప్రతి ఖాళీని ఇంగ్లీష్\u200cలో ఉన్నట్టే ఉంచండి.',
    'Keep the marked words (<b>…</b>) as in the English text.':
        'గుర్తించిన పదాలను (<b>…</b>) ఇంగ్లీష్\u200cలో ఉన్నట్టే ఉంచండి.',
    "That's the same as the wording now.":
        'ఇది ఇప్పుడున్న పదాలలాగే ఉంది.',
    'You can suggest wording only for your review languages.':
        'మీ సమీక్ష భాషల్లో మాత్రమే మీరు పదాలను సూచించగలరు.',
    "This line isn't one of FitVerse's.":
        'ఈ వాక్యం FitVerseలోనిది కాదు.',
})
