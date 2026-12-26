import { expect, test, type Browser, type Page } from '@playwright/test'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 16 · Telugu, Kannada, Malayalam: a shopper whose phone is in Telugu gets FitVerse in Telugu from
 * the first page and signs up with a Telugu name; switches to Kannada in Settings, then to Malayalam from
 * the menu (kept on reload and on the account); a shop's pop-up opens in Kannada; the product page, the
 * Size Translator and the widget on a Malayalam shop page read in those languages. Every page is checked
 * for words spilling off the screen, on desktop and phone, and the menu bar for fit at every desktop width.
 */
test.describe.configure({ timeout: 300_000 })
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } })

const FV = 'http://127.0.0.1:5180'
const SHOP = 'http://localhost:4459'
const SCRIPT = { te: /[ఀ-౿]/, kn: /[ಀ-೿]/, ml: /[ഀ-ൿ]/ } as const
type L = keyof typeof SCRIPT
const isMobile = () => test.info().project.name === 'mobile'
const shot = (p: Page, name: string) => p.screenshot({ path: `test-results/phase16-${name}-${test.info().project.name}.png`, fullPage: !isMobile(), timeout: 30_000 })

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

/** Nothing wider than the screen, nothing spilling off it, and the page's words really in this language's script. */
async function readsIn(page: Page, lang: L) {
  await expect(page.locator('html')).toHaveAttribute('lang', lang)
  await page.waitForLoadState('networkidle').catch(() => {})
  const { over, spill, text } = await page.evaluate(() => ({
    over: document.documentElement.scrollWidth - window.innerWidth,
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
    text: (() => { const m = (document.querySelector('main') ?? document.body).cloneNode(true) as HTMLElement; m.querySelectorAll('select').forEach((s) => s.remove()); return m.textContent ?? '' })(),
  }))
  expect(over, `page is ${over}px wider than the screen`).toBeLessThanOrEqual(1)
  expect(spill, `text off the screen on ${page.url()}`).toEqual([])
  const letters = text.replace(/FitVerse|Fit ID|[A-Z]{1,4}\b|\d|https?:\S+|\S+@\S+/g, '')
  const native = (letters.match(new RegExp(SCRIPT[lang].source, 'g')) ?? []).length
  const latin = (letters.match(/[A-Za-z]/g) ?? []).length
  expect(native, `too little ${lang} on ${page.url()}`).toBeGreaterThan(latin * 3)
}

/** Choose a language from the menu bar (desktop: the language menu; phone: the pills in the menu). */
async function chooseFromMenu(page: Page, lang: string) {
  if (isMobile()) {
    await page.locator('button[aria-controls="mobile-menu"]').click()
    await page.locator('#mobile-menu').getByTestId(`lang-${lang}`).click()
  } else {
    const opener = page.locator('nav[aria-label="Main"]').getByTestId('language-menu')
    await opener.click()
    await expect(page.getByRole('listbox')).toBeVisible()
    await page.getByRole('listbox').getByTestId(`lang-${lang}`).click()
    await expect(page.getByRole('listbox')).toHaveCount(0)
  }
}

const KURTA = {
  sku: 'KUR-16', name: 'Mysore silk kurta', category: 'kurta', fitStyle: 'regular', priceInr: 2199,
  sizes: [
    { label: 'S', chest: 98, waist: 92, hip: 100, shoulder: 40, sleeve: 58 },
    { label: 'M', chest: 104, waist: 98, hip: 106, shoulder: 42, sleeve: 59.5 },
    { label: 'L', chest: 110, waist: 104, hip: 112, shoulder: 44, sleeve: 61 },
  ],
}
const BODY_M = { height: 172, chest: 92, waist: 82, hip: 96, shoulder: 41.5, sleeve: 59 }

