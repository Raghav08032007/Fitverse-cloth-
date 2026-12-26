import { expect, test, type Page } from '@playwright/test'
import { collectErrors, holdToDelete, signUp, uniqueEmail } from './helpers'

/** Mean colour difference inside the torso area of the stage canvas between two captures. */
async function torsoPixels(page: Page) {
  return page.getByTestId('stage').locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const ctx = c.getContext('2d')!
    const d = ctx.getImageData(Math.round(c.width * 0.42), Math.round(c.height * 0.35), Math.round(c.width * 0.16), Math.round(c.height * 0.15)).data
    return Array.from(d.filter((_, i) => i % 16 === 0))
  })
}

test.describe('Live Trial Room', () => {
  test('a visitor tries a sample cloth on a real photo', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/trial-room')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Upload a cloth')
    await page.getByRole('button', { name: 'Try the Marigold kurta' }).click()
    await expect(page.getByRole('button', { name: 'Marigold kurta', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })

    await page.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front.jpg')
    await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 60_000 })
    await page.waitForTimeout(500)

    // The garment is really drawn on the body: torso pixels change when it is hidden.
    const withCloth = await torsoPixels(page)
    await page.getByRole('button', { name: 'Hide the cloth' }).click()
    await page.waitForTimeout(400)
    const without = await torsoPixels(page)
    const diff = withCloth.reduce((s, v, i) => s + Math.abs(v - without[i]), 0) / withCloth.length
    expect(diff).toBeGreaterThan(25)
    expect(errors).toEqual([])
  })

  test('an uploaded cloth photo is cut out from its background and worn', async ({ page }) => {
    await page.goto('/trial-room')
    await page.getByTestId('garment-input').setInputFiles('e2e/fixtures/garment-shirt.jpg')
    await expect(page.getByRole('button', { name: 'garment-shirt', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
    // The cut-out has transparent corners (background removed).
    const cornerAlpha = await page.getByRole('button', { name: 'garment-shirt', exact: true }).locator('img').evaluate(async (img: HTMLImageElement) => {
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
      const ctx = c.getContext('2d')!; ctx.drawImage(img, 0, 0)
      return ctx.getImageData(1, c.height - 2, 1, 1).data[3]
    })
    expect(cornerAlpha).toBe(0)
    await page.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front-2.jpg')
    await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 60_000 })
  })

  test('a file that is not a photo gets a clear message', async ({ page }) => {
    await page.goto('/trial-room')
    await page.getByTestId('garment-input').setInputFiles({ name: 'notes.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not really an image') })
    await expect(page.getByRole('alert')).toContainText("isn't a photo we can read")
  })

  test('fit and length sliders and save photo work', async ({ page }) => {
    await page.goto('/trial-room')
    await page.getByRole('button', { name: 'Try the Indigo tee' }).click()
    await expect(page.getByRole('button', { name: 'Indigo tee', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
    await page.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front.jpg')
    await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 60_000 })
    const before = await torsoPixels(page)
    await page.getByRole('slider', { name: /^Fit/ }).fill('1.2')
    await page.getByRole('slider', { name: /^Length/ }).fill('1.25')
    await page.waitForTimeout(400)
    const after = await torsoPixels(page)
    expect(before.some((v, i) => v !== after[i])).toBe(true)
    await expect(page.getByText('Loose')).toBeVisible()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Save photo' }).click()
    expect((await download).suggestedFilename()).toMatch(/^fitverse-trial-\d+\.png$/)
  })
})

