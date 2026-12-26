import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ExternalLink, Ruler, ScanLine, Sparkles, Store } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError, brandCharts, translator, type Audience, type BrandSize, type WornFit } from '../lib/api'
import { cn } from '../lib/cn'
import { locale, useCommon, useT, words, zoneName } from '../lib/i18n'
import { RingsLoader } from './RingsLoader'
import { useToast } from './Toast'

const W = words({
  en: {
    kicker: "Brands' own size charts", title: 'Your size at other brands',
    lead: "Brands publish size charts on their websites. We copy them by hand, exactly as printed, and size you against them. Each card says where its chart came from.",
    show: 'Show charts for', 'aud.all': 'Everyone', 'aud.women': 'Women', 'aud.men': 'Men', loading: 'Loading brand charts',
    none: 'No brand charts here yet.', scanFirst: 'Do a Body Scan to see your size at each of these brands.', scanCta: 'Start Body Scan',
    'v.green': 'Should fit well', 'v.amber': 'Close fit', 'v.red': 'No size fits well', 'out.above': 'Bigger than their largest size',
    'out.below': 'Smaller than their smallest size', orAlt: "or {alt} if you're between sizes", snug: '{zone} snug', relaxed: '{zone} loose',
    source: "{brand}'s size chart, copied {date}", learned: 'Adjusted from what shoppers told us', sizes: 'Sizes: {list}',
    youWear: 'You wear <b>{size}</b> · {fit}', change: 'Change', tell: 'Wear this brand? Tell us your size', whichSize: 'Size you wear',
    howFits: 'How does it fit?', 'fit.good': 'Fits well', 'fit.small': 'A bit tight', 'fit.large': 'A bit loose', save: 'Save my size',
    remove: 'Remove', saved: 'Saved. Thank you: it makes this brand’s sizes better for everyone.', failed: "That didn't work. Try again.",
    yourSize: 'Your size', close: 'Close',
  },
  ta: {
    kicker: 'பிராண்டுகளின் சொந்த சைஸ் அட்டவணைகள்', title: 'மற்ற பிராண்டுகளில் உங்கள் சைஸ்',
    lead: 'பிராண்டுகள் தங்கள் இணையதளங்களில் சைஸ் அட்டவணைகளை வெளியிடுகின்றன. அச்சிட்டபடியே அவற்றை நாங்களே பார்த்து நகலெடுத்து, உங்கள் அளவுகளோடு ஒப்பிடுகிறோம். ஒவ்வோர் அட்டையிலும் அட்டவணை எங்கிருந்து வந்தது என்று இருக்கும்.',
    show: 'யாருக்கான அட்டவணைகள்', 'aud.all': 'அனைவருக்கும்', 'aud.women': 'பெண்கள்', 'aud.men': 'ஆண்கள்', loading: 'பிராண்ட் அட்டவணைகளை ஏற்றுகிறது',
    none: 'இங்கு இன்னும் பிராண்ட் அட்டவணைகள் இல்லை.', scanFirst: 'இந்தப் பிராண்டுகள் ஒவ்வொன்றிலும் உங்கள் சைஸைப் பார்க்க பாடி ஸ்கேன் செய்யுங்கள்.', scanCta: 'பாடி ஸ்கேன் தொடங்கு',
    'v.green': 'நன்றாகப் பொருந்தும்', 'v.amber': 'கிட்டத்தட்டப் பொருந்தும்', 'v.red': 'எந்த சைஸும் சரியாகப் பொருந்தவில்லை', 'out.above': 'அவர்களின் பெரிய சைஸை விடப் பெரியவர்',
    'out.below': 'அவர்களின் சிறிய சைஸை விடச் சிறியவர்', orAlt: 'இரண்டு சைஸுக்கு நடுவில் இருந்தால் {alt}', snug: '{zone} இறுக்கம்', relaxed: '{zone} தளர்வு',
    source: '{brand} சைஸ் அட்டவணை, {date} அன்று நகலெடுத்தது', learned: 'வாங்குபவர்கள் சொன்னதை வைத்துச் சரிசெய்யப்பட்டது', sizes: 'சைஸ்கள்: {list}',
    youWear: 'நீங்கள் அணிவது <b>{size}</b> · {fit}', change: 'மாற்று', tell: 'இந்தப் பிராண்டை அணிகிறீர்களா? உங்கள் சைஸைச் சொல்லுங்கள்', whichSize: 'நீங்கள் அணியும் சைஸ்',
    howFits: 'எப்படிப் பொருந்துகிறது?', 'fit.good': 'நன்றாகப் பொருந்துகிறது', 'fit.small': 'கொஞ்சம் இறுக்கம்', 'fit.large': 'கொஞ்சம் தளர்வு', save: 'என் சைஸைச் சேமி',
    remove: 'நீக்கு', saved: 'சேமிக்கப்பட்டது. நன்றி: இது எல்லோருக்கும் இந்தப் பிராண்டின் சைஸ்களை மேம்படுத்தும்.', failed: 'அது வேலை செய்யவில்லை. மீண்டும் முயலவும்.',
    yourSize: 'உங்கள் சைஸ்', close: 'மூடு',
  },
  hi: {
    kicker: 'ब्रांड्स के अपने साइज़ चार्ट', title: 'दूसरे ब्रांड्स में आपका साइज़',
    lead: 'ब्रांड अपनी वेबसाइट पर साइज़ चार्ट छापते हैं। हम उन्हें हाथ से, जैसे छपे हैं वैसे ही, कॉपी करते हैं और आपके नाप से मिलाते हैं। हर कार्ड पर लिखा है कि चार्ट कहाँ से आया।',
    show: 'किसके चार्ट दिखाएँ', 'aud.all': 'सभी', 'aud.women': 'महिलाएँ', 'aud.men': 'पुरुष', loading: 'ब्रांड चार्ट लोड हो रहे हैं',
    none: 'यहाँ अभी कोई ब्रांड चार्ट नहीं है।', scanFirst: 'इन सभी ब्रांड्स में अपना साइज़ देखने के लिए बॉडी स्कैन करें।', scanCta: 'बॉडी स्कैन शुरू करें',
    'v.green': 'अच्छा फ़िट होना चाहिए', 'v.amber': 'लगभग फ़िट', 'v.red': 'कोई साइज़ ठीक से फ़िट नहीं', 'out.above': 'उनके सबसे बड़े साइज़ से बड़े',
    'out.below': 'उनके सबसे छोटे साइज़ से छोटे', orAlt: 'या दो साइज़ के बीच हों तो {alt}', snug: '{zone} तंग', relaxed: '{zone} ढीला',
    source: '{brand} का साइज़ चार्ट, {date} को कॉपी किया', learned: 'खरीदारों के बताए अनुसार ठीक किया गया', sizes: 'साइज़: {list}',
    youWear: 'आप <b>{size}</b> पहनते हैं · {fit}', change: 'बदलें', tell: 'यह ब्रांड पहनते हैं? अपना साइज़ बताएँ', whichSize: 'आप कौन-सा साइज़ पहनते हैं',
    howFits: 'कैसा फ़िट होता है?', 'fit.good': 'अच्छा फ़िट', 'fit.small': 'थोड़ा तंग', 'fit.large': 'थोड़ा ढीला', save: 'मेरा साइज़ सेव करें',
    remove: 'हटाएँ', saved: 'सेव हो गया। धन्यवाद: इससे सबके लिए इस ब्रांड के साइज़ बेहतर होते हैं।', failed: 'यह नहीं हो पाया। फिर कोशिश करें।',
    yourSize: 'आपका साइज़', close: 'बंद करें',
  },
  te: {
    kicker: 'బ్రాండ్‌ల సొంత సైజు చార్ట్‌లు', title: 'ఇతర బ్రాండ్‌లలో మీ సైజు',
    lead: 'బ్రాండ్‌లు తమ వెబ్‌సైట్‌లలో సైజు చార్ట్‌లు ప్రచురిస్తాయి. ముద్రించినట్టే వాటిని మేమే చూసి కాపీ చేసి, మీ కొలతలతో పోలుస్తాము. ప్రతి కార్డు మీదా చార్ట్ ఎక్కడి నుంచి వచ్చిందో ఉంటుంది.',
    show: 'ఎవరి చార్ట్‌లు చూపించాలి', 'aud.all': 'అందరికీ', 'aud.women': 'మహిళలు', 'aud.men': 'పురుషులు', loading: 'బ్రాండ్ చార్ట్‌లు లోడ్ అవుతున్నాయి',
    none: 'ఇక్కడ ఇంకా బ్రాండ్ చార్ట్‌లు లేవు.', scanFirst: 'ఈ బ్రాండ్‌లలో ప్రతిదానిలో మీ సైజు చూడటానికి బాడీ స్కాన్ చేయండి.', scanCta: 'బాడీ స్కాన్ ప్రారంభించండి',
    'v.green': 'బాగా సరిపోతుంది', 'v.amber': 'దాదాపు సరిపోతుంది', 'v.red': 'ఏ సైజూ సరిగ్గా సరిపోదు', 'out.above': 'వారి అతిపెద్ద సైజు కంటే పెద్దవారు',
    'out.below': 'వారి అతిచిన్న సైజు కంటే చిన్నవారు', orAlt: 'రెండు సైజుల మధ్య ఉంటే {alt}', snug: '{zone} బిగుతు', relaxed: '{zone} వదులు',
    source: '{brand} సైజు చార్ట్, {date}న కాపీ చేసినది', learned: 'కొనుగోలుదారులు చెప్పినదాని ప్రకారం సరిచేశాము', sizes: 'సైజులు: {list}',
    youWear: 'మీరు ధరించేది <b>{size}</b> · {fit}', change: 'మార్చండి', tell: 'ఈ బ్రాండ్ ధరిస్తారా? మీ సైజు చెప్పండి', whichSize: 'మీరు ధరించే సైజు',
    howFits: 'ఎలా సరిపోతుంది?', 'fit.good': 'బాగా సరిపోతుంది', 'fit.small': 'కొంచెం బిగుతు', 'fit.large': 'కొంచెం వదులు', save: 'నా సైజు సేవ్ చేయండి',
    remove: 'తీసివేయండి', saved: 'సేవ్ అయింది. ధన్యవాదాలు: దీనివల్ల అందరికీ ఈ బ్రాండ్ సైజులు మెరుగవుతాయి.', failed: 'అది పని చేయలేదు. మళ్ళీ ప్రయత్నించండి.',
    yourSize: 'మీ సైజు', close: 'మూసివేయండి',
  },
  kn: {
    kicker: 'ಬ್ರ್ಯಾಂಡ್‌ಗಳ ಸ್ವಂತ ಸೈಜ್ ಚಾರ್ಟ್‌ಗಳು', title: 'ಬೇರೆ ಬ್ರ್ಯಾಂಡ್‌ಗಳಲ್ಲಿ ನಿಮ್ಮ ಸೈಜ್',
    lead: 'ಬ್ರ್ಯಾಂಡ್‌ಗಳು ತಮ್ಮ ವೆಬ್‌ಸೈಟ್‌ಗಳಲ್ಲಿ ಸೈಜ್ ಚಾರ್ಟ್‌ಗಳನ್ನು ಪ್ರಕಟಿಸುತ್ತವೆ. ಮುದ್ರಿಸಿದಂತೆಯೇ ಅವನ್ನು ನಾವೇ ನೋಡಿ ನಕಲು ಮಾಡಿ, ನಿಮ್ಮ ಅಳತೆಗಳೊಂದಿಗೆ ಹೋಲಿಸುತ್ತೇವೆ. ಪ್ರತಿ ಕಾರ್ಡ್‌ನಲ್ಲೂ ಚಾರ್ಟ್ ಎಲ್ಲಿಂದ ಬಂತು ಎಂದು ಇರುತ್ತದೆ.',
    show: 'ಯಾರ ಚಾರ್ಟ್‌ಗಳನ್ನು ತೋರಿಸಬೇಕು', 'aud.all': 'ಎಲ್ಲರಿಗೂ', 'aud.women': 'ಮಹಿಳೆಯರು', 'aud.men': 'ಪುರುಷರು', loading: 'ಬ್ರ್ಯಾಂಡ್ ಚಾರ್ಟ್‌ಗಳು ಲೋಡ್ ಆಗುತ್ತಿವೆ',
    none: 'ಇಲ್ಲಿ ಇನ್ನೂ ಬ್ರ್ಯಾಂಡ್ ಚಾರ್ಟ್‌ಗಳಿಲ್ಲ.', scanFirst: 'ಈ ಪ್ರತಿಯೊಂದು ಬ್ರ್ಯಾಂಡ್‌ನಲ್ಲಿ ನಿಮ್ಮ ಸೈಜ್ ನೋಡಲು ಬಾಡಿ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.', scanCta: 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್ ಪ್ರಾರಂಭಿಸಿ',
    'v.green': 'ಚೆನ್ನಾಗಿ ಹೊಂದಬೇಕು', 'v.amber': 'ಹೆಚ್ಚುಕಡಿಮೆ ಹೊಂದುತ್ತದೆ', 'v.red': 'ಯಾವ ಸೈಜೂ ಸರಿಯಾಗಿ ಹೊಂದುವುದಿಲ್ಲ', 'out.above': 'ಅವರ ಅತಿ ದೊಡ್ಡ ಸೈಜ್‌ಗಿಂತ ದೊಡ್ಡವರು',
    'out.below': 'ಅವರ ಅತಿ ಚಿಕ್ಕ ಸೈಜ್‌ಗಿಂತ ಚಿಕ್ಕವರು', orAlt: 'ಎರಡು ಸೈಜ್‌ಗಳ ನಡುವೆ ಇದ್ದರೆ {alt}', snug: '{zone} ಬಿಗಿ', relaxed: '{zone} ಸಡಿಲ',
    source: '{brand} ಸೈಜ್ ಚಾರ್ಟ್, {date} ರಂದು ನಕಲು ಮಾಡಿದ್ದು', learned: 'ಗ್ರಾಹಕರು ಹೇಳಿದ್ದರ ಪ್ರಕಾರ ಸರಿಪಡಿಸಲಾಗಿದೆ', sizes: 'ಸೈಜ್‌ಗಳು: {list}',
    youWear: 'ನೀವು ಧರಿಸುವುದು <b>{size}</b> · {fit}', change: 'ಬದಲಿಸಿ', tell: 'ಈ ಬ್ರ್ಯಾಂಡ್ ಧರಿಸುತ್ತೀರಾ? ನಿಮ್ಮ ಸೈಜ್ ತಿಳಿಸಿ', whichSize: 'ನೀವು ಧರಿಸುವ ಸೈಜ್',
    howFits: 'ಹೇಗೆ ಹೊಂದುತ್ತದೆ?', 'fit.good': 'ಚೆನ್ನಾಗಿ ಹೊಂದುತ್ತದೆ', 'fit.small': 'ಸ್ವಲ್ಪ ಬಿಗಿ', 'fit.large': 'ಸ್ವಲ್ಪ ಸಡಿಲ', save: 'ನನ್ನ ಸೈಜ್ ಉಳಿಸಿ',
    remove: 'ತೆಗೆದುಹಾಕಿ', saved: 'ಉಳಿಸಲಾಗಿದೆ. ಧನ್ಯವಾದ: ಇದರಿಂದ ಎಲ್ಲರಿಗೂ ಈ ಬ್ರ್ಯಾಂಡ್‌ನ ಸೈಜ್‌ಗಳು ಉತ್ತಮವಾಗುತ್ತವೆ.', failed: 'ಅದು ಕೆಲಸ ಮಾಡಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    yourSize: 'ನಿಮ್ಮ ಸೈಜ್', close: 'ಮುಚ್ಚಿ',
  },
  ml: {
    kicker: 'ബ്രാൻഡുകളുടെ സ്വന്തം സൈസ് ചാർട്ടുകൾ', title: 'മറ്റ് ബ്രാൻഡുകളിലെ നിങ്ങളുടെ സൈസ്',
    lead: 'ബ്രാൻഡുകൾ അവരുടെ വെബ്സൈറ്റുകളിൽ സൈസ് ചാർട്ടുകൾ പ്രസിദ്ധീകരിക്കുന്നു. അച്ചടിച്ചതുപോലെതന്നെ ഞങ്ങൾ അവ നോക്കി പകർത്തി, നിങ്ങളുടെ അളവുകളുമായി ഒത്തുനോക്കുന്നു. ഓരോ കാർഡിലും ചാർട്ട് എവിടെനിന്നാണെന്ന് ഉണ്ട്.',
    show: 'ആർക്കുള്ള ചാർട്ടുകൾ കാണിക്കണം', 'aud.all': 'എല്ലാവർക്കും', 'aud.women': 'സ്ത്രീകൾ', 'aud.men': 'പുരുഷന്മാർ', loading: 'ബ്രാൻഡ് ചാർട്ടുകൾ ലോഡ് ചെയ്യുന്നു',
    none: 'ഇവിടെ ഇതുവരെ ബ്രാൻഡ് ചാർട്ടുകൾ ഇല്ല.', scanFirst: 'ഈ ഓരോ ബ്രാൻഡിലെയും നിങ്ങളുടെ സൈസ് കാണാൻ ബോഡി സ്കാൻ ചെയ്യുക.', scanCta: 'ബോഡി സ്കാൻ തുടങ്ങുക',
    'v.green': 'നന്നായി പാകമാകും', 'v.amber': 'ഏകദേശം പാകം', 'v.red': 'ഒരു സൈസും ശരിക്ക് പാകമല്ല', 'out.above': 'അവരുടെ ഏറ്റവും വലിയ സൈസിനേക്കാൾ വലുത്',
    'out.below': 'അവരുടെ ഏറ്റവും ചെറിയ സൈസിനേക്കാൾ ചെറുത്', orAlt: 'രണ്ട് സൈസുകൾക്കിടയിലാണെങ്കിൽ {alt}', snug: '{zone} ഇറുക്കം', relaxed: '{zone} അയവ്',
    source: '{brand} സൈസ് ചാർട്ട്, {date}-ന് പകർത്തിയത്', learned: 'ഷോപ്പർമാർ പറഞ്ഞതനുസരിച്ച് ശരിയാക്കിയത്', sizes: 'സൈസുകൾ: {list}',
    youWear: 'നിങ്ങൾ ധരിക്കുന്നത് <b>{size}</b> · {fit}', change: 'മാറ്റുക', tell: 'ഈ ബ്രാൻഡ് ധരിക്കാറുണ്ടോ? നിങ്ങളുടെ സൈസ് പറയൂ', whichSize: 'നിങ്ങൾ ധരിക്കുന്ന സൈസ്',
    howFits: 'എങ്ങനെ പാകമാകുന്നു?', 'fit.good': 'നന്നായി പാകമാകുന്നു', 'fit.small': 'അല്പം ഇറുക്കം', 'fit.large': 'അല്പം അയവ്', save: 'എന്റെ സൈസ് സേവ് ചെയ്യുക',
    remove: 'നീക്കുക', saved: 'സേവ് ചെയ്തു. നന്ദി: ഇത് എല്ലാവർക്കും ഈ ബ്രാൻഡിന്റെ സൈസുകൾ മെച്ചപ്പെടുത്തും.', failed: 'അത് നടന്നില്ല. വീണ്ടും ശ്രമിക്കുക.',
    yourSize: 'നിങ്ങളുടെ സൈസ്', close: 'അടയ്ക്കുക',
  },
})

