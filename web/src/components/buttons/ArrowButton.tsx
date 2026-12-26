import { ArrowRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { cn } from '../../lib/cn'

/**
 * Secondary action. A circle holding the arrow grows to fill the whole button on hover,
 * flipping the colours, while the arrow slides out and a new one slides in.
 */
export function ArrowButton({ to, href, children, className, tone = 'dark', onClick }: {
  to?: string; href?: string; children: ReactNode; className?: string; tone?: 'dark' | 'light'; onClick?: () => void
}) {
  const classes = cn(
    'group relative isolate inline-flex min-h-14 items-center gap-4 overflow-hidden rounded-full border py-2 pl-6 pr-2 text-[15px] font-semibold transition-colors duration-500',
    tone === 'dark'
      ? 'border-ink/15 text-ink hover:text-ivory'
      : 'border-ivory/25 text-ivory hover:text-ink',
    className,
  )
  const inner = (
    <>
      <span className={cn(
        'absolute right-2 top-1/2 -z-10 size-10 -translate-y-1/2 rounded-full transition-transform duration-500 ease-[var(--ease-out-soft)] group-hover:scale-[14]',
        tone === 'dark' ? 'bg-ink' : 'bg-ivory',
      )} />
      <span>{children}</span>
      <span className={cn('relative grid size-10 place-items-center overflow-hidden rounded-full', tone === 'dark' ? 'text-ivory' : 'text-ink')}>
        <ArrowRight aria-hidden className="size-4 transition-transform duration-300 group-hover:translate-x-8" />
        <ArrowRight aria-hidden className="absolute size-4 -translate-x-8 transition-transform duration-300 group-hover:translate-x-0" />
      </span>
    </>
  )
  if (to) return <Link to={to} className={classes}>{inner}</Link>
  if (href) return <a href={href} className={classes}>{inner}</a>
  return <button type="button" onClick={onClick} className={classes}>{inner}</button>
}
