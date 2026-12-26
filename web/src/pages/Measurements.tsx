import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Box, Camera, History, Pencil, Shirt } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowButton } from '../components/buttons/ArrowButton'
import { DepthButton } from '../components/buttons/DepthButton'
import { HoldButton } from '../components/buttons/HoldButton'
import { RingsLoader } from '../components/RingsLoader'
import { SizeGuide } from '../components/SizeGuide'
import { useToast } from '../components/Toast'
import { api, ApiError, MEASURE_LABEL, type MeasureKey } from '../lib/api'
import { cn } from '../lib/cn'
import { useFeatures } from '../lib/features'
import { useCommon, useT, words } from '../lib/i18n'
import { useMeasureText } from '../lib/measureWords'

const W = words({
  en: { savedToast: 'Measurements saved', deletedToast: 'All measurements deleted', back: 'Back to studio', title: 'My Measurements',
    updated: 'Updated {date} · from {source}', fromScan: 'Body Scan', fromYou: 'your entries', none: 'No measurements yet.', edit: 'Edit',
    scan: 'Body Scan', scanLine: 'Two photos and your height. About a minute.', type: 'Type them in', typeLine: 'Already measured with a tape? Enter your numbers.',
    'badge.good': 'Measured', 'badge.low': 'Check this', 'badge.you': 'You entered', save: 'Save measurements', body3d: 'Your 3D body',
    body3dLine: "A 3D body shaped to your height, chest, waist and hips, made from these numbers only (no photos). Turn it to see your shape from every side. It's the base for 3D clothes in a later phase.",
    show3d: 'Show my 3D body', anny: 'Made with Anny, an open 3D body model by NAVER (Apache-2.0).', tryOn: 'Try clothes on', again: 'Scan again', card: 'Measurement card',
    history: 'History', date: 'Date', source: 'Source', 'src.scan': 'Body Scan', 'src.manual': 'Typed in', 'src.edited': 'Edited',
    deleteAll: 'Delete all measurements', deleteLine: 'Removes every saved measurement and its history. Your account stays.', hold: 'Hold to delete measurements' },
  ta: { savedToast: 'அளவுகள் சேமிக்கப்பட்டன', deletedToast: 'எல்லா அளவுகளும் நீக்கப்பட்டன', back: 'ஸ்டுடியோவுக்குத் திரும்பு', title: 'என் அளவுகள்',
    updated: '{date} அன்று புதுப்பிக்கப்பட்டது · {source}', fromScan: 'பாடி ஸ்கேனிலிருந்து', fromYou: 'நீங்கள் உள்ளிட்டவை', none: 'இன்னும் அளவுகள் இல்லை.', edit: 'திருத்து',
    scan: 'பாடி ஸ்கேன்', scanLine: 'இரண்டு படங்களும் உங்கள் உயரமும். சுமார் ஒரு நிமிடம்.', type: 'நீங்களே உள்ளிடுங்கள்', typeLine: 'ஏற்கெனவே டேப்பால் அளந்துவிட்டீர்களா? உங்கள் அளவுகளை உள்ளிடுங்கள்.',
    'badge.good': 'அளக்கப்பட்டது', 'badge.low': 'சரிபார்க்கவும்', 'badge.you': 'நீங்கள் உள்ளிட்டது', save: 'அளவுகளைச் சேமி', body3d: 'உங்கள் 3D உடல்',
    body3dLine: 'உங்கள் உயரம், மார்பு, இடுப்பு, ஹிப் அளவுகளுக்கு ஏற்ப, இந்த எண்களை மட்டும் வைத்து (படங்கள் இல்லாமல்) உருவான 3D உடல். எல்லாப் பக்கத்திலிருந்தும் பார்க்கச் சுழற்றுங்கள். பின்னர் வரும் 3D ஆடைகளுக்கு இதுவே அடிப்படை.',
    show3d: 'என் 3D உடலைக் காட்டு', anny: 'NAVER-இன் திறந்த 3D உடல் மாதிரியான Anny கொண்டு உருவாக்கப்பட்டது (Apache-2.0).', tryOn: 'ஆடைகளை அணிந்து பார்', again: 'மீண்டும் ஸ்கேன் செய்', card: 'அளவு அட்டை',
    history: 'வரலாறு', date: 'தேதி', source: 'மூலம்', 'src.scan': 'பாடி ஸ்கேன்', 'src.manual': 'உள்ளிட்டது', 'src.edited': 'திருத்தப்பட்டது',
    deleteAll: 'எல்லா அளவுகளையும் நீக்கு', deleteLine: 'சேமித்த எல்லா அளவுகளும் அவற்றின் வரலாறும் நீக்கப்படும். உங்கள் கணக்கு இருக்கும்.', hold: 'அளவுகளை நீக்க அழுத்திப் பிடி' },
  hi: { savedToast: 'नाप सेव हो गए', deletedToast: 'सभी नाप मिटा दिए गए', back: 'स्टूडियो पर वापस', title: 'मेरे नाप',
    updated: '{date} को अपडेट · {source}', fromScan: 'बॉडी स्कैन से', fromYou: 'आपके लिखे नाप', none: 'अभी कोई नाप नहीं।', edit: 'बदलें',
    scan: 'बॉडी स्कैन', scanLine: 'दो फ़ोटो और आपकी लंबाई। लगभग एक मिनट।', type: 'खुद लिखें', typeLine: 'फ़ीते से पहले ही नाप लिया है? अपने नाप लिखें।',
    'badge.good': 'नापा गया', 'badge.low': 'जाँच लें', 'badge.you': 'आपने लिखा', save: 'नाप सेव करें', body3d: 'आपका 3D शरीर',
    body3dLine: 'आपकी लंबाई, छाती, कमर और कूल्हों के हिसाब से बना 3D शरीर, सिर्फ़ इन संख्याओं से (कोई फ़ोटो नहीं)। हर तरफ़ से देखने के लिए घुमाएँ। आगे आने वाले 3D कपड़ों का यही आधार है।',
    show3d: 'मेरा 3D शरीर दिखाएँ', anny: 'NAVER के खुले 3D शरीर मॉडल Anny से बना (Apache-2.0)।', tryOn: 'कपड़े पहनकर देखें', again: 'फिर से स्कैन करें', card: 'नाप कार्ड',
    history: 'इतिहास', date: 'तारीख', source: 'स्रोत', 'src.scan': 'बॉडी स्कैन', 'src.manual': 'खुद लिखा', 'src.edited': 'बदला गया',
    deleteAll: 'सभी नाप मिटाएँ', deleteLine: 'सेव किए सभी नाप और उनका इतिहास मिट जाएगा। आपका खाता बना रहेगा।', hold: 'नाप मिटाने के लिए दबाकर रखें' },
  te: { savedToast: 'కొలతలు సేవ్ అయ్యాయి', deletedToast: 'అన్ని కొలతలు తొలగించబడ్డాయి', back: 'స్టూడియోకి తిరిగి', title: 'నా కొలతలు',
    updated: '{date}న అప్‌డేట్ అయింది · {source} నుండి', fromScan: 'బాడీ స్కాన్', fromYou: 'మీరు ఇచ్చినవి', none: 'ఇంకా కొలతలు లేవు.', edit: 'మార్చండి',
    scan: 'బాడీ స్కాన్', scanLine: 'రెండు ఫోటోలు, మీ ఎత్తు. సుమారు ఒక నిమిషం.', type: 'టైప్ చేయండి', typeLine: 'ఇప్పటికే టేప్‌తో కొలిచారా? మీ కొలతలు ఇవ్వండి.',
    'badge.good': 'కొలిచింది', 'badge.low': 'సరిచూడండి', 'badge.you': 'మీరు ఇచ్చింది', save: 'కొలతలు సేవ్ చేయండి', body3d: 'మీ 3D శరీరం',
    body3dLine: 'మీ ఎత్తు, ఛాతీ, నడుము, హిప్‌కు తగ్గట్టు, ఈ కొలతలతో మాత్రమే (ఫోటోలు లేకుండా) చేసిన 3D శరీరం. ప్రతి వైపు నుండి మీ ఆకారం చూడటానికి తిప్పండి. తర్వాతి దశలో 3D దుస్తులకు ఇదే ఆధారం.',
    show3d: 'నా 3D శరీరం చూపించు', anny: 'NAVER రూపొందించిన ఓపెన్ 3D శరీర మోడల్ Annyతో తయారైంది (Apache-2.0).', tryOn: 'దుస్తులు ట్రై చేయండి', again: 'మళ్ళీ స్కాన్ చేయండి', card: 'కొలతల కార్డు',
    history: 'చరిత్ర', date: 'తేదీ', source: 'మూలం', 'src.scan': 'బాడీ స్కాన్', 'src.manual': 'టైప్ చేసింది', 'src.edited': 'మార్చింది',
    deleteAll: 'అన్ని కొలతలు తొలగించండి', deleteLine: 'సేవ్ చేసిన ప్రతి కొలతను, దాని చరిత్రను తొలగిస్తుంది. మీ ఖాతా అలాగే ఉంటుంది.', hold: 'కొలతలు తొలగించడానికి నొక్కి పట్టుకోండి' },
  kn: { savedToast: 'ಅಳತೆಗಳನ್ನು ಉಳಿಸಲಾಗಿದೆ', deletedToast: 'ಎಲ್ಲ ಅಳತೆಗಳನ್ನು ಅಳಿಸಲಾಗಿದೆ', back: 'ಸ್ಟುಡಿಯೋಗೆ ಹಿಂತಿರುಗಿ', title: 'ನನ್ನ ಅಳತೆಗಳು',
    updated: '{date} ರಂದು ಅಪ್‌ಡೇಟ್ ಆಗಿದೆ · {source} ಇಂದ', fromScan: 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್', fromYou: 'ನೀವು ನಮೂದಿಸಿದವು', none: 'ಇನ್ನೂ ಅಳತೆಗಳಿಲ್ಲ.', edit: 'ಬದಲಿಸಿ',
    scan: 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್', scanLine: 'ಎರಡು ಫೋಟೋಗಳು ಮತ್ತು ನಿಮ್ಮ ಎತ್ತರ. ಸುಮಾರು ಒಂದು ನಿಮಿಷ.', type: 'ಟೈಪ್ ಮಾಡಿ', typeLine: 'ಈಗಾಗಲೇ ಟೇಪ್‌ನಿಂದ ಅಳೆದಿದ್ದೀರಾ? ನಿಮ್ಮ ಅಳತೆಗಳನ್ನು ನಮೂದಿಸಿ.',
    'badge.good': 'ಅಳೆಯಲಾಗಿದೆ', 'badge.low': 'ಪರಿಶೀಲಿಸಿ', 'badge.you': 'ನೀವು ನಮೂದಿಸಿದ್ದು', save: 'ಅಳತೆಗಳನ್ನು ಉಳಿಸಿ', body3d: 'ನಿಮ್ಮ 3D ದೇಹ',
    body3dLine: 'ನಿಮ್ಮ ಎತ್ತರ, ಎದೆ, ಸೊಂಟ ಮತ್ತು ಹಿಪ್‌ಗೆ ತಕ್ಕಂತೆ, ಈ ಅಳತೆಗಳಿಂದ ಮಾತ್ರ (ಫೋಟೋಗಳಿಲ್ಲದೆ) ಮಾಡಿದ 3D ದೇಹ. ಪ್ರತಿ ಕಡೆಯಿಂದ ನಿಮ್ಮ ಆಕಾರ ನೋಡಲು ತಿರುಗಿಸಿ. ಮುಂದಿನ ಹಂತದಲ್ಲಿ 3D ಉಡುಪುಗಳಿಗೆ ಇದೇ ಆಧಾರ.',
    show3d: 'ನನ್ನ 3D ದೇಹ ತೋರಿಸಿ', anny: 'NAVER ನ ಮುಕ್ತ 3D ದೇಹ ಮಾದರಿ Anny ಬಳಸಿ ಮಾಡಲಾಗಿದೆ (Apache-2.0).', tryOn: 'ಉಡುಪು ಟ್ರೈ ಮಾಡಿ', again: 'ಮತ್ತೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ', card: 'ಅಳತೆಯ ಕಾರ್ಡ್',
    history: 'ಇತಿಹಾಸ', date: 'ದಿನಾಂಕ', source: 'ಮೂಲ', 'src.scan': 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್', 'src.manual': 'ಟೈಪ್ ಮಾಡಿದ್ದು', 'src.edited': 'ಬದಲಿಸಿದ್ದು',
    deleteAll: 'ಎಲ್ಲ ಅಳತೆಗಳನ್ನು ಅಳಿಸಿ', deleteLine: 'ಉಳಿಸಿದ ಪ್ರತಿ ಅಳತೆ ಮತ್ತು ಅದರ ಇತಿಹಾಸವನ್ನು ಅಳಿಸುತ್ತದೆ. ನಿಮ್ಮ ಖಾತೆ ಉಳಿಯುತ್ತದೆ.', hold: 'ಅಳತೆಗಳನ್ನು ಅಳಿಸಲು ಒತ್ತಿ ಹಿಡಿಯಿರಿ' },
  ml: { savedToast: 'അളവുകൾ സേവ് ചെയ്തു', deletedToast: 'എല്ലാ അളവുകളും നീക്കം ചെയ്തു', back: 'സ്റ്റുഡിയോയിലേക്ക് മടങ്ങുക', title: 'എന്റെ അളവുകൾ',
    updated: '{date}-ന് പുതുക്കി · {source}-ൽ നിന്ന്', fromScan: 'ബോഡി സ്കാൻ', fromYou: 'നിങ്ങൾ നൽകിയവ', none: 'ഇതുവരെ അളവുകളില്ല.', edit: 'തിരുത്തുക',
    scan: 'ബോഡി സ്കാൻ', scanLine: 'രണ്ട് ഫോട്ടോകളും നിങ്ങളുടെ ഉയരവും. ഏകദേശം ഒരു മിനിറ്റ്.', type: 'ടൈപ്പ് ചെയ്യുക', typeLine: 'ടേപ്പ് കൊണ്ട് അളന്നിട്ടുണ്ടോ? നിങ്ങളുടെ അളവുകൾ നൽകുക.',
    'badge.good': 'അളന്നത്', 'badge.low': 'പരിശോധിക്കുക', 'badge.you': 'നിങ്ങൾ നൽകിയത്', save: 'അളവുകൾ സേവ് ചെയ്യുക', body3d: 'നിങ്ങളുടെ 3D ശരീരം',
    body3dLine: 'നിങ്ങളുടെ ഉയരം, നെഞ്ച്, അരക്കെട്ട്, ഹിപ്പ് എന്നിവയ്ക്കനുസരിച്ച്, ഈ അളവുകൾ മാത്രം ഉപയോഗിച്ച് (ഫോട്ടോകളില്ലാതെ) ഉണ്ടാക്കിയ 3D ശരീരം. എല്ലാ വശത്തുനിന്നും രൂപം കാണാൻ തിരിക്കുക. പിന്നീടുള്ള ഘട്ടത്തിൽ 3D വസ്ത്രങ്ങൾക്ക് ഇതാണ് അടിസ്ഥാനം.',
    show3d: 'എന്റെ 3D ശരീരം കാണിക്കുക', anny: 'NAVER-ന്റെ ഓപ്പൺ 3D ശരീര മോഡലായ Anny ഉപയോഗിച്ച് നിർമ്മിച്ചത് (Apache-2.0).', tryOn: 'വസ്ത്രങ്ങൾ ട്രൈ ചെയ്യുക', again: 'വീണ്ടും സ്കാൻ ചെയ്യുക', card: 'അളവ് കാർഡ്',
    history: 'ചരിത്രം', date: 'തീയതി', source: 'ഉറവിടം', 'src.scan': 'ബോഡി സ്കാൻ', 'src.manual': 'ടൈപ്പ് ചെയ്തത്', 'src.edited': 'തിരുത്തിയത്',
    deleteAll: 'എല്ലാ അളവുകളും നീക്കം ചെയ്യുക', deleteLine: 'സേവ് ചെയ്ത എല്ലാ അളവുകളും അവയുടെ ചരിത്രവും നീക്കം ചെയ്യും. അക്കൗണ്ട് നിലനിൽക്കും.', hold: 'അളവുകൾ നീക്കം ചെയ്യാൻ അമർത്തിപ്പിടിക്കുക' },
})

