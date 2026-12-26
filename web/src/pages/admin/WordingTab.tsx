/**
 * Admin → Wording (Phase 18). Reviewers' suggestions wait here. Staff approve them (after an edit if
 * needed) or say why not; approved wording replaces the built-in text for everyone within minutes, and
 * can be undone. Staff also choose who reviews and in which languages. English only, like the rest
 * of the admin console.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { Check, ExternalLink, Languages, RotateCcw, UserPlus, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { RingsLoader } from '../../components/RingsLoader'
import { useToast } from '../../components/Toast'
import { ApiError, wording, type Reviewer, type WordingLine, type WordingSuggestion } from '../../lib/api'
import { cn } from '../../lib/cn'
import { LANGS, wordingProblems, type Lang } from '../../lib/i18n'

/** What kind of server sentence a key like "api.fit.tailor" is. */
const SERVER_KIND: Record<string, string> = { msg: 'message', side: 'message', fit: 'fit sentence', zone: 'word in fit sentences', name: 'measurement name', scan: 'Body Scan note', email: 'email' }

type View = 'pending' | 'approved' | 'rejected' | 'live' | 'reviewers'
const VIEWS: { id: View; label: string }[] = [
  { id: 'pending', label: 'Waiting' }, { id: 'approved', label: 'Approved' }, { id: 'rejected', label: 'Not used' },
  { id: 'live', label: 'Live wording' }, { id: 'reviewers', label: 'Reviewers' },
]
const PROBLEM: Record<string, string> = {
  empty: 'Write the wording.', long: 'This is too long.', blanks: 'Keep every {blank} exactly as in the English.',
  marks: 'Keep the <b> marks as in the English.', same: 'Same as now.',
}
const langLabel = (l: Lang) => { const x = LANGS.find((y) => y.code === l)!; return `${x.english} · ${x.name}` }
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '')
const errText = (e: unknown) => (e instanceof ApiError ? Object.values(e.fields)[0] || e.message : 'Something went wrong.')

function Marked({ text }: { text: string }) {
  return <>{text.split(/(\{\w+\}|<\/?\w+>)/g).map((p, i) => /^(\{\w+\}|<\/?\w+>)$/.test(p)
    ? <code key={i} className="mx-0.5 rounded bg-peacock/12 px-1 font-mono text-[0.85em] text-peacock">{p}</code> : <span key={i}>{p}</span>)}</>
}

export function WordingTab() {
  const [view, setView] = useState<View>('pending')
  const [lang, setLang] = useState<Lang | undefined>()
  const counts = useQuery({ queryKey: ['admin-wording', 'pending', undefined], queryFn: () => wording.queue('pending') })
  const pending = counts.data?.pending ?? {}
  const total = Object.values(pending).reduce((a, b) => a + (b ?? 0), 0)
  return (
    <section aria-labelledby="wording-h" data-testid="admin-wording">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 id="wording-h" className="text-3xl">Wording</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Native speakers suggest better wording from review mode. Approved wording replaces the built-in text for everyone within a few minutes, with no new
            release, and can be undone. Suggestions must keep the English text’s <code>{'{blanks}'}</code> and <code>{'<b>'}</code> marks.
          </p>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Wording views">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => setView(v.id)} data-testid={`wording-view-${v.id}`}
            className={cn('relative min-h-11 rounded-2xl px-4 text-sm font-bold transition-transform', view === v.id ? 'bg-ink text-ivory shadow-[0_4px_0_#000]' : 'bg-white ring-1 ring-ink/10 hover:-translate-y-0.5')}>
            {v.label}{v.id === 'pending' && total > 0 && <span className="ml-2 rounded-full bg-marigold px-2 text-ink">{total}</span>}
          </button>
        ))}
      </div>

      {view !== 'reviewers' && (
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Language">
          <LangPill on={!lang} onClick={() => setLang(undefined)}>All languages</LangPill>
          {LANGS.map((l) => (
            <LangPill key={l.code} on={lang === l.code} onClick={() => setLang(l.code)} testid={`wording-lang-${l.code}`}>
              {l.english}{view === 'pending' && !!pending[l.code] && <span className="ml-1.5 rounded-full bg-marigold px-1.5 text-ink">{pending[l.code]}</span>}
            </LangPill>
          ))}
        </div>
      )}

      <div className="mt-5">
        {view === 'live' ? <Live lang={lang} /> : view === 'reviewers' ? <Reviewers /> : <Queue status={view} lang={lang} />}
      </div>
    </section>
  )
}

