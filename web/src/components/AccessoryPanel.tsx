import { motion } from 'motion/react'
import { Check, Glasses, Link2, Plus } from 'lucide-react'
import { useState } from 'react'
import { ApiError, tryon, type AccessoryCutout } from '../lib/api'
import { ACC_SAMPLES, HAND_ROLES, loadImg, partsFrom, type Accessory } from '../lib/accessories'
import { cn } from '../lib/cn'
import { RingsLoader } from './RingsLoader'

/** Phase 5: accessories rail of the Trial Room. Wear several at once. */
export function AccessoryPanel({ accs, setAccs, wearing, setWearing, fit }: {
  accs: Accessory[]; setAccs: (f: (a: Accessory[]) => Accessory[]) => void
  wearing: string[]; setWearing: (f: (w: string[]) => string[]) => void
  fit: { faceMm: number; size: string; frame: string } | null
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [notes, setNotes] = useState<string[]>([])
  const [link, setLink] = useState('')
  const [pick, setPick] = useState<{ blob: Blob; name: string; alts: AccessoryCutout['alternatives'] } | null>(null)
  const [selected, setSelected] = useState<string | null>(null)

  const addFrom = async (r: AccessoryCutout, name: string, thumb: string) => {
    const parts = await partsFrom(r.parts)
    const a: Accessory = { id: `acc-${Date.now()}`, name, kind: r.kind, thumb, parts, size: 1, hand: 'left', noseSide: 'left' }
    setAccs((xs) => [a, ...xs])
    // wearing one item per body place: a new pair of earrings replaces the old pair
    setWearing((w) => [...w.filter((id) => !clashes(id, a)), a.id])
    setSelected(a.id)
    setNotes(r.notes)
  }
  const clashes = (id: string, a: Accessory) => {
    const other = accsRef.find((x) => x.id === id)
    return !!other && other.parts.some((p) => a.parts.some((q) => q.role === p.role))
  }
  const accsRef = accs

  async function upload(blob: Blob, name: string, kind?: string) {
    setBusy('upload'); setErr(''); setNotes([])
    try {
      const r = await tryon.accessory(blob, kind)
      if (!kind && r.confidence < 0.6) { setPick({ blob, name, alts: r.alternatives }); return }
      setPick(null)
      await addFrom(r, name, r.parts[0].image)
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "We couldn't read that photo.")
    } finally { setBusy(null) }
  }

  async function fromLink() {
    if (!link.trim()) return
    setBusy('link'); setErr('')
    try {
      const r = await tryon.lensAccessory(link.trim())
      await addFrom(r, r.title || `From ${r.source}`, r.parts[0].image)
      setLink('')
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "We couldn't open that link.")
    } finally { setBusy(null) }
  }

  async function sample(id: string) {
    const s = ACC_SAMPLES.find((x) => x.id === id)!
    const existing = accs.find((a) => a.id === `sample-${id}`)
    if (existing) { toggle(existing.id); return }
    const img = await loadImg(s.src)
    const a: Accessory = { id: `sample-${id}`, name: s.name, kind: s.kind, thumb: s.src, size: 1, hand: 'left', noseSide: 'left',
      parts: s.parts.map((p) => ({ ...p, img })) }
    setAccs((xs) => [a, ...xs])
    setWearing((w) => [...w.filter((x) => !clashes(x, a)), a.id])
    setSelected(a.id)
  }

  const toggle = (id: string) => {
    const a = accs.find((x) => x.id === id)!
    setWearing((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w.filter((x) => !clashes(x, a)), id]))
    setSelected(id)
  }
  const sel = accs.find((a) => a.id === selected)
  const set = (patch: Partial<Accessory>) => setAccs((xs) => xs.map((a) => (a.id === selected ? { ...a, ...patch } : a)))
  const worn = accs.filter((a) => wearing.includes(a.id))

  return (
    <div data-testid="accessory-panel">
      <label className={cn('group mt-3 flex min-h-24 cursor-pointer items-center gap-4 rounded-3xl border-2 border-dashed border-ivory/20 p-4 transition-colors hover:border-marigold hover:bg-ivory/5', busy === 'upload' && 'pointer-events-none opacity-70')}>
        <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-marigold text-ink transition-transform group-hover:rotate-[-6deg] group-hover:scale-105">
          {busy === 'upload' ? <RingsLoader label="Cutting out" /> : <Plus className="size-6" aria-hidden />}
        </span>
        <span><span className="block font-bold">Upload an accessory photo</span><span className="text-sm text-ivory/55">Glasses, earrings, necklace, watch, ring, bangles…</span></span>
        <input type="file" accept="image/*" className="sr-only" data-testid="acc-input"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f, f.name.replace(/\.[^.]+$/, '')); e.target.value = '' }} />
      </label>

      {pick && (
        <div className="mt-3 rounded-2xl bg-marigold/15 p-3" data-testid="acc-pick">
          <p className="text-sm font-bold">Which is it?</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {pick.alts.map((a) => (
              <button key={a.kind} type="button" onClick={() => upload(pick.blob, pick.name, a.kind)} className="min-h-10 rounded-full bg-ivory px-4 text-sm font-bold text-ink">{a.label}</button>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={(e) => { e.preventDefault(); fromLink() }} className="mt-3" aria-label="Accessory link">
        <label htmlFor="acc-link" className="text-xs font-bold uppercase tracking-[0.14em] text-ivory/50">Or paste a product link</label>
        <div className="mt-1.5 flex gap-2">
          <input id="acc-link" type="url" inputMode="url" placeholder="https://…" value={link} onChange={(e) => { setLink(e.target.value); setErr('') }}
            className="min-h-12 min-w-0 flex-1 rounded-2xl border-2 border-ivory/15 bg-ivory/5 px-4 text-ivory outline-none placeholder:text-ivory/35 focus:border-marigold" />
          <button type="submit" disabled={busy === 'link'} className="grid min-h-12 place-items-center rounded-2xl bg-ivory px-4 font-bold text-ink disabled:opacity-60" aria-label="Add from link">
            {busy === 'link' ? <RingsLoader label="Fetching" /> : <Link2 className="size-5" aria-hidden />}
          </button>
        </div>
      </form>
      {err && <p className="mt-2 rounded-2xl bg-kumkum/20 p-3 text-sm font-semibold" role="alert">{err}</p>}
      {notes.map((n) => <p key={n} className="mt-2 rounded-2xl bg-marigold/15 p-3 text-sm">{n}</p>)}

      {accs.length > 0 && (
        <>
          <p className="mt-5 text-sm font-bold uppercase tracking-[0.14em] text-ivory/50">Tap to wear · {worn.length} on</p>
          <div className="mt-2 grid grid-cols-3 gap-3">
            {accs.map((a) => {
              const on = wearing.includes(a.id)
              return (
                <motion.button layout key={a.id} type="button" onClick={() => toggle(a.id)} aria-pressed={on} title={a.name}
                  className={cn('relative aspect-square overflow-hidden rounded-2xl bg-ivory/90 p-2 ring-2 transition-all hover:-translate-y-0.5', on ? 'ring-marigold' : 'ring-transparent opacity-70')}>
                  <img src={a.thumb} alt={a.name} className="size-full object-contain" />
                  {on && <span className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-marigold text-ink"><Check className="size-3" aria-hidden /></span>}
                </motion.button>
              )
            })}
          </div>
        </>
      )}

      {sel && wearing.includes(sel.id) && (
        <div className="mt-4 grid gap-3 rounded-2xl bg-ivory/5 p-4 ring-1 ring-ivory/10" data-testid="acc-controls">
          <p className="font-bold">{sel.name}</p>
          <label className="grid gap-1 text-sm font-bold">
            <span className="flex justify-between"><span>Size</span><span className="text-ivory/55">{Math.round(sel.size * 100)}%</span></span>
            <input type="range" min={0.6} max={1.6} step={0.02} value={sel.size} onChange={(e) => set({ size: +e.target.value })} className="accent-marigold" aria-label="Accessory size" />
          </label>
          {sel.parts.some((p) => HAND_ROLES.includes(p.role)) && (
            <div className="flex gap-2" role="radiogroup" aria-label="Which hand">
              {(['left', 'right'] as const).map((h) => (
                <button key={h} type="button" role="radio" aria-checked={sel.hand === h} onClick={() => set({ hand: h })}
                  className={cn('min-h-10 flex-1 rounded-full text-sm font-bold capitalize', sel.hand === h ? 'bg-ivory text-ink' : 'bg-ivory/10')}>{h} hand</button>
              ))}
            </div>
          )}
          {sel.parts.some((p) => p.role === 'nosepin') && (
            <div className="flex gap-2" role="radiogroup" aria-label="Which side">
              {(['left', 'right'] as const).map((h) => (
                <button key={h} type="button" role="radio" aria-checked={sel.noseSide === h} onClick={() => set({ noseSide: h })}
                  className={cn('min-h-10 flex-1 rounded-full text-sm font-bold capitalize', sel.noseSide === h ? 'bg-ivory text-ink' : 'bg-ivory/10')}>{h} nostril</button>
              ))}
            </div>
          )}
        </div>
      )}

      {fit && worn.some((a) => a.parts.some((p) => p.role === 'glasses')) && (
        <div className="mt-4 rounded-2xl bg-peacock/30 p-4 ring-1 ring-peacock" data-testid="frame-fit">
          <p className="flex items-center gap-2 font-bold"><Glasses className="size-5" aria-hidden /> Frame Fit: size {fit.size}</p>
          <p className="mt-1 text-sm text-ivory/75">Your face is about {fit.faceMm} mm wide at the temples, measured with your iris as a ruler. Look for frames {fit.frame}.</p>
        </div>
      )}

      <p className="mt-6 text-sm font-bold uppercase tracking-[0.14em] text-ivory/50">Or try a sample</p>
      <div className="mt-3 grid grid-cols-4 gap-2">
        {ACC_SAMPLES.map((s) => (
          <button key={s.id} type="button" onClick={() => sample(s.id)} aria-label={`Try the ${s.name}`} title={s.name}
            className={cn('aspect-square overflow-hidden rounded-2xl bg-ivory p-1.5 ring-2 transition-transform hover:-translate-y-1', wearing.includes(`sample-${s.id}`) ? 'ring-marigold' : 'ring-transparent')}>
            <img src={s.src} alt="" className="size-full object-contain" />
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-ivory/55">Face and hands are tracked on this device. Accessory photos are cut out and not stored.</p>
    </div>
  )
}
