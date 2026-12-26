import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { RingsLoader } from '../RingsLoader'

/**
 * Form submit button with physical depth: the face sits on a darker base and presses
 * down into it on click. While busy it shows the three measuring rings.
 */
export function DepthButton({ children, busy, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode; busy?: boolean
}) {
  return (
    <button
      {...props}
      disabled={busy || props.disabled}
      aria-busy={busy || undefined}
      className={cn(
        'group relative w-full select-none rounded-2xl bg-kumkum-deep pb-[5px] text-ivory outline-offset-4',
        'disabled:cursor-not-allowed disabled:opacity-70',
        className,
      )}
    >
      <span className={cn(
        'flex min-h-14 items-center justify-center gap-3 rounded-2xl bg-kumkum px-6 text-[15px] font-bold',
        'translate-y-[-5px] transition-transform duration-150 ease-[var(--ease-spring)]',
        'group-hover:translate-y-[-7px] group-active:translate-y-0 group-disabled:translate-y-[-3px]',
        'shadow-[inset_0_1px_0_rgb(255_255_255/.25)]',
      )}>
        {busy ? <RingsLoader /> : children}
      </span>
    </button>
  )
}
