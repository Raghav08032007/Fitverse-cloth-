import { AnimatePresence, motion } from 'motion/react'
import { Box, Check, FileText, Globe, Lock, MessageSquareText, Move, Palette, Ruler, Scissors, Shirt, Sparkles, Wand2 } from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { DepthButton } from '../components/buttons/DepthButton'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { ApiError, designs, type Design, type DesignOptions, type DesignParams, type TemplateKey } from '../lib/api'
import { cn } from '../lib/cn'
import { bodyLevels, levelCm, STANDARD_M } from '../lib/design/geometry'
import { renderDesign, toPng, type Rendered } from '../lib/design/render'

const Garment3D = lazy(() => import('../components/three/Garment3D').then((m) => ({ default: m.Garment3D })))

type Opts = DesignOptions
const TEMPLATE_EMOJI: Record<TemplateKey, string> = { kurta: '🥻', kurti: '👚', blouse: '🎽', shirt: '👔', dress: '👗' }

export function defaultsFor(o: Opts, t: TemplateKey, keep?: Partial<DesignParams>): DesignParams {
  const tp = o.templates.find((x) => x.key === t)!
  const neckline = keep?.neckline ?? tp.neckline
  const silhouette = keep?.silhouette && tp.silhouettes.includes(keep.silhouette) ? keep.silhouette : tp.silhouettes[0]
  const level = keep?.level != null ? Math.min(tp.levels[1], Math.max(tp.levels[0], keep.level)) : tp.level
  return {
    template: t, neckline, neckDepth: keep?.neckDepth ?? o.necklines.find((n) => n.key === neckline)!.depth,
    backDepth: keep?.backDepth ?? (t === 'blouse' ? 8 : 3), sleeve: keep?.sleeve ?? tp.sleeve, sleeveStyle: keep?.sleeveStyle ?? 'straight',
    level, fit: keep?.fit ?? 'regular', silhouette, slits: tp.slits && silhouette === 'straight' && level > 1 && (keep?.slits ?? true),
    fabric: keep?.fabric ?? 'cotton', color: keep?.color ?? '#2e5daf',
    print: { kind: 'none', color: '#f0e2c0', scale: 1, ...keep?.print }, border: { on: false, color: '#c2a046', width: 5, ...keep?.border },
  }
}

/** Shoulder-line centimetres → the body level (the inverse of levelCm). */
function levelOf(cm: number): number {
  const lv = bodyLevels(STANDARD_M)
  const keys = Object.keys(lv).map(Number).sort((a, b) => a - b)
  if (cm <= lv[keys[0]]) return keys[0]
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1]
    if (cm <= lv[b]) return a + (cm - lv[a]) / (lv[b] - lv[a])
  }
  return keys[keys.length - 1]
}
function levelLabel(o: Opts, level: number) {
  const near = o.levels.reduce((a, b) => (Math.abs(b.value - level) < Math.abs(a.value - level) ? b : a))
  const d = level - near.value
  return Math.abs(d) < 0.15 ? `to the ${near.label}` : `${d > 0 ? 'below' : 'above'} the ${near.label}`
}

function Chip({ on, children, onClick, label }: { on: boolean; children: React.ReactNode; onClick: () => void; label?: string }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} onClick={onClick}
      className={cn('min-h-11 rounded-full border-2 px-4 text-sm font-bold transition-all active:scale-95',
        on ? 'border-ink bg-ink text-ivory shadow-[0_3px_0_var(--color-kumkum)]' : 'border-ink/12 bg-white hover:-translate-y-0.5 hover:border-ink/40')}>{children}</button>
  )
}
function Section({ icon: Icon, title, children }: { icon: typeof Shirt; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-[24px] bg-white p-5 shadow-[0_10px_30px_-22px_rgb(22_18_15/.5)]">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-[0.14em] text-muted"><Icon className="size-4" aria-hidden /> {title}</h2>
      {children}
    </section>
  )
}

