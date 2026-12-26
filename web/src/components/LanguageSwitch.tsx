import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { api } from '../lib/api'
import { useMe } from '../lib/auth'
import { cn } from '../lib/cn'
import { LANGS, useLangStore, type Lang } from '../lib/i18n'

const LABEL = 'Language / மொழி / भाषा / భాష / ಭಾಷೆ / ഭാഷ'

/** Change the language: re-ask the server for anything with words in it, and save it on the account. */
function useChoose() {
  const lang = useLangStore((s) => s.lang)
  const set = useLangStore((s) => s.set)
  const qc = useQueryClient()
  const { data: me } = useMe()
  const choose = (code: Lang) => {
    if (code === lang) return
    set(code)
    qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
    if (me) {
      qc.setQueryData(['me'], { ...me, language: code })
      api.updateMe({ language: code }).catch(() => { /* kept in this browser anyway */ })
    }
  }
  return { lang, choose }
}

/**
 * The six shopper languages. Full: raised pills that wrap (Settings). Compact: one raised button
 * showing the current language that opens a list of all six (menu bar, product page), because six
 * pills don't fit a menu bar.
 */
export function LanguageSwitch({ light, compact, className }: { light?: boolean; compact?: boolean; className?: string }) {
  return compact ? <LanguageMenu light={light} className={className} /> : <LanguagePills light={light} className={className} />
}

function LanguagePills({ light, className }: { light?: boolean; className?: string }) {
  const { lang, choose } = useChoose()
  const id = useId()
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  // Radio-group keys: arrows move and choose, as in a native radio group.
  const onKey = (e: KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = (i + step + LANGS.length) % LANGS.length
    refs.current[next]?.focus()
    choose(LANGS[next].code)
  }
  return (
    <div role="radiogroup" aria-label={LABEL} data-testid="language-switch"
      className={cn('relative inline-flex max-w-full flex-wrap gap-1 rounded-[22px] p-1 shadow-[inset_0_2px_4px_rgb(22_18_15/.18)]', light ? 'bg-ivory/10' : 'bg-ink/[.06]', className)}>
      {LANGS.map((l, i) => {
        const on = l.code === lang
        return (
          <button key={l.code} ref={(el) => { refs.current[i] = el }} type="button" role="radio" aria-checked={on} lang={l.code} title={l.english}
            tabIndex={on ? 0 : -1} data-testid={`lang-${l.code}`} onClick={() => choose(l.code)} onKeyDown={(e) => onKey(e, i)}
            className={cn('relative z-10 min-h-10 min-w-11 whitespace-nowrap rounded-full px-3.5 text-sm font-bold transition-colors',
              on ? 'text-ink' : light ? 'text-ivory/80 hover:text-ivory' : 'text-ink/60 hover:bg-ink/[.05] hover:text-ink')}>
            {on && (
              <motion.span layoutId={`lang-pill-${id}`} aria-hidden
                className="absolute inset-0 -z-10 rounded-full bg-marigold shadow-[0_3px_0_#b9791a,0_6px_14px_rgb(22_18_15/.18)]"
                transition={{ type: 'spring', stiffness: 420, damping: 32 }} />
            )}
            {l.name}
          </button>
        )
      })}
    </div>
  )
}

function LanguageMenu({ light, className }: { light?: boolean; className?: string }) {
  const { lang, choose } = useChoose()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const items = useRef<(HTMLButtonElement | null)[]>([])
  const listId = useId()
  const current = LANGS.find((l) => l.code === lang) ?? LANGS[0]

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  useEffect(() => { if (open) items.current[active]?.focus() }, [open, active])

  const show = () => { setActive(Math.max(0, LANGS.findIndex((l) => l.code === lang))); setOpen(true) }
  const pick = (code: Lang) => { choose(code); setOpen(false); trigger.current?.focus() }
  const onListKey = (e: KeyboardEvent) => {
    const n = LANGS.length
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % n) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + n) % n) }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0) }
    else if (e.key === 'End') { e.preventDefault(); setActive(n - 1) }
    else if (e.key === 'Escape' || e.key === 'Tab') { setOpen(false); if (e.key === 'Escape') trigger.current?.focus() }
  }

  return (
    <div ref={box} className={cn('relative', className)} data-testid="language-switch">
      <button ref={trigger} type="button" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-label={`${LABEL}: ${current.name}`} title={current.english} data-testid="language-menu"
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); show() } }}
        className={cn('group inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-bold transition-[transform,box-shadow] active:translate-y-[2px]',
          light ? 'bg-ivory/10 text-ivory shadow-[0_2px_0_rgb(0_0_0/.35)] hover:bg-ivory/15 active:shadow-none'
            : 'bg-paper text-ink shadow-[0_2px_0_rgb(22_18_15/.18),0_4px_10px_rgb(22_18_15/.08)] ring-1 ring-ink/10 hover:ring-ink/20 active:shadow-none')}>
        <svg aria-hidden viewBox="0 0 20 20" className="size-4 opacity-70" fill="none" stroke="currentColor" strokeWidth="1.6">
          <circle cx="10" cy="10" r="7.5" /><path d="M2.5 10h15M10 2.5c2.2 2.3 2.2 12.7 0 15M10 2.5c-2.2 2.3-2.2 12.7 0 15" />
        </svg>
        <span lang={current.code} data-testid="language-current">{current.short}</span>
        <svg aria-hidden viewBox="0 0 12 12" className={cn('size-3 transition-transform', open && 'rotate-180')} fill="currentColor"><path d="M2 4l4 4 4-4z" /></svg>
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul id={listId} role="listbox" aria-label={LABEL} onKeyDown={onListKey}
            initial={{ opacity: 0, y: -6, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}
            className="absolute right-0 top-[calc(100%+8px)] z-50 w-48 origin-top-right rounded-2xl bg-paper p-1.5 text-ink shadow-[0_18px_40px_rgb(22_18_15/.22),0_3px_0_rgb(22_18_15/.12)] ring-1 ring-ink/10">
            {LANGS.map((l, i) => {
              const on = l.code === lang
              return (
                <li key={l.code} role="presentation">
                  <button ref={(el) => { items.current[i] = el }} type="button" role="option" aria-selected={on} lang={l.code}
                    tabIndex={i === active ? 0 : -1} data-testid={`lang-${l.code}`} onClick={() => pick(l.code)} onMouseEnter={() => setActive(i)}
                    className={cn('flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-[15px] font-semibold transition-colors',
                      on ? 'bg-marigold shadow-[0_2px_0_#b9791a]' : 'hover:bg-ink/[.06] focus-visible:bg-ink/[.06]')}>
                    <span>{l.name}</span>
                    <span lang="en" className={cn('text-xs font-medium', on ? 'text-ink/70' : 'text-muted')}>{l.english}</span>
                  </button>
                </li>
              )
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
}

/** After sign-in on a new device, take the account's language unless one was chosen here. */
export function LanguageFromAccount() {
  const { data: me } = useMe()
  const { chosen, lang, set } = useLangStore()
  const qc = useQueryClient()
  useEffect(() => {
    if (!me || me.language === lang) return
    if (chosen) {                        // chosen here: the account follows (also fills a blank one)
      qc.setQueryData(['me'], { ...me, language: lang })
      api.updateMe({ language: lang }).catch(() => { /* try again next visit */ })
    } else if (me.language) set(me.language, false)
  }, [me, chosen, lang, set, qc])
  return null
}
