import { useMutation, useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { BadgeCheck, Camera, Ruler, Shirt, Sparkles, Store } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router'
import { DepthButton } from '../components/buttons/DepthButton'
import { FitResultView } from '../components/FitResultView'
import { RingsLoader } from '../components/RingsLoader'
import { SizeTranslator } from '../components/SizeTranslator'
import { ApiError, store, type FitResult, type Verification } from '../lib/api'
import { useMe } from '../lib/auth'
import { cn } from '../lib/cn'
import { LanguageSwitch } from '../components/LanguageSwitch'
import { categoryName, useCommon, useT, words, zoneName } from '../lib/i18n'

const W = words({
  en: { fitVerified: 'Fit Verified', sizeN: 'Size {size}', exchange: "If it doesn't fit, {brand} exchanges it free until {date}. Show this code with the item.",
    qrAlt: 'QR code for {code}', notFound: "We couldn't find that product.", home: 'Go home', helpFor: 'FitVerse · size help for {brand}',
    'style.slim': 'Slim fit', 'style.regular': 'Regular fit', 'style.relaxed': 'Relaxed fit', tryOn: 'Try it on', fitCheck: 'Fit Check',
    pitch: 'See which size fits you and where, from your FitVerse measurements.', signInCheck: 'Sign in to check my size', createProfile: 'Create a fit profile',
    checking: 'Checking your fit', comparing: 'Comparing your measurements with every size…', startScan: 'Start Body Scan',
    great: 'Size {size} is a great fit for you.', verifyLead: "Get it Fit Verified: if it still doesn't fit, {brand} exchanges it free within {days} days.",
    getVerified: 'Get Fit Verified', onlyGreen: 'Fit Verified is available for sizes with a great (green) fit.',
    sent: 'Size {size} has been sent to the store page. You can close this window.', chart: 'Size chart (garment measurements, cm)', size: 'Size',
    length: 'Length', tagGone: "This tag isn't linked to a product any more.", opening: 'Opening product' },
  ta: { fitVerified: 'ஃபிட் வெரிஃபைடு', sizeN: 'சைஸ் {size}', exchange: 'பொருந்தவில்லை என்றால், {date} வரை {brand} இலவசமாக மாற்றித் தரும். பொருளுடன் இந்தக் குறியீட்டைக் காட்டுங்கள்.',
    qrAlt: '{code}-க்கான QR குறியீடு', notFound: 'அந்தப் பொருளைக் கண்டுபிடிக்க முடியவில்லை.', home: 'முகப்புக்குச் செல்', helpFor: 'FitVerse · {brand}-க்கான சைஸ் உதவி',
    'style.slim': 'ஸ்லிம் ஃபிட்', 'style.regular': 'ரெகுலர் ஃபிட்', 'style.relaxed': 'தளர்வான ஃபிட்', tryOn: 'அணிந்து பாருங்கள்', fitCheck: 'ஃபிட் செக்',
    pitch: 'உங்கள் FitVerse அளவுகளைக் கொண்டு எந்த சைஸ் பொருந்தும், எங்கே எப்படி இருக்கும் என்று பாருங்கள்.', signInCheck: 'உள்நுழைந்து என் சைஸைப் பார்', createProfile: 'ஃபிட் சுயவிவரம் உருவாக்கு',
    checking: 'உங்கள் ஃபிட்டைச் சரிபார்க்கிறது', comparing: 'உங்கள் அளவுகளை ஒவ்வொரு சைஸுடனும் ஒப்பிடுகிறது…', startScan: 'பாடி ஸ்கேன் தொடங்கு',
    great: 'சைஸ் {size} உங்களுக்கு நன்றாகப் பொருந்தும்.', verifyLead: 'ஃபிட் வெரிஃபைடு பெறுங்கள்: அப்படியும் பொருந்தவில்லை என்றால், {days} நாட்களுக்குள் {brand} இலவசமாக மாற்றித் தரும்.',
    getVerified: 'ஃபிட் வெரிஃபைடு பெறு', onlyGreen: 'சிறந்த (பச்சை) ஃபிட் உள்ள சைஸ்களுக்கு மட்டுமே ஃபிட் வெரிஃபைடு கிடைக்கும்.',
    sent: 'சைஸ் {size} கடையின் பக்கத்துக்கு அனுப்பப்பட்டது. இந்தச் சாளரத்தை மூடலாம்.', chart: 'சைஸ் அட்டவணை (ஆடையின் அளவுகள், செ.மீ.)', size: 'சைஸ்',
    length: 'நீளம்', tagGone: 'இந்த அட்டை இப்போது எந்தப் பொருளுடனும் இணைக்கப்படவில்லை.', opening: 'பொருளைத் திறக்கிறது' },
  hi: { fitVerified: 'फ़िट वेरिफ़ाइड', sizeN: 'साइज़ {size}', exchange: 'अगर फ़िट न आए, तो {brand} इसे {date} तक मुफ़्त बदल देगा। सामान के साथ यह कोड दिखाएँ।',
    qrAlt: '{code} का QR कोड', notFound: 'हमें यह प्रोडक्ट नहीं मिला।', home: 'होम पर जाएँ', helpFor: 'FitVerse · {brand} के लिए साइज़ मदद',
    'style.slim': 'स्लिम फ़िट', 'style.regular': 'रेगुलर फ़िट', 'style.relaxed': 'ढीला फ़िट', tryOn: 'पहनकर देखें', fitCheck: 'फ़िट चेक',
    pitch: 'अपने FitVerse नाप से देखें कि कौन-सा साइज़ फ़िट होगा और कहाँ कैसा रहेगा।', signInCheck: 'साइन इन करके मेरा साइज़ देखें', createProfile: 'फ़िट प्रोफ़ाइल बनाएँ',
    checking: 'आपका फ़िट जाँचा जा रहा है', comparing: 'आपके नाप हर साइज़ से मिलाए जा रहे हैं…', startScan: 'बॉडी स्कैन शुरू करें',
    great: 'साइज़ {size} आप पर बढ़िया फ़िट होगा।', verifyLead: 'फ़िट वेरिफ़ाइड पाएँ: फिर भी फ़िट न आए, तो {brand} इसे {days} दिनों के अंदर मुफ़्त बदल देगा।',
    getVerified: 'फ़िट वेरिफ़ाइड पाएँ', onlyGreen: 'फ़िट वेरिफ़ाइड केवल बढ़िया (हरे) फ़िट वाले साइज़ के लिए है।',
    sent: 'साइज़ {size} दुकान के पेज पर भेज दिया गया है। आप यह विंडो बंद कर सकते हैं।', chart: 'साइज़ चार्ट (कपड़े के नाप, सेमी)', size: 'साइज़',
    length: 'लंबाई', tagGone: 'यह टैग अब किसी प्रोडक्ट से जुड़ा नहीं है।', opening: 'प्रोडक्ट खुल रहा है' },
  te: { fitVerified: 'ఫిట్ వెరిఫైడ్', sizeN: 'సైజు {size}', exchange: 'సరిపోకపోతే, {date} వరకు {brand} ఉచితంగా మారుస్తుంది. వస్తువుతో పాటు ఈ కోడ్ చూపించండి.',
    qrAlt: '{code} కోసం QR కోడ్', notFound: 'ఆ ఉత్పత్తి దొరకలేదు.', home: 'హోమ్‌కు వెళ్ళండి', helpFor: 'FitVerse · {brand} కోసం సైజు సహాయం',
    'style.slim': 'స్లిమ్ ఫిట్', 'style.regular': 'రెగ్యులర్ ఫిట్', 'style.relaxed': 'రిలాక్స్డ్ ఫిట్', tryOn: 'ట్రై చేయండి', fitCheck: 'ఫిట్ చెక్',
    pitch: 'మీ FitVerse కొలతలతో, ఏ సైజు ఎక్కడ సరిపోతుందో చూడండి.', signInCheck: 'నా సైజు చూడటానికి సైన్ ఇన్ చేయండి', createProfile: 'ఫిట్ ప్రొఫైల్ సృష్టించండి',
    checking: 'మీ ఫిట్ చూస్తున్నాము', comparing: 'మీ కొలతలను ప్రతి సైజుతో పోలుస్తున్నాము…', startScan: 'బాడీ స్కాన్ ప్రారంభించండి',
    great: 'సైజు {size} మీకు చక్కగా సరిపోతుంది.', verifyLead: 'ఫిట్ వెరిఫైడ్ పొందండి: అయినా సరిపోకపోతే, {days} రోజుల్లో {brand} ఉచితంగా మారుస్తుంది.',
    getVerified: 'ఫిట్ వెరిఫైడ్ పొందండి', onlyGreen: 'చక్కని (ఆకుపచ్చ) ఫిట్ ఉన్న సైజులకు మాత్రమే ఫిట్ వెరిఫైడ్ లభిస్తుంది.',
    sent: 'సైజు {size} దుకాణం పేజీకి పంపబడింది. ఈ విండో మూసివేయవచ్చు.', chart: 'సైజు చార్ట్ (దుస్తుల కొలతలు, సెం.మీ.)', size: 'సైజు',
    length: 'పొడవు', tagGone: 'ఈ ట్యాగ్ ఇప్పుడు ఏ ఉత్పత్తికీ లింక్ కాలేదు.', opening: 'ఉత్పత్తి తెరుస్తోంది' },
  kn: { fitVerified: 'ಫಿಟ್ ವೆರಿಫೈಡ್', sizeN: 'ಸೈಜ್ {size}', exchange: 'ಹೊಂದದಿದ್ದರೆ, {date}ರವರೆಗೆ {brand} ಉಚಿತವಾಗಿ ಬದಲಿಸುತ್ತದೆ. ವಸ್ತುವಿನೊಂದಿಗೆ ಈ ಕೋಡ್ ತೋರಿಸಿ.',
    qrAlt: '{code}ಗಾಗಿ QR ಕೋಡ್', notFound: 'ಆ ಉತ್ಪನ್ನ ಸಿಗಲಿಲ್ಲ.', home: 'ಮುಖಪುಟಕ್ಕೆ ಹೋಗಿ', helpFor: 'FitVerse · {brand}ಗಾಗಿ ಸೈಜ್ ಸಹಾಯ',
    'style.slim': 'ಸ್ಲಿಮ್ ಫಿಟ್', 'style.regular': 'ರೆಗ್ಯುಲರ್ ಫಿಟ್', 'style.relaxed': 'ರಿಲ್ಯಾಕ್ಸ್ಡ್ ಫಿಟ್', tryOn: 'ಟ್ರೈ ಮಾಡಿ', fitCheck: 'ಫಿಟ್ ಚೆಕ್',
    pitch: 'ನಿಮ್ಮ FitVerse ಅಳತೆಗಳಿಂದ, ಯಾವ ಸೈಜ್ ಎಲ್ಲಿ ಹೊಂದುತ್ತದೆ ಎಂದು ನೋಡಿ.', signInCheck: 'ನನ್ನ ಸೈಜ್ ನೋಡಲು ಸೈನ್ ಇನ್ ಮಾಡಿ', createProfile: 'ಫಿಟ್ ಪ್ರೊಫೈಲ್ ರಚಿಸಿ',
    checking: 'ನಿಮ್ಮ ಫಿಟ್ ಪರಿಶೀಲಿಸುತ್ತಿದ್ದೇವೆ', comparing: 'ನಿಮ್ಮ ಅಳತೆಗಳನ್ನು ಪ್ರತಿ ಸೈಜ್‌ನೊಂದಿಗೆ ಹೋಲಿಸುತ್ತಿದ್ದೇವೆ…', startScan: 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್ ಪ್ರಾರಂಭಿಸಿ',
    great: 'ಸೈಜ್ {size} ನಿಮಗೆ ಚೆನ್ನಾಗಿ ಹೊಂದುತ್ತದೆ.', verifyLead: 'ಫಿಟ್ ವೆರಿಫೈಡ್ ಪಡೆಯಿರಿ: ಆದರೂ ಹೊಂದದಿದ್ದರೆ, {days} ದಿನಗಳೊಳಗೆ {brand} ಉಚಿತವಾಗಿ ಬದಲಿಸುತ್ತದೆ.',
    getVerified: 'ಫಿಟ್ ವೆರಿಫೈಡ್ ಪಡೆಯಿರಿ', onlyGreen: 'ಚೆನ್ನಾದ (ಹಸಿರು) ಫಿಟ್ ಇರುವ ಸೈಜ್‌ಗಳಿಗೆ ಮಾತ್ರ ಫಿಟ್ ವೆರಿಫೈಡ್ ಲಭ್ಯ.',
    sent: 'ಸೈಜ್ {size} ಅನ್ನು ಅಂಗಡಿ ಪುಟಕ್ಕೆ ಕಳುಹಿಸಲಾಗಿದೆ. ಈ ವಿಂಡೋ ಮುಚ್ಚಬಹುದು.', chart: 'ಸೈಜ್ ಚಾರ್ಟ್ (ಉಡುಪಿನ ಅಳತೆಗಳು, ಸೆಂ.ಮೀ.)', size: 'ಸೈಜ್',
    length: 'ಉದ್ದ', tagGone: 'ಈ ಟ್ಯಾಗ್ ಈಗ ಯಾವ ಉತ್ಪನ್ನಕ್ಕೂ ಲಿಂಕ್ ಆಗಿಲ್ಲ.', opening: 'ಉತ್ಪನ್ನ ತೆರೆಯುತ್ತಿದೆ' },
  ml: { fitVerified: 'ഫിറ്റ് വെരിഫൈഡ്', sizeN: 'സൈസ് {size}', exchange: 'പാകമായില്ലെങ്കിൽ, {date} വരെ {brand} സൗജന്യമായി മാറ്റിത്തരും. സാധനത്തോടൊപ്പം ഈ കോഡ് കാണിക്കുക.',
    qrAlt: '{code}-നുള്ള QR കോഡ്', notFound: 'ആ ഉൽപ്പന്നം കണ്ടെത്താനായില്ല.', home: 'ഹോമിലേക്ക് പോകുക', helpFor: 'FitVerse · {brand}-നുള്ള സൈസ് സഹായം',
    'style.slim': 'സ്ലിം ഫിറ്റ്', 'style.regular': 'റെഗുലർ ഫിറ്റ്', 'style.relaxed': 'റിലാക്സ്ഡ് ഫിറ്റ്', tryOn: 'ട്രൈ ചെയ്യുക', fitCheck: 'ഫിറ്റ് ചെക്ക്',
    pitch: 'നിങ്ങളുടെ FitVerse അളവുകളിൽ നിന്ന്, ഏത് സൈസ് എവിടെ പാകമാകുമെന്ന് കാണുക.', signInCheck: 'എന്റെ സൈസ് നോക്കാൻ സൈൻ ഇൻ ചെയ്യുക', createProfile: 'ഫിറ്റ് പ്രൊഫൈൽ ഉണ്ടാക്കുക',
    checking: 'നിങ്ങളുടെ ഫിറ്റ് പരിശോധിക്കുന്നു', comparing: 'നിങ്ങളുടെ അളവുകൾ ഓരോ സൈസുമായും താരതമ്യം ചെയ്യുന്നു…', startScan: 'ബോഡി സ്കാൻ തുടങ്ങുക',
    great: 'സൈസ് {size} നിങ്ങൾക്ക് നന്നായി പാകമാകും.', verifyLead: 'ഫിറ്റ് വെരിഫൈഡ് നേടുക: എന്നിട്ടും പാകമായില്ലെങ്കിൽ, {days} ദിവസത്തിനുള്ളിൽ {brand} സൗജന്യമായി മാറ്റിത്തരും.',
    getVerified: 'ഫിറ്റ് വെരിഫൈഡ് നേടുക', onlyGreen: 'നല്ല (പച്ച) ഫിറ്റുള്ള സൈസുകൾക്ക് മാത്രമേ ഫിറ്റ് വെരിഫൈഡ് ലഭിക്കൂ.',
    sent: 'സൈസ് {size} കടയുടെ പേജിലേക്ക് അയച്ചു. ഈ വിൻഡോ അടയ്ക്കാം.', chart: 'സൈസ് ചാർട്ട് (വസ്ത്ര അളവുകൾ, സെ.മീ.)', size: 'സൈസ്',
    length: 'നീളം', tagGone: 'ഈ ടാഗ് ഇപ്പോൾ ഒരു ഉൽപ്പന്നവുമായും ബന്ധിപ്പിച്ചിട്ടില്ല.', opening: 'ഉൽപ്പന്നം തുറക്കുന്നു' },
})

function Certificate({ v }: { v: Verification }) {
  const t = useT(W)
  const [qr, setQr] = useState('')
  useEffect(() => { QRCode.toDataURL(v.code, { margin: 1, width: 220, color: { dark: '#16120F', light: '#FBF8F3' } }).then(setQr) }, [v.code])
  return (
    <motion.div initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="mt-6 overflow-hidden rounded-[28px] bg-ink text-ivory" data-testid="certificate">
      <div className="flex items-center gap-3 bg-ideal px-6 py-3 font-bold"><BadgeCheck className="size-5" aria-hidden /> {t('fitVerified')}</div>
      <div className="grid items-center gap-5 p-6 sm:grid-cols-[1fr_auto]">
        <div>
          <p className="text-sm text-ivory/60">{v.brand.name} · {v.product.name}</p>
          <p className="mt-1 font-display text-4xl">{t('sizeN', { size: v.size })}</p>
          <p className="mt-3 font-mono text-2xl tracking-wider text-marigold" data-testid="verification-code">{v.code}</p>
          <p className="mt-3 text-sm text-ivory/70">{t('exchange', { brand: v.brand.name, date: new Date(v.exchangeUntil).toLocaleDateString(`${t.lang}-IN`, { day: 'numeric', month: 'short', year: 'numeric' }) })}</p>
        </div>
        {qr && <img src={qr} alt={t('qrAlt', { code: v.code })} className="size-32 rounded-xl" />}
      </div>
    </motion.div>
  )
}

/** Product page with Fit Check. Also the widget pop-up (/fit/...), which posts the size back. */
export default function ProductPage({ popup = false }: { popup?: boolean }) {
  const { brand = '', sku = '' } = useParams()
  const [params] = useSearchParams()
  const location = useLocation()
  const src = popup ? 'widget' : params.get('src') === 'qr' ? 'qr' : 'link'
  const key = params.get('k') ?? undefined
  const opener = params.get('o') ?? ''
  const { data: me } = useMe()
  const product = useQuery({ queryKey: ['public-product', brand, sku], queryFn: () => store.publicProduct(brand, sku, src), retry: false, staleTime: 60_000 })
  const [result, setResult] = useState<FitResult | null>(null)
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const [cert, setCert] = useState<Verification | null>(null)
  const [errCode, setErrCode] = useState('')
  const t = useT(W)
  const c = useCommon()

  const [sentSize, setSentSize] = useState('')
  function sendToStore(size: string, score?: number) {
    // Tell the store page which size to pick, but only if that site is on the key's
    // allowed domains, and only to that exact origin.
    if (!popup || !window.opener || !opener || !key) return
    store.widgetSession(key, opener).then(() => {
      try { window.opener?.postMessage({ type: 'fitverse:size', sku, size, score }, opener); setSentSize(size) } catch { /* ignore */ }
    }).catch(() => {})
  }
  const check = useMutation({
    mutationFn: () => store.fit(brand, sku, src, key),
    onSuccess: (r) => {
      setResult(r); setSelected(r.recommended.size); setError('')
      sendToStore(r.recommended.size, r.recommended.score)
    },
    onError: (e) => { setError(e instanceof ApiError ? e.message : c('error')); setErrCode(e instanceof ApiError ? e.code : '') },
  })
  const verify = useMutation({
    mutationFn: (size: string) => store.verify(brand, sku, size),
    onSuccess: (r) => setCert(r.verification),
    onError: (e) => setError(e instanceof ApiError ? e.message : c('error')),
  })

  // Signed-in shoppers get their Fit Check straight away.
  useEffect(() => { if (me && product.data && !result && !check.isPending && !error) check.mutate() }, [me, product.data]) // eslint-disable-line react-hooks/exhaustive-deps

  if (product.isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label={c('loading')} /></div>
  if (product.isError || !product.data) {
    return <section className="grid min-h-[100svh] place-items-center p-6 text-center"><div><h1 className="text-4xl">{t('notFound')}</h1><Link to="/" className="mt-6 inline-block font-bold underline">{t('home')}</Link></div></section>
  }
  const p = product.data.product
  const selectedSize = result?.sizes.find((s) => s.size === selected)
  const back = encodeURIComponent(location.pathname + location.search)
  const needsScan = errCode === 'no_measurements'
  const style = (['slim', 'regular', 'relaxed'] as const).includes(p.fitStyle as 'slim') ? t(`style.${p.fitStyle as 'slim' | 'regular' | 'relaxed'}`) : p.fitStyle

  return (
    <section className={cn('min-h-[100svh] pb-20', popup ? 'pt-6' : 'pt-[104px]')}>
      <div className={cn('wrap', popup && 'max-w-2xl')}>
        {popup && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-sm font-bold text-muted"><Store className="size-4" aria-hidden /> {t('helpFor', { brand: p.brand.name })}</p>
            <LanguageSwitch compact />
          </div>
        )}
        <div className={cn('grid gap-10', !popup && 'lg:grid-cols-[0.8fr_1.2fr]')}>
          <div>
            <div className={cn('relative overflow-hidden rounded-[32px] bg-ivory', popup ? 'flex items-center gap-5 p-4' : 'grid aspect-[4/5] place-items-center p-8')}>
              {p.image ? <img src={p.image} alt={p.name} className={cn('object-contain', popup ? 'size-24' : 'size-full drop-shadow-xl')} /> : <Shirt className="size-24 text-muted" aria-hidden />}
              {popup && <div><p className="text-sm font-bold text-muted">{categoryName(c, p.category, p.categoryLabel)}</p><h1 className="font-display text-2xl leading-tight">{p.name}</h1></div>}
            </div>
            {!popup && (
              <div className="mt-6">
                <p className="text-sm font-bold uppercase tracking-[0.14em] text-kumkum">{p.brand.name}{p.brand.city ? ` · ${p.brand.city}` : ''}</p>
                <h1 className="mt-1 text-[clamp(2rem,4vw,3.2rem)] leading-[1.05]">{p.name}</h1>
                <p className="mt-2 text-lg text-muted">{categoryName(c, p.category, p.categoryLabel)} · {style}{p.priceInr ? ` · ₹${p.priceInr.toLocaleString('en-IN')}` : ''}</p>
                <Link to={`/trial-room?product=${p.brand.slug}/${encodeURIComponent(p.sku)}&src=${src}`}
                  className="mt-6 inline-flex min-h-14 items-center gap-2 rounded-full bg-ink px-7 font-bold text-ivory transition-transform hover:-translate-y-0.5 active:scale-95">
                  <Camera className="size-5" aria-hidden /> {t('tryOn')}
                </Link>
              </div>
            )}
          </div>

          <div className="min-w-0">
            <h2 className="flex items-center gap-3 text-3xl"><Ruler className="size-6 text-kumkum" aria-hidden /> {t('fitCheck')}</h2>
            {!me ? (
              <div className="mt-5 rounded-[28px] bg-ivory p-7">
                <p className="text-lg">{t('pitch')}</p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <Link to={`/signin?next=${back}`} state={{ from: location.pathname + location.search }} className="inline-flex min-h-12 items-center rounded-full bg-marigold px-6 font-bold text-ink">{t('signInCheck')}</Link>
                  <Link to="/join" className="inline-flex min-h-12 items-center rounded-full border border-ink/15 px-6 font-bold">{t('createProfile')}</Link>
                </div>
              </div>
            ) : check.isPending && !result ? (
              <div className="mt-8 flex items-center gap-3 text-kumkum"><RingsLoader label={t('checking')} /> <span className="font-bold text-ink">{t('comparing')}</span></div>
            ) : error && !result ? (
              <div className="mt-5 rounded-[28px] bg-kumkum/8 p-7" role="alert">
                <p className="text-lg font-semibold text-kumkum-deep">{error}</p>
                {needsScan && <Link to="/studio/scan" className="mt-4 inline-flex min-h-12 items-center rounded-full bg-ink px-6 font-bold text-ivory">{t('startScan')}</Link>}
              </div>
            ) : result ? (
              <div className="mt-6">
                <FitResultView result={result} selected={selected} onSelect={(s) => { setSelected(s); setCert(null) }} compact={popup} garment={`${p.brand.name} ${p.name}`} />
                {result.learned && (
                  <p className="mt-4 flex items-start gap-2.5 rounded-2xl bg-peacock/10 px-4 py-3 text-sm font-semibold text-peacock" data-testid="learned-note">
                    <Sparkles className="mt-0.5 size-4 shrink-0" aria-hidden /> {result.learned}
                  </p>
                )}
                {!popup && selectedSize && (
                  <div className="mt-6">
                    {cert && cert.size === selected ? <Certificate v={cert} /> : selectedSize.verdict === 'green' ? (
                      <div className="rounded-[28px] border-2 border-ideal/40 bg-ideal/5 p-6">
                        <p className="font-bold">{t('great', { size: selected })}</p>
                        <p className="mt-1 text-sm text-muted">{t('verifyLead', { brand: p.brand.name, days: p.brand.exchangeDays })}</p>
                        <DepthButton className="mt-4 sm:w-72" busy={verify.isPending} onClick={() => verify.mutate(selected)}><BadgeCheck className="size-5" aria-hidden /> {t('getVerified')}</DepthButton>
                        {error && <p className="mt-3 text-sm font-semibold text-kumkum-deep" role="alert">{error}</p>}
                      </div>
                    ) : <p className="text-sm text-muted">{t('onlyGreen')}</p>}
                  </div>
                )}
                {popup && <p className="mt-6 rounded-2xl bg-ideal/10 p-4 font-bold text-ideal">{t('sent', { size: result.recommended.size })}</p>}
              </div>
            ) : null}

            {p.sizes.length > 0 && (!me || (needsScan && !result)) && (
              <>
                <SizeTranslator className="mt-6" target={{ brand: p.brand.slug, brandName: p.brand.name, sku: p.sku }} src={src === 'widget' ? 'widget' : 'link'}
                  signedIn={!!me} onSize={(size) => sendToStore(size)} />
                {popup && sentSize && <p className="mt-4 rounded-2xl bg-ideal/10 p-4 font-bold text-ideal">{t('sent', { size: sentSize })}</p>}
              </>
            )}

            {!popup && p.sizes.length > 0 && (
              <details className="mt-10 rounded-[24px] bg-ivory p-5">
                <summary className="cursor-pointer font-bold">{t('chart')}</summary>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-sm tabular-nums">
                    <thead><tr className="text-left text-muted"><th className="py-2 pr-4">{t('size')}</th>{['chest', 'waist', 'hip', 'shoulder', 'sleeve', 'length', 'inseam'].filter((f) => p.sizes.some((s) => s[f as keyof typeof s] != null)).map((f) => <th key={f} className="py-2 pr-4">{f === 'length' ? t('length') : zoneName(c, f)}</th>)}</tr></thead>
                    <tbody>{p.sizes.map((s) => (
                      <tr key={s.label} className="border-t border-ink/8"><td className="py-2 pr-4 font-bold">{s.label}</td>
                        {(['chest', 'waist', 'hip', 'shoulder', 'sleeve', 'length', 'inseam'] as const).filter((f) => p.sizes.some((x) => x[f] != null)).map((f) => <td key={f} className="py-2 pr-4">{s[f] ?? '—'}</td>)}</tr>
                    ))}</tbody>
                  </table>
                </div>
              </details>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}

/** QR Trial Tag scanned in a shop: look the code up and open the product page. */
export function TagRedirect() {
  const { code = '' } = useParams()
  const tag = useQuery({ queryKey: ['tag', code], queryFn: () => store.tag(code), retry: false })
  const t = useT(W)
  if (tag.data) return <Navigate to={`/p/${tag.data.brand}/${encodeURIComponent(tag.data.sku)}?src=qr`} />
  if (tag.isError) return <section className="grid min-h-[100svh] place-items-center p-6 text-center"><div><h1 className="text-4xl">{t('tagGone')}</h1><Link to="/" className="mt-6 inline-block font-bold underline">{t('home')}</Link></div></section>
  return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label={t('opening')} /></div>
}

