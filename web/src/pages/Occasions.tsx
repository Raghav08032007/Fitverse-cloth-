import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { CalendarPlus, Check, ChevronLeft, ChevronRight, Luggage, Share2, Shirt, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { HoldButton } from '../components/buttons/HoldButton'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { GarmentImage, OCCASION_EMOJI, OutfitStack } from '../components/wardrobe/Garment'
import { ApiError, wardrobe, type Occasion, type Vocabulary, type WardrobeItem } from '../lib/api'
import { cn } from '../lib/cn'

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const nice = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
const KIND_TONE: Record<string, string> = {
  office: '#3f7fc4', interview: '#16120f', wedding: '#d2492a', temple: '#f0a830', festival: '#e0613f', party: '#8a3ffc', casual: '#2e9e6b', travel: '#0f6e6a',
}

function daysOf(o: Occasion): string[] {
  const out: string[] = []
  const end = new Date(`${o.endsOn ?? o.startsOn}T00:00:00`)
  for (let d = new Date(`${o.startsOn}T00:00:00`); d <= end; d.setDate(d.getDate() + 1)) out.push(iso(d))
  return out
}

export default function Occasions() {
  const q = useQuery({ queryKey: ['occasions'], queryFn: wardrobe.occasions })
  const vocab = useQuery({ queryKey: ['vocabulary'], queryFn: wardrobe.vocabulary, staleTime: Infinity })
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [adding, setAdding] = useState<string | null>(null)
  const today = iso(new Date())
  const occs = q.data?.occasions ?? []
  const byDay = useMemo(() => {
    const m = new Map<string, Occasion[]>()
    for (const o of occs) for (const d of daysOf(o)) m.set(d, [...(m.get(d) ?? []), o])
    return m
  }, [occs])
  const upcoming = occs.filter((o) => (o.endsOn ?? o.startsOn) >= today)
  const past = occs.filter((o) => (o.endsOn ?? o.startsOn) < today).reverse()

  const first = new Date(month)
  const lead = (first.getDay() + 6) % 7 // Monday first
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i + 1))]

  return (
    <section className="min-h-[100svh] pb-24 pt-[112px]">
      <div className="wrap">
        <Link to="/studio/wardrobe" className="text-sm font-semibold text-muted hover:text-ink">← My Wardrobe</Link>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[clamp(2.4rem,5vw,4rem)] leading-[1.02]">Occasion <em className="italic text-kumkum">Planner</em></h1>
            <p className="mt-3 max-w-xl text-lg text-muted">Put weddings, office days, temple visits and trips on your calendar. FitVerse picks outfits from your wardrobe that suit each one, and packs for trips.</p>
          </div>
          <button type="button" onClick={() => setAdding(today)} className="inline-flex min-h-14 items-center gap-2 rounded-full bg-kumkum px-6 font-bold text-ivory shadow-[0_5px_0_var(--color-kumkum-deep)] transition-transform hover:-translate-y-0.5 active:translate-y-1 active:shadow-none">
            <CalendarPlus className="size-5" aria-hidden /> Add occasion
          </button>
        </div>

        <div className="mt-10 grid gap-8 lg:grid-cols-[1.3fr_1fr]">
          {/* Calendar */}
          <div className="rounded-[32px] bg-ivory p-5 ring-1 ring-ink/5 md:p-7">
            <div className="flex items-center justify-between">
              <button type="button" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} className="grid size-11 place-items-center rounded-full hover:bg-ink/5" aria-label="Previous month"><ChevronLeft /></button>
              <AnimatePresence mode="wait">
                <motion.h2 key={month.toISOString()} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="text-3xl">
                  {month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}
                </motion.h2>
              </AnimatePresence>
              <button type="button" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} className="grid size-11 place-items-center rounded-full hover:bg-ink/5" aria-label="Next month"><ChevronRight /></button>
            </div>
            <div className="mt-4 grid grid-cols-7 gap-1.5 text-center text-xs font-bold uppercase text-muted">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d}>{d}</span>)}
            </div>
            <div className="mt-2 grid grid-cols-7 gap-1.5" data-testid="calendar">
              {cells.map((d, i) => {
                if (!d) return <span key={`x${i}`} />
                const k = iso(d)
                const here = byDay.get(k) ?? []
                return (
                  <motion.div key={k} whileHover={{ y: -3 }}
                    className={cn('relative flex aspect-square flex-col items-center justify-start rounded-2xl p-1 text-sm font-semibold',
                      k === today ? 'bg-ink text-ivory' : 'bg-paper hover:bg-sand', k < today && 'opacity-55')}>
                    <button type="button" onClick={() => setAdding(k)} className="w-full rounded-xl" aria-label={`Add an occasion on ${d.toDateString()}`}>{d.getDate()}</button>
                    {here.slice(0, 2).map((o) => (
                      <Link key={o.id} to={`/studio/occasions/${o.id}`}
                        className="mt-0.5 w-full truncate rounded-md px-1 text-[10px] font-bold leading-4 text-ivory" style={{ background: KIND_TONE[o.kind] }} title={o.title}>
                        <span aria-hidden>{OCCASION_EMOJI[o.kind]}</span><span className="hidden sm:inline"> {o.title}</span>
                      </Link>
                    ))}
                  </motion.div>
                )
              })}
            </div>
          </div>

          {/* Upcoming */}
          <div>
            <h2 className="text-3xl">Coming up</h2>
            {q.isLoading && <div className="py-10 text-kumkum"><RingsLoader label="Loading" /></div>}
            {!q.isLoading && upcoming.length === 0 && <p className="mt-4 rounded-2xl bg-ivory p-5 text-muted">Nothing planned yet. Tap a day on the calendar to add an occasion.</p>}
            <ul className="mt-4 grid gap-3" data-testid="upcoming">
              {upcoming.map((o, i) => (
                <motion.li key={o.id} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }}>
                  <Link to={`/studio/occasions/${o.id}`} className="group flex items-center gap-4 rounded-[22px] bg-ivory p-4 ring-1 ring-ink/5 transition-all hover:-translate-y-0.5 hover:shadow-lg">
                    <span className="grid size-14 shrink-0 place-items-center rounded-2xl text-2xl" style={{ background: `${KIND_TONE[o.kind]}22` }} aria-hidden>{OCCASION_EMOJI[o.kind]}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-lg font-bold">{o.title}</span>
                      <span className="text-sm text-muted">{o.label} · {nice(o.startsOn)}{o.endsOn ? ` – ${nice(o.endsOn)}` : ''}</span>
                    </span>
                    {Object.keys(o.plan).length > 0 && <span className="rounded-full bg-ideal/15 px-3 py-1 text-xs font-bold">Planned</span>}
                    <ChevronRight className="size-5 text-muted transition-transform group-hover:translate-x-1" aria-hidden />
                  </Link>
                </motion.li>
              ))}
            </ul>
            {past.length > 0 && (
              <details className="mt-6">
                <summary className="cursor-pointer font-bold text-muted">Past occasions ({past.length})</summary>
                <ul className="mt-3 grid gap-2">
                  {past.map((o) => <li key={o.id}><Link to={`/studio/occasions/${o.id}`} className="text-muted underline">{o.title} · {nice(o.startsOn)}</Link></li>)}
                </ul>
              </details>
            )}
          </div>
        </div>
      </div>
      <AnimatePresence>
        {adding && vocab.data && <OccasionForm key="form" vocab={vocab.data} startsOn={adding} onClose={() => setAdding(null)} />}
      </AnimatePresence>
    </section>
  )
}

