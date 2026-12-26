/**
 * The room planner's 3D scene: a room at real size (cm in, metres inside), products standing on the
 * floor or hanging on a wall, moved by touch. Rapier (physics) keeps them apart: a drag sweeps the
 * product's real box along the move and stops it at the first wall or product it would touch, then lets it
 * slide along that wall, so nothing passes through anything and nothing floats.
 */
import RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import type { PlaceProduct, RoomItem } from '../api'
import { doorSweeps, loadModel, Parts, screenCm, sizeOf, tvSizeRange } from './scene'

export type RoomSize = { width: number; length: number; height: number }       // cm
export type Placed = RoomItem & { uid: number; item: PlaceProduct }
type Live = Placed & { group: THREE.Group; model: THREE.Group; parts: Parts; body: RAPIER.RigidBody; collider: RAPIER.Collider
  half: THREE.Vector3; wall: number; lift: number; arcs: THREE.Group }

const WALL_T = 0.1
const SEATS = new Set(['sofa', 'chair', 'bed'])
let rapierReady: Promise<void> | null = null

export type RoomInfo = {
  items: { uid: number; sku: string; x: number; z: number; y: number; rot: number; on: string; wall: number; sizeCm: { w: number; d: number; h: number }; state: Record<string, boolean> }[]
  blocked: number; frames: number; arcs: { uid: number; node: string; clear: boolean }[]
  tv: { distanceCm: number; min: number; max: number; inches: number | null } | null
}

