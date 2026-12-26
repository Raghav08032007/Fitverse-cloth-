/**
 * Phase 6 · Complete Look: Makeup Mirror and Hair Colour, live in the browser.
 * Frames never leave the device.
 *
 * Makeup follows the MediaPipe Face Landmarker (478 points, Apache-2.0):
 *   lipstick   lip outline minus the mouth opening; the colour is changed in CIELAB, keeping the
 *              lip's own light and texture (lines, shine and shadows show through), then a
 *              finish: matte flattens shine, gloss adds a highlight where the lip already
 *              catches light
 *   kajal      along the lower lash line; eyeliner along the upper lash line, thin or winged
 *              (the wing follows the eye's own angle, lifted towards the brow)
 *   eyeshadow  the lid up to the crease, fading out; shimmer shades add a little light
 *   blush      a soft round of colour on the apples of the cheeks, fading on the far side
 *   bindi      between the brows, foreshortened as the head turns
 * Hair colour uses the hair class of the selfie multiclass segmenter's confidence mask (the
 * same model the Trial Room already runs): hair keeps its own light and strands, only the
 * colour moves. Full colour, highlights (streaks that move with the head) or ombré (fading in
 * below the ears). The model doesn't call dupattas, scarves or turbans hair (checked on 3
 * photos), so they are left alone.
 */

import type { Face } from './accessories'

type P = { x: number; y: number }
const sub = (a: P, b: P) => ({ x: a.x - b.x, y: a.y - b.y })
const add = (a: P, b: P) => ({ x: a.x + b.x, y: a.y + b.y })
const mul = (a: P, k: number) => ({ x: a.x * k, y: a.y * k })
const len = (a: P) => Math.hypot(a.x, a.y) || 1e-6
const unit = (a: P) => mul(a, 1 / len(a))
const lerp = (a: P, b: P, t: number) => add(a, mul(sub(b, a), t))
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
const smooth = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t) }

// ------------------------------------------------------------------ landmarks

export const LIPS_OUTER = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146]
export const LIPS_INNER = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]
// eyes, inner corner → outer corner (subject's right eye is on the image left)
const EYES = [
  { upper: [133, 173, 157, 158, 159, 160, 161, 246, 33], lower: [133, 155, 154, 153, 145, 144, 163, 7, 33], cheek: 50, ear: 234 },
  { upper: [362, 398, 384, 385, 386, 387, 388, 466, 263], lower: [362, 382, 381, 380, 374, 373, 390, 249, 263], cheek: 280, ear: 454 },
]

// ------------------------------------------------------------------ colour (sRGB ↔ CIELAB, D65)

const TO_LIN = new Float32Array(256)
for (let i = 0; i < 256; i++) { const c = i / 255; TO_LIN[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
const FROM_LIN = new Uint8ClampedArray(4096)
for (let i = 0; i < 4096; i++) { const c = i / 4095; FROM_LIN[i] = Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)) }
const toByte = (lin: number) => FROM_LIN[clamp(Math.round(lin * 4095), 0, 4095)]
// lightness from luminance, for per-pixel loops (L error < 0.3)
const Y_TO_L = new Float32Array(4096)
for (let i = 0; i < 4096; i++) { const y = i / 4095; Y_TO_L[i] = y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y }
const lightness = (r: number, g: number, b: number) => Y_TO_L[Math.min(4095, Math.round((0.2126 * TO_LIN[r] + 0.7152 * TO_LIN[g] + 0.0722 * TO_LIN[b]) * 4095))]
const fwd = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
const inv = (f: number) => { const c = f * f * f; return c > 0.008856 ? c : (f - 16 / 116) / 7.787 }

