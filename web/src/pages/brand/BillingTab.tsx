import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react'
import { AlertTriangle, ArrowUpRight, Check, CreditCard, FileText, Lock, PauseCircle, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { DepthButton } from '../../components/buttons/DepthButton'
import { Field } from '../../components/Field'
import { RingsLoader } from '../../components/RingsLoader'
import { TiltCard } from '../../components/TiltCard'
import { useToast } from '../../components/Toast'
import { ApiError, billing, inr, type Billing, type BillingPlan, type PlanCode, type PlanFeature } from '../../lib/api'
import { cn } from '../../lib/cn'
import { InviteBrands } from './GrowthBits'

const FEATURE_LABEL: Record<PlanFeature, string> = {
  widget: 'Website widget and API keys',
  fitid: 'Fit ID for your shop',
  insights: 'Insights and returns by size',
  size_report: 'Size Report chart checks',
  plugins: 'WooCommerce and Shopify plugins',
}
const ALWAYS = ['Product pages and QR Trial Tags', 'Return desk with Fit Verified codes']

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const daysLeft = (iso: string) => Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000))

export function useBilling() {
  return useQuery({ queryKey: ['brand-billing'], queryFn: billing.get })
}

/** Where a gated Brand Hub tool says which plan it needs, with a way there. */
export function UpgradeNote({ error, what }: { error: unknown; what: string }) {
  const [, setParams] = useSearchParams()
  if (!(error instanceof ApiError) || error.code !== 'upgrade_required') return null
  const plan = error.fields.plan === 'growth' ? 'Growth' : 'Starter'
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} role="status" data-testid="upgrade-note"
      className="relative overflow-hidden rounded-[24px] bg-ink p-6 text-ivory">
      <div aria-hidden className="absolute -right-10 -top-10 size-40 rounded-full bg-marigold/25 blur-2xl" />
      <Lock className="relative size-6 text-marigold" aria-hidden />
      <p className="relative mt-3 font-display text-2xl">{what} come with the {plan} plan</p>
      <p className="relative mt-1 text-ivory/70">Your product pages, QR tags and widget keep working whatever plan you're on.</p>
      <button onClick={() => setParams({ tab: 'billing' })}
        className="relative mt-5 inline-flex min-h-12 items-center gap-2 rounded-full bg-marigold px-6 font-bold text-ink transition-transform hover:-translate-y-0.5 active:scale-95">
        See plans <ArrowUpRight className="size-4" aria-hidden />
      </button>
    </motion.div>
  )
}

/** A one-line banner at the top of the Brand Hub: trial ending, payment failed, paused, over the limit. */
export function PlanBanner() {
  const { data: b } = useBilling()
  const [, setParams] = useSearchParams()
  if (!b) return null
  const go = () => setParams({ tab: 'billing' })
  let tone = 'bg-ivory', icon = <Sparkles className="size-5 text-kumkum" aria-hidden />, text: string | null = null
  if (b.state === 'paused') {
    tone = 'bg-kumkum/10'; icon = <PauseCircle className="size-5 text-kumkum" aria-hidden />
    text = `Your brand is paused by FitVerse: ${b.pauseReason}. Shoppers can't see your pages. Write to support.`
  } else if (b.state === 'past_due') {
    tone = 'bg-marigold/20'; icon = <AlertTriangle className="size-5 text-kumkum" aria-hidden />
    text = 'Your last payment didn\'t go through. Razorpay will try again; your plan keeps working for a few days.'
  } else if (b.usage.over) {
    tone = 'bg-marigold/20'; icon = <AlertTriangle className="size-5 text-kumkum" aria-hidden />
    text = `You've used all ${b.usage.limit.toLocaleString('en-IN')} size checks this month. Shoppers still see sizes; a bigger plan covers more.`
  } else if (b.state === 'trial' && daysLeft(b.trialEndsAt) <= 5 && b.subscription !== 'authorized') {
    text = `Your Growth trial ends in ${daysLeft(b.trialEndsAt)} ${daysLeft(b.trialEndsAt) === 1 ? 'day' : 'days'}. Choose a plan to keep your tools.`
  }
  if (!text) return null
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} data-testid="plan-banner"
      className={cn('mt-5 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm font-semibold', tone)}>
      {icon}<span className="flex-1">{text}</span>
      {b.state !== 'paused' && <button onClick={go} className="min-h-10 rounded-full bg-ink px-4 font-bold text-ivory">Plan & billing</button>}
    </motion.div>
  )
}

