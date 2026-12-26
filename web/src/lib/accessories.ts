/**
 * Phase 5 · Accessory Try-On, in the browser. Frames never leave the device.
 *
 * Trackers (MediaPipe, Apache-2.0): Face Landmarker (478 points incl. irises) and Hand
 * Landmarker (21 points per hand). Pose (shoulders) comes from the Trial Room's body tracker.
 *
 * Placement (camera coordinates, not mirrored; the subject's right side is on the image left):
 *   glasses   the two lens centres go on the two eye centres (similarity transform), and the
 *             frame sits ~12 mm in front of the eyes, so it shifts as the head turns
 *   earrings  hang from the earlobes and swing as a damped pendulum driven by head movement;
 *             the far earring hides when the head turns; hair is drawn back over them
 *   necklace  the chain's two ends go on the sides of the neck; a pendant without a chain gets
 *             one drawn in its own metal colour
 *   tikka     hangs from the hair parting onto the forehead
 *   nose pin  on the nostril (left by default, as is common in India)
 *   watch     across the back of the wrist, strap clipped to the wrist's width
 *   bangle    round the wrist, a little up the arm; ring on the ring finger below the knuckle
 * Sizes are relative to the face or hand, so they hold at any distance; a size slider adjusts.
 *
 * Frame Fit: the iris is ~11.7 mm across in adults, so it gives mm per pixel; the face width at
 * the temples then suggests a glasses frame size.
 */

import type { FaceLandmarker, HandLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision'

// ------------------------------------------------------------------ trackers

let faceLoading: Promise<FaceLandmarker> | null = null
export function loadFace(): Promise<FaceLandmarker> {
  if (!faceLoading) {
    faceLoading = (async () => {
      const { FilesetResolver, FaceLandmarker } = await import('@mediapipe/tasks-vision')
      const files = await FilesetResolver.forVisionTasks('/mediapipe')
      const make = (delegate: 'GPU' | 'CPU') => FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/mediapipe/face_landmarker.task', delegate }, runningMode: 'VIDEO', numFaces: 1,
      })
      try { return await make('GPU') } catch { return await make('CPU') }
    })()
    faceLoading.catch(() => { faceLoading = null })
  }
  return faceLoading
}

let handLoading: Promise<HandLandmarker> | null = null
export function loadHands(): Promise<HandLandmarker> {
  if (!handLoading) {
    handLoading = (async () => {
      const { FilesetResolver, HandLandmarker } = await import('@mediapipe/tasks-vision')
      const files = await FilesetResolver.forVisionTasks('/mediapipe')
      const make = (delegate: 'GPU' | 'CPU') => HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: '/mediapipe/hand_landmarker.task', delegate }, runningMode: 'VIDEO', numHands: 2,
      })
      try { return await make('GPU') } catch { return await make('CPU') }
    })()
    handLoading.catch(() => { handLoading = null })
  }
  return handLoading
}

// ------------------------------------------------------------------ data

export type Role = 'glasses' | 'earring' | 'necklace' | 'pendant' | 'watch' | 'ring' | 'bangle' | 'nosepin' | 'tikka'
export type Anchors = {
  aspect?: number; lensL?: number[]; lensR?: number[]; symmetry?: number; hook?: number[]; endL?: number[]; endR?: number[]
  bottom?: number[]; hasChain?: boolean; dial?: number[]; dialW?: number; centre?: number[]
}
export type AccPart = { role: Role; img: HTMLImageElement; anchors: Anchors; side?: 'left' | 'right' | 'both' }
export type Accessory = { id: string; name: string; kind: string; thumb: string; parts: AccPart[]; size: number; hand?: 'left' | 'right'; noseSide?: 'left' | 'right' }

export const FACE_ROLES: Role[] = ['glasses', 'earring', 'necklace', 'pendant', 'nosepin', 'tikka']
export const HAND_ROLES: Role[] = ['watch', 'ring', 'bangle']