function LangPill({ on, onClick, children, testid }: { on: boolean; onClick: () => void; children: ReactNode; testid?: string }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} data-testid={testid}
      className={cn('min-h-9 rounded-full px-3 text-xs font-bold transition-colors', on ? 'bg-peacock text-ivory' : 'bg-sand text-ink hover:bg-sand/70')}>{children}</button>
  )
}

function Queue({ status, lang }: { status: 'pending' | 'approved' | 'rejected'; lang?: Lang }) {
  const q = useQuery({ queryKey: ['admin-wording', status, lang], queryFn: () => wording.queue(status, lang) })
  if (q.isLoading) return <div className="text-kumkum"><RingsLoader label="Loading" /></div>
  const items = q.data?.suggestions ?? []
  if (!items.length) return <p className="rounded-[22px] bg-white p-6 text-muted ring-1 ring-ink/8">{status === 'pending' ? 'Nothing waiting. Reviewers’ suggestions appear here.' : 'Nothing here yet.'}</p>
  return (
    <ul className="grid gap-4">
      <AnimatePresence initial={false}>
        {items.map((s) => <Suggestion key={s.id} s={s} />)}
      </AnimatePresence>
    </ul>
  )
}

function Suggestion({ s }: { s: WordingSuggestion }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [text, setText] = useState(s.text)
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  const problems = s.status === 'pending' ? wordingProblems(s.english, text, undefined, s.before) : []
  const done = () => { qc.invalidateQueries({ queryKey: ['admin-wording'] }) }
  const approve = useMutation({ mutationFn: () => wording.approve(s.id, text !== s.text ? text : undefined),
    onSuccess: () => { toast('Approved. Live for everyone within a few minutes.'); done() }, onError: (e) => toast(errText(e)) })
  const reject = useMutation({ mutationFn: () => wording.reject(s.id, reason.trim()),
    onSuccess: () => { toast('Marked as not used'); done() }, onError: (e) => toast(errText(e)) })
  return (
    <motion.li layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40 }}
      className="rounded-[26px] bg-ivory p-5 shadow-[0_18px_34px_-24px_rgb(22_18_15/.55)] ring-1 ring-ink/8" data-testid="wording-item" data-key={s.key}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
        <span className="rounded-full bg-peacock px-2.5 py-1 font-bold text-ivory">{langLabel(s.lang)}</span>
        {s.key.startsWith('api.') && <span className="rounded-full bg-marigold/30 px-2.5 py-1 font-bold text-ink" data-testid="wording-server">Server sentence: {SERVER_KIND[s.key.split('.')[1]] ?? 'message'}</span>}
        <code className="font-mono">{s.key}</code>
        {s.page && <a href={s.page} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">{s.page}<ExternalLink className="size-3" aria-hidden /></a>}
        <span>{s.reviewer ?? 'Former reviewer'} · {when(s.createdAt)}</span>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-[0.12em] text-muted">English</p><p className="mt-1 whitespace-pre-line" lang="en"><Marked text={s.english} /></p></div>
        <div className="min-w-0"><p className="text-xs font-bold uppercase tracking-[0.12em] text-muted">{s.liveNow ? 'Live now (approved earlier)' : 'Now'}</p>
          <p className="mt-1 whitespace-pre-line" lang={s.lang}><Marked text={s.liveNow ?? s.before} /></p></div>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-muted">{s.status === 'pending' ? 'Suggested (you can edit)' : 'Suggested'}</p>
          {s.status === 'pending'
            ? <textarea value={text} onChange={(e) => setText(e.target.value)} rows={s.key.startsWith('api.email') ? 10 : 3} lang={s.lang} aria-label="Suggested wording" data-testid="wording-text"
                className={cn('mt-1 w-full rounded-2xl border-2 bg-white px-3 py-2 leading-relaxed outline-none focus:border-marigold', problems.length ? 'border-kumkum' : 'border-ink/15')} />
            : <p className="mt-1 rounded-2xl bg-white p-3 ring-1 ring-ink/8" lang={s.lang}><Marked text={s.text} /></p>}
          {problems.map((p) => <p key={p} className="mt-1 text-sm text-kumkum-deep">{PROBLEM[p]}</p>)}
        </div>
      </div>
      {s.note && <p className="mt-3 rounded-2xl bg-sand/60 px-4 py-2 text-sm"><b>Reviewer’s note:</b> {s.note}</p>}
      {s.reason && <p className="mt-3 text-sm text-muted">{s.reason}</p>}
      {s.status === 'pending' && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => approve.mutate()} disabled={!!problems.length || approve.isPending} data-testid="wording-approve"
            className="group rounded-2xl bg-[#0b5f59] pb-1 font-bold text-ivory disabled:opacity-50">
            <span className="flex min-h-11 -translate-y-1 items-center gap-2 rounded-2xl bg-peacock px-5 transition-transform group-hover:-translate-y-1.5 group-active:translate-y-0">
              {approve.isPending ? <RingsLoader /> : <><Check className="size-4" aria-hidden /> {text !== s.text ? 'Approve with my edit' : 'Approve'}</>}
            </span>
          </button>
          {!rejecting ? (
            <button type="button" onClick={() => setRejecting(true)} data-testid="wording-reject"
              className="min-h-11 rounded-2xl bg-white px-5 font-bold ring-1 ring-ink/15 transition-transform hover:-translate-y-0.5">Don’t use</button>
          ) : (
            <form className="flex flex-1 flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); reject.mutate() }}>
              <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} aria-label="Why not (the reviewer sees this)" placeholder="Why not? The reviewer sees this."
                data-testid="wording-reason" className="min-h-11 min-w-0 flex-1 rounded-2xl border-2 border-ink/15 bg-white px-3 outline-none focus:border-marigold" />
              <button type="submit" disabled={reject.isPending} data-testid="wording-reject-send" className="min-h-11 rounded-2xl bg-ink px-4 font-bold text-ivory">Don’t use</button>
              <button type="button" onClick={() => setRejecting(false)} aria-label="Cancel" className="grid size-11 place-items-center rounded-2xl bg-sand"><X className="size-4" aria-hidden /></button>
            </form>
          )}
        </div>
      )}
    </motion.li>
  )
}

