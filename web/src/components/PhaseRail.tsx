import { motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { PHASES } from '../lib/phases'
import { cn } from '../lib/cn'

const BADGE = { live: 'bg-ideal text-white', next: 'bg-marigold text-ink', planned: 'bg-ink/8 text-muted' } as const
const WORD = { live: 'Live now', next: 'Building next', planned: 'Planned' } as const

/** The roadmap as a rail you can drag sideways (or scroll with the keyboard focus). */
export function PhaseRail() {
  const track = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const [limit, setLimit] = useState(0)

  useEffect(() => {
    const measure = () => {
      if (track.current && viewport.current) setLimit(Math.max(0, track.current.scrollWidth - viewport.current.clientWidth))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])

  return (
    <div ref={viewport} className="cursor-grab active:cursor-grabbing">
      <motion.div
        ref={track}
        drag="x"
        dragConstraints={{ left: -limit, right: 0 }}
        dragElastic={0.12}
        dragTransition={{ bounceStiffness: 300, bounceDamping: 30 }}
        className="flex w-max gap-5"
        data-testid="phase-rail"
      >
        {PHASES.map((p) => (
          <motion.article
            key={p.n}
            whileHover={{ y: -6 }}
            transition={{ type: 'spring', stiffness: 300, damping: 20 }}
            tabIndex={0}
            onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })}
            className={cn('flex h-[340px] w-[290px] select-none flex-col rounded-[28px] p-7', p.status === 'live' ? 'bg-ink text-ivory' : 'bg-paper')}
          >
            <div className="flex items-center justify-between">
              <span className={cn('font-display text-5xl', p.status === 'live' ? 'text-marigold' : 'text-kumkum')}>{p.n}</span>
              <span className={cn('rounded-full px-3 py-1 text-xs font-bold', BADGE[p.status])}>{WORD[p.status]}</span>
            </div>
            <h3 className="mt-5 text-[26px] leading-tight">{p.name}</h3>
            <p className={cn('mt-4 leading-relaxed', p.status === 'live' ? 'text-ivory/80' : 'text-ink/75')}>{p.line}</p>
          </motion.article>
        ))}
      </motion.div>
    </div>
  )
}