export class RoomScene {
  readonly renderer: THREE.WebGLRenderer
  readonly labels = new CSS2DRenderer()
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.05, 80)
  readonly controls: OrbitControls
  readonly items: Live[] = []
  room: RoomSize
  world!: RAPIER.World
  blocked = 0
  frames = 0
  selected: Live | null = null
  onChange: () => void = () => {}
  onSelect: (uid: number | null) => void = () => {}
  private walls: THREE.Mesh[] = []
  private wallColliders: RAPIER.Collider[] = []
  private floor!: THREE.Mesh
  private hemi = new THREE.HemisphereLight(0xfff4e6, 0x51443a, 0.9)
  private sun = new THREE.DirectionalLight(0xfff0dc, 1.5)
  private ray = new THREE.Raycaster()
  private compare = new THREE.Group()
  private uid = 1
  private disposed = false

  readonly host: HTMLElement

  constructor(host: HTMLElement, room: RoomSize) {
    this.host = host
    this.room = room
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.domElement.style.touchAction = 'none'
    host.appendChild(this.renderer.domElement)
    this.labels.domElement.className = 'pointer-events-none absolute inset-0'
    host.appendChild(this.labels.domElement)
    this.scene.background = new THREE.Color(0x1d1915)
    this.scene.add(this.hemi, this.sun, this.compare)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.radius = 5
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.maxPolarAngle = Math.PI / 2.05
    this.bindPointer()
    new ResizeObserver(() => this.resize()).observe(host)
    this.resize()
  }

  async init() {
    rapierReady ??= RAPIER.init()
    await rapierReady
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    this.buildRoom()
    this.renderer.setAnimationLoop(() => this.tick())
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight
    this.renderer.setSize(w, h, false)
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    this.labels.setSize(w, h)
    this.camera.aspect = w / Math.max(1, h)
    this.camera.updateProjectionMatrix()
  }

  // ------------------------------------------------------------------ the room

  private buildRoom() {
    for (const m of [...this.walls, this.floor]) if (m) { this.scene.remove(m); m.geometry.dispose() }
    for (const c of this.wallColliders) this.world.removeCollider(c, false)
    this.walls = []; this.wallColliders = []
    const W = this.room.width / 100, L = this.room.length / 100, H = this.room.height / 100
    const floorTex = this.floorTexture()
    floorTex.repeat.set(W / 1.2, L / 1.2)
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.75 }))
    this.floor.rotation.x = -Math.PI / 2
    this.floor.receiveShadow = true
    this.scene.add(this.floor)
    // walls: 0 back (−z), 1 right (+x), 2 front (+z), 3 left (−x); each knows its inward normal
    const defs: [number, number, number, number, number][] = [[0, -L / 2, W, 0, 1], [W / 2, 0, L, -Math.PI / 2, 0], [0, L / 2, W, Math.PI, 0], [-W / 2, 0, L, Math.PI / 2, 0]]
    defs.forEach(([x, z, len, ry], i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(len, H), new THREE.MeshStandardMaterial({ color: 0xe9e2d6, roughness: 0.92, side: THREE.FrontSide, transparent: true }))
      m.position.set(x, H / 2, z)
      m.rotation.y = ry
      m.receiveShadow = true
      m.userData.wall = i
      this.scene.add(m)
      this.walls.push(m)
      const thick = i % 2 === 0
      const col = RAPIER.ColliderDesc.cuboid(thick ? W / 2 + WALL_T : WALL_T / 2, H, thick ? WALL_T / 2 : L / 2 + WALL_T)
        .setTranslation(x + (i === 1 ? WALL_T / 2 : i === 3 ? -WALL_T / 2 : 0), H / 2, z + (i === 0 ? -WALL_T / 2 : i === 2 ? WALL_T / 2 : 0))
      this.wallColliders.push(this.world.createCollider(col))
    })
    const r = Math.max(W, L)
    this.sun.position.set(W * 0.3, H * 2.2, L * 0.6)
    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -r
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = r
    this.sun.shadow.camera.far = 30
    this.sun.shadow.camera.updateProjectionMatrix()
    if (!this.items.length) {
      this.camera.position.set(0, r * 1.05, L * 0.95)
      this.controls.target.set(0, 0.4, 0)
    }
  }

  private floorTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 256
    const g = c.getContext('2d')!
    for (let i = 0; i < 8; i++) { g.fillStyle = `hsl(30,${28 + (i % 3) * 4}%,${40 + ((i * 7) % 5) * 2}%)`; g.fillRect(0, i * 32, 256, 31) }
    g.fillStyle = 'rgba(0,0,0,.18)'; for (let i = 0; i < 8; i++) g.fillRect(0, i * 32 + 31, 256, 1)
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace
    return t
  }

  setRoom(room: RoomSize) {
    this.room = room
    this.buildRoom()
    for (const it of this.items) this.settle(it)
    this.onChange()
  }

  /** Room light, 0 (dark) to 1 (bright daylight): shadows and lamps respond. */
  setLight(level: number) {
    this.hemi.intensity = 0.08 + level * 1.0
    this.sun.intensity = level * 1.8
    this.scene.background = new THREE.Color().setHSL(0.08, 0.15, 0.04 + level * 0.08)
  }

  // ------------------------------------------------------------------ products

  async add(product: PlaceProduct, at?: Partial<RoomItem>): Promise<number> {
    const model = await loadModel(product.model!)
    if (this.disposed) return 0
    const size = sizeOf(model)
    const group = new THREE.Group()
    group.add(model)
    const arcs = new THREE.Group()
    group.add(arcs)
    this.scene.add(group)
    const half = new THREE.Vector3(size.x / 2, size.y / 2, size.z / 2)
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased())
    // 2 mm smaller than the product, so two products can stand touching
    const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(half.x - 0.002, half.y - 0.002, half.z - 0.002).setFriction(0.6), body)
    const onWall = (at?.on ?? (product.mount === 'wall' ? 'wall' : 'floor')) === 'wall'
    const it: Live = {
      uid: this.uid++, product: product.id, item: product, x: 0, z: 0, y: 0, rot: 0, on: onWall ? 'wall' : 'floor', state: {},
      group, model, parts: new Parts(model, product), body, collider, half, wall: 0, lift: 0, arcs,
    }
    if (at && at.x !== undefined) {
      Object.assign(it, { x: at.x, z: at.z ?? 0, y: at.y ?? 0, rot: at.rot ?? 0 })
      if (onWall) it.wall = this.nearestWall(it.x / 100, it.z / 100)
    } else if (onWall) {
      it.wall = 0
      it.y = product.kind === 'tv' || product.kind === 'monitor' ? Math.max(0, 105 - product.heightCm / 2) : Math.max(0, 150 - product.heightCm / 2)
      it.x = 0
    }
    this.items.push(it)
    this.settle(it)
    if (!at || at.x === undefined) this.findFreeSpot(it)
    it.parts.restore(at?.state)
    this.updateArcs()
    this.onChange()
    return it.uid
  }

  remove(uid: number) {
    const i = this.items.findIndex((x) => x.uid === uid)
    if (i < 0) return
    const it = this.items[i]
    this.scene.remove(it.group)
    this.world.removeRigidBody(it.body)
    this.items.splice(i, 1)
    if (this.selected === it) this.select(null)
    this.updateArcs()
    this.onChange()
  }

  private nearestWall(x: number, z: number) {
    const W = this.room.width / 200, L = this.room.length / 200
    const d = [z + L, W - x, L - z, x + W]
    return d.indexOf(Math.min(...d))
  }

  /** Puts the item's 3D body where its numbers say: on the floor, or flat against its wall. */
  private settle(it: Live) {
    const W = this.room.width / 200, L = this.room.length / 200
    let x = it.x / 100, z = it.z / 100, ry = THREE.MathUtils.degToRad(it.rot)
    let y = it.half.y
    if (it.on === 'wall') {
      ry = [0, -Math.PI / 2, Math.PI, Math.PI / 2][it.wall]
      if (it.wall === 0) z = -L + it.half.z
      if (it.wall === 2) z = L - it.half.z
      if (it.wall === 1) x = W - it.half.z
      if (it.wall === 3) x = -W + it.half.z
      y = Math.min(this.room.height / 100 - it.half.y, it.y / 100 + it.half.y)
      it.rot = THREE.MathUtils.radToDeg(ry)
    }
    it.x = x * 100; it.z = z * 100
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry)
    it.body.setNextKinematicTranslation({ x, y, z })
    it.body.setNextKinematicRotation(q)
    it.body.setTranslation({ x, y, z }, true)
    it.body.setRotation(q, true)
    it.group.position.set(x, y - it.half.y + it.lift, z)
    it.group.quaternion.copy(q)
    this.world.propagateModifiedBodyPositionsToColliders()   // queries see the new place at once
  }

  private overlaps(it: Live, x: number, y: number, z: number, ry: number) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry)
    return !!this.world.intersectionWithShape({ x, y, z }, q, it.collider.shape, undefined, undefined, it.collider)
  }

  private findFreeSpot(it: Live) {
    const ry = THREE.MathUtils.degToRad(it.rot)
    for (let r = 0; r < 12; r++) for (let a = 0; a < Math.max(1, r * 6); a++) {
      const ang = (a / Math.max(1, r * 6)) * Math.PI * 2
      const nx = it.x / 100 + Math.cos(ang) * r * 0.25, nz = it.z / 100 + Math.sin(ang) * r * 0.25
      if (it.on === 'wall') { it.x = nx * 100; this.settle(it) } else { it.x = nx * 100; it.z = nz * 100; this.settle(it) }
      const p = it.body.translation()
      if (!this.overlaps(it, p.x, p.y, p.z, it.on === 'wall' ? THREE.MathUtils.degToRad(it.rot) : ry)) return
    }
  }

  /**
   * Moves an item toward (x, z) cm (floor) or along its wall to (x or z, y) cm. Sweeps its real box with
   * Rapier and stops at the first wall/product it would touch, then tries each direction alone so it slides
   * along what it hit. Returns true if anything stopped it.
   */
  moveTo(uid: number, tx: number, tz: number, ty?: number): boolean {
    const it = this.items.find((x) => x.uid === uid)
    if (!it) return false
    const p = it.body.translation()
    const rot = it.body.rotation()
    let target: THREE.Vector3
    if (it.on === 'wall') {
      const along = it.wall % 2 === 0 ? new THREE.Vector3(tx / 100, 0, 0) : new THREE.Vector3(0, 0, tz / 100)
      const y = ty !== undefined ? THREE.MathUtils.clamp(ty / 100 + it.half.y, it.half.y, this.room.height / 100 - it.half.y) : p.y
      target = new THREE.Vector3(it.wall % 2 === 0 ? along.x : p.x, y, it.wall % 2 === 0 ? p.z : along.z)
    } else {
      target = new THREE.Vector3(tx / 100, p.y, tz / 100)
    }
    let pos = new THREE.Vector3(p.x, p.y, p.z)
    let stopped = false
    const sweep = (from: THREE.Vector3, delta: THREE.Vector3) => {
      if (delta.lengthSq() < 1e-10) return from
      const hit = this.world.castShape(from, rot, delta, it.collider.shape, 0, 1, true, undefined, undefined, it.collider)
      if (!hit) return from.clone().add(delta)
      stopped = true
      return from.clone().addScaledVector(delta, Math.max(0, hit.time_of_impact - 1e-3))
    }
    const full = target.clone().sub(pos)
    const tryAll = sweep(pos, full)
    if (!stopped) pos = tryAll
    else {
      stopped = false
      // slide: each axis on its own
      pos = sweep(pos, new THREE.Vector3(full.x, 0, 0))
      pos = sweep(pos, new THREE.Vector3(0, full.y, 0))
      pos = sweep(pos, new THREE.Vector3(0, 0, full.z))
      stopped = true
    }
    if (stopped) this.blocked++
    it.x = pos.x * 100; it.z = pos.z * 100
    if (it.on === 'wall') it.y = (pos.y - it.half.y) * 100
    this.settle(it)
    this.updateArcs()
    this.onChange()
    return stopped
  }

  /** Turns a floor item; refused if the turn would push it into a wall or another product. */
  rotate(uid: number, deg: number): boolean {
    const it = this.items.find((x) => x.uid === uid)
    if (!it || it.on === 'wall') return false
    const p = it.body.translation()
    const next = it.rot + deg
    if (this.overlaps(it, p.x, p.y, p.z, THREE.MathUtils.degToRad(next))) { this.blocked++; return false }
    it.rot = ((next % 360) + 540) % 360 - 180
    this.settle(it)
    this.updateArcs()
    this.onChange()
    return true
  }

  setLift(uid: number, on: boolean) {
    const it = this.items.find((x) => x.uid === uid)
    if (!it) return
    it.lift = on ? 0.08 : 0
    this.settle(it)
  }

  toggle(uid: number, node: string) {
    const it = this.items.find((x) => x.uid === uid)
    if (!it) return
    it.parts.toggle(node)
    this.updateArcs()
    this.onChange()
  }

  select(it: Live | null) {
    this.selected = it
    for (const x of this.items) x.model.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
      if (m && 'emissive' in m && !x.parts.lamps.some((l) => l.mats.includes(m)) && !x.parts.screens.some((s) => s.obj.material === m)) {
        m.emissive.set(x === it ? 0x3a2a08 : 0x000000)
      }
    })
    this.onSelect(it?.uid ?? null)
  }

  // ------------------------------------------------------------------ clearance arcs, TV advice

  private updateArcs() {
    const W = this.room.width / 200, L = this.room.length / 200
    for (const it of this.items) {
      it.arcs.clear()
      for (const s of doorSweeps(it.model, it.item.parts)) {
        const pts: THREE.Vector3[] = []
        let clear = true
        for (let i = 0; i <= 24; i++) {
          const a = s.from + ((s.to - s.from) * i) / 24
          for (const rr of [s.radius * 0.5, s.radius]) {
            const local = new THREE.Vector3(s.hinge.x + Math.cos(a) * rr, 0.01, s.hinge.y + Math.sin(a) * rr)
            const w = it.group.localToWorld(local.clone())
            if (Math.abs(w.x) > W - 0.005 || Math.abs(w.z) > L - 0.005) clear = false
            for (const o of this.items) if (o !== it && o.on === 'floor' && this.insideFootprint(o, w)) clear = false
            if (rr === s.radius) pts.push(local)
          }
        }
        const shape = new THREE.Shape()
        shape.moveTo(s.hinge.x, s.hinge.y)
        for (const p of pts) shape.lineTo(p.x, p.z)
        shape.lineTo(s.hinge.x, s.hinge.y)
        const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: clear ? 0x2fd08f : 0xe0443a, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }))
        mesh.rotation.x = Math.PI / 2
        mesh.position.y = 0.012
        mesh.userData = { arc: s.node, clear }
        it.arcs.add(mesh)
      }
    }
  }

  private insideFootprint(o: Live, w: THREE.Vector3) {
    const l = o.group.worldToLocal(w.clone())
    return Math.abs(l.x) < o.half.x && Math.abs(l.z) < o.half.z && w.y < o.half.y * 2
  }

  tvAdvice(): RoomInfo['tv'] {
    const tv = this.items.find((i) => i.item.kind === 'tv')
    const seat = this.items.find((i) => SEATS.has(i.item.kind))
    if (!tv || !seat) return null
    const d = Math.hypot(tv.x - seat.x, tv.z - seat.z)
    return { distanceCm: Math.round(d), ...tvSizeRange(d), inches: tv.item.screenInches }
  }

  /** Two screen sizes drawn side by side on the TV's wall, centred on the TV. */
  showCompare(sizes: number[] | null) {
    this.compare.clear()
    const tv = this.items.find((i) => i.item.kind === 'tv')
    if (!sizes || !tv) return
    const centre = new THREE.Vector3(0, tv.half.y, tv.half.z + 0.012)
    const gap = 0.12
    const dims = sizes.map(screenCm)
    let x = -(dims.reduce((a, d) => a + d.w / 100, 0) + gap * (sizes.length - 1)) / 2
    dims.forEach((d, i) => {
      const w = d.w / 100, h = d.h / 100
      const geo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, h))
      const line = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: i ? 0x7fb8ff : 0xf0a830 }))
      line.position.set(x + w / 2, centre.y, centre.z)
      const el = document.createElement('div')
      el.className = 'rounded-full bg-ink/85 px-2 py-0.5 text-xs font-bold text-ivory'
      el.textContent = `${sizes[i]}″`
      el.dataset.compare = String(sizes[i])
      const lab = new CSS2DObject(el)
      lab.position.set(0, h / 2 + 0.05, 0)
      line.add(lab)
      const holder = new THREE.Group()
      holder.add(line)
      holder.position.copy(tv.group.position)
      holder.quaternion.copy(tv.group.quaternion)
      this.compare.add(holder)
      x += w + gap
    })
  }

  // ------------------------------------------------------------------ touch

  /** Where an item is on screen (for tests and the floating toolbar). */
  screenOf(uid: number) {
    const it = this.items.find((x) => x.uid === uid)
    if (!it) return null
    const p = it.group.position.clone().add(new THREE.Vector3(0, it.half.y, 0)).project(this.camera)
    const r = this.renderer.domElement.getBoundingClientRect()
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height }
  }

  private pick(e: { clientX: number; clientY: number }) {
    const r = this.renderer.domElement.getBoundingClientRect()
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera)
    for (const h of this.ray.intersectObjects(this.items.map((i) => i.model), true)) {
      const it = this.items.find((i) => { let o: THREE.Object3D | null = h.object; while (o) { if (o === i.model) return true; o = o.parent } return false })
      if (it) return { it, hit: h }
    }
    return null
  }

  private floorPoint(e: { clientX: number; clientY: number }, y = 0) {
    const r = this.renderer.domElement.getBoundingClientRect()
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera)
    return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3())
  }

  private wallPoint(e: { clientX: number; clientY: number }, wall: number) {
    const r = this.renderer.domElement.getBoundingClientRect()
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera)
    const W = this.room.width / 200, L = this.room.length / 200
    const planes = [new THREE.Plane(new THREE.Vector3(0, 0, 1), L), new THREE.Plane(new THREE.Vector3(-1, 0, 0), W), new THREE.Plane(new THREE.Vector3(0, 0, -1), L), new THREE.Plane(new THREE.Vector3(1, 0, 0), W)]
    return this.ray.ray.intersectPlane(planes[wall], new THREE.Vector3())
  }

  private bindPointer() {
    const el = this.renderer.domElement
    const pointers = new Map<number, { x: number; y: number }>()
    let drag: { it: Live; grab: THREE.Vector3; moved: boolean; start: { x: number; y: number }; part: string | null; long: ReturnType<typeof setTimeout> } | null = null
    let twist: { uid: number; angle: number } | null = null
    const angleOf = () => { const [a, b] = [...pointers.values()]; return Math.atan2(b.y - a.y, b.x - a.x) }

    el.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 2 && this.selected && this.selected.on === 'floor') {
        if (drag) clearTimeout(drag.long)
        drag = null
        twist = { uid: this.selected.uid, angle: angleOf() }
        this.controls.enabled = false
        return
      }
      const p = this.pick(e)
      if (!p) { this.select(null); return }
      this.select(p.it)
      this.controls.enabled = false
      el.setPointerCapture(e.pointerId)
      const at = p.it.on === 'wall' ? this.wallPoint(e, p.it.wall) : this.floorPoint(e)
      const centre = new THREE.Vector3(p.it.x / 100, p.it.on === 'wall' ? p.it.y / 100 : 0, p.it.z / 100)
      const it = p.it
      drag = {
        it, grab: at ? at.clone().sub(centre) : new THREE.Vector3(), moved: false, start: { x: e.clientX, y: e.clientY },
        part: it.parts.partFor(p.hit.object),
        long: setTimeout(() => { if (drag && !drag.moved) { this.setLift(it.uid, true); navigator.vibrate?.(15) } }, 450),
      }
    })
    el.addEventListener('pointermove', (e) => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (twist && pointers.size === 2) {
        const a = angleOf()
        const d = THREE.MathUtils.radToDeg(a - twist.angle)
        if (Math.abs(d) >= 3) { this.rotate(twist.uid, -d); twist.angle = a }
        return
      }
      if (!drag) return
      if (!drag.moved && Math.hypot(e.clientX - drag.start.x, e.clientY - drag.start.y) < 6) return
      drag.moved = true
      if (drag.it.on === 'wall') {
        const p = this.wallPoint(e, drag.it.wall)
        if (p) this.moveTo(drag.it.uid, (p.x - drag.grab.x) * 100, (p.z - drag.grab.z) * 100, (p.y - drag.grab.y) * 100)
      } else {
        const p = this.floorPoint(e)
        if (p) this.moveTo(drag.it.uid, (p.x - drag.grab.x) * 100, (p.z - drag.grab.z) * 100)
      }
    })
    const end = (e: PointerEvent) => {
      pointers.delete(e.pointerId)
      if (twist && pointers.size < 2) { twist = null; this.controls.enabled = true; return }
      if (!drag) return
      clearTimeout(drag.long)
      if (!drag.moved && drag.part && drag.it.lift === 0) this.toggle(drag.it.uid, drag.part)
      this.setLift(drag.it.uid, false)
      drag = null
      this.controls.enabled = true
    }
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }

  // ------------------------------------------------------------------ loop

  private last = performance.now()
  private tick() {
    const now = performance.now()
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    this.controls.update()
    // walls between the camera and the room fade, so you can see in
    const camDir = this.camera.getWorldDirection(new THREE.Vector3())
    for (const w of this.walls) {
      const n = new THREE.Vector3(0, 0, 1).applyQuaternion(w.quaternion)
      const m = w.material as THREE.MeshStandardMaterial
      m.opacity = n.dot(camDir) > 0.15 ? 0.12 : 1
      m.depthWrite = m.opacity === 1
    }
    for (const it of this.items) it.parts.update(dt)
    this.world.step()
    this.renderer.render(this.scene, this.camera)
    this.labels.render(this.scene, this.camera)
    this.frames++
  }

  info(): RoomInfo {
    return {
      items: this.items.map((i) => ({ uid: i.uid, sku: i.item.sku, x: Math.round(i.x * 10) / 10, z: Math.round(i.z * 10) / 10, y: Math.round(i.y * 10) / 10,
        rot: Math.round(i.rot), on: i.on, wall: i.wall, sizeCm: { w: +(i.half.x * 200).toFixed(1), d: +(i.half.z * 200).toFixed(1), h: +(i.half.y * 200).toFixed(1) },
        state: i.parts.state() })),
      blocked: this.blocked, frames: this.frames,
      arcs: this.items.flatMap((i) => i.arcs.children.map((c) => ({ uid: i.uid, node: c.userData.arc as string, clear: c.userData.clear as boolean }))),
      tv: this.tvAdvice(),
    }
  }

  toItems(): RoomItem[] {
    return this.items.map((i) => ({ product: i.product, x: Math.round(i.x * 10) / 10, z: Math.round(i.z * 10) / 10, y: Math.round(Math.max(0, i.y) * 10) / 10,
      rot: Math.round(i.rot * 10) / 10, on: i.on, state: i.parts.state() }))
  }

  dispose() {
    this.disposed = true
    this.renderer.setAnimationLoop(null)
    this.controls.dispose()
    this.renderer.dispose()
    this.host.replaceChildren()
  }
}
