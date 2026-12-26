/**
 * Place mode's 3D pieces, shared by the product viewer and the room planner: loading a true-size model,
 * and the parts that work when tapped (doors and lids swing on their hinge, drawers slide, recliners
 * lean back, screens play, lamps light the room).
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { PlacePart, PlaceProduct } from '../api'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const cache = new Map<string, Promise<THREE.Group>>()

/** A fresh copy of the model (own materials, so tints and screens don't leak between copies). */
export async function loadModel(url: string): Promise<THREE.Group> {
  if (!cache.has(url)) cache.set(url, loader.loadAsync(url).then((g) => g.scene as THREE.Group))
  const src = await cache.get(url)!
  const copy = src.clone(true)
  copy.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) {
      m.castShadow = true
      m.receiveShadow = true
      m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone()
    }
  })
  return copy
}

/** Real-world size of what's drawn, in metres. */
export function sizeOf(o: THREE.Object3D) {
  o.updateWorldMatrix(true, true)
  return new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3())
}

function findNode(root: THREE.Object3D, name: string): THREE.Object3D | null {
  // three.js makes names safe for paths ("door left" → "door_left"); match both
  const safe = THREE.PropertyBinding.sanitizeNodeName(name)
  let hit: THREE.Object3D | null = null
  root.traverse((o) => { if (!hit && (o.name === name || o.name === safe)) hit = o })
  return hit
}

/** An animated demo picture for screens: moving colour and the brand's name (no video file needed). */
function demoScreen(label: string) {
  const c = document.createElement('canvas')
  c.width = 512; c.height = 288
  const ctx = c.getContext('2d')!
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  let t = 0
  const avg = new THREE.Color()
  const draw = (dt: number) => {
    t += dt
    const h = (t * 24) % 360
    const g = ctx.createLinearGradient(0, 0, 512, 288)
    g.addColorStop(0, `hsl(${h},80%,45%)`); g.addColorStop(1, `hsl(${(h + 70) % 360},85%,30%)`)
    ctx.fillStyle = g; ctx.fillRect(0, 0, 512, 288)
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = `hsla(${(h + i * 50) % 360},90%,70%,.55)`
      ctx.beginPath(); ctx.arc(256 + Math.sin(t * 0.9 + i) * 190, 144 + Math.cos(t * 1.3 + i * 2) * 100, 26 + i * 6, 0, Math.PI * 2); ctx.fill()
    }
    ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.font = 'bold 34px system-ui'; ctx.textAlign = 'center'
    ctx.fillText(label, 256, 160)
    tex.needsUpdate = true
    avg.setHSL(((h + 35) % 360) / 360, 0.8, 0.45)
  }
  draw(0)
  return { tex, draw, avg, canvas: c }
}

type Moving = { part: PlacePart; obj: THREE.Object3D; open: number; target: number; apply: (k: number) => void }

/**
 * The product's tappable parts. `toggle(node)` opens/closes or switches on/off; `update(dt)` animates.
 * Lights for screens and lamps are added to the model, so they light whatever room it's in.
 */
export class Parts {
  moving: Moving[] = []
  screens: { obj: THREE.Mesh; on: boolean; demo: ReturnType<typeof demoScreen>; spill: THREE.PointLight; frames: number }[] = []
  lamps: { obj: THREE.Object3D; on: boolean; light: THREE.PointLight; mats: THREE.MeshStandardMaterial[] }[] = []

  readonly root: THREE.Object3D
  readonly product: Pick<PlaceProduct, 'parts' | 'brand' | 'kind'>

  constructor(root: THREE.Object3D, product: Pick<PlaceProduct, 'parts' | 'brand' | 'kind'>) {
    this.root = root
    this.product = product
    root.updateWorldMatrix(true, true)
    for (const part of product.parts ?? []) {
      const obj = findNode(root, part.node)
      if (!obj) continue
      if (part.role === 'screen') this.addScreen(obj)
      else if (part.role === 'lamp') this.addLamp(obj, part)
      else this.addMoving(obj, part)
    }
  }

