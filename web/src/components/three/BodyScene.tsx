import { Canvas, useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'

/**
 * The FitVerse mannequin: a turned (lathe) torso in the capture pose, arms slightly away
 * from the body, with three measuring rings at chest, waist and hip. Each ring is an
 * ellipse (depth = 62% of width), the same shape the measurement engine uses
 * (C ≈ 2π·√((a²+b²)/2)). A scan line sweeps the body and lights each ring as it passes.
 */

const DEPTH = 0.62
const TORSO: [number, number][] = [
  [0.001, -0.09], [0.14, -0.075], [0.222, -0.01], [0.236, 0.06], [0.218, 0.16], [0.183, 0.27],
  [0.19, 0.36], [0.222, 0.46], [0.238, 0.53], [0.25, 0.575], [0.215, 0.628], [0.1, 0.668],
  [0.056, 0.7], [0.056, 0.755], [0.001, 0.765],
]
export const RINGS = [
  { key: 'chest', y: 0.46, r: 0.222 * 1.09, color: '#F0A830' },
  { key: 'waist', y: 0.27, r: 0.183 * 1.12, color: '#E0613F' },
  { key: 'hip', y: 0.06, r: 0.236 * 1.09, color: '#5FD3C7' },
] as const

const SCAN_LOW = -0.95
const SCAN_HIGH = 0.9

function Mannequin({ spin }: { spin: React.RefObject<{ angle: number; velocity: number; dragging: boolean; reduce: boolean }> }) {
  const group = useRef<THREE.Group>(null)
  const scan = useRef<THREE.Mesh>(null)
  const ringMats = useRef<THREE.MeshBasicMaterial[]>([])

  const torsoGeo = useMemo(() => {
    const g = new THREE.LatheGeometry(TORSO.map(([r, y]) => new THREE.Vector2(r, y)), 96)
    g.scale(1, 1, DEPTH)
    g.computeVertexNormals()
    return g
  }, [])
  const skin = useMemo(() => new THREE.MeshPhysicalMaterial({
    color: '#EFE5D6', roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.35, sheen: 0.6, sheenColor: new THREE.Color('#F0A830'),
  }), [])
  const wire = useMemo(() => new THREE.MeshBasicMaterial({ color: '#F0A830', wireframe: true, transparent: true, opacity: 0.09 }), [])
  const dot = useMemo(() => new THREE.MeshBasicMaterial({ color: '#FFE2A8' }), [])

  const joints: [number, number, number][] = [
    [-0.25, 0.6, 0.06], [0.25, 0.6, 0.06], [-0.315, 0.27, 0.06], [0.315, 0.27, 0.06], [-0.37, -0.02, 0.06], [0.37, -0.02, 0.06],
    [-0.115, 0.0, 0.08], [0.115, 0.0, 0.08], [-0.12, -0.48, 0.06], [0.12, -0.48, 0.06], [-0.12, -0.93, 0.05], [0.12, -0.93, 0.05],
  ]

  useFrame((state, dt) => {
    const s = spin.current
    if (!s.dragging) {
      s.velocity *= Math.pow(0.04, dt) // inertia after a drag
      const idle = s.reduce ? 0 : 0.28
      s.angle += (s.velocity + idle) * dt
    }
    if (group.current) {
      group.current.rotation.y = s.angle
      group.current.position.y = s.reduce ? 0 : Math.sin(state.clock.elapsedTime * 0.9) * 0.015
    }
    const t = s.reduce ? 0.5 : (Math.sin(state.clock.elapsedTime * 0.7) + 1) / 2
    const scanY = SCAN_LOW + (SCAN_HIGH - SCAN_LOW) * t
    if (scan.current) scan.current.position.y = scanY
    RINGS.forEach((ring, i) => {
      const m = ringMats.current[i]
      if (m) m.opacity = 0.45 + 0.55 * Math.max(0, 1 - Math.abs(scanY - ring.y) * 6)
    })
  })

  return (
    <group ref={group} position={[0, 0.02, 0]}>
      <mesh geometry={torsoGeo} material={skin} />
      <mesh geometry={torsoGeo} material={wire} scale={1.004} />
      <mesh position={[0, 0.855, 0]} material={skin}><sphereGeometry args={[0.112, 48, 48]} /></mesh>
      {[-1, 1].map((side) => (
        <group key={side}>
          <mesh position={[side * 0.115, -0.5, 0]} material={skin}><capsuleGeometry args={[0.083, 0.78, 12, 32]} /></mesh>
          <group position={[side * 0.245, 0.56, 0]} rotation={[0, 0, side * 0.2]}>
            <mesh position={[0, -0.29, 0]} material={skin}><capsuleGeometry args={[0.056, 0.56, 12, 32]} /></mesh>
            <mesh material={skin}><sphereGeometry args={[0.075, 24, 24]} /></mesh>
          </group>
        </group>
      ))}
      {joints.map((p, i) => (
        <mesh key={i} position={p} material={dot}><sphereGeometry args={[0.013, 12, 12]} /></mesh>
      ))}
      {RINGS.map((ring, i) => (
        <mesh key={ring.key} position={[0, ring.y, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[ring.r, ring.r * DEPTH, 1]}>
          <torusGeometry args={[1, 0.022, 12, 128]} />
          <meshBasicMaterial ref={(m) => { if (m) ringMats.current[i] = m }} color={ring.color} transparent toneMapped={false} />
        </mesh>
      ))}
      {/* Scan line: a thin glowing ellipse that sweeps the body. */}
      <mesh ref={scan} rotation={[Math.PI / 2, 0, 0]} scale={[0.56, 0.56 * DEPTH, 1]}>
        <torusGeometry args={[1, 0.006, 8, 128]} />
        <meshBasicMaterial color="#FFE2A8" transparent opacity={0.85} toneMapped={false} />
      </mesh>
      {/* Floor glow under the feet. */}
      <mesh position={[0, -1.0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.55, 64]} />
        <meshBasicMaterial color="#F0A830" transparent opacity={0.12} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh position={[0, -0.999, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[0.5, 0.5, 1]}>
        <torusGeometry args={[1, 0.008, 8, 96]} />
        <meshBasicMaterial color="#F0A830" transparent opacity={0.5} toneMapped={false} />
      </mesh>
    </group>
  )
}

export default function BodyScene({ reduce, active }: { reduce: boolean; active: boolean }) {
  const spin = useRef({ angle: -0.5, velocity: 0, dragging: false, reduce })
  spin.current.reduce = reduce
  const last = useRef({ x: 0, t: 0 })

  return (
    <div
      className="size-full cursor-grab touch-pan-y active:cursor-grabbing"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        spin.current.dragging = true
        spin.current.velocity = 0
        last.current = { x: e.clientX, t: performance.now() }
      }}
      onPointerMove={(e) => {
        if (!spin.current.dragging) return
        const now = performance.now()
        const dx = e.clientX - last.current.x
        const dt = Math.max(1, now - last.current.t) / 1000
        spin.current.angle += dx * 0.011
        spin.current.velocity = Math.max(-9, Math.min(9, (dx * 0.011) / dt))
        last.current = { x: e.clientX, t: now }
      }}
      onPointerUp={() => { spin.current.dragging = false }}
      onPointerCancel={() => { spin.current.dragging = false }}
    >
      <Canvas
        frameloop={active ? 'always' : 'never'}
        dpr={[1, 1.75]}
        camera={{ position: [0, -0.04, 3.05], fov: 38 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        aria-hidden
      >
        <ambientLight intensity={0.55} />
        <directionalLight position={[2.5, 3, 2]} intensity={2.1} color="#FFF1DC" />
        <directionalLight position={[-3, 1, -2]} intensity={1.4} color="#F0A830" />
        <pointLight position={[0, -1, 1.5]} intensity={2.2} color="#D2492A" distance={4} />
        <Mannequin spin={spin} />
      </Canvas>
    </div>
  )
}
