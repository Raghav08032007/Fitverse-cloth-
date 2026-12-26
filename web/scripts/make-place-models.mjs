// Makes the test 3D models for Place mode (our own, generated in code, so their true sizes are known exactly).
// Some are saved the way real brand files often arrive (centimetres instead of metres, Z-up, pivot at a
// corner) so the Brand Hub uploader's fixing is tested too.   node scripts/make-place-models.mjs <outDir>
import { Document, NodeIO } from '@gltf-transform/core'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const out = process.argv[2] ?? 'e2e/fixtures/place'
mkdirSync(out, { recursive: true })

/** A box from (x0,y0,z0) to (x1,y1,z1), metres, with normals and UVs (24 vertices). */
function boxArrays([x0, y0, z0], [x1, y1, z1]) {
  const P = [], N = [], U = [], I = []
  const faces = [
    [[1, 0, 0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]],
    [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]],
    [[0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]],
    [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
    [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
    [[0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]],
  ]
  for (const [n, vs] of faces) {
    const b = P.length / 3
    vs.forEach((v, i) => { P.push(...v); N.push(...n); U.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0) })
    I.push(b, b + 1, b + 2, b, b + 2, b + 3)
  }
  return { P, N, U, I }
}

/** A vertical cylinder (for legs, poles, lamp shades), centred on (cx, cz). */
function cylArrays(cx, cz, r0, r1, y0, y1, seg = 24) {
  const P = [], N = [], U = [], I = []
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a)
    P.push(cx + c * r0, y0, cz + s * r0, cx + c * r1, y1, cz + s * r1)
    N.push(c, 0, s, c, 0, s)
    U.push(i / seg, 0, i / seg, 1)
  }
  for (let i = 0; i < seg; i++) { const a = i * 2; I.push(a, a + 1, a + 3, a, a + 3, a + 2) }
  const cap = (y, r, up) => {
    const c = P.length / 3; P.push(cx, y, cz); N.push(0, up ? 1 : -1, 0); U.push(0.5, 0.5)
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; P.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r); N.push(0, up ? 1 : -1, 0); U.push(0.5 + Math.cos(a) / 2, 0.5 + Math.sin(a) / 2) }
    for (let i = 0; i < seg; i++) up ? I.push(c, c + 2 + i, c + 1 + i) : I.push(c, c + 1 + i, c + 2 + i)
  }
  cap(y0, r0, false); cap(y1, r1, true)
  return { P, N, U, I }
}

function model(build, { unit = 1, zUp = false, shift = [0, 0, 0] } = {}) {
  const doc = new Document()
  const buf = doc.createBuffer()
  const scene = doc.createScene('Scene')
  const mats = {}
  const mat = (name, color, rough, metal = 0, emissive) => {
    if (!mats[name]) {
      mats[name] = doc.createMaterial(name).setBaseColorFactor([...color, 1]).setRoughnessFactor(rough).setMetallicFactor(metal)
      if (emissive) mats[name].setEmissiveFactor(emissive)
    }
    return mats[name]
  }
  const root = doc.createNode('root')
  // zUp: stored lying on its back (up = +Z), as files from Z-up tools do when exported without the fix
  root.setScale([unit, unit, unit]).setTranslation(shift)
  scene.addChild(root)
  const part = (name, arrays, material, parent = root) => {
    const tr = (arr) => (zUp ? arr.map((v, i) => (i % 3 === 1 ? -arr[i + 1] : i % 3 === 2 ? arr[i - 1] : v)) : arr)
    // Z-up files store (x, -z, y): the height runs along Z.
    const { P, N, U, I } = arrays
    const pos = doc.createAccessor().setType('VEC3').setArray(new Float32Array(tr(P))).setBuffer(buf)
    const nor = doc.createAccessor().setType('VEC3').setArray(new Float32Array(tr(N))).setBuffer(buf)
    const uv = doc.createAccessor().setType('VEC2').setArray(new Float32Array(U)).setBuffer(buf)
    const idx = doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(I)).setBuffer(buf)
    const prim = doc.createPrimitive().setAttribute('POSITION', pos).setAttribute('NORMAL', nor).setAttribute('TEXCOORD_0', uv).setIndices(idx).setMaterial(material)
    const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim))
    parent.addChild(node)
    return node
  }
  build({ part, mat, box: boxArrays, cyl: cylArrays })
  return new NodeIO().writeBinary(doc)
}

const save = async (name, bytes) => { const b = await bytes; (await import('node:fs')).writeFileSync(join(out, name), b); console.log(name, b.length) }