  private local(obj: THREE.Object3D) {
    // the part's box in the model root's space
    const inv = new THREE.Matrix4().copy(this.root.matrixWorld).invert()
    const box = new THREE.Box3()
    obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld))) } })
    return box
  }

  private addMoving(obj: THREE.Object3D, part: PlacePart) {
    const b = this.local(obj)
    if (part.role === 'drawer') {
      const start = obj.position.clone()
      const dz = (part.slideCm ?? 30) / 100
      // the product's front (+Z in model space) as a move in the drawer's own parent space
      const p0 = obj.getWorldPosition(new THREE.Vector3())
      const fwd = new THREE.Vector3(0, 0, 1).transformDirection(this.root.matrixWorld)
      const p1 = p0.clone().addScaledVector(fwd, dz)
      const dir = obj.parent!.worldToLocal(p1).sub(obj.parent!.worldToLocal(p0.clone()))
      this.moving.push({ part, obj, open: 0, target: 0, apply: (k) => obj.position.copy(start).addScaledVector(dir, k) })
      return
    }
    // Hinge: a pivot at the chosen edge; the part hangs from it, keeping its place.
    const h = part.hinge ?? 'left'
    const at = new THREE.Vector3(
      h === 'left' ? b.min.x : h === 'right' ? b.max.x : (b.min.x + b.max.x) / 2,
      h === 'top' ? b.max.y : h === 'bottom' ? b.min.y : (b.min.y + b.max.y) / 2,
      part.role === 'recline' ? b.max.z : h === 'back' ? b.min.z : b.min.z,
    )
    const axis = h === 'left' || h === 'right' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
    const sign = h === 'right' ? 1 : h === 'left' ? -1 : part.role === 'door' && h === 'bottom' ? 1 : -1
    const angle = THREE.MathUtils.degToRad(part.angle ?? (part.role === 'recline' ? 25 : part.role === 'lid' ? 100 : 100)) * sign
    const pivot = new THREE.Object3D()
    pivot.name = `${obj.name}__hinge`
    pivot.position.copy(at)
    this.root.add(pivot)
    pivot.updateWorldMatrix(true, false)
    pivot.attach(obj)
    this.moving.push({ part, obj: pivot, open: 0, target: 0, apply: (k) => pivot.quaternion.setFromAxisAngle(axis, angle * k) })
  }

  private addScreen(obj: THREE.Object3D) {
    const mesh = (obj as THREE.Mesh).isMesh ? (obj as THREE.Mesh) : (obj.getObjectsByProperty('isMesh', true)[0] as THREE.Mesh)
    if (!mesh) return
    const demo = demoScreen(this.product.brand?.name ?? 'FitVerse')
    const b = this.local(mesh)
    const spill = new THREE.PointLight(0xffffff, 0, 2.2, 2)
    spill.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.max.z + 0.35)
    this.root.add(spill)
    this.screens.push({ obj: mesh, on: false, demo, spill, frames: 0 })
  }

  private addLamp(obj: THREE.Object3D, part: PlacePart) {
    const b = this.local(obj)
    const warm = part.light !== 'cool'
    const light = new THREE.PointLight(warm ? 0xffb46b : 0xdfe8ff, 0, 6, 2)
    light.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2)
    light.castShadow = true
    light.shadow.mapSize.set(512, 512)
    this.root.add(light)
    const mats: THREE.MeshStandardMaterial[] = []
    obj.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) mats.push(m.material as THREE.MeshStandardMaterial) })
    this.lamps.push({ obj, on: false, light, mats })
  }

  /** The part a tapped object belongs to, if any. */
  partFor(hit: THREE.Object3D): string | null {
    for (let o: THREE.Object3D | null = hit; o && o !== this.root; o = o.parent) {
      if (this.moving.some((m) => m.obj === o || m.obj.children.includes(o))) return this.moving.find((m) => m.obj === o || m.obj.children.includes(o))!.part.node
      if (this.screens.some((s) => s.obj === o)) return (this.product.parts ?? []).find((p) => p.role === 'screen')!.node
      const lamp = this.lamps.find((l) => l.obj === o)
      if (lamp) return (this.product.parts ?? []).find((p) => p.role === 'lamp' && findNode(this.root, p.node) === lamp.obj)!.node
    }
    return null
  }

  toggle(node: string): boolean {
    const m = this.moving.find((x) => x.part.node === node)
    if (m) { m.target = m.target ? 0 : 1; return m.target === 1 }
    const target = findNode(this.root, node)
    const s = this.screens.find((x) => x.obj === target || x.obj.parent === target)
    if (s) { this.setScreen(s, !s.on); return s.on }
    const l = this.lamps.find((x) => x.obj === target)
    if (l) { this.setLamp(l, !l.on); return l.on }
    return false
  }

  private setScreen(s: Parts['screens'][number], on: boolean) {
    s.on = on
    const mat = s.obj.material as THREE.MeshStandardMaterial
    mat.emissiveMap = on ? s.demo.tex : null
    mat.emissive.set(on ? 0xffffff : 0x000000)
    mat.emissiveIntensity = on ? 1.1 : 0
    mat.roughness = on ? 0.4 : 0.08
    mat.needsUpdate = true
    s.spill.intensity = on ? 0.45 : 0
  }

  private setLamp(l: Parts['lamps'][number], on: boolean) {
    l.on = on
    l.light.intensity = on ? 3.2 : 0
    for (const m of l.mats) { m.emissive.set(on ? l.light.color : 0x000000); m.emissiveIntensity = on ? 0.9 : 0; m.needsUpdate = true }
  }

  /** What's open or on, for saving a room. */
  state(): Record<string, boolean> {
    const s: Record<string, boolean> = {}
    for (const m of this.moving) if (m.target) s[m.part.node] = true
    for (const p of this.product.parts ?? []) {
      if (p.role === 'screen' && this.screens[0]?.on) s[p.node] = true
      if (p.role === 'lamp' && this.lamps.find((l) => l.obj === findNode(this.root, p.node))?.on) s[p.node] = true
    }
    return s
  }

  restore(state: Record<string, boolean> | undefined) {
    for (const [node, on] of Object.entries(state ?? {})) if (on) {
      this.toggle(node)
      const m = this.moving.find((x) => x.part.node === node)
      if (m) { m.open = 1; m.apply(1) }
    }
  }

  update(dt: number) {
    for (const m of this.moving) {
      if (m.open === m.target) continue
      const step = dt / 0.6
      m.open = m.target > m.open ? Math.min(1, m.open + step) : Math.max(0, m.open - step)
      const e = m.open < 0.5 ? 4 * m.open ** 3 : 1 - (-2 * m.open + 2) ** 3 / 2       // ease in-out
      m.apply(e)
    }
    for (const s of this.screens) if (s.on) {
      s.demo.draw(dt)
      s.frames++
      s.spill.color.copy(s.demo.avg)
    }
  }

  get anyMoving() { return this.moving.some((m) => m.open !== m.target) }
}

