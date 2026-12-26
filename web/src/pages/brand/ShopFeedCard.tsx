import { useQuery } from '@tanstack/react-query'
import { motion, useReducedMotion } from 'motion/react'
import { CircleAlert, CircleCheck, Clock, Download, ExternalLink, Globe, KeyRound, PackageCheck, PlugZap, RotateCcw, ShoppingCart } from 'lucide-react'
import { Link } from 'react-router'
import { shopFeeds, type ShopFeed } from '../../lib/api'
import { cn } from '../../lib/cn'

/** "3 minutes ago", "yesterday", "12 Dec". */
function ago(iso: string | null) {
  if (!iso) return 'not yet'
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  if (s < 172800) return 'yesterday'
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

const STATUS: Record<ShopFeed['status'] | 'none', { label: string; dot: string; ring: string }> = {
  arriving: { label: 'Orders arriving', dot: 'bg-[#2fd08f]', ring: 'ring-[#2fd08f]/40' },
  checked: { label: 'Connected, waiting for the first order', dot: 'bg-marigold', ring: 'ring-marigold/40' },
  quiet: { label: 'Gone quiet', dot: 'bg-marigold', ring: 'ring-marigold/40' },
  failing: { label: 'Orders refused', dot: 'bg-kumkum', ring: 'ring-kumkum/50' },
  none: { label: 'Not set up yet', dot: 'bg-ivory/40', ring: 'ring-ivory/20' },
}

function Pill({ status }: { status: keyof typeof STATUS }) {
  const st = STATUS[status]
  const reduce = useReducedMotion()
  return (
    <span className={cn('inline-flex items-center gap-2 rounded-full bg-ivory/10 px-3 py-1.5 text-sm font-bold ring-2', st.ring)} data-testid="feed-status" data-status={status}>
      <span className="relative flex size-2.5">
        {status === 'arriving' && !reduce && <span className={cn('absolute inline-flex size-full animate-ping rounded-full opacity-75', st.dot)} />}
        <span className={cn('relative inline-flex size-2.5 rounded-full', st.dot)} />
      </span>
      {st.label}
    </span>
  )
}

function Tile({ icon: Icon, label, value, sub, testid }: { icon: typeof Clock; label: string; value: React.ReactNode; sub?: React.ReactNode; testid: string }) {
  return (
    <motion.div whileHover={{ y: -3 }} className="min-w-0 rounded-2xl bg-ivory/8 p-4 shadow-[0_4px_0_rgb(0_0_0/.35)]" data-testid={testid}>
      <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-ivory/60 uppercase"><Icon className="size-3.5" aria-hidden />{label}</p>
      <p className="mt-1 truncate font-display text-2xl">{value}</p>
      {sub && <p className="mt-0.5 truncate text-xs text-ivory/60">{sub}</p>}
    </motion.div>
  )
}

const DOWNLOAD = '/plugins/fitverse-woocommerce.zip'

function DownloadButton({ label }: { label: string }) {
  return (
    <a href={DOWNLOAD} download data-testid="feed-download"
      className="group relative inline-flex rounded-2xl bg-[#5c3a87] pb-[5px] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-marigold">
      <span className="flex min-h-12 -translate-y-[5px] items-center gap-2 rounded-2xl bg-[#7f54b3] px-5 font-bold text-white transition-transform group-hover:-translate-y-[7px] group-active:translate-y-0">
        <Download className="size-5" aria-hidden />{label}
      </span>
    </a>
  )
}

/** The three steps, before the shop has sent anything. */
function Steps() {
  const steps: [string, React.ReactNode][] = [
    ['Download plugin 1.2', <DownloadButton key="d" label="Download plugin 1.2" />],
    ['Install it on your shop', <span key="i">WordPress → Plugins → Add New → <b>Upload Plugin</b>. Then <b>Settings → FitVerse</b>: paste the FitVerse address and a secret key from <Link to="/brand?tab=widget" className="font-bold text-marigold underline underline-offset-2">Website & keys</Link>.</span>],
    ['Press “Check connection”', <span key="c">on that settings page. This card turns green within a few seconds, and orders then arrive by themselves.</span>],
  ]
  return (
    <ol className="mt-5 grid gap-3 lg:grid-cols-3" data-testid="feed-steps">
      {steps.map(([title, body], i) => (
        <motion.li key={title} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 * i }}
          className="min-w-0 rounded-2xl bg-ivory/8 p-4">
          <span className="grid size-9 place-items-center rounded-xl bg-marigold font-display text-lg text-ink shadow-[0_4px_0_#b97c14]">{i + 1}</span>
          <p className="mt-3 font-bold">{title}</p>
          <div className="mt-1 text-sm text-ivory/75">{body}</div>
        </motion.li>
      ))}
    </ol>
  )
}

