import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { CircleAlert, DownloadCloud, Link2, PackageCheck, PackagePlus, PackageX, RotateCcw, Store, Unplug, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useToast } from '../../components/Toast'
import { ApiError, shopify, type ShopifyEventKind, type ShopifyStatus, type ShopifySync } from '../../lib/api'
import { cn } from '../../lib/cn'

/** What the owner sees after coming back from Shopify's approval page. */
const RESULT: Record<string, { text: string; good?: boolean }> = {
  connected: { text: 'Shopify connected. New orders, refunds and returns now arrive by themselves.', good: true },
  'bad-signature': { text: "That didn't come from Shopify, so nothing was connected. Please try Connect again." },
  expired: { text: 'That approval took too long. Please press Connect again.' },
  'start-in-fitverse': { text: 'Please start from the Connect button here, not from Shopify.' },
  'shop-taken': { text: 'That shop is already connected to another FitVerse brand.' },
  failed: { text: "Shopify didn't finish the connection. Please press Connect again." },
}

const plural = (n: number, w: string) => `${n.toLocaleString('en-IN')} ${w}${n === 1 ? '' : 's'}`

function when(iso?: string | null) {
  if (!iso) return 'not yet'
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}

/** A raised button that sinks when pressed. */
function Press({ children, onClick, disabled, tone = 'green', testid, type = 'button' }: {
  children: React.ReactNode; onClick?: () => void; disabled?: boolean; tone?: 'green' | 'gold' | 'ghost'; testid?: string; type?: 'button' | 'submit'
}) {
  const face = { green: 'bg-[#1f9e6e] text-white', gold: 'bg-marigold text-ink', ghost: 'bg-ivory text-ink' }[tone]
  const base = { green: 'bg-[#0b6b47]', gold: 'bg-[#b97c14]', ghost: 'bg-[#9c927f]' }[tone]
  return (
    <button type={type} onClick={onClick} disabled={disabled} data-testid={testid}
      className={cn('group relative rounded-2xl pb-[5px] disabled:opacity-60 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-marigold', base)}>
      <span className={cn('flex min-h-12 -translate-y-[5px] items-center justify-center gap-2 rounded-2xl px-5 font-bold transition-transform group-hover:-translate-y-[7px] group-active:translate-y-0 group-disabled:translate-y-0', face)}>
        {children}
      </span>
    </button>
  )
}

function SyncResult({ r }: { r: ShopifySync }) {
  return (
    <div className="mt-4 rounded-2xl bg-ivory/10 p-4 text-sm" role="status" data-testid="shopify-sync-result">
      <p><b>{plural(r.orders, 'order')}</b> from the last 60 days read ({plural(r.lines, 'item')}): {r.matched} matched your FitVerse products{r.cancelled ? `, ${r.cancelled} cancelled ${r.cancelled === 1 ? 'one' : 'ones'} left out` : ''}.
        {r.complete ? '' : ' There were more; press again to bring in the rest.'}</p>
      {r.skipped.length > 0 && <ul className="mt-2 list-disc pl-5 text-ivory/70">{r.skipped.map((s) => <li key={s}>{s}</li>)}</ul>}
    </div>
  )
}

