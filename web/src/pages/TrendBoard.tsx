import { AnimatePresence, motion } from 'motion/react'
import { Factory, Flag, Flame, Heart, Repeat2, Shirt, ShoppingBag, Sparkles, Trophy, Clock } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { RingsLoader } from '../components/RingsLoader'
import { TiltCard } from '../components/TiltCard'
import { useToast } from '../components/Toast'
import { ApiError, designs, store, type Design, type TemplateKey } from '../lib/api'
import { useMe } from '../lib/auth'
import { cn } from '../lib/cn'

type Sort = 'rising' | 'top' | 'new'
const SORTS: { key: Sort; label: string; icon: typeof Flame; hint: string }[] = [
  { key: 'rising', label: 'Rising', icon: Flame, hint: 'Most votes lately: each vote counts half as much every two days' },
  { key: 'top', label: 'Top', icon: Trophy, hint: 'Most votes of all time' },
  { key: 'new', label: 'New', icon: Clock, hint: 'Just published' },
]
const GARMENTS: { key: TemplateKey | null; label: string }[] = [
  { key: null, label: 'All' }, { key: 'kurta', label: 'Kurtas' }, { key: 'kurti', label: 'Kurtis' },
  { key: 'blouse', label: 'Blouses' }, { key: 'shirt', label: 'Shirts' }, { key: 'dress', label: 'Dresses' },
]
const REASONS = [['offensive', 'Offensive'], ['copied', 'Copied from someone'], ['spam', 'Spam'], ['other', 'Something else']] as const

function VoteButton({ d, onVote }: { d: Design; onVote: (d: Design) => void }) {
  return (
    <button type="button" onClick={() => onVote(d)} aria-pressed={d.voted} disabled={d.mine}
      aria-label={d.mine ? `Your design has ${d.votes} votes` : `${d.voted ? 'Remove your vote' : 'Vote'} for ${d.name}, ${d.votes} votes`}
      className={cn('inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-bold transition-colors',
        d.voted ? 'bg-kumkum text-ivory' : 'bg-ink/5 text-ink hover:bg-kumkum/15', d.mine && 'cursor-default opacity-70')}>
      <motion.span key={String(d.voted)} initial={{ scale: 0.4 }} animate={{ scale: [1.35, 1] }} transition={{ type: 'spring', stiffness: 500, damping: 14 }}>
        <Heart className={cn('size-5', d.voted && 'fill-current')} aria-hidden />
      </motion.span>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={d.votes} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} className="tabular-nums" aria-hidden>{d.votes}</motion.span>
      </AnimatePresence>
      <span className="sr-only" data-testid="votes">{d.votes}</span>
    </button>
  )
}

