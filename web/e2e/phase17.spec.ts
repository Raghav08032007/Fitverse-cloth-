import { expect, test, type Browser, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 17 · Your size at brands that aren't on FitVerse: on My sizes a shopper with a Body Scan sees
 * their size at each brand whose published chart staff copied in (with where it came from), filters
 * by women's or men's charts, says what they wear there, and uses the charts in the Size Translator.
 * Staff paste a chart from a brand's page into the admin console, see it checked, and publish it.
 * Needs `python manage.py charts seed` to have been run on the dev database.
 */
test.describe.configure({ timeout: 240_000 })
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } })

const FV = 'http://127.0.0.1:5180'
const API = resolve('../api')
const PY = resolve('../api/.venv/Scripts/python.exe')
const manage = (...args: string[]) => execFileSync(PY, ['manage.py', ...args], { cwd: API, encoding: 'utf8' })
const isMobile = () => test.info().project.name === 'mobile'
const shot = async (p: Page, name: string) => {
  await p.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 10_000 }).catch(() => {})
  await p.waitForTimeout(900)                         // spring animations run in JS, not as web animations
  const path = `test-results/phase17-${name}-${test.info().project.name}.png`
  return isMobile() ? p.getByTestId('brand-sizes').screenshot({ path, timeout: 30_000 }) : p.screenshot({ path, fullPage: true, timeout: 30_000 })
}
// the middle of Rangriti's M (34) and between M&S dress 10 and 12
const BODY = { height: 160, chest: 87.5, waist: 77.5, hip: 98, shoulder: 36, sleeve: 55 }

async function context(browser: Browser, locale = 'en-IN') {
  return browser.newContext({
    baseURL: FV, locale,
    ...(isMobile() ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
  })
}

async function api(page: Page, method: 'get' | 'post' | 'put' | 'delete', url: string, data?: unknown) {
  const r = await page.request[method](`/api/v1${url}`, data !== undefined ? { data } : {})
  expect(r.ok(), `${method} ${url}: ${r.status()} ${await r.text()}`).toBeTruthy()
  return r.status() === 204 ? null : r.json()
}

async function noSpill(page: Page) {
  const { over, spill } = await page.evaluate(() => ({
    over: document.documentElement.scrollWidth - window.innerWidth,
    spill: [...document.querySelectorAll('[data-testid="brand-sizes"] *')].filter((el) => {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim())) return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && (r.right > window.innerWidth + 1 || r.left < -1)
    }).map((el) => el.textContent!.trim().slice(0, 40)),
  }))
  expect(over, 'page wider than the screen').toBeLessThanOrEqual(1)
  expect(spill).toEqual([])
}

