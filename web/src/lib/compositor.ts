/**
 * Draws one Trial Room frame so the virtual cloth looks worn, not pasted on:
 *
 * 1. Cloth layer: torso (with cloth physics) and sleeves, drawn into an offscreen canvas, then
 *    trimmed to the person's outline plus a little ease, so it hugs the body instead of standing
 *    out like a box (a skirt below the hips keeps its own flare).
 * 2. Real light: a blurred greyscale of the camera frame is multiplied onto the cloth (the room's
 *    light and big shadows), and the folds of what you're wearing are laid over it in soft light
 *    (band-passed, so the old clothes' print and buttons don't show, and dark cloth gets folds too).
 * 3. Soft contact shadow and slightly feathered edges where the cloth meets the body.
 * 4. Hands in front: skin pixels around the forearms and hands (plus face and hair) are drawn
 *    back over the cloth, so touching or crossing your arms looks right.
 */

import { backTexture, cleanImage, ClothSim, drawMesh, quadVisible, type Garment, type Mesh, type Rig, type V } from './garmentWarp'
import { ZONE_COLOUR, ratioAt, type FitZone } from './sizeFit'
import type { LiveSegmenter, Pt } from './pose'
import type { FaceAnchor, HairMask } from './makeup'

type Canvas = HTMLCanvasElement

function sized(c: Canvas | null, w: number, h: number): Canvas {
  const out = c ?? document.createElement('canvas')
  if (out.width !== w || out.height !== h) { out.width = w; out.height = h }
  return out
}

/** Keep only what lies inside mask (scaled up to W×H, smoothly). hugMask squares the mask's soft
 *  edge, so it falls off as alpha² and stays a few pixels wide instead of a pale fringe over a
 *  light wall. */
function trim(ctx: CanvasRenderingContext2D, mask: Canvas, W: number, H: number) {
  ctx.globalCompositeOperation = 'destination-in'
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(mask, 0, 0, W, H)
  ctx.globalCompositeOperation = 'source-over'
}

/** The person (any class but background) grown by r pixels: a square max filter, two passes per axis. */
export function dilatePerson(cat: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const o = y * w
    let last = -1e9
    for (let x = 0; x < w; x++) { if (cat[o + x] !== 0) last = x; if (x - last <= r) tmp[o + x] = 1 }
    last = 1e9
    for (let x = w - 1; x >= 0; x--) { if (cat[o + x] !== 0) last = x; if (last - x <= r) tmp[o + x] = 1 }
  }
  for (let x = 0; x < w; x++) {
    let last = -1e9
    for (let y = 0; y < h; y++) { if (tmp[y * w + x]) last = y; if (y - last <= r) out[y * w + x] = 255 }
    last = 1e9
    for (let y = h - 1; y >= 0; y--) { if (tmp[y * w + x]) last = y; if (last - y <= r) out[y * w + x] = 255 }
  }
  return out
}

export type Look = { light: boolean; handsInFront: boolean; physics: boolean }

/** Folds of the clothes underneath: gentle creases are boosted FOLD_GAIN× around mid-grey, then
 *  capped at ±FOLD_CAP, so a hard edge (a shirt's hem, where shorts start, a price tag) shows no
 *  more than a soft crease does. */
const FOLD_GAIN = 2.5
const FOLD_CAP = 0.1

export class Compositor {
  private cloth: Canvas | null = null
  private alpha: Canvas | null = null
  private shade: Canvas | null = null
  private occ: Canvas | null = null
  private occMask: Canvas | null = null
  private zone: Canvas | null = null
  private edge: Canvas | null = null
  private brightness = 1.6
  private lightSrc: CanvasImageSource | null = null
  private lightKey = ''
  private frame = 0
  private lastMask: { data: Uint8Array; w: number; h: number } | null = null
  private lastHair: HairMask | null = null
  /** Where the face is in this frame; sent with each frame to the segmenter so Hair Colour can
   *  move a slightly old hair mask to where the head is now. */
  anchor: FaceAnchor | null = null
  private seenSeq = -1
  /** The last hair confidence mask (0..1), if the segmenter has run. */
  hairMask() { return this.lastHair }
  /** The last class mask (0 = background), if the segmenter has run. */
  personMask() { return this.lastMask }
  readonly sim = new ClothSim()

  reset() { this.sim.reset(); this.lastMask = null; this.lastHair = null; this.seenSeq = -1 }

  /** Photo mode: where each arm is (the server's Arm outline, red = left arm, green = right,
   *  covering the whole photo). The new top's body panel is cleared there, except inside the
   *  torso, and the sleeves are drawn over it: an arm hanging beside a turned body stops being
   *  covered like a board. null: none (camera, or no arm passed the server's check). */
  private arms: Canvas | null = null
  private bothArms = false
  private armCutC: Canvas | null = null
  private sleeveC: Canvas | null = null
  setArms(mask: CanvasImageSource & { width: number; height: number } | null) {
    if (!mask) { this.arms = null; this.bothArms = false; return }
    const c = document.createElement('canvas')
    c.width = mask.width; c.height = mask.height
    const x = c.getContext('2d', { willReadFrequently: true })!
    x.drawImage(mask, 0, 0)
    const d = x.getImageData(0, 0, c.width, c.height)
    let any = false, red = false, green = false
    for (let i = 0; i < d.data.length; i += 4) {
      if (d.data[i] > 127) red = true
      if (d.data[i + 1] > 127) green = true
      const v = Math.max(d.data[i], d.data[i + 1])
      d.data[i] = d.data[i + 1] = d.data[i + 2] = 0
      d.data[i + 3] = v
      if (v > 127) any = true
    }
    x.putImageData(d, 0, 0)
    this.arms = any ? c : null
    this.bothArms = red && green
  }
  hasArms() { return !!this.arms }

  /** The cloth's shape as last drawn (alpha = cloth), the size of the frame. Photo mode sends it
   *  with the photo to Old clothes away, which clears the old clothes peeking out around it. */
  clothShape(): Canvas | null { return this.alpha }