function Warnings({ f }: { f: ShopFeed }) {
  const items: { key: string; tone: 'red' | 'gold'; text: React.ReactNode; action?: React.ReactNode }[] = []
  if (f.warnings.includes('failing'))
    items.push({ key: 'failing', tone: 'red', text: <>FitVerse refused the last message from your shop ({ago(f.lastErrorAt)}): <span className="font-mono text-xs">{f.lastError}</span> The plugin keeps trying; this clears when one goes through.</> })
  if (f.warnings.includes('old_plugin'))
    items.push({ key: 'old_plugin', tone: 'red', text: <>Your shop runs plugin {f.version}, which can lose refunds and cancellations. Install {f.latest}.</>, action: <DownloadButton label={`Download plugin ${f.latest}`} /> })
  if (f.warnings.includes('quiet'))
    items.push({ key: 'quiet', tone: 'gold', text: <>Nothing from your shop for {ago(f.lastSeenAt).replace(' ago', '')}. If you had orders since, check the plugin is still active and the secret key hasn't changed, then press “Check connection” in Settings → FitVerse.</> })
  if (f.warnings.includes('test_key'))
    items.push({ key: 'test_key', tone: 'gold', text: <>Your shop uses a <b>test</b> key. Before customers buy, make a live key in <Link to="/brand?tab=widget" className="font-bold text-marigold underline underline-offset-2">Website & keys</Link> and paste it in Settings → FitVerse.</> })
  if (!items.length) return null
  return (
    <ul className="mt-4 grid gap-2" data-testid="feed-warnings">
      {items.map((w) => (
        <li key={w.key} data-warning={w.key} className={cn('flex flex-wrap items-center gap-3 rounded-2xl p-3 text-sm', w.tone === 'red' ? 'bg-kumkum/15 ring-1 ring-kumkum/40' : 'bg-marigold/10 ring-1 ring-marigold/30')}>
          <CircleAlert className={cn('size-5 shrink-0', w.tone === 'red' ? 'text-kumkum' : 'text-marigold')} aria-hidden />
          <span className="min-w-0 flex-1 break-words">{w.text}</span>
          {w.action}
        </li>
      ))}
    </ul>
  )
}

/** Brand Hub → Results: is the WooCommerce shop really sending its orders? Refreshes every 20 seconds. */
export function ShopFeedCard() {
  const q = useQuery({ queryKey: ['shop-feeds'], queryFn: shopFeeds.list, refetchInterval: 20_000 })
  const woo = q.data?.feeds.find((f) => f.source === 'woocommerce')
  const status = woo ? woo.status : 'none'
  return (
    <section className="rounded-[28px] bg-ink p-6 text-ivory" data-testid="shop-feed" aria-labelledby="shop-feed-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="shop-feed-title" className="flex items-center gap-2 font-display text-2xl"><ShoppingCart className="size-6 text-[#b48be0]" aria-hidden />WooCommerce shop</h2>
          <p className="mt-1 text-sm text-ivory/65">{woo ? 'What your shop has sent FitVerse. Only order numbers, products, sizes and returns: never customers.' : 'Connect your shop so its orders, refunds and their reasons arrive by themselves.'}</p>
        </div>
        {!q.isLoading && <Pill status={status} />}
      </div>
      {q.isLoading ? <div className="mt-5 h-24 animate-pulse rounded-2xl bg-ivory/5" /> : !woo ? <Steps /> : (
        <>
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile icon={PackageCheck} label="Last order" testid="feed-last-order"
              value={woo.lastOrderRef ? `#${woo.lastOrderRef.replace(/^#/, '')}` : '—'} sub={woo.lastOrderAt ? ago(woo.lastOrderAt) : woo.lastCheckAt ? `checked ${ago(woo.lastCheckAt)}` : ''} />
            <Tile icon={ShoppingCart} label="Orders, 7 days" testid="feed-orders" value={woo.ordersLast7.toLocaleString('en-IN')} />
            <Tile icon={RotateCcw} label="Returns, 7 days" testid="feed-returns" value={woo.returnsLast7.toLocaleString('en-IN')} />
            <Tile icon={PlugZap} label="Plugin" testid="feed-plugin" value={woo.version ?? '?'}
              sub={woo.version && woo.latest && woo.version === woo.latest ? <span className="inline-flex items-center gap-1 text-[#2fd08f]"><CircleCheck className="size-3" aria-hidden />newest</span> : woo.latest ? `newest is ${woo.latest}` : ''} />
          </div>
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ivory/60">
            {woo.site && <span className="inline-flex items-center gap-1"><Globe className="size-3.5" aria-hidden />{woo.site}</span>}
            <span className="inline-flex items-center gap-1"><Clock className="size-3.5" aria-hidden />last heard {ago(woo.lastSeenAt)}</span>
            {woo.keyMode && <span className="inline-flex items-center gap-1"><KeyRound className="size-3.5" aria-hidden />{woo.keyMode} key</span>}
            <span>{woo.messages.toLocaleString('en-IN')} messages{woo.errors ? `, ${woo.errors} refused` : ''}</span>
          </p>
          <Warnings f={woo} />
        </>
      )}
      <p className="mt-4 text-sm"><Link to="/guides/woocommerce" className="inline-flex items-center gap-1 font-bold text-marigold underline underline-offset-4" data-testid="feed-guide">Step-by-step guide for your shop<ExternalLink className="size-3.5" aria-hidden /></Link></p>
    </section>
  )
}