const KEY = 'fv.audience'
const AUDIENCES: Audience[] = ['all', 'women', 'men']
const FITS: WornFit[] = ['good', 'small', 'large']

function savedAudience(): Audience {
  try { const v = localStorage.getItem(KEY); return v === 'women' || v === 'men' ? v : 'all' } catch { return 'all' }
}

function Report({ c, onDone }: { c: BrandSize; onDone: () => void }) {
  const t = useT(W)
  const toast = useToast()
  const qc = useQueryClient()
  const [size, setSize] = useState(c.reported?.size ?? '')
  const [fit, setFit] = useState<WornFit>(c.reported?.fit ?? 'good')
  const save = useMutation({
    mutationFn: () => translator.save({ brand: c.slug, category: c.category, size, fit }),
    onSuccess: (r) => {
      qc.setQueryData(['my-sizes'], r)
      qc.invalidateQueries({ queryKey: ['brand-sizes'] })
      toast(t('saved'))
      onDone()
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : t('failed')),
  })
  return (
    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
      <div className="mt-4 rounded-2xl bg-white p-4 ring-1 ring-ink/10" data-testid="report-form">
        <p className="text-sm font-bold" id={`ws-${c.id}`}>{t('whichSize')}</p>
        <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-labelledby={`ws-${c.id}`}>
          {c.sizes.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={size === s} onClick={() => setSize(s)}
              className={cn('min-h-11 min-w-12 rounded-xl px-3 text-sm font-bold transition-all active:scale-95',
                size === s ? '-translate-y-0.5 bg-ink text-ivory shadow-[0_4px_0_var(--color-kumkum)]' : 'bg-ivory ring-1 ring-ink/12 hover:-translate-y-0.5')}>
              {s}
            </button>
          ))}
        </div>
        <p className="mt-4 text-sm font-bold" id={`hf-${c.id}`}>{t('howFits')}</p>
        <div className="mt-2 inline-flex flex-wrap rounded-2xl bg-ivory p-1 ring-1 ring-ink/10" role="radiogroup" aria-labelledby={`hf-${c.id}`}>
          {FITS.map((f) => (
            <button key={f} type="button" role="radio" aria-checked={fit === f} onClick={() => setFit(f)}
              className={cn('relative min-h-11 rounded-xl px-3.5 text-sm font-bold transition-colors', fit === f ? 'text-ivory' : 'text-ink/70 hover:text-ink')}>
              {fit === f && <motion.span layoutId={`bfit-${c.id}`} className="absolute inset-0 rounded-xl bg-peacock" transition={{ type: 'spring', stiffness: 380, damping: 30 }} />}
              <span className="relative">{t(`fit.${f}`)}</span>
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" disabled={!size || save.isPending} onClick={() => save.mutate()}
            className="group relative min-h-12 rounded-2xl bg-peacock pb-1 font-bold text-ivory disabled:opacity-50">
            <span className="flex min-h-11 -translate-y-1 items-center rounded-2xl bg-[#13877f] px-5 transition-transform group-hover:-translate-y-1.5 group-active:translate-y-0">{t('save')}</span>
          </button>
          <button type="button" onClick={onDone} className="min-h-12 rounded-2xl px-4 font-bold text-muted hover:text-ink">{t('close')}</button>
        </div>
      </div>
    </motion.div>
  )
}

function ChartCard({ c, i }: { c: BrandSize; i: number }) {
  const t = useT(W)
  const cm = useCommon()
  const reduce = useReducedMotion()
  const toast = useToast()
  const qc = useQueryClient()
  const [open, setOpen] = useState(false)
  const remove = useMutation({
    mutationFn: (id: number) => translator.remove(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['brand-sizes'] }); qc.invalidateQueries({ queryKey: ['my-sizes'] }) },
    onError: (e) => toast(e instanceof ApiError ? e.message : t('failed')),
  })
  const y = c.yours
  const off = (y?.zones ?? []).filter((z) => z.status !== 'ideal')
  const date = new Date(c.copiedOn).toLocaleDateString(locale(t.lang), { day: 'numeric', month: 'short', year: 'numeric' })
  const tone = !y ? 'ink' : y.verdict === 'green' ? 'ideal' : y.verdict === 'amber' ? 'marigold' : 'snug'
  return (
    <motion.li layout initial={reduce ? false : { opacity: 0, rotateX: -50, y: -12 }} animate={{ opacity: 1, rotateX: 0, y: 0 }}
      transition={{ type: 'spring', stiffness: 190, damping: 18, delay: Math.min(i, 8) * 0.05 }}
      style={{ transformPerspective: 900, transformOrigin: '50% 0%' }}
      className="relative flex flex-col rounded-[26px] bg-ivory p-5 pt-7 shadow-[0_18px_34px_-22px_rgb(22_18_15/.55)] ring-1 ring-ink/8" data-testid="brand-size" data-chart={c.slug}>
      <span aria-hidden className="absolute left-6 top-3 size-3 rounded-full bg-sand" />
      <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-muted"><Store className="size-3.5" aria-hidden /> <span className="truncate">{c.brand}</span></p>
      <h3 className="mt-0.5 text-xl leading-tight">{c.title}</h3>
      {y ? (
        <div className="mt-3">
          <p className="sr-only">{t('yourSize')}</p>
          <div className="flex flex-wrap items-end gap-x-3 gap-y-2">
            <p className="whitespace-nowrap font-display text-5xl leading-none" data-testid="brand-size-value">{y.size}</p>
            <span className={cn('mb-1 rounded-full px-2.5 py-1 text-xs font-bold', {
              'bg-ideal/15 text-ideal': tone === 'ideal', 'bg-marigold/25 text-ink': tone === 'marigold', 'bg-snug/15 text-kumkum-deep': tone === 'snug' })}
              data-testid="brand-size-verdict">
              {y.outside ? t(`out.${y.outside}`) : t(`v.${y.verdict}`)}
            </span>
          </div>
          {y.alternative && <p className="mt-1.5 text-sm text-muted">{t('orAlt', { alt: y.alternative })}</p>}
          {off.length > 0 && (
            <p className="mt-1.5 text-sm text-muted">{off.map((z) => t(z.status === 'snug' ? 'snug' : 'relaxed', { zone: zoneName(cm, z.zone) })).join(' · ')}</p>
          )}
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted">{t('sizes', { list: c.sizes.join(', ') })}</p>
      )}

      <div className="mt-auto pt-4">
        {c.reported && !open ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm" data-testid="reported">
            <span>{t.rich('youWear', { b: (x) => <b>{x}</b> }, { size: c.reported.size, fit: t(`fit.${c.reported.fit}`) })}</span>
            <button type="button" className="font-bold text-peacock underline-offset-4 hover:underline" onClick={() => setOpen(true)}>{t('change')}</button>
            <button type="button" className="font-bold text-muted underline-offset-4 hover:text-kumkum hover:underline" disabled={remove.isPending}
              onClick={() => remove.mutate(c.reported!.id)}>{t('remove')}</button>
          </p>
        ) : !open && (
          <button type="button" onClick={() => setOpen(true)} data-testid="tell-size"
            className="text-left text-sm font-bold text-peacock underline-offset-4 hover:underline">{t('tell')}</button>
        )}
        <AnimatePresence>{open && <Report c={c} onDone={() => setOpen(false)} />}</AnimatePresence>
        <p className="mt-3 border-t border-ink/8 pt-3 text-xs text-muted">
          <a href={c.source} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 hover:text-ink" data-testid="chart-source">
            <ExternalLink className="mt-px size-3.5 shrink-0" aria-hidden />
            <span>{t('source', { brand: c.brand, date })}</span>
          </a>
          {c.learned && <span className="mt-1 flex items-center gap-1 text-peacock"><Sparkles className="size-3.5" aria-hidden /> {t('learned')}</span>}
        </p>
      </div>
    </motion.li>
  )
}

