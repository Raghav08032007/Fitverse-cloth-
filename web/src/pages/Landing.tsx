import { motion, useInView, useReducedMotion } from 'motion/react'
import { Camera, Check, Copy, Eraser, Ruler, ShieldCheck, SlidersHorizontal, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useToast } from '../components/Toast'
import { ArrowButton } from '../components/buttons/ArrowButton'
import { MagneticButton } from '../components/buttons/MagneticButton'
import { FitMapDemo } from '../components/FitMapDemo'
import { Footer } from '../components/Footer'
import { PhaseRail } from '../components/PhaseRail'
import { HeroBody } from '../components/three/HeroBody'
import { TiltCard } from '../components/TiltCard'

const ease = [0.22, 1, 0.36, 1] as const
const rise = (d: number) => ({ initial: { opacity: 0, y: 26 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.9, delay: d, ease } })

const CATEGORIES = ['Kurtas', 'Sarees & blouses', 'Jeans', 'Lehengas', 'Shirts', 'Footwear', 'Eyewear', 'Watches', 'Bangles & rings', 'Caps']

function Hero() {
  return (
    <section className="hero-glow relative isolate flex min-h-[100svh] items-center overflow-hidden pt-[72px] text-ivory" data-enter>
      <div className="wrap grid items-center gap-6 py-10 lg:grid-cols-[1.05fr_1fr]">
        <div>
          <motion.p {...rise(0.05)} className="inline-flex items-center gap-2 rounded-full border border-ivory/15 bg-ivory/5 px-4 py-2 text-sm font-semibold text-ivory/85">
            <span className="size-2 rounded-full bg-marigold shadow-[0_0_12px_#F0A830]" /> Fit causes about 70% of fashion returns in India
          </motion.p>
          <motion.h1 {...rise(0.15)} className="mt-6 text-[clamp(2.75rem,6.4vw,5.6rem)] font-medium leading-[0.98]">
            Know your size <em className="font-light italic text-marigold">before</em> the parcel ships.
          </motion.h1>
          <motion.p {...rise(0.28)} className="mt-6 max-w-xl text-lg leading-relaxed text-ivory/75 md:text-xl">
            Two phone photos and your height give FitVerse your measurements. Every store that uses it then shows how a kurta, a saree blouse or a pair of jeans will sit on you.
          </motion.p>
          <motion.div {...rise(0.4)} className="mt-9 flex flex-wrap items-center gap-4">
            <MagneticButton to="/join">Create your fit profile <Sparkles className="size-4" aria-hidden /></MagneticButton>
            <ArrowButton to="/trial-room" tone="light">Open the Trial Room</ArrowButton>
          </motion.div>
        </div>
        <div className="relative h-[min(78svh,680px)] min-h-[420px]">
          <HeroBody />
          <motion.div {...rise(0.9)} className="pointer-events-none absolute left-0 top-[18%] hidden rounded-2xl border border-ivory/10 bg-ink/70 p-4 backdrop-blur-md sm:block">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-ivory/50">Sample profile</p>
            <dl className="mt-2 grid gap-1.5 text-sm tabular-nums">
              {[['Chest', '92 cm', '#F0A830'], ['Waist', '80 cm', '#E0613F'], ['Hip', '98 cm', '#5FD3C7']].map(([k, v, c]) => (
                <div key={k} className="flex items-center gap-3">
                  <span className="h-2 w-4 rounded-[50%] border-2" style={{ borderColor: c }} />
                  <dt className="w-12 text-ivory/70">{k}</dt><dd className="font-bold">{v}</dd>
                </div>
              ))}
            </dl>
          </motion.div>
          <motion.p {...rise(1.1)} className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-ivory/10 px-4 py-2 text-xs font-bold text-ivory/70 backdrop-blur">
            Drag to turn
          </motion.p>
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 overflow-hidden border-t border-ivory/10 py-4" aria-hidden>
        <div className="flex w-max animate-[marquee_38s_linear_infinite] gap-10 whitespace-nowrap font-display text-lg italic text-ivory/40">
          {[...CATEGORIES, ...CATEGORIES].map((c, i) => <span key={i} className="flex items-center gap-10">{c}<span className="text-marigold">✦</span></span>)}
        </div>
      </div>
    </section>
  )
}

