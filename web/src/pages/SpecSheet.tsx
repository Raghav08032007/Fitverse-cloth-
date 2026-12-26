import { useQuery } from '@tanstack/react-query'
import { Printer, Ruler, Scissors, Shirt } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { Logo } from '../components/Logo'
import { RingsLoader } from '../components/RingsLoader'
import { designs, type DesignSpec } from '../lib/api'
import { renderDesign } from '../lib/design/render'
import type { Body } from '../lib/design/geometry'

const toIn = (cm: number) => (cm / 2.54).toFixed(1)

/** The drawn garment, front or back, on the sheet. */
function Flat({ data, view }: { data: DesignSpec; view: 'front' | 'back' }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const r = renderDesign(data.design.params, { body: data.body.values as unknown as Body, pxPerCm: 5, view })
    r.canvas.className = 'mx-auto max-h-72 w-auto max-w-full'
    r.canvas.setAttribute('role', 'img')
    r.canvas.setAttribute('aria-label', `${data.design.name}, ${view}`)
    el.replaceChildren(r.canvas)
  }, [data, view])
  return (
    <figure className="rounded-2xl bg-sand/40 p-4">
      <div ref={ref} />
      <figcaption className="mt-2 text-center text-sm font-bold text-muted">{view === 'front' ? 'Front' : 'Back'}</figcaption>
    </figure>
  )
}

/** A tailor's sheet for one design, measured for the signed-in user. Prints on one or two A4 pages. */
export default function SpecSheet() {
  const { id } = useParams()
  const [standard, setStandard] = useState(false)
  const { data, isLoading, error } = useQuery({ queryKey: ['design-spec', id, standard], queryFn: () => designs.spec(Number(id), standard) })
  if (isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Working out your measurements" /></div>
  if (error || !data) return (
    <section className="grid min-h-[100svh] place-items-center pt-[104px] text-center"><div>
      <h1 className="text-4xl">That design wasn't found.</h1>
      <Link to="/studio/designs" className="mt-6 inline-block font-bold underline">My designs</Link>
    </div></section>
  )
  const { spec, body, design } = data
  const today = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <section className="min-h-[100svh] pb-16 pt-[104px] print:pt-0">
      <style>{'@media print { header, footer, .no-print { display: none !important } body { background: white } @page { size: A4; margin: 12mm } }'}</style>
      <div className="wrap max-w-4xl">
        <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link to="/studio/designs" className="inline-flex min-h-11 items-center text-sm font-bold text-muted hover:text-ink">← My designs</Link>
          <div className="flex flex-wrap gap-3">
            {body.source === 'mine' || standard ? (
              <button onClick={() => setStandard((s) => !s)} className="inline-flex min-h-12 items-center gap-2 rounded-full border-2 border-ink/15 px-5 font-bold">
                <Ruler className="size-4" aria-hidden /> {standard ? 'Use my measurements' : 'Show standard size M'}
              </button>
            ) : null}
            <Link to={`/trial-room?design=${design.id}`} className="inline-flex min-h-12 items-center gap-2 rounded-full border-2 border-ink/15 px-5 font-bold"><Shirt className="size-4" aria-hidden /> Try it on</Link>
            <Link to={`/tailors?service=${design.template}&design=${design.id}`} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-kumkum px-5 font-bold text-ivory" data-testid="stitch"><Scissors className="size-4" aria-hidden /> Get it stitched</Link>
            <button onClick={() => window.print()} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 font-bold text-ivory"><Printer className="size-4" aria-hidden /> Print or save as PDF</button>
          </div>
        </div>
        {body.source === 'standard' && !standard && (
          <p className="no-print mb-5 rounded-2xl bg-marigold/20 p-4 font-bold" role="status">
            These are for a standard size M, because you haven't measured yourself yet. <Link to="/studio/scan" className="underline">Do a Body Scan</Link> and this sheet will fit you.
          </p>
        )}
        <article className="rounded-[28px] border-2 border-ink/10 bg-white p-6 text-ink sm:p-8" data-testid="spec-sheet">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-bold uppercase tracking-[0.14em] text-kumkum">Spec sheet · தையல் அளவு தாள்</p>
              <h1 className="font-display text-4xl leading-tight">{design.name}</h1>
              <p className="mt-1 text-muted">{design.summary}</p>
            </div>
            <Logo />
          </div>
          <p className="mt-4 text-sm">
            <span className="font-bold">For:</span> {body.source === 'mine' ? data.for : 'Standard size M'} · <span className="font-bold">Date:</span> {today}
            {body.measuredAt && <> · <span className="font-bold">Measured:</span> {new Date(body.measuredAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</>}
          </p>
          {body.filled.length > 0 && (
            <p className="mt-2 rounded-xl bg-marigold/15 p-3 text-sm">Not measured, worked out from your height and chest: {body.filled.join(', ')}. Check these with a tape.</p>
          )}
          <div className="mt-6 grid gap-4 sm:grid-cols-2 print:grid-cols-2">
            <Flat data={data} view="front" />
            <Flat data={data} view="back" />
          </div>

          <h2 className="mt-8 font-display text-2xl">Finished garment measurements</h2>
          <p className="text-sm text-muted">"Finished" is the garment itself: your body measurement plus the ease for this fit. Seam allowance {spec.seamAllowance} cm and hem {spec.hemAllowance} cm are extra.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-left tabular-nums" data-testid="spec-table">
              <thead><tr className="border-b-2 border-ink/15 text-sm text-muted">
                <th className="py-2">Measurement</th><th className="py-2 text-right">Body</th><th className="py-2 text-right">+ Ease</th>
                <th className="py-2 text-right">Finished cm</th><th className="py-2 text-right">inches</th>
              </tr></thead>
              <tbody>
                {spec.measurements.map((r) => (
                  <tr key={r.key} className="border-b border-ink/8" data-key={r.key}>
                    <td className="py-2"><span className="font-bold">{r.label}</span>{r.estimated && <span className="ml-2 rounded-full bg-marigold/25 px-2 py-0.5 text-xs font-bold">estimated</span>}
                      {r.tamil && <span className="block text-xs text-muted" lang="ta">{r.tamil}</span>}</td>
                    <td className="py-2 text-right text-muted">{r.body != null ? r.body.toFixed(1) : ''}</td>
                    <td className="py-2 text-right text-muted">{r.ease != null ? r.ease.toFixed(1) : ''}</td>
                    <td className="py-2 text-right font-display text-xl">{r.value.toFixed(1)}</td>
                    <td className="py-2 text-right">{toIn(r.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-8 grid gap-6 sm:grid-cols-2 print:grid-cols-2">
            <div>
              <h2 className="font-display text-2xl">Fabric to buy · துணி</h2>
              <ul className="mt-2 grid gap-2" data-testid="fabric">
                {spec.fabric.map((f) => (
                  <li key={f.width} className="flex items-baseline justify-between rounded-xl bg-sand/40 px-4 py-3">
                    <span>{f.width} cm wide ({Math.round(f.width / 2.54)}″)</span><span className="font-display text-2xl">{f.metres.toFixed(2)} m</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h2 className="font-display text-2xl">Notes for the tailor</h2>
              <ul className="mt-2 list-disc pl-5 text-[15px] leading-relaxed">{spec.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </div>
          </div>
          <p className="mt-8 text-xs text-muted">
            Estimated values come from the chest measurement, not a tape: check them at the first fitting. Tamil names are FitVerse's own wording;
            ask your tailor if a term differs in your area. Made with FitVerse Design Studio.
          </p>
        </article>
      </div>
    </section>
  )
}