/** sRGB bytes → [L, a, b] */
export function rgbToLab(r: number, g: number, b: number): [number, number, number] {
  const R = TO_LIN[r], G = TO_LIN[g], B = TO_LIN[b]
  const x = fwd((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047)
  const y = fwd(0.2126 * R + 0.7152 * G + 0.0722 * B)
  const z = fwd((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/** sRGB bytes → L, a, b written into three arrays at index p (no allocation, for per-pixel loops) */
function rgbToLabInto(r: number, g: number, b: number, L: Float32Array, A: Float32Array, B: Float32Array, p: number) {
  const R = TO_LIN[r], G = TO_LIN[g], Bl = TO_LIN[b]
  const x = fwd((0.4124 * R + 0.3576 * G + 0.1805 * Bl) / 0.95047)
  const y = fwd(0.2126 * R + 0.7152 * G + 0.0722 * Bl)
  const z = fwd((0.0193 * R + 0.1192 * G + 0.9505 * Bl) / 1.08883)
  L[p] = 116 * y - 16; A[p] = 500 * (x - y); B[p] = 200 * (y - z)
}

/** [L, a, b] → sRGB bytes written into out[o..o+2] */
function labToRgb(L: number, A: number, Bv: number, out: Uint8ClampedArray, o: number) {
  const fy = (L + 16) / 116, fx = fy + A / 500, fz = fy - Bv / 200
  const X = inv(fx) * 0.95047, Y = inv(fy), Z = inv(fz) * 1.08883
  out[o] = toByte(3.2406 * X - 1.5372 * Y - 0.4986 * Z)
  out[o + 1] = toByte(-0.9689 * X + 1.8758 * Y + 0.0415 * Z)
  out[o + 2] = toByte(0.0557 * X - 0.204 * Y + 1.057 * Z)
}

export function hexLab(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return rgbToLab((n >> 16) & 255, (n >> 8) & 255, n & 255)
}

/** CIEDE76 colour difference, for tests and the report. */
export const deltaE = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])

// ------------------------------------------------------------------ settings

export type Swatch = { name: string; hex: string }
export type MakeupSettings = {
  lipstick?: Swatch | null
  finish: 'matte' | 'satin' | 'gloss'
  kajal: boolean
  liner: 'none' | 'thin' | 'winged'
  shadow?: Swatch | null
  blush?: Swatch | null
  bindi?: Swatch | null
  intensity: number // 0..1
}
export type HairSettings = { shade: string; hex: string; style: 'full' | 'highlights' | 'ombre'; strength: number }
export const NO_MAKEUP: MakeupSettings = { lipstick: null, finish: 'satin', kajal: false, liner: 'none', shadow: null, blush: null, bindi: null, intensity: 0.7 }
export const hasMakeup = (m: MakeupSettings | null | undefined) => !!m && !!(m.lipstick || m.kajal || m.liner !== 'none' || m.shadow || m.blush || m.bindi)

// Shades offered in the Trial Room (the Style page adds personal ones)
export const LIP_SHADES: Swatch[] = [
  { name: 'Rose nude', hex: '#c98f88' }, { name: 'Caramel nude', hex: '#a96c52' }, { name: 'Coral', hex: '#e0705a' },
  { name: 'Terracotta', hex: '#a44e36' }, { name: 'Classic red', hex: '#b8262f' }, { name: 'Brick red', hex: '#962b22' },
  { name: 'Berry', hex: '#86294a' }, { name: 'Plum', hex: '#5e2340' }, { name: 'Fuchsia', hex: '#b0186a' }, { name: 'Mauve', hex: '#a06473' },
]
export const SHADOW_SHADES: Swatch[] = [
  { name: 'Soft brown', hex: '#8a6a55' }, { name: 'Gold shimmer', hex: '#b8913f' }, { name: 'Bronze', hex: '#8a5a32' },
  { name: 'Silver shimmer', hex: '#a9adb3' }, { name: 'Plum', hex: '#5e3550' }, { name: 'Emerald', hex: '#1f6b52' }, { name: 'Navy', hex: '#26345e' },
]
export const BLUSH_SHADES: Swatch[] = [{ name: 'Peach', hex: '#e39a7d' }, { name: 'Rose', hex: '#d98a95' }, { name: 'Soft coral', hex: '#df8f80' }, { name: 'Berry', hex: '#b0596e' }]
export const BINDI_SHADES: Swatch[] = [{ name: 'Red', hex: '#b3121f' }, { name: 'Maroon', hex: '#6b0f1a' }, { name: 'Black', hex: '#141012' }]
export const HAIR_SHADES: Swatch[] = [
  { name: 'Soft black', hex: '#231d1b' }, { name: 'Blue black', hex: '#1a1c26' }, { name: 'Chocolate brown', hex: '#4a2e22' },
  { name: 'Mahogany', hex: '#5e2a1c' }, { name: 'Burgundy', hex: '#5c1628' }, { name: 'Plum', hex: '#4a2238' },
  { name: 'Copper', hex: '#9a4a22' }, { name: 'Golden brown', hex: '#7a5230' }, { name: 'Caramel', hex: '#a8743f' }, { name: 'Ash brown', hex: '#5a4a42' },
]

// ------------------------------------------------------------------ helpers

function sized(c: HTMLCanvasElement | null, w: number, h: number) {
  const out = c ?? document.createElement('canvas')
  if (out.width !== w || out.height !== h) { out.width = w; out.height = h }
  return out
}

function pathThrough(ctx: CanvasRenderingContext2D, pts: P[], close = true) {
  // a smooth curve through the points (midpoint quadratic splines)
  const n = pts.length
  if (!close) {
    ctx.moveTo(pts[0].x, pts[0].y)
    for (let i = 1; i < n - 1; i++) { const m = lerp(pts[i], pts[i + 1], 0.5); ctx.quadraticCurveTo(pts[i].x, pts[i].y, m.x, m.y) }
    ctx.lineTo(pts[n - 1].x, pts[n - 1].y)
    return
  }
  const m0 = lerp(pts[n - 1], pts[0], 0.5)
  ctx.moveTo(m0.x, m0.y)
  for (let i = 0; i < n; i++) { const m = lerp(pts[i], pts[(i + 1) % n], 0.5); ctx.quadraticCurveTo(pts[i].x, pts[i].y, m.x, m.y) }
  ctx.closePath()
}

function boxOf(pts: P[], pad: number, W: number, H: number) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y) }
  x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad))
  x1 = Math.min(W, Math.ceil(x1 + pad)); y1 = Math.min(H, Math.ceil(y1 + pad))
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) }
}

// ------------------------------------------------------------------ makeup

export class MakeupRenderer {
  private mask: HTMLCanvasElement | null = null
  private layer: HTMLCanvasElement | null = null
  private scratch: HTMLCanvasElement | null = null

  /**
   * Draw blurred strokes on a small canvas around pts, then blend it onto ctx. Blur filters on the
   * whole 720p stage cost ~20 ms per eye; on a crop of the eye they're nearly free.
   */
  private onLayer(ctx: CanvasRenderingContext2D, pts: P[], pad: number, op: GlobalCompositeOperation, alpha: number, draw: (x: CanvasRenderingContext2D) => void) {
    const b = boxOf(pts, pad, ctx.canvas.width, ctx.canvas.height)
    const c = (this.scratch = sized(this.scratch, b.w, b.h))
    const x = c.getContext('2d')!
    x.setTransform(1, 0, 0, 1, 0, 0)
    x.globalCompositeOperation = 'source-over'; x.globalAlpha = 1; x.filter = 'none'
    x.clearRect(0, 0, b.w, b.h)
    x.translate(-b.x, -b.y)
    draw(x)
    x.filter = 'none'
    ctx.save()
    ctx.globalCompositeOperation = op; ctx.globalAlpha = alpha
    ctx.drawImage(c, b.x, b.y)
    ctx.restore()
  }

