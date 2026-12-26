import { AnimatePresence, motion } from 'motion/react'
import { ChevronDown, Factory, Heart, Mail, Send, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { inr } from '../../components/Bits'
import { DesignPicture } from '../../components/DesignPicture'
import { RingsLoader } from '../../components/RingsLoader'
import { useToast } from '../../components/Toast'
import { ApiError, designs, makers, store, type Design, type ProductionRequest, type SizeLabel } from '../../lib/api'
import { cn } from '../../lib/cn'

const SIZES: SizeLabel[] = ['XS', 'S', 'M', 'L', 'XL', 'XXL']
const STATUS: Record<ProductionRequest['status'], [string, string]> = {
  sent: ['Waiting for the designer', 'bg-marigold/30'], accepted: ['Accepted', 'bg-ideal/15 text-ideal'],
  declined: ['Declined', 'bg-kumkum/10 text-kumkum-deep'], withdrawn: ['Withdrawn', 'bg-ink/10 text-muted'],
}
const SPEC_KEYS = ['chest', 'waist', 'hip', 'shoulder', 'length', 'sleeve']

/** For brands: produce top Trend Board designs, with the designer's agreement and credit. */
export default function MakerNetwork() {
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [hasBrand, setHasBrand] = useState<boolean | null>(null)
  const [top, setTop] = useState<Design[] | null>(null)
  const [sent, setSent] = useState<ProductionRequest[]>([])
  const [asking, setAsking] = useState<Design | null>(null)

  const load = useCallback(() => makers.requests('brand').then((r) => setSent(r.requests)).catch(() => {}), [])
  useEffect(() => {
    store.myBrand().then((r) => setHasBrand(!!r.brand)).catch(() => setHasBrand(false))
    designs.trends('top').then((r) => setTop(r.designs)).catch(() => setTop([]))
    load()
  }, [load])
  useEffect(() => {
    const id = Number(params.get('design'))
    if (id && top) {
      const d = top.find((x) => x.id === id)
      if (d) setAsking(d); else designs.trend(id).then((r) => setAsking(r.design)).catch(() => {})
    }
  }, [params, top])

  if (hasBrand === null || top === null) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading" /></div>
  if (!hasBrand) return (
    <section className="wrap pb-20 pt-[120px]">
      <h1 className="text-4xl">Maker Network is for brands</h1>
      <p className="mt-2 text-muted">Set up your brand first, then come back to produce designs from the Trend Board.</p>
      <Link to="/brand" className="mt-4 inline-flex min-h-12 items-center rounded-2xl bg-ink px-5 font-bold text-ivory">Open Brand Hub</Link>
    </section>
  )

  const asked = new Set(sent.filter((r) => r.status === 'sent' || r.status === 'accepted').map((r) => r.design.id))
  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px]">
      <div className="wrap">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Maker Network</p>
        <h1 className="mt-2 text-5xl leading-[1.02]">Produce what people are voting for</h1>
        <p className="mt-3 max-w-2xl text-lg text-muted">Ask a designer to let you make their design. If they accept, you get graded spec sheets for every size and their email; they get paid and credited.</p>

        {sent.length > 0 && (
          <>
            <h2 className="mt-10 font-display text-3xl">Your requests</h2>
            <ul className="mt-4 grid gap-3" data-testid="sent">{sent.map((r) => <Sent key={r.id} r={r} onWithdraw={async () => { try { await makers.respond(r.id, 'withdraw'); load() } catch (e) { toast(e instanceof ApiError ? e.message : "That didn't work.") } }} />)}</ul>
          </>
        )}

        <h2 className="mt-10 font-display text-3xl">Most voted on the Trend Board</h2>
        <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-4" data-testid="top">
          {top.filter((d) => !d.mine).map((d, i) => (
            <motion.li key={d.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 8) * 0.04 }}
              className="flex flex-col rounded-[26px] bg-white p-4 shadow-[0_14px_30px_-22px_rgb(22_18_15/.6)]" data-testid="top-design" data-id={d.id}>
              <div className="grid aspect-square place-items-center rounded-2xl bg-[radial-gradient(circle_at_50%_35%,#fff,var(--color-sand))]">
                {d.thumb ? <img src={d.thumb} alt={d.summary} className="max-h-[90%]" loading="lazy" /> : <DesignPicture params={d.params} alt={d.summary} className="max-h-[90%]" />}
              </div>
              <p className="mt-3 font-display text-xl leading-tight">{d.name}</p>
              <p className="text-sm text-muted">by {d.author} · <Heart className="inline size-3.5" aria-hidden /> {d.votes}</p>
              <button type="button" disabled={asked.has(d.id)} onClick={() => { setAsking(d); setParams({ design: String(d.id) }, { replace: true }) }}
                className="mt-auto inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-4 text-sm font-bold text-ivory transition hover:-translate-y-0.5 disabled:bg-ink/10 disabled:text-muted">
                <Factory className="size-4" aria-hidden /> {asked.has(d.id) ? 'Asked' : 'Ask to produce'}
              </button>
            </motion.li>
          ))}
        </ul>
      </div>
      <AnimatePresence>
        {asking && <AskForm d={asking} onClose={() => { setAsking(null); setParams({}, { replace: true }) }} onSent={() => { setAsking(null); setParams({}, { replace: true }); load(); toast('Request sent to the designer') }} />}
      </AnimatePresence>
    </section>
  )
}

