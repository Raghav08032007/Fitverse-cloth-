import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { AlertTriangle, Copy, Crown, Heart, Lock, Plus, Share2, Users, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { HoldButton } from '../components/buttons/HoldButton'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { GarmentImage, OCCASION_EMOJI, OutfitStack } from '../components/wardrobe/Garment'
import { ApiError, wardrobe, type Board, type BoardEntry } from '../lib/api'
import { useMe } from '../lib/auth'
import { cn } from '../lib/cn'

const nice = (s: string) => new Date(`${s}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })

/** /studio/boards: your boards, and a new one. */
export default function Boards() {
  const q = useQuery({ queryKey: ['boards'], queryFn: wardrobe.boards })
  const vocab = useQuery({ queryKey: ['vocabulary'], queryFn: wardrobe.vocabulary, staleTime: Infinity })
  const nav = useNavigate()
  const [title, setTitle] = useState('')
  const [kind, setKind] = useState('wedding')
  const [date, setDate] = useState('')
  const [err, setErr] = useState('')
  const create = useMutation({
    mutationFn: () => wardrobe.createBoard({ title, kind, eventOn: date || null }),
    onSuccess: ({ board }) => nav(`/b/${board.token}`),
    onError: (e) => setErr(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Could not create the board.'),
  })
  return (
    <section className="min-h-[100svh] pb-24 pt-[112px]">
      <div className="wrap">
        <Link to="/studio/wardrobe" className="text-sm font-semibold text-muted hover:text-ink">← My Wardrobe</Link>
        <div className="mt-4 grid gap-8 lg:grid-cols-[1fr_1fr]">
          <div>
            <h1 className="text-[clamp(2.4rem,5vw,4rem)] leading-[1.02]">Family <em className="italic text-peacock">Board</em></h1>
            <p className="mt-3 max-w-lg text-lg text-muted">
              One link for the whole family. Everyone adds looks from their own wardrobe, the family votes from WhatsApp without signing up,
              and FitVerse checks that everyone’s colours go together.
            </p>
            <ol className="mt-6 grid gap-3">
              {['Create a board for the event', 'Share the link on the family WhatsApp group', 'Each person adds 2–3 looks; everyone picks a favourite for each person'].map((t, i) => (
                <motion.li key={t} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1 + i * 0.1 }} className="flex items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-peacock font-display text-lg text-ivory">{i + 1}</span>{t}
                </motion.li>
              ))}
            </ol>
          </div>
          <form onSubmit={(e) => { e.preventDefault(); setErr(''); create.mutate() }} className="rounded-[32px] bg-ink p-6 text-ivory md:p-8" aria-label="New board">
            <h2 className="text-3xl">New board</h2>
            <label htmlFor="board-title" className="mt-5 block text-sm font-bold text-ivory/60">Event</label>
            <input id="board-title" required minLength={2} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Anu’s wedding"
              className="mt-2 min-h-12 w-full rounded-2xl bg-ivory/10 px-4 font-semibold text-ivory placeholder:text-ivory/40" />
            <div className="mt-4 grid grid-cols-4 gap-2">
              {(vocab.data?.occasions ?? []).filter((o) => ['wedding', 'festival', 'temple', 'party'].includes(o.key)).map((o) => (
                <button key={o.key} type="button" aria-pressed={kind === o.key} onClick={() => setKind(o.key)}
                  className={cn('flex flex-col items-center rounded-2xl p-2 text-xs font-bold', kind === o.key ? 'bg-marigold text-ink' : 'bg-ivory/8')}>
                  <span className="text-xl" aria-hidden>{OCCASION_EMOJI[o.key]}</span>{o.label}
                </button>
              ))}
            </div>
            <label className="mt-4 block text-sm font-bold text-ivory/60">Date (optional)
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-2 min-h-12 w-full rounded-2xl bg-ivory/10 px-3 font-semibold text-ivory [color-scheme:dark]" />
            </label>
            {err && <p className="mt-3 text-sm font-semibold text-marigold" role="alert">{err}</p>}
            <button type="submit" disabled={create.isPending} className="mt-6 min-h-13 w-full rounded-2xl bg-marigold py-3.5 font-bold text-ink shadow-[0_5px_0_#a46d10] active:translate-y-1 active:shadow-none">
              Create board
            </button>
          </form>
        </div>

        <h2 className="mt-16 text-3xl">Your boards</h2>
        {q.isLoading && <div className="py-8 text-kumkum"><RingsLoader label="Loading" /></div>}
        {q.data?.boards.length === 0 && <p className="mt-4 text-muted">No boards yet.</p>}
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {q.data?.boards.map((b) => (
            <li key={b.token}>
              <Link to={`/b/${b.token}`} className="block rounded-[24px] bg-ivory p-5 ring-1 ring-ink/5 transition-all hover:-translate-y-1 hover:shadow-lg">
                <p className="text-sm font-bold text-muted">{b.label}{b.eventOn ? ` · ${nice(b.eventOn)}` : ''}</p>
                <p className="mt-1 text-xl font-bold">{b.title}</p>
                <p className="mt-2 text-sm text-muted">{b.entries} look{b.entries === 1 ? '' : 's'}{b.isOwner ? ' · yours' : ''}</p>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/** /b/:token: the shared board. Open to anyone with the link. */
export function BoardPage() {
  const { token = '' } = useParams()
  const qc = useQueryClient()
  const toast = useToast()
  const nav = useNavigate()
  const { data: me } = useMe()
  const q = useQuery({ queryKey: ['board', token], queryFn: () => wardrobe.board(token), retry: false })
  const [voter, setVoter] = useState(() => localStorage.getItem('fv-voter-name') ?? '')
  const [askName, setAskName] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const set = (b: Board) => qc.setQueryData(['board', token], { board: b })
  const vote = useMutation({
    mutationFn: ({ id, remove }: { id: number; remove?: boolean }) => wardrobe.vote(token, id, voter || me?.name || '', remove),
    onSuccess: ({ board }) => set(board),
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Could not vote'),
  })
  const close = useMutation({ mutationFn: (closed: boolean) => wardrobe.updateBoard(token, { closed }), onSuccess: ({ board }) => set(board) })
  const del = useMutation({ mutationFn: () => wardrobe.deleteBoard(token), onSuccess: async () => { await nav('/studio/boards'); qc.removeQueries({ queryKey: ['board', token] }) } })
  const remove = useMutation({ mutationFn: (id: number) => wardrobe.removeEntry(token, id), onSuccess: ({ board }) => set(board) })

  const b = q.data?.board
  const members = useMemo(() => {
    const m = new Map<string, BoardEntry[]>()
    for (const e of b?.entries ?? []) m.set(e.member, [...(m.get(e.member) ?? []), e])
    return [...m.entries()]
  }, [b])

  if (q.isLoading) return <div className="grid min-h-[100svh] place-items-center text-kumkum"><RingsLoader label="Opening the board" /></div>
  if (!b) return (
    <section className="wrap pt-40 text-center">
      <h1 className="text-4xl">This board doesn’t exist</h1>
      <p className="mt-3 text-muted">It may have been deleted. Ask for a new link.</p>
    </section>
  )

  const url = `${window.location.origin}/b/${b.token}`
  const wa = `https://wa.me/?text=${encodeURIComponent(`Help pick our outfits for ${b.title}! Vote here: ${url}`)}`
  const onVote = (id: number, mine: boolean) => {
    if (b.closed) return
    if (!voter && !me) { setAskName(id); return }
    vote.mutate({ id, remove: mine })
  }

  return (
    <section className="min-h-[100svh] pb-24 pt-[112px]">
      <div className="wrap">
        <div className="relative overflow-hidden rounded-[32px] bg-peacock p-8 text-ivory md:p-12">
          <div className="pointer-events-none absolute -right-16 -top-16 size-72 rounded-full bg-marigold/25 blur-3xl" aria-hidden />
          <p className="text-sm font-bold uppercase tracking-[0.16em] text-marigold"><Users className="mr-1 inline size-4" aria-hidden /> Family Board · {b.label}</p>
          <h1 className="mt-2 text-[clamp(2.2rem,5vw,4rem)] leading-[1.03]" data-testid="board-title">{b.title}</h1>
          {b.eventOn && <p className="mt-2 text-ivory/75">{nice(b.eventOn)}</p>}
          {b.closed && <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-ink/30 px-3 py-1 text-sm font-bold"><Lock className="size-4" aria-hidden /> Voting closed</p>}
          <div className="mt-6 flex flex-wrap gap-3">
            <a href={wa} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center gap-2 rounded-full bg-[#25D366] px-5 font-bold text-ink transition-transform hover:-translate-y-0.5"><Share2 className="size-4" aria-hidden /> Share on WhatsApp</a>
            <button type="button" onClick={() => { navigator.clipboard?.writeText(url); toast('Link copied') }} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-ivory/15 px-5 font-bold"><Copy className="size-4" aria-hidden /> Copy link</button>
            {me && !b.closed && <button type="button" onClick={() => setAdding(true)} className="inline-flex min-h-12 items-center gap-2 rounded-full bg-marigold px-5 font-bold text-ink"><Plus className="size-4" aria-hidden /> Add a look</button>}
            {!me && <Link to="/join" state={{ from: `/b/${b.token}` }} className="inline-flex min-h-12 items-center rounded-full bg-ivory/15 px-5 font-bold">Sign up to add your look</Link>}
          </div>
        </div>

        <Harmony b={b} />

        {members.length === 0 && (
          <div className="mt-10 rounded-[28px] bg-ivory p-10 text-center">
            <p className="text-2xl font-display">No looks yet</p>
            <p className="mt-2 text-muted">{me ? 'Add yours first, then share the link.' : 'Family members add looks from their FitVerse wardrobe.'}</p>
          </div>
        )}

        {members.map(([member, entries]) => {
          const top = Math.max(...entries.map((e) => e.votes))
          return (
            <section key={member} className="mt-12" aria-label={`${member}'s looks`}>
              <h2 className="text-3xl">{member}’s looks <span className="text-lg text-muted">· pick one</span></h2>
              <div className="mt-5 flex snap-x gap-5 overflow-x-auto pb-4">
                {entries.map((e) => {
                  const mine = b.myVotes[member] === e.id
                  const leading = e.votes > 0 && e.votes === top
                  return (
                    <motion.article key={e.id} layout initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                      className={cn('relative w-72 shrink-0 snap-start rounded-[28px] bg-ivory p-5 ring-1 ring-ink/5', leading && 'ring-4 ring-marigold')} data-testid="board-entry">
                      {leading && <span className="absolute -top-3 left-5 inline-flex items-center gap-1 rounded-full bg-marigold px-3 py-1 text-xs font-bold"><Crown className="size-3.5" aria-hidden /> Leading</span>}
                      {e.canRemove && <button type="button" onClick={() => remove.mutate(e.id)} className="absolute right-3 top-3 grid size-9 place-items-center rounded-full hover:bg-ink/5" aria-label="Remove this look"><X className="size-4" /></button>}
                      {e.look ? (
                        <div data-testid="board-look">
                          {e.look.photo ? <img src={e.look.photo} alt={`${e.member} in ${e.look.name}`} className="aspect-[4/5] w-full rounded-2xl object-cover" />
                            : e.items.length ? <OutfitStack pieces={e.items} /> : null}
                          <p className="mt-2 font-bold">{e.look.name}</p>
                          <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                            {e.look.makeup?.lipstick && <span className="inline-flex items-center gap-1 rounded-full bg-sand px-2 py-1"><span className="size-3 rounded-full" style={{ background: e.look.makeup.lipstick.hex }} />{e.look.makeup.lipstick.name}</span>}
                            {e.look.hair && <span className="inline-flex items-center gap-1 rounded-full bg-sand px-2 py-1"><span className="size-3 rounded-full" style={{ background: e.look.hair.hex }} />{e.look.hair.shade} hair</span>}
                            {e.look.accessories.slice(0, 3).map((a) => <span key={a.id} className="rounded-full bg-sand px-2 py-1">{a.name}</span>)}
                          </div>
                        </div>
                      ) : <OutfitStack pieces={e.items} />}
                      {e.note && <p className="mt-1 text-sm italic text-muted">“{e.note}”</p>}
                      <div className="mt-3 flex items-center justify-between">
                        <VoteButton count={e.votes} active={mine} disabled={b.closed || vote.isPending} onClick={() => onVote(e.id, mine)} />
                        <p className="max-w-[60%] truncate text-right text-xs text-muted" title={e.voters.join(', ')}>{e.voters.join(', ')}</p>
                      </div>
                    </motion.article>
                  )
                })}
              </div>
            </section>
          )
        })}

        {b.isOwner && (
          <div className="mt-16 flex flex-wrap items-center gap-4">
            <button type="button" onClick={() => close.mutate(!b.closed)} className="min-h-12 rounded-full bg-ink px-5 font-bold text-ivory">{b.closed ? 'Reopen voting' : 'Close voting'}</button>
            <div className="w-72"><HoldButton onConfirm={() => del.mutate()} busy={del.isPending}>Hold to delete the board</HoldButton></div>
          </div>
        )}
      </div>

      <AnimatePresence>
        {askName !== null && (
          <motion.div className="fixed inset-0 z-50 grid place-items-center bg-ink/50 p-4 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.form initial={{ scale: 0.9 }} animate={{ scale: 1 }} role="dialog" aria-label="Your name" className="w-full max-w-sm rounded-[28px] bg-paper p-6"
              onSubmit={(ev) => { ev.preventDefault(); localStorage.setItem('fv-voter-name', voter); const id = askName; setAskName(null); vote.mutate({ id }) }}>
              <h2 className="text-2xl">Who’s voting?</h2>
              <p className="mt-1 text-sm text-muted">So the family knows. No account needed.</p>
              <input autoFocus required maxLength={40} value={voter} onChange={(e) => setVoter(e.target.value)} aria-label="Your name" placeholder="Paati"
                className="mt-4 min-h-12 w-full rounded-2xl border border-ink/15 bg-ivory px-4 font-semibold" />
              <div className="mt-4 flex gap-2">
                <button type="button" onClick={() => setAskName(null)} className="min-h-12 flex-1 rounded-2xl border border-ink/15 font-bold">Cancel</button>
                <button type="submit" className="min-h-12 flex-1 rounded-2xl bg-kumkum font-bold text-ivory">Vote</button>
              </div>
            </motion.form>
          </motion.div>
        )}
        {adding && <AddLook token={token} onClose={() => setAdding(false)} onAdded={(bb) => { set(bb); setAdding(false); toast('Look added') }} defaultName={me?.name.split(' ')[0] ?? ''} />}
      </AnimatePresence>
    </section>
  )
}

/** A heart that pops and bursts when you vote. */
function VoteButton({ count, active, disabled, onClick }: { count: number; active: boolean; disabled?: boolean; onClick: () => void }) {
  const reduce = useReducedMotion()
  return (
    <motion.button type="button" whileTap={{ scale: 0.85 }} disabled={disabled} onClick={onClick} aria-pressed={active}
      aria-label={active ? 'Remove my vote' : 'Vote for this look'}
      className={cn('relative inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-bold transition-colors disabled:opacity-60', active ? 'bg-kumkum text-ivory' : 'bg-ink/5 hover:bg-kumkum/15')}>
      <AnimatePresence>
        {active && !reduce && [0, 1, 2, 3, 4, 5].map((i) => (
          <motion.span key={i} className="absolute left-5 top-1/2 size-1.5 rounded-full bg-marigold" initial={{ x: 0, y: 0, opacity: 1 }}
            animate={{ x: Math.cos((i / 6) * Math.PI * 2) * 22, y: Math.sin((i / 6) * Math.PI * 2) * 22, opacity: 0 }} transition={{ duration: 0.5 }} exit={{ opacity: 0 }} aria-hidden />
        ))}
      </AnimatePresence>
      <motion.span animate={active && !reduce ? { scale: [1, 1.4, 1] } : {}}><Heart className={cn('size-5', active && 'fill-current')} aria-hidden /></motion.span>
      <span className="tabular-nums" data-testid="vote-count">{count}</span>
    </motion.button>
  )
}

function Harmony({ b }: { b: Board }) {
  const h = b.harmony
  if (h.palette.length === 0) return null
  return (
    <div className="mt-8 grid gap-6 rounded-[28px] bg-ivory p-6 md:grid-cols-[auto_1fr] md:items-center" data-testid="harmony">
      <div className="flex -space-x-3">
        {h.palette.map((p, i) => (
          <motion.span key={p.member} initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ delay: i * 0.08, type: 'spring' }}
            className="grid size-16 place-items-center rounded-full text-[11px] font-bold text-ivory ring-4 ring-ivory [text-shadow:0_1px_2px_rgb(0_0_0/.5)]" style={{ background: p.hex }} title={`${p.member}: ${p.color}`}>
            {p.member.slice(0, 6)}
          </motion.span>
        ))}
      </div>
      <div>
        <p className="text-sm font-bold uppercase tracking-wider text-muted">The family’s colours (leading looks)</p>
        {h.clashes.length === 0
          ? <p className="mt-1 text-xl font-bold text-ideal">Everyone’s colours go together.</p>
          : h.clashes.map((c) => <p key={c.members.join()} className="mt-1 flex items-center gap-2 text-lg font-bold text-snug"><AlertTriangle className="size-5" aria-hidden /> {c.members.join(' and ')}: {c.why}</p>)}
        {b.theme.length > 0 && (
          <p className="mt-1 text-sm text-muted">Theme: <span className="capitalize">{b.theme.join(', ')}</span>{h.offTheme.length > 0 ? ` · off theme: ${h.offTheme.join(', ')}` : ' · everyone is on theme'}</p>
        )}
      </div>
    </div>
  )
}

function AddLook({ token, onClose, onAdded, defaultName }: { token: string; onClose: () => void; onAdded: (b: Board) => void; defaultName: string }) {
  const items = useQuery({ queryKey: ['wardrobe'], queryFn: wardrobe.items })
  const [member, setMember] = useState(defaultName)
  const [note, setNote] = useState('')
  const [pick, setPick] = useState<number[]>([])
  const [err, setErr] = useState('')
  const add = useMutation({
    mutationFn: () => wardrobe.addEntry(token, { member, itemIds: pick, note: note || undefined }),
    onSuccess: ({ board }) => onAdded(board),
    onError: (e) => setErr(e instanceof ApiError ? (Object.values(e.fields)[0] ?? e.message) : 'Could not add.'),
  })
  const all = items.data?.items ?? []
  const chosen = pick.map((id) => all.find((i) => i.id === id)).filter(Boolean) as typeof all
  return (
    <>
      <motion.div className="fixed inset-0 z-40 bg-ink/40 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.form role="dialog" aria-modal="true" aria-label="Add a look" onSubmit={(e) => { e.preventDefault(); setErr(''); add.mutate() }}
        className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[92svh] w-full max-w-3xl overflow-y-auto rounded-t-[32px] bg-paper p-6 shadow-2xl"
        initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 260, damping: 30 }}>
        <div className="flex items-center justify-between"><h2 className="text-3xl">Add a look</h2>
          <button type="button" onClick={onClose} className="grid size-11 place-items-center rounded-full hover:bg-ink/5" aria-label="Close"><X /></button></div>
        <div className="mt-4 grid gap-6 md:grid-cols-[1fr_220px]">
          <div>
            <label htmlFor="look-member" className="text-sm font-bold text-muted">Whose look is it?</label>
            <input id="look-member" required maxLength={40} value={member} onChange={(e) => setMember(e.target.value)} placeholder="Amma"
              className="mt-2 min-h-12 w-full rounded-2xl border border-ink/15 bg-ivory px-4 font-semibold" />
            <p className="mt-5 text-sm font-bold text-muted">Pick pieces from your wardrobe</p>
            {items.isLoading && <RingsLoader label="Loading" />}
            {!items.isLoading && all.length === 0 && <p className="mt-2 text-muted">Your wardrobe is empty. <Link to="/studio/wardrobe" className="underline">Add clothes first.</Link></p>}
            <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
              {all.map((it) => (
                <button key={it.id} type="button" aria-pressed={pick.includes(it.id)} onClick={() => setPick((p) => (p.includes(it.id) ? p.filter((x) => x !== it.id) : [...p, it.id].slice(0, 6)))}
                  className={cn('rounded-2xl bg-ivory p-2 text-left ring-2 transition-all', pick.includes(it.id) ? 'ring-kumkum' : 'ring-transparent hover:ring-ink/10')}>
                  <div className="aspect-square"><GarmentImage piece={it} className="h-full w-full" /></div>
                  <p className="mt-1 truncate text-xs font-semibold">{it.name}</p>
                </button>
              ))}
            </div>
            <label htmlFor="look-note" className="mt-5 block text-sm font-bold text-muted">Note (optional)</label>
            <input id="look-note" maxLength={140} value={note} onChange={(e) => setNote(e.target.value)} placeholder="For the reception"
              className="mt-2 min-h-12 w-full rounded-2xl border border-ink/15 bg-ivory px-4" />
          </div>
          <div className="rounded-[24px] bg-ivory p-3">
            <p className="text-center text-sm font-bold text-muted">Preview</p>
            {chosen.length ? <OutfitStack pieces={chosen} /> : <div className="grid aspect-[4/5] place-items-center text-sm text-muted">Pick pieces</div>}
          </div>
        </div>
        {err && <p className="mt-4 text-sm font-semibold text-snug" role="alert">{err}</p>}
        <button type="submit" disabled={!pick.length || add.isPending} className="mt-6 min-h-13 w-full rounded-2xl bg-kumkum py-3.5 font-bold text-ivory shadow-[0_5px_0_var(--color-kumkum-deep)] active:translate-y-1 active:shadow-none disabled:opacity-50">
          Add to the board
        </button>
      </motion.form>
    </>
  )
}
