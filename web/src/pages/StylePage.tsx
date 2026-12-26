import { AnimatePresence, motion } from 'motion/react'
import { Camera, Check, Glasses, ImageUp, Palette, RefreshCw, Scissors, Sparkles, Trash2, Wand2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { ApiError, looks, type Analysis, type FaceShape, type LookBasics, type Palette as Pal, type Ratios, type StyleProfile } from '../lib/api'
import { cn } from '../lib/cn'
import { useCamera } from '../lib/useCamera'

const SHAPE_NAME: Record<FaceShape, string> = { oval: 'Oval', round: 'Round', square: 'Square', heart: 'Heart', oblong: 'Oblong', diamond: 'Diamond' }

/** An outline of the face from its measured ratios (forehead, cheekbones, jaw, chin, length). */
function facePath(r: Ratios) {
  const W = 100, H = 100 * Math.min(1.8, Math.max(1.05, r.length)) * 0.92
  const cx = 60, top = 10
  const at = (t: number) => top + H * t
  const half = (w: number) => (W * w) / 2
  const F = half(r.forehead), C = half(1), J = half(r.jaw), K = half(Math.max(0.18, r.chin))
  return `M ${cx} ${at(0)}
    C ${cx + F * 0.75} ${at(0)} ${cx + F} ${at(0.06)} ${cx + F} ${at(0.14)}
    C ${cx + C} ${at(0.3)} ${cx + C} ${at(0.5)} ${cx + J + (C - J) * 0.35} ${at(0.65)}
    C ${cx + J} ${at(0.8)} ${cx + K} ${at(0.94)} ${cx} ${at(1)}
    C ${cx - K} ${at(0.94)} ${cx - J} ${at(0.8)} ${cx - J - (C - J) * 0.35} ${at(0.65)}
    C ${cx - C} ${at(0.5)} ${cx - C} ${at(0.3)} ${cx - F} ${at(0.14)}
    C ${cx - F} ${at(0.06)} ${cx - F * 0.75} ${at(0)} ${cx} ${at(0)} Z`
}
const IDEAL: Record<FaceShape, Ratios> = {
  oval: { length: 1.45, forehead: 0.9, jaw: 0.76, chin: 0.5 }, round: { length: 1.2, forehead: 0.92, jaw: 0.86, chin: 0.6 },
  square: { length: 1.25, forehead: 0.95, jaw: 0.94, chin: 0.62 }, heart: { length: 1.32, forehead: 0.98, jaw: 0.68, chin: 0.36 },
  oblong: { length: 1.65, forehead: 0.9, jaw: 0.82, chin: 0.55 }, diamond: { length: 1.4, forehead: 0.76, jaw: 0.7, chin: 0.42 },
}

/** The Monk scale as a 3D arc of tone discs; the estimate glows, the chosen one lifts. */
function ToneArc({ tones, estimate, near, chosen, onPick, skinHex }: {
  tones: { tone: number; hex: string }[]; estimate: number | null; near: number[]; chosen: number | null; onPick: (t: number) => void; skinHex: string | null
}) {
  return (
    <div className="relative mx-auto h-[250px] w-full max-w-[560px]" style={{ perspective: 900 }} data-testid="tone-arc">
      <div className="absolute inset-0" style={{ transform: 'rotateX(28deg)', transformStyle: 'preserve-3d' }}>
        {tones.map(({ tone, hex }, i) => {
          const a = Math.PI * (0.08 + (0.84 * i) / 9)
          const x = 50 - Math.cos(a) * 44, y = 88 - Math.sin(a) * 70
          const on = chosen === tone
          return (
            <motion.button key={tone} type="button" onClick={() => onPick(tone)} aria-pressed={on} aria-label={`Monk tone ${tone}${estimate === tone ? ' (our estimate)' : ''}`}
              className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
              style={{ left: `${x}%`, top: `${y}%` }}
              initial={{ scale: 0, opacity: 0 }} animate={{ scale: on ? 1.3 : near.includes(tone) ? 1.08 : 0.92, opacity: 1, z: on ? 40 : 0 }}
              whileHover={{ scale: 1.25 }} transition={{ type: 'spring', stiffness: 380, damping: 20, delay: i * 0.03 }}>
              <span className={cn('block size-12 rounded-full ring-2 ring-offset-2 ring-offset-ink sm:size-14', on ? 'ring-marigold' : near.includes(tone) ? 'ring-ivory/50' : 'ring-transparent')}
                style={{ background: `radial-gradient(circle at 35% 30%, color-mix(in srgb, ${hex} 70%, white), ${hex} 55%, color-mix(in srgb, ${hex} 75%, black))`, boxShadow: '0 10px 22px -8px rgb(0 0 0 / .7)' }} />
              <span className="mt-1 block text-center text-xs font-bold text-ivory/70">{tone}</span>
              {estimate === tone && <motion.span className="absolute -inset-2 rounded-full ring-2 ring-marigold/70" animate={{ scale: [1, 1.18, 1], opacity: [0.9, 0.2, 0.9] }} transition={{ repeat: Infinity, duration: 1.8 }} />}
            </motion.button>
          )
        })}
      </div>
      {skinHex && (
        <div className="absolute bottom-0 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full bg-ivory/10 py-2 pl-2 pr-4 backdrop-blur">
          <span className="size-9 rounded-full ring-2 ring-ivory/40" style={{ background: skinHex }} />
          <span className="text-sm"><strong>Your skin in this photo</strong><br /><span className="text-ivory/60">Pick the tone closest to it</span></span>
          {chosen && <span className="size-9 rounded-full ring-2 ring-marigold" style={{ background: tones[chosen - 1].hex }} />}
        </div>
      )}
    </div>
  )
}

/** Classic colour draping: the selfie with a cloth of the chosen colour under the face. */
function Drape({ photo, box, colour }: { photo: HTMLImageElement | null; box: number[] | null; colour: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const x = c.getContext('2d')!
    const W = c.width, H = c.height
    x.clearRect(0, 0, W, H)
    if (photo && box) {
      const [bx, by, bw, bh] = box
      const pw = photo.naturalWidth, ph = photo.naturalHeight
      // crop: the face in the upper part, room for the drape below
      const cw = bw * pw * 1.9, ch = cw * (H / W)
      const cx = (bx + bw / 2) * pw - cw / 2, cy = by * ph - bh * ph * 0.35
      x.drawImage(photo, cx, cy, cw, ch, 0, 0, W, H)
    } else {
      x.fillStyle = '#2a231d'; x.fillRect(0, 0, W, H)
    }
    // the drape: a cloth over the shoulders with soft folds
    const top = H * 0.7
    const g = x.createLinearGradient(0, top, 0, H)
    g.addColorStop(0, colour); g.addColorStop(1, colour)
    x.save()
    x.beginPath()
    x.moveTo(0, top + 26)
    x.bezierCurveTo(W * 0.3, top - 8, W * 0.7, top - 8, W, top + 26)
    x.lineTo(W, H); x.lineTo(0, H); x.closePath()
    x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 18; x.shadowOffsetY = -4
    x.fillStyle = g; x.fill()
    x.shadowColor = 'transparent'
    x.clip()
    for (let i = 0; i < 7; i++) { // folds
      const fx = (W * (i + 0.5)) / 7
      const fg = x.createLinearGradient(fx - 22, 0, fx + 22, 0)
      fg.addColorStop(0, 'rgba(0,0,0,0)'); fg.addColorStop(0.5, i % 2 ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.16)'); fg.addColorStop(1, 'rgba(0,0,0,0)')
      x.fillStyle = fg; x.fillRect(fx - 22, top - 10, 44, H)
    }
    x.restore()
  }, [photo, box, colour])
  return <canvas ref={ref} width={360} height={440} className="w-full rounded-[28px] ring-1 ring-ivory/15" aria-label="Your photo with a cloth of the chosen colour" role="img" data-testid="drape" />
}