/** A swatch you can tap (garment colour) or drag onto the garment or its border. */
function Swatch({ hex, name, on, onPick, onDrop }: { hex: string; name: string; on: boolean; onPick: () => void; onDrop: (x: number, y: number) => void }) {
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const start = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  return (
    <>
      <button type="button" aria-pressed={on} aria-label={name} title={`${name}: tap, or drag onto the garment or its border`}
        onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY, moved: false }; (e.target as Element).setPointerCapture?.(e.pointerId) }}
        onPointerMove={(e) => { const s = start.current; if (!s) return; if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > 6) s.moved = true; if (s.moved) setDrag({ x: e.clientX, y: e.clientY }) }}
        onPointerUp={(e) => { const s = start.current; start.current = null; setDrag(null); if (s?.moved) onDrop(e.clientX, e.clientY); else onPick() }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick() } }}
        className={cn('size-9 touch-none rounded-full border-2 transition-transform hover:scale-110', on ? 'border-ink ring-2 ring-marigold ring-offset-2' : 'border-white shadow')}
        style={{ background: hex }} />
      {drag && <span className="pointer-events-none fixed z-50 size-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-4 border-white shadow-xl" style={{ left: drag.x, top: drag.y, background: hex }} aria-hidden />}
    </>
  )
}

type Handle = 'hem' | 'sleeve' | 'neck'

/** The flat drawing with handles to drag the hem, the sleeve and the neckline. */
function FlatStage({ params, opts, onChange, stageRef }: { params: DesignParams; opts: Opts; onChange: (p: Partial<DesignParams>) => void; stageRef: React.RefObject<HTMLDivElement | null> }) {
  const holder = useRef<HTMLDivElement>(null)
  const [r, setR] = useState<Rendered | null>(null)
  const [scale, setScale] = useState(1)
  const [active, setActive] = useState<Handle | null>(null)
  useEffect(() => {
    const out = renderDesign(params, { pxPerCm: 6 })
    out.canvas.className = 'block h-auto w-full'
    out.canvas.setAttribute('aria-hidden', 'true')
    holder.current?.replaceChildren(out.canvas)
    setR(out)
  }, [params])
  useEffect(() => {
    const el = holder.current
    if (!el || !r) return
    const ro = new ResizeObserver(() => setScale(el.clientWidth / r.canvas.width))
    ro.observe(el); setScale(el.clientWidth / r.canvas.width)
    return () => ro.disconnect()
  }, [r])
  if (!r) return <div ref={stageRef} className="relative mx-auto w-full max-w-[420px]" data-testid="flat-stage"><div ref={holder} /></div>
  const k = r.pxPerCm * scale
  const P = (x: number, y: number) => [r.originX * scale + x * k, r.originY * scale + y * k]
  const g = r.geo
  const tp = opts.templates.find((t) => t.key === params.template)!
  const hem = P(0, g.yHem)
  const neck = P(0, params.neckDepth)
  const sl = r.sleeve
  const cuff = sl ? P((sl.cuffTop[0] + sl.cuffBottom[0]) / 2, (sl.cuffTop[1] + sl.cuffBottom[1]) / 2) : P(g.shoulder / 2 + 1, g.yShoulder + 2)
  const toCm = (clientX: number, clientY: number) => {
    const box = holder.current!.getBoundingClientRect()
    return [(clientX - box.left - r.originX * scale) / k, (clientY - box.top - r.originY * scale) / k]
  }
  const drag = (h: Handle, cx: number, cy: number) => {
    const [x, y] = toCm(cx, cy)
    if (h === 'hem') {
      const lv = Math.min(tp.levels[1], Math.max(tp.levels[0], levelOf(y - 4)))
      onChange({ level: Math.round(lv * 100) / 100 })
    } else if (h === 'neck') {
      onChange({ neckDepth: Math.round(Math.min(25, Math.max(2, y)) * 2) / 2 })
    } else {
      // distance from the shoulder point along the arm, as a share of the arm
      const sx = g.shoulder / 2, sy = g.yShoulder
      const ang = (50 * Math.PI) / 180
      const along = (x - sx) * Math.cos(ang) + (y - sy) * Math.sin(ang)
      let f = Math.max(0, Math.min(1, along / STANDARD_M.sleeve))
      if (f < 0.06) f = 0
      onChange({ sleeve: Math.round(f * 100) / 100 })
    }
  }
  const keyStep = (h: Handle, dir: number) => {
    if (h === 'hem') onChange({ level: Math.round(Math.min(tp.levels[1], Math.max(tp.levels[0], params.level + dir * 0.1)) * 100) / 100 })
    else if (h === 'neck') onChange({ neckDepth: Math.min(25, Math.max(2, params.neckDepth + dir)) })
    else onChange({ sleeve: Math.round(Math.min(1, Math.max(0, params.sleeve + dir * 0.05)) * 100) / 100 })
  }
  const lengthCm = Math.round(levelCm(STANDARD_M, params.level) + 4)
  const handles: { h: Handle; at: number[]; label: string; value: string }[] = [
    { h: 'neck', at: neck, label: 'Neckline depth', value: `${params.neckDepth} cm deep` },
    { h: 'sleeve', at: cuff, label: 'Sleeve length', value: params.sleeve === 0 ? 'sleeveless' : `${Math.round(params.sleeve * 100)}% of the arm` },
    { h: 'hem', at: hem, label: 'Length', value: `${levelLabel(opts, params.level)} · ${lengthCm} cm on size M` },
  ]
  return (
    <div ref={stageRef} className="relative mx-auto w-full max-w-[420px] select-none" data-testid="flat-stage">
      <div ref={holder} />
      {handles.map(({ h, at, label, value }) => (
        <button key={h} type="button" aria-label={`${label}: ${value}. Drag, or use the arrow keys.`} data-handle={h}
          className={cn('group absolute grid size-11 -translate-x-1/2 -translate-y-1/2 touch-none place-items-center rounded-full', active === h ? 'z-20' : 'z-10')}
          style={{ left: at[0], top: at[1] }}
          onPointerDown={(e) => { setActive(h); (e.target as Element).setPointerCapture?.(e.pointerId) }}
          onPointerMove={(e) => { if (active === h && e.buttons) drag(h, e.clientX, e.clientY) }}
          onPointerUp={() => setActive(null)} onBlur={() => setActive(null)}
          onKeyDown={(e) => {
            const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]
            if (d) { e.preventDefault(); keyStep(h, d) }
          }}>
          <span className={cn('grid size-7 place-items-center rounded-full border-[3px] border-white bg-kumkum shadow-[0_4px_14px_rgb(22_18_15/.45)] transition-transform',
            active === h ? 'scale-125' : 'group-hover:scale-110')}><Move className="size-3.5 text-white" aria-hidden /></span>
          <AnimatePresence>
            {active === h && (
              <motion.span initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-3 py-1 text-xs font-bold text-ivory" role="status">{value}</motion.span>
            )}
          </AnimatePresence>
        </button>
      ))}
    </div>
  )
}

