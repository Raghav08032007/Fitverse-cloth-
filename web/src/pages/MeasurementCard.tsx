import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { Link } from 'react-router'
import { Logo } from '../components/Logo'
import { RingsLoader } from '../components/RingsLoader'
import { api, MEASURE_HINT, MEASURE_LABEL, type MeasureKey } from '../lib/api'
import { useMe } from '../lib/auth'
import { sizeGuide } from '../lib/sizes'

const ORDER: MeasureKey[] = ['height', 'neck', 'shoulder', 'chest', 'waist', 'hip', 'thigh', 'sleeve', 'torso', 'inseam', 'outseam']
const CONF = { good: 'Measured', low: 'Check', you: 'Entered' } as const
const toIn = (cm: number) => (cm / 2.54).toFixed(1)

/** A printable card of the saved measurements: dated, with method and confidence, in cm and inches. */
export default function MeasurementCard() {
  const { data: me } = useMe()
  const { data, isLoading } = useQuery({ queryKey: ['measurements'], queryFn: api.measurements })
  if (isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading" /></div>
  const p = data?.profile
  if (!p) return <section className="grid min-h-[100svh] place-items-center pt-[104px] text-center"><div><h1 className="text-4xl">No measurements yet.</h1><Link to="/studio/scan" className="mt-6 inline-block font-bold underline">Start Body Scan</Link></div></section>
  const cut = (localStorage.getItem('fv-cut') as 'men' | 'women') || 'men'
  const sizes = sizeGuide(p.values, cut)
  const date = new Date(p.createdAt)
  return (
    <section className="min-h-[100svh] pb-16 pt-[104px] print:pt-0">
      <style>{'@media print { header, .no-print { display: none !important } body { background: white } }'}</style>
      <div className="wrap max-w-3xl">
        <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
          <Link to="/studio/measurements" className="inline-flex min-h-11 items-center text-sm font-bold text-muted hover:text-ink">← My Measurements</Link>
          <button onClick={() => window.print()} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 font-bold text-ivory"><Printer className="size-4" aria-hidden /> Print or save as PDF</button>
        </div>
        <article className="rounded-[28px] border-2 border-ink/10 bg-white p-8 text-ink" data-testid="measurement-card">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="font-display text-4xl leading-tight">Measurement card</h1>
              <p className="mt-1 text-lg">{me?.name}</p>
            </div>
            <Logo />
          </div>
          <p className="mt-4 text-sm text-muted">
            Measured {date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })} · {p.source === 'scan' ? 'FitVerse Body Scan (3 photos per view, median)' : p.source === 'edited' ? 'Body Scan, corrected by hand' : 'Entered by hand (tape)'}
          </p>
          <table className="mt-6 w-full text-left tabular-nums">
            <thead><tr className="border-b-2 border-ink/15 text-sm text-muted"><th className="py-2">Measurement</th><th className="py-2 text-right">cm</th><th className="py-2 text-right">inches</th><th className="py-2 text-right">Status</th></tr></thead>
            <tbody>
              {ORDER.filter((k) => p.values[k] != null).map((k) => (
                <tr key={k} className="border-b border-ink/8">
                  <td className="py-2.5"><span className="font-bold">{MEASURE_LABEL[k]}</span><span className="block text-xs text-muted">{MEASURE_HINT[k]}</span></td>
                  <td className="py-2.5 text-right font-display text-xl">{p.values[k]!.toFixed(1)}</td>
                  <td className="py-2.5 text-right">{toIn(p.values[k]!)}</td>
                  <td className="py-2.5 text-right text-sm font-bold">{CONF[(p.confidence[k] ?? 'good') as keyof typeof CONF]}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {sizes.length > 0 && (
            <div className="mt-6">
              <h2 className="font-display text-2xl">Sizes ({cut === 'men' ? "men's" : "women's"}, general Indian sizing)</h2>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">{sizes.map((s) => <li key={s.item}><span className="font-bold">{s.item}:</span> {s.size}</li>)}</ul>
            </div>
          )}
          <p className="mt-6 text-xs text-muted">Body measurements, not garment measurements. A tailor adds ease for the cut. Values marked "Check" should be confirmed with a tape. Photos used for the scan were deleted after measuring.</p>
        </article>
      </div>
    </section>
  )
}
