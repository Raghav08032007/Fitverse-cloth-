/**
 * Garment geometry in centimetres, for drawing a design. The same maths as the server's spec
 * (api/fitverse_api/design_spec.py), so the picture is the garment the tailor will make;
 * e2e/phase7.spec.ts checks the two agree for every template.
 *
 * Coordinates: x across (0 = centre front, + = the wearer's left, drawn on the image right),
 * y down from the highest point of the shoulder next to the neck (HPS).
 */
import type { DesignParams } from '../api'

export type Body = { height: number; neck: number; shoulder: number; chest: number; waist: number; hip: number; sleeve: number; torso: number; outseam: number }
export const STANDARD_M: Body = { height: 160, neck: 34, shoulder: 37, chest: 90, waist: 76, hip: 98, sleeve: 56, torso: 46, outseam: 99 }
export const HPS_RISE = 4

const LEVEL_FRACTION: Record<number, number> = { 2: 0.6, 3: 0.72, 4: 0.85, 5: 0.955 }
const EASE: Record<string, Record<DesignParams['fit'], [number, number, number]>> = {
  blouse: { slim: [2, 2, 2], regular: [4, 4, 4], relaxed: [6, 6, 6] },
  dress: { slim: [5, 5, 8], regular: [8, 8, 12], relaxed: [14, 14, 18] },
  default: { slim: [6, 8, 8], regular: [10, 12, 12], relaxed: [16, 18, 18] },
}
const SHOULDER_EASE = { slim: 0, regular: 1, relaxed: 2 }
const SLEEVE_EASE = { slim: 3, regular: 5, relaxed: 8 }
const FLARE: Record<DesignParams['silhouette'], number> = { straight: 1, fitted: 1, a_line: 1.35, flared: 2 }

export function bodyLevels(b: Body): Record<number, number> {
  const S = b.torso - 0.09 * b.height
  const F = S + b.outseam
  const out: Record<number, number> = { [-1]: (S * (0.30 - 0.18)) / (0.38 - 0.18), 0: S, 1: b.torso }
  for (const lv of [2, 3, 4, 5]) out[lv] = (F * (LEVEL_FRACTION[lv] - 0.18)) / (1 - 0.18)
  return out
}

/** Shoulder line → a fractional level, interpolated between the named levels. */
export function levelCm(b: Body, level: number): number {
  const lv = bodyLevels(b)
  const keys = Object.keys(lv).map(Number).sort((a, c) => a - c)
  level = Math.min(keys[keys.length - 1], Math.max(keys[0], level))
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], c = keys[i + 1]
    if (level <= c) return lv[a] + ((lv[c] - lv[a]) * (level - a)) / (c - a)
  }
  return lv[keys[keys.length - 1]]
}

export type Geo = {
  chest: number; waist: number; hip: number; hem: number; shoulder: number
  /** y (from HPS) of the shoulder tip, armpit, waist, hip and hem */
  yShoulder: number; yArmpit: number; yWaist: number; yHip: number; yHem: number
  sleeve: number; bicep: number; opening: number; armhole: number; neckWidth: number; slit: number
  reachesHip: boolean
}

export function geometry(p: DesignParams, b: Body = STANDARD_M): Geo {
  const ease = (EASE[p.template] ?? EASE.default)[p.fit]
  const chest = b.chest + ease[0], waist = b.waist + ease[1], hip = b.hip + ease[2]
  const reachesHip = p.level >= 1
  const len = levelCm(b, p.level)
  const flare = FLARE[p.silhouette]
  const hem = reachesHip ? (p.level >= 2 ? hip * flare : hip * (1 + (flare - 1) * (p.level - 1))) : waist
  const bicep0 = 0.33 * b.chest
  let bicep = 0, opening = 0, armhole: number
  if (p.sleeve > 0) {
    bicep = bicep0 + SLEEVE_EASE[p.fit]
    const wrist = 0.18 * b.chest + 4
    opening = bicep + (wrist - bicep) * Math.min(1, p.sleeve)
    if (p.sleeveStyle === 'bell') opening *= 1.6
    armhole = bicep + 9
  } else armhole = bicep0 + SLEEVE_EASE[p.fit] + 7
  const shoulder = b.shoulder + SHOULDER_EASE[p.fit]
  const neckWidth = p.neckline === 'boat' ? shoulder * 0.6 : b.neck / 3 + (p.neckline === 'square' ? 4 : 1)
  const S = b.torso - 0.09 * b.height
  return {
    chest, waist, hip, hem, shoulder,
    yShoulder: HPS_RISE, yArmpit: HPS_RISE + armhole * 0.4, yWaist: HPS_RISE + S, yHip: HPS_RISE + b.torso, yHem: len + HPS_RISE,
    sleeve: b.sleeve * p.sleeve, bicep, opening, armhole, neckWidth,
    slit: p.slits ? levelCm(b, p.level) - levelCm(b, 1) : 0, reachesHip,
  }
}

/** The finished measurements the spec sheet lists, from this geometry (for the cross-check). */
export function specValues(p: DesignParams, b: Body = STANDARD_M): Record<string, number> {
  const g = geometry(p, b)
  const r1 = (x: number) => Math.round(x * 10 + 1e-9) / 10
  const out: Record<string, number> = { chest: r1(g.chest), waist: r1(g.waist), shoulder: r1(g.shoulder), length: r1(g.yHem), hem: r1(g.hem), neckWidth: r1(g.neckWidth) }
  if (g.reachesHip) out.hip = r1(g.hip)
  if (p.sleeve > 0) { out.sleeve = r1(g.sleeve); out.bicep = r1(g.bicep); out.opening = r1(g.opening) }
  out.armhole = r1(g.armhole)
  if (g.slit > 0) out.slit = r1(g.slit)
  return out
}
