import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { AlertTriangle, CheckCircle2, ClipboardPaste, ExternalLink, Pencil, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { DepthButton } from '../../components/buttons/DepthButton'
import { useToast } from '../../components/Toast'
import { ApiError, brandCharts, type AdminChart, type Audience, type ChartInput, type ChartRow } from '../../lib/api'
import { cn } from '../../lib/cn'

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—')
const errText = (e: unknown) => (e instanceof ApiError ? Object.values(e.fields)[0] || e.message : 'Something went wrong.')
const today = () => new Date().toISOString().slice(0, 10)
/** Headings FitVerse sizes by (the server's list of names for chest, waist, hips, shoulder, sleeve and inseam). */
const SIZED_BY = /^(best for |to fit )?(body )?(chest|bust|waist|hips?|seat|shoulders?|across shoulder|sleeve( length)?|inseam|inside leg|inner leg)(\s*\((cm|in|inches)\))?$/i
const ZONE_LABEL: Record<string, string> = { chest: 'Chest / bust', waist: 'Waist', hip: 'Hips', shoulder: 'Shoulder', sleeve: 'Sleeve', inseam: 'Inseam' }

/** A table copied from a web page (tabs between cells) or typed with | or two spaces. First row: headings, first column: size. */
function parsePasted(text: string): { columns: string[]; rows: ChartRow[] } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (lines.length < 2) return { columns: [], rows: [] }
  const cells = (l: string) => (l.includes('\t') ? l.split('\t') : l.split(/\s*\|\s*|\s{2,}/)).map((c) => c.trim()).filter((c, i, a) => c || (i > 0 && i < a.length - 1))
  const head = cells(lines[0])
  const columns = head.slice(1)
  const rows = lines.slice(1).map((l) => {
    const c = cells(l)
    const row: ChartRow = { label: c[0] ?? '' }
    columns.forEach((col, i) => { row[col] = c[i + 1] ?? '' })
    return row
  })
  return { columns, rows }
}

type Draft = Omit<ChartInput, 'rows'> & { columns: string[]; rows: ChartRow[] }

const EMPTY: Draft = {
  brandName: '', brandWebsite: '', title: '', category: 'kurti', audience: 'women', measure: 'body', unit: 'in', flat: false,
  columns: ['Bust', 'Waist', 'Hips'], rows: [{ label: '' }, { label: '' }], fitNote: '', sourceUrl: '', copiedOn: today(), status: 'draft',
}

function fromChart(c: AdminChart): Draft {
  const columns = [...new Set(c.rows.flatMap((r) => Object.keys(r).filter((k) => k !== 'label')))]
  return {
    brandName: c.brand, brandWebsite: c.brandWebsite ?? '', title: c.title, category: c.category, audience: c.audience, measure: c.measure,
    unit: c.unit, flat: c.flat, columns, rows: c.rows, fitNote: c.fitNote ?? '', sourceUrl: c.source, copiedOn: c.copiedOn.slice(0, 10), status: c.status,
  }
}

const input = 'min-h-11 w-full rounded-xl border border-ink/15 bg-white px-3 text-sm font-medium'

