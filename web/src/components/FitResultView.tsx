import { AnimatePresence, motion } from 'motion/react'
import { Scissors } from 'lucide-react'
import { Link } from 'react-router'
import type { FitResult, SizeResult } from '../lib/api'
import { cn } from '../lib/cn'
import { useCommon, useT, words, zoneName } from '../lib/i18n'

const W = words({
  en: { mapLabel: 'Fit map for size {size}: {summary}', size: 'Size', best: 'Best', 'verdict.green': 'Great fit', 'verdict.amber': 'Okay fit', 'verdict.red': 'Poor fit',
    yours: 'Your size', sizeSummary: 'Size {size}: {summary}', tailor: 'Book a tailor near you', ease: '{n} cm', room: '{n} cm room',
    'status.snug': 'Snug', 'status.ideal': 'Just right', 'status.relaxed': 'Loose',
    uncertain: 'Some of your measurements are marked "check this" ({list}). Confirm them in My Measurements for a surer answer.' },
  ta: { mapLabel: 'சைஸ் {size}-க்கான ஃபிட் வரைபடம்: {summary}', size: 'சைஸ்', best: 'சிறந்தது', 'verdict.green': 'சிறந்த ஃபிட்', 'verdict.amber': 'பரவாயில்லை', 'verdict.red': 'சரியில்லை',
    yours: 'உங்கள் சைஸ்', sizeSummary: 'சைஸ் {size}: {summary}', tailor: 'அருகிலுள்ள தையல்காரரை முன்பதிவு செய்', ease: '{n} செ.மீ.', room: '{n} செ.மீ. இடம்',
    'status.snug': 'இறுக்கம்', 'status.ideal': 'சரியானது', 'status.relaxed': 'தளர்வு',
    uncertain: 'உங்கள் சில அளவுகள் "சரிபார்க்கவும்" எனக் குறிக்கப்பட்டுள்ளன ({list}). உறுதியான பதிலுக்கு என் அளவுகள் பக்கத்தில் அவற்றை உறுதிசெய்யுங்கள்.' },
  hi: { mapLabel: 'साइज़ {size} का फ़िट मैप: {summary}', size: 'साइज़', best: 'सबसे अच्छा', 'verdict.green': 'बढ़िया फ़िट', 'verdict.amber': 'ठीक-ठाक फ़िट', 'verdict.red': 'खराब फ़िट',
    yours: 'आपका साइज़', sizeSummary: 'साइज़ {size}: {summary}', tailor: 'पास के दर्ज़ी को बुक करें', ease: '{n} सेमी', room: '{n} सेमी जगह',
    'status.snug': 'तंग', 'status.ideal': 'बिल्कुल सही', 'status.relaxed': 'ढीला',
    uncertain: 'आपके कुछ नाप "जाँच लें" के रूप में चिह्नित हैं ({list})। पक्के जवाब के लिए मेरे नाप में उनकी पुष्टि करें।' },
  te: { mapLabel: 'సైజు {size} ఫిట్ మ్యాప్: {summary}', size: 'సైజు', best: 'ఉత్తమం', 'verdict.green': 'చక్కని ఫిట్', 'verdict.amber': 'పర్వాలేదు', 'verdict.red': 'సరిగా లేదు',
    yours: 'మీ సైజు', sizeSummary: 'సైజు {size}: {summary}', tailor: 'దగ్గరలోని దర్జీని బుక్ చేయండి', ease: '{n} సెం.మీ.', room: '{n} సెం.మీ. వదులు',
    'status.snug': 'బిగుతు', 'status.ideal': 'సరిగ్గా ఉంది', 'status.relaxed': 'వదులు',
    uncertain: 'మీ కొన్ని కొలతలు "సరిచూడండి" అని గుర్తించబడ్డాయి ({list}). ఖచ్చితమైన జవాబు కోసం నా కొలతలు పేజీలో వాటిని నిర్ధారించండి.' },
  kn: { mapLabel: 'ಸೈಜ್ {size} ಫಿಟ್ ಮ್ಯಾಪ್: {summary}', size: 'ಸೈಜ್', best: 'ಉತ್ತಮ', 'verdict.green': 'ಚೆನ್ನಾದ ಫಿಟ್', 'verdict.amber': 'ಪರವಾಗಿಲ್ಲ', 'verdict.red': 'ಸರಿಯಿಲ್ಲ',
    yours: 'ನಿಮ್ಮ ಸೈಜ್', sizeSummary: 'ಸೈಜ್ {size}: {summary}', tailor: 'ಹತ್ತಿರದ ದರ್ಜಿಯನ್ನು ಬುಕ್ ಮಾಡಿ', ease: '{n} ಸೆಂ.ಮೀ.', room: '{n} ಸೆಂ.ಮೀ. ಸಡಿಲ',
    'status.snug': 'ಬಿಗಿ', 'status.ideal': 'ಸರಿಯಾಗಿದೆ', 'status.relaxed': 'ಸಡಿಲ',
    uncertain: 'ನಿಮ್ಮ ಕೆಲವು ಅಳತೆಗಳನ್ನು "ಪರಿಶೀಲಿಸಿ" ಎಂದು ಗುರುತಿಸಲಾಗಿದೆ ({list}). ಖಚಿತ ಉತ್ತರಕ್ಕಾಗಿ ನನ್ನ ಅಳತೆಗಳು ಪುಟದಲ್ಲಿ ಅವನ್ನು ದೃಢೀಕರಿಸಿ.' },
  ml: { mapLabel: 'സൈസ് {size}-ന്റെ ഫിറ്റ് മാപ്പ്: {summary}', size: 'സൈസ്', best: 'മികച്ചത്', 'verdict.green': 'നല്ല ഫിറ്റ്', 'verdict.amber': 'കുഴപ്പമില്ല', 'verdict.red': 'ശരിയല്ല',
    yours: 'നിങ്ങളുടെ സൈസ്', sizeSummary: 'സൈസ് {size}: {summary}', tailor: 'അടുത്തുള്ള തയ്യൽക്കാരനെ ബുക്ക് ചെയ്യുക', ease: '{n} സെ.മീ.', room: '{n} സെ.മീ. അയവ്',
    'status.snug': 'ഇറുക്കം', 'status.ideal': 'കൃത്യം', 'status.relaxed': 'അയവ്',
    uncertain: 'നിങ്ങളുടെ ചില അളവുകൾ "പരിശോധിക്കുക" എന്ന് അടയാളപ്പെടുത്തിയിട്ടുണ്ട് ({list}). ഉറപ്പുള്ള ഉത്തരത്തിന് എന്റെ അളവുകൾ പേജിൽ അവ സ്ഥിരീകരിക്കുക.' },
})