function ColourPick({ label, value, onChange, vocab }: { label: string; value: string[]; onChange: (v: string[]) => void; vocab: Vocabulary }) {
  return (
    <fieldset className="mt-5">
      <legend className="text-sm font-bold text-muted">{label}</legend>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {vocab.colors.map((c) => (
          <button key={c.name} type="button" title={c.name} aria-pressed={value.includes(c.name)}
            onClick={() => onChange(value.includes(c.name) ? value.filter((x) => x !== c.name) : [...value, c.name])}
            className={cn('size-8 rounded-full ring-2 ring-offset-2 ring-offset-paper transition-transform hover:scale-110', value.includes(c.name) ? 'ring-ink' : 'ring-transparent')}
            style={{ background: c.hex }}><span className="sr-only">{c.name}</span></button>
        ))}
      </div>
      {value.length > 0 && <p className="mt-1 text-sm capitalize text-muted">{value.join(', ')}</p>}
    </fieldset>
  )
}

export function OccasionForm({ vocab, startsOn, onClose, existing }: { vocab: Vocabulary; startsOn: string; onClose: () => void; existing?: Occasion }) {
  const [title, setTitle] = useState(existing?.title ?? '')
  const [kind, setKind] = useState(existing?.kind ?? 'wedding')
  const [start, setStart] = useState(existing?.startsOn ?? startsOn)
  const [end, setEnd] = useState(existing?.endsOn ?? '')
  const [theme, setTheme] = useState<string[]>(existing?.theme ?? [])
  const [avoid, setAvoid] = useState<string[]>(existing?.avoid ?? [])
  const [days, setDays] = useState<Record<string, string>>(existing?.days ?? {})
  const [err, setErr] = useState('')
  const qc = useQueryClient()
  const nav = useNavigate()
  const toast = useToast()
  const tripDays = end && end > start ? daysOf({ startsOn: start, endsOn: end } as Occasion) : []
  const save = useMutation({
    mutationFn: () => {
      const body = { title, kind, startsOn: start, endsOn: end || null, theme, avoid, days: Object.fromEntries(Object.entries(days).filter(([d]) => tripDays.includes(d))) }
      return existing ? wardrobe.updateOccasion(existing.id, body) : wardrobe.createOccasion(body)
    },
    onSuccess: ({ occasion }) => {
      qc.invalidateQueries({ queryKey: ['occasions'] })
      qc.invalidateQueries({ queryKey: ['occasion', occasion.id] })
      toast(existing ? 'Occasion updated' : 'Added to your calendar')
      onClose()
      if (!existing) nav(`/studio/occasions/${occasion.id}`)
    },
    onError: (e) => setErr(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Could not save.'),
  })
  const tip = vocab.occasions.find((o) => o.key === kind)?.tip
  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-ink/40 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.form role="dialog" aria-modal="true" aria-label={existing ? 'Edit occasion' : 'Add occasion'}
        onSubmit={(e) => { e.preventDefault(); setErr(''); save.mutate() }}
        className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[92svh] w-full max-w-xl overflow-y-auto rounded-t-[32px] bg-paper p-6 shadow-2xl md:bottom-auto md:top-1/2 md:-translate-y-1/2 md:rounded-[32px]"
        initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 60, opacity: 0 }} transition={{ type: 'spring', stiffness: 280, damping: 28 }}>
        <h2 className="text-3xl">{existing ? 'Edit occasion' : 'New occasion'}</h2>
        <fieldset className="mt-5">
          <legend className="text-sm font-bold text-muted">What is it?</legend>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {vocab.occasions.map((o) => (
              <motion.button key={o.key} type="button" whileTap={{ scale: 0.92 }} aria-pressed={kind === o.key} onClick={() => setKind(o.key)}
                className={cn('flex flex-col items-center gap-1 rounded-2xl p-2.5 text-xs font-bold transition-colors', kind === o.key ? 'bg-ink text-ivory' : 'bg-ink/5 hover:bg-ink/10')}>
                <span className="text-2xl" aria-hidden>{OCCASION_EMOJI[o.key]}</span>{o.label}
              </motion.button>
            ))}
          </div>
          {tip && <p className="mt-2 text-sm text-muted">{tip}</p>}
        </fieldset>
        <label htmlFor="occ-title" className="mt-5 block text-sm font-bold text-muted">Name</label>
        <input id="occ-title" required minLength={2} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Priya's wedding"
          className="mt-2 min-h-12 w-full rounded-2xl border border-ink/15 bg-ivory px-4 font-semibold" />
        <div className="mt-5 grid grid-cols-2 gap-3">
          <label className="text-sm font-bold text-muted">Date<input type="date" required value={start} onChange={(e) => setStart(e.target.value)} className="mt-2 min-h-12 w-full rounded-2xl border border-ink/15 bg-ivory px-3 font-semibold text-ink" /></label>
          <label className="text-sm font-bold text-muted">Until (for trips)<input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className="mt-2 min-h-12 w-full rounded-2xl border border-ink/15 bg-ivory px-3 font-semibold text-ink" /></label>
        </div>
        {tripDays.length > 1 && (
          <fieldset className="mt-5">
            <legend className="text-sm font-bold text-muted">Any special days on the trip?</legend>
            <ul className="mt-2 grid gap-2">
              {tripDays.map((d) => (
                <li key={d} className="flex items-center justify-between gap-3 rounded-2xl bg-ivory px-3 py-2">
                  <span className="text-sm font-semibold">{nice(d)}</span>
                  <select aria-label={`Occasion on ${nice(d)}`} value={days[d] ?? kind} onChange={(e) => setDays({ ...days, [d]: e.target.value })} className="min-h-10 rounded-xl border border-ink/10 bg-paper px-2 text-sm font-semibold">
                    {vocab.occasions.map((o) => <option key={o.key} value={o.key}>{OCCASION_EMOJI[o.key]} {o.label}</option>)}
                  </select>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
        <ColourPick label="Theme colours (optional)" value={theme} onChange={setTheme} vocab={vocab} />
        <ColourPick label="Colours to avoid (optional)" value={avoid} onChange={setAvoid} vocab={vocab} />
        {err && <p className="mt-4 text-sm font-semibold text-snug" role="alert">{err}</p>}
        <div className="mt-6 flex gap-3">
          <button type="button" onClick={onClose} className="min-h-13 flex-1 rounded-2xl border border-ink/15 font-bold">Cancel</button>
          <button type="submit" disabled={save.isPending} className="min-h-13 flex-[2] rounded-2xl bg-kumkum py-3.5 font-bold text-ivory shadow-[0_5px_0_var(--color-kumkum-deep)] active:translate-y-1 active:shadow-none disabled:opacity-60">
            {existing ? 'Save' : 'Add and plan outfits'}
          </button>
        </div>
      </motion.form>
    </>
  )
}

export function OccasionDetail() {
  const { id } = useParams()
  const oid = Number(id)
  const qc = useQueryClient()
  const toast = useToast()
  const nav = useNavigate()
  const occs = useQuery({ queryKey: ['occasions'], queryFn: wardrobe.occasions })
  const items = useQuery({ queryKey: ['wardrobe'], queryFn: wardrobe.items })
  const vocab = useQuery({ queryKey: ['vocabulary'], queryFn: wardrobe.vocabulary, staleTime: Infinity })
  const o = occs.data?.occasions.find((x) => x.id === oid)
  const days = o ? daysOf(o) : []
  const [day, setDay] = useState<string | null>(null)
  const [tab, setTab] = useState<'looks' | 'pack'>('looks')
  const [editing, setEditing] = useState(false)
  const active = day ?? days[0]
  const byId = useMemo(() => new Map((items.data?.items ?? []).map((i) => [i.id, i])), [items.data])
  const sug = useQuery({ queryKey: ['suggest', oid, active, o?.plan, items.data?.items.length], queryFn: () => wardrobe.suggestions(oid, active), enabled: !!o && !!active })
  const pack = useQuery({ queryKey: ['pack', oid, items.data?.items.length, o?.days], queryFn: () => wardrobe.packing(oid), enabled: !!o && days.length > 1 && tab === 'pack' })
  const plan = useMutation({
    mutationFn: (ids: number[]) => wardrobe.plan(oid, active!, ids),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['occasions'] }); toast('Outfit picked') },
  })
  const worn = useMutation({
    mutationFn: () => wardrobe.wornFor(oid, active!),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['wardrobe'] }); toast('Logged as worn') },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not log it'),
  })
  const del = useMutation({ mutationFn: () => wardrobe.deleteOccasion(oid), onSuccess: async () => { await nav('/studio/occasions'); qc.invalidateQueries({ queryKey: ['occasions'] }) } })
  const board = useMutation({
    mutationFn: () => wardrobe.createBoard({ title: o!.title, kind: o!.kind, eventOn: o!.startsOn, theme: o!.theme }),
    onSuccess: ({ board: b }) => nav(`/b/${b.token}`),
  })

  if (occs.isLoading || items.isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading" /></div>
  if (!o) return <section className="wrap pt-40"><h1 className="text-4xl">Occasion not found</h1><Link to="/studio/occasions" className="mt-4 inline-block underline">Back to the planner</Link></section>

  const chosen = o.plan[active!] ?? []
  const pieces = (ids: number[]) => ids.map((i) => byId.get(i)).filter(Boolean) as WardrobeItem[]
  const today = iso(new Date())

  return (
    <section className="min-h-[100svh] pb-24 pt-[112px]">
      <div className="wrap">
        <Link to="/studio/occasions" className="text-sm font-semibold text-muted hover:text-ink">← Occasion Planner</Link>
        <div className="hero-glow mt-4 rounded-[32px] p-8 text-ivory md:p-10">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-marigold"><span aria-hidden>{OCCASION_EMOJI[o.kind]}</span> {o.label}</p>
          <h1 className="mt-2 text-[clamp(2.2rem,4.5vw,3.6rem)] leading-[1.05]">{o.title}</h1>
          <p className="mt-2 text-ivory/70">{nice(o.startsOn)}{o.endsOn ? ` – ${nice(o.endsOn)}` : ''} · {o.tip}</p>
          {(o.theme.length > 0 || o.avoid.length > 0) && (
            <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-ivory/70">
              {o.theme.length > 0 && <>Theme: {o.theme.map((c) => <span key={c} className="rounded-full bg-ivory/10 px-2 py-0.5 capitalize">{c}</span>)}</>}
              {o.avoid.length > 0 && <>Avoid: {o.avoid.map((c) => <span key={c} className="rounded-full bg-ivory/10 px-2 py-0.5 capitalize line-through">{c}</span>)}</>}
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <button type="button" onClick={() => board.mutate()} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-marigold px-5 text-sm font-bold text-ink"><Users className="size-4" aria-hidden /> Plan with family</button>
            <button type="button" onClick={() => setEditing(true)} className="min-h-11 rounded-full bg-ivory/10 px-5 text-sm font-bold">Edit</button>
          </div>
        </div>

        {days.length > 1 && (
          <div className="mt-8 flex flex-wrap items-center gap-2" role="tablist" aria-label="View">
            {(['looks', 'pack'] as const).map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className={cn('inline-flex min-h-11 items-center gap-2 rounded-full px-5 font-bold', tab === t ? 'bg-ink text-ivory' : 'bg-ink/5')}>
                {t === 'looks' ? <><Shirt className="size-4" aria-hidden /> Outfits by day</> : <><Luggage className="size-4" aria-hidden /> Packing list</>}
              </button>
            ))}
          </div>
        )}

        {tab === 'looks' && (
          <>
            {days.length > 1 && (
              <div className="mt-6 flex gap-2 overflow-x-auto pb-2">
                {days.map((d) => (
                  <button key={d} type="button" onClick={() => setDay(d)} aria-pressed={active === d}
                    className={cn('shrink-0 rounded-2xl px-4 py-2 text-left text-sm font-bold', active === d ? 'bg-kumkum text-ivory' : 'bg-ivory')}>
                    {nice(d)}<span className="block text-xs font-semibold opacity-70"><span aria-hidden>{OCCASION_EMOJI[o.days[d] ?? o.kind]}</span> {vocab.data?.occasions.find((x) => x.key === (o.days[d] ?? o.kind))?.label}{o.plan[d] ? ' · ✓' : ''}</span>
                  </button>
                ))}
              </div>
            )}
            {chosen.length > 0 && (
              <div className="mt-6 flex flex-wrap items-center gap-4 rounded-[24px] bg-ideal/12 p-4" data-testid="chosen">
                <div className="flex -space-x-4">{pieces(chosen).map((p) => <div key={p.id} className="size-16 rounded-2xl bg-ivory p-1"><GarmentImage piece={p} className="h-full w-full" /></div>)}</div>
                <p className="flex-1 font-bold">Your pick for {nice(active!)}</p>
                {active! <= today && <button type="button" onClick={() => worn.mutate()} className="min-h-11 rounded-full bg-ink px-5 text-sm font-bold text-ivory">I wore this</button>}
                <button type="button" onClick={() => plan.mutate([])} className="min-h-11 rounded-full px-4 text-sm font-bold underline">Change</button>
              </div>
            )}
            {sug.isLoading && <div className="py-16 text-kumkum"><RingsLoader label="Picking outfits" /></div>}
            {sug.data && sug.data.outfits.length === 0 && (
              <div className="mt-8 rounded-[24px] bg-ivory p-6" data-testid="missing">
                <p className="text-xl font-bold">Nothing in your wardrobe passes this dress code yet.</p>
                {sug.data.missing.length > 0 && <p className="mt-2 text-muted">Add a {sug.data.missing.join(', or a ').toLowerCase()} to My Wardrobe, and outfits will appear here.</p>}
                <Link to="/studio/wardrobe" className="mt-4 inline-flex min-h-11 items-center rounded-full bg-kumkum px-5 font-bold text-ivory">Add clothes</Link>
              </div>
            )}
            <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3" data-testid="suggestions">
              {sug.data?.outfits.map((s, i) => {
                const picked = chosen.length > 0 && s.itemIds.every((x) => chosen.includes(x))
                return (
                  <motion.article key={s.itemIds.join('-')} initial={{ opacity: 0, y: 24, rotateX: 12 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} transition={{ delay: i * 0.08 }}
                    className={cn('rounded-[28px] bg-ivory p-5 ring-1 ring-ink/5 [perspective:900px]', picked && 'ring-4 ring-ideal')}>
                    <div className="flex items-center justify-between">
                      <span className="font-display text-3xl text-kumkum">#{i + 1}</span>
                      <span className="rounded-full bg-ink px-3 py-1 text-xs font-bold text-marigold" title="How well it suits the occasion">{Math.round(Math.min(1, s.score) * 100)}% match</span>
                    </div>
                    <OutfitStack pieces={pieces(s.itemIds)} className="mt-2" />
                    <ul className="mt-2 grid gap-1 text-sm">
                      {s.reasons.map((r) => <li key={r} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-ideal" aria-hidden />{r}</li>)}
                      {s.warnings.map((r) => <li key={r} className="text-snug">! {r}</li>)}
                    </ul>
                    <p className="mt-2 text-sm text-muted">{pieces(s.itemIds).map((p) => p.name).join(' · ')}</p>
                    <button type="button" disabled={plan.isPending} onClick={() => plan.mutate(s.itemIds)}
                      className={cn('mt-4 min-h-12 w-full rounded-2xl font-bold transition-transform active:scale-95', picked ? 'bg-ideal text-ivory' : 'bg-ink text-ivory hover:-translate-y-0.5')}>
                      {picked ? 'Picked ✓' : 'Pick this outfit'}
                    </button>
                  </motion.article>
                )
              })}
            </div>
          </>
        )}

        {tab === 'pack' && <PackingList oid={oid} title={o.title} data={pack.data} loading={pack.isLoading} byId={byId} vocab={vocab.data} />}

        <div className="mt-16 max-w-sm">
          <HoldButton onConfirm={() => del.mutate()} busy={del.isPending}>Hold to delete this occasion</HoldButton>
        </div>
      </div>
      <AnimatePresence>
        {editing && vocab.data && <OccasionForm key="edit" vocab={vocab.data} startsOn={o.startsOn} existing={o} onClose={() => setEditing(false)} />}
      </AnimatePresence>
    </section>
  )
}

function PackingList({ oid, title, data, loading, byId, vocab }: {
  oid: number; title: string; data?: import('../lib/api').Packing; loading: boolean; byId: Map<number, WardrobeItem>; vocab?: Vocabulary
}) {
  const storeKey = `fv-pack-${oid}`
  const [ticked, setTicked] = useState<number[]>(() => { try { return JSON.parse(localStorage.getItem(storeKey) ?? '[]') } catch { return [] } })
  const toggle = (id: number) => {
    const next = ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id]
    setTicked(next)
    localStorage.setItem(storeKey, JSON.stringify(next))
  }
  if (loading || !data) return <div className="py-16 text-kumkum"><RingsLoader label="Packing" /></div>
  const packed = data.packed.map((i) => byId.get(i)).filter(Boolean) as WardrobeItem[]
  const share = `Packing for ${title}:\n` + packed.map((p) => `• ${p.name}`).join('\n')
  const done = packed.filter((p) => ticked.includes(p.id)).length
  return (
    <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_1.2fr]" data-testid="packing">
      <div className="rounded-[28px] bg-ink p-6 text-ivory">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-marigold">Pack these</p>
        <p className="mt-2 text-4xl"><span className="font-display">{packed.length}</span> pieces <span className="text-lg text-ivory/60">instead of {data.naive}</span></p>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-ivory/10"><motion.div className="h-full bg-marigold" animate={{ width: `${packed.length ? (done / packed.length) * 100 : 0}%` }} /></div>
        <ul className="mt-5 grid gap-2">
          {packed.map((p) => (
            <li key={p.id}>
              <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-ivory/5 p-2 hover:bg-ivory/10">
                <input type="checkbox" checked={ticked.includes(p.id)} onChange={() => toggle(p.id)} className="size-5 accent-[#F0A830]" />
                <span className="size-11 shrink-0 rounded-xl bg-ivory p-1"><GarmentImage piece={p} className="h-full w-full" /></span>
                <span className={cn('font-semibold', ticked.includes(p.id) && 'text-ivory/50 line-through')}>{p.name}</span>
              </label>
            </li>
          ))}
        </ul>
        <a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#25D366] px-5 text-sm font-bold text-ink"><Share2 className="size-4" aria-hidden /> Send list on WhatsApp</a>
      </div>
      <ol className="grid gap-3">
        {data.days.map((d) => (
          <li key={d.date} className="flex items-center gap-4 rounded-[22px] bg-ivory p-4">
            <span className="w-24 shrink-0 text-sm font-bold">{nice(d.date)}<span className="block text-xs text-muted"><span aria-hidden>{OCCASION_EMOJI[d.occasion]}</span> {vocab?.occasions.find((x) => x.key === d.occasion)?.label}</span></span>
            {d.itemIds.length ? (
              <span className="flex flex-wrap gap-2">{d.itemIds.map((i) => byId.get(i)).filter(Boolean).map((p) => (
                <span key={p!.id} className="size-14 rounded-xl bg-paper p-1" title={p!.name}><GarmentImage piece={p!} className="h-full w-full" /></span>
              ))}</span>
            ) : <span className="text-sm text-snug">Missing: {d.missing?.join(', ')}</span>}
          </li>
        ))}
      </ol>
    </div>
  )
}
