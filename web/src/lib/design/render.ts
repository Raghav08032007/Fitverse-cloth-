/**
 * Draws a design as a flat garment (front or back), the way a product photo shows it, on a
 * transparent background. Everything is drawn from the design's settings and the geometry in
 * geometry.ts: outline, neckline, collar, sleeves, slits, border, print, fabric texture, folds
 * and sheen. The same picture is used by the Design Studio preview, the Trend Board, the Trial
 * Room (with anchors found the way the server finds them for photos) and realistic try-on.
 */
import type { DesignParams } from '../api'
import { anchorsFromAlpha, type CutAnchors } from './anchors'
import { geometry, STANDARD_M, type Body, type Geo } from './geometry'

type P = [number, number]
export type SleeveGeo = { top: P; under: P; cuffTop: P; cuffBottom: P; u: P; n: P }
export type Rendered = {
  canvas: HTMLCanvasElement; anchors: CutAnchors; pxPerCm: number; geo: Geo; originX: number; originY: number
  /** the right sleeve in cm (mirror x for the left), for the 3D preview */
  sleeve: SleeveGeo | null
}
const SLEEVE_ANGLE = (50 * Math.PI) / 180   // flat-lay sleeves, 50° below horizontal

// ------------------------------------------------------------------ colour helpers

export function hexRgb(h: string): [number, number, number] {
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
}
const rgb = (c: number[], a = 1) => `rgba(${c.map((v) => Math.round(Math.max(0, Math.min(255, v)))).join(',')},${a})`
export function shade(hex: string, f: number, a = 1): string {
  const c = hexRgb(hex)
  return rgb(f < 0 ? c.map((v) => v * (1 + f)) : c.map((v) => v + (255 - v) * f), a)
}
export const luminance = (hex: string) => { const [r, g, b] = hexRgb(hex); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 }

/** Small seeded random numbers, so a print looks the same every time. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

// ------------------------------------------------------------------ outline

function cubic(p0: P, p1: P, p2: P, p3: P, n = 14): P[] {
  const out: P[] = []
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t
    out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]])
  }
  return out
}

/** The neckline from centre front up to the right neck point (x ≥ 0). */
function neckline(p: DesignParams, w: number, D: number): P[] {
  const start: P = [0, D]
  switch (p.neckline) {
    case 'v': return [start, [w, 0]]
    case 'square': return [start, [w - 0.8, D], [w - 0.2, D - 0.2], [w, D - 0.8], [w, 0]]
    case 'boat': return [start, ...cubic(start, [w * 0.5, D], [w * 0.92, D * 0.25], [w, 0])]
    case 'sweetheart': {
      const a: P = [0, D * 0.7], m: P = [w * 0.62, D * 0.9]
      return [a, ...cubic(a, [w * 0.12, D * 1.02], [w * 0.4, D * 1.06], m), ...cubic(m, [w * 0.85, D * 0.72], [w, D * 0.35], [w, 0])]
    }
    default: return [start, ...cubic(start, [w * 0.6, D], [w, D * 0.45], [w, 0])]
  }
}

