/**
 * Motion benchmark for the live try-on (Phase 28). Development and tests only; the app never imports it.
 *
 * A stick body with known joints moves through everyday motions (standing still, raising arms,
 * swaying, walking on the spot, sitting down, jumping). Its joints are given to the live
 * pipeline with MediaPipe-like noise: steady jitter plus the odd bad frame. The real smoother,
 * rig and cloth then run every frame, and we measure what a shopper sees go wrong, against the
 * true body:
 *  - jitter at rest and lag when moving (pose smoothing);
 *  - how far the shoulders and hips of the cloth sit from the real ones (rig);
 *  - legs poking out of a long kurta when walking or sitting (no knees in the rig);
 *  - fabric stretched sideways (cloth constraints);
 *  - hem swing after a sway stops: real cotton overshoots a little, then settles in about a second;
 *  - sleeve cuff vs wrist.
 * Everything is in camera pixels at 720p.
 */

import { buildRig, ClothSim, ThighTracker, type Garment, type Rig, type V } from './garmentWarp'
import { Smoother, type Pt } from './pose'

export type Motion = 'still' | 'arms' | 'sway' | 'walk' | 'sit' | 'jump'
export const MOTIONS: Motion[] = ['still', 'arms', 'sway', 'walk', 'sit', 'jump']

type Body = { cx: number; cy: number; lean: number; armUp: [number, number]; kneeUp: [number, number]; sit: number }

/** 33 MediaPipe-style landmarks from a body pose (camera coordinates, person facing the camera). */
export function skeleton(b: Body): Pt[] {
  const P = (x: number, y: number): Pt => ({ x, y, v: 0.99 })
  const torso = 250, shHalf = 86, hipHalf = 62, upper = 150, fore = 140, thigh = 205, shin = 200
  const hipMid = { x: b.cx, y: b.cy + b.sit * 120 }
  const sx = Math.sin(b.lean), cy = Math.cos(b.lean)
  const shMid = { x: hipMid.x + sx * torso, y: hipMid.y - cy * torso }
  const across = { x: cy, y: sx }               // image-right along the shoulders
  const at = (o: V, k: number, d: V = across) => ({ x: o.x + d.x * k, y: o.y + d.y * k })
  const shR = at(shMid, -shHalf), shL = at(shMid, shHalf)             // person's right is image-left
  const hipR = at(hipMid, -hipHalf), hipL = at(hipMid, hipHalf)
  const arm = (sh: V, side: number, up: number) => {
    // up 0 = hanging at the side, 1 = straight out sideways
    const a = (side < 0 ? Math.PI : 0) + (side < 0 ? 1 : -1) * (Math.PI / 2) * (1 - up) * (side < 0 ? -1 : 1)
    const dir = { x: Math.cos(a) * (side < 0 ? 1 : 1), y: Math.sin(a) }
    const hang = { x: side * 0.18, y: 1 }
    const d = { x: hang.x + (dir.x - hang.x) * up, y: hang.y + (dir.y - hang.y) * up }
    const n = Math.hypot(d.x, d.y)
    const u = { x: d.x / n, y: d.y / n }
    const el = at(sh, upper, u)
    const wr = at(el, fore, u)
    return [el, wr]
  }
  const [elR, wrR] = arm(shR, -1, b.armUp[0])
  const [elL, wrL] = arm(shL, 1, b.armUp[1])
  const leg = (hip: V, side: number, lift: number) => {
    // seen from the front, a lifted or sitting thigh comes toward the camera: it looks shorter and
    // its knee moves out a little
    const k = Math.max(lift, b.sit)
    const knee = { x: hip.x + side * (8 + 30 * k), y: hip.y + thigh * (1 - 0.75 * k) }
    const ank = { x: knee.x + side * 4, y: knee.y + shin * (1 - 0.1 * b.sit) }
    return [knee, ank]
  }
  const [knR, anR] = leg(hipR, -1, b.kneeUp[0])
  const [knL, anL] = leg(hipL, 1, b.kneeUp[1])
  const lm: Pt[] = Array.from({ length: 33 }, () => P(shMid.x, shMid.y))
  const nose = at(shMid, -95, { x: sx, y: -cy })
  lm[0] = P(nose.x, nose.y)
  for (let i = 1; i <= 10; i++) lm[i] = P(nose.x + (i % 2 ? 12 : -12), nose.y - 8)
  lm[11] = P(shL.x, shL.y); lm[12] = P(shR.x, shR.y)
  lm[13] = P(elL.x, elL.y); lm[14] = P(elR.x, elR.y)
  lm[15] = P(wrL.x, wrL.y); lm[16] = P(wrR.x, wrR.y)
  for (const [i, w] of [[17, wrL], [19, wrL], [21, wrL], [18, wrR], [20, wrR], [22, wrR]] as [number, V][]) lm[i] = P(w.x, w.y + 18)
  lm[23] = P(hipL.x, hipL.y); lm[24] = P(hipR.x, hipR.y)
  lm[25] = P(knL.x, knL.y); lm[26] = P(knR.x, knR.y)
  lm[27] = P(anL.x, anL.y); lm[28] = P(anR.x, anR.y)
  lm[29] = P(anL.x, anL.y + 12); lm[30] = P(anR.x, anR.y + 12)
  lm[31] = P(anL.x + 20, anL.y + 18); lm[32] = P(anR.x - 20, anR.y + 18)
  return lm
}

