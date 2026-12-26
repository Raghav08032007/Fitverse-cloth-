import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RingsLoader } from '../RingsLoader'

export type Fitted = { height?: number; chest?: number; waist?: number; hip?: number }

/** Your measurements as a 3D Anny body (made from the numbers only), on a turntable you can drag. */
export function MyBody3D({ version }: { version: number }) {
  const [state, setState] = useState<{ geo?: THREE.BufferGeometry; fitted?: Fitted; error?: string }>({})

  useEffect(() => {
    let alive = true
    setState({})
    ;(async () => {
      try {
        const r = await fetch('/api/v1/measurements/body3d', { credentials: 'same-origin' })
        if (!r.ok) {
          const d = await r.json().catch(() => null)
          throw new Error(d?.error?.message ?? 'Could not make your 3D body.')
        }
        const fitted = JSON.parse(r.headers.get('X-Fitted') ?? '{}') as Fitted
        const buf = await r.arrayBuffer()
        const gltf = await new GLTFLoader().parseAsync(buf, '')
        let geo: THREE.BufferGeometry | undefined
        gltf.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && !geo) geo = (o as THREE.Mesh).geometry })
        geo?.computeVertexNormals()
        if (alive) setState({ geo, fitted })
      } catch (e) {
        if (alive) setState({ error: e instanceof Error ? e.message : 'Could not make your 3D body.' })
      }
    })()
    return () => { alive = false }
  }, [version])

  if (state.error) return <p className="rounded-2xl bg-marigold/15 p-4 text-sm font-semibold" role="alert">{state.error}</p>
  if (!state.geo) {
    return (
      <div className="grid aspect-[3/4] place-items-center rounded-[28px] bg-ink text-marigold" data-testid="body3d-loading">
        <div className="text-center"><div className="mx-auto w-fit scale-150"><RingsLoader label="Shaping your 3D body" /></div>
          <p className="mt-6 text-sm text-ivory/70">Shaping a 3D body to your measurements… about 20 seconds.</p></div>
      </div>
    )
  }
  return (
    <div className="relative aspect-[3/4] overflow-hidden rounded-[28px] bg-[radial-gradient(70%_60%_at_50%_40%,#3d342c,#16120f)]" data-testid="body3d">
      <Canvas camera={{ position: [0, 1.0, 3.2], fov: 32 }} dpr={[1, 2]}>
        <ambientLight intensity={0.45} />
        <directionalLight position={[2, 3, 2]} intensity={1.6} />
        <directionalLight position={[-2, 1.5, -2]} intensity={0.7} color="#F0A830" />
        <Body geo={state.geo} />
        <Controls />
      </Canvas>
      <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs font-semibold text-ivory/60">Drag to turn</p>
    </div>
  )
}

function Body({ geo }: { geo: THREE.BufferGeometry }) {
  const ref = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => new THREE.MeshPhysicalMaterial({
    color: '#EFE5D6', roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.4, sheen: 0.5, sheenColor: new THREE.Color('#F0A830'),
  }), [])
  const box = useMemo(() => { geo.computeBoundingBox(); return geo.boundingBox! }, [geo])
  const h = box.max.y - box.min.y
  return (
    <group position={[0, -h / 2 + 0.95, 0]} scale={1.75 / Math.max(1.2, h)}>
      <mesh ref={ref} geometry={geo} material={mat} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
        <ringGeometry args={[0.32, 0.36, 64]} />
        <meshBasicMaterial color="#F0A830" transparent opacity={0.5} />
      </mesh>
    </group>
  )
}

function Controls() {
  const { camera, gl } = useThree()
  const ctl = useMemo(() => {
    const c = new OrbitControls(camera, gl.domElement)
    c.target.set(0, 0.95, 0)
    c.enablePan = false
    c.enableZoom = false
    c.autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    c.autoRotateSpeed = 1.6
    c.minPolarAngle = Math.PI / 3
    c.maxPolarAngle = Math.PI / 1.8
    return c
  }, [camera, gl])
  useEffect(() => () => ctl.dispose(), [ctl])
  useFrame(() => ctl.update())
  return null
}
