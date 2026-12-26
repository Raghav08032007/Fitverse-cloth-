import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'motion/react'
import { CalendarHeart, Camera, Check, ImagePlus, Shirt, Sparkles, Trash2, Users, X } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { HoldButton } from '../components/buttons/HoldButton'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { GarmentImage, OCCASION_EMOJI, OutfitStack, Silhouette, Swatches } from '../components/wardrobe/Garment'
import { ApiError, KIND_LABEL, wardrobe, type Kind, type Vocabulary, type WardrobeItem } from '../lib/api'
import { cn } from '../lib/cn'

type Pending = { key: string; url: string; name: string; error?: string }

/** A soft wash of the piece's own colour behind it. */
function tint(item: WardrobeItem) {
  const hex = item.colors[0]?.hex ?? '#e9dfd0'
  return { background: `radial-gradient(85% 70% at 50% 40%, ${hex}38, ${hex}12 60%, transparent 85%), var(--color-ivory)` }
}

export default function Wardrobe() {
  const qc = useQueryClient()
  const toast = useToast()
  const reduce = useReducedMotion()
  const items = useQuery({ queryKey: ['wardrobe'], queryFn: wardrobe.items })
  const vocab = useQuery({ queryKey: ['vocabulary'], queryFn: wardrobe.vocabulary, staleTime: Infinity })
  const insights = useQuery({ queryKey: ['wardrobe-insights'], queryFn: wardrobe.insights })
  const [pending, setPending] = useState<Pending[]>([])
  const [kind, setKind] = useState<Kind | 'all'>('all')
  const [colour, setColour] = useState<string | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const [check, setCheck] = useState<WardrobeItem[]>([])
  const [drag, setDrag] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const all = items.data?.items ?? []
  const byId = useMemo(() => new Map(all.map((i) => [i.id, i])), [all])
  const shown = all.filter((i) => (kind === 'all' || i.kind === kind) && (!colour || i.colors[0]?.name === colour))
  const counts = all.reduce<Record<string, number>>((m, i) => ({ ...m, [i.kind]: (m[i.kind] ?? 0) + 1 }), {})
  const colours = [...new Map(all.filter((i) => i.colors[0]).map((i) => [i.colors[0].name, i.colors[0].hex])).entries()]

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['wardrobe'] })
    qc.invalidateQueries({ queryKey: ['wardrobe-insights'] })
  }

  // One photo at a time: the server cuts out and tags each in about a second.
  const addFiles = useCallback(async (files: File[]) => {
    const list = files.filter((f) => f.type.startsWith('image/')).slice(0, 20)
    const ps = list.map((f, i) => ({ key: `${Date.now()}-${i}`, url: URL.createObjectURL(f), name: f.name }))
    setPending((xs) => [...ps, ...xs])
    for (let i = 0; i < list.length; i++) {
      try {
        const { item } = await wardrobe.add(list[i])
        setPending((xs) => xs.filter((x) => x.key !== ps[i].key))
        URL.revokeObjectURL(ps[i].url)
        qc.setQueryData<{ items: WardrobeItem[] }>(['wardrobe'], (d) => ({ items: [item, ...(d?.items ?? [])] }))
        if ((item.autoTags?.confidence.category ?? 1) < 0.5) setCheck((c) => [...c, item])
        if (item.personPhoto) toast('Tagged. The photo had a person in it, so only the tags were kept.')
      } catch (e) {
        const msg = e instanceof ApiError ? e.message : "We couldn't read that photo."
        setPending((xs) => xs.map((x) => (x.key === ps[i].key ? { ...x, error: msg } : x)))
      }
    }
    qc.invalidateQueries({ queryKey: ['wardrobe-insights'] })
  }, [qc, toast])

  const confirm = useMutation({
    mutationFn: ({ id, category }: { id: number; category: string }) => wardrobe.edit(id, { category }),
    onSuccess: ({ item }) => {
      qc.setQueryData<{ items: WardrobeItem[] }>(['wardrobe'], (d) => ({ items: (d?.items ?? []).map((x) => (x.id === item.id ? item : x)) }))
      setCheck((c) => c.filter((x) => x.id !== item.id))
    },
  })

  const ready = insights.data?.readyFor ?? {}

  return (
    <section className="min-h-[100svh] pb-24 pt-[112px]">
      <div className="wrap">
        <Link to="/studio" className="text-sm font-semibold text-muted hover:text-ink">← Back to studio</Link>

        {/* Hero + drop zone */}
        <div className="hero-glow relative mt-4 overflow-hidden rounded-[32px] p-8 text-ivory md:p-12">
          <div className="grid items-center gap-8 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <p className="text-sm font-bold uppercase tracking-[0.16em] text-ivory/50">Phase 4 · Wardrobe & Occasions</p>
              <h1 className="mt-3 text-[clamp(2.4rem,5vw,4rem)] leading-[1.02]">My <em className="italic text-marigold">Wardrobe</em></h1>
              <p className="mt-4 max-w-lg text-lg text-ivory/70">
                Photograph your clothes, flat or on a hanger. FitVerse cuts each one out and tags the type, colours, pattern and style.
              </p>
              <div className="mt-6 flex flex-wrap gap-3 text-sm">
                <Link to="/studio/occasions" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ivory/10 px-4 font-bold hover:bg-ivory/15"><CalendarHeart className="size-4" aria-hidden /> Occasion Planner</Link>
                <Link to="/studio/boards" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ivory/10 px-4 font-bold hover:bg-ivory/15"><Users className="size-4" aria-hidden /> Family Board</Link>
              </div>
            </div>
            <motion.label
              htmlFor="wardrobe-photos"
              onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles([...e.dataTransfer.files]) }}
              animate={{ scale: drag ? 1.03 : 1, rotate: drag ? -1 : 0 }}
              className={cn('group relative grid min-h-64 cursor-pointer place-items-center overflow-hidden rounded-[28px] border-2 border-dashed p-6 text-center transition-colors',
                drag ? 'border-marigold bg-marigold/15' : 'border-ivory/25 bg-ivory/5 hover:border-marigold/70')}
            >
              {/* three pieces drifting on a rail, like a shop rack */}
              <div className="pointer-events-none absolute inset-x-0 top-6 flex justify-center gap-5 opacity-80" aria-hidden>
                {(['top', 'one_piece', 'bottom'] as Kind[]).map((k, i) => (
                  <motion.div key={k} className="w-16" animate={reduce ? undefined : { y: [0, -6, 0], rotate: [i - 1, 1 - i, i - 1] }}
                    transition={{ duration: 3 + i * 0.6, repeat: Infinity, ease: 'easeInOut' }}>
                    <Silhouette kind={k} colors={[{ name: '', hex: ['#F0A830', '#D2492A', '#0F6E6A'][i], share: 1 }]} className="w-full" />
                  </motion.div>
                ))}
              </div>
              <div className="mt-24">
                <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-marigold text-ink shadow-[0_6px_0_#a46d10] transition-transform group-hover:-translate-y-1 group-active:translate-y-1 group-active:shadow-none">
                  <ImagePlus className="size-6" aria-hidden />
                </span>
                <p className="mt-4 text-lg font-bold">Add clothes</p>
                <p className="text-sm text-ivory/60">Drop photos here, or tap to choose · up to 20 at once</p>
              </div>
              <input ref={inputRef} id="wardrobe-photos" type="file" accept="image/*" multiple className="sr-only"
                aria-label="Add clothes photos" onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
            </motion.label>
          </div>
        </div>

        {/* Pieces being processed */}
        <AnimatePresence>
          {pending.length > 0 && (
            <motion.ul initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
              className="mt-6 flex flex-wrap gap-4" aria-live="polite">
              {pending.map((p) => (
                <motion.li key={p.key} layout exit={{ opacity: 0, scale: 0.8 }} className="relative w-36 overflow-hidden rounded-2xl bg-ink p-2 text-ivory">
                  <div className="relative aspect-square overflow-hidden rounded-xl">
                    <img src={p.url} alt="" className={cn('h-full w-full object-cover', !p.error && 'opacity-60')} />
                    {!p.error && <span className="absolute inset-x-0 top-0 h-1 bg-marigold shadow-[0_0_18px_#F0A830]" style={{ animation: 'scan 1.6s ease-in-out infinite', ['--scan-distance' as string]: '128px' }} />}
                  </div>
                  <p className="mt-2 text-xs font-semibold">{p.error ?? 'Cutting out and tagging…'}</p>
                  {p.error && <button type="button" onClick={() => setPending((xs) => xs.filter((x) => x.key !== p.key))} className="absolute right-3 top-3 grid size-7 place-items-center rounded-full bg-ink/80" aria-label="Dismiss"><X className="size-4" /></button>}
                </motion.li>
              ))}
            </motion.ul>
          )}
        </AnimatePresence>

        {/* Low-confidence tags: one tap to confirm */}
        <AnimatePresence>
          {check.map((it) => (
            <motion.div key={it.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40 }}
              className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl bg-marigold/20 p-4" data-testid="check-tag">
              <div className="size-14"><GarmentImage piece={it} className="h-full w-full" /></div>
              <p className="font-semibold">Not sure what this is. Which is it?</p>
              <div className="flex flex-wrap gap-2">
                {(it.alternatives ?? []).map((a) => (
                  <button key={a.category} type="button" onClick={() => confirm.mutate({ id: it.id, category: a.category })}
                    className="min-h-10 rounded-full bg-ink px-4 text-sm font-bold text-ivory transition-transform hover:-translate-y-0.5 active:scale-95">
                    {a.label}
                  </button>
                ))}
                <button type="button" onClick={() => setOpen(it.id)} className="min-h-10 rounded-full px-3 text-sm font-bold underline">Something else</button>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>

        {/* Ready for… */}
        {all.length > 0 && (
          <div className="mt-8 flex flex-wrap items-center gap-2" data-testid="ready-for">
            <span className="mr-2 text-sm font-bold uppercase tracking-wider text-muted">Outfits ready for</span>
            {(vocab.data?.occasions ?? []).map((o) => (
              <span key={o.key} className={cn('inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-semibold',
                ready[o.key] ? 'bg-ideal/15 text-ink' : 'bg-ink/5 text-muted line-through decoration-1')}>
                <span aria-hidden>{OCCASION_EMOJI[o.key]}</span> {o.label}
              </span>
            ))}
          </div>
        )}

        <TodayPanel byId={byId} vocab={vocab.data} hasItems={all.length > 0} />

        {/* Filters */}
        <div className="mt-12 flex flex-wrap items-end justify-between gap-4">
          <h2 className="text-4xl">{all.length} piece{all.length === 1 ? '' : 's'}</h2>
          <LayoutGroup id="kind">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Show">
              {(['all', ...(['top', 'bottom', 'one_piece', 'layer', 'footwear', 'accessory'] as Kind[]).filter((k) => counts[k])] as const).map((k) => (
                <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                  className={cn('relative min-h-10 rounded-full px-4 text-sm font-bold', kind === k ? 'text-ivory' : 'text-ink/70 hover:text-ink')}>
                  {kind === k && <motion.span layoutId="kind-pill" className="absolute inset-0 -z-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
                  <span className="relative">{k === 'all' ? 'All' : KIND_LABEL[k]} <span className="opacity-60">{k === 'all' ? all.length : counts[k]}</span></span>
                </button>
              ))}
            </div>
          </LayoutGroup>
        </div>
        {colours.length > 1 && (
          <div className="mt-4 flex flex-wrap gap-2" aria-label="Filter by colour">
            {colours.map(([n, hex]) => (
              <button key={n} type="button" onClick={() => setColour(colour === n ? null : n)} title={n} aria-pressed={colour === n}
                className={cn('size-8 rounded-full ring-2 ring-offset-2 ring-offset-paper transition-transform hover:scale-110', colour === n ? 'ring-ink' : 'ring-transparent')}
                style={{ background: hex }}><span className="sr-only">{n}</span></button>
            ))}
          </div>
        )}

        {/* Grid */}
        {items.isLoading ? (
          <div className="grid place-items-center py-24 text-kumkum"><RingsLoader label="Opening your wardrobe" /></div>
        ) : all.length === 0 ? (
          <div className="mt-8 grid place-items-center rounded-[28px] bg-ivory p-12 text-center">
            <Shirt className="size-10 text-kumkum" aria-hidden />
            <p className="mt-4 text-2xl font-display">Your wardrobe is empty</p>
            <p className="mt-2 max-w-md text-muted">Add a few tops, bottoms and a saree or kurta set, and FitVerse will start planning outfits.</p>
            <button type="button" onClick={() => inputRef.current?.click()} className="mt-6 inline-flex min-h-12 items-center gap-2 rounded-full bg-kumkum px-6 font-bold text-ivory">
              <Camera className="size-4" aria-hidden /> Add your first piece
            </button>
          </div>
        ) : (
          <motion.ul layout className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5" data-testid="wardrobe-grid">
            <AnimatePresence>
              {shown.map((it, i) => (
                <motion.li key={it.id} layout initial={{ opacity: 0, scale: 0.9, y: 16 }} animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.85 }} transition={{ delay: Math.min(i, 10) * 0.03 }}>
                  <button type="button" onClick={() => setOpen(it.id)} data-testid="wardrobe-item"
                    className="group block w-full overflow-hidden rounded-[24px] p-3 text-left ring-1 ring-ink/5 transition-shadow hover:shadow-[0_18px_40px_-18px_rgb(22_18_15/.45)]" style={tint(it)}>
                    <div className="relative aspect-square">
                      <motion.div className="absolute inset-2" whileHover={reduce ? undefined : { y: -6, rotate: -2 }} transition={{ type: 'spring', stiffness: 300, damping: 15 }}>
                        <GarmentImage piece={it} className="h-full w-full" />
                      </motion.div>
                    </div>
                    <p className="mt-2 truncate font-bold">{it.name}</p>
                    <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
                      <Swatches colors={it.colors} />
                      <span className="rounded-full bg-paper/80 px-2 py-0.5 font-semibold capitalize">{it.style}</span>
                    </div>
                    {it.wearCount > 0 && <p className="mt-1 text-xs text-muted">Worn {it.wearCount}×</p>}
                    {insights.data?.idle.includes(it.id) && <p className="mt-1 text-xs font-semibold text-kumkum">Not worn in months</p>}
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </motion.ul>
        )}
      </div>

      <AnimatePresence>
        {open !== null && byId.get(open) && vocab.data && (
          <ItemSheet key={open} item={byId.get(open)!} vocab={vocab.data} onClose={() => setOpen(null)}
            onSaved={(item) => {
              qc.setQueryData<{ items: WardrobeItem[] }>(['wardrobe'], (d) => ({ items: (d?.items ?? []).map((x) => (x.id === item.id ? item : x)) }))
              setCheck((c) => c.filter((x) => x.id !== item.id))
            }}
            onDeleted={() => { setOpen(null); refresh(); toast('Removed from your wardrobe') }} />
        )}
      </AnimatePresence>
    </section>
  )
}

/** "What should I wear today?" */
function TodayPanel({ byId, vocab, hasItems }: { byId: Map<number, WardrobeItem>; vocab?: Vocabulary; hasItems: boolean }) {
  const [occ, setOcc] = useState('office')
  const [idx, setIdx] = useState(0)
  const toast = useToast()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['today', occ, byId.size], queryFn: () => wardrobe.today(occ), enabled: hasItems })
  const worn = useMutation({
    mutationFn: (ids: number[]) => wardrobe.worn(ids, occ),
    onSuccess: () => { toast('Logged. FitVerse won’t suggest it again for a while.'); qc.invalidateQueries({ queryKey: ['wardrobe'] }); qc.invalidateQueries({ queryKey: ['today'] }) },
  })
  if (!hasItems || !vocab) return null
  const outs = q.data?.outfits ?? []
  const o = outs[Math.min(idx, outs.length - 1)]
  return (
    <div className="mt-10 grid gap-6 rounded-[32px] bg-ink p-6 text-ivory md:grid-cols-[1fr_1.1fr] md:p-10" data-testid="today-panel">
      <div>
        <p className="flex items-center gap-2 text-sm font-bold uppercase tracking-[0.16em] text-marigold"><Sparkles className="size-4" aria-hidden /> Outfit for today</p>
        <h2 className="mt-3 text-4xl">Where are you going?</h2>
        <div className="mt-5 flex flex-wrap gap-2" role="radiogroup" aria-label="Occasion">
          {vocab.occasions.map((x) => (
            <button key={x.key} type="button" role="radio" aria-checked={occ === x.key} onClick={() => { setOcc(x.key); setIdx(0) }}
              className={cn('min-h-10 rounded-full px-4 text-sm font-bold transition-all', occ === x.key ? 'bg-marigold text-ink shadow-[0_4px_0_#a46d10]' : 'bg-ivory/8 text-ivory/80 hover:bg-ivory/15')}>
              <span aria-hidden>{OCCASION_EMOJI[x.key]}</span> {x.label}
            </button>
          ))}
        </div>
        <p className="mt-5 text-ivory/60">{q.data?.tip}</p>
        {o && (
          <ul className="mt-4 grid gap-1.5 text-[15px]">
            {o.reasons.map((r) => <li key={r} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-ideal" aria-hidden /> {r}</li>)}
            {o.warnings.map((r) => <li key={r} className="flex gap-2 text-marigold">! {r}</li>)}
          </ul>
        )}
        {q.data && !outs.length && (
          <p className="mt-4 rounded-2xl bg-ivory/8 p-4" data-testid="missing">
            Nothing in your wardrobe fits this dress code yet. {q.data.missing.length > 0 && <>Add a {q.data.missing.slice(0, 3).join(', or a ').toLowerCase()}.</>}
          </p>
        )}
      </div>
      <div className="relative">
        {q.isLoading && <div className="grid h-full place-items-center text-marigold"><RingsLoader label="Picking outfits" /></div>}
        {o && (
          <>
            <AnimatePresence mode="popLayout">
              <motion.div key={o.itemIds.join('-')} initial={{ opacity: 0, x: 60, rotate: 4 }} animate={{ opacity: 1, x: 0, rotate: 0 }} exit={{ opacity: 0, x: -60, rotate: -4 }}
                drag="x" dragConstraints={{ left: 0, right: 0 }} dragElastic={0.6}
                onDragEnd={(_, info) => { if (info.offset.x < -80) setIdx((i) => (i + 1) % outs.length); if (info.offset.x > 80) setIdx((i) => (i - 1 + outs.length) % outs.length) }}
                className="mx-auto max-w-sm rounded-[28px] bg-ivory/5 p-4 ring-1 ring-ivory/10">
                <OutfitStack pieces={o.itemIds.map((id) => byId.get(id)).filter(Boolean) as WardrobeItem[]} still />
              </motion.div>
            </AnimatePresence>
            <div className="mt-4 flex items-center justify-center gap-3">
              <span className="text-sm text-ivory/60">{Math.min(idx, outs.length - 1) + 1} of {outs.length} · swipe for more</span>
              <button type="button" onClick={() => setIdx((i) => (i + 1) % outs.length)} className="min-h-10 rounded-full bg-ivory/10 px-4 text-sm font-bold hover:bg-ivory/15">Next look</button>
              <button type="button" disabled={worn.isPending} onClick={() => worn.mutate(o.itemIds)} className="min-h-10 rounded-full bg-marigold px-4 text-sm font-bold text-ink">I’m wearing this</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function Chips({ label, value, options, onChange }: { label: string; value: string; options: { key: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <fieldset className="mt-5">
      <legend className="text-sm font-bold text-muted">{label}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(o.key)}
            className={cn('min-h-9 rounded-full px-3 text-sm font-semibold capitalize transition-colors', value === o.key ? 'bg-ink text-ivory' : 'bg-ink/5 hover:bg-ink/10')}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function ItemSheet({ item, vocab, onClose, onSaved, onDeleted }: {
  item: WardrobeItem; vocab: Vocabulary; onClose: () => void; onSaved: (i: WardrobeItem) => void; onDeleted: () => void
}) {
  const [name, setName] = useState(item.name)
  const [category, setCategory] = useState(item.category)
  const [style, setStyle] = useState(item.style)
  const [pattern, setPattern] = useState(item.pattern)
  const [colors, setColors] = useState(item.colors.map((c) => c.name))
  const [err, setErr] = useState('')
  const toast = useToast()
  const save = useMutation({
    mutationFn: () => wardrobe.edit(item.id, { name, category, style, pattern, colors }),
    onSuccess: ({ item: it }) => { onSaved(it); toast('Saved'); onClose() },
    onError: (e) => setErr(e instanceof ApiError ? e.message : 'Could not save.'),
  })
  const del = useMutation({ mutationFn: () => wardrobe.remove(item.id), onSuccess: onDeleted })
  const dropPic = useMutation({ mutationFn: () => wardrobe.removePicture(item.id), onSuccess: ({ item: it }) => { onSaved(it); toast('Picture removed; tags kept') } })
  const tryable = item.image && item.anchors && ['top', 'one_piece', 'layer'].includes(item.kind)
  const toggleColour = (n: string) => setColors((c) => (c.includes(n) ? c.filter((x) => x !== n) : [...c, n].slice(0, 3)))

  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-ink/40 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.aside role="dialog" aria-modal="true" aria-label={`Edit ${item.name}`}
        className="fixed inset-y-0 right-0 z-50 w-full max-w-md overflow-y-auto bg-paper p-6 shadow-2xl"
        initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ type: 'spring', stiffness: 260, damping: 30 }}>
        <div className="flex items-center justify-between">
          <h2 className="text-3xl">Edit piece</h2>
          <button type="button" onClick={onClose} className="grid size-11 place-items-center rounded-full hover:bg-ink/5" aria-label="Close"><X /></button>
        </div>
        <div className="relative mt-4 h-56 overflow-hidden rounded-[24px]" style={tint(item)}>
          <GarmentImage piece={item} className="absolute inset-4 h-[calc(100%-2rem)] w-[calc(100%-2rem)]" />
        </div>
        {!item.image && <p className="mt-2 text-sm text-muted">This photo had a person in it, so only its tags were kept.</p>}
        <label className="mt-5 block text-sm font-bold text-muted" htmlFor="piece-name">Name</label>
        <input id="piece-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80}
          className="mt-2 min-h-12 w-full rounded-2xl border border-ink/15 bg-ivory px-4 font-semibold" />
        <label className="mt-5 block text-sm font-bold text-muted" htmlFor="piece-cat">Type</label>
        <select id="piece-cat" value={category} onChange={(e) => setCategory(e.target.value)}
          className="mt-2 min-h-12 w-full rounded-2xl border border-ink/15 bg-ivory px-4 font-semibold">
          {(['top', 'bottom', 'one_piece', 'layer', 'footwear', 'accessory'] as Kind[]).map((k) => (
            <optgroup key={k} label={KIND_LABEL[k]}>
              {vocab.categories.filter((c) => c.kind === k).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </optgroup>
          ))}
        </select>
        <Chips label="Style" value={style} onChange={setStyle} options={vocab.styles.map((s) => ({ key: s, label: s }))} />
        <Chips label="Pattern" value={pattern} onChange={setPattern} options={vocab.patterns.map((s) => ({ key: s, label: s }))} />
        <fieldset className="mt-5">
          <legend className="text-sm font-bold text-muted">Colours (main first, up to 3)</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {vocab.colors.map((c) => {
              const at = colors.indexOf(c.name)
              return (
                <button key={c.name} type="button" onClick={() => toggleColour(c.name)} aria-pressed={at >= 0} title={c.name}
                  className={cn('relative size-9 rounded-full ring-2 ring-offset-2 ring-offset-paper transition-transform hover:scale-110', at >= 0 ? 'ring-ink' : 'ring-transparent')}
                  style={{ background: c.hex }}>
                  <span className="sr-only">{c.name}</span>
                  {at >= 0 && <span className="absolute -right-1 -top-1 grid size-4 place-items-center rounded-full bg-ink text-[10px] font-bold text-ivory">{at + 1}</span>}
                </button>
              )
            })}
          </div>
          <p className="mt-2 text-sm capitalize text-muted">{colors.join(', ') || 'Pick a colour'}</p>
        </fieldset>
        {err && <p className="mt-4 text-sm font-semibold text-snug" role="alert">{err}</p>}
        <div className="mt-6 grid gap-3">
          <button type="button" disabled={save.isPending || !colors.length} onClick={() => save.mutate()}
            className="min-h-13 rounded-2xl bg-kumkum py-3.5 font-bold text-ivory shadow-[0_5px_0_var(--color-kumkum-deep)] transition-transform active:translate-y-1 active:shadow-none disabled:opacity-60">
            Save changes
          </button>
          {tryable && (
            <Link to={`/trial-room?wardrobe=${item.id}`} className="grid min-h-12 place-items-center rounded-2xl bg-ink font-bold text-ivory">Try it on in the Trial Room</Link>
          )}
          {item.image && (
            <button type="button" disabled={dropPic.isPending} onClick={() => dropPic.mutate()} className="min-h-12 rounded-2xl border border-ink/15 font-bold">
              Remove picture, keep tags
            </button>
          )}
          <HoldButton onConfirm={() => del.mutate()} busy={del.isPending}><Trash2 className="size-4" aria-hidden /> Hold to remove</HoldButton>
        </div>
      </motion.aside>
    </>
  )
}
