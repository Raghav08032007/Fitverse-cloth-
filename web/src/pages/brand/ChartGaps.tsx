import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Link } from 'react-router'
import { useState } from 'react'
import { sizeReport } from '../../lib/api'
import { cn } from '../../lib/cn'

const BAR = '#b8780c'   // same single hue as the Size Report (3:1 on white, checked)

/** Brand Hub → Insights: where this brand's size charts miss, from the India Size Report people. */
export function ChartGaps() {
  const [sizesOf, setSizesOf] = useState<'' | 'women' | 'men'>('')
  const q = useQuery({ queryKey: ['brand-size-report', sizesOf], queryFn: () => sizeReport.brand(sizesOf || undefined) })
  return (
    <div className="mt-8 rounded-[24px] bg-ivory p-5" data-testid="chart-gaps">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h4 className="font-display text-2xl">Where your size charts miss</h4>
          <p className="text-sm text-muted">Each product's chart against the people in the <Link to="/size-report" className="font-bold underline">India Size Report</Link>{q.data?.people ? ` (about ${q.data.people.toLocaleString('en-IN')})` : ''}.</p>
        </div>
        <div className="flex gap-2">{([['', 'Everyone'], ['women', "Women's sizes"], ['men', "Men's sizes"]] as const).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={sizesOf === k} onClick={() => setSizesOf(k)} className={cn('min-h-10 rounded-full px-3 text-sm font-bold', sizesOf === k ? 'bg-ink text-ivory' : 'bg-paper')}>{l}</button>))}</div>
      </div>
      {!q.data ? null : !q.data.enough ? (
        <p className="mt-4 text-sm text-muted">Not enough people in the report yet: this needs about {q.data.minGroup}.</p>
      ) : q.data.products.length === 0 ? <p className="mt-4 text-sm text-muted">Add products with size charts to see this.</p> : (
        <table className="mt-4 w-full text-sm tabular-nums">
          <thead><tr className="text-left text-muted"><th className="py-2 pr-3">Product</th><th className="py-2 pr-3">A good fit in some size</th><th className="py-2 pr-3 text-right">Bigger than your biggest size</th><th className="py-2 text-right">Smaller than your smallest</th></tr></thead>
          <tbody>{q.data.products.map((p, i) => p.analysed ? (
            <tr key={p.sku} className="border-t border-ink/8" data-sku={p.sku}>
              <td className="py-2 pr-3 font-bold">{p.name}</td>
              <td className="py-2 pr-3"><div className="flex items-center gap-2"><span className="h-3 w-32 overflow-hidden rounded-[4px] bg-ink/8"><motion.span className="block h-full rounded-[4px]" style={{ background: BAR }} initial={{ width: 0 }} animate={{ width: `${p.goodFit}%` }} transition={{ delay: i * 0.04 }} /></span><span className="font-bold">{p.goodFit}%</span></div></td>
              <td className="py-2 pr-3 text-right">{p.tooBigForChart}%</td>
              <td className="py-2 text-right">{p.tooSmallForChart}%</td>
            </tr>) : (
            <tr key={p.sku} className="border-t border-ink/8 text-muted" data-sku={p.sku} data-analysed="false">
              <td className="py-2 pr-3 font-bold">{p.name}</td>
              <td colSpan={3} className="py-2">Next month: this month's {q.data!.chartsPerMonth} charts are used</td>
            </tr>))}</tbody>
        </table>
      )}
      {q.data?.enough && <p className="mt-3 text-xs text-muted">Up to {q.data.chartsPerMonth} different size charts a month ({q.data.chartsUsed ?? 0} used), each with a little random noise, so no shopper in the report can be picked out. Products with the same chart share one.</p>}
    </div>
  )
}