function Card({ d, i, onVote, onRemix, onReport, brand }: { d: Design; i: number; onVote: (d: Design) => void; onRemix: (d: Design) => void; onReport: (d: Design, r: (typeof REASONS)[number][0]) => void; brand?: boolean }) {
  const [menu, setMenu] = useState(false)
  return (
    <motion.li layout initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }} data-testid="trend-card" data-id={d.id}>
      <TiltCard className="h-full">
        <article className="flex h-full flex-col overflow-hidden rounded-[28px] bg-white shadow-[0_18px_40px_-24px_rgb(22_18_15/.45)]">
          <div className="relative grid aspect-[4/5] place-items-center bg-[radial-gradient(circle_at_50%_35%,#fff,var(--color-sand))] p-5">
            {d.thumb ? <img src={d.thumb} alt={d.summary} className="max-h-full w-auto drop-shadow-[0_14px_18px_rgb(22_18_15/.25)]" loading="lazy" draggable={false} />
              : <Shirt className="size-16 text-muted" aria-hidden />}
            {d.rising != null && d.rising > 0 && i < 3 && (
              <span className="absolute left-4 top-4 inline-flex items-center gap-1 rounded-full bg-marigold px-3 py-1 text-xs font-bold text-ink"><Flame className="size-3.5" aria-hidden /> #{i + 1}</span>
            )}
            <div className="absolute right-3 top-3">
              <button type="button" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label={`Report ${d.name}`}
                className="grid size-10 place-items-center rounded-full bg-white/80 text-muted hover:text-ink"><Flag className="size-4" aria-hidden /></button>
              {menu && (
                <ul className="absolute right-0 z-10 mt-2 w-52 overflow-hidden rounded-2xl bg-ink text-ivory shadow-xl" role="menu">
                  {REASONS.map(([k, label]) => (
                    <li key={k}><button type="button" role="menuitem" className="block min-h-11 w-full px-4 text-left text-sm hover:bg-ivory/10"
                      onClick={() => { setMenu(false); onReport(d, k) }}>{label}</button></li>
                  ))}
                </ul>
              )}
            </div>
          </div>
          <div className="flex flex-1 flex-col p-5">
            <h3 className="font-display text-2xl leading-tight">{d.name}</h3>
            <p className="mt-1 text-sm text-muted">by {d.mine ? 'you' : d.author}{d.remixOfName && <> · remix of <span className="font-bold">{d.remixOfName}</span></>}</p>
            <p className="mt-2 line-clamp-2 text-sm">{d.summary}</p>
            <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
              <VoteButton d={d} onVote={onVote} />
              {d.forSale && !d.mine ? (
                <Link to="/shop" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-marigold px-4 font-bold text-ink" data-testid="buy">
                  <ShoppingBag className="size-4" aria-hidden /> Get it · ₹{d.forSale.priceInr}
                </Link>
              ) : (
                <button type="button" onClick={() => onRemix(d)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink/5 px-4 font-bold hover:bg-peacock/15">
                  <Repeat2 className="size-5" aria-hidden /> Remix
                </button>
              )}
              <Link to={`/trial-room?design=${d.id}`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-peacock px-4 font-bold text-ivory">
                <Sparkles className="size-4" aria-hidden /> Try it on
              </Link>
              {brand && !d.mine && (
                <Link to={`/brand/maker?design=${d.id}`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 font-bold text-ivory" data-testid="produce">
                  <Factory className="size-4" aria-hidden /> Ask to produce
                </Link>
              )}
            </div>
          </div>
        </article>
      </TiltCard>
    </motion.li>
  )
}

/** People's designs: vote, remix into your own studio, try on. Open to everyone; voting needs an account. */
export default function TrendBoard() {
  const toast = useToast()
  const nav = useNavigate()
  const { data: me } = useMe()
  const [sort, setSort] = useState<Sort>('rising')
  const [garment, setGarment] = useState<TemplateKey | null>(null)
  const [list, setList] = useState<Design[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [hasBrand, setHasBrand] = useState(false)
  useEffect(() => { if (me) store.myBrand().then((r) => setHasBrand(!!r.brand)).catch(() => {}) }, [me])

  const load = useCallback(async (offset = 0) => {
    setLoading(true)
    try {
      const r = await designs.trends(sort, garment ?? undefined, offset)
      setList((xs) => (offset ? [...xs, ...r.designs] : r.designs)); setTotal(r.total)
    } catch { toast("We couldn't load the Trend Board.") } finally { setLoading(false) }
  }, [sort, garment, toast])
  useEffect(() => { load(0) }, [load])

  const needAccount = (what: string) => { toast(`Sign in to ${what}.`); nav('/signin', { state: { from: '/trends' } }) }

  async function vote(d: Design) {
    if (!me) return needAccount('vote')
    if (d.mine) return
    const flip = (x: Design, votes: number, voted: boolean) => (x.id === d.id ? { ...x, votes, voted } : x)
    setList((xs) => xs.map((x) => flip(x, x.votes + (d.voted ? -1 : 1), !d.voted)))   // show it at once
    try {
      const r = d.voted ? await designs.unvote(d.id) : await designs.vote(d.id)
      setList((xs) => xs.map((x) => flip(x, r.votes, r.voted)))
    } catch (e) {
      setList((xs) => xs.map((x) => flip(x, d.votes, d.voted)))
      toast(e instanceof ApiError ? e.message : "That vote didn't go through.")
    }
  }
  async function remix(d: Design) {
    if (!me) return needAccount('remix designs')
    try {
      const r = await designs.remix(d.id)
      toast(`"${r.design.name}" is in your studio`)
      nav(`/studio/designs/${r.design.id}`)
    } catch (e) { toast(e instanceof ApiError ? e.message : "We couldn't copy that design.") }
  }
  async function report(d: Design, reason: (typeof REASONS)[number][0]) {
    if (!me) return needAccount('report a design')
    try {
      const r = await designs.report(d.id, reason)
      toast(r.hidden ? 'Thanks. That design is now hidden while it is checked.' : 'Thanks for telling us.')
      if (r.hidden) setList((xs) => xs.filter((x) => x.id !== d.id))
    } catch (e) { toast(e instanceof ApiError ? e.message : "We couldn't send that report.") }
  }

  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px]">
      <div className="wrap">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Trend Board</p>
            <h1 className="mt-2 text-5xl leading-[1.02] sm:text-6xl">What people are designing.</h1>
            <p className="mt-4 text-lg text-muted">Vote for the ones you'd wear, remix one into your own studio, or try it on. Every design is made to measure for whoever stitches it.</p>
          </div>
          <Link to="/studio/designs/new" className="inline-flex min-h-14 items-center gap-2 rounded-2xl bg-kumkum px-6 text-[15px] font-bold text-ivory shadow-[0_6px_0_var(--color-kumkum-deep)] transition-transform hover:-translate-y-0.5 active:translate-y-1 active:shadow-none">
            <Sparkles className="size-5" aria-hidden /> Design your own
          </Link>
        </div>

        <div className="mt-10 flex flex-wrap items-center gap-3" role="tablist" aria-label="Sort designs">
          {SORTS.map(({ key, label, icon: Icon, hint }) => (
            <button key={key} type="button" role="tab" aria-selected={sort === key} title={hint} onClick={() => setSort(key)}
              className={cn('relative inline-flex min-h-12 items-center gap-2 rounded-full px-5 font-bold', sort === key ? 'text-ivory' : 'text-ink hover:bg-ink/5')}>
              {sort === key && <motion.span layoutId="sort-pill" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
              <Icon className="relative size-4" aria-hidden /><span className="relative">{label}</span>
            </button>
          ))}
          <span className="mx-2 hidden h-8 w-px bg-ink/10 sm:block" aria-hidden />
          <div className="flex flex-wrap gap-2" aria-label="Garment">
            {GARMENTS.map((g) => (
              <button key={g.label} type="button" aria-pressed={garment === g.key} onClick={() => setGarment(g.key)}
                className={cn('min-h-11 rounded-full border-2 px-4 text-sm font-bold', garment === g.key ? 'border-peacock bg-peacock text-ivory' : 'border-ink/10 hover:border-peacock/50')}>{g.label}</button>
            ))}
          </div>
        </div>
        <p className="mt-3 text-sm text-muted">{SORTS.find((s) => s.key === sort)!.hint}.</p>

        {loading && list.length === 0 ? (
          <div className="grid min-h-[40vh] place-items-center text-kumkum"><RingsLoader label="Loading designs" /></div>
        ) : list.length === 0 ? (
          <div className="mt-14 rounded-[28px] border-2 border-dashed border-ink/15 p-12 text-center">
            <p className="font-display text-3xl">Nothing here yet.</p>
            <p className="mt-2 text-muted">Be the first: design something and publish it.</p>
          </div>
        ) : (
          <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-testid="trend-grid">
            {list.map((d, i) => <Card key={d.id} d={d} i={i} onVote={vote} onRemix={remix} onReport={report} brand={hasBrand} />)}
          </ul>
        )}
        {list.length < total && (
          <div className="mt-10 text-center">
            <button type="button" onClick={() => load(list.length)} className="min-h-12 rounded-full border-2 border-ink/15 px-8 font-bold" disabled={loading}>{loading ? 'Loading…' : 'Show more'}</button>
          </div>
        )}
      </div>
    </section>
  )
}
