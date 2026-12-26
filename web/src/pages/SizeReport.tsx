import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { BarChart3, Lock, ShieldCheck, Table2, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { RingsLoader } from '../components/RingsLoader'
import { sizeReport, type SizeReportGroup } from '../lib/api'
import { useMe } from '../lib/auth'
import { cn } from '../lib/cn'

// One series of magnitudes: a single hue. #b8780c passes the lightness band and 3:1 contrast on white
// (checked with the dataviz validator); plain marigold was 2.0:1.
const BAR = '#b8780c'
const MEDIAN_LABEL = { height: 'Height', chest: 'Chest', waist: 'Waist', hip: 'Hips' } as const

/** The share of people per size, as bars with labels, a hover tooltip and a table view. */
export function SizeBars({ g }: { g: SizeReportGroup }) {
  const [hover, setHover] = useState<string | null>(null)
  const max = Math.max(...g.sizes.map((s) => s.share), 1)
  return (
    <figure className="relative" aria-labelledby={`cap-${g.sizesOf}-${g.region ?? 'all'}`}>
      <figcaption id={`cap-${g.sizesOf}-${g.region ?? 'all'}`} className="sr-only">Share of people in each size, {g.label}, {g.regionLabel}</figcaption>
      <ul className="flex h-64 items-end gap-[2px] border-b border-ink/15" data-testid="report-bars">
        {g.sizes.map((s, i) => (
          <li key={s.size} className="relative flex h-full flex-1 flex-col items-center justify-end" data-size={s.size} data-share={s.share}
            onMouseEnter={() => setHover(s.size)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(s.size)} onBlur={() => setHover(null)} tabIndex={0}
            aria-label={`${s.size}: ${s.share}% of people`}>
            <span className="mb-1 text-sm font-bold tabular-nums text-ink">{s.share >= 1 ? `${Math.round(s.share)}%` : s.share > 0 ? '<1%' : ''}</span>
            <motion.span initial={{ height: 0 }} animate={{ height: `${(s.share / max) * 82}%` }} transition={{ delay: i * 0.05, type: 'spring', stiffness: 110, damping: 18 }}
              className={cn('w-full max-w-16 rounded-t-[4px] transition-opacity', hover && hover !== s.size && 'opacity-55')} style={{ background: BAR, minHeight: s.share > 0 ? 2 : 0 }} />
            <AnimatePresence>
              {hover === s.size && (
                <motion.span initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} role="tooltip"
                  className="pointer-events-none absolute bottom-full z-10 mb-2 w-max rounded-xl bg-ink px-3 py-2 text-sm text-ivory shadow-lg">
                  <b>{s.size}</b> · {s.share}% of {g.label.toLowerCase()} people{g.region ? ` in ${g.regionLabel}` : ''}
                </motion.span>
              )}
            </AnimatePresence>
          </li>
        ))}
      </ul>
      <ul className="mt-2 flex gap-[2px]" aria-hidden>{g.sizes.map((s) => <li key={s.size} className="flex-1 text-center text-sm font-bold text-muted">{s.size}</li>)}</ul>
    </figure>
  )
}

