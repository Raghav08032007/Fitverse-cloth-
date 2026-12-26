import { motion } from 'motion/react'
import { Check, Factory, IndianRupee, Pencil, ShoppingBag, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router'
import { inr } from '../components/Bits'
import { DesignPicture } from '../components/DesignPicture'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { ApiError, makers, type ListingRequest, type ProductionRequest } from '../lib/api'
import { cn } from '../lib/cn'

type Tab = 'production' | 'sales' | 'purchases'
const SHOP_STATUS: Record<ListingRequest['status'], [string, string]> = {
  requested: ['New request', 'bg-marigold/30'], awaiting_payment: ['Waiting for payment', 'bg-peacock-soft text-peacock'],
  completed: ['Done', 'bg-ideal/15 text-ideal'], declined: ['Declined', 'bg-kumkum/10 text-kumkum-deep'], cancelled: ['Cancelled', 'bg-ink/10 text-muted'],
}
const PR_STATUS: Record<ProductionRequest['status'], [string, string]> = {
  sent: ['New', 'bg-marigold/30'], accepted: ['Accepted', 'bg-ideal/15 text-ideal'], declined: ['Declined', 'bg-kumkum/10 text-kumkum-deep'], withdrawn: ['Withdrawn', 'bg-ink/10 text-muted'],
}

/** Requests for your designs (brands, buyers) and what you've asked to buy. */
export default function Requests() {
  const toast = useToast()
  const [tab, setTab] = useState<Tab>('production')
  const [prod, setProd] = useState<ProductionRequest[] | null>(null)
  const [sales, setSales] = useState<ListingRequest[] | null>(null)
  const [buys, setBuys] = useState<ListingRequest[] | null>(null)
  const [note, setNote] = useState<Record<number, string>>({})

  const load = useCallback(() => {
    makers.requests('designer').then((r) => setProd(r.requests)).catch(() => setProd([]))
    makers.shopRequests('seller').then((r) => setSales(r.requests)).catch(() => setSales([]))
    makers.shopRequests('buyer').then((r) => setBuys(r.requests)).catch(() => setBuys([]))
  }, [])
  useEffect(() => { load() }, [load])

  async function doIt(p: Promise<unknown>, done: string) {
    try { await p; toast(done); load() } catch (e) { toast(e instanceof ApiError ? e.message : "That didn't work.") }
  }

  const fresh = { production: prod?.filter((r) => r.status === 'sent').length ?? 0, sales: sales?.filter((r) => r.status === 'requested').length ?? 0, purchases: buys?.filter((r) => r.status === 'awaiting_payment').length ?? 0 }
  const tabs: [Tab, string, typeof Factory][] = [['production', 'From brands', Factory], ['sales', 'Sales', IndianRupee], ['purchases', 'My purchases', ShoppingBag]]
  const loading = prod === null || sales === null || buys === null

  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px]">
      <div className="wrap max-w-4xl">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Maker Network & Creator Shop</p>
        <h1 className="mt-2 text-5xl leading-[1.02]">Requests</h1>
        <div className="mt-6 flex flex-wrap gap-2" role="tablist" aria-label="Requests">
          {tabs.map(([k, label, Icon]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cn('relative inline-flex min-h-12 items-center gap-2 rounded-full px-5 font-bold', tab === k ? 'text-ink' : 'text-muted hover:text-ink')}>
              {tab === k && <motion.span layoutId="req-tab" className="absolute inset-0 rounded-full bg-marigold" />}
              <span className="relative inline-flex items-center gap-2"><Icon className="size-4" aria-hidden /> {label}{fresh[k] > 0 && <span className="grid size-6 place-items-center rounded-full bg-kumkum text-xs text-ivory">{fresh[k]}</span>}</span>
            </button>
          ))}
        </div>

        {loading ? <div className="grid min-h-[30vh] place-items-center text-kumkum"><RingsLoader label="Loading" /></div> : (
          <ul className="mt-6 grid gap-4" data-testid={`req-${tab}`}>
            {tab === 'production' && (prod!.length === 0 ? <Empty>No brand has asked to produce your designs yet. Popular Trend Board designs get noticed.</Empty> : prod!.map((r) => (
              <Card key={r.id} params={r.design.params} title={r.design.name} pill={PR_STATUS[r.status]} testId="pr">
                <p className="text-sm"><b>{r.brand.name}</b>{r.brand.city && `, ${r.brand.city}`} wants to make <b>{r.quantity.toLocaleString('en-IN')} pieces</b> ({Object.entries(r.sizes).map(([s, n]) => `${s} ${n}`).join(', ')}) and offers you <b>{inr(r.offerInr)}</b>.</p>
                {r.message && <p className="mt-1 text-sm text-muted">“{r.message}”</p>}
                {r.status === 'sent' && (
                  <div className="mt-3 grid gap-2">
                    <input aria-label="Reply (optional)" placeholder="Reply (optional)" value={note[r.id] ?? ''} onChange={(e) => setNote((n) => ({ ...n, [r.id]: e.target.value }))} maxLength={300} className="min-h-11 rounded-2xl border-2 border-sand px-4 outline-none focus:border-ink" />
                    <div className="flex flex-wrap gap-2">
                      <Btn tone="go" onClick={() => doIt(makers.respond(r.id, 'accept', note[r.id]), 'Accepted: the brand now has your email and the spec sheets')}><Check className="size-4" aria-hidden /> Accept</Btn>
                      <Btn tone="stop" onClick={() => doIt(makers.respond(r.id, 'decline', note[r.id]), 'Declined')}><X className="size-4" aria-hidden /> Decline</Btn>
                    </div>
                    <p className="text-xs text-muted">Accepting shares your email with {r.brand.name} so you can agree the details, and lets them see graded spec sheets.</p>
                  </div>
                )}
                {r.reply && <p className="mt-2 text-sm">You replied: “{r.reply}”</p>}
              </Card>
            )))}

            {tab === 'sales' && (sales!.length === 0 ? <Empty>No requests yet. Put a price on a published design from <Link to="/studio/designs" className="font-bold underline">My designs</Link>.</Empty> : sales!.map((r) => (
              <Card key={r.id} params={r.design.params} title={r.design.name} pill={SHOP_STATUS[r.status]} testId="sale">
                <p className="text-sm"><b>{r.buyer}</b> wants it for <b>{inr(r.priceInr)}</b>.</p>
                {r.message && <p className="mt-1 text-sm text-muted">“{r.message}”</p>}
                {(r.status === 'requested' || r.status === 'awaiting_payment') && (
                  <div className="mt-3 grid gap-2">
                    {r.status === 'requested' && <input aria-label="How to pay you" placeholder="How to pay you, e.g. UPI: yourname@okbank" value={note[r.id] ?? ''} onChange={(e) => setNote((n) => ({ ...n, [r.id]: e.target.value }))} maxLength={300} className="min-h-11 rounded-2xl border-2 border-sand px-4 outline-none focus:border-ink" />}
                    {r.sellerNote && <p className="text-sm">You told them: “{r.sellerNote}”</p>}
                    <div className="flex flex-wrap gap-2">
                      {r.status === 'requested' && <Btn tone="go" onClick={() => doIt(makers.answer(r.id, 'payment', note[r.id]), 'Sent: they can pay you now')}>Send payment details</Btn>}
                      <Btn tone="go" onClick={() => doIt(makers.answer(r.id, 'paid'), 'Done: the design is in their studio')}><Check className="size-4" aria-hidden /> I've been paid: send the design</Btn>
                      <Btn tone="stop" onClick={() => doIt(makers.answer(r.id, 'decline', note[r.id]), 'Declined')}><X className="size-4" aria-hidden /> Decline</Btn>
                    </div>
                  </div>
                )}
              </Card>
            )))}

            {tab === 'purchases' && (buys!.length === 0 ? <Empty>You haven't asked for any designs. Browse the <Link to="/shop" className="font-bold underline">Creator Shop</Link>.</Empty> : buys!.map((r) => (
              <Card key={r.id} params={r.design.params} title={r.design.name} pill={SHOP_STATUS[r.status]} testId="purchase">
                <p className="text-sm">From <b>{r.designer}</b> for <b>{inr(r.priceInr)}</b>.</p>
                {r.status === 'awaiting_payment' && r.sellerNote && <p className="mt-2 rounded-2xl bg-peacock-soft p-3 text-sm"><b>How to pay:</b> {r.sellerNote}<span className="mt-1 block text-xs text-muted">Once {r.designer} sees your payment, the design appears in My designs.</span></p>}
                {r.status === 'declined' && r.sellerNote && <p className="mt-1 text-sm text-muted">“{r.sellerNote}”</p>}
                <div className="mt-3 flex flex-wrap gap-2">
                  {r.status === 'completed' && r.copyId && <Link to={`/studio/designs/${r.copyId}`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-4 text-sm font-bold text-ivory"><Pencil className="size-4" aria-hidden /> Open in my studio</Link>}
                  {(r.status === 'requested' || r.status === 'awaiting_payment') && <Btn tone="stop" onClick={() => doIt(makers.answer(r.id, 'cancel'), 'Cancelled')}>Cancel request</Btn>}
                </div>
              </Card>
            )))}
          </ul>
        )}
      </div>
    </section>
  )
}