/** Where the body is at time t (s) in each motion. */
export function pose(m: Motion, t: number): Body {
  const b: Body = { cx: 640, cy: 330, lean: 0, armUp: [0, 0], kneeUp: [0, 0], sit: 0 }
  const s = (f: number) => Math.sin(2 * Math.PI * f * t)
  if (m === 'arms') { const u = 0.5 - 0.5 * Math.cos(2 * Math.PI * 0.4 * t); b.armUp = [u, u] }
  if (m === 'sway') { if (t < 2.5) b.cx += 90 * s(0.8); else b.cx += 90 * Math.sin(2 * Math.PI * 0.8 * 2.5) } // stops at 2.5 s
  // (people speed up and slow down smoothly: knee lifts and jumps start from rest, not at full speed)
  if (m === 'walk') { b.kneeUp = [Math.max(0, s(0.9)) ** 2, Math.max(0, -s(0.9)) ** 2]; b.cx += 6 * s(0.9); b.cy -= 6 * s(0.9) ** 2 }
  if (m === 'sit') b.sit = Math.min(1, Math.max(0, (t - 0.5) / 1.5))
  if (m === 'jump') { const ph = (t % 1.2) / 1.2; b.cy -= ph < 0.35 ? 140 * Math.sin((Math.PI * ph) / 0.35) ** 2 : 0 }
  return b
}

/** Deterministic noise (mulberry32 + Box-Muller). */
function rng(seed: number) {
  let a = seed >>> 0
  const u = () => { a = (a + 0x6d2b79f5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296 }
  return () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u())
}

/** A long kurta (hem near the knee) with flat-lay sleeves: the test garment. */
export function kurta(): Garment {
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : ({} as HTMLCanvasElement)
  const w = 400, h = 490 // hem at the knee on the bench body
  return {
    img: c, w, h,
    anchors: {
      neckX: 0.5, shoulderY: 0.17, torsoWidth: 0.46, hemY: 1, aspect: w / h, torsoLeft: 0.27, torsoRight: 0.73, armpitY: 0.45,
      sleeves: {
        left: { rootX: 0.22, rootY: 0.28, tipX: 0.06, tipY: 0.7, rootHalf: 0.06, tipHalf: 0.04, acrossX: 0.84, acrossY: 0.54 },
        right: { rootX: 0.78, rootY: 0.28, tipX: 0.94, tipY: 0.7, rootHalf: 0.06, tipHalf: 0.04, acrossX: 0.84, acrossY: -0.54 },
      },
    },
  }
}

export type Pipeline = {
  /** pose smoothing: given raw landmarks and the time in ms, the landmarks to draw with */
  smooth: (raw: Pt[], tMs: number) => Pt[]
  rig: (lm: Pt[]) => Rig | null
  sim: { step(rig: Rig, dt: number): { dst: V[][] } }
}

