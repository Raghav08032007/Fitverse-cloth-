/**
 * Wording review rules shared by the web app and its checks (Phase 18). No imports and no JSX, so
 * Node can run this file directly (scripts/wording-check.mjs). The server has the same rules in
 * api/fitverse_api/wording.py.
 */

const utf8 = new TextEncoder()
const idCache = new Map<string, string>()

/** FNV-1a (32-bit) of the English text's UTF-8. Must match line_id() in api/fitverse_api/wording.py. */
export function lineId(key: string, english: string): string {
  const k = key + '\u0000' + english
  let id = idCache.get(k)
  if (!id) {
    let h = 0x811c9dc5
    for (const b of utf8.encode(english)) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0 }
    id = `${key}~${h.toString(16).padStart(8, '0')}`
    idCache.set(k, id)
  }
  return id
}

/** Removes review mode's invisible marks (U+2061–U+2064). */
export const unmark = (text: string) => text.replace(/[\u2061-\u2064]/g, '')

/** The text's <tag> marks, if every one is closed in the right order (null when they aren't). */
function pairedTags(s: string): string | null {
  const open: string[] = []
  const names: string[] = []
  for (const m of s.matchAll(/<(\/?)(\w+)>/g)) {
    if (!m[1]) { open.push(m[2]); names.push(m[2]) } else if (open.pop() !== m[2]) return null
  }
  return open.length ? null : names.sort().join('|')
}

const blanksOf = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join('|')

/**
 * Why suggested wording can't be used: the same rules as the server (api/fitverse_api/wording.py).
 * Blanks must be the English text's, or the built-in translation's (a translator may have dropped one
 * on purpose, like "My studio" for "{name}'s studio"). Marks must be the same and properly paired, in
 * any order (languages put phrases in different orders).
 */
export function wordingProblems(english: string, text: string, now?: string, builtIn?: string): ('empty' | 'long' | 'blanks' | 'marks' | 'same')[] {
  const out: ('empty' | 'long' | 'blanks' | 'marks' | 'same')[] = []
  const t = unmark(text).trim()
  if (!t) return ['empty']
  if (t.length > 1200) out.push('long')
  const b = blanksOf(t)
  if (b !== blanksOf(english) && (builtIn === undefined || b !== blanksOf(unmark(builtIn)))) out.push('blanks')
  const tags = pairedTags(t)
  if (tags === null || tags !== pairedTags(english)) out.push('marks')
  if (now !== undefined && t === unmark(now).trim()) out.push('same')
  return out
}
