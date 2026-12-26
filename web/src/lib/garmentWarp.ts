/**
 * Pins a cut-out garment to a body in a video frame, and lets the lower part move like cloth.
 *
 * Torso: a grid whose upper rows follow the shoulder line and whose lower rows follow the
 *   hip line (position, width, angle). Above the armpits the grid only covers the torso
 *   columns, so the sleeves can move on their own.
 * Sleeves: each sleeve is its own small grid that runs from the shoulder along the arm, bending
 *   at the elbow for long sleeves.
 * Cloth: rows below the hips are free particles (Verlet). They hang under gravity, swing with
 *   inertia when you move, spring back to the body, and are pushed by your hands, so you can
 *   lift or push the hem.
 * Everything is in camera coordinates; the canvas is mirrored afterwards for a selfie view.
 */

import type { Pt } from './pose'
import { LM } from './pose'
import { bodyAt as bodyCircAt, pxPerCm, ratioAt, type BodyCm, type SizeShape } from './sizeFit'

/** A sleeve along its own axis (from the cut-out): root at the body, tip at the cuff. */
type SleeveAnchors = { rootX: number; rootY: number; tipX: number; tipY: number; rootHalf: number; tipHalf: number; acrossX: number; acrossY: number }
export type Anchors = {
  neckX: number; shoulderY: number; torsoWidth: number; hemY: number; aspect: number
  torsoLeft?: number; torsoRight?: number; armpitY?: number; sleeves?: { left?: SleeveAnchors; right?: SleeveAnchors }
}
export type Garment = {
  img: HTMLImageElement | ImageBitmap | HTMLCanvasElement; anchors: Anchors; w: number; h: number
  /** The garment's back, drawn to the front image's size (a back photo, or plain fabric). */
  back?: HTMLCanvasElement
  /** The image's opacity, at most 256 px a side, for finding the cloth's edges row by row
   *  (cached on first use; null where there is no canvas, as in unit tests). */
  alphaMap?: { w: number; h: number; a: Uint8Array } | null
  /** The image with clean edges (see cleanImage); cached on first use. */
  clean?: HTMLCanvasElement | null
}

/**
 * The garment image with each half-transparent edge pixel coloured like the solid cloth just
 * inside it. A cut-out's soft edge still holds some of the photo's background (white or grey),
 * which showed as a light rim wherever the edge isn't trimmed by the body's outline: hems, cuffs,
 * and turned side-on, the side seams. Cached on the garment; the image itself where there is no
 * canvas or it can't be read.
 */
export function cleanImage(g: Garment): CanvasImageSource {
  if (g.clean !== undefined) return g.clean ?? g.img
  g.clean = null
  try {
    const w = Math.round(g.w), h = Math.round(g.h)
    if (typeof document === 'undefined' || w < 2 || h < 2 || w * h > 6e6) return g.img
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const x = c.getContext('2d', { willReadFrequently: true })
    if (!x) return g.img
    x.drawImage(g.img, 0, 0, w, h)
    const im = x.getImageData(0, 0, w, h), d = im.data
    // Solid pixels (alpha ≥ 250) are only read and edge pixels only written (colour, not alpha),
    // so this can work in place. The nearest ring that has any solid cloth gives the colour.
    for (let y = 0; y < h; y++) {
      for (let px = 0; px < w; px++) {
        const i = (y * w + px) * 4, al = d[i + 3]
        if (al === 0 || al >= 250) continue
        for (const r of [2, 4, 8]) {
          let n = 0, R = 0, G = 0, B = 0
          for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++) {
            for (let xx = Math.max(0, px - r); xx <= Math.min(w - 1, px + r); xx++) {
              const j = (yy * w + xx) * 4
              if (d[j + 3] >= 250) { n++; R += d[j]; G += d[j + 1]; B += d[j + 2] }
            }
          }
          if (n) { d[i] = R / n; d[i + 1] = G / n; d[i + 2] = B / n; break }
        }
      }
    }
    x.putImageData(im, 0, 0)
    g.clean = c
  } catch {
    g.clean = null // e.g. a cross-origin image that can't be read
  }
  return g.clean ?? g.img
}

/** The garment image's opacity map (see Garment.alphaMap). */
function clothAlpha(g: Garment): Garment['alphaMap'] {
  if (g.alphaMap !== undefined) return g.alphaMap
  g.alphaMap = null
  try {
    if (typeof document === 'undefined') return null
    const w = Math.max(16, Math.min(256, Math.round(g.w))), h = Math.max(16, Math.min(256, Math.round(g.h)))
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    const x = c.getContext('2d', { willReadFrequently: true })
    if (!x) return null
    x.drawImage(g.img, 0, 0, w, h)
    const d = x.getImageData(0, 0, w, h).data
    const a = new Uint8Array(w * h)
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3]
    g.alphaMap = { w, h, a }
  } catch {
    g.alphaMap = null // e.g. a cross-origin image that can't be read
  }
  return g.alphaMap
}
/** sleeves: 'auto' uses the photo's sleeves, or short fabric sleeves if the photo shows none. */
export type Fit = {
  ease: number; length: number; sleeves?: 'auto' | 'short' | 'long' | 'none'
  /** Size-aware: draw this size's real measurements on this body (ease and length are then ignored). */
  size?: SizeShape; body?: BodyCm
}
/** What a size-aware rig drew, in body terms: for the fit map, strain lines and tests. */
export type SizeDrawn = {
  shape: SizeShape
  /** t down the torso (0 shoulders, 1 hips) of each torso mesh row */
  rowT: number[]
  /** per torso row, the column positions (fractional) where the garment's body starts and ends,
   *  so the flat-lay sleeves lying beside it aren't counted */
  rowTorso: [number, number][]
  ppc: number | null; cues: Record<string, number>
  /** half-widths (px) of the cloth and of the body at chest, waist and hips */
  levels: Record<'chest' | 'waist' | 'hip', { cloth: number; body: number | null; at: V }>
  hemCm: number | null; sleeveCm: number | null; seamDropCm: number
}
export type V = { x: number; y: number }
/** lit: per vertex, how much it faces the camera (0..1); ≤ 0 means turned away (not drawn). */
export type Mesh = { src: V[][]; dst: V[][]; lit?: number[][] }
export type Rig = {
  torso: Mesh; sleeves: (Mesh & { front?: boolean })[]; firstFreeRow: number; torsoLen: number; hands: V[]
  /** How far the legs moved each torso point (the drape over thigh and knee), for the cloth. */
  drape?: V[][]
  /** Turn-aware only: the garment's back, seen when the person turns away. */
  back?: Mesh
  /** Back to the camera: hands are behind the body, so they aren't drawn over the cloth. */
  away?: boolean
  /** Turn-aware only: which way the body faces (radians, 0 = the camera). */
  yaw?: number
  size?: SizeDrawn
}
/** The torso as an elliptical cylinder per level, turned by yaw (see lib/facing.ts). */
export type Turn = { yaw: number; chest: { a: number; b: number }; hip: { a: number; b: number }; spanRatio: number }

