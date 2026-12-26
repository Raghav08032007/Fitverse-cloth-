import { expect, test, type Browser, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 18 · Wording review: a reviewer switches on review mode, taps text (or picks it from "Text on
 * this page") and suggests better wording, which can't break the app's {blanks} or <b> marks. Staff
 * approve it (with an edit), and every visitor then sees it with no new release; staff can undo it or
 * say why a suggestion wasn't used. Also measures how often a tap finds the right line, on real pages.
 */
test.describe.configure({ timeout: 300_000 })
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } })

const FV = 'http://127.0.0.1:5180'
const API = resolve('../api')
const PY = resolve('../api/.venv/Scripts/python.exe')
const manage = (...args: string[]) => execFileSync(PY, ['manage.py', ...args], { cwd: API, encoding: 'utf8' })
const isMobile = () => test.info().project.name === 'mobile'
const BODY = { height: 160, chest: 87.5, waist: 77.5, hip: 98, shoulder: 36, sleeve: 55 }
const TITLE_EN = 'Your size at other brands'
const TITLE_TA = 'மற்ற பிராண்டுகளில் உங்கள் சைஸ்'

async function person(browser: Browser, name: string, lang: string, opts: { reviewer?: string; staff?: boolean; mobile?: boolean } = {}) {
  const mobile = opts.mobile ?? isMobile()
  const ctx = await browser.newContext({ baseURL: FV, locale: 'en-IN',
    ...(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }) })
  await ctx.addInitScript((l) => { if (!localStorage.getItem('fv.lang')) localStorage.setItem('fv.lang', l) }, lang)
  const page = await ctx.newPage()
  const email = uniqueEmail(name.toLowerCase().replace(/\W/g, ''))
  const r = await page.request.post('/api/v1/auth/signup', { data: { name, email, password: 'Phase18pass', acceptPrivacy: true } })
  expect(r.ok()).toBeTruthy()
  await page.request.put('/api/v1/measurements', { data: { values: BODY } })
  if (opts.reviewer) expect(manage('reviewer', 'grant', email, '--lang', opts.reviewer)).toContain('can now suggest wording')
  if (opts.staff) expect(manage('admin', 'grant', email)).toContain('can now open')
  return { page, ctx, email, name }
}

async function reviewOn(page: Page) {
  const toggle = page.getByTestId('review-toggle')
  await expect(toggle).toBeVisible({ timeout: 30_000 })
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click()
  else if (!(await page.getByTestId('review-tools').isVisible())) await page.getByTestId('review-expand').click()   // on from before: open the tools
  await expect(page.getByTestId('review-tools')).toBeVisible()
}

