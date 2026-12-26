import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Copy, Link2, Plus, RotateCcw, RotateCw, Save, ShoppingBag, Sun, Trash2, Tv } from 'lucide-react'
import { useParams, useSearchParams } from 'react-router'
import { place, type PlaceProduct, type RoomOut } from '../lib/api'
import { RoomScene, type RoomInfo, type RoomSize } from '../lib/place/room'
import { partLabel } from '../lib/place/scene'
import { cn } from '../lib/cn'

declare global { interface Window { __fvRoom?: { info: () => RoomInfo; scene: RoomScene } } }

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`

function Press({ children, onClick, tone = 'dark', testid, disabled, label }: { children: React.ReactNode; onClick: () => void; tone?: 'gold' | 'dark' | 'red'; testid?: string; disabled?: boolean; label?: string }) {
  const base = tone === 'gold' ? 'bg-[#b97c14]' : tone === 'red' ? 'bg-[#7a1f19]' : 'bg-black/50'
  const top = tone === 'gold' ? 'bg-marigold text-ink' : tone === 'red' ? 'bg-kumkum text-white' : 'bg-[#3a322b] text-ivory'
  return (
    <button type="button" onClick={onClick} disabled={disabled} data-testid={testid} aria-label={label}
      className={cn('group relative inline-flex rounded-xl pb-[4px] disabled:opacity-40', base)}>
      <span className={cn('flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-sm font-bold transition-transform -translate-y-[4px] group-hover:-translate-y-[5px] group-active:translate-y-0', top)}>{children}</span>
    </button>
  )
}

/** Plan a room at real size: add products, move them (they stop at walls and each other), use their parts. */
export default function RoomPlanner() {
  const { shareId } = useParams()
  const [params] = useSearchParams()
  const shop = params.get('shop')
  const host = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<RoomScene | null>(null)
  const [room, setRoom] = useState<RoomSize>({ width: 400, length: 450, height: 280 })
  const [name, setName] = useState('My room')
  const [info, setInfo] = useState<RoomInfo | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [light, setLight] = useState(0.8)
  const [compare, setCompare] = useState<number[] | null>(null)
  const [saved, setSaved] = useState<RoomOut | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const products = useRef(new Map<number, PlaceProduct>())

  const tray = useQuery({ queryKey: ['place-shop', shop], queryFn: () => place.shop(shop!), enabled: !!shop })
  const shared = useQuery({ queryKey: ['room', shareId], queryFn: () => place.room(shareId!), enabled: !!shareId, retry: false })

  // the 3D scene
  useEffect(() => {
    if (!host.current) return
    const s = new RoomScene(host.current, room)
    sceneRef.current = s
    s.onChange = () => setInfo(s.info())
    s.onSelect = setSelected
    window.__fvRoom = { info: () => s.info(), scene: s }
    let alive = true
    s.init().then(() => alive && setInfo(s.info()))
    const fps = setInterval(() => alive && setInfo(s.info()), 1000)
    return () => { alive = false; clearInterval(fps); s.dispose(); sceneRef.current = null; delete window.__fvRoom }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const ready = () => new Promise<RoomScene>((res) => { const t = setInterval(() => { const s = sceneRef.current; if (s?.world) { clearInterval(t); res(s) } }, 30) })

  // open a shared room, or add the product we came from
  useEffect(() => {
    if (!shared.data) return
    const r = shared.data
    setRoom(r.room); setName(r.name); setSaved(r)
    ready().then(async (s) => {
      s.setRoom(r.room)
      for (const it of r.items) { products.current.set(it.item.id, it.item); await s.add(it.item, it) }
    })
  }, [shared.data])
  useEffect(() => {
    const add = params.get('add')
    if (!tray.data || !add || shareId) return
    const p = tray.data.products.find((x) => x.sku === add)
    if (p) ready().then((s) => { if (!s.items.length) addProduct(p) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tray.data])

  useEffect(() => sceneRef.current?.setLight(light), [light, info === null])
  useEffect(() => sceneRef.current?.showCompare(compare), [compare])

  const addProduct = async (p: PlaceProduct) => {
    const s = await ready()
    products.current.set(p.id, p)
    await s.add(p)
  }
  const sel = info?.items.find((i) => i.uid === selected)
  const selProduct = sel && sceneRef.current?.items.find((i) => i.uid === sel.uid)?.item
  const roomProducts = (info?.items ?? []).map((i) => sceneRef.current?.items.find((x) => x.uid === i.uid)?.item).filter(Boolean) as PlaceProduct[]
  const total = roomProducts.reduce((a, p) => a + (p.priceInr ?? 0), 0)

  const save = async () => {
    const s = sceneRef.current
    if (!s) return
    setBusy(true); setMsg(null)
    try {
      const body = { name, ...room, items: s.toItems() }
      const key = saved && localStorage.getItem(`fv-room-${saved.shareId}`)
      const r = saved && key ? await place.updateRoom(saved.shareId, key, body) : await place.saveRoom(body)
      if (r.editKey) localStorage.setItem(`fv-room-${r.shareId}`, r.editKey)
      setSaved(r)
      history.replaceState(null, '', `/room/${r.shareId}`)
      setMsg('Saved. Anyone with the link sees this room.')
    } catch (e) { setMsg((e as Error).message) } finally { setBusy(false) }
  }
  const link = saved ? `${location.origin}/room/${saved.shareId}` : ''
  const share = async () => {
    if (navigator.share) { try { await navigator.share({ title: name, url: link }); return } catch { /* fall back to copy */ } }
    await navigator.clipboard?.writeText(link); setMsg('Link copied.')
  }
  const addToCart = (p: PlaceProduct) => {
    const detail = { sku: p.sku, brand: p.brand.slug, priceInr: p.priceInr, source: 'room' }
    window.dispatchEvent(new CustomEvent('fitverse:add-to-cart-click', { detail }))
    window.parent?.postMessage({ type: 'fitverse:add-to-cart-click', ...detail }, '*')
    setMsg(`${p.name}: sent to the shop's cart.`)
  }

  const tv = info?.tv
  return (
    <section className="min-h-[100svh] bg-[#14110e] pt-[72px] text-ivory" data-testid="room-planner">
      <div className="relative grid lg:grid-cols-[1fr_360px]">
        <div className="relative h-[62svh] lg:h-[calc(100svh-72px)]">
          <div ref={host} className="absolute inset-0" data-testid="room-canvas" />
          <div className="absolute left-3 top-3 flex flex-wrap items-center gap-2 rounded-2xl bg-ink/70 p-2 backdrop-blur">
            <Sun className="ml-1 size-4 text-marigold" aria-hidden />
            <label className="text-xs font-bold">Room light
              <input type="range" min={0} max={1} step={0.05} value={light} onChange={(e) => setLight(+e.target.value)} className="ml-2 w-28 align-middle accent-[#f0a830]" data-testid="room-light" />
            </label>
          </div>
          {sel && selProduct && (
            <motion.div initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="absolute inset-x-3 bottom-3 flex flex-wrap items-center gap-2 rounded-2xl bg-ink/80 p-3 backdrop-blur" data-testid="item-bar">
              <p className="mr-auto min-w-0 truncate text-sm font-bold">{selProduct.name} <span className="font-normal text-ivory/60">· {selProduct.widthCm} × {selProduct.depthCm} cm</span></p>
              {sel.on === 'floor' && <>
                <Press onClick={() => sceneRef.current?.rotate(sel.uid, -15)} label="Turn left" testid="rot-left"><RotateCcw className="size-4" aria-hidden /></Press>
                <Press onClick={() => sceneRef.current?.rotate(sel.uid, 15)} label="Turn right" testid="rot-right"><RotateCw className="size-4" aria-hidden /></Press>
              </>}
              {selProduct.parts.map((p) => (
                <Press key={p.node} onClick={() => sceneRef.current?.toggle(sel.uid, p.node)} testid={`part-${p.node}`} tone={sel.state[p.node] ? 'gold' : 'dark'}>
                  {partLabel(p, !!sel.state[p.node], selProduct.parts)}
                </Press>
              ))}
              <Press onClick={() => sceneRef.current?.remove(sel.uid)} tone="red" label="Remove" testid="remove-item"><Trash2 className="size-4" aria-hidden /></Press>
            </motion.div>
          )}
        </div>

        <aside className="max-h-none space-y-5 overflow-y-auto p-4 lg:max-h-[calc(100svh-72px)]">
          <div>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Room name" className="w-full rounded-xl bg-ivory/8 px-3 py-2 font-display text-2xl outline-none ring-1 ring-ivory/10 focus:ring-marigold" />
            <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
              {(['width', 'length', 'height'] as const).map((k) => (
                <label key={k} className="font-bold capitalize text-ivory/70">{k} (cm)
                  <input type="number" value={room[k]} min={k === 'height' ? 200 : 150} max={2000} data-testid={`room-${k}`}
                    onChange={(e) => { const v = { ...room, [k]: +e.target.value }; setRoom(v) }}
                    onBlur={() => { const v = { width: Math.min(2000, Math.max(150, room.width)), length: Math.min(2000, Math.max(150, room.length)), height: Math.min(600, Math.max(200, room.height)) }; setRoom(v); sceneRef.current?.setRoom(v) }}
                    className="mt-1 w-full rounded-lg bg-ivory/8 px-2 py-1.5 text-sm text-ivory ring-1 ring-ivory/10" />
                </label>
              ))}
            </div>
          </div>

          {(info?.arcs.length ?? 0) > 0 && (
            <div className="space-y-1.5" data-testid="clearance">
              {info!.arcs.map((a) => (
                <p key={`${a.uid}-${a.node}`} data-clear={a.clear} className={cn('rounded-xl px-3 py-2 text-sm font-bold', a.clear ? 'bg-[#2fd08f]/15 text-[#7ff0c1]' : 'bg-kumkum/20 text-[#ff9c94]')}>
                  {a.clear ? 'Door has room to open' : 'Door would hit something: move it out'}
                </p>
              ))}
            </div>
          )}

          {tv && (
            <div className="rounded-2xl bg-ivory/6 p-4 ring-1 ring-ivory/10" data-testid="tv-advice">
              <p className="flex items-center gap-2 font-bold"><Tv className="size-5 text-marigold" aria-hidden />TV size for your sofa</p>
              <p className="mt-1 text-sm text-ivory/75">From your sofa ({(tv.distanceCm / 100).toFixed(1)} m), a <b>{tv.min}–{tv.max} inch</b> TV fills your view well.{tv.inches ? ` This one is ${tv.inches} inch.` : ''}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {[[43, 55], [55, 65], [65, 75]].map((pair) => (
                  <Press key={pair.join()} onClick={() => setCompare(compare?.join() === pair.join() ? null : pair)} tone={compare?.join() === pair.join() ? 'gold' : 'dark'} testid={`compare-${pair.join('-')}`}>{pair[0]}″ vs {pair[1]}″</Press>
                ))}
              </div>
            </div>
          )}

          <div>
            <p className="text-sm font-bold uppercase tracking-wide text-ivory/55">Add products</p>
            {!shop && !shareId && <p className="mt-2 text-sm text-ivory/65">Open a product and press “Plan it in a room” to bring its shop's products here.</p>}
            <div className="mt-2 grid gap-2" data-testid="tray">
              {(tray.data?.products ?? []).map((p) => (
                <button key={p.id} type="button" onClick={() => addProduct(p)} data-tray={p.sku}
                  className="flex min-w-0 items-center gap-3 rounded-2xl bg-ivory/6 p-3 text-left ring-1 ring-ivory/10 transition-all hover:-translate-y-0.5 hover:bg-ivory/10">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-marigold text-ink shadow-[0_3px_0_#b97c14]"><Plus className="size-5" aria-hidden /></span>
                  <span className="min-w-0"><span className="block truncate font-bold">{p.name}</span><span className="text-xs text-ivory/60">{p.widthCm} × {p.depthCm} × {p.heightCm} cm{p.priceInr != null ? ` · ${inr(p.priceInr)}` : ''}</span></span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Press onClick={save} tone="gold" disabled={busy || !info?.items.length} testid="save-room"><Save className="size-4" aria-hidden />{saved ? 'Save changes' : 'Save room'}</Press>
            {saved && <Press onClick={share} testid="share-room"><Link2 className="size-4" aria-hidden />Share</Press>}
            {saved && <Press onClick={() => { navigator.clipboard?.writeText(link); setMsg('Link copied.') }} label="Copy link"><Copy className="size-4" aria-hidden /></Press>}
          </div>
          {saved && <p className="break-all text-xs text-ivory/55" data-testid="room-link">{link}</p>}
          {msg && <p className="text-sm text-ivory/80" role="status" data-testid="room-msg">{msg}</p>}
          {shared.data && shared.data.missing > 0 && <p className="text-sm text-marigold">{shared.data.missing} product(s) in this room aren't available any more.</p>}

          {roomProducts.length > 0 && (
            <div className="rounded-2xl bg-ivory/6 p-4 ring-1 ring-ivory/10" data-testid="shop-room">
              <p className="flex items-center gap-2 font-bold"><ShoppingBag className="size-5 text-marigold" aria-hidden />Shop this room</p>
              <ul className="mt-2 divide-y divide-ivory/10">
                {roomProducts.map((p, i) => (
                  <li key={`${p.id}-${i}`} className="flex items-center gap-2 py-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="font-bold">{p.priceInr != null ? inr(p.priceInr) : '—'}</span>
                    <button type="button" onClick={() => addToCart(p)} className="rounded-lg bg-ivory/10 px-2 py-1 text-xs font-bold hover:bg-ivory/20" data-cart={p.sku}>Add to cart</button>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-right font-display text-xl" data-testid="room-total">{inr(total)}</p>
            </div>
          )}
          <p className="text-xs text-ivory/45">{info ? `${info.frames} frames drawn` : ''}</p>
        </aside>
      </div>
    </section>
  )
}
