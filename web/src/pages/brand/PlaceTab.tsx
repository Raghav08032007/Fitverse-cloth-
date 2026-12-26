import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { BadgeCheck, Box, CircleAlert, ExternalLink, ImageUp, Plus, Settings2, Trash2, Upload } from 'lucide-react'
import { useState } from 'react'
import { DepthButton } from '../../components/buttons/DepthButton'
import { useToast } from '../../components/Toast'
import { PlaceViewer } from '../../components/place/PlaceViewer'
import { ApiError, place, type PlaceKind, type PlaceMount, type PlacePart, type PlaceProduct, type PlaceProductIn } from '../../lib/api'
import { cn } from '../../lib/cn'
import type { PrepareReport } from '../../lib/place/prepareModel'

const KINDS: [PlaceKind, string, PlaceMount][] = [
  ['sofa', 'Sofa', 'floor'], ['chair', 'Chair', 'floor'], ['bed', 'Bed', 'floor'], ['table', 'Table', 'floor'], ['wardrobe', 'Wardrobe', 'floor'],
  ['drawers', 'Chest of drawers', 'floor'], ['shelf', 'Shelf', 'floor'], ['fridge', 'Fridge', 'floor'], ['washer', 'Washing machine', 'floor'],
  ['tv', 'TV', 'wall'], ['monitor', 'Monitor', 'table'], ['ac', 'Air conditioner', 'wall'], ['lamp', 'Lamp', 'floor'], ['mirror', 'Mirror', 'wall'],
  ['frame', 'Frame / art', 'wall'], ['decor', 'Decor', 'table'], ['other', 'Other', 'floor'],
]
const input = 'w-full rounded-xl bg-white px-3 py-2.5 text-ink ring-1 ring-ink/15 focus:outline-none focus:ring-2 focus:ring-kumkum'
const small = 'inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-bold transition-all active:translate-y-0.5'