  /** The part of the arm outline outside the torso (the quad through shoulders and hips). */
  private armCut(lm: Pt[], W: number, H: number): Canvas {
    const c = (this.armCutC = sized(this.armCutC, W, H))
    const x = c.getContext('2d')!
    x.globalCompositeOperation = 'source-over'
    x.clearRect(0, 0, W, H)
    x.drawImage(this.arms!, 0, 0, W, H)
    x.globalCompositeOperation = 'destination-out'
    x.fillStyle = '#000'
    x.beginPath()
    ;[lm[12], lm[11], lm[23], lm[24]].forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)))
    x.closePath()
    x.fill()
    const torsoLen = Math.hypot((lm[23].x + lm[24].x - lm[11].x - lm[12].x) / 2, (lm[23].y + lm[24].y - lm[11].y - lm[12].y) / 2)
    // the sleeve's root stays under the panel: nothing above a line 0.12 torso below the shoulders
    // (a white patch showed through at the top of a turned shoulder)
    const dy = 0.12 * torsoLen
    x.fillRect(0, 0, W, Math.max(0, Math.min(lm[11].y, lm[12].y) - 1))
    x.beginPath(); x.moveTo(0, 0); x.lineTo(W, 0); x.lineTo(W, lm[11].x > lm[12].x ? lm[11].y + dy : lm[12].y + dy)
    x.lineTo(0, lm[11].x > lm[12].x ? lm[12].y + dy : lm[11].y + dy); x.closePath(); x.fill()
    // a forearm bending in across the body is in front of the shirt, not beside it: clearing it
    // showed the old sleeve over the new top, so only the upper arm is used then
    const mid = (lm[11].x + lm[12].x) / 2
    // (and the elbow: a bent elbow at the hem showed the old sleeve as a patch in the cloth)
    for (const [sh, e, w] of [[11, 13, 15], [12, 14, 16]]) {
      const S = lm[sh], E = lm[e], Wr = lm[w]
      if (!S || !E || !Wr || (Wr.x - E.x) * Math.sign(mid - E.x) < 0.1 * torsoLen) continue // the hand isn't inward of the elbow
      const d = Math.hypot(Wr.x - E.x, Wr.y - E.y) || 1
      const from = { x: E.x + (S.x - E.x) * 0.3, y: E.y + (S.y - E.y) * 0.3 }
      x.strokeStyle = '#000'
      x.lineCap = 'round'
      x.lineWidth = 0.7 * torsoLen
      x.beginPath(); x.moveTo(from.x, from.y); x.lineTo(E.x, E.y)
      x.lineTo(Wr.x + ((Wr.x - E.x) / d) * 0.4 * torsoLen, Wr.y + ((Wr.y - E.y) / d) * 0.4 * torsoLen); x.stroke()
    }
    x.globalCompositeOperation = 'source-over'
    return c
  }

  /** Hand this frame to the body segmenter and pick up its newest masks (for occlusion by hands
   *  or hair, and Hair Colour). The segmenter runs beside the render loop, so masks may be a few
   *  frames old. */
  segment(source: CanvasImageSource, t: number, segmenter: LiveSegmenter | null, W: number, H: number) {
    if (!segmenter) return
    try {
      segmenter.run(source, W, H, t, this.anchor)
      const out = segmenter.latest()
      if (out && out.seq !== this.seenSeq) {
        this.seenSeq = out.seq
        this.lastMask = { data: out.cat, w: out.w, h: out.h }
        // hair confidence (class 1), for Hair Colour's soft edges
        this.lastHair = out.hair ? { data: out.hair, w: out.w, h: out.h, anchor: (out.meta as FaceAnchor | null) ?? null } : null
      }
    } catch { /* an enhancement; skip this frame */ }
  }

  private hairCanvas: Canvas | null = null
  private hairOut: Canvas | null = null
  /** Draw the person's hair back over whatever was drawn on top (earrings, necklace ends).
   *  after: drawn over it, e.g. the recoloured hair from Hair Colour. */
  drawHair(ctx: CanvasRenderingContext2D, source: CanvasImageSource, W: number, H: number, after?: (ctx: CanvasRenderingContext2D) => void) {
    const m = this.lastMask
    if (!m) return
    const hm = (this.hairCanvas = sized(this.hairCanvas, m.w, m.h))
    const x = hm.getContext('2d')!
    const img = x.createImageData(m.w, m.h)
    for (let i = 0; i < m.data.length; i++) img.data[i * 4 + 3] = m.data[i] === 1 ? 255 : 0
    x.putImageData(img, 0, 0)
    const out = (this.hairOut = sized(this.hairOut, W, H))
    const o = out.getContext('2d')!
    o.globalCompositeOperation = 'source-over'
    o.clearRect(0, 0, W, H)
    o.drawImage(source, 0, 0, W, H)
    o.globalCompositeOperation = 'destination-in'
    o.filter = `blur(${Math.max(1, W / 600)}px)`
    o.drawImage(hm, 0, 0, W, H)
    o.filter = 'none'
    o.globalCompositeOperation = 'source-over'
    ctx.drawImage(out, 0, 0)
    after?.(ctx)
  }

  /**
   * The person's half-width (px) at chest and hip level, from the last segmentation mask.
   * The run of person pixels through the body's centre line is cut at each arm's line, so
   * arms resting against the sides don't count as body.
   */
  bodyFit(lm: Pt[], W: number, H: number): { chest?: number; hip?: number; armR?: number; armL?: number } {
    const m = this.lastMask
    if (!m || [11, 12, 23, 24].some((i) => !lm[i] || lm[i].v < 0.4)) return {}
    const sx = m.w / W, sy = m.h / H
    const sh = { x: (lm[11].x + lm[12].x) / 2, y: (lm[11].y + lm[12].y) / 2 }
    const hp = { x: (lm[23].x + lm[24].x) / 2, y: (lm[23].y + lm[24].y) / 2 }
    const torso = Math.hypot(hp.x - sh.x, hp.y - sh.y)
    const armX = (y: number, chain: number[]) => {
      for (let k = 0; k < chain.length - 1; k++) {
        const a = lm[chain[k]], b = lm[chain[k + 1]]
        if (!a || !b || a.v < 0.3 || b.v < 0.3) continue
        const lo = Math.min(a.y, b.y), hi = Math.max(a.y, b.y)
        if (y >= lo && y <= hi && hi > lo) return a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x)
      }
      return null
    }
    const span = (i: number, j: number) => Math.hypot(lm[i].x - lm[j].x, lm[i].y - lm[j].y)
    // Side-on (shoulder joints closer than 0.3 × the torso's length: turned about 65° or more) the
    // run across the body is its depth, chest to back, and the arm hangs inside it. Cutting at the
    // arm there cut the body away (a walking side view measured no chest and a 26 px hip), and the
    // turning tracker learned the thinnest body it allows from it.
    const sideOn = span(11, 12) < 0.3 * torso
    const half = (t: number) => {
      const y = sh.y + (hp.y - sh.y) * t
      const x = sh.x + (hp.x - sh.x) * t
      const row = Math.round(y * sy), cx = Math.round(x * sx)
      if (row < 0 || row >= m.h || cx < 0 || cx >= m.w) return undefined
      const person = (i: number) => m.data[row * m.w + i] !== 0
      if (!person(cx)) return undefined
      let l = cx, r = cx
      while (l > 0 && person(l - 1)) l--
      while (r < m.w - 1 && person(r + 1)) r++
      const armHalf = 0.09 * torso * sx
      const cut = (axm: number) => { if (axm >= l && axm <= r) { if (axm < cx) l = Math.max(l, axm + armHalf); else r = Math.min(r, axm - armHalf) } }
      if (!sideOn) {
        // arms crossing this height (shoulder → elbow → wrist → fingers)...
        for (const chain of [[12, 14, 16, 20], [11, 13, 15, 19]]) {
          const ax = armX(y, chain)
          if (ax !== null) cut(ax * sx)
        }
        // ...and hands resting near it (hands on hips): the hand is outside the body's edge
        for (const i of [15, 16, 17, 18, 19, 20, 21, 22]) {
          const q = lm[i]
          if (q && q.v >= 0.3 && Math.abs(q.y - y) < 0.2 * torso) cut(q.x * sx)
        }
      }
      const w = (r - l + 1) / sx
      return w > 0.3 * torso ? w / 2 : undefined
    }
    // Anatomy caps: the chest is no wider than ~1.25× the shoulder joints' span, the hips no wider
    // than ~2.2× the hip joints' (or 1.1× the shoulders'). A wider run is an arm or a hand that
    // the cuts above missed. Side-on the body is no deeper than 0.7 × the torso's length (a chest
    // with a jacket on is about 0.5).
    const cap = (v: number | undefined, max: number) => (v === undefined ? undefined : Math.min(v, max))
    // Each upper arm's width: the run of person pixels across the arm, halfway from shoulder to
    // elbow (capped, since an arm resting on the body runs on into the torso; then the free side
    // is measured from the arm's centre line and doubled).
    const armW = (si: number, ei: number) => {
      const a = lm[si], b = lm[ei]
      if (!a || !b || a.v < 0.4 || b.v < 0.4) return undefined
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1
      const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L
      const on = (k: number) => {
        const x = Math.round((mx + nx * k) * sx), y = Math.round((my + ny * k) * sy)
        return x >= 0 && y >= 0 && x < m.w && y < m.h && m.data[y * m.w + x] !== 0
      }
      if (!on(0)) return undefined
      const max = 0.3 * torso
      let l = 0, r = 0
      while (l < max && on(-(l + 1))) l++
      while (r < max && on(r + 1)) r++
      if (l >= max && r >= max) return undefined
      // an arm resting on the body runs on into the torso on one side: the free side, doubled
      const w = l >= max ? 2 * r + 1 : r >= max ? 2 * l + 1 : l + r + 1
      // An upper arm, sleeve on, measures 0.18–0.35 × the torso's length on the test photos. Wider
      // means the outline ran on into the body: turned toward the side, the near arm hangs in
      // front of the chest and back (0.45 on a 49° turn), so the sleeve came out as a wide block.
      return w > 0.4 * torso ? undefined : w
    }
    return {
      armR: armW(12, 14), armL: armW(11, 13),
      chest: cap(half(0.35), sideOn ? 0.35 * torso : 0.62 * span(11, 12)),
      hip: cap(half(1.0), sideOn ? 0.35 * torso : Math.max(1.1 * span(23, 24), 0.55 * span(11, 12))),
    }
  }

  /**
   * How well the last drawn cloth sits on the person, for tests (Phase 28):
   *  - covered: share of the torso (shoulders to hips, inside the person's outline) under the cloth;
   *  - spill: share of the cloth drawn off the person (on the background);
   *  - offset: the cloth's middle vs the torso's middle across the body, ÷ shoulder width (at
   *    least half the torso's length).
   */
  alignStats(lm: Pt[], W: number, H: number): { covered: number; spill: number; offset: number; offsetOutline?: number; holes: number } | null {
    const m = this.lastMask, al = this.alpha
    if (!m || !al || al.width !== W || al.height !== H) return null
    const a = (al.getContext('2d') as CanvasRenderingContext2D).getImageData(0, 0, W, H).data
    const person = (x: number, y: number) => m.data[Math.min(m.h - 1, Math.floor((y * m.h) / H)) * m.w + Math.min(m.w - 1, Math.floor((x * m.w) / W))] !== 0
    // torso quad, pulled in 15% from the joints toward its middle (the joints sit inside the body)
    const q = [lm[12], lm[11], lm[23], lm[24]]
    const cx = q.reduce((t, p) => t + p.x, 0) / 4, cy = q.reduce((t, p) => t + p.y, 0) / 4
    const poly = q.map((p) => ({ x: cx + (p.x - cx) * 0.85, y: cy + (p.y - cy) * 0.85 }))
    const within = (P: Pt[] | { x: number; y: number }[], x: number, y: number) => {
      let c = false
      for (let i = 0, j = 3; i < 4; j = i++) {
        const A = P[i], B = P[j]
        if ((A.y > y) !== (B.y > y) && x < ((B.x - A.x) * (y - A.y)) / (B.y - A.y) + A.x) c = !c
      }
      return c
    }
    const inside = (x: number, y: number) => within(poly, x, y)
    // holes: the torso between the joints (whatever the segmenter says) with no cloth on it
    let torso = 0, under = 0, cloth = 0, off = 0, sumX = 0, nX = 0, sumP = 0, nP = 0, quad = 0, bare = 0
    // with both arms outlined (photo mode): also the middle of the person's own outline across
    // the torso rows, arms left out — a second reference that doesn't assume the joints'
    // midpoint is the middle of a turned body (one arm left in skews it: -0.19 in testing)
    let armA: Uint8ClampedArray | null = null
    if (this.arms && this.bothArms) {
      const t = document.createElement('canvas'); t.width = W; t.height = H
      const tx = t.getContext('2d', { willReadFrequently: true })!
      tx.drawImage(this.arms, 0, 0, W, H)
      armA = tx.getImageData(0, 0, W, H).data
    }
    const step = Math.max(1, Math.round(Math.min(W, H) / 300))
    for (let y = 0; y < H; y += step) {
      for (let x = 0; x < W; x += step) {
        const on = a[(y * W + x) * 4 + 3] > 128
        const pe = person(x, y)
        // for spill and cover the body between the joints counts even where the segmenter lost it
        // (a white shirt-front or dark coat read as background); the outline's middle uses pe alone
        const body = pe || within(q, x, y)
        if (on) { cloth++; if (!body) off++ }
        if (inside(x, y)) { quad++; if (!on) bare++; if (body) { torso++; if (on) under++ } }
        const band = y > Math.min(poly[0].y, poly[1].y) && y < Math.max(poly[2].y, poly[3].y)
        if (on && band) { sumX += x; nX++ }
        if (armA && band && pe && armA[(y * W + x) * 4 + 3] < 128) { sumP += x; nP++ }
      }
    }
    // ÷ the shoulder joints' span, but never less than half the torso's length (the span turned
    // about 45°): side-on the span shrinks toward nothing, and 6.6 px read as 0.14 of a 47 px span
    const torsoLen = Math.hypot((lm[23].x + lm[24].x - lm[11].x - lm[12].x) / 2, (lm[23].y + lm[24].y - lm[11].y - lm[12].y) / 2)
    const span = Math.max(Math.hypot(lm[11].x - lm[12].x, lm[11].y - lm[12].y), 0.5 * torsoLen) || 1
    const out: { covered: number; spill: number; offset: number; offsetOutline?: number; holes: number } = { covered: torso ? under / torso : 0, spill: cloth ? off / cloth : 0, offset: nX ? (sumX / nX - cx) / span : 0, holes: quad ? bare / quad : 0 }
    if (armA && nX && nP) out.offsetOutline = (sumX / nX - sumP / nP) / span
    return out
  }

  /** Draw the cloth for this frame onto ctx, which already holds the camera frame. */
  /** A second cloth for the other half of a two-size comparison. */
  readonly simB = new ClothSim()

  draw(ctx: CanvasRenderingContext2D, source: CanvasImageSource, rig: Rig, g: Garment, lm: Pt[], look: Look, dt: number,
       segmenter: LiveSegmenter | null, t: number, opts: { sim?: ClothSim; segment?: boolean; fitMap?: boolean } = {}) {
    const W = ctx.canvas.width, H = ctx.canvas.height
    this.frame++

    // 1. cloth shape
    const torso = look.physics ? (opts.sim ?? this.sim).step(rig, dt) : rig.torso
    const alpha = (this.alpha = sized(this.alpha, W, H))
    const a = alpha.getContext('2d')!
    a.setTransform(1, 0, 0, 1, 0, 0)
    a.clearRect(0, 0, W, H)
    a.imageSmoothingQuality = 'high'
    const img = cleanImage(g)
    for (const sl of rig.sleeves) if (!sl.front) drawMesh(a, img, sl)
    if (rig.back) {
      if (!g.back) g.back = backTexture(g)
      drawMesh(a, g.back, rig.back)
    }
    drawMesh(a, img, torso)
    // Side-on (over 60°), an arm swings in front of the body rather than beside it: clearing the
    // panel there showed the old jacket's sleeve over the new top, so the outline is not used.
    if (this.arms && Math.abs(rig.yaw ?? 0) < Math.PI / 3) {
      // the arm in front of the body panel: clear the panel there, then lay the sleeves that went
      // under the panel back over the arm (only there, so their roots stay under the panel)
      const cut = this.armCut(lm, W, H)
      a.globalCompositeOperation = 'destination-out'
      a.drawImage(cut, 0, 0)
      a.globalCompositeOperation = 'source-over'
      const back = rig.sleeves.filter((sl) => !sl.front)
      if (back.length) {
        const sc = (this.sleeveC = sized(this.sleeveC, W, H))
        const sx = sc.getContext('2d')!
        sx.setTransform(1, 0, 0, 1, 0, 0)
        sx.globalCompositeOperation = 'source-over'
        sx.clearRect(0, 0, W, H)
        sx.imageSmoothingQuality = 'high'
        for (const sl of back) drawMesh(sx, img, sl)
        sx.globalCompositeOperation = 'destination-in'
        sx.drawImage(cut, 0, 0)
        sx.globalCompositeOperation = 'source-over'
        a.drawImage(sc, 0, 0)
      }
    }
    for (const sl of rig.sleeves) if (sl.front) drawMesh(a, img, sl)
    // 1b. the outline to hug (needs a fresh outline, which the segmenter gives while hands-in-front
    //     is on). It trims the cloth after the light is laid on: trimming only changes transparency,
    //     so the soft new edge keeps the cloth's colour instead of picking up the light layers' grey.
    const hug = look.handsInFront && segmenter ? this.hugMask(rig, torso, lm, W, H) : null

    // 2. real light from the camera (blurred so the shirt's own print doesn't show through)
    const cloth = (this.cloth = sized(this.cloth, W, H))
    const c = cloth.getContext('2d')!
    c.globalCompositeOperation = 'source-over'
    c.clearRect(0, 0, W, H)
    c.drawImage(alpha, 0, 0)
    if (look.light) {
      if (this.frame % 20 === 1) this.brightness = this.measureBrightness(source, rig, W, H)
      const T = rig.torsoLen
      const sw = Math.round(W / 2), sh = Math.round(H / 2)
      const masked = look.handsInFront && !!segmenter
      // The room's light and the folds underneath change slowly, so they are rebuilt every other
      // frame (at once for a new picture or setting): on the live camera that halves their cost.
      // A two-size comparison draws twice a frame, so its second half reuses the first's.
      const key = `${sw}x${sh}:${masked}`
      if (this.frame % 2 === 1 || source !== this.lightSrc || key !== this.lightKey || !this.shade || !this.foldOut) {
        this.lightSrc = source; this.lightKey = key
        const grey = this.personGrey(source, sw, sh, masked)
        const shade = (this.shade = sized(this.shade, sw, sh))
        const s = shade.getContext('2d')!
        // the room's light and big shadows (the folds come next, sharper)
        s.filter = `blur(${Math.max(2, Math.round(T * 0.02))}px) brightness(${this.brightness.toFixed(2)}) contrast(1.1)`
        s.drawImage(grey, 0, 0)
        s.filter = 'none'
        // Dark trousers under a long kurta are dark cloth, not deep shadow: never darken past 70%.
        s.globalCompositeOperation = 'lighten'
        s.fillStyle = '#b3b3b3'
        s.fillRect(0, 0, sw, sh)
        s.globalCompositeOperation = 'source-over'
        this.foldMap(grey, T, W, H, masked)
      }
      c.globalCompositeOperation = 'multiply'
      c.globalAlpha = 0.8
      c.drawImage(this.shade!, 0, 0, W, H)
      c.globalAlpha = 1
      // the folds and creases of what you're wearing, in soft light (darkens and lightens, so a
      // navy tee shows them as well as a white one)
      c.globalCompositeOperation = 'soft-light'
      c.drawImage(this.foldOut!, 0, 0, W, H)
      c.globalCompositeOperation = 'destination-in'
      c.drawImage(alpha, 0, 0)
      c.globalCompositeOperation = 'source-over'
    }
    // 2b. turning: each strip of fabric is lit by how squarely it faces the camera
    if (torso.lit) {
      const sh = this.shadeMap(W, H, rig.back ? [rig.back, torso] : [torso])
      c.globalCompositeOperation = 'multiply'
      c.drawImage(sh, 0, 0)
      c.globalCompositeOperation = 'destination-in'
      c.drawImage(alpha, 0, 0)
      c.globalCompositeOperation = 'source-over'
    }

    if (hug) { trim(a, hug, W, H); trim(c, hug, W, H) }
    if (look.light) {
      // Rounded look: darken just inside the cloth's edges, as fabric curving around a body does.
      const edge = (this.edge = sized(this.edge, W, H))
      const e = edge.getContext('2d')!
      e.globalCompositeOperation = 'source-over'
      e.fillStyle = '#000'
      e.fillRect(0, 0, W, H)
      e.globalCompositeOperation = 'destination-out'
      e.drawImage(alpha, 0, 0)
      e.globalCompositeOperation = 'source-over'
      c.globalCompositeOperation = 'source-atop'
      c.filter = `blur(${Math.max(3, Math.round(rig.torsoLen * 0.04))}px)`
      c.globalAlpha = torso.lit ? 0.2 : 0.45 // turning added its own rounded shading (2b)
      c.drawImage(edge, 0, 0)
      c.filter = 'none'
      c.globalAlpha = 1
      c.globalCompositeOperation = 'source-over'
    }

    // 2c. size-aware: tight zones pull into strain lines, loose ones hang in folds; fit map on request
    if (rig.size) {
      this.drawFitMarks(c, torso, rig, !!opts.fitMap)
      c.globalCompositeOperation = 'destination-in'
      c.drawImage(alpha, 0, 0)
      c.globalCompositeOperation = 'source-over'
    }

    // 3. contact shadow, then the cloth
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.shadowColor = 'rgba(0,0,0,0.35)'
    ctx.shadowBlur = Math.max(6, rig.torsoLen * 0.05)
    ctx.shadowOffsetY = Math.max(2, rig.torsoLen * 0.015)
    ctx.drawImage(cloth, 0, 0)
    ctx.restore()

    // 4. hands, forearms, face and hair back in front of the cloth
    if (look.handsInFront && segmenter) {
      if (opts.segment !== false) this.segment(source, t, segmenter, W, H)
      if (this.lastMask) this.drawOccluders(ctx, source, lm, rig, W, H, !!rig.away)
    }
  }

  /**
   * Left and right edges of the cloth at t down the torso (0 shoulders, 1 hips), read from the
   * drawn (simulated) mesh, so marks move with the fabric.
   */
  private edgesAt(m: Mesh, rowT: number[], t: number, torso?: [number, number][]): { L: V; R: V; row: V[] } | null {
    if (t < rowT[0] || t > rowT[rowT.length - 1] || m.dst.length !== rowT.length) return null
    let i = 0
    while (i < rowT.length - 2 && rowT[i + 1] < t) i++
    const f = Math.max(0, Math.min(1, (t - rowT[i]) / Math.max(1e-6, rowT[i + 1] - rowT[i])))
    const row = m.dst[i].map((p, k) => ({ x: p.x + (m.dst[i + 1][k].x - p.x) * f, y: p.y + (m.dst[i + 1][k].y - p.y) * f }))
    if (torso) {
      // the garment's body only (not the flat-lay sleeves lying beside it)
      const c0 = torso[i][0] + (torso[i + 1][0] - torso[i][0]) * f, c1 = torso[i][1] + (torso[i + 1][1] - torso[i][1]) * f
      const at = (c: number) => { const k = Math.min(row.length - 2, Math.floor(c)); const q = c - k; return { x: row[k].x + (row[k + 1].x - row[k].x) * q, y: row[k].y + (row[k + 1].y - row[k].y) * q } }
      return { L: at(c0), R: at(c1), row }
    }
    const vis = row.filter((_, k) => !m.lit || ((m.lit[i][k] ?? 1) > -0.02))
    const pts = vis.length >= 2 ? vis : row
    let L = pts[0], R = pts[0]
    for (const p of pts) { if (p.x < L.x) L = p; if (p.x > R.x) R = p }
    return { L, R, row }
  }

  private drawFitMarks(c: CanvasRenderingContext2D, m: Mesh, rig: Rig, fitMap: boolean) {
    const sd = rig.size!
    const { rowT, shape } = sd
    const T = rig.torsoLen
    const tMax = rowT[rowT.length - 1]
    // Fit map: the fabric goes grey (so the colours read on any garment), then each zone takes its
    // colour (snug / just right / loose) while keeping the fabric's light and shade
    if (fitMap) {
      const bands: [FitZone, number, number][] = [['shoulder', Math.max(rowT[0], -0.3), 0.16], ['chest', 0.16, 0.52], ['waist', 0.52, 0.84], ['hip', 0.84, tMax]]
      c.save()
      c.globalCompositeOperation = 'saturation'
      c.fillStyle = '#808080'
      c.fillRect(0, 0, c.canvas.width, c.canvas.height)
      c.globalCompositeOperation = 'color'
      c.filter = `blur(${Math.max(2, Math.round(T * 0.03))}px)`
      c.globalAlpha = 0.9
      for (const [zone, t0, t1] of bands) {
        const st = shape.zones[zone] ?? (zone === 'hip' ? shape.zones.waist : undefined)   // shirts: the hem follows the waist
        if (!st || t1 <= t0) continue
        const left: V[] = [], right: V[] = []
        for (let k = 0; k <= 8; k++) {
          const e = this.edgesAt(m, rowT, Math.min(t1, t0 + ((t1 - t0) * k) / 8))
          if (e) { left.push(e.L); right.push(e.R) }
        }
        if (left.length < 2) continue
        c.fillStyle = ZONE_COLOUR[st]
        c.beginPath()
        left.forEach((p, k) => (k ? c.lineTo(p.x - T, p.y) : c.moveTo(p.x - T, p.y)))   // past the edge: sleeves' roots too
        for (const p of right.reverse()) c.lineTo(p.x + T, p.y)
        c.closePath()
        c.fill()
      }
      const sleeve = shape.zones.sleeve
      if (sleeve) { c.fillStyle = ZONE_COLOUR[sleeve]; for (const sl of rig.sleeves) this.fillMesh(c, sl) }
      c.restore()
    }
    // Strain: a size smaller than the body pulls into short tension wrinkles from each side
    // toward the middle, curving up toward the armpits, as tight cloth does
    const strain = (t0: number, t1: number, ratio: number | undefined) => {
      if (ratio === undefined || ratio >= 1) return
      const I = Math.min(1, (1 - ratio) * 12 + 0.3)
      c.save()
      c.globalCompositeOperation = 'source-atop'
      c.lineCap = 'round'
      const n = 3
      for (let k = 0; k < n; k++) {
        const e = this.edgesAt(m, rowT, t0 + ((t1 - t0) * (k + 0.5)) / n, sd.rowTorso)
        if (!e) continue
        const w = e.R.x - e.L.x
        const reach = w * (0.22 + 0.1 * ((k * 7) % 3)) * (0.7 + 0.3 * I)   // uneven lengths
        for (const side of [-1, 1]) {
          const edge = side < 0 ? e.L : e.R
          const x0 = edge.x - side * w * 0.03, y0 = edge.y - T * 0.035
          const x1 = edge.x - side * reach, y1 = edge.y + T * 0.012
          const draw = (dy: number, colour: string, a: number, lw: number) => {
            c.strokeStyle = colour; c.globalAlpha = a; c.lineWidth = lw
            c.beginPath()
            c.moveTo(x0, y0 + dy)
            c.quadraticCurveTo(edge.x - side * reach * 0.45, edge.y + dy + T * 0.018, x1, y1 + dy)
            c.stroke()
          }
          draw(0, '#000', 0.2 * I, Math.max(1.2, T * 0.008))
          draw(Math.max(1.5, T * 0.007), '#fff', 0.14 * I, Math.max(1, T * 0.005))
        }
      }
      c.restore()
    }
    strain(0.22, 0.5, shape.chest)
    strain(0.56, 0.8, shape.waist)
    strain(0.88, Math.min(1.1, tMax), shape.hip)
    // Folds: a size much looser than comfortable hangs in soft vertical folds from the chest down
    if (shape.loose > 0.12) {
      c.save()
      c.globalCompositeOperation = 'source-atop'
      c.lineCap = 'round'
      c.lineJoin = 'round'
      const fold = (u: number, lw: number, a: number) => {
        c.strokeStyle = '#000'; c.globalAlpha = a; c.lineWidth = lw
        c.beginPath()
        let first = true
        for (let k = 0; k <= 10; k++) {
          const e = this.edgesAt(m, rowT, 0.42 + ((tMax - 0.42) * k) / 10, sd.rowTorso)
          if (!e) continue
          const p = { x: e.L.x + (e.R.x - e.L.x) * u, y: e.L.y + (e.R.y - e.L.y) * u }
          if (first) { c.moveTo(p.x, p.y); first = false } else c.lineTo(p.x, p.y)
        }
        c.stroke()
      }
      // soft folds without a blur filter (that costs a lot every frame): a wide faint stroke, then a narrow one
      const a = 0.12 * Math.min(1, shape.loose * 1.4), wide = Math.max(3, T * 0.05 * ratioAt(shape, 1))
      for (const u of [0.22, 0.4, 0.63, 0.8]) { fold(u, wide, a * 0.6); fold(u, wide * 0.4, a) }
      c.restore()
    }
  }

  private fillMesh(c: CanvasRenderingContext2D, m: Mesh) {
    const d = m.dst
    if (d.length < 2) return
    c.beginPath()
    d.forEach((r, k) => (k ? c.lineTo(r[0].x, r[0].y) : c.moveTo(r[0].x, r[0].y)))
    for (let k = d.length - 1; k >= 0; k--) c.lineTo(d[k][d[k].length - 1].x, d[k][d[k].length - 1].y)
    c.closePath()
    c.fill()
  }

  private hugSrc: Uint8Array | null = null
  private hugR = -1
  private hugImg: ImageData | null = null
  private hugBase: Canvas | null = null
  private hugCanvas: Canvas | null = null
  /** Has the segmenter lost part of the torso? Under 85% of the torso between the joints marked
   *  as person: on a dark shirt in a moving video it dropped to about half for many frames, while
   *  on still test photos it holds the torso. */
  private torsoLost(m: { data: Uint8Array; w: number; h: number }, lm: Pt[], W: number, H: number): boolean {
    const q = [lm[12], lm[11], lm[23], lm[24]].map((p) => ({ x: (p.x * m.w) / W, y: (p.y * m.h) / H }))
    const x0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p.x)))), x1 = Math.min(m.w - 1, Math.ceil(Math.max(...q.map((p) => p.x))))
    const y0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p.y)))), y1 = Math.min(m.h - 1, Math.ceil(Math.max(...q.map((p) => p.y))))
    let n = 0, on = 0
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        let c = false
        for (let i = 0, j = 3; i < 4; j = i++) {
          const A = q[i], B = q[j]
          if ((A.y > y) !== (B.y > y) && x < ((B.x - A.x) * (y - A.y)) / (B.y - A.y) + A.x) c = !c
        }
        if (!c) continue
        n++
        if (m.data[y * m.w + x] !== 0) on++
      }
    }
    return n > 20 && on / n < 0.85
  }

  /** Trim the cloth to the person's outline (what they're wearing included) plus a little ease,
   *  so it follows the body (no box, no wing-like sleeves, no cloth across the gap between an arm
   *  and the waist). Below the hips the cloth keeps its own hanging shape; a looser size-aware
   *  size gets more room. */
  private hugMask(rig: Rig, torso: Mesh, lm: Pt[], W: number, H: number): Canvas | null {
    const m = this.lastMask
    if (!m || [11, 12, 23, 24].some((i) => !lm[i])) return null
    const T = rig.torsoLen
    const loose = rig.size ? Math.max(0, rig.size.shape.loose) : 0
    const r = Math.max(1, Math.round(T * Math.min(0.12, 0.035 + 0.25 * loose) * (m.w / W)))
    const hc = (this.hugCanvas = sized(this.hugCanvas, m.w, m.h))
    const h = hc.getContext('2d')!
    // The grown outline changes only when a new mask arrives (a few times a second), so it is
    // uploaded to its own canvas then and copied each frame (uploading it every frame cost ~½ fps).
    const base = (this.hugBase = sized(this.hugBase, m.w, m.h))
    if (this.hugSrc !== m.data || this.hugR !== r || !this.hugImg) {
      this.hugSrc = m.data; this.hugR = r
      const k = dilatePerson(m.data, m.w, m.h, r)
      const img = (this.hugImg = this.hugImg && this.hugImg.width === m.w && this.hugImg.height === m.h ? this.hugImg : h.createImageData(m.w, m.h))
      for (let i = 0; i < k.length; i++) img.data[i * 4 + 3] = k[i]
      base.getContext('2d')!.putImageData(img, 0, 0)
    }
    h.globalCompositeOperation = 'copy'
    h.drawImage(base, 0, 0)
    h.globalCompositeOperation = 'source-over'
    // The body's core is always body: the segmenter can call a dark shirt "background" for a few
    // frames (a moving person in a real video: the new cloth tore open and showed the old shirt).
    // When it has lost a good part of the torso between the joints (they sit inside the body),
    // that torso and a thin line along each upper arm are kept whatever the mask says. A mask
    // that holds the torso is left alone, so a still photo's fit doesn't change.
    if (this.torsoLost(m, lm, W, H)) {
      const sx = m.w / W, sy = m.h / H
      h.fillStyle = '#000'
      h.beginPath()
      ;[12, 11, 23, 24].forEach((i, k) => {
        const x = lm[i].x * sx, y = lm[i].y * sy
        if (k) h.lineTo(x, y); else h.moveTo(x, y)
      })
      h.closePath()
      h.fill()
      h.strokeStyle = '#000'
      h.lineCap = 'round'
      h.lineWidth = 0.1 * T * sx
      for (const [s, e] of [[11, 13], [12, 14]]) {
        if (!lm[e] || lm[e].v < 0.3) continue
        h.beginPath(); h.moveTo(lm[s].x * sx, lm[s].y * sy); h.lineTo(lm[e].x * sx, lm[e].y * sy); h.stroke()
      }
    }
    // Below the hips cloth hangs: a tee drops straight from the hips and a skirt flares, so there it
    // keeps its own shape instead of hugging shorts or legs.
    const d = torso.dst
    if (rig.firstFreeRow > 0 && rig.firstFreeRow < d.length) {
      // where a row sits along the body: 0 at the shoulders, 1 at the hips
      const sh = { x: (lm[11].x + lm[12].x) / 2, y: (lm[11].y + lm[12].y) / 2 }
      const hp = { x: (lm[23].x + lm[24].x) / 2, y: (lm[23].y + lm[24].y) / 2 }
      const ax = { x: hp.x - sh.x, y: hp.y - sh.y }, L2 = ax.x * ax.x + ax.y * ax.y || 1
      const tOf = (row: V[]) => { const p = row[Math.floor(row.length / 2)]; return ((p.x - sh.x) * ax.x + (p.y - sh.y) * ax.y) / L2 }
      let top = rig.firstFreeRow - 1
      // a long garment (kurta, dress) takes its own shape from the waist, where a skirt flares
      if (tOf(d[d.length - 1]) > 1.5) while (top > 1 && tOf(d[top - 1]) >= 0.6) top--
      const sx = m.w / W, sy = m.h / H
      // each row's leftmost and rightmost cloth point, front or back (turned side-on, the first
      // and last columns are the side seams, in the middle of the silhouette)
      const back = rig.back?.dst.length === d.length ? rig.back.dst : null
      const Ls: V[] = [], Rs: V[] = []
      for (let k = top; k < d.length; k++) {
        let L = d[k][0], R = d[k][d[k].length - 1]
        for (const row of back ? [d[k], back[k]] : [d[k]]) for (const p of row) { if (p.x < L.x) L = p; if (p.x > R.x) R = p }
        Ls.push(L); Rs.push(R)
      }
      h.fillStyle = '#000'
      h.beginPath()
      Ls.forEach((p, k) => (k ? h.lineTo(p.x * sx, p.y * sy) : h.moveTo(p.x * sx, p.y * sy)))
      for (let k = Rs.length - 1; k >= 0; k--) h.lineTo(Rs[k].x * sx, Rs[k].y * sy)
      h.closePath()
      h.fill()
    }
    // soften the outline's pixel steps before it is scaled up to the picture, then square the soft
    // edge (see trim; drawing a canvas onto itself works from a copy)
    const soft = (this.hugSoft = sized(this.hugSoft, m.w, m.h))
    const sc = soft.getContext('2d')!
    sc.globalCompositeOperation = 'source-over'
    sc.clearRect(0, 0, m.w, m.h)
    sc.filter = 'blur(0.8px)'
    sc.drawImage(hc, 0, 0)
    sc.filter = 'none'
    sc.globalCompositeOperation = 'destination-in'
    sc.drawImage(soft, 0, 0)
    sc.globalCompositeOperation = 'source-over'
    return soft
  }
  private hugSoft: Canvas | null = null

  private personSrc: Uint8Array | null = null
  private personCanvas: Canvas | null = null
  private personAlpha(): Canvas | null {
    const m = this.lastMask
    if (!m) return null
    if (this.personSrc !== m.data || !this.personCanvas) {
      this.personSrc = m.data
      const pc = (this.personCanvas = sized(this.personCanvas, m.w, m.h))
      const px = pc.getContext('2d')!
      const img = px.createImageData(m.w, m.h)
      for (let i = 0; i < m.data.length; i++) img.data[i * 4 + 3] = m.data[i] !== 0 ? 255 : 0
      px.putImageData(img, 0, 0)
    }
    return this.personCanvas
  }

  private greyCanvas: Canvas | null = null
  /** The frame in greyscale at half size; off the person (when the outline is known) it is the
   *  person's average brightness, so blurring for light or folds never mixes in a bright wall or
   *  a dark doorway, which would ring the cloth's edges with a glow or a shadow. */
  private personGrey(source: CanvasImageSource, sw: number, sh: number, masked: boolean): Canvas {
    const gc = (this.greyCanvas = sized(this.greyCanvas, sw, sh))
    const g = gc.getContext('2d')!
    g.globalCompositeOperation = 'source-over'
    g.filter = 'grayscale(1)'
    g.drawImage(source, 0, 0, sw, sh)
    g.filter = 'none'
    const person = masked ? this.personAlpha() : null
    if (person) {
      const v = Math.round(255 * Math.min(1, 0.92 / this.brightness)) // measureBrightness maps the torso's average to 0.92
      g.globalCompositeOperation = 'destination-in'
      g.drawImage(person, 0, 0, sw, sh)
      g.globalCompositeOperation = 'destination-over'
      g.fillStyle = `rgb(${v},${v},${v})`
      g.fillRect(0, 0, sw, sh)
      g.globalCompositeOperation = 'source-over'
    }
    return gc
  }

  private fold: Canvas | null = null
  private foldBig: Canvas | null = null
  /** Grey fold map centred on mid-grey: the frame's greyscale with fine detail (print, buttons,
   *  weave) blurred away and broad light (the multiply layer's job) taken out, leaving folds and
   *  creases. Outside the person it is flat mid-grey, so walls and doors don't print onto the
   *  cloth's edges. Built as ½·blurSmall + ½·(1 − blurBig) = ½ + ½·(small − big). */
  private foldMap(grey: Canvas, T: number, W: number, H: number, masked: boolean): Canvas {
    const sw = Math.round(W / 2), sh = Math.round(H / 2)
    const fm = (this.fold = sized(this.fold, sw, sh))
    const f = fm.getContext('2d')!
    const bw = Math.max(8, Math.round(W / 8)), bh = Math.max(8, Math.round(H / 8))
    const big = (this.foldBig = sized(this.foldBig, bw, bh))
    const b = big.getContext('2d')!
    b.filter = `invert(1) blur(${Math.max(1, (T * 0.06) / 8).toFixed(1)}px)` // broad light, at ⅛ size (cheap)
    b.drawImage(grey, 0, 0, bw, bh)
    b.filter = 'none'
    f.globalCompositeOperation = 'source-over'
    f.globalAlpha = 1
    f.filter = `blur(${Math.max(0.8, (T * 0.012) / 2).toFixed(1)}px)` // seams, buttons, weave gone
    f.drawImage(grey, 0, 0, sw, sh)
    f.filter = 'none'
    f.globalAlpha = 0.5
    f.imageSmoothingEnabled = true
    f.drawImage(big, 0, 0, sw, sh)
    f.globalAlpha = 1
    const person = masked ? this.personAlpha() : null
    if (person) {
      f.globalCompositeOperation = 'destination-in'
      f.drawImage(person, 0, 0, sw, sh)
      f.globalCompositeOperation = 'destination-over'
      f.fillStyle = '#808080'
      f.fillRect(0, 0, sw, sh)
    }
    // boost gentle creases, then cap hard edges (see FOLD_CAP)
    const out = (this.foldOut = sized(this.foldOut, sw, sh))
    const o = out.getContext('2d')!
    o.globalCompositeOperation = 'source-over'
    o.filter = `contrast(${FOLD_GAIN})`
    o.drawImage(fm, 0, 0)
    o.filter = 'none'
    const level = (v: number) => { const k = Math.round(255 * v); return `rgb(${k},${k},${k})` }
    o.globalCompositeOperation = 'lighten'
    o.fillStyle = level(0.5 - FOLD_CAP)
    o.fillRect(0, 0, sw, sh)
    o.globalCompositeOperation = 'darken'
    o.fillStyle = level(0.5 + FOLD_CAP)
    o.fillRect(0, 0, sw, sh)
    o.globalCompositeOperation = 'source-over'
    f.globalCompositeOperation = 'source-over'
    return out
  }
  private foldOut: Canvas | null = null

  private measureBrightness(source: CanvasImageSource, rig: Rig, W: number, H: number) {
    // Average luminance inside the torso; the shading layer is brightened so that average maps
    // to near-white, which keeps the cloth's own colour and only adds light and shadow.
    const pts = rig.torso.dst.flat()
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
    const x0 = Math.max(0, Math.min(...xs)), x1 = Math.min(W, Math.max(...xs))
    const y0 = Math.max(0, Math.min(...ys)), y1 = Math.min(H, Math.max(...ys))
    if (x1 - x0 < 4 || y1 - y0 < 4) return this.brightness
    const probe = document.createElement('canvas')
    probe.width = probe.height = 24
    const p = probe.getContext('2d', { willReadFrequently: true })!
    p.drawImage(source, x0, y0, x1 - x0, y1 - y0, 0, 0, 24, 24)
    const d = p.getImageData(0, 0, 24, 24).data
    let sum = 0
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    const mean = sum / (d.length / 4) / 255
    return Math.min(3.2, Math.max(0.9, 0.92 / Math.max(0.05, mean)))
  }

  private shadeCanvas: Canvas | null = null
  /** Grey map: white where fabric faces the camera, darker as it turns away (opaque fills, so
   *  neighbouring strips don't leave seams). */
  private shadeMap(W: number, H: number, meshes: Mesh[]): Canvas {
    const sc = (this.shadeCanvas = sized(this.shadeCanvas, W, H))
    const x = sc.getContext('2d')!
    x.globalCompositeOperation = 'source-over'
    x.fillStyle = '#fff'
    x.fillRect(0, 0, W, H)
    const grey = (l: number) => { const v = Math.round(255 * (0.5 + 0.5 * Math.pow(Math.max(0, Math.min(1, l)), 0.8))); return `rgb(${v},${v},${v})` }
    const mid = (p: V, q: V) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
    for (const m of meshes) {
      if (!m.lit) continue
      for (let r = 0; r < m.dst.length - 1; r++) {
        for (let i = 0; i < m.dst[r].length - 1; i++) {
          if (!quadVisible(m, r, i)) continue
          const d00 = m.dst[r][i], d01 = m.dst[r][i + 1], d10 = m.dst[r + 1][i], d11 = m.dst[r + 1][i + 1]
          const L = mid(d00, d10), R = mid(d01, d11)
          const grad = x.createLinearGradient(L.x, L.y, R.x, R.y)
          grad.addColorStop(0, grey((m.lit[r][i] + m.lit[r + 1][i]) / 2))
          grad.addColorStop(1, grey((m.lit[r][i + 1] + m.lit[r + 1][i + 1]) / 2))
          x.fillStyle = grad
          const cxm = (d00.x + d01.x + d10.x + d11.x) / 4, cym = (d00.y + d01.y + d10.y + d11.y) / 4
          const grow = (p: V) => { const dx = p.x - cxm, dy = p.y - cym, l = Math.hypot(dx, dy) || 1; return { x: p.x + (dx / l) * 1.5, y: p.y + (dy / l) * 1.5 } }
          const [g0, g1, g2, g3] = [grow(d00), grow(d01), grow(d11), grow(d10)]
          x.beginPath(); x.moveTo(g0.x, g0.y); x.lineTo(g1.x, g1.y); x.lineTo(g2.x, g2.y); x.lineTo(g3.x, g3.y); x.closePath(); x.fill()
        }
      }
    }
    return sc
  }

  private drawOccluders(ctx: CanvasRenderingContext2D, source: CanvasImageSource, lm: Pt[], rig: Rig, W: number, H: number, away = false) {
    const { data, w, h } = this.lastMask!
    // Zone where body skin may cover the cloth: thick strokes along forearms and hands.
    const zone = (this.zone = sized(this.zone, w, h))
    const z = zone.getContext('2d', { willReadFrequently: true })!
    z.clearRect(0, 0, w, h)
    z.strokeStyle = '#fff'
    z.lineCap = 'round'
    z.lineJoin = 'round'
    z.lineWidth = (rig.torsoLen * 0.22) * (w / W)
    const P = (i: number) => ({ x: lm[i].x * (w / W), y: lm[i].y * (h / H) })
    // The tracker's confidence for an arm hanging at the side can be low (0.16–0.20 on a test
    // photo) though it sits right on it; an arm hidden behind the body reads 0.05–0.09.
    for (const chain of [[13, 15, 19], [14, 16, 20], [15, 17], [15, 21], [16, 18], [16, 22]]) {
      if (chain.some((i) => !lm[i] || lm[i].v < 0.12)) continue
      z.beginPath()
      chain.forEach((i, k) => { const p = P(i); if (k) z.lineTo(p.x, p.y); else z.moveTo(p.x, p.y) })
      z.stroke()
    }
    const zd = z.getImageData(0, 0, w, h).data

    const occMask = (this.occMask = sized(this.occMask, w, h))
    const om = occMask.getContext('2d')!
    const img = om.createImageData(w, h)
    for (let i = 0; i < data.length; i++) {
      const cat = data[i]
      // Back to the camera: only hair falls over the cloth; hands are behind the body.
      const keep = away ? cat === 1 : cat === 1 || cat === 3 || (cat === 2 && zd[i * 4 + 3] > 0)
      img.data[i * 4 + 3] = keep ? 255 : 0
    }
    om.putImageData(img, 0, 0)

    const occ = (this.occ = sized(this.occ, W, H))
    const o = occ.getContext('2d')!
    o.globalCompositeOperation = 'source-over'
    o.clearRect(0, 0, W, H)
    o.drawImage(source, 0, 0, W, H)
    o.globalCompositeOperation = 'destination-in'
    o.imageSmoothingEnabled = true
    o.filter = `blur(${Math.max(1.5, rig.torsoLen * 0.012)}px)` // soft edges so hands blend into the cloth
    o.drawImage(occMask, 0, 0, W, H)
    o.filter = 'none'
    o.globalCompositeOperation = 'source-over'
    ctx.drawImage(occ, 0, 0)
  }
}
