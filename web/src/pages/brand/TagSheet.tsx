import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { RingsLoader } from '../../components/RingsLoader'
import { store, type Product } from '../../lib/api'

function Tag({ p }: { p: Product }) {
  const url = `${window.location.origin}/t/${p.tagCode}`
  const [svg, setSvg] = useState('')
  useEffect(() => { QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#16120F', light: '#FFFFFF' } }).then(setSvg) }, [url])
  return (
    <article className="tag flex break-inside-avoid flex-col items-center rounded-2xl border-2 border-dashed border-ink/30 bg-white p-4 text-center text-ink" data-testid="qr-tag">
      <p className="text-[11px] font-bold uppercase tracking-[0.16em]">{p.brand.name}</p>
      <p className="mt-1 line-clamp-2 font-display text-lg leading-tight">{p.name}</p>
      <div className="mt-3 size-32" dangerouslySetInnerHTML={{ __html: svg }} aria-label={`QR code for ${p.name}`} role="img" />
      <p className="mt-3 text-sm font-bold">Scan to see your size</p>
      <p className="text-[11px] text-ink/60">and try it on, on your phone</p>
      <p className="mt-2 font-mono text-[10px] text-ink/50">{p.tagCode} · FitVerse</p>
    </article>
  )
}

/** Printable sheet of QR Trial Tags (A4, cut along the dashes). */
export default function TagSheet() {
  const [params] = useSearchParams()
  const ids = params.get('ids')?.split(',').map(Number)
  const { data, isLoading } = useQuery({ queryKey: ['brand-products'], queryFn: store.products })
  if (isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading" /></div>
  const products = (data?.products ?? []).filter((p) => p.active && (!ids || ids.includes(p.id)))
  return (
    <section className="min-h-[100svh] pb-16 pt-[104px] print:pt-0">
      <style>{'@media print { header, .no-print { display: none !important } body { background: white } .tag { border-color: #999 } }'}</style>
      <div className="wrap">
        <div className="no-print flex flex-wrap items-end justify-between gap-4">
          <div>
            <Link to="/brand?tab=tags" className="inline-flex min-h-11 items-center text-sm font-bold text-muted hover:text-ink">← Brand Hub</Link>
            <h1 className="text-[clamp(2rem,4vw,3.2rem)] leading-[1.05]">QR Trial Tags</h1>
            <p className="mt-2 text-muted">{products.length} tags. Print, cut along the dashes, and tie one to each hanger.</p>
          </div>
          <button onClick={() => window.print()} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 font-bold text-ivory"><Printer className="size-4" aria-hidden /> Print tags</button>
        </div>
        <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 print:grid-cols-4">
          {products.map((p) => <Tag key={p.id} p={p} />)}
        </div>
      </div>
    </section>
  )
}