export default function DesignStudio() {
  const { id } = useParams()
  const [search] = useSearchParams()
  const nav = useNavigate()
  const toast = useToast()
  const isNew = !id || id === 'new'
  const [opts, setOpts] = useState<Opts | null>(null)
  const [params, setParams] = useState<DesignParams | null>(null)
  const [saved, setSaved] = useState<Design | null>(null)
  const [name, setName] = useState('')
  const [nameErr, setNameErr] = useState('')
  const [view, setView] = useState<'flat' | '3d'>('flat')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [text, setText] = useState('')
  const [heard, setHeard] = useState<{ understood: string[]; notUnderstood: string[] } | null>(null)
  const [describing, setDescribing] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let off = false
    designs.options().then(async (o) => {
      if (off) return
      setOpts(o)
      if (isNew) {
        const t = (search.get('template') as TemplateKey) || 'kurta'
        setParams(defaultsFor(o, o.templates.some((x) => x.key === t) ? t : 'kurta'))
        setName('')
      } else {
        try {
          const { design } = await designs.get(Number(id))
          if (off) return
          setSaved(design); setParams(design.params); setName(design.name)
        } catch { toast("That design wasn't found."); nav('/studio/designs', { replace: true }) }
      }
    }).catch(() => toast("We couldn't open the Design Studio."))
    return () => { off = true }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  const update = (p: Partial<DesignParams>) => { setParams((cur) => (cur ? { ...cur, ...p } : cur)); setDirty(true) }
  const tp = useMemo(() => (opts && params ? opts.templates.find((t) => t.key === params.template)! : null), [opts, params])
  if (!opts || !params || !tp) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Opening the Design Studio" /></div>

  const setTemplate = (t: TemplateKey) => { setParams(defaultsFor(opts, t, { ...params, level: undefined, sleeve: undefined })); setDirty(true) }

  async function describe(e: React.FormEvent) {
    e.preventDefault()
    if (text.trim().length < 2) return
    setDescribing(true)
    try {
      const r = await designs.describe(text)
      const t = (r.params.template ?? params!.template) as TemplateKey
      const base = r.params.template && r.params.template !== params!.template ? defaultsFor(opts!, t, { ...params!, level: undefined, sleeve: undefined }) : params!
      const next: DesignParams = {
        ...base, ...r.params, print: { ...base.print, ...(r.params.print ?? {}) }, border: { ...base.border, ...(r.params.border ?? {}) },
      } as DesignParams
      if (r.params.neckline && r.params.neckline !== params!.neckline) next.neckDepth = opts!.necklines.find((n) => n.key === r.params.neckline)!.depth
      setParams(defaultsFor(opts!, t, next)); setDirty(true)
      setHeard({ understood: r.understood, notUnderstood: r.notUnderstood })
      if (!name) {
        // a short name from the first words, cut at a word and before any list ("…, gold border")
        const words = text.trim().split(',')[0].split(/\s+/)
        let n = ''
        for (const w of words) { if ((n + ' ' + w).trim().length > 40) break; n = (n + ' ' + w).trim() }
        setName((n || text.trim().slice(0, 40)).replace(/^./, (c) => c.toUpperCase()))
      }
    } catch (err) {
      setHeard(null)
      toast(err instanceof ApiError ? err.message : "We couldn't read that.")
    } finally { setDescribing(false) }
  }

  /** A colour dropped on the stage: on the border band it colours the border, anywhere else the cloth. */
  function dropColour(hex: string, cx: number, cy: number) {
    const el = stageRef.current
    if (!el) return
    const box = el.getBoundingClientRect()
    if (cx < box.left || cx > box.right || cy < box.top || cy > box.bottom) return
    const canvas = el.querySelector('canvas')
    if (!canvas) return
    const k = canvas.clientWidth / canvas.width
    const px = Math.round((cx - box.left) / k), py = Math.round((cy - box.top) / k)
    const a = canvas.getContext('2d')!.getImageData(px, py, 1, 1).data[3]
    if (a < 128) { toast('Drop the colour on the garment.'); return }
    const r = renderDesign(params!, { pxPerCm: 6 })
    const yCm = (py - r.originY) / 6
    if (params!.border.on && yCm > r.geo.yHem - params!.border.width - 0.5) { update({ border: { ...params!.border, color: hex } }); toast('Border colour changed') }
    else { update({ color: hex }); toast('Garment colour changed') }
  }

  async function save() {
    const n = name.trim()
    if (!n) { setNameErr('Give your design a name.'); return }
    setBusy(true)
    try {
      const d = saved ? (await designs.update(saved.id, { name: n, params: params! })).design : (await designs.create(n, params!)).design
      const pic = renderDesign(d.params, { pxPerCm: 6 })
      const withPic = (await designs.thumb(d.id, await toPng(pic.canvas))).design
      setSaved(withPic); setParams(withPic.params); setDirty(false)
      toast('Design saved')
      if (!saved) nav(`/studio/designs/${d.id}`, { replace: true })
    } catch (err) {
      if (err instanceof ApiError && err.fields.name) setNameErr(err.fields.name)
      toast(err instanceof ApiError ? err.message : "We couldn't save the design.")
    } finally { setBusy(false) }
  }

  async function togglePublish() {
    if (!saved) return
    try {
      const d = saved.published ? (await designs.unpublish(saved.id)).design : (await designs.publish(saved.id)).design
      setSaved(d)
      toast(d.published ? 'Published to the Trend Board' : 'Taken off the Trend Board')
    } catch (err) { toast(err instanceof ApiError ? err.message : "That didn't work.") }
  }

  const colours = opts.colours
  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[96px]">
      <div className="wrap">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link to="/studio/designs" className="text-sm font-bold text-muted hover:text-ink">← My designs</Link>
            <h1 className="mt-1 text-4xl sm:text-5xl">Design Studio</h1>
          </div>
          {saved && (
            <div className="flex flex-wrap gap-2">
              <Link to={`/studio/designs/${saved.id}/spec`} className="inline-flex min-h-12 items-center gap-2 rounded-full border-2 border-ink/15 bg-white px-5 font-bold"><FileText className="size-4" aria-hidden /> Spec sheet</Link>
              <Link to={`/trial-room?design=${saved.id}`} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-peacock px-5 font-bold text-ivory"><Sparkles className="size-4" aria-hidden /> Try it on</Link>
              <button type="button" onClick={togglePublish} disabled={dirty} title={dirty ? 'Save your changes first' : undefined}
                className={cn('inline-flex min-h-12 items-center gap-2 rounded-full px-5 font-bold disabled:opacity-50', saved.published ? 'bg-marigold text-ink' : 'bg-ink text-ivory')}>
                {saved.published ? <><Globe className="size-4" aria-hidden /> On the Trend Board</> : <><Lock className="size-4" aria-hidden /> Publish</>}
              </button>
            </div>
          )}
        </div>
        {saved?.hidden && <p className="mt-4 rounded-2xl bg-kumkum/15 p-4 font-bold" role="status">People reported this design, so it's hidden from the Trend Board. Change it and save, and it will show again.</p>}

        <form onSubmit={describe} className="mt-6 flex flex-col gap-3 rounded-[24px] bg-ink p-4 text-ivory sm:flex-row sm:items-center" data-testid="describe">
          <label htmlFor="describe" className="flex items-center gap-2 px-2 font-bold"><MessageSquareText className="size-5 text-marigold" aria-hidden /> Describe it</label>
          <input id="describe" value={text} onChange={(e) => setText(e.target.value)} maxLength={300}
            placeholder="e.g. maroon silk anarkali with a gold border and full sleeves"
            className="min-h-12 flex-1 rounded-xl bg-ivory/10 px-4 text-ivory placeholder:text-ivory/45 focus:bg-ivory/15" />
          <button type="submit" disabled={describing} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-marigold px-5 font-bold text-ink active:scale-95 disabled:opacity-60">
            <Wand2 className="size-4" aria-hidden /> {describing ? 'Reading…' : 'Make it'}
          </button>
        </form>
        {heard && (
          <p className="mt-2 text-sm" role="status" data-testid="heard">
            <span className="font-bold">Understood:</span> {heard.understood.join(', ') || 'nothing'}
            {heard.notUnderstood.length > 0 && <> · <span className="font-bold text-kumkum">Not understood:</span> {heard.notUnderstood.join(', ')}</>}
          </p>
        )}

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <div className="lg:sticky lg:top-24 lg:self-start">
            <div className="relative overflow-hidden rounded-[32px] bg-[radial-gradient(circle_at_50%_30%,#fff,var(--color-sand))] p-6">
              <div className="absolute right-4 top-4 z-30 flex rounded-full bg-white/80 p-1 shadow" role="tablist" aria-label="View">
                {(['flat', '3d'] as const).map((v) => (
                  <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
                    className={cn('relative inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-bold', view === v ? 'text-ivory' : 'text-ink')}>
                    {view === v && <motion.span layoutId="view-pill" className="absolute inset-0 rounded-full bg-ink" />}
                    <span className="relative flex items-center gap-1.5">{v === 'flat' ? <><Shirt className="size-4" aria-hidden /> Flat</> : <><Box className="size-4" aria-hidden /> 3D</>}</span>
                  </button>
                ))}
              </div>
              {view === 'flat' ? (
                <>
                  <FlatStage params={params} opts={opts} onChange={update} stageRef={stageRef} />
                  <p className="mt-4 text-center text-sm text-muted">Drag the red handles to change the neckline, sleeves and length. Drag a colour onto the garment or its border.</p>
                </>
              ) : (
                <Suspense fallback={<div className="grid h-[520px] place-items-center text-kumkum"><RingsLoader label="Building 3D" /></div>}>
                  <Garment3D params={params} className="h-[520px] cursor-grab active:cursor-grabbing" />
                  <p className="text-center text-sm text-muted">Drag to turn it round.</p>
                </Suspense>
              )}
            </div>
            <div className="mt-4 rounded-[24px] bg-white p-4">
              <label htmlFor="design-name" className="text-sm font-bold">Name</label>
              <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                <input id="design-name" value={name} maxLength={60} onChange={(e) => { setName(e.target.value); setNameErr(''); setDirty(true) }}
                  aria-invalid={!!nameErr} aria-describedby={nameErr ? 'name-err' : undefined}
                  className="min-h-12 flex-1 rounded-xl border-2 border-ink/12 px-4 focus:border-ink" placeholder="Festive kurta" />
                <div className="sm:w-48"><DepthButton type="button" onClick={save} busy={busy}>{saved && !dirty ? <><Check className="size-5" aria-hidden /> Saved</> : 'Save design'}</DepthButton></div>
              </div>
              {nameErr && <p id="name-err" className="mt-2 text-sm font-bold text-kumkum">{nameErr}</p>}
            </div>
          </div>

          <div className="grid content-start gap-4">
            <Section icon={Shirt} title="Garment">
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {opts.templates.map((t) => (
                  <button key={t.key} type="button" aria-pressed={params.template === t.key} onClick={() => setTemplate(t.key)}
                    className={cn('flex min-h-20 flex-col items-center justify-center gap-1 rounded-2xl border-2 text-sm font-bold transition-all active:scale-95',
                      params.template === t.key ? 'border-ink bg-ink text-ivory shadow-[0_4px_0_var(--color-kumkum)]' : 'border-ink/10 hover:-translate-y-0.5 hover:border-ink/40')}>
                    <span className="text-2xl" aria-hidden>{TEMPLATE_EMOJI[t.key]}</span>{t.label}
                  </button>
                ))}
              </div>
            </Section>
            <Section icon={Scissors} title="Shape">
              <p className="mb-2 text-sm font-bold">Neckline</p>
              <div className="flex flex-wrap gap-2">{opts.necklines.map((n) => <Chip key={n.key} on={params.neckline === n.key} onClick={() => update({ neckline: n.key, neckDepth: n.depth })}>{n.label}</Chip>)}</div>
              <p className="mb-2 mt-4 text-sm font-bold">Sleeves</p>
              <div className="flex flex-wrap gap-2">{opts.sleeves.map((s) => <Chip key={s.key} on={Math.abs(params.sleeve - s.value) < 0.03} onClick={() => update({ sleeve: s.value })}>{s.label}</Chip>)}</div>
              {params.sleeve > 0 && <div className="mt-2 flex flex-wrap gap-2">{opts.sleeveStyles.map((s) => <Chip key={s.key} on={params.sleeveStyle === s.key} onClick={() => update({ sleeveStyle: s.key })}>{s.label}</Chip>)}</div>}
              <p className="mb-2 mt-4 text-sm font-bold">Length <span className="font-normal text-muted">· {levelLabel(opts, params.level)}</span></p>
              <input type="range" min={tp.levels[0]} max={tp.levels[1]} step={0.05} value={params.level} onChange={(e) => update({ level: +e.target.value })} className="w-full accent-kumkum" aria-label="Length" />
              <p className="mb-2 mt-4 text-sm font-bold">Fit</p>
              <div className="flex flex-wrap gap-2">{opts.fits.map((f) => <Chip key={f.key} on={params.fit === f.key} onClick={() => update({ fit: f.key })}>{f.label}</Chip>)}</div>
              {tp.silhouettes.length > 1 && <>
                <p className="mb-2 mt-4 text-sm font-bold">Cut</p>
                <div className="flex flex-wrap gap-2">{opts.silhouettes.filter((s) => tp.silhouettes.includes(s.key)).map((s) => <Chip key={s.key} on={params.silhouette === s.key} onClick={() => update({ silhouette: s.key, slits: tp.slits && s.key === 'straight' && params.level > 1 })}>{s.label}</Chip>)}</div>
              </>}
              {tp.slits && params.silhouette === 'straight' && params.level > 1 && (
                <label className="mt-4 flex min-h-11 items-center gap-3 font-bold"><input type="checkbox" checked={params.slits} onChange={(e) => update({ slits: e.target.checked })} className="size-5 accent-kumkum" /> Side slits</label>
              )}
            </Section>
            <Section icon={Palette} title="Fabric and colour">
              <div className="flex flex-wrap gap-2">{opts.fabrics.map((f) => <Chip key={f.key} on={params.fabric === f.key} onClick={() => update({ fabric: f.key })}>{f.label}</Chip>)}</div>
              <p className="mb-2 mt-4 text-sm font-bold">Colour <span className="font-normal text-muted">· tap, or drag onto the garment</span></p>
              <div className="flex flex-wrap gap-2" data-testid="swatches">
                {colours.map((c) => <Swatch key={c.name} hex={c.hex} name={c.name} on={params.color === c.hex} onPick={() => update({ color: c.hex })} onDrop={(x, y) => dropColour(c.hex, x, y)} />)}
              </div>
            </Section>
            <Section icon={Sparkles} title="Print">
              <div className="flex flex-wrap gap-2">{opts.prints.map((p) => <Chip key={p.key} on={params.print.kind === p.key} onClick={() => update({ print: { ...params.print, kind: p.key } })}>{p.label}</Chip>)}</div>
              {params.print.kind !== 'none' && <>
                <p className="mb-2 mt-4 text-sm font-bold">Print colour</p>
                <div className="flex flex-wrap gap-2">{colours.map((c) => (
                  <button key={c.name} type="button" aria-label={`Print in ${c.name}`} aria-pressed={params.print.color === c.hex} onClick={() => update({ print: { ...params.print, color: c.hex } })}
                    className={cn('size-8 rounded-full border-2', params.print.color === c.hex ? 'border-ink ring-2 ring-marigold ring-offset-2' : 'border-white shadow')} style={{ background: c.hex }} />
                ))}</div>
                <p className="mb-2 mt-4 text-sm font-bold">Motif size</p>
                <input type="range" min={0.5} max={2} step={0.1} value={params.print.scale} onChange={(e) => update({ print: { ...params.print, scale: +e.target.value } })} className="w-full accent-kumkum" aria-label="Motif size" />
              </>}
            </Section>
            <Section icon={Ruler} title="Border">
              <label className="flex min-h-11 items-center gap-3 font-bold"><input type="checkbox" checked={params.border.on} onChange={(e) => update({ border: { ...params.border, on: e.target.checked } })} className="size-5 accent-kumkum" /> Border on the hem{params.sleeve > 0 ? ' and sleeves' : ''}</label>
              {params.border.on && <>
                <div className="mt-2 flex flex-wrap gap-2">{colours.map((c) => (
                  <button key={c.name} type="button" aria-label={`Border in ${c.name}`} aria-pressed={params.border.color === c.hex} onClick={() => update({ border: { ...params.border, color: c.hex } })}
                    className={cn('size-8 rounded-full border-2', params.border.color === c.hex ? 'border-ink ring-2 ring-marigold ring-offset-2' : 'border-white shadow')} style={{ background: c.hex }} />
                ))}</div>
                <p className="mb-2 mt-4 text-sm font-bold">Border width <span className="font-normal text-muted">· {params.border.width} cm</span></p>
                <input type="range" min={2} max={12} step={0.5} value={params.border.width} onChange={(e) => update({ border: { ...params.border, width: +e.target.value } })} className="w-full accent-kumkum" aria-label="Border width" />
              </>}
            </Section>
          </div>
        </div>
      </div>
    </section>
  )
}
