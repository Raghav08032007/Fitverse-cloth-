import { AnimatePresence, motion } from 'motion/react'
import { Clock, Home, LocateFixed, MapPin, Scissors, Search, UserRound } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Chip, inr, Stars } from '../components/Bits'
import { RingsLoader } from '../components/RingsLoader'
import { TailorMap, type MapMarker } from '../components/TailorMap'
import { TiltCard } from '../components/TiltCard'
import { useToast } from '../components/Toast'
import { ApiError, tailors, type ServiceKey, type TailorOptions, type TailorSearch } from '../lib/api'
import { cn } from '../lib/cn'

const TRICHY: [number, number] = [10.7905, 78.7047]
const RADII = [3, 5, 10, 25, 50]

/** Tailor Connect: find tailors near you (location or pincode), on a map and a list. */
export default function Tailors() {
  const toast = useToast()
  const [params] = useSearchParams()
  const carry = useMemo(() => {   // what we're booking for (from a design, a fit check or an order)
    const p = new URLSearchParams()
    for (const k of ['service', 'design', 'garment', 'work']) { const v = params.get(k); if (v) p.set(k, v) }
    return p.toString()
  }, [params])
  const [opts, setOpts] = useState<TailorOptions | null>(null)
  const [service, setService] = useState<ServiceKey | ''>((params.get('service') as ServiceKey) || '')
  const [women, setWomen] = useState(false)
  const [home, setHome] = useState(false)
  const [radius, setRadius] = useState(10)
  const [pin, setPin] = useState(params.get('pincode') ?? '')
  const [where, setWhere] = useState<{ lat: number; lng: number } | { pincode: string } | null>(null)
  const [res, setRes] = useState<TailorSearch | null>(null)
  const [busy, setBusy] = useState(false)
  const [locating, setLocating] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)

  useEffect(() => { tailors.options().then(setOpts).catch(() => {}) }, [])

  const run = useCallback(async () => {
    if (!where) return
    setBusy(true)
    try {
      setRes(await tailors.search({ ...where, radius, service, women, home }))
    } catch (e) { toast(e instanceof ApiError ? e.message : "We couldn't search right now.") } finally { setBusy(false) }
  }, [where, radius, service, women, home, toast])
  useEffect(() => { run() }, [run])

  function locate() {
    if (!navigator.geolocation) return toast('This browser cannot share your location. Type your pincode instead.')
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocating(false); setWhere({ lat: p.coords.latitude, lng: p.coords.longitude }) },
      () => { setLocating(false); toast('We could not get your location. Type your pincode instead.') },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    )
  }
  function byPin(e: React.FormEvent) {
    e.preventDefault()
    if (!/^[1-9]\d{5}$/.test(pin)) return toast('A pincode has 6 digits.')
    setWhere({ pincode: pin })
  }

  const list = res?.tailors ?? []
  const centre: [number, number] = res?.where.lat != null ? [res.where.lat, res.where.lng!] : list[0] ? [list[0].lat, list[0].lng] : TRICHY
  const markers: MapMarker[] = useMemo(() => list.map((t, i) => ({ id: t.slug, lat: t.lat, lng: t.lng, label: t.name, n: i + 1, dim: !t.accepting })), [list])
  const you: [number, number] | null = where && 'lat' in where ? [where.lat, where.lng] : null

  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px]">
      <div className="wrap">
        <div className="max-w-2xl">
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Tailor Connect</p>
          <h1 className="mt-2 text-5xl leading-[1.02]">Find a tailor near you</h1>
          <p className="mt-3 text-lg text-muted">Alterations and stitching from tailors who get your exact measurements, shared only for your order and removed when it's done.</p>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <motion.button type="button" whileTap={{ scale: 0.96 }} onClick={locate} disabled={locating}
            className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-ink px-5 font-bold text-ivory shadow-[0_5px_0_#000] transition-[transform,box-shadow] active:translate-y-1 active:shadow-none disabled:opacity-60">
            <LocateFixed className={cn('size-5', locating && 'animate-spin')} aria-hidden /> {locating ? 'Finding you…' : 'Use my location'}
          </motion.button>
          <span className="text-sm font-bold text-muted">or</span>
          <form onSubmit={byPin} className="flex items-center gap-2">
            <label className="sr-only" htmlFor="pin">Pincode</label>
            <input id="pin" inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} placeholder="Pincode, e.g. 620018"
              className="min-h-12 w-48 rounded-2xl border-2 border-sand bg-white px-4 font-semibold outline-none focus:border-ink" />
            <button type="submit" className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-marigold px-5 font-bold text-ink shadow-[0_5px_0_#b97c14] transition-[transform,box-shadow] active:translate-y-1 active:shadow-none">
              <Search className="size-5" aria-hidden /> Search
            </button>
          </form>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2" aria-label="Filters">
          <Chip on={service === ''} onClick={() => setService('')}>All services</Chip>
          {opts?.services.map((s) => <Chip key={s.key} on={service === s.key} onClick={() => setService(s.key)}>{s.label}</Chip>)}
          <span className="mx-1 h-7 w-px bg-ink/15" aria-hidden />
          <Chip on={women} onClick={() => setWomen((v) => !v)}><UserRound className="size-4" aria-hidden /> Run by women</Chip>
          <Chip on={home} onClick={() => setHome((v) => !v)}><Home className="size-4" aria-hidden /> Home visits</Chip>
          <label className="ml-1 inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-sm font-bold ring-1 ring-ink/10">
            Within
            <select value={radius} onChange={(e) => setRadius(+e.target.value)} className="bg-transparent font-bold outline-none">
              {RADII.map((r) => <option key={r} value={r}>{r} km</option>)}
            </select>
          </label>
        </div>

        {!where ? (
          <div className="mt-10 grid place-items-center rounded-[32px] border-2 border-dashed border-ink/15 bg-white/60 p-12 text-center">
            <motion.div animate={{ rotate: [0, -12, 10, 0] }} transition={{ duration: 2.4, repeat: Infinity, repeatDelay: 1.5 }}>
              <Scissors className="size-12 text-kumkum" aria-hidden />
            </motion.div>
            <p className="mt-4 max-w-md text-lg font-semibold">Share your location or type your pincode to see tailors near you.</p>
            <p className="mt-1 text-sm text-muted">Your location is used for this search only and is not saved.</p>
          </div>
        ) : (
          <div className="mt-8 grid gap-6 lg:grid-cols-[1.05fr_1fr]">
            <div className="lg:sticky lg:top-[96px] lg:self-start">
              <TailorMap center={centre} markers={markers} selected={selected} onSelect={(id) => { setSelected(id); document.getElementById(`t-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }}
                you={you} className="h-[340px] ring-1 ring-ink/10 lg:h-[560px]" />
              {res?.where.source === 'pincode' && <p className="mt-2 text-sm text-muted">Around {res.where.area}, {res.where.district} ({res.where.pincode}).</p>}
              {res?.where.source === 'pincode_only' && <p className="mt-2 text-sm text-muted">We don't have the map position of {res.where.pincode} yet, so these are tailors who gave that pincode. Use your location for distances.</p>}
            </div>
            <div aria-live="polite" aria-busy={busy}>
              {busy && !res ? <div className="grid min-h-[30vh] place-items-center text-kumkum"><RingsLoader label="Finding tailors" /></div>
                : list.length === 0 ? (
                  <p className="rounded-[28px] bg-white p-8 text-center text-muted" data-testid="no-tailors">No tailors {res?.radiusKm ? `within ${res.radiusKm} km` : 'here'} match yet. Try a wider area or fewer filters.</p>
                ) : (
                  <>
                    <p className="mb-3 text-sm font-bold text-muted">{list.length} {list.length === 1 ? 'tailor' : 'tailors'}{res?.radiusKm ? ` within ${res.radiusKm} km` : ''}, nearest first</p>
                    <ul className="grid gap-4" data-testid="tailor-list">
                      <AnimatePresence initial={false}>
                        {list.map((t, i) => {
                          const price = service ? t.services.find((s) => s.key === service) : null
                          return (
                            <motion.li key={t.slug} id={`t-${t.slug}`} layout initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                              transition={{ delay: Math.min(i, 6) * 0.04 }} data-testid="tailor-card" data-slug={t.slug}
                              onMouseEnter={() => setSelected(t.slug)}>
                              <TiltCard max={4}>
                                <article className={cn('rounded-[26px] bg-white p-5 shadow-[0_16px_36px_-24px_rgb(22_18_15/.5)] ring-2 transition-colors', selected === t.slug ? 'ring-marigold' : 'ring-transparent')}>
                                  <div className="flex items-start gap-4">
                                    <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-ink font-display text-lg text-marigold" aria-hidden>{i + 1}</span>
                                    <div className="min-w-0 flex-1">
                                      <h2 className="font-display text-2xl leading-tight">{t.name}</h2>
                                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                                        <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" aria-hidden />{t.area}{t.distanceKm != null && <> · <b className="text-ink" data-testid="distance">{t.distanceKm} km</b></>}</span>
                                        <span className="inline-flex items-center gap-1"><Clock className="size-3.5" aria-hidden />about {t.turnaroundDays} days</span>
                                      </p>
                                      <Stars value={t.rating} count={t.ratings} className="mt-1.5" />
                                      <div className="mt-2 flex flex-wrap gap-1.5">
                                        {!t.accepting && <span className="rounded-full bg-ink/10 px-2.5 py-1 text-xs font-bold">Not taking orders</span>}
                                        {t.womenRun && <span className="rounded-full bg-kumkum/10 px-2.5 py-1 text-xs font-bold text-kumkum-deep">Run by women</span>}
                                        {t.homeVisit && <span className="rounded-full bg-peacock-soft px-2.5 py-1 text-xs font-bold text-peacock">Home visits</span>}
                                        {t.languages.map((l) => <span key={l.code} className="rounded-full bg-sand/60 px-2.5 py-1 text-xs font-bold">{l.label}</span>)}
                                      </div>
                                    </div>
                                    <div className="text-right">
                                      {price ? <p className="text-sm text-muted">from <b className="block font-display text-2xl text-ink">{inr(price.fromInr)}</b></p>
                                        : <p className="text-sm text-muted">{t.services.length} services</p>}
                                    </div>
                                  </div>
                                  <div className="mt-4 flex justify-end">
                                    <Link to={`/tailors/${t.slug}${carry ? `?${carry}` : service ? `?service=${service}` : ''}`}
                                      className="inline-flex min-h-11 items-center gap-2 rounded-full bg-kumkum px-5 font-bold text-ivory shadow-[0_4px_0_var(--color-kumkum-deep)] transition-[transform,box-shadow] hover:-translate-y-0.5 active:translate-y-1 active:shadow-none">
                                      <Scissors className="size-4" aria-hidden /> View & book
                                    </Link>
                                  </div>
                                </article>
                              </TiltCard>
                            </motion.li>
                          )
                        })}
                      </AnimatePresence>
                    </ul>
                  </>
                )}
            </div>
          </div>
        )}
        <p className="mt-10 text-sm text-muted">Are you a tailor? <Link to="/studio/tailor" className="font-bold text-ink underline">Put your shop on FitVerse</Link>. Pincode data source: data.gov.in, Department of Posts (GODL-India).</p>
      </div>
    </section>
  )
}