const sub = (a: V, b: V) => ({ x: a.x - b.x, y: a.y - b.y })
const add = (a: V, b: V) => ({ x: a.x + b.x, y: a.y + b.y })
const mul = (a: V, k: number) => ({ x: a.x * k, y: a.y * k })
const len = (a: V) => Math.hypot(a.x, a.y) || 1e-6
const unit = (a: V) => mul(a, 1 / len(a))
const mid = (a: V, b: V) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const lerp = (a: V, b: V, t: number) => add(a, mul(sub(b, a), t))
const perp = (a: V) => ({ x: -a.y, y: a.x })
const dot = (a: V, b: V) => a.x * b.x + a.y * b.y

const visible = (p?: Pt) => !!p && p.v > 0.4

/** Half-widths (px) of the person's body outline at chest and hip level, from segmentation;
 *  thigh: this person's hip-to-knee length ÷ shoulder-to-hip length, learned while they stand
 *  (see ThighTracker); armR/armL: each upper arm's full width (px), clothes included. */
export type BodyFit = { chest?: number; hip?: number; thigh?: number; armR?: number; armL?: number }

/**
 * Learns how long this person's thighs are compared with their torso, so a thigh that looks short
 * (a knee lifted toward the camera, or sitting) can be told apart from a short thigh. It averages
 * the frames where the thigh looks its full length (standing), over about a second.
 */
export class ThighTracker {
  private est: number | null = null
  update(lm: Pt[]): number | undefined {
    if (!visible(lm[LM.R_HIP]) || !visible(lm[LM.L_HIP]) || !visible(lm[LM.R_SH]) || !visible(lm[LM.L_SH])) return this.est ?? undefined
    const torso = len(sub(mid(lm[LM.R_HIP], lm[LM.L_HIP]), mid(lm[LM.R_SH], lm[LM.L_SH])))
    const legs = [[LM.R_HIP, LM.R_KNEE], [LM.L_HIP, LM.L_KNEE]].filter(([, k]) => visible(lm[k])).map(([h, k]) => len(sub(lm[k], lm[h])) / torso)
    if (!legs.length || torso < 20) return this.est ?? undefined
    const r = Math.min(1.3, Math.max(...legs))
    // average the frames where the thigh looks its full length; a clearly shorter one is a knee
    // lifted or bent toward the camera, and is left out
    if (this.est === null) this.est = r
    else if (r >= 0.9 * this.est) this.est += (r - this.est) * 0.03
    return this.est
  }
  reset() { this.est = null }
}

/**
 * Where a garment column lands on an elliptical torso (half-width a, half-depth b) turned by yaw.
 * Columns are spread by arc length, as fabric wraps a body: the front, which is flatter, gets
 * more of the print than the curved sides. u in [-1, 1] across the front (back: v, see below).
 */
function wrapAt(u: number, a: number, b: number, yaw: number, back: boolean): { x: number; lit: number } {
  // arc-length → angle on the front (or back) half of the ellipse, numerically
  const N = 24
  let total = 0
  const cum = [0]
  const ph = (k: number) => -Math.PI / 2 + (Math.PI * k) / N
  for (let k = 1; k <= N; k++) {
    const p0 = ph(k - 1), p1 = ph(k)
    total += Math.hypot(a * (Math.sin(p1) - Math.sin(p0)), b * (Math.cos(p1) - Math.cos(p0)))
    cum.push(total)
  }
  const want = ((Math.max(-1, Math.min(1, u)) + 1) / 2) * total
  let k = 1
  while (k < N && cum[k] < want) k++
  const f = (want - cum[k - 1]) / Math.max(1e-9, cum[k] - cum[k - 1])
  let phi = ph(k - 1) + (ph(k) - ph(k - 1)) * f
  // Back half: seen from behind, the back's image-left is the person's left.
  if (back) phi = Math.PI + phi
  const X = a * Math.sin(phi), Y = -b * Math.cos(phi) // body frame: +X person's left, -Y forward
  const cy = Math.cos(yaw), sy = Math.sin(yaw)
  const x = X * cy - Y * sy
  // outward normal ∝ (X/a², Y/b²); its depth component after turning; < 0 faces the camera
  const nX = Math.sin(phi) / a, nY = -Math.cos(phi) / b
  const depth = nX * sy + nY * cy
  return { x, lit: -depth / Math.hypot(nX, nY) }
}

