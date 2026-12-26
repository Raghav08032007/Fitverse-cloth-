import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react'
import { Activity, BarChart3, Building2, ClipboardCheck, EyeOff, Gift, IndianRupee, Languages, LifeBuoy, ListChecks, Megaphone, RotateCcw, Ruler, Search, Server, Shield, Tags } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { DepthButton } from '../components/buttons/DepthButton'
import { Field } from '../components/Field'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { admin, ApiError, growth, inr, type AdminAccount, type AdminDemo, type AdminBrandDetail, type AdminPlan, type PlanCode, type PlanState } from '../lib/api'
import { useMe } from '../lib/auth'
import { BrandChartsTab } from './admin/BrandChartsTab'
import { WordingTab } from './admin/WordingTab'
import { AnalyticsTab, OpsTab, QaTab } from './admin/LaunchTabs'
import { cn } from '../lib/cn'

const TABS = [
  { id: 'health', label: 'Health & numbers', icon: Activity },
  { id: 'ops', label: 'Operations', icon: Server },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'qa', label: 'Realism QA', icon: ClipboardCheck },
  { id: 'brands', label: 'Brands & billing', icon: Building2 },
  { id: 'demos', label: 'Demos & referrals', icon: Megaphone },
  { id: 'plans', label: 'Plans', icon: Tags },
  { id: 'charts', label: 'Brand size charts', icon: Ruler },
  { id: 'wording', label: 'Wording', icon: Languages },
  { id: 'moderation', label: 'Moderation', icon: EyeOff },
  { id: 'support', label: 'Support lookup', icon: LifeBuoy },
  { id: 'audit', label: 'Audit log', icon: ListChecks },
] as const
type Tab = (typeof TABS)[number]['id']

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const errText = (e: unknown) => (e instanceof ApiError ? Object.values(e.fields)[0] || e.message : 'Something went wrong.')

const STATE_TONE: Record<PlanState, string> = {
  active: 'bg-ideal/15 text-ideal', trial: 'bg-marigold/25 text-ink', comp: 'bg-sky-100 text-sky-800', cancelling: 'bg-sand text-ink',
  past_due: 'bg-kumkum/15 text-kumkum-deep', paused: 'bg-ink text-ivory', free: 'bg-ink/5 text-ink/70',
}
function StateChip({ s }: { s: PlanState }) {
  return <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold', STATE_TONE[s])}>{s.replace('_', ' ')}</span>
}

/** A big number that counts up once. */
function Count({ value, money }: { value: number; money?: boolean }) {
  const reduce = useReducedMotion()
  const v = useMotionValue(reduce ? value : 0)
  const text = useTransform(v, (x) => (money ? inr(Math.round(x), false) : Math.round(x).toLocaleString('en-IN')))
  useEffect(() => { if (reduce) { v.set(value); return } const a = animate(v, value, { duration: 0.9, ease: [0.22, 1, 0.36, 1] }); return () => a.stop() }, [value, reduce, v])
  return <motion.span className="tabular-nums">{text}</motion.span>
}

function Tile({ label, value, money, note, warn }: { label: string; value: number; money?: boolean; note?: string; warn?: boolean }) {
  return (
    <motion.div whileHover={{ y: -4, rotateX: 4 }} style={{ transformPerspective: 700 }}
      className={cn('rounded-[22px] p-5 shadow-[0_6px_0_rgb(22_18_15/.12)]', warn && value > 0 ? 'bg-kumkum text-ivory' : 'bg-ivory')}>
      <p className={cn('text-xs font-bold uppercase tracking-[0.12em]', warn && value > 0 ? 'text-ivory/75' : 'text-muted')}>{label}</p>
      <p className="mt-2 font-display text-4xl"><Count value={value} money={money} /></p>
      {note && <p className={cn('mt-1 text-xs', warn && value > 0 ? 'text-ivory/75' : 'text-muted')}>{note}</p>}
    </motion.div>
  )
}

