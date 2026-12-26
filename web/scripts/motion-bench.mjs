// Phase 28: the motion benchmark (src/lib/motionBench.ts), before and after, over 10 noise samples.
// Usage: node scripts/motion-bench.mjs [outDir]        NOSIM=1 measures the rig without the cloth.
// Prints JSON {before, after} and checks the limits (docs/phase-28-report.md); exits 1 on a miss.
import { build } from 'vite'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const out = resolve(process.argv[2] ?? 'node_modules/.motion-bench')
await build({ logLevel: 'silent', configFile: false, build: { outDir: out, emptyOutDir: true, minify: false, lib: { entry: resolve('src/lib/motionBench.ts'), formats: ['es'], fileName: 'bench' } } })
globalThis.BENCH_NOSIM = !!process.env.NOSIM
const m = await import(pathToFileURL(resolve(out, 'bench.js')).href)
const before = m.runSeeds(m.phase27Pipeline), after = m.runSeeds(m.currentPipeline)
console.log(JSON.stringify({ before, after }, null, 1))
const a = after
const limits = [
  ['still: jitter at rest p95 < 3.5 px (mean of samples)', a.still.jitterP95.mean < 3.5],
  ['still: worst bad-frame spike < 12 px (every sample)', a.still.spikeMax.worst < 12],
  ['sway: shoulder error p95 < 6 px', a.sway.shoulderP95.mean < 6],
  ['sway, jump: lag <= 34 ms', a.sway.lagMs.worst <= 34 && a.jump.lagMs.worst <= 34],
  ...['still', 'walk', 'sit'].map((k) => [`${k}: hem within 25 px of the knee (p95, every sample)`, a[k].hemKneeP95.worst < 25]),
  ['sleeves follow the arms within 5° (p95, every sample)', Object.values(a).every((r) => r.sleeveDegP95.worst < 5)],
  ['sway: the hem settles within 1.6 s', a.sway.hemSettleS.worst < 1.6],
]
let bad = 0
for (const [name, ok] of limits) { console.error(`${ok ? 'pass' : 'FAIL'}  ${name}`); if (!ok) bad++ }
process.exit(bad ? 1 : 0)