export function buildRig(lm: Pt[], g: Garment, fit: Fit = { ease: 1, length: 1 }, cols = 8, body: BodyFit = {}, turn?: Turn): Rig | null {
  if ([LM.L_SH, LM.R_SH].some((i) => !visible(lm[i]))) return null
  const a = g.anchors
  // Camera coordinates: the person's right side (12, 14, 16, 24) is on the image left, like the
  // left edge of a front-facing garment photo.
  const shA = lm[LM.R_SH], shB = lm[LM.L_SH]
  let hipA: V = lm[LM.R_HIP], hipB: V = lm[LM.L_HIP]
  if (!visible(lm[LM.R_HIP]) || !visible(lm[LM.L_HIP])) {
    // Close to the camera the hips are out of view: place them from the shoulders, using
    // typical adult proportions (shoulder-joint span ≈ 0.69 × shoulder-to-hip length).
    const axis = unit(sub(shB, shA))
    let dn = perp(axis)
    if (dn.y < 0) dn = mul(dn, -1)
    const span = len(sub(shB, shA))
    const hm = add(mid(shA, shB), mul(dn, span * 1.45))
    hipA = sub(hm, mul(axis, span * 0.42))
    hipB = add(hm, mul(axis, span * 0.42))
  }
  const shMid = mid(shA, shB), hipMid = mid(hipA, hipB)
  const down = unit(sub(hipMid, shMid))
  const torsoLen = len(sub(hipMid, shMid))
  const shoulderW = len(sub(shB, shA))

  const garmentTorsoPx = a.torsoWidth * g.w
  // The shoulder joints sit inside the visible shoulder edge, so the cloth spans ~1.2× them.
  // Turning: the shoulders' on-screen span shrinks, the torso length doesn't, so size the
  // garment from the torso length and the learned front-facing span.
  const frontSpan = turn ? Math.max(shoulderW, turn.spanRatio * torsoLen) : shoulderW
  const size = fit.size
  const bodyCm = fit.body ?? {}
  let ppc: number | null = null
  let cues: Record<string, number> = {}
  if (size) {
    const armPath = (i: number, j: number, k: number) => (visible(lm[i]) && visible(lm[j]) && visible(lm[k]) ? len(sub(lm[j], lm[i])) + len(sub(lm[k], lm[j])) : 0)
    const arms = [armPath(LM.R_SH, LM.R_EL, LM.R_WR), armPath(LM.L_SH, LM.L_EL, LM.L_WR)].filter((v) => v > 0)
    const r = pxPerCm(bodyCm, { torsoPx: torsoLen, spanPx: frontSpan, armPx: arms.length ? Math.max(...arms) : undefined })
    if (r) { ppc = r.ppc; cues = r.cues }
  }
  // Size-aware: the seam sits where this size's shoulder width puts it.
  const s = (frontSpan * 1.2 * (size ? size.shoulder ?? 1 : fit.ease)) / garmentTorsoPx
  // how much wider than the body the cloth is around the chest, for sleeve widths
  const widthEase = size ? Math.min(1.4, Math.max(0.85, ratioAt(size, 0.35) / 1.08)) : fit.ease
  const r0 = a.shoulderY * g.h
  const hipRow = r0 + torsoLen / s
  const hem = g.h
  let shAxis = unit(sub(shB, shA))
  let hipAxis = unit(sub(hipB, hipA))
  if (turn) {
    // Side-on, the shoulder line is unreliable: use the level perpendicular to the spine,
    // pointing image-right, blended back to the real shoulder tilt when square-on.
    let base = perp(down)
    if (base.x < 0) base = mul(base, -1)
    const square = Math.max(0, Math.min(1, (Math.abs(Math.cos(turn.yaw)) - 0.6) / 0.3))
    const orient = (v: V) => (v.x < 0 ? mul(v, -1) : v)
    shAxis = unit(lerp(base, orient(shAxis), square))
    hipAxis = unit(lerp(base, orient(hipAxis), square))
  }
  const shoulderCentre = add(shMid, mul(down, -0.06 * torsoLen))
  const cx = a.neckX * g.w
  // Size-aware length: the hem lands this size's length (cm) below the high point of the shoulder;
  // a garment tighter than the body rides up a little.
  let lengthK = fit.length
  if (size && ppc && size.lengthCm && hipRow < hem) {
    const ride = Math.min(6, size.tightCm * 0.5)
    const torsoPart = len(sub(hipMid, shoulderCentre))
    lengthK = Math.min(3, Math.max(0.2, ((size.lengthCm - ride) * ppc - torsoPart) / ((hem - hipRow) * s)))
  }

  const sl = a.sleeves ?? {}
  const armpit = (q?: SleeveAnchors) => (q ? q.rootY * g.h + Math.abs(q.acrossY) * q.rootHalf * g.w + 0.08 * g.h : 0)
  // Rows above the garment's armpit cover only the torso; the sleeves are drawn on the arms.
  const sleeveBottom = a.armpitY ? a.armpitY * g.h : Math.max(armpit(sl.left), armpit(sl.right))
  const tL = (a.torsoLeft ?? (a.neckX - a.torsoWidth / 2)) * g.w
  const tR = (a.torsoRight ?? (a.neckX + a.torsoWidth / 2)) * g.w

  // Body-space frame for any garment row gy: centre + horizontal axis.
  function frame(gy: number): { c: V; axis: V } {
    if (gy <= r0) return { c: sub(shoulderCentre, mul(down, (r0 - gy) * s)), axis: shAxis }
    if (gy <= hipRow) {
      const t = (gy - r0) / (hipRow - r0)
      return { c: lerp(shoulderCentre, hipMid, t), axis: unit(lerp(shAxis, hipAxis, t)) }
    }
    return { c: add(hipMid, mul(down, (gy - hipRow) * s * lengthK)), axis: hipAxis }
  }

  // Rows: neck, shoulder, armpit, two in the chest, hips, then three free cloth rows to the hem.
  const ys = new Set<number>([0, r0])
  if (sleeveBottom > r0 && sleeveBottom < Math.min(hipRow, hem)) ys.add(sleeveBottom)
  const torsoEnd = Math.min(hipRow, hem)
  for (const t of [0.4, 0.7]) ys.add(r0 + (torsoEnd - r0) * t)
  ys.add(torsoEnd)
  // Size-aware: rows exactly at the chest and waist levels, so the drawn widths there are exact
  // (between rows the mesh is a straight line)
  if (fit.size) for (const t of [0.35, 0.68]) { const gy = r0 + (hipRow - r0) * t; if (gy < torsoEnd) ys.add(gy) }
  let firstFreeGy = Infinity
  if (hipRow < hem) {
    firstFreeGy = hipRow + (hem - hipRow) / 3
    for (const t of [1 / 3, 2 / 3, 1]) ys.add(hipRow + (hem - hipRow) * t)
  }
  const rows = [...ys].sort((p, q) => p - q)
  const firstFreeRow = rows.findIndex((gy) => gy >= firstFreeGy - 0.5)

  // Body fit: widen torso rows so the cloth covers the person's real outline (+3% ease),
  // never narrower than the garment itself. Chest width applies near the chest, hip width
  // from the hips down, blended in between.
  const torsoHalfG = ((tR - tL) / 2) * s
  const hipsSeenW = visible(lm[LM.R_HIP]) && visible(lm[LM.L_HIP])
  const hipSpanW = len(sub(hipB, hipA))
  const tOf = (gy: number) => Math.max(0, (gy - r0) / Math.max(1e-6, hipRow - r0))
  /** Size-aware: the body's half-width at gy (narrowed at the waist by the shopper's own measurements),
   *  times garment ÷ body circumference there. Never drawn narrower than the body: tight cloth clings. */
  function sizeHalf(gy: number, chestHalf: number, hipHalf: number, tt: number): { cloth: number; body: number } {
    const t = tOf(gy)
    let bodyHalf = chestHalf + (hipHalf - chestHalf) * tt
    const real = bodyCircAt(bodyCm, Math.min(1, t))
    if (real && bodyCm.chest && bodyCm.hip) bodyHalf *= real / (bodyCm.chest + (bodyCm.hip - bodyCm.chest) * tt)
    return { cloth: bodyHalf * Math.max(1.01, ratioAt(size!, t)), body: bodyHalf }
  }
  function widen(gy: number): number {
    if (size) {
      if (!body.chest && !body.hip) return Math.min(2.2, Math.max(0.5, ratioAt(size, tOf(gy)) / 1.08)) // no outline yet
      const tc = r0 + (torsoEnd - r0) * 0.35
      const tt = gy <= tc ? 0 : gy >= torsoEnd ? 1 : (gy - tc) / (torsoEnd - tc)
      return Math.min(2.2, Math.max(0.5, sizeHalf(gy, body.chest ?? body.hip!, body.hip ?? body.chest!, tt).cloth / torsoHalfG))
    }
    // Until the body outline is known, estimate it from the joints (typical adult proportions):
    // chest half-width ≈ half the shoulder joints' span, hips ≈ 0.95 × the hip joints' span.
    const chestW = body.chest ?? body.hip ?? 0.5 * shoulderW
    const hipW = body.hip ?? (hipsSeenW ? Math.max(0.95 * hipSpanW, 0.45 * shoulderW) : chestW)
    const tc = r0 + (torsoEnd - r0) * 0.35
    const t = gy <= tc ? 0 : gy >= torsoEnd ? 1 : (gy - tc) / (torsoEnd - tc)
    // Worn, a garment drapes around the body: seen from the front it is about the body's width
    // plus some ease, not its flat-laid width. A boxy cut is drawn narrower (down to 0.8×), a
    // narrow one wider (up to 1.6×). The fit slider's ease still loosens or tightens it.
    const want = (chestW + (hipW - chestW) * t) * 1.1 * fit.ease
    return Math.min(1.6, Math.max(gy > sleeveBottom + 0.5 ? 0.8 : 1, want / torsoHalfG)) // shoulders keep their seams
  }

  // Turning: the body's own half-width a and depth b at a garment row (chest → hip).
  function bodyAt(gy: number): { a: number; b: number } {
    const tc = r0 + (torsoEnd - r0) * 0.35
    const t = gy <= tc ? 0 : gy >= torsoEnd ? 1 : (gy - tc) / (torsoEnd - tc)
    const A = turn!.chest.a + (turn!.hip.a - turn!.chest.a) * t
    const B = turn!.chest.b + (turn!.hip.b - turn!.chest.b) * t
    return { a: A * torsoLen, b: B * torsoLen }
  }
  function widenTurn(gy: number): number {
    if (size) {
      const tc = r0 + (torsoEnd - r0) * 0.35
      const tt = gy <= tc ? 0 : gy >= torsoEnd ? 1 : (gy - tc) / (torsoEnd - tc)
      return Math.min(2.2, Math.max(0.5, sizeHalf(gy, turn!.chest.a * torsoLen, turn!.hip.a * torsoLen, tt).cloth / torsoHalfG))
    }
    // as widen(): worn width is the body's plus ease; boxy cuts narrow below the armpits
    const { a: bodyA } = bodyAt(gy)
    return Math.min(1.6, Math.max(gy > sleeveBottom + 0.5 ? 0.8 : 1, (bodyA * 1.1 * fit.ease) / torsoHalfG))
  }

  // Legs: below the hips the cloth lies along each thigh to the knee, then hangs straight down
  // (gravity) from the knee. Standing this is where it hung anyway; walking, the hem rides up over
  // the lifted knee; sitting, it drapes over the lap instead of hanging in the air below the hips.
  // A thigh seen end-on looks short, so its real length is taken as at least this person's own
  // thigh length (learned while standing), or 0.82 × the torso (typical adult proportions) until
  // that is known. Each column follows the leg on its side, the middle both.
  const hipsSeen = visible(lm[LM.R_HIP]) && visible(lm[LM.L_HIP])
  const legOf = (hi: number, ki: number) => {
    if (!hipsSeen || !visible(lm[ki])) return null
    const H = lm[hi], K = lm[ki], tv = sub(K, H)
    if (dot(tv, down) <= 0) return null // a knee above the hip: not a pose we can drape
    return { H, K, tv, T: Math.max(len(tv), (body.thigh ?? 0.82) * torsoLen) }
  }
  const legs = [legOf(LM.R_HIP, LM.R_KNEE), legOf(LM.L_HIP, LM.L_KNEE)]
  const legShift = (leg: ReturnType<typeof legOf>, Lc: number): V => {
    if (!leg) return { x: 0, y: 0 }
    const along = Lc <= leg.T ? add(leg.H, mul(leg.tv, Lc / leg.T)) : add(leg.K, { x: 0, y: Lc - leg.T })
    return sub(along, add(leg.H, mul(down, Lc)))
  }
  const smooth01 = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t) }
  const drape = (legs[0] || legs[1]) ? (gy: number, u: number): V => {
    if (gy <= hipRow) return { x: 0, y: 0 }
    const Lc = (gy - hipRow) * s * lengthK
    const wL = smooth01(-0.3, 0.3, u) // u: -1 the person's right edge (image left), +1 their left
    const a = legShift(legs[0] ?? legs[1], Lc), b = legShift(legs[1] ?? legs[0], Lc)
    return add(mul(a, 1 - wL), mul(b, wL))
  } : null

  // Turning: the cloth's own left and right edges (garment px) between garment rows ya and yb, read
  // from the image's transparency: the run of cloth out from the centre line, which ends at a gap,
  // so flat-lay sleeves lying apart from the body don't count (an open front is crossed). Searched
  // near the torso columns, further out below the hips, where skirts flare.
  const am = turn ? clothAlpha(g) : null
  const tw = tR - tL
  function clothEdges(ya: number, yb: number, below: boolean): [number, number] | null {
    if (!am || tw <= 0) return null
    const m = below ? 0.75 : 0.25
    const lo = Math.max(0, Math.floor(((tL - m * tw) / g.w) * am.w))
    const hi = Math.min(am.w - 1, Math.ceil(((tR + m * tw) / g.w) * am.w))
    const ic = Math.min(hi, Math.max(lo, Math.round((cx / g.w) * am.w)))
    const gapMax = Math.max(1, Math.round(((0.03 * tw) / g.w) * am.w))
    const toJ = (y: number) => Math.min(am.h - 1, Math.max(0, Math.round((y / g.h) * am.h - 0.5)))
    let L = Infinity, R = -Infinity
    const scan = (j: number) => {
      const o = j * am.w
      for (const dir of [-1, 1]) {
        let last = -1, gap = 0
        for (let i = ic; dir < 0 ? i >= lo : i <= hi; i += dir) {
          if (am.a[o + i] > 127) { last = i; gap = 0 } else if (last >= 0 && ++gap > gapMax) break
        }
        if (last >= 0) { if (dir < 0) L = Math.min(L, last); else R = Math.max(R, last) }
      }
    }
    // (a pixel row either side too: a row exactly on an edge is half-transparent from scaling)
    const ja = Math.max(0, toJ(ya) - 1), jb = Math.min(am.h - 1, toJ(yb) + 1)
    for (let j = ja; j <= jb; j++) scan(j)
    // below a hem that ends above the image's bottom edge: look up to the hem
    for (let j = ja - 1; !(R > L) && j >= Math.max(0, ja - Math.ceil(0.15 * am.h)); j--) scan(j)
    return R > L ? [(L / am.w) * g.w, ((R + 1) / am.w) * g.w] : null
  }
  let lastEdges: [number, number] | null = null

  const src: V[][] = [], dst: V[][] = [], lit: number[][] = []
  const bSrc: V[][] = [], bDst: V[][] = [], bLit: number[][] = []
  const rowTorso: [number, number][] = []
  const drapeRows: V[][] = []
  for (let ri = 0; ri < rows.length; ri++) {
    const gy = rows[ri]
    // Above the armpits only the torso columns; lower down the full garment width (skirts flare).
    let [x0, x1] = sleeveBottom > 0 && gy <= sleeveBottom + 0.5 ? [tL, tR] : [0, g.w]
    const { c, axis } = frame(gy)
    const k = gy <= 0 ? 1 : turn ? widenTurn(gy) : widen(gy)
    const sRow: V[] = [], dRow: V[] = [], lRow: number[] = []
    const bsRow: V[] = [], bdRow: V[] = [], blRow: number[] = []
    const drRow: V[] = []
    // the row's half-width on the body, and the depth that goes with it
    const half = Math.max(cx - x0, x1 - cx)
    let A = half * s * k
    let B = A * 0.72
    if (turn) { const ba = bodyAt(gy); B = A * (ba.b / Math.max(1, ba.a)) }
    // Turning: below the armpits a row also holds the flat-lay sleeves (or empty space) beside the
    // garment's body. Size the wrap so the body's own edges land at the intended width; wrapping
    // the whole flat row instead pushed them ~1.4× too far out (a boxy, too-wide shirt).
    if (turn) {
      const tHalf = Math.max(cx - Math.max(x0, tL), Math.min(x1, tR) - cx)
      if (half > tHalf + 0.5) {
        const ba = B / A
        const g = Math.abs(wrapAt(tHalf / half, 1, ba, 0, false).x)
        if (g > 1e-3) { A = (tHalf * s * k) / g; B = A * ba }
      }
    }
    // ...and wrap only the cloth itself round the body, its edges on the body's sides (the side
    // seams). Wrapping the empty margin too put that margin on the sides: seen side-on, where the
    // sides are most of what shows, the cloth shrank to a strip down the chest (a dress covered
    // 61% of the torso on a walking side view). Each edge keeps the place it has from the front.
    let AL = A, AR = A, uL = half, uR = half
    // The edges right at the row, so the quads' straight sides follow a straight-sided skirt to the
    // seams. The hem row takes the cloth's widest reach over the band halfway up to the row above:
    // a curved hem's corners sit above the image's last row and were cut off. A row with no cloth
    // found keeps the row above's edges (a whole-width row among them skews the quads).
    const ya = ri === rows.length - 1 && ri > 0 ? (rows[ri - 1] + gy) / 2 : gy
    const edges: [number, number] | null = turn && x0 === 0 && x1 === g.w ? clothEdges(ya, gy, gy > hipRow) ?? lastEdges : null
    if (edges) {
      lastEdges = edges
      const eL = cx - edges[0], eR = edges[1] - cx
      if (eL > 0.125 * tw && eR > 0.125 * tw) {
        const ba = B / A
        AL = Math.abs(wrapAt(-Math.min(1, eL / half), A, B, 0, false).x)
        AR = Math.abs(wrapAt(Math.min(1, eR / half), A, B, 0, false).x)
        B = ((AL + AR) / 2) * ba
        x0 = edges[0]; x1 = edges[1]; uL = eL; uR = eR
      }
    }
    rowTorso.push([((Math.max(x0, tL) - x0) / (x1 - x0)) * cols, ((Math.min(x1, tR) - x0) / (x1 - x0)) * cols])
    for (let i = 0; i <= cols; i++) {
      const gx = x0 + ((x1 - x0) * i) / cols
      sRow.push({ x: gx, y: gy })
      const u = (gx - cx) / (gx < cx ? uL : uR)
      const dr = drape ? drape(gy, u) : { x: 0, y: 0 }
      drRow.push(dr)
      if (!turn) { dRow.push(add(add(c, mul(axis, (gx - cx) * s * k)), dr)); continue }
      // the front's image-left half is the person's right side; seen from behind, the back's
      // image-left half is their left side
      const f = wrapAt(u, u < 0 ? AL : AR, B, turn.yaw, false)
      dRow.push(add(add(c, mul(axis, f.x)), dr))
      lRow.push(f.lit)
      const bk = wrapAt(u, u < 0 ? AR : AL, B, turn.yaw, true)
      bsRow.push({ x: gx, y: gy })
      // ...so the back follows the legs mirrored, meeting the front at each side seam (the same leg
      // on both sides of a seam; otherwise a walking stride split the skirt open at the side)
      bdRow.push(add(add(c, mul(axis, bk.x)), drape ? drape(gy, -u) : dr))
      blRow.push(bk.lit)
    }
    src.push(sRow)
    dst.push(dRow)
    drapeRows.push(drRow)
    if (turn) { lit.push(lRow); bSrc.push(bsRow); bDst.push(bdRow); bLit.push(blRow) }
  }

  // Sleeves follow the arms: garment's left sleeve on the person's right arm (12, 14, 16).
  const sleeves: (Mesh & { front?: boolean })[] = []
  const seamDropCm = size && bodyCm.shoulder && size.shoulder ? Math.max(0, ((size.shoulder - 1) * bodyCm.shoulder) / 2) : 0
  let sleeveDrawn: number | null = null
  const arms: [SleeveAnchors | undefined, number, number, number, number][] = [
    [sl.left, LM.R_SH, LM.R_EL, LM.R_WR, -1],
    [sl.right, LM.L_SH, LM.L_EL, LM.L_WR, 1],
  ]
  const mode = fit.sleeves ?? 'auto'
  const detected = !!(sl.left || sl.right)
  for (const [sa0, iSh, iEl, iWr, outward] of arms) {
    if (mode === 'none' || !visible(lm[iSh])) continue
    let sa = sa0
    let synthetic = false
    if (!detected) {
      // The photo shows no sleeves (folded, hidden or sleeveless): make them from a patch of the
      // garment's own fabric, taken from the side of the chest where the cloth is plain.
      const x0 = (tL + 0.08 * (tR - tL)) / g.w, x1 = (tL + 0.3 * (tR - tL)) / g.w
      const y0 = Math.min(0.32, a.shoulderY + 0.18), y1 = Math.min(0.62, y0 + 0.28)
      sa = { rootX: (x0 + x1) / 2, rootY: y0, tipX: (x0 + x1) / 2, tipY: y1, rootHalf: (x1 - x0) / 2, tipHalf: (x1 - x0) / 2, acrossX: 1, acrossY: 0 }
      synthetic = true
    }
    if (!sa) continue
    const rootC = { x: sa.rootX * g.w, y: sa.rootY * g.h }
    const tipC = { x: sa.tipX * g.w, y: sa.tipY * g.h }
    const across = { x: sa.acrossX, y: sa.acrossY }
    let sleeveLen = len(sub(tipC, rootC)) * s
    // Body path: shoulder seam → elbow → wrist (falls back to hanging straight down).
    const shoulder = add(lm[iSh], mul(down, 0.02 * torsoLen)) // the sleeve starts at the shoulder point
    const elbow = visible(lm[iEl]) ? lm[iEl] : add(lm[iSh], add(mul(down, 0.62 * torsoLen), mul(shAxis, outward * 0.15 * torsoLen)))
    const wrist = visible(lm[iWr]) ? lm[iWr] : add(elbow, sub(elbow, lm[iSh]))
    const upper = len(sub(elbow, shoulder))
    if (synthetic || mode === 'short' || mode === 'long') {
      const forearm = len(sub(wrist, elbow))
      sleeveLen = mode === 'long' ? upper + forearm * 0.95 : upper * 0.6
    }
    // Size-aware: a wider shoulder drops the seam down the arm; the sleeve is this size's length.
    let d0 = 0
    if (size && ppc && mode === 'auto') {
      d0 = seamDropCm * ppc
      if (size.sleeveCm) sleeveLen = size.sleeveCm * ppc
      sleeveDrawn = sleeveLen / ppc
    }
    const along = (d: number): { p: V; dir: V } => {
      if (d <= upper) return { p: lerp(shoulder, elbow, d / upper), dir: unit(sub(elbow, shoulder)) }
      const fore = len(sub(wrist, elbow))
      return { p: lerp(elbow, wrist, Math.min(1, (d - upper) / fore)), dir: unit(sub(wrist, elbow)) }
    }
    // On the body a sleeve is as wide as the arm plus ease (~0.34 × torso at the armpit),
    // tapering toward the cuff; the flat-lay widths only set the taper.
    // Never narrower than the shopper's own arm (with their own sleeve on) plus a little ease, so
    // their sleeve doesn't poke out at the edges.
    const ownArm = iSh === LM.R_SH ? body.armR : body.armL
    const rootW = Math.max((synthetic ? 0.3 : 0.32) * torsoLen * widthEase, ownArm ? Math.min(0.55 * torsoLen, ownArm * 1.12) : 0)
    const taper = Math.min(1.1, Math.max(0.6, sa.tipHalf / Math.max(1e-3, sa.rootHalf)))
    const cuffW = rootW * Math.min(1, taper) * (sleeveLen > upper ? 0.8 : 0.95)
    const steps = 6
    const sSrc: V[][] = [], sDst: V[][] = []
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const c = lerp(rootC, tipC, t)
      const halfG = (sa.rootHalf + (sa.tipHalf - sa.rootHalf) * t) * g.w
      const width = rootW + (cuffW - rootW) * t
      const { p, dir } = along(d0 + t * sleeveLen)
      const n = perp(dir) // same rotation sense as the garment's own "across" vector
      sSrc.push([add(c, mul(across, halfG)), add(c, mul(across, -halfG))])
      sDst.push([add(p, mul(n, width / 2)), add(p, mul(n, -width / 2))])
    }
    // Transpose to rows (along the sleeve) × columns (across)
    // A sleeve goes in front of the body only when that hand is in front of the torso (arms
    // crossed or reaching across); otherwise the torso is drawn over its root, hiding the seam.
    const hipL = Math.min(hipA.x, hipB.x), hipR = Math.max(hipA.x, hipB.x)
    let front = visible(lm[iWr]) && lm[iWr].x > hipL && lm[iWr].x < hipR && lm[iWr].y > shMid.y
    if (turn) {
      const sy = Math.sin(turn.yaw)
      // outward = +1 is the person's left arm; it is the near one when they turn to their right
      if (Math.abs(sy) > 0.45) front = outward > 0 ? sy < 0 : sy > 0
      if (Math.abs(turn.yaw) > Math.PI * 0.62) front = false // back to the camera: sleeves under the back panel's seam
    }
    sleeves.push({ src: sSrc, dst: sDst, front })
  }

  const hands = [15, 16, 17, 18, 19, 20, 21, 22].filter((i) => visible(lm[i])).map((i) => ({ x: lm[i].x, y: lm[i].y }))
  let sizeDrawn: SizeDrawn | undefined
  if (size) {
    const rowT = rows.map(tOf)
    // the cloth's half-width on screen at t, read back from the mesh itself
    const clothAt = (t: number) => {
      let i = 0
      while (i < rowT.length - 2 && rowT[i + 1] < t) i++
      const f = Math.max(0, Math.min(1, (t - rowT[i]) / Math.max(1e-6, rowT[i + 1] - rowT[i])))
      const across = perp(down) // straight across the body, whichever way it leans
      const at = (r: V[], c: number) => { const k = Math.min(r.length - 2, Math.floor(c)); return lerp(r[k], r[k + 1], c - k) }
      const span = (j: number) => {
        const xs = [at(dst[j], rowTorso[j][0]), at(dst[j], rowTorso[j][1])].map((p) => p.x * across.x + p.y * across.y)
        return Math.abs(xs[1] - xs[0]) / 2
      }
      return span(i) + (span(i + 1) - span(i)) * f
    }
    const centreAt = (t: number): V => {
      let i = 0
      while (i < rowT.length - 2 && rowT[i + 1] < t) i++
      const f = Math.max(0, Math.min(1, (t - rowT[i]) / Math.max(1e-6, rowT[i + 1] - rowT[i])))
      const m = (r: V[]) => mid(r[0], r[r.length - 1])
      return lerp(m(dst[i]), m(dst[i + 1]), f)
    }
    const bodyHalfAt = (t: number): number | null => {
      const ch = turn ? turn.chest.a * torsoLen : body.chest, hp = turn ? turn.hip.a * torsoLen : body.hip
      if (!ch && !hp) return null
      const gy = r0 + t * (hipRow - r0)
      const tc = r0 + (torsoEnd - r0) * 0.35
      const tt = gy <= tc ? 0 : gy >= torsoEnd ? 1 : (gy - tc) / (torsoEnd - tc)
      return sizeHalf(gy, (ch ?? hp)!, (hp ?? ch)!, tt).body
    }
    const level = (t: number) => ({ cloth: clothAt(t), body: bodyHalfAt(t), at: centreAt(t) })
    const hemRow = dst[dst.length - 1]
    const hemMid = mid(hemRow[0], hemRow[hemRow.length - 1])
    sizeDrawn = {
      shape: size, rowT, rowTorso, ppc, cues,
      levels: { chest: level(0.35), waist: level(0.68), hip: level(1) },
      hemCm: ppc && hipRow < hem ? len(sub(hemMid, shoulderCentre)) / ppc : null,
      sleeveCm: sleeveDrawn, seamDropCm,
    }
  }
  return {
    size: sizeDrawn,
    torso: turn ? { src, dst, lit } : { src, dst }, sleeves, firstFreeRow: firstFreeRow < 0 ? rows.length : firstFreeRow, torsoLen, hands, drape: drape ? drapeRows : undefined,
    back: turn ? { src: bSrc, dst: bDst, lit: bLit } : undefined,
    away: turn ? Math.abs(turn.yaw) > Math.PI * 0.62 : false,
    yaw: turn?.yaw,
  }
}

