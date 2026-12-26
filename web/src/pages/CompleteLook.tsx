import { AnimatePresence, motion, useMotionValue, useTransform } from 'motion/react'
import { ArrowLeftRight, Check, Columns2, ImageOff, Send, Sparkles, Trash2, Wand2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { RingsLoader } from '../components/RingsLoader'
import { TiltCard } from '../components/TiltCard'
import { useToast } from '../components/Toast'
import { ACC_SAMPLES } from '../lib/accessories'
import { ApiError, looks, wardrobe, type BoardSummary, type LookSuggestion, type SavedLook, type Vocabulary, type WardrobeItem } from '../lib/api'
import { useMe } from '../lib/auth'
import { cn } from '../lib/cn'

const OCC_EMOJI: Record<string, string> = { office: '💼', interview: '🤝', wedding: '💍', temple: '🛕', festival: '🪔', party: '🎉', casual: '☀️', travel: '🧳' }

function Lipstick({ hex, className }: { hex: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 40" className={className} aria-hidden>
      <path d="M7 14 L7 6 Q7 3 12 1 Q17 3 17 6 L17 14 Z" fill={hex} /><path d="M7 14 L7 6 Q7 3 12 1 L11 14 Z" fill="#fff" opacity=".25" />
      <rect x="5" y="14" width="14" height="6" rx="1" fill="#d8b46a" /><rect x="4" y="20" width="16" height="19" rx="2" fill="#1d1a22" />
    </svg>
  )
}

/** Two saved look photos with a divider you drag to compare them. */
function Compare({ a, b, onClose }: { a: SavedLook; b: SavedLook; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const x = useMotionValue(0.5)
  const clip = useTransform(x, (v) => `inset(0 ${(1 - v) * 100}% 0 0)`)
  const left = useTransform(x, (v) => `${v * 100}%`)
  const move = (clientX: number) => { const r = box.current?.getBoundingClientRect(); if (r) x.set(Math.min(1, Math.max(0, (clientX - r.left) / r.width))) }
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 grid place-items-center bg-ink/85 p-4 backdrop-blur" role="dialog" aria-modal aria-label="Compare two looks" data-testid="compare">
      <div className="w-full max-w-3xl">
        <div className="mb-3 flex items-center justify-between text-ivory">
          <p className="font-bold">{a.name} <span className="text-ivory/50">vs</span> {b.name}</p>
          <button type="button" onClick={onClose} className="grid size-11 place-items-center rounded-full bg-ivory/10" aria-label="Close"><X className="size-5" aria-hidden /></button>
        </div>
        <div ref={box} className="relative aspect-[4/3] w-full cursor-ew-resize touch-none select-none overflow-hidden rounded-[28px] bg-ink-2"
          onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); move(e.clientX) }} onPointerMove={(e) => { if (e.buttons) move(e.clientX) }}>
          <img src={b.photo!} alt={b.name} className="absolute inset-0 size-full object-contain" draggable={false} />
          <motion.img src={a.photo!} alt={a.name} style={{ clipPath: clip }} className="absolute inset-0 size-full object-contain" draggable={false} />
          <motion.div style={{ left }} className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-marigold">
            <span className="absolute top-1/2 left-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-marigold text-ink shadow-lg"><ArrowLeftRight className="size-5" aria-hidden /></span>
          </motion.div>
          <span className="absolute left-3 top-3 rounded-full bg-ink/70 px-3 py-1 text-xs font-bold text-ivory">{a.name}</span>
          <span className="absolute right-3 top-3 rounded-full bg-ink/70 px-3 py-1 text-xs font-bold text-ivory">{b.name}</span>
        </div>
        <input type="range" min={0} max={1} step={0.01} defaultValue={0.5} onChange={(e) => x.set(+e.target.value)} className="mt-3 w-full accent-marigold" aria-label="Compare divider" />
      </div>
    </motion.div>
  )
}