/** Size checks used this period, as a ring that fills when it comes into view. */
function UsageRing({ used, limit }: { used: number; limit: number }) {
  const reduce = useReducedMotion()
  const share = limit ? Math.min(1, used / limit) : 1
  const over = used >= limit
  const R = 54, C = 2 * Math.PI * R
  const p = useMotionValue(reduce ? share : 0)
  const dash = useTransform(p, (v) => `${v * C} ${C}`)
  const n = useMotionValue(reduce ? used : 0)
  const shown = useTransform(n, (v) => Math.round(v).toLocaleString('en-IN'))
  useEffect(() => {
    if (reduce) { p.set(share); n.set(used); return }
    const a = animate(p, share, { duration: 1.1, ease: [0.22, 1, 0.36, 1] })
    const b = animate(n, used, { duration: 1.1, ease: [0.22, 1, 0.36, 1] })
    return () => { a.stop(); b.stop() }
  }, [share, used, reduce, p, n])
  return (
    <div className="relative size-40 shrink-0" role="img" aria-label={`${used} of ${limit} size checks used`}>
      <svg viewBox="0 0 128 128" className="size-full -rotate-90">
        <circle cx="64" cy="64" r={R} fill="none" stroke="rgb(245 239 230 / .14)" strokeWidth="12" />
        <motion.circle cx="64" cy="64" r={R} fill="none" strokeLinecap="round" strokeWidth="12"
          stroke={over ? 'var(--color-kumkum)' : 'var(--color-marigold)'} style={{ strokeDasharray: dash }} />
      </svg>
      <div className="absolute inset-0 grid place-content-center text-center">
        <motion.span className="font-display text-3xl tabular-nums" data-testid="usage-used">{shown}</motion.span>
        <span className="text-xs text-ivory/60">of {limit.toLocaleString('en-IN')}</span>
      </div>
    </div>
  )
}

const STATE_TEXT: Record<Billing['state'], string> = {
  trial: 'Free trial', active: 'Active', past_due: 'Payment due', cancelling: 'Ends soon', comp: 'On FitVerse', free: 'Free', paused: 'Paused',
}

