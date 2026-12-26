import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion, useReducedMotion } from 'motion/react'
import { BrainCircuit, History, Languages, RefreshCw } from 'lucide-react'
import { RingsLoader } from '../../components/RingsLoader'
import { useToast } from '../../components/Toast'
import { ApiError, learning, type LearnedFit, type LearningPage } from '../../lib/api'
import { cn } from '../../lib/cn'

const SPAN = 4 // the scale runs from -4 cm to +4 cm
const cmText = (n: number) => `${n < 0 ? '−' : n > 0 ? '+' : ''}${Math.abs(n).toFixed(1)}`

function Switch({ on, onClick, label, testid, busy }: { on: boolean; onClick: () => void; label: React.ReactNode; testid?: string; busy?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={onClick} disabled={busy} data-testid={testid}
      className="inline-flex min-h-12 items-center gap-3 rounded-full bg-white px-4 text-left font-bold ring-1 ring-ink/10 disabled:opacity-60">
      {label}
      <span className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors', on ? 'bg-ideal' : 'bg-ink/25')}>
        <motion.span layout className={cn('absolute top-0.5 size-5 rounded-full bg-white shadow', on ? 'right-0.5' : 'left-0.5')} />
      </span>
    </button>
  )
}

function zonesText(z: LearnedFit['zones']) { return z === 'round' ? 'chest, waist and hips' : 'sleeves and leg length' }
function words(cm: number, zones: LearnedFit['zones']) {
  const a = Math.abs(cm)
  if (zones === 'round') return `about ${a} cm ${cm < 0 ? 'smaller' : 'bigger'}`
  return `about ${a} cm ${cm < 0 ? 'shorter' : 'longer'}`
}

/** One axis, -4…+4 cm: the 95% range as a band, the estimate as a dot, what's applied as a tick. */
function Scale({ r }: { r: LearnedFit }) {
  const reduce = useReducedMotion()
  const x = (cm: number) => `${((Math.max(-SPAN, Math.min(SPAN, cm)) + SPAN) / (2 * SPAN)) * 100}%`
  const lo = Math.max(-SPAN, r.low), hi = Math.min(SPAN, r.high)
  const small = r.zones === 'round' ? 'Smaller than chart' : 'Shorter'
  const big = r.zones === 'round' ? 'Bigger' : 'Longer'
  return (
    <div className="mt-4" role="img" aria-label={`Estimate ${cmText(r.estimate)} cm, 95% range ${cmText(r.low)} to ${cmText(r.high)} cm; advice allows for ${cmText(r.applied)} cm.`}>
      <div className="relative h-10">
        <div className="absolute inset-x-0 top-1/2 h-[2px] -translate-y-1/2 rounded bg-ink/12" />
        {[-4, -2, 0, 2, 4].map((t) => (
          <span key={t} className={cn('absolute top-1/2 w-px -translate-y-1/2', t === 0 ? 'h-6 bg-ink/40' : 'h-3 bg-ink/15')} style={{ left: x(t) }} />
        ))}
        <motion.div className="absolute top-1/2 h-3 -translate-y-1/2 rounded-full bg-peacock/25"
          initial={reduce ? false : { opacity: 0, scaleX: 0.3 }} animate={{ opacity: 1, scaleX: 1 }} transition={{ duration: 0.6 }}
          style={{ left: x(lo), width: `calc(${x(hi)} - ${x(lo)})` }} />
        <motion.span className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink ring-2 ring-white"
          initial={reduce ? false : { left: x(0) }} animate={{ left: x(r.estimate) }} transition={{ type: 'spring', stiffness: 120, damping: 16 }} />
        {r.applied !== 0 && !r.optedOut && (
          <span className="absolute top-0 h-full w-[3px] -translate-x-1/2 rounded bg-kumkum" style={{ left: x(r.applied) }} title={`Allowed for: ${r.applied} cm`} />
        )}
      </div>
      <div className="flex justify-between text-xs font-semibold text-muted tabular-nums">
        <span>{small} · −4 cm</span><span>as the chart says</span><span>+4 cm · {big}</span>
      </div>
    </div>
  )
}

function Row({ r, onOptOut, busy }: { r: LearnedFit; onOptOut: (off: boolean) => void; busy: boolean }) {
  const name = r.productName ?? `All ${r.categoryLabel.toLowerCase()}s`
  const changed = r.applied !== 0
  return (
    <li className="rounded-[24px] bg-white p-5 ring-1 ring-ink/8" data-testid="learned-row">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted">{r.categoryLabel} · {zonesText(r.zones)}</p>
          <p className="mt-0.5 text-lg font-bold">{name}</p>
        </div>
        {changed && <Switch on={!r.optedOut} busy={busy} onClick={() => onOptOut(!r.optedOut)} label={<span className="text-sm">Allow for it</span>} testid="use-learned" />}
      </div>
      <p className="mt-2 font-semibold" data-testid="learned-verdict">
        {changed ? (r.optedOut ? <>Fits {words(r.applied, r.zones)} than the chart says. <span className="text-kumkum-deep">You've turned this off, so advice follows the chart.</span></>
          : <>Fits {words(r.applied, r.zones)} than the chart says. <span className="text-peacock">Size advice now allows for it.</span></>)
          : r.items < 30 ? <>Watching: too few sized orders with a known outcome yet.</>
            : r.low <= 0 && r.high >= 0 ? <>Fits as the chart says. Nothing to change.</>
              : <>Maybe {words(r.estimate, r.zones)}, but too small a difference to change advice.</>}
      </p>
      <Scale r={r} />
      <p className="mt-2 text-sm text-muted">
        Learned from {r.items.toLocaleString('en-IN')} items bought in the size FitVerse suggested: {r.smaller} came back too {r.zones === 'round' ? 'small' : 'short'},
        {' '}{r.bigger} too {r.zones === 'round' ? 'big' : 'long'}. 95% range: {cmText(r.low)} to {cmText(r.high)} cm.
      </p>
    </li>
  )
}