/** Where a hinged door sweeps on the floor, for clearance arcs: hinge point, radius and angles (model space). */
export function doorSweeps(root: THREE.Object3D, parts: PlacePart[]) {
  root.updateWorldMatrix(true, true)
  const out: { node: string; hinge: THREE.Vector2; radius: number; from: number; to: number }[] = []
  for (const p of parts) {
    if (p.role !== 'door' || (p.hinge !== 'left' && p.hinge !== 'right')) continue
    const obj = findNode(root, p.node) ?? root.getObjectByName(`${THREE.PropertyBinding.sanitizeNodeName(p.node)}__hinge`)
    if (!obj) continue
    const box = new THREE.Box3().setFromObject(obj)
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert()
    box.applyMatrix4(inv)
    const left = p.hinge === 'left'
    const hinge = new THREE.Vector2(left ? box.min.x : box.max.x, box.min.z)
    const radius = box.max.x - box.min.x
    const ang = THREE.MathUtils.degToRad(p.angle ?? 100)
    // angle 0 = along the closed door (pointing from the hinge to the free edge), sweeping toward the front (+z)
    out.push({ node: p.node, hinge, radius, from: left ? 0 : Math.PI, to: left ? ang : Math.PI - ang })
  }
  return out
}

/** TV size range (inches, 16:9) for a seat at `distanceCm`: 30° (cinema guideline) to 40° of view. */
export function tvSizeRange(distanceCm: number) {
  const diag = (deg: number) => (2 * distanceCm * Math.tan(THREE.MathUtils.degToRad(deg / 2)) * Math.sqrt(337)) / 16 / 2.54
  return { min: Math.round(diag(30)), max: Math.round(diag(40)) }
}

/** 16:9 screen size in cm for a diagonal in inches. */
export function screenCm(inches: number) {
  const d = inches * 2.54
  return { w: (d * 16) / Math.sqrt(337), h: (d * 9) / Math.sqrt(337) }
}

/** Button text for a moving part: says what tapping it will do, and which one when there are several of a kind. */
export function partLabel(part: { node: string; role: string; label?: string | null }, on: boolean, all: { role: string }[]) {
  const verb = ({
    door: on ? 'Close' : 'Open', drawer: on ? 'Close' : 'Open', lid: on ? 'Close' : 'Open',
    recline: on ? 'Sit up' : 'Recline', screen: on ? 'Turn off' : 'Turn on', lamp: on ? 'Light off' : 'Light on',
  } as Record<string, string>)[part.role] ?? (on ? 'Close' : 'Open')
  if (part.label) return `${verb} ${part.label.toLowerCase()}`
  if (!['door', 'drawer', 'lid'].includes(part.role)) return verb
  const many = all.filter((p) => p.role === part.role).length > 1
  if (!many) return `${verb} ${part.role}`
  const words = part.node.replace(/[_\-.]+/g, ' ').trim().toLowerCase().split(' ').filter((w) => w !== part.role)
  const which = words.length ? words.join(' ') : ''
  return /^\d+$/.test(which) ? `${verb} ${part.role} ${which}` : `${verb} ${which} ${part.role}`.replace(/\s+/g, ' ')
}
