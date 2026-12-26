import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ArrowRight, Check, Gift, ListChecks, X } from 'lucide-react'
import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { CopyBox } from '../../components/CopyBox'
import { growth } from '../../lib/api'
import { cn } from '../../lib/cn'

/** The Brand Hub's first-week checklist. Every tick comes from what the brand has really done. */
export function SetupChecklist() {
  const qc = useQueryClient()
  const reduce = useReducedMotion()
  const [params, setParams] = useSearchParams()
  const { data } = useQuery({ queryKey: ['brand-setup'], queryFn: growth.setup })
  const tab = params.get('tab')
  useEffect(() => { qc.invalidateQueries({ queryKey: ['brand-setup'] }) }, [tab, qc])   // ticks follow what was just done
  const dismiss = useMutation({ mutationFn: (show: boolean) => growth.dismissSetup(show), onSuccess: (r) => qc.setQueryData(['brand-setup'], r) })
  if (!data) return null
  const all = data.done === data.total
  if (data.dismissed || all) {
    return all ? null : (
      <button onClick={() => dismiss.mutate(true)} className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-full bg-ivory px-4 text-sm font-bold hover:bg-sand" data-testid="setup-show">
        <ListChecks className="size-4" aria-hidden /> Set-up: {data.done} of {data.total} done
      </button>
    )
  }
  const share = data.done / data.total
  const next = data.steps.find((s) => !s.done)
  return (
    <motion.section initial={reduce ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} aria-label="Set up your Brand Hub"
      className="relative mt-6 overflow-hidden rounded-[28px] bg-ivory p-6 sm:p-7" data-testid="setup-checklist">
      <div className="flex flex-wrap items-center gap-5">
        <div className="relative size-16 shrink-0" role="img" aria-label={`${data.done} of ${data.total} steps done`}>
          <svg viewBox="0 0 64 64" className="size-full -rotate-90">
            <circle cx="32" cy="32" r="26" fill="none" stroke="var(--color-sand)" strokeWidth="8" />
            <motion.circle cx="32" cy="32" r="26" fill="none" stroke="var(--color-ideal)" strokeWidth="8" strokeLinecap="round"
              initial={{ pathLength: 0 }} animate={{ pathLength: share }} transition={{ duration: reduce ? 0 : 0.9, ease: [0.22, 1, 0.36, 1] }} />
          </svg>
          <span className="absolute inset-0 grid place-items-center font-display text-lg tabular-nums">{data.done}/{data.total}</span>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-2xl">Get your shop ready</h2>
          <p className="text-sm text-muted">{next ? `Next: ${next.title.toLowerCase()}.` : ''} Most brands finish in an afternoon.</p>
        </div>
        <button onClick={() => dismiss.mutate(false)} aria-label="Hide the set-up list" className="grid size-11 place-items-center rounded-full hover:bg-sand"><X className="size-5" aria-hidden /></button>
      </div>
      <ol className="mt-5 grid gap-2 md:grid-cols-2">
        {data.steps.map((s, i) => (
          <li key={s.key}>
            <button onClick={() => setParams({ tab: s.tab })} data-testid={`setup-${s.key}`} data-done={s.done}
              className={cn('group flex w-full items-start gap-3 rounded-2xl p-3 text-left transition-[transform,background] hover:-translate-y-0.5', s.done ? 'bg-ideal/8' : 'bg-paper hover:bg-white')}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.span key={String(s.done)} initial={{ scale: 0.4, rotate: -40 }} animate={{ scale: 1, rotate: 0 }}
                  className={cn('mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-sm font-bold', s.done ? 'bg-ideal text-white' : 'bg-sand text-ink')}>
                  {s.done ? <Check className="size-4" aria-hidden /> : i + 1}
                </motion.span>
              </AnimatePresence>
              <span className="min-w-0 flex-1">
                <span className={cn('block font-bold', s.done && 'text-ink/55 line-through decoration-ideal decoration-2')}>{s.title}</span>
                {!s.done && <span className="block text-sm text-muted">{s.detail}</span>}
              </span>
              {!s.done && <ArrowRight className="mt-1 size-4 shrink-0 text-muted transition-transform group-hover:translate-x-1" aria-hidden />}
            </button>
          </li>
        ))}
      </ol>
    </motion.section>
  )
}

/** Plan & billing → "Invite a brand": the brand's own link, who joined, and what it earned. */
export function InviteBrands() {
  const { data } = useQuery({ queryKey: ['brand-referrals'], queryFn: growth.referrals })
  if (!data) return null
  const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <section className="relative overflow-hidden rounded-[28px] bg-marigold p-6 text-ink sm:p-8" data-testid="invite-brands">
      <motion.div aria-hidden animate={{ rotate: [0, 8, -6, 0] }} transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -right-6 -top-6 grid size-32 place-items-center rounded-[32px] bg-ink/10"><Gift className="size-14" /></motion.div>
      <h3 className="relative font-display text-3xl">Invite a brand, get a month free</h3>
      <p className="relative mt-2 max-w-xl">Brands who join with your link get <b>{data.trialDays} days free</b> instead of 14. When one of them pays for the first time, you get <b>one month free</b> (up to {data.perYear} a year).</p>
      <div className="relative mt-5 max-w-2xl"><CopyBox label="invite link" text={data.link} /></div>
      <a href={`https://wa.me/?text=${encodeURIComponent(`We use FitVerse so shoppers pick the right size. Try it free for ${data.trialDays} days: ${data.link}`)}`} target="_blank" rel="noreferrer"
        className="relative mt-4 inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-5 font-bold text-ivory transition-transform hover:-translate-y-0.5">Share on WhatsApp</a>
      {(data.joined.length > 0 || data.rewards.length > 0) && (
        <div className="relative mt-6 grid gap-4 md:grid-cols-2">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.12em]">Joined with your link</p>
            <ul className="mt-2 grid gap-1.5" data-testid="invite-joined">{data.joined.map((j) => (
              <li key={j.name + j.joinedAt} className="flex justify-between rounded-xl bg-paper/70 px-3 py-2 text-sm"><span className="font-bold">{j.name}</span><span>{j.paying ? 'Paying' : `Trial since ${day(j.joinedAt)}`}</span></li>
            ))}</ul>
          </div>
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.12em]">Your rewards</p>
            {data.rewards.length === 0 ? <p className="mt-2 text-sm">One month free when a brand you invited pays.</p> : (
              <ul className="mt-2 grid gap-1.5" data-testid="invite-rewards">{data.rewards.map((r) => (
                <li key={r.brand + r.at} className="rounded-xl bg-paper/70 px-3 py-2 text-sm">
                  <b>{r.days} days free</b> for {r.brand}: {r.kind === 'free_time' ? 'Growth added to your plan' : r.settled ? 'a month refunded' : 'your next payment will be refunded'}
                </li>
              ))}</ul>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
