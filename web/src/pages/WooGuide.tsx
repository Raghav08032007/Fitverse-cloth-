import { CircleCheck, Download, KeyRound, PlugZap, ShieldCheck, ShoppingCart, TriangleAlert, Upload } from 'lucide-react'
import { motion } from 'motion/react'
import { Link } from 'react-router'

/** The guide a brand sends to whoever runs its WooCommerce shop (often a web developer). */
const STEPS = [
  { icon: Download, title: 'Download the plugin', body: <>Get <b>fitverse-woocommerce.zip</b> (version 1.2) from the button below, or from Brand Hub → Results. Don't unzip it.</> },
  { icon: Upload, title: 'Install it', body: <>In your shop's WordPress admin: <b>Plugins → Add New Plugin → Upload Plugin</b>, choose the zip, then <b>Activate</b>. It needs WooCommerce 8 or later.</> },
  { icon: KeyRound, title: 'Paste the address and a secret key', body: <>Open <b>Settings → FitVerse</b>. Under <i>FitVerse address</i> put <code>https://fitverse.in</code>. Under <i>Results → Secret key</i> paste a key from Brand Hub → <b>Website & keys</b> (it starts <code>sk_live_</code>; use <code>sk_test_</code> only to try things out). Press <b>Save Changes</b>.</> },
  { icon: PlugZap, title: 'Press “Check connection”', body: <>On the same page. A green box should say <i>Connected: orders go to “your brand” on FitVerse</i>. In FitVerse, Brand Hub → Results → <b>WooCommerce shop</b> shows the check within a few seconds.</> },
  { icon: ShoppingCart, title: 'Send past orders (once)', body: <>Press <b>Send the last 60 days of orders</b>. It runs in the background; the page shows <i>Done</i> when finished. Pressing it again is safe: nothing is counted twice.</> },
]

const PROBLEMS: [string, React.ReactNode][] = [
  ['“FitVerse doesn’t accept this secret key”', <>The key was copied wrongly, deleted, or is a publishable key (<code>pk_…</code>). Make a new <b>secret</b> key in Website & keys and paste it again.</>],
  ['“Couldn’t reach FitVerse”', <>Check the address is <code>https://fitverse.in</code> with nothing after it. Some hosts block outgoing connections; ask your host to allow <code>fitverse.in</code>.</>],
  ['Brand Hub says “Orders refused”', <>It shows FitVerse's reason. Most often a product has no SKU, or its size isn't a WooCommerce attribute called <i>Size</i> (or at the end of the variation's SKU, like <code>KURTA-01-M</code>). The plugin keeps retrying for a day.</>],
  ['Brand Hub says “Gone quiet”', <>No message for 3 days although orders came before. Check the plugin is still active, the key hasn't changed, and press Check connection.</>],
  ['Orders arrive late', <>Retries and past orders run on WooCommerce's scheduler, which needs visits to the site or a real cron job. On very quiet sites, ask your host to set up WP-Cron.</>],
]

export default function WooGuide() {
  return (
    <section className="hero-glow min-h-[100svh] pb-20 pt-[104px] text-ivory" data-testid="woo-guide">
      <div className="wrap max-w-5xl">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-marigold">For your shop · WooCommerce</p>
        <h1 className="mt-2 text-[clamp(2.2rem,5vw,3.8rem)] leading-[1.04]">Send your shop's orders to FitVerse, <em className="font-light italic text-marigold">in 5 minutes.</em></h1>
        <p className="mt-4 max-w-2xl text-lg text-ivory/70">Then FitVerse shows how many returns size checks saved you, and size advice learns from why things came back. You can send this page to whoever looks after your website.</p>

        <ol className="mt-10 grid gap-4">
          {STEPS.map((s, i) => (
            <motion.li key={s.title} initial={{ opacity: 0, x: -16 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: 0.05 * i }}
              className="flex min-w-0 gap-4 rounded-[24px] bg-ivory/6 p-5 ring-1 ring-ivory/10">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-marigold font-display text-2xl text-ink shadow-[0_5px_0_#b97c14]">{i + 1}</span>
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-xl"><s.icon className="size-5 text-marigold" aria-hidden />{s.title}</h2>
                <p className="mt-1 break-words text-ivory/75 [&_code]:rounded [&_code]:bg-ivory/10 [&_code]:px-1">{s.body}</p>
              </div>
            </motion.li>
          ))}
        </ol>

        <div className="mt-8 flex flex-wrap gap-3">
          <a href="/plugins/fitverse-woocommerce.zip" download data-testid="guide-download"
            className="group relative inline-flex rounded-full bg-[#5c3a87] pb-[5px]">
            <span className="flex min-h-14 -translate-y-[5px] items-center gap-2 rounded-full bg-[#7f54b3] px-7 font-bold text-white transition-transform group-hover:-translate-y-[7px] group-active:translate-y-0">
              <Download className="size-5" aria-hidden /> Download plugin 1.2
            </span>
          </a>
          <Link to="/brand?tab=results" className="inline-flex min-h-14 items-center rounded-full border border-ivory/25 px-7 font-bold hover:bg-ivory/5">Open Brand Hub → Results</Link>
        </div>

        <div className="mt-12 grid gap-5 md:grid-cols-2">
          <div className="min-w-0 rounded-[28px] bg-ivory/6 p-6 ring-1 ring-ivory/10">
            <ShieldCheck className="size-6 text-[#2fd08f]" aria-hidden />
            <h2 className="mt-3 text-2xl">What is sent</h2>
            <ul className="mt-2 grid gap-1.5 text-ivory/75">
              {['Order number and date', 'Product SKU, size, quantity and price', 'How many came back, and the refund reason', 'Whether the shopper checked their size with FitVerse'].map((t) => (
                <li key={t} className="flex gap-2"><CircleCheck className="mt-0.5 size-4 shrink-0 text-[#2fd08f]" aria-hidden />{t}</li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-ivory/60">Never names, addresses, emails or phone numbers.</p>
          </div>
          <div className="min-w-0 rounded-[28px] bg-ivory/6 p-6 ring-1 ring-ivory/10">
            <ShoppingCart className="size-6 text-marigold" aria-hidden />
            <h2 className="mt-3 text-2xl">When it's sent</h2>
            <p className="mt-2 text-ivory/75">Whenever an order is paid, completed, refunded (including deleting a refund), edited, cancelled, failed or moved to the bin. Unpaid orders aren't sent. If FitVerse can't be reached, the plugin tries again over the next day.</p>
          </div>
        </div>

        <h2 className="mt-14 flex items-center gap-2 text-3xl"><TriangleAlert className="size-7 text-marigold" aria-hidden />If something's wrong</h2>
        <dl className="mt-5 grid gap-3">
          {PROBLEMS.map(([q, a]) => (
            <div key={q} className="min-w-0 rounded-2xl bg-ivory/6 p-5 ring-1 ring-ivory/10">
              <dt className="font-bold">{q}</dt>
              <dd className="mt-1 break-words text-ivory/75 [&_code]:rounded [&_code]:bg-ivory/10 [&_code]:px-1">{a}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  )
}
