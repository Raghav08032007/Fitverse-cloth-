/**
 * Shopper languages: English, Tamil, Hindi, Telugu, Kannada, Malayalam. No library: each component
 * keeps its own words in every language next to its code (words({...})), and TypeScript refuses to
 * build if a line is missing in any of them. Brand-facing pages stay in English.
 *
 * The language comes from, in order: the shopper's own choice (kept in this browser, and on
 * their account when signed in), ?lang= in the address (the shop widget passes its page's
 * language), the account's language, the browser's first language, then English.
 */
import { Fragment, useMemo, type ReactNode } from 'react'
import { create } from 'zustand'
import { lineId } from './wordingRules'

export { lineId, wordingProblems } from './wordingRules'

export type Lang = 'en' | 'ta' | 'hi' | 'te' | 'kn' | 'ml'
export const LANGS: { code: Lang; name: string; short: string; english: string }[] = [
  { code: 'en', name: 'English', short: 'EN', english: 'English' },
  { code: 'ta', name: 'தமிழ்', short: 'த', english: 'Tamil' },
  { code: 'hi', name: 'हिन्दी', short: 'हि', english: 'Hindi' },
  { code: 'te', name: 'తెలుగు', short: 'తె', english: 'Telugu' },
  { code: 'kn', name: 'ಕನ್ನಡ', short: 'ಕ', english: 'Kannada' },
  { code: 'ml', name: 'മലയാളം', short: 'മ', english: 'Malayalam' },
]
const KEY = 'fv.lang'
const CODES: readonly string[] = LANGS.map((l) => l.code)
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && CODES.includes(v)

function initial(): { lang: Lang; chosen: boolean } {
  if (typeof window === 'undefined') return { lang: 'en', chosen: false }
  // The shopper's own choice wins; ?lang= (a shop widget passing its page's language, or a shared
  // link) comes next but isn't treated as their choice, so their account language still applies.
  try {
    const saved = localStorage.getItem(KEY)
    if (isLang(saved)) return { lang: saved, chosen: true }
  } catch { /* storage blocked */ }
  const fromUrl = new URLSearchParams(window.location.search).get('lang')
  if (isLang(fromUrl)) return { lang: fromUrl, chosen: false }
  const first = (navigator.languages?.[0] ?? navigator.language ?? 'en').slice(0, 2).toLowerCase()
  return { lang: isLang(first) ? first : 'en', chosen: false }
}

type State = { lang: Lang; chosen: boolean; set: (lang: Lang, chosen?: boolean) => void }
export const useLangStore = create<State>((set) => ({
  ...initial(),
  set: (lang, chosen = true) => {
    if (chosen) { try { localStorage.setItem(KEY, lang) } catch { /* storage blocked */ } }
    set((s) => ({ lang, chosen: chosen || s.chosen }))
  },
}))

function applyToPage(lang: Lang) {
  if (typeof document !== 'undefined') document.documentElement.lang = lang
}
applyToPage(useLangStore.getState().lang)
useLangStore.subscribe((s) => applyToPage(s.lang))

export const useLang = () => useLangStore((s) => s.lang)
/** For code outside React (the API client). */
export const currentLang = () => useLangStore.getState().lang

// ------------------------------------------------------------------ words

type Dict = Record<string, string>
export type Words<E extends Dict> = { en: E } & { [L in Exclude<Lang, 'en'>]: Record<keyof E, string> }
type Vars = Record<string, string | number>

/** A component's words. Every other language must have exactly the keys of `en`. */
export function words<E extends Dict>(w: Words<E>): Words<E> {
  return w
}

const toolWords = new WeakSet<object>()
/** Words of the review tools themselves: approved wording applies, but they are never marked for review. */
export function toolsWords<E extends Dict>(w: Words<E>): Words<E> {
  toolWords.add(w)
  return w
}

function fill(text: string, vars?: Vars) {
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text
}

export type T<E extends Dict> = {
  (key: keyof E & string, vars?: Vars): string
  /** "<b>…</b>" style tags become elements: t.rich('key', { b: (s) => <strong>{s}</strong> }) */
  rich: (key: keyof E & string, tags: Record<string, (chunk: ReactNode) => ReactNode>, vars?: Vars) => ReactNode
  lang: Lang
}

