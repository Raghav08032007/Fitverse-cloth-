import { motion } from 'motion/react'
import { ArrowLeft, Clock, Home, Lock, MapPin, Scissors, ShieldCheck, Store } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { Chip, inr, Stars } from '../components/Bits'
import { DesignPicture } from '../components/DesignPicture'
import { RingsLoader } from '../components/RingsLoader'
import { TailorMap } from '../components/TailorMap'
import { useToast } from '../components/Toast'
import { ApiError, designs, tailors, type Design, type ServiceKey, type Tailor } from '../lib/api'
import { useMe } from '../lib/auth'
import { cn } from '../lib/cn'

const STITCH: ServiceKey[] = ['blouse', 'kurta', 'kurti', 'shirt', 'dress']

/** A tailor's public page, and booking an alteration or stitching. */
export default function TailorProfile() {
  const { slug = '' } = useParams()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const loc = useLocation()
  const toast = useToast()
  const { data: me } = useMe()
  const [t, setT] = useState<Tailor | null>(null)
  const [reviews, setReviews] = useState<{ rating: number; review: string | null; at: string; service: string; by: string }[]>([])
  const [missing, setMissing] = useState(false)
  const [mine, setMine] = useState<Design[]>([])

  const designParam = params.get('design') ? Number(params.get('design')) : null
  const [service, setService] = useState<ServiceKey | ''>((params.get('service') as ServiceKey) || '')
  const [designId, setDesignId] = useState<number | null>(designParam)
  const [garment, setGarment] = useState(params.get('garment') ?? '')
  const [work, setWork] = useState(params.get('work') ?? '')
  const [notes, setNotes] = useState('')
  const [handover, setHandover] = useState<'drop_off' | 'home_visit'>('drop_off')
  const [share, setShare] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    tailors.get(slug).then((r) => { setT(r.tailor); setReviews(r.reviews) }).catch(() => setMissing(true))
  }, [slug])
  useEffect(() => {
    if (!me) return
    ;(async () => {
      const own = await designs.list().then((r) => r.designs).catch(() => [] as Design[])
      // a Trend Board design you want stitched for yourself
      if (designParam && !own.some((d) => d.id === designParam)) {
        const d = await designs.trend(designParam).then((r) => r.design).catch(() => null)
        if (d) own.unshift(d)
      }
      setMine(own)
    })()
  }, [me, designParam])
  // a design passed in picks its own service
  useEffect(() => {
    const d = mine.find((x) => x.id === designId)
    if (d && STITCH.includes(d.template as ServiceKey)) setService(d.template as ServiceKey)
  }, [mine, designId])
  useEffect(() => { if (t && !service && t.services[0]) setService(t.services[0].key) }, [t]) // eslint-disable-line react-hooks/exhaustive-deps

  const stitching = STITCH.includes(service as ServiceKey)
  const choices = useMemo(() => mine.filter((d) => d.template === service), [mine, service])
  const offered = t?.services.find((s) => s.key === service)

  async function book(e: React.FormEvent) {
    e.preventDefault()
    if (!t || !service) return
    setErr('')
    if (stitching && !share) return setErr('To stitch for you, the tailor needs your measurements. Tick the box to share them for this order.')
    setBusy(true)
    try {
      const r = await tailors.book({ tailor: t.slug, service, designId: stitching ? designId : null, garment: garment.trim() || undefined,
        work: work.trim() || undefined, notes: notes.trim() || undefined, handover, shareMeasurements: share })
      toast(`Booked with ${t.name}. They'll reply here.`)
      nav(`/studio/orders/${r.order.code}`)
    } catch (e) {
      if (e instanceof ApiError && e.code === 'no_measurements') setErr('Add your measurements first: use Body Scan or type them in on My Measurements.')
      else setErr(e instanceof ApiError ? e.message : "That booking didn't go through.")
    } finally { setBusy(false) }
  }

  if (missing) return <section className="wrap pb-20 pt-[120px]"><h1 className="text-4xl">That tailor isn't on FitVerse.</h1><Link to="/tailors" className="mt-4 inline-block font-bold underline">Find a tailor</Link></section>
  if (!t) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading the tailor" /></div>

  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px]">
      <div className="wrap">
        <Link to={`/tailors${loc.search}`} className="inline-flex min-h-11 items-center gap-2 font-bold text-muted hover:text-ink"><ArrowLeft className="size-4" aria-hidden /> All tailors</Link>
        <div className="mt-4 grid gap-8 lg:grid-cols-[1fr_440px]">
          <div>
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="rounded-[32px] bg-ink p-7 text-ivory shadow-[0_24px_50px_-30px_rgb(0_0_0/.8)]">
              <div className="flex items-start gap-4">
                <motion.span initial={{ rotate: -20, scale: 0.6 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}
                  className="grid size-16 shrink-0 place-items-center rounded-3xl bg-marigold text-ink"><Store className="size-8" aria-hidden /></motion.span>
                <div>
                  <h1 className="text-4xl leading-tight sm:text-5xl">{t.name}</h1>
                  <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-ivory/75">
                    <span className="inline-flex items-center gap-1"><MapPin className="size-4" aria-hidden /> {t.area}, {t.city} {t.pincode}</span>
                    <span className="inline-flex items-center gap-1"><Clock className="size-4" aria-hidden /> usually ready in {t.turnaroundDays} days</span>
                  </p>
                  <Stars value={t.rating} count={t.ratings} className="mt-2 text-ivory [&_.text-muted]:text-ivory/60" />
                </div>
              </div>
              {t.about && <p className="mt-5 text-lg text-ivory/85">{t.about}</p>}
              <div className="mt-4 flex flex-wrap gap-2">
                {!t.accepting && <span className="rounded-full bg-ivory/15 px-3 py-1 text-sm font-bold">Not taking new orders</span>}
                {t.womenRun && <span className="rounded-full bg-kumkum px-3 py-1 text-sm font-bold">Run by women</span>}
                {t.homeVisit && <span className="rounded-full bg-peacock px-3 py-1 text-sm font-bold"><Home className="mr-1 inline size-4" aria-hidden />Home visits</span>}
                {t.languages.map((l) => <span key={l.code} className="rounded-full bg-ivory/10 px-3 py-1 text-sm font-bold">{l.label}</span>)}
              </div>
            </motion.div>

            <h2 className="mt-8 text-sm font-bold uppercase tracking-[0.14em] text-muted">Prices</h2>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2" data-testid="price-list">
              {t.services.map((s) => (
                <li key={s.key} className="flex items-center justify-between rounded-2xl bg-white px-5 py-4 shadow-[0_8px_20px_-16px_rgb(22_18_15/.6)]">
                  <span className="font-bold">{s.label}</span><span className="text-muted">from <b className="text-ink">{inr(s.fromInr)}</b></span>
                </li>
              ))}
            </ul>

            <TailorMap center={[t.lat, t.lng]} zoom={15} markers={[{ id: t.slug, lat: t.lat, lng: t.lng, label: t.name }]} selected={t.slug} className="mt-8 h-64 ring-1 ring-ink/10" />
            <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-muted"><Lock className="size-3.5" aria-hidden /> The exact address and phone number are shared once {t.name} accepts your order.</p>

            <h2 className="mt-8 text-sm font-bold uppercase tracking-[0.14em] text-muted">Reviews</h2>
            {reviews.length === 0 ? <p className="mt-3 text-muted">No reviews yet.</p> : (
              <ul className="mt-3 grid gap-3" data-testid="reviews">
                {reviews.map((r, i) => (
                  <li key={i} className="rounded-2xl bg-white p-5">
                    <Stars value={r.rating} />
                    {r.review && <p className="mt-2">“{r.review}”</p>}
                    <p className="mt-1 text-sm text-muted">{r.by} · {r.service} · {new Date(r.at).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <motion.form onSubmit={book} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 }}
            className="h-fit rounded-[32px] bg-white p-6 shadow-[0_24px_50px_-30px_rgb(22_18_15/.55)] lg:sticky lg:top-[96px]" aria-labelledby="book-h" data-testid="book-form">
            <h2 id="book-h" className="font-display text-3xl">Book {t.name}</h2>
            {!me ? (
              <div className="mt-4">
                <p className="text-muted">Sign in to book. Your measurements go to the tailor only for your order.</p>
                <Link to="/signin" state={{ from: `/tailors/${t.slug}${loc.search}` }} className="mt-4 inline-flex min-h-12 items-center rounded-2xl bg-ink px-6 font-bold text-ivory">Sign in to book</Link>
              </div>
            ) : !t.accepting ? <p className="mt-4 text-muted">{t.name} isn't taking new orders right now.</p> : (
              <>
                <fieldset className="mt-4">
                  <legend className="text-sm font-bold">What do you need?</legend>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {t.services.map((s) => <Chip key={s.key} on={service === s.key} onClick={() => { setService(s.key); setErr('') }}>{s.label}</Chip>)}
                  </div>
                </fieldset>

                {stitching ? (
                  <div className="mt-5">
                    <p className="text-sm font-bold">Which design?</p>
                    {choices.length === 0 ? (
                      <p className="mt-2 rounded-2xl bg-sand/40 p-4 text-sm">You have no {offered?.label.replace(' stitching', '').toLowerCase()} designs yet. <Link to={`/studio/designs/new?template=${service}`} className="font-bold underline">Design one</Link>, or describe what you want below.</p>
                    ) : (
                      <ul className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Your designs">
                        {choices.map((d) => (
                          <li key={d.id}>
                            <button type="button" role="radio" aria-checked={designId === d.id} onClick={() => setDesignId(designId === d.id ? null : d.id)}
                              className={cn('grid h-full w-full place-items-center gap-1 rounded-2xl bg-paper p-2 text-xs font-bold ring-2 transition', designId === d.id ? 'ring-marigold' : 'ring-transparent hover:ring-ink/20')}>
                              <DesignPicture params={d.params} alt="" className="h-24" />
                              <span className="line-clamp-2">{d.name}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {!designId && <Text label="Describe the garment" value={garment} onChange={setGarment} placeholder="e.g. Cotton kurta like the photo I'll bring" />}
                  </div>
                ) : (
                  <div className="mt-5 grid gap-3">
                    <Text label="Which garment?" value={garment} onChange={setGarment} placeholder="e.g. Blue jeans, Trichy Threads kurti" />
                    <Text label="What needs doing?" value={work} onChange={setWork} placeholder="e.g. Take in the waist by 2 cm" area />
                  </div>
                )}
                <Text label="Anything else? (optional)" value={notes} onChange={setNotes} placeholder="Lining, pockets, a date you need it by…" area />

                {t.homeVisit && (
                  <fieldset className="mt-4">
                    <legend className="text-sm font-bold">How will the tailor get it?</legend>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Chip on={handover === 'drop_off'} onClick={() => setHandover('drop_off')}>I'll drop it off</Chip>
                      <Chip on={handover === 'home_visit'} onClick={() => setHandover('home_visit')}>Home visit</Chip>
                    </div>
                  </fieldset>
                )}

                <label className={cn('mt-5 flex cursor-pointer gap-3 rounded-2xl p-4 ring-2 transition', share ? 'bg-peacock-soft ring-peacock' : 'bg-paper ring-transparent')}>
                  <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="mt-1 size-5 accent-[var(--color-peacock)]" />
                  <span className="text-sm">
                    <b className="flex items-center gap-1.5"><ShieldCheck className="size-4" aria-hidden /> Share my measurements with {t.name} for this order</b>
                    They see them only after accepting, and they're removed from the order when it's delivered or cancelled.{stitching && ' Needed for stitching.'}
                  </span>
                </label>

                {err && <p role="alert" className="mt-3 rounded-xl bg-kumkum/10 p-3 text-sm font-bold text-kumkum-deep">{err}</p>}
                <motion.button type="submit" disabled={busy || !service} whileTap={{ scale: 0.97 }}
                  className="mt-5 inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-kumkum text-lg font-bold text-ivory shadow-[0_6px_0_var(--color-kumkum-deep)] transition-[transform,box-shadow] active:translate-y-1.5 active:shadow-none disabled:opacity-60">
                  <Scissors className="size-5" aria-hidden /> {busy ? 'Booking…' : `Send request${offered ? ` · from ${inr(offered.fromInr)}` : ''}`}
                </motion.button>
                <p className="mt-2 text-center text-xs text-muted">No payment now. The tailor confirms the price and date; you pay them directly.</p>
              </>
            )}
          </motion.form>
        </div>
      </div>
    </section>
  )
}

function Text({ label, value, onChange, placeholder, area }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; area?: boolean }) {
  const cls = 'mt-1 w-full rounded-2xl border-2 border-sand bg-paper px-4 py-3 font-semibold outline-none focus:border-ink'
  return (
    <label className="mt-3 block text-sm font-bold">
      {label}
      {area ? <textarea rows={2} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={300} className={cls} />
        : <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={120} className={cls} />}
    </label>
  )
}
