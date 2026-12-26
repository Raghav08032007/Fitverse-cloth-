import { expect, test, type Browser, type Page } from '@playwright/test'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 20 · Shopify connection: a brand owner connects their Shopify shop from Brand Hub → Results,
 * approves FitVerse on (pretend) Shopify, and orders, refunds, returns and cancellations then arrive
 * by themselves as signed webhooks. "Bring in the last 60 days" reads the shop's past orders.
 */
test.describe.configure({ timeout: 240_000 })

const FV = 'http://127.0.0.1:5180'
const isMobile = () => test.info().project.name === 'mobile'

async function person(browser: Browser, name: string) {
  const ctx = await browser.newContext({
    baseURL: FV,
    ...(isMobile() ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
  })
  const page = await ctx.newPage()
  const r = await page.request.post('/api/v1/auth/signup', { data: { name, email: uniqueEmail(name.split(' ')[0].toLowerCase()), password: 'Phase20pass', acceptPrivacy: true } })
  expect(r.status()).toBe(201)
  return page
}

async function api(page: Page, method: 'get' | 'post', url: string, data?: unknown) {
  const r = await page.request[method](`/api/v1${url}`, data !== undefined ? { data } : {})
  expect(r.ok(), `${method} ${url}: ${r.status()} ${await r.text()}`).toBeTruthy()
  return r.json()
}

const KURTA = {
  sku: 'KUR-20', name: 'Kalamkari cotton kurta', category: 'kurta', fitStyle: 'regular', priceInr: 1799,
  sizes: [
    { label: 'S', chest: 98, waist: 92, hip: 100, shoulder: 40, sleeve: 58 },
    { label: 'M', chest: 104, waist: 98, hip: 106, shoulder: 42, sleeve: 59.5 },
    { label: 'L', chest: 110, waist: 104, hip: 112, shoulder: 44, sleeve: 61 },
  ],
}

async function sales(page: Page) {
  return (await api(page, 'get', '/brand/results')).results.sales as { orders: number; items: number; sizedItems: number }
}

async function sim(page: Page, id: string, expectText: RegExp) {
  const b = page.getByTestId(`shopify-sim-${id}`)
  await b.scrollIntoViewIfNeeded()
  const done = page.waitForResponse((r) => r.url().includes('/dev/shopify/event') && r.request().method() === 'POST')
  await b.click()
  const r = await done
  expect(r.status(), await r.text()).toBe(200)
  await expect(page.getByText(expectText).first()).toBeVisible()
}

test('a brand connects Shopify and its orders, refunds and returns arrive by themselves', async ({ browser }) => {
  const owner = await person(browser, 'Meena Owner')
  const errors = collectErrors(owner)
  await api(owner, 'post', '/brand', { name: `Kalamkari House ${test.info().project.name} ${Date.now() % 1e5}`, city: 'Machilipatnam' })
  await api(owner, 'post', '/brand/products', KURTA)
  const shop = `kalamkari-${test.info().project.name}-${Date.now().toString(36)}`

  await owner.goto('/brand?tab=results')
  await expect(owner.getByTestId('result-tiles')).toBeVisible()
  // before the card has scrolled into view (and played its entrance), the page must already fit the phone
  expect(await owner.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  const card = owner.getByTestId('shopify-card')
  await card.scrollIntoViewIfNeeded()
  await expect(card.getByText('Shopify connection')).toBeVisible()

  // a wrong address is caught before going anywhere
  await owner.getByTestId('shopify-shop-input').fill('my shop.com')
  await owner.getByTestId('shopify-connect').click()
  await expect(owner.getByRole('alert').filter({ hasText: 'myshopify.com' })).toBeVisible()

  // Connect → Shopify's approval page (pretend) → back to Brand Hub, connected
  await owner.getByTestId('shopify-shop-input').fill(shop)
  await owner.getByTestId('shopify-connect').click()
  await owner.waitForURL(/\/dev\/shopify\/authorize/)
  await expect(owner.getByTestId('dev-shopify-shop')).toHaveText(`${shop}.myshopify.com`)
  await expect(owner.getByText('Read orders and refunds')).toBeVisible()
  await expect(owner.getByText('Read returns and their reasons')).toBeVisible()
  await owner.getByTestId('dev-shopify-allow').click()
  await owner.waitForURL(/\/brand\?tab=results/)
  await expect(owner.getByText('Shopify connected.').first()).toBeVisible()
  await expect(owner).not.toHaveURL(/shopify=/)                                       // the result is shown once, then tidied away
  await expect(owner.getByTestId('shopify-shop')).toHaveText(`${shop}.myshopify.com`)
  await expect(owner.getByTestId('shopify-orders')).toHaveText('0')

  // orders arrive: one after a size check, one without
  await sim(owner, 'order-sized', /orders\/create: saved/)
  await expect(owner.getByTestId('shopify-orders')).toHaveText('1')
  await sim(owner, 'order-plain', /orders\/create: saved/)
  await expect(owner.getByTestId('shopify-orders')).toHaveText('2')
  expect(await sales(owner)).toMatchObject({ orders: 2, items: 2, sizedItems: 1 })
  await expect(owner.getByTestId('tile-sized')).toHaveText('50%')

  // the last order is refunded, then returned as too small: counted once, with the reason
  await sim(owner, 'refund', /refunds\/create: saved/)
  await sim(owner, 'return-small', /returns\/approve: saved/)
  const learn = await api(owner, 'get', '/brand/results')
  expect(learn.results.returns).toBeTruthy()

  // the shop cancels it: it leaves the figures
  await sim(owner, 'cancel', /orders\/cancelled: cancelled/)
  expect(await sales(owner)).toMatchObject({ orders: 1, items: 1, sizedItems: 1 })

  // the last 60 days: both orders read again, the cancelled one left out, nothing counted twice
  await owner.getByTestId('shopify-sync').click()
  await expect(owner.getByTestId('shopify-sync-result')).toContainText('2 orders')
  await expect(owner.getByTestId('shopify-sync-result')).toContainText('1 cancelled one left out')
  expect(await sales(owner)).toMatchObject({ orders: 1, items: 1, sizedItems: 1 })

  // a message that isn't from Shopify is refused
  const forged = await owner.request.post('/api/v1/shopify/webhooks', {
    data: JSON.stringify({ id: 1 }),
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Topic': 'orders/create', 'X-Shopify-Shop-Domain': `${shop}.myshopify.com`,
      'X-Shopify-Webhook-Id': 'forged-1', 'X-Shopify-Hmac-Sha256': 'bm90LXNpZ25lZA==' },
  })
  expect(forged.status()).toBe(401)

  // disconnect: the sales already in stay
  await owner.getByTestId('shopify-disconnect').click()
  await expect(owner.getByTestId('shopify-connect-form')).toBeVisible()
  expect(await sales(owner)).toMatchObject({ orders: 1 })

  // nothing on the page should overflow a phone
  const wide = await owner.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(wide).toBeLessThanOrEqual(1)
  expect(errors.filter((e) => !/favicon|ResizeObserver|status of 422/.test(e))).toEqual([])
})