export function translator<E extends Dict>(w: Words<E>, lang: Lang): T<E> {
  const tool = toolWords.has(w)
  const pick = (key: keyof E & string) => wordingFor(key, w.en[key], w[lang][key] ?? w.en[key], lang, tool)
  const t = ((key, vars) => fill(pick(key), vars)) as T<E>
  t.rich = (key, tags, vars) => {
    const parts: ReactNode[] = []
    const re = /<(\w+)>(.*?)<\/\1>/g
    const text = fill(pick(key), vars)
    let at = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) {
      if (m.index > at) parts.push(text.slice(at, m.index))
      const tag = tags[m[1]]
      parts.push(<Fragment key={m.index}>{tag ? tag(m[2]) : m[2]}</Fragment>)
      at = m.index + m[0].length
    }
    if (at < text.length) parts.push(text.slice(at))
    return <>{parts}</>
  }
  t.lang = lang
  return t
}

export function useT<E extends Dict>(w: Words<E>): T<E> {
  const lang = useLang()
  const rev = useWording((s) => s.rev)                    // approved wording arrived, or review mode changed
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => translator(w, lang), [w, lang, rev])   // same function until the language or wording changes
}

// ------------------------------------------------------------------ wording review (Phase 18)
// Reviewers suggest better wording; once FitVerse staff approve it, it replaces the built-in line for
// everyone (no code change). A line is "key~hash of its English": rewrite the English and the old
// approved wording stops applying by itself.

/** A line of text the app has shown, for review mode. */
export type Line = { id: string; key: string; english: string; builtIn: string; now: string; lang: Lang; hint?: string; group?: string }

type WordingState = {
  lines: Partial<Record<Lang, Record<string, string>>>   // approved wording, by language
  mine: Record<string, string>                           // "lang|id" → the reviewer's own pending wording (preview)
  reviewing: boolean
  preview: boolean
  rev: number
  setLines: (lang: Lang, lines: Record<string, string>) => void
  setMine: (mine: Record<string, string>) => void
  setReviewing: (on: boolean) => void
  setPreview: (on: boolean) => void
}
const WKEY = 'fv.wording'
function savedLines(): WordingState['lines'] {
  try { return JSON.parse(localStorage.getItem(WKEY) || '{}') } catch { return {} }
}
export const useWording = create<WordingState>((set, get) => ({
  lines: typeof window === 'undefined' ? {} : savedLines(),
  mine: {}, reviewing: false, preview: false, rev: 0,
  setLines: (lang, lines) => {
    const old = get().lines[lang] ?? {}
    if (Object.keys(old).length === Object.keys(lines).length && Object.entries(lines).every(([k, v]) => old[k] === v)) return
    const all = { ...get().lines, [lang]: lines }
    try { localStorage.setItem(WKEY, JSON.stringify(all)) } catch { /* storage full or blocked */ }
    set((s) => ({ lines: all, rev: s.rev + 1 }))
  },
  setMine: (mine) => set((s) => ({ mine, rev: s.preview ? s.rev + 1 : s.rev })),
  setReviewing: (on) => set((s) => ({ reviewing: on, rev: s.rev + 1 })),
  setPreview: (on) => set((s) => ({ preview: on, rev: s.rev + 1 })),
}))

// In review mode every line on screen starts with invisible marks giving its number in this list, so
// a tap can be traced to the exact line. The marks are invisible math characters (U+2061–U+2064),
// never used in Indian scripts; zero-width joiners (which Malayalam, Kannada and Telugu need) are left alone.
const shown: Line[] = []
const shownAt = new Map<string, number>()
/** Lines shown since the last reset (the current page), in the order first shown. */
export const seen = new Set<number>()
// Sentences written by the server (messages, fit sentences, notes) carry marks of their own:
// U+2063 U+2064, then the number of the line in the server's list. They are kept as negative numbers here.
let serverShown: Line[] = []
/** The server's lines in the reviewer's language, by their number in the server's list. */
export function setServerLines(lines: (Line & { i: number })[]) {
  serverShown = []
  for (const l of lines) serverShown[l.i] = l
}
export const shownLine = (i: number): Line | undefined => (i < 0 ? serverShown[-i - 1] : shown[i])
const START = '\u2063', END = '\u2064'
const MARK = /\u2063(\u2064?)([\u2061\u2062]+)\u2064/g

