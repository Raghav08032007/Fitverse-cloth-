import { AnimatePresence, motion } from 'motion/react'
import { Heart, ShoppingBag, Sparkles, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Chip, inr } from '../components/Bits'
import { DesignPicture } from '../components/DesignPicture'
import { RingsLoader } from '../components/RingsLoader'
import { TiltCard } from '../components/TiltCard'
import { useToast } from '../components/Toast'
import { ApiError, makers, type Listing, type TemplateKey } from '../lib/api'
import { useMe } from '../lib/auth'

const GARMENTS: [TemplateKey, string][] = [['kurta', 'Kurtas'], ['kurti', 'Kurtis'], ['blouse', 'Blouses'], ['shirt', 'Shirts'], ['dress', 'Dresses']]
const STATUS: Record<string, string> = {
  requested: 'Asked: waiting for the designer', awaiting_payment: 'Pay the designer', completed: 'Yours: in My designs',
  declined: 'Declined', cancelled: 'Cancelled',
}

/** Creator Shop: designers' paid templates. Ask for one; pay the designer directly; get your own copy. */
export default function CreatorShop() {
  const toast = useToast()
  const nav = useNavigate()
  const { data: me } = useMe()
  const [garment, setGarment] = useState<TemplateKey | null>(null)
  const [list, setList] = useState<Listing[] | null>(null)
  const [asking, setAsking] = useState<Listing | null>(null)
  const [message, setMessage] = useState('')

  const load = useCallback(() => makers.shop(garment ?? undefined).then((r) => setList(r.listings)).catch(() => setList([])), [garment])
  useEffect(() => { load() }, [load])

  async function ask(e: React.FormEvent) {
    e.preventDefault()
    if (!asking) return
    try { await makers.ask(asking.id, message); toast(`Asked ${asking.designer}. They'll tell you how to pay.`); setAsking(null); setMessage(''); load() }
    catch (e) { toast(e instanceof ApiError ? e.message : "That didn't go through.") }
  }

  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px]">
      <div className="wrap">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Creator Shop</p>
            <h1 className="mt-2 text-5xl leading-[1.02]">Designs by people like you</h1>
            <p className="mt-3 text-lg text-muted">Buy a design and it's yours to stitch at your size and edit. You pay the designer directly; FitVerse takes nothing.</p>
          </div>
          {me && <Link to="/studio/requests" className="inline-flex min-h-12 items-center gap-2 rounded-full border-2 border-ink/15 bg-white px-5 font-bold"><ShoppingBag className="size-4" aria-hidden /> My requests</Link>}
        </div>
        <div className="mt-6 flex flex-wrap gap-2">
          <Chip on={garment === null} onClick={() => setGarment(null)}>Everything</Chip>
          {GARMENTS.map(([k, l]) => <Chip key={k} on={garment === k} onClick={() => setGarment(k)}>{l}</Chip>)}
        </div>

        {list === null ? <div className="grid min-h-[30vh] place-items-center text-kumkum"><RingsLoader label="Loading the shop" /></div>
          : list.length === 0 ? <p className="mt-10 rounded-[28px] border-2 border-dashed border-ink/15 p-10 text-center text-muted">Nothing for sale here yet. Designers: publish a design, then set a price from My designs.</p> : (
            <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3" data-testid="shop">
              {list.map((x, i) => (
                <motion.li key={x.id} initial={{ opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }} data-testid="listing" data-id={x.id}>
                  <TiltCard className="h-full">
                    <article className="flex h-full flex-col overflow-hidden rounded-[28px] bg-white shadow-[0_18px_40px_-24px_rgb(22_18_15/.45)]">
                      <div className="relative grid aspect-[4/5] place-items-center bg-[radial-gradient(circle_at_50%_35%,#fff,var(--color-sand))] p-5">
                        {x.design.thumb ? <img src={x.design.thumb} alt={x.design.summary} className="max-h-full w-auto drop-shadow-[0_14px_18px_rgb(22_18_15/.25)]" loading="lazy" />
                          : <DesignPicture params={x.design.params} alt={x.design.summary} className="max-h-full" />}
                        <motion.span initial={{ rotate: -14, scale: 0.7 }} animate={{ rotate: -6, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 12, delay: 0.2 }}
                          className="absolute right-4 top-4 rounded-2xl bg-marigold px-3 py-1.5 font-display text-2xl text-ink shadow-[0_6px_0_#b97c14]" data-testid="price">{inr(x.priceInr)}</motion.span>
                      </div>
                      <div className="flex flex-1 flex-col p-5">
                        <h2 className="font-display text-2xl leading-tight">{x.design.name}</h2>
                        <p className="text-sm text-muted">by {x.mine ? 'you' : x.designer} · <Heart className="inline size-3.5" aria-hidden /> {x.votes}</p>
                        <p className="mt-2 line-clamp-2 text-sm">{x.note ?? x.design.summary}</p>
                        <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                          {x.mine ? <span className="text-sm font-bold text-muted">Your listing</span>
                            : x.myRequest && !['declined', 'cancelled'].includes(x.myRequest.status) ? (
                              <Link to="/studio/requests" className="inline-flex min-h-11 items-center rounded-full bg-peacock-soft px-4 text-sm font-bold text-peacock" data-testid="my-request">{STATUS[x.myRequest.status]}</Link>
                            ) : (
                              <button type="button" onClick={() => (me ? setAsking(x) : nav('/signin', { state: { from: '/shop' } }))}
                                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-kumkum px-5 font-bold text-ivory shadow-[0_4px_0_var(--color-kumkum-deep)] active:translate-y-1 active:shadow-none">
                                <ShoppingBag className="size-4" aria-hidden /> Get it · {inr(x.priceInr)}
                              </button>
                            )}
                          <Link to={`/trial-room?design=${x.design.id}`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink/5 px-4 font-bold"><Sparkles className="size-4" aria-hidden /> Try it on</Link>
                        </div>
                      </div>
                    </article>
                  </TiltCard>
                </motion.li>
              ))}
            </ul>
          )}
      </div>

      <AnimatePresence>
        {asking && (
          <motion.div className="fixed inset-0 z-50 grid place-items-end bg-ink/50 p-4 backdrop-blur-sm sm:place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setAsking(null)}>
            <motion.form onSubmit={ask} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="ask-h"
              initial={{ y: 40, scale: 0.96 }} animate={{ y: 0, scale: 1 }} exit={{ y: 40, opacity: 0 }} className="w-full max-w-md rounded-[32px] bg-white p-6">
              <div className="flex items-start justify-between gap-4">
                <h2 id="ask-h" className="font-display text-3xl">Get “{asking.design.name}”</h2>
                <button type="button" onClick={() => setAsking(null)} aria-label="Close" className="grid size-11 place-items-center rounded-full bg-ink/5"><X className="size-5" aria-hidden /></button>
              </div>
              <ol className="mt-3 grid gap-1 text-sm text-muted">
                <li>1. {asking.designer} gets your request and replies with how to pay {inr(asking.priceInr)} (for example a UPI ID).</li>
                <li>2. You pay them directly.</li>
                <li>3. They mark it paid, and the design appears in your studio, ready to stitch at your size.</li>
              </ol>
              <label className="mt-4 block text-sm font-bold">Message (optional)
                <textarea autoFocus rows={2} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={300} className="mt-1 w-full rounded-2xl border-2 border-sand px-4 py-2 outline-none focus:border-ink" />
              </label>
              <button type="submit" className="mt-4 min-h-14 w-full rounded-2xl bg-kumkum text-lg font-bold text-ivory shadow-[0_6px_0_var(--color-kumkum-deep)] active:translate-y-1.5 active:shadow-none">Send request</button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
