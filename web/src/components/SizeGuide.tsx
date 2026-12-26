import { motion } from 'motion/react'
import { Shirt } from 'lucide-react'
import { useState } from 'react'
import { cn } from '../lib/cn'
import { useT, words } from '../lib/i18n'
import { sizeGuide, type Cut } from '../lib/sizes'

const W = words({
  en: { title: 'Your sizes', chart: 'Size chart', men: "Men's", women: "Women's", between: 'between sizes, check the brand chart',
    note: "General Indian sizing. Brands cut differently; Fit Check compares with each product's real measurements." },
  ta: { title: 'உங்கள் சைஸ்கள்', chart: 'சைஸ் அட்டவணை', men: 'ஆண்கள்', women: 'பெண்கள்', between: 'இரண்டு சைஸ்களுக்கு இடையில்; பிராண்டின் அட்டவணையைப் பாருங்கள்',
    note: 'பொதுவான இந்திய சைஸ் முறை. பிராண்டுகள் வேறுபட்டு வெட்டுகின்றன; ஃபிட் செக் ஒவ்வொரு பொருளின் உண்மையான அளவுகளுடன் ஒப்பிடுகிறது.' },
  hi: { title: 'आपके साइज़', chart: 'साइज़ चार्ट', men: 'पुरुष', women: 'महिला', between: 'दो साइज़ के बीच, ब्रांड का चार्ट देखें',
    note: 'आम भारतीय साइज़िंग। हर ब्रांड की कटिंग अलग होती है; फ़िट चेक हर प्रोडक्ट के असली नाप से मिलाता है।' },
  te: { title: 'మీ సైజులు', chart: 'సైజు చార్ట్', men: 'పురుషులు', women: 'మహిళలు', between: 'రెండు సైజుల మధ్య ఉంది, బ్రాండ్ చార్ట్ చూడండి',
    note: 'సాధారణ భారతీయ సైజులు. ఒక్కో బ్రాండ్ ఒక్కోలా కుడుతుంది; ఫిట్ చెక్ ప్రతి ఉత్పత్తి అసలు కొలతలతో పోలుస్తుంది.' },
  kn: { title: 'ನಿಮ್ಮ ಸೈಜ್‌ಗಳು', chart: 'ಸೈಜ್ ಚಾರ್ಟ್', men: 'ಪುರುಷರು', women: 'ಮಹಿಳೆಯರು', between: 'ಎರಡು ಸೈಜ್‌ಗಳ ನಡುವೆ ಇದೆ, ಬ್ರ್ಯಾಂಡ್ ಚಾರ್ಟ್ ನೋಡಿ',
    note: 'ಸಾಮಾನ್ಯ ಭಾರತೀಯ ಸೈಜ್‌ಗಳು. ಪ್ರತಿ ಬ್ರ್ಯಾಂಡ್ ಬೇರೆ ಬೇರೆಯಾಗಿ ಹೊಲಿಯುತ್ತದೆ; ಫಿಟ್ ಚೆಕ್ ಪ್ರತಿ ಉತ್ಪನ್ನದ ನಿಜವಾದ ಅಳತೆಗಳೊಂದಿಗೆ ಹೋಲಿಸುತ್ತದೆ.' },
  ml: { title: 'നിങ്ങളുടെ സൈസുകൾ', chart: 'സൈസ് ചാർട്ട്', men: 'പുരുഷന്മാർ', women: 'സ്ത്രീകൾ', between: 'രണ്ട് സൈസുകൾക്കിടയിൽ, ബ്രാൻഡ് ചാർട്ട് നോക്കുക',
    note: 'പൊതുവായ ഇന്ത്യൻ സൈസുകൾ. ഓരോ ബ്രാൻഡും വ്യത്യസ്തമായി തയ്ക്കുന്നു; ഫിറ്റ് ചെക്ക് ഓരോ ഉൽപ്പന്നത്തിന്റെയും യഥാർത്ഥ അളവുകളുമായി താരതമ്യം ചെയ്യുന്നു.' },
})

/** Shirt, kurta and pants sizes from the saved measurements, with a men's / women's switch. */
export function SizeGuide({ values, tone = 'light' }: { values: Partial<Record<string, number>>; tone?: 'light' | 'dark' }) {
  const [cut, setCut] = useState<Cut>(() => (localStorage.getItem('fv-cut') as Cut) || 'men')
  const t = useT(W)
  const sizes = sizeGuide(values, cut, t.lang)
  if (!sizes.length) return null
  const dark = tone === 'dark'
  return (
    <section className={cn('rounded-[28px] p-6 md:p-8', dark ? 'bg-ivory/6 ring-1 ring-ivory/10' : 'bg-ink text-ivory')} aria-label={t('title')} data-testid="size-guide">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="flex items-center gap-3 text-2xl"><Shirt className="size-6 text-marigold" aria-hidden /> {t('title')}</h2>
        <div role="radiogroup" aria-label={t('chart')} className="inline-flex rounded-full bg-ivory/10 p-1">
          {(['men', 'women'] as Cut[]).map((c) => (
            <button key={c} role="radio" aria-checked={cut === c} onClick={() => { setCut(c); localStorage.setItem('fv-cut', c) }}
              className={cn('relative min-h-10 rounded-full px-4 text-sm font-bold', cut === c ? 'text-ink' : 'text-ivory/70')}>
              {cut === c && <motion.span layoutId="cut-pill" className="absolute inset-0 rounded-full bg-marigold" />}
              <span className="relative">{t(c)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {sizes.map((s) => (
          <motion.div key={s.item + cut} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl bg-ivory/8 p-4">
            <p className="text-sm font-bold text-ivory/60">{s.item}</p>
            <p className="mt-1 font-display text-3xl text-marigold">{s.size}</p>
            <p className="mt-1 text-xs text-ivory/60">{s.detail}{s.between ? ` · ${t('between')}` : ''}</p>
          </motion.div>
        ))}
      </div>
      <p className="mt-4 text-xs text-ivory/50">{t('note')}</p>
    </section>
  )
}