/** Before Phase 28: exponential smoothing (alpha 0.6, as the try-on used), and a rig that never
 *  looked at the knees (hidden from it here, which gives the old straight-down hang). */
export function phase27Pipeline(): Pipeline {
  const p = currentPipeline()
  const rig = p.rig
  p.rig = (lm) => rig(lm.map((q, i) => (i >= 25 && i <= 28 ? { ...q, v: 0 } : q)))
  let prev: Pt[] | null = null
  p.smooth = (raw) => {
    prev = prev ? raw.map((q, i) => ({ x: 0.6 * q.x + 0.4 * prev![i].x, y: 0.6 * q.y + 0.4 * prev![i].y, v: q.v })) : raw
    return prev
  }
  return p
}

export function currentPipeline(): Pipeline {
  const thighs = new ThighTracker()
  const sm = new Smoother(0.55, ...((globalThis as { BENCH_SMOOTH?: [number, number, number] }).BENCH_SMOOTH ?? []))
  const g = kurta()
  return {
    smooth: (raw, tMs) => sm.push(raw.map((p) => ({ x: p.x / 1280, y: p.y / 720, z: 0, visibility: p.v })), 1280, 720, tMs),
    rig: (lm) => buildRig(lm, g, { ease: 1, length: 1 }, 8, { chest: 98, hip: 86, thigh: thighs.update(lm) }),
    sim: new ClothSim(),
  }
}

const dist = (a: V, b: V) => Math.hypot(a.x - b.x, a.y - b.y)
const midV = (a: V, b: V) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const stats = (v: number[]) => {
  if (!v.length) return { mean: 0, p95: 0, max: 0 }
  const s = [...v].sort((a, b) => a - b)
  return { mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2), p95: +s[Math.floor(0.95 * (s.length - 1))].toFixed(2), max: +s[s.length - 1].toFixed(2) }
}

/** Is p inside the polygon of the cloth below the hips (free rows, left edge down, right edge up)? */
function inside(p: V, poly: V[]): boolean {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c
  }
  return c
}

/** Tracker noise (px at 720p): steady jitter, and the size of the odd bad frame. Scripts may change it. */
export const NOISE = { jitter: 2.5, glitch: 14 }

export type BenchResult = Record<string, number | string | Record<string, number>>

