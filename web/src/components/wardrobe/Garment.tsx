import { motion, useReducedMotion } from 'motion/react'
import type { Kind, Swatch } from '../../lib/api'
import { cn } from '../../lib/cn'

// Simple flat silhouettes, used when a piece has no stored picture (a photo with a person in
// it is tagged but never saved) and as the empty-state art.
const SHAPES: Record<Kind, string> = {
  top: 'M30 10 L44 5 Q50 13 56 5 L70 10 L93 31 L81 44 L72 36 L73 113 L27 113 L28 36 L19 44 L7 31 Z',
  bottom: 'M27 6 L73 6 L79 114 L57 114 L50 42 L43 114 L21 114 Z',
  one_piece: 'M38 5 Q50 15 62 5 L70 29 L63 44 L88 114 L12 114 L37 44 L30 29 Z',
  layer: 'M30 9 L45 5 L50 44 L55 5 L70 9 L93 31 L83 113 L59 113 L56 54 L50 60 L44 54 L41 113 L17 113 L7 31 Z',
  footwear: 'M8 74 L38 64 Q52 74 70 78 L92 86 Q97 98 88 102 L14 102 Q4 94 8 74 Z',
  accessory: 'M8 30 Q28 10 50 30 T92 30 L92 52 Q72 32 50 52 T8 52 Z',
}

export function Silhouette({ kind, colors, className }: { kind: Kind; colors: Swatch[]; className?: string }) {
  const main = colors[0]?.hex ?? '#c9bba8'
  const second = colors[1]?.hex
  const id = `g${kind}${main.slice(1)}${second?.slice(1) ?? ''}`
  return (
    <svg viewBox="0 0 100 120" className={className} role="img" aria-label={`${colors[0]?.name ?? ''} ${kind.replace('_', ' ')}`}>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={main} />
          <stop offset={second ? '0.72' : '1'} stopColor={main} />
          {second && <stop offset="0.72" stopColor={second} />}
          {second && <stop offset="1" stopColor={second} />}
        </linearGradient>
      </defs>
      <path d={SHAPES[kind]} fill={`url(#${id})`} stroke="rgb(22 18 15 / .18)" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  )
}

export type Piece = { id: number; name: string; kind: Kind; colors: Swatch[]; image: string | null }

export function GarmentImage({ piece, className }: { piece: Piece; className?: string }) {
  if (piece.image) {
    return <img src={piece.image} alt={piece.name} loading="lazy" draggable={false} className={cn('object-contain drop-shadow-[0_10px_14px_rgb(22_18_15/.22)]', className)} />
  }
  return <Silhouette kind={piece.kind} colors={piece.colors} className={cn('drop-shadow-[0_10px_14px_rgb(22_18_15/.18)]', className)} />
}

export function Swatches({ colors, size = 'sm' }: { colors: Swatch[]; size?: 'sm' | 'md' }) {
  return (
    <span className="inline-flex items-center -space-x-1.5">
      {colors.map((c) => (
        <span key={c.name} title={c.name} className={cn('rounded-full ring-2 ring-paper', size === 'sm' ? 'size-4' : 'size-6')} style={{ background: c.hex }} />
      ))}
    </span>
  )
}

// Where each kind of piece sits in a flat-lay, as % of the card.
const SLOT: Record<Kind, { left: number; top: number; w: number; h: number; rot: number; z: number }> = {
  layer: { left: 4, top: 3, w: 56, h: 46, rot: -7, z: 1 },
  top: { left: 22, top: 1, w: 58, h: 47, rot: 0, z: 3 },
  one_piece: { left: 16, top: 2, w: 68, h: 84, rot: 0, z: 3 },
  bottom: { left: 24, top: 40, w: 52, h: 54, rot: 0, z: 2 },
  footwear: { left: 70, top: 76, w: 28, h: 22, rot: 8, z: 4 },
  accessory: { left: 66, top: 10, w: 32, h: 58, rot: 12, z: 4 },
}

/**
 * An outfit laid out like a flat-lay photo. Pieces float in one after another, and can be
 * dragged around to look underneath; they spring back when let go.
 */
export function OutfitStack({ pieces, className, still }: { pieces: Piece[]; className?: string; still?: boolean }) {
  const reduce = useReducedMotion()
  const used = new Set<Kind>()
  return (
    <div className={cn('relative aspect-[4/5] w-full', className)} data-testid="outfit-stack">
      {pieces.map((p, i) => {
        // a second top or bottom (rare) sits a little lower so both show
        const s = SLOT[p.kind]
        const shift = used.has(p.kind) ? 8 : 0
        used.add(p.kind)
        return (
          <motion.div
            key={p.id}
            className="absolute cursor-grab active:cursor-grabbing"
            style={{ left: `${s.left + shift}%`, top: `${s.top + shift}%`, width: `${s.w}%`, height: `${s.h}%`, zIndex: s.z }}
            initial={reduce || still ? false : { opacity: 0, y: 26, rotate: s.rot - 10, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, rotate: s.rot, scale: 1 }}
            transition={{ type: 'spring', stiffness: 210, damping: 20, delay: still ? 0 : 0.06 * i }}
            drag={!still}
            dragSnapToOrigin
            dragElastic={0.5}
            whileDrag={{ scale: 1.06, zIndex: 9 }}
            whileHover={still ? undefined : { y: -4 }}
          >
            <GarmentImage piece={p} className="absolute inset-0 h-full w-full" />
          </motion.div>
        )
      })}
    </div>
  )
}

export const OCCASION_EMOJI: Record<string, string> = {
  office: '💼', interview: '🤝', wedding: '💍', temple: '🛕', festival: '🪔', party: '🎉', casual: '☀️', travel: '🧳',
}
