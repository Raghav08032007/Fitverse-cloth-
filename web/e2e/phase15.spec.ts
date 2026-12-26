import { expect, test, type Browser, type Page } from '@playwright/test'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 15 · Tamil and Hindi: a shopper whose phone is in Tamil gets FitVerse in Tamil from the first
 * page, signs up with a Tamil name, switches to Hindi in Settings (kept on reload and on the account);
 * a shop's pop-up opens in the shop's language without changing the shopper's own; the Size Translator
 * and the fit result read in that language; the widget on a Tamil shop page labels sizes in Tamil.
 * Every page is checked for words spilling off the screen, on desktop and phone.
 */
test.describe.configure({ timeout: 240_000 })
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } })

const FV = 'http://127.0.0.1:5180'
const SHOP = 'http://localhost:4458'
const TAMIL = /[஀-௿]/
const DEVANAGARI = /[ऀ-ॿ]/
const isMobile = () => test.info().project.name === 'mobile'
const shot = (p: Page, name: string) => p.screenshot({ path: `test-results/phase15-${name}-${test.info().project.name}.png`, fullPage: !isMobile(), timeout: 30_000 })

async function context(browser: Browser, locale: string) {
  return browser.newContext({
    baseURL: FV, locale,
    ...(isMobile() ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
  })
}

async function api(page: Page, method: 'get' | 'post' | 'put' | 'patch', url: string, data?: unknown) {
  const r = await page.request[method](`/api/v1${url}`, data !== undefined ? { data } : {})
  expect(r.ok(), `${method} ${url}: ${r.status()} ${await r.text()}`).toBeTruthy()
  return r.json()
}

/** Nothing wider than the screen, and the main text really in the expected script. */
async function readsIn(page: Page, script: RegExp, lang: string) {
  await expect(page.locator('html')).toHaveAttribute('lang', lang)
  await page.waitForLoadState('networkidle').catch(() => {})
  const { over, spill, text } = await page.evaluate(() => ({
    over: document.documentElement.scrollWidth - window.innerWidth,
    // text running past the screen's edge, even where the page clips it (sideways scrollers excepted)
    spill: [...document.querySelectorAll('body *')].filter((el) => {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) return false
      const r = el.getBoundingClientRect()
      if (!r.width || (r.right <= window.innerWidth + 1 && r.left >= -1)) return false
      for (let a = el.parentElement; a; a = a.parentElement) {
        const s = getComputedStyle(a)
        if (/(auto|scroll)/.test(s.overflowX) || a.getAttribute('aria-hidden') === 'true' || s.position === 'fixed') return false
      }
      return true
    }).map((el) => `${el.tagName.toLowerCase()}: ${el.textContent!.trim().slice(0, 40)}`),
    // the page's own words: a dropdown of brand names isn't text to translate
    text: (() => { const m = (document.querySelector('main') ?? document.body).cloneNode(true) as HTMLElement; m.querySelectorAll('select').forEach((s) => s.remove()); return m.textContent ?? '' })(),
  }))
  expect(over, `page is ${over}px wider than the screen`).toBeLessThanOrEqual(1)
  expect(spill, `text off the screen on ${page.url()}`).toEqual([])
  const letters = text.replace(/FitVerse|Fit ID|[A-Z]{1,4}\b|\d|https?:\S+|\S+@\S+/g, '')
  const native = (letters.match(new RegExp(script.source, 'g')) ?? []).length
  const latin = (letters.match(/[A-Za-z]/g) ?? []).length
  expect(native, `too little ${lang} on ${page.url()}`).toBeGreaterThan(latin * 3)
}

const KURTA = {
  sku: 'KUR-15', name: 'Kanchi cotton kurta', category: 'kurta', fitStyle: 'regular', priceInr: 1799,
  sizes: [
    { label: 'S', chest: 98, waist: 92, hip: 100, shoulder: 40, sleeve: 58 },
    { label: 'M', chest: 104, waist: 98, hip: 106, shoulder: 42, sleeve: 59.5 },
    { label: 'L', chest: 110, waist: 104, hip: 112, shoulder: 44, sleeve: 61 },
  ],
}
const BODY_M = { height: 172, chest: 92, waist: 82, hip: 96, shoulder: 41.5, sleeve: 59 }

