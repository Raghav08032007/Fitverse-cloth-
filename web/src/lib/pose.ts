import type { NormalizedLandmark, PoseLandmarker } from '@mediapipe/tasks-vision'

/** MediaPipe Pose running in the browser. Frames never leave the device.
 *  'lite' is the fast model (phones, Body Scan coaching); 'full' is more accurate, notably for
 *  turned bodies, hands in pockets and arms against the body, and runs well on laptops. */
export type PoseModel = 'lite' | 'full'
const loading: Partial<Record<PoseModel, Promise<PoseLandmarker>>> = {}

export function loadPose(model: PoseModel = 'lite'): Promise<PoseLandmarker> {
  if (!loading[model]) {
    const p = (async () => {
      const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
      const files = await FilesetResolver.forVisionTasks('/mediapipe')
      const make = (delegate: 'GPU' | 'CPU') =>
        PoseLandmarker.createFromOptions(files, {
          baseOptions: { modelAssetPath: `/mediapipe/pose_landmarker_${model}.task`, delegate },
          runningMode: 'VIDEO',
          numPoses: 1,
        })
      try {
        return await make('GPU')
      } catch {
        return await make('CPU')
      }
    })()
    loading[model] = p
    p.catch(() => { delete loading[model] })
  }
  return loading[model]!
}

/** The pose model for the Trial Room on this device: the accurate one, except on phones and
 *  tablets, where the fast one keeps the live camera smooth. */
export function tryOnPoseModel(): PoseModel {
  if (typeof navigator === 'undefined') return 'full'
  const phone = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 820)
  return phone ? 'lite' : 'full'
}

export type Pt = { x: number; y: number; v: number }

/** One Euro filter for a 2D point (Casiez et al., CHI 2012): a low-pass filter whose cutoff
 *  rises with speed, so a still point is smoothed hard and a moving one barely lags. */
class Euro2 {
  x = 0; y = 0; vx = 0; vy = 0; private rx = 0; private ry = 0; private ready = false
  /** speedK turns px/s into the units beta expects (body sizes, so near and far work alike). */
  step(px: number, py: number, dt: number, minCutoff: number, beta: number, dCutoff: number, speedK: number) {
    if (!this.ready) { this.x = this.rx = px; this.y = this.ry = py; this.ready = true; return }
    const alpha = (cut: number) => { const r = 2 * Math.PI * cut * dt; return r / (r + 1) }
    const ad = alpha(dCutoff)
    this.vx = ad * ((px - this.rx) / dt) + (1 - ad) * this.vx
    this.vy = ad * ((py - this.ry) / dt) + (1 - ad) * this.vy
    const a = alpha(minCutoff + beta * Math.hypot(this.vx, this.vy) * speedK)
    this.x = a * px + (1 - a) * this.x; this.y = a * py + (1 - a) * this.y
    this.rx = px; this.ry = py
  }
}

/** The body, or a joint away from it, jumping more than this × the body's size in one frame is suspect. */
const GATE = 0.05

/**
 * Landmark smoothing so the garment neither jitters at rest nor trails behind when you move.
 *
 * The body's centre (shoulders and hips) and each joint's place relative to it are smoothed
 * separately, each with a One Euro filter. Moving the whole body (a jump, a step aside) then
 * goes through the quick centre filter with little lag, while a joint's own jitter is smoothed
 * hard. Legs swing fast from rest (a knee lifting), so their speed is followed sooner and the hem
 * keeps up with the knee.
 * Bad frames: a sudden jump of the whole body, or of one joint away from the body, that its speed
 * doesn't explain is held back for one frame; a real move is still there next frame and goes
 * through (never two frames running, so a real move costs at most one frame).
 * `alpha` 1 turns smoothing off (a still photo).
 */
