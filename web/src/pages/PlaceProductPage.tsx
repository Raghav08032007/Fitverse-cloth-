import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { BadgeCheck, LayoutGrid, Ruler } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { place } from '../lib/api'
import { PlaceViewer } from '../components/place/PlaceViewer'
import { ARButton } from '../components/place/ARButton'

const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`

/** A Place product: spin it in 3D at true size, use its parts, see it in your room in AR, or plan a room. */
export default function PlaceProductPage() {
  const { slug = '', sku = '' } = useParams()
  const q = useQuery({ queryKey: ['place', slug, sku], queryFn: () => place.one(slug, sku), retry: false })
  const p = q.data?.product

  return (
    <section className="hero-glow min-h-[100svh] pb-20 pt-[96px] text-ivory" data-testid="place-page">
      <div className="wrap max-w-6xl">
        {q.isError && <p className="mt-10 rounded-2xl bg-ivory/8 p-6 text-lg" data-testid="place-missing">{(q.error as Error).message}</p>}
        {p && (
          <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
            <PlaceViewer product={p} className="h-[62svh] min-h-[380px] lg:h-[640px]" />
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="min-w-0">
              <p className="text-sm font-bold uppercase tracking-[0.16em] text-marigold">{p.brand.name}</p>
              <h1 className="mt-2 text-[clamp(2rem,4vw,3.2rem)] leading-[1.05]">{p.name}</h1>
              {p.priceInr != null && <p className="mt-3 font-display text-3xl" data-testid="place-price">{inr(p.priceInr)}</p>}
              <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-ivory/8 px-4 py-2 text-sm ring-1 ring-ivory/10" data-testid="place-size">
                <Ruler className="size-4 text-marigold" aria-hidden />W {p.widthCm} × D {p.depthCm} × H {p.heightCm} cm
                {p.screenInches && <> · {p.screenInches}-inch screen</>}
              </p>
              <div className="mt-6"><ARButton product={p} /></div>
              <Link to={`/room?shop=${encodeURIComponent(p.brand.slug)}&add=${encodeURIComponent(p.sku)}`} data-testid="plan-room"
                className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-full border border-ivory/25 px-6 font-bold transition-colors hover:bg-ivory/5">
                <LayoutGrid className="size-5" aria-hidden />Plan it in a room
              </Link>
              {p.specs.length > 0 && (
                <dl className="mt-8 grid grid-cols-2 gap-3" data-testid="place-specs">
                  {p.specs.map((s) => (
                    <div key={s.label} className="min-w-0 rounded-2xl bg-ivory/6 p-3 ring-1 ring-ivory/10">
                      <dt className="text-xs font-bold uppercase tracking-wide text-ivory/55">{s.label}</dt>
                      <dd className="mt-0.5 break-words font-bold">{s.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <p className="mt-6 flex items-start gap-2 text-sm text-ivory/60"><BadgeCheck className="mt-0.5 size-4 shrink-0 text-[#2fd08f]" aria-hidden />
                The 3D model is checked against the product's real size and approved by {p.brand.name}. Colours can look different on screens.</p>
              {p.photo && <a href={p.photo} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-bold text-marigold underline underline-offset-4">See the real product photo</a>}
            </motion.div>
          </div>
        )}
        {q.isLoading && <div className="h-[60svh] animate-pulse rounded-[28px] bg-ivory/5" />}
      </div>
    </section>
  )
}