/** Results tab: what FitVerse learned from this brand's returns, and the brand's say over it. */
export function FitLearning() {
  const toast = useToast()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['fit-learning'], queryFn: learning.get })
  const done = (d: LearningPage) => qc.setQueryData(['fit-learning'], d)
  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : "That didn't work.")
  const run = useMutation({ mutationFn: learning.run, onSuccess: (d) => { done(d); toast('Checked your latest returns') }, onError: fail })
  const settings = useMutation({ mutationFn: learning.settings, onSuccess: done, onError: fail })
  const optout = useMutation({ mutationFn: learning.optout, onSuccess: done, onError: fail })
  if (q.isLoading) return <div className="text-kumkum"><RingsLoader label="Loading" /></div>
  if (!q.data) return null
  const d = q.data
  const history = d.changes.filter((c) => c.until)

  return (
    <section className="rounded-[32px] bg-ivory p-6 sm:p-8" data-testid="fit-learning">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <h3 className="flex items-center gap-2.5 text-2xl"><BrainCircuit className="size-6 text-peacock" aria-hidden /> Size advice that learns</h3>
          <p className="mt-1 text-muted">
            When shoppers who took our suggested size send it back as too small or too big far more often than usual, your garments
            fit differently from your size chart. FitVerse then allows for it in every size check, and keeps checking every day.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Switch on={d.enabled} busy={settings.isPending} onClick={() => settings.mutate({ enabled: !d.enabled })} label="Learn from my returns" testid="learning-switch" />
          <button type="button" onClick={() => run.mutate()} disabled={run.isPending}
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 font-bold text-ivory shadow-[0_5px_0_#000] transition-transform active:translate-y-1 active:shadow-none disabled:opacity-60" data-testid="learn-now">
            <RefreshCw className={cn('size-4', run.isPending && 'animate-spin')} aria-hidden /> Check now
          </button>
        </div>
      </div>

      {d.current.length === 0 ? (
        <p className="mt-6 rounded-[24px] border-2 border-dashed border-ink/12 p-5 text-muted" data-testid="learning-empty">
          Nothing to learn from yet. It starts once about {d.minItems} items bought in the suggested size have come in, with the reason for any return:
          the refund reason in WooCommerce, <code className="rounded bg-white px-1">reason</code> in the returns API, or a <code className="rounded bg-white px-1">return_reason</code> column in your CSV.
        </p>
      ) : (
        <ul className={cn('mt-6 grid gap-4', d.current.length > 1 && 'lg:grid-cols-2', !d.enabled && 'opacity-60')}>
          {d.current.map((r) => (
            <Row key={`${r.category}-${r.productId ?? 0}-${r.zones}`} r={r} busy={optout.isPending}
              onOptOut={(off) => optout.mutate({ category: r.category, productId: r.productId, zones: r.zones, off })} />
          ))}
        </ul>
      )}
      {!d.enabled && <p className="mt-3 text-sm font-semibold text-kumkum-deep">Learning is off: size advice follows your charts exactly.</p>}

      {history.length > 0 && (
        <details className="mt-6">
          <summary className="flex cursor-pointer items-center gap-2 font-bold"><History className="size-4" aria-hidden /> Earlier changes</summary>
          <ul className="mt-3 space-y-1 text-sm text-muted">
            {history.map((c) => (
              <li key={`${c.since}-${c.category}-${c.productId}-${c.zones}`}>
                {new Date(c.since).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} to {new Date(c.until!).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}:
                {' '}{c.productName ?? c.categoryLabel}, {c.applied === 0 ? 'as the chart' : words(c.applied, c.zones)}
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-ink/8 pt-5 print:hidden">
        <Switch on={d.sizeReference} busy={settings.isPending} onClick={() => settings.mutate({ sizeReference: !d.sizeReference })}
          label={<span className="inline-flex items-center gap-2"><Languages className="size-4" aria-hidden /> Shoppers can use our sizes in the Size Translator</span>} testid="reference-switch" />
        <p className="max-w-xl text-sm text-muted">So a shopper who knows their size with you can find it at other brands. Only your name, garment kinds and size labels are shown.</p>
      </div>
    </section>
  )
}