function Live({ lang }: { lang?: Lang }) {
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery({ queryKey: ['admin-wording', 'live', lang], queryFn: () => wording.liveLines(lang) })
  const undo = useMutation({ mutationFn: (w: WordingLine) => wording.undo(w.id),
    onSuccess: () => { toast('Back to the built-in wording'); qc.invalidateQueries({ queryKey: ['admin-wording'] }) }, onError: (e) => toast(errText(e)) })
  if (q.isLoading) return <div className="text-kumkum"><RingsLoader label="Loading" /></div>
  const lines = q.data?.lines ?? []
  if (!lines.length) return <p className="rounded-[22px] bg-white p-6 text-muted ring-1 ring-ink/8">No approved wording yet. Everyone sees the built-in text.</p>
  return (
    <ul className="grid gap-3">
      {lines.map((w) => (
        <li key={w.id} className="grid gap-3 rounded-[22px] bg-ivory p-4 ring-1 ring-ink/8 md:grid-cols-[1fr_1fr_auto] md:items-center" data-testid="wording-live" data-key={w.key}>
          <div className="min-w-0">
            <p className="text-xs text-muted"><span className="font-bold text-peacock">{langLabel(w.lang)}</span> · <code>{w.key}</code> · {w.approvedBy} · {when(w.updatedAt)}</p>
            <p className="mt-1 text-sm text-muted line-through" lang={w.lang}>{w.before}</p>
          </div>
          <p className="min-w-0 font-medium" lang={w.lang}><Marked text={w.text} /></p>
          <button type="button" onClick={() => { if (window.confirm(`Go back to "${w.before}"?`)) undo.mutate(w) }} data-testid="wording-undo"
            className="inline-flex min-h-11 items-center gap-2 justify-self-start rounded-2xl bg-white px-4 text-sm font-bold ring-1 ring-ink/15 transition-transform hover:-translate-y-0.5">
            <RotateCcw className="size-4" aria-hidden /> Undo</button>
        </li>
      ))}
    </ul>
  )
}