/** Development only: buttons that make things happen in the pretend shop, sent as real signed webhooks. */
function PretendShop() {
  const qc = useQueryClient()
  const toast = useToast()
  const ev = useMutation({
    mutationFn: shopify.devEvent,
    onSuccess: (r) => { qc.setQueryData(['shopify'], r); qc.invalidateQueries({ queryKey: ['brand-results'] }); toast(`${r.topic}: ${r.result}`) },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'That did not work.'),
  })
  const btn = (kind: ShopifyEventKind, label: string, Icon: typeof Store, extra: { sized?: boolean; fit?: 'small' | 'large' | 'other' } = {}, id: string = kind) => (
    <button type="button" key={id} disabled={ev.isPending} onClick={() => ev.mutate({ kind, ...extra })} data-testid={`shopify-sim-${id}`}
      className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-ivory/25 px-3 text-sm font-bold hover:border-marigold hover:bg-ivory/5 disabled:opacity-50">
      <Icon className="size-4 text-marigold" aria-hidden />{label}
    </button>
  )
  return (
    <div className="mt-5 rounded-2xl border-2 border-dashed border-marigold/50 p-4" data-testid="shopify-pretend">
      <p className="text-sm font-bold text-marigold">Pretend shop (development only)</p>
      <p className="mt-1 text-xs text-ivory/65">Each button does something in the pretend Shopify, which then sends FitVerse the same signed message the real one would.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {btn('order', 'Order after a size check', PackagePlus, { sized: true }, 'order-sized')}
        {btn('order', 'Order without a check', PackagePlus, { sized: false }, 'order-plain')}
        {btn('refund', 'Refund the last order', Wallet)}
        {btn('return', 'Return: too small', RotateCcw, { fit: 'small' }, 'return-small')}
        {btn('return', 'Return: too big', RotateCcw, { fit: 'large' }, 'return-large')}
        {btn('return', 'Return: colour', RotateCcw, { fit: 'other' }, 'return-other')}
        {btn('cancel', 'Cancel the last order', PackageX)}
      </div>
    </div>
  )
}