/** Built-in samples (original artwork), with exact anchors from their drawings. */
export const ACC_SAMPLES: { id: string; name: string; kind: string; src: string; parts: { role: Role; anchors: Anchors; side?: 'both' }[] }[] = [
  { id: 'aviators', name: 'Aviator sunglasses', kind: 'glasses', src: '/samples/acc/aviators.svg', parts: [{ role: 'glasses', anchors: { lensL: [0.275, 0.49], lensR: [0.725, 0.49], symmetry: 1 } }] },
  { id: 'jhumka', name: 'Gold jhumkas', kind: 'earrings', src: '/samples/acc/jhumka.svg', parts: [{ role: 'earring', side: 'both', anchors: { hook: [0.5, 0.012], aspect: 330 / 160 } }] },
  { id: 'kundan', name: 'Kundan necklace', kind: 'necklace', src: '/samples/acc/necklace.svg', parts: [{ role: 'necklace', anchors: { endL: [0.023, 0.023], endR: [0.977, 0.023], hasChain: true } }] },
  { id: 'watch', name: 'Leather watch', kind: 'watch', src: '/samples/acc/watch.svg', parts: [{ role: 'watch', anchors: { dial: [0.5, 0.5], dialW: 0.933 } }] },
  { id: 'ring', name: 'Diamond ring', kind: 'ring', src: '/samples/acc/ring.svg', parts: [{ role: 'ring', anchors: { centre: [0.5, 0.6] } }] },
  { id: 'bangles', name: 'Bangles', kind: 'bangle', src: '/samples/acc/bangles.svg', parts: [{ role: 'bangle', anchors: { centre: [0.5, 0.5] } }] },
  { id: 'tikka', name: 'Maang tikka', kind: 'tikka', src: '/samples/acc/tikka.svg', parts: [{ role: 'tikka', anchors: { hook: [0.5, 0.0] } }] },
  { id: 'nosepin', name: 'Nose pin', kind: 'nosepin', src: '/samples/acc/nosepin.svg', parts: [{ role: 'nosepin', anchors: { centre: [0.5, 0.5] } }] },
]

// ------------------------------------------------------------------ geometry

type P = { x: number; y: number }
const sub = (a: P, b: P) => ({ x: a.x - b.x, y: a.y - b.y })
const add = (a: P, b: P) => ({ x: a.x + b.x, y: a.y + b.y })
const mul = (a: P, k: number) => ({ x: a.x * k, y: a.y * k })
const len = (a: P) => Math.hypot(a.x, a.y) || 1e-6
const unit = (a: P) => mul(a, 1 / len(a))
const mid = (a: P, b: P) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const lerp = (a: P, b: P, t: number) => add(a, mul(sub(b, a), t))
const perp = (a: P) => ({ x: -a.y, y: a.x })
const ang = (a: P) => Math.atan2(a.y, a.x)

/** Draw img so that its point src (px) lands on dst, rotated by angle, scaled to widthPx. */
function drawAt(ctx: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, src: P, dst: P, widthPx: number, angle: number, flip = false) {
  const k = widthPx / img.width
  ctx.save()
  ctx.translate(dst.x, dst.y)
  ctx.rotate(angle)
  ctx.scale(flip ? -k : k, k)
  ctx.drawImage(img, -src.x, -src.y)
  ctx.restore()
}

/** Map two image points (px) onto two screen points: a similarity transform. */
function drawTwoPoint(ctx: CanvasRenderingContext2D, img: CanvasImageSource, s1: P, s2: P, d1: P, d2: P) {
  const k = len(sub(d2, d1)) / len(sub(s2, s1))
  const a = ang(sub(d2, d1)) - ang(sub(s2, s1))
  ctx.save()
  ctx.translate(d1.x, d1.y)
  ctx.rotate(a)
  ctx.scale(k, k)
  ctx.drawImage(img, -s1.x, -s1.y)
  ctx.restore()
}

/** A damped pendulum hanging from a moving pivot (screen px). angle 0 = straight down. */
export class Pendulum {
  angle = 0
  vel = 0
  private last: P | null = null
  private lastV: P = { x: 0, y: 0 }
  step(pivot: P, length: number, dt: number, gPx: number) {
    if (!this.last || dt <= 0) { this.last = pivot; return 0 }
    const v = mul(sub(pivot, this.last), 1 / dt)
    const a = mul(sub(v, this.lastV), 1 / dt)
    this.last = pivot
    this.lastV = v
    // θ'' = −(g/L)·sinθ − (a_x·cosθ + a_y·sinθ)/L − c·θ'
    const L = Math.max(4, length)
    const acc = -(gPx / L) * Math.sin(this.angle) - (Math.max(-6000, Math.min(6000, a.x)) * Math.cos(this.angle)) / L * 0.5 - 3.2 * this.vel
    this.vel += acc * dt
    this.vel = Math.max(-12, Math.min(12, this.vel))
    this.angle = Math.max(-0.9, Math.min(0.9, this.angle + this.vel * dt))
    return this.angle
  }
  reset() { this.angle = 0; this.vel = 0; this.last = null }
}

export type Face = { lm: P[]; faceW: number; faceH: number; yaw: number; roll: number; mmPerPx: number; up: P }