/** Tap the middle of a piece of text, as a finger would. */
async function tapText(page: Page, text: string) {
  // in review mode each line starts with invisible marks, so match the text with or without them
  const exact = new RegExp(`^[\u2061-\u2064]*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
  const el = page.getByText(exact).first()
  await el.evaluate((e) => e.scrollIntoView({ block: 'center' }))                                 // as a person would: text in the middle of the screen
  await page.waitForTimeout(300)
  const box = await el.boundingBox()
  expect(box, `"${text}" on screen`).toBeTruthy()
  if (isMobile()) await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2)
  else await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)
}

test('a reviewer taps text, suggests wording that keeps the blanks, previews it, and review mode stays out of the way', async ({ browser }) => {
  manage('charts', 'seed')
  const { page, ctx } = await person(browser, 'Meena Reviewer', 'ta', { reviewer: 'ta' })
  const errors = collectErrors(page)
  await page.goto('/studio/sizes')
  await expect(page.getByRole('heading', { name: TITLE_TA })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('review-toggle')).toHaveText(/மதிப்பாய்வு நிறுத்தத்தில்/)        // off until they switch it on
  await reviewOn(page)
  await expect(page.getByTestId('review-toggle')).toHaveText(/மதிப்பாய்வு இயக்கத்தில்/)
  await expect(page.getByRole('heading', { name: TITLE_TA })).toBeVisible()                         // the marks are invisible

  // tap a heading: the editor shows its English and what it says now
  await tapText(page, TITLE_TA)
  const ed = page.getByTestId('review-editor')
  await expect(ed).toBeVisible()
  await expect(ed.getByTestId('review-english')).toHaveText(TITLE_EN)
  await expect(ed.getByTestId('review-now')).toHaveText(TITLE_TA)
  await expect(ed.getByTestId('review-send')).toBeDisabled()                                        // same as now
  await ed.getByTestId('review-text').fill('பிற பிராண்டுகளில் உங்கள் சைஸ்')
  await ed.getByTestId('review-note').fill('"பிற" is shorter')
  await page.screenshot({ path: `test-results/phase18-editor-${test.info().project.name}.png` })
  await ed.getByTestId('review-send').click()
  await expect(ed).toBeHidden()
  await expect(page.getByText('அனுப்பப்பட்டது. FitVerse சரிபார்க்கும்.')).toBeVisible()

  // a line with blanks, found in "Text on this page"
  await page.getByTestId('review-expand').click()
  await page.getByTestId('review-on-page').click()
  const panel = page.getByTestId('review-panel-page')
  await expect(panel.getByTestId('review-line').first()).toBeVisible()
  await panel.getByTestId('review-search').fill('copied {date}')
  await panel.getByTestId('review-line').filter({ hasText: "{brand}'s size chart, copied {date}" }).first().click()
  await expect(ed.getByTestId('review-english')).toHaveText("{brand}'s size chart, copied {date}")
  const checks = ed.getByTestId('review-checks')
  await expect(checks.locator('[data-ok="true"]')).toHaveCount(1)
  await ed.getByTestId('review-text').fill('{brand} சைஸ் அட்டவணை, நகலெடுத்தது')                       // {date} left out
  await expect(checks.locator('[data-ok="false"]')).toContainText('அடைப்புக்குறிக்குள் உள்ள ஒவ்வொரு இடத்தையும்')
  await expect(ed.getByTestId('review-send')).toBeDisabled()
  await ed.getByTestId('review-text').fill('{brand} வெளியிட்ட சைஸ் அட்டவணை, {date} அன்று நகலெடுத்தது')
  await expect(checks.locator('[data-ok="true"]')).toHaveCount(1)
  await ed.getByTestId('review-send').click()
  await expect(ed).toBeHidden()

  // preview my suggestions in place, then back
  await page.getByTestId('review-preview').check({ force: true })
  await expect(page.getByRole('heading', { name: 'பிற பிராண்டுகளில் உங்கள் சைஸ்' })).toBeVisible()
  await expect(page.getByTestId('chart-source').first()).toContainText('வெளியிட்ட சைஸ் அட்டவணை')
  await page.screenshot({ path: `test-results/phase18-preview-${test.info().project.name}.png` })
  await page.getByTestId('review-preview').uncheck({ force: true })
  await expect(page.getByRole('heading', { name: TITLE_TA })).toBeVisible()

  // My suggestions: both waiting
  await page.getByTestId('review-mine').click()
  const mine = page.getByTestId('review-panel-mine')
  await expect(mine.getByTestId('review-mine-item')).toHaveCount(2)
  await expect(mine.getByTestId('review-status').first()).toHaveText('ஒப்புதலுக்குக் காத்திருக்கிறது')
  await page.keyboard.press('Escape')
  await expect(mine).toBeHidden()

  // tapping a link while reviewing opens the editor and does not leave the page
  await tapText(page, 'அனைவருக்கும்')                                                               // the "Everyone" pill
  await expect(ed.getByTestId('review-english')).toHaveText('Everyone')
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/studio\/sizes$/)
  // "Use the app": taps work normally again
  await page.getByTestId('review-expand').click()                                                  // the tap folded the tools away
  await page.getByTestId('review-use').click()
  await page.getByTestId('aud-women').click()
  await expect(page.getByTestId('aud-women')).toHaveAttribute('aria-checked', 'true')
  await expect(ed).toBeHidden()

  // review mode is remembered after a reload, and English text isn't offered to a Tamil reviewer
  await page.reload()
  await expect(page.getByTestId('review-toggle')).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })
  await page.evaluate(() => localStorage.setItem('fv.lang', 'en'))
  await page.reload()
  await expect(page.getByTestId('review-tools')).toHaveCount(0)
  await page.getByTestId('review-expand').click()
  await expect(page.getByTestId('review-tools')).toContainText('You review தமிழ்')
  await page.getByTestId('review-tools').getByRole('button', { name: 'தமிழ்' }).click()
  await expect(page.getByRole('heading', { name: TITLE_TA })).toBeVisible()
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  await ctx.close()
})

test('staff approve with an edit, everyone sees it, it can be undone, and a reviewer hears why a suggestion was not used', async ({ browser }) => {
  test.skip(isMobile(), 'staff work on a computer')
  test.setTimeout(300_000)                                                                         // includes waiting out the browser's one-minute wording cache
  const reviewer = await person(browser, `Ravi ${Date.now().toString(36)}`, 'ta', { reviewer: 'ta,hi' })   // a name of this run only
  const staff = await person(browser, 'Wording Staff', 'en', { staff: true })
  const visitor = await person(browser, 'Kavya Visitor', 'ta')
  // two suggestions through review mode
  const rp = reviewer.page
  await rp.goto('/studio/sizes')
  await reviewOn(rp)
  await tapText(rp, TITLE_TA)
  const ed = rp.getByTestId('review-editor')
  await ed.getByTestId('review-text').fill('பிற பிராண்டுகளில் உங்க சைஸ்')
  await ed.getByTestId('review-send').click()
  await expect(ed).toBeHidden()
  await tapText(rp, 'அனைவருக்கும்')
  await ed.getByTestId('review-text').fill('எல்லோரும்')
  await ed.getByTestId('review-note').fill('Shorter')
  await ed.getByTestId('review-send').click()
  await expect(ed).toBeHidden()

  // staff: the queue, an edit, approve
  const sp = staff.page
  await sp.goto('/admin?tab=wording')
  await expect(sp.getByRole('heading', { name: 'Wording' })).toBeVisible({ timeout: 30_000 })
  await sp.getByTestId('wording-lang-ta').click()
  const ravis = sp.getByTestId('wording-item').filter({ hasText: reviewer.name })                // other reviewers' cards may be waiting too
  const title = ravis.filter({ hasText: TITLE_EN }).first()
  await expect(title).toBeVisible()
  await expect(title).toContainText('/studio/sizes')
  await title.getByTestId('wording-text').fill('பிற பிராண்டுகளில் உங்கள் சைஸ் {size}')          // an edit that adds a blank: refused
  await expect(title.getByTestId('wording-approve')).toBeDisabled()
  await title.getByTestId('wording-text').fill('பிற பிராண்டுகளில் உங்கள் சைஸ்')
  await expect(title.getByTestId('wording-approve')).toHaveText('Approve with my edit')
  await sp.screenshot({ path: 'test-results/phase18-admin-queue.png', fullPage: true })
  await title.getByTestId('wording-approve').click()
  await expect(sp.getByText('Approved. Live for everyone within a few minutes.')).toBeVisible()
  const pill = ravis.filter({ hasText: 'Everyone' }).first()
  await pill.getByTestId('wording-reject').click()
  await pill.getByTestId('wording-reason').fill('The pill says who the charts are for; keep "அனைவருக்கும்"')
  await pill.getByTestId('wording-reject-send').click()
  await expect(ravis.filter({ hasText: 'Everyone' })).toHaveCount(0)

  // every visitor gets the approved wording, with no new release
  const vp = visitor.page
  await vp.goto('/studio/sizes')
  await expect(vp.getByRole('heading', { name: 'பிற பிராண்டுகளில் உங்கள் சைஸ்' })).toBeVisible({ timeout: 30_000 })
  await expect(vp.getByTestId('review-toggle')).toHaveCount(0)                                     // not a reviewer: no review tools
  await vp.evaluate(() => localStorage.setItem('fv.lang', 'hi'))
  await vp.reload()
  await expect(vp.getByRole('heading', { name: 'दूसरे ब्रांड्स में आपका साइज़' })).toBeVisible({ timeout: 30_000 })  // other languages unchanged

  // the reviewer sees what happened
  await rp.reload()
  await reviewOn(rp)
  await rp.getByTestId('review-mine').click()
  const mine = rp.getByTestId('review-panel-mine')
  await expect(mine.getByTestId('review-mine-item').filter({ hasText: 'எல்லோரும்' })).toContainText('பயன்படுத்தப்படவில்லை')
  await expect(mine.getByTestId('review-mine-item').filter({ hasText: 'எல்லோரும்' })).toContainText('keep "அனைவருக்கும்"')
  await expect(mine.getByTestId('review-mine-item').filter({ hasText: 'உங்க சைஸ்' })).toContainText('ஒப்புதல் பெற்றது')
  await rp.keyboard.press('Escape')

  // undo: back to the built-in wording for everyone
  await sp.getByTestId('wording-view-live').click()
  const live = sp.getByTestId('wording-live').filter({ hasText: 'பிற பிராண்டுகளில் உங்கள் சைஸ்' })
  await expect(live).toBeVisible()
  sp.once('dialog', (d) => d.accept())
  await live.getByTestId('wording-undo').click()
  await expect(live).toHaveCount(0)
  await vp.evaluate(() => localStorage.setItem('fv.lang', 'ta'))
  await expect(async () => {                                                                       // the browser keeps the wording for up to a minute
    await vp.reload()
    await expect(vp.getByRole('heading', { name: TITLE_TA })).toBeVisible({ timeout: 10_000 })
  }).toPass({ timeout: 120_000, intervals: [5_000] })

  // staff add a reviewer from the console
  await sp.getByTestId('wording-view-reviewers').click()
  await sp.getByTestId('reviewer-email').fill(visitor.email)
  await sp.getByTestId('reviewer-form').getByText('Malayalam', { exact: true }).click()                 // the pill, as a person clicks it
  await expect(sp.getByTestId('reviewer-lang-ml')).toBeChecked()
  await sp.getByTestId('reviewer-save').click()
  await expect(sp.getByTestId('reviewer').filter({ hasText: visitor.email })).toContainText('Malayalam')
  await vp.reload()
  await expect(vp.getByTestId('review-toggle')).toBeVisible({ timeout: 30_000 })
  for (const p of [reviewer, staff, visitor]) await p.ctx.close()
})

test('tap accuracy: every line on real pages, tapped at the middle of its text', async ({ browser }) => {
  test.setTimeout(900_000)                                                                          // 21 pages, every line on each
  const { page, ctx } = await person(browser, 'Tap Tester', 'ta', { reviewer: 'en,ta,hi,te,kn,ml' })
  const pages = ['/studio', '/studio/sizes', '/studio/measurements', '/studio/settings', '/studio/fit-id', '/tailors', '/trends']
  const results: { page: string; lang: string; onScreen: number; listed: number; tried: number; right: number; wrong: string[] }[] = []
  await page.goto('/studio')
  for (const lang of ['ta', 'ml', 'en']) {
    await page.evaluate((l) => localStorage.setItem('fv.lang', l), lang)
    for (const path of pages) {
      await page.goto(path)
      await page.waitForLoadState('networkidle').catch(() => {})
      await reviewOn(page)
      await page.getByTestId('review-expand').click()                                                // fold the tools away
      await page.waitForTimeout(800)
      const r = await page.evaluate(async () => {
        const rv = (window as unknown as { __fvReview: {
          lineAt: (x: number, y: number) => { line: object } | null; linesOnScreen: () => object[]; shownLine: (i: number) => object | undefined } }).__fvReview
        const MARK = /\u2063([\u2061\u2062]+)\u2064/g
        const done = new Set<string>()
        let tried = 0, right = 0
        const wrong: string[] = []
        const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        for (let y = 0; y < document.documentElement.scrollHeight; y += Math.round(innerHeight * 0.7)) {
          scrollTo(0, y)
          await frame()
          const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
          for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
            const el = n.parentElement
            if (!el || el.closest('[data-review-ui]') || el.closest('option, select, textarea, script, style, title')) continue
            if (el.getBoundingClientRect().width <= 1) continue                                    // screen-reader-only text can't be tapped; 'Text on this page' lists it
            const marks = [...n.data.matchAll(MARK)]
            marks.forEach((m, k) => {
              const from = m.index! + m[0].length
              const to = k + 1 < marks.length ? marks[k + 1].index! : n!.data.length
              const seg = n!.data.slice(from, to)
              const first = seg.search(/\S/)
              if (first < 0) return
              const mid = from + first + Math.floor(seg.trim().length / 2)
              const range = document.createRange()
              range.setStart(n!, mid)
              range.setEnd(n!, Math.min(mid + 1, n!.data.length))
              const rect = [...range.getClientRects()].find((x) => x.width > 0 && x.height > 0)
              if (!rect) return
              const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2
              if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) return
              const top = document.elementFromPoint(cx, cy)
              if (!top || !(top === el || el.contains(top) || top.contains(el))) return                // covered by something else
              const id = `${parseInt(m[1].replace(/\u2061/g, '0').replace(/\u2062/g, '1'), 2)}@${cx | 0},${(cy + scrollY) | 0}`
              if (done.has(id)) return
              done.add(id)
              const expected = rv.shownLine(parseInt(m[1].replace(/\u2061/g, '0').replace(/\u2062/g, '1'), 2))
              const hit = rv.lineAt(cx, cy)
              tried++
              if (hit && hit.line === expected) right++
              else wrong.push(seg.trim().slice(0, 40))
            })
          }
        }
        scrollTo(0, 0)
        await frame()
        const all = new Set<object>()
        for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight) { scrollTo(0, y); await frame(); rv.linesOnScreen().forEach((l) => all.add(l)) }
        return { tried, right, wrong: wrong.slice(0, 10), listed: all.size }
      })
      results.push({ page: path, lang, onScreen: r.listed, listed: r.listed, tried: r.tried, right: r.right, wrong: r.wrong })
    }
  }
  mkdirSync('eval-results', { recursive: true })
  writeFileSync(`eval-results/phase18-tap-${test.info().project.name}.json`, JSON.stringify({ project: test.info().project.name, pages: results }, null, 1))
  const tried = results.reduce((a, b) => a + b.tried, 0)
  const right = results.reduce((a, b) => a + b.right, 0)
  console.log('TAP', test.info().project.name, tried, right, JSON.stringify(results.filter((r) => r.wrong.length).map((r) => [r.page, r.lang, r.wrong])))
  expect(tried).toBeGreaterThan(200)
  expect(right / tried).toBeGreaterThan(0.97)
  await ctx.close()
})

test('every shopper page fits a small phone in every language (long words wrap)', async ({ browser }) => {
  test.skip(!isMobile(), 'a phone check')
  test.setTimeout(600_000)
  const pages = ['/', '/studio', '/studio/sizes', '/studio/measurements', '/studio/settings', '/studio/fit-id', '/tailors', '/trends', '/size-report', '/try-on']
  const wide: string[] = []
  for (const lang of ['ml', 'ta', 'te', 'kn', 'hi', 'en']) {
    const { page, ctx } = await person(browser, 'Small Phone', lang)
    await page.setViewportSize({ width: 360, height: 780 })
    for (const p of pages) {
      await page.goto(p)
      await page.waitForLoadState('networkidle').catch(() => {})
      await page.waitForTimeout(500)
      const w = await page.evaluate(() => document.documentElement.scrollWidth)
      if (w > 362) wide.push(`${lang} ${p} ${w}px`)
    }
    await ctx.close()
  }
  expect(wide).toEqual([])
})
