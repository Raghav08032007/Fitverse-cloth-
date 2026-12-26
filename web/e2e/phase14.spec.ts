import { expect, test, type Browser, type Page } from '@playwright/test'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 14 · Size advice learns: a brand's kurtas keep coming back "too tight", FitVerse learns they
 * run small, the brand sees it in Results (and can turn it off), and a borderline shopper is now
 * offered the bigger size with a note. Then the Size Translator: a shopper with no measurements
 * finds their size from a size they wear in another brand, and keeps a list of their sizes.
 */
test.describe.configure({ timeout: 240_000 })

const isMobile = () => test.info().project.name === 'mobile'
const tag = () => `${test.info().project.name} ${Date.now() % 1e6}`

async function person(browser: Browser, name: string, body?: Record<string, number>) {
  const ctx = await browser.newContext({
    baseURL: 'http://127.0.0.1:5180',
    ...(isMobile() ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
  })
  const page = await ctx.newPage()
  const r = await page.request.post('/api/v1/auth/signup', { data: { name, email: uniqueEmail(name.split(' ')[0].toLowerCase()), password: 'Phase14pass', acceptPrivacy: true } })
  expect(r.status()).toBe(201)
  if (body) await api(page, 'put', '/measurements', { values: body })
  return Object.assign(page, { ctx })
}

async function api(page: Page, method: 'get' | 'post' | 'put', url: string, data?: unknown, headers?: Record<string, string>) {
  const r = await page.request[method](`/api/v1${url}`, { ...(data !== undefined ? { data } : {}), ...(headers ? { headers } : {}) })
  expect(r.ok(), `${method} ${url}: ${r.status()} ${await r.text()}`).toBeTruthy()
  return r.json()
}

const sizes = (base: number) => ['S', 'M', 'L'].map((label, i) => ({ label, chest: base + 6 * i, waist: base - 6 + 6 * i, hip: base + 2 + 6 * i, shoulder: 40 + 2 * i, sleeve: 58 + 1.5 * i }))
const KURTA = { sku: 'KUR-14', name: 'Saffron cotton kurta', category: 'kurta', fitStyle: 'regular', priceInr: 1599, sizes: sizes(98) }
const BORDER = { height: 168, chest: 88, waist: 78, hip: 92, shoulder: 41.5, sleeve: 59 }      // S by the chart, M once it runs 2 cm small

test('kurtas that come back "too tight" teach the size advice, and the brand stays in charge', async ({ browser }) => {
  const owner = await person(browser, 'Meena Owner')
  const errors = collectErrors(owner)
  const brand = (await api(owner, 'post', '/brand', { name: `Tight Weave ${tag()}`, city: 'Karur' })).brand
  await api(owner, 'post', '/brand/products', KURTA)
  const sk = (await api(owner, 'post', '/brand/keys', { kind: 'sk', mode: 'test' })).secret
  const auth = { Authorization: `Bearer ${sk}` }
  // 120 shoppers bought the size FitVerse suggested; 30 sent it back as too tight, 1 as too loose
  for (let i = 0; i < 120; i++) {
    const ref = `T${i}`
    await api(owner, 'post', '/sales', { orderId: ref, lines: [{ sku: KURTA.sku, size: 'M', price: 1599 }], checked: { [KURTA.sku]: 'M' } }, auth)
    const reason = i < 30 ? ['Too tight at chest', 'chhota hai', 'need one size up'][i % 3] : i === 30 ? 'too loose' : ''
    if (reason) await api(owner, 'post', '/returns', { sku: KURTA.sku, size: 'M', orderId: ref, reason }, auth)
  }

  await owner.goto('/brand?tab=results')
  const box = owner.getByTestId('fit-learning')
  await expect(box).toBeVisible({ timeout: 30_000 })
  await expect(box.getByTestId('learning-empty')).toBeVisible()
  await box.getByTestId('learn-now').click()
  const row = box.getByTestId('learned-row').first()
  await expect(row.getByTestId('learned-verdict')).toContainText(/Fits about \d(\.5)? cm smaller than the chart says\. Size advice now allows for it\./)
  await expect(row).toContainText('30 came back too small, 1 too big')
  const cm = Number((await row.getByTestId('learned-verdict').innerText()).match(/about ([\d.]+) cm/)![1])
  await expect(owner.getByRole('img', { name: /95% range/ })).toBeVisible()
  await owner.getByTestId('fit-learning').scrollIntoViewIfNeeded()
  await owner.screenshot({ path: `test-results/phase14-learning-${test.info().project.name}.png`, fullPage: !isMobile(), timeout: 30_000 })

  // a borderline shopper now gets the bigger size, and is told why
  const shopper = await person(browser, 'Anu Shopper', BORDER)
  await shopper.goto(`/p/${brand.slug}/${KURTA.sku}`)
  await expect(shopper.getByTestId('learned-note')).toHaveText(`Shoppers say this runs about ${cm} cm small, so we've allowed for it.`, { timeout: 30_000 })
  if (cm >= 2) await expect(shopper.getByTestId('fit-summary')).toContainText(/^Size M:/)

  // the brand turns it off for this kurta: the note goes, advice follows the chart
  const use = row.getByTestId('use-learned')
  await expect(use).toHaveAttribute('aria-checked', 'true')
  await use.click()
  await expect(use).toHaveAttribute('aria-checked', 'false')
  await expect(row.getByTestId('learned-verdict')).toContainText("You've turned this off")
  await shopper.reload()
  await expect(shopper.getByRole('heading', { name: /Fit Check/ })).toBeVisible()
  await expect(shopper.getByTestId('fit-summary')).toBeVisible({ timeout: 30_000 })
  await expect(shopper.getByTestId('learned-note')).toHaveCount(0)
  await expect(shopper.getByTestId('fit-summary')).toContainText(/^Size S:/)
  await use.click()
  await expect(use).toHaveAttribute('aria-checked', 'true')

  const overflow = await owner.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBe(0)
  expect(errors).toEqual([])
})

test('no measurements? the Size Translator finds your size from one you know', async ({ browser }) => {
  // two brands: Akka sizes true to body; Roomy's sizes come up a size bigger
  const a = await person(browser, 'Akka Owner')
  const akka = (await api(a, 'post', '/brand', { name: `Akka Kurtas ${tag()}`, city: 'Madurai' })).brand
  await api(a, 'post', '/brand/products', { ...KURTA, sku: 'AKKA-1', name: 'Akka kurta' })
  const r = await person(browser, 'Roomy Owner')
  const roomy = (await api(r, 'post', '/brand', { name: `Roomy Fits ${tag()}`, city: 'Salem' })).brand
  await api(r, 'post', '/brand/products', { ...KURTA, sku: 'ROOMY-1', name: 'Roomy kurta', sizes: sizes(104) })

  // a visitor, not signed in, on Roomy's product page
  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:5180', ...(isMobile() ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {}) })
  const visitor = await ctx.newPage()
  const errors = collectErrors(visitor)
  await visitor.goto(`/p/${roomy.slug}/ROOMY-1`)
  const tr = visitor.getByTestId('size-translator')
  await expect(tr).toBeVisible({ timeout: 30_000 })
  await tr.getByLabel('Brand you know').selectOption(akka.slug)
  await tr.getByRole('radio', { name: 'M', exact: true }).click()
  await expect(tr.getByRole('radio', { name: 'Fits well' })).toHaveAttribute('aria-checked', 'true')
  await tr.getByRole('button', { name: 'Find my size' }).click()
  await expect(tr.getByTestId('translated-size')).toHaveText('S')
  await expect(tr.getByTestId('translation')).toContainText('Size S should fit you in the Roomy kurta.')
  // "M is a bit tight on me" → a size up
  await tr.getByRole('radio', { name: 'A bit tight' }).click()
  await tr.getByRole('button', { name: 'Find my size' }).click()
  await expect(tr.getByTestId('translated-size')).toHaveText('M')
  await visitor.waitForTimeout(1500)                                                    // let the tags swing in
  await tr.getByTestId('translation').screenshot({ path: `test-results/phase14-translation-${test.info().project.name}.png` })
  await visitor.screenshot({ path: `test-results/phase14-translator-${test.info().project.name}.png`, fullPage: !isMobile(), timeout: 30_000 })
  const overflow = await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBe(0)

  // a signed-in shopper keeps their sizes, and sizes a brand they haven't tried
  const me = await person(browser, 'Divya Shopper')
  await me.goto('/studio/sizes')
  await expect(me.getByTestId('no-sizes')).toBeVisible({ timeout: 30_000 })
  const t2 = me.getByTestId('size-translator')
  await t2.getByLabel('Brand you know').selectOption(akka.slug)
  await t2.getByRole('radio', { name: 'M', exact: true }).click()
  await t2.getByRole('button', { name: 'Save to My sizes' }).click()
  await expect(me.getByTestId('saved-size')).toHaveCount(1)
  await expect(me.getByTestId('saved-size')).toContainText(akka.name)
  await t2.getByLabel('Find my size at').selectOption(roomy.slug)
  await t2.getByRole('button', { name: 'Find my size' }).click()
  await expect(t2.getByTestId('translated-size')).toHaveText('S')
  // the saved size is offered on a product page too
  await me.goto(`/p/${roomy.slug}/ROOMY-1`)
  await me.getByRole('button', { name: `Use my M at ${akka.name}` }).click()
  await expect(me.getByTestId('size-translator').getByRole('radio', { name: 'M', exact: true })).toHaveAttribute('aria-checked', 'true')
  await me.goto('/studio/sizes')
  await me.getByRole('button', { name: `Remove M at ${akka.name}` }).click()
  await expect(me.getByTestId('no-sizes')).toBeVisible()
  expect(errors).toEqual([])
})
