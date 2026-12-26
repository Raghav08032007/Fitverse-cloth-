import { motion } from 'motion/react'
import { ArrowLeft, Copy, Download, Link2, Lock, Plus, Trash2, Users } from 'lucide-react'
import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Chip } from '../components/Bits'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { ApiError, bulk, type BulkGroup, type BulkMember } from '../lib/api'
import { cn } from '../lib/cn'

const VERDICT = { green: ['Good fit', 'bg-ideal/15 text-ideal'], amber: ['Close', 'bg-marigold/30 text-ink'], red: ['Poor fit', 'bg-kumkum/10 text-kumkum-deep'] } as const

/** Bulk Fitting for organisers: your fittings, and making a new one. */
export default function BulkFitting() {
  const nav = useNavigate()
  const [groups, setGroups] = useState<BulkGroup[] | null>(null)
  const [cats, setCats] = useState<{ key: string; label: string }[]>([])
  const [making, setMaking] = useState(false)
  useEffect(() => { bulk.list().then((r) => { setGroups(r.groups); setCats(r.categories); if (!r.groups.length) setMaking(true) }).catch(() => setGroups([])) }, [])

  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px]">
      <div className="wrap max-w-5xl">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-kumkum">Bulk Fitting</p>
        <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-5xl leading-[1.02]">Size a whole group from one link</h1>
            <p className="mt-3 text-lg text-muted">For schools, hospitals and companies: share one link; everyone gets their size in a minute, and you get the totals and a sheet for the supplier.</p>
          </div>
          {!making && <button type="button" onClick={() => setMaking(true)} className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-kumkum px-5 font-bold text-ivory shadow-[0_5px_0_var(--color-kumkum-deep)] active:translate-y-1 active:shadow-none"><Plus className="size-5" aria-hidden /> New fitting</button>}
        </div>
        {making && <NewGroup cats={cats} onDone={(g) => nav(`/studio/bulk/${g.id}`)} onCancel={groups?.length ? () => setMaking(false) : undefined} />}
        {groups === null ? <div className="grid min-h-[20vh] place-items-center text-kumkum"><RingsLoader label="Loading" /></div> : groups.length > 0 && (
          <ul className="mt-10 grid gap-4 sm:grid-cols-2" data-testid="bulk-groups">
            {groups.map((g, i) => (
              <motion.li key={g.id} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                <Link to={`/studio/bulk/${g.id}`} className="block rounded-[26px] bg-white p-5 shadow-[0_14px_30px_-22px_rgb(22_18_15/.6)] transition-transform hover:-translate-y-1">
                  <p className="text-sm font-bold text-muted">{g.organisation}</p>
                  <p className="font-display text-2xl">{g.name}</p>
                  <p className="mt-2 flex items-center gap-2 text-sm"><Users className="size-4" aria-hidden /> <b>{g.members}</b> sized · {g.categoryLabel}{g.closed && <span className="rounded-full bg-ink/10 px-2 py-0.5 text-xs font-bold">Closed</span>}</p>
                </Link>
              </motion.li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

function NewGroup({ cats, onDone, onCancel }: { cats: { key: string; label: string }[]; onDone: (g: BulkGroup) => void; onCancel?: () => void }) {
  const [name, setName] = useState('')
  const [org, setOrg] = useState('')
  const [cat, setCat] = useState('shirt')
  const [refLabel, setRefLabel] = useState('')
  const [source, setSource] = useState<'standard' | 'custom'>('standard')
  const [chart, setChart] = useState<NonNullable<BulkGroup['chart']>>([])
  const [fields, setFields] = useState<{ key: string; label: string; required: boolean }[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { bulk.standardChart(cat).then((r) => { setChart(r.chart); setFields(r.fields) }).catch(() => {}) }, [cat])

  async function make(e: React.FormEvent) {
    e.preventDefault()
    setErr(''); setBusy(true)
    try { onDone((await bulk.create({ name, organisation: org, category: cat, refLabel: refLabel || undefined, chartSource: source, chart: source === 'custom' ? chart : undefined })).group) }
    catch (e) { setErr(e instanceof ApiError ? e.message : "We couldn't make it.") } finally { setBusy(false) }
  }
  const input = 'mt-1 min-h-12 w-full rounded-2xl border-2 border-sand bg-white px-4 font-semibold outline-none focus:border-ink'
  return (
    <motion.form onSubmit={make} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="mt-8 grid gap-5 rounded-[32px] bg-white/70 p-6 ring-1 ring-ink/5" data-testid="new-bulk">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-bold">What is it for?<input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Class 10 uniform shirts" className={input} maxLength={80} /></label>
        <label className="text-sm font-bold">Organisation<input required value={org} onChange={(e) => setOrg(e.target.value)} placeholder="St. Joseph's School, Trichy" className={input} maxLength={80} /></label>
        <label className="text-sm font-bold">Ask everyone for (optional)<input value={refLabel} onChange={(e) => setRefLabel(e.target.value)} placeholder="Roll number / Employee ID" className={input} maxLength={40} /></label>
      </div>
      <fieldset>
        <legend className="text-sm font-bold">Garment</legend>
        <div className="mt-2 flex flex-wrap gap-2">{cats.map((c) => <Chip key={c.key} on={cat === c.key} onClick={() => setCat(c.key)}>{c.label}</Chip>)}</div>
      </fieldset>
      <fieldset>
        <legend className="text-sm font-bold">Size chart</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          <Chip on={source === 'standard'} onClick={() => setSource('standard')}>FitVerse standard chart</Chip>
          <Chip on={source === 'custom'} onClick={() => setSource('custom')}>Our supplier's chart</Chip>
        </div>
        <p className="mt-2 text-sm text-muted">{source === 'standard' ? 'Adult sizes XS to 3XL. Your supplier\'s own chart is more accurate: switch to type it in (garment measurements in cm).' : 'Type the garment measurements (cm) from the supplier\'s chart. Circumferences: measure flat and double.'}</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[420px] text-sm" data-testid="chart">
            <thead><tr className="text-left text-muted"><th className="py-1 pr-2">Size</th>{fields.map((f) => <th key={f.key} className="py-1 pr-2">{f.label}{f.required ? '' : ' (opt.)'}</th>)}{source === 'custom' && <th />}</tr></thead>
            <tbody>
              {chart.map((row, i) => (
                <tr key={i} className="border-t border-ink/5">
                  <td className="py-1 pr-2">{source === 'custom' ? <input aria-label={`Size ${i + 1} label`} value={row.label} onChange={(e) => setChart((c) => c.map((r, j) => (j === i ? { ...r, label: e.target.value } : r)))} className="min-h-10 w-16 rounded-lg border-2 border-sand px-2 font-bold outline-none focus:border-ink" /> : <b>{row.label}</b>}</td>
                  {fields.map((f) => (
                    <td key={f.key} className="py-1 pr-2">{source === 'custom'
                      ? <input aria-label={`${row.label} ${f.label}`} inputMode="decimal" value={row[f.key as keyof typeof row] ?? ''} onChange={(e) => setChart((c) => c.map((r, j) => (j === i ? { ...r, [f.key]: e.target.value === '' ? undefined : Number(e.target.value) } : r)))} className="min-h-10 w-20 rounded-lg border-2 border-sand px-2 outline-none focus:border-ink" />
                      : row[f.key as keyof typeof row]}</td>
                  ))}
                  {source === 'custom' && <td><button type="button" aria-label={`Remove size ${row.label}`} onClick={() => setChart((c) => c.filter((_, j) => j !== i))} className="grid size-10 place-items-center rounded-lg text-muted hover:text-kumkum"><Trash2 className="size-4" aria-hidden /></button></td>}
                </tr>
              ))}
            </tbody>
          </table>
          {source === 'custom' && <button type="button" onClick={() => setChart((c) => [...c, { label: '' }])} className="mt-2 inline-flex min-h-10 items-center gap-1 rounded-full bg-ink/5 px-4 text-sm font-bold"><Plus className="size-4" aria-hidden /> Add a size</button>}
        </div>
      </fieldset>
      {err && <p role="alert" className="rounded-xl bg-kumkum/10 p-3 text-sm font-bold text-kumkum-deep">{err}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="inline-flex min-h-14 items-center gap-2 rounded-2xl bg-kumkum px-6 text-lg font-bold text-ivory shadow-[0_6px_0_var(--color-kumkum-deep)] active:translate-y-1.5 active:shadow-none disabled:opacity-60"><Link2 className="size-5" aria-hidden /> {busy ? 'Making…' : 'Make the link'}</button>
        {onCancel && <button type="button" onClick={onCancel} className="min-h-14 rounded-2xl bg-ink/5 px-5 font-bold">Cancel</button>}
      </div>
    </motion.form>
  )
}

/** One fitting: the link and QR, size totals, everyone's sizes, CSV. */
export function BulkGroupPage() {
  const { id = '' } = useParams()
  const toast = useToast()
  const nav = useNavigate()
  const [d, setD] = useState<Awaited<ReturnType<typeof bulk.get>> | null>(null)
  const [qr, setQr] = useState('')
  const [confirm, setConfirm] = useState(false)
  const load = () => bulk.get(Number(id)).then(setD).catch(() => nav('/studio/bulk'))
  useEffect(() => { load() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const link = d ? `${location.origin}/size/${d.group.code}` : ''
  useEffect(() => { if (link) QRCode.toDataURL(link, { margin: 1, width: 220 }).then(setQr).catch(() => {}) }, [link])
  if (!d) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Loading" /></div>
  const g = d.group
  const max = Math.max(1, ...d.sizeCounts.map((s) => s.count))

  async function toggle() { try { await bulk.update(g.id, { closed: !g.closed }); load() } catch (e) { toast(e instanceof ApiError ? e.message : "That didn't work.") } }
  async function removeMember(m: BulkMember) { try { await bulk.removeMember(g.id, m.id); load() } catch { toast("That didn't work.") } }
  async function removeGroup() { await bulk.remove(g.id); toast('Fitting deleted'); nav('/studio/bulk') }

  return (
    <section className="min-h-[100svh] bg-paper pb-20 pt-[104px]">
      <div className="wrap max-w-5xl">
        <Link to="/studio/bulk" className="inline-flex min-h-11 items-center gap-2 font-bold text-muted hover:text-ink"><ArrowLeft className="size-4" aria-hidden /> All fittings</Link>
        <p className="mt-3 text-sm font-bold uppercase tracking-[0.16em] text-kumkum">{g.organisation}</p>
        <h1 className="mt-1 text-5xl leading-[1.02]">{g.name}</h1>
        <p className="mt-2 text-muted">{g.categoryLabel} · {g.chartSource === 'standard' ? 'FitVerse standard chart' : g.chartSource === 'product' ? 'your product\'s chart' : 'your supplier\'s chart'} · {g.members} sized</p>

        <div className="mt-8 grid gap-6 md:grid-cols-[260px_1fr]">
          <div className="rounded-[28px] bg-ink p-5 text-ivory">
            {qr && <img src={qr} alt="QR code for the fitting link" className="mx-auto rounded-2xl bg-white p-2" width={200} height={200} />}
            <p className="mt-3 break-all text-sm text-ivory/75" data-testid="bulk-link">{link}</p>
            <button type="button" onClick={() => { navigator.clipboard?.writeText(link); toast('Link copied') }} className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-marigold font-bold text-ink"><Copy className="size-4" aria-hidden /> Copy link</button>
            <button type="button" onClick={toggle} className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl bg-ivory/10 font-bold">{g.closed ? 'Open it again' : 'Close the fitting'}</button>
          </div>
          <div className="rounded-[28px] bg-white p-5 shadow-[0_16px_36px_-26px_rgb(22_18_15/.6)]">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl">Sizes to order</h2>
              <a href={bulk.csvUrl(g.id)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-peacock px-4 font-bold text-ivory" data-testid="csv"><Download className="size-4" aria-hidden /> CSV for the supplier</a>
            </div>
            <ul className="mt-5 flex h-48 items-end gap-3" data-testid="size-bars">
              {d.sizeCounts.map((s, i) => (
                <li key={s.size} className="flex h-full flex-1 flex-col items-center justify-end gap-1" data-size={s.size} data-count={s.count}>
                  <span className="font-display text-xl">{s.count}</span>
                  <motion.span initial={{ height: 0 }} animate={{ height: `${(s.count / max) * 100}%` }} transition={{ delay: i * 0.05, type: 'spring', stiffness: 120, damping: 18 }}
                    className="w-full min-h-1 rounded-t-xl bg-[linear-gradient(180deg,var(--color-marigold),#d98f12)] shadow-[inset_0_-6px_0_rgb(0_0_0/.08)]" />
                  <span className="text-sm font-bold">{s.size}</span>
                </li>
              ))}
            </ul>
            {d.needsFix > 0 && <p className="mt-3 text-sm text-muted">{d.needsFix} {d.needsFix === 1 ? 'person is' : 'people are'} between sizes: see the tailor fix next to their name.</p>}
          </div>
        </div>

        <h2 className="mt-10 font-display text-3xl">Everyone</h2>
        <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-muted"><Lock className="size-3.5" aria-hidden /> You see measurements only for people who chose to share them.</p>
        {d.members.length === 0 ? <p className="mt-4 rounded-[24px] border-2 border-dashed border-ink/15 p-8 text-center text-muted">No one yet. Share the link or the QR code.</p> : (
          <div className="mt-4 overflow-x-auto rounded-[24px] bg-white">
            <table className="w-full min-w-[560px] text-sm" data-testid="members">
              <thead><tr className="text-left text-muted"><th className="p-3">Name</th><th className="p-3">{g.refLabel ?? 'Ref.'}</th><th className="p-3">Size</th><th className="p-3">Fit</th><th className="p-3">Measurements</th><th /></tr></thead>
              <tbody>
                {d.members.map((m) => (
                  <tr key={m.id} className="border-t border-ink/5" data-ref={m.ref}>
                    <td className="p-3 font-bold">{m.name}</td><td className="p-3">{m.ref}</td>
                    <td className="p-3"><span className="rounded-lg bg-ink px-2 py-1 font-bold text-marigold">{m.size}</span></td>
                    <td className="p-3"><span className={cn('rounded-full px-2 py-1 text-xs font-bold', VERDICT[m.verdict][1])}>{VERDICT[m.verdict][0]}</span>{m.alteration && <span className="mt-1 block text-xs text-muted">{m.alteration}</span>}</td>
                    <td className="p-3 text-muted">{m.measurements ? Object.entries(m.measurements).map(([k, v]) => `${k} ${v}`).join(' · ') : <span className="inline-flex items-center gap-1"><Lock className="size-3" aria-hidden /> private</span>}</td>
                    <td className="p-3"><button type="button" onClick={() => removeMember(m)} aria-label={`Remove ${m.name}`} className="grid size-10 place-items-center rounded-full text-muted hover:bg-kumkum/10 hover:text-kumkum"><Trash2 className="size-4" aria-hidden /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-10">
          {confirm ? <button type="button" onClick={removeGroup} className="min-h-11 rounded-full bg-kumkum px-5 font-bold text-ivory">Delete this fitting and everyone's sizes?</button>
            : <button type="button" onClick={() => setConfirm(true)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink/5 px-5 font-bold"><Trash2 className="size-4" aria-hidden /> Delete fitting</button>}
        </div>
      </div>
    </section>
  )
}