test.describe('Body Scan and My Measurements', () => {
  test('a typed height is checked before the camera starts', async ({ page }) => {
    await signUp(page, 'Scan Height', uniqueEmail('height'), 'Height2026')
    await page.goto('/studio/scan')
    await page.getByLabel(/Your height in cm/).fill('500')
    await page.getByRole('button', { name: 'Quick scan: two photos' }).click()
    await expect(page.getByText(/between 90 and 230, or leave it empty/)).toBeVisible()
    await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('Height2026'); await holdToDelete(page)
  })

  test('a real photo with arms close to the body is still measured, and height is estimated', async ({ page }) => {
    await signUp(page, 'Scan Real', uniqueEmail('real'), 'Real2026x')
    await page.goto('/studio/scan')
    // No height typed: it is estimated from the face in the photo.
    await page.getByRole('button', { name: 'Upload photos instead' }).click()
    await page.locator('#front-photo').setInputFiles('e2e/fixtures/person-front.jpg')
    await page.getByRole('button', { name: 'Measure me' }).click()
    await expect(page.getByRole('heading', { name: 'Your measurements' })).toBeVisible({ timeout: 90_000 })
    await expect(page.getByText(/Your height was estimated from the photo as \d+ cm/)).toBeVisible()
    await expect(page.getByText(/arms were close to your body/)).toBeVisible()
    await expect(page.getByText('Check this').first()).toBeVisible()
    // Shirt and pants sizes come with the measurements.
    await expect(page.getByTestId('size-guide')).toContainText('Shirt / T-shirt')
    await expect(page.getByTestId('size-guide')).toContainText('Jeans / Trousers')
    await page.getByRole('radio', { name: "Women's" }).click()
    await expect(page.getByTestId('size-guide')).toContainText('Blouse')
    await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('Real2026x'); await holdToDelete(page)
  })

  test('a successful scan shows, saves and summarises the measurements', async ({ page }) => {
    // The ML model is covered by API tests; here the scan reply is fixed so the UI flow is exact.
    await signUp(page, 'Scan Ok', uniqueEmail('scanok'), 'ScanOk2026')
    await page.route('**/api/v1/measurements/scan', (route) => route.fulfill({
      status: 201, contentType: 'application/json',
      body: JSON.stringify({ profile: { id: 1, source: 'scan', createdAt: new Date().toISOString(),
        values: { height: 172, chest: 94.2, waist: 81.5, hip: 99.1, shoulder: 42.3, sleeve: 59.8, torso: 50.2, inseam: 76.4, outseam: 104.9 },
        confidence: { chest: 'good', waist: 'good', hip: 'low' } }, notes: [] }),
    }))
    await page.goto('/studio/scan')
    await page.getByLabel(/Your height in cm/).fill('172')
    await page.getByRole('button', { name: 'Upload photos instead' }).click()
    await page.locator('#front-photo').setInputFiles('e2e/fixtures/person-front.jpg')
    await page.locator('#side-photo').setInputFiles('e2e/fixtures/person-front-2.jpg')
    await page.getByRole('button', { name: 'Measure me' }).click()
    await expect(page.getByRole('heading', { name: 'Your measurements' })).toBeVisible()
    await expect(page.getByText('94.2')).toBeVisible({ timeout: 3000 })
    await expect(page.getByText('Check this')).toBeVisible() // hips were marked low confidence
    await expect(page.getByText('Your photos have been deleted.')).toBeVisible()
    await page.unroute('**/api/v1/measurements/scan')
    await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('ScanOk2026'); await holdToDelete(page)
  })

  test('when height cannot be estimated, typing it re-measures the same photos', async ({ page }) => {
    await signUp(page, 'Scan Far', uniqueEmail('scanfar'), 'ScanFar2026')
    const heights: (string | null)[] = []
    await page.route('**/api/v1/measurements/scan', async (route) => {
      const body = route.request().postDataBuffer()?.toString('latin1') ?? ''
      const h = body.match(/name="heightCm"\r\n\r\n([^\r]*)/)?.[1] ?? null
      heights.push(h)
      if (!h) {
        return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: {
          code: 'too_far_for_height', message: "You're too far away for us to estimate your height from the photo. Please type your height." } }) })
      }
      return route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ profile: { id: 2, source: 'scan',
        createdAt: new Date().toISOString(), values: { height: Number(h), chest: 96.4, waist: 82.0, hip: 100.3 }, confidence: {} }, notes: [] }) })
    })
    await page.goto('/studio/scan')
    await page.getByRole('button', { name: 'Upload photos instead' }).click()
    await page.locator('#front-photo').setInputFiles('e2e/fixtures/person-front.jpg')
    await page.locator('#side-photo').setInputFiles('e2e/fixtures/person-front-2.jpg')
    await page.getByRole('button', { name: 'Measure me' }).click()

    const retry = page.getByTestId('height-retry')
    await expect(retry).toBeVisible()
    await expect(retry.getByLabel(/Your height in cm/)).toBeFocused()
    // An impossible height is caught before anything is sent.
    await retry.getByLabel(/Your height in cm/).fill('20')
    await retry.getByRole('button', { name: 'Measure with my height' }).click()
    await expect(retry.getByText(/between 90 and 230/i)).toBeVisible()
    expect(heights.length).toBe(1)

    await retry.getByLabel(/Your height in cm/).fill('175')
    await retry.getByRole('button', { name: 'Measure with my height' }).click()
    await expect(page.getByRole('heading', { name: 'Your measurements' })).toBeVisible()
    await expect(page.getByText('96.4')).toBeVisible()
    expect(heights).toEqual([null, '175']) // the same photos, re-sent once with the typed height
    await page.unroute('**/api/v1/measurements/scan')
    await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('ScanFar2026'); await holdToDelete(page)
  })

  test('typing, editing, history and deleting measurements', async ({ page }) => {
    const errors = collectErrors(page)
    await signUp(page, 'Tape User', uniqueEmail('tape'), 'Tape2026x')
    await page.goto('/studio/measurements')
    await page.getByRole('button', { name: /Type them in/ }).click()
    await page.getByLabel('Height').fill('165')
    await page.getByLabel('Chest').fill('300')
    await page.getByRole('button', { name: 'Save measurements' }).click()
    await expect(page.getByText('Chest should be between 50 and 170 cm.')).toBeVisible()
    await page.getByLabel('Chest').fill('91')
    await page.getByLabel('Waist').fill('77')
    await page.getByRole('button', { name: 'Save measurements' }).click()
    await expect(page.getByText('Measurements saved')).toBeVisible()
    await expect(page.getByText('You entered').first()).toBeVisible()

    await page.getByRole('button', { name: 'Edit' }).click()
    await page.getByLabel('Waist').fill('78.5')
    await page.getByRole('button', { name: 'Save measurements' }).click()
    await expect(page.getByRole('heading', { name: 'History' })).toBeVisible()
    await expect(page.locator('table tbody tr')).toHaveCount(2)

    // Studio shows the summary
    await page.goto('/studio')
    await expect(page.getByTestId('summary')).toContainText('78.5')

    await page.goto('/studio/measurements')
    const btn = page.getByRole('button', { name: /Hold to delete measurements/ })
    await btn.scrollIntoViewIfNeeded()
    const box = (await btn.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(2100); await page.mouse.up()
    await expect(page.getByText('No measurements yet.')).toBeVisible({ timeout: 20_000 }) // slower when other suites share the CPU
    expect(errors.filter((e) => !e.includes('422'))).toEqual([]) // the 422 is the deliberate 300 cm entry
    await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('Tape2026x'); await holdToDelete(page)
  })

  test('scan pages are private', async ({ page }) => {
    await page.goto('/studio/scan')
    await expect(page).toHaveURL(/\/signin$/)
    await page.goto('/studio/measurements')
    await expect(page).toHaveURL(/\/signin$/)
  })
})

test('measurement card lists every measurement in cm and inches', async ({ page }) => {
  await signUp(page, 'Card User', uniqueEmail('card'), 'CardUser26')
  await page.goto('/studio/measurements?manual=1')
  for (const [label, v] of [['Height', '170'], ['Neck', '38'], ['Chest', '94'], ['Waist', '80'], ['Hips', '98'], ['Thigh', '56']]) {
    await page.getByLabel(label, { exact: true }).fill(v)
  }
  await page.getByRole('button', { name: 'Save measurements' }).click()
  await expect(page.getByText('Measurements saved')).toBeVisible()
  await page.getByRole('link', { name: /Measurement card/ }).click()
  const card = page.getByTestId('measurement-card')
  await expect(card).toContainText('Card User')
  await expect(card).toContainText('Neck')
  await expect(card).toContainText('38.0')
  await expect(card).toContainText('15.0') // 38 cm in inches
  await expect(card).toContainText('Thigh')
  await expect(card).toContainText('Entered by hand')
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeVisible()
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('CardUser26'); await holdToDelete(page)
})