const STATUS_COLOR = { snug: '#E0613F', ideal: '#2E9E6B', relaxed: '#3F7FC4' } as const
const VERDICT = { green: 'bg-ideal', amber: 'bg-marigold', red: 'bg-snug' } as const

// Where each zone sits on the silhouette (SVG 200×400).
const BAND: Record<string, { kind: 'ring'; y: number; rx: number } | { kind: 'line'; d: string }> = {
  shoulder: { kind: 'ring', y: 92, rx: 50 },
  chest: { kind: 'ring', y: 122, rx: 46 },
  waist: { kind: 'ring', y: 162, rx: 38 },
  hip: { kind: 'ring', y: 206, rx: 48 },
  sleeve: { kind: 'line', d: 'M38 100 L30 205 M162 100 L170 205' },
  inseam: { kind: 'line', d: 'M84 236 L84 380 M116 236 L116 380' },
}

function Silhouette({ size }: { size: SizeResult }) {
  const t = useT(W)
  return (
    <svg viewBox="0 0 200 400" className="h-full max-h-[440px] w-auto" role="img" aria-label={t('mapLabel', { size: size.size, summary: size.summary })}>
      <g fill="#E3D7C5">
        <circle cx="100" cy="40" r="22" />
        <path d="M78 70 Q100 62 122 70 L150 92 Q146 140 138 160 Q132 185 142 215 L140 230 L60 230 L58 215 Q68 185 62 160 Q54 140 50 92 Z" />
        <rect x="70" y="228" width="26" height="160" rx="13" /><rect x="104" y="228" width="26" height="160" rx="13" />
        <rect x="30" y="92" width="18" height="120" rx="9" transform="rotate(14 39 92)" /><rect x="152" y="92" width="18" height="120" rx="9" transform="rotate(-14 161 92)" />
      </g>
      {size.zones.map((z) => {
        const b = BAND[z.zone]
        if (!b) return null
        const color = STATUS_COLOR[z.status]
        return b.kind === 'ring'
          ? <motion.ellipse key={z.zone} cx="100" cy={b.y} ry="9" fill="none" strokeWidth="5" strokeLinecap="round" initial={false}
              animate={{ rx: b.rx + (z.status === 'relaxed' ? 7 : z.status === 'snug' ? -4 : 0), stroke: color }} transition={{ type: 'spring', stiffness: 260, damping: 18 }} />
          : <motion.path key={z.zone} d={b.d} fill="none" strokeWidth="5" strokeLinecap="round" initial={false} animate={{ stroke: color }} />
      })}
    </svg>
  )
}

