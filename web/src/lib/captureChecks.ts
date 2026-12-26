/**
 * Live checks for Body Scan. Each frame's landmarks (normalised 0–1, camera orientation)
 * are checked in order; the first failing check is the instruction shown and spoken.
 * Pure functions, so they are tested with labelled landmark sets.
 */

export type View = 'front' | 'side' | 'turn'
export type L = { x: number; y: number; visibility?: number }
export type Check = { id: string; pass: boolean; hint: string }

const vis = (p: L | undefined) => (p?.visibility ?? 1) > 0.5
const inFrame = (p: L) => p.x > 0.02 && p.x < 0.98 && p.y > 0.01 && p.y < 0.99
const mid = (a: L, b: L) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

export function checkFrame(lm: L[] | null | undefined, view: View, aspect = 9 / 16): Check[] {
  if (!lm || lm.length < 29) return [{ id: 'person', pass: false, hint: 'Step into the outline so we can see you' }]
  const nose = lm[0], ls = lm[11], rs = lm[12], lh = lm[23], rh = lm[24], la = lm[27], ra = lm[28], lw = lm[15], rw = lm[16]
  const checks: Check[] = []

  const whole = [nose, ls, rs, lh, rh, la, ra].every((p) => vis(p) && inFrame(p))
  checks.push({ id: 'whole', pass: whole, hint: !vis(la) || !vis(ra) || la.y > 0.99 || ra.y > 0.99 ? 'Step back until your feet are in view' : 'Fit your whole body inside the frame' })
  if (!whole) return checks

  const ankle = Math.max(la.y, ra.y)
  const span = ankle - nose.y
  checks.push({ id: 'distance', pass: span >= 0.58 && span <= 0.86, hint: span > 0.86 ? 'Step back a little' : 'Come a little closer' })

  const hip = mid(lh, rh)
  checks.push({ id: 'centre', pass: hip.x > 0.33 && hip.x < 0.67, hint: hip.x <= 0.33 ? 'Move a little to your left' : 'Move a little to your right' })

  const sh = mid(ls, rs)
  // x is a fraction of width and y of height; convert x to height units with the aspect ratio.
  const shW = Math.abs(ls.x - rs.x) * aspect
  const torso = Math.max(1e-3, hip.y - sh.y)
  const tilt = Math.abs(ls.y - rs.y) / Math.max(1e-3, Math.abs(ls.x - rs.x) * aspect)
  const lean = Math.abs(hip.x - sh.x) * aspect / torso
  checks.push({ id: 'upright', pass: lean < 0.12 && (view === 'side' || tilt < 0.14), hint: 'Stand straight with your shoulders level' })

  const facing = shW / torso
  if (view === 'front') {
    checks.push({ id: 'facing', pass: facing > 0.42, hint: 'Face the camera' })
    const away = (w: L, h: L) => vis(w) && Math.abs(w.x - h.x) * aspect > 0.35 * shW && w.y > sh.y
    checks.push({ id: 'arms', pass: away(lw, lh) && away(rw, rh), hint: 'Hold your arms a little away from your body' })
  } else if (view === 'turn') {
    // 360° scan start: facing the camera, arms out to the sides at shoulder height, so the
    // arms stay above the chest all the way round.
    checks.push({ id: 'facing', pass: facing > 0.42, hint: 'Face the camera to start' })
    const out = (w: L, s: L) => vis(w) && Math.abs(w.y - s.y) < 0.45 * torso && Math.abs(w.x - s.x) * aspect > 0.55 * torso
    checks.push({ id: 'tpose', pass: out(lw, ls) && out(rw, rs), hint: 'Hold your arms out to the sides, at shoulder height' })
  } else {
    checks.push({ id: 'facing', pass: facing < 0.26, hint: 'Turn to your side' })
  }
  return checks
}

export const firstProblem = (checks: Check[]) => checks.find((c) => !c.pass) ?? null

/** Tracks movement of the hips over the last second: steady when it barely moves. */
export class Stillness {
  private pts: { t: number; x: number; y: number }[] = []
  push(lm: L[] | null | undefined, t: number) {
    if (!lm || lm.length < 25) { this.pts = []; return false }
    const h = mid(lm[23], lm[24])
    this.pts.push({ t, x: h.x, y: h.y })
    this.pts = this.pts.filter((p) => t - p.t < 1000)
    if (this.pts.length < 5 || t - this.pts[0].t < 600) return false
    const xs = this.pts.map((p) => p.x), ys = this.pts.map((p) => p.y)
    const range = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
    return range < 0.015
  }
  reset() { this.pts = [] }
}
