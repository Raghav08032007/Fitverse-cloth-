import { expect, test, type Browser, type Page } from '@playwright/test'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 24 · Real-shop trial kit: Brand Hub → Results shows whether the WooCommerce shop is really
 * sending orders (steps before it does; then the check, orders arriving, refusals with the reason,
 * an old plugin, a test key), and the step-by-step guide a brand can send to its web developer.
 */
test.describe.configure({ timeout: 180_000 })

const FV = 'http://127.0.0.1:5180'
const isMobile = () => test.info().project.name === 'mobile'

async function owner(browser: Browser) {
  const ctx = await browser.newContext({
    baseURL: FV,
    ...(isMobile() ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
  })
  const page = await ctx.newPage()
  expect((await page.request.post('/api/v1/auth/signup', { data: { name: 'Feed Owner', email: uniqueEmail('feed24'), password: 'Phase24pass', acceptPrivacy: true } })).status()).toBe(201)
  expect((await page.request.post('/api/v1/brand', { data: { name: `Kanchi Weaves ${Date.now() % 100000}`, city: 'Kanchipuram' } })).ok()).toBeTruthy()
  expect((await page.request.post('/api/v1/brand/products', { data: {
    sku: 'KAN-24', name: 'Kanchi silk kurta', category: 'kurta', fitStyle: 'regular', priceInr: 2499,
    sizes: [{ label: 'M', chest: 104, waist: 98 }, { label: 'L', chest: 110, waist: 104 }] } })).ok()).toBeTruthy()
  const key = (await (await page.request.post('/api/v1/brand/keys', { data: { kind: 'sk', mode: 'test' } })).json()).secret as string
  return { page, key }
}

/** A call as the shop's plugin makes it. */
async function plugin(page: Page, key: string, path: string, body: unknown, version = '1.2.0') {
  return page.request.post(`/api/v1${path}`, { data: body, headers: {
    Authorization: `Bearer ${key}`, 'User-Agent': `FitVerse-WooCommerce/${version}`, 'X-FitVerse-Site': 'https://www.kanchiweaves.in/' } })
}

const order = (ref: string, size = 'M') => ({ orderId: ref, source: 'woocommerce', state: 'paid', returnsIncluded: true,
  lines: [{ sku: 'KAN-24', size, qty: 1, price: 2499, returned: 0 }] })

async function card(page: Page) {
  await page.goto('/brand?tab=results')
  const c = page.getByTestId('shop-feed')
  await c.scrollIntoViewIfNeeded()
  return c
}

test('Brand Hub shows whether the WooCommerce shop is sending orders', async ({ browser }) => {
  const { page, key } = await owner(browser)
  const errors = collectErrors(page)

  let c = await card(page)
  await expect(c.getByTestId('feed-status')).toHaveAttribute('data-status', 'none')
  await expect(c.getByTestId('feed-steps')).toContainText('Check connection')
  await c.screenshot({ path: test.info().outputPath('feed-none.png') })

  expect((await plugin(page, key, '/sales/ping', {})).ok()).toBeTruthy()          // "Check connection" in the shop
  c = await card(page)
  await expect(c.getByTestId('feed-status')).toHaveAttribute('data-status', 'checked')
  await expect(c).toContainText('www.kanchiweaves.in')
  await expect(c.getByTestId('feed-last-order')).toContainText('checked')
  await expect(c.locator('[data-warning="test_key"]')).toBeVisible()

  expect((await plugin(page, key, '/sales', order('5001'))).ok()).toBeTruthy()
  expect((await plugin(page, key, '/sales', order('5002', 'L'))).ok()).toBeTruthy()
  c = await card(page)
  await expect(c.getByTestId('feed-status')).toHaveAttribute('data-status', 'arriving')
  await expect(c.getByTestId('feed-last-order')).toContainText('#5002')
  await expect(c.getByTestId('feed-orders')).toContainText('2')
  await expect(c.getByTestId('feed-plugin')).toContainText('newest')
  await c.screenshot({ path: test.info().outputPath('feed-arriving.png') })

  expect((await plugin(page, key, '/sales', order('5003', 'M<x>'))).status()).toBe(422)   // a size FitVerse can't read
  expect((await plugin(page, key, '/sales', order('5004'), '1.1.0')).ok()).toBeTruthy()  // and an old plugin...
  expect((await plugin(page, key, '/sales', order('5005', 'XL!'), '1.1.0')).status()).toBe(422)
  c = await card(page)
  await expect(c.getByTestId('feed-status')).toHaveAttribute('data-status', 'failing')
  await expect(c.locator('[data-warning="failing"]')).toContainText('Please check the highlighted fields.')
  await expect(c.locator('[data-warning="old_plugin"]')).toContainText('1.1.0')
  await expect(c.locator('[data-warning="old_plugin"]').getByTestId('feed-download')).toHaveAttribute('href', '/plugins/fitverse-woocommerce.zip')
  await c.screenshot({ path: test.info().outputPath('feed-failing.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)

  await c.getByTestId('feed-guide').click()
  await expect(page).toHaveURL(/\/guides\/woocommerce$/)
  const guide = page.getByTestId('woo-guide')
  await expect(guide).toContainText('Check connection')
  await expect(guide).toContainText('Never names, addresses, emails or phone numbers.')
  await expect(page.getByTestId('guide-download')).toHaveAttribute('href', '/plugins/fitverse-woocommerce.zip')
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: test.info().outputPath('guide.png'), fullPage: false })
  expect(errors.filter((e) => !/status of 422/.test(e))).toEqual([])
})

test('the guide is public: a brand can send it to its web developer', async ({ page }) => {
  await page.goto('/guides/woocommerce')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Send your shop')
  await expect(page.getByTestId('woo-guide')).toContainText('Upload Plugin')
})
