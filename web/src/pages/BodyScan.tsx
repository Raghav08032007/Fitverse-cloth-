import { AnimatePresence, motion } from 'motion/react'
import { Camera, Check, ImageUp, RefreshCw, Ruler, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowButton } from '../components/buttons/ArrowButton'
import { DepthButton } from '../components/buttons/DepthButton'
import { Field } from '../components/Field'
import { SizeGuide } from '../components/SizeGuide'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { api, ApiError, MEASURE_LABEL, type MeasureKey, type Profile } from '../lib/api'
import { checkFrame, firstProblem, Stillness, type Check as CheckT, type View } from '../lib/captureChecks'
import { cn } from '../lib/cn'
import { FacingTracker } from '../lib/facing'
import { loadPose } from '../lib/pose'
import { grabFrame, speak, useCamera } from '../lib/useCamera'
import { useCommon, useT, words } from '../lib/i18n'
import { useMeasureText } from '../lib/measureWords'

const W = words({
  en: {
    'check.person': 'In view', 'check.whole': 'Head to feet', 'check.distance': 'Distance', 'check.centre': 'Centred', 'check.upright': 'Standing straight',
    'check.facing': 'Facing', 'check.arms': 'Arms away', 'check.tpose': 'Arms out', 'check.still': 'Still',
    startingCam: 'Starting camera', starting: 'Starting the camera…', denied: 'Camera permission is off.', noCamera: "We couldn't open a camera.",
    allow: "Allow the camera in your browser's address bar and reload, or upload two photos instead.", uploadInstead: 'Upload photos instead',
    views: '{got} of {total} views captured', wholeBody: 'Whole body, head to feet', frontPhoto: 'Front photo', sidePhoto: 'Side photo',
    needFront: 'Add at least the front photo.', measureMe: 'Measure me', noSide: 'Without a side photo, chest, waist and hips are estimated and marked "check this".',
    'height.too_far_for_height': "You were too far from the camera for us to estimate your height. Type it below and we'll finish measuring.",
    'height.face_hidden': "We couldn't see your face clearly enough to estimate your height. Type it below and we'll finish measuring.",
    'height.height_unclear': "We couldn't estimate a believable height from the photos. Type it below and we'll finish measuring.",
    heightRange: 'Enter your height in centimetres, between 90 and 230, or leave it empty.', savedToast: 'Measurements saved',
    heightRangeNeeded: 'Enter your height in centimetres, between 90 and 230.',
    'title.height': 'Body Scan', 'title.turn': '360° Body Scan', 'title.front': 'Front photo', 'title.side': 'Side photo', 'title.upload': 'Upload two photos',
    'title.measuring': 'Measuring…', 'title.done': 'Your measurements', 'title.error': "Let's try that again",
    'lead.height': 'A slow turn in front of the camera, about a minute. Photos are deleted after measuring.',
    'lead.turn': 'Arms out to the sides at shoulder height, then turn slowly all the way round.',
    'lead.front': 'Stand in the outline facing the camera, arms a little away. It shoots by itself.', 'lead.side': 'Now turn to your side, arms relaxed.',
    'lead.upload': 'A friend can take them: whole body, fitted clothes, plain background.', 'lead.measuring': 'Finding your shoulders, chest, waist and hips.',
    'lead.done': 'Saved to your profile. Check them, and correct anything that looks off.', 'lead.error': '',
    kicker: 'Body Scan', heightLabel: 'Your height in cm (optional)',
    heightHint: "Every measurement scales with your height, so typing it matters most. Don't know it? Leave it empty and we'll estimate it (about ±10 cm).",
    voice: 'Voice guide', on: 'On', off: 'Off', start360: 'Start 360° scan (most accurate)', quick: 'Quick scan: two photos',
    why360: 'The 360° scan sees your real shape from every side: about 1 cm error on chest, waist and hips in our tests, against about 5 cm for two photos.',
    tape: 'I have tape measurements', measuring: 'Measuring', heightRetry: 'Your height in cm', retryHint: "We'll measure the photos you just took again. No need to scan again.",
    withHeight: 'Measure with my height', scanInstead: 'Scan again instead', again360: 'Try the 360° scan again', twoInstead: 'Use two photos instead',
    checkThis: 'Check this', review: 'Review and edit', tryOn: 'Try clothes on', deleted: 'Your photos have been deleted.', scanAgain: 'Scan again',
  },
  ta: {
    'check.person': 'தெரிகிறீர்கள்', 'check.whole': 'தலை முதல் பாதம்', 'check.distance': 'தூரம்', 'check.centre': 'நடுவில்', 'check.upright': 'நேராக',
    'check.facing': 'திசை', 'check.arms': 'கைகள் விலகி', 'check.tpose': 'கைகள் விரிந்து', 'check.still': 'அசையாமல்',
    startingCam: 'கேமரா தொடங்குகிறது', starting: 'கேமராவைத் தொடங்குகிறது…', denied: 'கேமரா அனுமதி முடக்கப்பட்டுள்ளது.', noCamera: 'கேமராவைத் திறக்க முடியவில்லை.',
    allow: 'உலாவியின் முகவரிப் பட்டியில் கேமராவை அனுமதித்து மீண்டும் ஏற்றுங்கள், அல்லது இரண்டு படங்களைப் பதிவேற்றுங்கள்.', uploadInstead: 'படங்களைப் பதிவேற்று',
    views: '{total}-இல் {got} காட்சிகள் எடுக்கப்பட்டன', wholeBody: 'முழு உடல், தலை முதல் பாதம் வரை', frontPhoto: 'முன்பக்கப் படம்', sidePhoto: 'பக்கவாட்டுப் படம்',
    needFront: 'குறைந்தது முன்பக்கப் படத்தையாவது சேர்க்கவும்.', measureMe: 'என்னை அள', noSide: 'பக்கவாட்டுப் படம் இல்லையென்றால், மார்பு, இடுப்பு, ஹிப் கணிக்கப்பட்டு "சரிபார்க்கவும்" எனக் குறிக்கப்படும்.',
    'height.too_far_for_height': 'உங்கள் உயரத்தைக் கணிக்க முடியாத அளவுக்குக் கேமராவிலிருந்து தொலைவில் இருந்தீர்கள். கீழே தட்டச்சு செய்யுங்கள், அளவெடுப்பை முடிக்கிறோம்.',
    'height.face_hidden': 'உயரத்தைக் கணிக்கும் அளவுக்கு உங்கள் முகம் தெளிவாகத் தெரியவில்லை. கீழே தட்டச்சு செய்யுங்கள், அளவெடுப்பை முடிக்கிறோம்.',
    'height.height_unclear': 'படங்களிலிருந்து நம்பத்தகுந்த உயரத்தைக் கணிக்க முடியவில்லை. கீழே தட்டச்சு செய்யுங்கள், அளவெடுப்பை முடிக்கிறோம்.',
    heightRange: 'உங்கள் உயரத்தை 90 முதல் 230 செ.மீ.க்குள் உள்ளிடுங்கள், அல்லது காலியாக விடுங்கள்.', savedToast: 'அளவுகள் சேமிக்கப்பட்டன',
    heightRangeNeeded: 'உங்கள் உயரத்தை 90 முதல் 230 செ.மீ.க்குள் உள்ளிடுங்கள்.',
    'title.height': 'பாடி ஸ்கேன்', 'title.turn': '360° பாடி ஸ்கேன்', 'title.front': 'முன்பக்கப் படம்', 'title.side': 'பக்கவாட்டுப் படம்', 'title.upload': 'இரண்டு படங்களைப் பதிவேற்றுங்கள்',
    'title.measuring': 'அளக்கிறது…', 'title.done': 'உங்கள் அளவுகள்', 'title.error': 'மீண்டும் முயல்வோம்',
    'lead.height': 'கேமராவின் முன் மெதுவாக ஒரு சுற்று, சுமார் ஒரு நிமிடம். அளவெடுத்ததும் படங்கள் நீக்கப்படும்.',
    'lead.turn': 'கைகளைத் தோள் உயரத்தில் பக்கவாட்டில் விரித்து, பிறகு மெதுவாக முழுவதும் சுற்றுங்கள்.',
    'lead.front': 'கேமராவைப் பார்த்தபடி கோட்டுக்குள் நில்லுங்கள், கைகள் சற்று விலகி. அதுவே படம் எடுக்கும்.', 'lead.side': 'இப்போது பக்கவாட்டில் திரும்புங்கள், கைகள் தளர்வாக.',
    'lead.upload': 'ஒரு நண்பர் எடுக்கலாம்: முழு உடல், உடலோடு ஒட்டிய ஆடை, வெற்றுப் பின்னணி.', 'lead.measuring': 'உங்கள் தோள், மார்பு, இடுப்பு, ஹிப்பைக் கண்டறிகிறது.',
    'lead.done': 'உங்கள் சுயவிவரத்தில் சேமிக்கப்பட்டது. சரிபாருங்கள், தவறாகத் தெரிவதைத் திருத்துங்கள்.', 'lead.error': '',
    kicker: 'பாடி ஸ்கேன்', heightLabel: 'உங்கள் உயரம் செ.மீ.-இல் (விருப்பம்)',
    heightHint: 'ஒவ்வோர் அளவும் உங்கள் உயரத்தைப் பொறுத்தது, அதனால் அதை உள்ளிடுவதே முக்கியம். தெரியாதா? காலியாக விடுங்கள், நாங்கள் கணிக்கிறோம் (சுமார் ±10 செ.மீ.).',
    voice: 'குரல் வழிகாட்டி', on: 'இயக்கத்தில்', off: 'அணைவில்', start360: '360° ஸ்கேன் தொடங்கு (மிகத் துல்லியம்)', quick: 'விரைவு ஸ்கேன்: இரண்டு படங்கள்',
    why360: '360° ஸ்கேன் உங்கள் உண்மையான வடிவத்தை எல்லாப் பக்கத்திலிருந்தும் பார்க்கிறது: எங்கள் சோதனைகளில் மார்பு, இடுப்பு, ஹிப்பில் சுமார் 1 செ.மீ. பிழை; இரண்டு படங்களுக்குச் சுமார் 5 செ.மீ.',
    tape: 'என்னிடம் டேப் அளவுகள் உள்ளன', measuring: 'அளக்கிறது', heightRetry: 'உங்கள் உயரம் செ.மீ.-இல்', retryHint: 'இப்போது எடுத்த படங்களையே மீண்டும் அளப்போம். மறுபடி ஸ்கேன் தேவையில்லை.',
    withHeight: 'என் உயரத்துடன் அள', scanInstead: 'பதிலாக மீண்டும் ஸ்கேன் செய்', again360: '360° ஸ்கேனை மீண்டும் முயல்க', twoInstead: 'பதிலாக இரண்டு படங்கள்',
    checkThis: 'சரிபார்க்கவும்', review: 'சரிபார்த்துத் திருத்து', tryOn: 'ஆடைகளை அணிந்து பார்', deleted: 'உங்கள் படங்கள் நீக்கப்பட்டன.', scanAgain: 'மீண்டும் ஸ்கேன் செய்',
  },
  hi: {
    'check.person': 'दिख रहे हैं', 'check.whole': 'सिर से पैर', 'check.distance': 'दूरी', 'check.centre': 'बीच में', 'check.upright': 'सीधे खड़े',
    'check.facing': 'दिशा', 'check.arms': 'हाथ दूर', 'check.tpose': 'हाथ फैले', 'check.still': 'स्थिर',
    startingCam: 'कैमरा शुरू हो रहा है', starting: 'कैमरा शुरू हो रहा है…', denied: 'कैमरे की अनुमति बंद है।', noCamera: 'कैमरा नहीं खुल पाया।',
    allow: 'ब्राउज़र के एड्रेस बार में कैमरे की अनुमति दें और पेज दोबारा लोड करें, या दो फ़ोटो अपलोड करें।', uploadInstead: 'फ़ोटो अपलोड करें',
    views: '{total} में से {got} दृश्य लिए गए', wholeBody: 'पूरा शरीर, सिर से पैर तक', frontPhoto: 'सामने की फ़ोटो', sidePhoto: 'साइड फ़ोटो',
    needFront: 'कम से कम सामने की फ़ोटो जोड़ें।', measureMe: 'मुझे नापें', noSide: 'साइड फ़ोटो के बिना छाती, कमर और कूल्हों का अंदाज़ा लगाया जाता है और "जाँच लें" लिखा जाता है।',
    'height.too_far_for_height': 'आप कैमरे से इतनी दूर थे कि आपकी लंबाई का अंदाज़ा नहीं लग पाया। नीचे लिखें, हम नाप पूरा कर देंगे।',
    'height.face_hidden': 'लंबाई का अंदाज़ा लगाने लायक आपका चेहरा साफ़ नहीं दिखा। नीचे लिखें, हम नाप पूरा कर देंगे।',
    'height.height_unclear': 'फ़ोटो से सही लगने वाली लंबाई का अंदाज़ा नहीं लग पाया। नीचे लिखें, हम नाप पूरा कर देंगे।',
    heightRange: 'अपनी लंबाई सेंटीमीटर में लिखें, 90 से 230 के बीच, या खाली छोड़ दें।', savedToast: 'नाप सेव हो गए',
    heightRangeNeeded: 'अपनी लंबाई सेंटीमीटर में लिखें, 90 से 230 के बीच।',
    'title.height': 'बॉडी स्कैन', 'title.turn': '360° बॉडी स्कैन', 'title.front': 'सामने की फ़ोटो', 'title.side': 'साइड फ़ोटो', 'title.upload': 'दो फ़ोटो अपलोड करें',
    'title.measuring': 'नाप लिया जा रहा है…', 'title.done': 'आपके नाप', 'title.error': 'चलिए फिर से कोशिश करते हैं',
    'lead.height': 'कैमरे के सामने धीरे-धीरे एक चक्कर, लगभग एक मिनट। नाप के बाद फ़ोटो मिटा दी जाती हैं।',
    'lead.turn': 'हाथ कंधे की ऊँचाई पर बगल में फैलाएँ, फिर धीरे-धीरे पूरा घूमें।',
    'lead.front': 'कैमरे की ओर मुँह करके आउटलाइन में खड़े हों, हाथ थोड़े दूर। फ़ोटो अपने-आप खिंचेगी।', 'lead.side': 'अब बगल की ओर घूमें, हाथ ढीले रखें।',
    'lead.upload': 'कोई दोस्त खींच सकता है: पूरा शरीर, फ़िट कपड़े, सादी पृष्ठभूमि।', 'lead.measuring': 'आपके कंधे, छाती, कमर और कूल्हे ढूँढे जा रहे हैं।',
    'lead.done': 'आपकी प्रोफ़ाइल में सेव हो गए। इन्हें जाँचें, और जो गलत लगे उसे सुधारें।', 'lead.error': '',
    kicker: 'बॉडी स्कैन', heightLabel: 'आपकी लंबाई सेमी में (ज़रूरी नहीं)',
    heightHint: 'हर नाप आपकी लंबाई के हिसाब से बदलता है, इसलिए इसे लिखना सबसे ज़रूरी है। पता नहीं? खाली छोड़ें, हम अंदाज़ा लगा लेंगे (लगभग ±10 सेमी)।',
    voice: 'आवाज़ से मार्गदर्शन', on: 'चालू', off: 'बंद', start360: '360° स्कैन शुरू करें (सबसे सटीक)', quick: 'जल्दी स्कैन: दो फ़ोटो',
    why360: '360° स्कैन हर तरफ़ से आपका असली आकार देखता है: हमारे परीक्षणों में छाती, कमर और कूल्हों पर लगभग 1 सेमी की गलती, जबकि दो फ़ोटो में लगभग 5 सेमी।',
    tape: 'मेरे पास फ़ीते से लिए नाप हैं', measuring: 'नाप लिया जा रहा है', heightRetry: 'आपकी लंबाई सेमी में', retryHint: 'हम अभी खींची गई फ़ोटो को ही फिर से नापेंगे। दोबारा स्कैन की ज़रूरत नहीं।',
    withHeight: 'मेरी लंबाई के साथ नापें', scanInstead: 'इसके बजाय फिर से स्कैन करें', again360: '360° स्कैन फिर से करें', twoInstead: 'इसके बजाय दो फ़ोटो',
    checkThis: 'जाँच लें', review: 'जाँचें और बदलें', tryOn: 'कपड़े पहनकर देखें', deleted: 'आपकी फ़ोटो मिटा दी गई हैं।', scanAgain: 'फिर से स्कैन करें',
  },
  te: {
    'check.person': 'కనిపిస్తున్నారు', 'check.whole': 'తల నుండి పాదం', 'check.distance': 'దూరం', 'check.centre': 'మధ్యలో', 'check.upright': 'నిటారుగా',
    'check.facing': 'ఎదురుగా', 'check.arms': 'చేతులు దూరంగా', 'check.tpose': 'చేతులు చాపి', 'check.still': 'కదలకుండా',
    startingCam: 'కెమెరా ప్రారంభమవుతోంది', starting: 'కెమెరా ప్రారంభిస్తోంది…', denied: 'కెమెరా అనుమతి ఆఫ్‌లో ఉంది.', noCamera: 'కెమెరా తెరవలేకపోయాము.',
    allow: 'మీ బ్రౌజర్ అడ్రస్ బార్‌లో కెమెరాను అనుమతించి రీలోడ్ చేయండి, లేదా బదులుగా రెండు ఫోటోలు అప్‌లోడ్ చేయండి.', uploadInstead: 'బదులుగా ఫోటోలు అప్‌లోడ్ చేయండి',
    views: '{total}లో {got} దృశ్యాలు తీశాము', wholeBody: 'శరీరం మొత్తం, తల నుండి పాదం వరకు', frontPhoto: 'ముందు ఫోటో', sidePhoto: 'పక్క ఫోటో',
    needFront: 'కనీసం ముందు ఫోటో చేర్చండి.', measureMe: 'నన్ను కొలవండి', noSide: 'పక్క ఫోటో లేకపోతే, ఛాతీ, నడుము, హిప్ అంచనా వేయబడి "సరిచూడండి" అని గుర్తించబడతాయి.',
    'height.too_far_for_height': 'మీ ఎత్తు అంచనా వేయలేనంత దూరంలో ఉన్నారు. కింద టైప్ చేయండి, మేము కొలవడం పూర్తి చేస్తాము.',
    'height.face_hidden': 'మీ ఎత్తు అంచనా వేసేంత స్పష్టంగా మీ ముఖం కనిపించలేదు. కింద టైప్ చేయండి, మేము కొలవడం పూర్తి చేస్తాము.',
    'height.height_unclear': 'ఫోటోల నుండి నమ్మదగిన ఎత్తు అంచనా వేయలేకపోయాము. కింద టైప్ చేయండి, మేము కొలవడం పూర్తి చేస్తాము.',
    heightRange: 'మీ ఎత్తును సెంటీమీటర్లలో, 90 నుండి 230 మధ్య ఇవ్వండి, లేదా ఖాళీగా వదిలేయండి.', savedToast: 'కొలతలు సేవ్ అయ్యాయి',
    heightRangeNeeded: 'మీ ఎత్తును సెంటీమీటర్లలో, 90 నుండి 230 మధ్య ఇవ్వండి.',
    'title.height': 'బాడీ స్కాన్', 'title.turn': '360° బాడీ స్కాన్', 'title.front': 'ముందు ఫోటో', 'title.side': 'పక్క ఫోటో', 'title.upload': 'రెండు ఫోటోలు అప్‌లోడ్ చేయండి',
    'title.measuring': 'కొలుస్తోంది…', 'title.done': 'మీ కొలతలు', 'title.error': 'మళ్ళీ ప్రయత్నిద్దాం',
    'lead.height': 'కెమెరా ముందు నెమ్మదిగా ఒక చుట్టు, సుమారు ఒక నిమిషం. కొలిచిన తర్వాత ఫోటోలు తొలగించబడతాయి.',
    'lead.turn': 'చేతులను భుజాల ఎత్తులో పక్కలకు చాపి, నెమ్మదిగా పూర్తిగా ఒక చుట్టు తిరగండి.',
    'lead.front': 'కెమెరా వైపు చూస్తూ గీతలో నిలబడండి, చేతులు కొంచెం దూరంగా. అదే ఫోటో తీస్తుంది.', 'lead.side': 'ఇప్పుడు పక్కకు తిరగండి, చేతులు వదులుగా.',
    'lead.upload': 'స్నేహితులు తీయవచ్చు: శరీరం మొత్తం, బిగుతైన దుస్తులు, సాదా నేపథ్యం.', 'lead.measuring': 'మీ భుజాలు, ఛాతీ, నడుము, హిప్ కనుగొంటున్నాము.',
    'lead.done': 'మీ ప్రొఫైల్‌లో సేవ్ అయ్యాయి. వాటిని చూసి, తప్పుగా అనిపించేవి సరిచేయండి.', 'lead.error': '',
    kicker: 'బాడీ స్కాన్', heightLabel: 'మీ ఎత్తు సెం.మీ.లలో (ఐచ్ఛికం)',
    heightHint: 'ప్రతి కొలత మీ ఎత్తుపై ఆధారపడుతుంది, కాబట్టి దాన్ని టైప్ చేయడం చాలా ముఖ్యం. తెలియదా? ఖాళీగా వదిలేయండి, మేము అంచనా వేస్తాము (సుమారు ±10 సెం.మీ.).',
    voice: 'వాయిస్ గైడ్', on: 'ఆన్', off: 'ఆఫ్', start360: '360° స్కాన్ ప్రారంభించండి (అత్యంత ఖచ్చితం)', quick: 'త్వరిత స్కాన్: రెండు ఫోటోలు',
    why360: '360° స్కాన్ ప్రతి వైపు నుండి మీ అసలు ఆకారం చూస్తుంది: మా పరీక్షల్లో ఛాతీ, నడుము, హిప్‌పై సుమారు 1 సెం.మీ. తేడా, రెండు ఫోటోలతో సుమారు 5 సెం.మీ.',
    tape: 'నా దగ్గర టేప్ కొలతలు ఉన్నాయి', measuring: 'కొలుస్తోంది', heightRetry: 'మీ ఎత్తు సెం.మీ.లలో', retryHint: 'మీరు ఇప్పుడే తీసిన ఫోటోలనే మళ్ళీ కొలుస్తాము. మళ్ళీ స్కాన్ అక్కర్లేదు.',
    withHeight: 'నా ఎత్తుతో కొలవండి', scanInstead: 'బదులుగా మళ్ళీ స్కాన్ చేయండి', again360: '360° స్కాన్ మళ్ళీ ప్రయత్నించండి', twoInstead: 'బదులుగా రెండు ఫోటోలు వాడండి',
    checkThis: 'సరిచూడండి', review: 'చూసి మార్చండి', tryOn: 'దుస్తులు ట్రై చేయండి', deleted: 'మీ ఫోటోలు తొలగించబడ్డాయి.', scanAgain: 'మళ్ళీ స్కాన్ చేయండి',
  },
  kn: {
    'check.person': 'ಕಾಣುತ್ತಿದ್ದೀರಿ', 'check.whole': 'ತಲೆಯಿಂದ ಪಾದ', 'check.distance': 'ದೂರ', 'check.centre': 'ಮಧ್ಯದಲ್ಲಿ', 'check.upright': 'ನೇರವಾಗಿ',
    'check.facing': 'ಎದುರಾಗಿ', 'check.arms': 'ಕೈಗಳು ದೂರ', 'check.tpose': 'ಕೈ ಚಾಚಿ', 'check.still': 'ಅಲುಗಾಡದೆ',
    startingCam: 'ಕ್ಯಾಮೆರಾ ಶುರುವಾಗುತ್ತಿದೆ', starting: 'ಕ್ಯಾಮೆರಾ ಶುರು ಮಾಡುತ್ತಿದೆ…', denied: 'ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ಆಫ್ ಆಗಿದೆ.', noCamera: 'ಕ್ಯಾಮೆರಾ ತೆರೆಯಲಾಗಲಿಲ್ಲ.',
    allow: 'ನಿಮ್ಮ ಬ್ರೌಸರ್‌ನ ಅಡ್ರೆಸ್ ಬಾರ್‌ನಲ್ಲಿ ಕ್ಯಾಮೆರಾ ಅನುಮತಿಸಿ ರೀಲೋಡ್ ಮಾಡಿ, ಅಥವಾ ಬದಲಿಗೆ ಎರಡು ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.', uploadInstead: 'ಬದಲಿಗೆ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ',
    views: '{total}ರಲ್ಲಿ {got} ನೋಟಗಳು ಸೆರೆಯಾಗಿವೆ', wholeBody: 'ಇಡೀ ದೇಹ, ತಲೆಯಿಂದ ಪಾದದವರೆಗೆ', frontPhoto: 'ಮುಂಭಾಗದ ಫೋಟೋ', sidePhoto: 'ಪಕ್ಕದ ಫೋಟೋ',
    needFront: 'ಕನಿಷ್ಠ ಮುಂಭಾಗದ ಫೋಟೋ ಸೇರಿಸಿ.', measureMe: 'ನನ್ನನ್ನು ಅಳೆಯಿರಿ', noSide: 'ಪಕ್ಕದ ಫೋಟೋ ಇಲ್ಲದಿದ್ದರೆ, ಎದೆ, ಸೊಂಟ ಮತ್ತು ಹಿಪ್ ಅಂದಾಜಿಸಿ "ಪರಿಶೀಲಿಸಿ" ಎಂದು ಗುರುತಿಸಲಾಗುತ್ತದೆ.',
    'height.too_far_for_height': 'ನಿಮ್ಮ ಎತ್ತರ ಅಂದಾಜಿಸಲಾಗದಷ್ಟು ದೂರದಲ್ಲಿದ್ದಿರಿ. ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ, ನಾವು ಅಳತೆ ಮುಗಿಸುತ್ತೇವೆ.',
    'height.face_hidden': 'ನಿಮ್ಮ ಎತ್ತರ ಅಂದಾಜಿಸುವಷ್ಟು ಸ್ಪಷ್ಟವಾಗಿ ಮುಖ ಕಾಣಲಿಲ್ಲ. ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ, ನಾವು ಅಳತೆ ಮುಗಿಸುತ್ತೇವೆ.',
    'height.height_unclear': 'ಫೋಟೋಗಳಿಂದ ನಂಬಲರ್ಹ ಎತ್ತರ ಅಂದಾಜಿಸಲಾಗಲಿಲ್ಲ. ಕೆಳಗೆ ಟೈಪ್ ಮಾಡಿ, ನಾವು ಅಳತೆ ಮುಗಿಸುತ್ತೇವೆ.',
    heightRange: 'ನಿಮ್ಮ ಎತ್ತರವನ್ನು ಸೆಂಟಿಮೀಟರ್‌ಗಳಲ್ಲಿ, 90 ರಿಂದ 230 ರ ನಡುವೆ ನಮೂದಿಸಿ, ಅಥವಾ ಖಾಲಿ ಬಿಡಿ.', savedToast: 'ಅಳತೆಗಳನ್ನು ಉಳಿಸಲಾಗಿದೆ',
    heightRangeNeeded: 'ನಿಮ್ಮ ಎತ್ತರವನ್ನು ಸೆಂಟಿಮೀಟರ್‌ಗಳಲ್ಲಿ, 90 ರಿಂದ 230 ರ ನಡುವೆ ನಮೂದಿಸಿ.',
    'title.height': 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್', 'title.turn': '360° ಬಾಡಿ ಸ್ಕ್ಯಾನ್', 'title.front': 'ಮುಂಭಾಗದ ಫೋಟೋ', 'title.side': 'ಪಕ್ಕದ ಫೋಟೋ', 'title.upload': 'ಎರಡು ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ',
    'title.measuring': 'ಅಳೆಯುತ್ತಿದೆ…', 'title.done': 'ನಿಮ್ಮ ಅಳತೆಗಳು', 'title.error': 'ಮತ್ತೊಮ್ಮೆ ಪ್ರಯತ್ನಿಸೋಣ',
    'lead.height': 'ಕ್ಯಾಮೆರಾ ಮುಂದೆ ನಿಧಾನವಾಗಿ ಒಂದು ಸುತ್ತು, ಸುಮಾರು ಒಂದು ನಿಮಿಷ. ಅಳತೆಯ ನಂತರ ಫೋಟೋಗಳನ್ನು ಅಳಿಸಲಾಗುತ್ತದೆ.',
    'lead.turn': 'ಕೈಗಳನ್ನು ಭುಜದ ಎತ್ತರದಲ್ಲಿ ಪಕ್ಕಕ್ಕೆ ಚಾಚಿ, ನಿಧಾನವಾಗಿ ಪೂರ್ತಿ ಒಂದು ಸುತ್ತು ತಿರುಗಿ.',
    'lead.front': 'ಕ್ಯಾಮೆರಾ ಕಡೆ ನೋಡುತ್ತಾ ಗೆರೆಯೊಳಗೆ ನಿಲ್ಲಿ, ಕೈಗಳು ಸ್ವಲ್ಪ ದೂರ. ಅದೇ ಫೋಟೋ ತೆಗೆಯುತ್ತದೆ.', 'lead.side': 'ಈಗ ಪಕ್ಕಕ್ಕೆ ತಿರುಗಿ, ಕೈಗಳು ಸಡಿಲವಾಗಿ.',
    'lead.upload': 'ಸ್ನೇಹಿತರು ತೆಗೆಯಬಹುದು: ಇಡೀ ದೇಹ, ಮೈಗೆ ಹೊಂದುವ ಉಡುಪು, ಸರಳ ಹಿನ್ನೆಲೆ.', 'lead.measuring': 'ನಿಮ್ಮ ಭುಜ, ಎದೆ, ಸೊಂಟ ಮತ್ತು ಹಿಪ್ ಹುಡುಕುತ್ತಿದ್ದೇವೆ.',
    'lead.done': 'ನಿಮ್ಮ ಪ್ರೊಫೈಲ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ. ಅವನ್ನು ನೋಡಿ, ತಪ್ಪೆನಿಸುವುದನ್ನು ಸರಿಪಡಿಸಿ.', 'lead.error': '',
    kicker: 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್', heightLabel: 'ನಿಮ್ಮ ಎತ್ತರ ಸೆಂ.ಮೀ.ಗಳಲ್ಲಿ (ಐಚ್ಛಿಕ)',
    heightHint: 'ಪ್ರತಿ ಅಳತೆಯೂ ನಿಮ್ಮ ಎತ್ತರವನ್ನು ಅವಲಂಬಿಸಿದೆ, ಹಾಗಾಗಿ ಅದನ್ನು ಟೈಪ್ ಮಾಡುವುದು ಅತಿ ಮುಖ್ಯ. ಗೊತ್ತಿಲ್ಲವೇ? ಖಾಲಿ ಬಿಡಿ, ನಾವು ಅಂದಾಜಿಸುತ್ತೇವೆ (ಸುಮಾರು ±10 ಸೆಂ.ಮೀ.).',
    voice: 'ಧ್ವನಿ ಮಾರ್ಗದರ್ಶಿ', on: 'ಆನ್', off: 'ಆಫ್', start360: '360° ಸ್ಕ್ಯಾನ್ ಶುರು ಮಾಡಿ (ಅತ್ಯಂತ ನಿಖರ)', quick: 'ತ್ವರಿತ ಸ್ಕ್ಯಾನ್: ಎರಡು ಫೋಟೋ',
    why360: '360° ಸ್ಕ್ಯಾನ್ ಪ್ರತಿ ಕಡೆಯಿಂದ ನಿಮ್ಮ ನಿಜವಾದ ಆಕಾರ ನೋಡುತ್ತದೆ: ನಮ್ಮ ಪರೀಕ್ಷೆಗಳಲ್ಲಿ ಎದೆ, ಸೊಂಟ, ಹಿಪ್‌ನಲ್ಲಿ ಸುಮಾರು 1 ಸೆಂ.ಮೀ. ವ್ಯತ್ಯಾಸ, ಎರಡು ಫೋಟೋಗಳಿಗೆ ಸುಮಾರು 5 ಸೆಂ.ಮೀ.',
    tape: 'ನನ್ನ ಬಳಿ ಟೇಪ್ ಅಳತೆಗಳಿವೆ', measuring: 'ಅಳೆಯುತ್ತಿದೆ', heightRetry: 'ನಿಮ್ಮ ಎತ್ತರ ಸೆಂ.ಮೀ.ಗಳಲ್ಲಿ', retryHint: 'ನೀವು ಈಗ ತೆಗೆದ ಫೋಟೋಗಳನ್ನೇ ಮತ್ತೆ ಅಳೆಯುತ್ತೇವೆ. ಮತ್ತೆ ಸ್ಕ್ಯಾನ್ ಬೇಕಿಲ್ಲ.',
    withHeight: 'ನನ್ನ ಎತ್ತರದೊಂದಿಗೆ ಅಳೆಯಿರಿ', scanInstead: 'ಬದಲಿಗೆ ಮತ್ತೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ', again360: '360° ಸ್ಕ್ಯಾನ್ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ', twoInstead: 'ಬದಲಿಗೆ ಎರಡು ಫೋಟೋ ಬಳಸಿ',
    checkThis: 'ಪರಿಶೀಲಿಸಿ', review: 'ನೋಡಿ ಬದಲಿಸಿ', tryOn: 'ಉಡುಪು ಟ್ರೈ ಮಾಡಿ', deleted: 'ನಿಮ್ಮ ಫೋಟೋಗಳನ್ನು ಅಳಿಸಲಾಗಿದೆ.', scanAgain: 'ಮತ್ತೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ',
  },
  ml: {
    'check.person': 'കാണുന്നുണ്ട്', 'check.whole': 'തല മുതൽ കാൽ വരെ', 'check.distance': 'ദൂരം', 'check.centre': 'നടുവിൽ', 'check.upright': 'നിവർന്ന്',
    'check.facing': 'മുഖാമുഖം', 'check.arms': 'കൈകൾ അകലെ', 'check.tpose': 'കൈകൾ നീട്ടി', 'check.still': 'അനങ്ങാതെ',
    startingCam: 'ക്യാമറ തുടങ്ങുന്നു', starting: 'ക്യാമറ തുടങ്ങുന്നു…', denied: 'ക്യാമറ അനുമതി ഓഫാണ്.', noCamera: 'ക്യാമറ തുറക്കാനായില്ല.',
    allow: 'ബ്രൗസറിന്റെ അഡ്രസ് ബാറിൽ ക്യാമറ അനുവദിച്ച് റീലോഡ് ചെയ്യുക, അല്ലെങ്കിൽ പകരം രണ്ട് ഫോട്ടോകൾ അപ്‌ലോഡ് ചെയ്യുക.', uploadInstead: 'പകരം ഫോട്ടോകൾ അപ്‌ലോഡ് ചെയ്യുക',
    views: '{total}-ൽ {got} ദൃശ്യങ്ങൾ എടുത്തു', wholeBody: 'ശരീരം മുഴുവൻ, തല മുതൽ കാൽ വരെ', frontPhoto: 'മുൻവശ ഫോട്ടോ', sidePhoto: 'വശത്തുനിന്നുള്ള ഫോട്ടോ',
    needFront: 'കുറഞ്ഞത് മുൻവശ ഫോട്ടോ ചേർക്കുക.', measureMe: 'എന്നെ അളക്കുക', noSide: 'വശത്തുനിന്നുള്ള ഫോട്ടോ ഇല്ലെങ്കിൽ, നെഞ്ച്, അരക്കെട്ട്, ഹിപ്പ് എന്നിവ ഊഹിച്ച് "പരിശോധിക്കുക" എന്ന് അടയാളപ്പെടുത്തും.',
    'height.too_far_for_height': 'ഉയരം കണക്കാക്കാനാവാത്തത്ര ദൂരെയായിരുന്നു നിങ്ങൾ. താഴെ ടൈപ്പ് ചെയ്യൂ, ഞങ്ങൾ അളവ് പൂർത്തിയാക്കാം.',
    'height.face_hidden': 'ഉയരം കണക്കാക്കാൻ തക്കവിധം മുഖം വ്യക്തമായി കണ്ടില്ല. താഴെ ടൈപ്പ് ചെയ്യൂ, ഞങ്ങൾ അളവ് പൂർത്തിയാക്കാം.',
    'height.height_unclear': 'ഫോട്ടോകളിൽ നിന്ന് വിശ്വസനീയമായ ഉയരം കണക്കാക്കാനായില്ല. താഴെ ടൈപ്പ് ചെയ്യൂ, ഞങ്ങൾ അളവ് പൂർത്തിയാക്കാം.',
    heightRange: 'നിങ്ങളുടെ ഉയരം സെന്റിമീറ്ററിൽ, 90-നും 230-നും ഇടയിൽ നൽകുക, അല്ലെങ്കിൽ ശൂന്യമായി വിടുക.', savedToast: 'അളവുകൾ സേവ് ചെയ്തു',
    heightRangeNeeded: 'നിങ്ങളുടെ ഉയരം സെന്റിമീറ്ററിൽ, 90-നും 230-നും ഇടയിൽ നൽകുക.',
    'title.height': 'ബോഡി സ്കാൻ', 'title.turn': '360° ബോഡി സ്കാൻ', 'title.front': 'മുൻവശ ഫോട്ടോ', 'title.side': 'വശത്തുനിന്നുള്ള ഫോട്ടോ', 'title.upload': 'രണ്ട് ഫോട്ടോകൾ അപ്‌ലോഡ് ചെയ്യുക',
    'title.measuring': 'അളക്കുന്നു…', 'title.done': 'നിങ്ങളുടെ അളവുകൾ', 'title.error': 'നമുക്ക് വീണ്ടും ശ്രമിക്കാം',
    'lead.height': 'ക്യാമറയ്ക്ക് മുന്നിൽ പതുക്കെ ഒരു വട്ടം, ഏകദേശം ഒരു മിനിറ്റ്. അളന്നശേഷം ഫോട്ടോകൾ നീക്കം ചെയ്യും.',
    'lead.turn': 'കൈകൾ തോളിന്റെ ഉയരത്തിൽ വശങ്ങളിലേക്ക് നീട്ടി, പതുക്കെ ഒരു മുഴുവൻ വട്ടം തിരിയൂ.',
    'lead.front': 'ക്യാമറയിലേക്ക് നോക്കി വരയ്ക്കുള്ളിൽ നിൽക്കൂ, കൈകൾ അല്പം അകലെ. അത് തനിയെ ഫോട്ടോ എടുക്കും.', 'lead.side': 'ഇനി വശം തിരിയൂ, കൈകൾ അയച്ചിട്ട്.',
    'lead.upload': 'ഒരു സുഹൃത്തിന് എടുക്കാം: ശരീരം മുഴുവൻ, ശരീരത്തോട് ചേർന്ന വസ്ത്രം, ലളിതമായ പശ്ചാത്തലം.', 'lead.measuring': 'നിങ്ങളുടെ തോൾ, നെഞ്ച്, അരക്കെട്ട്, ഹിപ്പ് എന്നിവ കണ്ടെത്തുന്നു.',
    'lead.done': 'നിങ്ങളുടെ പ്രൊഫൈലിൽ സേവ് ചെയ്തു. അവ പരിശോധിച്ച്, തെറ്റായി തോന്നുന്നത് തിരുത്തുക.', 'lead.error': '',
    kicker: 'ബോഡി സ്കാൻ', heightLabel: 'നിങ്ങളുടെ ഉയരം സെ.മീ.-ൽ (ഐച്ഛികം)',
    heightHint: 'ഓരോ അളവും നിങ്ങളുടെ ഉയരത്തെ ആശ്രയിച്ചാണ്, അതിനാൽ അത് ടൈപ്പ് ചെയ്യുന്നതാണ് ഏറ്റവും പ്രധാനം. അറിയില്ലേ? ശൂന്യമായി വിടൂ, ഞങ്ങൾ കണക്കാക്കാം (ഏകദേശം ±10 സെ.മീ.).',
    voice: 'വോയ്‌സ് ഗൈഡ്', on: 'ഓൺ', off: 'ഓഫ്', start360: '360° സ്കാൻ തുടങ്ങുക (ഏറ്റവും കൃത്യം)', quick: 'വേഗത്തിലുള്ള സ്കാൻ: രണ്ട് ഫോട്ടോകൾ',
    why360: '360° സ്കാൻ എല്ലാ വശത്തുനിന്നും നിങ്ങളുടെ യഥാർത്ഥ രൂപം കാണുന്നു: ഞങ്ങളുടെ പരീക്ഷണങ്ങളിൽ നെഞ്ച്, അരക്കെട്ട്, ഹിപ്പ് എന്നിവയിൽ ഏകദേശം 1 സെ.മീ. വ്യത്യാസം, രണ്ട് ഫോട്ടോകൾക്ക് ഏകദേശം 5 സെ.മീ.',
    tape: 'എന്റെ കൈയിൽ ടേപ്പ് അളവുകളുണ്ട്', measuring: 'അളക്കുന്നു', heightRetry: 'നിങ്ങളുടെ ഉയരം സെ.മീ.-ൽ', retryHint: 'നിങ്ങൾ ഇപ്പോൾ എടുത്ത ഫോട്ടോകൾ തന്നെ വീണ്ടും അളക്കും. വീണ്ടും സ്കാൻ ചെയ്യേണ്ടതില്ല.',
    withHeight: 'എന്റെ ഉയരം വച്ച് അളക്കുക', scanInstead: 'പകരം വീണ്ടും സ്കാൻ ചെയ്യുക', again360: '360° സ്കാൻ വീണ്ടും ശ്രമിക്കുക', twoInstead: 'പകരം രണ്ട് ഫോട്ടോകൾ ഉപയോഗിക്കുക',
    checkThis: 'പരിശോധിക്കുക', review: 'നോക്കി തിരുത്തുക', tryOn: 'വസ്ത്രങ്ങൾ ട്രൈ ചെയ്യുക', deleted: 'നിങ്ങളുടെ ഫോട്ടോകൾ നീക്കം ചെയ്തു.', scanAgain: 'വീണ്ടും സ്കാൻ ചെയ്യുക',
  },
})

