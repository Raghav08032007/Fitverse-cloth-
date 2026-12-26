import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, CalendarDays, Check, IndianRupee, Lock, MapPin, MessageCircle, Phone, Printer, Ruler, Scissors, Send, ShieldCheck, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { inr, Stars, StarPicker } from '../components/Bits'
import { DesignPicture } from '../components/DesignPicture'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { ApiError, MEASURE_LABEL, tailors, type MeasureKey, type Order, type OrderStatus, type SpecRow } from '../lib/api'
import { cn } from '../lib/cn'

const STEPS: { key: OrderStatus; label: string }[] = [
  { key: 'requested', label: 'Requested' }, { key: 'accepted', label: 'Accepted' }, { key: 'cutting', label: 'Stitching' },
  { key: 'trial', label: 'Trial' }, { key: 'ready', label: 'Ready' }, { key: 'delivered', label: 'Delivered' },
]
const STEP_INDEX: Record<OrderStatus, number> = { requested: 0, accepted: 1, cutting: 2, trial: 3, ready: 4, delivered: 5, declined: 0, cancelled: 0 }
const MOVE_LABEL: Partial<Record<OrderStatus, string>> = {
  accepted: 'Accept', declined: 'Decline', cutting: 'Start stitching', trial: 'Ready for trial', ready: 'Ready to collect',
  delivered: 'Mark delivered', cancelled: 'Cancel order',
}
const TONE: Record<OrderStatus, string> = {
  requested: 'bg-marigold/30', accepted: 'bg-peacock-soft text-peacock', cutting: 'bg-peacock-soft text-peacock', trial: 'bg-peacock-soft text-peacock',
  ready: 'bg-ideal/15 text-ideal', delivered: 'bg-ink/10', declined: 'bg-kumkum/10 text-kumkum-deep', cancelled: 'bg-ink/10 text-muted',
}

export function StatusPill({ o }: { o: Order }) {
  return <span className={cn('inline-flex items-center rounded-full px-3 py-1 text-xs font-bold', TONE[o.status])} data-testid="status">{o.statusLabel}</span>
}

export function OrderCard({ o, asTailor, i = 0 }: { o: Order; asTailor?: boolean; i?: number }) {
  return (
    <motion.li initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }} data-testid="order-card" data-code={o.code}>
      <Link to={`/studio/orders/${o.code}`} className="flex items-center gap-4 rounded-[24px] bg-white p-4 shadow-[0_14px_30px_-22px_rgb(22_18_15/.6)] transition-transform hover:-translate-y-0.5">
        <span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-2xl bg-[radial-gradient(circle_at_50%_35%,#fff,var(--color-sand))]">
          {o.design ? <DesignPicture params={o.design.params} alt="" className="max-h-[72px]" /> : <Scissors className="size-7 text-muted" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2"><b className="font-display text-xl">{o.design?.name ?? o.garment ?? o.serviceLabel}</b><StatusPill o={o} /></span>
          <span className="block text-sm text-muted">{o.serviceLabel} · {asTailor ? `for ${o.customer}` : o.tailor?.name} · {o.code}</span>
          {o.dueDate && !o.closed && <span className="mt-0.5 block text-sm font-bold">Ready by {fmtDate(o.dueDate)}{o.quoteInr ? ` · ${inr(o.quoteInr)}` : ''}</span>}
        </span>
      </Link>
    </motion.li>
  )
}

const fmtDate = (d: string) => new Date(d + (d.length === 10 ? 'T00:00:00' : '')).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const fmtTime = (d: string) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** The customer's orders. */
export default function MyOrders() {
  const toast = useToast()
  const [list, setList] = useState<Order[] | null>(null)
  useEffect(() => { tailors.myOrders().then((r) => setList(r.orders)).catch(() => { setList([]); toast("We couldn't load your orders.") }) }, [toast])
  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px]">
      <div className="wrap max-w-4xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Tailor Connect</p>
            <h1 className="mt-2 text-5xl leading-[1.02]">My orders</h1>
          </div>
          <Link to="/tailors" className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-kumkum px-5 font-bold text-ivory shadow-[0_5px_0_var(--color-kumkum-deep)] active:translate-y-1 active:shadow-none"><Scissors className="size-5" aria-hidden /> Find a tailor</Link>
        </div>
        {list === null ? <div className="grid min-h-[30vh] place-items-center text-kumkum"><RingsLoader label="Loading your orders" /></div>
          : list.length === 0 ? <p className="mt-10 rounded-[28px] border-2 border-dashed border-ink/15 p-10 text-center text-muted">No orders yet. Book an alteration, or have one of your designs stitched.</p>
            : <ul className="mt-8 grid gap-3">{list.map((o, i) => <OrderCard key={o.code} o={o} i={i} />)}</ul>}
      </div>
    </section>
  )
}