export default function CompleteLook() {
  const toast = useToast()
  const nav = useNavigate()
  const { data: me } = useMe()
  const [vocab, setVocab] = useState<Vocabulary | null>(null)
  const [items, setItems] = useState<WardrobeItem[]>([])
  const [saved, setSaved] = useState<SavedLook[]>([])
  const [occ, setOcc] = useState('wedding')
  const [src, setSrc] = useState<'wardrobe' | 'colours'>('wardrobe')
  const [pick, setPick] = useState<number[]>([])
  const [cols, setCols] = useState<string[]>([])
  const [sg, setSg] = useState<LookSuggestion | null>(null)
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [cmp, setCmp] = useState<number[]>([])
  const [showCmp, setShowCmp] = useState(false)
  const [boardFor, setBoardFor] = useState<SavedLook | null>(null)
  const [boards, setBoards] = useState<BoardSummary[]>([])
  const [member, setMember] = useState('')

  useEffect(() => {
    wardrobe.vocabulary().then(setVocab).catch(() => {})
    wardrobe.items().then((r) => { setItems(r.items); if (!r.items.length) setSrc('colours') }).catch(() => setSrc('colours'))
    looks.saved().then((r) => setSaved(r.looks)).catch(() => {})
  }, [])
  useEffect(() => { if (me) setMember(me.name.split(' ')[0]) }, [me])

  const clothes = useMemo(() => items.filter((i) => ['top', 'bottom', 'one_piece', 'layer'].includes(i.kind)), [items])

  async function suggest() {
    setBusy('suggest'); setErr('')
    try {
      setSg(await looks.suggest(src === 'wardrobe' ? { occasion: occ, itemIds: pick } : { occasion: occ, colors: cols }))
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Something went wrong.') } finally { setBusy('') }
  }

  function tryOn(s: LookSuggestion) {
    const q = new URLSearchParams({ tab: 'look', look: JSON.stringify(s) })
    const top = items.find((i) => pick.includes(i.id) && i.anchors && i.image)
    if (src === 'wardrobe' && top) q.set('wardrobe', String(top.id))
    nav(`/trial-room?${q}`)
  }

  async function saveSuggestion(s: LookSuggestion) {
    setBusy('save')
    try {
      const accessories = s.accessories.map((id) => ACC_SAMPLES.find((a) => a.id === id)).filter(Boolean).map((a) => ({ id: `sample-${a!.id}`, name: a!.name, kind: a!.kind }))
      const { look } = await looks.save({ name: `${s.label} look`, occasion: s.occasion, itemIds: src === 'wardrobe' ? pick : [], accessories,
        makeup: { lipstick: { name: s.makeup.lipstick.name, hex: s.makeup.lipstick.hex }, finish: s.makeup.lipstick.finish, kajal: s.makeup.kajal, liner: s.makeup.liner,
          shadow: s.makeup.shadow, blush: s.makeup.blush, bindi: s.makeup.bindi ? { name: 'Red', hex: '#b3121f' } : null, intensity: 0.75 } })
      setSaved((xs) => [look, ...xs])
      toast('Look saved. Try it on live to add a photo.')
    } catch (e) { setErr(e instanceof ApiError ? e.message : "We couldn't save.") } finally { setBusy('') }
  }

  async function remove(l: SavedLook) {
    await looks.remove(l.id)
    setSaved((xs) => xs.filter((x) => x.id !== l.id)); setCmp((c) => c.filter((x) => x !== l.id))
  }
  async function removePhoto(l: SavedLook) {
    const { look } = await looks.removePhoto(l.id)
    setSaved((xs) => xs.map((x) => (x.id === l.id ? look : x)))
  }
  async function openBoards(l: SavedLook) {
    setBoardFor(l)
    wardrobe.boards().then((r) => setBoards(r.boards)).catch(() => setBoards([]))
  }
  async function sendTo(token: string) {
    if (!boardFor || !member.trim()) return
    setBusy(`board-${token}`)
    try {
      await wardrobe.addEntry(token, { member: member.trim(), itemIds: [], lookId: boardFor.id })
      toast('Added to the board. The family can vote on it.')
      setBoardFor(null)
    } catch (e) { setErr(e instanceof ApiError ? e.message : "We couldn't add it.") } finally { setBusy('') }
  }

  const toggleCmp = (id: number) => setCmp((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c.slice(-1), id]))
  const cmpLooks = saved.filter((l) => cmp.includes(l.id) && l.photo)

  return (
    <section className="min-h-[100svh] pb-24 pt-[112px]">
      <div className="wrap">
        <Link to="/studio" className="text-sm font-semibold text-muted hover:text-ink">← Back to studio</Link>
        <div className="hero-glow relative mt-4 overflow-hidden rounded-[32px] p-8 text-ivory md:p-12">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-ivory/50">Phase 6 · Complete Look</p>
          <h1 className="mt-3 text-[clamp(2.4rem,5vw,4rem)] leading-[1.02]">The whole look, <em className="italic text-marigold">head to toe</em></h1>
          <p className="mt-4 max-w-2xl text-lg text-ivory/70">Pick an outfit and an occasion: we suggest the lipstick, eyes, blush, jewellery metal and accessories that go with it, then you try it on live.</p>

          <div className="mt-8 grid gap-6 lg:grid-cols-[1.1fr_1fr]">
            <div className="rounded-[28px] bg-ivory/6 p-5 ring-1 ring-ivory/10" data-testid="look-planner">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-ivory/50">1 · Where are you going?</p>
              <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Occasion">
                {(vocab?.occasions ?? []).map((o) => (
                  <button key={o.key} type="button" role="radio" aria-checked={occ === o.key} onClick={() => setOcc(o.key)}
                    className={cn('min-h-10 rounded-full px-4 text-sm font-bold transition-all', occ === o.key ? 'bg-marigold text-ink shadow-[0_4px_0_#a46d10]' : 'bg-ivory/8 text-ivory/80 hover:bg-ivory/15')}>
                    <span aria-hidden>{OCC_EMOJI[o.key]}</span> {o.label}
                  </button>
                ))}
              </div>
              <p className="mt-5 text-xs font-bold uppercase tracking-[0.14em] text-ivory/50">2 · The outfit</p>
              <div className="mt-2 inline-flex rounded-full bg-ivory/10 p-1" role="tablist">
                {([['wardrobe', 'From my wardrobe'], ['colours', 'Pick its colours']] as const).map(([k, l]) => (
                  <button key={k} type="button" role="tab" aria-selected={src === k} onClick={() => setSrc(k)} className={cn('min-h-9 rounded-full px-4 text-xs font-bold', src === k ? 'bg-ivory text-ink' : 'text-ivory/70')}>{l}</button>
                ))}
              </div>
              {src === 'wardrobe' ? (
                clothes.length ? (
                  <div className="mt-3 grid max-h-64 grid-cols-4 gap-2 overflow-y-auto pr-1 sm:grid-cols-5">
                    {clothes.map((i) => (
                      <button key={i.id} type="button" aria-pressed={pick.includes(i.id)} title={i.name} onClick={() => setPick((p) => (p.includes(i.id) ? p.filter((x) => x !== i.id) : [...p, i.id].slice(-4)))}
                        className={cn('relative aspect-square overflow-hidden rounded-2xl bg-ivory/90 p-1 ring-2', pick.includes(i.id) ? 'ring-marigold' : 'ring-transparent')}>
                        {i.image ? <img src={i.image} alt={i.name} className="size-full object-contain" /> : <span className="grid size-full place-items-center rounded-xl text-[10px] font-bold text-ink" style={{ background: i.colors[0]?.hex }}>{i.name}</span>}
                        {pick.includes(i.id) && <span className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-marigold text-ink"><Check className="size-3" aria-hidden /></span>}
                      </button>
                    ))}
                  </div>
                ) : <p className="mt-3 text-sm text-ivory/60">Your wardrobe is empty. <Link to="/studio/wardrobe" className="font-bold underline">Add clothes</Link> or pick colours.</p>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2" data-testid="colour-pick">
                  {(vocab?.colors ?? []).map((c) => (
                    <button key={c.name} type="button" aria-pressed={cols.includes(c.name)} aria-label={c.name} title={c.name}
                      onClick={() => setCols((x) => (x.includes(c.name) ? x.filter((y) => y !== c.name) : [...x, c.name].slice(-3)))}
                      className={cn('size-9 rounded-full ring-2 ring-offset-2 ring-offset-ink transition-transform hover:scale-110', cols.includes(c.name) ? 'ring-marigold' : 'ring-transparent')} style={{ background: c.hex }} />
                  ))}
                </div>
              )}
              <button type="button" onClick={suggest} disabled={busy === 'suggest' || (src === 'wardrobe' ? !pick.length : !cols.length)}
                className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-full bg-marigold px-6 font-bold text-ink transition-transform hover:-translate-y-0.5 active:scale-95 disabled:opacity-50">
                {busy === 'suggest' ? <RingsLoader label="Styling" /> : <Wand2 className="size-4" aria-hidden />} Suggest the complete look
              </button>
            </div>

            <AnimatePresence mode="wait">
              {sg ? (
                <motion.div key={sg.occasion + sg.makeup.lipstick.hex} initial={{ opacity: 0, rotateY: -25, x: 30 }} animate={{ opacity: 1, rotateY: 0, x: 0 }} exit={{ opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 140, damping: 18 }} style={{ transformPerspective: 1000 }}
                  className="rounded-[28px] bg-ivory p-6 text-ink" data-testid="look-suggestion-card">
                  <p className="text-sm font-bold uppercase tracking-[0.14em] text-kumkum">{OCC_EMOJI[sg.occasion]} {sg.label} look</p>
                  <div className="mt-3 flex h-4 overflow-hidden rounded-full">{sg.outfit.map((c) => <span key={c.name} className="flex-1" style={{ background: c.hex }} title={c.name} />)}</div>
                  <div className="mt-5 grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 text-sm">
                    <Lipstick hex={sg.makeup.lipstick.hex} className="h-10" /><p><strong>{sg.makeup.lipstick.name}</strong> lipstick, {sg.makeup.lipstick.finish}</p>
                    <span className="grid size-10 place-items-center rounded-full bg-ink text-xs font-bold text-ivory">👁</span><p><strong>{sg.makeup.eyes}</strong>{sg.makeup.shadow ? `, ${sg.makeup.shadow.name.toLowerCase()} eyeshadow` : ''}</p>
                    <span className="size-10 rounded-full" style={{ background: `radial-gradient(circle, ${sg.makeup.blush.hex}, transparent 70%)` }} /><p><strong>{sg.makeup.blush.name}</strong> blush{sg.makeup.bindi ? ', and a bindi' : ''}</p>
                    <span className={cn('size-10 rounded-full', sg.metal === 'gold' ? 'bg-gradient-to-br from-[#f3d27a] to-[#a97c1f]' : 'bg-gradient-to-br from-[#f1f3f5] to-[#8b9096]')} /><p><strong className="capitalize">{sg.metal}</strong> jewellery</p>
                  </div>
                  <div className="mt-4 flex gap-2">
                    {sg.accessories.map((id) => { const a = ACC_SAMPLES.find((x) => x.id === id); return a ? <img key={id} src={a.src} alt={a.name} title={a.name} className="size-14 rounded-2xl bg-paper p-1.5 ring-1 ring-ink/10" /> : null })}
                  </div>
                  <ul className="mt-4 space-y-1 text-sm text-muted">{sg.reasons.map((r) => <li key={r}>· {r}</li>)}</ul>
                  {!sg.personal && <p className="mt-3 rounded-2xl bg-marigold/20 p-3 text-sm"><Link to="/studio/style" className="font-bold underline">Find your colours</Link> to get shades picked for your skin.</p>}
                  <div className="mt-5 flex flex-wrap gap-2">
                    <button type="button" onClick={() => tryOn(sg)} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 font-bold text-ivory"><Sparkles className="size-4" aria-hidden /> Try it on live</button>
                    <button type="button" onClick={() => saveSuggestion(sg)} disabled={busy === 'save'} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-sand px-5 font-bold">{busy === 'save' ? <RingsLoader label="Saving" /> : 'Save this look'}</button>
                  </div>
                </motion.div>
              ) : (
                <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="grid place-items-center rounded-[28px] border-2 border-dashed border-ivory/15 p-8 text-center text-ivory/55">
                  <div><Wand2 className="mx-auto size-10 text-marigold/70" aria-hidden /><p className="mt-3">Your suggested look appears here.</p></div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          {err && <p role="alert" className="mt-5 rounded-2xl bg-kumkum/25 p-4 font-semibold">{err}</p>}
        </div>

        <div className="mt-12 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-4xl">My saved looks</h2>
            <p className="mt-1 text-muted">Save looks from the Trial Room's Hair & makeup tab. Tick two with photos to compare them.</p>
          </div>
          <button type="button" disabled={cmpLooks.length !== 2} onClick={() => setShowCmp(true)} data-testid="compare-btn"
            className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 font-bold text-ivory disabled:opacity-40"><Columns2 className="size-4" aria-hidden /> Compare {cmpLooks.length}/2</button>
        </div>
        {saved.length === 0 ? (
          <div className="mt-6 rounded-[28px] bg-sand/60 p-8 text-center"><p>No saved looks yet.</p><Link to="/trial-room?tab=look" className="mt-3 inline-flex min-h-12 items-center rounded-full bg-marigold px-6 font-bold">Open Hair & makeup</Link></div>
        ) : (
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3" data-testid="saved-looks">
            {saved.map((l) => (
              <motion.div layout key={l.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
                <TiltCard className="flex h-full flex-col bg-ink text-ivory">
                  <div className="relative aspect-[4/3] bg-ink-2">
                    {l.photo ? <img src={l.photo} alt={l.name} className="size-full object-cover" /> : <div className="grid size-full place-items-center text-ivory/40"><ImageOff className="size-8" aria-hidden /></div>}
                    {l.photo && (
                      <label className="absolute left-3 top-3 inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full bg-ink/75 px-3 text-xs font-bold backdrop-blur">
                        <input type="checkbox" checked={cmp.includes(l.id)} onChange={() => toggleCmp(l.id)} className="size-4 accent-[#F0A830]" /> Compare
                      </label>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <p className="text-xl font-bold">{l.name}</p>
                    <p className="text-sm text-ivory/55">{l.occasionLabel ?? 'Any occasion'} · {new Date(l.createdAt).toLocaleDateString()}</p>
                    <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                      {l.makeup?.lipstick && <span className="inline-flex items-center gap-1 rounded-full bg-ivory/10 px-2 py-1"><span className="size-3 rounded-full" style={{ background: l.makeup.lipstick.hex }} />{l.makeup.lipstick.name}</span>}
                      {l.hair && <span className="inline-flex items-center gap-1 rounded-full bg-ivory/10 px-2 py-1"><span className="size-3 rounded-full" style={{ background: l.hair.hex }} />{l.hair.shade} hair</span>}
                      {l.accessories.map((a) => <span key={a.id} className="rounded-full bg-ivory/10 px-2 py-1">{a.name}</span>)}
                    </div>
                    <div className="mt-auto flex flex-wrap gap-2 pt-4">
                      <Link to={`/trial-room?tab=look&savedLook=${l.id}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-marigold px-4 text-sm font-bold text-ink"><Sparkles className="size-4" aria-hidden /> Wear again</Link>
                      <button type="button" onClick={() => openBoards(l)} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-ivory/10 px-4 text-sm font-bold"><Send className="size-4" aria-hidden /> Family Board</button>
                      {l.photo && <button type="button" onClick={() => removePhoto(l)} className="grid size-10 place-items-center rounded-full bg-ivory/10" aria-label={`Delete the photo of ${l.name}`} title="Delete the photo, keep the look"><ImageOff className="size-4" aria-hidden /></button>}
                      <button type="button" onClick={() => remove(l)} className="grid size-10 place-items-center rounded-full bg-ivory/10" aria-label={`Delete ${l.name}`}><Trash2 className="size-4" aria-hidden /></button>
                    </div>
                  </div>
                </TiltCard>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      <AnimatePresence>
        {showCmp && cmpLooks.length === 2 && <Compare a={cmpLooks[0]} b={cmpLooks[1]} onClose={() => setShowCmp(false)} />}
        {boardFor && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 grid place-items-center bg-ink/80 p-4 backdrop-blur" role="dialog" aria-modal aria-label="Send to a Family Board">
            <motion.div initial={{ y: 30, scale: 0.96 }} animate={{ y: 0, scale: 1 }} className="w-full max-w-md rounded-[28px] bg-paper p-6">
              <div className="flex items-center justify-between"><p className="text-xl font-bold">Send "{boardFor.name}" to a board</p>
                <button type="button" onClick={() => setBoardFor(null)} className="grid size-10 place-items-center rounded-full bg-sand" aria-label="Close"><X className="size-4" aria-hidden /></button></div>
              <label className="mt-4 grid gap-1 text-sm font-bold">Whose look is it?
                <input value={member} onChange={(e) => setMember(e.target.value)} maxLength={40} className="min-h-12 rounded-2xl border-2 border-ink/15 bg-white px-4 font-normal outline-none focus:border-marigold" />
              </label>
              {boardFor.photo && <p className="mt-3 rounded-2xl bg-marigold/20 p-3 text-sm">Anyone with the board's link will see this look's photo.</p>}
              <div className="mt-4 grid gap-2">
                {boards.length ? boards.map((b) => (
                  <button key={b.token} type="button" onClick={() => sendTo(b.token)} disabled={!member.trim() || !!busy} className="flex min-h-12 items-center justify-between rounded-2xl bg-white px-4 text-left font-bold ring-1 ring-ink/10 hover:ring-marigold">
                    <span>{b.title} <span className="font-normal text-muted">· {b.label}</span></span>{busy === `board-${b.token}` ? <RingsLoader label="Adding" /> : <Send className="size-4" aria-hidden />}
                  </button>
                )) : <p className="text-sm text-muted">No boards yet. <Link to="/studio/boards" className="font-bold underline">Make a Family Board</Link> first.</p>}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