const HINTS = words({
  en: {
    'Step into the outline so we can see you': 'Step into the outline so we can see you', 'Step back until your feet are in view': 'Step back until your feet are in view',
    'Fit your whole body inside the frame': 'Fit your whole body inside the frame', 'Step back a little': 'Step back a little', 'Come a little closer': 'Come a little closer',
    'Move a little to your left': 'Move a little to your left', 'Move a little to your right': 'Move a little to your right',
    'Stand straight with your shoulders level': 'Stand straight with your shoulders level', 'Face the camera': 'Face the camera',
    'Hold your arms a little away from your body': 'Hold your arms a little away from your body', 'Face the camera to start': 'Face the camera to start',
    'Hold your arms out to the sides, at shoulder height': 'Hold your arms out to the sides, at shoulder height', 'Turn to your side': 'Turn to your side',
    'Hold still': 'Hold still', Done: 'Done',
    'Now turn slowly to your left, all the way round. Keep your arms out.': 'Now turn slowly to your left, all the way round. Keep your arms out.',
    'Step back so your whole body stays in view': 'Step back so your whole body stays in view', 'Keep turning slowly': 'Keep turning slowly',
    'Turn slowly to your left, arms out': 'Turn slowly to your left, arms out',
  },
  ta: {
    'Step into the outline so we can see you': 'உங்களைப் பார்க்க, கோட்டுக்குள் வந்து நில்லுங்கள்', 'Step back until your feet are in view': 'பாதங்கள் தெரியும் வரை பின்னால் செல்லுங்கள்',
    'Fit your whole body inside the frame': 'முழு உடலும் சட்டகத்துக்குள் வரட்டும்', 'Step back a little': 'சற்றுப் பின்னால் செல்லுங்கள்', 'Come a little closer': 'சற்று அருகில் வாருங்கள்',
    'Move a little to your left': 'சற்று உங்கள் இடப்பக்கம் நகருங்கள்', 'Move a little to your right': 'சற்று உங்கள் வலப்பக்கம் நகருங்கள்',
    'Stand straight with your shoulders level': 'தோள்கள் சமமாக, நேராக நில்லுங்கள்', 'Face the camera': 'கேமராவைப் பாருங்கள்',
    'Hold your arms a little away from your body': 'கைகளை உடலிலிருந்து சற்று விலக்கி வையுங்கள்', 'Face the camera to start': 'தொடங்க, கேமராவைப் பாருங்கள்',
    'Hold your arms out to the sides, at shoulder height': 'கைகளைத் தோள் உயரத்தில் பக்கவாட்டில் விரியுங்கள்', 'Turn to your side': 'பக்கவாட்டில் திரும்புங்கள்',
    'Hold still': 'அசையாமல் நில்லுங்கள்', Done: 'முடிந்தது',
    'Now turn slowly to your left, all the way round. Keep your arms out.': 'இப்போது மெதுவாக உங்கள் இடப்பக்கமாக முழுவதும் சுற்றுங்கள். கைகளை விரித்தே வையுங்கள்.',
    'Step back so your whole body stays in view': 'முழு உடலும் தெரியும்படி பின்னால் செல்லுங்கள்', 'Keep turning slowly': 'மெதுவாகச் சுற்றிக்கொண்டே இருங்கள்',
    'Turn slowly to your left, arms out': 'கைகளை விரித்து, மெதுவாக இடப்பக்கமாகச் சுற்றுங்கள்',
  },
  hi: {
    'Step into the outline so we can see you': 'आउटलाइन के अंदर आएँ ताकि हम आपको देख सकें', 'Step back until your feet are in view': 'पीछे हटें जब तक आपके पैर न दिखें',
    'Fit your whole body inside the frame': 'पूरा शरीर फ़्रेम के अंदर लाएँ', 'Step back a little': 'थोड़ा पीछे हटें', 'Come a little closer': 'थोड़ा पास आएँ',
    'Move a little to your left': 'थोड़ा अपनी बाईं ओर जाएँ', 'Move a little to your right': 'थोड़ा अपनी दाईं ओर जाएँ',
    'Stand straight with your shoulders level': 'कंधे बराबर रखकर सीधे खड़े हों', 'Face the camera': 'कैमरे की ओर देखें',
    'Hold your arms a little away from your body': 'हाथ शरीर से थोड़ा दूर रखें', 'Face the camera to start': 'शुरू करने के लिए कैमरे की ओर देखें',
    'Hold your arms out to the sides, at shoulder height': 'हाथ कंधे की ऊँचाई पर बगल में फैलाएँ', 'Turn to your side': 'बगल की ओर घूमें',
    'Hold still': 'स्थिर रहें', Done: 'हो गया',
    'Now turn slowly to your left, all the way round. Keep your arms out.': 'अब धीरे-धीरे अपनी बाईं ओर पूरा घूमें। हाथ फैलाए रखें।',
    'Step back so your whole body stays in view': 'पीछे हटें ताकि पूरा शरीर दिखता रहे', 'Keep turning slowly': 'धीरे-धीरे घूमते रहें',
    'Turn slowly to your left, arms out': 'हाथ फैलाकर धीरे-धीरे बाईं ओर घूमें',
  },
  te: {
    'Step into the outline so we can see you': 'మేము మిమ్మల్ని చూడగలిగేలా గీతలోపలికి రండి', 'Step back until your feet are in view': 'మీ పాదాలు కనిపించే వరకు వెనక్కి జరగండి',
    'Fit your whole body inside the frame': 'మీ శరీరం మొత్తం ఫ్రేమ్‌లో ఉండేలా చూడండి', 'Step back a little': 'కొంచెం వెనక్కి జరగండి', 'Come a little closer': 'కొంచెం దగ్గరకు రండి',
    'Move a little to your left': 'కొంచెం మీ ఎడమవైపు జరగండి', 'Move a little to your right': 'కొంచెం మీ కుడివైపు జరగండి',
    'Stand straight with your shoulders level': 'భుజాలు సమంగా ఉంచి నిటారుగా నిలబడండి', 'Face the camera': 'కెమెరా వైపు చూడండి',
    'Hold your arms a little away from your body': 'చేతులను శరీరం నుండి కొంచెం దూరంగా ఉంచండి', 'Face the camera to start': 'ప్రారంభించడానికి కెమెరా వైపు చూడండి',
    'Hold your arms out to the sides, at shoulder height': 'చేతులను భుజాల ఎత్తులో పక్కలకు చాపండి', 'Turn to your side': 'పక్కకు తిరగండి',
    'Hold still': 'కదలకుండా ఉండండి', Done: 'అయిపోయింది',
    'Now turn slowly to your left, all the way round. Keep your arms out.': 'ఇప్పుడు నెమ్మదిగా మీ ఎడమవైపు, పూర్తిగా ఒక చుట్టు తిరగండి. చేతులు చాపి ఉంచండి.',
    'Step back so your whole body stays in view': 'శరీరం మొత్తం కనిపించేలా వెనక్కి జరగండి', 'Keep turning slowly': 'నెమ్మదిగా తిరుగుతూ ఉండండి',
    'Turn slowly to your left, arms out': 'చేతులు చాపి, నెమ్మదిగా ఎడమవైపు తిరగండి',
  },
  kn: {
    'Step into the outline so we can see you': 'ನಾವು ನಿಮ್ಮನ್ನು ನೋಡಲು ಗೆರೆಯೊಳಗೆ ಬನ್ನಿ', 'Step back until your feet are in view': 'ನಿಮ್ಮ ಪಾದಗಳು ಕಾಣುವವರೆಗೆ ಹಿಂದೆ ಸರಿಯಿರಿ',
    'Fit your whole body inside the frame': 'ನಿಮ್ಮ ಇಡೀ ದೇಹ ಫ್ರೇಮ್‌ನೊಳಗೆ ಬರಲಿ', 'Step back a little': 'ಸ್ವಲ್ಪ ಹಿಂದೆ ಸರಿಯಿರಿ', 'Come a little closer': 'ಸ್ವಲ್ಪ ಹತ್ತಿರ ಬನ್ನಿ',
    'Move a little to your left': 'ಸ್ವಲ್ಪ ನಿಮ್ಮ ಎಡಕ್ಕೆ ಸರಿಯಿರಿ', 'Move a little to your right': 'ಸ್ವಲ್ಪ ನಿಮ್ಮ ಬಲಕ್ಕೆ ಸರಿಯಿರಿ',
    'Stand straight with your shoulders level': 'ಭುಜಗಳನ್ನು ಸಮವಾಗಿಟ್ಟು ನೇರವಾಗಿ ನಿಲ್ಲಿ', 'Face the camera': 'ಕ್ಯಾಮೆರಾ ಕಡೆ ನೋಡಿ',
    'Hold your arms a little away from your body': 'ಕೈಗಳನ್ನು ದೇಹದಿಂದ ಸ್ವಲ್ಪ ದೂರ ಇಡಿ', 'Face the camera to start': 'ಪ್ರಾರಂಭಿಸಲು ಕ್ಯಾಮೆರಾ ಕಡೆ ನೋಡಿ',
    'Hold your arms out to the sides, at shoulder height': 'ಕೈಗಳನ್ನು ಭುಜದ ಎತ್ತರದಲ್ಲಿ ಪಕ್ಕಕ್ಕೆ ಚಾಚಿ', 'Turn to your side': 'ಪಕ್ಕಕ್ಕೆ ತಿರುಗಿ',
    'Hold still': 'ಅಲುಗಾಡದೆ ಇರಿ', Done: 'ಮುಗಿಯಿತು',
    'Now turn slowly to your left, all the way round. Keep your arms out.': 'ಈಗ ನಿಧಾನವಾಗಿ ನಿಮ್ಮ ಎಡಕ್ಕೆ, ಪೂರ್ತಿ ಒಂದು ಸುತ್ತು ತಿರುಗಿ. ಕೈಗಳನ್ನು ಚಾಚಿಯೇ ಇಡಿ.',
    'Step back so your whole body stays in view': 'ಇಡೀ ದೇಹ ಕಾಣುವಂತೆ ಹಿಂದೆ ಸರಿಯಿರಿ', 'Keep turning slowly': 'ನಿಧಾನವಾಗಿ ತಿರುಗುತ್ತಲೇ ಇರಿ',
    'Turn slowly to your left, arms out': 'ಕೈ ಚಾಚಿ, ನಿಧಾನವಾಗಿ ಎಡಕ್ಕೆ ತಿರುಗಿ',
  },
  ml: {
    'Step into the outline so we can see you': 'ഞങ്ങൾക്ക് കാണാനാകുംവിധം വരയ്ക്കുള്ളിലേക്ക് നിൽക്കൂ', 'Step back until your feet are in view': 'കാലുകൾ കാണുന്നതുവരെ പിന്നോട്ട് മാറൂ',
    'Fit your whole body inside the frame': 'ശരീരം മുഴുവൻ ഫ്രെയിമിനുള്ളിൽ വരട്ടെ', 'Step back a little': 'അല്പം പിന്നോട്ട് മാറൂ', 'Come a little closer': 'അല്പം അടുത്തേക്ക് വരൂ',
    'Move a little to your left': 'അല്പം ഇടത്തോട്ട് മാറൂ', 'Move a little to your right': 'അല്പം വലത്തോട്ട് മാറൂ',
    'Stand straight with your shoulders level': 'തോളുകൾ നിരപ്പാക്കി നിവർന്ന് നിൽക്കൂ', 'Face the camera': 'ക്യാമറയിലേക്ക് നോക്കൂ',
    'Hold your arms a little away from your body': 'കൈകൾ ശരീരത്തിൽ നിന്ന് അല്പം അകറ്റി പിടിക്കൂ', 'Face the camera to start': 'തുടങ്ങാൻ ക്യാമറയിലേക്ക് നോക്കൂ',
    'Hold your arms out to the sides, at shoulder height': 'കൈകൾ തോളിന്റെ ഉയരത്തിൽ വശങ്ങളിലേക്ക് നീട്ടൂ', 'Turn to your side': 'വശം തിരിയൂ',
    'Hold still': 'അനങ്ങാതെ നിൽക്കൂ', Done: 'കഴിഞ്ഞു',
    'Now turn slowly to your left, all the way round. Keep your arms out.': 'ഇനി പതുക്കെ ഇടത്തോട്ട്, ഒരു മുഴുവൻ വട്ടം തിരിയൂ. കൈകൾ നീട്ടിത്തന്നെ വയ്ക്കൂ.',
    'Step back so your whole body stays in view': 'ശരീരം മുഴുവൻ കാണുംവിധം പിന്നോട്ട് മാറൂ', 'Keep turning slowly': 'പതുക്കെ തിരിഞ്ഞുകൊണ്ടിരിക്കൂ',
    'Turn slowly to your left, arms out': 'കൈകൾ നീട്ടി, പതുക്കെ ഇടത്തോട്ട് തിരിയൂ',
  },
})

