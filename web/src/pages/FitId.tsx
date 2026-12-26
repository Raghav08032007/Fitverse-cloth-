import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { BarChart3, Check, Eye, Fingerprint, Lock, Ruler, ShieldCheck, Shirt, Store, UserRound, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { DepthButton } from '../components/buttons/DepthButton'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { api, ApiError, fitid, sizeReport, type FitIdScope } from '../lib/api'
import { firstName, useMe } from '../lib/auth'
import { cn } from '../lib/cn'
import { locale, useT, words } from '../lib/i18n'

const SCOPE_ICON: Record<FitIdScope, typeof Ruler> = { size: Shirt, measurements: Ruler, profile: UserRound }
const CW = words({
  en: { checking: 'Checking the request', bad: "This link isn't valid", goBack: 'Go back to the store and try again.', connecting: 'Connecting you to {brand}',
    kicker: 'Fit ID', wants: '<k>{brand}</k> would like your Fit ID', from: 'From <b>{site}</b>.',
    why: 'Say yes and their shop shows your size on every product, without measuring again.', measured: 'Measured with FitVerse', notMeasured: 'No measurements yet',
    canSee: "They'll be able to see", 'scope.size': 'Your size', 'scope.measurements': 'Your measurements', 'scope.profile': 'Your name',
    'note.size': 'They see a size such as "M" for their own products. Not your measurements.',
    'note.measurements': 'Chest, waist, hips and the rest, in cm, as on your latest Body Scan.', 'note.profile': 'Only your first name.',
    noScan: "You haven't measured yet, so they'll see nothing until you do a <scan>Body Scan</scan>.",
    listed: "Every time they look, it's listed under <b>My Fit ID → Who saw my data</b>.", takeBack: 'You can take it back at any time, and they lose access at once.',
    separate: "Stores can't see each other's customers: each gets a different ID for you.", allow: 'Allow', notNow: 'Not now',
    declined: 'No problem: nothing was shared. You can close this window.', connectingShort: 'Connecting…', goThere: "You're connected to {store}. Go back to their page.",
    closes: 'Connected to {store}. This window closes by itself.', failed: "That didn't work. Go back to the store and try again." },
  ta: { checking: 'கோரிக்கையைச் சரிபார்க்கிறது', bad: 'இந்த இணைப்பு சரியானதல்ல', goBack: 'கடைக்குத் திரும்பிச் சென்று மீண்டும் முயலுங்கள்.', connecting: '{brand}-உடன் இணைக்கிறது',
    kicker: 'ஃபிட் ஐடி', wants: '<k>{brand}</k> உங்கள் ஃபிட் ஐடியைக் கேட்கிறது', from: '<b>{site}</b>-இலிருந்து.',
    why: 'சரி என்றால், மீண்டும் அளக்காமலேயே அவர்களின் கடை ஒவ்வொரு பொருளிலும் உங்கள் சைஸைக் காட்டும்.', measured: 'FitVerse மூலம் அளக்கப்பட்டது', notMeasured: 'இன்னும் அளவுகள் இல்லை',
    canSee: 'அவர்களால் பார்க்க முடிவது', 'scope.size': 'உங்கள் சைஸ்', 'scope.measurements': 'உங்கள் அளவுகள்', 'scope.profile': 'உங்கள் பெயர்',
    'note.size': 'அவர்களின் சொந்தப் பொருட்களுக்கு "M" போன்ற சைஸை மட்டும் பார்ப்பார்கள். உங்கள் அளவுகளை அல்ல.',
    'note.measurements': 'மார்பு, இடுப்பு, ஹிப் மற்றும் பிற அளவுகள், செ.மீ.-இல், உங்கள் கடைசி பாடி ஸ்கேனில் உள்ளபடி.', 'note.profile': 'உங்கள் முதல் பெயர் மட்டும்.',
    noScan: 'நீங்கள் இன்னும் அளக்கவில்லை; <scan>பாடி ஸ்கேன்</scan> செய்யும் வரை அவர்களுக்கு எதுவும் தெரியாது.',
    listed: 'அவர்கள் ஒவ்வொரு முறை பார்க்கும்போதும் <b>என் ஃபிட் ஐடி → என் தகவலைப் பார்த்தவர்கள்</b> பகுதியில் பட்டியலிடப்படும்.', takeBack: 'எப்போது வேண்டுமானாலும் திரும்பப் பெறலாம்; உடனே அவர்களின் அனுமதி போய்விடும்.',
    separate: 'கடைகள் ஒன்றின் வாடிக்கையாளர்களை மற்றொன்று பார்க்க முடியாது: ஒவ்வொன்றுக்கும் உங்களுக்கு வேறு ஐடி.', allow: 'அனுமதி', notNow: 'இப்போது வேண்டாம்',
    declined: 'பரவாயில்லை: எதுவும் பகிரப்படவில்லை. இந்தச் சாளரத்தை மூடலாம்.', connectingShort: 'இணைக்கிறது…', goThere: '{store}-உடன் இணைந்துவிட்டீர்கள். அவர்களின் பக்கத்துக்குத் திரும்புங்கள்.',
    closes: '{store}-உடன் இணைந்தது. இந்தச் சாளரம் தானாக மூடும்.', failed: 'அது வேலை செய்யவில்லை. கடைக்குத் திரும்பிச் சென்று மீண்டும் முயலுங்கள்.' },
  hi: { checking: 'अनुरोध जाँचा जा रहा है', bad: 'यह लिंक सही नहीं है', goBack: 'दुकान पर वापस जाकर फिर कोशिश करें।', connecting: '{brand} से जोड़ा जा रहा है',
    kicker: 'फ़िट आईडी', wants: '<k>{brand}</k> आपकी फ़िट आईडी माँग रहा है', from: '<b>{site}</b> से।',
    why: 'हाँ कहने पर उनकी दुकान बिना दोबारा नापे हर प्रोडक्ट पर आपका साइज़ दिखाएगी।', measured: 'FitVerse से नापा गया', notMeasured: 'अभी कोई नाप नहीं',
    canSee: 'वे यह देख पाएँगे', 'scope.size': 'आपका साइज़', 'scope.measurements': 'आपके नाप', 'scope.profile': 'आपका नाम',
    'note.size': 'वे अपने प्रोडक्ट के लिए "M" जैसा साइज़ ही देखेंगे। आपके नाप नहीं।',
    'note.measurements': 'छाती, कमर, कूल्हे और बाकी नाप, सेमी में, आपके पिछले बॉडी स्कैन के अनुसार।', 'note.profile': 'सिर्फ़ आपका पहला नाम।',
    noScan: 'आपने अभी नाप नहीं दिया है, इसलिए <scan>बॉडी स्कैन</scan> करने तक उन्हें कुछ नहीं दिखेगा।',
    listed: 'हर बार जब वे देखेंगे, यह <b>मेरी फ़िट आईडी → मेरा डेटा किसने देखा</b> में दर्ज होगा।', takeBack: 'आप कभी भी इसे वापस ले सकते हैं, और उनकी पहुँच तुरंत खत्म हो जाएगी।',
    separate: 'दुकानें एक-दूसरे के ग्राहक नहीं देख सकतीं: हर दुकान को आपकी अलग आईडी मिलती है।', allow: 'अनुमति दें', notNow: 'अभी नहीं',
    declined: 'कोई बात नहीं: कुछ भी शेयर नहीं हुआ। आप यह विंडो बंद कर सकते हैं।', connectingShort: 'जोड़ा जा रहा है…', goThere: 'आप {store} से जुड़ गए हैं। उनके पेज पर वापस जाएँ।',
    closes: '{store} से जुड़ गए। यह विंडो अपने-आप बंद हो जाएगी।', failed: 'यह नहीं हो पाया। दुकान पर वापस जाकर फिर कोशिश करें।' },
  te: { checking: 'అభ్యర్థనను పరిశీలిస్తున్నాము', bad: 'ఈ లింక్ సరైనది కాదు', goBack: 'దుకాణానికి తిరిగి వెళ్ళి మళ్ళీ ప్రయత్నించండి.', connecting: 'మిమ్మల్ని {brand}తో కలుపుతున్నాము',
    kicker: 'ఫిట్ ఐడీ', wants: '<k>{brand}</k> మీ ఫిట్ ఐడీని అడుగుతోంది', from: '<b>{site}</b> నుండి.',
    why: 'అవును అంటే, మళ్ళీ కొలవకుండానే వారి దుకాణం ప్రతి ఉత్పత్తిపై మీ సైజు చూపిస్తుంది.', measured: 'FitVerseతో కొలిచారు', notMeasured: 'ఇంకా కొలతలు లేవు',
    canSee: 'వారు చూడగలిగేవి', 'scope.size': 'మీ సైజు', 'scope.measurements': 'మీ కొలతలు', 'scope.profile': 'మీ పేరు',
    'note.size': 'వారి ఉత్పత్తులకు "M" లాంటి సైజు మాత్రమే చూస్తారు. మీ కొలతలు కాదు.',
    'note.measurements': 'ఛాతీ, నడుము, హిప్ మొదలైనవి, సెం.మీ.లలో, మీ తాజా బాడీ స్కాన్‌లో ఉన్నట్టు.', 'note.profile': 'మీ మొదటి పేరు మాత్రమే.',
    noScan: 'మీరు ఇంకా కొలవలేదు, కాబట్టి మీరు <scan>బాడీ స్కాన్</scan> చేసే వరకు వారికి ఏమీ కనిపించదు.',
    listed: 'వారు చూసిన ప్రతిసారీ <b>నా ఫిట్ ఐడీ → నా డేటా ఎవరు చూశారు</b>లో నమోదవుతుంది.', takeBack: 'ఎప్పుడైనా వెనక్కి తీసుకోవచ్చు, వెంటనే వారి యాక్సెస్ పోతుంది.',
    separate: 'దుకాణాలు ఒకరి కస్టమర్లను మరొకరు చూడలేవు: ఒక్కో దుకాణానికి మీకు వేరే ఐడీ ఉంటుంది.', allow: 'అనుమతించండి', notNow: 'ఇప్పుడు వద్దు',
    declined: 'పర్వాలేదు: ఏమీ షేర్ కాలేదు. ఈ విండో మూసివేయవచ్చు.', connectingShort: 'కలుపుతోంది…', goThere: 'మీరు {store}తో కనెక్ట్ అయ్యారు. వారి పేజీకి తిరిగి వెళ్ళండి.',
    closes: '{store}తో కనెక్ట్ అయింది. ఈ విండో దానంతట అదే మూసుకుంటుంది.', failed: 'అది పని చేయలేదు. దుకాణానికి తిరిగి వెళ్ళి మళ్ళీ ప్రయత్నించండి.' },
  kn: { checking: 'ವಿನಂತಿಯನ್ನು ಪರಿಶೀಲಿಸುತ್ತಿದ್ದೇವೆ', bad: 'ಈ ಲಿಂಕ್ ಸರಿಯಾಗಿಲ್ಲ', goBack: 'ಅಂಗಡಿಗೆ ಹಿಂತಿರುಗಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.', connecting: 'ನಿಮ್ಮನ್ನು {brand} ಜೊತೆ ಸಂಪರ್ಕಿಸುತ್ತಿದ್ದೇವೆ',
    kicker: 'ಫಿಟ್ ಐಡಿ', wants: '<k>{brand}</k> ನಿಮ್ಮ ಫಿಟ್ ಐಡಿ ಕೇಳುತ್ತಿದೆ', from: '<b>{site}</b> ಇಂದ.',
    why: 'ಹೌದು ಎಂದರೆ, ಮತ್ತೆ ಅಳೆಯದೆಯೇ ಅವರ ಅಂಗಡಿ ಪ್ರತಿ ಉತ್ಪನ್ನದಲ್ಲಿ ನಿಮ್ಮ ಸೈಜ್ ತೋರಿಸುತ್ತದೆ.', measured: 'FitVerse ಮೂಲಕ ಅಳೆಯಲಾಗಿದೆ', notMeasured: 'ಇನ್ನೂ ಅಳತೆಗಳಿಲ್ಲ',
    canSee: 'ಅವರು ನೋಡಬಹುದಾದವು', 'scope.size': 'ನಿಮ್ಮ ಸೈಜ್', 'scope.measurements': 'ನಿಮ್ಮ ಅಳತೆಗಳು', 'scope.profile': 'ನಿಮ್ಮ ಹೆಸರು',
    'note.size': 'ಅವರ ಉತ್ಪನ್ನಗಳಿಗೆ "M" ನಂತಹ ಸೈಜ್ ಮಾತ್ರ ನೋಡುತ್ತಾರೆ. ನಿಮ್ಮ ಅಳತೆಗಳಲ್ಲ.',
    'note.measurements': 'ಎದೆ, ಸೊಂಟ, ಹಿಪ್ ಇತ್ಯಾದಿ, ಸೆಂ.ಮೀ.ಗಳಲ್ಲಿ, ನಿಮ್ಮ ಇತ್ತೀಚಿನ ಬಾಡಿ ಸ್ಕ್ಯಾನ್‌ನಲ್ಲಿರುವಂತೆ.', 'note.profile': 'ನಿಮ್ಮ ಮೊದಲ ಹೆಸರು ಮಾತ್ರ.',
    noScan: 'ನೀವು ಇನ್ನೂ ಅಳೆದಿಲ್ಲ, ಹಾಗಾಗಿ ನೀವು <scan>ಬಾಡಿ ಸ್ಕ್ಯಾನ್</scan> ಮಾಡುವವರೆಗೆ ಅವರಿಗೆ ಏನೂ ಕಾಣುವುದಿಲ್ಲ.',
    listed: 'ಅವರು ನೋಡಿದ ಪ್ರತಿ ಬಾರಿ <b>ನನ್ನ ಫಿಟ್ ಐಡಿ → ನನ್ನ ಡೇಟಾ ಯಾರು ನೋಡಿದರು</b> ಅಡಿಯಲ್ಲಿ ದಾಖಲಾಗುತ್ತದೆ.', takeBack: 'ಯಾವಾಗ ಬೇಕಾದರೂ ಹಿಂಪಡೆಯಬಹುದು, ತಕ್ಷಣ ಅವರ ಪ್ರವೇಶ ಹೋಗುತ್ತದೆ.',
    separate: 'ಅಂಗಡಿಗಳು ಒಬ್ಬರ ಗ್ರಾಹಕರನ್ನು ಇನ್ನೊಬ್ಬರು ನೋಡಲಾರವು: ಪ್ರತಿ ಅಂಗಡಿಗೆ ನಿಮಗೆ ಬೇರೆ ಐಡಿ ಇರುತ್ತದೆ.', allow: 'ಅನುಮತಿಸಿ', notNow: 'ಈಗ ಬೇಡ',
    declined: 'ಪರವಾಗಿಲ್ಲ: ಏನನ್ನೂ ಹಂಚಿಕೊಂಡಿಲ್ಲ. ಈ ವಿಂಡೋ ಮುಚ್ಚಬಹುದು.', connectingShort: 'ಸಂಪರ್ಕಿಸುತ್ತಿದೆ…', goThere: 'ನೀವು {store} ಜೊತೆ ಸಂಪರ್ಕಗೊಂಡಿದ್ದೀರಿ. ಅವರ ಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ.',
    closes: '{store} ಜೊತೆ ಸಂಪರ್ಕಗೊಂಡಿದೆ. ಈ ವಿಂಡೋ ತಾನಾಗಿಯೇ ಮುಚ್ಚಿಕೊಳ್ಳುತ್ತದೆ.', failed: 'ಅದು ಕೆಲಸ ಮಾಡಲಿಲ್ಲ. ಅಂಗಡಿಗೆ ಹಿಂತಿರುಗಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.' },
  ml: { checking: 'അഭ്യർത്ഥന പരിശോധിക്കുന്നു', bad: 'ഈ ലിങ്ക് ശരിയല്ല', goBack: 'കടയിലേക്ക് മടങ്ങി വീണ്ടും ശ്രമിക്കുക.', connecting: 'നിങ്ങളെ {brand}-മായി ബന്ധിപ്പിക്കുന്നു',
    kicker: 'ഫിറ്റ് ഐഡി', wants: '<k>{brand}</k> നിങ്ങളുടെ ഫിറ്റ് ഐഡി ചോദിക്കുന്നു', from: '<b>{site}</b>-ൽ നിന്ന്.',
    why: 'അതെ എന്ന് പറഞ്ഞാൽ, വീണ്ടും അളക്കാതെ തന്നെ അവരുടെ കട എല്ലാ ഉൽപ്പന്നങ്ങളിലും നിങ്ങളുടെ സൈസ് കാണിക്കും.', measured: 'FitVerse ഉപയോഗിച്ച് അളന്നു', notMeasured: 'ഇതുവരെ അളവുകളില്ല',
    canSee: 'അവർക്ക് കാണാനാകുന്നത്', 'scope.size': 'നിങ്ങളുടെ സൈസ്', 'scope.measurements': 'നിങ്ങളുടെ അളവുകൾ', 'scope.profile': 'നിങ്ങളുടെ പേര്',
    'note.size': 'അവരുടെ ഉൽപ്പന്നങ്ങൾക്ക് "M" പോലുള്ള സൈസ് മാത്രം കാണും. നിങ്ങളുടെ അളവുകളല്ല.',
    'note.measurements': 'നെഞ്ച്, അരക്കെട്ട്, ഹിപ്പ് തുടങ്ങിയവ, സെ.മീ.-ൽ, നിങ്ങളുടെ ഏറ്റവും പുതിയ ബോഡി സ്കാനിലേതുപോലെ.', 'note.profile': 'നിങ്ങളുടെ ആദ്യ പേര് മാത്രം.',
    noScan: 'നിങ്ങൾ ഇതുവരെ അളന്നിട്ടില്ല, അതിനാൽ <scan>ബോഡി സ്കാൻ</scan> ചെയ്യുന്നതുവരെ അവർക്ക് ഒന്നും കാണാനാവില്ല.',
    listed: 'അവർ നോക്കുന്ന ഓരോ തവണയും <b>എന്റെ ഫിറ്റ് ഐഡി → എന്റെ ഡാറ്റ ആര് കണ്ടു</b> എന്നതിൽ രേഖപ്പെടുത്തും.', takeBack: 'എപ്പോൾ വേണമെങ്കിലും തിരിച്ചെടുക്കാം, ഉടൻ അവരുടെ ആക്‌സസ് ഇല്ലാതാകും.',
    separate: 'കടകൾക്ക് പരസ്പരം ഉപഭോക്താക്കളെ കാണാനാവില്ല: ഓരോ കടയ്ക്കും നിങ്ങൾക്ക് വ്യത്യസ്ത ഐഡിയാണ്.', allow: 'അനുവദിക്കുക', notNow: 'ഇപ്പോൾ വേണ്ട',
    declined: 'കുഴപ്പമില്ല: ഒന്നും പങ്കിട്ടിട്ടില്ല. ഈ വിൻഡോ അടയ്ക്കാം.', connectingShort: 'ബന്ധിപ്പിക്കുന്നു…', goThere: 'നിങ്ങൾ {store}-മായി ബന്ധിപ്പിച്ചു. അവരുടെ പേജിലേക്ക് മടങ്ങുക.',
    closes: '{store}-മായി ബന്ധിപ്പിച്ചു. ഈ വിൻഡോ തനിയെ അടയും.', failed: 'അത് നടന്നില്ല. കടയിലേക്ക് മടങ്ങി വീണ്ടും ശ്രമിക്കുക.' },
})

/** The card that looks like an ID: used on the consent screen and on My Fit ID. */
function IdCard({ name, sub, className }: { name: string; sub: string; className?: string }) {
  return (
    <motion.div
      initial={{ rotateX: 18, rotateY: -14, y: 20, opacity: 0 }} animate={{ rotateX: 6, rotateY: -8, y: 0, opacity: 1 }}
      whileHover={{ rotateX: 0, rotateY: 0 }} transition={{ type: 'spring', stiffness: 120, damping: 14 }} style={{ transformPerspective: 900 }}
      className={cn('relative overflow-hidden rounded-[28px] bg-[linear-gradient(135deg,#1c1612,#3a2a1f_55%,#7a4a14)] p-6 text-ivory shadow-[0_30px_60px_-28px_rgb(0_0_0/.8)]', className)}
    >
      <span className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-marigold/25 blur-2xl" aria-hidden />
      <span className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(115deg,transparent_0_14px,rgb(255_255_255/.035)_14px_15px)]" aria-hidden />
      <div className="relative flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-[0.2em] text-marigold">FitVerse · Fit ID</span>
        <Fingerprint className="size-7 text-marigold" aria-hidden />
      </div>
      <p className="relative mt-8 font-display text-3xl leading-tight">{name}</p>
      <p className="relative mt-1 text-sm text-ivory/70">{sub}</p>
    </motion.div>
  )
}