function sideSeam(p: DesignParams, g: Geo): P[] {
  // key points (y, half-width) down the side, then cut at the hem
  const keys: P[] = [[g.yArmpit, g.chest / 4]]
  const fittedBodice = p.template === 'dress' || p.template === 'blouse' || p.silhouette === 'flared'
  keys.push([g.yWaist, fittedBodice ? g.waist / 4 : (g.chest + g.waist) / 8])
  if (p.silhouette === 'straight' || p.silhouette === 'fitted') {
    if (g.yHem > g.yHip) keys.push([g.yHip, g.hip / 4])
    keys.push([Math.max(g.yHem, g.yHip + 1), g.hem / 4])
  } else {
    // flare out from the waist: a few points on a gentle curve to the hem
    const y0 = g.yWaist, x0 = keys[1][1], y1 = g.yHem, x1 = g.hem / 4
    const bulge = p.silhouette === 'flared' ? 1.7 : 1.15
    for (let i = 1; i <= 6; i++) { const t = i / 6; keys.push([y0 + (y1 - y0) * t, x0 + (x1 - x0) * Math.pow(t, bulge)]) }
  }
  const out: P[] = []
  for (let i = 0; i < keys.length; i++) {
    const [y, x] = keys[i]
    if (y >= g.yHem) {
      const [py, px] = keys[i - 1] ?? keys[i]
      const t = y === py ? 1 : (g.yHem - py) / (y - py)
      out.push([px + (x - px) * t, g.yHem]); break
    }
    out.push([x, y])
  }
  if (out[out.length - 1][1] < g.yHem) out.push([out[out.length - 1][0], g.yHem])
  if (p.slits && g.slit > 0) {
    // the side opens below the hip: the slit edge sits a little inside
    const last = out.pop()!
    out.push([last[0], g.yHem - g.slit], [last[0] - 0.8, g.yHem])
  }
  return out
}

function hemCurve(p: DesignParams, g: Geo, xEdge: number): P[] {
  const dip = p.template === 'shirt' ? 3 : p.silhouette === 'flared' ? 2.5 : 1
  return cubic([xEdge, g.yHem], [xEdge * 0.6, g.yHem + dip], [xEdge * 0.25, g.yHem + dip], [0, g.yHem + dip], 16)
}

type Sleeve = { top: P; under: P; cuffTop: P; cuffBottom: P; pts: P[]; u: P; n: P } | null

function sleeveShape(p: DesignParams, g: Geo): Sleeve {
  if (p.sleeve <= 0) return null
  // A cap sleeve only covers the top of the arm: flatter, and joined half-way down the armhole.
  const cap = p.sleeve < 0.2
  const ang = cap ? (32 * Math.PI) / 180 : SLEEVE_ANGLE
  const u: P = [Math.cos(ang), Math.sin(ang)]
  const n: P = [-u[1], u[0]]                          // across the sleeve, towards the armpit
  const top: P = [g.shoulder / 2, g.yShoulder]
  const under: P = [g.chest / 4, g.yArmpit]
  const L = Math.max(2, g.sleeve)
  const openFlat = g.opening / 2
  const cuffTop: P = [top[0] + u[0] * L, top[1] + u[1] * L]
  const cuffBottom: P = [cuffTop[0] + n[0] * openFlat, cuffTop[1] + n[1] * openFlat]
  const pts: P[] = []
  if (cap) {
    // one rounded edge from the shoulder, over the top of the arm, back in to the armpit
    const edge: P = [cuffTop[0] + n[0] * openFlat * 0.35, cuffTop[1] + n[1] * openFlat * 0.35]
    pts.push(...cubic(top, [top[0] + u[0] * L * 0.6, top[1] + u[1] * L * 0.6 - 0.4], [cuffTop[0], cuffTop[1]], edge, 10))
    pts.push(...cubic(edge, [edge[0] + n[0] * 3 - 0.3, edge[1] + n[1] * 3], [under[0] + 1.2, under[1] - 2.5], under, 10))
    return { top, under, cuffTop: edge, cuffBottom: under, pts, u, n }
  }
  if (p.sleeveStyle === 'puff') {
    const bx = g.bicep / 2
    pts.push(...cubic(top, [top[0] + u[0] * L * 0.15 - n[0] * bx * 0.45, top[1] + u[1] * L * 0.15 - n[1] * bx * 0.45],
      [cuffTop[0] - u[0] * L * 0.3 - n[0] * bx * 0.25, cuffTop[1] - u[1] * L * 0.3 - n[1] * bx * 0.25], cuffTop))
  } else pts.push(cuffTop)
  if (p.sleeveStyle === 'bell') {
    const mid: P = [(cuffTop[0] + cuffBottom[0]) / 2 + u[0] * 1.5, (cuffTop[1] + cuffBottom[1]) / 2 + u[1] * 1.5]
    pts.push(...cubic(cuffTop, mid, mid, cuffBottom, 8))
  } else pts.push(cuffBottom)
  if (p.sleeveStyle === 'puff') {
    const bx = g.bicep / 2
    pts.push(...cubic(cuffBottom, [cuffBottom[0] - u[0] * L * 0.4 + n[0] * bx * 0.15, cuffBottom[1] - u[1] * L * 0.4 + n[1] * bx * 0.15],
      [under[0] + u[0] * 2 + n[0] * 1.5, under[1] + u[1] * 2 + n[1] * 1.5], under))
  } else pts.push(under)
  return { top, under, cuffTop, cuffBottom, pts, u, n }
}