/** Run one motion for `seconds` at 30 fps through a pipeline and measure. */
export function runMotion(m: Motion, make: () => Pipeline = currentPipeline, seconds = 4, seed = 7): BenchResult {
  const p = make()
  const noise = rng(seed)
  const dt = 1 / 30
  const out: Record<string, number[]> = { shoulderErr: [], hipErr: [], restJitter: [], legOut: [], stretch: [], cuffErr: [], centreTrue: [], centreSeen: [], hemRel: [], hemKnee: [], sleeveDeg: [] }
  let prevHemCentre: V | null = null
  const N = Math.round(seconds / dt)
  for (let f = 0; f < N; f++) {
    const t = f * dt
    const truth = skeleton(pose(m, t))
    // MediaPipe lite at 720p: ~2.5 px steady jitter, and one bad frame in 40 (a 14 px jump)
    const bad = noise() > 1.96
    const J = NOISE.jitter, G = NOISE.glitch
    const raw = truth.map((q) => ({ x: q.x + noise() * J + (bad ? noise() * G : 0), y: q.y + noise() * J + (bad ? noise() * G : 0), v: q.v }))
    const lm = p.smooth(raw, t * 1000)
    const rig = p.rig(lm)
    if (!rig) continue
    const mesh = (globalThis as { BENCH_NOSIM?: boolean }).BENCH_NOSIM ? rig.torso : p.sim.step(rig, dt)
    const d = mesh.dst
    if (f < 15) continue                          // first half second: the filters settle
    // shoulders: ends of the shoulder row of the torso vs the true shoulder points (cloth is wider
    // than the joints by design, so compare centres and the line's tilt instead)
    const shRow = rig.torso.dst[1]
    const seenSh = midV(shRow[0], shRow[shRow.length - 1])
    const trueSh = midV(truth[11], truth[12])
    out.shoulderErr.push(Math.abs(seenSh.x - trueSh.x))
    const hipRowIdx = Math.max(0, rig.firstFreeRow - 2)
    const hr = d[hipRowIdx]
    out.hipErr.push(Math.abs(midV(hr[0], hr[hr.length - 1]).x - midV(truth[23], truth[24]).x))
    out.centreTrue.push(m === 'jump' ? trueSh.y : trueSh.x); out.centreSeen.push(m === 'jump' ? seenSh.y : seenSh.x)
    if (m === 'still') { if (prevHemCentre) out.restJitter.push(dist(seenSh, prevHemCentre)); prevHemCentre = seenSh }
    // legs: thigh points from the hip down to the hem's height must be under the cloth
    const free = d.slice(Math.max(0, rig.firstFreeRow - 1))
    const poly = [...free.map((r) => r[0]), ...free.map((r) => r[r.length - 1]).reverse()]
    const hemY = Math.max(...d[d.length - 1].map((q) => q.y))
    let outside = 0, total = 0
    for (const [h, k] of [[23, 25], [24, 26]]) {
      for (let s = 0.15; s <= 1; s += 0.085) {
        const q = { x: truth[h].x + (truth[k].x - truth[h].x) * s, y: truth[h].y + (truth[k].y - truth[h].y) * s }
        if (q.y > hemY - 4 || q.y < free[0][0].y) continue
        total++
        // the thigh has width: test both sides of it (±22 px)
        if (!inside({ x: q.x - 22, y: q.y }, poly) || !inside({ x: q.x + 22, y: q.y }, poly)) outside++
      }
    }
    if (total) out.legOut.push(outside / total)
    // sideways stretch of the free rows vs the rig's target spacing
    for (let r = rig.firstFreeRow; r < d.length; r++) {
      for (let c = 0; c < d[r].length - 1; c++) {
        const want = dist(rig.torso.dst[r][c], rig.torso.dst[r][c + 1])
        if (want > 1) out.stretch.push(dist(d[r][c], d[r][c + 1]) / want)
      }
    }
    // sleeve cuffs vs wrists
    for (const [k, w] of [[0, 16], [1, 15]] as const) {
      const sl = rig.sleeves[k]
      if (!sl) continue
      const tip = midV(sl.dst[sl.dst.length - 1][0], sl.dst[sl.dst.length - 1][1])
      if (m === 'arms') out.cuffErr.push(dist(tip, truth[w]))
      // does the sleeve point along the arm? (angle between sleeve axis and shoulder→wrist)
      const root = midV(sl.dst[0][0], sl.dst[0][1])
      const sh = truth[w === 16 ? 12 : 11]
      const a1 = Math.atan2(tip.y - root.y, tip.x - root.x), a2 = Math.atan2(truth[w].y - sh.y, truth[w].x - sh.x)
      let da = Math.abs(a1 - a2) * 180 / Math.PI
      if (da > 180) da = 360 - da
      out.sleeveDeg.push(da)
    }
    // a knee-length kurta's hem should sit at the knees: standing it hangs there; seated it drapes
    // over the lap and the knees; walking it rides up over the lifted knee
    const hemRow = d[d.length - 1]
    const kneeY = Math.max(truth[25].y, truth[26].y)
    const hemAtKnee = (k: V) => {
      // the hem's height straight below (or above) the knee, along the hem line
      for (let i = 0; i < hemRow.length - 1; i++) {
        const a = hemRow[i], b = hemRow[i + 1]
        if ((a.x - k.x) * (b.x - k.x) <= 0 && a.x !== b.x) return a.y + ((b.y - a.y) * (k.x - a.x)) / (b.x - a.x)
      }
      return hemRow[0].y
    }
    out.hemKnee.push(Math.max(Math.abs(hemAtKnee(truth[25]) - truth[25].y), Math.abs(hemAtKnee(truth[26]) - truth[26].y)))
    void kneeY
    // hem centre relative to the true hips (for the swing after the sway stops)
    const hemC = midV(d[d.length - 1][0], d[d.length - 1][d[d.length - 1].length - 1])
    out.hemRel.push(hemC.x - midV(truth[23], truth[24]).x)
  }
  const res: BenchResult = {
    motion: m,
    shoulderErrPx: stats(out.shoulderErr), hipErrPx: stats(out.hipErr),
    legOutPct: +(100 * (out.legOut.reduce((a, b) => a + b, 0) / Math.max(1, out.legOut.length))).toFixed(1),
    stretch: stats(out.stretch),
    hemKneePx: stats(out.hemKnee),
    sleeveDeg: stats(out.sleeveDeg),
  }
  if (m === 'still') res.restJitterPx = stats(out.restJitter)
  if (m === 'arms') res.cuffErrPx = stats(out.cuffErr)
  if (m === 'sway' || m === 'jump') {
    // lag: the delay (ms) that best lines the drawn shoulders up with the true ones while moving
    const a = out.centreTrue, b = out.centreSeen
    let best = 0, bestErr = Infinity
    for (let lag = 0; lag <= 12; lag++) {
      let e = 0, n = 0
      for (let i = lag; i < Math.min(a.length, 55); i++) { e += (b[i] - a[i - lag]) ** 2; n++ }
      if (n && e / n < bestErr) { bestErr = e / n; best = lag }
    }
    res.lagMs = Math.round(best * dt * 1000)
  }
  if (m === 'sway') {
    // after the body stops (t = 2.5 s): how far the hem swings past the hips, and how long until it
    // stays within 3 px
    const start = Math.round(2.5 / dt) - 15
    const tail = out.hemRel.slice(start)
    const rest = tail.slice(-8).reduce((x, y) => x + y, 0) / Math.max(1, Math.min(8, tail.length))
    const dev = tail.map((x) => x - rest)
    const swing = Math.max(...dev.map(Math.abs))
    let settle = 0
    for (let i = dev.length - 1; i >= 0; i--) if (Math.abs(dev[i]) > 3) { settle = (i + 1) * dt; break }
    res.hemSwingPx = +swing.toFixed(1)
    res.hemSettleS = +settle.toFixed(2)
  }
  return res
}