/** Face measures from 478 normalised landmarks. */
export function faceOf(raw: NormalizedLandmark[], W: number, H: number): Face {
  const lm = raw.map((p) => ({ x: p.x * W, y: p.y * H }))
  const faceW = len(sub(lm[454], lm[234]))
  const faceH = len(sub(lm[152], lm[10]))
  const dR = len(sub(lm[1], lm[234])), dL = len(sub(lm[1], lm[454]))
  const yaw = Math.asin(Math.max(-1, Math.min(1, ((dR - dL) / (dR + dL)) * 1.6)))
  const eyeR = mid(lm[33], lm[133]), eyeL = mid(lm[362], lm[263])
  const roll = ang(sub(eyeL, eyeR))
  const iris = lm.length > 476 ? (len(sub(lm[469], lm[471])) + len(sub(lm[474], lm[476]))) / 2 : faceW * 0.084
  const up = unit(sub(lm[10], lm[152]))
  return { lm, faceW, faceH, yaw, roll, mmPerPx: 11.7 / Math.max(1, iris), up }
}

/** Earlobe positions (subject's right = image left first), estimated from the face outline. */
export function earlobes(f: Face): [P, P] {
  const { lm } = f
  const down = mul(f.up, -1)
  const out = (side: number) => mul(unit(sub(side ? lm[454] : lm[234], lm[1])), f.faceW * 0.03)
  const r = add(add(lerp(lm[234], lm[132], 0.62), out(0)), mul(down, f.faceH * 0.02))
  const l = add(add(lerp(lm[454], lm[361], 0.62), out(1)), mul(down, f.faceH * 0.02))
  return [r, l]
}

export type Hand = { lm: P[]; side: 'left' | 'right' }

// ------------------------------------------------------------------ renderer

/** Where a watch sits on a hand: centre, the direction across the wrist, and sizes (px). */
export function watchSpot(h: Hand) {
  const lm = h.lm
  const handW = len(sub(lm[5], lm[17]))
  const palm = len(sub(lm[9], lm[0]))
  const toArm = unit(sub(lm[0], lm[9])) // from the knuckles toward the elbow
  // On a real wrist (test photo with a worn watch) the watch sits right at MediaPipe's wrist point.
  return { centre: add(lm[0], mul(toArm, palm * 0.06)), across: perp(toArm), handW, palm, toArm }
}

/** Where a ring sits: on the ring finger, ~60% of the way from the knuckle to the middle joint
 *  (checked against a real ring in the CC0 hands photo). */
export function ringSpot(h: Hand) {
  const lm = h.lm
  return { centre: lerp(lm[13], lm[14], 0.6), along: unit(sub(lm[14], lm[13])), handW: len(sub(lm[5], lm[17])) }
}

export class AccessoryRenderer {
  private swing = new Map<string, Pendulum>()
  private fitSamples: number[] = []
  private chainColour = new WeakMap<HTMLImageElement, string>()

  reset() { this.swing.forEach((p) => p.reset()); this.fitSamples = [] }

  /** Frame Fit: median face width (mm) over recent front-facing frames. */
  frameFit(): { faceMm: number; size: 'S' | 'M' | 'L'; frame: string } | null {
    if (this.fitSamples.length < 8) return null
    const s = [...this.fitSamples].sort((a, b) => a - b)
    const mm = s[Math.floor(s.length / 2)]
    const size = mm < 128 ? 'S' : mm < 138 ? 'M' : 'L'
    const frame = size === 'S' ? '125–130 mm wide (lens 48–50)' : size === 'M' ? '131–138 mm wide (lens 51–53)' : '139–148 mm wide (lens 54–57)'
    return { faceMm: Math.round(mm), size, frame }
  }

  draw(ctx: CanvasRenderingContext2D, items: Accessory[], face: Face | null, hands: Hand[], shoulders: [P, P] | null, dt: number) {
    if (face && Math.abs(face.yaw) < 0.3) {
      // temple-to-temple width: the outline at eye level is a little inside the temples, and a
      // slightly turned face shows its width shortened by cos(yaw)
      this.fitSamples.push((face.faceW * face.mmPerPx * 0.96) / Math.cos(face.yaw))
      if (this.fitSamples.length > 60) this.fitSamples.shift()
    }
    const shadow = (blur: number) => { ctx.shadowColor = 'rgba(0,0,0,0.28)'; ctx.shadowBlur = blur; ctx.shadowOffsetY = blur * 0.35 }
    // back to front: neck → ears → face items → wrists/fingers
    const order: Role[] = ['necklace', 'pendant', 'tikka', 'earring', 'nosepin', 'glasses', 'bangle', 'watch', 'ring']
    for (const role of order) {
      for (const it of items) {
        for (const part of it.parts) {
          if (part.role !== role) continue
          ctx.save()
          if (FACE_ROLES.includes(role) && face) {
            shadow(face.faceW * 0.02)
            this.drawFacePart(ctx, it, part, face, shoulders, dt)
          } else if (HAND_ROLES.includes(role) && hands.length) {
            const h = hands.find((x) => x.side === (it.hand ?? 'left')) ?? hands[0]
            shadow(len(sub(h.lm[5], h.lm[17])) * 0.05)
            this.drawHandPart(ctx, it, part, h)
          }
          ctx.restore()
        }
      }
    }
  }

