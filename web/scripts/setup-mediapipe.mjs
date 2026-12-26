// Serves MediaPipe from our own origin: wasm from the npm package, plus the pose model.
// Camera frames are processed in the browser and never leave the device.
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
const out = 'public/mediapipe'
mkdirSync(out, { recursive: true })
const wasm = 'node_modules/@mediapipe/tasks-vision/wasm'
if (existsSync(wasm)) for (const f of readdirSync(wasm)) copyFileSync(`${wasm}/${f}`, `${out}/${f}`)
const MODELS = {
  'pose_landmarker_lite.task': 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task',
  // the more accurate pose model (same family, Apache-2.0): photos and desktop cameras
  'pose_landmarker_full.task': 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task',
  // hair / body-skin / face-skin / clothes segmentation, used so hands show in front of the cloth
  'selfie_multiclass_256x256.tflite': 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite',
  // Accessory Try-On: 478 face points with iris and head pose; 21 points per hand
  'face_landmarker.task': 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task',
  'hand_landmarker.task': 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task',
}
for (const [name, url] of Object.entries(MODELS)) {
  const file = `${out}/${name}`
  if (existsSync(file)) continue
  const res = await fetch(url)
  if (!res.ok) throw new Error(`model download failed: ${name} ${res.status}`)
  writeFileSync(file, Buffer.from(await res.arrayBuffer()))
}
console.log('mediapipe ready in', out)
