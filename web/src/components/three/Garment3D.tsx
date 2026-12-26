import { Canvas, useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { DesignParams } from '../../lib/api'
import { renderDesign } from '../../lib/design/render'

/**
 * A design on a display form, in 3D. The drawn front and back (lib/design/render) are projected
 * onto an oval body whose width at every height is the drawing's own width there, so the 3D
 * garment is exactly the flat one, wrapped. Sleeves are tapered tubes along the drawn sleeves.
 * Drag to turn it; it turns slowly by itself until you touch it.
 */

const K = 6                 // drawing resolution, px per cm
const S = 0.01              // scene units per cm
const DEPTH = 0.72          // cloth depth / width

type Built = { torso: THREE.BufferGeometry; sleeves: THREE.BufferGeometry[]; tex: THREE.CanvasTexture; height: number }

function build(p: DesignParams): Built {
  const f = renderDesign(p, { pxPerCm: K, view: 'front' })
  const b = renderDesign(p, { pxPerCm: K, view: 'back' })
  const W = f.canvas.width, H = f.canvas.height
  // One texture: front on the left half, back (mirrored, as seen from behind) on the right.
  const atlas = document.createElement('canvas'); atlas.width = W * 2; atlas.height = H
  const ax = atlas.getContext('2d')!
  ax.drawImage(f.canvas, 0, 0)
  ax.save(); ax.translate(W * 2, 0); ax.scale(-1, 1); ax.drawImage(b.canvas, 0, 0, W, H); ax.restore()
  const tex = new THREE.CanvasTexture(atlas)
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4

  const alpha = f.canvas.getContext('2d')!.getImageData(0, 0, W, H).data
  const opaque = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H && alpha[(y * W + x) * 4 + 3] > 127
  const g = f.geo
  const yTop = 0, yBot = g.yHem + 3
  const rows = 70, cols = 56
  // half-width (cm) of the body at each drawn row: the run through the centre, but never wider
  // than the shoulders above the armpit (where the sleeves join the body)
  const halfAt = (yCm: number) => {
    const py = Math.round(f.originY + yCm * K), cx = Math.round(f.originX)
    let x = cx
    while (opaque(x + 1, py) || opaque(x + 2, py)) x++
    let half = (x - cx) / K
    if (yCm < g.yArmpit) half = Math.min(half, g.shoulder / 2 + (g.chest / 4 - g.shoulder / 2) * Math.max(0, (yCm - g.yShoulder) / (g.yArmpit - g.yShoulder)))
    return Math.max(half, 3)
  }
  const uvOf = (xCm: number, yCm: number, back: boolean): [number, number] => {
    const u = (f.originX + xCm * K) / W
    return [back ? 1 - u / 2 : u / 2, 1 - (f.originY + yCm * K) / H]
  }
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  for (let r = 0; r <= rows; r++) {
    const yCm = yTop + ((yBot - yTop) * r) / rows
    const a = halfAt(Math.min(yCm, g.yHem + 2.5))
    for (let c = 0; c <= cols; c++) {
      const th = -Math.PI + (2 * Math.PI * c) / cols
      const x = a * Math.sin(th), z = a * DEPTH * Math.cos(th)
      pos.push(x * S, -yCm * S, z * S)
      uv.push(...uvOf(x, yCm, Math.cos(th) < 0))
    }
  }
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const i = r * (cols + 1) + c
    idx.push(i, i + cols + 1, i + 1, i + 1, i + cols + 1, i + cols + 2)
  }
  const torso = new THREE.BufferGeometry()
  torso.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  torso.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  torso.setIndex(idx); torso.computeVertexNormals()

  const sleeves: THREE.BufferGeometry[] = []
  const sl = f.sleeve
  if (sl) for (const sgn of [1, -1]) {
    const root: [number, number] = [(sl.top[0] + sl.under[0]) / 2, (sl.top[1] + sl.under[1]) / 2]
    const tip: [number, number] = [(sl.cuffTop[0] + sl.cuffBottom[0]) / 2, (sl.cuffTop[1] + sl.cuffBottom[1]) / 2]
    const r0 = Math.hypot(sl.top[0] - sl.under[0], sl.top[1] - sl.under[1]) / 2
    const r1 = Math.hypot(sl.cuffTop[0] - sl.cuffBottom[0], sl.cuffTop[1] - sl.cuffBottom[1]) / 2
    const dx = tip[0] - root[0], dy = tip[1] - root[1], L = Math.hypot(dx, dy) || 1
    const n: [number, number] = [-dy / L, dx / L]
    const sp: number[] = [], su: number[] = [], si: number[] = []
    const R = 14, C = 24
    for (let i = 0; i <= R; i++) {
      const t = i / R
      const cx = root[0] + dx * t, cy = root[1] + dy * t, rad = r0 + (r1 - r0) * t
      for (let j = 0; j <= C; j++) {
        const ph = (2 * Math.PI * j) / C
        const x = cx + n[0] * rad * Math.cos(ph), y = cy + n[1] * rad * Math.cos(ph), z = rad * 0.8 * Math.sin(ph)
        sp.push(x * sgn * S, -y * S, z * S)
        su.push(...uvOf(x * sgn, y, z < 0))
      }
    }
    for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) {
      const a = i * (C + 1) + j
      si.push(a, a + C + 1, a + 1, a + 1, a + C + 1, a + C + 2)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2))
    geo.setIndex(si); geo.computeVertexNormals()
    sleeves.push(geo)
  }
  return { torso, sleeves, tex, height: g.yHem * S }
}

