import { expect, test } from '@playwright/test'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 9 · the installable app, on the production build (vite preview :5181): a valid manifest,
 * a service worker, My Measurements opening with no connection, and the offline copy gone after
 * signing out.
 */
const APP = 'http://127.0.0.1:5181'
test.describe.configure({ timeout: 120_000 })
test.use({ baseURL: APP, serviceWorkers: 'allow' })

test('installable: manifest, icons and a service worker', async ({ page, request }) => {
  await page.goto('/')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const m = await (await request.get(href!)).json()
  expect(m).toMatchObject({ short_name: 'FitVerse', display: 'standalone', start_url: '/studio', theme_color: '#16120F' })
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
  expect(m.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true)
  for (const i of m.icons) {
    const r = await request.get(i.src)
    expect(r.status(), i.src).toBe(200)
    expect(r.headers()['content-type']).toContain('image/png')
  }
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
  expect(scope).toBe(`${APP}/`)
  // the widget, shops' pages and the API are never swapped for the app
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  const widget = await page.evaluate(async () => (await fetch('/widget.js')).headers.get('content-type'))
  expect(widget).toContain('javascript')
})

test('My Measurements opens with no connection, and signing out forgets the offline copy', async ({ page, context }) => {
  const errors = collectErrors(page)
  await page.goto('/')
  const email = uniqueEmail('offline')
  expect((await page.request.post('/api/v1/auth/signup', { data: { name: 'Meena Iyer', email, password: 'Phase9pass', acceptPrivacy: true } })).status()).toBe(201)
  await page.request.put('/api/v1/measurements', { data: { values: { height: 160, chest: 93, waist: 79, hip: 101 } } })
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.goto('/studio/measurements')                 // now under the service worker: cached as it loads
  await expect(page.getByRole('heading', { name: 'My Measurements' })).toBeVisible()
  await expect(page.getByText('93cm', { exact: true }).first()).toBeVisible()
  expect(await page.evaluate(async () => (await caches.has('fitverse-me')))).toBe(true)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'My Measurements' })).toBeVisible()
  await expect(page.getByText('93cm', { exact: true }).first()).toBeVisible()
  await context.setOffline(false)

  await page.goto('/studio/settings')
  await page.getByRole('button', { name: /^Sign out$/ }).click()
  await expect(page).toHaveURL(/\/signin$/)
  expect(await page.evaluate(async () => (await caches.has('fitverse-me')))).toBe(false)
  expect(errors.filter((e) => !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(e))).toEqual([])
})