test('a shopper sees their size at other brands, says what they wear there, and the Size Translator uses the charts', async ({ browser }) => {
  manage('charts', 'seed')
  const ctx = await context(browser)
  const page = await ctx.newPage()
  const errors = collectErrors(page)
  await api(page, 'post', '/auth/signup', { name: 'Meera Iyer', email: uniqueEmail('meera17'), password: 'Phase17pass', acceptPrivacy: true })

  // before a Body Scan: the brands are listed, with a nudge to scan
  await page.goto('/studio/sizes')
  const section = page.getByTestId('brand-sizes')
  await expect(section.getByRole('heading', { name: 'Your size at other brands' })).toBeVisible({ timeout: 30_000 })
  await expect(section.getByTestId('scan-first')).toBeVisible()
  await expect(section.getByTestId('brand-size').first()).toContainText('Sizes:')

  await api(page, 'put', '/measurements', { values: BODY })
  await page.reload()
  const kurta = section.locator('[data-testid="brand-size"]', { hasText: 'Rangriti' })
  await expect(kurta.getByTestId('brand-size-value')).toHaveText('M (34)', { timeout: 30_000 })
  await expect(kurta.getByTestId('brand-size-verdict')).toHaveText('Should fit well')
  await expect(kurta.getByTestId('chart-source')).toHaveAttribute('href', /rangriti\.com/)
  await expect(kurta.getByTestId('chart-source')).toContainText(/Rangriti's size chart, copied 21 Dec 2026/)
  await expect(section.getByTestId('scan-first')).toHaveCount(0)
  const dress = section.locator('[data-testid="brand-size"]', { hasText: "Women's dresses" })
  await expect(dress.getByTestId('brand-size-value')).toHaveText('12')
  await expect(dress.getByTestId('brand-size-verdict')).toHaveText('Close fit')
  await expect(dress).toContainText('Chest loose')
  await noSpill(page)
  await shot(page, 'brand-sizes')

  // women's / men's charts
  await section.getByTestId('aud-men').click()
  await expect(section).toContainText('No brand charts here yet.')
  await section.getByTestId('aud-women').click()
  await expect(section.getByTestId('brand-size')).toHaveCount(await section.getByTestId('brand-size').count())
  await expect(kurta).toBeVisible()
  await page.reload()
  await expect(section.getByTestId('aud-women')).toHaveAttribute('aria-checked', 'true')        // remembered

  // say what you wear there
  await kurta.getByTestId('tell-size').click()
  const form = kurta.getByTestId('report-form')
  await form.getByRole('radio', { name: 'L (36)' }).click()
  await form.getByRole('radio', { name: 'A bit tight' }).click()
  await form.getByRole('button', { name: 'Save my size' }).click()
  await expect(kurta.getByTestId('reported')).toContainText('You wear L (36) · A bit tight')
  await expect(page.getByTestId('saved-size').filter({ hasText: 'Rangriti' })).toContainText('L (36)')     // also in My sizes
  await shot(page, 'reported')

  // the Size Translator: standard M → M&S dresses, from the published chart
  const tr = page.getByTestId('size-translator')
  const known = tr.getByLabel('Brand you know')
  await known.selectOption('standard')
  await tr.getByLabel('Kind of garment').selectOption('dress')
  await tr.getByRole('radio', { name: 'M', exact: true }).click()
  const target = tr.getByLabel('Find my size at')
  const dressSlug = await target.locator('option', { hasText: "Marks & Spencer India · Women's dresses" }).getAttribute('value')
  await target.selectOption(dressSlug!)
  await expect(target.locator('optgroup')).toHaveCount(2)
  await tr.getByRole('button', { name: 'Find my size' }).click()
  await expect(tr.getByTestId('translated-size')).toHaveText(/^(10|12|14)$/, { timeout: 30_000 })
  await expect(tr.getByTestId('translation-source')).toContainText("From Marks & Spencer India's published size chart (Women's dresses)")
  await expect(tr.getByTestId('translation-source')).toHaveAttribute('href', /marksandspencer\.in/)

  // remove the reported size
  await kurta.getByRole('button', { name: 'Remove' }).click()
  await expect(kurta.getByTestId('tell-size')).toBeVisible()

  // in Tamil, nothing spills off the screen
  await page.evaluate(() => localStorage.setItem('fv.lang', 'ta'))
  await page.reload()
  await expect(section.getByRole('heading', { name: 'மற்ற பிராண்டுகளில் உங்கள் சைஸ்' })).toBeVisible({ timeout: 30_000 })
  await expect(kurta.getByTestId('brand-size-verdict')).toHaveText('நன்றாகப் பொருந்தும்')
  await noSpill(page)
  await shot(page, 'brand-sizes-ta')
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  await ctx.close()
})

test('staff paste a brand chart from its page, see it checked, publish it, and shoppers see it', async ({ browser }) => {
  test.skip(isMobile(), 'staff work on a computer')
  const ctx = await context(browser)
  const page = await ctx.newPage()
  const errors = collectErrors(page)
  const email = uniqueEmail('chartstaff')
  await api(page, 'post', '/auth/signup', { name: 'Chart Staff', email, password: 'Phase17pass', acceptPrivacy: true })
  expect(manage('admin', 'grant', email)).toContain('can now open')
  const brand = `E2E Looms ${Date.now() % 1e6}`

  await page.goto('/admin?tab=charts')
  await expect(page.getByRole('heading', { name: 'Brand size charts' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('admin-chart').filter({ hasText: 'Rangriti' })).toBeVisible()
  await page.getByTestId('chart-add').click()
  const ed = page.getByTestId('chart-editor')
  await ed.getByLabel('Brand', { exact: true }).fill(brand)
  await ed.getByLabel("Chart name shoppers see").fill("Women's kurtas")
  await ed.getByTestId('chart-source-url').fill('https://e2e-looms.example.in/size-guide')
  // pasted in cm by mistake while the chart says inches: refused with a clear reason
  await ed.getByRole('button', { name: 'cm', exact: true }).click()
  await ed.getByTestId('chart-paste').fill('Size\tBust\tWaist\tHips\tLength\nS\t34\t28\t37\t44\nM\t36\t30\t39\t45\nL\t38\t32\t41\t46\nXL\t40\t34\t43\t46')
  await ed.getByTestId('chart-use-paste').click()
  await expect(ed.getByTestId('chart-check')).toContainText('looks wrong', { timeout: 10_000 })
  await expect(ed.getByTestId('chart-save-live')).toBeDisabled()
  await ed.getByRole('button', { name: 'Inches' }).click()
  await expect(ed.getByTestId('chart-check')).not.toContainText('looks wrong', { timeout: 10_000 })
  await expect(ed.getByTestId('chart-check')).toContainText('91.4')            // 36 in
  await expect(ed.getByTestId('chart-unused')).toContainText('Length')
  await page.screenshot({ path: 'test-results/phase17-admin-editor.png', fullPage: true })
  await ed.getByTestId('chart-save-draft').click()
  const card = page.getByTestId('admin-chart').filter({ hasText: brand })
  await expect(card).toContainText('Draft')

  // a shopper doesn't see a draft
  const shopper = await (await context(browser)).newPage()
  await api(shopper, 'post', '/auth/signup', { name: 'Kavya', email: uniqueEmail('kavya17'), password: 'Phase17pass', acceptPrivacy: true })
  await api(shopper, 'put', '/measurements', { values: BODY })
  const seen = async () => ((await api(shopper, 'get', '/me/brand-sizes')).charts as { brand: string; yours: { size: string } }[]).find((c) => c.brand === brand)
  expect(await seen()).toBeUndefined()

  await card.getByRole('button', { name: 'Edit' }).click()
  await page.getByTestId('chart-editor').getByTestId('chart-save-live').click()
  await expect(card).toContainText('Live')
  await expect(card.getByTestId('chart-learning')).toContainText('Learning starts at 10 Body Scan reports')
  expect((await seen())?.yours.size).toBe('M')                     // waist 77.5 and hips 98 cm sit in M; S would be tight at the waist
  await shopper.goto('/studio/sizes')
  await expect(shopper.getByTestId('brand-size').filter({ hasText: brand }).getByTestId('brand-size-value')).toHaveText('M', { timeout: 30_000 })

  // clean up the dev database
  page.once('dialog', (d) => d.accept())
  await card.getByRole('button', { name: `Delete ${brand} Women's kurtas` }).click()
  await expect(card).toHaveCount(0)
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  await ctx.close()
})
