import { Link } from 'react-router'
import { cn } from '../lib/cn'

export function Logo({ tone = 'dark', className }: { tone?: 'dark' | 'light'; className?: string }) {
  return (
    <Link to="/" aria-label="FitVerse home" className={cn('group inline-flex min-h-11 shrink-0 items-center gap-2.5 whitespace-nowrap', className)}>
      <svg viewBox="0 0 32 32" className="size-8 transition-transform duration-500 ease-[var(--ease-spring)] group-hover:rotate-[-8deg] group-hover:scale-110" aria-hidden>
        <rect width="32" height="32" rx="9" fill={tone === 'dark' ? '#16120F' : '#F5EFE6'} />
        <ellipse cx="16" cy="11" rx="8" ry="3" fill="none" stroke="#F0A830" strokeWidth="2.2" className="origin-center transition-transform duration-500 group-hover:translate-y-[1px]" />
        <ellipse cx="16" cy="17" rx="6" ry="2.4" fill="none" stroke={tone === 'dark' ? '#F5EFE6' : '#16120F'} strokeWidth="2.2" />
        <ellipse cx="16" cy="23" rx="7.5" ry="2.8" fill="none" stroke="#D2492A" strokeWidth="2.2" className="transition-transform duration-500 group-hover:-translate-y-[1px]" />
      </svg>
      <span className={cn('font-display text-[22px] font-semibold tracking-tight', tone === 'dark' ? 'text-ink' : 'text-ivory')}>
        FitVerse
      </span>
    </Link>
  )
}