function Health() {
  const { data: o, isLoading } = useQuery({ queryKey: ['admin-overview'], queryFn: admin.overview, refetchInterval: 30_000 })
  if (isLoading || !o) return <RingsLoader label="Loading numbers" />
  const jobs = o.photoJobs
  return (
    <div className="grid gap-8" data-testid="admin-health">
      <div>
        <h3 className="text-2xl">Money</h3>
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="Monthly recurring" value={o.money.mrr} money note="Before GST, paying brands" />
          <Tile label="Invoiced this month" value={o.money.thisMonth} money note={`${inr(o.money.thisMonthWithGst, false)} with GST`} />
          <Tile label="Paying brands" value={o.brands.paying} note={`${o.brands.trials} on trial`} />
          <Tile label="Failed payments" value={o.money.failedPayments30} warn note={`Last 30 days · ${o.brands.pastDue} brands past due`} />
        </div>
      </div>
      <div>
        <h3 className="text-2xl">People and brands</h3>
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="Accounts" value={o.users.total} note={`${o.users.new7} new this week · ${o.users.new30} this month`} />
          <Tile label="Measured" value={o.users.measured} note="Have a fit profile" />
          <Tile label="Brands" value={o.brands.total} note={`${o.brands.active30} active in 30 days · ${o.brands.paused} paused`} />
          <Tile label="Size checks" value={o.sizeChecks30} note="Last 30 days, all brands" />
        </div>
      </div>
      <div>
        <h3 className="text-2xl">Winning brands</h3>
        <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="New demo requests" value={o.growth.newDemos} warn note="Waiting for a call" />
          <Tile label="Demo requests" value={o.growth.demos30} note="Last 30 days" />
          <Tile label="Brands by invite" value={o.growth.referred} note="Joined with a referral link" />
          <Tile label="Refunds owed" value={o.growth.refundsOwed} warn note="Referral rewards to pay back" />
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <div className="rounded-[22px] bg-ink p-5 text-ivory">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-ivory/60">Photo jobs now</p>
          <div className="mt-3 flex items-end gap-2" role="img" aria-label={`${jobs.running} of ${jobs.capacity} photo slots in use, ${jobs.waiting} waiting`}>
            {Array.from({ length: jobs.capacity }, (_, i) => (
              <motion.span key={i} initial={{ height: 8 }} animate={{ height: i < jobs.running ? 48 : 14 }}
                className={cn('w-8 rounded-lg', i < jobs.running ? 'bg-marigold' : 'bg-ivory/15')} />
            ))}
          </div>
          <p className="mt-3 text-sm text-ivory/75">{jobs.running} of {jobs.capacity} in use · {jobs.waiting} waiting · {jobs.busy} turned away since start</p>
        </div>
        <Tile label="Designs to review" value={o.moderation.openReports} warn note="Reported and still showing" />
        <div className="rounded-[22px] bg-ivory p-5">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted">Services</p>
          <ul className="mt-3 grid gap-2 text-sm font-semibold">
            <li className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-ideal" /> Database answering</li>
            <li className="flex items-center gap-2"><span className={cn('size-2.5 rounded-full', o.payments ? 'bg-ideal' : 'bg-kumkum')} /> Online payments {o.payments ? 'on' : 'off'}</li>
            <li className="flex items-center gap-2"><span className="size-2.5 rounded-full bg-ideal" /> Size Report: {o.sizeReport.optedIn.toLocaleString('en-IN')} people opted in</li>
          </ul>
        </div>
      </div>
    </div>
  )
}

