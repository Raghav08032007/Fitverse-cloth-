import { expect, test, type Browser, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 19 · Server sentences: messages, fit sentences, Body Scan notes and emails come from the
 * server, and reviewers can now improve them too. A reviewer taps an error message the server sent
 * (or finds it in "Text on this page", or in the full list of server sentences, which also has
 * emails), staff approve it, and every shopper gets it straight away, with no release.
 */
test.describe.configure({ timeout: 300_000 })
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } })

const FV = 'http://127.0.0.1:5180'
const PY = resolve('../api/.venv/Scripts/python.exe')
const manage = (...args: string[]) => execFileSync(PY, ['manage.py', ...args], { cwd: resolve('../api'), encoding: 'utf8' })
const isMobile = () => test.info().project.name === 'mobile'
const WRONG_EN = 'Wrong password.'
const WRONG_TA = 'தவறான கடவுச்சொல்.'
const BETTER_TA = 'கடவுச்சொல் பொருந்தவில்லை.'

async function person(browser: Browser, name: string, lang: string, opts: { reviewer?: string; staff?: boolean; mobile?: boolean } = {}) {
  const mobile = opts.mobile ?? isMobile()
  const ctx = await browser.newContext({ baseURL: FV, locale: 'en-IN',
    ...(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }) })
  await ctx.addInitScript((l) => { if (!localStorage.getItem('fv.lang')) localStorage.setItem('fv.lang', l) }, lang)
  const page = await ctx.newPage()
  const email = uniqueEmail(name.toLowerCase().replace(/\W/g, ''))
  expect((await page.request.post('/api/v1/auth/signup', { data: { name, email, password: 'Phase19pass', acceptPrivacy: true } })).ok()).toBeTruthy()
  if (opts.reviewer) expect(manage('reviewer', 'grant', email, '--lang', opts.reviewer)).toContain('can now suggest wording')
  if (opts.staff) expect(manage('admin', 'grant', email)).toContain('can now open')
  return { page, ctx, email, name }
}