  /** Draw the makeup onto ctx (which already holds the camera frame), in camera coordinates. */
  /** source (optional): the plain frame ctx holds, drawn 1:1; the lips are read from it, which
   *  avoids waiting on the GPU to copy the canvas back. */
  draw(ctx: CanvasRenderingContext2D, f: Face, m: MakeupSettings, source?: CanvasImageSource) {
    const k = clamp(m.intensity, 0, 1)
    if (k <= 0) return
    const W = ctx.canvas.width, H = ctx.canvas.height
    if (m.shadow) this.shadow(ctx, f, m.shadow, k)
    if (m.blush) this.blush(ctx, f, m.blush, k)
    if (m.kajal || m.liner !== 'none') this.eyes(ctx, f, m, k)
    if (m.lipstick) this.lips(ctx, f, m.lipstick, m.finish, k, W, H, source)
    if (m.bindi) this.bindi(ctx, f, m.bindi)
  }

  /** The lip region (outer outline minus the mouth opening), as a soft mask in box coordinates. */
  lipMask(f: Face, W: number, H: number) {
    const outer = LIPS_OUTER.map((i) => f.lm[i]), inner = LIPS_INNER.map((i) => f.lm[i])
    const lipH = len(sub(f.lm[17], f.lm[0]))
    const box = boxOf(outer, lipH * 0.25 + 2, W, H)
    const mc = (this.mask = sized(this.mask, box.w, box.h))
    const x = mc.getContext('2d', { willReadFrequently: true })!
    x.setTransform(1, 0, 0, 1, 0, 0)
    x.clearRect(0, 0, box.w, box.h)
    x.translate(-box.x, -box.y)
    x.filter = `blur(${Math.max(0.6, lipH * 0.045)}px)`
    x.fillStyle = '#fff'
    x.beginPath(); pathThrough(x, outer); x.fill()
    x.globalCompositeOperation = 'destination-out'
    x.beginPath(); pathThrough(x, inner); x.fill()
    x.globalCompositeOperation = 'source-over'
    x.filter = 'none'
    x.setTransform(1, 0, 0, 1, 0, 0)
    return { box, alpha: x.getImageData(0, 0, box.w, box.h).data }
  }

  private lipRead: HTMLCanvasElement | null = null
  private lips(ctx: CanvasRenderingContext2D, f: Face, shade: Swatch, finish: MakeupSettings['finish'], k: number, W: number, H: number, source?: CanvasImageSource) {
    const { box, alpha } = this.lipMask(f, W, H)
    let src: ImageData
    if (source) {
      const rc = (this.lipRead = sized(this.lipRead, box.w, box.h))
      const rx = rc.getContext('2d', { willReadFrequently: true })!
      rx.drawImage(source, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h)
      src = rx.getImageData(0, 0, box.w, box.h)
    } else src = ctx.getImageData(box.x, box.y, box.w, box.h)
    const d = src.data
    const n = box.w * box.h
    // the lip's own mean colour and light range
    const Ls = new Float32Array(n), As = new Float32Array(n), Bs = new Float32Array(n)
    let sw = 0, mL = 0, mA = 0, mB = 0, maxL = 0
    for (let i = 0; i < n; i++) {
      const a = alpha[i * 4 + 3] / 255
      if (a < 0.02) continue
      rgbToLabInto(d[i * 4], d[i * 4 + 1], d[i * 4 + 2], Ls, As, Bs, i)
      const L = Ls[i]
      sw += a; mL += L * a; mA += As[i] * a; mB += Bs[i] * a
      if (a > 0.5 && L > maxL) maxL = L
    }
    if (sw < 4) return
    mL /= sw; mA /= sw; mB /= sw
    const [tL, tA, tB] = hexLab(shade.hex)
    const shine = Math.max(mL + 6, maxL - 0.35 * (maxL - mL)) // where the lip already catches light
    const out = new ImageData(box.w, box.h)
    const o = out.data
    for (let i = 0; i < n; i++) {
      const a = alpha[i * 4 + 3] / 255
      if (a < 0.02) continue
      let L = Ls[i], A = As[i], B = Bs[i]
      // keep the lip's texture: each pixel's difference from the lip's mean rides on the shade
      const tex = L - mL
      let nL = tL + tex * (finish === 'matte' ? 0.55 : 0.85)
      let nA = tA + (A - mA) * 0.35, nB = tB + (B - mB) * 0.35
      if (finish === 'gloss' && L > shine) {
        const s = clamp((L - shine) / Math.max(4, maxL - shine), 0, 1)
        nL += s * 22; nA *= 1 - s * 0.5; nB *= 1 - s * 0.5
      }
      if (finish === 'satin' && L > shine) nL += clamp((L - shine) / Math.max(4, maxL - shine), 0, 1) * 8
      // darker shades go on a little sheerer at low intensity, like real lipstick
      L = L + (nL - L) * k; A = A + (nA - A) * k; B = B + (nB - B) * k
      labToRgb(clamp(L, 0, 100), A, B, o, i * 4)
      o[i * 4 + 3] = Math.round(a * 255)
    }
    const lc = (this.layer = sized(this.layer, box.w, box.h))
    lc.getContext('2d')!.putImageData(out, 0, 0)
    ctx.drawImage(lc, box.x, box.y)
  }