/**
 * Verlet cloth for the free rows below the hips. Each frame the rig gives a target shape;
 * free particles keep their momentum, fall a little under gravity, spring back toward the
 * target, keep their spacing, and are pushed out of the way by the hands.
 */
export class ClothSim {
  private cur: V[][] | null = null
  private prev: V[][] | null = null
  private key = ''
  private drape: V[][] | null = null

  reset() { this.cur = this.prev = null; this.drape = null }

  step(rig: Rig, dt: number): Mesh {
    const target = rig.torso.dst
    const key = `${target.length}x${target[0].length}`
    if (!this.cur || this.key !== key) {
      this.cur = target.map((r) => r.map((p) => ({ ...p })))
      this.prev = target.map((r) => r.map((p) => ({ ...p })))
      this.key = key
    }
    const cur = this.cur, prev = this.prev!
    // The legs carry the cloth that lies on them: move it with the thigh and knee directly (no
    // spring lag, no added swing), then simulate the rest as before.
    const dr = rig.drape, pd = this.drape
    if (dr && pd && pd.length === dr.length) {
      for (let r = rig.firstFreeRow; r < cur.length; r++) {
        for (let c = 0; c < cur[r].length; c++) {
          const mx = dr[r][c].x - pd[r][c].x, my = dr[r][c].y - pd[r][c].y
          cur[r][c] = { x: cur[r][c].x + mx, y: cur[r][c].y + my }
          prev[r][c] = { x: prev[r][c].x + mx, y: prev[r][c].y + my }
        }
      }
    }
    this.drape = dr ?? null
    const L = rig.torsoLen
    const f = rig.firstFreeRow
    const g = 2.2 * L // gravity in px/s² scaled to body size
    // spring back to the body; a loose size hangs off the body and swings more
    const loose = rig.size?.shape.loose ?? 0
    const k = Math.min(1, (dt * 9) / (1 + 1.5 * loose))
    const R = 0.11 * L // hand radius
    const t2 = dt * dt

    for (let r = 0; r < cur.length; r++) {
      for (let c = 0; c < cur[r].length; c++) {
        if (r < f) { prev[r][c] = cur[r][c]; cur[r][c] = { ...target[r][c] }; continue }
        const p = cur[r][c], q = prev[r][c]
        const vx = (p.x - q.x) * 0.9, vy = (p.y - q.y) * 0.9
        prev[r][c] = { ...p }
        let nx = p.x + vx, ny = p.y + vy + g * t2 * (r - f + 1) * 0.35
        nx += (target[r][c].x - nx) * k
        ny += (target[r][c].y - ny) * k
        for (const h of rig.hands) {
          const dx = nx - h.x, dy = ny - h.y, d = Math.hypot(dx, dy)
          if (d < R && d > 1e-3) { nx = h.x + (dx / d) * R; ny = h.y + (dy / d) * R }
        }
        cur[r][c] = { x: nx, y: ny }
      }
    }
    // Keep vertical spacing close to the target's, so the fabric neither stretches nor bunches.
    for (let it = 0; it < 2; it++) {
      for (let r = Math.max(1, f); r < cur.length; r++) {
        for (let c = 0; c < cur[r].length; c++) {
          const a = cur[r - 1][c], b = cur[r][c]
          const rest = len(sub(target[r][c], target[r - 1][c]))
          const d = sub(b, a), dl = len(d)
          const fix = mul(d, (dl - rest) / dl)
          if (r - 1 < f) cur[r][c] = sub(b, fix)
          else { cur[r - 1][c] = add(a, mul(fix, 0.5)); cur[r][c] = sub(b, mul(fix, 0.5)) }
        }
      }
    }
    // ...and the sideways spacing too, so the hem doesn't stretch or bunch as the legs move apart
    for (let r = f; r < cur.length; r++) {
      for (let c = 1; c < cur[r].length; c++) {
        const a = cur[r][c - 1], b = cur[r][c]
        const rest = len(sub(target[r][c], target[r][c - 1]))
        const d = sub(b, a), dl = len(d)
        const fix = mul(d, (0.5 * (dl - rest)) / dl)
        cur[r][c - 1] = add(a, mul(fix, 0.5)); cur[r][c] = sub(b, mul(fix, 0.5))
      }
    }
    // Collisions last, so nothing above can pull cloth back inside a hand.
    for (let r = f; r < cur.length; r++) {
      for (let c = 0; c < cur[r].length; c++) {
        for (const h of rig.hands) {
          const p = cur[r][c], dx = p.x - h.x, dy = p.y - h.y, d = Math.hypot(dx, dy)
          if (d < R && d > 1e-3) cur[r][c] = { x: h.x + (dx / d) * R, y: h.y + (dy / d) * R }
        }
      }
    }
    return { src: rig.torso.src, dst: cur.map((r) => r.map((p) => ({ ...p }))), lit: rig.torso.lit }
  }
}