/** On My sizes: the shopper's size at brands that aren't on FitVerse, from the charts those brands publish. */
export function BrandSizes({ className }: { className?: string }) {
  const t = useT(W)
  const [audience, setAudience] = useState<Audience>(savedAudience)
  const q = useQuery({ queryKey: ['brand-sizes'], queryFn: brandCharts.mine })
  const charts = (q.data?.charts ?? []).filter((c) => audience === 'all' || c.audience === 'all' || c.audience === audience)
  function choose(a: Audience) {
    setAudience(a)
    try { localStorage.setItem(KEY, a) } catch { /* private mode */ }
  }
  return (
    <section className={cn('rounded-[32px] bg-sand/40 p-5 sm:p-8', className)} aria-labelledby="brand-sizes-title" data-testid="brand-sizes">
      <p className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.14em] text-peacock"><Ruler className="size-4" aria-hidden /> {t('kicker')}</p>
      <h2 id="brand-sizes-title" className="mt-1 text-[clamp(1.8rem,4vw,2.6rem)] leading-tight">{t('title')}</h2>
      <p className="mt-2 max-w-2xl text-muted">{t('lead')}</p>

      <div className="mt-5 inline-flex flex-wrap rounded-2xl bg-ivory p-1 ring-1 ring-ink/10" role="radiogroup" aria-label={t('show')}>
        {AUDIENCES.map((a) => (
          <button key={a} type="button" role="radio" aria-checked={audience === a} onClick={() => choose(a)} data-testid={`aud-${a}`}
            className={cn('relative min-h-11 rounded-xl px-4 text-sm font-bold transition-colors', audience === a ? 'text-ivory' : 'text-ink/70 hover:text-ink')}>
            {audience === a && <motion.span layoutId="aud-pill" className="absolute inset-0 rounded-xl bg-ink" transition={{ type: 'spring', stiffness: 380, damping: 30 }} />}
            <span className="relative">{t(`aud.${a}`)}</span>
          </button>
        ))}
      </div>

      {q.data && !q.data.hasBody && (
        <div className="mt-5 flex flex-col gap-3 rounded-[22px] bg-ink p-5 text-ivory sm:flex-row sm:items-center sm:justify-between" data-testid="scan-first">
          <p className="flex items-center gap-3 font-semibold"><ScanLine className="size-6 shrink-0 text-marigold" aria-hidden /> {t('scanFirst')}</p>
          <Link to="/studio/scan" className="inline-flex min-h-12 shrink-0 items-center justify-center rounded-2xl bg-marigold px-5 font-bold text-ink transition-transform hover:-translate-y-0.5 active:scale-95">{t('scanCta')}</Link>
        </div>
      )}

      <div className="mt-6">
        {q.isLoading ? <div className="text-kumkum"><RingsLoader label={t('loading')} /></div>
          : charts.length === 0 ? <p className="text-muted">{t('none')}</p>
            : (
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {charts.map((c, i) => <ChartCard key={c.id} c={c} i={i} />)}
              </ul>
            )}
      </div>
    </section>
  )
}