export function ShopifyCard() {
  const qc = useQueryClient()
  const toast = useToast()
  const reduce = useReducedMotion()
  const [params, setParams] = useSearchParams()
  const [shop, setShop] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [last, setLast] = useState<ShopifySync | null>(null)
  const { data } = useQuery({ queryKey: ['shopify'], queryFn: shopify.get })

  // back from Shopify's approval page: say what happened once, then tidy the address
  const result = params.get('shopify')
  useEffect(() => {
    if (!result) return
    toast((RESULT[result] ?? RESULT.failed).text)
    qc.invalidateQueries({ queryKey: ['shopify'] })
    const next = new URLSearchParams(params)
    next.delete('shopify')
    setParams(next, { replace: true })
    document.getElementById('shopify')?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
  }, [result]) // eslint-disable-line react-hooks/exhaustive-deps

  const connect = useMutation({
    mutationFn: () => shopify.connect(shop),
    onSuccess: (r) => { window.location.assign(r.url) },
    onError: (e) => {
      if (e instanceof ApiError && e.fields?.shop) setFieldError(e.fields.shop)
      else toast(e instanceof ApiError ? e.message : 'Could not reach Shopify.')
    },
  })
  const sync = useMutation({
    mutationFn: shopify.sync,
    onSuccess: (r) => { setLast(r.result); qc.setQueryData<ShopifyStatus>(['shopify'], r); qc.invalidateQueries({ queryKey: ['brand-results'] }); toast(`${plural(r.result.orders, 'order')} brought in`) },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Shopify did not answer. Please try again.'),
  })
  const off = useMutation({
    mutationFn: shopify.disconnect,
    onSuccess: (r) => { qc.setQueryData(['shopify'], r); setLast(null); toast('Shopify disconnected. Sales already in stay.') },
  })

  if (!data || !data.available) return null
  const on = data.connected

  return (
    <motion.div id="shopify" className="scroll-mt-28 rounded-[28px] bg-ink p-6 text-ivory" data-testid="shopify-card"
      // lifts and grows into place: a tilt (rotateX) would draw the near edge wider than the column and
      // widen the page on phones until the card scrolled into view
      initial={reduce ? false : { opacity: 0, y: 18, scale: 0.97 }} whileInView={{ opacity: 1, y: 0, scale: 1 }} viewport={{ once: true }}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-2xl font-display">Shopify connection</p>
          <p className="text-sm text-ivory/65">Orders, refunds and returns from your Shopify shop arrive here by themselves. We read only order number, product, size, quantity, price and the return reason. Never your customers' details.</p>
        </div>
        <motion.span className={cn('grid size-14 shrink-0 place-items-center rounded-2xl shadow-[0_6px_0_rgb(0_0_0/.45)]', on ? 'bg-[#1f9e6e]' : 'bg-ivory/10')}
          animate={on && !reduce ? { rotateY: [0, 360] } : undefined} transition={{ duration: 1.1, ease: 'easeOut' }} aria-hidden>
          <Store className="size-7" />
        </motion.span>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {on ? (
          <motion.div key="on" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="mt-5">
            <div className="flex flex-wrap items-center gap-2" data-testid="shopify-connected">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#1f9e6e]/25 px-3 py-1 text-sm font-bold text-[#7be0b6]">
                <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-[#7be0b6] opacity-60 motion-reduce:hidden" /><span className="relative size-2 rounded-full bg-[#7be0b6]" /></span>
                Connected
              </span>
              <span className="font-mono text-sm" data-testid="shopify-shop">{data.shop}</span>
            </div>
            <dl className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl bg-ivory/8 p-4"><dt className="text-xs text-ivory/60">Orders seen</dt><dd className="font-display text-3xl" data-testid="shopify-orders">{(data.ordersSeen ?? 0).toLocaleString('en-IN')}</dd></div>
              <div className="rounded-2xl bg-ivory/8 p-4"><dt className="text-xs text-ivory/60">Last message from Shopify</dt><dd className="mt-1 font-bold">{when(data.lastEventAt)}</dd></div>
              <div className="rounded-2xl bg-ivory/8 p-4"><dt className="text-xs text-ivory/60">Last 60 days brought in</dt><dd className="mt-1 font-bold">{when(data.lastSyncAt)}</dd></div>
            </dl>
            {data.problem && (
              <p className="mt-4 flex items-start gap-2 rounded-2xl bg-kumkum/20 p-3 text-sm" role="alert" data-testid="shopify-problem">
                <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{data.problem}
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-3">
              <Press tone="gold" onClick={() => sync.mutate()} disabled={sync.isPending} testid="shopify-sync">
                <DownloadCloud className="size-5" aria-hidden />{sync.isPending ? 'Bringing in…' : 'Bring in the last 60 days'}
              </Press>
              <Press tone="ghost" onClick={() => off.mutate()} disabled={off.isPending} testid="shopify-disconnect">
                <Unplug className="size-5" aria-hidden />Disconnect
              </Press>
            </div>
            {last && <SyncResult r={last} />}
            {data.simulated && <PretendShop />}
          </motion.div>
        ) : (
          <motion.form key="off" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="mt-5"
            onSubmit={(e) => { e.preventDefault(); setFieldError(''); connect.mutate() }} data-testid="shopify-connect-form">
            {data.status === 'uninstalled' && (
              <p className="mb-4 flex items-start gap-2 rounded-2xl bg-kumkum/20 p-3 text-sm" data-testid="shopify-uninstalled">
                <PackageCheck className="mt-0.5 size-4 shrink-0" aria-hidden />The FitVerse app was removed from {data.shop}. Sales already in stay. Connect again to keep them coming.
              </p>
            )}
            <label htmlFor="shopify-shop" className="text-sm font-bold">Your Shopify shop address</label>
            <div className="mt-2 flex flex-col gap-3 sm:flex-row">
              <div className="flex min-h-12 min-w-0 flex-1 items-center rounded-2xl bg-ivory text-ink focus-within:outline-3 focus-within:outline-marigold">
                <input id="shopify-shop" value={shop} onChange={(e) => setShop(e.target.value)} placeholder="yourshop" autoComplete="off" spellCheck={false}
                  aria-invalid={!!fieldError} aria-describedby={fieldError ? 'shopify-shop-error' : 'shopify-shop-hint'}
                  className="w-0 min-w-0 flex-1 bg-transparent px-4 py-3 outline-none" data-testid="shopify-shop-input" />
                <span className="pr-4 text-sm text-ink/55">.myshopify.com</span>
              </div>
              <Press type="submit" disabled={connect.isPending || !shop.trim()} testid="shopify-connect">
                <Link2 className="size-5" aria-hidden />{connect.isPending ? 'Opening Shopify…' : 'Connect Shopify'}
              </Press>
            </div>
            {fieldError
              ? <p id="shopify-shop-error" className="mt-2 text-sm font-semibold text-[#ff9a8a]" role="alert">{fieldError}</p>
              : <p id="shopify-shop-hint" className="mt-2 text-xs text-ivory/60">Shopify asks you to allow FitVerse to read orders and returns. You can remove it any time from Shopify or here.</p>}
          </motion.form>
        )}
      </AnimatePresence>
    </motion.div>
  )
}