test('a shopper whose phone is in Telugu gets Telugu everywhere, then Kannada and Malayalam', async ({ browser }) => {
  const ctx = await context(browser, 'te-IN')
  const page = await ctx.newPage()
  const errors = collectErrors(page)

  await page.goto('/join')
  await readsIn(page, 'te')
  await page.getByLabel('మీ పేరు').fill('రవి కుమార్')
  await page.getByLabel('ఈమెయిల్').fill(uniqueEmail('ravi16'))
  await page.getByLabel('పాస్‌వర్డ్', { exact: true }).fill('పట్టుచీర2026')        // Telugu letters count as letters
  await page.getByText('నా గోప్యతా హామీ:').click()
  await shot(page, 'join-te')
  await page.getByRole('button', { name: 'నా ప్రొఫైల్ సృష్టించండి' }).click()
  await expect(page).toHaveURL(/\/studio$/, { timeout: 30_000 })
  expect((await api(page, 'get', '/me')).user.language).toBe('te')

  await expect(page.getByText('బాడీ స్కాన్').first()).toBeVisible({ timeout: 30_000 })
  await readsIn(page, 'te')
  await shot(page, 'studio-te')
  for (const path of ['/studio/scan', '/studio/measurements', '/studio/sizes', '/studio/fit-id', '/trial-room']) {
    await page.goto(path)
    await readsIn(page, 'te')
  }

  // Kannada from the pills in Settings
  await page.goto('/studio/settings')
  await expect(page.getByRole('heading', { name: 'ఖాతా & గోప్యత' })).toBeVisible()
  const sw = page.locator('main').getByTestId('language-switch')
  await expect(sw.getByRole('radio')).toHaveCount(6)
  await sw.getByTestId('lang-kn').click()
  await expect(page.getByRole('heading', { name: 'ಖಾತೆ & ಗೌಪ್ಯತೆ' })).toBeVisible()
  await expect(sw.getByTestId('lang-kn')).toHaveAttribute('aria-checked', 'true')
  await expect.poll(async () => (await api(page, 'get', '/me')).user.language).toBe('kn')
  await readsIn(page, 'kn')
  await page.waitForTimeout(800)
  const pill = await sw.getByTestId('lang-kn').locator('span').first().boundingBox()
  const btn = await sw.getByTestId('lang-kn').boundingBox()
  expect(Math.abs(pill!.y - btn!.y) + Math.abs(pill!.x - btn!.x)).toBeLessThan(2)          // the pill sits behind ಕನ್ನಡ
  const boxes = await sw.getByRole('radio').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ l: r.left, r: r.right })))
  expect(Math.max(...boxes.map((b) => b.r))).toBeLessThanOrEqual(isMobile() ? 390 : 1440)  // six pills wrap rather than overflow
  // arrow keys move through the pills like a radio group
  await sw.getByTestId('lang-kn').focus()
  await page.keyboard.press('ArrowLeft')
  await expect(sw.getByTestId('lang-te')).toHaveAttribute('aria-checked', 'true')
  await expect(sw.getByTestId('lang-te')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(sw.getByTestId('lang-kn')).toHaveAttribute('aria-checked', 'true')
  await page.waitForTimeout(800)                                                            // let the pill finish sliding
  await shot(page, 'settings-kn')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'ಖಾತೆ & ಗೌಪ್ಯತೆ' })).toBeVisible({ timeout: 30_000 })

  // Malayalam from the menu bar: longest words of the three, so every page is checked again
  await chooseFromMenu(page, 'ml')
  await expect(page.getByRole('heading', { name: 'അക്കൗണ്ട് & സ്വകാര്യത' })).toBeVisible()
  await expect.poll(async () => (await api(page, 'get', '/me')).user.language).toBe('ml')
  for (const path of ['/studio', '/studio/scan', '/studio/measurements', '/studio/sizes', '/studio/fit-id', '/trial-room']) {
    await page.goto(path)
    await readsIn(page, 'ml')
  }
  await page.goto('/studio')
  await expect(page.getByText('ബോഡി സ്കാൻ').first()).toBeVisible({ timeout: 30_000 })
  await page.waitForLoadState('networkidle').catch(() => {})
  await shot(page, 'studio-ml')

  // a server error in Malayalam
  const r = await page.request.post('/api/v1/auth/login', { data: { email: 'nobody@example.com', password: 'x1234567' }, headers: { 'X-FitVerse-Lang': 'ml' } })
  expect((await r.json()).error.message).toMatch(SCRIPT.ml)
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  await ctx.close()
})