  private eyes(ctx: CanvasRenderingContext2D, f: Face, m: MakeupSettings, k: number) {
    for (const [e, eye] of EYES.entries()) {
      // the far eye hides as the head turns
      if ((e === 1 && f.yaw > 0.6) || (e === 0 && f.yaw < -0.6)) continue
      const up = eye.upper.map((i) => f.lm[i]), lo = eye.lower.map((i) => f.lm[i])
      const inner = up[0], outer = up[up.length - 1]
      const eyeW = len(sub(outer, inner))
      this.onLayer(ctx, [...up, ...lo], eyeW * 0.5, 'multiply', 1, (ctx) => {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'
      if (m.kajal) {
        ctx.filter = `blur(${Math.max(0.5, eyeW * 0.02)}px)`
        ctx.strokeStyle = `rgba(22,16,14,${0.78 * k})`
        ctx.lineWidth = Math.max(1.2, eyeW * 0.065)
        ctx.beginPath()
        // a touch inside the lower lash line, a little past the outer corner
        const pts = lo.map((p, i) => lerp(p, f.lm[eye.cheek], i === 0 || i === lo.length - 1 ? 0 : 0.01))
        pathThrough(ctx, [...pts, add(outer, mul(unit(sub(outer, inner)), eyeW * 0.06))], false)
        ctx.stroke()
      }
      if (m.liner !== 'none') {
        ctx.filter = `blur(${Math.max(0.4, eyeW * 0.012)}px)`
        ctx.fillStyle = `rgba(12,10,11,${0.9 * k})`
        // a band along the upper lash line, thickening towards the outer corner
        const lidUp = mul(f.up, 1)
        const top = up.map((p, i) => add(p, mul(lidUp, eyeW * (0.012 + 0.05 * (i / (up.length - 1)) ** 1.5))))
        const pts: P[] = [...up]
        if (m.liner === 'winged') {
          // the wing continues the lower lid's line out and up towards the end of the brow
          const along = unit(sub(outer, lerp(lo[lo.length - 3], lo[lo.length - 2], 0.5)))
          const dir = unit(add(along, mul(f.up, 0.55)))
          pts.push(add(outer, mul(dir, eyeW * 0.36)))
        }
        ctx.beginPath()
        ctx.moveTo(pts[0].x, pts[0].y)
        for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y)
        for (const p of [...top].reverse()) ctx.lineTo(p.x, p.y)
        ctx.closePath()
        ctx.fill()
      }
      })
    }
  }

  private shadow(ctx: CanvasRenderingContext2D, f: Face, shade: Swatch, k: number) {
    const shimmer = /shimmer|gold|silver|bronze/i.test(shade.name)
    for (const [e, eye] of EYES.entries()) {
      if ((e === 1 && f.yaw > 0.6) || (e === 0 && f.yaw < -0.6)) continue
      const up = eye.upper.map((i) => f.lm[i])
      const eyeW = len(sub(up[up.length - 1], up[0]))
      // the crease: above the lid, highest over the outer half of the eye
      const crease = up.map((p, i) => { const t = i / (up.length - 1); return add(p, mul(f.up, eyeW * (0.12 + 0.2 * Math.sin(Math.PI * (0.25 + 0.6 * t))))) })
      const mid = lerp(up[Math.floor(up.length / 2)], crease[Math.floor(up.length / 2)], 0.5)
      const lid = (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath()
        ctx.moveTo(up[0].x, up[0].y)
        for (const p of up.slice(1)) ctx.lineTo(p.x, p.y)
        for (const p of [...crease].reverse()) ctx.lineTo(p.x, p.y)
        ctx.closePath()
      }
      const pad = eyeW * 0.4
      this.onLayer(ctx, [...up, ...crease], pad, 'multiply', 0.6 * k, (ctx) => {
        ctx.filter = `blur(${eyeW * 0.09}px)`
        const g = ctx.createLinearGradient(up[4].x, up[4].y, crease[4].x, crease[4].y)
        g.addColorStop(0, shade.hex); g.addColorStop(1, shade.hex + '00')
        ctx.fillStyle = g
        lid(ctx); ctx.fill()
      })
      if (shimmer) {
        // a soft sheen in the middle of the lid
        this.onLayer(ctx, [...up, ...crease], pad, 'screen', 0.28 * k, (ctx) => {
          ctx.filter = `blur(${eyeW * 0.09}px)`
          const r = ctx.createRadialGradient(mid.x, mid.y, 0, mid.x, mid.y, eyeW * 0.3)
          r.addColorStop(0, shade.hex); r.addColorStop(1, shade.hex + '00')
          ctx.fillStyle = r
          lid(ctx); ctx.fill()
        })
      }
    }
  }

  private blush(ctx: CanvasRenderingContext2D, f: Face, shade: Swatch, k: number) {
    for (const [e, eye] of EYES.entries()) {
      // the cheek facing away fades as the head turns
      const away = e === 1 ? clamp(f.yaw / 0.7, 0, 1) : clamp(-f.yaw / 0.7, 0, 1)
      if (away > 0.95) continue
      const c = lerp(f.lm[eye.cheek], f.lm[eye.ear], 0.18)
      const r = f.faceW * 0.12
      ctx.save()
      ctx.translate(c.x, c.y)
      ctx.rotate(f.roll)
      ctx.scale(1.25 * (1 - away * 0.6), 0.85)
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
      g.addColorStop(0, shade.hex); g.addColorStop(0.55, shade.hex + '99'); g.addColorStop(1, shade.hex + '00')
      ctx.globalCompositeOperation = 'multiply'
      ctx.globalAlpha = 0.42 * k * (1 - away)
      ctx.fillStyle = g
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill()
      ctx.restore()
    }
  }

  /** Where the bindi goes: just above the point between the brows. */
  static bindiSpot(f: Face) {
    return add(f.lm[9], mul(f.up, f.faceH * 0.03))
  }

  private bindi(ctx: CanvasRenderingContext2D, f: Face, shade: Swatch) {
    const c = MakeupRenderer.bindiSpot(f)
    const r = f.faceW * 0.02
    ctx.save()
    ctx.translate(c.x, c.y)
    ctx.rotate(f.roll)
    ctx.scale(Math.max(0.3, Math.cos(f.yaw)), 1)
    ctx.shadowColor = 'rgba(0,0,0,0.3)'; ctx.shadowBlur = r * 0.5; ctx.shadowOffsetY = r * 0.15
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r)
    g.addColorStop(0, '#ffffff55'); g.addColorStop(0.25, shade.hex); g.addColorStop(1, shade.hex)
    ctx.fillStyle = g
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill()
    ctx.restore()
  }
}

// ------------------------------------------------------------------ hair colour