export default function StylePage() {
  const toast = useToast()
  const { videoRef, state: cam, start, stop } = useCamera()
  const [basics, setBasics] = useState<LookBasics | null>(null)
  const [profile, setProfile] = useState<StyleProfile | null>(null)
  const [step, setStep] = useState<'photo' | 'tone' | 'quiz' | 'result'>('photo')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [an, setAn] = useState<Analysis | null>(null)
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null)
  const [tone, setTone] = useState<number | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [pal, setPal] = useState<(Pal & { undertone: string; depth: string }) | null>(null)
  const [drape, setDrape] = useState<string>('#0f6e6a')
  const drapeRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    looks.basics().then(setBasics).catch(() => setErr("We couldn't load the style tools."))
    looks.profile().then(({ profile: p }) => {
      if (!p) return
      setProfile(p); setTone(p.tone); setAnswers(p.answers ?? {}); setPal({ ...p, undertone: p.undertone, depth: p.depth })
      setDrape(p.clothes[0]?.hex ?? '#0f6e6a'); setStep('result')
    }).catch(() => {})
    return () => stop()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function analyse(blob: Blob) {
    setBusy(true); setErr('')
    try {
      const r = await looks.analyse(blob)
      setAn(r); setTone(r.tone)
      const img = new Image(); img.src = URL.createObjectURL(blob); await img.decode().catch(() => {}); setPhoto(img)
      setStep('tone'); stop()
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "We couldn't read that photo.")
    } finally { setBusy(false) }
  }

  async function capture() {
    const v = videoRef.current
    if (!v) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    analyse(await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/jpeg', 0.92)))
  }

  async function finishQuiz(a: Record<string, string>) {
    if (!tone) return
    setBusy(true)
    try {
      const r = await looks.colours({ tone, answers: a })
      setPal(r); setDrape(r.clothes[0]?.hex ?? drape); setStep('result')
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'Something went wrong.') } finally { setBusy(false) }
  }

  async function save() {
    if (!tone || !pal) return
    setBusy(true)
    try {
      const { profile: p } = await looks.saveProfile({ tone, toneEstimate: an?.tone ?? profile?.toneEstimate ?? null, answers: Object.keys(answers).length === 3 ? answers : undefined,
        undertone: pal.undertone, faceShape: an?.faceShape ?? profile?.faceShape ?? null, ratios: an?.ratios ?? profile?.ratios ?? null })
      setProfile(p)
      toast('Saved. The Trial Room now shows your shades first.')
    } catch (e) { setErr(e instanceof ApiError ? e.message : "We couldn't save.") } finally { setBusy(false) }
  }

  async function forget() {
    await looks.deleteProfile()
    setProfile(null); setAn(null); setPal(null); setTone(null); setAnswers({}); setPhoto(null); setStep('photo')
    toast('Your style profile was deleted.')
  }

  const shape = an?.faceShape ?? profile?.faceShape ?? null
  const ratios = an?.ratios ?? profile?.ratios ?? null
  const tips = an?.faceTips ?? profile?.faceTips ?? null

  return (
    <section className="min-h-[100svh] pb-24 pt-[112px]">
      <div className="wrap">
        <Link to="/studio" className="text-sm font-semibold text-muted hover:text-ink">← Back to studio</Link>
        <div className="hero-glow relative mt-4 overflow-hidden rounded-[32px] p-8 text-ivory md:p-12">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <p className="text-sm font-bold uppercase tracking-[0.16em] text-ivory/50">Phase 6 · Complete Look</p>
              <h1 className="mt-3 text-[clamp(2.4rem,5vw,4rem)] leading-[1.02]">Colours that <em className="italic text-marigold">suit you</em></h1>
              <p className="mt-4 max-w-xl text-lg text-ivory/70">One selfie and three questions: your skin tone, undertone and face shape, then the clothes, lipsticks, hair colours and jewellery that suit them.</p>
            </div>
            <ol className="flex gap-2 text-xs font-bold" aria-label="Steps">
              {(['photo', 'tone', 'quiz', 'result'] as const).map((s, i) => (
                <li key={s} className={cn('grid size-9 place-items-center rounded-full', step === s ? 'bg-marigold text-ink' : 'bg-ivory/10 text-ivory/60')} aria-current={step === s ? 'step' : undefined}>{i + 1}</li>
              ))}
            </ol>
          </div>

          <AnimatePresence mode="wait">
            {step === 'photo' && (
              <motion.div key="photo" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} className="mt-8 grid items-center gap-8 md:grid-cols-[1fr_1fr]">
                <div className="relative mx-auto aspect-[3/4] w-full max-w-sm overflow-hidden rounded-[28px] bg-ink-2 ring-1 ring-ivory/15">
                  <video ref={videoRef} playsInline muted className={cn('size-full -scale-x-100 object-cover', cam !== 'live' && 'hidden')} />
                  {cam === 'live' && (
                    <svg viewBox="0 0 300 400" className="pointer-events-none absolute inset-0 size-full" aria-hidden>
                      <defs><mask id="oval"><rect width="300" height="400" fill="white" /><ellipse cx="150" cy="175" rx="92" ry="122" fill="black" /></mask></defs>
                      <rect width="300" height="400" fill="rgb(22 18 15 / .55)" mask="url(#oval)" />
                      <motion.ellipse cx="150" cy="175" rx="92" ry="122" fill="none" stroke="#F0A830" strokeWidth="3" strokeDasharray="8 8" animate={{ strokeDashoffset: [0, -32] }} transition={{ repeat: Infinity, duration: 1.4, ease: 'linear' }} />
                    </svg>
                  )}
                  {cam !== 'live' && <div className="absolute inset-0 grid place-items-center text-ivory/40"><Camera className="size-16" aria-hidden /></div>}
                </div>
                <div>
                  <h2 className="text-3xl">Take a selfie in daylight</h2>
                  <ul className="mt-4 space-y-2 text-ivory/75">
                    <li>Face a window, no makeup or filters if you can.</li>
                    <li>Look straight at the camera with your eyes open: the whites of your eyes tell us the colour of your light.</li>
                    <li>Hair away from your cheeks; no glasses.</li>
                  </ul>
                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    {cam === 'live'
                      ? <button type="button" onClick={capture} disabled={busy} className="inline-flex min-h-14 items-center gap-2 rounded-full bg-marigold px-8 font-bold text-ink shadow-[0_10px_40px_-10px_rgb(240_168_48/.7)] transition-transform hover:-translate-y-0.5 active:scale-95">{busy ? <RingsLoader label="Reading" /> : <Camera className="size-5" aria-hidden />} Take the selfie</button>
                      : <button type="button" onClick={() => start('user')} className="inline-flex min-h-14 items-center gap-2 rounded-full bg-marigold px-8 font-bold text-ink"><Camera className="size-5" aria-hidden /> Turn on camera</button>}
                    <label className="inline-flex min-h-12 cursor-pointer items-center gap-2 font-bold text-ivory/85 underline decoration-marigold decoration-2 underline-offset-4">
                      {busy && cam !== 'live' ? <RingsLoader label="Reading" /> : <ImageUp className="size-4" aria-hidden />} Use a photo instead
                      <input type="file" accept="image/*" className="sr-only" data-testid="selfie-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) analyse(f); e.target.value = '' }} />
                    </label>
                  </div>
                  {(cam === 'denied' || cam === 'unavailable') && <p className="mt-3 text-sm text-marigold">The camera is off or missing. Use a photo instead.</p>}
                  <p className="mt-6 text-sm text-ivory/55">The photo is read and then thrown away; only the results are saved, and only if you choose.</p>
                </div>
              </motion.div>
            )}

            {step === 'tone' && an && basics && (
              <motion.div key="tone" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} className="mt-8">
                <h2 className="text-center text-3xl">Which tone is closest to your skin?</h2>
                <p className="mx-auto mt-2 max-w-xl text-center text-ivory/70">Our estimate is <strong>tone {an.tone}</strong> on the Monk Skin Tone scale. A single photo is usually right to within one step, so check it against your skin and tap the closest.</p>
                <ToneArc tones={basics.tones} estimate={an.tone} near={an.nearTones} chosen={tone} onPick={setTone} skinHex={an.skinHex} />
                {an.notes.map((n) => <p key={n} className="mx-auto mt-3 max-w-xl rounded-2xl bg-marigold/15 p-3 text-center text-sm">{n}</p>)}
                <div className="mt-6 flex justify-center gap-3">
                  <button type="button" onClick={() => { setStep('photo'); setAn(null) }} className="min-h-12 rounded-full bg-ivory/10 px-5 font-bold"><RefreshCw className="mr-1 inline size-4" aria-hidden /> New photo</button>
                  <button type="button" onClick={() => setStep('quiz')} disabled={!tone} className="min-h-12 rounded-full bg-marigold px-6 font-bold text-ink">That's me: tone {tone}</button>
                </div>
                <p className="mt-4 text-center text-xs text-ivory/45">{basics.credit}</p>
              </motion.div>
            )}

            {step === 'quiz' && basics && (
              <motion.div key="quiz" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -16 }} className="mt-8" data-testid="quiz">
                <h2 className="text-3xl">Your undertone, in three questions</h2>
                <p className="mt-2 max-w-2xl text-ivory/70">Undertone can't be read reliably from a photo (on our test photos it didn't separate warm from neutral at all), so we ask.</p>
                <div className="mt-6 grid gap-4 md:grid-cols-3">
                  {basics.quiz.map((q, qi) => (
                    <motion.fieldset key={q.key} initial={{ rotateY: -70, opacity: 0 }} animate={{ rotateY: 0, opacity: 1 }} transition={{ delay: qi * 0.12, type: 'spring', stiffness: 160, damping: 18 }}
                      className="rounded-[24px] bg-ivory/8 p-5 ring-1 ring-ivory/10" style={{ transformPerspective: 800 }}>
                      <legend className="sr-only">{q.question}</legend>
                      <p className="font-bold">{q.question}</p>
                      <div className="mt-3 grid gap-2" role="radiogroup" aria-label={q.question}>
                        {q.options.map((o) => (
                          <button key={o.value} type="button" role="radio" aria-checked={answers[q.key] === o.value} onClick={() => setAnswers((a) => ({ ...a, [q.key]: o.value }))}
                            className={cn('min-h-11 rounded-2xl px-4 text-left text-sm font-bold transition-all', answers[q.key] === o.value ? 'bg-marigold text-ink shadow-[0_4px_0_#a46d10]' : 'bg-ivory/10 hover:bg-ivory/15')}>{o.label}</button>
                        ))}
                      </div>
                    </motion.fieldset>
                  ))}
                </div>
                <div className="mt-6 flex justify-end gap-3">
                  <button type="button" onClick={() => setStep('tone')} className="min-h-12 rounded-full bg-ivory/10 px-5 font-bold">Back</button>
                  <button type="button" disabled={Object.keys(answers).length < 3 || busy} onClick={() => finishQuiz(answers)} className="min-h-12 rounded-full bg-marigold px-6 font-bold text-ink disabled:opacity-50">{busy ? <RingsLoader label="Working" /> : 'Show my colours'}</button>
                </div>
              </motion.div>
            )}

            {step === 'result' && pal && (
              <motion.div key="result" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-8 grid gap-8 lg:grid-cols-[360px_1fr]" data-testid="style-result">
                <div ref={drapeRef}>
                  <Drape photo={photo} box={an?.faceBox ?? null} colour={drape} />
                  <p className="mt-2 text-center text-sm text-ivory/60">{photo ? 'Tap or drag a colour onto your photo to drape it.' : 'Take a new selfie to see colours draped on you.'}</p>
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-2 rounded-full bg-ivory/10 px-3 py-1.5 text-sm font-bold"><span className="size-5 rounded-full" style={{ background: basics?.tones[(tone ?? 1) - 1].hex }} /> Tone {tone} · {pal.depth}</span>
                    <span className="rounded-full bg-ivory/10 px-3 py-1.5 text-sm font-bold capitalize">{pal.undertone} undertone</span>
                    <span className="rounded-full bg-ivory/10 px-3 py-1.5 text-sm font-bold capitalize">{pal.metal} jewellery</span>
                  </div>
                  <p className="mt-3 max-w-2xl text-ivory/75">{pal.why}</p>
                  <p className="mt-5 text-xs font-bold uppercase tracking-[0.14em] text-ivory/50">Clothes colours</p>
                  <div className="mt-2 flex flex-wrap gap-3" data-testid="palette">
                    {pal.clothes.map((c) => (
                      <motion.button key={c.name} type="button" drag dragSnapToOrigin whileDrag={{ scale: 1.3, zIndex: 20 }} whileHover={{ y: -4 }}
                        onDragEnd={(_, info) => { const r = drapeRef.current?.getBoundingClientRect(); if (r && info.point.x - window.scrollX >= r.left && info.point.x - window.scrollX <= r.right && info.point.y - window.scrollY >= r.top && info.point.y - window.scrollY <= r.bottom) setDrape(c.hex) }}
                        onClick={() => setDrape(c.hex)} aria-label={`Drape ${c.name}`} aria-pressed={drape === c.hex}
                        className={cn('grid w-16 cursor-grab touch-none justify-items-center gap-1 active:cursor-grabbing', drape === c.hex && 'text-marigold')}>
                        <span className="size-12 rounded-2xl shadow-[0_8px_18px_-8px_rgb(0_0_0/.7)] ring-2 ring-ivory/20" style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${c.hex} 80%, white), ${c.hex} 45%, color-mix(in srgb, ${c.hex} 80%, black))` }} />
                        <span className="text-[11px] font-bold capitalize">{c.name}</span>
                      </motion.button>
                    ))}
                  </div>
                  {pal.avoid.length > 0 && <p className="mt-3 text-sm text-ivory/60">Wear less near your face: {pal.avoid.map((a) => a.name).join(', ')}.</p>}
                  <div className="mt-6 grid gap-4 sm:grid-cols-2">
                    <div className="rounded-[24px] bg-ivory/8 p-4">
                      <p className="flex items-center gap-2 font-bold"><Sparkles className="size-4 text-marigold" aria-hidden /> Lipsticks for you</p>
                      <div className="mt-3 flex flex-wrap gap-3">{pal.lipsticks.map((l) => <span key={l.hex} className="inline-flex items-center gap-2 text-sm"><span className="h-7 w-4 rounded-t-full" style={{ background: l.hex }} />{l.name}</span>)}</div>
                    </div>
                    <div className="rounded-[24px] bg-ivory/8 p-4">
                      <p className="flex items-center gap-2 font-bold"><Palette className="size-4 text-marigold" aria-hidden /> Hair colours for you</p>
                      <div className="mt-3 flex flex-wrap gap-3">{pal.hair.map((l) => <span key={l.hex} className="inline-flex items-center gap-2 text-sm"><span className="size-6 rounded-full" style={{ background: l.hex }} />{l.name}</span>)}</div>
                    </div>
                  </div>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <button type="button" onClick={save} disabled={busy} data-testid="save-profile" className="inline-flex min-h-12 items-center gap-2 rounded-full bg-marigold px-6 font-bold text-ink">{busy ? <RingsLoader label="Saving" /> : <Check className="size-4" aria-hidden />} {profile ? 'Update my style profile' : 'Save my style profile'}</button>
                    <Link to="/trial-room?tab=look" className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ivory px-6 font-bold text-ink"><Wand2 className="size-4" aria-hidden /> Try these on live</Link>
                    <button type="button" onClick={() => { setStep('photo'); setAn(null) }} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ivory/10 px-5 font-bold"><RefreshCw className="size-4" aria-hidden /> Start again</button>
                    {profile && <button type="button" onClick={forget} className="inline-flex min-h-12 items-center gap-2 rounded-full px-4 font-bold text-ivory/70 hover:text-ivory"><Trash2 className="size-4" aria-hidden /> Delete</button>}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          {err && <p role="alert" className="mt-6 rounded-2xl bg-kumkum/25 p-4 font-semibold">{err}</p>}
        </div>

        {step === 'result' && shape && ratios && tips && (
          <motion.div initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} className="mt-10 grid gap-8 rounded-[32px] bg-ink p-8 text-ivory md:grid-cols-[260px_1fr] md:p-10" data-testid="face-tips">
            <div className="grid place-items-center">
              <svg viewBox="0 0 120 190" className="w-full max-w-[220px]" aria-label={`${SHAPE_NAME[shape]} face outline`} role="img">
                <motion.path d={facePath(IDEAL[shape])} fill="none" stroke="rgb(245 239 230 / .25)" strokeWidth="1.5" strokeDasharray="4 4" />
                <motion.path initial={{ d: facePath(IDEAL.oval), pathLength: 0 }} animate={{ d: facePath(ratios), pathLength: 1 }} transition={{ duration: 1.2, ease: 'easeOut' }}
                  fill="rgb(240 168 48 / .12)" stroke="#F0A830" strokeWidth="2.5" />
              </svg>
              <p className="mt-2 text-xs text-ivory/50">Your outline (gold) over a textbook {shape} face</p>
            </div>
            <div>
              <p className="text-sm font-bold uppercase tracking-[0.16em] text-marigold">Face Shape Tips</p>
              <h2 className="mt-2 text-4xl">{SHAPE_NAME[shape]} face</h2>
              <p className="mt-2 text-ivory/70">{tips.about} Face shape is a styling guide, not a measurement with one right answer{an?.shapeScores?.[1] ? `; yours is also close to ${an.shapeScores[1][0]}` : ''}.</p>
              <div className="mt-6 grid gap-4 md:grid-cols-3">
                {([['Glasses frames', Glasses, tips.frames], ['Earrings', Sparkles, tips.earrings], ['Hairstyles', Scissors, tips.hair]] as const).map(([t, Icon, list]) => (
                  <div key={t} className="rounded-[22px] bg-ivory/8 p-4">
                    <p className="flex items-center gap-2 font-bold"><Icon className="size-4 text-marigold" aria-hidden /> {t}</p>
                    <ul className="mt-2 space-y-1.5 text-sm text-ivory/80">{list.map((x) => <li key={x}>{x}</li>)}</ul>
                  </div>
                ))}
              </div>
              <Link to="/trial-room?tab=accessories" className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-ivory/10 px-5 text-sm font-bold hover:bg-ivory/15">Try frames and earrings live</Link>
            </div>
          </motion.div>
        )}
      </div>
    </section>
  )
}