test("a shop's pop-up in Kannada, the product page in Malayalam, the Size Translator in Telugu, the widget in all three", async ({ browser }) => {
  const ownerCtx = await context(browser, 'en-IN')
  const owner = await ownerCtx.newPage()
  await api(owner, 'post', '/auth/signup', { name: 'Owner', email: uniqueEmail('owner16'), password: 'Phase16pass', acceptPrivacy: true })
  const brand = (await api(owner, 'post', '/brand', { name: `Mysore Looms ${test.info().project.name} ${Date.now() % 1e5}`, city: 'Mysuru' })).brand
  await api(owner, 'post', '/brand/products', KURTA)
  const pk = (await api(owner, 'post', '/brand/keys', { kind: 'pk', mode: 'test', domains: [] })).secret

  const ctx = await context(browser, 'en-IN')
  const page = await ctx.newPage()
  const errors = collectErrors(page)
  await api(page, 'post', '/auth/signup', { name: 'Anil', email: uniqueEmail('anil16'), password: 'Phase16pass', acceptPrivacy: true })
  await api(page, 'put', '/measurements', { values: BODY_M })

  // the shop says Kannada
  await page.goto(`/fit/${brand.slug}/${KURTA.sku}?lang=kn`)
  await expect(page.getByText('ಫಿಟ್ ಚೆಕ್').first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('fit-summary')).toContainText(SCRIPT.kn, { timeout: 30_000 })
  await readsIn(page, 'kn')
  await shot(page, 'popup-kn')
  expect((await api(page, 'get', '/me')).user.language).toBeNull()

  // the product page in Malayalam, chosen from the menu on the page
  await page.goto(`/p/${brand.slug}/${KURTA.sku}`)
  await expect(page.getByRole('heading', { name: KURTA.name })).toBeVisible({ timeout: 30_000 })
  await chooseFromMenu(page, 'ml')                                                     // full page: the menu bar's switch
  await expect(page.getByTestId('fit-summary')).toContainText(SCRIPT.ml, { timeout: 30_000 })
  await readsIn(page, 'ml')
  await shot(page, 'product-ml')

  // the Size Translator in Telugu
  await page.evaluate(() => localStorage.setItem('fv.lang', 'te'))
  await page.goto('/studio/sizes')
  const tr = page.getByTestId('size-translator')
  await tr.getByLabel('మీకు తెలిసిన బ్రాండ్').selectOption('standard')
  await tr.getByRole('radio', { name: 'M', exact: true }).click()
  await expect(tr.getByRole('radio', { name: 'బాగా సరిపోతుంది' })).toHaveAttribute('aria-checked', 'true')
  await tr.getByLabel('ఏ బ్రాండ్‌లో సైజు కావాలి?').selectOption(brand.slug)
  await tr.getByRole('button', { name: 'నా సైజు కనుగొనండి' }).click()
  await expect(tr.getByTestId('translation')).toContainText(SCRIPT.te, { timeout: 30_000 })
  await readsIn(page, 'te')
  await tr.screenshot({ path: `test-results/phase16-translator-te-${test.info().project.name}.png` })

  // the widget on a Malayalam shop page
  const html = `<!doctype html><html lang="ml"><head><meta charset="utf-8"><title>കുർത്ത</title></head><body><h1>കുർത്ത</h1>
    <button type="button" data-fitverse-product="${KURTA.sku}">എന്റെ സൈസ്</button>
    <script src="${FV}/widget.js" data-key="${pk}" defer></script></body></html>`
  await ctx.route(`${SHOP}/**`, (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }))
  const shop = await ctx.newPage()
  await shop.goto(`${SHOP}/products/kurta`)
  await shop.waitForFunction(() => 'FitVerse' in window)
  const btn = shop.getByRole('button', { name: /എന്റെ സൈസ്/ })
  const [popup] = await Promise.all([shop.waitForEvent('popup', { timeout: 30_000 }), btn.click()])
  expect(popup.url()).toContain('lang=ml')
  await expect(popup.locator('html')).toHaveAttribute('lang', 'te', { timeout: 30_000 })    // the shopper chose Telugu: that beats the shop's language
  await expect(btn).toContainText(/നിങ്ങളുടെ സൈസ്: (S|M|L)/, { timeout: 30_000 })          // the badge on the shop's own page follows the shop
  await popup.evaluate(() => localStorage.removeItem('fv.lang'))
  await popup.reload()
  await expect(popup.locator('html')).toHaveAttribute('lang', 'ml', { timeout: 30_000 })    // no choice of their own: the shop's Malayalam
  await readsIn(popup, 'ml')
  await popup.close().catch(() => {})
  const setLang = (l: string) => shop.evaluate((x) => (window as unknown as { FitVerse: { setLanguage: (l: string) => void } }).FitVerse.setLanguage(x), l)
  await setLang('te')
  await expect(btn).toContainText(/మీ సైజు: (S|M|L)/)
  await setLang('kn')
  await expect(btn).toContainText(/ನಿಮ್ಮ ಸೈಜ್: (S|M|L)/)
  await setLang('xx')                                                                  // unknown: stays as it was
  await expect(btn).toContainText(/ನಿಮ್ಮ ಸೈಜ್: (S|M|L)/)
  await shop.screenshot({ path: `test-results/phase16-widget-${test.info().project.name}.png` })

  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  await ctx.close()
  await ownerCtx.close()
})