function AskForm({ d, onClose, onSent }: { d: Design; onClose: () => void; onSent: () => void }) {
  const [sizes, setSizes] = useState<Record<SizeLabel, string>>({ XS: '', S: '20', M: '40', L: '40', XL: '20', XXL: '' })
  const [offer, setOffer] = useState('10000')
  const [message, setMessage] = useState('')
  const [err, setErr] = useState('')
  const total = useMemo(() => SIZES.reduce((n, s) => n + (Number(sizes[s]) || 0), 0), [sizes])
  async function send(e: React.FormEvent) {
    e.preventDefault()
    setErr('')
    try {
      await makers.request(d.id, { sizes: Object.fromEntries(SIZES.map((s) => [s, Number(sizes[s]) || 0])), offerInr: Number(offer), message })
      onSent()
    } catch (e) { setErr(e instanceof ApiError ? e.message : "That didn't go through.") }
  }
  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-end bg-ink/50 p-4 backdrop-blur-sm sm:place-items-center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.form onSubmit={send} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="ask-h" data-testid="ask-form"
        initial={{ y: 40, scale: 0.96 }} animate={{ y: 0, scale: 1 }} exit={{ y: 40, opacity: 0 }} className="max-h-[90svh] w-full max-w-lg overflow-y-auto rounded-[32px] bg-white p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="ask-h" className="font-display text-3xl">Produce “{d.name}”</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid size-11 place-items-center rounded-full bg-ink/5"><X className="size-5" aria-hidden /></button>
        </div>
        <p className="mt-1 text-sm text-muted">by {d.author}</p>
        <fieldset className="mt-4">
          <legend className="text-sm font-bold">Pieces per size</legend>
          <div className="mt-2 grid grid-cols-6 gap-2">
            {SIZES.map((s) => (
              <label key={s} className="grid gap-1 text-center text-sm font-bold">{s}
                <input inputMode="numeric" aria-label={`Pieces of ${s}`} value={sizes[s]} onChange={(e) => setSizes((x) => ({ ...x, [s]: e.target.value.replace(/\D/g, '') }))} className="min-h-11 w-full rounded-xl border-2 border-sand text-center outline-none focus:border-ink" />
              </label>
            ))}
          </div>
          <p className="mt-2 text-sm">Total: <b data-testid="total">{total.toLocaleString('en-IN')}</b> pieces</p>
        </fieldset>
        <label className="mt-4 block text-sm font-bold">Your offer to the designer (₹)
          <input inputMode="numeric" value={offer} onChange={(e) => setOffer(e.target.value.replace(/\D/g, ''))} className="mt-1 min-h-12 w-full rounded-2xl border-2 border-sand px-4 font-semibold outline-none focus:border-ink" />
        </label>
        <label className="mt-3 block text-sm font-bold">Message (optional)
          <textarea rows={2} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={500} placeholder="e.g. For our Pongal collection, 4 colourways" className="mt-1 w-full rounded-2xl border-2 border-sand px-4 py-2 outline-none focus:border-ink" />
        </label>
        {err && <p role="alert" className="mt-3 rounded-xl bg-kumkum/10 p-3 text-sm font-bold text-kumkum-deep">{err}</p>}
        <button type="submit" className="mt-4 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-kumkum text-lg font-bold text-ivory shadow-[0_6px_0_var(--color-kumkum-deep)] active:translate-y-1.5 active:shadow-none">
          <Send className="size-5" aria-hidden /> Send request
        </button>
      </motion.form>
    </motion.div>
  )
}

