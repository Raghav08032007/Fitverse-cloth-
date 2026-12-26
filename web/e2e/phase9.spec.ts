import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 9 · Fit ID Everywhere: consent, sizes on a real (other-origin) shop page, the access log,
 * taking access back, the installable app, and the India Size Report.
 */
test.describe.configure({ timeout: 180_000 })
// The stand-in shop is "another site" to Chrome, and Chrome's Local Network Access check blocks a
// site from loading 127.0.0.1. A real shop loads FitVerse from a public address, so tests turn it off.
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } })

const FV = 'http://127.0.0.1:5180'
const SHOP = 'http://localhost:4455'          // a stand-in shop on another origin

async function person(browser: Browser, name: string, mobile = false) {
  const ctx = await browser.newContext({
    baseURL: FV,
    ...(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
  })
  const page = await ctx.newPage()
  const errors = collectErrors(page)
  await page.goto('/')
  const email = uniqueEmail(name.split(' ')[0].toLowerCase())
  const r = await page.request.post('/api/v1/auth/signup', { data: { name, email, password: 'Phase9pass', acceptPrivacy: true } })
  expect(r.status()).toBe(201)
  return Object.assign(page, { email, errors, ctx })
}

async function api(page: Page, method: 'get' | 'post' | 'put' | 'delete', url: string, data?: unknown) {
  const r = await page.request[method](`/api/v1${url}`, data !== undefined ? { data } : undefined)
  expect(r.ok(), `${method} ${url}: ${r.status()} ${await r.text()}`).toBeTruthy()
  return r.status() === 204 ? null : r.json()
}

/** Serve the demo store page from the stand-in shop origin. */
async function serveShop(ctx: BrowserContext) {
  const html = await (await fetch(`${FV}/demo-store.html`)).text()
  await ctx.route(`${SHOP}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }))
}

const isMobile = () => test.info().project.name === 'mobile'

test('Fit ID: say yes once, the shop shows your size on every product; take it back and it stops', async ({ browser }) => {
  // the brand: products, a test key and a Fit ID connection made in Brand Hub
  const owner = await person(browser, 'Brand Owner')
  const tag = Date.now() % 100000
  await api(owner, 'post', '/brand', { name: `Loom House ${tag}`, city: 'Chennai' })
  for (const [sku, m, l] of [['OX-1', 102, 108], ['KU-2', 104, 110]] as const) {
    await api(owner, 'post', '/brand/products', { sku, name: `Product ${sku}`, category: 'shirt', fitStyle: 'regular',
      sizes: [{ label: 'M', chest: m, waist: m - 6 }, { label: 'L', chest: l, waist: l - 6 }] })
  }
  const key = (await api(owner, 'post', '/brand/keys', { kind: 'pk', mode: 'test', domains: [] })).secret
  await owner.goto('/brand?tab=fitid')
  const form = owner.getByTestId('fitid-form')
  await form.getByLabel('Name').fill('Loom House website')
  await form.getByLabel(/Your shop's site/).fill(SHOP)
  await form.getByRole('button', { name: 'Create connection' }).click()
  const clientId = (await owner.getByTestId('fitid-made').locator('code').first().textContent())!.trim()
  expect(clientId).toMatch(/^fvc_[0-9a-f]{24}$/)
  await expect(owner.getByTestId('fitid-clients')).toContainText('0 shoppers connected')

  // the shopper, measured, visits the shop
  const asha = await person(browser, 'Asha Raman', isMobile())
  await api(asha, 'put', '/measurements', { values: { height: 165, chest: 92, waist: 84, hip: 98, shoulder: 40, sleeve: 58 } })
  await serveShop(asha.ctx)
  const shop = await asha.ctx.newPage()
  const shopErrors = collectErrors(shop)
  await shop.goto(`${SHOP}/item?key=${key}&sku=OX-1,KU-2&fitid=${clientId}&fv=${encodeURIComponent(FV)}&autoload=1`)
  const b1 = shop.getByRole('button', { name: /OX-1/ }), b2 = shop.getByRole('button', { name: /KU-2/ })
  await expect(b1).toBeVisible()
  await expect(b1).not.toContainText('Your size')

  // one click: the consent pop-up
  const [popup] = await Promise.all([shop.waitForEvent('popup'), b1.click()])
  await expect(popup.getByTestId('fitid-title')).toContainText(`Loom House ${tag}`)
  await expect(popup.getByTestId('fitid-consent').locator('[data-scope]')).toHaveCount(1)          // size only
  await expect(popup.getByTestId('fitid-consent')).toContainText('Not your measurements')
  await popup.getByRole('button', { name: 'Allow' }).click()
  await popup.waitForEvent('close', { timeout: 15_000 })

  // every product on the shop now shows the size
  await expect(b1).toContainText('Your size: M')
  await expect(b2).toContainText('Your size: M')
  // the shop's storage holds a token, never the measurements
  const stored = await shop.evaluate((c) => localStorage.getItem('fitverse.fitid.' + c), clientId)
  expect(stored).toMatch(/fvat_/)
  expect(stored).not.toMatch(/92|chest/)

  // next visit: no pop-up, sizes straight away
  await shop.reload()
  await expect(shop.getByRole('button', { name: /KU-2/ })).toContainText('Your size: M')

  // the shopper sees the shop and what it read
  await asha.goto('/studio/fit-id')
  await expect(asha.getByTestId('fitid-store')).toContainText(`Loom House ${tag}`)
  await expect(asha.getByTestId('fitid-log')).toContainText('OX-1')
  // the brand sees one connected shopper
  await owner.reload()
  await expect(owner.getByTestId('fitid-clients')).toContainText('1 shopper connected')

  // take it back: the shop loses access at once, even with its saved token
  await asha.getByTestId('fitid-store').getByRole('button', { name: 'Take back access' }).click()
  await asha.getByRole('button', { name: 'Yes, take it back' }).click()
  await expect(asha.getByTestId('no-stores')).toBeVisible()
  await shop.reload()
  await expect(shop.getByRole('button', { name: /OX-1/ })).toBeVisible()
  await shop.waitForTimeout(1500)
  await expect(shop.getByRole('button', { name: /OX-1/ })).not.toContainText('Your size')
  expect(await shop.evaluate((c) => localStorage.getItem('fitverse.fitid.' + c), clientId)).toBeNull()

  expect(shopErrors.filter((e) => !/401|Failed to load resource/.test(e))).toEqual([])
  expect(asha.errors).toEqual([])
})

test('Fit ID consent: signing in on the way keeps the request, and "Not now" shares nothing', async ({ browser }) => {
  const owner = await person(browser, 'Brand Owner')
  await api(owner, 'post', '/brand', { name: `Silk Street ${Date.now() % 100000}`, city: 'Kanchipuram' })
  const c = (await api(owner, 'post', '/brand/fitid', { name: 'Site', origins: [SHOP], scopes: ['size', 'profile'] })).client
  const ctx = await browser.newContext({ baseURL: FV })
  const page = await ctx.newPage()
  const email = uniqueEmail('ravi')
  await page.goto('/')
  await page.request.post('/api/v1/auth/signup', { data: { name: 'Ravi Kumar', email, password: 'Phase9pass', acceptPrivacy: true } })
  await page.request.post('/api/v1/auth/logout')
  const q = new URLSearchParams({ response_type: 'code', client_id: c.clientId, redirect_uri: `${FV}/fitid/done`, scope: 'size profile', state: 'abc',
    code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', code_challenge_method: 'S256' })
  await page.goto(`/fitid/authorize?${q}`)
  await expect(page).toHaveURL(/\/signin$/)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('Phase9pass')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/fitid\/authorize\?/)
  await expect(page.getByTestId('fitid-consent').locator('[data-scope]')).toHaveCount(2)
  await expect(page.getByTestId('fitid-consent')).toContainText("You haven't measured yet")
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page).toHaveURL(/\/fitid\/done\?error=access_denied/)
  await expect(page.getByTestId('fitid-done')).toContainText('nothing was shared')
  expect((await (await page.request.get('/api/v1/me/fitid')).json()).stores).toEqual([])
  // a broken request shows a clear message, not a crash
  await page.goto('/fitid/authorize?client_id=nope')
  await expect(page.getByTestId('fitid-bad')).toBeVisible()
  await ctx.close()
})

test.describe('India Size Report', () => {
  // 240 synthetic people in women/South and 60 in men/West (emails @seed.fitverse.test), replaced each run
  test.beforeAll(() => { execFileSync(resolve('../api/.venv/Scripts/python.exe'), ['seed_size_report.py'], { cwd: resolve('../api'), stdio: 'pipe' }) })

  test('the report shows sizes by region, medians only for big groups, and has a table view', async ({ page }) => {
    const errors = collectErrors(page)
    await page.goto('/size-report')
    const card = page.getByTestId('report-card')
    await expect(card).toContainText("Women's sizes, All India")
    await card.getByRole('button', { name: 'South', exact: true }).click()
    await expect(card).toContainText("Women's sizes, South")
    const bars = page.getByTestId('report-bars').locator('li')
    await expect(bars).toHaveCount(7)                                  // XS to 3XL
    const shares = await bars.evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-share'))))
    expect(Math.abs(shares.reduce((a, b) => a + b, 0) - 100)).toBeLessThan(1)
    await expect(page.getByTestId('report-medians')).toContainText('Typical chest')
    const chest = Number((await page.getByTestId('report-medians').locator('dd').nth(1).textContent())!.replace(/\D/g, ''))
    expect(chest).toBeGreaterThanOrEqual(86)
    expect(chest).toBeLessThanOrEqual(94)                          // seeded around 90 cm
    if (!isMobile()) {
      await bars.first().hover()
      await expect(page.getByRole('tooltip')).toContainText('of women')
    }
    await card.getByRole('button', { name: 'Show as table' }).click()
    await expect(page.getByTestId('report-table').locator('tbody tr')).toHaveCount(7)
    // men: 60 people, enough for sizes, not for medians
    await page.getByRole('tab', { name: "Men's sizes", exact: true }).click()
    await expect(page.getByTestId('report-card')).toContainText("Men's sizes")
    await expect(page.getByTestId('report-medians')).toHaveCount(0)
    await expect(page.getByTestId('report-card')).toContainText('Typical measurements appear once about 200 people')
    expect(errors).toEqual([])
  })

  test('opting in from My Fit ID, and leaving again', async ({ browser }) => {
    const me = await person(browser, 'Divya Menon', isMobile())
    await me.goto('/studio/fit-id#size-report')
    const box = me.getByTestId('size-report-optin')
    await expect(box).toBeVisible()
    await box.getByRole('button', { name: 'South', exact: true }).click()
    await box.getByRole('button', { name: "Women's sizes" }).click()
    await box.getByRole('button', { name: '25-34' }).click()
    await box.getByRole('button', { name: 'Count me in' }).click()
    await expect(me.getByTestId('in-report')).toBeVisible()
    expect((await api(me, 'get', '/me/size-report')).optIn).toMatchObject({ region: 'south', sizesOf: 'women', ageBand: '25-34' })
    await me.getByTestId('leave-report').click()
    await expect(me.getByTestId('in-report')).toHaveCount(0)
    expect((await api(me, 'get', '/me/size-report')).optIn).toBeNull()
    expect(me.errors).toEqual([])
    await me.ctx.close()
  })

  test('Brand Hub shows where a size chart misses', async ({ browser }) => {
    const owner = await person(browser, 'Chart Owner')
    await api(owner, 'post', '/brand', { name: `Narrow Fits ${Date.now() % 100000}`, city: 'Tiruppur' })
    await api(owner, 'post', '/brand/products', { sku: 'NF-1', name: 'Small-only kurti', category: 'kurti', fitStyle: 'regular',
      sizes: [{ label: 'XS', chest: 80, waist: 68, hip: 88 }, { label: 'S', chest: 86, waist: 74, hip: 94 }] })
    await owner.goto('/brand?tab=insights')
    const gaps = owner.getByTestId('chart-gaps')
    await expect(gaps.locator('tr[data-sku="NF-1"]')).toBeVisible()
    const big = Number((await gaps.locator('tr[data-sku="NF-1"] td').nth(2).textContent())!.replace('%', ''))
    expect(big).toBeGreaterThan(40)                                  // most seeded people are bigger than an S
    await expect(gaps).toContainText('Up to 20 different size charts a month (1 used)')
    // 60 men in the report: under the 200 a brand report needs
    await gaps.getByRole('button', { name: "Men's sizes", exact: true }).click()
    await expect(gaps).toContainText('Not enough people in the report yet')
    expect(owner.errors).toEqual([])
    await owner.ctx.close()
  })
})

test('Brand Hub: both plugins download as real zips', async ({ browser }) => {
  const owner = await person(browser, 'Plugin Owner')
  await api(owner, 'post', '/brand', { name: `Zip House ${Date.now() % 100000}`, city: 'Surat' })
  await owner.goto('/brand?tab=fitid')
  for (const [id, name] of [['woo-download', 'fitverse-woocommerce.zip'], ['shopify-download', 'fitverse-shopify.zip']]) {
    const [dl] = await Promise.all([owner.waitForEvent('download'), owner.getByTestId(id).click()])
    expect(dl.suggestedFilename()).toBe(name)
    const bytes = readFileSync((await dl.path())!)
    expect(bytes.subarray(0, 2).toString()).toBe('PK')                // a zip
  }
  await owner.ctx.close()
})

test('Shopify: the app embed and block, as the theme renders them, show the size with Fit ID', async ({ browser }) => {
  const owner = await person(browser, 'Shopify Owner')
  await api(owner, 'post', '/brand', { name: `Kurta Co ${Date.now() % 100000}`, city: 'Jaipur' })
  await api(owner, 'post', '/brand/products', { sku: 'KC-9', name: 'Kurta', category: 'shirt', fitStyle: 'regular',
    sizes: [{ label: 'M', chest: 102, waist: 96 }, { label: 'L', chest: 108, waist: 102 }] })
  const key = (await api(owner, 'post', '/brand/keys', { kind: 'pk', mode: 'test', domains: [] })).secret
  const fitid = (await api(owner, 'post', '/brand/fitid', { name: 'Shopify store', origins: [SHOP] })).client.clientId
  // what blocks/find-my-size.liquid and blocks/fitverse-embed.liquid render for this product and these settings
  const html = `<!doctype html><html><head><title>Kurta – Kurta Co</title></head><body><main><h1>Kurta</h1>
    <div class="fitverse-block" style="margin:12px 0"><button type="button" class="fitverse-find button button--secondary" data-fitverse-product="KC-9">Find my size</button></div></main>
    <script src="${FV}/widget.js" data-key="${key}" data-fitid="${fitid}" defer></script></body></html>`
  const shopper = await person(browser, 'Arjun Shah', isMobile())
  await api(shopper, 'put', '/measurements', { values: { height: 175, chest: 98, waist: 88, hip: 100, shoulder: 44 } })
  await shopper.ctx.route(`${SHOP}/**`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: html }))
  const shop = await shopper.ctx.newPage()
  await shop.goto(`${SHOP}/products/kurta`)
  const btn = shop.getByRole('button', { name: /Find my size/ })
  const [popup] = await Promise.all([shop.waitForEvent('popup'), btn.click()])
  const closed = popup.waitForEvent('close', { timeout: 45_000 })   // pages compile on first use in a long run
  await popup.getByRole('button', { name: 'Allow' }).click()
  await closed.catch(async () => {                                  // a real failure: say what the pop-up said
    throw new Error(`Fit ID pop-up stayed open: ${await popup.getByTestId('fitid-done').textContent({ timeout: 1000 }).catch(() => popup.url())}`)
  })
  await expect(btn).toContainText(/Your size: (S|M|L)$/, { timeout: 15_000 })   // the fit engine's pick for this chart
  await shopper.ctx.close()
  await owner.ctx.close()
})
