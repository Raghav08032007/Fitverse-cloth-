/** Review mode (Phase 18): which line of text is under a tap, and which lines are on screen. */
import { marksIn, shownLine, type Line } from './i18n'

type Hit = { line: Line; el: Element }

/** The line at a point on screen: the text under the finger, or the nearest marked text round it. */
export function lineAt(x: number, y: number): Hit | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?: (x: number, y: number) => Range | null
  }
  let node: Node | null = null
  let offset = 0
  const p = doc.caretPositionFromPoint?.(x, y)
  if (p) { node = p.offsetNode; offset = p.offset } else {
    const r = doc.caretRangeFromPoint?.(x, y)
    if (r) { node = r.startContainer; offset = r.startOffset }
  }
  const under = document.elementFromPoint(x, y)
  if (!under || under.closest('[data-review-ui]')) return null
  if (node?.nodeType === Node.TEXT_NODE && under.contains(node)) {
    const marks = marksIn(node.textContent ?? '')
    const before = marks.filter((m) => m.start <= offset)
    const m = before[before.length - 1] ?? marks[0]
    const line = m && shownLine(m.line)
    if (line) return { line, el: node.parentElement ?? under }
  }
  for (let el: Element | null = under, i = 0; el && i < 5; el = el.parentElement, i++) {
    const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('')
    const texts = [own, el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('title'), el.textContent]
    for (const s of texts) {
      const m = s ? marksIn(s)[0] : undefined
      const line = m && shownLine(m.line)
      if (line) return { line, el }
    }
  }
  return null
}

/** Every line on screen now (text and labels), in page order, without the review tools themselves. */
export function linesOnScreen(): Line[] {
  const found = new Map<string, Line>()
  const add = (s: string | null | undefined) => {
    for (const m of s ? marksIn(s) : []) {
      const line = shownLine(m.line)
      if (line) found.set(`${line.lang}|${line.id}`, line)
    }
  }
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === Node.ELEMENT_NODE && (n as Element).hasAttribute('data-review-ui') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  })
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) add(n.textContent)
    else for (const a of ['aria-label', 'placeholder', 'title', 'alt']) add((n as Element).getAttribute(a))
  }
  add(document.title)
  return [...found.values()]
}

