import { expect, test, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 22 · WooCommerce orders: the shop's plugin sends each order's whole state (returns so far
 * and their reasons) whenever it changes. Repeats never double up, a deleted refund is undone, a
 * cancelled order goes, and Brand Hub → Results shows it. The card offers plugin 1.2.
 */
test.describe.configure({ timeout: 180_000 })

const FV = 'http://127.0.0.1:5180'
const isMobile = () => test.info().project.name === 'mobile'

async function owner(browser: Browser) {
  const ctx = await browser.newContext({
    baseURL: FV, acceptDownloads: true,
    ...(isMobile() ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
  })
  const page = await ctx.newPage()
  expect((await page.request.post('/api/v1/auth/signup', { data: { name: 'Woo Owner', email: uniqueEmail('woo22'), password: 'Phase22pass', acceptPrivacy: true } })).status()).toBe(201)
  expect((await page.request.post('/api/v1/brand', { data: { name: `Madurai Weaves ${Date.now() % 100000}`, city: 'Madurai' } })).ok()).toBeTruthy()
  expect((await page.request.post('/api/v1/brand/products', { data: {
    sku: 'KUR-22', name: 'Chettinad cotton kurta', category: 'kurta', fitStyle: 'regular', priceInr: 1499,
    sizes: [{ label: 'M', chest: 104, waist: 98 }, { label: 'L', chest: 110, waist: 104 }] } })).ok()).toBeTruthy()
  const key = (await (await page.request.post('/api/v1/brand/keys', { data: { kind: 'sk', mode: 'test' } })).json()).secret as string
  return { page, key }
}

/** What the plugin sends: the whole order, with returns so far. */
function order(ref: string, returned: number, reason: string | null, state: 'paid' | 'void' = 'paid') {
  if (state === 'void') return { orderId: ref, state, source: 'woocommerce' }
  return { orderId: ref, source: 'woocommerce', state, returnsIncluded: true, checked: { 'KUR-22': 'M' },
    lines: [{ sku: 'KUR-22', size: 'M', qty: 2, price: 1499, returned, returnReason: reason }, { sku: 'KUR-22', size: 'L', qty: 1, price: 1499, returned: 0 }] }
}

test('WooCommerce orders arrive whole: repeats never double, refunds undo, cancelled orders go', async ({ browser }) => {
  const { page, key } = await owner(browser)
  const errors = collectErrors(page)
  const send = async (body: unknown) => {
    const r = await page.request.post('/api/v1/sales', { data: body, headers: { Authorization: `Bearer ${key}` } })
    expect(r.ok(), await r.text()).toBeTruthy()
    return r.json()
  }
  const results = async () => (await (await page.request.get('/api/v1/brand/results')).json()).results

  await send(order('#2201', 0, null))
  for (let i = 0; i < 3; i++) expect((await send(order('#2201', 1, 'बहुत टाइट है'))).returnFits).toEqual(['small', null])   // sent, retried, sent again
  await send(order('#2202', 2, 'too big'))
  let r = await results()
  expect(r.sales.orders).toBe(2)
  expect(r.sales.items).toBe(6)
  expect(r.returns.sizedReturned + r.returns.otherReturned).toBe(3)               // 1 + 2, never 1 × 3
  await send(order('#2202', 0, null))                                             // the shop deleted that refund
  await send(order('#2201', 1, 'बहुत टाइट है', 'void'))                           // and cancelled the other order
  r = await results()
  expect(r.sales.orders).toBe(1)
  expect(r.returns.sizedReturned + r.returns.otherReturned).toBe(0)

  await page.goto('/brand?tab=results')
  const card = page.getByTestId('add-sales')
  await card.getByRole('button', { name: /Add more sales|Add your sales/ }).click()
  await expect(card).toContainText('Send the last 60 days of orders')
  await expect(card).toContainText("sent again if FitVerse can't be reached")
  const link = page.getByTestId('woo-sales-download')
  await link.scrollIntoViewIfNeeded()
  const [dl] = await Promise.all([page.waitForEvent('download'), link.click()])
  expect(dl.suggestedFilename()).toBe('fitverse-woocommerce.zip')
  expect(readFileSync((await dl.path())!).length).toBeGreaterThan(10_000)
  await card.screenshot({ path: test.info().outputPath('woo-card.png') })
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(wide).toBeLessThanOrEqual(0)
  expect(errors).toEqual([])
})