/** Where the face was in a frame: the hair mask for that frame follows the face from there. */
export type FaceAnchor = { x: number; y: number; s: number; roll: number }
export const anchorOf = (f: Face): FaceAnchor => ({ x: f.lm[168].x, y: f.lm[168].y, s: f.faceW, roll: f.roll })
/** anchor: the face in the frame the mask was made from (masks arrive a few frames late). */
export type HairMask = { data: Float32Array; w: number; h: number; anchor?: FaceAnchor | null }

/**
 * Maps a point in this frame to where it was in the mask's frame, following the face (move,
 * turn, nearer/farther): [a, b, c, d, e, f] with old = (a·x + b·y + c, d·x + e·y + f).
 */
function warpOf(mask: HairMask, face: Face | null): number[] {
  const o = mask.anchor
  if (!o || !face) return [1, 0, 0, 0, 1, 0]
  const n = anchorOf(face)
  const k = o.s / Math.max(1, n.s), th = o.roll - n.roll
  const a = k * Math.cos(th), b = -k * Math.sin(th), d = k * Math.sin(th), e = k * Math.cos(th)
  return [a, b, o.x - (a * n.x + b * n.y), d, e, o.y - (d * n.x + e * n.y)]
}
/** The inverse of warpOf's map: mask-frame point → this frame. */
function unwarp(m: number[], x: number, y: number) {
  const [a, b, c, d, e, f] = m, det = a * e - b * d || 1
  const X = x - c, Y = y - f
  return { x: (e * X - b * Y) / det, y: (-d * X + a * Y) / det }
}

/** Smooth 1-D value noise in 0..1 (fixed seed), for irregular highlight streaks. */
function noise1(x: number) {
  const i = Math.floor(x), f = x - i
  // exact 32-bit integer hash, identical in the shader (sin-based hashes differ between GPUs)
  const h = (n: number) => {
    let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b)
    x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16
    return (x >>> 0) / 4294967296
  }
  const u = f * f * (3 - 2 * f)
  return h(i) * (1 - u) + h(i + 1) * u
}

type HairUniforms = {
  t: [number, number, number]; tC: number; k: number; mL: number; baseL: number; contrast: number; lo: number; hi: number
  lift: number; hk: number; style: number; origin: P; across: P; down: P; unitLen: number; warp: number[]
}

const HAIR_VS = `#version 300 es
in vec2 aPos;
out vec2 vUV;
void main() { vUV = vec2((aPos.x + 1.0) * 0.5, (1.0 - aPos.y) * 0.5); gl_Position = vec4(aPos, 0.0, 1.0); }`

// The same maths as the CPU path below, per pixel at full resolution.
const HAIR_FS = `#version 300 es
precision highp float;
uniform sampler2D uFrame, uMask;
uniform vec4 uBox; uniform vec2 uSize;
uniform vec3 uT; uniform float uTC, uK, uML, uBaseL, uContrast, uLo, uHi, uLift, uHk, uUnit;
uniform int uStyle; uniform vec2 uOrigin, uAcross, uDown; uniform vec3 uWarpX, uWarpY;
in vec2 vUV; out vec4 o;
float sm(float e0, float e1, float x) { float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float h1(float n) { uint x = uint(int(n)) ^ 0x9e3779b9u; x *= 0x85ebca6bu; x ^= x >> 13u; x *= 0xc2b2ae35u; x ^= x >> 16u; return float(x) / 4294967296.0; }
float noise1(float x) { float i = floor(x), f = x - i; float u = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), u); }
vec3 toLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float fwd(float t) { return t > 0.008856 ? pow(t, 1.0 / 3.0) : 7.787 * t + 16.0 / 116.0; }
float inv(float f) { float c = f * f * f; return c > 0.008856 ? c : (f - 16.0 / 116.0) / 7.787; }
vec3 lab(vec3 rgb) {
  vec3 l = toLin(rgb);
  float x = fwd(dot(l, vec3(0.4124, 0.3576, 0.1805)) / 0.95047), y = fwd(dot(l, vec3(0.2126, 0.7152, 0.0722))), z = fwd(dot(l, vec3(0.0193, 0.1192, 0.9505)) / 1.08883);
  return vec3(116.0 * y - 16.0, 500.0 * (x - y), 200.0 * (y - z));
}
vec3 rgbOf(vec3 c) {
  float fy = (c.x + 16.0) / 116.0, fx = fy + c.y / 500.0, fz = fy - c.z / 200.0;
  float X = inv(fx) * 0.95047, Y = inv(fy), Z = inv(fz) * 1.08883;
  return toSrgb(vec3(3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z));
}
void main() {
  vec2 fp = uBox.xy + vUV * uBox.zw;
  vec2 uv = fp / uSize;
  vec2 mp = vec2(dot(uWarpX, vec3(fp, 1.0)), dot(uWarpY, vec3(fp, 1.0))) / uSize; // the mask follows the face
  float a = sm(0.3, 0.8, texture(uMask, mp).r);
  if (a < 0.01) { o = vec4(0.0); return; }
  vec3 P = lab(texture(uFrame, uv).rgb);
  if (a <= 0.95) a *= (1.0 - sm(uHi + 4.0, uHi + 18.0, P.x)) * (1.0 - sm(uLo - 4.0, uLo - 18.0, P.x));
  vec2 rel = fp - uOrigin;
  float u = dot(rel, uAcross) / uUnit, v = dot(rel, uDown) / uUnit;
  if (uStyle == 1) a *= sm(-3.0, 9.0, P.x - uML) * (0.35 + 0.65 * sm(0.3, 0.7, noise1(u * 6.0 + 0.3 * v)));
  else if (uStyle == 2) a *= sm(0.75, 1.9, v);
  if (a < 0.01) { o = vec4(0.0); return; }
  float nL = clamp(uBaseL + uLift + (P.x - uML) * uContrast, 2.0, 96.0);
  float ck = (nL <= uT.x ? clamp(pow((nL + 2.0) / (uT.x + 2.0), 1.5), 0.2, 1.0) : 1.0 - 0.55 * clamp((nL - uT.x) / 35.0, 0.0, 1.0)) * uHk;
  vec2 nAB = uTC > 1.0 ? uT.yz * ck : P.yz * 0.3;
  // premultiplied: a straight-alpha WebGL canvas drawn onto a GPU 2D canvas came out too bright
  o = vec4(rgbOf(vec3(P.x + (nL - P.x) * uK, P.yz + (nAB - P.yz) * uK)) * a, a);
}`