export function FitResultView({ result, selected, onSelect, compact, garment }: {
  result: FitResult; selected: string; onSelect: (size: string) => void; compact?: boolean; garment?: string
}) {
  const size = result.sizes.find((s) => s.size === selected) ?? result.recommended
  const t = useT(W)
  const c = useCommon()
  return (
    <div className={cn('grid gap-8', !compact && 'lg:grid-cols-[minmax(0,240px)_1fr]')} data-testid="fit-result">
      {!compact && <div className="grid place-items-center rounded-[28px] bg-ivory p-5"><Silhouette size={size} /></div>}
      <div className="min-w-0">
        <div role="radiogroup" aria-label={t('size')} className="flex flex-wrap gap-2">
          {result.sizes.map((s) => (
            <button key={s.size} role="radio" aria-checked={s.size === size.size} onClick={() => onSelect(s.size)}
              className={cn('relative min-h-14 min-w-16 rounded-2xl border-2 px-4 text-left transition-all hover:-translate-y-0.5',
                s.size === size.size ? 'border-ink bg-ink text-ivory' : 'border-sand bg-paper')}>
              <span className="block text-lg font-bold">{s.size}</span>
              <span className="flex items-center gap-1 text-[11px] font-bold opacity-80"><span className={cn('size-2 rounded-full', VERDICT[s.verdict])} />{s.score}</span>
              {s.size === result.recommended.size && <span className="absolute -right-2 -top-2 rounded-full bg-ideal px-2 py-0.5 text-[10px] font-bold text-white">{t('best')}</span>}
            </button>
          ))}
        </div>

        <AnimatePresence mode="wait">
          <motion.div key={size.size} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.22 }}>
            <p className="mt-6 flex flex-wrap items-center gap-3">
              <span className={cn('rounded-full px-3 py-1 text-sm font-bold text-white', VERDICT[size.verdict])}>{t(`verdict.${size.verdict}`)} · {size.score}/100</span>
              {size.size === result.recommended.size && <span className="text-sm font-bold text-ideal">{t('yours')}</span>}
            </p>
            <p className="mt-3 font-display text-3xl leading-tight" aria-live="polite" data-testid="fit-summary">{t('sizeSummary', { size: size.size, summary: size.summary })}</p>
            {size.alteration && (
              <p className="mt-4 flex items-start gap-3 rounded-2xl bg-peacock-soft p-4 text-[15px]" data-testid="alteration">
                <Scissors className="mt-0.5 size-5 shrink-0 text-peacock" aria-hidden />
                <span>{size.alteration}
                  {!compact && (
                    <Link to={`/tailors?service=alteration&work=${encodeURIComponent(size.alteration)}${garment ? `&garment=${encodeURIComponent(`${garment}, size ${size.size}`)}` : ''}`}
                      className="mt-2 flex w-fit items-center gap-1.5 rounded-full bg-peacock px-4 py-2 text-sm font-bold text-ivory" data-testid="book-alteration">
                      <Scissors className="size-4" aria-hidden /> {t('tailor')}
                    </Link>
                  )}
                </span>
              </p>
            )}
            <ul className="mt-5 divide-y divide-ink/10 border-y border-ink/10">
              {size.zones.map((z) => (
                <li key={z.zone} className="flex items-center justify-between gap-4 py-3">
                  <span className="font-semibold">{zoneName(c, z.zone)}</span>
                  <span className="flex items-center gap-3 tabular-nums">
                    <span className="text-sm text-muted">{t(z.zone === 'sleeve' || z.zone === 'inseam' || z.zone === 'shoulder' ? 'ease' : 'room', { n: `${z.ease > 0 ? '+' : ''}${z.ease}` })}</span>
                    <span className="min-w-24 rounded-full px-3 py-1 text-center text-sm font-bold text-white" style={{ background: STATUS_COLOR[z.status] }}>{t(`status.${z.status}`)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </motion.div>
        </AnimatePresence>
        {result.basedOn.uncertain.length > 0 && (
          <p className="mt-4 text-sm text-kumkum-deep">{t('uncertain', { list: result.basedOn.uncertain.map((k) => zoneName(c, k)).join(', ') })}</p>
        )}
      </div>
    </div>
  )
}
