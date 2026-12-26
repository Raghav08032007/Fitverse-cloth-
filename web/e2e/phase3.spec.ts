import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { holdToDelete, signUp, uniqueEmail } from './helpers'

const PIXEL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA='

test('a photo gets its AI picture by itself: queue, progress, then the picture on the stage', async ({ page }) => {
  test.setTimeout(180_000)
  await signUp(page, 'Ai User', uniqueEmail('ai'), 'AiUser2026')
  // The GPU is exercised in eval_phase3.py; here its replies are fixed so the UI flow is exact.
  let polls = 0, starts = 0
  await page.route('**/api/v1/trial/realistic/jobs', (r) => { starts++; return r.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ id: 'j1', position: 2 }) }) })
  await page.route('**/api/v1/trial/realistic/ready', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ready":true}' }))
  await page.route('**/api/v1/trial/realistic/jobs/j1', (r) => {
    polls++
    const body = polls === 1 ? { status: 'queued', position: 2, progress: 0, eta: 140 }
      : polls === 2 ? { status: 'running', position: 0, progress: 0.55, eta: 40 }
      : { status: 'done', position: 0, progress: 1, eta: 0, image: PIXEL }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto('/trial-room')
  await page.getByRole('button', { name: 'Try the Indigo tee' }).click()
  await expect(page.getByRole('button', { name: 'Indigo tee', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front.jpg')
  await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 60_000 })
  // no button pressed
  await expect(page.getByText(/In the queue: 1 ahead of you/)).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('progressbar', { name: 'Realistic try-on progress' })).toHaveAttribute('aria-valuenow', '55', { timeout: 10_000 })
  const pic = page.getByRole('img', { name: /Photo-realistic picture of you wearing the Indigo tee/ })
  await expect(pic).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('stage').getByTestId('stage-ai')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Save' })).toHaveAttribute('download', /fitverse-realistic-\d+\.jpg/)
  // Realistic / Live
  await page.getByRole('radio', { name: 'Live' }).click()
  await expect(pic).toBeHidden()
  await page.getByRole('radio', { name: 'Realistic' }).click()
  await expect(pic).toBeVisible()
  // another garment: its own picture (none yet); back again: shown at once, not made again
  await page.getByRole('button', { name: 'Try the Polka dress' }).click()
  await expect(page.getByRole('button', { name: 'Polka dress', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
  await expect(pic).toBeHidden()
  await expect(page.getByTestId('stage-ai')).toBeHidden()
  await page.getByRole('button', { name: 'Indigo tee', exact: true }).click()
  await expect(pic).toBeVisible({ timeout: 10_000 })
  const madeForTee = starts
  await page.waitForTimeout(3000)
  expect(starts, 'the tee’s picture is not made twice').toBe(madeForTee)
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('AiUser2026'); await holdToDelete(page)
})

test('with the engine off, no AI picture starts by itself and no error shows', async ({ page }) => {
  test.setTimeout(120_000)
  await signUp(page, 'Ai Off', uniqueEmail('aioff'), 'AiOff2026')
  let starts = 0
  await page.route('**/api/v1/trial/realistic/jobs', (r) => { starts++; return r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":{"code":"tryon_offline","message":"off"}}' }) })
  await page.route('**/api/v1/trial/realistic/ready', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ready":false}' }))
  await page.goto('/trial-room')
  await page.getByRole('button', { name: 'Try the Indigo tee' }).click()
  await expect(page.getByRole('button', { name: 'Indigo tee', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front.jpg')
  await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 60_000 })
  await page.waitForTimeout(5000)
  expect(starts, 'nothing sent to an engine that is off').toBe(0)
  await expect(page.getByTestId('stage-ai-busy')).toHaveCount(0)
  await expect(page.getByText('off', { exact: true })).toHaveCount(0)
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('AiOff2026'); await holdToDelete(page)
})

test('with Auto off, the AI picture waits for the button', async ({ page }) => {
  test.setTimeout(180_000)
  await signUp(page, 'Ai Manual', uniqueEmail('aim'), 'AiManual2026')
  let starts = 0
  await page.route('**/api/v1/trial/realistic/jobs', (r) => { starts++; return r.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ id: 'j2', position: 1 }) }) })
  await page.route('**/api/v1/trial/realistic/jobs/j2', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'done', position: 0, progress: 1, eta: 0, image: PIXEL }) }))
  await page.goto('/trial-room')
  await page.getByRole('button', { name: 'Try the Indigo tee' }).click()
  await expect(page.getByRole('button', { name: 'Indigo tee', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front.jpg')
  await page.getByRole('checkbox', { name: /Auto/ }).uncheck()
  await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 60_000 })
  await page.getByRole('radio', { name: 'Best quality' }).click()
  await expect(page.getByText('About 1½ minutes', { exact: false })).toBeVisible()
  await page.waitForTimeout(3500)
  expect(starts, 'nothing started by itself').toBe(0)
  await page.getByRole('button', { name: /Make it photo-realistic/ }).click()
  await expect(page.getByRole('img', { name: /Photo-realistic picture of you wearing the Indigo tee/ })).toBeVisible({ timeout: 15_000 })
  expect(starts).toBe(1)
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('AiManual2026'); await holdToDelete(page)
})

test('AI try-on asks visitors to sign in', async ({ page }) => {
  await page.goto('/trial-room')
  await page.getByRole('button', { name: 'Try the Indigo tee' }).click()
  await expect(page.getByRole('button', { name: 'Indigo tee', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front.jpg')
  await expect(page.getByText('Sign in to make a photo-realistic picture with AI.')).toBeVisible({ timeout: 60_000 })
})

test('Lens refuses private-network links with a clear message', async ({ page }) => {
  await page.goto('/trial-room')
  await page.getByLabel('Or paste a product link from any store').fill('http://127.0.0.1:5100/api/v1/health')
  await page.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByRole('alert').filter({ hasText: /port|private network/ })).toBeVisible()
  await page.getByLabel('Or paste a product link from any store').fill('http://localhost/shirt.jpg')
  await page.getByRole('button', { name: 'Add' }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'private network' })).toBeVisible()
})

test('a link from the Lens extension opens in the Trial Room', async ({ page }) => {
  await page.goto('/trial-room?image=' + encodeURIComponent('http://10.0.0.7/kurta.jpg'))
  await expect(page.getByRole('alert').filter({ hasText: 'private network' })).toBeVisible({ timeout: 20_000 })
})

test('Lens page offers the extension, which asks for minimal permissions', async ({ page, request }) => {
  await page.goto('/lens')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('any')
  const href = await page.getByRole('link', { name: 'Download FitVerse Lens' }).getAttribute('href')
  const zip = await request.get(href!)
  expect(zip.status()).toBe(200)
  expect((await zip.body()).subarray(0, 2).toString()).toBe('PK')
  const manifest = JSON.parse(readFileSync('lens-extension/manifest.json', 'utf8'))
  expect(manifest.manifest_version).toBe(3)
  // Lens 1.1 (Phase 21): nothing on other sites at install. Store access is optional, asked for by a
  // click in the Lens window; the only script it runs by itself is on FitVerse's own pages.
  expect(manifest.permissions.sort()).toEqual(['activeTab', 'contextMenus', 'scripting', 'storage'])
  expect(manifest.host_permissions).toBeUndefined()
  expect(manifest.optional_host_permissions).toEqual(['https://*/*', 'http://*/*'])
  for (const cs of manifest.content_scripts) for (const m of cs.matches) expect(m).toMatch(/^(https:\/\/(www\.)?fitverse\.in|http:\/\/(127\.0\.0\.1|localhost):518[01])\/\*$/)
})
