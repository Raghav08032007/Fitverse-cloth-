import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Download, Fingerprint, Globe, Server, ShoppingBag } from 'lucide-react'
import { useState } from 'react'
import { DepthButton } from '../../components/buttons/DepthButton'
import { CopyBox } from '../../components/CopyBox'
import { Field } from '../../components/Field'
import { ApiError, fitid, type FitIdScope } from '../../lib/api'
import { UpgradeNote } from './BillingTab'
import { cn } from '../../lib/cn'

/** Brand Hub → Fit ID & plugins: connections (OAuth clients), the widget snippet, plugin downloads. */
export function FitIdTab() {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['brand-fitid'], queryFn: fitid.clients })
  const [kind, setKind] = useState<'public' | 'server'>('public')
  const [name, setName] = useState('')
  const [origins, setOrigins] = useState('')
  const [redirects, setRedirects] = useState('')
  const [scopes, setScopes] = useState<FitIdScope[]>(['size'])
  const [errs, setErrs] = useState<Record<string, string>>({})
  const [made, setMade] = useState<{ clientId: string; secret: string | null } | null>(null)
  const split = (s: string) => s.split(/[\s,]+/).filter(Boolean)
  const create = useMutation({
    mutationFn: () => fitid.createClient({ name, kind, origins: split(origins), redirectUris: split(redirects), scopes }),
    onSuccess: (r) => { setMade({ clientId: r.client.clientId, secret: r.clientSecret }); setErrs({}); qc.invalidateQueries({ queryKey: ['brand-fitid'] }) },
    onError: (e) => setErrs(e instanceof ApiError ? { ...e.fields, form: Object.keys(e.fields).length ? '' : e.message } : { form: 'Something went wrong.' }),
  })
  const revoke = useMutation({ mutationFn: fitid.revokeClient, onSuccess: () => qc.invalidateQueries({ queryKey: ['brand-fitid'] }) })
  const origin = window.location.origin
  const firstPublic = made && !made.secret ? made.clientId : data?.clients.find((c) => c.kind === 'public' && !c.revoked)?.clientId ?? 'fvc_YOUR_CONNECTION'

  return (
    <div className="grid gap-10 lg:grid-cols-2">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-2xl"><Fingerprint className="size-6 text-kumkum" aria-hidden /> Fit ID on your shop</h3>
        <p className="mt-2 text-muted">Shoppers say yes once; after that your shop shows their size on <b className="text-ink">every product</b>, without a pop-up each time. Add <code className="rounded bg-ink/5 px-1">data-fitid</code> to the widget line:</p>
        <div className="mt-4"><CopyBox label="Fit ID widget code" text={`<script src="${origin}/widget.js" data-key="pk_live_YOUR_KEY"\n        data-fitid="${firstPublic}"></script>\n<button data-fitverse-product="YOUR-SKU">Find my size</button>`} /></div>
        <p className="mt-3 text-sm text-muted">Shoppers see exactly what you asked for, every look is listed for them, and they can take access back. You get a different ID per shopper per shop, so shops can't match customers with each other.</p>

        <h3 className="mt-10 text-2xl">Plugins</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <motion.a whileHover={{ y: -4 }} href="/plugins/fitverse-woocommerce.zip" download className="group rounded-[24px] bg-[#7f54b3] p-5 text-white shadow-[0_6px_0_#5c3a87]" data-testid="woo-download">
            <ShoppingBag className="size-7" aria-hidden />
            <p className="mt-3 font-display text-xl">WooCommerce</p>
            <p className="text-sm text-white/80">WordPress plugin: a size button on every product. GPL-2.0+.</p>
            <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold"><Download className="size-4" aria-hidden /> Download .zip</span>
          </motion.a>
          <motion.a whileHover={{ y: -4 }} href="/plugins/fitverse-shopify.zip" download className="group rounded-[24px] bg-[#5e8e3e] p-5 text-white shadow-[0_6px_0_#3f6428]" data-testid="shopify-download">
            <ShoppingBag className="size-7" aria-hidden />
            <p className="mt-3 font-display text-xl">Shopify</p>
            <p className="text-sm text-white/80">Theme app extension: drag "Find my size" into your product page.</p>
            <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold"><Download className="size-4" aria-hidden /> Download source</span>
          </motion.a>
        </div>
      </div>

      <div className="min-w-0">
        <h3 className="text-2xl">Your Fit ID connections</h3>
        {create.error && <div className="mt-4"><UpgradeNote error={create.error} what="Fit ID connections" /></div>}
        <form onSubmit={(e) => { e.preventDefault(); create.mutate() }} className="mt-4 grid gap-3 rounded-[24px] bg-ivory p-5" data-testid="fitid-form">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Connection type">
            {([['public', 'Website (widget, Shopify)', Globe], ['server', 'Server (WooCommerce, your backend)', Server]] as const).map(([v, l, I]) => (
              <button key={v} type="button" role="radio" aria-checked={kind === v} onClick={() => setKind(v)} className={cn('inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-bold', kind === v ? 'bg-ink text-ivory' : 'bg-paper')}><I className="size-4" aria-hidden />{l}</button>
            ))}
          </div>
          <Field label="Name" name="fitid-name" value={name} onChange={(e) => setName(e.target.value)} error={errs.name} hint="For you, e.g. Loom House website." />
          <Field label="Your shop's site (one or more)" name="fitid-origins" value={origins} onChange={(e) => setOrigins(e.target.value)} error={errs.origins}
            hint={kind === 'public' ? 'The pages that may show the Fit ID button, e.g. https://loomhouse.in' : 'Optional for servers.'} />
          {kind === 'server' && <Field label="Redirect address" name="fitid-redirects" value={redirects} onChange={(e) => setRedirects(e.target.value)} error={errs.redirectUris}
            hint="Where FitVerse sends shoppers back after they say yes. The WooCommerce plugin shows it in Settings → FitVerse (it ends in /wc-api/fitverse/)." />}
          <fieldset>
            <legend className="text-sm font-bold">What you may ask shoppers for</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {data?.scopes.map((s) => (
                <button key={s.key} type="button" role="checkbox" aria-checked={scopes.includes(s.key)} onClick={() => setScopes((x) => x.includes(s.key) ? x.filter((y) => y !== s.key) : [...x, s.key])}
                  className={cn('min-h-11 rounded-full px-4 text-sm font-bold', scopes.includes(s.key) ? 'bg-marigold text-ink' : 'bg-paper')}>{s.label}</button>
              ))}
            </div>
            {errs.scopes && <p className="mt-1 text-sm font-semibold text-kumkum-deep">{errs.scopes}</p>}
          </fieldset>
          {errs.form && <p role="alert" className="text-sm font-semibold text-kumkum-deep">{errs.form}</p>}
          <DepthButton type="submit" busy={create.isPending}>Create connection</DepthButton>
        </form>
        {made && (
          <div className="mt-4 rounded-2xl border-2 border-marigold bg-marigold/10 p-4" role="status" data-testid="fitid-made">
            <p className="font-bold">Connection ID</p>
            <div className="mt-2"><CopyBox label="connection ID" text={made.clientId} /></div>
            {made.secret && <><p className="mt-3 font-bold">Secret: copy it now. It won't be shown again.</p><div className="mt-2"><CopyBox label="secret" text={made.secret} /></div></>}
          </div>
        )}
        <ul className="mt-5 grid gap-2" data-testid="fitid-clients">
          {data?.clients.map((c) => (
            <li key={c.id} className={cn('flex items-center justify-between gap-3 rounded-2xl bg-ivory px-4 py-3', c.revoked && 'opacity-50')}>
              <div className="min-w-0">
                <p className="truncate font-bold">{c.name} <span className="font-normal text-muted">· {c.kind === 'server' ? 'server' : 'website'}</span></p>
                <p className="truncate font-mono text-xs text-muted">{c.clientId}</p>
                <p className="text-xs text-muted">{c.connected} {c.connected === 1 ? 'shopper' : 'shoppers'} connected · {c.scopes.join(', ')}{c.revoked ? ' · revoked' : ''}</p>
              </div>
              {!c.revoked && <button onClick={() => revoke.mutate(c.id)} className="min-h-10 rounded-xl px-3 text-sm font-bold text-kumkum hover:bg-kumkum/10">Revoke</button>}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