function Status({ b }: { b: Billing }) {
  const name = b.plans.find((p) => p.code === b.plan)?.name ?? b.plan
  let line = ''
  if (b.state === 'trial') line = b.subscription === 'authorized'
    ? `Payment is set up. Your first charge for ${b.plans.find((p) => p.code === b.chosenPlan)?.name} is on ${day(b.trialEndsAt)}.`
    : `Every Growth tool, free until ${day(b.trialEndsAt)} (${daysLeft(b.trialEndsAt)} days left).`
  else if (b.state === 'active') line = b.scheduledPlan
    ? `Changes to ${b.plans.find((p) => p.code === b.scheduledPlan)?.name} on ${day(b.until)}.`
    : `Renews on ${day(b.until)}.`
  else if (b.state === 'cancelling') line = `Cancelled. Your tools work until ${day(b.until)}, then you're on Free.`
  else if (b.state === 'past_due') line = 'Razorpay is retrying your payment. Your tools keep working for a few days.'
  else if (b.state === 'comp') line = `Given by FitVerse until ${day(b.until)}. Nothing to pay.`
  else if (b.state === 'paused') line = `Paused: ${b.pauseReason}`
  else line = `${b.usage.limit} size checks a month. Upgrade for your website widget, Fit ID and insights.`
  return (
    <div className="relative overflow-hidden rounded-[28px] bg-ink p-6 text-ivory sm:p-8" data-testid="plan-status">
      <div aria-hidden className="absolute -left-16 -top-24 size-72 rounded-full bg-kumkum/30 blur-3xl" />
      <div className="relative flex flex-wrap items-center gap-8">
        <UsageRing used={b.usage.used} limit={b.usage.limit} />
        <div className="min-w-0 flex-1 basis-72">
          <span className={cn('inline-flex rounded-full px-3 py-1 text-xs font-bold uppercase tracking-[0.12em]',
            b.state === 'past_due' || b.state === 'paused' ? 'bg-kumkum text-ivory' : 'bg-marigold text-ink')}>{STATE_TEXT[b.state]}</span>
          <h3 className="mt-3 font-display text-4xl">{name} plan</h3>
          <p className="mt-2 max-w-xl text-ivory/75">{line}</p>
          <p className="mt-3 text-sm text-ivory/55">Size checks {day(b.usage.from)} to {day(b.usage.to)}: sizes suggested on your product pages, QR tags and widget, and Fit ID reads by your shop.</p>
          {b.subscription === 'pending' && b.paymentUrl && (
            <a href={b.paymentUrl} className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-full bg-marigold px-6 font-bold text-ink transition-transform hover:-translate-y-0.5">
              <CreditCard className="size-4" aria-hidden /> Finish setting up payment
            </a>
          )}
        </div>
      </div>
    </div>
  )
}

function PlanCard({ p, b, onChoose, busy }: { p: BillingPlan; b: Billing; onChoose: (c: PlanCode) => void; busy: boolean }) {
  const current = (b.state === 'active' || b.state === 'past_due') ? b.plan : b.subscription === 'authorized' ? b.chosenPlan : b.state === 'free' ? 'free' : null
  const isCurrent = current === p.code
  const scheduled = b.scheduledPlan === p.code
  const featured = p.code === 'growth'
  const label = b.state === 'trial' && b.subscription !== 'authorized' ? `Choose ${p.name}` : current && current !== 'free' ? `Switch to ${p.name}` : `Upgrade to ${p.name}`
  return (
    <TiltCard max={6} className={cn('flex flex-col p-6', featured ? 'bg-kumkum text-ivory' : 'bg-ivory')}>
      <div data-testid={`plan-${p.code}`} className="flex h-full flex-col">
        <div className="flex items-center justify-between">
          <h4 className="font-display text-3xl">{p.name}</h4>
          {featured && <span className="rounded-full bg-marigold px-3 py-1 text-xs font-bold text-ink">Most brands</span>}
        </div>
        <p className="mt-4"><span className="font-display text-5xl tabular-nums">{inr(p.price, false)}</span><span className={cn('ml-1', featured ? 'text-ivory/70' : 'text-muted')}>/month</span></p>
        <p className={cn('text-sm', featured ? 'text-ivory/70' : 'text-muted')}>
          {p.price === 0 ? 'Always free' : b.gstRate ? `+ ${b.gstRate}% GST = ${inr(p.priceWithGst)}` : 'No GST charged'}
        </p>
        <p className="mt-5 font-bold">{p.checks.toLocaleString('en-IN')} size checks a month</p>
        <ul className="mt-3 grid gap-2 text-sm">
          {[...ALWAYS, ...p.features.map((f) => FEATURE_LABEL[f])].map((f) => (
            <li key={f} className="flex gap-2"><Check className={cn('mt-0.5 size-4 shrink-0', featured ? 'text-marigold' : 'text-ideal')} aria-hidden />{f}</li>
          ))}
        </ul>
        <div className="mt-auto pt-6">
          {p.price === 0 ? (
            <p className={cn('text-sm font-bold', featured ? '' : 'text-muted')}>{isCurrent ? 'Your plan now' : 'Where you land if a paid plan ends'}</p>
          ) : isCurrent && !b.scheduledPlan ? (
            <p className="inline-flex min-h-12 items-center gap-2 font-bold"><Check className="size-5" aria-hidden /> Your plan</p>
          ) : scheduled ? (
            <p className="inline-flex min-h-12 items-center font-bold">Starts {day(b.until)}</p>
          ) : (
            featured ? (
              <button onClick={() => onChoose(p.code)} disabled={busy || !b.payments || b.state === 'paused'} aria-busy={busy || undefined}
                className="group relative w-full rounded-2xl bg-ink pb-[5px] text-ink disabled:cursor-not-allowed disabled:opacity-70">
                <span className="flex min-h-14 -translate-y-[5px] items-center justify-center gap-3 rounded-2xl bg-ivory px-6 text-[15px] font-bold transition-transform duration-150 ease-[var(--ease-spring)] group-hover:-translate-y-[7px] group-active:translate-y-0">
                  {busy ? <RingsLoader /> : label}
                </span>
              </button>
            ) : (
              <DepthButton onClick={() => onChoose(p.code)} busy={busy} disabled={!b.payments || b.state === 'paused'}>{label}</DepthButton>
            )
          )}
        </div>
      </div>
    </TiltCard>
  )
}