test('a shopper whose phone is in Tamil gets Tamil everywhere, and can switch to Hindi', async ({ browser }) => {
  const ctx = await context(browser, 'ta-IN')
  const page = await ctx.newPage()
  const errors = collectErrors(page)

  // first visit: the phone's language, before choosing anything
  await page.goto('/join')
  await readsIn(page, TAMIL, 'ta')
  await page.getByLabel('உங்கள் பெயர்').fill('மீனா சுந்தரம்')
  await page.getByLabel('மின்னஞ்சல்').fill(uniqueEmail('meena'))
  await page.getByLabel('கடவுச்சொல்', { exact: true }).fill('சேலைபட்டு2026')       // Tamil letters count as letters
  await page.getByText('என் தனியுரிமை உறுதிமொழி:').click()
  await shot(page, 'join-ta')
  await page.getByRole('button', { name: 'என் சுயவிவரத்தை உருவாக்கு' }).click()
  await expect(page).toHaveURL(/\/studio$/, { timeout: 30_000 })
  expect((await api(page, 'get', '/me')).user.language).toBe('ta')                  // signed up in Tamil: the account keeps it

  await expect(page.getByText('பாடி ஸ்கேன்').first()).toBeVisible({ timeout: 30_000 })
  await readsIn(page, TAMIL, 'ta')
  await shot(page, 'studio-ta')

  for (const path of ['/studio/scan', '/studio/measurements', '/studio/sizes', '/studio/fit-id']) {
    await page.goto(path)
    await readsIn(page, TAMIL, 'ta')
  }
  await page.goto('/studio/scan')
  await expect(page.locator('main h1').first()).toContainText(TAMIL, { timeout: 30_000 })
  await shot(page, 'scan-ta')

  // switch to Hindi in Settings: the page, the account and a reload all follow
  await page.goto('/studio/settings')
  await expect(page.getByRole('heading', { name: 'கணக்கு & தனியுரிமை' })).toBeVisible()
  const sw = page.locator('main').getByTestId('language-switch')
  await sw.getByTestId('lang-hi').click()
  await expect(page.getByRole('heading', { name: 'खाता और निजता' })).toBeVisible()
  await expect(sw.getByTestId('lang-hi')).toHaveAttribute('aria-checked', 'true')
  await expect.poll(async () => (await api(page, 'get', '/me')).user.language).toBe('hi')
  await readsIn(page, DEVANAGARI, 'hi')
  await page.waitForTimeout(800)                                                  // the switch's pill has slid over
  const pill = await sw.getByTestId('lang-hi').locator('span').first().boundingBox()
  const btn = await sw.getByTestId('lang-hi').boundingBox()
  expect(Math.abs(pill!.y - btn!.y) + Math.abs(pill!.x - btn!.x)).toBeLessThan(2)  // sits right behind हिन्दी
  await shot(page, 'settings-hi')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'खाता और निजता' })).toBeVisible({ timeout: 30_000 })

  // a server error comes back in Hindi too
  const r = await page.request.post('/api/v1/auth/login', { data: { email: 'nobody@example.com', password: 'x1234567' }, headers: { 'X-FitVerse-Lang': 'hi' } })
  expect((await r.json()).error.message).toMatch(DEVANAGARI)

  // the nav switch (in the menu on a phone) goes back to English
  if (isMobile()) await page.getByRole('button', { name: /menu|मेन्यू|मेनू/i }).first().click()
  const opener = page.locator('nav, header').getByTestId('language-menu').locator('visible=true')   // desktop: a menu button
  if (await opener.count()) await opener.first().click()
  await page.locator('nav, header').getByTestId('lang-en').locator('visible=true').first().click()
  await expect(page.getByRole('heading', { name: 'Account & Privacy' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  await ctx.close()
})

test("a shop's pop-up opens in the shop's language, and the fit result and Size Translator read in it", async ({ browser }) => {
  const ownerCtx = await context(browser, 'en-IN')
  const owner = await ownerCtx.newPage()
  await api(owner, 'post', '/auth/signup', { name: 'Owner', email: uniqueEmail('owner15'), password: 'Phase15pass', acceptPrivacy: true })
  const brand = (await api(owner, 'post', '/brand', { name: `Kanchi Looms ${test.info().project.name} ${Date.now() % 1e5}`, city: 'Kanchipuram' })).brand
  await api(owner, 'post', '/brand/products', KURTA)
  const pk = (await api(owner, 'post', '/brand/keys', { kind: 'pk', mode: 'test', domains: [] })).secret

  // an English shopper, measured
  const ctx = await context(browser, 'en-IN')
  const page = await ctx.newPage()
  const errors = collectErrors(page)
  await api(page, 'post', '/auth/signup', { name: 'Ravi Kumar', email: uniqueEmail('ravi15'), password: 'Phase15pass', acceptPrivacy: true })
  await api(page, 'put', '/measurements', { values: BODY_M })

  // the shop's page says Hindi: the pop-up is in Hindi, server sentences included
  await page.goto(`/fit/${brand.slug}/${KURTA.sku}?lang=hi`)
  await expect(page.getByText('फ़िट चेक').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('fit-summary')).toContainText(DEVANAGARI, { timeout: 30_000 })
  await readsIn(page, DEVANAGARI, 'hi')
  await shot(page, 'popup-hi')
  expect((await api(page, 'get', '/me')).user.language).toBeNull()                // a shop's language isn't the shopper's choice

  // the product page in Tamil, chosen by the shopper this time
  await page.goto(`/p/${brand.slug}/${KURTA.sku}`)
  await page.evaluate(() => localStorage.setItem('fv.lang', 'ta'))
  await page.reload()
  await expect(page.getByTestId('fit-summary')).toContainText(TAMIL, { timeout: 30_000 })
  await readsIn(page, TAMIL, 'ta')
  await shot(page, 'product-ta')

  // the Size Translator on My sizes: a size from the standard chart, translated to this brand
  await page.goto('/studio/sizes')
  const tr = page.getByTestId('size-translator')
  await tr.getByLabel('உங்களுக்குத் தெரிந்த பிராண்ட்').selectOption('standard')
  await tr.getByRole('radio', { name: 'M', exact: true }).click()
  await expect(tr.getByRole('radio', { name: 'நன்றாகப் பொருந்துகிறது' })).toHaveAttribute('aria-checked', 'true')
  await tr.getByLabel('எந்த பிராண்டில் சைஸ் வேண்டும்?').selectOption(brand.slug)
  await tr.getByRole('button', { name: 'என் சைஸைக் கண்டுபிடி' }).click()
  await expect(tr.getByTestId('translation')).toContainText(TAMIL, { timeout: 30_000 })
  await readsIn(page, TAMIL, 'ta')
  await tr.screenshot({ path: `test-results/phase15-translator-ta-${test.info().project.name}.png` })
  await expect.poll(async () => (await api(page, 'get', '/me')).user.language).toBe('ta')   // chosen, so the account follows

  // the widget on a Tamil shop page: the pop-up opens in Tamil and the size badge is in Tamil
  const html = `<!doctype html><html lang="ta"><head><meta charset="utf-8"><title>குர்தா</title></head><body><h1>குர்தா</h1>
    <button type="button" data-fitverse-product="${KURTA.sku}">என் சைஸ்</button>
    <script src="${FV}/widget.js" data-key="${pk}" defer></script></body></html>`
  await ctx.route(`${SHOP}/**`, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }))
  const shop = await ctx.newPage()
  const shopLog: string[] = []
  shop.on('console', (m) => shopLog.push(`${m.type()}: ${m.text()}`))
  await shop.goto(`${SHOP}/products/kurta`)
  await shop.waitForFunction(() => 'FitVerse' in window)
  const btn = shop.getByRole('button', { name: /என் சைஸ்/ })
  const [popup] = await Promise.all([shop.waitForEvent('popup', { timeout: 30_000 }), btn.click()]).catch((e) => { throw new Error(`${e.message}
shop console: ${shopLog.join(' | ')}`) })
  expect(popup.url()).toContain('lang=ta')
  await expect(btn).toContainText(/உங்கள் சைஸ்: (S|M|L)/, { timeout: 30_000 })
  await popup.close().catch(() => {})
  await shop.evaluate(() => (window as unknown as { FitVerse: { setLanguage: (l: string) => void } }).FitVerse.setLanguage('hi'))
  await expect(btn).toContainText(/आपका साइज़: (S|M|L)/)
  await shop.screenshot({ path: `test-results/phase15-widget-${test.info().project.name}.png` })

  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  await ctx.close()
  await ownerCtx.close()
})

