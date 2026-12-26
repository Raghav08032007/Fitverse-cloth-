import { useMemo } from 'react'
import type { DesignParams } from '../lib/api'
import { renderDesign } from '../lib/design/render'
import { cn } from '../lib/cn'

/** A design drawn from its settings (no saved picture needed), e.g. on a tailor's order. */
export function DesignPicture({ params, alt, className, view = 'front' }: { params: DesignParams; alt: string; className?: string; view?: 'front' | 'back' }) {
  const src = useMemo(() => {
    try { return renderDesign(params, { pxPerCm: 3, view }).canvas.toDataURL('image/png') } catch { return null }
  }, [params, view])
  if (!src) return null
  return <img src={src} alt={alt} className={cn('h-auto w-auto drop-shadow-[0_12px_16px_rgb(22_18_15/.25)]', className)} draggable={false} />
}