/** /fitid/authorize: a store asks to see your Fit ID. */
export default function FitIdConsent() {
  const loc = useLocation()
  const query = loc.search.replace(/^\?/, '')
  const { data: me } = useMe()
  const req = useQuery({ queryKey: ['fitid-request', query], queryFn: () => fitid.request(query), retry: false })
  const [busy, setBusy] = useState<'yes' | 'no' | null>(null)
  const auto = useRef(false)
  const t = useT(CW)

  async function decide(allow: boolean) {
    setBusy(allow ? 'yes' : 'no')
    try {
      const { redirect } = await fitid.decide(query, allow)
      window.location.assign(redirect)
    } catch {
      setBusy(null)
    }
  }
  // already allowed everything asked for: carry straight on, as "Sign in with ..." buttons do
  useEffect(() => {
    if (req.data?.alreadyAllowed && !auto.current) { auto.current = true; decide(true) }
  }, [req.data]) // eslint-disable-line react-hooks/exhaustive-deps

  if (req.isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label={t('checking')} /></div>
  if (req.error || !req.data) {
    return (
      <section className="wrap max-w-lg pb-20 pt-[120px]" data-testid="fitid-bad">
        <h1 className="text-4xl">{t('bad')}</h1>
        <p className="mt-3 text-muted">{req.error instanceof ApiError ? req.error.message : t('goBack')}</p>
      </section>
    )
  }
  const r = req.data
  if (r.alreadyAllowed) return <div className="grid min-h-[100svh] place-items-center text-center text-kumkum"><RingsLoader label={t('connecting', { brand: r.client.brand })} /><p className="mt-4 text-muted">{t('connecting', { brand: r.client.brand })}…</p></div>

  return (
    <section className="min-h-[100svh] bg-[radial-gradient(circle_at_80%_0%,#fff3dc,var(--color-paper)_50%)] pb-20 pt-[104px]">
      <div className="wrap grid max-w-4xl items-start gap-10 md:grid-cols-[1fr_1.1fr]">
        <div>
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">{t('kicker')}</p>
          <h1 className="mt-2 text-4xl leading-[1.05] sm:text-5xl" data-testid="fitid-title">{t.rich('wants', { k: (x) => <span className="text-kumkum">{x}</span> }, { brand: r.client.brand })}</h1>
          <p className="mt-3 text-muted">{r.client.site ? <>{t.rich('from', { b: (x) => <b className="text-ink">{x}</b> }, { site: r.client.site })} </> : null}{t('why')}</p>
          <IdCard className="mt-8 max-w-sm" name={firstName(me)} sub={r.hasMeasurements ? t('measured') : t('notMeasured')} />
        </div>

        <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
          className="rounded-[32px] bg-white p-6 shadow-[0_24px_50px_-30px_rgb(22_18_15/.55)]" data-testid="fitid-consent">
          <h2 className="font-display text-2xl">{t('canSee')}</h2>
          <ul className="mt-4 grid gap-3">
            {r.scopes.map((s, i) => {
              const Icon = SCOPE_ICON[s.key]
              return (
                <motion.li key={s.key} initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.07 }}
                  className="flex gap-3 rounded-2xl bg-paper p-4" data-scope={s.key}>
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-marigold/30"><Icon className="size-5" aria-hidden /></span>
                  <span><b className="block">{t.lang === 'en' ? s.label : t(`scope.${s.key}`)}</b><span className="text-sm text-muted">{t(`note.${s.key}`)}</span></span>
                </motion.li>
              )
            })}
          </ul>
          {!r.hasMeasurements && <p className="mt-4 rounded-2xl bg-marigold/20 p-3 text-sm">{t.rich('noScan', { scan: (x) => <Link to="/studio/scan" className="font-bold underline">{x}</Link> })}</p>}
          <ul className="mt-5 grid gap-1.5 text-sm text-muted">
            <li className="flex gap-2"><Eye className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{t.rich('listed', { b: (x) => <b className="text-ink">{x}</b> })}</span></li>
            <li className="flex gap-2"><Lock className="mt-0.5 size-4 shrink-0" aria-hidden /> {t('takeBack')}</li>
            <li className="flex gap-2"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /> {t('separate')}</li>
          </ul>
          <div className="mt-6 grid gap-3 sm:grid-cols-[1fr_auto]">
            <DepthButton onClick={() => decide(true)} busy={busy === 'yes'} disabled={!!busy}><Check className="size-5" aria-hidden /> {t('allow')}</DepthButton>
            <button type="button" onClick={() => decide(false)} disabled={!!busy} className="min-h-14 rounded-2xl bg-ink/5 px-6 font-bold hover:bg-ink/10 disabled:opacity-60">{t('notNow')}</button>
          </div>
        </motion.div>
      </div>
    </section>
  )
}

