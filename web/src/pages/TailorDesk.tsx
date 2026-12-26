import { motion } from 'motion/react'
import { Inbox, LocateFixed, Pencil, Scissors, Store } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Chip, Stars } from '../components/Bits'
import { RingsLoader } from '../components/RingsLoader'
import { TailorMap } from '../components/TailorMap'
import { useToast } from '../components/Toast'
import { ApiError, tailors, type Order, type OrderStatus, type ServiceKey, type Tailor, type TailorInput, type TailorOptions } from '../lib/api'
import { cn } from '../lib/cn'
import { OrderCard } from './Orders'

const TRICHY: [number, number] = [10.7905, 78.7047]

/** For tailors: set up the shop, then handle orders (accept with a price and date, update progress). */
export default function TailorDesk() {
  const toast = useToast()
  const [shop, setShop] = useState<Tailor | null | undefined>(undefined)
  const [opts, setOpts] = useState<TailorOptions | null>(null)
  const [editing, setEditing] = useState(false)
  const [orders, setOrders] = useState<Order[]>([])
  const [counts, setCounts] = useState<Partial<Record<OrderStatus, number>>>({})
  const [tab, setTab] = useState<'open' | 'closed'>('open')

  // a slow first load must never overwrite a shop the tailor has just saved
  const touched = useRef(false)
  const saveShop = useCallback((t: Tailor) => { touched.current = true; setShop(t) }, [])
  useEffect(() => {
    let live = true
    tailors.options().then((o) => { if (live) setOpts(o) }).catch(() => {})
    tailors.myShop()
      .then((r) => { if (live && !touched.current) setShop(r.tailor) })
      .catch(() => { if (live && !touched.current) setShop(null) })
    return () => { live = false }
  }, [])
  const loadOrders = useCallback(() => {
    tailors.shopOrders(tab).then((r) => { setOrders(r.orders); setCounts(r.counts) }).catch(() => toast("We couldn't load your orders."))
  }, [tab, toast])
  useEffect(() => { if (shop) loadOrders() }, [shop, loadOrders])

  async function toggleAccepting() {
    if (!shop) return
    try { saveShop((await tailors.updateShop({ accepting: !shop.accepting })).tailor) } catch (e) { toast(e instanceof ApiError ? e.message : "That didn't work.") }
  }

  if (shop === undefined || !opts) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading your desk" /></div>

  const waiting = counts.requested ?? 0
  const open = (['accepted', 'cutting', 'trial', 'ready'] as OrderStatus[]).reduce((n, k) => n + (counts[k] ?? 0), 0)
  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px]">
      <div className="wrap max-w-5xl">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Tailor Desk</p>
        {!shop || editing ? (
          <>
            <h1 className="mt-2 text-5xl leading-[1.02]">{shop ? 'Edit your shop' : 'Put your shop on FitVerse'}</h1>
            <p className="mt-3 max-w-2xl text-lg text-muted">Customers nearby find you, book alterations and stitching, and send exact measurements. No fees in this version: they pay you directly.</p>
            <ShopForm opts={opts} initial={shop} onSaved={(t) => { saveShop(t); setEditing(false); toast(shop ? 'Shop updated' : 'Your shop is live') }} onCancel={shop ? () => setEditing(false) : undefined} />
          </>
        ) : (
          <>
            <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-5xl leading-[1.02]">{shop.name}</h1>
                <p className="mt-2 text-muted">{shop.area}, {shop.city} · <Stars value={shop.rating} count={shop.ratings} className="align-middle" /></p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" role="switch" aria-checked={shop.accepting} onClick={toggleAccepting}
                  className={cn('inline-flex min-h-12 items-center gap-3 rounded-2xl px-4 font-bold transition', shop.accepting ? 'bg-ideal text-white' : 'bg-ink/10')}>
                  <span className={cn('relative h-6 w-11 rounded-full transition', shop.accepting ? 'bg-white/35' : 'bg-ink/20')}>
                    <motion.span layout className={cn('absolute top-0.5 size-5 rounded-full bg-white shadow', shop.accepting ? 'right-0.5' : 'left-0.5')} />
                  </span>
                  {shop.accepting ? 'Taking orders' : 'Not taking orders'}
                </button>
                <button type="button" onClick={() => setEditing(true)} className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-white px-4 font-bold ring-1 ring-ink/10"><Pencil className="size-4" aria-hidden /> Edit shop</button>
                <Link to={`/tailors/${shop.slug}`} className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-white px-4 font-bold ring-1 ring-ink/10"><Store className="size-4" aria-hidden /> Public page</Link>
              </div>
            </div>

            <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[['New requests', waiting, 'bg-marigold'], ['In progress', open, 'bg-peacock text-ivory'], ['Delivered', counts.delivered ?? 0, 'bg-ink text-ivory']].map(([label, n, tone], i) => (
                <motion.div key={label as string} initial={{ opacity: 0, y: 14, rotateX: -20 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} transition={{ delay: i * 0.06 }}
                  className={cn('rounded-[24px] p-5 shadow-[0_14px_30px_-22px_rgb(22_18_15/.7)]', tone as string)} data-testid={`count-${i}`}>
                  <p className="font-display text-5xl">{n as number}</p><p className="font-bold">{label as string}</p>
                </motion.div>
              ))}
            </div>

            <div className="mt-8 flex gap-2" role="tablist" aria-label="Orders">
              {(['open', 'closed'] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={cn('relative min-h-11 rounded-full px-5 font-bold', tab === k ? 'text-ink' : 'text-muted')}>
                  {tab === k && <motion.span layoutId="desk-tab" className="absolute inset-0 rounded-full bg-marigold" />}
                  <span className="relative">{k === 'open' ? 'Open orders' : 'Closed'}</span>
                </button>
              ))}
            </div>
            {orders.length === 0 ? (
              <p className="mt-6 grid place-items-center gap-3 rounded-[28px] border-2 border-dashed border-ink/15 p-10 text-center text-muted">
                <Inbox className="size-10" aria-hidden />{tab === 'open' ? 'No open orders. New requests show up here.' : 'Nothing closed yet.'}
              </p>
            ) : <ul className="mt-6 grid gap-3" data-testid="desk-orders">{orders.map((o, i) => <OrderCard key={o.code} o={o} asTailor i={i} />)}</ul>}
          </>
        )}
      </div>
    </section>
  )
}

