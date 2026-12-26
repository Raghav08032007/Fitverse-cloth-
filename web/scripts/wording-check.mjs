// Runs the web app's own wording rules (src/lib/wordingRules.ts) on lines read from stdin, for
// api/eval_phase18.py. Input: JSON [{key, english, text}]. Output: JSON [{id, problems}].
// Node 24 runs the TypeScript file directly (type stripping); nothing is installed.
import { lineId, wordingProblems } from '../src/lib/wordingRules.ts'

let raw = ''
process.stdin.setEncoding('utf8')
for await (const chunk of process.stdin) raw += chunk
const out = JSON.parse(raw).map((x) => ({ id: lineId(x.key, x.english), problems: x.text == null ? null : wordingProblems(x.english, x.text) }))
process.stdout.write(JSON.stringify(out))
