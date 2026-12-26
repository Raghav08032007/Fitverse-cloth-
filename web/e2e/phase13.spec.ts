import { expect, test, type Browser, type Page } from '@playwright/test'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 13 · Brand results: a shopper checks their size through the widget on a shop's own site,
 * the widget remembers it, the shop reports the order with it, and the brand sees the month in
 * Brand Hub → Results (tiles, returns, sizes missing, trend), adds a Shopify export, and sets the email.
 */
test.describe.configure({ timeout: 240_000 })
// the stand-in shop is served by the test itself, which Chrome treats as a public site reaching a
// loopback address; a real shop on the internet loads widget.js from a public FitVerse address
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } })

const FV = 'http://127.0.0.1:5180'
const SHOP = 'http://localhost:4457'
const isMobile = () => test.info().project.name === 'mobile'

async function person(browser: Browser, name: string, body?: Record<string, number>) {
  const ctx = await browser.newContext({
    baseURL: FV,
    ...(isMobile() ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
  })
  const page = await ctx.newPage()
  // no page visit here: the API calls need none, and the 3D home page is slow to load under trace recording
  const r = await page.request.post('/api/v1/auth/signup', { data: { name, email: uniqueEmail(name.split(' ')[0].toLowerCase()), password: 'Phase13pass', acceptPrivacy: true } })
  expect(r.status()).toBe(201)
  if (body) await api(page, 'put', '/measurements', { values: body })
  return Object.assign(page, { ctx })
}

async function api(page: Page, method: 'get' | 'post' | 'put', url: string, data?: unknown, headers?: Record<string, string>) {
  const r = await page.request[method](`/api/v1${url}`, { ...(data !== undefined ? { data } : {}), ...(headers ? { headers } : {}) })
  expect(r.ok(), `${method} ${url}: ${r.status()} ${await r.text()}`).toBeTruthy()
  return r.json()
}

const KURTA = {
  sku: 'KUR-13', name: 'Indigo block-print kurta', category: 'kurta', fitStyle: 'regular', priceInr: 1499,
  sizes: [
    { label: 'S', chest: 98, waist: 92, hip: 100, shoulder: 40, sleeve: 58 },
    { label: 'M', chest: 104, waist: 98, hip: 106, shoulder: 42, sleeve: 59.5 },
    { label: 'L', chest: 110, waist: 104, hip: 112, shoulder: 44, sleeve: 61 },
  ],
}
const BODY_M = { height: 170, chest: 92, waist: 86, hip: 94, shoulder: 42, sleeve: 59.5 }
const BODY_BIG = { height: 178, chest: 124, waist: 118, hip: 126, shoulder: 47, sleeve: 62 }

test('a size checked on the shop\'s own site follows the order into Brand Hub → Results', async ({ browser }) => {
  // the brand: a product, a publishable key for its site and a secret key for its server
  const owner = await person(browser, 'Kavya Owner')
  const errors = collectErrors(owner)
  const brand = (await api(owner, 'post', '/brand', { name: `Kaveri Results ${test.info().project.name} ${Date.now() % 1e5}`, city: 'Erode' })).brand
  await api(owner, 'post', '/brand/products', KURTA)
  const pk = (await api(owner, 'post', '/brand/keys', { kind: 'pk', mode: 'test', domains: [] })).secret
  const sk = (await api(owner, 'post', '/brand/keys', { kind: 'sk', mode: 'test' })).secret

  // a shopper on the shop's site: Find my size → FitVerse pop-up → the size comes back and is remembered
  const shopper = await person(browser, 'Ravi Shopper', BODY_M)
  const html = `<!doctype html><html><head><title>Kurta</title></head><body><h1>Kurta</h1>
    <button type="button" data-fitverse-product="${KURTA.sku}">Find my size</button>
    <script src="${FV}/widget.js" data-key="${pk}" defer></script></body></html>`
  await shopper.ctx.route(`${SHOP}/**`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: html }))
  const shop = await shopper.ctx.newPage()
  await shop.goto(`${SHOP}/products/kurta`)
  await shop.waitForFunction(() => 'FitVerse' in window)                                // the widget has bound the button
  const btn = shop.getByRole('button', { name: /Find my size/ })
  const [popup] = await Promise.all([shop.waitForEvent('popup'), btn.click()])
  const calls: string[] = []
  popup.on('response', (r) => { if (r.url().includes('/api/')) calls.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`) })
  await expect(btn).toContainText(/Your size: (S|M|L)/, { timeout: 30_000 }).catch(async (e) => {
    throw new Error(`${e.message}\npop-up: ${popup.url()}\n${(await popup.locator('main').innerText().catch(() => '')).slice(0, 400)}\nAPI: ${calls.join(', ')}`)
  })
  await popup.close()
  const sized = await shop.evaluate(() => (window as unknown as { FitVerse: { sizedItems: () => Record<string, string> } }).FitVerse.sizedItems())
  const size = Object.values(sized)[0]
  expect(Object.keys(sized)).toEqual([KURTA.sku])
  const cookie = (await shopper.ctx.cookies(SHOP)).find((c) => c.name === 'fv_sized')
  expect(decodeURIComponent(cookie!.value)).toBe(`${KURTA.sku}:${size}`)              // for the shop's own server
  expect(JSON.stringify(sized)).not.toMatch(/chest|waist|92|86/)                       // a size, never measurements

  // a shopper whose body is bigger than the chart: "sizes missing"
  for (let i = 0; i < 2; i++) {
    const big = await person(browser, `Big Shopper${i}`, BODY_BIG)
    await api(big, 'post', `/p/${brand.slug}/${KURTA.sku}/fit`, {})
    await big.ctx.close()
  }

  // the shop's server reports orders with its secret key: the checked order and some others
  const key = { Authorization: `Bearer ${sk}` }
  await api(owner, 'post', '/sales', { orderId: 'R-1', lines: [{ sku: KURTA.sku, size, qty: 1, price: 1499 }], checked: sized }, key)
  for (let i = 2; i <= 4; i++) await api(owner, 'post', '/sales', { orderId: `R-${i}`, lines: [{ sku: KURTA.sku, size: 'L', qty: 1, price: 1499 }] }, key)
  await api(owner, 'post', '/returns', { sku: KURTA.sku, size: 'L', orderId: 'R-2', reason: 'too loose' }, key)

  // Brand Hub → Results
  await owner.goto('/brand?tab=results')
  const results = owner.getByTestId('results')
  await expect(owner.getByTestId('tile-checks')).toHaveText('3')
  await expect(owner.getByTestId('tile-sized')).toHaveText('25%')                       // 1 of 4 items
  await expect(owner.getByTestId('tile-found')).toHaveText('33%')                       // 1 of 3 checks found a fit
  await expect(results.getByText('This month, so far', { exact: true })).toBeVisible()
  await expect(owner.getByTestId('returns-verdict')).toContainText('Not enough orders to compare yet')
  await expect(owner.getByTestId('outcomes')).toContainText('No size fits')
  await expect(owner.getByTestId('missing')).toContainText(`2 shoppers needed bigger than L`)

  // a Shopify order export adds more orders
  const csv = ['Name,Financial Status,Created at,Lineitem quantity,Lineitem name,Lineitem price,Lineitem sku,Note Attributes',
    `#9001,paid,${new Date().toISOString().slice(0, 10)} 10:00:00 +0530,1,${KURTA.name} - M,1499.00,${KURTA.sku}-M,_fitverse: ${KURTA.sku}:M`,
    `#9002,refunded,${new Date().toISOString().slice(0, 10)} 11:00:00 +0530,1,${KURTA.name} - S,1499.00,${KURTA.sku}-S,`].join('\n')
  const add = owner.getByTestId('add-sales')
  await add.scrollIntoViewIfNeeded()
  const opener = add.getByRole('button', { name: /Add more sales/ })                    // folded once sales exist
  await expect(opener).toHaveAttribute('aria-expanded', 'false')
  await opener.click()
  await expect(add).toContainText('Orders → Export → CSV')
  await owner.getByTestId('sales-file').setInputFiles({ name: 'orders_export.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(owner.getByTestId('import-result')).toContainText('2 orders')
  await expect(owner.getByTestId('import-result')).toContainText('Shopify export')
  await expect(owner.getByTestId('tile-sized')).toHaveText('33%')                       // 2 of 6 items now

  // trend as a table, the return cost, and the monthly email switch
  const trend = owner.getByTestId('trend')
  await trend.getByRole('button', { name: 'Show table' }).click()
  await expect(trend.getByRole('table')).toContainText('33%')
  await owner.getByLabel(/One return costs you about/).fill('220')
  await owner.getByLabel(/One return costs you about/).press('Enter')
  await expect.poll(async () => (await api(owner, 'get', '/brand/results')).settings.returnCostInr).toBe(220)
  const email = owner.getByTestId('monthly-email')
  await expect(email).toHaveAttribute('aria-checked', 'true')
  await email.click()
  await expect(email).toHaveAttribute('aria-checked', 'false')
  await email.click()
  await expect(email).toHaveAttribute('aria-checked', 'true')

  const overflow = await owner.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBe(0)
  await owner.getByTestId('results').scrollIntoViewIfNeeded()
  await owner.screenshot({ path: `test-results/phase13-results-${test.info().project.name}.png`, fullPage: !isMobile(), timeout: 30_000 })
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  await shopper.ctx.close()
  await owner.ctx.close()
})

test('with enough orders, Results shows returns avoided with a range and money saved', async ({ browser }) => {
  test.skip(isMobile(), 'the numbers are the same on a phone; the page is checked on phones above')
  const owner = await person(browser, 'Lakshmi Owner')
  await api(owner, 'post', '/brand', { name: `Lakshmi Silks ${Date.now() % 1e5}`, city: 'Kanchipuram' })
  await api(owner, 'post', '/brand/products', KURTA)
  const sk = (await api(owner, 'post', '/brand/keys', { kind: 'sk', mode: 'test' })).secret
  const key = { Authorization: `Bearer ${sk}` }
  // 30 orders of 2 from shoppers who checked (60 items, 3 returned: 5%), 30 from others (60 items, 15 returned: 25%)
  for (let i = 0; i < 60; i++) {
    const lines = [{ sku: KURTA.sku, size: 'M', qty: 2, price: 1499, ...(i < 30 ? { checkedSize: 'M' } : {}) }]
    await api(owner, 'post', '/sales', { orderId: `B-${i}`, lines }, key)
  }
  for (let i = 0; i < 3; i++) await api(owner, 'post', '/returns', { sku: KURTA.sku, size: 'M', orderId: `B-${i}` }, key)
  for (let i = 30; i < 45; i++) await api(owner, 'post', '/returns', { sku: KURTA.sku, size: 'M', orderId: `B-${i}` }, key)
  await owner.goto('/brand?tab=results')
  await expect(owner.getByTestId('tile-avoided')).toHaveText('12')                      // (25% − 5%) × 60 sized items
  await expect(owner.getByTestId('returns-verdict')).toContainText('₹1,800 saved')       // 12 × ₹150
  await expect(owner.getByTestId('returns-verdict')).toContainText('returns avoided')
  await expect(owner.getByTestId('returns-verdict')).toContainText('saved')
  await owner.screenshot({ path: 'test-results/phase13-returns-avoided.png', fullPage: true })
  await owner.ctx.close()
})
