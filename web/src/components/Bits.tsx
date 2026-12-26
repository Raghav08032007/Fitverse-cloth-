import { motion } from 'motion/react'
import { Star } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '../lib/cn'

/** A toggle chip: pressed chips fill with marigold. */
export function Chip({ on, onClick, children, className, ...rest }: { on: boolean; onClick: () => void; children: ReactNode; className?: string } & React.AriaAttributes) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} {...rest}
      className={cn('relative inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-bold transition-[transform,background] active:scale-95',
        on ? 'text-ink' : 'bg-white text-ink/75 ring-1 ring-ink/10 hover:ring-ink/30', className)}>
      {on && <motion.span layoutId={undefined} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="absolute inset-0 rounded-full bg-marigold shadow-[0_6px_14px_-6px_rgb(240_168_48/.9)]" />}
      <span className="relative inline-flex items-center gap-1.5">{children}</span>
    </button>
  )
}

/** Stars, read-only. */
export function Stars({ value, count, className }: { value: number | null; count?: number; className?: string }) {
  if (value == null) return <span className={cn('text-sm text-muted', className)}>New on FitVerse</span>
  return (
    <span className={cn('inline-flex items-center gap-1 text-sm font-bold', className)} aria-label={`Rated ${value} out of 5${count != null ? ` by ${count} ${count === 1 ? 'customer' : 'customers'}` : ''}`}>
      <span className="inline-flex" aria-hidden>
        {[1, 2, 3, 4, 5].map((i) => <Star key={i} className={cn('size-4', i <= Math.round(value) ? 'fill-marigold text-marigold' : 'text-ink/20')} />)}
      </span>
      {value.toFixed(1)}{count != null && <span className="font-medium text-muted">({count})</span>}
    </span>
  )
}

/** Stars you can pick (rating an order). */
export function StarPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="Your rating">
      {[1, 2, 3, 4, 5].map((i) => (
        <motion.button key={i} type="button" role="radio" aria-checked={value === i} aria-label={`${i} ${i === 1 ? 'star' : 'stars'}`}
          whileHover={{ scale: 1.15, rotate: -8 }} whileTap={{ scale: 0.9 }} onClick={() => onChange(i)} className="grid size-12 place-items-center rounded-full">
          <Star className={cn('size-8 transition-colors', i <= value ? 'fill-marigold text-marigold' : 'text-ink/25')} aria-hidden />
        </motion.button>
      ))}
    </div>
  )
}

export const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`
