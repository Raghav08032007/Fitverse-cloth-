import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { cn } from '../lib/cn'
import { fitFor, recommend, SAMPLE_BODY, SAMPLE_KURTA, summary, ZONE_LABEL, type FitStatus, type Zone } from '../lib/fit'

const STATUS_COLOR: Record<FitStatus, string> = { snug: '#E0613F', ideal: '#2E9E6B', relaxed: '#3F7FC4' }
const STATUS_WORD: Record<FitStatus, string> = { snug: 'Snug', ideal: 'Just right', relaxed: 'Relaxed' }

// Band positions on the silhouette (SVG units, 0–400 tall).
const BAND: Record<Zone, { y: number; rx: number }> = {
  shoulder: { y: 92, rx: 50 },
  chest: { y: 122, rx: 46 },
  waist: { y: 162, rx: 38 },
  hip: { y: 206, rx: 48 },
}

export function FitMapDemo() {
  const best = recommend(SAMPLE_BODY, SAMPLE_KURTA)
  const [size, setSize] = useState(best.size)
  const garment = SAMPLE_KURTA.find((g) => g.size === size)!
  const fits = fitFor(SAMPLE_BODY, garment)

  return (
    <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr]" data-testid="fit-map">
      <div className="relative mx-auto aspect-[1/2] h-[min(62vh,520px)] rounded-[32px] bg-ivory p-6">
        <svg viewBox="0 0 200 400" className="size-full" role="img" aria-label={`Fit map for size ${size}: ${summary(fits)}`}>
          <g fill="#E3D7C5">
            <circle cx="100" cy="40" r="22" />
            <path d="M78 70 Q100 62 122 70 L150 92 Q146 140 138 160 Q132 185 142 215 L140 230 L60 230 L58 215 Q68 185 62 160 Q54 140 50 92 Z" />
            <rect x="70" y="228" width="26" height="160" rx="13" />
            <rect x="104" y="228" width="26" height="160" rx="13" />
            <rect x="30" y="92" width="18" height="120" rx="9" transform="rotate(14 39 92)" />
            <rect x="152" y="92" width="18" height="120" rx="9" transform="rotate(-14 161 92)" />
          </g>
          {fits.map((f) => (
            <motion.ellipse
              key={f.zone}
              cx="100"
              cy={BAND[f.zone].y}
              initial={false}
              animate={{
                rx: BAND[f.zone].rx + (f.status === 'relaxed' ? 7 : f.status === 'snug' ? -4 : 0),
                stroke: STATUS_COLOR[f.status],
              }}
              transition={{ type: 'spring', stiffness: 260, damping: 18 }}
              ry="9"
              fill="none"
              strokeWidth="5"
              strokeLinecap="round"
            />
          ))}
        </svg>
        <span className="absolute left-5 top-5 rounded-full bg-paper px-3 py-1 text-xs font-bold text-muted">Sample shopper · Sample kurta</span>
      </div>

      <div>
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Pick a size</p>
        <div role="radiogroup" aria-label="Kurta size" className="mt-4 inline-flex rounded-full bg-ivory p-1.5">
          {SAMPLE_KURTA.map((g) => (
            <button
              key={g.size}
              role="radio"
              aria-checked={g.size === size}
              onClick={() => setSize(g.size)}
              className={cn('relative min-h-12 min-w-16 rounded-full px-5 text-base font-bold transition-colors', g.size === size ? 'text-ivory' : 'text-ink hover:text-kumkum')}
            >
              {g.size === size && (
                <motion.span layoutId="size-pill" className="absolute inset-0 rounded-full bg-ink" transition={{ type: 'spring', stiffness: 400, damping: 30 }} />
              )}
              <span className="relative">{g.size}</span>
              {g.size === best.size && <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-ideal ring-2 ring-ivory" aria-label="recommended" />}
            </button>
          ))}
        </div>

        <AnimatePresence mode="wait">
          <motion.p
            key={size}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="mt-6 font-display text-3xl leading-tight md:text-4xl"
            aria-live="polite"
          >
            {size === best.size ? <span className="text-ideal">Size {size} is your fit. </span> : <span>Size {size}: </span>}
            {summary(fits)}
          </motion.p>
        </AnimatePresence>

        <ul className="mt-8 divide-y divide-ink/10 border-y border-ink/10">
          {fits.map((f) => (
            <li key={f.zone} className="flex items-center justify-between gap-4 py-3.5">
              <span className="font-semibold">{ZONE_LABEL[f.zone]}</span>
              <span className="flex items-center gap-3 tabular-nums">
                <span className="text-muted">{f.ease > 0 ? '+' : ''}{f.ease} cm room</span>
                <motion.span
                  initial={false}
                  animate={{ backgroundColor: STATUS_COLOR[f.status] }}
                  className="min-w-24 rounded-full px-3 py-1 text-center text-sm font-bold text-white"
                >
                  {STATUS_WORD[f.status]}
                </motion.span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
