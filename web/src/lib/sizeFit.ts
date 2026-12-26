/**
 * Size-aware try-on: turns a size chart and the shopper's own measurements into the shape the
 * live Trial Room draws, so S, M, L and XL each look as they would really fit.
 *
 * Widths are ratios, so they don't depend on the camera's scale: at each level (chest, waist,
 * hip) the garment is drawn as wide as the shopper's own outline × garment ÷ body circumference.
 * A garment smaller than the body can't be drawn smaller than the body: it clings, shows strain
 * lines and rides up. Lengths (hem, sleeve) need centimetres on screen, which come from the live
 * pose against measurements taken between the same pose points by Body Scan (torso length:
 * shoulder line to hip line; sleeve: shoulder → elbow → wrist), with height and shoulder width
 * as fallbacks.
 */

import type { FitResult, GarmentSize, Profile } from './api'

export type BodyCm = Partial<Record<'chest' | 'waist' | 'hip' | 'shoulder' | 'sleeve' | 'torso' | 'height', number>>
export type ZoneStatus = 'snug' | 'ideal' | 'relaxed'
export type FitZone = 'shoulder' | 'chest' | 'waist' | 'hip' | 'sleeve'

export type SizeShape = {
  label: string
  /** garment ÷ body circumference (1 = skin tight) */
  chest?: number; waist?: number; hip?: number
  /** garment ÷ body shoulder width */
  shoulder?: number
  /** cm, from the high point of the shoulder to the hem / shoulder seam to cuff */
  lengthCm?: number; sleeveCm?: number
  /** how many cm the garment is smaller than the body (0 if it isn't) */
  tightCm: number
  /** 0..1: how much looser than the comfortable range the garment is, for folds and sway */
  loose: number
  zones: Partial<Record<FitZone, ZoneStatus>>
}

export function bodyOf(p: Profile | null | undefined): BodyCm {
  const v = p?.values ?? {}
  const out: BodyCm = {}
  for (const k of ['chest', 'waist', 'hip', 'shoulder', 'sleeve', 'torso', 'height'] as const) if (v[k]) out[k] = v[k]
  return out
}

/** Every size of a product, from the server's fit check (ease per zone, with what the brand's
 *  returns taught already applied) and the chart (for length, which the fit check doesn't judge). */
export function sizeShapes(body: BodyCm, fit: FitResult, chart: GarmentSize[]): SizeShape[] {
  return fit.sizes.map((s) => {
    const z = Object.fromEntries(s.zones.map((q) => [q.zone, q])) as Record<string, FitResult['sizes'][0]['zones'][0] | undefined>
    const raw = chart.find((c) => c.label === s.size)
    const garment = (k: 'chest' | 'waist' | 'hip' | 'shoulder' | 'sleeve') =>
      z[k] && body[k] ? body[k]! + z[k]!.ease : raw?.[k]
    const ratio = (k: 'chest' | 'waist' | 'hip' | 'shoulder') => {
      const g = garment(k), b = body[k]
      return g && b ? g / b : undefined
    }
    const tight = Math.max(0, ...(['chest', 'waist', 'hip'] as const).map((k) => (z[k] ? -z[k]!.ease : 0)))
    const over = Math.max(0, ...s.zones.filter((q) => q.status === 'relaxed' && q.zone !== 'sleeve').map((q) => q.offBy))
    const zones: SizeShape['zones'] = {}
    for (const q of s.zones) if (['shoulder', 'chest', 'waist', 'hip', 'sleeve'].includes(q.zone)) zones[q.zone as FitZone] = q.status
    return {
      label: s.size, chest: ratio('chest'), waist: ratio('waist'), hip: ratio('hip'), shoulder: ratio('shoulder'),
      lengthCm: raw?.length, sleeveCm: garment('sleeve'), tightCm: +tight.toFixed(1), loose: Math.min(1, over / 12), zones,
    }
  })
}

/** Garment ÷ body circumference at t down the torso (0 = shoulders, 1 = hips): chest at 0.35,
 *  waist at 0.68, hips at 1. A missing level borrows from its neighbours. */
export function ratioAt(s: SizeShape, t: number): number {
  const c = s.chest ?? s.waist ?? s.hip ?? 1.06
  const h = s.hip ?? s.waist ?? s.chest ?? 1.06
  const w = s.waist ?? (c + h) / 2
  if (t <= 0.35) return c
  if (t <= 0.68) return c + (w - c) * ((t - 0.35) / 0.33)
  if (t <= 1) return w + (h - w) * ((t - 0.68) / 0.32)
  return h
}

/** The body's own circumference at t (cm), for narrowing the waist between chest and hips. */
export function bodyAt(b: BodyCm, t: number): number | undefined {
  const c = b.chest, h = b.hip, w = b.waist
  if (!c || !h) return undefined
  const ww = w ?? (c + h) / 2
  if (t <= 0.35) return c
  if (t <= 0.68) return c + (ww - c) * ((t - 0.35) / 0.33)
  if (t <= 1) return ww + (h - ww) * ((t - 0.68) / 0.32)
  return h
}

export type ScaleCues = { torsoPx: number; armPx?: number; spanPx: number }
/** Pixels per centimetre on screen right now, and the cues it was taken from. */
export function pxPerCm(b: BodyCm, q: ScaleCues): { ppc: number; cues: Record<string, number> } | null {
  const cues: Record<string, number> = {}
  if (b.torso) cues.torso = q.torsoPx / b.torso
  if (b.sleeve && q.armPx) cues.sleeve = q.armPx / b.sleeve
  // fallbacks: shoulder joints to hip joints ≈ 0.28 × height; the shoulder seam spans ≈ 1.2 × joints
  if (!cues.torso && b.height) cues.height = q.torsoPx / (0.28 * b.height)
  if (!cues.torso && !cues.sleeve && b.shoulder) cues.shoulder = (q.spanPx * 1.2) / b.shoulder
  const ok = (x?: number) => !!x && x > 0 && Number.isFinite(x)
  // The torso is the steadiest cue. A bent or pointed arm looks shorter on screen, so the arm is
  // only used when it agrees with the torso to within 15%, or when there's no torso length.
  let ppc: number | undefined
  if (ok(cues.torso)) ppc = ok(cues.sleeve) && Math.abs(cues.sleeve / cues.torso - 1) < 0.15 ? (cues.torso + cues.sleeve) / 2 : cues.torso
  else if (ok(cues.sleeve)) ppc = ok(cues.height) ? Math.max(cues.sleeve, cues.height) : cues.sleeve
  else ppc = [cues.height, cues.shoulder].find(ok)
  return ppc ? { ppc, cues } : null
}

const mix = (a: number | undefined, b: number | undefined, t: number) => (a === undefined ? b : b === undefined ? a : a + (b - a) * t)
/** In between two sizes, for a smooth change when the shopper taps another size. */
export function lerpShape(a: SizeShape, b: SizeShape, t: number): SizeShape {
  if (t >= 1) return b
  return {
    ...b,
    chest: mix(a.chest, b.chest, t), waist: mix(a.waist, b.waist, t), hip: mix(a.hip, b.hip, t), shoulder: mix(a.shoulder, b.shoulder, t),
    lengthCm: mix(a.lengthCm, b.lengthCm, t), sleeveCm: mix(a.sleeveCm, b.sleeveCm, t),
    tightCm: a.tightCm + (b.tightCm - a.tightCm) * t, loose: a.loose + (b.loose - a.loose) * t,
  }
}

export const ZONE_COLOUR: Record<ZoneStatus, string> = { snug: '#e5484d', ideal: '#2fd08f', relaxed: '#4c8dff' }
