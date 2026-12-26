import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { RingsLoader } from '../components/RingsLoader'
import { ApiError, billing, inr, type Party } from '../lib/api'

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—')

function PartyBlock({ title, p }: { title: string; p: Party }) {
  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted">{title}</p>
      <p className="mt-1 font-bold">{p.name}</p>
      {p.address && <p className="whitespace-pre-line text-sm">{p.address}</p>}
      <p className="text-sm">{p.state}{p.stateCode ? ` (state code ${p.stateCode})` : ''}</p>
      <p className="text-sm">GSTIN: <span className="font-mono font-bold">{p.gstin ?? 'Not registered'}</span></p>
    </div>
  )
}

/** A printable GST invoice. "Print" in the browser saves it as a PDF; the page prints without the site around it. */
export default function InvoicePage() {
  const { '*': rest, number: first } = useParams()
  const number = [first, rest].filter(Boolean).join('/')
  const { data, error, isLoading } = useQuery({ queryKey: ['invoice', number], queryFn: () => billing.invoice(number), retry: false })
  if (isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading invoice" /></div>
  if (error || !data) {
    return (
      <section className="wrap grid min-h-[70svh] place-content-center pt-[104px] text-center">
        <h1 className="text-4xl">Invoice not found</h1>
        <p className="mt-2 text-muted">{error instanceof ApiError ? error.message : 'Something went wrong.'}</p>
        <Link to="/brand?tab=billing" className="mt-6 font-bold underline">Back to Plan & billing</Link>
      </section>
    )
  }
  const inv = data.invoice
  const intra = inv.cgst > 0 || inv.sgst > 0
  const half = inv.gstRate / 2
  return (
    <section className="min-h-[100svh] pb-24 pt-[104px] print:p-0">
      <div className="wrap max-w-4xl print:max-w-none print:px-0">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link to="/brand?tab=billing" className="inline-flex min-h-11 items-center gap-2 font-bold"><ArrowLeft className="size-4" aria-hidden /> Plan & billing</Link>
          <button onClick={() => window.print()} className="group relative rounded-2xl bg-ink-3 pb-[5px] text-ivory" data-testid="print-invoice">
            <span className="flex min-h-12 -translate-y-[5px] items-center gap-2 rounded-2xl bg-ink px-6 font-bold transition-transform group-hover:-translate-y-[7px] group-active:translate-y-0">
              <Printer className="size-4" aria-hidden /> Print or save as PDF
            </span>
          </button>
        </div>

        <article className="rounded-[28px] bg-white p-8 shadow-[0_30px_60px_-30px_rgb(22_18_15/.35)] sm:p-12 print:rounded-none print:p-0 print:shadow-none" data-testid="invoice">
          <header className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-ink pb-6">
            <div>
              <p className="font-display text-3xl">FitVerse</p>
              <PartyBlock title="From" p={inv.seller} />
            </div>
            <div className="text-right">
              <h1 className="font-display text-4xl" data-testid="invoice-title">{inv.title}</h1>
              <dl className="mt-3 grid grid-cols-[auto_auto] justify-end gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted">Invoice no.</dt><dd className="font-mono font-bold" data-testid="invoice-number">{inv.number}</dd>
                <dt className="text-muted">Date</dt><dd className="font-bold">{day(inv.issuedAt)}</dd>
                <dt className="text-muted">Place of supply</dt><dd className="font-bold">{inv.placeOfSupply.name || '—'}{inv.placeOfSupply.code ? ` (${inv.placeOfSupply.code})` : ''}</dd>
                {inv.paymentRef && <><dt className="text-muted">Payment</dt><dd className="font-mono">{inv.paymentRef}</dd></>}
              </dl>
            </div>
          </header>

          <div className="mt-6"><PartyBlock title="Billed to" p={inv.buyer} /></div>

          <table className="mt-8 w-full text-sm tabular-nums">
            <thead>
              <tr className="border-b border-ink/15 text-left text-xs uppercase tracking-[0.1em] text-muted">
                <th className="py-2 pr-3">Description</th>{inv.sac && <th className="py-2 pr-3">SAC</th>}<th className="py-2 pr-3">Period</th><th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-ink/10">
                <td className="py-3 pr-3 font-semibold">{inv.description}</td>
                {inv.sac && <td className="py-3 pr-3 font-mono">{inv.sac}</td>}
                <td className="py-3 pr-3">{inv.periodStart ? `${day(inv.periodStart)} – ${day(inv.periodEnd)}` : '—'}</td>
                <td className="py-3 text-right">{inr(inv.taxable)}</td>
              </tr>
            </tbody>
          </table>

          <dl className="ml-auto mt-4 grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-sm tabular-nums" data-testid="invoice-totals">
            <dt className="text-muted">{inv.gstRate ? 'Taxable value' : 'Amount'}</dt><dd className="text-right">{inr(inv.taxable)}</dd>
            {intra && <><dt className="text-muted">CGST @ {half}%</dt><dd className="text-right">{inr(inv.cgst)}</dd><dt className="text-muted">SGST @ {half}%</dt><dd className="text-right">{inr(inv.sgst)}</dd></>}
            {inv.igst > 0 && <><dt className="text-muted">IGST @ {inv.gstRate}%</dt><dd className="text-right">{inr(inv.igst)}</dd></>}
            <dt className="border-t-2 border-ink pt-2 font-bold">Total</dt><dd className="border-t-2 border-ink pt-2 text-right font-display text-2xl" data-testid="invoice-total">{inr(inv.total)}</dd>
          </dl>
          <p className="mt-4 text-right text-sm italic">{inv.totalInWords}</p>

          <footer className="mt-10 border-t border-ink/15 pt-4 text-xs text-muted">
            {inv.gstRate ? <p>Tax is not payable on reverse charge. </p> : <p>The supplier is not registered under GST; no GST is charged.</p>}
            <p>Paid online through Razorpay. This is a computer-generated invoice and needs no signature.</p>
          </footer>
        </article>
      </div>
    </section>
  )
}