function register(line: Line): number {
  const k = `${line.lang}|${line.id}`
  let i = shownAt.get(k)
  if (i === undefined) { i = shown.push(line) - 1; shownAt.set(k, i) } else shown[i] = line
  seen.add(i)
  return i
}
const mark = (i: number) => START + i.toString(2).replace(/0/g, '\u2061').replace(/1/g, '\u2062') + END

/** The line numbers marked in a piece of text, with where each line's text starts. */
export function marksIn(text: string): { line: number; start: number; at: number }[] {
  return [...text.matchAll(MARK)].map((m) => {
    const n = parseInt(m[2].replace(/\u2061/g, '0').replace(/\u2062/g, '1'), 2)
    return { line: m[1] ? -n - 1 : n, start: m.index!, at: m.index! + m[0].length }
  })
}
export { unmark } from './wordingRules'

function wordingFor(key: string, english: string, builtIn: string, lang: Lang, tool = false): string {
  const ws = useWording.getState()
  const id = lineId(key, english)
  const now = ws.lines[lang]?.[id] ?? builtIn
  if (!ws.reviewing || !english || tool) return now         // empty lines are never shown; the review tools aren't reviewed
  const text = (ws.preview && ws.mine[`${lang}|${id}`]) || now
  return mark(register({ id, key, english, builtIn, now, lang })) + text
}

/** The locale for dates and numbers. */
export const locale = (lang: Lang) => `${lang}-IN`

/** A plain number in the shopper's language (Latin digits, the usual choice on Indian sites). */
export function num(n: number, lang: Lang, digits = 0) {
  return n.toLocaleString(locale(lang), { maximumFractionDigits: digits, numberingSystem: 'latn' } as Intl.NumberFormatOptions)
}

// ------------------------------------------------------------------ words used on many pages