function Details({ b, onSaved }: { b: Billing; onSaved: (x: Billing) => void }) {
  const [f, setF] = useState({ legalName: b.details.legalName ?? '', gstin: b.details.gstin ?? '', stateCode: b.details.stateCode ?? '', address: b.details.address ?? '' })
  const [errs, setErrs] = useState<Record<string, string>>({})
  const toast = useToast()
  const save = useMutation({
    mutationFn: () => billing.details(f),
    onSuccess: (x) => { setErrs({}); onSaved(x); toast('Billing details saved') },
    onError: (e) => setErrs(e instanceof ApiError ? { ...e.fields, _: Object.keys(e.fields).length ? '' : e.message } : { _: 'Something went wrong.' }),
  })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => { setF({ ...f, [k]: e.target.value }); setErrs({ ...errs, [k]: '' }) }
  return (
    <form id="billing-details" onSubmit={(e) => { e.preventDefault(); save.mutate() }} noValidate className="grid gap-4 rounded-[28px] bg-ivory p-6">
      <div>
        <h3 className="text-2xl">Billing details</h3>
        <p className="mt-1 text-sm text-muted">These go on your GST invoice. Add your GSTIN to claim input tax credit.</p>
      </div>
      <Field label="Legal name of the business" name="legalName" value={f.legalName} onChange={set('legalName')} error={errs.legalName} />
      <Field label="GSTIN (optional)" name="gstin" value={f.gstin} onChange={(e) => { setF({ ...f, gstin: e.target.value.toUpperCase() }); setErrs({ ...errs, gstin: '' }) }} error={errs.gstin} maxLength={20} />
      <div>
        <label htmlFor="bill-state" className="mb-1.5 block text-sm font-bold">State (place of supply)</label>
        <select id="bill-state" name="stateCode" value={f.stateCode} onChange={set('stateCode')} aria-invalid={!!errs.stateCode || undefined}
          className={cn('min-h-14 w-full rounded-2xl border-2 bg-paper px-4 font-semibold outline-none focus:border-ink', errs.stateCode ? 'border-kumkum' : 'border-sand')}>
          <option value="">Choose your state</option>
          {b.states.map((s) => <option key={s.code} value={s.code}>{s.name}</option>)}
        </select>
        {errs.stateCode && <p className="mt-1 text-sm font-semibold text-kumkum-deep">{errs.stateCode}</p>}
      </div>
      <div>
        <label htmlFor="bill-address" className="mb-1.5 block text-sm font-bold">Billing address</label>
        <textarea id="bill-address" name="address" rows={3} value={f.address} onChange={set('address')} aria-invalid={!!errs.address || undefined}
          className={cn('w-full rounded-2xl border-2 bg-paper px-4 py-3 font-semibold outline-none focus:border-ink', errs.address ? 'border-kumkum' : 'border-sand')} />
        {errs.address && <p className="mt-1 text-sm font-semibold text-kumkum-deep">{errs.address}</p>}
      </div>
      {errs._ && <p className="text-sm font-semibold text-kumkum-deep">{errs._}</p>}
      <DepthButton type="submit" busy={save.isPending}>Save billing details</DepthButton>
    </form>
  )
}