/** /size-report: the public India Size Report. */
export default function SizeReport() {
  const { data: me } = useMe()
  const q = useQuery({ queryKey: ['size-report'], queryFn: sizeReport.get })
  const [sizesOf, setSizesOf] = useState<'women' | 'men'>('women')
  const [region, setRegion] = useState<string | null>(null)
  const [table, setTable] = useState(false)
  const groups = useMemo(() => (q.data?.groups ?? []).filter((g) => g.sizesOf === sizesOf), [q.data, sizesOf])
  const g = groups.find((x) => x.region === region) ?? groups[0]
  const month = q.data ? new Date(`${q.data.month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : ''

  return (
    <section className="min-h-[100svh] bg-[radial-gradient(circle_at_15%_0%,#fff3dc,var(--color-paper)_45%)] pb-24 pt-[104px]">
      <div className="wrap max-w-5xl">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">India Size Report{month && ` · ${month}`}</p>
        <h1 className="mt-2 max-w-3xl text-5xl leading-[1.02]">What size is India, really?</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted">How the bodies of people who chose to be counted spread across sizes XS to 3XL, by region. For brands making size charts, and for anyone who's tired of "M" meaning something different in every shop.</p>

        {q.isLoading ? <div className="mt-16 grid place-items-center text-kumkum"><RingsLoader label="Loading the report" /></div> : (
          <>
            <div className="mt-8 flex flex-wrap items-center gap-2" role="tablist" aria-label="Size charts">
              {(['women', 'men'] as const).map((s) => (
                <button key={s} role="tab" aria-selected={sizesOf === s} onClick={() => { setSizesOf(s); setRegion(null) }}
                  className={cn('relative min-h-12 rounded-full px-5 font-bold', sizesOf === s ? 'text-ivory' : 'bg-white text-ink')}>
                  {sizesOf === s && <motion.span layoutId="sr-tab" className="absolute inset-0 rounded-full bg-ink" />}
                  <span className="relative">{s === 'women' ? "Women's sizes" : "Men's sizes"}</span>
                </button>
              ))}
            </div>

            {!g ? (
              <div className="mt-8 rounded-[32px] border-2 border-dashed border-ink/15 bg-white/60 p-10 text-center" data-testid="report-empty">
                <Users className="mx-auto size-10 text-kumkum" aria-hidden />
                <p className="mt-3 text-lg font-semibold">Not enough people yet.</p>
                <p className="mt-1 text-muted">A group is shown once about {q.data?.minGroup ?? 50} people are in it, so no one can be picked out.</p>
              </div>
            ) : (
              <motion.div key={`${sizesOf}-${g.region}`} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}
                className="mt-6 rounded-[32px] bg-white p-6 shadow-[0_24px_50px_-30px_rgb(22_18_15/.55)] md:p-8" data-testid="report-card">
                <div className="flex flex-wrap gap-2" aria-label="Region">
                  {groups.map((x) => (
                    <button key={x.region ?? 'all'} type="button" aria-pressed={x.region === g.region} onClick={() => setRegion(x.region)}
                      className={cn('min-h-11 rounded-full px-4 text-sm font-bold', x.region === g.region ? 'bg-marigold text-ink' : 'bg-paper')}>{x.regionLabel}</button>
                  ))}
                </div>
                <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <h2 className="font-display text-3xl">{g.label}, {g.regionLabel}</h2>
                    <p className="text-sm text-muted">About {g.people.toLocaleString('en-IN')} people · share in each size of FitVerse's standard chart</p>
                  </div>
                  <button type="button" onClick={() => setTable((t) => !t)} aria-pressed={table} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink/5 px-4 text-sm font-bold">
                    {table ? <><BarChart3 className="size-4" aria-hidden /> Show as chart</> : <><Table2 className="size-4" aria-hidden /> Show as table</>}
                  </button>
                </div>
                <div className="mt-6">
                  {table ? (
                    <table className="w-full text-left text-sm" data-testid="report-table">
                      <thead><tr className="text-muted"><th className="py-2">Size</th><th className="py-2 text-right">Share of people</th><th className="py-2 text-right">Standard body (chest / waist / hips, cm)</th></tr></thead>
                      <tbody>{g.sizes.map((s) => { const st = q.data!.standardSizes.find((x) => x.size === s.size); return <tr key={s.size} className="border-t border-ink/5"><td className="py-2 font-bold">{s.size}</td><td className="py-2 text-right tabular-nums">{s.share}%</td><td className="py-2 text-right tabular-nums text-muted">{st ? `${st.chest} / ${st.waist} / ${st.hip}` : ''}</td></tr> })}</tbody>
                    </table>
                  ) : <SizeBars g={g} />}
                </div>
                {Object.keys(g.median).length > 0 ? (
                  <dl className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="report-medians">
                    {(['height', 'chest', 'waist', 'hip'] as const).filter((k) => g.median[k] != null).map((k) => (
                      <div key={k} className="rounded-2xl bg-paper p-4"><dt className="text-xs font-bold uppercase tracking-wide text-muted">Typical {MEDIAN_LABEL[k].toLowerCase()}</dt><dd className="mt-1 font-display text-3xl tabular-nums">{g.median[k]} <span className="text-base text-muted">cm</span></dd></div>
                    ))}
                  </dl>
                ) : <p className="mt-6 text-sm text-muted">Typical measurements appear once about {q.data!.minMedian} people are in this group.</p>}
              </motion.div>
            )}

            <div className="mt-10 grid gap-4 md:grid-cols-3">
              <div className="rounded-[24px] bg-white/70 p-5"><Users className="size-6 text-kumkum" aria-hidden /><p className="mt-2 font-bold">Only people who said yes</p><p className="text-sm text-muted">Counted only if they opted in from My Fit ID. Leaving removes them from the next report.</p></div>
              <div className="rounded-[24px] bg-white/70 p-5"><Lock className="size-6 text-kumkum" aria-hidden /><p className="mt-2 font-bold">No one can be picked out</p><p className="text-sm text-muted">Groups of fewer than about {q.data?.minGroup ?? 50} people are hidden, and every figure has a little random noise (differential privacy, ε = {q.data?.epsilon ?? 1}), fixed for the month.</p></div>
              <div className="rounded-[24px] bg-white/70 p-5"><ShieldCheck className="size-6 text-kumkum" aria-hidden /><p className="mt-2 font-bold">Sizes, not people</p><p className="text-sm text-muted">Sizes are on FitVerse's standard body chart (nearest by chest and waist). Typical figures are noisy medians, rounded to the cm.</p></div>
            </div>
            <p className="mt-8 text-center">
              {me ? <Link to="/studio/fit-id#size-report" className="inline-flex min-h-12 items-center rounded-2xl bg-kumkum px-6 font-bold text-ivory shadow-[0_5px_0_var(--color-kumkum-deep)] active:translate-y-1 active:shadow-none">Add my sizes to the report</Link>
                : <Link to="/join" className="inline-flex min-h-12 items-center rounded-2xl bg-kumkum px-6 font-bold text-ivory shadow-[0_5px_0_var(--color-kumkum-deep)]">Measure yourself and be counted</Link>}
            </p>
          </>
        )}
      </div>
    </section>
  )
}
