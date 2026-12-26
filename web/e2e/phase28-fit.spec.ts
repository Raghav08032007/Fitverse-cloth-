import { expect, test, type Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

// Phase 28: does each garment sit on the body, across photos and garments? For every pair it
// measures, against the person's outline from segmentation:
//  - covered: share of the torso (shoulders to hips) under the cloth;
//  - spill: share of the cloth drawn off the person;
//  - offset: the cloth's middle vs the torso's middle, ÷ shoulder width (at least half the torso
//    length: side-on the shoulder span shrinks toward nothing).
// FIT_PHOTOS (";"-separated paths) adds more photos, e.g. a shopper's own, kept outside the
// project; FIT_ONLY=1 runs just those; FIT_OUT saves every picture and the numbers there.

const OWN = process.env.FIT_PHOTOS ? process.env.FIT_PHOTOS.split(';').filter(Boolean) : []
const PHOTOS = process.env.FIT_ONLY && OWN.length ? OWN : [
  'e2e/fixtures/person-front.jpg',     // standing, arms down
  'e2e/fixtures/person-front-2.jpg',   // standing, one hand on a railing, holding a hat
  'e2e/fixtures/person-closeup.jpg',   // waist-up, close to the camera
  // CC0 photos of everyday poses (e2e/fixtures/poses/LICENSE.md)
  ...['pockets-waist-up', 'turned-pockets-leaning', 'pockets-to-knees', 'full-body-pockets', 'full-body-coat-bag',
    'walking-side', 'arm-raised-face', 'turned-tablet', 'arms-across-tablet', 'walking-away'].map((n) => `e2e/fixtures/poses/${n}.jpg`),
  ...OWN,
]
type G = { label: string; sample?: string; file?: string; long?: boolean }
const GARMENTS: G[] = [
  { label: 'Indigo tee', sample: 'Indigo tee' },
  { label: 'Marigold kurta', sample: 'Marigold kurta', long: true },
  { label: 'Polka dress', sample: 'Polka dress', long: true },
  { label: 'shirt photo', file: 'e2e/fixtures/garment-shirt.jpg' },
  { label: 'sleeveless jacket photo', file: 'e2e/fixtures/garment-jacket-nosleeves.jpg' },
]

async function wear(page: Page, g: G) {
  const name = g.sample ?? basename(g.file!).replace(/\.[a-z]+$/, '')
  const chip = page.getByRole('button', { name, exact: true })
  if (await chip.count()) await chip.click()                 // already loaded: just pick it
  else if (g.sample) await page.getByRole('button', { name: `Try the ${g.sample}` }).click()
  else await page.getByTestId('garment-input').setInputFiles(g.file!)
  await expect(chip).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 })
}

test('every garment sits on the body in every photo', async ({ page }) => {
  test.setTimeout(1_800_000)
  const out = process.env.FIT_OUT
  if (out) mkdirSync(out, { recursive: true })
  const rows: { garment: string; photo: string; covered: number; spill: number; offset: number }[] = []
  // One page for the whole run: in a test browser without a graphics card, the trackers'
  // first run after each page load (or new photo size) takes 10–30 s while they compile.
  await page.goto('/trial-room')
  for (const [pi, photo] of PHOTOS.entries()) {
    // the photo picker shows only while no photo is open: close the last one, as a shopper would
    if (pi > 0) await page.getByRole('button', { name: 'Close the photo' }).click()
    let first = true
    for (const g of GARMENTS) {
      await wear(page, g)
      if (first) {
        await page.getByTestId('person-input').setInputFiles(photo)
        await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 180_000 })
        // photo mode's Arm outline comes from the server a few seconds later
        await expect.poll(() => page.evaluate(() => (window as unknown as { __fvArms?: string }).__fvArms ?? 'asked'), { timeout: 90_000 }).not.toBe('asked')
        console.log(`ARMS ${basename(photo)} | ${await page.evaluate(() => (window as unknown as { __fvArms?: string }).__fvArms)}`)
        first = false
      }
      const t0 = Date.now()
      // this photo's body outline (segmentation), then let the cloth settle
      await expect.poll(() => page.evaluate(() => !!(window as unknown as { __fvAlign?: () => unknown }).__fvAlign?.()), { timeout: 120_000 }).toBe(true)
      await page.waitForTimeout(1500)
      const s = await page.evaluate(() => (window as unknown as { __fvAlign?: () => { covered: number; spill: number; offset: number } | null }).__fvAlign?.() ?? null)
      expect(s, `${g.label} on ${photo}`).not.toBeNull()
      console.log(`FIT ${g.label} | ${basename(photo)} | ${JSON.stringify(s)} | ${Date.now() - t0} ms`)
      rows.push({ garment: g.label, photo: basename(photo), covered: +s!.covered.toFixed(3), spill: +s!.spill.toFixed(3), offset: +s!.offset.toFixed(3) })
      if (out) await page.getByTestId('stage').locator('canvas').screenshot({ path: join(out, `${g.label.replace(/\W+/g, '-')}--${basename(photo)}.png`) })
    }
  }
  if (out) writeFileSync(join(out, 'fit.json'), JSON.stringify(rows, null, 1))
  test.info().annotations.push({ type: 'fit', description: JSON.stringify(rows) })
  for (const r of rows) {
    const g = GARMENTS.find((x) => x.label === r.garment)!
    expect(r.covered, `${r.garment} on ${r.photo}: torso covered`).toBeGreaterThan(0.9)
    expect(r.spill, `${r.garment} on ${r.photo}: cloth off the body`).toBeLessThan(g.long ? 0.35 : 0.2)
    expect(Math.abs(r.offset), `${r.garment} on ${r.photo}: off centre`).toBeLessThan(0.12)
  }
})