// Sofa 210 × 90 × 85 cm (fabric, wooden frame, metal legs); its back reclines.
const sofa = ({ part, mat, box, cyl }) => {
  const fabric = mat('fabric', [0.42, 0.46, 0.55], 0.95), wood = mat('wood', [0.45, 0.3, 0.18], 0.6), metal = mat('metal', [0.75, 0.75, 0.78], 0.25, 1)
  part('frame', box([-1.05, 0.12, -0.45], [1.05, 0.3, 0.45]), wood)
  part('seat', box([-0.87, 0.3, -0.33], [0.87, 0.45, 0.42]), fabric)
  part('back', box([-0.87, 0.3, -0.45], [0.87, 0.85, -0.25]), fabric)
  part('arm_left', box([-1.05, 0.3, -0.45], [-0.87, 0.62, 0.45]), fabric)
  part('arm_right', box([0.87, 0.3, -0.45], [1.05, 0.62, 0.45]), fabric)
  for (const [i, [x, z]] of [[-0.98, -0.38], [0.98, -0.38], [-0.98, 0.38], [0.98, 0.38]].entries()) part(`leg_${i + 1}`, cyl(x, z, 0.025, 0.02, 0, 0.12, 12), metal)
}
// 55-inch TV: 16:9 screen 121.8 × 68.5 cm, body 124.0 × 6.0 × 71.0 cm, hangs on the wall.
const tv = ({ part, mat, box }) => {
  const body = mat('body', [0.06, 0.06, 0.07], 0.35, 0.3), screen = mat('screen', [0.02, 0.02, 0.025], 0.08, 0)
  part('body', box([-0.62, 0, -0.03], [0.62, 0.71, 0.025]), body)
  part('screen', box([-0.609, 0.0125, 0.025], [0.609, 0.6975, 0.03]), screen)
}
// Fridge 70 × 72 × 180 cm, two doors hinged on the right.
const fridge = ({ part, mat, box }) => {
  const white = mat('enamel', [0.92, 0.92, 0.93], 0.25, 0.05), steel = mat('handle', [0.7, 0.7, 0.72], 0.2, 1)
  part('cabinet', box([-0.35, 0, -0.36], [0.35, 1.8, 0.3]), white)
  const up = part('door_upper', box([-0.35, 1.22, 0.3], [0.35, 1.8, 0.36]), white)
  part('handle_upper', box([-0.32, 1.3, 0.36], [-0.3, 1.6, 0.39]), steel, up)
  const lo = part('door_lower', box([-0.35, 0.02, 0.3], [0.35, 1.2, 0.36]), white)
  part('handle_lower', box([-0.32, 0.9, 0.36], [-0.3, 1.15, 0.39]), steel, lo)
}
// Floor lamp 40 × 40 × 160 cm.
const lamp = ({ part, mat, cyl }) => {
  const black = mat('metal_black', [0.08, 0.08, 0.08], 0.4, 0.8), shade = mat('shade', [0.96, 0.92, 0.84], 0.9, 0, [0, 0, 0])
  part('base', cyl(0, 0, 0.16, 0.16, 0, 0.03), black)
  part('pole', cyl(0, 0, 0.012, 0.012, 0.03, 1.3, 12), black)
  part('shade', cyl(0, 0, 0.2, 0.13, 1.3, 1.6), shade)
}
// Chest of drawers 100 × 45 × 80 cm, three drawers.
const drawers = ({ part, mat, box }) => {
  const wood = mat('oak', [0.62, 0.45, 0.28], 0.55), knob = mat('brass', [0.8, 0.62, 0.3], 0.3, 1)
  part('carcass', box([-0.5, 0, -0.225], [0.5, 0.8, 0.2]), wood)
  for (let i = 0; i < 3; i++) {
    const y0 = 0.04 + i * 0.25
    const d = part(`drawer_${i + 1}`, box([-0.48, y0, 0.2], [0.48, y0 + 0.23, 0.225]), wood)
    part(`knob_${i + 1}`, box([-0.03, y0 + 0.1, 0.225], [0.03, y0 + 0.13, 0.25]), knob, d)
  }
}

await save('sofa-210.glb', model(sofa))
await save('sofa-210-cm-corner.glb', model(sofa, { unit: 100, shift: [105, 0, 45] }))        // exported in cm, pivot at a corner
await save('tv-55.glb', model(tv))
await save('fridge-70.glb', model(fridge, { zUp: true }))
await save('fridge-70-upright.glb', model(fridge))                                             // already right (for API set-up)                                      // exported Z-up
await save('lamp-160.glb', model(lamp))
await save('drawers-100.glb', model(drawers))