test('the menu bar fits in Telugu, Kannada and Malayalam at every desktop width, and the language menu works by keyboard', async ({ browser }) => {
  test.skip(isMobile(), 'desktop widths')
  const ctx = await browser.newContext({ baseURL: FV })
  const page = await ctx.newPage()
  await api(page, 'post', '/auth/signup', { name: 'Venkata Subramanian', email: uniqueEmail('venkat'), password: 'Phase16pass', acceptPrivacy: true })
  const problems: string[] = []
  for (const lang of ['en', 'ta', 'hi', 'te', 'kn', 'ml']) {
    await page.goto('/studio')
    await page.evaluate((l) => localStorage.setItem('fv.lang', l), lang)
    for (const width of [1024, 1280, 1366, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/studio')
      await expect(page.locator('html')).toHaveAttribute('lang', lang)
      await page.waitForTimeout(300)
      const r = await page.evaluate(() => {
        const nav = document.querySelector('nav[aria-label="Main"]') as HTMLElement
        const boxes = [...nav.querySelectorAll('a, button')].filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().width)
          .map((e) => ({ name: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 20), r: e.getBoundingClientRect() }))
        const wrapped = boxes.filter((b) => b.r.height > 52).map((b) => b.name)
        const overlaps: string[] = []
        boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => {
          if (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1 && a.name !== b.name) overlaps.push(`${a.name} × ${b.name}`)
        }))
        return { wrapped, overlaps, wider: nav.scrollWidth > nav.clientWidth + 1, menuButton: !!nav.querySelector('button[aria-controls="mobile-menu"]')?.getBoundingClientRect().width }
      })
      if (r.wrapped.length) problems.push(`${lang} ${width}: wraps ${r.wrapped.join(', ')}`)
      if (r.overlaps.length) problems.push(`${lang} ${width}: overlaps ${r.overlaps.join(', ')}`)
      if (r.wider) problems.push(`${lang} ${width}: menu bar wider than the page`)
      if (width === 1440 && r.menuButton) problems.push(`${lang} 1440: still the menu button`)
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.screenshot({ path: `test-results/phase16-nav-${lang}.png`, clip: { x: 0, y: 0, width: 1440, height: 80 } })
  }
  expect(problems).toEqual([])

  // keyboard: arrow opens the list on the current language, End + Enter picks the last, Escape closes
  await page.goto('/studio')
  const opener = page.locator('nav[aria-label="Main"]').getByTestId('language-menu')
  await expect(opener).toHaveAttribute('aria-expanded', 'false')
  await opener.focus()
  await page.keyboard.press('ArrowDown')
  await expect(opener).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('listbox').getByTestId('lang-ml')).toBeFocused()                    // last chosen above
  await page.keyboard.press('Home')
  await expect(page.getByRole('listbox').getByTestId('lang-en')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('listbox').getByTestId('lang-te')).toBeFocused()
  await page.screenshot({ path: 'test-results/phase16-language-menu.png', clip: { x: 900, y: 0, width: 540, height: 420 } })
  await page.keyboard.press('Enter')
  await expect(page.locator('html')).toHaveAttribute('lang', 'te')
  await expect(opener).toBeFocused()
  await expect(page.getByTestId('language-current')).toHaveText('తె')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('listbox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(opener).toBeFocused()
  // a click outside closes it too
  await opener.click()
  await page.mouse.click(200, 500)
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await ctx.close()
})
