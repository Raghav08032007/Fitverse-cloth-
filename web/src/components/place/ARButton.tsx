import { createElement, useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Smartphone, View } from 'lucide-react'
import type { PlaceProduct } from '../../lib/api'

/**
 * "See it in my room": opens the phone's AR at the product's true size (scale locked, no pinch-resize).
 * WebXR first (floor/wall hit-test, light estimation, shadows), then Scene Viewer on Android and
 * Quick Look on iPhone (model-viewer makes the USDZ for it from the same model). On a computer, a QR code
 * opens the same page on a phone.
 */
export function ARButton({ product }: { product: PlaceProduct }) {
  const mv = useRef<HTMLElement & { activateAR?: () => Promise<void>; canActivateAR?: boolean }>(null)
  const [ready, setReady] = useState(false)
  const [can, setCan] = useState<boolean | null>(null)
  const [qr, setQr] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    // model-viewer's own build carries its own three.js, so it doesn't clash with ours; only loaded here
    import('@google/model-viewer/dist/model-viewer.min.js').then(() => {
      // decoders from our own site, never a public CDN
      const MV = customElements.get('model-viewer') as unknown as Record<string, string> | undefined
      if (MV) { MV.meshoptDecoderLocation = '/place/meshopt_decoder.js'; MV.dracoDecoderLocation = '/place/draco/'; MV.ktx2TranscoderLocation = '/place/basis/' }
      if (alive) setReady(true)
    })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    const el = mv.current
    if (!ready || !el) return
    const check = () => setCan(!!el.canActivateAR)
    el.addEventListener('load', check)
    const t = setTimeout(check, 1500)
    return () => { el.removeEventListener('load', check); clearTimeout(t) }
  }, [ready])

  const open = async () => {
    if (can && mv.current?.activateAR) { await mv.current.activateAR(); return }
    setQr(await QRCode.toDataURL(location.href, { margin: 1, width: 220, color: { dark: '#1a1410', light: '#fdf8f0' } }))
  }

  const wall = product.mount === 'wall'
  return (
    <div data-testid="ar">
      {ready && (product.arModel ?? product.model) && createElement('model-viewer', {
        ref: mv, src: product.arModel ?? product.model, ar: true, 'ar-modes': 'webxr scene-viewer quick-look', 'ar-scale': 'fixed',
        'ar-placement': wall ? 'wall' : 'floor', 'xr-environment': true, 'shadow-intensity': '1', 'shadow-softness': '0.8',
        alt: `${product.name}, ${product.widthCm} × ${product.depthCm} × ${product.heightCm} cm`, 'data-testid': 'model-viewer',
        style: { position: 'absolute', width: '1px', height: '1px', opacity: 0, pointerEvents: 'none' },
      })}
      <button type="button" onClick={open} data-testid="ar-open" data-can={can === null ? 'checking' : String(can)} className="group relative inline-flex w-full rounded-2xl bg-[#b97c14] pb-[6px] sm:w-auto">
        <span className="flex min-h-14 w-full -translate-y-[6px] items-center justify-center gap-2 rounded-2xl bg-marigold px-7 text-lg font-bold text-ink transition-transform group-hover:-translate-y-[8px] group-active:translate-y-0">
          <View className="size-6" aria-hidden />See it in my room
        </span>
      </button>
      <p className="mt-2 text-sm text-ivory/65" data-testid="ar-badge">True size {product.widthCm} × {product.depthCm} × {product.heightCm} cm · {wall ? 'hangs on your wall' : 'stands on your floor'}</p>
      {qr && (
        <div className="mt-4 flex items-center gap-4 rounded-2xl bg-ivory/8 p-4 ring-1 ring-ivory/10" data-testid="ar-qr">
          <img src={qr} alt="QR code to open this page on your phone" className="size-28 rounded-xl" />
          <p className="text-sm text-ivory/80"><Smartphone className="mb-1 size-5 text-marigold" aria-hidden />Scan with your phone's camera to see it in your room. AR needs a phone: Android with Google Play Services for AR, or an iPhone.</p>
        </div>
      )}
    </div>
  )
}
