import { useMutation } from '@tanstack/react-query'
import { motion, useReducedMotion } from 'motion/react'
import { Check, ShieldAlert, ShoppingCart, Undo2, X } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { ApiError, shopify } from '../lib/api'

const SCOPE_TEXT: Record<string, { text: string; icon: typeof Check }> = {
  read_orders: { text: 'Read orders and refunds', icon: ShoppingCart },
  read_returns: { text: 'Read returns and their reasons', icon: Undo2 },
}

/**
 * Development only: stands in for Shopify's "Install app" page when no Shopify app keys are set.
 * Allow sends the browser back to FitVerse exactly as Shopify would, with a signed code.
 */
export default function DevShopify() {
  const { search } = useLocation()
  const reduce = useReducedMotion()
  const q = new URLSearchParams(search)
  const shop = q.get('shop') ?? ''
  const scopes = (q.get('scope') ?? '').split(',').filter(Boolean)
  const allow = useMutation({
    mutationFn: () => shopify.devApprove(search.replace(/^\?/, '')),
    onSuccess: (r) => { window.location.assign(r.next) },
  })
  return (
    <section className="grid min-h-[100svh] place-items-center bg-[#0f2a1f] px-4 pb-16 pt-[104px]">
      <motion.div initial={reduce ? false : { opacity: 0, y: 24, rotateX: 12 }} animate={{ opacity: 1, y: 0, rotateX: 0 }} style={{ transformPerspective: 900 }}
        className="w-full max-w-md rounded-[28px] bg-white p-8 shadow-[0_40px_80px_-30px_rgb(0_0_0/.6)]" data-testid="dev-shopify">
        <p className="flex items-center gap-2 rounded-xl bg-marigold/25 px-3 py-2 text-sm font-bold"><ShieldAlert className="size-4" aria-hidden /> Pretend Shopify: development only</p>
        <h1 className="mt-5 font-display text-3xl">Install FitVerse?</h1>
        <p className="mt-1 break-all font-mono text-sm text-muted" data-testid="dev-shopify-shop">{shop}</p>
        <p className="mt-4 text-sm text-muted">On the live site this is your Shopify admin. FitVerse is asking to:</p>
        <ul className="mt-3 grid gap-2">
          {scopes.map((s) => {
            const t = SCOPE_TEXT[s] ?? { text: s, icon: Check }
            return <li key={s} className="flex items-center gap-3 rounded-xl bg-paper px-3 py-2 font-semibold"><t.icon className="size-4 text-[#1f9e6e]" aria-hidden />{t.text}</li>
          })}
        </ul>
        {allow.error && <p className="mt-4 text-sm font-semibold text-kumkum-deep" role="alert">{allow.error instanceof ApiError ? allow.error.message : 'Something went wrong.'}</p>}
        <div className="mt-6 grid gap-3">
          <button onClick={() => allow.mutate()} disabled={allow.isPending} data-testid="dev-shopify-allow"
            className="group relative rounded-2xl bg-[#0b6b47] pb-[5px] text-white disabled:opacity-60">
            <span className="flex min-h-14 -translate-y-[5px] items-center justify-center gap-2 rounded-2xl bg-[#1f9e6e] font-bold transition-transform group-hover:-translate-y-[7px] group-active:translate-y-0">
              <Check className="size-5" aria-hidden /> {allow.isPending ? 'Installing…' : 'Install app'}
            </span>
          </button>
          <Link to="/brand?tab=results#shopify" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl font-bold text-muted hover:bg-ink/5" data-testid="dev-shopify-cancel">
            <X className="size-4" aria-hidden /> Cancel
          </Link>
        </div>
      </motion.div>
    </section>
  )
}
