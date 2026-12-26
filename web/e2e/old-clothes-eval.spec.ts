import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

// Old clothes away, measured with the real try-on engine (needs it running; EVAL_CLEAN=1 to run).
// For every photo × garment it saves, in EVAL_OUT: the cloth's drawn shape (.alpha.png), the final
// picture (.final.png) and what the Trial Room got back (clean.json). ai-cloud/eval_old_clothes.py
// then reads each picture's clothes and counts how much of the old clothes still shows.
// EVAL_PHOTOS (";"-separated) adds photos kept outside the project, e.g. a shopper's own.

test.skip(!process.env.EVAL_CLEAN, 'needs the try-on engine: EVAL_CLEAN=1')
const OUT = process.env.EVAL_OUT ?? 'test-results/old-clothes'
const PHOTOS = [
  'e2e/fixtures/person-front.jpg', 'e2e/fixtures/person-front-2.jpg', 'e2e/fixtures/person-closeup.jpg',
  ...['pockets-waist-up', 'turned-pockets-leaning', 'pockets-to-knees', 'full-body-pockets', 'full-body-coat-bag',
    'walking-side', 'arm-raised-face', 'turned-tablet', 'arms-across-tablet', 'walking-away'].map((n) => `e2e/fixtures/poses/${n}.jpg`),
  ...(process.env.EVAL_PHOTOS ?? '').split(';').filter(Boolean),
]
type G = { label: string; sample?: string; file?: string }
const GARMENTS: G[] = [
  { label: 'Indigo tee', sample: 'Indigo tee' },
  { label: 'Marigold kurta', sample: 'Marigold kurta' },
  { label: 'Polka dress', sample: 'Polka dress' },
  { label: 'shirt photo', file: 'e2e/fixtures/garment-shirt.jpg' },
  { label: 'sleeveless jacket photo', file: 'e2e/fixtures/garment-jacket-nosleeves.jpg' },
]
type Win = { __fvArms?: string; __fvClean?: string; __fvCleanFor?: string; __fvAlign?: () => unknown; __fvCloth?: () => string | null }

async function wear(page: Page, g: G) {
  const name = g.sample ?? basename(g.file!).replace(/\.[a-z]+$/, '')
  const chip = page.getByRole('button', { name, exact: true })
  if (await chip.count()) await chip.click()
  else if (g.sample) await page.getByRole('button', { name: `Try the ${g.sample}` }).click()
  else await page.getByTestId('garment-input').setInputFiles(g.file!)
  await expect(chip).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 })
}

test('old clothes away on every photo and garment', async ({ page }) => {
  test.setTimeout(3_600_000)
  mkdirSync(OUT, { recursive: true })
  await page.route('**/api/v1/trial/realistic/ready', (r) => r.fulfill({ json: { ready: false } })) // the GPU is for this test
  const rows: { photo: string; garment: string; state: string; ms: number }[] = []
  await page.goto('/trial-room')
  for (const [pi, photo] of PHOTOS.entries()) {
    if (pi > 0) await page.getByRole('button', { name: 'Close the photo' }).click()
    let first = true
    for (const g of GARMENTS) {
      // one garment at a time, so the next answer is this garment's
      await page.evaluate(() => { const w = window as unknown as Win; delete w.__fvClean; delete w.__fvCleanFor })
      await wear(page, g)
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
      const state = await page.evaluate(() => (window as unknown as Win).__fvClean ?? '')
      const stem = `${basename(photo).replace(/\.\w+$/, '')}--${g.label.replace(/\W+/g, '-')}`
      const alpha = await page.evaluate(() => (window as unknown as Win).__fvCloth?.() ?? null)
      const fin = await page.getByTestId('stage').locator('canvas').evaluate((c) => (c as HTMLCanvasElement).toDataURL('image/png'))
      writeFileSync(join(OUT, `${stem}.alpha.png`), Buffer.from(alpha!.split(',')[1], 'base64'))
      writeFileSync(join(OUT, `${stem}.final.png`), Buffer.from(fin.split(',')[1], 'base64'))
      rows.push({ photo, garment: g.label, state, ms: Date.now() - t0 })
      console.log(`CLEAN ${g.label} | ${basename(photo)} | ${state} | ${Date.now() - t0} ms`)
    }
  }
  writeFileSync(join(OUT, 'clean.json'), JSON.stringify(rows, null, 1))
  expect(rows.filter((r) => r.state === 'asked')).toHaveLength(0)
})