function ShopForm({ opts, initial, onSaved, onCancel }: { opts: TailorOptions; initial: Tailor | null; onSaved: (t: Tailor) => void; onCancel?: () => void }) {
  const [f, setF] = useState<TailorInput>(() => ({
    name: initial?.name ?? '', about: initial?.about ?? '', phone: initial?.phone ?? '', address: initial?.address ?? '', area: initial?.area ?? '',
    city: initial?.city ?? '', pincode: initial?.pincode ?? '', lat: initial?.lat ?? TRICHY[0], lng: initial?.lng ?? TRICHY[1],
    services: Object.fromEntries((initial?.services ?? []).map((s) => [s.key, s.fromInr])), turnaroundDays: initial?.turnaroundDays ?? 7,
    homeVisit: initial?.homeVisit ?? false, womenRun: initial?.womenRun ?? false, languages: initial?.languages.map((l) => l.code) ?? ['ta', 'en'],
    accepting: initial?.accepting ?? true,
  }))
  const [placed, setPlaced] = useState(!!initial)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof TailorInput>(k: K, v: TailorInput[K]) => setF((x) => ({ ...x, [k]: v }))

  function here() {
    navigator.geolocation?.getCurrentPosition((p) => { setF((x) => ({ ...x, lat: p.coords.latitude, lng: p.coords.longitude })); setPlaced(true) },
      () => setErr('We could not get your location: drag the pin to your shop instead.'), { timeout: 10_000 })
  }
  async function pinFromPincode(pin: string) {
    if (!/^[1-9]\d{5}$/.test(pin) || placed) return
    try { const p = await tailors.pincode(pin); if (p.lat != null) { setF((x) => ({ ...x, lat: p.lat!, lng: p.lng!, city: x.city || p.district })) } } catch { /* unknown pincode */ }
  }
  function toggleService(k: ServiceKey) {
    setF((x) => { const s = { ...x.services }; if (k in s) delete s[k]; else s[k] = k === 'alteration' ? 80 : k === 'fall_pico' ? 120 : 500; return { ...x, services: s } })
  }
  async function save(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    if (!placed) return setErr('Put the pin on your shop: tap the map, drag the pin or use your location.')
    setBusy(true)
    try { onSaved((initial ? await tailors.updateShop(f) : await tailors.createShop(f)).tailor) }
    catch (e) { setErr(e instanceof ApiError ? e.message : "We couldn't save your shop.") } finally { setBusy(false) }
  }

  const input = 'mt-1 min-h-12 w-full rounded-2xl border-2 border-sand bg-white px-4 font-semibold outline-none focus:border-ink'
  return (
    <form onSubmit={save} className="mt-8 grid gap-8 lg:grid-cols-2" data-testid="shop-form">
      <div className="grid content-start gap-4">
        <label className="text-sm font-bold">Shop name<input required value={f.name} onChange={(e) => set('name', e.target.value)} className={input} maxLength={80} /></label>
        <label className="text-sm font-bold">Mobile number<input required inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} className={input} placeholder="98430 12345" /></label>
        <label className="text-sm font-bold">Address (shared after you accept an order)<input required value={f.address} onChange={(e) => set('address', e.target.value)} className={input} maxLength={200} /></label>
        <div className="grid grid-cols-3 gap-3">
          <label className="text-sm font-bold">Area<input required value={f.area} onChange={(e) => set('area', e.target.value)} className={input} maxLength={80} /></label>
          <label className="text-sm font-bold">City<input required value={f.city} onChange={(e) => set('city', e.target.value)} className={input} maxLength={60} /></label>
          <label className="text-sm font-bold">Pincode<input required inputMode="numeric" maxLength={6} value={f.pincode} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); set('pincode', v); pinFromPincode(v) }} className={input} /></label>
        </div>
        <label className="text-sm font-bold">About your shop (optional)<textarea rows={2} value={f.about ?? ''} onChange={(e) => set('about', e.target.value)} maxLength={300} className={cn(input, 'py-2')} /></label>
        <fieldset>
          <legend className="text-sm font-bold">Services and starting prices (₹)</legend>
          <div className="mt-2 grid gap-2">
            {opts.services.map((s) => {
              const on = s.key in f.services
              return (
                <div key={s.key} className={cn('flex items-center gap-3 rounded-2xl p-2 pl-3 ring-2 transition', on ? 'bg-white ring-marigold' : 'bg-white/60 ring-transparent')}>
                  <label className="flex flex-1 cursor-pointer items-center gap-3 font-bold"><input type="checkbox" checked={on} onChange={() => toggleService(s.key)} className="size-5 accent-[var(--color-marigold)]" />{s.label}</label>
                  {on && <input aria-label={`${s.label} starting price`} inputMode="numeric" value={f.services[s.key] ?? ''} onChange={(e) => setF((x) => ({ ...x, services: { ...x.services, [s.key]: Number(e.target.value.replace(/\D/g, '')) || 0 } }))}
                    className="min-h-11 w-28 rounded-xl border-2 border-sand px-3 text-right font-bold outline-none focus:border-ink" />}
                </div>
              )
            })}
          </div>
        </fieldset>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-sm font-bold ring-1 ring-ink/10">Usually ready in
            <input type="number" min={1} max={60} value={f.turnaroundDays} onChange={(e) => set('turnaroundDays', Number(e.target.value))} className="w-14 bg-transparent text-center font-bold outline-none" /> days</label>
          <Chip on={f.homeVisit} onClick={() => set('homeVisit', !f.homeVisit)}>Home visits</Chip>
          <Chip on={f.womenRun} onClick={() => set('womenRun', !f.womenRun)}>Run by women</Chip>
        </div>
        <fieldset>
          <legend className="text-sm font-bold">Languages you speak</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {opts.languages.map((l) => <Chip key={l.code} on={f.languages.includes(l.code)} onClick={() => set('languages', f.languages.includes(l.code) ? f.languages.filter((x) => x !== l.code) : [...f.languages, l.code])}>{l.label}</Chip>)}
          </div>
        </fieldset>
      </div>
      <div className="grid content-start gap-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-bold">Where is your shop? Tap the map or drag the pin.</p>
          <button type="button" onClick={here} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 text-sm font-bold text-ivory"><LocateFixed className="size-4" aria-hidden /> I'm at the shop</button>
        </div>
        <TailorMap center={[f.lat, f.lng]} zoom={15} pick={[f.lat, f.lng]} onPick={(lat, lng) => { setF((x) => ({ ...x, lat, lng })); setPlaced(true) }} className="h-[380px] ring-1 ring-ink/10" />
        <p className="text-xs text-muted">Customers see your area and a map position rounded to about 100 m; your full address only after you accept their order.</p>
        {err && <p role="alert" className="rounded-xl bg-kumkum/10 p-3 text-sm font-bold text-kumkum-deep">{err}</p>}
        <div className="flex gap-2">
          <motion.button type="submit" disabled={busy} whileTap={{ scale: 0.97 }}
            className="inline-flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl bg-kumkum text-lg font-bold text-ivory shadow-[0_6px_0_var(--color-kumkum-deep)] active:translate-y-1.5 active:shadow-none disabled:opacity-60">
            <Scissors className="size-5" aria-hidden /> {busy ? 'Saving…' : initial ? 'Save changes' : 'Open my shop'}
          </motion.button>
          {onCancel && <button type="button" onClick={onCancel} className="min-h-14 rounded-2xl bg-ink/5 px-5 font-bold">Cancel</button>}
        </div>
      </div>
    </form>
  )
}
