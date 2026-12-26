import { motion, useReducedMotion } from 'motion/react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'

const BodyScene = lazy(() => import('./BodyScene'))

function hasWebGL() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

/** Still fallback: the same mannequin and rings, drawn flat. */
function StillBody() {
  return (
    <svg viewBox="0 0 200 400" className="mx-auto h-full max-h-[560px]" role="img" aria-label="Mannequin with measuring rings at chest, waist and hip">
      <g fill="#EFE5D6">
        <circle cx="100" cy="40" r="22" />
        <path d="M78 70 Q100 62 122 70 L150 92 Q146 140 138 160 Q132 185 142 215 L140 230 L60 230 L58 215 Q68 185 62 160 Q54 140 50 92 Z" />
        <rect x="70" y="228" width="26" height="160" rx="13" />
        <rect x="104" y="228" width="26" height="160" rx="13" />
        <rect x="30" y="92" width="18" height="120" rx="9" transform="rotate(14 39 92)" />
        <rect x="152" y="92" width="18" height="120" rx="9" transform="rotate(-14 161 92)" />
      </g>
      <g fill="none" strokeWidth="3">
        <ellipse cx="100" cy="120" rx="54" ry="10" stroke="#F0A830" />
        <ellipse cx="100" cy="160" rx="44" ry="8" stroke="#E0613F" />
        <ellipse cx="100" cy="205" rx="56" ry="10" stroke="#5FD3C7" />
      </g>
    </svg>
  )
}

export function HeroBody() {
  const reduce = useReducedMotion() ?? false
  const box = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(true)
  const [gl] = useState(hasWebGL)

  useEffect(() => {
    if (!box.current) return
    const io = new IntersectionObserver(([e]) => setActive(e.isIntersecting), { threshold: 0.05 })
    io.observe(box.current)
    return () => io.disconnect()
  }, [])

  return (
    <motion.div
      ref={box}
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 1.1, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="relative size-full"
      data-testid="hero-body"
    >
      {gl ? (
        <Suspense fallback={<StillBody />}>
          <BodyScene reduce={reduce} active={active} />
        </Suspense>
      ) : (
        <StillBody />
      )}
    </motion.div>
  )
}