function BrandPanel({ id, onClose }: { id: number; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const { data } = useQuery({ queryKey: ['admin-brand', id], queryFn: () => admin.brand(id) })
  const [days, setDays] = useState('14')
  const [plan, setPlan] = useState<PlanCode>('growth')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const done = (msg: string) => (r: { brand: AdminBrandDetail }) => {
    qc.setQueryData(['admin-brand', id], r); qc.invalidateQueries({ queryKey: ['admin-brands'] }); setErr(''); setNote(''); toast(msg)
  }
  const fail = (e: unknown) => setErr(errText(e))
  const trial = useMutation({ mutationFn: () => admin.trial(id, Number(days), note), onSuccess: done('Trial extended'), onError: fail })
  const credit = useMutation({ mutationFn: () => admin.credit(id, Number(days), plan, note), onSuccess: done('Credit given'), onError: fail })
  const pause = useMutation({ mutationFn: (p: boolean) => admin.pause(id, p, note), onSuccess: done('Saved'), onError: fail })
  const b = data?.brand
  if (!b) return <div className="rounded-[24px] bg-ivory p-6"><RingsLoader label="Loading brand" /></div>
  return (
    <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="rounded-[24px] bg-ivory p-6" data-testid="admin-brand">
      <div className="flex items-start justify-between gap-3">
        <div><h3 className="font-display text-3xl">{b.name}</h3><p className="text-sm text-muted">{b.owner} · since {day(b.createdAt)}</p></div>
        <button onClick={onClose} className="min-h-10 rounded-full px-3 text-sm font-bold hover:bg-sand">Close</button>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2"><StateChip s={b.state} /><span className="text-sm font-bold">{b.plan}</span>{b.until && <span className="text-sm text-muted">until {day(b.until)}</span>}</div>
      <p className="mt-2 text-sm">Size checks: <b>{b.usage.used.toLocaleString('en-IN')}</b> of {b.usage.limit.toLocaleString('en-IN')} ({day(b.usage.from)} – {day(b.usage.to)})</p>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Legal name</dt><dd>{b.billing.legalName ?? '—'}</dd>
        <dt className="text-muted">GSTIN</dt><dd className="font-mono">{b.billing.gstin ?? '—'}</dd>
        <dt className="text-muted">State</dt><dd>{b.billing.state || '—'}</dd>
        <dt className="text-muted">Trial ends</dt><dd>{day(b.billing.trialEndsAt)}</dd>
        <dt className="text-muted">Credit</dt><dd>{b.billing.compUntil ? `${b.billing.compPlan} until ${day(b.billing.compUntil)}` : '—'}</dd>
        <dt className="text-muted">Razorpay</dt><dd className="font-mono text-xs">{b.billing.razorpay ?? '—'} ({b.subscription})</dd>
      </dl>

      <div className="mt-6 grid gap-3 rounded-2xl bg-paper p-4">
        <p className="font-bold">Change this brand</p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Days" name="days" type="number" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} />
          <div>
            <label htmlFor="credit-plan" className="sr-only">Plan for credit</label>
            <select id="credit-plan" value={plan} onChange={(e) => setPlan(e.target.value as PlanCode)} className="min-h-16 w-full rounded-2xl border-2 border-sand bg-paper px-4 font-semibold">
              <option value="growth">Growth</option><option value="starter">Starter</option>
            </select>
          </div>
        </div>
        <Field label="Why (kept in the audit log; the brand sees a pause reason)" name="note" value={note} onChange={(e) => { setNote(e.target.value); setErr('') }} error={err} />
        <div className="grid gap-2 sm:grid-cols-3">
          <button onClick={() => trial.mutate()} disabled={trial.isPending} className="min-h-12 rounded-2xl bg-marigold font-bold text-ink shadow-[0_4px_0_#b77a12] transition-transform active:translate-y-1 active:shadow-none" data-testid="extend-trial">Extend trial</button>
          <button onClick={() => credit.mutate()} disabled={credit.isPending} className="min-h-12 rounded-2xl bg-ideal font-bold text-white shadow-[0_4px_0_#1f6e4a] transition-transform active:translate-y-1 active:shadow-none" data-testid="give-credit">Give free time</button>
          {b.paused
            ? <button onClick={() => pause.mutate(false)} className="min-h-12 rounded-2xl bg-ink font-bold text-ivory shadow-[0_4px_0_#000] transition-transform active:translate-y-1 active:shadow-none" data-testid="unpause">Unpause</button>
            : <button onClick={() => { if (window.confirm(`Pause ${b.name}? Shoppers won't see its pages until you unpause.`)) pause.mutate(true) }} className="min-h-12 rounded-2xl bg-kumkum font-bold text-ivory shadow-[0_4px_0_#7d2512] transition-transform active:translate-y-1 active:shadow-none" data-testid="pause">Pause brand</button>}
        </div>
      </div>

      <p className="mt-4 text-sm"><Gift className="mr-1 inline size-4 text-kumkum" aria-hidden />
        {b.referral.referredBy ? <>Invited by <b>{b.referral.referredBy}</b>. </> : null}Brought <b>{b.referral.brought}</b> {b.referral.brought === 1 ? 'brand' : 'brands'}{b.referral.code ? <> with code <span className="font-mono">{b.referral.code}</span></> : null}.</p>
      <h4 className="mt-6 font-bold">Invoices</h4>
      {b.invoices.length === 0 ? <p className="text-sm text-muted">None yet.</p> : (
        <ul className="mt-2 grid gap-1 text-sm">{b.invoices.map((i) => (
          <li key={i.number}><Link to={`/brand/invoices/${i.number}`} className="flex justify-between rounded-xl px-2 py-1.5 hover:bg-sand"><span className="font-mono">{i.number}</span><span className="tabular-nums">{inr(i.total)}</span></Link></li>
        ))}</ul>
      )}
      <h4 className="mt-5 font-bold">Razorpay events</h4>
      {b.events.length === 0 ? <p className="text-sm text-muted">None yet.</p> : (
        <ul className="mt-2 grid gap-1 text-xs">{b.events.map((e, i) => <li key={i} className="flex justify-between gap-2"><span className="font-mono">{e.kind}</span><span className="text-muted">{when(e.at)}</span></li>)}</ul>
      )}
    </motion.div>
  )
}

function Brands() {
  const [q, setQ] = useState('')
  const [state, setState] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const { data, isLoading } = useQuery({ queryKey: ['admin-brands', q, state], queryFn: () => admin.brands(q, state) })
  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
      <div>
        <div className="flex flex-wrap gap-3">
          <label className="relative flex-1">
            <span className="sr-only">Search brands</span>
            <Search className="absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Brand name or owner email" className="min-h-12 w-full rounded-full border-2 border-sand bg-paper pl-11 pr-4 font-semibold outline-none focus:border-ink" />
          </label>
          <select aria-label="Filter by state" value={state} onChange={(e) => setState(e.target.value)} className="min-h-12 rounded-full border-2 border-sand bg-paper px-4 font-semibold">
            <option value="">Every state</option>
            {(['trial', 'active', 'past_due', 'cancelling', 'comp', 'free', 'paused'] as PlanState[]).map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
          </select>
        </div>
        {isLoading ? <RingsLoader label="Loading brands" /> : (
          <div className="mt-4 overflow-x-auto rounded-[24px] bg-ivory">
            <table className="w-full text-sm" data-testid="admin-brands">
              <thead><tr className="text-left text-xs uppercase tracking-[0.1em] text-muted"><th className="p-3">Brand</th><th className="p-3">Owner</th><th className="p-3">Plan</th><th className="p-3">Since</th></tr></thead>
              <tbody>{data?.brands.map((b) => (
                <tr key={b.id} onClick={() => setOpen(b.id)} className={cn('cursor-pointer border-t border-ink/8 hover:bg-sand/60', open === b.id && 'bg-sand')}>
                  <td className="p-3 font-bold"><button className="text-left" onClick={() => setOpen(b.id)}>{b.name}</button></td>
                  <td className="p-3 text-muted">{b.owner}</td>
                  <td className="p-3"><StateChip s={b.state} /> <span className="ml-1 font-semibold">{b.plan}</span></td>
                  <td className="p-3 text-muted">{day(b.createdAt)}</td>
                </tr>
              ))}</tbody>
            </table>
            {data?.brands.length === 0 && <p className="p-4 text-sm text-muted">No brands match.</p>}
          </div>
        )}
      </div>
      <div>{open ? <BrandPanel key={open} id={open} onClose={() => setOpen(null)} /> : <p className="rounded-[24px] border-2 border-dashed border-sand p-6 text-muted">Choose a brand to see its plan, invoices and Razorpay events.</p>}</div>
    </div>
  )
}

function PlanRow({ p }: { p: AdminPlan }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [f, setF] = useState({ name: p.name, priceInr: String(p.priceInr), checks: String(p.checks), active: p.active })
  const [err, setErr] = useState('')
  const save = useMutation({
    mutationFn: () => admin.savePlan(p.code, { name: f.name, priceInr: Number(f.priceInr), checks: Number(f.checks), active: f.active }),
    onSuccess: (r) => { qc.setQueryData(['admin-plans'], r); setErr(''); toast(`${f.name} saved`) },
    onError: (e) => setErr(errText(e)),
  })
  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate() }} className="grid gap-3 rounded-[24px] bg-ivory p-5" data-testid={`admin-plan-${p.code}`}>
      <p className="font-mono text-xs font-bold uppercase text-muted">{p.code}</p>
      <Field label="Name" name={`name-${p.code}`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <Field label="Price per month, ₹ before GST (whole rupees)" name={`price-${p.code}`} type="number" min={0} step={1} value={f.priceInr} onChange={(e) => setF({ ...f, priceInr: e.target.value })} disabled={p.code === 'free'} />
      <Field label="Size checks a month" name={`checks-${p.code}`} type="number" min={0} value={f.checks} onChange={(e) => setF({ ...f, checks: e.target.value })} />
      <p className="text-xs text-muted">Includes: {p.features.length ? p.features.join(', ') : 'product pages, QR tags, return desk'}</p>
      {p.code !== 'free' && <label className="flex min-h-11 items-center gap-2 text-sm font-bold"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} className="size-5 accent-kumkum" /> Offered to brands</label>}
      {err && <p className="text-sm font-semibold text-kumkum-deep">{err}</p>}
      <DepthButton type="submit" busy={save.isPending}>Save {p.name}</DepthButton>
    </form>
  )
}