export const common = words({
  en: {
    showPassword: 'Show password', hidePassword: 'Hide password', 'pw.0': 'Too short', 'pw.1': 'Add a number and a letter', 'pw.2': 'Good',
    'pw.3': 'Strong', 'pw.4': 'Very strong', 'pw.hint': '8+ characters, a letter and a number', deleting: 'Deleting…', keepHolding: 'Keep holding…',
    holdHint: 'Press and hold for about two seconds to confirm.', working: 'Working',
    cm: 'cm', loading: 'Loading', back: 'Back', save: 'Save', saved: 'Saved', cancel: 'Cancel', remove: 'Remove', close: 'Close',
    tryAgain: 'Try again', signIn: 'Sign in', join: 'Get started', offline: "We couldn't reach FitVerse. Check your connection and try again.",
    error: 'Something went wrong.', language: 'Language',
    'zone.chest': 'Chest', 'zone.waist': 'Waist', 'zone.hip': 'Hips', 'zone.shoulder': 'Shoulders', 'zone.sleeve': 'Sleeves', 'zone.inseam': 'Leg length',
    'zone.neck': 'Neck', 'zone.thigh': 'Thigh', 'zone.torso': 'Torso length', 'zone.outseam': 'Outside leg', 'zone.height': 'Height',
    'cat.shirt': 'Shirt', 'cat.tshirt': 'T-shirt', 'cat.kurta': 'Kurta', 'cat.kurti': 'Kurti', 'cat.blouse': 'Blouse',
    'cat.dress': 'Dress', 'cat.trousers': 'Trousers', 'cat.jeans': 'Jeans',
  },
  ta: {
    showPassword: 'கடவுச்சொல்லைக் காட்டு', hidePassword: 'கடவுச்சொல்லை மறை', 'pw.0': 'மிகக் குறுகியது', 'pw.1': 'ஓர் எண்ணும் ஓர் எழுத்தும் சேர்க்கவும்', 'pw.2': 'நன்று',
    'pw.3': 'வலிமையானது', 'pw.4': 'மிக வலிமையானது', 'pw.hint': '8+ எழுத்துகள், ஓர் எழுத்து, ஓர் எண்', deleting: 'நீக்குகிறது…', keepHolding: 'அழுத்திக்கொண்டே இருங்கள்…',
    holdHint: 'உறுதிசெய்ய சுமார் இரண்டு வினாடிகள் அழுத்திப் பிடியுங்கள்.', working: 'செயல்படுகிறது',
    cm: 'செ.மீ.', loading: 'ஏற்றுகிறது', back: 'பின்செல்', save: 'சேமி', saved: 'சேமிக்கப்பட்டது', cancel: 'ரத்துசெய்', remove: 'நீக்கு', close: 'மூடு',
    tryAgain: 'மீண்டும் முயல்க', signIn: 'உள்நுழை', join: 'தொடங்குங்கள்', offline: 'FitVerse-ஐ அடைய முடியவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயலவும்.',
    error: 'ஏதோ தவறு நடந்தது.', language: 'மொழி',
    'zone.chest': 'மார்பு', 'zone.waist': 'இடுப்பு', 'zone.hip': 'ஹிப்', 'zone.shoulder': 'தோள்', 'zone.sleeve': 'கை நீளம்', 'zone.inseam': 'கால் நீளம்',
    'zone.neck': 'கழுத்து', 'zone.thigh': 'தொடை', 'zone.torso': 'உடல் நீளம்', 'zone.outseam': 'வெளிக் கால் நீளம்', 'zone.height': 'உயரம்',
    'cat.shirt': 'சட்டை', 'cat.tshirt': 'டி-சர்ட்', 'cat.kurta': 'குர்தா', 'cat.kurti': 'குர்தி', 'cat.blouse': 'ரவிக்கை',
    'cat.dress': 'டிரஸ்', 'cat.trousers': 'பேண்ட்', 'cat.jeans': 'ஜீன்ஸ்',
  },
  hi: {
    showPassword: 'पासवर्ड दिखाएँ', hidePassword: 'पासवर्ड छिपाएँ', 'pw.0': 'बहुत छोटा', 'pw.1': 'एक अंक और एक अक्षर जोड़ें', 'pw.2': 'ठीक है',
    'pw.3': 'मज़बूत', 'pw.4': 'बहुत मज़बूत', 'pw.hint': '8+ अक्षर, एक अक्षर और एक अंक', deleting: 'हटाया जा रहा है…', keepHolding: 'दबाए रखें…',
    holdHint: 'पुष्टि के लिए लगभग दो सेकंड दबाकर रखें।', working: 'काम चल रहा है',
    cm: 'सेमी', loading: 'लोड हो रहा है', back: 'वापस', save: 'सेव करें', saved: 'सेव हो गया', cancel: 'रद्द करें', remove: 'हटाएँ', close: 'बंद करें',
    tryAgain: 'फिर कोशिश करें', signIn: 'साइन इन', join: 'शुरू करें', offline: 'FitVerse से जुड़ नहीं पाए। अपना कनेक्शन जाँचकर फिर कोशिश करें।',
    error: 'कुछ गड़बड़ हो गई।', language: 'भाषा',
    'zone.chest': 'छाती', 'zone.waist': 'कमर', 'zone.hip': 'कूल्हे', 'zone.shoulder': 'कंधे', 'zone.sleeve': 'आस्तीन', 'zone.inseam': 'पैरों की लंबाई',
    'zone.neck': 'गर्दन', 'zone.thigh': 'जाँघ', 'zone.torso': 'धड़ की लंबाई', 'zone.outseam': 'बाहरी लंबाई', 'zone.height': 'कद',
    'cat.shirt': 'शर्ट', 'cat.tshirt': 'टी-शर्ट', 'cat.kurta': 'कुर्ता', 'cat.kurti': 'कुर्ती', 'cat.blouse': 'ब्लाउज़',
    'cat.dress': 'ड्रेस', 'cat.trousers': 'पैंट', 'cat.jeans': 'जींस',
  },
  te: {
    showPassword: 'పాస్‌వర్డ్ చూపించు', hidePassword: 'పాస్‌వర్డ్ దాచు', 'pw.0': 'చాలా చిన్నది', 'pw.1': 'ఒక అంకె, ఒక అక్షరం చేర్చండి', 'pw.2': 'బాగుంది',
    'pw.3': 'బలమైనది', 'pw.4': 'చాలా బలమైనది', 'pw.hint': '8+ అక్షరాలు, ఒక అక్షరం, ఒక అంకె', deleting: 'తొలగిస్తోంది…', keepHolding: 'నొక్కి పట్టుకోండి…',
    holdHint: 'నిర్ధారించడానికి సుమారు రెండు సెకన్లు నొక్కి పట్టుకోండి.', working: 'పని జరుగుతోంది',
    cm: 'సెం.మీ.', loading: 'లోడ్ అవుతోంది', back: 'వెనక్కి', save: 'సేవ్ చేయండి', saved: 'సేవ్ అయింది', cancel: 'రద్దు చేయండి', remove: 'తీసివేయండి', close: 'మూసివేయండి',
    tryAgain: 'మళ్ళీ ప్రయత్నించండి', signIn: 'సైన్ ఇన్', join: 'ప్రారంభించండి', offline: 'FitVerseను చేరుకోలేకపోయాము. మీ కనెక్షన్ చూసి మళ్ళీ ప్రయత్నించండి.',
    error: 'ఏదో తప్పు జరిగింది.', language: 'భాష',
    'zone.chest': 'ఛాతీ', 'zone.waist': 'నడుము', 'zone.hip': 'హిప్', 'zone.shoulder': 'భుజాలు', 'zone.sleeve': 'చేతి పొడవు', 'zone.inseam': 'కాలి పొడవు',
    'zone.neck': 'మెడ', 'zone.thigh': 'తొడ', 'zone.torso': 'శరీరం పొడవు', 'zone.outseam': 'బయటి కాలి పొడవు', 'zone.height': 'ఎత్తు',
    'cat.shirt': 'చొక్కా', 'cat.tshirt': 'టీ-షర్ట్', 'cat.kurta': 'కుర్తా', 'cat.kurti': 'కుర్తీ', 'cat.blouse': 'జాకెట్టు',
    'cat.dress': 'డ్రెస్', 'cat.trousers': 'ప్యాంట్', 'cat.jeans': 'జీన్స్',
  },
  kn: {
    showPassword: 'ಪಾಸ್‌ವರ್ಡ್ ತೋರಿಸಿ', hidePassword: 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆಮಾಡಿ', 'pw.0': 'ತುಂಬಾ ಚಿಕ್ಕದು', 'pw.1': 'ಒಂದು ಅಂಕಿ ಮತ್ತು ಒಂದು ಅಕ್ಷರ ಸೇರಿಸಿ', 'pw.2': 'ಚೆನ್ನಾಗಿದೆ',
    'pw.3': 'ಬಲವಾಗಿದೆ', 'pw.4': 'ತುಂಬಾ ಬಲವಾಗಿದೆ', 'pw.hint': '8+ ಅಕ್ಷರಗಳು, ಒಂದು ಅಕ್ಷರ, ಒಂದು ಅಂಕಿ', deleting: 'ಅಳಿಸಲಾಗುತ್ತಿದೆ…', keepHolding: 'ಒತ್ತಿ ಹಿಡಿದಿರಿ…',
    holdHint: 'ದೃಢೀಕರಿಸಲು ಸುಮಾರು ಎರಡು ಸೆಕೆಂಡು ಒತ್ತಿ ಹಿಡಿಯಿರಿ.', working: 'ಕೆಲಸ ನಡೆಯುತ್ತಿದೆ',
    cm: 'ಸೆಂ.ಮೀ.', loading: 'ಲೋಡ್ ಆಗುತ್ತಿದೆ', back: 'ಹಿಂದೆ', save: 'ಉಳಿಸಿ', saved: 'ಉಳಿಸಲಾಗಿದೆ', cancel: 'ರದ್ದುಮಾಡಿ', remove: 'ತೆಗೆದುಹಾಕಿ', close: 'ಮುಚ್ಚಿ',
    tryAgain: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ', signIn: 'ಸೈನ್ ಇನ್', join: 'ಪ್ರಾರಂಭಿಸಿ', offline: 'FitVerse ತಲುಪಲಾಗಲಿಲ್ಲ. ನಿಮ್ಮ ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    error: 'ಏನೋ ತಪ್ಪಾಗಿದೆ.', language: 'ಭಾಷೆ',
    'zone.chest': 'ಎದೆ', 'zone.waist': 'ಸೊಂಟ', 'zone.hip': 'ಹಿಪ್', 'zone.shoulder': 'ಭುಜ', 'zone.sleeve': 'ತೋಳಿನ ಉದ್ದ', 'zone.inseam': 'ಕಾಲಿನ ಉದ್ದ',
    'zone.neck': 'ಕುತ್ತಿಗೆ', 'zone.thigh': 'ತೊಡೆ', 'zone.torso': 'ದೇಹದ ಉದ್ದ', 'zone.outseam': 'ಹೊರಗಿನ ಕಾಲಿನ ಉದ್ದ', 'zone.height': 'ಎತ್ತರ',
    'cat.shirt': 'ಶರ್ಟ್', 'cat.tshirt': 'ಟಿ-ಶರ್ಟ್', 'cat.kurta': 'ಕುರ್ತಾ', 'cat.kurti': 'ಕುರ್ತಿ', 'cat.blouse': 'ರವಿಕೆ',
    'cat.dress': 'ಡ್ರೆಸ್', 'cat.trousers': 'ಪ್ಯಾಂಟ್', 'cat.jeans': 'ಜೀನ್ಸ್',
  },
  ml: {
    showPassword: 'പാസ്‌വേഡ് കാണിക്കുക', hidePassword: 'പാസ്‌വേഡ് മറയ്ക്കുക', 'pw.0': 'വളരെ ചെറുത്', 'pw.1': 'ഒരു അക്കവും ഒരു അക്ഷരവും ചേർക്കുക', 'pw.2': 'കൊള്ളാം',
    'pw.3': 'ശക്തം', 'pw.4': 'വളരെ ശക്തം', 'pw.hint': '8+ അക്ഷരങ്ങൾ, ഒരു അക്ഷരം, ഒരു അക്കം', deleting: 'നീക്കം ചെയ്യുന്നു…', keepHolding: 'അമർത്തിപ്പിടിക്കുക…',
    holdHint: 'സ്ഥിരീകരിക്കാൻ ഏകദേശം രണ്ട് സെക്കൻഡ് അമർത്തിപ്പിടിക്കുക.', working: 'നടക്കുന്നു',
    cm: 'സെ.മീ.', loading: 'ലോഡ് ചെയ്യുന്നു', back: 'തിരികെ', save: 'സേവ് ചെയ്യുക', saved: 'സേവ് ചെയ്തു', cancel: 'റദ്ദാക്കുക', remove: 'നീക്കുക', close: 'അടയ്ക്കുക',
    tryAgain: 'വീണ്ടും ശ്രമിക്കുക', signIn: 'സൈൻ ഇൻ', join: 'തുടങ്ങാം', offline: 'FitVerse-ൽ എത്താനായില്ല. കണക്ഷൻ പരിശോധിച്ച് വീണ്ടും ശ്രമിക്കുക.',
    error: 'എന്തോ പിശക് സംഭവിച്ചു.', language: 'ഭാഷ',
    'zone.chest': 'നെഞ്ച്', 'zone.waist': 'അരക്കെട്ട്', 'zone.hip': 'ഹിപ്പ്', 'zone.shoulder': 'തോൾ', 'zone.sleeve': 'കൈയുടെ നീളം', 'zone.inseam': 'കാലിന്റെ നീളം',
    'zone.neck': 'കഴുത്ത്', 'zone.thigh': 'തുട', 'zone.torso': 'ഉടലിന്റെ നീളം', 'zone.outseam': 'പുറംകാൽ നീളം', 'zone.height': 'ഉയരം',
    'cat.shirt': 'ഷർട്ട്', 'cat.tshirt': 'ടി-ഷർട്ട്', 'cat.kurta': 'കുർത്ത', 'cat.kurti': 'കുർത്തി', 'cat.blouse': 'ബ്ലൗസ്',
    'cat.dress': 'ഡ്രസ്', 'cat.trousers': 'പാന്റ്സ്', 'cat.jeans': 'ജീൻസ്',
  },
})

export const useCommon = () => useT(common)

/** A garment kind's name, falling back to the label the server sent. */
export function categoryName(t: T<typeof common.en>, category: string, fallback?: string) {
  const key = `cat.${category}` as keyof typeof common.en & string
  return key in common.en ? t(key) : (fallback ?? category)
}
export function zoneName(t: T<typeof common.en>, zone: string) {
  const key = `zone.${zone}` as keyof typeof common.en & string
  return key in common.en ? t(key) : zone
}