export function runAll(make: () => Pipeline = currentPipeline): BenchResult[] {
  return MOTIONS.map((m) => runMotion(m, make))
}

export type Summary = Record<string, { mean: number; worst: number }>
/** Each motion over `seeds` noise samples: the mean of each number, and its worst sample. */
export function runSeeds(make: () => Pipeline = currentPipeline, seeds = 10): Record<Motion, Summary> {
  const out = {} as Record<Motion, Summary>
  for (const mo of MOTIONS) {
    const acc: Record<string, number[]> = {}
    const add = (k: string, v: number | undefined) => { if (v !== undefined) (acc[k] ??= []).push(v) }
    for (let s = 1; s <= seeds; s++) {
      const r = runMotion(mo, make, 4, s * 101) as Record<string, { mean: number; p95: number; max: number } | number | string>
      const st = (k: string) => r[k] as { mean: number; p95: number; max: number } | undefined
      add('hemKneeP95', st('hemKneePx')?.p95); add('shoulderP95', st('shoulderErrPx')?.p95); add('sleeveDegP95', st('sleeveDeg')?.p95)
      add('legOutPct', r.legOutPct as number); add('stretchP95', st('stretch')?.p95)
      add('jitterMean', st('restJitterPx')?.mean); add('jitterP95', st('restJitterPx')?.p95); add('spikeMax', st('restJitterPx')?.max)
      add('lagMs', r.lagMs as number | undefined); add('hemSwingPx', r.hemSwingPx as number | undefined); add('hemSettleS', r.hemSettleS as number | undefined)
    }
    out[mo] = Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, { mean: +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2), worst: +Math.max(...v).toFixed(2) }]))
  }
  return out
}

/** The bench rig on the test kurta, for debugging scripts. */
export function buildRigForBench(lm: Pt[]) { return buildRig(lm, kurta(), { ease: 1, length: 1 }, 8, { chest: 98, hip: 86 }) }