/** /fitid/done: hands the one-time code back to the store page that opened this window. */
export function FitIdDone() {
  const params = useMemo(() => new URLSearchParams(window.location.search), [])
  const code = params.get('code'), state = params.get('state'), error = params.get('error')
  const t = useT(CW)
  const [msg, setMsg] = useState(error ? t('declined') : t('connectingShort'))
  useEffect(() => {
    if (!code) { setTimeout(() => window.close(), 1200); return }
    fitid.codeOrigins(code).then(({ origins, store }) => {
      const opener = window.opener as Window | null
      if (!opener) return setMsg(t('goThere', { store }))
      // only the store's own pages can receive it: postMessage drops it for any other origin
      for (const o of origins) opener.postMessage({ type: 'fitverse:fitid', code, state }, o)
      setMsg(t('closes', { store }))
      setTimeout(() => window.close(), 600)
    }).catch((e) => setMsg(e instanceof ApiError ? e.message : t('failed')))
  }, [code, state, t])
  return (
    <main id="main" className="grid min-h-[100svh] place-items-center bg-paper p-6 text-center">
      <div><Fingerprint className="mx-auto size-12 text-kumkum" aria-hidden /><p className="mt-4 text-lg font-semibold" data-testid="fitid-done">{msg}</p></div>
    </main>
  )
}

