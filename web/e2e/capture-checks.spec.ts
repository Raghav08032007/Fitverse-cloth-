import { expect, test } from '@playwright/test'

/**
 * Body Scan's live checks, scored on labelled landmark sets. Positive = "ready to shoot".
 * Built from a good front and a good side pose, then broken in known ways.
 */
test('capture checks: accuracy and precision on labelled poses', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const { checkFrame } = await import('/src/lib/captureChecks.ts')
    type P = { x: number; y: number; visibility: number }
    const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647 })()
    const jitter = (lm: P[], k = 0.004) => lm.map((p) => ({ ...p, x: p.x + (rnd() - 0.5) * k, y: p.y + (rnd() - 0.5) * k }))

    function pose(view: 'front' | 'side', o: Partial<{ cx: number; scale: number; arms: number; top: number }> = {}) {
      const cx = o.cx ?? 0.5, sc = o.scale ?? 1, top = o.top ?? 0.12, aspect = 9 / 16
      const lm: P[] = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, visibility: 0.99 }))
      const Y = (f: number) => top + f * 0.78 * sc
      const X = (dx: number) => cx + dx * sc / aspect  // dx in height units
      const sh = view === 'front' ? 0.11 : 0.02, hip = view === 'front' ? 0.075 : 0.015, arm = (o.arms ?? 0.2)
      lm[0] = { x: cx, y: Y(0.04), visibility: 0.99 }
      lm[11] = { x: X(sh), y: Y(0.17), visibility: 0.99 }; lm[12] = { x: X(-sh), y: Y(0.17), visibility: 0.99 }
      lm[13] = { x: X(sh + arm * 0.5), y: Y(0.35), visibility: 0.99 }; lm[14] = { x: X(-sh - arm * 0.5), y: Y(0.35), visibility: 0.99 }
      lm[15] = { x: X(sh + arm), y: Y(0.5), visibility: 0.99 }; lm[16] = { x: X(-sh - arm), y: Y(0.5), visibility: 0.99 }
      lm[23] = { x: X(hip), y: Y(0.5), visibility: 0.99 }; lm[24] = { x: X(-hip), y: Y(0.5), visibility: 0.99 }
      lm[25] = { x: X(hip), y: Y(0.73), visibility: 0.99 }; lm[26] = { x: X(-hip), y: Y(0.73), visibility: 0.99 }
      lm[27] = { x: X(hip * 0.8), y: Y(0.96), visibility: 0.99 }; lm[28] = { x: X(-hip * 0.8), y: Y(0.96), visibility: 0.99 }
      return lm
    }

    const cases: { lm: P[]; view: 'front' | 'side'; ready: boolean; why: string }[] = []
    for (let i = 0; i < 25; i++) {
      cases.push({ lm: jitter(pose('front', { cx: 0.45 + rnd() * 0.1, scale: 0.92 + rnd() * 0.12 })), view: 'front', ready: true, why: 'good front' })
      cases.push({ lm: jitter(pose('side', { cx: 0.45 + rnd() * 0.1, scale: 0.92 + rnd() * 0.12, arms: 0.01 })), view: 'side', ready: true, why: 'good side' })
      cases.push({ lm: jitter(pose('front', { scale: 1.25, top: 0.02 })), view: 'front', ready: false, why: 'too close / feet cut' })
      cases.push({ lm: jitter(pose('front', { scale: 0.6, top: 0.3 })), view: 'front', ready: false, why: 'too far' })
      cases.push({ lm: jitter(pose('front', { cx: 0.2 + rnd() * 0.08 })), view: 'front', ready: false, why: 'off centre' })
      cases.push({ lm: jitter(pose('front', { arms: 0.005 })), view: 'front', ready: false, why: 'arms down' })
      cases.push({ lm: jitter(pose('front')), view: 'side', ready: false, why: 'front pose on side step' })
      cases.push({ lm: jitter(pose('side', { arms: 0.01 })), view: 'front', ready: false, why: 'side pose on front step' })
      const hidden = pose('front'); hidden[27] = { ...hidden[27], visibility: 0.1 }; hidden[28] = { ...hidden[28], visibility: 0.1 }
      cases.push({ lm: jitter(hidden), view: 'front', ready: false, why: 'feet not visible' })
      const tilted = pose('front'); tilted[11] = { ...tilted[11], y: tilted[11].y - 0.04 }
      cases.push({ lm: jitter(tilted), view: 'front', ready: false, why: 'shoulders tilted' })
    }
    let tp = 0, tn = 0, fp = 0, fn = 0
    const wrong: string[] = []
    for (const c of cases) {
      const checks = checkFrame(c.lm, c.view)
      const ready = checks.every((x) => x.pass) && checks.length >= 5
      if (ready && c.ready) tp++; else if (!ready && !c.ready) tn++; else if (ready) { fp++; wrong.push('FP ' + c.why) } else { fn++; wrong.push('FN ' + c.why + ': ' + checks.find((x) => !x.pass)?.id) }
    }
    return { n: cases.length, tp, tn, fp, fn, wrong: [...new Set(wrong)] }
  })
  const accuracy = (result.tp + result.tn) / result.n
  const precision = result.tp / Math.max(1, result.tp + result.fp)
  console.log(`capture checks: ${result.n} poses  TP ${result.tp} TN ${result.tn} FP ${result.fp} FN ${result.fn}  accuracy ${(accuracy * 100).toFixed(1)}%  precision ${(precision * 100).toFixed(1)}%`, result.wrong)
  expect(accuracy).toBeGreaterThan(0.95)
  expect(precision).toBeGreaterThan(0.95)
})