/** Hair recolouring on the GPU. create() returns null where WebGL2 isn't available. */
class HairGL {
  private maskBytes: Uint8Array | null = null
  private lastMask: HairMask | null = null
  private loc: Record<string, WebGLUniformLocation | null> = {}
  readonly canvas: HTMLCanvasElement
  private gl: WebGL2RenderingContext
  private prog: WebGLProgram
  private frameTex: WebGLTexture
  private maskTex: WebGLTexture
  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, prog: WebGLProgram, frameTex: WebGLTexture, maskTex: WebGLTexture) {
    this.canvas = canvas; this.gl = gl; this.prog = prog; this.frameTex = frameTex; this.maskTex = maskTex
    for (const n of ['uFrame', 'uMask', 'uBox', 'uSize', 'uT', 'uTC', 'uK', 'uML', 'uBaseL', 'uContrast', 'uLo', 'uHi', 'uLift', 'uHk', 'uUnit', 'uStyle', 'uOrigin', 'uAcross', 'uDown', 'uWarpX', 'uWarpY']) this.loc[n] = gl.getUniformLocation(prog, n)
  }

  static create(): HairGL | null {
    try {
      const canvas = document.createElement('canvas')
      const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false })
      if (!gl) return null
      const sh = (type: number, src: string) => {
        const x = gl.createShader(type)!
        gl.shaderSource(x, src); gl.compileShader(x)
        if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) ?? 'shader')
        return x
      }
      const prog = gl.createProgram()!
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, HAIR_VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, HAIR_FS))
      gl.linkProgram(prog)
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
      gl.useProgram(prog)
      const buf = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buf)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
      const pos = gl.getAttribLocation(prog, 'aPos')
      gl.enableVertexAttribArray(pos); gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0)
      const tex = () => {
        const t = gl.createTexture()!
        gl.bindTexture(gl.TEXTURE_2D, t)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
        return t
      }
      return new HairGL(canvas, gl, prog, tex(), tex())
    } catch {
      return null
    }
  }

  /** Recolour the box of frame; returns the canvas holding the hair layer (box-sized), or null if WebGL failed. */
  render(frame: TexImageSource, W: number, H: number, mask: HairMask, b: { bx: number; by: number; bw: number; bh: number }, u: HairUniforms) {
    const gl = this.gl
    if (gl.isContextLost()) return null
    // full resolution, up to ~1.2 MP
    const k = Math.min(1, Math.sqrt(1_200_000 / (b.bw * b.bh)))
    const w = Math.max(1, Math.round(b.bw * k)), h = Math.max(1, Math.round(b.bh * k))
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h }
    gl.viewport(0, 0, w, h)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.frameTex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame)
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.maskTex)
    if (mask !== this.lastMask) {
      // a new mask (a few times a second): 0..1 floats → bytes
      const n = mask.w * mask.h
      if (!this.maskBytes || this.maskBytes.length !== n) this.maskBytes = new Uint8Array(n)
      for (let i = 0; i < n; i++) this.maskBytes[i] = mask.data[i] * 255
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, mask.w, mask.h, 0, gl.RED, gl.UNSIGNED_BYTE, this.maskBytes)
      this.lastMask = mask
    }
    const L = this.loc
    gl.useProgram(this.prog)
    gl.uniform1i(L.uFrame, 0); gl.uniform1i(L.uMask, 1)
    gl.uniform4f(L.uBox, b.bx, b.by, b.bw, b.bh); gl.uniform2f(L.uSize, W, H)
    gl.uniform3f(L.uT, u.t[0], u.t[1], u.t[2])
    gl.uniform1f(L.uTC, u.tC); gl.uniform1f(L.uK, u.k); gl.uniform1f(L.uML, u.mL); gl.uniform1f(L.uBaseL, u.baseL)
    gl.uniform1f(L.uContrast, u.contrast); gl.uniform1f(L.uLo, u.lo); gl.uniform1f(L.uHi, u.hi)
    gl.uniform1f(L.uLift, u.lift); gl.uniform1f(L.uHk, u.hk); gl.uniform1f(L.uUnit, u.unitLen); gl.uniform1i(L.uStyle, u.style)
    gl.uniform3f(L.uWarpX, u.warp[0], u.warp[1], u.warp[2]); gl.uniform3f(L.uWarpY, u.warp[3], u.warp[4], u.warp[5])
    gl.uniform2f(L.uOrigin, u.origin.x, u.origin.y); gl.uniform2f(L.uAcross, u.across.x, u.across.y); gl.uniform2f(L.uDown, u.down.x, u.down.y)
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    return this.canvas
  }
}

export class HairColourer {
  private layer: HTMLCanvasElement | null = null
  private read: HTMLCanvasElement | null = null
  // per-frame colour change for each 5-bit RGB bin (the new colour depends only on the old one)
  private delta = new Int16Array(32768 * 3)
  private filled = new Uint32Array(32768)
  private stamp = 0
  private one = new Uint8ClampedArray(4)
  private lab3 = [new Float32Array(1), new Float32Array(1), new Float32Array(1)]
  private box = { x: 0, y: 0, w: 0, h: 0 }
  private gl: HairGL | null | undefined = undefined
  private stats: { mL: number; lo: number; hi: number } | null = null
  private statsMask: HairMask | null = null
  private frameNo = 0
  private cpuBudget = 200000
  /** Turn the GPU path off (tests compare both paths); budget: pixels worked on per frame. */
  cpuOnly(budget = 200000) { this.gl = null; this.cpuBudget = budget; return this }