function Plans() {
  const { data } = useQuery({ queryKey: ['admin-plans'], queryFn: admin.plans })
  const inv = useQuery({ queryKey: ['admin-invoices'], queryFn: admin.invoices })
  if (!data) return <RingsLoader label="Loading plans" />
  return (
    <div className="grid gap-8">
      <p className="max-w-2xl text-muted">A new price applies to new subscriptions. Brands already paying keep their price until they change plan (Razorpay keeps each subscription's amount).</p>
      <div className="grid gap-4 md:grid-cols-3">{data.plans.map((p) => <PlanRow key={`${p.code}-${p.priceInr}-${p.checks}-${p.active}`} p={p} />)}</div>
      <div>
        <h3 className="flex items-center gap-2 text-2xl"><IndianRupee className="size-5" aria-hidden /> Recent invoices</h3>
        <div className="mt-3 overflow-x-auto rounded-[24px] bg-ivory">
          <table className="w-full text-sm tabular-nums">
            <thead><tr className="text-left text-xs uppercase tracking-[0.1em] text-muted"><th className="p-3">Number</th><th className="p-3">Brand</th><th className="p-3">Date</th><th className="p-3 text-right">Taxable</th><th className="p-3 text-right">GST</th><th className="p-3 text-right">Total</th></tr></thead>
            <tbody>{inv.data?.invoices.map((i) => (
              <tr key={i.number} className="border-t border-ink/8"><td className="p-3"><Link to={`/brand/invoices/${i.number}`} className="font-mono font-bold underline decoration-marigold">{i.number}</Link></td><td className="p-3">{i.brand}</td><td className="p-3 text-muted">{day(i.issuedAt)}</td><td className="p-3 text-right">{inr(i.taxable)}</td><td className="p-3 text-right">{inr(i.gst)}</td><td className="p-3 text-right font-bold">{inr(i.total)}</td></tr>
            ))}</tbody>
          </table>
          {inv.data?.invoices.length === 0 && <p className="p-4 text-sm text-muted">No invoices yet.</p>}
        </div>
      </div>
    </div>
  )
}

function HideButton({ hidden, onToggle, testid }: { hidden: boolean; onToggle: () => void; testid?: string }) {
  return (
    <button onClick={onToggle} data-testid={testid}
      className={cn('inline-flex min-h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-bold transition-transform active:scale-95', hidden ? 'bg-ideal/15 text-ideal' : 'bg-kumkum/10 text-kumkum-deep')}>
      {hidden ? <><RotateCcw className="size-4" aria-hidden /> Restore</> : <><EyeOff className="size-4" aria-hidden /> Hide</>}
    </button>
  )
}

function Moderation() {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['admin-moderation'], queryFn: admin.moderation })
  const mod = useMutation({
    mutationFn: (a: { kind: 'design' | 'tailor' | 'listing'; id: number; hidden: boolean }) => admin.moderate(a.kind, a.id, a.hidden),
    onSuccess: (r) => qc.setQueryData(['admin-moderation'], r),
  })
  if (!data) return <RingsLoader label="Loading" />
  return (
    <div className="grid gap-8 lg:grid-cols-3">
      <div>
        <h3 className="text-2xl">Reported designs</h3>
        <p className="text-sm text-muted">Designs hide themselves after 3 reports. Check them here.</p>
        <ul className="mt-3 grid gap-2" data-testid="mod-designs">{data.designs.length === 0 ? <li className="text-sm text-muted">Nothing reported.</li> : data.designs.map((d) => (
          <li key={d.id} className={cn('flex items-center justify-between gap-2 rounded-2xl bg-ivory p-3', d.hidden && 'opacity-60')}>
            <div className="min-w-0"><p className="truncate font-bold">{d.name}</p><p className="text-xs text-muted">{d.reports} {d.reports === 1 ? 'report' : 'reports'}: {d.reasons.join(', ')}</p></div>
            <HideButton hidden={d.hidden} onToggle={() => mod.mutate({ kind: 'design', id: d.id, hidden: !d.hidden })} />
          </li>
        ))}</ul>
      </div>
      <div>
        <h3 className="text-2xl">Tailors</h3>
        <ul className="mt-3 grid gap-2" data-testid="mod-tailors">{data.tailors.map((t) => (
          <li key={t.id} className={cn('flex items-center justify-between gap-2 rounded-2xl bg-ivory p-3', t.hidden && 'opacity-60')}>
            <div className="min-w-0"><p className="truncate font-bold">{t.name}</p><p className="text-xs text-muted">{t.city} · joined {day(t.createdAt)}</p></div>
            <HideButton hidden={t.hidden} onToggle={() => mod.mutate({ kind: 'tailor', id: t.id, hidden: !t.hidden })} testid={`mod-tailor-${t.slug}`} />
          </li>
        ))}</ul>
      </div>
      <div>
        <h3 className="text-2xl">Creator Shop listings</h3>
        <ul className="mt-3 grid gap-2">{data.listings.length === 0 ? <li className="text-sm text-muted">No listings.</li> : data.listings.map((x) => (
          <li key={x.id} className={cn('flex items-center justify-between gap-2 rounded-2xl bg-ivory p-3', x.hidden && 'opacity-60')}>
            <div className="min-w-0"><p className="truncate font-bold">{x.design}</p><p className="text-xs text-muted">{inr(x.priceInr * 100, false)}{x.active ? '' : ' · unlisted by creator'}</p></div>
            <HideButton hidden={x.hidden} onToggle={() => mod.mutate({ kind: 'listing', id: x.id, hidden: !x.hidden })} />
          </li>
        ))}</ul>
      </div>
    </div>
  )
}