type Step = 'height' | 'turn' | 'front' | 'side' | 'upload' | 'measuring' | 'done' | 'error'

const CHECKS = ['person', 'whole', 'distance', 'centre', 'upright', 'facing', 'arms', 'tpose', 'still'] as const
type CheckId = (typeof CHECKS)[number]
const checkKey = (id: string) => `check.${(CHECKS as readonly string[]).includes(id) ? (id as CheckId) : 'still'}` as const

/** The live hints come from captureChecks in English; shown and spoken in the shopper's language. */
function useHint() {
  const t = useT(HINTS)
  return {
    text: (en: string) => (en in HINTS.en ? t(en as keyof typeof HINTS.en) : en),
    say: (en: string) => speak(en in HINTS.en ? t(en as keyof typeof HINTS.en) : en, `${t.lang}-IN`, en),
    lang: t.lang,
  }
}

/** Camera step: guides the person until every check passes, then counts down and shoots. */
function CaptureStep({ view, voice, onShot, onUpload }: { view: View; voice: boolean; onShot: (b: Blob[]) => void; onUpload: () => void }) {
  const { videoRef, state, start } = useCamera()
  const [checks, setChecks] = useState<CheckT[]>([])
  const [count, setCount] = useState<number | null>(null)
  const [ready, setReady] = useState(false)
  const [flash, setFlash] = useState(false)
  const lastSpoken = useRef({ text: '', t: 0 })
  const done = useRef(false)
  const shotRef = useRef(onShot)
  shotRef.current = onShot
  const t = useT(W)
  const h = useHint()
  const hintRef = useRef(h)
  hintRef.current = h

  useEffect(() => { start('user') }, [start])

  useEffect(() => {
    if (state !== 'live') return
    let raf = 0, alive = true, passSince = 0, countFrom = 0
    const still = new Stillness()
    done.current = false
    loadPose().then((pose) => {
      if (!alive) return
      setReady(true)
      let lastT = 0
      const loop = () => {
        if (!alive) return
        const v = videoRef.current
        const now = performance.now()
        if (v && v.readyState >= 2 && now - lastT > 66) {
          lastT = now
          const res = pose.detectForVideo(v, now)
          const lm = res.landmarks?.[0]
          const cs = checkFrame(lm, view, v.videoWidth / v.videoHeight)
          const steady = still.push(lm, now)
          const allPass = cs.length > 4 && cs.every((c) => c.pass)
          const list = allPass ? [...cs, { id: 'still', pass: steady, hint: 'Hold still' }] : cs
          setChecks(list)
          const problem = firstProblem(list)
          if (voice && problem && (problem.hint !== lastSpoken.current.text || now - lastSpoken.current.t > 4000) && now - lastSpoken.current.t > 1500) {
            hintRef.current.say(problem.hint); lastSpoken.current = { text: problem.hint, t: now }
          }
          if (!problem) {
            passSince ||= now
            if (now - passSince > 1000) {
              countFrom ||= now
              const left = 3 - Math.floor((now - countFrom) / 1000)
              setCount(left > 0 ? left : 0)
              if (left <= 0 && !done.current) {
                done.current = true
                setFlash(true)
                if (voice) hintRef.current.say('Done')
                // Three frames, 250 ms apart: the server keeps the median of each measurement.
                ;(async () => {
                  const frames: Blob[] = []
                  for (let k = 0; k < 3; k++) {
                    frames.push(await grabFrame(v))
                    if (k < 2) await new Promise((r) => setTimeout(r, 250))
                  }
                  setTimeout(() => shotRef.current(frames), 300)
                })()
              }
            }
          } else {
            passSince = 0; countFrom = 0; setCount(null)
          }
        }
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    })
    return () => { alive = false; cancelAnimationFrame(raf) }
  }, [state, view, voice, videoRef])

  const problem = firstProblem(checks)
  return (
    <div className="relative mx-auto aspect-[3/4] max-h-[76svh] w-full max-w-[560px] overflow-hidden rounded-[28px] bg-ink" data-testid="capture">
      <video ref={videoRef} playsInline muted className="absolute inset-0 size-full -scale-x-100 object-cover" />
      {/* Body outline to stand in */}
      <svg viewBox="0 0 300 400" className="pointer-events-none absolute inset-0 m-auto h-[92%]" aria-hidden>
        {view === 'front' ? (
          <path d="M150 22a22 22 0 1 1 0 44a22 22 0 1 1 0-44M118 74h64l30 22l14 92l-14 4l-20-74l-4 82l10 176h-26l-14-150l-14 150h-26l10-176l-4-82l-20 74l-14-4l14-92z"
            fill="none" stroke={problem ? '#F5EFE6' : '#2E9E6B'} strokeOpacity=".8" strokeWidth="3" strokeDasharray="8 7" />
        ) : (
          <path d="M150 22a22 22 0 1 1 0 44a22 22 0 1 1 0-44M134 74h34l12 30l4 80l-8 78l6 112h-24l-8-110l-6 110h-24l4-112l-4-80l2-78z"
            fill="none" stroke={problem ? '#F5EFE6' : '#2E9E6B'} strokeOpacity=".8" strokeWidth="3" strokeDasharray="8 7" />
        )}
      </svg>
      <AnimatePresence>{flash && <motion.div className="absolute inset-0 bg-white" initial={{ opacity: 0.9 }} animate={{ opacity: 0 }} transition={{ duration: 0.5 }} />}</AnimatePresence>

      <div className="absolute inset-x-0 top-0 flex flex-wrap justify-center gap-1.5 p-3">
        {checks.map((c) => (
          <span key={c.id} className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold backdrop-blur', c.pass ? 'bg-ideal/85 text-white' : 'bg-ink/60 text-ivory/80')}>
            {c.pass && <Check className="size-3" aria-hidden />}{t(checkKey(c.id))}
          </span>
        ))}
      </div>

      <div className="absolute inset-x-4 bottom-4 text-center" aria-live="polite">
        {state === 'starting' || (state === 'live' && !ready) ? (
          <p className="inline-flex items-center gap-3 rounded-2xl bg-ink/70 px-5 py-3 font-bold text-ivory backdrop-blur"><RingsLoader label={t('startingCam')} /> {t('starting')}</p>
        ) : state === 'denied' || state === 'unavailable' ? (
          <div className="rounded-2xl bg-paper p-5 text-left text-ink">
            <p className="font-bold">{state === 'denied' ? t('denied') : t('noCamera')}</p>
            <p className="mt-1 text-sm text-muted">{t('allow')}</p>
            <button onClick={onUpload} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-ink px-4 font-bold text-ivory"><ImageUp className="size-4" aria-hidden /> {t('uploadInstead')}</button>
          </div>
        ) : count !== null ? (
          <motion.p key={count} initial={{ scale: 1.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="font-display text-8xl text-marigold drop-shadow-lg">{count || '✓'}</motion.p>
        ) : problem ? (
          <motion.p key={problem.hint} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="inline-block rounded-2xl bg-ink/75 px-5 py-3 text-lg font-bold text-ivory backdrop-blur" data-testid="hint">
            {h.text(problem.hint)}
          </motion.p>
        ) : null}
      </div>
    </div>
  )
}

const TURN_FRAMES = 12

/**
 * 360° scan: arms out, then a slow full turn. The turn angle is tracked live (lib/facing.ts) and
 * a frame is kept every 30°, so the server sees the body's outline from all round.
 */
function TurnStep({ voice, onDone, onUpload }: { voice: boolean; onDone: (frames: Blob[], yaws: number[]) => void; onUpload: () => void }) {
  const { videoRef, state, start } = useCamera()
  const [checks, setChecks] = useState<CheckT[]>([])
  const [phase, setPhase] = useState<'pose' | 'count' | 'turning'>('pose')
  const [count, setCount] = useState(3)
  const [got, setGot] = useState(0)
  const [hint, setHint] = useState('')
  const [ready, setReady] = useState(false)
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  const t = useT(W)
  const h = useHint()
  const hintRef = useRef(h)
  hintRef.current = h

  useEffect(() => { start('user') }, [start])

  useEffect(() => {
    if (state !== 'live') return
    let raf = 0, alive = true, passSince = 0, countFrom = 0, mode: 'pose' | 'count' | 'turning' = 'pose'
    const still = new Stillness()
    const tracker = new FacingTracker()
    let turned = 0, lastYaw = 0, lastProgress = 0, lastSpoken = 0
    const frames: Blob[] = [], yaws: number[] = []
    let grabbing = false
    const say = (en: string, now: number) => { setHint(en); if (voice && now - lastSpoken > 2500) { hintRef.current.say(en); lastSpoken = now } }
    loadPose().then((pose) => {
      if (!alive) return
      setReady(true)
      let lastT = 0
      const loop = () => {
        if (!alive) return
        const v = videoRef.current
        const now = performance.now()
        if (v && v.readyState >= 2 && now - lastT > 50) {
          lastT = now
          const res = pose.detectForVideo(v, now)
          const lm = res.landmarks?.[0]
          if (mode !== 'turning') {
            const cs = checkFrame(lm, 'turn', v.videoWidth / v.videoHeight)
            const steady = still.push(lm, now)
            const allPass = cs.length > 4 && cs.every((c) => c.pass)
            const list = allPass ? [...cs, { id: 'still', pass: steady, hint: 'Hold still' }] : cs
            setChecks(list)
            const problem = firstProblem(list)
            if (problem) { passSince = 0; countFrom = 0; if (mode !== 'pose') { mode = 'pose'; setPhase('pose') }; say(problem.hint, now) }
            else {
              passSince ||= now
              if (now - passSince > 600) {
                if (mode === 'pose') { mode = 'count'; setPhase('count'); countFrom = now }
                const left = 3 - Math.floor((now - countFrom) / 1000)
                setCount(Math.max(0, left))
                if (left <= 0) {
                  mode = 'turning'; setPhase('turning'); lastProgress = now
                  say('Now turn slowly to your left, all the way round. Keep your arms out.', 0)
                }
              }
            }
          } else if (lm) {
            const pts = lm.map((p) => ({ x: p.x * v.videoWidth, y: p.y * v.videoHeight, v: p.visibility ?? 1 }))
            const whole = [0, 11, 12, 23, 24, 27, 28].every((i) => (lm[i].visibility ?? 1) > 0.3 && lm[i].y > 0 && lm[i].y < 1) ||
              [11, 12, 23, 24, 27, 28].every((i) => lm[i].y > 0 && lm[i].y < 1)
            const f = tracker.update(pts, res.worldLandmarks?.[0])
            const deg = (f.yaw * 180) / Math.PI
            // Unwrap: add up small steps so a full turn reaches 360°.
            let d = deg - lastYaw
            if (d > 180) d -= 360
            if (d < -180) d += 360
            lastYaw = deg
            if (Math.abs(d) < 30) turned += d
            const target = frames.length * (360 / TURN_FRAMES)
            if (whole && !grabbing && Math.abs(turned) >= target) {
              grabbing = true
              grabFrame(v).then((b) => { frames.push(b); yaws.push(deg); setGot(frames.length); grabbing = false; lastProgress = performance.now() })
            }
            if (frames.length >= TURN_FRAMES) {
              alive = false
              if (voice) hintRef.current.say('Done')
              doneRef.current(frames.slice(), yaws.slice())
              return
            }
            if (!whole) say('Step back so your whole body stays in view', now)
            else if (now - lastProgress > 4000) say('Keep turning slowly', now)
            else setHint('')
          }
        }
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    })
    return () => { alive = false; cancelAnimationFrame(raf) }
  }, [state, voice, videoRef])

  const problem = firstProblem(checks)
  const R = 46, C = 2 * Math.PI * R
  return (
    <div className="relative mx-auto aspect-[3/4] max-h-[76svh] w-full max-w-[560px] overflow-hidden rounded-[28px] bg-ink" data-testid="turn-capture">
      <video ref={videoRef} playsInline muted className="absolute inset-0 size-full -scale-x-100 object-cover" />
      {phase !== 'turning' && (
        <svg viewBox="0 0 300 400" className="pointer-events-none absolute inset-0 m-auto h-[92%]" aria-hidden>
          <path d="M150 22a22 22 0 1 1 0 44a22 22 0 1 1 0-44M118 74h64l96 6v18l-96 4l-2 86l10 176h-26l-14-150l-14 150h-26l10-176l-2-86l-96-4v-18z"
            fill="none" stroke={problem ? '#F5EFE6' : '#2E9E6B'} strokeOpacity=".8" strokeWidth="3" strokeDasharray="8 7" />
        </svg>
      )}
      {phase === 'pose' && (
        <div className="absolute inset-x-0 top-0 flex flex-wrap justify-center gap-1.5 p-3">
          {checks.map((c) => (
            <span key={c.id} className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold backdrop-blur', c.pass ? 'bg-ideal/85 text-white' : 'bg-ink/60 text-ivory/80')}>
              {c.pass && <Check className="size-3" aria-hidden />}{t(checkKey(c.id))}
            </span>
          ))}
        </div>
      )}
      {phase === 'turning' && (
        // 12 segments light up as the turn goes round
        <div className="absolute right-4 top-4 grid place-items-center rounded-full bg-ink/60 p-2 backdrop-blur" data-testid="turn-progress">
          <svg viewBox="0 0 120 120" className="size-24 -rotate-90" role="img" aria-label={t('views', { got, total: TURN_FRAMES })}>
            {Array.from({ length: TURN_FRAMES }, (_, i) => (
              <circle key={i} cx="60" cy="60" r={R} fill="none" strokeWidth="10" stroke={i < got ? '#2E9E6B' : 'rgb(245 239 230 / .18)'}
                strokeDasharray={`${C / TURN_FRAMES - 3} ${C - C / TURN_FRAMES + 3}`} strokeDashoffset={-(C / TURN_FRAMES) * i} />
            ))}
          </svg>
          <span className="absolute font-display text-2xl text-ivory tabular-nums">{Math.round((got / TURN_FRAMES) * 360)}°</span>
        </div>
      )}
      <div className="absolute inset-x-4 bottom-4 text-center" aria-live="polite">
        {state === 'starting' || (state === 'live' && !ready) ? (
          <p className="inline-flex items-center gap-3 rounded-2xl bg-ink/70 px-5 py-3 font-bold text-ivory backdrop-blur"><RingsLoader label={t('startingCam')} /> {t('starting')}</p>
        ) : state === 'denied' || state === 'unavailable' ? (
          <div className="rounded-2xl bg-paper p-5 text-left text-ink">
            <p className="font-bold">{state === 'denied' ? t('denied') : t('noCamera')}</p>
            <button onClick={onUpload} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-ink px-4 font-bold text-ivory"><ImageUp className="size-4" aria-hidden /> {t('uploadInstead')}</button>
          </div>
        ) : phase === 'count' ? (
          <motion.p key={count} initial={{ scale: 1.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="font-display text-8xl text-marigold drop-shadow-lg">{count || '↻'}</motion.p>
        ) : phase === 'turning' ? (
          <p className="inline-flex items-center gap-2 rounded-2xl bg-ink/75 px-5 py-3 text-lg font-bold text-ivory backdrop-blur" data-testid="hint">
            <RefreshCw className="size-5 animate-spin [animation-duration:3s]" aria-hidden /> {h.text(hint || 'Turn slowly to your left, arms out')}
          </p>
        ) : problem ? (
          <p className="inline-block rounded-2xl bg-ink/75 px-5 py-3 text-lg font-bold text-ivory backdrop-blur" data-testid="hint">{h.text(problem.hint)}</p>
        ) : null}
      </div>
    </div>
  )
}

function UploadStep({ onDone }: { onDone: (front: Blob, side: Blob | null) => void }) {
  const [front, setFront] = useState<File | null>(null)
  const [side, setSide] = useState<File | null>(null)
  const [err, setErr] = useState('')
  const t = useT(W)
  const pick = (set: (f: File) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (f) { set(f); setErr('') } }
  const Tile = ({ label, file, onChange, id }: { label: string; file: File | null; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void; id: string }) => (
    <label htmlFor={id} className="group relative grid aspect-[3/4] cursor-pointer place-items-center overflow-hidden rounded-3xl border-2 border-dashed border-sand bg-paper transition-colors hover:border-ink/40">
      {file ? <img src={URL.createObjectURL(file)} alt={label} className="absolute inset-0 size-full object-cover" /> : (
        <span className="grid place-items-center gap-2 p-4 text-center text-muted"><ImageUp className="size-8 transition-transform group-hover:-translate-y-1" aria-hidden /><span className="font-bold text-ink">{label}</span><span className="text-xs">{t('wholeBody')}</span></span>
      )}
      <input id={id} type="file" accept="image/*" className="sr-only" onChange={onChange} />
    </label>
  )
  return (
    <div className="mx-auto max-w-xl">
      <div className="grid grid-cols-2 gap-4">
        <Tile id="front-photo" label={t('frontPhoto')} file={front} onChange={pick(setFront)} />
        <Tile id="side-photo" label={t('sidePhoto')} file={side} onChange={pick(setSide)} />
      </div>
      {err && <p className="mt-3 text-sm font-semibold text-kumkum-deep">{err}</p>}
      <DepthButton className="mt-6" onClick={() => (front ? onDone(front, side) : setErr(t('needFront')))}>{t('measureMe')}</DepthButton>
      <p className="mt-3 text-center text-sm text-muted">{t('noSide')}</p>
    </div>
  )
}

/** Scan errors where only the height is missing: the photos themselves were fine. */
const HEIGHT_CODES = ['too_far_for_height', 'face_hidden', 'height_unclear']

function CountUp({ to }: { to: number }) {
  const [v, setV] = useState(0)
  useEffect(() => {
    let raf = 0; const t0 = performance.now()
    const tick = (t: number) => { const k = Math.min(1, (t - t0) / 900); setV(to * (1 - Math.pow(1 - k, 3))); if (k < 1) raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [to])
  return <>{v.toFixed(1)}</>
}

export default function BodyScan() {
  const toast = useToast()
  const t = useT(W)
  const c = useCommon()
  const mt = useMeasureText()
  const [step, setStep] = useState<Step>('height')
  const [height, setHeight] = useState('')
  const [heightErr, setHeightErr] = useState('')
  const [voice, setVoice] = useState(false)
  const [error, setError] = useState('')
  const [profile, setProfile] = useState<Profile | null>(null)
  const [notes, setNotes] = useState<string[]>([])
  const shots = useRef<{ front: Blob[] | null; side: Blob[] | null }>({ front: null, side: null })
  // When only the height couldn't be estimated, the same photos are measured again with a typed
  // height (kept in this page's memory until then, never uploaded twice without asking).
  const [needHeight, setNeedHeight] = useState(false)
  const retry = useRef<((h: number) => Promise<void>) | null>(null)
  const failed = (err: unknown, again: (h: number) => Promise<void>) => {
    const code = err instanceof ApiError ? err.code : ''
    const heightOnly = HEIGHT_CODES.includes(code)
    setNeedHeight(heightOnly)
    retry.current = heightOnly ? again : null
    setError(heightOnly ? t(`height.${code as 'face_hidden'}`) : err instanceof ApiError ? err.message : c('error'))
    setStep('error')
  }
  const leaveError = (next: Step) => { retry.current = null; setNeedHeight(false); setStep(next) }

  /** Height is optional: empty means "estimate it from the photo". A typed value must be real. */
  function heightOk() {
    if (!height.trim()) return true
    const h = Number(height)
    if (!h || h < 90 || h > 230) { setHeightErr(t('heightRange')); return false }
    return true
  }

  function startCamera(e: React.FormEvent) {
    e.preventDefault()
    if (heightOk()) setStep('front')
  }

  async function measure(front: Blob | Blob[], side: Blob | Blob[] | null, h = height.trim() ? Number(height) : null) {
    setStep('measuring')
    shots.current = { front: null, side: null }
    try {
      const r = await api.scan(front, side, h)
      retry.current = null; setNeedHeight(false)
      setProfile(r.profile); setNotes(r.notes); setStep('done')
      toast(t('savedToast'))
    } catch (err) {
      failed(err, (typed) => measure(front, side, typed))
    }
  }

  async function measure360(frames: Blob[], yaws: number[], h = height.trim() ? Number(height) : null) {
    setStep('measuring')
    try {
      const r = await api.scan360(frames, yaws, h)
      retry.current = null; setNeedHeight(false)
      setProfile(r.profile); setNotes(r.notes); setStep('done')
      toast(t('savedToast'))
    } catch (err) {
      failed(err, (typed) => measure360(frames, yaws, typed))
    }
  }

  function measureWithHeight(e: React.FormEvent) {
    e.preventDefault()
    const h = Number(height)
    if (!height.trim() || !h || h < 90 || h > 230) { setHeightErr(t('heightRangeNeeded')); return }
    retry.current?.(h)
  }

  const title = t(`title.${step}`)
  const lead = t(`lead.${step}`)

  return (
    <section className="min-h-[100svh] pb-20 pt-[104px]">
      <div className="wrap">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">{t('kicker')}</p>
          <h1 className={cn('mt-2 leading-[1.03]', t.lang === 'en' ? 'text-[clamp(2.2rem,4.6vw,3.6rem)]' : 'text-[clamp(1.9rem,4vw,3rem)]')}>{title}</h1>
          {lead && <p className="mt-3 text-lg text-muted">{lead}</p>}
        </div>

        <div className="mt-10">
          {/* Steps swap instantly and the new one rises in. Waiting on an exit animation could
              leave the old step on screen (seen with the camera step), so there is none. */}
          <div>
            <motion.div key={step} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
              {step === 'height' && (
                <form onSubmit={startCamera} noValidate className="mx-auto grid max-w-md gap-5">
                  <Field label={t('heightLabel')} name="height" inputMode="decimal" value={height} error={heightErr}
                    onChange={(e) => { setHeight(e.target.value.replace(/[^\d.]/g, '')); setHeightErr('') }}
                    hint={t('heightHint')} />
                  <button type="button" onClick={() => setVoice((v) => !v)} aria-pressed={voice}
                    className={cn('flex min-h-14 items-center justify-between rounded-2xl border-2 px-5 font-semibold transition-colors', voice ? 'border-peacock bg-peacock-soft' : 'border-sand')}>
                    <span className="flex items-center gap-3">{voice ? <Volume2 className="size-5 text-peacock" aria-hidden /> : <VolumeX className="size-5" aria-hidden />} {t('voice')}</span>
                    <span className="text-sm text-muted">{voice ? t('on') : t('off')}</span>
                  </button>
                  <DepthButton type="button" onClick={() => { if (heightOk()) setStep('turn') }}><RefreshCw className="size-5" aria-hidden /> {t('start360')}</DepthButton>
                  <button type="submit" className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border-2 border-sand font-bold hover:border-ink/30"><Camera className="size-5" aria-hidden /> {t('quick')}</button>
                  <p className="-mt-2 text-center text-sm text-muted">{t('why360')}</p>
                  <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm font-bold">
                    <button type="button" onClick={() => { if (heightOk()) setStep('upload') }} className="inline-flex min-h-11 items-center gap-2 text-ink underline decoration-marigold decoration-2 underline-offset-4"><ImageUp className="size-4" aria-hidden /> {t('uploadInstead')}</button>
                    <Link to="/studio/measurements?manual=1" className="inline-flex min-h-11 items-center gap-2 text-ink underline decoration-marigold decoration-2 underline-offset-4"><Ruler className="size-4" aria-hidden /> {t('tape')}</Link>
                  </div>
                </form>
              )}
              {step === 'turn' && <TurnStep voice={voice} onUpload={() => setStep('upload')} onDone={measure360} />}
              {step === 'front' && <CaptureStep view="front" voice={voice} onUpload={() => setStep('upload')} onShot={(b) => { shots.current.front = b; setStep('side') }} />}
              {step === 'side' && <CaptureStep view="side" voice={voice} onUpload={() => setStep('upload')} onShot={(b) => measure(shots.current.front!, b)} />}
              {step === 'upload' && <UploadStep onDone={measure} />}
              {step === 'measuring' && (
                <div className="grid place-items-center gap-6 py-16 text-kumkum"><div className="scale-[2.2]"><RingsLoader label={t('measuring')} /></div></div>
              )}
              {step === 'error' && (
                <div className="mx-auto max-w-md rounded-3xl bg-kumkum/8 p-7 text-center">
                  <p className="text-lg font-semibold text-kumkum-deep" role="alert">{error}</p>
                  {needHeight ? (
                    <form onSubmit={measureWithHeight} noValidate className="mt-6 grid gap-4 text-left" data-testid="height-retry">
                      <Field label={t('heightRetry')} name="height-retry" inputMode="decimal" value={height} error={heightErr} autoFocus
                        onChange={(e) => { setHeight(e.target.value.replace(/[^\d.]/g, '')); setHeightErr('') }}
                        hint={t('retryHint')} />
                      <DepthButton type="submit"><Ruler className="size-5" aria-hidden /> {t('withHeight')}</DepthButton>
                      <button type="button" onClick={() => leaveError('turn')} className="min-h-11 text-center text-sm font-bold underline decoration-marigold decoration-2 underline-offset-4">{t('scanInstead')}</button>
                    </form>
                  ) : (
                    <div className="mt-6 grid gap-3">
                      <DepthButton onClick={() => leaveError('turn')}>{t('again360')}</DepthButton>
                      <button onClick={() => leaveError('front')} className="min-h-12 font-bold underline decoration-marigold decoration-2 underline-offset-4">{t('twoInstead')}</button>
                      <button onClick={() => leaveError('upload')} className="min-h-12 font-bold underline decoration-marigold decoration-2 underline-offset-4">{t('uploadInstead')}</button>
                    </div>
                  )}
                </div>
              )}
              {step === 'done' && profile && (
                <div className="mx-auto max-w-3xl">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {(Object.keys(MEASURE_LABEL) as MeasureKey[]).filter((k) => profile.values[k] != null).map((k, i) => (
                      <motion.div key={k} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }}
                        className={cn('rounded-3xl p-5', profile.confidence[k] === 'low' ? 'bg-marigold/15 ring-2 ring-marigold' : 'bg-ivory')}>
                        <p className="text-sm font-bold text-muted">{mt.label(k)}</p>
                        <p className="mt-1 font-display text-4xl tabular-nums"><CountUp to={profile.values[k]!} /><span className="ml-1 text-base text-muted">{c('cm')}</span></p>
                        {profile.confidence[k] === 'low' && <p className="mt-1 text-xs font-bold text-kumkum-deep">{t('checkThis')}</p>}
                      </motion.div>
                    ))}
                  </div>
                  {notes.map((n) => <p key={n} className="mx-auto mt-4 max-w-2xl rounded-2xl bg-marigold/12 px-4 py-3 text-center text-sm font-semibold text-ink">{n}</p>)}
                  <div className="mt-6"><SizeGuide values={profile.values} /></div>
                  <div className="mt-8 flex flex-wrap justify-center gap-3">
                    <ArrowButton to="/studio/measurements">{t('review')}</ArrowButton>
                    <ArrowButton to="/trial-room">{t('tryOn')}</ArrowButton>
                  </div>
                  <p className="mt-6 text-center text-sm text-muted">{t('deleted')} <button className="font-bold underline" onClick={() => setStep('height')}>{t('scanAgain')}</button></p>
                </div>
              )}
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  )
}
