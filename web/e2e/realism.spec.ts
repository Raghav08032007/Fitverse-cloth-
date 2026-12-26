import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { holdToDelete, signUp, uniqueEmail } from './helpers'

// Realism follow-up to Phase 28 (docs/phase-28-report.md):
//  1. AI photo at full size: the engine paints smaller (522×864 here); the shopper gets their
//     photo's own 960×1587, with the face as sharp as the original, the AI's clothes on the chest,
//     and a spot the engine repainted away from the person left out.
//  2. The sample garments hang to real lengths: the tee to the hips, kurta and dress to the knees.
//  3. A second photo gets its own body position (the tracker used to start from the first one's).

const dataUrl = (p: string) => 'data:image/jpeg;base64,' + readFileSync(p).toString('base64')
type Win = { __fvAlign?: () => unknown; __fvRig?: { lm: number[][]; torso: { x: number; y: number }[][] } }

async function photo(page: Page, path: string) {
  const close = page.getByRole('button', { name: 'Close the photo' })
  if (await close.count()) await close.click()
  await page.getByTestId('person-input').setInputFiles(path)
  await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 180_000 })
  // the body outline from segmentation is ready
  await expect.poll(() => page.evaluate(() => !!(window as unknown as Win).__fvAlign?.()), { timeout: 120_000 }).toBe(true)
}

test('AI photo comes back at full size, sharp outside the new clothes', async ({ page }) => {
  test.setTimeout(300_000)
  await signUp(page, 'Paste Back', uniqueEmail('paste'), 'PasteBack2026')
  const ai = dataUrl('e2e/fixtures/ai/front-tee-speck.jpg')
  await page.route('**/api/v1/trial/realistic/jobs', (r) => r.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ id: 'pb1', position: 0 }) }))
  await page.route('**/api/v1/trial/realistic/ready', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ready":true}' }))
  await page.route('**/api/v1/trial/realistic/jobs/pb1', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'done', position: 0, progress: 1, eta: 0, image: ai }) }))
  await page.goto('/trial-room')
  await page.getByRole('button', { name: 'Try the Indigo tee' }).click()
  await expect(page.getByRole('button', { name: 'Indigo tee', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 })
  await photo(page, 'e2e/fixtures/person-front.jpg')
  // a photo gets its AI picture by itself (Realistic by default)
  const img = page.getByRole('img', { name: /Photo-realistic picture of you wearing the Indigo tee/ })
  await expect(img).toBeVisible({ timeout: 30_000 })
  const src = (await img.getAttribute('src'))!
  const r = await page.evaluate(async ([src, orig, ai]) => {
    const load = (s: string) => new Promise<HTMLImageElement>((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = s })
    const [R, O, A] = await Promise.all([load(src), load(orig), load(ai)])
    const W = O.naturalWidth, H = O.naturalHeight
    const px = (im: HTMLImageElement) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d')!; x.drawImage(im, 0, 0, W, H); return x.getImageData(0, 0, W, H).data }
    const res = px(R), o = px(O), a = px(A)
    // mean |difference| (0–255) over a box given in fractions of the photo
    const diff = (p: Uint8ClampedArray, q: Uint8ClampedArray, x0: number, y0: number, x1: number, y1: number) => {
      let s = 0, n = 0
      for (let y = Math.round(y0 * H); y < Math.round(y1 * H); y++) {
        for (let x = Math.round(x0 * W); x < Math.round(x1 * W); x++) {
          const i = (y * W + x) * 4
          s += Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]); n += 3
        }
      }
      return s / n
    }
    return {
      size: [R.naturalWidth, R.naturalHeight, W, H],
      face: diff(res, o, 0.43, 0.19, 0.51, 0.24), faceIfPlainAi: diff(a, o, 0.43, 0.19, 0.51, 0.24),
      chestVsOriginal: diff(res, o, 0.44, 0.3, 0.54, 0.38), chestVsAi: diff(res, a, 0.44, 0.3, 0.54, 0.38),
      speck: diff(res, o, 0.835, 0.078, 0.895, 0.112),
    }
  }, [src, dataUrl('e2e/fixtures/person-front.jpg'), ai] as const)
  console.log('PASTE', JSON.stringify(r))
  expect(r.size.slice(0, 2), 'the photo’s own size').toEqual(r.size.slice(2))
  expect(r.face, 'face as sharp as the original').toBeLessThan(3.5)
  expect(r.face).toBeLessThan(0.6 * r.faceIfPlainAi)
  expect(r.chestVsOriginal, 'new clothes on the chest').toBeGreaterThan(40)
  expect(r.chestVsAi).toBeLessThan(12)
  expect(r.speck, 'a repaint away from the person left out').toBeLessThan(6)
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('PasteBack2026'); await holdToDelete(page)
})