type MWKey = keyof typeof MW.en
/** A server-sent option in the shopper's language; the server's own label if it's one we don't know. */
const named = (t: (k: MWKey) => string, key: string, fallback: string) => (key in MW.en ? t(key as MWKey) : fallback)

const MW = words({
  en: { taken: 'Access taken back', kicker: 'Fit ID', title: 'Your size, everywhere you shop',
    lead: 'Shops with a "Fit ID" button can show your size on every product. They see only what you allow, every look is listed here, and you can take it back at any time.',
    measured: 'Measured {date}', notMeasured: 'Not measured yet', shops: 'Shops with your Fit ID', loading: 'Loading',
    noShops: "No shop has your Fit ID. When a shop asks, you'll see exactly what they want before you say yes.",
    since: 'since {date}', lastLooked: 'last looked {date}', notUsed: 'not used yet', yesTake: 'Yes, take it back', keep: 'Keep', takeBack: 'Take back access',
    whoSaw: 'Who saw my data', last100: 'The last 100 times a shop read your Fit ID.', nobody: 'Nobody yet.', saw: '<b>{brand}</b> saw {what}',
    noMeasurements: 'no measurements yet', 'what.size': 'your size', 'what.measurements': 'your measurements', 'what.profile': 'your name',
    saved: 'Saved', joined: "You're in the next report", left: "You're out of the next report", report: 'India Size Report',
    reportLead: 'Help brands make sizes that fit Indian bodies. If you join, your latest measurements are counted <b>anonymously</b> in the <link>monthly report</link>: only in groups of about 50 or more, with a little random noise, so no one can be picked out. Leave any time.',
    where: 'Where do you live?', which: 'Which size charts fit you?', age: 'Age (optional)', save: 'Save', countMe: 'Count me in', leave: 'Leave the report',
    counted: "You're counted from the next report",
    'region.south': 'South', 'region.north': 'North', 'region.east': 'East', 'region.west': 'West', 'region.central': 'Central', 'region.northeast': 'North-East',
    'sizes.women': "Women's sizes", 'sizes.men': "Men's sizes" },
  ta: { taken: 'அனுமதி திரும்பப் பெறப்பட்டது', kicker: 'ஃபிட் ஐடி', title: 'நீங்கள் வாங்கும் எல்லா இடத்திலும் உங்கள் சைஸ்',
    lead: '"ஃபிட் ஐடி" பொத்தான் உள்ள கடைகள் ஒவ்வொரு பொருளிலும் உங்கள் சைஸைக் காட்டலாம். நீங்கள் அனுமதிப்பதை மட்டுமே பார்ப்பார்கள்; ஒவ்வொரு முறையும் இங்கே பட்டியலிடப்படும்; எப்போது வேண்டுமானாலும் திரும்பப் பெறலாம்.',
    measured: '{date} அன்று அளக்கப்பட்டது', notMeasured: 'இன்னும் அளக்கவில்லை', shops: 'உங்கள் ஃபிட் ஐடி உள்ள கடைகள்', loading: 'ஏற்றுகிறது',
    noShops: 'எந்தக் கடையிடமும் உங்கள் ஃபிட் ஐடி இல்லை. ஒரு கடை கேட்கும்போது, சரி என்று சொல்வதற்கு முன் அவர்கள் என்ன கேட்கிறார்கள் என்று சரியாகப் பார்ப்பீர்கள்.',
    since: '{date} முதல்', lastLooked: 'கடைசியாகப் பார்த்தது {date}', notUsed: 'இன்னும் பயன்படுத்தவில்லை', yesTake: 'ஆம், திரும்பப் பெறு', keep: 'வைத்திரு', takeBack: 'அனுமதியைத் திரும்பப் பெறு',
    whoSaw: 'என் தகவலைப் பார்த்தவர்கள்', last100: 'ஒரு கடை உங்கள் ஃபிட் ஐடியைப் படித்த கடைசி 100 முறைகள்.', nobody: 'இதுவரை யாரும் இல்லை.', saw: '<b>{brand}</b> {what} பார்த்தது',
    noMeasurements: 'இன்னும் அளவுகள் இல்லை', 'what.size': 'உங்கள் சைஸைப்', 'what.measurements': 'உங்கள் அளவுகளைப்', 'what.profile': 'உங்கள் பெயரைப்',
    saved: 'சேமிக்கப்பட்டது', joined: 'அடுத்த அறிக்கையில் நீங்கள் சேர்க்கப்படுவீர்கள்', left: 'அடுத்த அறிக்கையிலிருந்து நீங்கள் விலக்கப்பட்டீர்கள்', report: 'இந்திய சைஸ் அறிக்கை',
    reportLead: 'இந்திய உடல்களுக்குப் பொருந்தும் சைஸ்களை பிராண்டுகள் உருவாக்க உதவுங்கள். நீங்கள் சேர்ந்தால், உங்கள் சமீபத்திய அளவுகள் <link>மாத அறிக்கையில்</link> <b>பெயரில்லாமல்</b> எண்ணப்படும்: சுமார் 50 அல்லது அதற்கு மேற்பட்டோர் குழுக்களாக மட்டும், சிறிது சீரற்ற மாற்றத்துடன், அதனால் யாரையும் தனியாக அடையாளம் காண முடியாது. எப்போது வேண்டுமானாலும் விலகலாம்.',
    where: 'நீங்கள் எங்கே வசிக்கிறீர்கள்?', which: 'எந்த சைஸ் அட்டவணைகள் உங்களுக்குப் பொருந்தும்?', age: 'வயது (விருப்பம்)', save: 'சேமி', countMe: 'என்னையும் சேர்', leave: 'அறிக்கையிலிருந்து விலகு',
    counted: 'அடுத்த அறிக்கையிலிருந்து நீங்கள் எண்ணப்படுவீர்கள்',
    'region.south': 'தெற்கு', 'region.north': 'வடக்கு', 'region.east': 'கிழக்கு', 'region.west': 'மேற்கு', 'region.central': 'மத்திய', 'region.northeast': 'வடகிழக்கு',
    'sizes.women': 'பெண்கள் சைஸ்கள்', 'sizes.men': 'ஆண்கள் சைஸ்கள்' },
  hi: { taken: 'पहुँच वापस ले ली गई', kicker: 'फ़िट आईडी', title: 'आप जहाँ भी खरीदें, आपका साइज़',
    lead: '"फ़िट आईडी" बटन वाली दुकानें हर प्रोडक्ट पर आपका साइज़ दिखा सकती हैं। वे सिर्फ़ वही देखती हैं जिसकी आप अनुमति दें, हर बार यहाँ दर्ज होता है, और आप कभी भी इसे वापस ले सकते हैं।',
    measured: '{date} को नापा गया', notMeasured: 'अभी नापा नहीं गया', shops: 'आपकी फ़िट आईडी वाली दुकानें', loading: 'लोड हो रहा है',
    noShops: 'किसी दुकान के पास आपकी फ़िट आईडी नहीं है। जब कोई दुकान माँगेगी, हाँ कहने से पहले आप ठीक-ठीक देखेंगे कि वे क्या चाहते हैं।',
    since: '{date} से', lastLooked: 'पिछली बार देखा {date}', notUsed: 'अभी इस्तेमाल नहीं हुआ', yesTake: 'हाँ, वापस लें', keep: 'रहने दें', takeBack: 'पहुँच वापस लें',
    whoSaw: 'मेरा डेटा किसने देखा', last100: 'पिछली 100 बार जब किसी दुकान ने आपकी फ़िट आईडी पढ़ी।', nobody: 'अभी तक किसी ने नहीं।', saw: '<b>{brand}</b> ने {what} देखा',
    noMeasurements: 'अभी कोई नाप नहीं', 'what.size': 'आपका साइज़', 'what.measurements': 'आपके नाप', 'what.profile': 'आपका नाम',
    saved: 'सेव हो गया', joined: 'आप अगली रिपोर्ट में शामिल हैं', left: 'आप अगली रिपोर्ट से बाहर हैं', report: 'इंडिया साइज़ रिपोर्ट',
    reportLead: 'ब्रांड्स को भारतीय शरीर पर फ़िट होने वाले साइज़ बनाने में मदद करें। जुड़ने पर आपके ताज़ा नाप <link>मासिक रिपोर्ट</link> में <b>बिना नाम के</b> गिने जाते हैं: सिर्फ़ लगभग 50 या उससे ज़्यादा लोगों के समूहों में, थोड़े रैंडम बदलाव के साथ, ताकि किसी को अलग से पहचाना न जा सके। कभी भी छोड़ सकते हैं।',
    where: 'आप कहाँ रहते हैं?', which: 'कौन-से साइज़ चार्ट आप पर फ़िट होते हैं?', age: 'उम्र (वैकल्पिक)', save: 'सेव करें', countMe: 'मुझे शामिल करें', leave: 'रिपोर्ट छोड़ें',
    counted: 'अगली रिपोर्ट से आप गिने जाएँगे',
    'region.south': 'दक्षिण', 'region.north': 'उत्तर', 'region.east': 'पूर्व', 'region.west': 'पश्चिम', 'region.central': 'मध्य', 'region.northeast': 'पूर्वोत्तर',
    'sizes.women': 'महिलाओं के साइज़', 'sizes.men': 'पुरुषों के साइज़' },
  te: { taken: 'యాక్సెస్ వెనక్కి తీసుకున్నారు', kicker: 'ఫిట్ ఐడీ', title: 'మీరు షాపింగ్ చేసే ప్రతిచోటా మీ సైజు',
    lead: '"ఫిట్ ఐడీ" బటన్ ఉన్న దుకాణాలు ప్రతి ఉత్పత్తిపై మీ సైజు చూపించగలవు. మీరు అనుమతించినది మాత్రమే చూస్తాయి, ప్రతిసారీ ఇక్కడ నమోదవుతుంది, ఎప్పుడైనా వెనక్కి తీసుకోవచ్చు.',
    measured: '{date}న కొలిచారు', notMeasured: 'ఇంకా కొలవలేదు', shops: 'మీ ఫిట్ ఐడీ ఉన్న దుకాణాలు', loading: 'లోడ్ అవుతోంది',
    noShops: 'ఏ దుకాణానికీ మీ ఫిట్ ఐడీ లేదు. ఏదైనా దుకాణం అడిగినప్పుడు, మీరు అవును అనే ముందే వారికి ఏం కావాలో స్పష్టంగా చూస్తారు.',
    since: '{date} నుండి', lastLooked: 'చివరిసారి చూసింది {date}', notUsed: 'ఇంకా వాడలేదు', yesTake: 'అవును, వెనక్కి తీసుకోండి', keep: 'ఉంచండి', takeBack: 'యాక్సెస్ వెనక్కి తీసుకోండి',
    whoSaw: 'నా డేటా ఎవరు చూశారు', last100: 'ఒక దుకాణం మీ ఫిట్ ఐడీ చదివిన చివరి 100 సార్లు.', nobody: 'ఇంకా ఎవరూ లేరు.', saw: '<b>{brand}</b> {what} చూసింది',
    noMeasurements: 'ఇంకా కొలతలు లేవు', 'what.size': 'మీ సైజు', 'what.measurements': 'మీ కొలతలు', 'what.profile': 'మీ పేరు',
    saved: 'సేవ్ అయింది', joined: 'తర్వాతి రిపోర్ట్‌లో మీరు ఉన్నారు', left: 'తర్వాతి రిపోర్ట్‌లో మీరు లేరు', report: 'ఇండియా సైజ్ రిపోర్ట్',
    reportLead: 'భారతీయ శరీరాలకు సరిపోయే సైజులు చేయడంలో బ్రాండ్‌లకు సహాయం చేయండి. మీరు చేరితే, మీ తాజా కొలతలు <link>నెలవారీ రిపోర్ట్</link>లో <b>పేరు లేకుండా</b> లెక్కించబడతాయి: సుమారు 50 లేదా అంతకంటే ఎక్కువ మంది గుంపులలో మాత్రమే, కొద్దిగా యాదృచ్ఛిక మార్పుతో, కాబట్టి ఎవరినీ గుర్తించలేరు. ఎప్పుడైనా వైదొలగవచ్చు.',
    where: 'మీరు ఎక్కడ నివసిస్తున్నారు?', which: 'ఏ సైజు చార్ట్‌లు మీకు సరిపోతాయి?', age: 'వయసు (ఐచ్ఛికం)', save: 'సేవ్ చేయండి', countMe: 'నన్ను చేర్చండి', leave: 'రిపోర్ట్ నుండి వైదొలగండి',
    counted: 'తర్వాతి రిపోర్ట్ నుండి మిమ్మల్ని లెక్కిస్తాము',
    'region.south': 'దక్షిణం', 'region.north': 'ఉత్తరం', 'region.east': 'తూర్పు', 'region.west': 'పడమర', 'region.central': 'మధ్య', 'region.northeast': 'ఈశాన్యం',
    'sizes.women': 'మహిళల సైజులు', 'sizes.men': 'పురుషుల సైజులు' },
  kn: { taken: 'ಪ್ರವೇಶ ಹಿಂಪಡೆಯಲಾಗಿದೆ', kicker: 'ಫಿಟ್ ಐಡಿ', title: 'ನೀವು ಶಾಪಿಂಗ್ ಮಾಡುವ ಎಲ್ಲೆಡೆ ನಿಮ್ಮ ಸೈಜ್',
    lead: '"ಫಿಟ್ ಐಡಿ" ಬಟನ್ ಇರುವ ಅಂಗಡಿಗಳು ಪ್ರತಿ ಉತ್ಪನ್ನದಲ್ಲಿ ನಿಮ್ಮ ಸೈಜ್ ತೋರಿಸಬಲ್ಲವು. ನೀವು ಅನುಮತಿಸಿದ್ದನ್ನು ಮಾತ್ರ ನೋಡುತ್ತವೆ, ಪ್ರತಿ ಬಾರಿ ಇಲ್ಲಿ ದಾಖಲಾಗುತ್ತದೆ, ಯಾವಾಗ ಬೇಕಾದರೂ ಹಿಂಪಡೆಯಬಹುದು.',
    measured: '{date} ರಂದು ಅಳೆಯಲಾಗಿದೆ', notMeasured: 'ಇನ್ನೂ ಅಳೆದಿಲ್ಲ', shops: 'ನಿಮ್ಮ ಫಿಟ್ ಐಡಿ ಇರುವ ಅಂಗಡಿಗಳು', loading: 'ಲೋಡ್ ಆಗುತ್ತಿದೆ',
    noShops: 'ಯಾವ ಅಂಗಡಿಗೂ ನಿಮ್ಮ ಫಿಟ್ ಐಡಿ ಇಲ್ಲ. ಯಾವುದಾದರೂ ಅಂಗಡಿ ಕೇಳಿದಾಗ, ನೀವು ಹೌದು ಎನ್ನುವ ಮೊದಲೇ ಅವರಿಗೆ ಏನು ಬೇಕು ಎಂದು ಸ್ಪಷ್ಟವಾಗಿ ನೋಡುತ್ತೀರಿ.',
    since: '{date} ರಿಂದ', lastLooked: 'ಕೊನೆಯದಾಗಿ ನೋಡಿದ್ದು {date}', notUsed: 'ಇನ್ನೂ ಬಳಸಿಲ್ಲ', yesTake: 'ಹೌದು, ಹಿಂಪಡೆಯಿರಿ', keep: 'ಇರಲಿ', takeBack: 'ಪ್ರವೇಶ ಹಿಂಪಡೆಯಿರಿ',
    whoSaw: 'ನನ್ನ ಡೇಟಾ ಯಾರು ನೋಡಿದರು', last100: 'ಅಂಗಡಿಯೊಂದು ನಿಮ್ಮ ಫಿಟ್ ಐಡಿ ಓದಿದ ಕೊನೆಯ 100 ಬಾರಿ.', nobody: 'ಇನ್ನೂ ಯಾರೂ ಇಲ್ಲ.', saw: '<b>{brand}</b> {what} ನೋಡಿದೆ',
    noMeasurements: 'ಇನ್ನೂ ಅಳತೆಗಳಿಲ್ಲ', 'what.size': 'ನಿಮ್ಮ ಸೈಜ್', 'what.measurements': 'ನಿಮ್ಮ ಅಳತೆಗಳು', 'what.profile': 'ನಿಮ್ಮ ಹೆಸರು',
    saved: 'ಉಳಿಸಲಾಗಿದೆ', joined: 'ಮುಂದಿನ ವರದಿಯಲ್ಲಿ ನೀವಿದ್ದೀರಿ', left: 'ಮುಂದಿನ ವರದಿಯಲ್ಲಿ ನೀವಿಲ್ಲ', report: 'ಇಂಡಿಯಾ ಸೈಜ್ ರಿಪೋರ್ಟ್',
    reportLead: 'ಭಾರತೀಯ ದೇಹಗಳಿಗೆ ಹೊಂದುವ ಸೈಜ್‌ಗಳನ್ನು ಮಾಡಲು ಬ್ರ್ಯಾಂಡ್‌ಗಳಿಗೆ ಸಹಾಯ ಮಾಡಿ. ನೀವು ಸೇರಿದರೆ, ನಿಮ್ಮ ಇತ್ತೀಚಿನ ಅಳತೆಗಳನ್ನು <link>ಮಾಸಿಕ ವರದಿ</link>ಯಲ್ಲಿ <b>ಹೆಸರಿಲ್ಲದೆ</b> ಎಣಿಸಲಾಗುತ್ತದೆ: ಸುಮಾರು 50 ಅಥವಾ ಹೆಚ್ಚು ಜನರ ಗುಂಪುಗಳಲ್ಲಿ ಮಾತ್ರ, ಸ್ವಲ್ಪ ಯಾದೃಚ್ಛಿಕ ಬದಲಾವಣೆಯೊಂದಿಗೆ, ಹಾಗಾಗಿ ಯಾರನ್ನೂ ಗುರುತಿಸಲಾಗದು. ಯಾವಾಗ ಬೇಕಾದರೂ ಹೊರಬರಬಹುದು.',
    where: 'ನೀವು ಎಲ್ಲಿ ವಾಸಿಸುತ್ತೀರಿ?', which: 'ಯಾವ ಸೈಜ್ ಚಾರ್ಟ್‌ಗಳು ನಿಮಗೆ ಹೊಂದುತ್ತವೆ?', age: 'ವಯಸ್ಸು (ಐಚ್ಛಿಕ)', save: 'ಉಳಿಸಿ', countMe: 'ನನ್ನನ್ನು ಸೇರಿಸಿ', leave: 'ವರದಿಯಿಂದ ಹೊರಬನ್ನಿ',
    counted: 'ಮುಂದಿನ ವರದಿಯಿಂದ ನಿಮ್ಮನ್ನು ಎಣಿಸಲಾಗುತ್ತದೆ',
    'region.south': 'ದಕ್ಷಿಣ', 'region.north': 'ಉತ್ತರ', 'region.east': 'ಪೂರ್ವ', 'region.west': 'ಪಶ್ಚಿಮ', 'region.central': 'ಮಧ್ಯ', 'region.northeast': 'ಈಶಾನ್ಯ',
    'sizes.women': 'ಮಹಿಳೆಯರ ಸೈಜ್‌ಗಳು', 'sizes.men': 'ಪುರುಷರ ಸೈಜ್‌ಗಳು' },
  ml: { taken: 'ആക്‌സസ് തിരിച്ചെടുത്തു', kicker: 'ഫിറ്റ് ഐഡി', title: 'നിങ്ങൾ ഷോപ്പ് ചെയ്യുന്നിടത്തെല്ലാം നിങ്ങളുടെ സൈസ്',
    lead: '"ഫിറ്റ് ഐഡി" ബട്ടണുള്ള കടകൾക്ക് എല്ലാ ഉൽപ്പന്നങ്ങളിലും നിങ്ങളുടെ സൈസ് കാണിക്കാം. നിങ്ങൾ അനുവദിക്കുന്നത് മാത്രമേ അവർ കാണൂ, ഓരോ തവണയും ഇവിടെ രേഖപ്പെടുത്തും, എപ്പോൾ വേണമെങ്കിലും തിരിച്ചെടുക്കാം.',
    measured: '{date}-ന് അളന്നു', notMeasured: 'ഇതുവരെ അളന്നിട്ടില്ല', shops: 'നിങ്ങളുടെ ഫിറ്റ് ഐഡിയുള്ള കടകൾ', loading: 'ലോഡ് ചെയ്യുന്നു',
    noShops: 'ഒരു കടയ്ക്കും നിങ്ങളുടെ ഫിറ്റ് ഐഡി ഇല്ല. ഒരു കട ചോദിക്കുമ്പോൾ, അതെ എന്ന് പറയുന്നതിന് മുമ്പ് അവർക്ക് എന്താണ് വേണ്ടതെന്ന് വ്യക്തമായി കാണാം.',
    since: '{date} മുതൽ', lastLooked: 'അവസാനം നോക്കിയത് {date}', notUsed: 'ഇതുവരെ ഉപയോഗിച്ചിട്ടില്ല', yesTake: 'അതെ, തിരിച്ചെടുക്കുക', keep: 'നിലനിർത്തുക', takeBack: 'ആക്‌സസ് തിരിച്ചെടുക്കുക',
    whoSaw: 'എന്റെ ഡാറ്റ ആര് കണ്ടു', last100: 'ഒരു കട നിങ്ങളുടെ ഫിറ്റ് ഐഡി വായിച്ച അവസാന 100 തവണ.', nobody: 'ഇതുവരെ ആരുമില്ല.', saw: '<b>{brand}</b> {what} കണ്ടു',
    noMeasurements: 'ഇതുവരെ അളവുകളില്ല', 'what.size': 'നിങ്ങളുടെ സൈസ്', 'what.measurements': 'നിങ്ങളുടെ അളവുകൾ', 'what.profile': 'നിങ്ങളുടെ പേര്',
    saved: 'സേവ് ചെയ്തു', joined: 'അടുത്ത റിപ്പോർട്ടിൽ നിങ്ങളുണ്ട്', left: 'അടുത്ത റിപ്പോർട്ടിൽ നിങ്ങളില്ല', report: 'ഇന്ത്യ സൈസ് റിപ്പോർട്ട്',
    reportLead: 'ഇന്ത്യൻ ശരീരങ്ങൾക്ക് പാകമാകുന്ന സൈസുകൾ ഉണ്ടാക്കാൻ ബ്രാൻഡുകളെ സഹായിക്കൂ. നിങ്ങൾ ചേർന്നാൽ, നിങ്ങളുടെ ഏറ്റവും പുതിയ അളവുകൾ <link>പ്രതിമാസ റിപ്പോർട്ടിൽ</link> <b>പേരില്ലാതെ</b> എണ്ണും: ഏകദേശം 50-ഓ അതിലധികമോ പേരുടെ ഗ്രൂപ്പുകളിൽ മാത്രം, അല്പം ക്രമരഹിതമായ മാറ്റത്തോടെ, അതിനാൽ ആരെയും തിരിച്ചറിയാനാവില്ല. എപ്പോൾ വേണമെങ്കിലും പിന്മാറാം.',
    where: 'നിങ്ങൾ എവിടെയാണ് താമസിക്കുന്നത്?', which: 'ഏത് സൈസ് ചാർട്ടുകളാണ് നിങ്ങൾക്ക് പാകം?', age: 'പ്രായം (ഐച്ഛികം)', save: 'സേവ് ചെയ്യുക', countMe: 'എന്നെ ചേർക്കുക', leave: 'റിപ്പോർട്ടിൽ നിന്ന് പിന്മാറുക',
    counted: 'അടുത്ത റിപ്പോർട്ട് മുതൽ നിങ്ങളെ എണ്ണും',
    'region.south': 'തെക്ക്', 'region.north': 'വടക്ക്', 'region.east': 'കിഴക്ക്', 'region.west': 'പടിഞ്ഞാറ്', 'region.central': 'മധ്യം', 'region.northeast': 'വടക്കുകിഴക്ക്',
    'sizes.women': 'സ്ത്രീകളുടെ സൈസുകൾ', 'sizes.men': 'പുരുഷന്മാരുടെ സൈസുകൾ' },
})