/** The right half of the outline, from centre front at the neck round to centre front at the hem. */
function halfOutline(p: DesignParams, g: Geo, neckDepth: number): { pts: P[]; sleeve: Sleeve } {
  const w = g.neckWidth / 2
  const pts: P[] = [...neckline(p, w, neckDepth)]
  pts.push([g.shoulder / 2, g.yShoulder])
  const sl = sleeveShape(p, g)
  if (sl) pts.push(...sl.pts)
  else pts.push(...cubic([g.shoulder / 2, g.yShoulder], [g.shoulder / 2 - 1, g.yShoulder + (g.yArmpit - g.yShoulder) * 0.6],
    [g.chest / 4 - 1.5, g.yArmpit], [g.chest / 4, g.yArmpit], 10))
  const side = sideSeam(p, g)
  pts.push(...side)
  pts.push(...hemCurve(p, g, side[side.length - 1][0]))
  return { pts, sleeve: sl }
}

const mirror = (pts: P[]) => pts.map(([x, y]) => [-x, y] as P)

function fullOutline(half: P[]): P[] {
  // right half runs centre-neck → … → centre-hem; the left half back up, mirrored
  return [...half, ...mirror(half).reverse()]
}

// ------------------------------------------------------------------ prints

function printTile(p: DesignParams, k: number): HTMLCanvasElement | null {
  const pr = p.print
  if (pr.kind === 'none') return null
  const unit = { stripes: 2.4, checks: 6, polka: 3, buta: 5, paisley: 7, ikat: 8, floral: 9 }[pr.kind] * pr.scale
  const size = Math.max(8, Math.round(unit * k))
  const c = document.createElement('canvas')
  c.width = size; c.height = size * (pr.kind === 'stripes' ? 1 : pr.kind === 'buta' || pr.kind === 'polka' ? 2 : 1)
  const x = c.getContext('2d')!
  const ink = pr.color, s = size
  const r = rng(7 + pr.kind.length * 131)
  x.fillStyle = ink; x.strokeStyle = ink
  const flower = (cx: number, cy: number, rad: number, petals: number, rot = 0) => {
    for (let i = 0; i < petals; i++) {
      const a = rot + (i * Math.PI * 2) / petals
      x.beginPath(); x.ellipse(cx + Math.cos(a) * rad * 0.55, cy + Math.sin(a) * rad * 0.55, rad * 0.48, rad * 0.24, a, 0, Math.PI * 2); x.fill()
    }
    x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(cx, cy, rad * 0.16, 0, Math.PI * 2); x.fill(); x.restore()
  }
  switch (pr.kind) {
    case 'stripes':
      x.fillRect(0, 0, s * 0.32, s); x.globalAlpha = 0.45; x.fillRect(s * 0.62, 0, s * 0.06, s); break
    case 'checks':
      x.globalAlpha = 0.55; x.fillRect(0, 0, s * 0.34, s); x.fillRect(0, 0, s, s * 0.34)
      x.globalAlpha = 0.35; x.fillRect(s * 0.66, 0, s * 0.05, s); x.fillRect(0, s * 0.66, s, s * 0.05); break
    case 'polka':
      for (const [cx, cy] of [[s / 2, s / 2], [0, s * 1.5], [s, s * 1.5]] as P[]) { x.beginPath(); x.arc(cx, cy, s * 0.17, 0, Math.PI * 2); x.fill() }
      break
    case 'buta':
      // half-drop repeat of a small block-print flower with two leaves
      for (const [cx, cy] of [[s / 2, s / 2], [0, s * 1.5], [s, s * 1.5]] as P[]) {
        flower(cx, cy, s * 0.22, 6)
        x.beginPath(); x.ellipse(cx - s * 0.2, cy + s * 0.22, s * 0.11, s * 0.045, -0.6, 0, Math.PI * 2); x.fill()
        x.beginPath(); x.ellipse(cx + s * 0.2, cy + s * 0.22, s * 0.11, s * 0.045, 0.6, 0, Math.PI * 2); x.fill()
      }
      break
    case 'paisley':
      for (const [cx, cy, rot] of [[s * 0.3, s * 0.3, 0.4], [s * 0.78, s * 0.76, -2.6]] as [number, number, number][]) {
        x.save(); x.translate(cx, cy); x.rotate(rot)
        const R = s * 0.2
        x.beginPath(); x.moveTo(0, R)
        x.bezierCurveTo(-R * 1.3, R * 0.9, -R * 1.1, -R * 0.9, 0, -R)
        x.bezierCurveTo(R * 0.7, -R * 1.05, R * 1.25, -R * 0.2, R * 0.65, R * 0.25)
        x.bezierCurveTo(R * 1.0, R * 0.55, R * 0.4, R * 1.45, R * 0.15, R * 1.75)
        x.bezierCurveTo(R * 0.35, R * 1.2, R * 0.2, R * 1.0, 0, R)
        x.fill()
        x.globalCompositeOperation = 'destination-out'; x.lineWidth = Math.max(1, R * 0.1)
        x.beginPath(); x.ellipse(-R * 0.1, -R * 0.1, R * 0.5, R * 0.62, 0.2, 0, Math.PI * 2); x.stroke()
        x.restore()
      }
      break
    case 'ikat': {
      // diamonds whose edges are blurred into short horizontal dashes, like resist-dyed yarn
      const rows = 26
      for (let i = 0; i < rows; i++) {
        const y = (i + 0.5) * (s / rows)
        const d = Math.abs(y - s / 2) / (s / 2)
        const half = (1 - d) * s * 0.42
        const jitter = (r() - 0.5) * s * 0.06
        x.fillRect(s / 2 - half + jitter, y - s / rows / 2, half * 2, s / rows * 0.82)
        x.globalCompositeOperation = 'destination-out'
        x.fillRect(s / 2 - half * 0.45 + jitter, y - s / rows / 2, half * 0.9, s / rows * 0.82)
        x.globalCompositeOperation = 'source-over'
      }
      break
    }
    case 'floral':
      for (let i = 0; i < 5; i++) {
        const cx = r() * s, cy = r() * s, rad = s * (0.08 + r() * 0.08)
        for (const [dx, dy] of [[0, 0], [s, 0], [-s, 0], [0, s], [0, -s]] as P[]) {
          x.globalAlpha = 0.85; x.beginPath(); x.ellipse(cx + dx + rad * 1.3, cy + dy + rad, rad * 0.6, rad * 0.25, 0.8, 0, Math.PI * 2); x.fill()
          x.globalAlpha = 1; flower(cx + dx, cy + dy, rad, 5, r() * 3)
        }
      }
      break
  }
  return c
}

