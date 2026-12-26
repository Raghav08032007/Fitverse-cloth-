import { expect, test, type Page } from '@playwright/test'

// Old clothes away (photo mode): once the garment has settled and the arm outline is in, the photo,
// the cloth's drawn shape, its category and the pose points go to /trial/clean; the PNG patch that
// comes back is laid over the photo under the cloth. With the engine off nothing changes and no
// error shows. (The engine's own work is measured in docs/old-clothes-away-report.md.)

type Win = { __fvClean?: string; __fvAlign?: () => unknown }

async function open(page: Page) {
  await page.route('**/api/v1/trial/realistic/ready', (r) => r.fulfill({ json: { ready: false } }))
  await page.goto('/trial-room')
  await page.getByRole('button', { name: 'Try the Indigo tee' }).click()
  await expect(page.getByRole('button', { name: 'Indigo tee', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 })
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/poses/pockets-waist-up.jpg')
  await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 180_000 })
}

/** The stage's pixel at (fx, fy) of its size. */
const pixel = (page: Page, fx: number, fy: number) => page.getByTestId('stage').locator('canvas').evaluate((c, [fx, fy]) => {
  const cv = c as HTMLCanvasElement
  return Array.from(cv.getContext('2d')!.getImageData(Math.round(cv.width * fx), Math.round(cv.height * fy), 1, 1).data.slice(0, 3))
}, [fx, fy])

test('the patch from the server goes under the cloth', async ({ page }) => {
  test.setTimeout(300_000)
  // a magenta strip down the photo's left edge (away from the person), transparent elsewhere
  let patch: Buffer | null = null
  let form = ''
  await page.route('**/api/v1/trial/clean', async (r) => {
    form = r.request().postDataBuffer()?.toString('latin1') ?? ''
    await r.fulfill({ status: 200, contentType: 'image/png', body: patch! })
  })
  await open(page)
  patch = Buffer.from((await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 200; c.height = 300
    const x = c.getContext('2d')!; x.fillStyle = '#ff00ff'; x.fillRect(0, 0, 12, 300)
    return c.toDataURL('image/png')
  })).split(',')[1], 'base64')
  const before = await pixel(page, 0.02, 0.5)
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__fvClean ?? ''), { timeout: 120_000 }).toBe('ready')
  for (const field of ['name="photo"', 'name="keep"', 'name="category"', 'name="points"']) expect(form).toContain(field)
  expect(form).toContain('tshirt')                                         // the sample tee's category
  const after = await pixel(page, 0.02, 0.5)
  expect(before[1]).toBeGreaterThan(60)                                    // the photo's own green leaves first
  expect(after[0]).toBeGreaterThan(200); expect(after[1]).toBeLessThan(60); expect(after[2]).toBeGreaterThan(200)
  // the cloth is still drawn over the patched photo
  expect(await page.evaluate(() => !!(window as unknown as Win).__fvAlign?.())).toBe(true)
})

test('with the engine off the photo stays as it is and no error shows', async ({ page }) => {
  test.setTimeout(300_000)
  let asked = 0
  await page.route('**/api/v1/trial/clean', (r) => { asked++; return r.fulfill({ status: 503, json: { error: { code: 'clean_unavailable', message: 'off' } } }) })
  await open(page)
  const before = await pixel(page, 0.02, 0.5)
  await expect.poll(() => page.evaluate(() => (window as unknown as Win).__fvClean ?? ''), { timeout: 120_000 }).toBe('none')
  expect(asked).toBe(1)
  expect(await pixel(page, 0.02, 0.5)).toEqual(before)
  await expect(page.getByRole('alert')).toHaveCount(0)
})