export class Smoother {
  private centre = new Euro2()
  private rel: Euro2[] = []
  private held: boolean[] = []
  private bodyHeld = false
  private lastT = -1
  private off: boolean
  private minCutoff: number
  private beta: number
  private dCutoff: number
  /** minCutoff (Hz): smoothing at rest; beta: how fast the cutoff rises with speed. */
  constructor(alpha = 0.55, minCutoff = 1.0, beta = 0.1, dCutoff = 1.0) {
    this.off = alpha >= 1; this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff
  }
  push(lm: NormalizedLandmark[], w: number, h: number, tMs = performance.now()): Pt[] {
    const next = lm.map((p) => ({ x: p.x * w, y: p.y * h, v: p.visibility ?? 1 }))
    if (this.off) return next
    const fresh = this.rel.length !== next.length || this.lastT < 0 || tMs - this.lastT > 500
    const dt = fresh ? 1 / 30 : Math.max(1e-3, (tMs - this.lastT) / 1000)
    this.lastT = tMs
    if (fresh) { this.centre = new Euro2(); this.rel = next.map(() => new Euro2()); this.held = next.map(() => false); this.bodyHeld = false }
    // body scale: shoulder span or shoulder-to-hip, whichever is larger
    const sp = (i: number, j: number) => Math.hypot(next[i].x - next[j].x, next[i].y - next[j].y)
    const scale = Math.max(40, sp(11, 12), Math.min(sp(11, 23), sp(12, 24)))
    const speedK = 250 / scale
    const core = [11, 12, 23, 24]
    let cx = core.reduce((a, i) => a + next[i].x, 0) / 4, cy = core.reduce((a, i) => a + next[i].y, 0) / 4
    const C = this.centre
    if (!fresh) {
      const px = C.x + C.vx * dt, py = C.y + C.vy * dt
      const hold = Math.hypot(cx - px, cy - py) > GATE * scale && !this.bodyHeld
      this.bodyHeld = hold
      if (hold) { cx = px; cy = py }
    }
    C.step(cx, cy, dt, this.minCutoff, this.beta, 3 * this.dCutoff, speedK)
    const out: Pt[] = []
    for (let i = 0; i < next.length; i++) {
      const p = next[i], R = this.rel[i]
      let rx = p.x - cx, ry = p.y - cy
      if (!fresh) {
        const jump = Math.hypot(rx - R.x, ry - R.y)
        if (jump > GATE * scale && jump > 3 * Math.hypot(R.vx, R.vy) * dt + 0.03 * scale && !this.held[i]) {
          this.held[i] = true
          rx = R.x + R.vx * dt; ry = R.y + R.vy * dt
        } else this.held[i] = false
      }
      R.step(rx, ry, dt, this.minCutoff, this.beta, (i >= 25 ? 6 : 1) * this.dCutoff, speedK)
      out.push({ x: C.x + R.x, y: C.y + R.y, v: p.v })
    }
    return out
  }
  reset() { this.rel = []; this.lastT = -1 }
}

export const LM = { NOSE: 0, L_SH: 11, R_SH: 12, L_EL: 13, R_EL: 14, L_WR: 15, R_WR: 16, L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26, L_ANK: 27, R_ANK: 28 } as const

import type { ImageSegmenter } from '@mediapipe/tasks-vision'

/**
 * MediaPipe selfie multi-class segmenter (Apache-2.0), running in the browser.
 * Categories: 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 other.
 * Used so hands and arms in front of the body show in front of the virtual cloth.
 */
let segLoading: Promise<ImageSegmenter> | null = null
export function loadSegmenter(): Promise<ImageSegmenter> {
  if (!segLoading) {
    segLoading = (async () => {
      const { FilesetResolver, ImageSegmenter } = await import('@mediapipe/tasks-vision')
      const files = await FilesetResolver.forVisionTasks('/mediapipe')
      const make = (delegate: 'GPU' | 'CPU') =>
        ImageSegmenter.createFromOptions(files, {
          baseOptions: { modelAssetPath: '/mediapipe/selfie_multiclass_256x256.tflite', delegate },
          runningMode: 'VIDEO',
          outputCategoryMask: true,
          outputConfidenceMasks: true, // hair confidence for Hair Colour (Phase 6)
        })
      try {
        return await make('GPU')
      } catch {
        return await make('CPU')
      }
    })()
    segLoading.catch(() => { segLoading = null })
  }
  return segLoading
}

export type SegMasks = { cat: Uint8Array; hair: Float32Array | null; w: number; h: number; seq: number; meta?: unknown }
/** A segmenter for the live loop: run() hands it a frame; latest() gives the newest masks. */
/** meta travels with the frame and comes back with its masks (e.g. where the face was). */
export type LiveSegmenter = { run(source: CanvasImageSource, w: number, h: number, t: number, meta?: unknown): void; latest(): SegMasks | null }
/** The model works at 256×256 but returns masks at its input's size: reading back a 720p mask cost
 *  ~180 ms, so it gets a copy at most this wide. */
const SEG_SIZE = 512
const segDims = (w: number, h: number) => { const k = Math.min(1, SEG_SIZE / Math.max(w, h, 1)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))] }

/** Loads the page's own segmenter and runs it once on a tiny picture, so the first real still
 *  (the AI picture's outline for pasting back) doesn't wait seconds for the model and its shaders. */
let warmed: Promise<void> | null = null
export function warmStillSegmenter(): Promise<void> {
  if (!warmed) {
    warmed = (async () => {
      const c = document.createElement('canvas')
      c.width = 64; c.height = 64
      c.getContext('2d')!.fillRect(0, 0, 64, 64)
      await segmentStill(c, 64, 64)
    })().catch(() => {})
  }
  return warmed
}