function CapturePreview() {
  const reduce = useReducedMotion()
  return (
    <div className="relative mx-auto mt-2 aspect-[9/14] w-[62%] overflow-hidden rounded-[22px] border-[5px] border-ink bg-ink-2">
      <svg viewBox="0 0 90 140" className="absolute inset-0 m-auto h-[88%]" aria-hidden>
        <path d="M45 10a8 8 0 1 1 0 16a8 8 0 1 1 0-16M33 30h24l10 10-4 34h-4l-2-20-3 66h-8l-2-38-2 38h-8l-3-66-2 20h-4l-4-34z" fill="none" stroke="#F0A830" strokeWidth="1.4" strokeDasharray="3 2.5" />
      </svg>
      {!reduce && <span className="absolute inset-x-3 top-4 h-0.5 bg-marigold shadow-[0_0_14px_#F0A830] animate-[scan_3s_ease-in-out_infinite]" style={{ ['--scan-distance' as string]: '210px' }} />}
      <span className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-ideal px-3 py-1 text-[11px] font-bold text-white">Hold still · 3</span>
    </div>
  )
}

function PhotoToNumbers() {
  const ref = useRef<HTMLDivElement>(null)
  const inView = useInView(ref, { amount: 0.5 })
  return (
    <div ref={ref} className="relative grid h-full place-items-center">
      <motion.div
        animate={inView ? { opacity: [1, 1, 0, 0, 1], scale: [1, 1, 0.92, 0.92, 1], filter: ['blur(0px)', 'blur(0px)', 'blur(14px)', 'blur(14px)', 'blur(0px)'] } : {}}
        transition={{ duration: 4, repeat: Infinity, times: [0, 0.35, 0.5, 0.9, 1] }}
        className="absolute grid aspect-[3/4] w-40 place-items-center rounded-2xl bg-gradient-to-b from-sand to-[#d8c9b3]"
      >
        <Camera className="size-10 text-ink/40" aria-hidden />
      </motion.div>
      <motion.dl
        animate={inView ? { opacity: [0, 0, 1, 1, 0] } : {}}
        transition={{ duration: 4, repeat: Infinity, times: [0, 0.4, 0.55, 0.9, 1] }}
        className="grid gap-2 rounded-2xl bg-paper p-5 font-display text-2xl tabular-nums shadow-xl"
      >
        <div className="flex gap-6"><dt className="text-muted">Chest</dt><dd>92.4</dd></div>
        <div className="flex gap-6"><dt className="text-muted">Waist</dt><dd>80.1</dd></div>
        <div className="flex gap-6"><dt className="text-muted">Hip</dt><dd>98.0</dd></div>
      </motion.dl>
    </div>
  )
}

const SITE = typeof window === 'undefined' ? '' : window.location.origin
const SNIPPET = `<script src="${SITE}/widget.js" data-key="pk_live_…"></script>
<button data-fitverse-product="SKU-123">Try it on</button>`

/** What a shopper sees on a partner store: the FitVerse widget on a product card. */
export function WidgetPreview() {
  return (
    <TiltCard max={6} className="grid grid-cols-[120px_1fr] gap-5 bg-paper p-5 text-ink sm:grid-cols-[150px_1fr]">
      <div className="grid aspect-[3/4] place-items-center rounded-2xl bg-gradient-to-b from-[#f3c27a] to-[#d2492a]" aria-hidden>
        <svg viewBox="0 0 60 80" className="w-3/5"><path d="M18 6h24l14 12-8 8-4-4v52H16V22l-4 4-8-8z" fill="#FBF8F3" opacity=".9"/><path d="M26 6q4 8 8 0" stroke="#d2492a" strokeWidth="2" fill="none"/></svg>
      </div>
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted">Partner store</p>
        <p className="mt-1 font-display text-xl leading-tight">Marigold cotton kurta</p>
        <div className="mt-3 rounded-2xl bg-ivory p-3">
          <p className="flex items-center gap-2 text-sm font-bold"><span className="h-2 w-4 rounded-[50%] border-2 border-marigold" /> FitVerse says: take M</p>
          <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-bold">
            <span className="rounded-full bg-ideal px-2 py-0.5 text-white">Chest just right</span>
            <span className="rounded-full bg-ideal px-2 py-0.5 text-white">Waist just right</span>
            <span className="rounded-full bg-snug px-2 py-0.5 text-white">Shoulders snug in S</span>
          </div>
        </div>
      </div>
    </TiltCard>
  )
}