function Sent({ r, onWithdraw }: { r: ProductionRequest; onWithdraw: () => void }) {
  const [open, setOpen] = useState(false)
  const [spec, setSpec] = useState<Awaited<ReturnType<typeof makers.spec>> | null>(null)
  useEffect(() => { if (open && !spec && r.status === 'accepted') makers.spec(r.id).then(setSpec).catch(() => {}) }, [open, spec, r])
  return (
    <li className="rounded-[24px] bg-white p-4 shadow-[0_14px_30px_-22px_rgb(22_18_15/.6)]" data-testid="sent-request" data-status={r.status}>
      <div className="flex flex-wrap items-center gap-4">
        <span className="grid size-16 place-items-center rounded-2xl bg-sand/50"><DesignPicture params={r.design.params} alt="" className="max-h-14" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-xl">{r.design.name} <span className={cn('ml-1 rounded-full px-2.5 py-0.5 align-middle font-sans text-xs font-bold', STATUS[r.status][1])}>{STATUS[r.status][0]}</span></p>
          <p className="text-sm text-muted">{r.quantity.toLocaleString('en-IN')} pieces · {inr(r.offerInr)} to {r.designer}{r.reply && <> · “{r.reply}”</>}</p>
          {r.designerEmail && <a href={`mailto:${r.designerEmail}`} className="mt-1 inline-flex items-center gap-1 text-sm font-bold text-peacock"><Mail className="size-4" aria-hidden /> {r.designerEmail}</a>}
        </div>
        {r.status === 'sent' && <button type="button" onClick={onWithdraw} className="min-h-11 rounded-full bg-ink/5 px-4 text-sm font-bold">Withdraw</button>}
        {r.status === 'accepted' && (
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex min-h-11 items-center gap-1 rounded-full bg-peacock px-4 text-sm font-bold text-ivory">
            Spec sheets <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} aria-hidden />
          </button>
        )}
      </div>
      <AnimatePresence>
        {open && spec && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm" data-testid="graded">
                <thead><tr className="text-left text-muted"><th className="py-1">Finished (cm)</th>{spec.sizes.map((s) => <th key={s.label} className="py-1 text-right">{s.label} <span className="font-normal">×{s.pieces}</span></th>)}</tr></thead>
                <tbody>
                  {SPEC_KEYS.map((k) => {
                    const label = spec.sizes[0]?.spec.measurements.find((m) => m.key === k)?.label
                    if (!label) return null
                    return <tr key={k} className="border-t border-ink/5" data-key={k}><td className="py-1.5 font-bold">{label}</td>{spec.sizes.map((s) => <td key={s.label} className="py-1.5 text-right font-display text-lg">{s.spec.measurements.find((m) => m.key === k)?.value.toFixed(1)}</td>)}</tr>
                  })}
                  <tr className="border-t border-ink/5"><td className="py-1.5 font-bold">Fabric, 140 cm wide</td>{spec.sizes.map((s) => <td key={s.label} className="py-1.5 text-right">{s.spec.fabric.find((f) => f.width === 140)?.metres} m</td>)}</tr>
                </tbody>
              </table>
              <p className="mt-2 text-xs text-muted">Graded from FitVerse's standard size M (chest, waist and hip 5 cm a size). Check against your own size chart before cutting.</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}