/** Draw one source triangle onto a destination triangle with an affine transform. */
function drawTriangle(ctx: CanvasRenderingContext2D, img: CanvasImageSource, s: V[], d: V[]) {
  const [s0, s1, s2] = s, [d0, d1, d2] = d
  const den = (s1.x - s0.x) * (s2.y - s0.y) - (s2.x - s0.x) * (s1.y - s0.y)
  if (Math.abs(den) < 1e-6) return
  const a = ((d1.x - d0.x) * (s2.y - s0.y) - (d2.x - d0.x) * (s1.y - s0.y)) / den
  const b = ((d1.y - d0.y) * (s2.y - s0.y) - (d2.y - d0.y) * (s1.y - s0.y)) / den
  const c = ((d2.x - d0.x) * (s1.x - s0.x) - (d1.x - d0.x) * (s2.x - s0.x)) / den
  const dd = ((d2.y - d0.y) * (s1.x - s0.x) - (d1.y - d0.y) * (s2.x - s0.x)) / den
  const e = d0.x - a * s0.x - c * s0.y
  const f = d0.y - b * s0.x - dd * s0.y
  // Grow the clip triangle slightly so neighbouring triangles don't show seams.
  const cxm = (d0.x + d1.x + d2.x) / 3, cym = (d0.y + d1.y + d2.y) / 3
  const grow = (p: V) => { const v = sub(p, { x: cxm, y: cym }); const l = len(v); return add(p, mul(v, 1.6 / l)) }
  ctx.save()
  ctx.beginPath()
  const [g0, g1, g2] = [grow(d0), grow(d1), grow(d2)]
  ctx.moveTo(g0.x, g0.y); ctx.lineTo(g1.x, g1.y); ctx.lineTo(g2.x, g2.y); ctx.closePath()
  ctx.clip()
  ctx.setTransform(a, b, c, dd, e, f)
  ctx.drawImage(img, 0, 0)
  ctx.restore()
}

