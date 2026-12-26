import { AnimatePresence, motion } from 'motion/react'
import { Check, Ruler, ShieldCheck, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { RingsLoader } from '../components/RingsLoader'
import { ApiError, bulk, type BulkGroup, type BulkMember } from '../lib/api'
import { cn } from '../lib/cn'

const HOW: Record<string, string> = {
  chest: 'Around the fullest part of the chest, under the arms.',
  waist: 'Around the natural waist, at the navel.',
  hip: 'Around the fullest part of the hips.',
  shoulder: 'Across the back, from shoulder point to shoulder point.',
  sleeve: 'From the shoulder point down to the wrist.',
  inseam: 'Inside leg, from the crotch to the ankle.',
}

/** The Bulk Fitting link: anyone can get their size, with or without an account. */
export default function BulkJoin() {
  const { code = '' } = useParams()
  const [info, setInfo] = useState<Awaited<ReturnType<typeof bulk.open>> | null>(null)
  const [missing, setMissing] = useState(false)
  const [name, setName] = useState('')
  const [ref, setRef] = useState('')
  const [vals, setVals] = useState<Record<string, string>>({})
  const [share, setShare] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({})
  const [result, setResult] = useState<BulkMember | null>(null)

  useEffect(() => {
    let live = true   // a late, stale answer must not wipe what the person has started typing
    bulk.open(code).then((r) => { if (!live) return; setInfo(r); setName(r.name ?? ''); if (r.me) { setResult(r.me); setRef(r.me.ref ?? '') } }).catch(() => live && setMissing(true))
    return () => { live = false }
  }, [code])

  async function submit(useProfile: boolean) {
    setErr(''); setFieldErr({}); setBusy(true)
    try {
      const r = await bulk.join(code, { name: name.trim() || undefined, ref: ref.trim() || undefined, shareMeasurements: share, ...(useProfile ? { useProfile: true } : { measurements: vals }) })
      setResult(r.me)
    } catch (e) {
      if (e instanceof ApiError) { setErr(e.message); setFieldErr(e.fields) } else setErr("That didn't go through.")
    } finally { setBusy(false) }
  }

  if (missing) return <section className="wrap pb-20 pt-[120px]"><h1 className="text-4xl">This fitting link isn't valid.</h1><p className="mt-2 text-muted">Ask your organiser for the link again.</p></section>
  if (!info) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading" /></div>
  const g: BulkGroup = info.group
  const fields = [...g.required.map((f) => ({ ...f, req: true })), ...g.optional.map((f) => ({ ...f, req: false }))]
  const input = 'mt-1 min-h-12 w-full rounded-2xl border-2 bg-white px-4 font-semibold outline-none focus:border-ink'

  return (
    <section className="min-h-[100svh] bg-[radial-gradient(circle_at_20%_0%,#fff6e3,var(--color-paper)_45%)] pb-20 pt-[104px]">
      <div className="wrap max-w-2xl">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">{g.organisation}</p>
        <h1 className="mt-2 text-4xl leading-[1.05] sm:text-5xl">{g.name}</h1>
        <p className="mt-2 text-lg text-muted">Find your {g.categoryLabel.toLowerCase()} size in a minute.</p>

        <AnimatePresence mode="wait">
          {result ? (
            <motion.div key="done" initial={{ opacity: 0, scale: 0.94, rotateX: -12 }} animate={{ opacity: 1, scale: 1, rotateX: 0 }} exit={{ opacity: 0 }}
              className="mt-8 rounded-[32px] bg-ink p-8 text-center text-ivory shadow-[0_30px_60px_-30px_rgb(0_0_0/.8)]" style={{ perspective: 800 }} data-testid="bulk-result">
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 14, delay: 0.1 }}
                className="mx-auto grid size-14 place-items-center rounded-full bg-ideal"><Check className="size-8" aria-hidden /></motion.span>
              <p className="mt-4 text-ivory/70">Your size</p>
              <motion.p initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.2 }} className="font-display text-8xl text-marigold" data-testid="my-size">{result.size}</motion.p>
              <p className="mt-2 text-lg">{result.verdict === 'green' ? 'A good fit.' : result.verdict === 'amber' ? 'Close: the nearest size.' : 'The nearest size, but not a great fit.'}</p>
              {result.alteration && <p className="mx-auto mt-2 max-w-md text-ivory/75">{result.alteration}</p>}
              <p className="mt-6 text-sm text-ivory/60">{g.organisation} has your size{result.shared ? ' and measurements' : ''}. You can close this page.</p>
              <button type="button" onClick={() => setResult(null)} className="mt-4 min-h-11 rounded-full bg-ivory/10 px-5 font-bold">Measure again</button>
            </motion.div>
          ) : g.closed ? (
            <p key="closed" className="mt-8 rounded-[28px] bg-white p-8 text-center text-muted">This fitting has closed. Ask {g.organisation} if you still need a size.</p>
          ) : (
            <motion.form key="form" onSubmit={(e) => { e.preventDefault(); submit(false) }} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
              className="mt-8 grid gap-4 rounded-[32px] bg-white p-6 shadow-[0_24px_50px_-30px_rgb(22_18_15/.55)]" data-testid="bulk-form" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-bold">Your name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={cn(input, fieldErr.name ? 'border-kumkum' : 'border-sand')} /></label>
                {g.refLabel && <label className="text-sm font-bold">{g.refLabel}<input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={40} className={cn(input, fieldErr.ref ? 'border-kumkum' : 'border-sand')} /></label>}
              </div>

              {info.signedIn && info.hasMeasurements && (
                <motion.button type="button" whileTap={{ scale: 0.97 }} disabled={busy} onClick={() => submit(true)}
                  className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-peacock text-lg font-bold text-ivory shadow-[0_6px_0_#0a4f4c] active:translate-y-1.5 active:shadow-none disabled:opacity-60">
                  <Sparkles className="size-5" aria-hidden /> Use my saved measurements
                </motion.button>
              )}
              <p className="text-sm font-bold text-muted">{info.signedIn && info.hasMeasurements ? 'Or type them in (cm):' : 'Type your measurements in cm, with a tape, over light clothes:'}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                {fields.map((f) => (
                  <label key={f.key} className="text-sm font-bold">
                    <span className="flex items-center gap-1.5"><Ruler className="size-3.5" aria-hidden />{f.label}{!f.req && <span className="font-normal text-muted">(optional)</span>}</span>
                    <input inputMode="decimal" value={vals[f.key] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [f.key]: e.target.value.replace(/[^\d.]/g, '') }))}
                      aria-describedby={`h-${f.key}`} aria-invalid={!!fieldErr[f.key] || undefined} className={cn(input, fieldErr[f.key] ? 'border-kumkum' : 'border-sand')} placeholder="cm" />
                    <span id={`h-${f.key}`} className="mt-1 block text-xs font-normal text-muted">{HOW[f.key]}</span>
                  </label>
                ))}
              </div>
              <label className={cn('flex cursor-pointer gap-3 rounded-2xl p-4 ring-2 transition', share ? 'bg-peacock-soft ring-peacock' : 'bg-paper ring-transparent')}>
                <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="mt-1 size-5 accent-[var(--color-peacock)]" />
                <span className="text-sm"><b className="flex items-center gap-1.5"><ShieldCheck className="size-4" aria-hidden /> Share my measurements with {g.organisation}</b>Optional. Without this they see only your name and size.</span>
              </label>
              {err && <p role="alert" className="rounded-xl bg-kumkum/10 p-3 text-sm font-bold text-kumkum-deep">{err}</p>}
              <motion.button type="submit" disabled={busy} whileTap={{ scale: 0.97 }}
                className="inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-kumkum text-lg font-bold text-ivory shadow-[0_6px_0_var(--color-kumkum-deep)] active:translate-y-1.5 active:shadow-none disabled:opacity-60">
                {busy ? 'Working it out…' : 'Get my size'}
              </motion.button>
              {!info.signedIn && <p className="text-center text-sm text-muted">Have a FitVerse Body Scan? <Link to="/signin" state={{ from: `/size/${code}` }} className="font-bold text-ink underline">Sign in</Link> to use it.</p>}
            </motion.form>
          )}
        </AnimatePresence>
      </div>
    </section>
  )
}