function Timeline({ o }: { o: Order }) {
  const at = STEP_INDEX[o.status]
  const stopped = o.status === 'declined' || o.status === 'cancelled'
  return (
    <ol className="relative mt-6 grid grid-cols-6 gap-1" aria-label="Order progress" data-testid="timeline">
      <span className="absolute left-[8%] right-[8%] top-5 h-1 rounded-full bg-ink/10" aria-hidden />
      <motion.span className={cn('absolute left-[8%] top-5 h-1 origin-left rounded-full', stopped ? 'bg-ink/25' : 'bg-marigold')} aria-hidden
        initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        style={{ width: `${(at / (STEPS.length - 1)) * 84}%` }} />
      {STEPS.map((s, i) => {
        const done = !stopped && i <= at
        const now = !stopped && i === at
        return (
          <li key={s.key} className="relative grid justify-items-center gap-1.5 text-center" aria-current={now ? 'step' : undefined}>
            <motion.span initial={{ scale: 0.4 }} animate={{ scale: now ? [1, 1.15, 1] : 1 }} transition={now ? { duration: 1.6, repeat: Infinity } : { delay: i * 0.06 }}
              className={cn('grid size-10 place-items-center rounded-full ring-4 ring-paper', done ? 'bg-marigold text-ink' : 'bg-white text-ink/30')}>
              {done && !now ? <Check className="size-5" aria-hidden /> : <span className="text-sm font-bold">{i + 1}</span>}
            </motion.span>
            <span className={cn('text-[11px] font-bold leading-tight sm:text-xs', done ? 'text-ink' : 'text-muted')}>{s.label}</span>
          </li>
        )
      })}
    </ol>
  )
}