function CopySnippet() {
  const [copied, setCopied] = useState(false)
  return (
    <div className="relative rounded-3xl bg-ink p-6 text-ivory">
      <div className="flex items-center justify-between">
        <span className="flex gap-1.5" aria-hidden>{['#E0613F', '#F0A830', '#2E9E6B'].map((c) => <span key={c} className="size-3 rounded-full" style={{ background: c }} />)}</span>
        <button
          type="button"
          onClick={async () => { await navigator.clipboard?.writeText(SNIPPET).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1800) }}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-ivory/10 px-4 text-sm font-bold transition-[transform,background] hover:-translate-y-0.5 hover:bg-ivory/15 active:translate-y-0"
        >
          {copied ? <><Check className="size-4 text-ideal" aria-hidden /> Copied</> : <><Copy className="size-4" aria-hidden /> Copy code</>}
        </button>
      </div>
      <pre className="mt-5 overflow-x-auto text-[13px] leading-relaxed"><code><span className="text-marigold">&lt;script</span> <span className="text-[#5FD3C7]">src</span>="{SITE}/widget.js" <span className="text-[#5FD3C7]">data-key</span>="pk_live_…"<span className="text-marigold">&gt;&lt;/script&gt;</span>{'\n'}<span className="text-marigold">&lt;button</span> <span className="text-[#5FD3C7]">data-fitverse-product</span>="SKU-123"<span className="text-marigold">&gt;</span>Try it on<span className="text-marigold">&lt;/button&gt;</span></code></pre>
    </div>
  )
}

