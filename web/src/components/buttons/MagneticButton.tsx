import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react'
import { useRef, type ReactNode } from 'react'
import { Link } from 'react-router'
import { cn } from '../../lib/cn'

const MotionLink = motion.create(Link)

/**
 * Primary call to action. The button drifts toward the pointer, its label drifts further
 * (a small parallax), and a light sweep runs across it on hover.
 */
export function MagneticButton({ to, children, className, tone = 'light' }: {
  to: string; children: ReactNode; className?: string; tone?: 'light' | 'dark'
}) {
  const ref = useRef<HTMLAnchorElement>(null)
  const reduce = useReducedMotion()
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const sx = useSpring(x, { stiffness: 220, damping: 16, mass: 0.4 })
  const sy = useSpring(y, { stiffness: 220, damping: 16, mass: 0.4 })
  const lx = useTransform(sx, (v) => v * 0.45)
  const ly = useTransform(sy, (v) => v * 0.45)

  function move(e: React.PointerEvent) {
    if (reduce || !ref.current) return
    const r = ref.current.getBoundingClientRect()
    x.set((e.clientX - (r.left + r.width / 2)) * 0.28)
    y.set((e.clientY - (r.top + r.height / 2)) * 0.38)
  }
  const reset = () => { x.set(0); y.set(0) }

  return (
    <MotionLink
      ref={ref}
      to={to}
      onPointerMove={move}
      onPointerLeave={reset}
      style={{ x: sx, y: sy }}
      whileTap={{ scale: 0.96 }}
      className={cn(
        'group relative inline-flex min-h-14 items-center justify-center overflow-hidden rounded-full px-8 text-[15px] font-bold tracking-tight',
        'shadow-[0_10px_40px_-10px_rgb(240_168_48/.55)] transition-shadow duration-300 hover:shadow-[0_16px_50px_-8px_rgb(240_168_48/.75)]',
        tone === 'light' ? 'bg-marigold text-ink' : 'bg-ink text-ivory',
        className,
      )}
    >
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -translate-x-[120%] bg-white/45 blur-md group-hover:animate-[sweep_0.9s_var(--ease-out-soft)]" />
      <motion.span style={{ x: lx, y: ly }} className="relative flex items-center gap-2.5">
        {children}
      </motion.span>
    </MotionLink>
  )
}