function NewProduct({ onDone }: { onDone: () => void }) {
  const toast = useToast()
  const [f, setF] = useState<Record<string, string>>({ kind: 'sofa', mount: 'floor' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const set = (k: string, v: string) => setF((o) => ({ ...o, [k]: v, ...(k === 'kind' ? { mount: KINDS.find((x) => x[0] === v)![2] } : {}) }))
  const m = useMutation({
    mutationFn: () => {
      const body: PlaceProductIn = { sku: f.sku ?? '', name: f.name ?? '', kind: f.kind as PlaceKind, mount: f.mount as PlaceMount,
        widthCm: +f.widthCm, depthCm: +f.depthCm, heightCm: +f.heightCm, priceInr: f.priceInr ? +f.priceInr : null,
        screenInches: f.screenInches ? +f.screenInches : null }
      return place.create(body)
    },
    onSuccess: () => { toast('Product added. Now upload its 3D model.'); setF({ kind: 'sofa', mount: 'floor' }); setErrors({}); onDone() },
    onError: (e) => { if (e instanceof ApiError) { setErrors(e.fields); toast(e.message) } },
  })
  const field = (k: string, label: string, type = 'text', extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="min-w-0 text-sm font-bold text-ink/75">{label}
      <input className={cn(input, 'mt-1', errors[k] && 'ring-2 ring-kumkum')} type={type} value={f[k] ?? ''} onChange={(e) => set(k, e.target.value)} data-field={k} {...extra} />
      {errors[k] && <span className="mt-1 block text-xs text-kumkum">{errors[k]}</span>}
    </label>
  )
  const screen = f.kind === 'tv' || f.kind === 'monitor'
  return (
    <form className="rounded-[28px] bg-white p-6 shadow-[0_8px_0_rgb(0_0_0/.06)] ring-1 ring-ink/10" onSubmit={(e) => { e.preventDefault(); m.mutate() }} data-testid="place-new">
      <h3 className="font-display text-2xl">Add a product to place in rooms</h3>
      <p className="mt-1 text-sm text-ink/65">Its real size is required: the 3D model is scaled to it, and shoppers see it at exactly this size in their room.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {field('sku', 'SKU')}
        {field('name', 'Name')}
        <label className="text-sm font-bold text-ink/75">What it is
          <select className={cn(input, 'mt-1')} value={f.kind} onChange={(e) => set('kind', e.target.value)} data-field="kind">
            {KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="text-sm font-bold text-ink/75">Goes on the
          <select className={cn(input, 'mt-1')} value={f.mount} onChange={(e) => set('mount', e.target.value)} data-field="mount">
            <option value="floor">Floor</option><option value="wall">Wall</option><option value="table">Table</option>
          </select>
        </label>
        {field('widthCm', 'Width (cm)', 'number', { step: '0.1', required: true })}
        {field('depthCm', 'Depth (cm)', 'number', { step: '0.1', required: true })}
        {field('heightCm', 'Height (cm)', 'number', { step: '0.1', required: true })}
        {field('priceInr', 'Price (₹)', 'number')}
        {screen && field('screenInches', 'Screen (inches)', 'number', { step: '0.1' })}
      </div>
      <DepthButton type="submit" busy={m.isPending} className="mt-5 sm:w-auto" data-testid="place-create"><Plus className="size-5" aria-hidden />Add product</DepthButton>
    </form>
  )
}

const ROLE_LABEL: Record<PlacePart['role'], string> = { door: 'Door (swings)', drawer: 'Drawer (slides)', lid: 'Lid (lifts)', recline: 'Backrest (reclines)', screen: 'Screen (turns on)', lamp: 'Lamp light' }

function Setup({ p, onDone }: { p: PlaceProduct; onDone: () => void }) {
  const toast = useToast()
  const nodes = (p.check?.nodes ?? []).filter((n) => n !== 'fitverse_root' && n !== 'root')
  const [parts, setParts] = useState<PlacePart[]>(p.parts)
  const [specs, setSpecs] = useState(p.specs)
  const [variants, setVariants] = useState(p.variants)
  const [hotspots, setHotspots] = useState(p.hotspots)
  const m = useMutation({
    mutationFn: () => place.setup(p.id, { parts, hotspots, variants, specs }),
    onSuccess: () => { toast('Saved'); onDone() },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not save.'),
  })
  const upd = (i: number, v: Partial<PlacePart>) => setParts((a) => a.map((x, j) => (j === i ? { ...x, ...v } : x)))
  return (
    <div className="mt-4 space-y-5 rounded-2xl bg-sand/50 p-4" data-testid="place-setup">
      <div>
        <p className="font-bold">Parts that work when tapped</p>
        <p className="text-sm text-ink/60">Pick a part of the model by its name and say what it does.</p>
        {parts.map((pt, i) => (
          <div key={i} className="mt-2 flex flex-wrap items-end gap-2" data-part-row={i}>
            <select className={cn(input, 'w-auto')} value={pt.node} onChange={(e) => upd(i, { node: e.target.value })} aria-label="Part">{nodes.map((n) => <option key={n}>{n}</option>)}</select>
            <select className={cn(input, 'w-auto')} value={pt.role} onChange={(e) => upd(i, { role: e.target.value as PlacePart['role'] })} aria-label="What it does">
              {Object.entries(ROLE_LABEL).map(([r, l]) => <option key={r} value={r}>{l}</option>)}
            </select>
            {(pt.role === 'door' || pt.role === 'lid' || pt.role === 'recline') && <>
              <select className={cn(input, 'w-auto')} value={pt.hinge ?? ''} onChange={(e) => upd(i, { hinge: e.target.value as PlacePart['hinge'] })} aria-label="Hinge">
                <option value="">Hinge on…</option><option value="left">Left edge</option><option value="right">Right edge</option><option value="top">Top edge</option><option value="bottom">Bottom edge</option><option value="back">Back edge</option>
              </select>
              <input className={cn(input, 'w-24')} type="number" placeholder="Angle°" value={pt.angle ?? ''} onChange={(e) => upd(i, { angle: e.target.value ? +e.target.value : undefined })} aria-label="Opening angle" />
            </>}
            {pt.role === 'drawer' && <input className={cn(input, 'w-28')} type="number" placeholder="Slide cm" value={pt.slideCm ?? ''} onChange={(e) => upd(i, { slideCm: e.target.value ? +e.target.value : undefined })} aria-label="Slides out (cm)" />}
            {pt.role === 'lamp' && <select className={cn(input, 'w-auto')} value={pt.light ?? 'warm'} onChange={(e) => upd(i, { light: e.target.value as 'warm' | 'cool' })} aria-label="Light colour"><option value="warm">Warm light</option><option value="cool">Cool light</option></select>}
            <button type="button" className="p-2 text-kumkum" onClick={() => setParts((a) => a.filter((_, j) => j !== i))} aria-label="Remove part"><Trash2 className="size-4" /></button>
          </div>
        ))}
        {nodes.length > 0 && <button type="button" className={cn(small, 'mt-2 bg-white ring-1 ring-ink/15')} onClick={() => setParts((a) => [...a, { node: nodes[0], role: 'door', hinge: 'left', angle: 100 }])} data-testid="add-part"><Plus className="size-4" />Add a part</button>}
      </div>
      <div>
        <p className="font-bold">Specs</p>
        {specs.map((s, i) => (
          <div key={i} className="mt-2 flex gap-2">
            <input className={input} placeholder="e.g. Refresh rate" value={s.label} onChange={(e) => setSpecs((a) => a.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label="Spec name" />
            <input className={input} placeholder="e.g. 120 Hz" value={s.value} onChange={(e) => setSpecs((a) => a.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} aria-label="Spec value" />
          </div>
        ))}
        <button type="button" className={cn(small, 'mt-2 bg-white ring-1 ring-ink/15')} onClick={() => setSpecs((a) => [...a, { label: '', value: '' }])}><Plus className="size-4" />Add a spec</button>
      </div>
      <div>
        <p className="font-bold">Colours</p>
        {variants.map((v, i) => (
          <div key={i} className="mt-2 flex flex-wrap gap-2">
            <input className={cn(input, 'w-40')} placeholder="Name" value={v.name} onChange={(e) => setVariants((a) => a.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Colour name" />
            <input type="color" className="h-11 w-14 rounded-lg" value={v.color} onChange={(e) => setVariants((a) => a.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))} aria-label="Colour" />
            <select className={cn(input, 'w-auto')} value={v.material ?? ''} onChange={(e) => setVariants((a) => a.map((x, j) => (j === i ? { ...x, material: e.target.value || undefined } : x)))} aria-label="Material it changes">
              <option value="">All non-metal parts</option>{(p.check?.materials ?? []).map((m) => <option key={m}>{m}</option>)}
            </select>
          </div>
        ))}
        <button type="button" className={cn(small, 'mt-2 bg-white ring-1 ring-ink/15')} onClick={() => setVariants((a) => [...a, { name: '', color: '#6b7a8f' }])}><Plus className="size-4" />Add a colour</button>
      </div>
      <div>
        <p className="font-bold">Hotspots</p>
        <p className="text-sm text-ink/60">A + on the model with a note (ports, buttons, features). Position in cm from the floor centre: across, up, front.</p>
        {hotspots.map((h, i) => (
          <div key={i} className="mt-2 flex flex-wrap gap-2">
            <input className={cn(input, 'w-40')} placeholder="Label" value={h.label} onChange={(e) => setHotspots((a) => a.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} aria-label="Hotspot label" />
            <input className={cn(input, 'min-w-48 flex-1')} placeholder="Note" value={h.text} onChange={(e) => setHotspots((a) => a.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} aria-label="Hotspot note" />
            {[0, 1, 2].map((k) => (
              <input key={k} className={cn(input, 'w-20')} type="number" value={Math.round(h.pos[k] * 100)} aria-label={['Across cm', 'Up cm', 'Front cm'][k]}
                onChange={(e) => setHotspots((a) => a.map((x, j) => (j === i ? { ...x, pos: x.pos.map((v, n) => (n === k ? +e.target.value / 100 : v)) as [number, number, number] } : x)))} />
            ))}
          </div>
        ))}
        <button type="button" className={cn(small, 'mt-2 bg-white ring-1 ring-ink/15')} onClick={() => setHotspots((a) => [...a, { label: '', text: '', pos: [0, p.heightCm / 200, p.depthCm / 200] }])}><Plus className="size-4" />Add a hotspot</button>
      </div>
      <DepthButton type="button" onClick={() => m.mutate()} busy={m.isPending} className="sm:w-auto" data-testid="setup-save">Save set-up</DepthButton>
    </div>
  )
}

function Card({ p }: { p: PlaceProduct }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [report, setReport] = useState<PrepareReport | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [open, setOpen] = useState<'setup' | 'review' | null>(null)
  const [confirmShape, setConfirmShape] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['place-mine'] })
  const fail = (e: unknown) => toast(e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong.')

  const onModel = async (file: File) => {
    setBusy('model')
    try {
      const { prepareModel } = await import('../../lib/place/prepareModel')
      const r = await prepareModel(await file.arrayBuffer(), { w: p.widthCm, d: p.depthCm, h: p.heightCm })
      setReport(r.report)
      await place.uploadModel(p.id, new Blob([r.glb as BlobPart], { type: 'model/gltf-binary' }), new Blob([r.plain as BlobPart], { type: 'model/gltf-binary' }))
      toast('3D model ready. Check it, then approve it.')
      refresh()
    } catch (e) { fail(e) } finally { setBusy(null) }
  }
  const onPhoto = async (file: File) => { setBusy('photo'); try { await place.uploadPhoto(p.id, file); refresh() } catch (e) { fail(e) } finally { setBusy(null) } }
  const approve = async () => { setBusy('approve'); try { await place.approve(p.id, confirmShape); toast('Live: shoppers can see it now.'); setOpen(null); refresh() } catch (e) { fail(e) } finally { setBusy(null) } }
  const unpublish = async () => { await place.unpublish(p.id).catch(fail); refresh() }
  const remove = async () => { if (confirm(`Delete ${p.name}?`)) { await place.remove(p.id).catch(fail); refresh() } }
  const c = p.check
  const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`)

  return (
    <motion.li layout className="rounded-[28px] bg-white p-5 shadow-[0_8px_0_rgb(0_0_0/.06)] ring-1 ring-ink/10" data-place={p.sku}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-xl">{p.name} <span className="text-sm text-ink/50">{p.sku}</span></p>
          <p className="text-sm text-ink/65">W {p.widthCm} × D {p.depthCm} × H {p.heightCm} cm · {p.mount}{p.priceInr != null ? ` · ₹${p.priceInr.toLocaleString('en-IN')}` : ''}</p>
        </div>
        <span data-testid="place-status" data-status={p.status} className={cn('rounded-full px-3 py-1 text-sm font-bold', p.status === 'live' ? 'bg-[#2fd08f]/20 text-[#11734c]' : 'bg-marigold/20 text-[#8a5a00]')}>
          {p.status === 'live' ? 'Live' : 'Draft: shoppers can’t see it'}
        </span>
      </div>

      {c && (
        <div className={cn('mt-3 flex items-start gap-2 rounded-2xl p-3 text-sm', c.trueSize ? 'bg-[#2fd08f]/10' : c.proportionsOff ? 'bg-kumkum/10' : 'bg-marigold/10')} data-testid="model-check" data-true={c.trueSize} data-off={c.proportionsOff}>
          {c.trueSize ? <BadgeCheck className="size-5 shrink-0 text-[#11734c]" aria-hidden /> : <CircleAlert className="size-5 shrink-0 text-kumkum" aria-hidden />}
          <span>Model measures {c.sizeCm.w} × {c.sizeCm.d} × {c.sizeCm.h} cm{c.trueSize ? ': true size.' : ` : up to ${c.worstPct}% off the product's size${c.proportionsOff ? '. Its shape differs from the product: compare it with the photo before approving.' : '.'}`}
            {' '}{c.triangles.toLocaleString('en-IN')} triangles, {kb(c.bytes)}{c.mobileOk ? '' : ' (heavy for phones: over 5 MB)'}.</span>
        </div>
      )}
      {report && (
        <p className="mt-2 text-xs text-ink/60" data-testid="prepare-report">
          Fixed in your browser: {report.unitsGuess}{report.stoodUp ? ', stood upright (it was lying on its back)' : ''}, set on the floor and centred; {kb(report.bytesIn)} → {kb(report.bytesOut)}.
        </p>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <label className={cn(small, 'cursor-pointer bg-ink text-ivory shadow-[0_4px_0_#000] hover:-translate-y-0.5', busy === 'model' && 'opacity-60')}>
          <Upload className="size-4" aria-hidden />{busy === 'model' ? 'Preparing…' : p.model ? 'Replace 3D model' : 'Upload 3D model (.glb)'}
          <input type="file" accept=".glb,model/gltf-binary" className="sr-only" data-testid="model-input" disabled={!!busy} onChange={(e) => e.target.files?.[0] && onModel(e.target.files[0])} />
        </label>
        <label className={cn(small, 'cursor-pointer bg-white ring-1 ring-ink/15 hover:-translate-y-0.5')}>
          <ImageUp className="size-4" aria-hidden />{p.photo ? 'Replace photo' : 'Add product photo'}
          <input type="file" accept="image/*" className="sr-only" data-testid="photo-input" onChange={(e) => e.target.files?.[0] && onPhoto(e.target.files[0])} />
        </label>
        {p.model && <button type="button" className={cn(small, 'bg-white ring-1 ring-ink/15')} onClick={() => setOpen(open === 'setup' ? null : 'setup')} data-testid="open-setup"><Settings2 className="size-4" aria-hidden />Parts, specs, colours</button>}
        {p.model && p.status === 'draft' && <button type="button" className={cn(small, 'bg-kumkum text-white shadow-[0_4px_0_#7a1f19] hover:-translate-y-0.5')} onClick={() => setOpen(open === 'review' ? null : 'review')} data-testid="open-review"><Box className="size-4" aria-hidden />Check and approve</button>}
        {p.status === 'live' && <a href={p.path} target="_blank" rel="noreferrer" className={cn(small, 'bg-white ring-1 ring-ink/15')} data-testid="view-live"><ExternalLink className="size-4" aria-hidden />View as shoppers</a>}
        {p.status === 'live' && <button type="button" className={cn(small, 'bg-white ring-1 ring-ink/15')} onClick={unpublish}>Hide from shoppers</button>}
        <button type="button" className={cn(small, 'text-kumkum')} onClick={remove} aria-label={`Delete ${p.name}`}><Trash2 className="size-4" aria-hidden /></button>
      </div>

      {open === 'setup' && <Setup p={p} onDone={() => { setOpen(null); refresh() }} />}
      {open === 'review' && (
        <div className="mt-4 rounded-2xl bg-sand/50 p-4" data-testid="review">
          <p className="font-bold">Does the 3D model look like the product?</p>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <PlaceViewer product={p} className="h-80" />
            {p.photo ? <img src={p.photo} alt={`${p.name} photo`} className="h-80 w-full rounded-[28px] bg-white object-contain" /> : <div className="grid h-80 place-items-center rounded-[28px] bg-white p-6 text-center text-sm text-ink/60">Add a product photo to compare side by side.</div>}
          </div>
          {c?.proportionsOff && (
            <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmShape} onChange={(e) => setConfirmShape(e.target.checked)} data-testid="confirm-shape" className="mt-1" />
              I've compared it with the product: its shape is right even though it's {c.worstPct}% off on one side.</label>
          )}
          <DepthButton type="button" onClick={approve} busy={busy === 'approve'} className="mt-4 sm:w-auto" data-testid="approve">Approve: show it to shoppers</DepthButton>
        </div>
      )}
    </motion.li>
  )
}

/** Brand Hub → Place: products shoppers see in 3D and in their own room at true size. */
export function PlaceTab() {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['place-mine'], queryFn: place.mine })
  return (
    <div className="space-y-6" data-testid="place-tab">
      <NewProduct onDone={() => qc.invalidateQueries({ queryKey: ['place-mine'] })} />
      <ul className="space-y-4">
        {(q.data?.products ?? []).map((p) => <Card key={p.id} p={p} />)}
      </ul>
      {q.data && !q.data.products.length && <p className="text-ink/60">No products yet. Add one above, then upload its 3D model.</p>}
    </div>
  )
}