// ------------------------------------------------------------------ drawing

const FABRIC = {
  cotton: { sheen: 0.05, folds: 5, texture: 'weave' }, linen: { sheen: 0.05, folds: 4, texture: 'slub' },
  silk: { sheen: 0.7, folds: 6, texture: 'none' }, rayon: { sheen: 0.2, folds: 8, texture: 'none' },
  georgette: { sheen: 0.25, folds: 10, texture: 'crepe' }, chanderi: { sheen: 0.45, folds: 5, texture: 'weave' },
} as const

export type RenderOpts = { body?: Body; pxPerCm?: number; view?: 'front' | 'back' }

export function renderDesign(p: DesignParams, opts: RenderOpts = {}): Rendered {
  const k = opts.pxPerCm ?? 6
  const back = opts.view === 'back'
  const g = geometry(p, opts.body ?? STANDARD_M)
  const front = halfOutline(p, g, back ? p.backDepth : p.neckDepth)
  const outline = fullOutline(front.pts)
  const bk = halfOutline(p, g, p.backDepth)
  const backOutline = fullOutline(bk.pts)
  const collarUp = p.neckline === 'mandarin' || p.neckline === 'collar' ? 3.2 : 0
  // bounds in cm
  let minX = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const [x, y] of outline) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y) }
  const minY = -collarUp
  const pad = 2
  const W = Math.ceil((maxX - minX) * k) + pad * 2, H = Math.ceil((maxY - minY) * k) + pad * 2
  const ox = -minX * k + pad, oy = -minY * k + pad
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  const T = ([x, y]: P): P => [ox + x * k, oy + y * k]
  const path = (pts: P[]) => { const q = new Path2D(); pts.forEach((pt, i) => { const [X, Y] = T(pt); if (i) q.lineTo(X, Y); else q.moveTo(X, Y) }); q.closePath(); return q }
  const body = path(outline)
  const base = p.color
  const fab = FABRIC[p.fabric]

  // 1 · the inside of the back, seen through the front neckline
  if (!back) { ctx.fillStyle = shade(base, -0.3); ctx.fill(path(backOutline)) }

  // 2 · cloth, print and border, clipped to the outline
  ctx.save(); ctx.clip(body)
  ctx.fillStyle = base; ctx.fillRect(0, 0, W, H)
  const tile = printTile(p, k)
  if (tile) {
    const pat = ctx.createPattern(tile, 'repeat')!
    pat.setTransform(new DOMMatrix().translate(ox, oy))
    ctx.fillStyle = pat; ctx.fillRect(0, 0, W, H)
  }
  if (p.border.on) {
    ctx.fillStyle = p.border.color
    const hem = hemCurve(p, g, sideSeam(p, g).slice(-1)[0][0])
    const band = [...hem, ...mirror(hem).reverse()]
    const up = band.map(([x, y]) => [x, y - p.border.width] as P).reverse()
    const edge = sideSeam(p, g).slice(-1)[0][0] + 6
    ctx.fill(path([[edge, g.yHem - p.border.width], [edge, g.yHem], ...band.map(([x, y]) => [x, y + 0.4] as P), [-edge, g.yHem], [-edge, g.yHem - p.border.width], ...up]))
    if (front.sleeve) for (const sgn of [1, -1]) {
      const s = front.sleeve, bw = Math.min(p.border.width, g.sleeve * 0.5)
      const a = s.cuffTop, b = s.cuffBottom, du = [s.u[0] * bw, s.u[1] * bw]
      const q: P[] = [[a[0] - du[0], a[1] - du[1]], [a[0] + s.u[0] * 2, a[1] + s.u[1] * 2], [b[0] + s.u[0] * 2, b[1] + s.u[1] * 2], [b[0] - du[0], b[1] - du[1]]]
      ctx.fill(path(q.map(([x, y]) => [x * sgn, y] as P)))
    }
    // a thin gold line on each edge of the border, as woven borders have
    ctx.strokeStyle = shade(p.border.color, luminance(p.border.color) > 0.5 ? -0.35 : 0.45, 0.8); ctx.lineWidth = Math.max(1, k * 0.15)
    ctx.stroke(path(up.reverse()))
  }

  // 3 · fabric texture
  const rnd = rng(11)
  if (fab.texture !== 'none') {
    ctx.globalAlpha = fab.texture === 'slub' ? 0.09 : 0.05
    ctx.fillStyle = luminance(base) > 0.5 ? '#000' : '#fff'
    const n = Math.round((W * H) / (fab.texture === 'slub' ? 900 : 260))
    for (let i = 0; i < n; i++) {
      const X = rnd() * W, Y = rnd() * H
      if (fab.texture === 'slub') ctx.fillRect(X, Y, 4 + rnd() * k * 2, 1)
      else ctx.fillRect(X, Y, 1, 1)
    }
    ctx.globalAlpha = 1
  }

  // 4 · folds: soft vertical shadows that fan out from the waist on flared cuts
  const torsoTop = T([0, g.yArmpit])[1], hemY = T([0, g.yHem])[1]
  const foldStart = p.silhouette === 'flared' || p.silhouette === 'a_line' ? T([0, g.yWaist])[1] : torsoTop
  for (let i = 0; i < fab.folds; i++) {
    const u = (i + 0.5) / fab.folds - 0.5
    const xTop = ox + u * (g.chest / 2) * k * 0.7, xBot = ox + u * (g.hem / 2) * k * 0.9
    const grad = ctx.createLinearGradient(0, foldStart, 0, hemY)
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, `rgba(0,0,0,${0.12 + 0.05 * Math.sin(i * 2.1)})`)
    ctx.strokeStyle = grad; ctx.lineWidth = k * (1.6 + rnd() * 1.4); ctx.filter = `blur(${Math.round(k * 0.7)}px)`
    ctx.beginPath(); ctx.moveTo(xTop, foldStart); ctx.quadraticCurveTo((xTop + xBot) / 2 + (rnd() - 0.5) * k * 3, (foldStart + hemY) / 2, xBot, hemY); ctx.stroke()
  }
  ctx.filter = 'none'
  // the sides turn away from the light
  const side = ctx.createLinearGradient(0, 0, W, 0)
  side.addColorStop(0, 'rgba(0,0,0,0.26)'); side.addColorStop(0.22, 'rgba(0,0,0,0)'); side.addColorStop(0.78, 'rgba(0,0,0,0)'); side.addColorStop(1, 'rgba(0,0,0,0.26)')
  ctx.fillStyle = side; ctx.fillRect(0, 0, W, H)
  // sheen: silk and chanderi catch the light in a long diagonal
  if (fab.sheen > 0.1) {
    const sh = ctx.createLinearGradient(0, 0, W, H)
    sh.addColorStop(0.25, 'rgba(255,255,255,0)'); sh.addColorStop(0.42, `rgba(255,255,255,${fab.sheen * 0.3})`)
    sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(0.68, `rgba(255,255,255,${fab.sheen * 0.16})`); sh.addColorStop(0.8, 'rgba(255,255,255,0)')
    ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = sh; ctx.fillRect(0, 0, W, H); ctx.globalCompositeOperation = 'source-over'
  }
  // sleeves: shade the under side
  if (front.sleeve) for (const sgn of [1, -1]) {
    const s = front.sleeve
    const a = T([s.cuffTop[0] * sgn, s.cuffTop[1]]), b = T([s.cuffBottom[0] * sgn, s.cuffBottom[1]])
    const gr = ctx.createLinearGradient(a[0], a[1], b[0], b[1])
    gr.addColorStop(0, 'rgba(255,255,255,0.06)'); gr.addColorStop(1, 'rgba(0,0,0,0.22)')
    ctx.fillStyle = gr; ctx.fill(path(s.pts.concat([s.top]).map(([x, y]) => [x * sgn, y] as P)))
  }
  ctx.restore()

  // 5 · details: neck facing stitch, collar, placket, buttons, keyhole, seams
  const ink = shade(base, luminance(base) > 0.45 ? -0.45 : 0.35, 0.75)
  ctx.lineWidth = Math.max(1, k * 0.12); ctx.strokeStyle = ink
  const neckPts = neckline(p, g.neckWidth / 2, back ? p.backDepth : p.neckDepth)
  const facing = [...mirror(neckPts).reverse(), ...neckPts].map(([x, y]) => T([x * 0.93, y + 1]))
  ctx.setLineDash([k * 0.5, k * 0.35]); ctx.beginPath(); facing.forEach(([X, Y], i) => (i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y))); ctx.stroke(); ctx.setLineDash([])
  // shoulder seams
  for (const sgn of [1, -1]) { const a = T([sgn * g.neckWidth / 2, 0]), b = T([sgn * g.shoulder / 2, g.yShoulder]); ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke() }
  const button = (y: number) => { const [X, Y] = T([0, y]); ctx.fillStyle = shade(base, 0.6); ctx.beginPath(); ctx.arc(X, Y, k * 0.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke() }
  if (p.neckline === 'mandarin' || p.neckline === 'collar') {
    // the band stands up round the neck
    const w = g.neckWidth / 2, D = back ? 1.2 : p.neckDepth
    const band: P[] = [[-w, 0], [-w * 0.9, -collarUp], [-0.4, -collarUp + (back ? 0 : D * 0.6)], [-0.4, D], [0.4, D], [0.4, -collarUp + (back ? 0 : D * 0.6)], [w * 0.9, -collarUp], [w, 0], [w * 0.2, D * 0.6], [-w * 0.2, D * 0.6]]
    ctx.fillStyle = shade(base, -0.08); ctx.fill(path(band)); ctx.stroke(path(band))
    if (p.neckline === 'collar' && !back) for (const sgn of [1, -1]) {
      const flap: P[] = [[sgn * 0.4, D], [sgn * w, -0.6], [sgn * (w + 2.2), 1.2], [sgn * 1.2, D + 5.5]]
      ctx.fillStyle = shade(base, 0.04); ctx.fill(path(flap)); ctx.stroke(path(flap))
    }
  }
  if (!back && (p.template === 'shirt' || p.neckline === 'mandarin' || p.neckline === 'collar')) {
    const end = p.template === 'shirt' ? g.yHem - 1 : p.neckDepth + 14
    const [x0, y0] = T([-1.2, p.neckDepth]), [, y1] = T([0, end])
    ctx.strokeRect(x0, y0, 2.4 * k, y1 - y0)
    for (let y = p.neckDepth + 3; y < end - 2; y += 8) button(y)
  }
  if (!back && p.neckline === 'keyhole') {
    // the opening shows the inside of the back, like the neckline does
    const [X, Y] = T([0, p.neckDepth])
    ctx.fillStyle = shade(base, -0.3); ctx.beginPath(); ctx.moveTo(X, Y)
    ctx.bezierCurveTo(X - k * 1.6, Y + k * 4, X - k * 1.2, Y + k * 9, X, Y + k * 10)
    ctx.bezierCurveTo(X + k * 1.2, Y + k * 9, X + k * 1.6, Y + k * 4, X, Y); ctx.fill(); ctx.stroke()
    button(p.neckDepth - 0.2)
  }
  // outline
  ctx.strokeStyle = shade(base, -0.5, 0.55); ctx.lineWidth = Math.max(1, k * 0.14); ctx.stroke(body)

  const img = ctx.getImageData(0, 0, W, H)
  const anchors = anchorsFromAlpha(img.data, W, H)!
  return { canvas: c, anchors, pxPerCm: k, geo: g, originX: ox, originY: oy, sleeve: front.sleeve }
}

/** PNG of a rendered design, for upload. */
export function toPng(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG failed'))), 'image/png'))
}

/** A flat lay on white (for realistic try-on, which expects a product photo). */
export function onWhite(c: HTMLCanvasElement, margin = 0.08): HTMLCanvasElement {
  const m = Math.round(Math.max(c.width, c.height) * margin)
  const o = document.createElement('canvas'); o.width = c.width + 2 * m; o.height = c.height + 2 * m
  const x = o.getContext('2d')!
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, o.width, o.height); x.drawImage(c, m, m)
  return o
}