function Editor({ chart, categories, onClose }: { chart: AdminChart | null; categories: { category: string; label: string }[]; onClose: () => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const [d, setD] = useState<Draft>(() => (chart ? fromChart(chart) : EMPTY))
  const [paste, setPaste] = useState('')
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))
  const rows = useMemo(() => d.rows.filter((r) => r.label.trim()), [d.rows])

  // live check: what FitVerse reads from the chart, in cm, and anything that looks wrong
  const [check, setCheck] = useState<{ cm: Record<string, number | string>[]; problems: string[]; warnings: string[] } | null>(null)
  useEffect(() => {
    const id = setTimeout(() => {
      brandCharts.check({ rows, unit: d.unit, measure: d.measure, flat: d.flat, category: d.category }).then(setCheck).catch(() => setCheck(null))
    }, 300)
    return () => clearTimeout(id)
  }, [rows, d.unit, d.measure, d.flat, d.category])

  const save = useMutation({
    mutationFn: (status: 'draft' | 'live') => {
      const body: ChartInput = { ...d, status, rows, brandWebsite: d.brandWebsite || null, fitNote: d.fitNote || null, copiedOn: `${d.copiedOn}T00:00:00Z` }
      delete (body as Partial<Draft>).columns
      return chart ? brandCharts.update(chart.id, body) : brandCharts.create(body)
    },
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['admin-charts'] }); toast(r.chart.status === 'live' ? 'Saved and live for shoppers' : 'Saved as a draft'); onClose() },
    onError: (e) => toast(errText(e)),
  })

  function usePaste() {
    const p = parsePasted(paste)
    if (!p.rows.length) { toast('Paste the whole table: a heading row, then one row per size.'); return }
    setD((x) => ({ ...x, columns: p.columns, rows: p.rows }))
    setPaste('')
  }
  const used = new Set(Object.keys(check?.cm[0] ?? {}).filter((k) => k !== 'label'))
  const ready = d.brandName.trim().length >= 2 && d.title.trim().length >= 2 && /^https?:\/\/\S+\.\S+/.test(d.sourceUrl) && rows.length >= 2 && !check?.problems.length

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}
      className="rounded-[28px] bg-ivory p-5 shadow-[0_24px_40px_-28px_rgb(22_18_15/.6)] ring-1 ring-ink/10 sm:p-7" data-testid="chart-editor">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-2xl">{chart ? `Edit ${chart.brand} · ${chart.title}` : 'Add a brand’s size chart'}</h3>
          <p className="mt-1 max-w-2xl text-sm text-muted">Copy it exactly as the brand prints it on its own website: same sizes, same numbers, same unit. Never fill a gap from memory or another site.</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close" className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-sand"><X className="size-5" aria-hidden /></button>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="grid gap-1 text-sm font-bold">Brand<input className={input} value={d.brandName} onChange={(e) => set('brandName', e.target.value)} placeholder="Biba" /></label>
        <label className="grid gap-1 text-sm font-bold">Brand website<input className={input} value={d.brandWebsite ?? ''} onChange={(e) => set('brandWebsite', e.target.value)} placeholder="https://www.biba.in" /></label>
        <label className="grid gap-1 text-sm font-bold">Chart name shoppers see<input className={input} value={d.title} onChange={(e) => set('title', e.target.value)} placeholder="Women's kurtas" /></label>
        <label className="grid gap-1 text-sm font-bold">Size it as
          <select className={input} value={d.category} onChange={(e) => set('category', e.target.value)}>
            {categories.map((c) => <option key={c.category} value={c.category}>{c.label}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-bold">For
          <select className={input} value={d.audience} onChange={(e) => set('audience', e.target.value as Audience)}>
            <option value="women">Women</option><option value="men">Men</option><option value="all">Everyone</option>
          </select>
        </label>
        <label className="grid gap-1 text-sm font-bold">Copied on<input type="date" className={input} value={d.copiedOn} max={today()} onChange={(e) => set('copiedOn', e.target.value)} /></label>
        <label className="grid gap-1 text-sm font-bold sm:col-span-2 lg:col-span-3">Page the chart is on (the brand’s own site)
          <input className={input} value={d.sourceUrl} onChange={(e) => set('sourceUrl', e.target.value)} placeholder="https://www.biba.in/size-guide" data-testid="chart-source-url" />
        </label>
      </div>

      <div className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
        <fieldset><legend className="text-sm font-bold">The chart gives</legend>
          <div className="mt-1.5 flex gap-2">
            {(['body', 'garment'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={d.measure === m} onClick={() => set('measure', m)}
                className={cn('min-h-11 rounded-xl px-4 text-sm font-bold', d.measure === m ? 'bg-ink text-ivory' : 'bg-white ring-1 ring-ink/12')}>
                {m === 'body' ? 'Body measurements (“to fit bust”)' : 'Garment measurements'}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset><legend className="text-sm font-bold">Unit, as printed</legend>
          <div className="mt-1.5 flex gap-2">
            {(['in', 'cm'] as const).map((u) => (
              <button key={u} type="button" aria-pressed={d.unit === u} onClick={() => set('unit', u)}
                className={cn('min-h-11 min-w-16 rounded-xl px-4 text-sm font-bold', d.unit === u ? 'bg-ink text-ivory' : 'bg-white ring-1 ring-ink/12')}>{u === 'in' ? 'Inches' : 'cm'}</button>
            ))}
          </div>
        </fieldset>
        {d.measure === 'garment' && (
          <label className="flex items-center gap-2 self-end text-sm font-bold"><input type="checkbox" className="size-5 accent-peacock" checked={d.flat} onChange={(e) => set('flat', e.target.checked)} />
            Measured flat (half the way round)</label>
        )}
      </div>

      <div className="mt-6 rounded-2xl bg-white p-4 ring-1 ring-ink/10">
        <label className="grid gap-1.5 text-sm font-bold"><span className="flex items-center gap-2"><ClipboardPaste className="size-4" aria-hidden /> Paste the table from the brand’s page</span>
          <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={4} data-testid="chart-paste"
            placeholder={'Size\tBust\tWaist\tHips\nS\t34\t28\t37\nM\t36\t30\t39'} className="rounded-xl border border-ink/15 p-3 font-mono text-sm font-normal" />
        </label>
        <button type="button" onClick={usePaste} disabled={!paste.trim()} data-testid="chart-use-paste"
          className="mt-2 min-h-10 rounded-xl bg-peacock px-4 text-sm font-bold text-ivory shadow-[0_3px_0_#0a4f4c] active:translate-y-0.5 active:shadow-none disabled:opacity-50">Use this table</button>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[520px] border-separate border-spacing-1 text-sm" data-testid="chart-grid">
          <thead>
            <tr>
              <th className="text-left font-bold">Size</th>
              {d.columns.map((col, ci) => (
                <th key={ci} className="text-left">
                  <input aria-label={`Column ${ci + 1} heading`} className={cn(input, 'min-h-9 font-bold', !SIZED_BY.test(col) && 'border-dashed text-muted')}
                    value={col} onChange={(e) => {
                      const name = e.target.value
                      setD((x) => ({ ...x, columns: x.columns.map((c, i) => (i === ci ? name : c)),
                        rows: x.rows.map((r) => { const { [col]: v, ...rest } = r; return { ...rest, [name]: v ?? '' } as ChartRow }) }))
                    }} />
                </th>
              ))}
              <th><button type="button" onClick={() => set('columns', [...d.columns, `Column ${d.columns.length + 1}`])} className="min-h-9 rounded-lg px-2 text-xs font-bold text-peacock">+ column</button></th>
            </tr>
          </thead>
          <tbody>
            {d.rows.map((r, ri) => (
              <tr key={ri}>
                <td><input aria-label={`Row ${ri + 1} size`} className={cn(input, 'min-h-9 w-24 font-bold')} value={r.label}
                  onChange={(e) => set('rows', d.rows.map((x, i) => (i === ri ? { ...x, label: e.target.value } : x)))} /></td>
                {d.columns.map((col, ci) => (
                  <td key={ci}><input aria-label={`Row ${ri + 1} ${col}`} className={cn(input, 'min-h-9')} value={r[col] ?? ''}
                    onChange={(e) => set('rows', d.rows.map((x, i) => (i === ri ? { ...x, [col]: e.target.value } : x)))} /></td>
                ))}
                <td><button type="button" aria-label={`Remove row ${ri + 1}`} onClick={() => set('rows', d.rows.filter((_, i) => i !== ri))} className="grid size-9 place-items-center rounded-lg text-muted hover:text-kumkum"><X className="size-4" aria-hidden /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button type="button" onClick={() => set('rows', [...d.rows, { label: '' }])} className="mt-1 min-h-9 rounded-lg px-2 text-sm font-bold text-peacock">+ size</button>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div className="rounded-2xl bg-white p-4 ring-1 ring-ink/10" data-testid="chart-check">
          <p className="text-sm font-bold">What FitVerse reads (cm, middle of each range)</p>
          {check?.problems.map((p) => <p key={p} className="mt-1.5 flex items-start gap-1.5 text-sm text-kumkum-deep"><AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden /> {p}</p>)}
          {check?.warnings.map((p) => <p key={p} className="mt-1.5 flex items-start gap-1.5 text-sm text-ink/80"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-marigold" aria-hidden /> {p}</p>)}
          {check && !check.problems.length && check.cm.length > 0 && (
            <table className="mt-2 w-full text-sm">
              <thead><tr className="text-left text-muted"><th>Size</th>{[...used].map((z) => <th key={z}>{ZONE_LABEL[z] ?? z}</th>)}</tr></thead>
              <tbody>{check.cm.map((r) => <tr key={String(r.label)}><td className="font-bold">{r.label}</td>{[...used].map((z) => <td key={z}>{r[z] ?? '—'}</td>)}</tr>)}</tbody>
            </table>
          )}
          {d.columns.some((c) => !SIZED_BY.test(c)) && (
            <p className="mt-2 text-xs text-muted" data-testid="chart-unused">Kept as printed but not used for sizing: {d.columns.filter((c) => !SIZED_BY.test(c)).join(', ')}.</p>
          )}
        </div>
        <label className="grid content-start gap-1 text-sm font-bold">Fit note printed with the chart (optional)
          <textarea className="min-h-28 rounded-xl border border-ink/15 p-3 font-normal" value={d.fitNote ?? ''} maxLength={300} onChange={(e) => set('fitNote', e.target.value)} />
        </label>
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <DepthButton className="sm:w-64" disabled={!ready} busy={save.isPending} onClick={() => save.mutate('live')} data-testid="chart-save-live">Save and show shoppers</DepthButton>
        <button type="button" disabled={!ready || save.isPending} onClick={() => save.mutate('draft')} data-testid="chart-save-draft"
          className="min-h-14 rounded-2xl border-2 border-ink/15 px-5 font-bold disabled:opacity-50">Save as draft</button>
      </div>
    </motion.div>
  )
}

function ChartRowCard({ c, onEdit }: { c: AdminChart; onEdit: () => void }) {
  const toast = useToast()
  const qc = useQueryClient()
  const remove = useMutation({
    mutationFn: () => brandCharts.remove(c.id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin-charts'] }); toast('Chart deleted') },
    onError: (e) => toast(errText(e)),
  })
  const l = c.learning
  return (
    <li className="rounded-[22px] bg-ivory p-5 ring-1 ring-ink/8" data-testid="admin-chart">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted">{c.brand}</p>
          <p className="text-xl">{c.title} <span className={cn('ml-1 rounded-full px-2.5 py-0.5 align-middle text-xs font-bold', c.status === 'live' ? 'bg-ideal/15 text-ideal' : 'bg-sand text-ink')}>{c.status === 'live' ? 'Live' : 'Draft'}</span></p>
          <p className="mt-1 text-sm text-muted">{c.categoryLabel} · {c.audience === 'all' ? 'everyone' : c.audience} · {c.measure} measurements in {c.unit} · sizes {c.sizes.join(', ')}</p>
          <a href={c.source} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1 text-sm text-peacock hover:underline">
            <ExternalLink className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{c.source}</span></a>
          <p className="text-xs text-muted">Copied {day(c.copiedOn)} by {c.enteredBy}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={onEdit} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-white px-3 text-sm font-bold ring-1 ring-ink/12 hover:-translate-y-0.5"><Pencil className="size-4" aria-hidden /> Edit</button>
          <button type="button" aria-label={`Delete ${c.brand} ${c.title}`} disabled={remove.isPending}
            onClick={() => { if (window.confirm(`Delete ${c.brand} · ${c.title}? Shoppers' saved sizes at it go too.`)) remove.mutate() }}
            className="grid size-10 place-items-center rounded-xl text-muted ring-1 ring-ink/12 hover:text-kumkum"><Trash2 className="size-4" aria-hidden /></button>
        </div>
      </div>
      <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-white/70 p-3 text-sm" data-testid="chart-learning">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-peacock" aria-hidden />
        <span>
          {c.reportsTotal} shopper{c.reportsTotal === 1 ? '' : 's'} told us their size here; {l.bodyReports} with a Body Scan.{' '}
          {l.applied ? `It fits ${Math.abs(l.applied)} cm ${l.applied < 0 ? 'smaller' : 'bigger'} than printed, and advice allows for it (95% range ${l.low} to ${l.high} cm).`
            : l.bodyReports < l.needs ? `Learning starts at ${l.needs} Body Scan reports.`
              : `No sure difference from the printed chart${l.estimate != null ? ` (estimate ${l.estimate} cm, 95% range ${l.low} to ${l.high})` : ''}.`}
        </span>
      </p>
    </li>
  )
}

/** Admin console: size charts of brands that aren't on FitVerse, copied by hand from their own websites. */
export function BrandChartsTab() {
  const toast = useToast()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['admin-charts'], queryFn: brandCharts.adminList })
  const [editing, setEditing] = useState<AdminChart | 'new' | null>(null)
  const learn = useMutation({
    mutationFn: brandCharts.learn,
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['admin-charts'] }); toast(`Checked ${Object.keys(r.results).length} live charts against shoppers' reports`) },
    onError: (e) => toast(errText(e)),
  })
  const live = q.data?.charts.filter((c) => c.status === 'live').length ?? 0
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 className="text-3xl">Brand size charts</h2>
          <p className="mt-1 text-muted">Charts of brands that aren’t on FitVerse, so shoppers see their size there. Only <b>live</b> charts are shown ({live} now). Learning runs every night with <code>fit learn</code>.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => learn.mutate()} disabled={learn.isPending}
            className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-white px-4 font-bold ring-1 ring-ink/12 hover:-translate-y-0.5"><Sparkles className="size-4 text-peacock" aria-hidden /> Learn now</button>
          <button type="button" onClick={() => setEditing('new')} data-testid="chart-add"
            className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-ink px-5 font-bold text-ivory shadow-[0_4px_0_var(--color-kumkum)] hover:-translate-y-0.5 active:translate-y-0.5 active:shadow-none"><Plus className="size-4" aria-hidden /> Add a chart</button>
        </div>
      </div>
      <AnimatePresence>
        {editing && q.data && (
          <div className="mt-6"><Editor key={editing === 'new' ? 'new' : editing.id} chart={editing === 'new' ? null : editing} categories={q.data.categories} onClose={() => setEditing(null)} /></div>
        )}
      </AnimatePresence>
      <ul className="mt-6 grid gap-3" data-testid="admin-charts">
        {q.data?.charts.length === 0 && <li className="flex items-center gap-2 text-muted"><CheckCircle2 className="size-4" aria-hidden /> No charts yet.</li>}
        {q.data?.charts.map((c) => <ChartRowCard key={c.id} c={c} onEdit={() => setEditing(c)} />)}
      </ul>
    </div>
  )
}