test('the menu bar fits in every language at every desktop width', async ({ browser }) => {
  test.skip(isMobile(), 'desktop widths')
  const ctx = await browser.newContext({ baseURL: FV })
  const page = await ctx.newPage()
  await api(page, 'post', '/auth/signup', { name: 'Lakshmi Narayanan', email: uniqueEmail('lakshmi'), password: 'Phase15pass', acceptPrivacy: true })
  const problems: string[] = []
  for (const lang of ['en', 'ta', 'hi']) {
    await page.goto('/studio')
    await page.evaluate((l) => localStorage.setItem('fv.lang', l), lang)
    for (const width of [1024, 1280, 1366, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/studio')
      await expect(page.locator('html')).toHaveAttribute('lang', lang)
      await page.waitForTimeout(300)
      const r = await page.evaluate(() => {
        const nav = document.querySelector('nav[aria-label="Main"]') as HTMLElement
        const shown = [...nav.querySelectorAll('a, button, [role="radiogroup"]')].filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().width)
        const boxes = shown.filter((e) => !e.closest('[role="radiogroup"]') || e.getAttribute('role') === 'radiogroup').map((e) => ({ name: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 20), r: e.getBoundingClientRect() }))
        const wrapped = boxes.filter((b) => b.r.height > 52).map((b) => b.name)
        const overlaps: string[] = []
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
          if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1 && !a.r.width === false && a.name !== b.name) overlaps.push(`${a.name} × ${b.name}`)
        }))
        return { wrapped, overlaps, wider: nav.scrollWidth > nav.clientWidth + 1, menuButton: !!nav.querySelector('button[aria-controls="mobile-menu"]')?.getBoundingClientRect().width }
      })
      if (r.wrapped.length) problems.push(`${lang} ${width}: wraps ${r.wrapped.join(', ')}`)
      if (r.overlaps.length) problems.push(`${lang} ${width}: overlaps ${r.overlaps.join(', ')}`)
      if (r.wider) problems.push(`${lang} ${width}: menu bar wider than the page`)
      if (width === 1440 && lang !== 'en' && r.menuButton) problems.push(`${lang} 1440: still the menu button`)
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.screenshot({ path: `test-results/phase15-nav-${lang}.png`, clip: { x: 0, y: 0, width: 1440, height: 80 } })
  }
  expect(problems).toEqual([])
  await ctx.close()
})