  private drawFacePart(ctx: CanvasRenderingContext2D, it: Accessory, part: AccPart, f: Face, shoulders: [P, P] | null, dt: number) {
    const { img, anchors: a } = part
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height
    const at = (q?: number[]) => ({ x: (q?.[0] ?? 0.5) * W, y: (q?.[1] ?? 0.5) * H })
    const lm = f.lm
    const size = it.size
    const down = mul(f.up, -1)
    if (part.role === 'glasses') {
      const eyeR = mid(lm[33], lm[133]), eyeL = mid(lm[362], lm[263])
      // frames sit ~12 mm in front of the eyes: they shift sideways as the head turns
      const shift = { x: Math.sin(f.yaw) * (12 / f.mmPerPx), y: 0 }
      const c = mid(eyeR, eyeL)
      // lens centres sit a touch wider than the pupils on most frames
      const d1 = add(lerp(c, eyeR, size * 1.06), shift), d2 = add(lerp(c, eyeL, size * 1.06), shift)
      drawTwoPoint(ctx, img, at(a.lensL), at(a.lensR), d1, d2)
      return
    }
    if (part.role === 'earring') {
      const lobes = earlobes(f)
      const sides: [number, boolean][] = part.side === 'left' ? [[0, false]] : part.side === 'right' ? [[1, false]] : [[0, false], [1, true]]
      for (const [i, flip] of sides) {
        // turned to their left (yaw > 0): their left ear (image right, i = 1) is hidden
        if ((i === 1 && f.yaw > 0.5) || (i === 0 && f.yaw < -0.5)) continue
        const base = (a.aspect ?? H / W) > 1.6 ? 0.17 : 0.09
        const width = f.faceW * base * size
        const hook = at(a.hook ?? [0.5, 0])
        const lengthPx = (H - hook.y) * (width / W) * 0.6
        const key = `${it.id}-${i}`
        if (!this.swing.has(key)) this.swing.set(key, new Pendulum())
        const gPx = 9810 / f.mmPerPx // gravity in px/s² at this distance
        const th = this.swing.get(key)!.step(lobes[i], lengthPx, dt, gPx)
        drawAt(ctx, img, hook, lobes[i], width, th, flip)
      }
      return
    }
    if (part.role === 'necklace' || part.role === 'pendant') {
      const chin = lm[152]
      let neckC = add(chin, mul(down, f.faceH * 0.5))
      let tilt = 0
      if (shoulders) {
        const sm = mid(shoulders[0], shoulders[1])
        const span = len(sub(shoulders[1], shoulders[0]))
        neckC = { x: (sm.x + chin.x) / 2, y: Math.min(sm.y - span * 0.12, neckC.y + f.faceH * 0.15) }
        tilt = ang(sub(shoulders[1], shoulders[0]))
        if (Math.abs(tilt) > Math.PI / 2) tilt = 0
      }
      const across = { x: Math.cos(tilt), y: Math.sin(tilt) }
      const half = f.faceW * 0.42 * size
      const endR = sub(add(neckC, mul(down, -f.faceH * 0.08)), mul(across, half))
      const endL = add(add(neckC, mul(down, -f.faceH * 0.08)), mul(across, half))
      if (part.role === 'necklace' && a.endL && a.endR && a.hasChain !== false) {
        drawTwoPoint(ctx, img, at(a.endL), at(a.endR), endR, endL)
        return
      }
      // pendant only: draw a chain in its metal colour, then hang the pendant
      const hookAt = add(neckC, mul(down, f.faceH * 0.42 * size))
      ctx.save()
      ctx.shadowColor = 'transparent'
      ctx.strokeStyle = this.metal(img)
      ctx.lineWidth = Math.max(1.5, f.faceW * 0.012)
      ctx.beginPath()
      ctx.moveTo(endR.x, endR.y)
      ctx.quadraticCurveTo(endR.x + (hookAt.x - endR.x) * 0.15, hookAt.y, hookAt.x, hookAt.y)
      ctx.quadraticCurveTo(endL.x - (endL.x - hookAt.x) * 0.15, hookAt.y, endL.x, endL.y)
      ctx.stroke()
      ctx.restore()
      drawAt(ctx, img, at(a.hook ?? [0.5, 0]), hookAt, f.faceW * 0.2 * size, tilt)
      return
    }
    if (part.role === 'tikka') {
      const top = add(lm[10], mul(f.up, f.faceH * 0.1))
      drawAt(ctx, img, at(a.hook ?? [0.5, 0]), top, f.faceW * 0.2 * size, f.roll)
      return
    }
    if (part.role === 'nosepin') {
      const leftSide = (it.noseSide ?? 'left') === 'left'
      if ((leftSide && f.yaw < -0.4) || (!leftSide && f.yaw > 0.4)) return
      // the outer edge of the nostril wing
      const ala = leftSide ? lerp(lm[327], lm[358], 0.3) : lerp(lm[98], lm[129], 0.3)
      drawAt(ctx, img, at(a.centre), ala, f.faceW * 0.055 * size, f.roll)
    }
  }

