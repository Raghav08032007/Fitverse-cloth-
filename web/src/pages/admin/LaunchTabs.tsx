/**
 * Admin → Operations, Realism QA and Analytics (Phase 27). English only, like the rest of the console.
 *  - Operations: background jobs (dead letters with retry), cache, file storage, photo slots.
 *  - Realism QA: a checklist per release; every sample must pass before sign-off.
 *  - Analytics: returns before vs after FitVerse per brand, conversion with vs without a size check,
 *    size-advice accuracy by month, AI try-on GPU cost vs revenue.
 * Staff see counts and rates only, never a shopper's measurements or photos.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ExternalLink, RotateCcw, ShieldCheck, X } from 'lucide-react'
import { useState } from 'react'
import { DepthButton } from '../../components/buttons/DepthButton'
import { Field } from '../../components/Field'
import { RingsLoader } from '../../components/RingsLoader'
import { useToast } from '../../components/Toast'
import { ApiError, launchOps, type QaCheck, type QaRelease, type QaStatus, type Rate } from '../../lib/api'
import { cn } from '../../lib/cn'

const errText = (e: unknown) => (e instanceof ApiError ? Object.values(e.fields)[0] || e.message : 'Something went wrong.')
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
const pct = (x: number | null, digits = 1) => (x === null ? '—' : `${(x * 100).toFixed(digits)}%`)
const rupees = (x: number) => `₹${x.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })

function Card({ children, className, testid }: { children: React.ReactNode; className?: string; testid?: string }) {
  return (
    <motion.div whileHover={{ y: -3 }} data-testid={testid}
      className={cn('rounded-[22px] bg-ivory p-5 shadow-[0_6px_0_rgb(22_18_15/.12)]', className)}>{children}</motion.div>
  )
}

function Dot({ ok, label }: { ok: boolean | null; label: string }) {
  return (
    <li className="flex items-center gap-2">
      <span className={cn('size-2.5 rounded-full', ok === null ? 'bg-ink/30' : ok ? 'bg-ideal' : 'bg-kumkum')} aria-hidden />
      <span>{label}</span>
    </li>
  )
}

// ------------------------------------------------------------------ Operations

export function OpsTab() {
  const qc = useQueryClient()
  const toast = useToast()
  const { data: o, isLoading } = useQuery({ queryKey: ['admin-ops'], queryFn: launchOps.ops, refetchInterval: 20_000 })
  const retry = useMutation({
    mutationFn: launchOps.retryJob,
    onSuccess: () => { toast('Queued again'); qc.invalidateQueries({ queryKey: ['admin-ops'] }) },
    onError: (e) => toast(errText(e)),
  })
  if (isLoading || !o) return <RingsLoader label="Loading operations" />
  const c = o.jobs.counts
  const hitRate = o.cache.hits + o.cache.misses ? o.cache.hits / (o.cache.hits + o.cache.misses) : null
  return (
    <section className="grid gap-6" data-testid="admin-ops" aria-labelledby="ops-h">
      <h2 id="ops-h" className="text-3xl">Operations</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card><p className="text-xs font-bold uppercase tracking-[0.12em] text-muted">Waiting jobs</p>
          <p className="mt-2 font-display text-4xl tabular-nums">{c.queued + c.running}</p>
          <p className="mt-1 text-xs text-muted">Oldest waiting {o.jobs.oldestQueuedMinutes} min</p></Card>
        <Card className={c.dead ? 'bg-kumkum text-ivory' : ''} testid="ops-dead">
          <p className={cn('text-xs font-bold uppercase tracking-[0.12em]', c.dead ? 'text-ivory/75' : 'text-muted')}>Gave up (dead letters)</p>
          <p className="mt-2 font-display text-4xl tabular-nums">{c.dead}</p>
          <p className={cn('mt-1 text-xs', c.dead ? 'text-ivory/75' : 'text-muted')}>Tried 6 times over about 3 hours</p></Card>
        <Card><p className="text-xs font-bold uppercase tracking-[0.12em] text-muted">Cache</p>
          <p className="mt-2 font-display text-4xl tabular-nums">{pct(hitRate, 0)}</p>
          <p className="mt-1 text-xs text-muted">answered from cache · {o.cache.backend === 'redis' ? 'Redis' : 'in memory'}</p></Card>
        <Card><p className="text-xs font-bold uppercase tracking-[0.12em] text-muted">Services</p>
          <ul className="mt-3 grid gap-2 text-sm font-semibold">
            <Dot ok={o.cache.backend === 'redis' ? o.cache.up : null} label={o.cache.backend === 'redis' ? `Redis ${o.cache.up ? 'answering' : 'not answering'}` : 'Redis not set (in memory)'} />
            <Dot ok label={o.storage === 'r2' ? 'Files on Cloudflare R2' : 'Files on the server disk'} />
            <Dot ok={o.photoJobs.busy === 0} label={`${o.photoJobs.busy} photo jobs turned away`} />
          </ul></Card>
      </div>
      <div>
        <h3 className="text-xl">Jobs that gave up</h3>
        <p className="mt-1 text-sm text-muted">Who an email was for isn't shown. Fix the cause (for example the mail provider), then retry.</p>
        {o.jobs.dead.length === 0
          ? <p className="mt-4 rounded-2xl bg-ideal/10 p-4 font-semibold text-ink" data-testid="ops-no-dead">Nothing has failed. Every job went through.</p>
          : (
            <ul className="mt-4 grid gap-2">
              <AnimatePresence initial={false}>
                {o.jobs.dead.map((j) => (
                  <motion.li key={j.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40 }}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white p-4 ring-1 ring-ink/10" data-testid="ops-dead-job">
                    <div className="min-w-0">
                      <p className="font-bold">#{j.id} · {j.kind} · {j.attempts} tries · {when(j.createdAt)}</p>
                      <p className="mt-0.5 text-sm text-muted [overflow-wrap:anywhere]">{j.error}</p>
                    </div>
                    <DepthButton onClick={() => retry.mutate(j.id)} busy={retry.isPending && retry.variables === j.id} className="min-h-11">
                      <span className="inline-flex items-center gap-2"><RotateCcw className="size-4" aria-hidden /> Retry</span>
                    </DepthButton>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
      </div>
    </section>
  )
}

// ------------------------------------------------------------------ Realism QA

const AREA_LABEL: Record<string, string> = { tryon: 'Live try-on', sizes: 'Sizes on the body', accessories: 'Accessories', ai: 'AI try-on', place: 'Place (3D rooms)', ar: 'AR on phones' }

function CheckRow({ c, locked, onMark }: { c: QaCheck; locked: boolean; onMark: (s: QaStatus, note?: string) => Promise<unknown> }) {
  const [failing, setFailing] = useState(false)
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const tone = c.status === 'pass' ? 'ring-ideal/50 bg-ideal/5' : c.status === 'fail' ? 'ring-kumkum/50 bg-kumkum/5' : 'ring-ink/10 bg-white'
  return (
    <li className={cn('rounded-2xl p-4 ring-2 transition-colors', tone)} data-testid="qa-check" data-status={c.status}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <p className="font-bold">{c.item}</p>
          <p className="mt-1 text-sm text-muted">{c.how}</p>
          {c.link && <a href={c.link} target="_blank" rel="noreferrer" className="mt-1 inline-flex min-h-9 items-center gap-1 text-sm font-bold text-peacock hover:underline">Open sample <ExternalLink className="size-3.5" aria-hidden /></a>}
          {c.note && <p className="mt-1 text-sm font-semibold text-kumkum-deep">“{c.note}”</p>}
          {c.reviewedBy && <p className="mt-1 text-xs text-muted">{c.status === 'pass' ? 'Passed' : 'Failed'} by {c.reviewedBy} · {when(c.reviewedAt)}</p>}
        </div>
        {!locked && (
          <div className="flex gap-2">
            <button type="button" onClick={() => onMark('pass')} aria-pressed={c.status === 'pass'} data-testid="qa-pass"
              className={cn('inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-bold shadow-[0_4px_0_rgb(22_18_15/.18)] transition-transform active:translate-y-1 active:shadow-none',
                c.status === 'pass' ? 'bg-ideal text-ivory' : 'bg-white ring-1 ring-ink/15 hover:-translate-y-0.5')}>
              <Check className="size-4" aria-hidden /> Pass
            </button>
            <button type="button" onClick={() => setFailing((x) => !x)} aria-pressed={c.status === 'fail'} aria-expanded={failing} data-testid="qa-fail"
              className={cn('inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-bold shadow-[0_4px_0_rgb(22_18_15/.18)] transition-transform active:translate-y-1 active:shadow-none',
                c.status === 'fail' ? 'bg-kumkum text-ivory' : 'bg-white ring-1 ring-ink/15 hover:-translate-y-0.5')}>
              <X className="size-4" aria-hidden /> Fail
            </button>
          </div>
        )}
      </div>
      <AnimatePresence>
        {failing && !locked && (
          <motion.form initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden"
            onSubmit={async (e) => {
              e.preventDefault()
              setErr('')
              try { await onMark('fail', note); setFailing(false); setNote('') } catch (x) { setErr(errText(x)) }
            }}>
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start">
              <Field label="What was wrong?" name={`note-${c.id}`} value={note} onChange={(e) => { setNote(e.target.value); setErr('') }} error={err} />
              <DepthButton type="submit" className="min-h-12">Save fail</DepthButton>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </li>
  )
}

function Release({ r }: { r: QaRelease }) {
  const qc = useQueryClient()
  const toast = useToast()
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-qa'] })
  const mark = (id: number, status: QaStatus, note?: string) => launchOps.mark(id, status, note).then(refresh)
  const sign = useMutation({ mutationFn: () => launchOps.signOff(r.id), onSuccess: () => { toast('Release signed off'); refresh() }, onError: (e) => toast(errText(e)) })
  const total = r.checks.length
  const areas = [...new Set(r.checks.map((c) => c.area))]
  return (
    <article className="rounded-[28px] bg-ivory p-6 md:p-8" data-testid="qa-release" aria-label={`Release ${r.name}`}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h3 className="text-2xl">Release {r.name}</h3>
          <p className="mt-1 text-sm text-muted">Started by {r.createdBy} · {when(r.createdAt)}</p>
        </div>
        {r.signedOffAt
          ? <p className="inline-flex items-center gap-2 rounded-full bg-ideal px-4 py-2 font-bold text-ivory" data-testid="qa-signed"><ShieldCheck className="size-5" aria-hidden /> Signed off by {r.signedOffBy}</p>
          : <DepthButton onClick={() => sign.mutate()} busy={sign.isPending} disabled={!r.ready} data-testid="qa-sign-off">Sign off release</DepthButton>}
      </div>
      <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-ink/10" role="img" aria-label={`${r.counts.pass} passed, ${r.counts.fail} failed, ${r.counts.todo} to check, of ${total}`}>
        <motion.span className="h-full bg-ideal" initial={{ width: 0 }} animate={{ width: `${(r.counts.pass / total) * 100}%` }} />
        <motion.span className="h-full bg-kumkum" initial={{ width: 0 }} animate={{ width: `${(r.counts.fail / total) * 100}%` }} />
      </div>
      <p className="mt-2 text-sm font-semibold" data-testid="qa-counts">{r.counts.pass} passed · {r.counts.fail} failed · {r.counts.todo} to check</p>
      {areas.map((a) => (
        <div key={a} className="mt-6">
          <h4 className="text-sm font-bold uppercase tracking-[0.12em] text-muted">{AREA_LABEL[a] ?? a}</h4>
          <ul className="mt-2 grid gap-2">
            {r.checks.filter((c) => c.area === a).map((c) => (
              <CheckRow key={c.id} c={c} locked={!!r.signedOffAt} onMark={(s, n) => mark(c.id, s, n)} />
            ))}
          </ul>
        </div>
      ))}
    </article>
  )
}

export function QaTab() {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const { data, isLoading } = useQuery({ queryKey: ['admin-qa'], queryFn: launchOps.qa })
  const create = useMutation({
    mutationFn: () => launchOps.newRelease(name),
    onSuccess: () => { setName(''); qc.invalidateQueries({ queryKey: ['admin-qa'] }) },
    onError: (e) => setErr(errText(e)),
  })
  if (isLoading || !data) return <RingsLoader label="Loading checklist" />
  const [current, ...older] = data.releases
  return (
    <section className="grid gap-6" data-testid="admin-qa" aria-labelledby="qa-h">
      <div>
        <h2 id="qa-h" className="text-3xl">Realism QA</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted">Before each release, open every sample and mark it pass or fail. A release can be signed off only when every check has passed. {data.toursNote}</p>
      </div>
      <form className="grid max-w-xl gap-3 sm:grid-cols-[1fr_auto] sm:items-start" onSubmit={(e) => { e.preventDefault(); setErr(''); create.mutate() }}>
        <Field label="New release, e.g. 2027.01" name="release" value={name} onChange={(e) => { setName(e.target.value); setErr('') }} error={err} />
        <DepthButton type="submit" busy={create.isPending} className="min-h-12" data-testid="qa-new">Start checklist</DepthButton>
      </form>
      {current ? <Release r={current} /> : <p className="rounded-2xl bg-white p-5 text-muted ring-1 ring-ink/10">No releases yet. Start one above.</p>}
      {older.length > 0 && (
        <div>
          <h3 className="text-xl">Earlier releases</h3>
          <ul className="mt-2 grid gap-2">
            {older.map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-2 rounded-2xl bg-white p-4 ring-1 ring-ink/10">
                <span className="font-bold">{r.name}</span>
                <span className="text-sm text-muted">{r.signedOffAt ? `Signed off by ${r.signedOffBy} · ${when(r.signedOffAt)}` : `${r.counts.pass}/${r.checks.length} passed, not signed off`}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

// ------------------------------------------------------------------ Analytics

/** One rate with its 95% range, or the reason there is none. */
function RateCell({ r, min }: { r: Rate; min: number }) {
  if (r.rate === null) return <span className="text-muted">{r.items ? `${r.items} items (need ${min})` : 'no data'}</span>
  return (
    <span>
      <strong className="tabular-nums">{pct(r.rate)}</strong>
      <span className="ml-1 text-xs text-muted tabular-nums">({pct(r.low, 0)}–{pct(r.high, 0)}, {r.items} items)</span>
    </span>
  )
}

