/**
 * Readies a brand's 3D model for Place mode, in the brand's own browser (nothing heavy on our server):
 * clean it (merge duplicate data, weld seams, drop empty parts, add missing normals), stand it upright
 * (files from Z-up tools arrive lying on their back), set it on the floor at its centre, scale it to the
 * product's real width, depth and height, and compress the geometry (meshopt) so it loads fast on phones.
 * Scale is uniform: the model's own shape is kept, and how far each side is from the product's size is
 * reported, so a model with the wrong proportions is noticed, not stretched to hide it.
 */
import { Document, WebIO, type Node as GNode } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, getBounds, meshopt, normals, prune, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

export type Size = { w: number; d: number; h: number }          // centimetres
export type PrepareReport = {
  bytesIn: number; bytesOut: number; trianglesIn: number; trianglesOut: number
  stoodUp: boolean; scale: number; unitsGuess: string
  sizeIn: Size; sizeOut: Size; offPct: Size; worstPct: number; nodes: string[]
}

async function io() {
  await MeshoptDecoder.ready
  await MeshoptEncoder.ready
  return new WebIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder,
  })
}

function bounds(doc: Document) {
  const { min, max } = getBounds(doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0])
  return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] }
}

function triangles(doc: Document) {
  let n = 0
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    const idx = p.getIndices(); const pos = p.getAttribute('POSITION')
    n += Math.floor((idx ? idx.getCount() : pos?.getCount() ?? 0) / 3)
  }
  return n
}

const pct = (got: number, want: number) => Math.round(Math.abs(got / want - 1) * 1000) / 10
const median = (a: number[]) => [...a].sort((x, y) => x - y)[1]

export async function prepareModel(file: ArrayBuffer, want: Size): Promise<{ glb: Uint8Array; plain: Uint8Array; report: PrepareReport }> {
  const reader = await io()
  const doc = await reader.readBinary(new Uint8Array(file))
  const trianglesIn = triangles(doc)
  if (!doc.getRoot().listMeshes().length) throw new Error('The model has nothing to show.')

  // Clean. The part tree is kept as it is, so a door's handle still moves with its door.
  await doc.transform(dedup(), weld(), prune(), normals({ overwrite: false }))
  const b0 = bounds(doc)
  if (!b0.size.every((v) => Number.isFinite(v) && v > 0)) throw new Error('The model has no size. Re-export it.')
  const sizeIn = { w: b0.size[0] * 100, h: b0.size[1] * 100, d: b0.size[2] * 100 }

  // Upright or lying on its back? Pick whichever matches the product's proportions better.
  const fit = (w: number, h: number, d: number) => {
    const r = [want.w / w, want.h / h, want.d / d].map(Math.log)
    const m = r.reduce((a, b) => a + b) / 3
    return r.reduce((a, b) => a + (b - m) ** 2, 0)
  }
  const [sx, sy, sz] = b0.size
  const stoodUp = fit(sx, sz, sy) < fit(sx, sy, sz) * 0.5
  const [w, h, d] = stoodUp ? [sx, sz, sy] : [sx, sy, sz]
  const s = median([want.w / 100 / w, want.h / 100 / h, want.d / 100 / d])

  // One wrapper holds the whole model: stand it up and scale it, then measure and set it on the floor, centred.
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0]
  const wrap = doc.createNode('fitverse_root')
  for (const c of scene.listChildren()) { scene.removeChild(c); wrap.addChild(c) }
  scene.addChild(wrap)
  wrap.setScale([s, s, s])
  if (stoodUp) wrap.setRotation([-Math.SQRT1_2, 0, 0, Math.SQRT1_2])          // −90° about X: Z-up → Y-up
  const b1 = bounds(doc)
  wrap.setTranslation([-(b1.min[0] + b1.max[0]) / 2, -b1.min[1], -(b1.min[2] + b1.max[2]) / 2])

  const b2 = bounds(doc)
  const sizeOut = { w: b2.size[0] * 100, h: b2.size[1] * 100, d: b2.size[2] * 100 }
  const offPct = { w: pct(sizeOut.w, want.w), h: pct(sizeOut.h, want.h), d: pct(sizeOut.d, want.d) }

  // a plain copy for phone AR viewers that fetch the file themselves (Scene Viewer), then the compressed one
  const plain = await reader.writeBinary(doc)
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
  const glb = await reader.writeBinary(doc)
  const nodes = doc.getRoot().listNodes().map((n: GNode) => n.getName()).filter(Boolean)
  const near = (v: number) => Math.abs(s / v - 1) < 0.2
  const unitsGuess = near(0.01) ? 'centimetres → metres' : near(0.001) ? 'millimetres → metres' : near(0.0254) ? 'inches → metres'
    : near(1) ? 'already in metres' : s < 1 ? `scaled down ×${s.toPrecision(2)}` : `scaled up ×${s.toPrecision(2)}`
  return {
    glb, plain,
    report: {
      bytesIn: file.byteLength, bytesOut: glb.byteLength, trianglesIn, trianglesOut: triangles(doc),
      stoodUp, scale: s, unitsGuess, sizeIn, sizeOut, offPct, worstPct: Math.max(offPct.w, offPct.h, offPct.d), nodes,
    },
  }
}