  /**
   * Read the hair's box from the frame at up to `budget` pixels: soft alpha from the mask and each
   * pixel's lightness, the hair's mean lightness, and its 5th–95th percentile range. Edge pixels
   * far outside that range are background showing between flyaway strands (grey wall behind
   * black hair, dark room behind blonde hair) and fade out, so the background isn't dyed.
   */
  private measure(ctx: CanvasRenderingContext2D, mask: HairMask, warp: number[], bx: number, by: number, bw: number, bh: number, budget: number, source?: CanvasImageSource) {
    const W = ctx.canvas.width, H = ctx.canvas.height
    const sx = W / mask.w, sy = H / mask.h
    const scale = Math.min(1, Math.sqrt(budget / (bw * bh)))
    const w = Math.max(1, Math.round(bw * scale)), h = Math.max(1, Math.round(bh * scale))
    const rc = (this.read = sized(this.read, w, h))
    const rx = rc.getContext('2d', { willReadFrequently: true })!
    rx.drawImage(source ?? ctx.canvas, bx, by, bw, bh, 0, 0, w, h)
    const d = rx.getImageData(0, 0, w, h).data
    const n = w * h
    const alpha = new Float32Array(n)
    const L = new Float32Array(n)
    let sw = 0, mL = 0
    const [wa, wb, wc, wd, we, wf] = warp
    for (let j = 0; j < h; j++) {
      const py = by + (j + 0.5) / scale
      for (let i = 0; i < w; i++) {
        const px = bx + (i + 0.5) / scale
        const mx = (wa * px + wb * py + wc) / sx - 0.5, my = (wd * px + we * py + wf) / sy - 0.5
        const iy = clamp(Math.floor(my), 0, mask.h - 2), fy = clamp(my - iy, 0, 1)
        const ix = clamp(Math.floor(mx), 0, mask.w - 2), fx = clamp(mx - ix, 0, 1)
        const q = iy * mask.w + ix
        const c = (mask.data[q] * (1 - fx) + mask.data[q + 1] * fx) * (1 - fy) + (mask.data[q + mask.w] * (1 - fx) + mask.data[q + mask.w + 1] * fx) * fy
        const a = smooth(0.3, 0.8, c)
        const p = j * w + i
        alpha[p] = a
        if (a < 0.01) continue
        L[p] = lightness(d[p * 4], d[p * 4 + 1], d[p * 4 + 2])
        if (a > 0.6) { sw++; mL += L[p] }
      }
    }
    if (sw < 20) return null
    mL /= sw
    // 5th and 95th percentile from a histogram (0.5 L steps)
    const hist = new Uint32Array(201)
    let cn = 0
    for (let p = 0; p < n; p++) if (alpha[p] > 0.9) { hist[clamp(Math.round(L[p] * 2), 0, 200)]++; cn++ }
    const pct = (q: number) => { let acc = 0; for (let b = 0; b <= 200; b++) { acc += hist[b]; if (acc > cn * q) return b / 2 } return 100 }
    const lo = cn > 30 ? pct(0.05) : 0
    const hi = cn > 30 ? pct(0.95) : 100
    return { w, h, scale, d, alpha, L, mL, lo, hi }
  }

  /** The recoloured hair of the last frame, for drawing hair back over earrings. */
  get last() { return this.layer && this.box.w ? { canvas: this.layer as HTMLCanvasElement | OffscreenCanvas, ...this.box } : null }

