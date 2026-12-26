import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { holdToDelete, signUp, uniqueEmail } from './helpers'

// Store garments: a store picture of a model in a dress comes back from the cut-out as the dress
// alone, with kind "dress" (tested on the server in test_worn_garment.py). The Trial Room then tells
// the AI picture it's a full-length garment, not a top.

const ai = 'data:image/jpeg;base64,' + readFileSync('e2e/fixtures/ai/front-tee-speck.jpg').toString('base64')

test('a model photo of a dress is tried on as a dress', async ({ page }) => {
  test.setTimeout(300_000)
  await signUp(page, 'Store Dress', uniqueEmail('storedress'), 'StoreDress2026')
  // the real cut-out of the store picture, marked as the server marks a model photo of a dress
  const cut = await (await page.request.post('/api/v1/trial/garment', { headers: { 'X-FitVerse': '1' },
    multipart: { photo: { name: 'g.jpg', mimeType: 'image/jpeg', buffer: readFileSync('e2e/fixtures/store/model-red-dress.jpg') } } })).json()
  expect(cut.worn, 'the server sees the model').toBe(true)
  await page.route('**/api/v1/trial/garment', (r) => r.fulfill({ json: { ...cut, kind: 'dress' } }))
  const sent: string[] = []
  await page.route('**/api/v1/trial/realistic/ready', (r) => r.fulfill({ json: { ready: true } }))
  await page.route('**/api/v1/trial/realistic/jobs', (r) => {
    sent.push(r.request().postDataBuffer()?.toString('latin1') ?? '')
    return r.fulfill({ status: 202, json: { id: 'sd1', position: 0 } })
  })
  await page.route('**/api/v1/trial/realistic/jobs/sd1', (r) => r.fulfill({ json: { status: 'done', position: 0, progress: 1, eta: 0, image: ai } }))
  await page.goto('/trial-room')
  await page.getByTestId('garment-input').setInputFiles('e2e/fixtures/store/model-red-dress.jpg')
  await expect(page.getByRole('button', { name: 'model-red-dress', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 })
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front.jpg')
  await expect.poll(() => sent.length, { timeout: 120_000 }).toBeGreaterThan(0)
  expect(sent[0]).toMatch(/name="category"\r\n\r\ndress\r\n/)
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('StoreDress2026'); await holdToDelete(page)
})