test('where old clothes were bigger, the engine’s background is matched to the photo (no halo)', async ({ page }) => {
  await page.goto('/')
  const r = await page.evaluate(async () => {
    const { matchBackground } = await import('/src/lib/pasteBack.ts' as string) as typeof import('../src/lib/pasteBack')
    const w = 60, h = 60, n = w * h
    // photo: wall 100 everywhere; old coat (person) x 15–45. AI: wall repainted at 130, new
    // kurta (AI person) only x 25–35, coloured 200. Taken: the old coat's area.
    const orig = new Uint8ClampedArray(n * 4), ai = new Uint8ClampedArray(n * 4)
    const person = { data: new Uint8Array(n), w, h }, aiPerson = { data: new Uint8Array(n), w, h }, m = new Uint8Array(n)
    for (let p = 0; p < n; p++) {
      const x = p % w, coat = x >= 15 && x < 45, kurta = x >= 25 && x < 35
      for (let c = 0; c < 3; c++) { orig[p * 4 + c] = coat ? 40 : 100; ai[p * 4 + c] = kurta ? 200 : 130 }
      orig[p * 4 + 3] = ai[p * 4 + 3] = 255
      person.data[p] = coat ? 1 : 0; aiPerson.data[p] = kurta ? 1 : 0; m[p] = coat ? 1 : 0
    }
    const blur = ai.slice()
    const shifted = matchBackground(ai, orig, blur, w, h, m, person, aiPerson)
    const at = (x: number, y: number) => ai[(y * w + x) * 4]
    return { shifted, uncovered: [at(18, 30), at(42, 30)], kurta: at(30, 30), outside: at(5, 30) }
  })
  console.log('HALO', JSON.stringify(r))
  expect(r.shifted, 'both strips between the old coat’s edge and the kurta').toBe(2 * 10 * 60)
  for (const v of r.uncovered) expect(Math.abs(v - 100), 'matched to the real wall').toBeLessThan(3)
  expect(r.kurta, 'new clothes untouched').toBe(200)
  expect(r.outside, 'pixels not taken are left to the photo').toBe(130)
})

test('samples hang to real lengths; a second photo gets its own body', async ({ page }) => {
  test.setTimeout(300_000)
  await page.goto('/trial-room')
  await page.getByRole('button', { name: 'Try the Indigo tee' }).click()
  await expect(page.getByRole('button', { name: 'Indigo tee', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 })
  // A first photo, then the one measured: its body must be found afresh.
  await photo(page, 'e2e/fixtures/poses/pockets-to-knees.jpg')
  await photo(page, 'e2e/fixtures/poses/full-body-pockets.jpg')
  const lm = await page.evaluate(() => (window as unknown as Win).__fvRig!.lm)
  // Where a fresh page finds this body (shoulders, hips): within 20 px.
  for (const [i, x, y] of [[11, 622, 344], [12, 372, 356], [23, 559, 720], [24, 417, 717]]) {
    expect(Math.hypot(lm[i][0] - x, lm[i][1] - y), `landmark ${i} found afresh`).toBeLessThan(20)
  }
  // Hem position along the body: 0 shoulders, 1 hips; knees for comparison.
  const where = () => page.evaluate(() => {
    const r = (window as unknown as Win).__fvRig!
    const P = (i: number) => ({ x: r.lm[i][0], y: r.lm[i][1] })
    const sh = { x: (P(11).x + P(12).x) / 2, y: (P(11).y + P(12).y) / 2 }, hp = { x: (P(23).x + P(24).x) / 2, y: (P(23).y + P(24).y) / 2 }
    const ax = { x: hp.x - sh.x, y: hp.y - sh.y }, L2 = ax.x * ax.x + ax.y * ax.y
    const t = (p: { x: number; y: number }) => ((p.x - sh.x) * ax.x + (p.y - sh.y) * ax.y) / L2
    const hem = r.torso[r.torso.length - 1]
    return { hem: t(hem[Math.floor(hem.length / 2)]), knee: t({ x: (P(25).x + P(26).x) / 2, y: (P(25).y + P(26).y) / 2 }) }
  })
  const tee = await where()
  for (const name of ['Marigold kurta', 'Polka dress']) {
    await page.getByRole('button', { name: `Try the ${name}` }).click()
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 })
    await page.waitForTimeout(800)
    const w = await where()
    console.log('LENGTH', name, JSON.stringify(w))
    expect(Math.abs(w.hem - w.knee), `${name} hem near the knees`).toBeLessThan(0.3)
  }
  console.log('LENGTH Indigo tee', JSON.stringify(tee))
  expect(tee.hem, 'tee hem at the hips').toBeGreaterThan(0.95)
  expect(tee.hem).toBeLessThan(1.4)
})