function Card({ params, title, pill, children, testId }: { params: ListingRequest['design']['params']; title: string; pill: [string, string]; children: React.ReactNode; testId: string }) {
  return (
    <motion.li initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} data-testid={testId} className="flex gap-4 rounded-[26px] bg-white p-5 shadow-[0_14px_30px_-22px_rgb(22_18_15/.6)]">
      <span className="grid w-24 shrink-0 place-items-center rounded-2xl bg-[radial-gradient(circle_at_50%_35%,#fff,var(--color-sand))] p-2"><DesignPicture params={params} alt="" className="max-h-28" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-2xl">{title}</h2><span className={cn('rounded-full px-3 py-1 text-xs font-bold', pill[1])}>{pill[0]}</span></div>
        {children}
      </div>
    </motion.li>
  )
}

function Btn({ tone, onClick, children }: { tone: 'go' | 'stop'; onClick: () => void; children: React.ReactNode }) {
  return (
    <motion.button type="button" whileTap={{ scale: 0.96 }} onClick={onClick}
      className={cn('inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-bold', tone === 'go' ? 'bg-ideal text-white shadow-[0_4px_0_#1d6b47] active:translate-y-1 active:shadow-none' : 'bg-kumkum/10 text-kumkum-deep hover:bg-kumkum/20')}>
      {children}
    </motion.button>
  )
}

function Empty({ children }: { children: React.ReactNode }) {
  return <li className="rounded-[28px] border-2 border-dashed border-ink/15 p-10 text-center text-muted">{children}</li>
}
