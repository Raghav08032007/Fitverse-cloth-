import { animate, motion, useMotionValue, useTransform } from 'motion/react'
import { useId, useRef, useState, type ReactNode } from 'react'
import { cn } from '../../lib/cn'
import { useCommon } from '../../lib/i18n'

const HOLD_MS = 1600

/**
 * Destructive action that needs a deliberate hold: press and keep holding (mouse, touch,
 * or Space / Enter) while the fill crosses the button. Letting go early cancels.
 */
export function HoldButton({ children, onConfirm, disabled, busy, className }: {
  children: ReactNode; onConfirm: () => void; disabled?: boolean; busy?: boolean; className?: string
}) {
  const progress = useMotionValue(0)
  const width = useTransform(progress, (p) => `${p * 100}%`)
  const anim = useRef<ReturnType<typeof animate> | null>(null)
  const hintId = useId()                                     // one per button: a page can have two
  const [holding, setHolding] = useState(false)
  const c = useCommon()

  function start() {
    if (disabled || busy) return
    setHolding(true)
    anim.current?.stop()
    anim.current = animate(progress, 1, {
      duration: (HOLD_MS * (1 - progress.get())) / 1000,
      ease: 'linear',
      onComplete: () => { setHolding(false); onConfirm(); progress.set(0) },
    })
  }
  function cancel() {
    if (!holding) return
    setHolding(false)
    anim.current?.stop()
    animate(progress, 0, { duration: 0.35, ease: 'easeOut' })
  }

  return (
    <button
      type="button"
      disabled={disabled || busy}
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onKeyDown={(e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); start() } }}
      onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') cancel() }}
      onContextMenu={(e) => e.preventDefault()}
      aria-describedby={hintId}
      className={cn(
        'relative isolate min-h-14 w-full touch-none select-none overflow-hidden rounded-2xl border-2 border-kumkum px-6 font-bold text-kumkum transition-transform duration-150',
        'active:scale-[0.985] disabled:opacity-60',
        className,
      )}
    >
      <motion.span aria-hidden style={{ width }} className="absolute inset-y-0 left-0 -z-10 bg-kumkum" />
      <span className={cn('relative transition-colors', holding && 'text-ivory mix-blend-normal')}>
        {busy ? c('deleting') : holding ? c('keepHolding') : children}
      </span>
      <span id={hintId} className="sr-only">{c('holdHint')}</span>
    </button>
  )
}