/** A quad is drawn only when all four corners face the camera (no folded-over fabric). */
export function quadVisible(mesh: Mesh, r: number, i: number): boolean {
  const L = mesh.lit
  if (!L) return true
  return L[r][i] > -0.02 && L[r][i + 1] > -0.02 && L[r + 1][i] > -0.02 && L[r + 1][i + 1] > -0.02
}

export function drawMesh(ctx: CanvasRenderingContext2D, img: CanvasImageSource, mesh: Mesh) {
  const { src, dst } = mesh
  for (let r = 0; r < src.length - 1; r++) {
    for (let i = 0; i < src[r].length - 1; i++) {
      if (!quadVisible(mesh, r, i)) continue
      const s00 = src[r][i], s01 = src[r][i + 1], s10 = src[r + 1][i], s11 = src[r + 1][i + 1]
      const d00 = dst[r][i], d01 = dst[r][i + 1], d10 = dst[r + 1][i], d11 = dst[r + 1][i + 1]
      drawTriangle(ctx, img, [s00, s01, s11], [d00, d01, d11])
      drawTriangle(ctx, img, [s00, s11, s10], [d00, d11, d10])
    }
  }
}

/** Kept for callers that only need the torso grid (tests, older code). */
export function buildMesh(lm: Pt[], g: Garment, fit: Fit = { ease: 1, length: 1 }, cols = 6): Mesh | null {
  return buildRig(lm, g, fit, cols)?.torso ?? null
}

