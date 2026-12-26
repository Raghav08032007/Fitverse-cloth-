import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

// Store garments test, with the real API and try-on engine (EVAL_STORE=1 to run). Store-style
// garment pictures (e2e/fixtures/store, CC0) go in the way a shopper adds them (the garment upload,
// the same route as a pasted picture) and are tried on photos of people. For every pair it saves, in
// EVAL_OUT: the cloth's drawn shape (.alpha.png), the final picture (.final.png), and in store.json
// what the cut-out said (worn, kind, filled) and the Trial Room's own fit numbers (alignStats).
// ai-cloud/eval_store_garments.py then reads each picture. EVAL_PHOTOS (";"-separated) adds photos
// kept outside the project, e.g. a shopper's own; EVAL_GARMENTS limits the garments (names, ";").

test.skip(!process.env.EVAL_STORE, 'needs the API and try-on engine: EVAL_STORE=1')
const OUT = process.env.EVAL_OUT ?? 'test-results/store-garments'
const DIR = 'e2e/fixtures/store'
const PHOTOS = [
  'e2e/fixtures/person-front.jpg', 'e2e/fixtures/person-front-2.jpg', 'e2e/fixtures/person-closeup.jpg',
  ...['pockets-waist-up', 'full-body-pockets', 'walking-side', 'arm-raised-face', 'arms-across-tablet'].map((n) => `e2e/fixtures/poses/${n}.jpg`),
  ...(process.env.EVAL_PHOTOS ?? '').split(';').filter(Boolean),
]
const only = (process.env.EVAL_GARMENTS ?? '').split(';').filter(Boolean)
const GARMENTS = readdirSync(DIR).filter((f) => f.endsWith('.jpg')).map((f) => f.replace(/\.jpg$/, ''))
  .filter((g) => !only.length || only.includes(g))
type Win = { __fvArms?: string; __fvClean?: string; __fvCleanFor?: string; __fvAlign?: () => unknown; __fvCloth?: () => string | null }
type Cut = { worn?: boolean; kind?: string | null; filled?: string | null; status: number }

async function wear(page: Page, g: string, cuts: Record<string, Cut>) {
  const chip = page.getByRole('button', { name: g, exact: true })
  if (await chip.count()) await chip.click()
  else {
    const res = page.waitForResponse((r) => r.url().includes('/api/v1/trial/garment'), { timeout: 120_000 })
    await page.getByTestId('garment-input').setInputFiles(join(DIR, `${g}.jpg`))
    const r = await res
    const j = r.ok() ? await r.json() : {}
    cuts[g] = { status: r.status(), worn: !!j.worn, kind: j.kind ?? null, filled: j.filled ?? null }
    console.log(`CUT ${g} | ${r.status()} | worn ${!!j.worn} | ${j.kind ?? '-'} | ${j.filled ?? '-'}`)
  }
  await expect(chip).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 })
}

test('store garments on every photo', async ({ page }) => {
  test.setTimeout(4 * 3_600_000)
  mkdirSync(OUT, { recursive: true })
  await page.route('**/api/v1/trial/realistic/ready', (r) => r.fulfill({ json: { ready: false } })) // the GPU is for this test
  const rows: { photo: string; garment: string; clean: string; align: unknown; ms: number }[] = []
  const cuts: Record<string, Cut> = {}
  await page.goto('/trial-room')
  for (const [pi, photo] of PHOTOS.entries()) {
    if (pi > 0) await page.getByRole('button', { name: 'Close the photo' }).click()
    let first = true
    for (const g of GARMENTS) {
      await page.evaluate(() => { const w = window as unknown as Win; delete w.__fvClean; delete w.__fvCleanFor })
      await wear(page, g, cuts)
      if (first) {
        await page.evaluate(() => { delete (window as unknown as Win).__fvArms })
        await page.getByTestId('person-input').setInputFiles(photo)
        await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 180_000 })
        await expect.poll(() => page.evaluate(() => (window as unknown as Win).__fvArms ?? 'asked'), { timeout: 120_000 }).not.toBe('asked')
        first = false
      }
      const t0 = Date.now()
      await expect.poll(() => page.evaluate(() => (window as unknown as Win).__fvClean ?? 'asked'), { timeout: 120_000 }).not.toBe('asked')
      await page.waitForTimeout(400)
      const clean = await page.evaluate(() => (window as unknown as Win).__fvClean ?? '')
      const align = await page.evaluate(() => (window as unknown as Win).__fvAlign?.() ?? null)
      const stem = `${basename(photo).replace(/\.\w+$/, '')}--${g}`
      const alpha = await page.evaluate(() => (window as unknown as Win).__fvCloth?.() ?? null)
      const fin = await page.getByTestId('stage').locator('canvas').evaluate((c) => (c as HTMLCanvasElement).toDataURL('image/png'))
      if (alpha) writeFileSync(join(OUT, `${stem}.alpha.png`), Buffer.from(alpha.split(',')[1], 'base64'))
      writeFileSync(join(OUT, `${stem}.final.png`), Buffer.from(fin.split(',')[1], 'base64'))
      rows.push({ photo, garment: g, clean, align, ms: Date.now() - t0 })
      console.log(`PAIR ${g} | ${basename(photo)} | ${clean} | ${JSON.stringify(align)}`)
    }
  }
  writeFileSync(join(OUT, 'store.json'), JSON.stringify({ cuts, rows }, null, 1))
  expect(Object.values(cuts).filter((c) => c.status !== 200)).toHaveLength(0)
})