/** /studio/fit-id: your Fit ID, the stores that have it, and who looked. */
export function MyFitId() {
  const { data: me } = useMe()
  const qc = useQueryClient()
  const toast = useToast()
  const m = useQuery({ queryKey: ['measurements'], queryFn: api.measurements })
  const q = useQuery({ queryKey: ['my-fitid'], queryFn: fitid.mine })
  const [confirm, setConfirm] = useState<number | null>(null)
  const t = useT(MW)
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale(t.lang), { day: 'numeric', month: 'short', year: 'numeric' })
  const fmt = (iso: string) => new Date(iso).toLocaleString(locale(t.lang), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  const withdraw = useMutation({
    mutationFn: fitid.withdraw,
    onSuccess: () => { setConfirm(null); toast(t('taken')); qc.invalidateQueries({ queryKey: ['my-fitid'] }) },
  })
  const latest = m.data?.profile
  const active = q.data?.stores.filter((s) => s.active) ?? []
  return (
    <section className="min-h-[100svh] pb-24 pt-[104px]">
      <div className="wrap max-w-5xl">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">{t('kicker')}</p>
        <div className="mt-2 grid items-end gap-8 md:grid-cols-[1.2fr_1fr]">
          <div className="min-w-0">
            <h1 className="text-4xl leading-[1.02] sm:text-5xl">{t('title')}</h1>
            <p className="mt-3 max-w-xl text-lg text-muted">{t('lead')}</p>
          </div>
          <IdCard name={me?.name ?? ''} sub={latest ? t('measured', { date: date(latest.createdAt) }) : t('notMeasured')} />
        </div>

        <h2 className="mt-14 flex items-center gap-2 font-display text-3xl"><Store className="size-6" aria-hidden /> {t('shops')}</h2>
        {q.isLoading ? <div className="mt-6 text-kumkum"><RingsLoader label={t('loading')} /></div> : active.length === 0 ? (
          <p className="mt-4 rounded-[24px] border-2 border-dashed border-ink/15 p-8 text-center text-muted" data-testid="no-stores">{t('noShops')}</p>
        ) : (
          <ul className="mt-5 grid gap-4 sm:grid-cols-2" data-testid="fitid-stores">
            <AnimatePresence initial={false}>
              {active.map((s) => (
                <motion.li key={s.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }}
                  className="rounded-[26px] bg-white p-5 shadow-[0_14px_30px_-22px_rgb(22_18_15/.6)]" data-testid="fitid-store">
                  <p className="font-display text-2xl">{s.brand}</p>
                  <p className="text-sm text-muted">{s.app} · {t('since', { date: fmt(s.since) })} · {s.lastUsed ? t('lastLooked', { date: fmt(s.lastUsed) }) : t('notUsed')}</p>
                  <div className="mt-3 flex flex-wrap gap-2">{s.scopes.map((x) => { const I = SCOPE_ICON[x.key]; return <span key={x.key} className="inline-flex items-center gap-1.5 rounded-full bg-paper px-3 py-1 text-xs font-bold"><I className="size-3.5" aria-hidden /> {t.lang === 'en' ? x.label : t(`what.${x.key}`)}</span> })}</div>
                  {confirm === s.id ? (
                    <div className="mt-4 flex gap-2">
                      <button type="button" onClick={() => withdraw.mutate(s.id)} className="min-h-11 rounded-full bg-kumkum px-4 text-sm font-bold text-ivory">{t('yesTake')}</button>
                      <button type="button" onClick={() => setConfirm(null)} className="min-h-11 rounded-full bg-ink/5 px-4 text-sm font-bold">{t('keep')}</button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => setConfirm(s.id)} className="mt-4 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-kumkum/10 px-4 text-sm font-bold text-kumkum-deep hover:bg-kumkum/20"><X className="size-4" aria-hidden /> {t('takeBack')}</button>
                  )}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}

        <h2 className="mt-14 flex items-center gap-2 font-display text-3xl"><Eye className="size-6" aria-hidden /> {t('whoSaw')}</h2>
        <p className="mt-1 text-muted">{t('last100')}</p>
        {(q.data?.log.length ?? 0) === 0 ? <p className="mt-4 text-muted" data-testid="no-log">{t('nobody')}</p> : (
          <ol className="mt-4 overflow-hidden rounded-[24px] bg-white" data-testid="fitid-log">
            {q.data!.log.map((a, i) => (
              <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 border-t border-ink/5 px-5 py-3 first:border-0">
                <span>{t.lang === 'en' ? <><b>{a.brand}</b> <span className="text-muted">saw</span> {a.what.toLowerCase()}</> : t.rich('saw', { b: (x) => <b>{x}</b> }, { brand: a.brand, what: t(`what.${a.scope}`) })}{a.detail ? <span className="text-muted"> · {a.detail === 'no measurements yet' ? t('noMeasurements') : a.detail}</span> : null}</span>
                <time className="text-sm text-muted" dateTime={a.at}>{fmt(a.at)}</time>
              </li>
            ))}
          </ol>
        )}

        <SizeReportOptIn />
      </div>
    </section>
  )
}

/** Opt in or out of the India Size Report. */
function SizeReportOptIn() {
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery({ queryKey: ['my-size-report'], queryFn: sizeReport.mine })
  const [region, setRegion] = useState('')
  const [sizesOf, setSizesOf] = useState('')
  const [age, setAge] = useState('')
  const t = useT(MW)
  const o = q.data?.optIn
  useEffect(() => { if (o) { setRegion(o.region); setSizesOf(o.sizesOf); setAge(o.ageBand ?? '') } }, [o])
  const join = useMutation({
    mutationFn: () => sizeReport.join({ region, sizesOf, ageBand: age || null }),
    onSuccess: () => { toast(o ? t('saved') : t('joined')); qc.invalidateQueries({ queryKey: ['my-size-report'] }) },
  })
  const leave = useMutation({ mutationFn: sizeReport.leave, onSuccess: () => { toast(t('left')); qc.invalidateQueries({ queryKey: ['my-size-report'] }) } })
  if (!q.data) return null
  const chip = (on: boolean) => cn('min-h-11 rounded-full px-4 text-sm font-bold transition', on ? 'bg-ink text-ivory' : 'bg-white ring-1 ring-ink/10')
  return (
    <div id="size-report" className="mt-14 scroll-mt-28 rounded-[32px] bg-[linear-gradient(135deg,#fff6e3,#f6ead2)] p-6 md:p-8" data-testid="size-report-optin">
      <h2 className="flex items-center gap-2 font-display text-3xl"><BarChart3 className="size-6" aria-hidden /> {t('report')}</h2>
      <p className="mt-2 max-w-2xl text-muted">{t.rich('reportLead', { b: (x) => <b className="text-ink">{x}</b>, link: (x) => <Link to="/size-report" className="font-bold text-ink underline">{x}</Link> })}</p>
      <div className="mt-5 grid gap-4">
        <fieldset><legend className="text-sm font-bold">{t('where')}</legend>
          <div className="mt-2 flex flex-wrap gap-2">{Object.entries(q.data.regions).map(([k, v]) => <button key={k} type="button" aria-pressed={region === k} onClick={() => setRegion(k)} className={chip(region === k)}>{named(t, `region.${k}`, v)}</button>)}</div></fieldset>
        <fieldset><legend className="text-sm font-bold">{t('which')}</legend>
          <div className="mt-2 flex flex-wrap gap-2">{Object.entries(q.data.sizesOf).map(([k, v]) => <button key={k} type="button" aria-pressed={sizesOf === k} onClick={() => setSizesOf(k)} className={chip(sizesOf === k)}>{named(t, `sizes.${k}`, v)}</button>)}</div></fieldset>
        <fieldset><legend className="text-sm font-bold">{t('age')}</legend>
          <div className="mt-2 flex flex-wrap gap-2">{q.data.ageBands.map((a) => <button key={a} type="button" aria-pressed={age === a} onClick={() => setAge(age === a ? '' : a)} className={chip(age === a)}>{a}</button>)}</div></fieldset>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-auto"><DepthButton onClick={() => join.mutate()} busy={join.isPending} disabled={!region || !sizesOf}>{o ? t('save') : t('countMe')}</DepthButton></div>
        {o && <button type="button" onClick={() => leave.mutate()} className="min-h-12 rounded-2xl bg-ink/5 px-5 font-bold" data-testid="leave-report">{t('leave')}</button>}
        {o && <span className="inline-flex items-center gap-1.5 text-sm font-bold text-ideal" data-testid="in-report"><Check className="size-4" aria-hidden /> {t('counted')}</span>}
      </div>
    </div>
  )
}