function Form({ params, spin }: { params: DesignParams; spin: React.RefObject<{ angle: number; v: number; drag: boolean; idle: number }> }) {
  const group = useRef<THREE.Group>(null)
  const built = useMemo(() => build(params), [params])
  useEffect(() => () => { built.torso.dispose(); built.sleeves.forEach((g) => g.dispose()); built.tex.dispose() }, [built])
  const sheen = params.fabric === 'silk' ? 0.25 : params.fabric === 'chanderi' ? 0.45 : 0.75
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map: built.tex, roughness: sheen, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5 }), [built, sheen])
  useFrame((_, dt) => {
    const s = spin.current!
    if (!s.drag) { s.idle += dt; s.angle += s.v * dt; s.v *= 0.94; if (s.idle > 2.5) s.angle += dt * 0.35 }
    if (group.current) group.current.rotation.y = s.angle
  })
  const top = 0.55
  return (
    <group ref={group} position={[0, top, 0]}>
      <mesh geometry={built.torso} material={mat} castShadow />
      {built.sleeves.map((g, i) => <mesh key={i} geometry={g} material={mat} castShadow />)}
      {/* the display form: neck, pole and base */}
      <mesh position={[0, 0.06, 0]}><cylinderGeometry args={[0.045, 0.055, 0.14, 32]} /><meshStandardMaterial color="#e9dfd0" roughness={0.6} /></mesh>
      <mesh position={[0, -built.height - 0.25, 0]}><cylinderGeometry args={[0.012, 0.012, 0.5, 12]} /><meshStandardMaterial color="#3d342c" metalness={0.6} roughness={0.3} /></mesh>
      <mesh position={[0, -built.height - 0.5, 0]}><cylinderGeometry args={[0.18, 0.2, 0.025, 48]} /><meshStandardMaterial color="#3d342c" metalness={0.6} roughness={0.3} /></mesh>
    </group>
  )
}

export function Garment3D({ params, className }: { params: DesignParams; className?: string }) {
  const spin = useRef({ angle: -0.35, v: 0, drag: false, idle: 0 })
  const last = useRef(0)
  return (
    <div className={className} style={{ touchAction: 'pan-y' }} data-testid="design-3d"
      onPointerDown={(e) => { spin.current.drag = true; spin.current.idle = 0; last.current = e.clientX; (e.target as Element).setPointerCapture?.(e.pointerId) }}
      onPointerMove={(e) => { if (!spin.current.drag) return; const d = (e.clientX - last.current) * 0.012; spin.current.angle += d; spin.current.v = d * 30; last.current = e.clientX }}
      onPointerUp={() => { spin.current.drag = false }} onPointerCancel={() => { spin.current.drag = false }}
      role="img" aria-label="Your design in 3D. Drag to turn it.">
      <Canvas camera={{ position: [0, 0.05, 2.6], fov: 38 }} dpr={[1, 2]} gl={{ preserveDrawingBuffer: true }}>
        <hemisphereLight args={['#fff8ee', '#3d342c', 0.9]} />
        <directionalLight position={[1.5, 2, 2.5]} intensity={1.6} />
        <directionalLight position={[-2, 1, -1.5]} intensity={0.5} color="#f0a830" />
        <Form params={params} spin={spin} />
      </Canvas>
    </div>
  )
}