const MyBody3D = lazy(() => import('../components/three/MyBody3D').then((m) => ({ default: m.MyBody3D })))

const KEYS = Object.keys(MEASURE_LABEL) as MeasureKey[]
const BADGE = { good: 'bg-ideal/12 text-ideal', low: 'bg-marigold/20 text-kumkum-deep', you: 'bg-peacock-soft text-peacock' } as const

export default function Measurements() {
  const qc = useQueryClient()
  const toast = useToast()
  const [params] = useSearchParams()
  const { data, isLoading } = useQuery({ queryKey: ['measurements'], queryFn: api.measurements })
  const history = useQuery({ queryKey: ['measurements', 'history'], queryFn: api.history, enabled: !!data?.profile })
  const [editing, setEditing] = useState(params.get('manual') === '1')
  const [form, setForm] = useState<Partial<Record<MeasureKey, string>>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const t = useT(W)
  const c = useCommon()
  const mt = useMeasureText()
  const day = (iso: string, long = false) => new Date(iso).toLocaleDateString(`${t.lang}-IN`, long ? { day: 'numeric', month: 'short', year: 'numeric' } : undefined)

  const profile = data?.profile
  const [show3d, setShow3d] = useState(false)
  const features = useFeatures()
  useEffect(() => {
    if (profile) setForm(Object.fromEntries(KEYS.map((k) => [k, profile.values[k]?.toString() ?? ''])))
  }, [profile])

  const save = useMutation({
    mutationFn: () => {
      const values: Partial<Record<MeasureKey, number | null>> = {}
      for (const k of KEYS) {
        const raw = form[k]?.trim()
        const before = profile?.values[k]
        if (raw === undefined || raw === '') continue
        const n = Number(raw)
        if (Number.isNaN(n) || n !== before) values[k] = Number.isNaN(n) ? (raw as unknown as number) : n
      }
      return api.saveMeasurements(values)
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['measurements'] })
      setEditing(false); setErrors({})
      toast(t('savedToast'))
    },
    onError: (e) => { if (e instanceof ApiError) setErrors(e.fields) },
  })
  const wipe = useMutation({
    mutationFn: api.deleteMeasurements,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['measurements'] }); setForm({}); toast(t('deletedToast')) },
  })

  if (isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label={c('loading')} /></div>

  return (
    <section className="min-h-[100svh] pb-24 pt-[112px]">
      <div className="wrap max-w-4xl">
        <Link to="/studio" className="inline-flex min-h-11 items-center text-sm font-bold text-muted hover:text-ink">← {t('back')}</Link>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[clamp(2.4rem,5vw,4rem)] leading-[1.02]">{t('title')}</h1>
            <p className="mt-2 text-lg text-muted">
              {profile ? t('updated', { date: day(profile.createdAt, true), source: profile.source === 'scan' ? t('fromScan') : t('fromYou') }) : t('none')}
            </p>
          </div>
          {profile && !editing && (
            <button onClick={() => setEditing(true)} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 font-bold text-ivory transition-transform hover:-translate-y-0.5 active:translate-y-0">
              <Pencil className="size-4" aria-hidden /> {t('edit')}
            </button>
          )}
        </div>

        {!profile && !editing && (
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            <Link to="/studio/scan" className="group rounded-[28px] bg-ink p-8 text-ivory transition-transform hover:-translate-y-1">
              <Camera className="size-8 text-marigold" aria-hidden />
              <h2 className="mt-4 text-3xl">{t('scan')}</h2>
              <p className="mt-2 text-ivory/70">{t('scanLine')}</p>
            </Link>
            <button onClick={() => setEditing(true)} className="group rounded-[28px] bg-ivory p-8 text-left transition-transform hover:-translate-y-1">
              <Pencil className="size-8 text-peacock" aria-hidden />
              <h2 className="mt-4 text-3xl">{t('type')}</h2>
              <p className="mt-2 text-muted">{t('typeLine')}</p>
            </button>
          </div>
        )}

        {(profile || editing) && (
          <form onSubmit={(e) => { e.preventDefault(); save.mutate() }} noValidate className="mt-10 grid gap-3 sm:grid-cols-2" aria-label={t('title')}>
            {KEYS.map((k, i) => {
              const conf = profile?.confidence[k]
              const badge = conf ? BADGE[conf] : null
              return (
                <motion.div key={k} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}
                  className={cn('flex items-center justify-between gap-4 rounded-3xl p-5', errors[k] ? 'bg-kumkum/8 ring-2 ring-kumkum' : 'bg-ivory')}>
                  <div className="min-w-0">
                    <label htmlFor={`m-${k}`} className="font-bold">{mt.label(k)}</label>
                    <p className="text-xs text-muted">{mt.hint(k)}</p>
                    {conf && badge && !editing && <span className={cn('mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-bold', badge)}>{t(`badge.${conf}`)}</span>}
                    {errors[k] && <p className="mt-1 text-sm font-semibold text-kumkum-deep">{errors[k]}</p>}
                  </div>
                  {editing ? (
                    <div className="flex items-center gap-2">
                      <input id={`m-${k}`} inputMode="decimal" value={form[k] ?? ''} placeholder="—"
                        onChange={(e) => { setForm((f) => ({ ...f, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: '' })) }}
                        className="h-12 w-24 rounded-xl border-2 border-sand bg-paper px-3 text-right font-display text-xl tabular-nums outline-none focus:border-ink" />
                      <span className="text-sm text-muted">{c('cm')}</span>
                    </div>
                  ) : (
                    <p id={`m-${k}`} className="font-display text-3xl tabular-nums">{profile?.values[k] ?? '—'}<span className="ml-1 text-sm text-muted">{c('cm')}</span></p>
                  )}
                </motion.div>
              )
            })}
            {editing && (
              <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                <DepthButton type="submit" busy={save.isPending} className="sm:w-60">{t('save')}</DepthButton>
                {profile && <button type="button" onClick={() => { setEditing(false); setErrors({}) }} className="min-h-12 px-4 font-bold text-muted hover:text-ink">{c('cancel')}</button>}
              </div>
            )}
          </form>
        )}

        {profile && !editing && (
          <>
            <div className="mt-8"><SizeGuide values={profile.values} /></div>
            {features.body3d && <div className="mt-10 grid gap-6 rounded-[32px] bg-ivory p-6 md:grid-cols-[1fr_1.1fr] md:items-center md:p-8">
              <div>
                <h2 className="flex items-center gap-2 text-3xl"><Box className="size-6 text-kumkum" aria-hidden /> {t('body3d')}</h2>
                <p className="mt-3 text-muted">{t('body3dLine')}</p>
                {!show3d
                  ? <button type="button" onClick={() => setShow3d(true)} className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 font-bold text-ivory transition-transform hover:-translate-y-0.5 active:scale-95"><Box className="size-4" aria-hidden /> {t('show3d')}</button>
                  : <p className="mt-4 text-sm text-muted">{t('anny')}</p>}
              </div>
              {show3d && <Suspense fallback={<div className="grid aspect-[3/4] place-items-center text-kumkum"><RingsLoader label={c('loading')} /></div>}><MyBody3D version={profile.id} /></Suspense>}
            </div>}
            <div className="mt-10 flex flex-wrap gap-3">
              <ArrowButton to="/trial-room"><span className="inline-flex items-center gap-2"><Shirt className="size-4" aria-hidden /> {t('tryOn')}</span></ArrowButton>
              <ArrowButton to="/studio/scan"><span className="inline-flex items-center gap-2"><Camera className="size-4" aria-hidden /> {t('again')}</span></ArrowButton>
              <ArrowButton to="/studio/measurements/card"><span className="inline-flex items-center gap-2"><History className="size-4" aria-hidden /> {t('card')}</span></ArrowButton>
            </div>
            {history.data && history.data.profiles.length > 1 && (
              <div className="mt-12">
                <h2 className="flex items-center gap-2 text-2xl"><History className="size-5" aria-hidden /> {t('history')}</h2>
                <div className="mt-4 overflow-x-auto rounded-3xl bg-ivory">
                  <table className="w-full text-left text-sm tabular-nums">
                    <thead><tr className="text-muted">{[t('date'), t('source'), mt.label('chest'), mt.label('waist'), mt.label('hip')].map((h) => <th key={h} className="px-5 py-3 font-bold">{h}</th>)}</tr></thead>
                    <tbody>
                      {history.data.profiles.map((p) => (
                        <tr key={p.id} className="border-t border-ink/8">
                          <td className="px-5 py-3">{day(p.createdAt)}</td>
                          <td className="px-5 py-3">{t(`src.${p.source}`)}</td>
                          <td className="px-5 py-3">{p.values.chest ?? '—'}</td>
                          <td className="px-5 py-3">{p.values.waist ?? '—'}</td>
                          <td className="px-5 py-3">{p.values.hip ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <div className="mt-12 rounded-[28px] border-2 border-kumkum/30 bg-kumkum/5 p-7">
              <h2 className="text-2xl text-kumkum-deep">{t('deleteAll')}</h2>
              <p className="mt-2 text-ink/75">{t('deleteLine')}</p>
              <div className="mt-5 max-w-sm"><HoldButton onConfirm={() => wipe.mutate()} busy={wipe.isPending}>{t('hold')}</HoldButton></div>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
