import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { animate, motion, useInView, useReducedMotion } from 'motion/react'
import { ArrowDownRight, ArrowUpRight, CircleAlert, CircleCheck, CircleDot, Download, FileUp, Mail, Printer, Ruler, ShoppingBag, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CopyBox } from '../../components/CopyBox'
import { RingsLoader } from '../../components/RingsLoader'
import { TiltCard } from '../../components/TiltCard'
import { useToast } from '../../components/Toast'
import { FitLearning } from './FitLearning'
import { ShopFeedCard } from './ShopFeedCard'
import { ShopifyCard } from './ShopifyCard'
import { ApiError, results, type MonthResults, type ResultsPage, type SalesImport, type TrendPoint } from '../../lib/api'
import { cn } from '../../lib/cn'

const pct = (x: number | null | undefined, digits = 0) => (x == null ? '—' : `${(x * 100).toFixed(digits)}%`)
function inr(rupees: number) {
  return '₹' + Math.round(rupees).toLocaleString('en-IN')
}

/** Counts up once when it scrolls into view. The test id sits on a stable copy, not the moving one. */
function CountUp({ value, format = (n: number) => Math.round(n).toLocaleString('en-IN'), testid }: { value: number; format?: (n: number) => string; testid?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const seen = useInView(ref, { once: true })
  const reduce = useReducedMotion()
  const [shown, setShown] = useState(reduce ? value : 0)
  useEffect(() => {
    if (!seen) return
    if (reduce) { setShown(value); return }
    const c = animate(0, value, { duration: 0.9, ease: [0.22, 1, 0.36, 1], onUpdate: setShown })
    return () => c.stop()
  }, [seen, value, reduce])
  return (
    <>
      <span ref={ref} aria-hidden>{format(shown)}</span>
      <span className="sr-only" data-testid={testid}>{format(value)}</span>
    </>
  )
}

function Change({ now, before, invert = false }: { now: number; before: number; invert?: boolean }) {
  if (!before) return <span className="text-xs text-ivory/55">first month with data</span>
  const d = Math.round(((now - before) / before) * 100)
  const good = invert ? d <= 0 : d >= 0
  const Icon = d >= 0 ? ArrowUpRight : ArrowDownRight
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-bold', good ? 'text-[#7fe0b0]' : 'text-[#ffb4a0]')}>
      <Icon className="size-3.5" aria-hidden />{d >= 0 ? '+' : ''}{d}% on last month
    </span>
  )
}

function Tile({ label, children, foot, tone = 'ink', icon: Icon }: { label: string; children: React.ReactNode; foot?: React.ReactNode; tone?: 'ink' | 'kumkum' | 'peacock'; icon: typeof Ruler }) {
  return (
    <TiltCard max={6}>
      <div className={cn('relative h-full overflow-hidden rounded-[26px] p-5 text-ivory shadow-[0_22px_40px_-28px_rgb(22_18_15/.9)]',
        tone === 'ink' && 'bg-ink', tone === 'kumkum' && 'bg-kumkum-deep', tone === 'peacock' && 'bg-peacock')}>
        <Icon className="absolute -right-3 -top-3 size-20 text-ivory/8" aria-hidden />
        <p className="text-sm text-ivory/70">{label}</p>
        <p className="mt-1 font-display text-[2.6rem] leading-none tabular-nums">{children}</p>
        {foot && <div className="mt-3 text-sm text-ivory/75">{foot}</div>}
      </div>
    </TiltCard>
  )
}

/** Two horizontal bars on one scale: the return rate with and without a size check. */
function ReturnsCard({ r, open, cost, onCost }: { r: MonthResults['returns']; open: boolean; cost: number; onCost: (n: number) => void }) {
  const [c, setC] = useState(String(cost))
  useEffect(() => setC(String(cost)), [cost])
  const max = Math.max(0.05, r.sizedRate ?? 0, r.otherRate ?? 0)
  const rows = [
    { key: 'sized', label: 'Checked their size', rate: r.sizedRate, items: r.sizedItems, back: r.sizedReturned, color: 'bg-ideal' },
    { key: 'other', label: 'Did not', rate: r.otherRate, items: r.otherItems, back: r.otherReturned, color: 'bg-ink-3' },
  ]
  return (
    <div className="rounded-[28px] bg-ivory p-6" data-testid="returns-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-2xl">Returns</h3>
          <p className="text-sm text-muted">On orders placed this month{open ? ', so far: returns can still come in' : ''}.</p>
        </div>
        <Undo2 className="size-7 text-muted" aria-hidden />
      </div>
      <ul className="mt-5 grid gap-4" aria-label="Return rate by group">
        {rows.map((x) => (
          <li key={x.key} className="group grid gap-1.5">
            <div className="flex items-baseline justify-between text-sm"><span className="font-bold">{x.label}</span>
              <span className="tabular-nums text-muted">{x.items ? <><b className="text-ink">{pct(x.rate, 1)}</b> · {x.back} of {x.items} items</> : 'no orders yet'}</span></div>
            <div className="relative h-4 rounded-full bg-sand" title={x.items ? `${x.label}: ${x.back} returned of ${x.items} (${pct(x.rate, 1)})` : undefined}>
              <motion.span className={cn('absolute inset-y-0 left-0 rounded-full', x.color)} initial={{ width: 0 }}
                whileInView={{ width: `${((x.rate ?? 0) / max) * 100}%` }} viewport={{ once: true }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-5 rounded-2xl bg-paper p-4 text-sm" data-testid="returns-verdict">
        {r.verdict === 'not_enough' && <p><CircleDot className="mr-1 inline size-4 text-muted" aria-hidden />Not enough orders to compare yet: we need {r.minEachSide} items on each side ({r.sizedItems} and {r.otherItems} so far). Add your sales below.</p>}
        {r.verdict === 'fewer' && <p><CircleCheck className="mr-1 inline size-4 text-ideal" aria-hidden />About <b>{Math.round(r.avoided ?? 0)} returns avoided</b> (likely between {Math.max(0, Math.round(r.avoidedLow ?? 0))} and {Math.round(r.avoidedHigh ?? 0)}), roughly <b>{inr(r.savedInr ?? 0)} saved</b> at {inr(cost)} a return.</p>}
        {r.verdict === 'unclear' && <p><CircleDot className="mr-1 inline size-4 text-muted" aria-hidden />No clear difference yet. With more orders the picture gets sharper.</p>}
        {r.verdict === 'more' && <p><CircleAlert className="mr-1 inline size-4 text-kumkum" aria-hidden />Shoppers who checked their size returned more this month. Check the sizes missing below, and your size charts.</p>}
        <p className="mt-2 text-xs text-muted">Shoppers who check their size may differ in other ways too, so this is a comparison, not a controlled test.</p>
      </div>
      <form className="mt-4 flex flex-wrap items-center gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); const n = Number(c); if (Number.isFinite(n) && n >= 0 && n <= 5000) onCost(Math.round(n)) }}>
        <label htmlFor="return-cost" className="text-muted">One return costs you about ₹</label>
        <input id="return-cost" inputMode="numeric" value={c} onChange={(e) => setC(e.target.value.replace(/[^\d]/g, ''))} onBlur={(e) => e.currentTarget.form?.requestSubmit()}
          className="w-24 rounded-xl border-2 border-sand bg-white px-3 py-1.5 font-bold tabular-nums outline-none focus:border-ink" />
        <span className="text-xs text-muted">(courier both ways, repacking)</span>
      </form>
    </div>
  )
}

/** One segmented bar: how size checks ended. Status colours always come with a label. */
function Outcomes({ f, total }: { f: MonthResults['fits']; total: number }) {
  const known = f.green + f.amber + f.none
  const parts = [
    { key: 'green', label: 'A size fits well', n: f.green, color: 'bg-ideal', Icon: CircleCheck },
    { key: 'amber', label: 'Fits, with a note', n: f.amber, color: 'bg-marigold', Icon: CircleDot },
    { key: 'none', label: 'No size fits', n: f.none, color: 'bg-kumkum', Icon: CircleAlert },
  ]
  return (
    <div className="rounded-[28px] bg-ivory p-6" data-testid="outcomes">
      <h3 className="text-2xl">How size checks ended</h3>
      <p className="text-sm text-muted">{total.toLocaleString('en-IN')} checks on your product pages, QR tags and widget.</p>
      {known === 0 ? <p className="mt-4 text-sm text-muted">No checks yet this month.</p> : (
        <>
          <div className="mt-5 flex h-5 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.label}: ${p.n}`).join(', ')}>
            {parts.filter((p) => p.n).map((p) => (
              <motion.span key={p.key} className={cn('h-full first:rounded-l-full last:rounded-r-full', p.color)} title={`${p.label}: ${p.n} (${pct(p.n / known)})`}
                initial={{ flexGrow: 0 }} whileInView={{ flexGrow: p.n }} viewport={{ once: true }} transition={{ duration: 0.8 }} style={{ flexBasis: 0 }} />
            ))}
          </div>
          <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
            {parts.map((p) => (
              <li key={p.key} className="flex items-center gap-2"><span className={cn('size-3 shrink-0 rounded-full', p.color)} aria-hidden />
                <p.Icon className="size-4 shrink-0 text-muted" aria-hidden /><span>{p.label}</span><b className="ml-auto tabular-nums sm:ml-1">{p.n}</b></li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

function Missing({ m }: { m: MonthResults['missing'] }) {
  return (
    <div className="rounded-[28px] bg-ivory p-6" data-testid="missing">
      <h3 className="text-2xl">Sizes you're missing</h3>
      <p className="text-sm text-muted">Shoppers for whom no size on the chart fits.</p>
      {m.length === 0 ? <p className="mt-4 text-sm text-muted">None this month: every shopper who checked found a size.</p> : (
        <ul className="mt-4 grid gap-3">
          {m.map((x) => {
            const main = x.above >= Math.max(x.below, x.between) ? `bigger than ${x.largest}` : x.below >= x.between ? `smaller than ${x.smallest}` : 'a different shape in the same size'
            return (
              <li key={x.sku} className="flex items-center gap-4 rounded-2xl bg-paper p-4">
                <span className="grid size-12 shrink-0 place-items-center rounded-full bg-kumkum/12 font-display text-xl text-kumkum-deep tabular-nums">{x.total}</span>
                <div className="min-w-0"><p className="truncate font-bold">{x.name}</p>
                  <p className="text-sm text-muted">{x.total} {x.total === 1 ? 'shopper' : 'shoppers'} needed <b className="text-ink">{main}</b>
                    {x.above && x.below ? ` (${x.below} smaller than ${x.smallest})` : ''}</p></div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Size checks per month: one series, one axis, a tooltip on hover and a table view. */
function Trend({ t }: { t: TrendPoint[] }) {
  const [table, setTable] = useState(false)
  const [hover, setHover] = useState<number | null>(null)
  const max = Math.max(1, ...t.map((x) => x.checks))
  return (
    <div className="rounded-[28px] bg-ivory p-6" data-testid="trend">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-2xl">Size checks, last 6 months</h3>
        <button type="button" onClick={() => setTable(!table)} className="min-h-10 rounded-full bg-paper px-4 text-sm font-bold hover:bg-sand">{table ? 'Show chart' : 'Show table'}</button>
      </div>
      {table ? (
        <table className="mt-4 w-full text-sm tabular-nums">
          <thead><tr className="text-left text-muted"><th className="py-1.5">Month</th><th>Size checks</th><th>Items sold</th><th>To sized shoppers</th></tr></thead>
          <tbody>{t.map((x) => <tr key={x.month} className="border-t border-ink/8"><td className="py-1.5 font-bold">{x.label}</td><td>{x.checks}</td><td>{x.items}</td><td>{x.items ? pct(x.sizedItems / x.items) : '—'}</td></tr>)}</tbody>
        </table>
      ) : (
        <div className="relative mt-6">
          <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-ink/10" aria-hidden />
          <span className="pointer-events-none absolute -top-5 left-0 text-xs text-muted tabular-nums" aria-hidden>{max.toLocaleString('en-IN')}</span>
          <ol className="grid h-44 grid-cols-6 items-end gap-3 border-b border-ink/15" aria-label="Size checks by month">
            {t.map((x, i) => (
              <li key={x.month} className="relative flex h-full items-end justify-center" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`${x.label}: ${x.checks} size checks`}>
                <motion.span className={cn('w-full max-w-12 rounded-t-[6px]', i === t.length - 1 ? 'bg-kumkum' : 'bg-kumkum/45')}
                  initial={{ height: 0 }} whileInView={{ height: `${(x.checks / max) * 100}%` }} viewport={{ once: true }} transition={{ duration: 0.7, delay: i * 0.05 }} />
                {hover === i && (
                  <span className="absolute bottom-full z-10 mb-2 w-max rounded-xl bg-ink px-3 py-2 text-xs text-ivory shadow-lg">
                    <b>{x.label}</b><br />{x.checks.toLocaleString('en-IN')} size checks{x.items ? <><br />{x.items} items sold, {pct(x.sizedItems / x.items)} to sized shoppers</> : null}
                  </span>
                )}
              </li>
            ))}
          </ol>
          <ol className="mt-2 grid grid-cols-6 gap-3 text-center text-xs text-muted" aria-hidden>{t.map((x) => <li key={x.month}>{x.label.split(' ')[0]}</li>)}</ol>
        </div>
      )}
    </div>
  )
}

const API_SNIPPET = `POST /api/v1/sales
Authorization: Bearer sk_live_…
{ "orderId": "#1042",
  "lines": [{ "sku": "KUR-001", "size": "M", "qty": 1, "price": 1499 }],
  "checked": FitVerse.sizedItems() }   // from the widget, on your site`

function AddSales({ hasSales }: { hasSales: boolean }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [last, setLast] = useState<SalesImport | null>(null)
  const [open, setOpen] = useState(!hasSales)
  const up = useMutation({
    mutationFn: (f: File) => results.importSales(f, f.name),
    onSuccess: (r) => { setLast(r); qc.invalidateQueries({ queryKey: ['brand-results'] }); toast(`${r.orders} orders added`) },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'That file could not be read.'),
  })
  return (
    <div className="rounded-[28px] bg-ink p-6 text-ivory" data-testid="add-sales">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-3 text-left" aria-expanded={open}>
        <span><span className="block text-2xl font-display">{hasSales ? 'Add more sales' : 'Add your sales to see returns avoided'}</span>
          <span className="text-sm text-ivory/65">Only order number, product, size, quantity and price. Never your customers' details.</span></span>
        <ShoppingBag className="size-8 shrink-0 text-marigold" aria-hidden />
      </button>
      {open && (
        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          <div className="min-w-0 rounded-2xl bg-ivory/8 p-4">
            <p className="font-bold">WooCommerce</p>
            <p className="mt-1 text-sm text-ivory/75">Install plugin 1.2 and paste a secret key into Settings → FitVerse. Orders, refunds with their reasons, cancellations and edits arrive by themselves, and are sent again if FitVerse can't be reached. For older orders, press <b>Send the last 60 days of orders</b> there once.</p>
            <a href="/plugins/fitverse-woocommerce.zip" download data-testid="woo-sales-download"
              className="mt-3 inline-flex min-h-12 items-center gap-2 rounded-2xl bg-[#7f54b3] px-5 font-bold text-white shadow-[0_5px_0_#5c3a87] transition-transform hover:-translate-y-0.5 active:translate-y-1 active:shadow-none">
              <Download className="size-5" aria-hidden />Download plugin 1.2
            </a>
          </div>
          <div className="min-w-0 rounded-2xl bg-ivory/8 p-4">
            <p className="font-bold">Shopify, or a spreadsheet</p>
            <p className="mt-1 text-sm text-ivory/75">Connected Shopify shops need nothing here. Otherwise Shopify: Orders → Export → CSV. Or columns <code className="text-marigold">order_id, date, sku, size, qty, price</code> (and optionally <code className="text-marigold">checked_size, returned</code>).</p>
            <label className="mt-3 inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-2xl bg-marigold px-5 font-bold text-ink shadow-[0_5px_0_#b97c14] active:translate-y-1 active:shadow-none">
              <FileUp className="size-5" aria-hidden />{up.isPending ? 'Reading…' : 'Upload orders CSV'}
              <input type="file" accept=".csv,text/csv" className="sr-only" data-testid="sales-file" disabled={up.isPending}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) up.mutate(f); e.target.value = '' }} />
            </label>
          </div>
          <div className="min-w-0 rounded-2xl bg-ivory/8 p-4">
            <p className="font-bold">Any other shop</p>
            <div className="mt-2"><CopyBox label="the sales API example" text={API_SNIPPET} /></div>
          </div>
        </div>
      )}
      {last && (
        <div className="mt-4 rounded-2xl bg-ivory/10 p-4 text-sm" role="status" data-testid="import-result">
          <p><b>{last.orders} orders</b> ({last.lines} items) read from your {last.format === 'shopify' ? 'Shopify export' : 'file'}: {last.matched} matched your FitVerse products, {last.sizedLines} from shoppers who checked their size{last.cancelled ? `, ${last.cancelled} cancelled ones removed` : ''}.</p>
          {last.skipped.length > 0 && <ul className="mt-2 list-disc pl-5 text-ivory/70">{last.skipped.map((s) => <li key={s}>{s}</li>)}</ul>}
        </div>
      )}
    </div>
  )
}

export function ResultsTab() {
  const [params, setParams] = useSearchParams()
  const month = params.get('month') || ''
  const qc = useQueryClient()
  const toast = useToast()
  const { data, isLoading, error } = useQuery({ queryKey: ['brand-results', month], queryFn: () => results.get(month) })
  const save = useMutation({
    mutationFn: results.settings,
    onSuccess: (r) => {
      qc.setQueriesData<ResultsPage>({ queryKey: ['brand-results'] }, (d) => d && { ...d, settings: r.settings })
      qc.invalidateQueries({ queryKey: ['brand-results'] })
      toast('Saved')
    },
  })
  if (error) return <p className="text-kumkum-deep">{error instanceof ApiError ? error.message : "We couldn't load your results."}</p>
  if (isLoading || !data) return <RingsLoader label="Adding up your month" />
  const r = data.results, p = data.previous, s = r.sales, ret = r.returns
  const found = r.fits.green + r.fits.amber
  return (
    <div className="grid gap-6 print:gap-4" data-testid="results">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="results-month" className="sr-only">Month</label>
          <select id="results-month" value={r.month} onChange={(e) => setParams({ tab: 'results', month: e.target.value })}
            className="min-h-12 rounded-full border-2 border-ink bg-paper px-5 font-display text-xl outline-none focus:bg-ivory">
            {data.months.map((m) => <option key={m} value={m}>{new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</option>)}
          </select>
          {r.month === data.months[0] && <span className="rounded-full bg-marigold/25 px-3 py-1 text-sm font-bold">This month, so far</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button type="button" role="switch" aria-checked={data.settings.monthlyEmail} onClick={() => save.mutate({ monthlyEmail: !data.settings.monthlyEmail })}
            className="inline-flex min-h-12 items-center gap-3 rounded-full bg-ivory px-4 font-bold" data-testid="monthly-email">
            <Mail className="size-4" aria-hidden />Monthly email
            <span className={cn('relative h-6 w-11 rounded-full transition-colors', data.settings.monthlyEmail ? 'bg-ideal' : 'bg-ink/25')}>
              <motion.span layout className={cn('absolute top-0.5 size-5 rounded-full bg-white shadow', data.settings.monthlyEmail ? 'right-0.5' : 'left-0.5')} />
            </span>
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 font-bold text-ivory shadow-[0_5px_0_#000] active:translate-y-1 active:shadow-none">
            <Printer className="size-4" aria-hidden />Print or save PDF
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" data-testid="result-tiles">
        <Tile label="Size checks" icon={Ruler} foot={<Change now={r.checks} before={p.checks} />}><CountUp value={r.checks} testid="tile-checks" /></Tile>
        <Tile label="Found a size that fits" icon={CircleCheck} tone="peacock"
          foot={r.pageChecks ? `${found.toLocaleString('en-IN')} of ${r.pageChecks.toLocaleString('en-IN')} checks` : 'once shoppers check'}>
          {r.pageChecks ? <CountUp value={(found / r.pageChecks) * 100} format={(n) => `${Math.round(n)}%`} testid="tile-found" /> : '—'}
        </Tile>
        <Tile label="Sold to sized shoppers" icon={ShoppingBag}
          foot={s.items ? `${s.sizedItems} of ${s.items} items · ${pct(s.boughtSuggestedShare)} took our size` : 'add your sales below'}>
          {s.items ? <CountUp value={(s.sizedShare ?? 0) * 100} format={(n) => `${Math.round(n)}%`} testid="tile-sized" /> : '—'}
        </Tile>
        <Tile label="Returns avoided" icon={Undo2} tone="kumkum"
          foot={ret.verdict === 'fewer' ? `about ${inr(ret.savedInr ?? 0)} saved` : ret.verdict === 'not_enough' ? `needs ${ret.minEachSide} items each side` : 'no clear difference yet'}>
          {ret.verdict === 'fewer' ? <CountUp value={ret.avoided ?? 0} testid="tile-avoided" /> : '—'}
        </Tile>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 [&>*]:min-w-0">
        <ReturnsCard r={ret} open={r.returnsStillOpen} cost={data.settings.returnCostInr} onCost={(n) => n !== data.settings.returnCostInr && save.mutate({ returnCostInr: n })} />
        <Outcomes f={r.fits} total={r.pageChecks} />
        <Missing m={r.missing} />
        <Trend t={data.trend} />
      </div>
      {(r.verified.issued > 0 || r.qrScans > 0) && (
        <p className="text-sm text-muted">Also this month: {r.qrScans} QR Trial Tag scans in your shop, {r.verified.issued} Fit Verified codes given, {r.verified.exchanges} exchanged.</p>
      )}
      <FitLearning />
      <div className="print:hidden" id="woocommerce"><ShopFeedCard /></div>
      <div className="print:hidden"><ShopifyCard /></div>
      <div className="print:hidden"><AddSales hasSales={data.hasSales} /></div>
    </div>
  )
}
