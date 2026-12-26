import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { Box, Lightbulb, Ruler, Sparkles, Sun } from 'lucide-react'
import type { PlaceProduct } from '../../lib/api'
import { loadModel, partLabel, Parts, sizeOf } from '../../lib/place/scene'
import { cn } from '../../lib/cn'

declare global {
  interface Window { __fvPlace?: { sizeCm: { w: number; d: number; h: number }; frames: number; parts: Record<string, boolean>; screenFrames: number; lampOn: boolean; light: string } }
}

type Props = { product: PlaceProduct; className?: string; onPart?: (node: string, on: boolean) => void }

/** The 3D product view: orbit, zoom to detail, true-size dimension lines, hotspots, colours, working parts. */
export function PlaceViewer({ product, className, onPart }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const api = useRef<{ setLight: (l: 'studio' | 'room') => void; setDims: (on: boolean) => void; setVariant: (c: string, m?: string) => void; setExploded: (on: boolean) => void; toggle: (n: string) => void } | null>(null)
  const [light, setLight] = useState<'studio' | 'room'>('studio')
  const [dims, setDims] = useState(true)
  const [exploded, setExploded] = useState(false)
  const [variant, setVariant] = useState(0)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [card, setCard] = useState<{ label: string; text: string } | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    const el = host.current
    if (!el || !product.model) return
    let alive = true
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.outputColorSpace = THREE.SRGBColorSpace
    el.appendChild(renderer.domElement)
    const labels = new CSS2DRenderer()
    labels.domElement.className = 'pointer-events-none absolute inset-0'
    el.appendChild(labels.domElement)

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    const studioEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = studioEnv
    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.autoRotateSpeed = 0.8
    const key = new THREE.DirectionalLight(0xffffff, 1.6)
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.radius = 6
    scene.add(key)
    const hemi = new THREE.HemisphereLight(0xfff1e0, 0x3a3026, 0)
    scene.add(hemi)
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.ShadowMaterial({ opacity: 0.28 }))
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    scene.add(ground)

    let parts: Parts | null = null
    let model: THREE.Group | null = null
    const dimGroup = new THREE.Group()
    const hotGroup = new THREE.Group()
    const tints: { mat: THREE.MeshStandardMaterial; from: THREE.Color; to: THREE.Color }[] = []
    let tintT = 1
    const explode = new Map<THREE.Object3D, { p0: THREE.Vector3; off: THREE.Vector3 }>()
    let explodeTarget = 0, explodeK = 0
    let frames = 0
    let lastInput = performance.now()

    const label = (text: string, cls = '') => {
      const d = document.createElement('div')
      d.className = `rounded-full bg-ink/85 px-2.5 py-1 text-xs font-bold text-ivory shadow ${cls}`
      d.textContent = text
      return new CSS2DObject(d)
    }

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight
      renderer.setSize(w, h, false)
      renderer.domElement.style.width = '100%'
      renderer.domElement.style.height = '100%'
      labels.setSize(w, h)
      camera.aspect = w / Math.max(h, 1)
      camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    resize()

    loadModel(product.model).then((g) => {
      if (!alive) return
      model = g
      scene.add(g)
      parts = new Parts(g, product)
      const s = sizeOf(g)
      const r = Math.max(s.x, s.y, s.z)
      camera.position.set(r * 1.35, s.y * 0.9 + r * 0.35, r * 1.9)
      controls.target.set(0, s.y / 2, 0)
      controls.minDistance = 0.12
      controls.maxDistance = r * 5
      key.position.set(r * 1.5, r * 3, r * 2)
      key.shadow.camera.left = key.shadow.camera.bottom = -r * 1.5
      key.shadow.camera.right = key.shadow.camera.top = r * 1.5
      key.shadow.camera.updateProjectionMatrix()

      // Dimension lines: width along the front-bottom edge, depth along the right side, height at the back-right.
      const b = new THREE.Box3().setFromObject(g)
      const m = new THREE.LineBasicMaterial({ color: 0xf0a830 })
      const seg = (a: THREE.Vector3, c: THREE.Vector3, text: string) => {
        dimGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, c]), m))
        const l = label(text, 'ring-1 ring-marigold')
        l.position.copy(a).lerp(c, 0.5)
        l.element.dataset.dim = text
        dimGroup.add(l)
      }
      const off = r * 0.04
      seg(new THREE.Vector3(b.min.x, 0.002, b.max.z + off), new THREE.Vector3(b.max.x, 0.002, b.max.z + off), `${product.widthCm} cm`)
      seg(new THREE.Vector3(b.max.x + off, 0.002, b.min.z), new THREE.Vector3(b.max.x + off, 0.002, b.max.z), `${product.depthCm} cm`)
      seg(new THREE.Vector3(b.max.x + off, 0, b.min.z), new THREE.Vector3(b.max.x + off, b.max.y, b.min.z), `${product.heightCm} cm`)
      scene.add(dimGroup)

      for (const h of product.hotspots) {
        const d = document.createElement('button')
        d.className = 'pointer-events-auto grid size-7 place-items-center rounded-full bg-marigold font-bold text-ink shadow-[0_3px_0_#b97c14] transition-transform hover:-translate-y-0.5'
        d.textContent = '+'
        d.setAttribute('aria-label', h.label)
        d.dataset.hotspot = h.label
        d.onclick = () => setCard({ label: h.label, text: h.text })
        const o = new CSS2DObject(d)
        o.position.set(...h.pos)
        hotGroup.add(o)
      }
      scene.add(hotGroup)

      // Parts view: each top-level part moves out from the centre (a handle stays on its door).
      g.updateWorldMatrix(true, true)
      const centre = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3())
      g.traverse((o) => {
        if (!(o as THREE.Mesh).isMesh || !o.parent || (o.parent as THREE.Mesh).isMesh) return
        const dir = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).sub(centre).setY(0)
        const pw = o.parent.getWorldPosition(new THREE.Vector3())
        const off = o.parent.worldToLocal(pw.clone().add(dir)).sub(o.parent.worldToLocal(pw.clone()))
        explode.set(o, { p0: o.position.clone(), off })
      })
      window.__fvPlace = { sizeCm: { w: +(s.x * 100).toFixed(1), d: +(s.z * 100).toFixed(1), h: +(s.y * 100).toFixed(1) }, frames: 0, parts: {}, screenFrames: 0, lampOn: false, light: 'studio' }
      setStatus('ready')
    }).catch(() => alive && setStatus('error'))

    // Tap a part to use it; drag still orbits.
    const ray = new THREE.Raycaster()
    let down: { x: number; y: number } | null = null
    const onDown = (e: PointerEvent) => { down = { x: e.clientX, y: e.clientY }; lastInput = performance.now(); controls.autoRotate = false }
    const onUp = (e: PointerEvent) => {
      if (!down || !model || !parts) return
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return
      const rect = renderer.domElement.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera)
      const hit = ray.intersectObject(model, true)[0]
      const node = hit && parts.partFor(hit.object)
      if (node) { const on = parts.toggle(node); setOpen((o) => ({ ...o, [node]: on })); onPart?.(node, on); if ('vibrate' in navigator) navigator.vibrate?.(15) }
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)

    api.current = {
      setLight: (l) => {
        scene.environment = l === 'studio' ? studioEnv : null
        hemi.intensity = l === 'room' ? 1.1 : 0
        key.color.set(l === 'room' ? 0xffd9a8 : 0xffffff)
        key.intensity = l === 'room' ? 1.1 : 1.6
        if (window.__fvPlace) window.__fvPlace.light = l
      },
      setDims: (on) => { dimGroup.visible = on },
      setVariant: (color, material) => {
        tints.length = 0
        model?.traverse((o) => {
          const mesh = o as THREE.Mesh
          if (!mesh.isMesh) return
          const mat = mesh.material as THREE.MeshStandardMaterial
          if (material ? mat.name !== material : mat.metalness > 0.5) return
          tints.push({ mat, from: mat.color.clone(), to: new THREE.Color(color) })
        })
        tintT = 0
      },
      setExploded: (on) => { explodeTarget = on ? 1 : 0 },
      toggle: (n) => { if (parts) { const on = parts.toggle(n); setOpen((o) => ({ ...o, [n]: on })); onPart?.(n, on) } },
    }

    let last = performance.now()
    renderer.setAnimationLoop(() => {
      const now = performance.now()
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (now - lastInput > 4000) controls.autoRotate = true
      controls.update()
      parts?.update(dt)
      if (tintT < 1) {
        tintT = Math.min(1, tintT + dt / 0.3)                   // 300 ms colour crossfade
        for (const t of tints) t.mat.color.copy(t.from).lerp(t.to, tintT)
      }
      if (explodeK !== explodeTarget) {
        explodeK = explodeTarget > explodeK ? Math.min(1, explodeK + dt * 2) : Math.max(0, explodeK - dt * 2)
        for (const [o, e] of explode) o.position.copy(e.p0).addScaledVector(e.off, explodeK * 0.35)
      }
      renderer.render(scene, camera)
      labels.render(scene, camera)
      frames++
      if (window.__fvPlace && parts) {
        window.__fvPlace.frames = frames
        window.__fvPlace.parts = parts.state()
        window.__fvPlace.screenFrames = parts.screens[0]?.frames ?? 0
        window.__fvPlace.lampOn = parts.lamps.some((l) => l.on)
      }
    })

    return () => {
      alive = false
      renderer.setAnimationLoop(null)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      controls.dispose()
      pmrem.dispose()
      renderer.dispose()
      el.replaceChildren()
      api.current = null
    }
  }, [product, onPart])

  useEffect(() => api.current?.setLight(light), [light, status])
  useEffect(() => api.current?.setDims(dims), [dims, status])
  useEffect(() => api.current?.setExploded(exploded), [exploded, status])

  const toolBtn = (on: boolean) => cn('inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-sm font-bold transition-all active:translate-y-0.5',
    on ? 'bg-marigold text-ink shadow-[0_4px_0_#b97c14]' : 'bg-ivory/10 text-ivory shadow-[0_4px_0_rgb(0_0_0/.4)] hover:bg-ivory/15')

  return (
    <div className={cn('relative overflow-hidden rounded-[28px] bg-gradient-to-b from-[#2a2420] to-[#15110e]', className)} data-testid="place-viewer" data-status={status}>
      <div ref={host} className="absolute inset-0 touch-none" />
      {status === 'loading' && <div className="absolute inset-0 grid place-items-center text-ivory/70"><Box className="size-10 animate-spin [animation-duration:3s]" aria-hidden /></div>}
      {status === 'error' && <p className="absolute inset-0 grid place-items-center p-6 text-center text-ivory/80">The 3D model couldn't load. Try again in a moment.</p>}
      <div className="absolute inset-x-3 top-3 flex flex-wrap gap-2">
        <button type="button" className={toolBtn(dims)} onClick={() => setDims((v) => !v)} aria-pressed={dims} data-testid="toggle-dims"><Ruler className="size-4" aria-hidden />Size</button>
        <button type="button" className={toolBtn(light === 'room')} onClick={() => setLight((l) => (l === 'studio' ? 'room' : 'studio'))} aria-pressed={light === 'room'} data-testid="toggle-light">
          {light === 'studio' ? <Sun className="size-4" aria-hidden /> : <Lightbulb className="size-4" aria-hidden />}{light === 'studio' ? 'Studio light' : 'Room light'}</button>
        <button type="button" className={toolBtn(exploded)} onClick={() => setExploded((v) => !v)} aria-pressed={exploded} data-testid="toggle-explode"><Sparkles className="size-4" aria-hidden />Parts</button>
      </div>
      {product.parts.length > 0 && (
        <div className="absolute inset-x-3 bottom-3 flex flex-wrap gap-2" data-testid="part-buttons">
          {product.parts.map((p) => (
            <button key={p.node} type="button" className={toolBtn(!!open[p.node])} onClick={() => api.current?.toggle(p.node)} aria-pressed={!!open[p.node]} data-part={p.node}>
              {partLabel(p, !!open[p.node], product.parts)}
            </button>
          ))}
        </div>
      )}
      {product.variants.length > 0 && (
        <div className="absolute right-3 top-16 flex flex-col gap-2" role="radiogroup" aria-label="Colour">
          {product.variants.map((v, i) => (
            <button key={v.name} type="button" role="radio" aria-checked={variant === i} aria-label={v.name} title={v.name} data-variant={v.name}
              onClick={() => { setVariant(i); api.current?.setVariant(v.color, v.material) }}
              className={cn('size-9 rounded-full ring-2 transition-transform hover:scale-110', variant === i ? 'ring-marigold' : 'ring-ivory/30')} style={{ background: v.color }} />
          ))}
        </div>
      )}
      {card && (
        <div className="absolute inset-x-3 bottom-16 rounded-2xl bg-ink/90 p-4 text-ivory shadow-xl ring-1 ring-ivory/15" role="dialog" aria-label={card.label} data-testid="hotspot-card">
          <p className="font-bold">{card.label}</p>
          <p className="mt-1 text-sm text-ivory/75">{card.text}</p>
          <button type="button" className="mt-2 text-sm font-bold text-marigold underline" onClick={() => setCard(null)}>Close</button>
        </div>
      )}
    </div>
  )
}
