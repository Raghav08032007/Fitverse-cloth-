/**
 * Fit engine v0: compares body measurements with a garment's real measurements, zone by
 * zone. Ease = garment − body (cm). Each zone has a comfortable ease range; below it the
 * zone is snug, above it relaxed. Phase 2 (FitCompass) grows this into the server engine.
 */

export type Zone = 'shoulder' | 'chest' | 'waist' | 'hip'
export type FitStatus = 'snug' | 'ideal' | 'relaxed'
export type Body = Record<Zone, number>
export type Garment = { size: string } & Record<Zone, number>

export const ZONE_LABEL: Record<Zone, string> = { shoulder: 'Shoulders', chest: 'Chest', waist: 'Waist', hip: 'Hips' }

// Comfortable ease ranges for a regular-fit kurta, in cm.
export const EASE: Record<Zone, [number, number]> = {
  shoulder: [-1, 2.5],
  chest: [4, 10],
  waist: [4, 14],
  hip: [4, 12],
}

export type ZoneFit = { zone: Zone; ease: number; status: FitStatus }

export function fitFor(body: Body, g: Garment): ZoneFit[] {
  return (Object.keys(EASE) as Zone[]).map((zone) => {
    const ease = +(g[zone] - body[zone]).toFixed(1)
    const [lo, hi] = EASE[zone]
    return { zone, ease, status: ease < lo ? 'snug' : ease > hi ? 'relaxed' : 'ideal' }
  })
}

/** How far outside the comfortable range a size is, summed over zones (snug counts double). */
export function misfit(body: Body, g: Garment) {
  return fitFor(body, g).reduce((sum, z) => {
    const [lo, hi] = EASE[z.zone]
    return sum + (z.ease < lo ? (lo - z.ease) * 2 : z.ease > hi ? z.ease - hi : 0)
  }, 0)
}

export function recommend(body: Body, chart: Garment[]) {
  return chart.reduce((best, g) => (misfit(body, g) < misfit(body, best) ? g : best), chart[0])
}

export function summary(fits: ZoneFit[]) {
  const off = fits.filter((f) => f.status !== 'ideal')
  if (!off.length) return 'Comfortable everywhere.'
  const text = off.map((f) => `${f.status} at ${ZONE_LABEL[f.zone].toLowerCase()}`).join(', ')
  return text[0].toUpperCase() + text.slice(1) + '.'
}

// Sample data for the landing-page demo.
export const SAMPLE_BODY: Body = { shoulder: 42, chest: 92, waist: 80, hip: 98 }
export const SAMPLE_KURTA: Garment[] = [
  { size: 'S', shoulder: 40, chest: 96, waist: 88, hip: 100 },
  { size: 'M', shoulder: 42, chest: 101, waist: 93, hip: 105 },
  { size: 'L', shoulder: 44, chest: 106, waist: 98, hip: 110 },
  { size: 'XL', shoulder: 46, chest: 112, waist: 104, hip: 116 },
]
