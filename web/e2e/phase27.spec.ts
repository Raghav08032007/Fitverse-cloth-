import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 27 · Launch hardening, in the browser: download my data, uploads checked by their first bytes,
 * the admin console's Operations, Realism QA (pass/fail and sign-off) and Analytics, and the security
 * headers on API answers.
 */
test.describe.configure({ timeout: 180_000 })

const API = resolve('../api')
const PY = resolve('../api/.venv/Scripts/python.exe')
const manage = (...args: string[]) => execFileSync(PY, ['manage.py', ...args], { cwd: API, encoding: 'utf8' })

async function signUp(page: Page, prefix: string) {
  await page.goto('/')
  const email = uniqueEmail(prefix)
  expect((await page.request.post('/api/v1/auth/signup', { data: { name: 'Meera Iyer', email, password: 'Phase27pass', acceptPrivacy: true } })).status()).toBe(201)
  return email
}

test('download my data: one file, everything about me, no secrets and no photos', async ({ page }) => {
  const errors = collectErrors(page)
  const email = await signUp(page, 'export27')
  expect((await page.request.put('/api/v1/measurements', { data: { values: { height: 165, chest: 88, waist: 72, hip: 96 } } })).ok()).toBeTruthy()
  await page.goto('/studio/settings')
  const link = page.getByRole('link', { name: /Download my data/ })
  await expect(link).toBeVisible()
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()])
  expect(download.suggestedFilename()).toMatch(/^fitverse-my-data-\d{4}-\d{2}-\d{2}\.json$/)
  const data = JSON.parse(readFileSync(await download.path(), 'utf8'))
  expect(data.account.email).toBe(email)
  expect(data.data.body_profiles[0].chest).toBe(88)
  const text = JSON.stringify(data)
  expect(text).not.toContain('password_hash')
  expect(text).not.toMatch(/data:image|\/9j\/|iVBORw0KGgo/)
  expect(errors).toEqual([])
})

test('a file that is not a picture is refused, whatever its name says', async ({ page }) => {
  await signUp(page, 'upload27')
  const r = await page.request.post('/api/v1/wardrobe/items', {
    headers: { 'X-FitVerse': '1' },
    multipart: { photo: { name: 'kurta.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('%PDF-1.4 not a photo') } },
  })
  expect(r.status()).toBe(422)
  expect((await r.json()).error.code).toBe('bad_image')
  const ok = await page.request.post('/api/v1/wardrobe/items', {
    headers: { 'X-FitVerse': '1' },
    multipart: { photo: { name: 'shirt.jpg', mimeType: 'image/jpeg', buffer: readFileSync(resolve('e2e/fixtures/garment-shirt.jpg')) } },
  })
  expect(ok.status()).toBe(201)
})

test('API answers carry a request id and stay out of shared caches', async ({ page }) => {
  await page.goto('/')
  const r = await page.request.get('/api/v1/auth/session')
  expect(r.headers()['x-request-id']).toMatch(/^[0-9a-f]{16}$/)
  expect(r.headers()['cache-control']).toContain('no-store')
  expect(r.headers()['x-content-type-options']).toBe('nosniff')
})

test('staff: operations, realism checklist with pass/fail and sign-off, analytics', async ({ page }, info) => {
  test.setTimeout(360_000)                 // 13 checks marked one by one; the phone run is the slow one
  const errors = collectErrors(page)
  const email = await signUp(page, 'staff27')
  manage('admin', 'grant', email)
  await page.goto('/admin?tab=ops')
  await expect(page.getByTestId('admin-ops')).toBeVisible()
  await expect(page.getByTestId('ops-dead')).toBeVisible()

  await page.getByRole('tab', { name: 'Realism QA' }).click()
  await expect(page.getByTestId('admin-qa')).toBeVisible()
  await page.getByLabel(/New release/).fill(`e2e-${info.project.name}-${Date.now() % 1e6}`)
  await page.getByTestId('qa-new').click()
  const release = page.getByTestId('qa-release').first()
  await expect(release).toBeVisible()
  const checks = release.getByTestId('qa-check')
  const n = await checks.count()
  expect(n).toBeGreaterThanOrEqual(10)
  await expect(release.getByTestId('qa-sign-off')).toBeDisabled()

  // a fail needs a reason
  await checks.first().getByTestId('qa-fail').click()
  await checks.first().getByRole('button', { name: 'Save fail' }).click()
  await expect(checks.first().getByText(/Say what was wrong|Needed for a fail/)).toBeVisible()
  await checks.first().getByLabel('What was wrong?').fill('Hem floats 2 cm above the hip on the slim sample')
  await checks.first().getByRole('button', { name: 'Save fail' }).click()
  await expect(checks.first()).toHaveAttribute('data-status', 'fail')
  await expect(release.getByTestId('qa-counts')).toContainText('1 failed')

  for (let i = 0; i < n; i++) {
    await checks.nth(i).getByTestId('qa-pass').click()
    await expect(checks.nth(i)).toHaveAttribute('data-status', 'pass')
  }
  await expect(release.getByTestId('qa-counts')).toContainText(`${n} passed · 0 failed · 0 to check`)
  await release.getByTestId('qa-sign-off').click()
  await expect(release.getByTestId('qa-signed')).toContainText(email)

  await page.getByRole('tab', { name: 'Analytics' }).click()
  await expect(page.getByTestId('admin-analytics')).toBeVisible()
  await expect(page.getByTestId('chart-accuracy')).toBeVisible()
  await expect(page.getByTestId('chart-gpu')).toBeVisible()
  await expect(page.getByTestId('brand-analytics')).toBeVisible()
  await page.getByRole('button', { name: 'Show as tables' }).click({ timeout: 15_000 })
  await expect(page.getByRole('columnheader', { name: 'GPU cost' })).toBeVisible()

  // the expected 422 from the empty fail note is the only console error allowed
  expect(errors.filter((e) => !/422/.test(e))).toEqual([])
})