/**
 * The garment's back when no back photo was given: its own fabric, row by row. Each row repeats a
 * narrow band from the same row of the front, between the side and the middle, so stripes, yokes
 * and a contrast hem sit at the same height on both panels and meet at the side seams. (A patch
 * from the chest, tiled, put a tee's stripe at the wrong height on a turned body.) The band keeps
 * clear of the middle, where a placket, buttons or print would be. When a back photo is given, it
 * is scaled onto the front's outline so both panels share one shape.
 */
export function backTexture(g: Garment, backPhoto?: CanvasImageSource): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = g.w; c.height = g.h
  const x = c.getContext('2d')!
  if (backPhoto) {
    x.drawImage(backPhoto, 0, 0, g.w, g.h)
  } else {
    const a = g.anchors
    const tL = (a.torsoLeft ?? (a.neckX - a.torsoWidth / 2)) * g.w
    const tR = (a.torsoRight ?? (a.neckX + a.torsoWidth / 2)) * g.w
    const pw = Math.max(6, Math.round(0.12 * (tR - tL)))
    const px = Math.round(tL + 0.15 * (tR - tL))
    // band + its mirror image, repeated across: rows stay where they are, edges don't show
    const tile = document.createElement('canvas')
    tile.width = pw * 2; tile.height = g.h
    const t = tile.getContext('2d')!
    t.drawImage(g.img, px, 0, pw, g.h, 0, 0, pw, g.h)
    t.save(); t.translate(pw * 2, 0); t.scale(-1, 1); t.drawImage(g.img, px, 0, pw, g.h, 0, 0, pw, g.h); t.restore()
    x.fillStyle = x.createPattern(tile, 'repeat-x')!
    x.fillRect(0, 0, g.w, g.h)
  }
  // keep the garment's outline
  x.globalCompositeOperation = 'destination-in'
  x.drawImage(g.img, 0, 0)
  return c
}