export function BillingTab() {
  const qc = useQueryClient()
  const toast = useToast()
  const { data: b, isLoading } = useBilling()
  const [err, setErr] = useState('')
  const set = (x: Billing) => qc.setQueryData(['brand-billing'], x)
  const choose = useMutation({
    mutationFn: billing.subscribe,
    onSuccess: (r) => {
      set(r); setErr('')
      if (r.url) window.location.assign(r.url)                 // Razorpay's secure payment page
      else if (r.changeOn) toast(`Your plan changes on ${day(r.changeOn)}`)
    },
    onError: (e) => {
      const m = e instanceof ApiError ? e.message : 'Something went wrong.'
      setErr(m)
      if (e instanceof ApiError && e.code === 'details_needed') document.getElementById('billing-details')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    },
  })
  const cancel = useMutation({ mutationFn: billing.cancel, onSuccess: (x) => { set(x); toast('Your plan is cancelled') }, onError: (e) => setErr(e instanceof ApiError ? e.message : 'Something went wrong.') })
  if (isLoading || !b) return <RingsLoader label="Loading your plan" />
  const canCancel = ['pending', 'authorized', 'active', 'past_due'].includes(b.subscription) && !b.cancelAtPeriodEnd
  return (
    <div className="grid gap-8">
      <Status b={b} />
      {!b.payments && <p className="rounded-2xl bg-marigold/20 p-4 text-sm font-semibold">Online payment isn't switched on yet. Write to FitVerse to subscribe.</p>}
      {err && <p className="rounded-2xl bg-kumkum/10 p-4 text-sm font-semibold text-kumkum-deep" role="alert">{err}</p>}
      <div className="grid gap-5 md:grid-cols-3">
        {b.plans.map((p) => <PlanCard key={p.code} p={p} b={b} onChoose={(c) => choose.mutate(c)} busy={choose.isPending && choose.variables === p.code} />)}
      </div>
      <p className="-mt-3 text-sm text-muted">Paid securely through Razorpay (cards, UPI AutoPay, net banking). Cancel any time: your plan runs to the end of the month you've paid for.</p>
      <InviteBrands />
      <div className="grid gap-6 lg:grid-cols-2">
        <Details key={JSON.stringify(b.details)} b={b} onSaved={set} />
        <div className="grid content-start gap-4">
          <div className="rounded-[28px] bg-ivory p-6">
            <h3 className="flex items-center gap-2 text-2xl"><FileText className="size-5" aria-hidden /> Invoices</h3>
            {b.invoices.length === 0 ? <p className="mt-3 text-sm text-muted">Your GST invoices appear here after each payment, and we email you each one.</p> : (
              <ul className="mt-4 grid gap-2" data-testid="invoice-list">
                {b.invoices.map((i) => (
                  <li key={i.number}>
                    <Link to={`/brand/invoices/${i.number}`} className="flex items-center justify-between gap-3 rounded-2xl bg-paper px-4 py-3 transition-transform hover:-translate-y-0.5">
                      <span><span className="font-mono text-sm font-bold">{i.number}</span><span className="block text-xs text-muted">{day(i.issuedAt)}</span></span>
                      <span className="font-bold tabular-nums">{inr(i.total)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {canCancel && (
            <button onClick={() => { if (window.confirm(b.subscription === 'active' || b.subscription === 'past_due' ? 'Cancel your plan? It keeps working until the end of the month you have paid for.' : 'Stop this payment set-up? Nothing has been charged.')) cancel.mutate() }}
              className="justify-self-start rounded-full px-4 py-2 text-sm font-bold text-kumkum hover:bg-kumkum/10" data-testid="cancel-plan">
              {b.subscription === 'active' || b.subscription === 'past_due' ? 'Cancel my plan' : 'Stop payment set-up'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
