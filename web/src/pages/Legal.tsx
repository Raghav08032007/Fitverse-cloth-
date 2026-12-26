import { motion } from 'motion/react'
import { FileText, ShieldCheck } from 'lucide-react'
import { Fragment, type ReactNode, useEffect, useMemo } from 'react'
import { Link } from 'react-router'
// One source of truth: the same files the lawyer reviews (docs/legal).
import privacyMd from '../../../docs/legal/privacy-policy.md?raw'
import termsMd from '../../../docs/legal/terms.md?raw'

const DOCS = {
  privacy: { md: privacyMd, icon: ShieldCheck, other: { to: '/terms', label: 'Terms of Use' } },
  terms: { md: termsMd, icon: FileText, other: { to: '/privacy', label: 'Privacy Policy' } },
} as const

const slug = (s: string) => s.toLowerCase().replace(/^\d+\.\s*/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** **bold** inside a line, as React elements (never raw HTML). */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={i} className="font-semibold text-ink">{part.slice(2, -2)}</strong> : <Fragment key={i}>{part}</Fragment>)
}

type Block =
  | { kind: 'h1' | 'h2' | 'p'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] }

/** The small part of Markdown these documents use: headings, paragraphs, lists, tables, bold. */
function parse(md: string): Block[] {
  const blocks: Block[] = []
  const lines = md.replace(/\r/g, '').split('\n')
  const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (!l.trim()) continue
    if (l.startsWith('# ')) blocks.push({ kind: 'h1', text: l.slice(2) })
    else if (l.startsWith('## ')) blocks.push({ kind: 'h2', text: l.slice(3) })
    else if (l.startsWith('- ')) {
      const items = [l.slice(2)]
      while (lines[i + 1]?.startsWith('- ')) items.push(lines[++i].slice(2))
      blocks.push({ kind: 'ul', items })
    } else if (l.startsWith('|')) {
      const head = cells(l)
      const rows: string[][] = []
      i++                                                      // the |---| line
      while (lines[i + 1]?.startsWith('|')) rows.push(cells(lines[++i]))
      blocks.push({ kind: 'table', head, rows })
    } else blocks.push({ kind: 'p', text: l })
  }
  return blocks
}

export default function Legal({ doc }: { doc: keyof typeof DOCS }) {
  const { md, icon: Icon, other } = DOCS[doc]
  const blocks = useMemo(() => parse(md), [md])
  const h1 = blocks.find((b) => b.kind === 'h1')
  const title = h1 && 'text' in h1 ? h1.text : ''
  const sections = blocks.filter((b): b is { kind: 'h2'; text: string } => b.kind === 'h2')
  useEffect(() => { document.title = `${title} · FitVerse` }, [title])

  return (
    <section className="min-h-[100svh] bg-[radial-gradient(circle_at_85%_0%,#fff3dc,var(--color-paper)_45%)] pb-24 pt-[104px]">
      <div className="wrap grid max-w-6xl gap-10 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label="On this page" className="hidden lg:block">
          <div className="sticky top-28 grid gap-1 text-sm">
            <p className="mb-2 font-bold uppercase tracking-[0.14em] text-muted">On this page</p>
            {sections.map((s) => (
              <a key={s.text} href={`#${slug(s.text)}`} className="rounded-lg px-2 py-1.5 text-muted transition-colors hover:bg-sand/60 hover:text-ink">{s.text.replace(/^\d+\.\s*/, '')}</a>
            ))}
            <Link to={other.to} className="mt-4 rounded-lg px-2 py-1.5 font-semibold text-ink underline decoration-marigold decoration-2 underline-offset-4">{other.label}</Link>
          </div>
        </nav>
        <motion.article initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 120, damping: 20 }}
          className="min-w-0 rounded-[28px] border border-sand bg-white/80 p-6 shadow-[0_10px_0_#e9dcc6] sm:p-10">
          {blocks.map((b, i) => {
            if (b.kind === 'h1') return (
              <header key={i} className="mb-6 flex items-center gap-4">
                <motion.span initial={{ rotate: -14, scale: 0.7 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 240, damping: 14 }}
                  className="grid size-14 shrink-0 place-items-center rounded-[20px] bg-marigold text-ink shadow-[0_5px_0_#b8780c]"><Icon className="size-7" aria-hidden /></motion.span>
                <h1 className="text-4xl leading-tight sm:text-5xl">{b.text}</h1>
              </header>)
            if (b.kind === 'h2') return <h2 key={i} id={slug(b.text)} className="mt-10 scroll-mt-28 text-2xl">{b.text}</h2>
            if (b.kind === 'ul') return (
              <ul key={i} className="mt-3 grid gap-2 pl-5 text-ink/85 [&>li]:list-disc [&>li]:marker:text-marigold">
                {b.items.map((it, j) => <li key={j} className="leading-relaxed">{inline(it)}</li>)}
              </ul>)
            if (b.kind === 'table') return (
              <Fragment key={i}>
              {/* phones: one card per row, each value with its column name */}
              <div className="mt-4 grid gap-3 sm:hidden">
                {b.rows.map((r, j) => (
                  <dl key={j} className="rounded-2xl border border-sand bg-paper/60 p-4 text-sm">
                    {r.map((c, k) => (
                      <div key={k} className={k ? 'mt-2' : ''}>
                        <dt className="text-xs font-bold uppercase tracking-[0.1em] text-muted">{b.head[k]}</dt>
                        <dd className={k ? 'leading-relaxed text-ink/85' : 'font-semibold leading-snug text-ink'}>{inline(c)}</dd>
                      </div>))}
                  </dl>))}
              </div>
              <div className="mt-4 hidden overflow-x-auto rounded-2xl border border-sand sm:block">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="bg-sand/50"><tr>{b.head.map((h) => <th key={h} scope="col" className="px-4 py-3 font-bold">{h}</th>)}</tr></thead>
                  <tbody>{b.rows.map((r, j) => <tr key={j} className="border-t border-sand align-top">{r.map((c, k) => <td key={k} className="px-4 py-3 leading-relaxed text-ink/85">{inline(c)}</td>)}</tr>)}</tbody>
                </table>
              </div>
              </Fragment>)
            const draft = b.text.startsWith('**Draft')
            return <p key={i} className={draft ? 'mt-2 rounded-2xl bg-marigold/15 p-4 text-ink' : 'mt-3 leading-relaxed text-ink/85'} role={draft ? 'note' : undefined}>{inline(b.text)}</p>
          })}
          <p className="mt-10 border-t border-sand pt-6 lg:hidden"><Link to={other.to} className="font-semibold underline decoration-marigold decoration-2 underline-offset-4">Read the {other.label}</Link></p>
        </motion.article>
      </div>
    </section>
  )
}
