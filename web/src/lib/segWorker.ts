/// <reference lib="webworker" />
/**
 * Body/hair segmentation off the main thread. The multiclass selfie model takes ~100 ms per frame
 * on an integrated GPU; run in the page it froze the Trial Room each time it ran. Here it runs
 * beside the render loop, which keeps drawing with the latest masks.
 */
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision'

declare const self: DedicatedWorkerGlobalScope

// MediaPipe loads its WebAssembly glue with importScripts, which module workers don't allow (its
// import() fallback doesn't set the global it needs). Classic-script loading, done by hand: the
// file is our own, served from /mediapipe.
;(self as unknown as { importScripts: (...urls: string[]) => void }).importScripts = (...urls: string[]) => {
  for (const url of urls) {
    const x = new XMLHttpRequest()
    x.open('GET', url, false)
    x.send()
    if (x.status !== 200) throw new Error(`couldn't load ${url}`)
    ;(0, eval)(x.responseText)
  }
}

let seg: ImageSegmenter | null = null

async function init() {
  const origin = self.location.origin
  const files = await FilesetResolver.forVisionTasks(`${origin}/mediapipe`)
  const make = (delegate: 'GPU' | 'CPU') =>
    ImageSegmenter.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${origin}/mediapipe/selfie_multiclass_256x256.tflite`, delegate },
      runningMode: 'VIDEO',
      outputCategoryMask: true,
      outputConfidenceMasks: true,
      canvas: new OffscreenCanvas(1, 1),
    })
  try {
    seg = await make('GPU')
  } catch {
    seg = await make('CPU')
  }
  // Warm up: the first run compiles the GPU programs and took ~2–3 s. Doing it now, on a blank
  // frame while the page loads, means the first real frame gets its outline at once.
  try {
    const blank = new OffscreenCanvas(256, 256)
    blank.getContext('2d')!.fillRect(0, 0, 256, 256)
    seg.segmentForVideo(blank.transferToImageBitmap(), 0).close()
  } catch { /* only a warm-up */ }
}

const ready = init()
ready.then(() => self.postMessage({ type: 'ready' }), (e) => self.postMessage({ type: 'error', message: String(e) }))

self.onmessage = async (e: MessageEvent<{ bitmap: ImageBitmap; t: number; seq: number }>) => {
  const { bitmap, t, seq } = e.data
  try {
    await ready
    const res = seg!.segmentForVideo(bitmap, t)
    const m = res.categoryMask!
    const cat = m.getAsUint8Array().slice()
    const hc = res.confidenceMasks?.[1]
    const hair = hc ? hc.getAsFloat32Array().slice() : null
    const w = m.width, h = m.height
    res.close()
    self.postMessage({ type: 'mask', seq, cat, hair, w, h }, hair ? [cat.buffer, hair.buffer] : [cat.buffer])
  } catch (err) {
    self.postMessage({ type: 'fail', seq, message: String(err) })
  } finally {
    bitmap.close()
  }
}