  private drawHandPart(ctx: CanvasRenderingContext2D, it: Accessory, part: AccPart, h: Hand) {
    const { img, anchors: a } = part
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height
    const at = (q?: number[]) => ({ x: (q?.[0] ?? 0.5) * W, y: (q?.[1] ?? 0.5) * H })
    const { handW, palm, toArm, across, centre: wc } = watchSpot(h)
    const lm = h.lm
    const size = it.size
    if (part.role === 'watch') {
      const c = wc
      const dialPx = handW * 0.52 * size
      const width = dialPx / (a.dialW ?? 0.9)
      // strap runs across the wrist: the image's vertical axis along "across"
      const angle = ang(across) - Math.PI / 2
      const wrist = handW * 0.78
      ctx.save()
      // only the part of the strap over the wrist shows; the rest wraps round behind
      ctx.translate(c.x, c.y)
      ctx.rotate(ang(across))
      ctx.beginPath()
      ctx.rect(-wrist / 2, -width, wrist, width * 2)
      ctx.restore()
      ctx.clip()
      drawAt(ctx, img, at(a.dial), c, width, angle)
      return
    }
    if (part.role === 'bangle') {
      const c = add(lm[0], mul(toArm, palm * 0.1))
      drawAt(ctx, img, at(a.centre), c, handW * 1.0 * size, ang(across))
      return
    }
    if (part.role === 'ring') {
      const r = ringSpot(h)
      drawAt(ctx, img, at(a.centre), r.centre, handW * 0.3 * size, ang(perp(r.along)) + Math.PI)
    }
  }

  /** The metal colour of a pendant (gold or silver), for the chain drawn above it. */
  private metal(img: HTMLImageElement): string {
    const hit = this.chainColour.get(img)
    if (hit) return hit
    const c = document.createElement('canvas')
    c.width = c.height = 16
    const x = c.getContext('2d', { willReadFrequently: true })!
    x.drawImage(img, 0, 0, 16, 16)
    const d = x.getImageData(0, 0, 16, 16).data
    let r = 0, g = 0, b = 0, n = 0
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++ }
    const col = n ? (r / n > b / n + 25 ? '#c9a043' : '#c7cbd1') : '#c9a043'
    this.chainColour.set(img, col)
    return col
  }
}

/** Load an accessory's parts from the server's reply (images as data URLs, anchors as fractions). */
export async function partsFrom(parts: { role: Role; image: string; anchors: Anchors; side?: 'left' | 'right' | 'both' }[]): Promise<AccPart[]> {
  return Promise.all(parts.map(async (p) => ({ role: p.role, anchors: p.anchors, side: p.side, img: await loadImg(p.image) })))
}

export function loadImg(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src })
}

export type HandResult = { landmarks: NormalizedLandmark[][]; handedness?: { categoryName: string }[][] }

/** Hands from MediaPipe, with the subject's own left/right (labels assume a mirrored image). */
export function handsOf(res: HandResult, W: number, H: number): Hand[] {
  return (res.landmarks ?? []).map((lm, i) => {
    const label = res.handedness?.[i]?.[0]?.categoryName ?? 'Left'
    // Checked on a photo with the backs of both hands to the camera (as when showing a watch):
    // on an unmirrored image MediaPipe's label is the person's own hand.
    return { lm: lm.map((p) => ({ x: p.x * W, y: p.y * H })), side: label === 'Left' ? 'left' : 'right' }
  })
}