/** Single-series bars: one value per month, labelled; no second axis. */
function MonthBars({ rows, label, testid }: { rows: { month: string; value: number | null; text: string }[]; label: string; testid: string }) {
  const max = Math.max(...rows.map((r) => r.value ?? 0), 0) || 1
  return (
    <div data-testid={testid}>
      <div className="flex h-40 items-end gap-3" role="img" aria-label={`${label}: ${rows.map((r) => `${monthLabel(r.month)} ${r.text}`).join(', ')}`}>
        {rows.map((r) => (
          <div key={r.month} className="group relative flex h-full flex-1 flex-col items-center justify-end">
            <span className="mb-1 text-xs font-bold tabular-nums text-ink">{r.value === null ? '' : r.text}</span>
            <motion.span initial={{ height: 0 }} animate={{ height: r.value === null ? 2 : `${Math.max(2, (r.value / max) * 100)}%` }}
              transition={{ type: 'spring', stiffness: 160, damping: 22 }}
              className={cn('w-full max-w-12 rounded-t-[4px]', r.value === null ? 'bg-ink/15' : 'bg-peacock')} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-3 border-t border-ink/15 pt-1">
        {rows.map((r) => <span key={r.month} className="flex-1 text-center text-xs text-muted">{monthLabel(r.month)}</span>)}
      </div>
    </div>
  )
}

export function AnalyticsTab() {
  const { data: a, isLoading } = useQuery({ queryKey: ['admin-analytics'], queryFn: launchOps.analytics })
  const [table, setTable] = useState(false)
  if (isLoading || !a) return <RingsLoader label="Working out the numbers" />
  return (
    <section className="grid gap-8" data-testid="admin-analytics" aria-labelledby="an-h">
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <div className="min-w-0">
          <h2 id="an-h" className="text-3xl">Analytics</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">Rates show a 95% range; with fewer than {a.minItems} items a rate isn't shown. Shoppers who check sizes may already be keener to buy, so treat the conversion figure as a hint, not proof.</p>
        </div>
        <button type="button" onClick={() => setTable((x) => !x)} aria-pressed={table}
          className="relative min-h-11 justify-self-start rounded-full bg-white px-4 text-sm font-bold shadow-[0_4px_0_rgb(22_18_15/.15)] ring-1 ring-ink/15 transition-transform hover:-translate-y-0.5 active:translate-y-1 active:shadow-none">{table ? 'Show charts' : 'Show as tables'}</button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h3 className="text-xl">Size advice accuracy</h3>
          <p className="mt-1 text-sm text-muted">Items bought in the suggested size that came back too small, large, short or long. Lower is better.</p>
          <div className="mt-4">
            {table
              ? <table className="w-full text-sm"><thead><tr className="text-left text-muted"><th className="py-1">Month</th><th>Returned for size</th><th>Items</th></tr></thead>
                  <tbody>{a.accuracy.map((m) => <tr key={m.month} className="border-t border-ink/10"><td className="py-1">{monthLabel(m.month)}</td><td>{pct(m.sizeMissRate)}</td><td className="tabular-nums">{m.items}</td></tr>)}</tbody></table>
              : <MonthBars testid="chart-accuracy" label="Returned for size by month"
                  rows={a.accuracy.map((m) => ({ month: m.month, value: m.sizeMissRate, text: pct(m.sizeMissRate) }))} />}
          </div>
        </Card>
        <Card>
          <h3 className="text-xl">AI try-on: GPU cost vs revenue</h3>
          <p className="mt-1 text-sm text-muted">At {rupees(a.gpuCostPerTryOnInr)} per try-on. Bars show the GPU cost as a share of that month's revenue.</p>
          <div className="mt-4">
            {table
              ? <table className="w-full text-sm"><thead><tr className="text-left text-muted"><th className="py-1">Month</th><th>Try-ons</th><th>GPU cost</th><th>Revenue</th><th>Share</th></tr></thead>
                  <tbody>{a.gpu.map((m) => <tr key={m.month} className="border-t border-ink/10"><td className="py-1">{monthLabel(m.month)}</td><td className="tabular-nums">{m.aiTryOns}</td><td>{rupees(m.gpuCostInr)}</td><td>{rupees(m.revenueInr)}</td><td>{pct(m.costShare)}</td></tr>)}</tbody></table>
              : <MonthBars testid="chart-gpu" label="GPU cost as share of revenue by month"
                  rows={a.gpu.map((m) => ({ month: m.month, value: m.costShare, text: m.costShare === null ? (m.aiTryOns ? `${m.aiTryOns} try-ons` : '') : pct(m.costShare) }))} />}
          </div>
          <p className="mt-3 text-sm font-semibold">This month: {a.gpu.at(-1)!.aiTryOns.toLocaleString('en-IN')} try-ons, {rupees(a.gpu.at(-1)!.gpuCostInr)} GPU cost, {rupees(a.gpu.at(-1)!.revenueInr)} revenue.</p>
        </Card>
      </div>

      <div>
        <h3 className="text-xl">Brands</h3>
        <div className="mt-3 overflow-x-auto rounded-[22px] bg-ivory p-2">
          <table className="w-full min-w-[860px] text-sm" data-testid="brand-analytics">
            <thead><tr className="text-left text-xs uppercase tracking-[0.1em] text-muted">
              <th className="p-3">Brand</th><th className="p-3">Returns before FitVerse</th><th className="p-3">Returns since</th>
              <th className="p-3">Sized vs other orders</th><th className="p-3">Buy rate: checked / not (90 days)</th>
            </tr></thead>
            <tbody>
              {a.brands.map((b) => (
                <tr key={b.brand.id} className="border-t border-ink/10 align-top">
                  <td className="p-3 font-bold">{b.brand.name}<div className="text-xs font-normal text-muted">{b.since ? `since ${new Date(b.since).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}` : 'no size checks yet'}</div></td>
                  <td className="p-3"><RateCell r={b.returns.beforeFitVerse} min={a.minItems} /></td>
                  <td className="p-3"><RateCell r={b.returns.afterFitVerse} min={a.minItems} /></td>
                  <td className="p-3"><RateCell r={b.returns.sizedOrders} min={a.minItems} /><br /><RateCell r={b.returns.otherOrders} min={a.minItems} /></td>
                  <td className="p-3">
                    <strong className="tabular-nums">{pct(b.conversion90d.withCheck)}</strong> / <span className="tabular-nums">{pct(b.conversion90d.withoutCheck)}</span>
                    {b.conversion90d.uplift !== null && <div className={cn('text-xs font-bold', b.conversion90d.uplift >= 0 ? 'text-ideal' : 'text-kumkum-deep')}>{b.conversion90d.uplift >= 0 ? '+' : ''}{pct(b.conversion90d.uplift, 0)} with a size check</div>}
                  </td>
                </tr>
              ))}
              {a.brands.length === 0 && <tr><td colSpan={5} className="p-4 text-muted">No brands yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}