function Reviewers() {
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery({ queryKey: ['admin-reviewers'], queryFn: wording.reviewers })
  const [email, setEmail] = useState('')
  const [langs, setLangs] = useState<Lang[]>([])
  const save = useMutation({ mutationFn: (b: { email: string; languages: Lang[] }) => wording.setReviewer(b.email, b.languages),
    onSuccess: (r) => {
      toast(r.reviewer.languages.length ? `${r.reviewer.name} reviews ${r.reviewer.languages.map((l) => LANGS.find((x) => x.code === l)!.english).join(', ')}` : `${r.reviewer.name} is no longer a reviewer`)
      setEmail(''); setLangs([]); qc.invalidateQueries({ queryKey: ['admin-reviewers'] })
    },
    onError: (e) => toast(errText(e)) })
  const flip = (l: Lang) => setLangs((x) => (x.includes(l) ? x.filter((y) => y !== l) : [...x, l]))
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_1fr]">
      <form className="rounded-[26px] bg-ivory p-5 ring-1 ring-ink/8" onSubmit={(e) => { e.preventDefault(); save.mutate({ email, languages: langs }) }} data-testid="reviewer-form">
        <h3 className="flex items-center gap-2 text-xl"><UserPlus className="size-5" aria-hidden /> Add or change a reviewer</h3>
        <p className="mt-1 text-sm text-muted">They need a FitVerse account. Review mode appears for them the next time they open the app.</p>
        <label className="mt-4 grid gap-1 text-sm font-bold">Their email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} data-testid="reviewer-email"
            className="min-h-12 rounded-2xl border-2 border-ink/15 bg-white px-3 font-normal outline-none focus:border-marigold" /></label>
        <fieldset className="mt-3">
          <legend className="text-sm font-bold">Languages they review</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {LANGS.map((l) => (
              <label key={l.code} className={cn('flex min-h-10 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm font-bold ring-1 transition-colors has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-marigold',
                langs.includes(l.code) ? 'bg-peacock text-ivory ring-peacock' : 'bg-white ring-ink/15')}>
                <input type="checkbox" className="sr-only" checked={langs.includes(l.code)} onChange={() => flip(l.code)} data-testid={`reviewer-lang-${l.code}`} />
                {l.english}
              </label>
            ))}
          </div>
        </fieldset>
        <button type="submit" disabled={!email || save.isPending} data-testid="reviewer-save"
          className="group mt-4 w-full rounded-2xl bg-kumkum-deep pb-1 font-bold text-ivory disabled:opacity-60">
          <span className="flex min-h-12 -translate-y-1 items-center justify-center gap-2 rounded-2xl bg-kumkum transition-transform group-hover:-translate-y-1.5 group-active:translate-y-0">
            {save.isPending ? <RingsLoader /> : langs.length ? 'Save reviewer' : 'Remove as reviewer'}</span>
        </button>
      </form>
      <div>
        {q.isLoading ? <div className="text-kumkum"><RingsLoader label="Loading" /></div> : (q.data?.reviewers ?? []).length ? (
          <ul className="grid gap-2">
            {q.data!.reviewers.map((r: Reviewer) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-white p-4 ring-1 ring-ink/8" data-testid="reviewer">
                <div className="min-w-0">
                  <p className="font-bold">{r.name} <span className="font-normal text-muted">· {r.email}</span></p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm"><Languages className="size-4 text-peacock" aria-hidden />
                    {r.languages.map((l) => LANGS.find((x) => x.code === l)!.english).join(', ')} · {r.suggestions} suggestions</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => { setEmail(r.email); setLangs(r.languages) }} className="min-h-10 rounded-xl bg-sand px-3 text-sm font-bold">Change</button>
                  <button type="button" onClick={() => save.mutate({ email: r.email, languages: [] })} aria-label={`Remove ${r.name} as a reviewer`}
                    className="min-h-10 rounded-xl px-3 text-sm font-bold ring-1 ring-ink/15">Remove</button>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="rounded-[22px] bg-white p-6 text-muted ring-1 ring-ink/8">No reviewers yet. Add a native speaker for each language.</p>}
      </div>
    </div>
  )
}