function Support() {
  const toast = useToast()
  const [email, setEmail] = useState('')
  const [acc, setAcc] = useState<AdminAccount | null | undefined>(undefined)
  const [err, setErr] = useState('')
  const look = useMutation({ mutationFn: () => admin.lookup(email), onSuccess: (r) => { setAcc(r.account); setErr('') }, onError: (e) => setErr(errText(e)) })
  const out = useMutation({ mutationFn: (id: number) => admin.signOut(id), onSuccess: (r) => { setAcc(r.account); toast('Signed out everywhere') } })
  const reset = useMutation({ mutationFn: (id: number) => admin.resetEmail(id), onSuccess: () => toast('Reset link sent') })
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
      <div>
        <p className="flex items-start gap-2 rounded-2xl bg-ink p-4 text-sm text-ivory"><Shield className="mt-0.5 size-4 shrink-0 text-marigold" aria-hidden />
          You see account facts only: never measurements, photos, wardrobe pictures or messages. Every look-up is logged with your name.</p>
        <form onSubmit={(e) => { e.preventDefault(); look.mutate() }} className="mt-4 grid gap-3">
          <Field label="Their email" name="support-email" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setErr('') }} error={err} />
          <DepthButton type="submit" busy={look.isPending}>Look up</DepthButton>
        </form>
      </div>
      <div>
        {acc === null && <p className="rounded-[24px] bg-ivory p-6 text-muted">No FitVerse account uses that email.</p>}
        {acc && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="rounded-[24px] bg-ivory p-6" data-testid="support-account">
            <h3 className="font-display text-3xl">{acc.name}</h3>
            <p className="text-sm text-muted">{acc.email} · joined {day(acc.createdAt)}{acc.isAdmin ? ' · staff' : ''}</p>
            <ul className="mt-4 grid grid-cols-2 gap-2 text-sm">
              <li className="rounded-xl bg-paper p-3"><b>{acc.has.measurements ? 'Yes' : 'No'}</b><br /><span className="text-muted">fit profile</span></li>
              <li className="rounded-xl bg-paper p-3"><b>{acc.has.wardrobeItems}</b><br /><span className="text-muted">wardrobe items</span></li>
              <li className="rounded-xl bg-paper p-3"><b>{acc.has.designs}</b><br /><span className="text-muted">designs</span></li>
              <li className="rounded-xl bg-paper p-3"><b>{acc.has.orders}</b><br /><span className="text-muted">tailor orders</span></li>
            </ul>
            <p className="mt-3 text-sm">{acc.brand ? <>Owns brand <b>{acc.brand.name}</b>. </> : null}{acc.tailor ? <>Runs <b>{acc.tailor.name}</b>{acc.tailor.hidden ? ' (hidden)' : ''}. </> : null}{acc.has.sizeReport ? 'In the Size Report.' : ''}</p>
            <div className="mt-5 grid gap-2 sm:grid-cols-2">
              <button onClick={() => reset.mutate(acc.id)} disabled={reset.isPending} className="min-h-12 rounded-2xl bg-marigold font-bold text-ink shadow-[0_4px_0_#b77a12] active:translate-y-1 active:shadow-none" data-testid="support-reset">Send password reset</button>
              <button onClick={() => { if (window.confirm(`Sign ${acc.name} out on every device?`)) out.mutate(acc.id) }} className="min-h-12 rounded-2xl bg-ink font-bold text-ivory shadow-[0_4px_0_#000] active:translate-y-1 active:shadow-none" data-testid="support-signout">Sign out everywhere</button>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  )
}