/** One still picture's class mask (0 = background), e.g. the AI photo, so pasting it back can
 *  keep to where there is a person. Null if the segmenter can't run. */
let stillT = 0
export async function segmentStill(source: CanvasImageSource, w: number, h: number): Promise<{ data: Uint8Array; w: number; h: number } | null> {
  try {
    const seg = await loadSegmenter()
    const [sw, sh] = segDims(w, h)
    const c = document.createElement('canvas')
    c.width = sw; c.height = sh
    c.getContext('2d')!.drawImage(source, 0, 0, sw, sh)
    stillT = Math.max(stillT + 1, performance.now()) // video mode wants rising timestamps
    const res = seg.segmentForVideo(c, stillT)
    const m = res.categoryMask
    const out = m ? { data: m.getAsUint8Array().slice(), w: m.width, h: m.height } : null
    res.close()
    return out
  } catch {
    return null
  }
}

/**
 * The segmenter in a Web Worker, so the ~100 ms model never blocks drawing (masks arrive a few
 * frames later). Falls back to running in the page if workers or OffscreenCanvas aren't available.
 */
let liveLoading: Promise<LiveSegmenter> | null = null
export function loadLiveSegmenter(): Promise<LiveSegmenter> {
  if (!liveLoading) {
    liveLoading = (async () => {
      try {
        if (typeof OffscreenCanvas === 'undefined') throw new Error('no OffscreenCanvas')
        const worker = new Worker(new URL('./segWorker.ts', import.meta.url), { type: 'module' })
        await new Promise<void>((ok, bad) => {
          const timer = setTimeout(() => bad(new Error('segmenter worker timed out')), 30_000)
          worker.onmessage = (e) => {
            if (e.data?.type === 'ready') { clearTimeout(timer); ok() }
            else if (e.data?.type === 'error') { clearTimeout(timer); bad(new Error(e.data.message)) }
          }
          worker.onerror = (e) => { clearTimeout(timer); bad(e) }
        })
        // The model keeps an integrated GPU busy ~100 ms a run; run back to back it starved pose
        // tracking and drawing (12 fps). Waiting 3× the last run's time between runs keeps it to
        // about a quarter of the GPU; fast GPUs get masks often. Hair Colour follows the face
        // between masks, so slow masks don't show.
        let busy = false, seq = 0, last: SegMasks | null = null, lastStart = 0, gap = 50
        const metas = new Map<number, unknown>()
        worker.onmessage = (e) => {
          if (e.data?.type === 'mask') last = { cat: e.data.cat, hair: e.data.hair, w: e.data.w, h: e.data.h, seq: e.data.seq, meta: metas.get(e.data.seq) }
          if (e.data?.type === 'fail') console.warn('Segmenter worker:', e.data.message)
          if (e.data?.type === 'mask' || e.data?.type === 'fail') {
            busy = false; metas.delete(e.data.seq)
            gap = Math.min(600, Math.max(50, 3 * (performance.now() - lastStart)))
          }
        }
        const live: LiveSegmenter = {
          run(source, w, h, t, meta) {
            const now = performance.now()
            if (busy || now - lastStart < gap) return
            busy = true; lastStart = now
            const s = ++seq
            metas.set(s, meta)
            const [sw, sh] = segDims(w, h)
            createImageBitmap(source as ImageBitmapSource, { resizeWidth: sw, resizeHeight: sh, resizeQuality: 'medium' })
              .then((bitmap) => worker.postMessage({ bitmap, t, seq: s }, [bitmap]), () => { busy = false })
          },
          latest: () => last,
        }
        return live
      } catch (e) {
        console.warn('Segmenter worker unavailable, running in the page:', e instanceof ErrorEvent ? e.message : e)
        // in the page, synchronously (slower, but works everywhere)
        const seg = await loadSegmenter()
        let seq = 0, calls = 0, last: SegMasks | null = null
        const small = document.createElement('canvas')
        return {
          run(source: CanvasImageSource, w: number, h: number, t: number, meta?: unknown) {
            if (calls++ % 2 && last) return // every other frame
            const [sw, sh] = segDims(w, h)
            if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh }
            small.getContext('2d')!.drawImage(source, 0, 0, sw, sh)
            const res = seg.segmentForVideo(small, t)
            const m = res.categoryMask
            if (m) last = { cat: m.getAsUint8Array().slice(), hair: res.confidenceMasks?.[1]?.getAsFloat32Array().slice() ?? null, w: m.width, h: m.height, seq: ++seq, meta }
            res.close()
          },
          latest: () => last,
        }
      }
    })()
    liveLoading.catch(() => { liveLoading = null })
  }
  return liveLoading
}
