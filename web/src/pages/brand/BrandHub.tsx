import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { BadgeCheck, BarChart3, CreditCard, FileUp, Fingerprint, KeyRound, Plus, QrCode, Shirt, Sofa, Store, TrendingUp, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { DepthButton } from '../../components/buttons/DepthButton'
import { CopyBox } from '../../components/CopyBox'
import { Field } from '../../components/Field'
import { RingsLoader } from '../../components/RingsLoader'
import { useToast } from '../../components/Toast'
import { ApiError, growth, inviteCode, store, type Verification } from '../../lib/api'
import { cn } from '../../lib/cn'
import { BillingTab, PlanBanner, UpgradeNote } from './BillingTab'
import { ChartGaps } from './ChartGaps'
import { FitIdTab } from './FitIdTab'
import { SetupChecklist } from './GrowthBits'
import { PlaceTab } from './PlaceTab'
import { ResultsTab } from './ResultsTab'

const TABS = [
  { id: 'products', label: 'Products', icon: Shirt },
  { id: 'results', label: 'Results', icon: TrendingUp },
  { id: 'place', label: 'Place in rooms', icon: Sofa },
  { id: 'tags', label: 'QR Trial Tags', icon: QrCode },
  { id: 'widget', label: 'Website & keys', icon: KeyRound },
  { id: 'desk', label: 'Return desk', icon: BadgeCheck },
  { id: 'insights', label: 'Insights', icon: BarChart3 },
  { id: 'fitid', label: 'Fit ID & plugins', icon: Fingerprint },
  { id: 'billing', label: 'Plan & billing', icon: CreditCard },
] as const
type Tab = (typeof TABS)[number]['id']

function Onboarding() {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [city, setCity] = useState('')
  const [err, setErr] = useState('')
  const code = inviteCode.get()
  const invite = useQuery({ queryKey: ['invite', code], queryFn: () => growth.invite(code), enabled: !!code, retry: false })
  const create = useMutation({
    mutationFn: () => store.createBrand({ name, city: city || undefined, ref: code || undefined }),
    onSuccess: () => { inviteCode.clear(); qc.invalidateQueries({ queryKey: ['my-brand'] }) },
    onError: (e) => setErr(e instanceof ApiError ? (e.fields.name ?? e.message) : 'Something went wrong.'),
  })
  return (
    <div className="mx-auto max-w-xl">
      <div className="grid size-16 place-items-center rounded-2xl bg-marigold"><Store className="size-8" aria-hidden /></div>
      <h1 className="mt-5 text-[clamp(2.2rem,4.6vw,3.6rem)] leading-[1.03]">Bring your shop to FitVerse</h1>
      {invite.data && <p className="mt-4 inline-flex rounded-full bg-marigold px-4 py-2 text-sm font-bold" data-testid="onboarding-invite">Invited by {invite.data.brand}: Growth free for {invite.data.trialDays} days</p>}
      <p className="mt-3 text-lg text-muted">Add products with their real measurements. Shoppers see which size fits them, online and in your shop with QR Trial Tags.</p>
      <form onSubmit={(e) => { e.preventDefault(); create.mutate() }} noValidate className="mt-8 grid gap-4">
        <Field label="Brand or shop name" name="brand" value={name} error={err} onChange={(e) => { setName(e.target.value); setErr('') }} />
        <Field label="City (optional)" name="city" value={city} onChange={(e) => setCity(e.target.value)} />
        <DepthButton type="submit" busy={create.isPending}>Create my Brand Hub</DepthButton>
      </form>
    </div>
  )
}

function Products() {
  const qc = useQueryClient()
  const toast = useToast()
  const { data, isLoading } = useQuery({ queryKey: ['brand-products'], queryFn: store.products })
  const [report, setReport] = useState<{ created: number; updated: number; errors: { error: string }[] } | null>(null)
  const imp = useMutation({
    mutationFn: store.importCsv,
    onSuccess: (r) => { setReport(r); qc.invalidateQueries({ queryKey: ['brand-products'] }); toast(`Imported ${r.created + r.updated} products`) },
  })
  if (isLoading) return <RingsLoader label="Loading products" />
  const products = data?.products ?? []
  return (
    <div>
      <div className="flex flex-wrap gap-3">
        <Link to="/brand/products/new" className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 font-bold text-ivory transition-transform hover:-translate-y-0.5"><Plus className="size-4" aria-hidden /> Add a product</Link>
        <label className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-full border border-ink/15 px-6 font-bold hover:bg-ivory">
          <FileUp className="size-4" aria-hidden /> {imp.isPending ? 'Importing…' : 'Import CSV'}
          <input type="file" accept=".csv,text/csv" className="sr-only" data-testid="csv-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) imp.mutate(f); e.target.value = '' }} />
        </label>
        <a href="/fitverse-products-template.csv" download className="inline-flex min-h-12 items-center px-2 text-sm font-bold underline decoration-marigold decoration-2 underline-offset-4">Download the CSV template</a>
      </div>
      {report && (
        <div className="mt-4 rounded-2xl bg-ivory p-4 text-sm" role="status">
          <p className="font-bold">{report.created} added, {report.updated} updated.</p>
          {report.errors.map((e, i) => <p key={i} className="text-kumkum-deep">{e.error}</p>)}
        </div>
      )}
      {products.length === 0 ? (
        <p className="mt-10 text-muted">No products yet. Add one, or import your catalogue as a CSV.</p>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((p, i) => (
            <motion.div key={p.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}>
              <Link to={`/brand/products/${p.id}`} className="group flex gap-4 rounded-[24px] bg-ivory p-4 transition-transform hover:-translate-y-0.5">
                <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-2xl bg-paper">
                  {p.image ? <img src={p.image} alt="" className="size-full object-contain p-1.5 transition-transform group-hover:scale-105" /> : <Shirt className="size-8 text-muted" aria-hidden />}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-bold">{p.name}</p>
                  <p className="text-sm text-muted">{p.sku} · {p.categoryLabel}</p>
                  <p className="mt-1 text-xs font-bold text-muted">{p.sizes.length} sizes{!p.active && ' · hidden'}</p>
                </div>
              </Link>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  )
}

function Tags() {
  const { data } = useQuery({ queryKey: ['brand-products'], queryFn: store.products })
  const n = data?.products.length ?? 0
  return (
    <div className="max-w-2xl">
      <p className="text-lg">Print a QR Trial Tag for every hanger. In your shop, a customer scans it with their own phone and sees which size fits them and how it looks on them. No queue for the trial room, no mirror to buy.</p>
      <Link to="/brand/tags" className="mt-6 inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 font-bold text-ivory transition-transform hover:-translate-y-0.5"><QrCode className="size-4" aria-hidden /> Print tags for all {n} products</Link>
      <p className="mt-4 text-sm text-muted">Each scan is counted in Insights as an in-store visit.</p>
    </div>
  )
}


function Widget() {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['brand-keys'], queryFn: store.keys })
  const [kind, setKind] = useState<'pk' | 'sk'>('pk')
  const [mode, setMode] = useState<'live' | 'test'>('test')
  const [domains, setDomains] = useState('')
  const [secret, setSecret] = useState<{ value: string; kind: string } | null>(null)
  const [err, setErr] = useState('')
  const create = useMutation({
    mutationFn: () => store.createKey({ kind, mode, domains: domains.split(/[\s,]+/).filter(Boolean) }),
    onSuccess: (r) => { setSecret({ value: r.secret, kind: r.key.kind }); setErr(''); qc.invalidateQueries({ queryKey: ['brand-keys'] }) },
    onError: (e) => setErr(e instanceof ApiError ? (e.code === 'upgrade_required' ? '' : e.fields.domains ?? e.message) : 'Something went wrong.'),
  })
  const revoke = useMutation({ mutationFn: store.revokeKey, onSuccess: () => qc.invalidateQueries({ queryKey: ['brand-keys'] }) })
  const origin = window.location.origin
  const pk = secret?.kind === 'pk' ? secret.value : 'pk_live_YOUR_KEY'
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div className="min-w-0">
        <h3 className="text-2xl">Add "Find my size" to your website</h3>
        <p className="mt-2 text-muted">Paste these two lines. Put your product's SKU on any button.</p>
        <div className="mt-4"><CopyBox label="widget code" text={`<script src="${origin}/widget.js" data-key="${pk}"></script>\n<button data-fitverse-product="YOUR-SKU">Find my size</button>`} /></div>
        <p className="mt-3 text-sm text-muted">The button opens FitVerse in a small window; the size the shopper should buy comes back to your page. Try it on the <a href="/demo-store.html" className="font-bold underline">demo store</a> with a test key.</p>
        <h3 className="mt-8 text-2xl">Return desk API</h3>
        <p className="mt-2 text-muted">With a secret key, your system can check and redeem Fit Verified codes:</p>
        <div className="mt-3"><CopyBox label="API example" text={`curl ${origin}/api/v1/verifications/FV-XXXX-XXXX \\\n  -H "Authorization: Bearer sk_live_YOUR_KEY"`} /></div>
      </div>
      <div className="min-w-0">
        <h3 className="text-2xl">Your keys</h3>
        {create.error && <div className="mt-4"><UpgradeNote error={create.error} what="New website and API keys" /></div>}
        <form onSubmit={(e) => { e.preventDefault(); create.mutate() }} className="mt-4 grid gap-3 rounded-[24px] bg-ivory p-5">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Key type">
            {([['pk', 'Publishable (website)'], ['sk', 'Secret (server)']] as const).map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={kind === v} onClick={() => setKind(v)} className={cn('min-h-11 rounded-full px-4 text-sm font-bold', kind === v ? 'bg-ink text-ivory' : 'bg-paper')}>{l}</button>
            ))}
            {([['test', 'Test'], ['live', 'Live']] as const).map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={mode === v} onClick={() => setMode(v)} className={cn('min-h-11 rounded-full px-4 text-sm font-bold', mode === v ? 'bg-marigold text-ink' : 'bg-paper')}>{l}</button>
            ))}
          </div>
          {kind === 'pk' && <Field label="Allowed website domains (e.g. shop.example.in)" name="domains" value={domains} error={err} onChange={(e) => { setDomains(e.target.value); setErr('') }} hint={mode === 'test' ? 'Test keys also work on localhost.' : undefined} />}
          {kind === 'sk' && err && <p className="text-sm font-semibold text-kumkum-deep">{err}</p>}
          <DepthButton type="submit" busy={create.isPending}>Create key</DepthButton>
        </form>
        {secret && (
          <div className="mt-4 rounded-2xl border-2 border-marigold bg-marigold/10 p-4" role="status">
            <p className="font-bold">Copy your key now. It won't be shown again.</p>
            <div className="mt-2"><CopyBox label="key" text={secret.value} /></div>
          </div>
        )}
        <ul className="mt-5 grid gap-2">
          {data?.keys.map((k) => (
            <li key={k.id} className={cn('flex items-center justify-between gap-3 rounded-2xl bg-ivory px-4 py-3', k.revoked && 'opacity-50')}>
              <div className="min-w-0"><p className="truncate font-mono text-sm font-bold">{k.hint}</p><p className="text-xs text-muted">{k.domains.join(', ') || (k.kind === 'sk' ? 'server only' : 'localhost')} · {k.usage} uses{k.revoked ? ' · revoked' : ''}</p></div>
              {!k.revoked && <button onClick={() => revoke.mutate(k.id)} className="min-h-10 rounded-xl px-3 text-sm font-bold text-kumkum hover:bg-kumkum/10">Revoke</button>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

function Desk() {
  const toast = useToast()
  const [code, setCode] = useState('')
  const [v, setV] = useState<Verification | null>(null)
  const [err, setErr] = useState('')
  const [ret, setRet] = useState({ sku: '', size: '', reason: '' })
  const look = useMutation({ mutationFn: () => store.lookup(code.trim()), onSuccess: (r) => { setV(r.verification); setErr('') }, onError: (e) => { setV(null); setErr(e instanceof ApiError ? e.message : 'Something went wrong.') } })
  const redeem = useMutation({ mutationFn: () => store.redeem(v!.code), onSuccess: (r) => { setV(r.verification); toast('Exchange recorded') }, onError: (e) => setErr(e instanceof ApiError ? e.message : 'Something went wrong.') })
  const report = useMutation({ mutationFn: () => store.reportReturn(ret), onSuccess: () => { toast('Return recorded'); setRet({ sku: '', size: '', reason: '' }) }, onError: (e) => setErr(e instanceof ApiError ? e.message : 'Something went wrong.') })
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <div>
        <h3 className="text-2xl">Check a Fit Verified code</h3>
        <form onSubmit={(e) => { e.preventDefault(); look.mutate() }} className="mt-4 grid gap-3">
          <Field label="Code (FV-XXXX-XXXX)" name="code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} error={err} />
          <DepthButton type="submit" busy={look.isPending}>Check code</DepthButton>
        </form>
        {v && (
          <div className={cn('mt-5 rounded-[24px] p-5', v.valid ? 'bg-ideal/10' : 'bg-kumkum/8')} data-testid="desk-result">
            <p className="font-bold">{v.valid ? 'Valid: free exchange' : v.status === 'redeemed' ? 'Already used' : 'Exchange window ended'}</p>
            <p className="mt-1">{v.product.name} · size {v.size} · fit score {v.score}</p>
            <p className="text-sm text-muted">Issued {new Date(v.issuedAt).toLocaleDateString('en-IN')} · exchange until {new Date(v.exchangeUntil).toLocaleDateString('en-IN')}</p>
            {v.valid && <button onClick={() => redeem.mutate()} className="mt-4 inline-flex min-h-12 items-center rounded-full bg-ink px-6 font-bold text-ivory">Record the exchange</button>}
          </div>
        )}
      </div>
      <div>
        <h3 className="flex items-center gap-2 text-2xl"><Undo2 className="size-5" aria-hidden /> Record a return</h3>
        <p className="mt-2 text-sm text-muted">Returns by size show you which products run small or large.</p>
        <form onSubmit={(e) => { e.preventDefault(); report.mutate() }} className="mt-4 grid gap-3">
          <Field label="SKU" name="ret-sku" value={ret.sku} onChange={(e) => setRet({ ...ret, sku: e.target.value })} />
          <Field label="Size" name="ret-size" value={ret.size} onChange={(e) => setRet({ ...ret, size: e.target.value.toUpperCase() })} />
          <Field label="Reason (e.g. tight at chest)" name="ret-reason" value={ret.reason} onChange={(e) => setRet({ ...ret, reason: e.target.value })} />
          <DepthButton type="submit" busy={report.isPending}>Record return</DepthButton>
        </form>
      </div>
    </div>
  )
}

function Bars({ data, title }: { data: Record<string, number>; title: string }) {
  const entries = Object.entries(data).sort()
  const max = Math.max(1, ...entries.map(([, v]) => v))
  return (
    <div className="rounded-[24px] bg-ivory p-5">
      <h4 className="font-bold">{title}</h4>
      {entries.length === 0 ? <p className="mt-3 text-sm text-muted">Nothing yet.</p> : (
        <ul className="mt-4 grid gap-2">
          {entries.map(([k, v]) => (
            <li key={k} className="grid grid-cols-[60px_1fr_40px] items-center gap-3 text-sm">
              <span className="font-bold">{k || '—'}</span>
              <span className="h-3 rounded-full bg-sand"><motion.span className="block h-3 rounded-full bg-kumkum" initial={{ width: 0 }} animate={{ width: `${(v / max) * 100}%` }} /></span>
              <span className="text-right tabular-nums">{v}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function InsightsTab() {
  const { data, isLoading, error } = useQuery({ queryKey: ['brand-insights'], queryFn: store.insights, retry: (n, e) => !(e instanceof ApiError && e.status === 403) && n < 2 })
  if (error instanceof ApiError && error.code === 'upgrade_required') return <div className="max-w-xl"><UpgradeNote error={error} what="Insights" /></div>
  if (isLoading || !data) return <RingsLoader label="Loading insights" />
  const t = data.totals
  const tiles: [string, number][] = [['Product views', t.view ?? 0], ['Fit Checks', t.fit_check ?? 0], ['Try-ons', t.try_on ?? 0], ['QR scans in shop', t.qr_scan ?? 0], ['Fit Verified', t.verified ?? 0], ['Returns', t.return ?? 0]]
  return (
    <div>
      <p className="text-sm text-muted">Last 30 days · {data.apiUsage} widget and API calls</p>
      <dl className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6" data-testid="insight-totals">
        {tiles.map(([k, v]) => <div key={k} className="rounded-[20px] bg-ink p-4 text-ivory"><dt className="text-xs text-ivory/60">{k}</dt><dd className="mt-1 font-display text-3xl">{v}</dd></div>)}
      </dl>
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Bars title="Sizes FitVerse recommended" data={data.recommendedSizes} />
        <Bars title="Returns by size" data={data.returnsBySize} />
      </div>
      {data.products.length > 0 && (
        <div className="mt-6 overflow-x-auto rounded-[24px] bg-ivory p-5">
          <table className="w-full text-sm tabular-nums">
            <thead><tr className="text-left text-muted">{['Product', 'Views', 'Fit Checks', 'Try-ons', 'QR scans', 'Verified', 'Returns'].map((h) => <th key={h} className="py-2 pr-4">{h}</th>)}</tr></thead>
            <tbody>{data.products.map((p) => (
              <tr key={p.sku} className="border-t border-ink/8"><td className="py-2 pr-4 font-bold">{p.name}</td>
                {['view', 'fit_check', 'try_on', 'qr_scan', 'verified', 'return'].map((k) => <td key={k} className="py-2 pr-4">{(p as Record<string, number | string>)[k] ?? 0}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {data.returnReasons.length > 0 && <div className="mt-6 rounded-[24px] bg-ivory p-5"><h4 className="font-bold">Return reasons</h4><ul className="mt-2 list-disc pl-5 text-sm">{data.returnReasons.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}
      <ChartGaps />
    </div>
  )
}

export default function BrandHub() {
  const { data, isLoading } = useQuery({ queryKey: ['my-brand'], queryFn: store.myBrand })
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'products'
  if (isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading" /></div>
  return (
    <section className="min-h-[100svh] pb-24 pt-[104px]">
      <div className="wrap">
        {!data?.brand ? <Onboarding /> : (
          <>
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Brand Hub</p>
            <h1 className="mt-1 text-[clamp(2.2rem,4.6vw,3.6rem)] leading-[1.03]">{data.brand.name}</h1>
            <PlanBanner />
            <SetupChecklist />
            <div role="tablist" aria-label="Brand Hub" className="mt-6 flex flex-wrap gap-1.5">
              {TABS.map((t) => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setParams({ tab: t.id })}
                  className={cn('relative inline-flex min-h-12 items-center gap-2 rounded-full px-4 font-bold transition-colors xl:px-[1.05rem]', tab === t.id ? 'text-ivory' : 'bg-ivory text-ink hover:bg-sand')}>
                  {tab === t.id && <motion.span layoutId="hub-tab" className="absolute inset-0 rounded-full bg-ink" />}
                  <t.icon className="relative size-4" aria-hidden /><span className="relative">{t.label}</span>
                </button>
              ))}
            </div>
            <div className="mt-8" role="tabpanel">
              {tab === 'products' && <Products />}
              {tab === 'results' && <ResultsTab />}
              {tab === 'place' && <PlaceTab />}
              {tab === 'tags' && <Tags />}
              {tab === 'widget' && <Widget />}
              {tab === 'desk' && <Desk />}
              {tab === 'insights' && <InsightsTab />}
              {tab === 'fitid' && <FitIdTab />}
              {tab === 'billing' && <BillingTab />}
            </div>
          </>
        )}
      </div>
    </section>
  )
}