  /**
   * Recolour the hair in ctx (which holds the camera frame). mask: hair confidence 0..1 from the
   * segmenter (any size). face: for highlights and ombré that move with the head. source: the
   * camera frame or photo that ctx holds, drawn 1:1 (optional; reading it instead of the 2D canvas
   * avoids copying the canvas back from the GPU every frame).
   */
  draw(ctx: CanvasRenderingContext2D, mask: HairMask, s: HairSettings, face: Face | null, source?: TexImageSource & CanvasImageSource): void {
    const W = ctx.canvas.width, H = ctx.canvas.height
    this.box.w = 0
    // bounding box of the hair in frame pixels
    let x0 = mask.w, y0 = mask.h, x1 = -1, y1 = -1
    for (let y = 0; y < mask.h; y++) for (let x = 0; x < mask.w; x++) {
      if (mask.data[y * mask.w + x] > 0.3) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    }
    if (x1 < 0) return
    const sx = W / mask.w, sy = H / mask.h
    // the box in the mask's frame, then where it is now (the head may have moved since)
    const warp = warpOf(mask, face)
    const corners = [[x0 - 1, y0 - 1], [x1 + 2, y0 - 1], [x0 - 1, y1 + 2], [x1 + 2, y1 + 2]].map(([x, y]) => unwarp(warp, x * sx, y * sy))
    const bx = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.x)))), by = Math.max(0, Math.floor(Math.min(...corners.map((p) => p.y))))
    const bw = Math.min(W, Math.ceil(Math.max(...corners.map((p) => p.x)))) - bx, bh = Math.min(H, Math.ceil(Math.max(...corners.map((p) => p.y)))) - by
    if (bw < 4 || bh < 4) return
    const [tL, tA, tB] = hexLab(s.hex)
    const tC = Math.hypot(tA, tB)
    const k = clamp(s.strength, 0, 1)
    // head frame for streaks and ombré
    const across = face ? unit(sub(face.lm[454], face.lm[234])) : { x: 1, y: 0 }
    const down = face ? mul(face.up, -1) : { x: 0, y: 1 }
    const origin = face ? face.lm[10] : { x: bx + bw / 2, y: by }
    const unitLen = face ? face.faceH : bh * 0.5
    const lift = s.style === 'highlights' ? 18 : s.style === 'ombre' ? 6 : 0, hk = s.style === 'highlights' ? 0.8 : 1

    // On the GPU (WebGL2) at full resolution: ~1 ms instead of ~40 ms on the CPU. The hair's
    // lightness statistics come from a small CPU sample, refreshed every few frames.
    if (this.gl === undefined) this.gl = HairGL.create()
    if (this.gl) {
      if (!this.stats || this.frameNo++ % 4 === 0 || mask !== this.statsMask) {
        const m = this.measure(ctx, mask, warp, bx, by, bw, bh, 24000, source)
        this.statsMask = mask
        if (m) this.stats = { mL: m.mL, lo: m.lo, hi: m.hi }
      }
      if (!this.stats) return
      const { mL, lo, hi } = this.stats
      const baseL = mL + (tL - mL) * (tL > mL ? 0.55 : 0.9)
      const contrast = clamp((baseL + 6) / (mL + 6), 0.4, 1.25)
      const out = this.gl.render(source ?? ctx.canvas, W, H, mask, { bx, by, bw, bh }, {
        t: [tL, tA, tB], tC, k, mL, baseL, contrast, lo, hi, lift, hk,
        style: s.style === 'highlights' ? 1 : s.style === 'ombre' ? 2 : 0, origin, across, down, unitLen, warp,
      })
      if (!out) { this.gl = null; return this.draw(ctx, mask, s, face, source) }
      this.layer = out
      this.box = { x: bx, y: by, w: bw, h: bh }
      ctx.drawImage(out, 0, 0, out.width, out.height, bx, by, bw, bh)
      return
    }

    // On the CPU: work at up to ~200k pixels for speed; drawn back scaled
    const m = this.measure(ctx, mask, warp, bx, by, bw, bh, this.cpuBudget)
    if (!m) return
    const { w, h, scale, d, alpha, L, mL, lo, hi } = m
    const n = w * h
    for (let p = 0; p < n; p++) {
      if (alpha[p] < 0.01 || alpha[p] > 0.95) continue
      alpha[p] *= (1 - smooth(hi + 4, hi + 18, L[p])) * (1 - smooth(lo - 4, lo - 18, L[p]))
    }
    // Dye can lift dark hair only so far: the new mean lightness moves part of the way to the
    // shade. Going darker, the strands' light-dark variation shrinks with the lightness, as on
    // real dyed hair (otherwise blonde turned burgundy shows pink highlights).
    const baseL = mL + (tL - mL) * (tL > mL ? 0.55 : 0.9)
    const contrast = clamp((baseL + 6) / (mL + 6), 0.4, 1.25)
    // the new colour of one old colour (Lab maths), as a change in RGB
    const st = ++this.stamp
    const [l0, l1, l2] = this.lab3, one = this.one, delta = this.delta, filled = this.filled
    const changeOf = (key: number) => {
      const r = ((key >> 10) << 3) | 4, g = (((key >> 5) & 31) << 3) | 4, b = ((key & 31) << 3) | 4
      rgbToLabInto(r, g, b, l0, l1, l2, 0)
      const Lp = l0[0], Ap = l1[0], Bp = l2[0]
      const tex = (Lp - mL) * contrast
      const nL = clamp(baseL + lift + tex, 2, 96)
      // the shade's colour: weaker in the darkest strands, and lit strands go paler rather than
      // more vivid (dyed hair's shine is less saturated than its body)
      const ck = (nL <= tL ? clamp(((nL + 2) / (tL + 2)) ** 1.5, 0.2, 1) : 1 - 0.55 * clamp((nL - tL) / 35, 0, 1)) * hk
      const nA = tC > 1 ? tA * ck : Ap * 0.3, nB = tC > 1 ? tB * ck : Bp * 0.3
      // strength moves the colour part of the way (a half-strength dye), alpha is only the hair's edge
      labToRgb(Lp + (nL - Lp) * k, Ap + (nA - Ap) * k, Bp + (nB - Bp) * k, one, 0)
      delta[key * 3] = one[0] - r; delta[key * 3 + 1] = one[1] - g; delta[key * 3 + 2] = one[2] - b
      filled[key] = st
    }
    const out = new ImageData(w, h)
    const o = out.data
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const p = j * w + i
      let a = alpha[p]
      if (a < 0.01) continue
      const rx = bx + (i + 0.5) / scale - origin.x, ry = by + (j + 0.5) / scale - origin.y
      const u = (rx * across.x + ry * across.y) / unitLen
      const v = (rx * down.x + ry * down.y) / unitLen
      if (s.style === 'highlights') {
        // the strands that already catch light get lighter, so highlights follow the real hair;
        // broad sections (value noise fixed to the head) vary them like a colourist's foils
        const section = 0.35 + 0.65 * smooth(0.3, 0.7, noise1(u * 6 + 0.3 * v))
        a *= smooth(-3, 9, L[p] - mL) * section
      } else if (s.style === 'ombre') {
        a *= smooth(0.75, 1.9, v)
      }
      if (a < 0.01) continue
      const q = p * 4, r = d[q], g = d[q + 1], b = d[q + 2]
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
      if (filled[key] !== st) changeOf(key)
      // the exact pixel plus its bin's change keeps every strand's texture
      o[q] = r + delta[key * 3]; o[q + 1] = g + delta[key * 3 + 1]; o[q + 2] = b + delta[key * 3 + 2]
      o[q + 3] = Math.round(a * 255)
    }
    const lc = (this.layer = sized(this.layer, w, h))
    lc.getContext('2d')!.putImageData(out, 0, 0)
    this.box = { x: bx, y: by, w: bw, h: bh }
    ctx.drawImage(lc, 0, 0, w, h, bx, by, bw, bh)
  }

  /** Draw last frame's recoloured hair again (after earrings were drawn over it). */
  redraw(ctx: CanvasRenderingContext2D) {
    const l = this.last
    if (l) ctx.drawImage(l.canvas, 0, 0, l.canvas.width, l.canvas.height, l.x, l.y, l.w, l.h)
  }
}
