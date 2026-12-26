import { motion } from 'motion/react'
import { FileText, Flame, Globe, Heart, IndianRupee, Lock, Pencil, Plus, Scissors, ShoppingBag, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { RingsLoader } from '../components/RingsLoader'
import { TiltCard } from '../components/TiltCard'
import { useToast } from '../components/Toast'
import { ApiError, designs, makers, type Design, type TemplateKey } from '../lib/api'

const STARTS: { key: TemplateKey; label: string; emoji: string }[] = [
  { key: 'kurta', label: 'Kurta', emoji: '🥻' }, { key: 'kurti', label: 'Short kurti', emoji: '👚' }, { key: 'blouse', label: 'Blouse', emoji: '🎽' },
  { key: 'shirt', label: 'Shirt', emoji: '👔' }, { key: 'dress', label: 'A-line dress', emoji: '👗' },
]

/** Your designs: open, get the spec sheet, try on, publish, delete. */
export default function MyDesigns() {
  const toast = useToast()
  const [list, setList] = useState<Design[] | null>(null)
  const [confirm, setConfirm] = useState<number | null>(null)
  const [selling, setSelling] = useState<number | null>(null)
  const [price, setPrice] = useState('199')
  useEffect(() => { designs.list().then((r) => setList(r.designs)).catch(() => { setList([]); toast("We couldn't load your designs.") }) }, [toast])

  async function publish(d: Design) {
    try {
      const r = d.published ? await designs.unpublish(d.id) : await designs.publish(d.id)
      setList((xs) => xs!.map((x) => (x.id === d.id ? r.design : x)))
      toast(r.design.published ? 'Published to the Trend Board' : 'Taken off the Trend Board')
    } catch (e) { toast(e instanceof ApiError ? e.message : "That didn't work.") }
  }
  async function sell(d: Design) {
    try {
      const r = await makers.list(d.id, Number(price))
      setList((xs) => xs!.map((x) => (x.id === d.id ? { ...x, forSale: { listingId: r.listing.id, priceInr: r.listing.priceInr, note: r.listing.note } } : x)))
      setSelling(null); toast(`In the Creator Shop for ₹${r.listing.priceInr}`)
    } catch (e) { toast(e instanceof ApiError ? e.message : "That didn't work.") }
  }
  async function unsell(d: Design) {
    try { await makers.unlist(d.id); setList((xs) => xs!.map((x) => (x.id === d.id ? { ...x, forSale: null } : x))); toast('Taken out of the Creator Shop') }
    catch { toast("That didn't work.") }
  }
  async function remove(d: Design) {
    try { await designs.remove(d.id); setList((xs) => xs!.filter((x) => x.id !== d.id)); toast('Design deleted') }
    catch { toast("We couldn't delete that design.") } finally { setConfirm(null) }
  }

  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px]">
      <div className="wrap">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Design Studio</p>
            <h1 className="mt-2 text-5xl leading-[1.02]">My designs</h1>
            <p className="mt-3 text-lg text-muted">Design a garment, try it on yourself, and print a spec sheet your tailor can stitch from, made to your measurements.</p>
          </div>
          <Link to="/trends" className="inline-flex min-h-12 items-center gap-2 rounded-full border-2 border-ink/15 bg-white px-5 font-bold"><Flame className="size-4 text-kumkum" aria-hidden /> Trend Board</Link>
        </div>

        <h2 className="mt-10 text-sm font-bold uppercase tracking-[0.14em] text-muted">Start a new design</h2>
        <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {STARTS.map((s, i) => (
            <motion.li key={s.key} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
              <Link to={`/studio/designs/new?template=${s.key}`} className="group flex min-h-28 flex-col items-center justify-center gap-2 rounded-[24px] bg-white font-bold shadow-[0_10px_24px_-18px_rgb(22_18_15/.6)] transition-transform hover:-translate-y-1 active:translate-y-0">
                <span className="text-4xl transition-transform group-hover:scale-110 group-hover:rotate-[-6deg]" aria-hidden>{s.emoji}</span>
                <span className="inline-flex items-center gap-1"><Plus className="size-4" aria-hidden /> {s.label}</span>
              </Link>
            </motion.li>
          ))}
        </ul>

        {list === null ? (
          <div className="grid min-h-[30vh] place-items-center text-kumkum"><RingsLoader label="Loading your designs" /></div>
        ) : list.length === 0 ? (
          <p className="mt-10 rounded-[28px] border-2 border-dashed border-ink/15 p-10 text-center text-muted">No designs yet. Pick a garment above, or <Link to="/trends" className="font-bold underline">remix one from the Trend Board</Link>.</p>
        ) : (
          <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3" data-testid="my-designs">
            {list.map((d) => (
              <li key={d.id} data-testid="my-design">
                <TiltCard className="h-full">
                  <article className="flex h-full flex-col overflow-hidden rounded-[28px] bg-white shadow-[0_18px_40px_-24px_rgb(22_18_15/.45)]">
                    <Link to={`/studio/designs/${d.id}`} className="relative grid aspect-[5/4] place-items-center bg-[radial-gradient(circle_at_50%_35%,#fff,var(--color-sand))] p-5">
                      {d.thumb ? <img src={d.thumb} alt={d.summary} className="max-h-full w-auto drop-shadow-[0_14px_18px_rgb(22_18_15/.25)]" draggable={false} /> : <Pencil className="size-10 text-muted" aria-hidden />}
                      <span className="absolute left-4 top-4 inline-flex items-center gap-1 rounded-full bg-white/85 px-3 py-1 text-xs font-bold">
                        {d.bought ? <><ShoppingBag className="size-3.5" aria-hidden /> Bought</> : d.hidden ? 'Hidden after reports' : d.published ? <><Globe className="size-3.5" aria-hidden /> Published · <Heart className="size-3.5" aria-hidden /> {d.votes}</> : <><Lock className="size-3.5" aria-hidden /> Private</>}
                      </span>
                    </Link>
                    <div className="flex flex-1 flex-col p-5">
                      <h3 className="font-display text-2xl leading-tight">{d.name}</h3>
                      {d.remixOfName && <p className="text-sm text-muted">{d.bought ? 'Bought from' : 'Remix of'} {d.remixOfName}</p>}
                      {d.forSale && <p className="mt-1 inline-flex w-fit items-center gap-1 rounded-full bg-marigold/30 px-2.5 py-0.5 text-xs font-bold" data-testid="for-sale"><IndianRupee className="size-3" aria-hidden />{d.forSale.priceInr} in the Creator Shop</p>}
                      <p className="mt-1 line-clamp-2 text-sm text-muted">{d.summary}</p>
                      <div className="mt-auto flex flex-wrap gap-2 pt-4">
                        <Link to={`/studio/designs/${d.id}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-bold text-ivory"><Pencil className="size-4" aria-hidden /> Edit</Link>
                        <Link to={`/studio/designs/${d.id}/spec`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink/5 px-4 text-sm font-bold"><FileText className="size-4" aria-hidden /> Spec sheet</Link>
                        <Link to={`/trial-room?design=${d.id}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-peacock px-4 text-sm font-bold text-ivory"><Sparkles className="size-4" aria-hidden /> Try on</Link>
                        <Link to={`/tailors?service=${d.template}&design=${d.id}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-kumkum px-4 text-sm font-bold text-ivory"><Scissors className="size-4" aria-hidden /> Stitch it</Link>
                        {!d.bought && <button type="button" onClick={() => publish(d)} disabled={!d.thumb} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-marigold/40 px-4 text-sm font-bold disabled:opacity-50">
                          {d.published ? 'Unpublish' : 'Publish'}
                        </button>}
                        {d.published && !d.bought && !d.remixOf && !d.hidden && (d.forSale
                          ? <button type="button" onClick={() => unsell(d)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink/5 px-4 text-sm font-bold">Stop selling</button>
                          : <button type="button" onClick={() => setSelling(selling === d.id ? null : d.id)} aria-expanded={selling === d.id} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-ink/5 px-4 text-sm font-bold"><IndianRupee className="size-4" aria-hidden /> Sell</button>)}
                        {confirm === d.id ? (
                          <button type="button" onClick={() => remove(d)} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-kumkum px-4 text-sm font-bold text-ivory">Delete for good?</button>
                        ) : (
                          <button type="button" onClick={() => setConfirm(d.id)} aria-label={`Delete ${d.name}`} className="grid size-11 place-items-center rounded-full bg-ink/5 hover:bg-kumkum/15"><Trash2 className="size-4" aria-hidden /></button>
                        )}
                      </div>
                      {selling === d.id && (
                        <form onSubmit={(e) => { e.preventDefault(); sell(d) }} className="mt-3 flex items-center gap-2 rounded-2xl bg-marigold/20 p-2" data-testid="sell-form">
                          <label className="flex flex-1 items-center gap-1 pl-2 font-bold">₹<input aria-label="Price in rupees" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} className="min-h-10 w-full rounded-xl bg-white px-3 outline-none ring-2 ring-transparent focus:ring-ink" /></label>
                          <button type="submit" className="min-h-10 rounded-xl bg-ink px-4 text-sm font-bold text-ivory">Put on sale</button>
                        </form>
                      )}
                    </div>
                  </article>
                </TiltCard>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