function Audit() {
  const { data } = useQuery({ queryKey: ['admin-audit'], queryFn: admin.audit })
  if (!data) return <RingsLoader label="Loading" />
  return (
    <div className="overflow-x-auto rounded-[24px] bg-ivory">
      <table className="w-full text-sm" data-testid="admin-audit">
        <thead><tr className="text-left text-xs uppercase tracking-[0.1em] text-muted"><th className="p-3">When</th><th className="p-3">Who</th><th className="p-3">What</th><th className="p-3">On</th><th className="p-3">Note</th></tr></thead>
        <tbody>{data.actions.map((a, i) => (
          <tr key={i} className="border-t border-ink/8"><td className="whitespace-nowrap p-3 text-muted">{when(a.at)}</td><td className="p-3">{a.admin}</td><td className="p-3 font-mono font-bold">{a.action}</td><td className="p-3 font-mono">{a.target ?? '—'}</td><td className="p-3">{a.detail ?? ''}</td></tr>
        ))}</tbody>
      </table>
    </div>
  )
}

const DEMO_TONE: Record<AdminDemo['status'], string> = { new: 'bg-kumkum text-ivory', contacted: 'bg-marigold text-ink', won: 'bg-ideal text-white', lost: 'bg-ink/10 text-ink' }

function DemoCard({ d }: { d: AdminDemo }) {
  const qc = useQueryClient()
  const [note, setNote] = useState(d.note ?? '')
  const save = useMutation({
    mutationFn: (status: AdminDemo['status']) => growth.updateDemo(d.id, status, note),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-demos'] }); qc.invalidateQueries({ queryKey: ['admin-overview'] }) },
  })
  return (
    <li className="rounded-[22px] bg-ivory p-5" data-testid={`demo-${d.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-2xl">{d.company}</p>
          <p className="text-sm text-muted">{d.name} · <a href={`mailto:${d.email}`} className="underline">{d.email}</a>{d.phone && <> · <a href={`tel:${d.phone}`} className="underline">{d.phone}</a></>}</p>
        </div>
        <span className={cn('rounded-full px-3 py-1 text-xs font-bold', DEMO_TONE[d.status])}>{d.status}</span>
      </div>
      <p className="mt-2 text-sm">{[d.city, d.catalogue && `${d.catalogue} products`, d.sells && `sells ${d.sells === 'both' ? 'in shop and online' : d.sells === 'shop' ? 'in a shop' : 'online'}`, d.website].filter(Boolean).join(' · ')}</p>
      {d.message && <p className="mt-2 rounded-xl bg-paper p-3 text-sm">{d.message}</p>}
      <p className="mt-2 text-xs text-muted">{when(d.createdAt)}{d.ref ? ` · invite code ${d.ref}` : ''}{d.handledBy ? ` · last by ${d.handledBy}` : ''}</p>
      <label className="mt-3 block"><span className="sr-only">Note</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Note (e.g. call on Monday)" className="min-h-11 w-full rounded-xl border-2 border-sand bg-paper px-3 text-sm font-semibold outline-none focus:border-ink" /></label>
      <div className="mt-3 flex flex-wrap gap-2">
        {(['contacted', 'won', 'lost'] as const).map((st) => (
          <button key={st} onClick={() => save.mutate(st)} disabled={save.isPending} data-testid={`demo-${d.id}-${st}`}
            className={cn('min-h-10 rounded-xl px-4 text-sm font-bold shadow-[0_3px_0_rgb(22_18_15/.25)] transition-transform active:translate-y-0.5 active:shadow-none', DEMO_TONE[st])}>
            {st === 'contacted' ? 'Mark contacted' : st === 'won' ? 'Won' : 'Lost'}
          </button>
        ))}
      </div>
    </li>
  )
}

function Demos() {
  const qc = useQueryClient()
  const [status, setStatus] = useState('')
  const { data } = useQuery({ queryKey: ['admin-demos', status], queryFn: () => growth.adminDemos(status) })
  const rw = useQuery({ queryKey: ['admin-rewards'], queryFn: growth.adminRewards })
  const settle = useMutation({ mutationFn: growth.settleReward, onSuccess: (r) => { qc.setQueryData(['admin-rewards'], r); qc.invalidateQueries({ queryKey: ['admin-overview'] }) } })
  return (
    <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-2xl">Demo requests</h3>
          <select aria-label="Filter demo requests" value={status} onChange={(e) => setStatus(e.target.value)} className="min-h-11 rounded-full border-2 border-sand bg-paper px-4 font-semibold">
            <option value="">All</option><option value="new">New</option><option value="contacted">Contacted</option><option value="won">Won</option><option value="lost">Lost</option>
          </select>
        </div>
        {!data ? <RingsLoader label="Loading" /> : data.demos.length === 0 ? <p className="mt-4 text-muted">No requests.</p> : (
          <ul className="mt-4 grid gap-3" data-testid="admin-demos">{data.demos.map((d) => <DemoCard key={`${d.id}-${d.status}`} d={d} />)}</ul>
        )}
      </div>
      <div>
        <h3 className="text-2xl">Referral rewards</h3>
        <p className="mt-1 text-sm text-muted">Brands not paying get Growth time automatically. For paying brands, refund one month's payment in the Razorpay dashboard (your accountant issues the credit note), then mark it here.</p>
        <ul className="mt-4 grid gap-2" data-testid="admin-rewards">
          {rw.data?.rewards.length === 0 && <li className="text-sm text-muted">None yet.</li>}
          {rw.data?.rewards.map((r) => (
            <li key={r.id} className={cn('rounded-2xl p-4', r.settled ? 'bg-ivory/60' : 'bg-marigold/25')}>
              <p className="font-bold">{r.referrer} <span className="font-normal text-muted">brought</span> {r.brand}</p>
              <p className="text-sm">{r.kind === 'free_time' ? `${r.days} days of Growth given automatically` : r.settled ? `Refunded (${r.settledBy}, ${day(r.settledAt)})` : 'One month to refund'}</p>
              {!r.settled && (
                <button onClick={() => { if (window.confirm(`Have you refunded one month to ${r.referrer} in Razorpay?`)) settle.mutate(r.id) }}
                  className="mt-2 min-h-10 rounded-xl bg-ink px-4 text-sm font-bold text-ivory shadow-[0_3px_0_#000] active:translate-y-0.5 active:shadow-none" data-testid={`settle-${r.id}`}>Mark refunded</button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** FitVerse staff console. Not linked for anyone else, and the server answers 404 to non-staff. */
export default function Admin() {
  const { data: me, isLoading } = useMe()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'health'
  if (isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading" /></div>
  if (!me?.isAdmin) return <Navigate to="/studio" replace />
  return (
    <section className="min-h-[100svh] pb-24 pt-[104px]">
      <div className="wrap">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">FitVerse staff</p>
        <h1 className="mt-1 text-[clamp(2.2rem,4.6vw,3.6rem)] leading-[1.03]">Admin console</h1>
        <div role="tablist" aria-label="Admin console" className="mt-6 flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setParams({ tab: t.id })}
              className={cn('relative inline-flex min-h-12 items-center gap-2 rounded-full px-5 font-bold transition-colors', tab === t.id ? 'text-ivory' : 'bg-ivory text-ink hover:bg-sand')}>
              {tab === t.id && <motion.span layoutId="admin-tab" className="absolute inset-0 rounded-full bg-ink" />}
              <t.icon className="relative size-4" aria-hidden /><span className="relative">{t.label}</span>
            </button>
          ))}
        </div>
        <div className="mt-8" role="tabpanel">
          {tab === 'health' && <Health />}
          {tab === 'ops' && <OpsTab />}
          {tab === 'analytics' && <AnalyticsTab />}
          {tab === 'qa' && <QaTab />}
          {tab === 'brands' && <Brands />}
          {tab === 'demos' && <Demos />}
          {tab === 'plans' && <Plans />}
          {tab === 'charts' && <BrandChartsTab />}
          {tab === 'wording' && <WordingTab />}
          {tab === 'moderation' && <Moderation />}
          {tab === 'support' && <Support />}
          {tab === 'audit' && <Audit />}
        </div>
      </div>
    </section>
  )
}