export default function Landing() {
  const [params, setParams] = useSearchParams()
  const toast = useToast()
  useEffect(() => {
    if (params.get('deleted')) {
      toast('Your account and all its data are deleted')
      setParams({}, { replace: true })
    }
  }, [params, setParams, toast])
  return (
    <>
      <Hero />

      <section id="how" className="flex min-h-[100svh] items-center py-24">
        <div className="wrap">
          <h2 className="max-w-3xl text-[clamp(2.2rem,4.6vw,4rem)] leading-[1.02]">Measuring takes two photos and under a minute.</h2>
          <div className="mt-14 grid gap-6 md:grid-cols-3">
            <TiltCard className="bg-ivory p-7">
              <span className="font-display text-6xl text-kumkum">1</span>
              <h3 className="mt-3 text-2xl">Stand in the outline</h3>
              <p className="mt-2 text-muted">The camera tells you to step back, straighten up or hold the phone level, then counts down and takes the shot itself.</p>
              <CapturePreview />
            </TiltCard>
            <TiltCard className="bg-ink p-7 text-ivory">
              <span className="font-display text-6xl text-marigold">2</span>
              <h3 className="mt-3 text-2xl">Front, then side</h3>
              <p className="mt-2 text-ivory/70">Your height sets the scale. The front photo gives widths, the side photo gives depths, and each pair becomes a circumference.</p>
              <div className="mt-8 grid place-items-center">
                <svg viewBox="0 0 220 120" className="w-full max-w-xs" aria-hidden>
                  <ellipse cx="110" cy="60" rx="90" ry="40" fill="none" stroke="#F0A830" strokeWidth="3" />
                  <line x1="20" y1="60" x2="200" y2="60" stroke="#F5EFE6" strokeDasharray="4 4" />
                  <line x1="110" y1="20" x2="110" y2="100" stroke="#E0613F" strokeDasharray="4 4" />
                  <text x="150" y="54" fill="#F5EFE6" fontSize="13" fontWeight="700">width</text>
                  <text x="116" y="34" fill="#E0613F" fontSize="13" fontWeight="700">depth</text>
                </svg>
                <p className="mt-4 rounded-full bg-ivory/10 px-4 py-2 font-mono text-sm">C ≈ 2π √((a² + b²) / 2)</p>
              </div>
            </TiltCard>
            <TiltCard className="bg-peacock-soft p-7">
              <span className="font-display text-6xl text-peacock">3</span>
              <h3 className="mt-3 text-2xl">Check your numbers</h3>
              <p className="mt-2 text-muted">You see every measurement and can correct any of them. Made-to-measure orders always get a second check before stitching.</p>
              <ul className="mt-6 grid gap-2">
                {[[Ruler, 'Shoulder', '42.0'], [SlidersHorizontal, 'Sleeve', '59.5'], [Ruler, 'Inseam', '78.0']].map(([Icon, k, v]) => {
                  const I = Icon as typeof Ruler
                  return (
                    <li key={k as string} className="flex items-center justify-between rounded-2xl bg-paper px-4 py-3 transition-transform hover:-translate-y-0.5">
                      <span className="flex items-center gap-2 font-semibold"><I className="size-4 text-peacock" aria-hidden />{k as string}</span>
                      <span className="font-display text-xl tabular-nums">{v as string} <span className="text-sm text-muted">cm</span></span>
                    </li>
                  )
                })}
              </ul>
            </TiltCard>
          </div>
        </div>
      </section>

      <section id="fit-map" className="flex min-h-[100svh] items-center bg-paper py-24">
        <div className="wrap">
          <h2 className="max-w-3xl text-[clamp(2.2rem,4.6vw,4rem)] leading-[1.02]">The fit map shows where a size pinches.</h2>
          <p className="mt-4 max-w-2xl text-lg text-muted">FitVerse compares your body with the garment's own measurements, not just S, M and L. Change the size and watch each zone.</p>
          <div className="mt-12"><FitMapDemo /></div>
        </div>
      </section>

      <section id="brands" className="flex min-h-[100svh] items-center bg-ink py-24 text-ivory">
        <div className="wrap grid items-center gap-14 lg:grid-cols-2 [&>*]:min-w-0">
          <div>
            <h2 className="text-[clamp(2.2rem,4.6vw,4rem)] leading-[1.02]">Brands get fewer returns from two lines of code.</h2>
            <p className="mt-5 max-w-xl text-lg text-ivory/70">Paste the widget on any product page, or share a hosted trial-room link on Instagram and WhatsApp. Brands see size advice and fit scores, never a shopper's raw measurements.</p>
            <dl className="mt-10 grid grid-cols-2 gap-6">
              <div className="rounded-3xl border border-ivory/10 p-6">
                <dt className="text-sm text-ivory/60">Typical fashion return rate</dt>
                <dd className="mt-2 font-display text-4xl text-marigold md:text-5xl">20–25%</dd>
              </div>
              <div className="rounded-3xl border border-ivory/10 p-6">
                <dt className="text-sm text-ivory/60">Returns caused by fit or style</dt>
                <dd className="mt-2 font-display text-4xl text-[#5FD3C7] md:text-5xl">~70%</dd>
              </div>
            </dl>
            <div className="mt-10"><MagneticButton to="/for-brands">See plans and start free</MagneticButton></div>
          </div>
          <div className="grid gap-5 [&>*]:min-w-0">
            <WidgetPreview />
            <CopySnippet />
          </div>
        </div>
      </section>

      <section id="privacy" className="flex min-h-[100svh] items-center py-24">
        <div className="wrap grid items-center gap-14 lg:grid-cols-2">
          <div className="order-2 h-[420px] rounded-[32px] bg-ivory lg:order-1"><PhotoToNumbers /></div>
          <div className="order-1 lg:order-2">
            <h2 className="text-[clamp(2.2rem,4.6vw,4rem)] leading-[1.02]">Your photos are deleted. Only numbers stay.</h2>
            <ul className="mt-10 grid gap-5">
              {[
                [Eraser, 'Measurement photos are processed and deleted, even if processing fails.'],
                [ShieldCheck, 'Brands see size advice, never your body numbers, unless you share them for a custom order.'],
                [SlidersHorizontal, 'You can view, edit and delete every measurement.'],
                [Sparkles, 'Deleting your account wipes everything, in one step.'],
              ].map(([Icon, text], i) => {
                const I = Icon as typeof Eraser
                return (
                  <li key={i} className="flex gap-4">
                    <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-peacock-soft text-peacock"><I className="size-5" aria-hidden /></span>
                    <span className="pt-2.5 text-lg">{text as string}</span>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      </section>

      <section id="roadmap" className="flex min-h-[100svh] items-center overflow-hidden bg-ivory py-24">
        <div className="wrap w-full">
          <h2 className="max-w-3xl text-[clamp(2.2rem,4.6vw,4rem)] leading-[1.02]">Ten steps, from one measurement to a stitched outfit.</h2>
          <p className="mt-4 text-lg text-muted">Drag the cards sideways.</p>
          <div className="mt-12"><PhaseRail /></div>
        </div>
      </section>

      <section className="hero-glow flex min-h-[90svh] items-center text-ivory">
        <div className="wrap text-center">
          <h2 className="mx-auto max-w-5xl text-[clamp(3rem,8vw,7.5rem)] font-light leading-[0.95]">
            Measure once. <em className="italic text-marigold">Fit everywhere.</em>
          </h2>
          <div className="mt-12 flex justify-center"><MagneticButton to="/join">Create your fit profile</MagneticButton></div>
        </div>
      </section>
      <Footer />
    </>
  )
}
