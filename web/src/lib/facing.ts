/**
 * Which way the person is facing, and the shape of their torso, for the turn-aware Trial Room.
 *
 * yaw (radians, camera coordinates as seen by the camera, not mirrored):
 *   0 = facing the camera, +π/2 = turned to their own left (their front faces image right),
 *   ±π = back to the camera.
 *
 * - How far they've turned: the shoulders' on-screen span shrinks with |cos(yaw)| while the
 *   shoulder-to-hip length doesn't, so span / torso length against its front-facing value
 *   gives |cos(yaw)|. This is steadier than MediaPipe's depth guesses.
 * - Which way: the nearer shoulder in MediaPipe's 3D (world) landmarks, or, while the face is
 *   visible, which side of the shoulders the nose sits.
 * - Front or back: whether the face is visible (MediaPipe often keeps left/right labels as if
 *   the person still faced the camera, so the 2D order of the shoulders alone isn't enough).
 *
 * Torso shape: an ellipse per level (chest, hip) with half-width a (side to side) and half-depth b
 * (front to back), as fractions of the torso length. The person's outline width at that level is
 * 2·sqrt(a²cos²yaw + b²sin²yaw), so the front view measures a and side views measure b. In between,
 * the outline still pins the ellipse: whichever of a and b hasn't been measured is solved from it
 * (both scaled together if neither has). A still photo of someone turned 30–40° used to keep the
 * starting shape, which is broad (a = 0.47); on a slim shopper the cloth stood ~45% wider than
 * their body.
 */

import type { Pt } from './pose'

export type World = { x: number; y: number; z: number; visibility?: number }[]
export type Shape = { a: number; b: number } // fractions of torso length
export type Facing = { yaw: number; back: boolean; sure: boolean; chest: Shape; hip: Shape; spanRatio: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export class FacingTracker {
  private ref = 0.69          // front-facing shoulder-joint span / torso length (learned)
  private yaw = 0
  private chest: Shape = { a: 0.47, b: 0.34 }
  private hip: Shape = { a: 0.44, b: 0.35 }
  private seen = 0
  private aSeen = false       // a front view measured a
  private bSeen = false       // a side view measured b

  reset() { this.yaw = 0; this.seen = 0 }

  /** pts: 2D landmarks in pixels; world: MediaPipe world landmarks (metres) if available;
   *  outline: the person's half-widths (px) at chest and hip from segmentation, if known.
   *  still: a photo, the same picture every frame. */
  update(pts: Pt[], world?: World, outline: { chest?: number; hip?: number } = {}, still = false): Facing {
    const L = pts[11], R = pts[12], LH = pts[23], RH = pts[24]
    const shMid = { x: (L.x + R.x) / 2, y: (L.y + R.y) / 2 }
    const hips = LH && RH && LH.v > 0.3 && RH.v > 0.3 ? { x: (LH.x + RH.x) / 2, y: (LH.y + RH.y) / 2 } : null
    const torso = hips ? Math.hypot(hips.x - shMid.x, hips.y - shMid.y) : Math.hypot(L.x - R.x, L.y - R.y) / this.ref
    const span = Math.hypot(L.x - R.x, L.y - R.y)
    const ratio = span / Math.max(1, torso)

    const face = Math.max(pts[0]?.v ?? 0, pts[2]?.v ?? 0, pts[5]?.v ?? 0)
    // Learn the front-facing span while the face is clearly visible and the shoulders are wide.
    // A photo shows the same evidence every frame, so easing toward it only lagged: a front photo
    // read as turned 12-15° for seconds on a slow phone (and the cloth drew ~3% narrow meanwhile).
    if (face > 0.8 && ratio > this.ref * 0.9) this.ref = clamp(still ? ratio : 0.9 * this.ref + 0.1 * ratio, 0.5, 0.95)
    else if (face > 0.8 && ratio > this.ref) this.ref = Math.min(0.95, ratio)
    const c = clamp(ratio / this.ref, 0, 1)
    let turn = Math.acos(c) // 0..π/2: how far from square-on (front or back)

    // Side: nose offset (face visible) or the nearer shoulder in 3D.
    let side = Math.sign(this.yaw) || 1
    if (face > 0.6 && pts[0]) {
      const off = (pts[0].x - shMid.x) / Math.max(1, torso)
      if (Math.abs(off) > 0.04) side = Math.sign(off)
    } else if (world && world[11] && world[12]) {
      const dz = world[11].z - world[12].z
      if (Math.abs(dz) > 0.03) side = Math.sign(dz)
    }
    // Front or back.
    let back = Math.abs(this.yaw) > Math.PI / 2
    if (face > 0.6) back = false
    else if (face < 0.25 && turn < 1.2) back = true
    // With the face gone and shoulders wide, a back view; with the face gone and shoulders
    // narrow, keep the last guess (mid-turn).
    if (turn > 1.45) turn = Math.PI / 2
    const target = side * (back ? Math.PI - turn : turn)

    // Angular smoothing; snap on first frames.
    const d = wrap(target - this.yaw)
    this.yaw = this.seen < 3 ? target : wrap(this.yaw + d * 0.4)
    this.seen++

    // Torso shape from the outline: front views give a, side views give b.
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw)
    const frontOn = Math.abs(cy) > 0.94, sideOn = Math.abs(sy) > 0.94
    const learn = (s: Shape, half?: number) => {
      if (!half || torso < 20) return
      const w = half / torso
      if (frontOn) s.a = clamp(0.85 * s.a + 0.15 * w, 0.25, 0.8)
      else if (sideOn) s.b = clamp(0.85 * s.b + 0.15 * w, 0.18, 0.7)
      else if (this.aSeen && !this.bSeen) {
        // a is known from the front: the outline gives the depth
        const b2 = (w * w - s.a * s.a * cy * cy) / (sy * sy)
        if (b2 > 0) s.b = clamp(0.85 * s.b + 0.15 * Math.sqrt(b2), 0.18, 0.7)
      } else if (this.bSeen && !this.aSeen) {
        const a2 = (w * w - s.b * s.b * sy * sy) / (cy * cy)
        if (a2 > 0) s.a = clamp(0.85 * s.a + 0.15 * Math.sqrt(a2), 0.25, 0.8)
      } else if (!this.aSeen) {
        // neither measured: scale both, keeping their ratio
        const k = clamp(w / Math.max(1e-3, Math.sqrt(s.a * s.a * cy * cy + s.b * s.b * sy * sy)), 0.6, 1.6)
        const f = 0.85 + 0.15 * k
        s.a = clamp(s.a * f, 0.25, 0.8); s.b = clamp(s.b * f, 0.18, 0.7)
      }
    }
    learn(this.chest, outline.chest)
    learn(this.hip, outline.hip)
    if (outline.chest && torso >= 20) { if (frontOn) this.aSeen = true; else if (sideOn) this.bSeen = true }
    return { yaw: this.yaw, back: Math.abs(this.yaw) > Math.PI / 2, sure: face > 0.6 || turn > 0.3, chest: { ...this.chest }, hip: { ...this.hip }, spanRatio: this.ref }
  }
}

/** Facing direction from a whole-body photo (Body Scan 360): same rules, one frame. */
export function yawOf(pts: Pt[], world?: World): number {
  return new FacingTracker().update(pts, world).yaw
}