/** One order: the same page for the customer and the tailor, showing what each may see. */
export function OrderPage() {
  const { code = '' } = useParams()
  const toast = useToast()
  const [o, setO] = useState<Order | null>(null)
  const [asTailor, setAsTailor] = useState(false)
  const [missing, setMissing] = useState(false)
  const [msg, setMsg] = useState('')
  const [accepting, setAccepting] = useState(false)
  const [quote, setQuote] = useState('')
  const [due, setDue] = useState(() => new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10))
  const [note, setNote] = useState('')
  const [stars, setStars] = useState(0)
  const [review, setReview] = useState('')
  const [spec, setSpec] = useState<SpecRow[] | null>(null)
  const [busy, setBusy] = useState(false)
  const chatEnd = useRef<HTMLDivElement>(null)
  // every load or change takes a number; a reply is used only if nothing newer started since,
  // so a slow background refresh can't undo a status change made a moment later
  const seq = useRef(0)

  const load = useCallback(async () => {
    const mine = ++seq.current
    try {
      const r = await tailors.order(code)
      if (mine === seq.current) { setO(r.order); setAsTailor(r.asTailor) }
    } catch { if (mine === seq.current) setMissing(true) }
  }, [code])
  useEffect(() => { load() }, [load])
  // new messages from the other side show up without reloading
  useEffect(() => {
    if (!o || o.closed) return
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') load() }, 15_000)
    return () => window.clearInterval(t)
  }, [o?.closed, load]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: 'nearest' }) }, [o?.messages?.length])
  useEffect(() => {
    setSpec(null)
    if (!o?.design) return
    const canSee = asTailor ? ['accepted', 'cutting', 'trial', 'ready'].includes(o.status) : true
    if (canSee) tailors.spec(o.code).then((r) => setSpec(r.spec.measurements)).catch(() => {})
  }, [o?.status, o?.code, asTailor]) // eslint-disable-line react-hooks/exhaustive-deps

  async function act(status: OrderStatus, extra: { quoteInr?: number; dueDate?: string } = {}) {
    if (!o) return
    setBusy(true)
    seq.current++
    try {
      const r = await tailors.move(o.code, { status, note: note.trim() || undefined, ...extra })
      setO(r.order); setNote(''); setAccepting(false)
      toast(r.order.statusLabel)
    } catch (e) { toast(e instanceof ApiError ? e.message : "That didn't work.") } finally { setBusy(false) }
  }
  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!o || !msg.trim()) return
    seq.current++
    try { const r = await tailors.message(o.code, msg); setO(r.order); setMsg('') } catch (e) { toast(e instanceof ApiError ? e.message : 'Message not sent.') }
  }
  async function rate(e: React.FormEvent) {
    e.preventDefault()
    if (!o || !stars) return
    seq.current++
    try { const r = await tailors.rate(o.code, stars, review); setO(r.order); toast('Thanks for rating') } catch (e) { toast(e instanceof ApiError ? e.message : "That didn't work.") }
  }

  if (missing) return <section className="wrap pb-20 pt-[120px]"><h1 className="text-4xl">That order doesn't exist.</h1><Link to="/studio/orders" className="mt-4 inline-block font-bold underline">My orders</Link></section>
  if (!o) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading the order" /></div>

  const t = o.tailor
  const moves = o.moves.filter((m) => m !== 'accepted')
  const measured = o.measurements ? (Object.entries(o.measurements) as [MeasureKey, number][]) : []
  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px] print:pt-4">
      <div className="wrap max-w-5xl">
        <Link to={asTailor ? '/studio/tailor' : '/studio/orders'} className="inline-flex min-h-11 items-center gap-2 font-bold text-muted hover:text-ink print:hidden"><ArrowLeft className="size-4" aria-hidden /> {asTailor ? 'Tailor Desk' : 'My orders'}</Link>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Order {o.code}</p>
            <h1 className="mt-1 text-4xl leading-tight sm:text-5xl">{o.design?.name ?? o.garment ?? o.serviceLabel}</h1>
            <p className="mt-1 text-muted">{o.serviceLabel} · {asTailor ? <>for <b className="text-ink">{o.customer}</b></> : <>with <Link to={`/tailors/${t?.slug}`} className="font-bold text-ink underline">{t?.name}</Link></>} · booked {fmtTime(o.createdAt)}</p>
          </div>
          <StatusPill o={o} />
        </div>
        <Timeline o={o} />

        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_380px]">
          <div className="grid gap-6">
            {/* what's being made */}
            <div className="flex gap-5 rounded-[28px] bg-white p-5 shadow-[0_16px_36px_-26px_rgb(22_18_15/.6)]">
              <span className="grid w-32 shrink-0 place-items-center rounded-2xl bg-[radial-gradient(circle_at_50%_35%,#fff,var(--color-sand))] p-2">
                {o.design ? <DesignPicture params={o.design.params} alt={o.design.summary} className="max-h-40" /> : <Scissors className="size-10 text-muted" aria-hidden />}
              </span>
              <dl className="grid content-start gap-2 text-sm">
                {o.design && <div><dt className="font-bold">Design</dt><dd className="text-muted">{o.design.summary}</dd></div>}
                {o.garment && <div><dt className="font-bold">Garment</dt><dd className="text-muted">{o.garment}</dd></div>}
                {o.work && <div><dt className="font-bold">What to do</dt><dd>{o.work}</dd></div>}
                {o.notes && <div><dt className="font-bold">Notes</dt><dd className="text-muted">{o.notes}</dd></div>}
                <div><dt className="font-bold">Handover</dt><dd className="text-muted">{o.handover === 'home_visit' ? 'Home visit' : 'Customer drops it off'}</dd></div>
                {o.quoteInr != null && <div className="flex flex-wrap gap-4"><span className="inline-flex items-center gap-1 font-bold"><IndianRupee className="size-4" aria-hidden />{inr(o.quoteInr).slice(1)}</span>{o.dueDate && <span className="inline-flex items-center gap-1 font-bold"><CalendarDays className="size-4" aria-hidden /> ready by {fmtDate(o.dueDate)}</span>}</div>}
              </dl>
            </div>

            {/* measurements and spec */}
            <div className="rounded-[28px] bg-white p-5 shadow-[0_16px_36px_-26px_rgb(22_18_15/.6)]" data-testid="measurements">
              <h2 className="flex items-center gap-2 font-display text-2xl"><Ruler className="size-5" aria-hidden /> Measurements</h2>
              {o.measurementsWiped ? (
                <p className="mt-2 inline-flex items-center gap-2 text-sm text-muted"><ShieldCheck className="size-4 text-ideal" aria-hidden /> The order is closed, so the measurements were removed from it.</p>
              ) : !o.measurementsShared ? (
                <p className="mt-2 text-sm text-muted">Not shared with this order.</p>
              ) : asTailor && !o.measurements ? (
                <p className="mt-2 inline-flex items-center gap-2 text-sm text-muted"><Lock className="size-4" aria-hidden /> You'll see the customer's measurements once you accept the order.</p>
              ) : (
                <>
                  {!asTailor && <p className="mt-1 text-sm text-muted">{['accepted', 'cutting', 'trial', 'ready'].includes(o.status) ? `${t?.name} can see these until the order is delivered.` : o.status === 'requested' ? `${t?.name} will see these once they accept.` : ''}</p>}
                  <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {measured.map(([k, v]) => <div key={k} className="rounded-xl bg-paper px-3 py-2"><dt className="text-xs font-bold text-muted">{MEASURE_LABEL[k] ?? k}</dt><dd className="font-display text-xl">{v} cm</dd></div>)}
                  </dl>
                </>
              )}
              {spec && (
                <div className="mt-5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold">Spec sheet: finished garment</h3>
                    <button type="button" onClick={() => window.print()} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-ink/5 px-4 text-sm font-bold print:hidden"><Printer className="size-4" aria-hidden /> Print</button>
                  </div>
                  <table className="mt-2 w-full text-sm" data-testid="order-spec">
                    <thead><tr className="text-left text-muted"><th className="py-1">Measure</th><th className="py-1">தமிழ்</th><th className="py-1 text-right">cm</th></tr></thead>
                    <tbody>{spec.map((r) => <tr key={r.key} data-key={r.key} className="border-t border-ink/5"><td className="py-1.5 font-bold">{r.label}{r.estimated && <span className="ml-1 text-xs text-muted">(estimated)</span>}</td><td className="py-1.5 text-muted">{r.tamil}</td><td className="py-1.5 text-right font-display text-lg">{r.value.toFixed(1)}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </div>

            {/* messages */}
            <div className="rounded-[28px] bg-white p-5 shadow-[0_16px_36px_-26px_rgb(22_18_15/.6)] print:hidden">
              <h2 className="flex items-center gap-2 font-display text-2xl"><MessageCircle className="size-5" aria-hidden /> Messages</h2>
              <div className="mt-3 grid max-h-80 gap-2 overflow-y-auto pr-1" data-testid="messages">
                {(o.messages ?? []).length === 0 && <p className="text-sm text-muted">No messages yet.</p>}
                <AnimatePresence initial={false}>
                  {(o.messages ?? []).map((m) => (
                    <motion.p key={m.id} initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                      className={cn('max-w-[80%] rounded-2xl px-4 py-2 text-sm', m.mine ? 'ml-auto rounded-br-md bg-ink text-ivory' : 'rounded-bl-md bg-sand/60')}>
                      {m.body}<span className={cn('mt-0.5 block text-[11px]', m.mine ? 'text-ivory/60' : 'text-muted')}>{m.fromTailor ? (asTailor ? 'You' : t?.name) : (asTailor ? o.customer : 'You')} · {fmtTime(m.at)}</span>
                    </motion.p>
                  ))}
                </AnimatePresence>
                <div ref={chatEnd} />
              </div>
              {o.status !== 'declined' && o.status !== 'cancelled' && (
                <form onSubmit={send} className="mt-3 flex gap-2">
                  <label className="sr-only" htmlFor="msg">Message</label>
                  <input id="msg" value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} placeholder={asTailor ? `Message ${o.customer}` : `Message ${t?.name}`}
                    className="min-h-12 flex-1 rounded-2xl border-2 border-sand bg-paper px-4 outline-none focus:border-ink" />
                  <button type="submit" aria-label="Send" disabled={!msg.trim()} className="grid size-12 place-items-center rounded-2xl bg-peacock text-ivory transition active:scale-95 disabled:opacity-50"><Send className="size-5" aria-hidden /></button>
                </form>
              )}
            </div>
          </div>

          {/* actions */}
          <aside className="grid h-fit gap-4 lg:sticky lg:top-[96px] print:hidden">
            {!asTailor && t && (
              <div className="rounded-[28px] bg-ink p-5 text-ivory">
                <p className="font-display text-2xl">{t.name}</p>
                <p className="mt-1 inline-flex items-center gap-1 text-sm text-ivory/75"><MapPin className="size-4" aria-hidden /> {t.address ?? `${t.area}, ${t.city}`}</p>
                {t.phone ? <a href={`tel:+91${t.phone}`} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-marigold px-4 font-bold text-ink"><Phone className="size-4" aria-hidden /> {t.phone}</a>
                  : <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-ivory/60"><Lock className="size-3.5" aria-hidden /> Phone and address appear once they accept.</p>}
              </div>
            )}

            {(moves.length > 0 || o.moves.includes('accepted')) && (
              <div className="rounded-[28px] bg-white p-5 shadow-[0_16px_36px_-26px_rgb(22_18_15/.6)]" data-testid="actions">
                <h2 className="font-display text-2xl">{asTailor ? 'Next step' : 'Change of plan?'}</h2>
                {o.moves.includes('accepted') && (
                  accepting ? (
                    <form onSubmit={(e) => { e.preventDefault(); act('accepted', { quoteInr: Number(quote), dueDate: due }) }} className="mt-3 grid gap-3">
                      <label className="text-sm font-bold">Your price (₹)
                        <input required inputMode="numeric" value={quote} onChange={(e) => setQuote(e.target.value.replace(/\D/g, ''))} className="mt-1 min-h-12 w-full rounded-2xl border-2 border-sand bg-paper px-4 font-semibold outline-none focus:border-ink" />
                      </label>
                      <label className="text-sm font-bold">Ready by
                        <input required type="date" value={due} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDue(e.target.value)} className="mt-1 min-h-12 w-full rounded-2xl border-2 border-sand bg-paper px-4 font-semibold outline-none focus:border-ink" />
                      </label>
                      <NoteBox note={note} setNote={setNote} />
                      <div className="flex gap-2">
                        <button type="submit" disabled={busy || !quote} className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-ideal font-bold text-white shadow-[0_5px_0_#1d6b47] active:translate-y-1 active:shadow-none disabled:opacity-60"><Check className="size-5" aria-hidden /> Confirm</button>
                        <button type="button" onClick={() => setAccepting(false)} className="min-h-12 rounded-2xl bg-ink/5 px-4 font-bold">Back</button>
                      </div>
                    </form>
                  ) : (
                    <button type="button" onClick={() => setAccepting(true)} className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-ideal font-bold text-white shadow-[0_5px_0_#1d6b47] active:translate-y-1 active:shadow-none">
                      <Check className="size-5" aria-hidden /> Accept and set the price
                    </button>
                  )
                )}
                {!accepting && moves.length > 0 && (
                  <div className="mt-3 grid gap-2">
                    {moves.some((m) => m === 'declined' || m === 'cancelled') && <NoteBox note={note} setNote={setNote} />}
                    {moves.map((m) => {
                      const stop = m === 'declined' || m === 'cancelled'
                      return (
                        <motion.button key={m} type="button" whileTap={{ scale: 0.97 }} disabled={busy} onClick={() => act(m)}
                          className={cn('inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl font-bold transition disabled:opacity-60',
                            stop ? 'bg-kumkum/10 text-kumkum-deep hover:bg-kumkum/20' : 'bg-marigold text-ink shadow-[0_5px_0_#b97c14] active:translate-y-1 active:shadow-none')}>
                          {stop ? <X className="size-5" aria-hidden /> : <Check className="size-5" aria-hidden />} {MOVE_LABEL[m]}
                        </motion.button>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {!asTailor && o.status === 'delivered' && (
              o.rating ? (
                <div className="rounded-[28px] bg-white p-5"><p className="font-bold">Your rating</p><Stars value={o.rating} className="mt-1" />{o.review && <p className="mt-2 text-sm">“{o.review}”</p>}</div>
              ) : (
                <form onSubmit={rate} className="rounded-[28px] bg-white p-5 shadow-[0_16px_36px_-26px_rgb(22_18_15/.6)]" data-testid="rate">
                  <h2 className="font-display text-2xl">How did it go?</h2>
                  <StarPicker value={stars} onChange={setStars} />
                  <label className="mt-2 block text-sm font-bold">A few words (optional)
                    <textarea rows={2} value={review} onChange={(e) => setReview(e.target.value)} maxLength={300} className="mt-1 w-full rounded-2xl border-2 border-sand bg-paper px-4 py-2 outline-none focus:border-ink" />
                  </label>
                  <button type="submit" disabled={!stars} className="mt-3 min-h-12 w-full rounded-2xl bg-ink font-bold text-ivory disabled:opacity-50">Post rating</button>
                </form>
              )
            )}

            <div className="rounded-[28px] bg-white/70 p-5">
              <h2 className="font-bold">History</h2>
              <ol className="mt-2 grid gap-2 text-sm" data-testid="events">
                {(o.events ?? []).map((e, i) => (
                  <li key={i} className="flex gap-2"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-marigold" aria-hidden />
                    <span><b>{e.label}</b> <span className="text-muted">· {fmtTime(e.at)}</span>{e.note && <span className="block text-muted">“{e.note}”</span>}</span></li>
                ))}
              </ol>
            </div>
          </aside>
        </div>
      </div>
    </section>
  )
}

function NoteBox({ note, setNote }: { note: string; setNote: (v: string) => void }) {
  return (
    <label className="text-sm font-bold">Note (optional)
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="mt-1 min-h-11 w-full rounded-2xl border-2 border-sand bg-paper px-4 font-normal outline-none focus:border-ink" />
    </label>
  )
}
