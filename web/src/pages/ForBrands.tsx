import { useMutation, useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from 'motion/react'
import { BarChart3, Check, ChevronDown, Gift, PackageCheck, QrCode, Ruler, Shirt, Store, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { DepthButton } from '../components/buttons/DepthButton'
import { MagneticButton } from '../components/buttons/MagneticButton'
import { Field } from '../components/Field'
import { Footer } from '../components/Footer'
import { TiltCard } from '../components/TiltCard'
import { ApiError, growth, inr, inviteCode, type DemoRequestIn, type PlanFeature } from '../lib/api'
import { useMe } from '../lib/auth'
import { cn } from '../lib/cn'
import { fitFor, recommend, SAMPLE_KURTA, ZONE_LABEL, type Body, type FitStatus, type Zone } from '../lib/fit'
import { WidgetPreview } from './Landing'

const FEATURE_LABEL: Record<PlanFeature, string> = {
  widget: 'Website widget and API keys', fitid: 'Fit ID for your shop', insights: 'Insights and returns by size',
  size_report: 'Size Report chart checks', plugins: 'WooCommerce and Shopify plugins',
}
const STATUS: Record<FitStatus, { word: string; cls: string }> = {
  snug: { word: 'Snug', cls: 'bg-kumkum text-ivory' }, ideal: { word: 'Just right', cls: 'bg-ideal text-white' }, relaxed: { word: 'Relaxed', cls: 'bg-[#3F7FC4] text-white' },
}

/** Drag a shopper's measurements and watch the size FitVerse suggests, from a real size chart. */
function LiveSizeDemo() {
  const [body, setBody] = useState<Body>({ shoulder: 41, chest: 94, waist: 82, hip: 100 })
  const best = recommend(body, SAMPLE_KURTA)
  const fits = fitFor(body, best)
  const ranges: Record<Zone, [number, number]> = { shoulder: [36, 48], chest: [80, 116], waist: [66, 108], hip: [86, 120] }
  return (
    <div className="grid gap-6 rounded-[32px] bg-paper p-6 text-ink shadow-[0_40px_80px_-40px_rgb(0_0_0/.6)] sm:p-8 lg:grid-cols-[1fr_1fr]" data-testid="live-demo">
      <div className="grid content-start gap-5">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted">A shopper's measurements</p>
        {(Object.keys(ranges) as Zone[]).map((z) => (
          <label key={z} className="grid gap-1.5">
            <span className="flex justify-between text-sm font-bold"><span>{ZONE_LABEL[z]}</span><span className="tabular-nums">{body[z]} cm</span></span>
            <input type="range" min={ranges[z][0]} max={ranges[z][1]} value={body[z]} aria-label={`${ZONE_LABEL[z]} in cm`}
              onChange={(e) => setBody({ ...body, [z]: Number(e.target.value) })} className="h-2 w-full cursor-pointer accent-kumkum" />
          </label>
        ))}
      </div>
      <div className="grid content-start gap-4">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted">Marigold cotton kurta · your size chart</p>
        <div className="flex gap-2" aria-live="polite">
          {SAMPLE_KURTA.map((g) => (
            <motion.span key={g.size} layout animate={{ scale: g.size === best.size ? 1.12 : 1, y: g.size === best.size ? -4 : 0 }}
              className={cn('grid size-14 place-items-center rounded-2xl font-display text-xl', g.size === best.size ? 'bg-ink text-ivory shadow-[0_8px_0_#d2492a]' : 'bg-ivory text-ink/50')}>
              {g.size}
            </motion.span>
          ))}
        </div>
        <p className="font-display text-3xl" data-testid="demo-size">FitVerse says: take {best.size}</p>
        <ul className="grid gap-2">
          {fits.map((f) => (
            <li key={f.zone} className="flex items-center justify-between rounded-xl bg-ivory px-3 py-2 text-sm">
              <span className="font-bold">{ZONE_LABEL[f.zone]}</span>
              <AnimatePresence mode="wait"><motion.span key={f.status} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }}
                className={cn('rounded-full px-2.5 py-0.5 text-xs font-bold', STATUS[f.status].cls)}>{STATUS[f.status].word} ({f.ease > 0 ? '+' : ''}{f.ease} cm)</motion.span></AnimatePresence>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted">The same rules run on your product pages, QR tags and widget, with your own garment measurements.</p>
      </div>
    </div>
  )
}

function Pricing({ trialDays }: { trialDays: number }) {
  const { data } = useQuery({ queryKey: ['public-plans'], queryFn: growth.plans })
  if (!data) return <div className="h-96 animate-pulse rounded-[32px] bg-ivory" />
  return (
    <div className="grid gap-5 md:grid-cols-3" data-testid="pricing">
      {data.plans.map((p, i) => {
        const featured = p.code === 'growth'
        return (
          <motion.div key={p.code} initial={{ opacity: 0, y: 30 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.08 }}>
            <TiltCard max={6} className={cn('flex h-full flex-col p-7', featured ? 'bg-kumkum text-ivory' : 'bg-ivory')}>
              <div className="flex items-center justify-between"><h3 className="font-display text-3xl">{p.name}</h3>{featured && <span className="rounded-full bg-marigold px-3 py-1 text-xs font-bold text-ink">Free for {trialDays} days</span>}</div>
              <p className="mt-4"><span className="font-display text-5xl tabular-nums">{inr(p.price, false)}</span><span className={featured ? 'text-ivory/70' : 'text-muted'}>/month</span></p>
              <p className={cn('text-sm', featured ? 'text-ivory/70' : 'text-muted')}>{p.price === 0 ? 'Always free' : data.gstRate ? `+ ${data.gstRate}% GST` : 'No GST charged'}</p>
              <p className="mt-5 font-bold">{p.checks.toLocaleString('en-IN')} size checks a month</p>
              <ul className="mt-3 grid gap-2 text-sm">
                {['Product pages and QR Trial Tags', 'Return desk with Fit Verified codes', ...p.features.map((f) => FEATURE_LABEL[f])].map((f) => (
                  <li key={f} className="flex gap-2"><Check className={cn('mt-0.5 size-4 shrink-0', featured ? 'text-marigold' : 'text-ideal')} aria-hidden />{f}</li>
                ))}
              </ul>
            </TiltCard>
          </motion.div>
        )
      })}
    </div>
  )
}

const FAQ: [string, string][] = [
  ['What is a size check?', 'Each time a shopper sees which of your sizes fits them: on a product page, from a QR Trial Tag in your shop, through the widget, or when your shop reads their Fit ID. Above your plan\'s monthly number, everything keeps working; we ask you to move up a plan.'],
  ['Do I see my customers\' body measurements?', 'No. You see the size we suggest and how it fits, never their numbers, unless a customer chooses to share them for a custom order. That is why shoppers trust it.'],
  ['What do I need to start?', 'Your products with the real garment measurements of each size (a CSV import is fine). Print QR tags for your shop, or paste two lines on your website.'],
  ['How do I pay? Can I stop?', 'Monthly through Razorpay: card, UPI AutoPay or net banking, with a GST invoice each month. Cancel any time; your plan runs to the end of the month you paid for.'],
  ['Is there a free plan?', 'Yes: product pages, QR tags and the return desk with 100 size checks a month, for ever. New brands also get every Growth tool free during the trial.'],
]

function DemoForm({ code }: { code: string }) {
  const [f, setF] = useState<DemoRequestIn>({ name: '', email: '', phone: '', company: '', city: '', website: '', catalogue: '', sells: '', message: '', nickname: '' })
  const [errs, setErrs] = useState<Record<string, string>>({})
  const send = useMutation({
    mutationFn: () => growth.bookDemo({ ...f, ref: code || undefined }),
    onError: (e) => setErrs(e instanceof ApiError ? { ...e.fields, _: Object.keys(e.fields).length ? '' : e.message } : { _: 'Something went wrong.' }),
  })
  const set = (k: keyof DemoRequestIn) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setF({ ...f, [k]: e.target.value }); setErrs({ ...errs, [k]: '' }) }
  if (send.isSuccess) {
    return (
      <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="grid place-items-center gap-4 rounded-[32px] bg-ideal p-10 text-center text-white" role="status" data-testid="demo-done">
        <motion.span initial={{ rotate: -30, scale: 0 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: 'spring', delay: 0.15 }} className="grid size-16 place-items-center rounded-full bg-white text-ideal"><Check className="size-8" aria-hidden /></motion.span>
        <p className="font-display text-3xl">Request received</p>
        <p className="max-w-sm text-white/90">{send.data.message}</p>
      </motion.div>
    )
  }
  const chip = (k: 'catalogue' | 'sells', v: string, label: string) => (
    <button type="button" key={v} aria-pressed={f[k] === v} onClick={() => setF({ ...f, [k]: f[k] === v ? '' : v })}
      className={cn('min-h-11 rounded-full px-4 text-sm font-bold transition-transform active:scale-95', f[k] === v ? 'bg-ink text-ivory' : 'bg-paper ring-1 ring-ink/10')}>{label}</button>
  )
  return (
    <form id="book-demo" onSubmit={(e) => { e.preventDefault(); send.mutate() }} noValidate className="grid gap-4 rounded-[32px] bg-ivory p-6 sm:p-8" data-testid="demo-form">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name" name="demo-name" autoComplete="name" value={f.name} onChange={set('name')} error={errs.name} />
        <Field label="Brand or shop" name="demo-company" autoComplete="organization" value={f.company} onChange={set('company')} error={errs.company} />
        <Field label="Work email" name="demo-email" type="email" autoComplete="email" value={f.email} onChange={set('email')} error={errs.email} />
        <Field label="Mobile (optional)" name="demo-phone" type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} error={errs.phone} />
        <Field label="City (optional)" name="demo-city" value={f.city} onChange={set('city')} />
        <Field label="Website or Instagram (optional)" name="demo-website" value={f.website} onChange={set('website')} />
      </div>
      <div className="grid gap-2"><p className="text-sm font-bold">How many products?</p><div className="flex flex-wrap gap-2">{chip('catalogue', '<50', 'Under 50')}{chip('catalogue', '50-500', '50 to 500')}{chip('catalogue', '500+', 'Over 500')}</div></div>
      <div className="grid gap-2"><p className="text-sm font-bold">Where do you sell?</p><div className="flex flex-wrap gap-2">{chip('sells', 'shop', 'In my shop')}{chip('sells', 'online', 'Online')}{chip('sells', 'both', 'Both')}</div></div>
      <label className="grid gap-1.5"><span className="text-sm font-bold">Anything we should know? (optional)</span>
        <textarea rows={3} maxLength={600} value={f.message} onChange={set('message')} className="rounded-2xl border-2 border-sand bg-paper px-4 py-3 font-semibold outline-none focus:border-ink" /></label>
      {/* Bots fill every field they find; people never see this one. */}
      <input type="text" name="nickname" tabIndex={-1} autoComplete="off" value={f.nickname} onChange={set('nickname')} className="absolute -left-[9999px] size-px opacity-0" aria-hidden />
      {errs._ && <p role="alert" className="text-sm font-semibold text-kumkum-deep">{errs._}</p>}
      <DepthButton type="submit" busy={send.isPending}>Book my demo</DepthButton>
      <p className="text-xs text-muted">We use these details only to arrange your demo, and delete them 12 months after we close your request.</p>
    </form>
  )
}

export default function ForBrands() {
  const [params] = useSearchParams()
  const { data: me } = useMe()
  const reduce = useReducedMotion()
  const hero = useRef<HTMLDivElement>(null)
  const { scrollYProgress } = useScroll({ target: hero, offset: ['start start', 'end start'] })
  const rot = useTransform(scrollYProgress, [0, 1], [8, -14])
  const lift = useTransform(scrollYProgress, [0, 1], [0, -80])
  const urlRef = (params.get('ref') || '').toUpperCase()
  useEffect(() => { if (urlRef) inviteCode.set(urlRef) }, [urlRef])
  const code = urlRef || inviteCode.get()
  const invite = useQuery({ queryKey: ['invite', code], queryFn: () => growth.invite(code), enabled: !!code, retry: false })
  const plans = useQuery({ queryKey: ['public-plans'], queryFn: growth.plans })
  const trialDays = invite.data?.trialDays ?? plans.data?.trialDays ?? 14
  const [open, setOpen] = useState<number | null>(0)
  const start = me ? '/brand' : '/join?for=brand'

  return (
    <>
      <section ref={hero} className="relative overflow-hidden bg-ink pb-24 pt-[120px] text-ivory">
        <div aria-hidden className="absolute -right-40 top-20 size-[520px] rounded-full bg-kumkum/35 blur-[120px]" />
        <div aria-hidden className="absolute -left-32 bottom-0 size-[380px] rounded-full bg-marigold/20 blur-[110px]" />
        <div className="wrap relative grid items-center gap-14 lg:grid-cols-[1.1fr_1fr] [&>*]:min-w-0">
          <div>
            {invite.data && (
              <motion.p initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} data-testid="invite-banner"
                className="mb-6 inline-flex items-center gap-2 rounded-full bg-marigold px-4 py-2 text-sm font-bold text-ink">
                <Gift className="size-4" aria-hidden /> {invite.data.brand} invited you: {invite.data.trialDays} days free
              </motion.p>
            )}
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-marigold">FitVerse for brands</p>
            <h1 className="mt-3 text-[clamp(2.6rem,6vw,5.2rem)] leading-[0.98]">Fewer returns. Shoppers who buy the right size first time.</h1>
            <p className="mt-6 max-w-xl text-lg text-ivory/75">FitVerse matches each shopper's body to your garment's real measurements and tells them which size to buy, online and in your shop. Brands never see a shopper's body numbers.</p>
            <div className="mt-10 flex flex-wrap items-center gap-4">
              <MagneticButton to={start}>Start {trialDays} days free</MagneticButton>
              <a href="#book-demo" className="inline-flex min-h-14 items-center rounded-full px-6 font-bold text-ivory ring-2 ring-ivory/25 transition-transform hover:-translate-y-0.5">Book a demo</a>
            </div>
            <p className="mt-4 text-sm text-ivory/55">No card needed for the trial. Free plan for ever after it if you like.</p>
          </div>
          <motion.div style={reduce ? undefined : { rotateY: rot, y: lift, transformPerspective: 1200 }}><WidgetPreview /></motion.div>
        </div>
      </section>

      <section className="py-24">
        <div className="wrap">
          <h2 className="max-w-3xl text-[clamp(2rem,4.4vw,3.6rem)] leading-[1.02]">Live in an afternoon</h2>
          <ol className="mt-12 grid gap-5 md:grid-cols-3">
            {[
              [Shirt, 'Add your products', 'Type in or import each size\'s chest, waist, hip and length. The same measurements your tailor uses.'],
              [QrCode, 'Put it where shoppers are', 'Print a QR Trial Tag for every hanger, and paste two lines on your website, WooCommerce or Shopify.'],
              [BarChart3, 'Watch returns drop', 'See which sizes shoppers need, which products run small, and record exchanges with Fit Verified codes.'],
            ].map(([Icon, t, d], i) => {
              const I = Icon as typeof Shirt
              return (
                <motion.li key={i} initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.1 }}
                  whileHover={{ y: -6, rotateX: 4 }} style={{ transformPerspective: 800 }} className="rounded-[28px] bg-ivory p-7 shadow-[0_8px_0_rgb(22_18_15/.08)]">
                  <span className="grid size-14 place-items-center rounded-2xl bg-marigold"><I className="size-6" aria-hidden /></span>
                  <p className="mt-5 font-display text-sm text-muted">Step {i + 1}</p>
                  <h3 className="font-display text-2xl">{t as string}</h3>
                  <p className="mt-2 text-muted">{d as string}</p>
                </motion.li>
              )
            })}
          </ol>
        </div>
      </section>

      <section className="bg-ink py-24 text-ivory">
        <div className="wrap">
          <h2 className="max-w-3xl text-[clamp(2rem,4.4vw,3.6rem)] leading-[1.02]">Try it as a shopper</h2>
          <p className="mt-3 max-w-2xl text-ivory/70">Move the sliders. This is the real size logic, on a sample kurta's size chart.</p>
          <div className="mt-10"><LiveSizeDemo /></div>
        </div>
      </section>

      <section className="py-24">
        <div className="wrap grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[[Ruler, 'Sizes from your chart', 'Not a generic S/M/L table: your garment\'s own measurements.'], [Store, 'In your shop too', 'QR Trial Tags work on any phone, no app.'],
            [Undo2, 'Fit Verified exchanges', 'A code proves the shopper bought the suggested size.'], [PackageCheck, 'GST invoices', 'Every month, with your GSTIN for input tax credit.']].map(([Icon, t, d], i) => {
            const I = Icon as typeof Ruler
            return <div key={i} className="rounded-[24px] border-2 border-sand p-6"><I className="size-6 text-kumkum" aria-hidden /><p className="mt-3 font-bold">{t as string}</p><p className="mt-1 text-sm text-muted">{d as string}</p></div>
          })}
        </div>
      </section>

      <section id="pricing" className="bg-ivory/60 py-24">
        <div className="wrap">
          <h2 className="text-[clamp(2rem,4.4vw,3.6rem)] leading-[1.02]">Simple monthly plans</h2>
          <p className="mt-3 max-w-2xl text-muted">Every new brand gets Growth free for {trialDays} days. Afterwards choose a plan, or stay on Free.</p>
          <div className="mt-10"><Pricing trialDays={trialDays} /></div>
          <div className="mt-10 flex flex-wrap gap-4"><MagneticButton to={start} tone="dark">Start {trialDays} days free</MagneticButton></div>
        </div>
      </section>

      <section className="py-24">
        <div className="wrap grid gap-14 lg:grid-cols-2 [&>*]:min-w-0">
          <div>
            <h2 className="text-[clamp(2rem,4.4vw,3.6rem)] leading-[1.02]">Questions brands ask</h2>
            <div className="mt-8 grid gap-3">
              {FAQ.map(([q, a], i) => (
                <div key={q} className="rounded-2xl bg-ivory">
                  <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)} className="flex min-h-14 w-full items-center justify-between gap-3 px-5 text-left font-bold">
                    {q}<ChevronDown className={cn('size-5 shrink-0 transition-transform', open === i && 'rotate-180')} aria-hidden />
                  </button>
                  <AnimatePresence initial={false}>{open === i && (
                    <motion.p initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden px-5 text-muted">
                      <span className="block pb-5">{a}</span>
                    </motion.p>)}</AnimatePresence>
                </div>
              ))}
            </div>
          </div>
          <div>
            <h2 className="text-[clamp(2rem,4.4vw,3.6rem)] leading-[1.02]">Book a demo</h2>
            <p className="mt-3 text-muted">20 minutes on a call or at your shop in Trichy. We'll set up your first products with you.</p>
            <div className="mt-8"><DemoForm code={code} /></div>
          </div>
        </div>
      </section>
      <Footer />
    </>
  )
}
