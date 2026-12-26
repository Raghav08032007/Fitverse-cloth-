import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { useT, words } from '../lib/i18n'

const W = words({
  en: { quote: '“Measure once, and every store that uses FitVerse knows your size.”' },
  ta: { quote: '“ஒருமுறை அளவெடுங்கள்; FitVerse பயன்படுத்தும் எல்லாக் கடைகளுக்கும் உங்கள் அளவு தெரியும்.”' },
  hi: { quote: '“एक बार नाप दें, और FitVerse इस्तेमाल करने वाली हर दुकान को आपका साइज़ पता होगा।”' },
  te: { quote: '“ఒక్కసారి కొలిస్తే చాలు, FitVerse వాడే ప్రతి దుకాణానికీ మీ సైజు తెలుస్తుంది.”' },
  kn: { quote: '“ಒಮ್ಮೆ ಅಳೆದರೆ ಸಾಕು, FitVerse ಬಳಸುವ ಪ್ರತಿ ಅಂಗಡಿಗೂ ನಿಮ್ಮ ಸೈಜ್ ತಿಳಿಯುತ್ತದೆ.”' },
  ml: { quote: '“ഒരിക്കൽ അളന്നാൽ മതി, FitVerse ഉപയോഗിക്കുന്ന എല്ലാ കടകൾക്കും നിങ്ങളുടെ സൈസ് അറിയാം.”' },
})

/** Split screen for sign up / sign in: the form on paper, a turning ring stack on ink. */
export function AuthShell({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  const t = useT(W)
  return (
    <section className="grid min-h-[100svh] pt-[72px] lg:grid-cols-[1fr_0.9fr]">
      <div className="flex items-center py-12">
        <div className="mx-auto w-full max-w-[460px] px-5">
          <h1 className={t.lang === 'en' ? 'text-[clamp(2.4rem,4.4vw,3.6rem)] leading-[1.02]' : 'text-[clamp(2rem,3.6vw,3rem)] leading-[1.25]'}>{title}</h1>
          <p className="mt-3 text-lg text-muted">{lead}</p>
          <div className="mt-9">{children}</div>
        </div>
      </div>
      <div className="hero-glow relative hidden overflow-hidden lg:block" aria-hidden>
        <div className="absolute inset-0 grid place-items-center" style={{ perspective: 900 }}>
          <motion.div
            className="relative h-[420px] w-[300px]"
            style={{ transformStyle: 'preserve-3d' }}
            animate={{ rotateY: 360 }}
            transition={{ duration: 18, repeat: Infinity, ease: 'linear' }}
          >
            {[
              { top: 70, w: 260, c: '#F0A830' },
              { top: 150, w: 210, c: '#E0613F' },
              { top: 230, w: 250, c: '#5FD3C7' },
              { top: 310, w: 190, c: '#F5EFE6' },
            ].map((r, i) => (
              <motion.span
                key={i}
                className="absolute left-1/2 rounded-[50%] border-[3px]"
                style={{ top: r.top, width: r.w, height: r.w * 0.62, marginLeft: -r.w / 2, borderColor: r.c, rotateX: 72, boxShadow: `0 0 30px ${r.c}55` }}
                animate={{ y: [0, -10, 0] }}
                transition={{ duration: 3, delay: i * 0.4, repeat: Infinity, ease: 'easeInOut' }}
              />
            ))}
          </motion.div>
        </div>
        <p className="absolute bottom-10 left-10 right-10 font-display text-3xl italic leading-snug text-ivory/85">
          {t('quote')}
        </p>
      </div>
    </section>
  )
}