async function tools(page: Page) {
  const toggle = page.getByTestId('review-toggle')
  await expect(toggle).toBeVisible({ timeout: 30_000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  else if (!(await page.getByTestId('review-tools').isVisible())) await page.getByTestId('review-expand').click()
  await expect(page.getByTestId('review-tools')).toBeVisible()
}

/** Type a wrong password into "Delete my account" and hold the button: the server answers "Wrong password." */
async function wrongPassword(page: Page) {
  await page.locator('input[name="delete-password"]').fill('NotMyPassword9')
  const hold = page.getByRole('button', { name: /அனைத்தையும் நீக்க அழுத்திப் பிடி|Hold to delete everything/ })
  await hold.evaluate((e) => e.scrollIntoView({ block: 'center' }))                                // in the middle, clear of the review dock
  await page.waitForTimeout(300)
  const b = (await hold.boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(2600)
  await page.mouse.up()
}

async function tapText(page: Page, text: string) {
  const el = page.getByText(new RegExp(`^[\u2061-\u2064]*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)).first()
  await el.evaluate((e) => e.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(300)
  const b = (await el.boundingBox())!
  if (isMobile()) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
  else await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
}

test('a reviewer improves a message from the server, and staff make it live for everyone', async ({ browser }) => {
  const reviewer = await person(browser, `Selvi ${Date.now().toString(36)}`, 'ta', { reviewer: 'ta' })
  const staff = await person(browser, 'Server Staff', 'en', { staff: true, mobile: false })
  const visitor = await person(browser, 'Arun Visitor', 'ta')
  const rp = reviewer.page
  const errors = collectErrors(rp)

  // 1. the server's error, marked for the reviewer, invisible to everyone
  await rp.goto('/studio/settings')
  await tools(rp)
  await rp.getByTestId('review-use').click()                                                       // "Use the app": the form works
  await rp.getByTestId('review-expand').click()                                                    // fold the tools away
  await wrongPassword(rp)
  const err = rp.getByText(new RegExp(`^[\u2061-\u2064]*${WRONG_TA.replace('.', '\\.')}$`)).first()
  await expect(err).toBeVisible({ timeout: 15_000 })
  expect(await err.evaluate((e) => /\u2063\u2064[\u2061\u2062]+\u2064/.test(e.textContent ?? ''))).toBe(true)

  // 2. "Text on this page" lists it with the app's own lines
  await tools(rp)
  await rp.getByTestId('review-on-page').click()
  const pagePanel = rp.getByTestId('review-panel-page')
  await pagePanel.getByTestId('review-search').fill('Wrong password')
  await expect(pagePanel.getByTestId('review-line').filter({ hasText: WRONG_EN })).toHaveAttribute('data-key', 'api.msg')
  await rp.keyboard.press('Escape')

  // 3. tap it and suggest better wording
  await tools(rp)
  await rp.getByTestId('review-tap').click()
  await tapText(rp, WRONG_TA)
  const ed = rp.getByTestId('review-editor')
  await expect(ed.getByTestId('review-english')).toHaveText(WRONG_EN)
  await expect(ed.getByTestId('review-now')).toHaveText(WRONG_TA)
  await ed.getByTestId('review-text').fill(BETTER_TA)
  await ed.getByTestId('review-note').fill('"தவறான" sounds harsh')
  await ed.getByTestId('review-send').click()
  await expect(ed).toBeHidden()

  // 4. the full list: emails, which never show on screen; the link blank can't be dropped
  await tools(rp)
  await rp.getByTestId('review-server').click()
  const list = rp.getByTestId('review-panel-server')
  await expect(list.getByTestId('review-group-fit')).toContainText('17')
  await list.getByTestId('review-group-email').click()
  await list.locator('[data-testid="review-server-line"][data-key="api.email.reset.body"]').click()
  await expect(ed.getByTestId('review-hint')).toContainText('{link} is the reset link.')
  const body = await ed.getByTestId('review-text').inputValue()
  expect(body).toContain('{link}')
  await ed.getByTestId('review-text').fill(body.replace('{link}', 'இணைப்பு'))
  await expect(ed.getByTestId('review-checks').locator('[data-ok="false"]')).toBeVisible()
  await expect(ed.getByTestId('review-send')).toBeDisabled()
  await ed.getByTestId('review-text').fill(body.replace(/\n\nFitVerse$/, '\n\nநன்றி,\nFitVerse'))
  await rp.screenshot({ path: `test-results/phase19-email-${test.info().project.name}.png` })
  await ed.getByTestId('review-send').click()
  await expect(ed).toBeHidden()
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])

  // 5. staff approve the message; the email waits
  const sp = staff.page
  await sp.goto('/admin?tab=wording')
  await sp.getByTestId('wording-lang-ta').click()
  const card = sp.getByTestId('wording-item').filter({ hasText: reviewer.name }).filter({ hasText: WRONG_EN })
  await expect(card.getByTestId('wording-server')).toHaveText('Server sentence: message')
  await expect(sp.locator('[data-testid="wording-item"][data-key="api.email.reset.body"]').filter({ hasText: reviewer.name })).toHaveCount(1)
  await card.getByTestId('wording-approve').click()
  await expect(sp.getByText('Approved. Live for everyone within a few minutes.')).toBeVisible()

  // 6. a shopper who isn't a reviewer gets it at once (the server reloads on approval), unmarked
  const vp = visitor.page
  await vp.goto('/studio/settings')
  await wrongPassword(vp)
  await expect(vp.getByText(BETTER_TA, { exact: true })).toBeVisible({ timeout: 15_000 })

  // 7. undo: the built-in message again
  await sp.getByTestId('wording-view-live').click()
  const live = sp.getByTestId('wording-live').filter({ hasText: BETTER_TA })
  sp.once('dialog', (d) => d.accept())
  await live.getByTestId('wording-undo').click()
  await expect(live).toHaveCount(0)
  await vp.reload()
  await wrongPassword(vp)
  await expect(vp.getByText(WRONG_TA, { exact: true })).toBeVisible({ timeout: 15_000 })
  for (const p of [reviewer, staff, visitor]) await p.ctx.close()
})

test('review off: the server sends plain text again', async ({ browser }) => {
  const reviewer = await person(browser, 'Plain Text', 'ta', { reviewer: 'ta' })
  const rp = reviewer.page
  await rp.goto('/studio/settings')
  await tools(rp)
  await rp.getByTestId('review-toggle').click()                                                    // off
  await expect(rp.getByTestId('review-toggle')).toHaveAttribute('aria-pressed', 'false')
  await wrongPassword(rp)
  const err = rp.getByText(WRONG_TA, { exact: true })
  await expect(err).toBeVisible({ timeout: 15_000 })
  expect(await err.evaluate((e) => /[\u2061-\u2064]/.test(e.textContent ?? ''))).toBe(false)
  await reviewer.ctx.close()
})
