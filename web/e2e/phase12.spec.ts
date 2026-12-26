import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 12 · Winning brands: the For brands page (live size demo, pricing, Book a demo), joining
 * through an invite link (30-day trial), the set-up checklist, referral rewards, and the staff side.
 */
test.describe.configure({ timeout: 180_000 })

const API = resolve('../api')
const PY = resolve('../api/.venv/Scripts/python.exe')
const manage = (...args: string[]) => execFileSync(PY, ['manage.py', ...args], { cwd: API, encoding: 'utf8' })
const endTrial = (email: string) => execFileSync(PY, ['-c', `
import sys
from datetime import timedelta
from sqlalchemy import select
from fitverse_api import create_app, billing
from fitverse_api.db import SessionLocal, utcnow
from fitverse_api.models import Brand, User
app = create_app()
with app.app_context():
    u = SessionLocal.scalar(select(User).where(User.email == sys.argv[1]))
    b = SessionLocal.scalar(select(Brand).where(Brand.owner_id == u.id))
    billing.subscription(b).trial_ends_at = utcnow() - timedelta(days=1)
    SessionLocal.commit()
`, email], { cwd: API, encoding: 'utf8' })

const SHIRT = {
  sku: 'E2E-KUR-12', name: 'Indigo block-print kurta', category: 'kurta', fitStyle: 'regular', priceInr: 1499,
  sizes: [
    { label: 'S', chest: 98, waist: 92, hip: 100, shoulder: 40, sleeve: 58 },
    { label: 'M', chest: 104, waist: 98, hip: 106, shoulder: 42, sleeve: 59.5 },
    { label: 'L', chest: 110, waist: 104, hip: 112, shoulder: 44, sleeve: 61 },
  ],
}
const DETAILS = { legalName: 'Test Textiles LLP', stateCode: '33', address: '5 Big Bazaar Street, Tiruchirappalli 620008' }

async function api(page: Page, method: 'get' | 'post' | 'put', url: string, data?: unknown) {
  const r = await page.request[method](`/api/v1${url}`, data !== undefined ? { data } : undefined)
  expect(r.ok(), `${method} ${url}: ${r.status()} ${await r.text()}`).toBeTruthy()
  return r.json()
}

/** A brand that will invite others; returns its invite code. Signed in as that brand's owner. */
async function referrer(page: Page, name: string) {
  await page.goto('/')
  const email = uniqueEmail('ref12')
  expect((await page.request.post('/api/v1/auth/signup', { data: { name: 'Meera Inviter', email, password: 'Phase12pass', acceptPrivacy: true } })).status()).toBe(201)
  await api(page, 'post', '/brand', { name, city: 'Trichy' })
  const r = await api(page, 'get', '/brand/referrals')
  return { email, code: r.code as string }
}

test('For brands page: invite note, live size demo, pricing, FAQ, Book a demo', async ({ page }, info) => {
  const errors = collectErrors(page)
  const ref = await referrer(page, `Thanjai Threads ${info.project.name} ${Date.now() % 1e5}`)
  await page.request.post('/api/v1/auth/logout')
  await page.goto(`/for-brands?ref=${ref.code}`)
  await expect(page.getByTestId('invite-banner')).toContainText('invited you: 30 days free')
  await expect(page.getByRole('link', { name: 'Start 30 days free' }).first()).toBeVisible()

  // live demo: a bigger chest moves the suggested size up
  const demo = page.getByTestId('live-demo')
  await demo.scrollIntoViewIfNeeded()
  const before = await page.getByTestId('demo-size').textContent()
  await demo.getByLabel('Chest in cm').fill('112')
  await demo.getByLabel('Waist in cm').fill('100')
  await demo.getByLabel('Hips in cm').fill('112')
  await expect(page.getByTestId('demo-size')).not.toHaveText(before!)
  await expect(page.getByTestId('demo-size')).toHaveText(/take (L|XL)/)

  const pricing = page.getByTestId('pricing')
  await pricing.scrollIntoViewIfNeeded()
  await expect(pricing).toContainText('₹1,999')
  await expect(pricing).toContainText('₹4,999')
  await expect(pricing).toContainText('10,000 size checks a month')

  await page.getByRole('button', { name: 'Do I see my customers\' body measurements?' }).click()
  await expect(page.getByText('You see the size we suggest')).toBeVisible()

  // Book a demo: checks, then thanks
  const form = page.getByTestId('demo-form')
  await form.scrollIntoViewIfNeeded()
  await form.getByRole('button', { name: 'Book my demo' }).click()
  await expect(form.getByText(/at least 2 characters|valid email/i).first()).toBeVisible()
  await form.getByLabel('Your name').fill('Lakshmi Narayanan')
  await form.getByLabel('Brand or shop').fill(`Lakshmi Silks ${info.project.name}`)
  await form.getByLabel('Work email').fill(uniqueEmail('demo12'))
  await form.getByLabel('Mobile (optional)').fill('94431 22334')
  await form.getByLabel('City (optional)').fill('Kumbakonam')
  await form.getByRole('button', { name: '50 to 500' }).click()
  await form.getByRole('button', { name: 'Both' }).click()
  await form.getByRole('button', { name: 'Book my demo' }).click()
  await expect(page.getByTestId('demo-done')).toContainText('one working day')

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBe(0)
  // phones at 3x are taller than Chromium can draw in one full-page capture, so shoot the form there
  if (info.project.name === 'desktop') await page.screenshot({ path: 'test-results/phase12-for-brands-desktop.png', fullPage: true })
  else await page.getByTestId('demo-done').screenshot({ path: 'test-results/phase12-for-brands-mobile.png' })
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
})

test('joining by invite: 30-day trial, checklist, and the referrer earns a free month', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'one full journey is enough; the pages are checked on phones above')
  const ref = await referrer(page, `Kaveri Cottons ${Date.now() % 1e5}`)
  await page.request.post('/api/v1/auth/logout')

  // a new brand arrives from the invite link and signs up through the page
  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:5180', viewport: { width: 1440, height: 900 } })
  const nb = await ctx.newPage()
  const errors = collectErrors(nb)
  await nb.goto(`/for-brands?ref=${ref.code}`)
  await nb.getByRole('link', { name: 'Start 30 days free' }).first().click()
  await expect(nb).toHaveURL(/\/join\?for=brand/)
  await expect(nb.getByRole('heading', { name: 'Create your FitVerse account' })).toBeVisible()
  await expect(nb.getByTestId('live-demo')).toHaveCount(0)               // the old page has finished leaving
  const email = uniqueEmail('new12')
  await nb.getByLabel('Your name').fill('Arun Kumar')
  await nb.getByLabel('Email').fill(email)
  await nb.getByLabel('Password', { exact: true }).fill('Phase12pass')
  await nb.getByText('My privacy promise:').click()
  await nb.getByRole('button', { name: 'Create my profile' }).click()
  await expect(nb).toHaveURL(/\/brand$/)
  await expect(nb.getByTestId('onboarding-invite')).toContainText('30 days')
  const brandName = `Arun Handlooms ${Date.now() % 1e5}`
  await nb.getByLabel('Brand or shop name').fill(brandName)
  await nb.getByRole('button', { name: 'Create my Brand Hub' }).click()

  // the checklist starts empty and ticks as real things happen
  const list = nb.getByTestId('setup-checklist')
  await expect(list).toContainText('0/6')
  await api(nb, 'post', '/brand/products', SHIRT)
  await api(nb, 'put', '/brand/billing/details', DETAILS)
  await nb.getByRole('tab', { name: 'QR Trial Tags' }).click()
  await expect(list).toContainText('3/6')
  await expect(nb.getByTestId('setup-product')).toHaveAttribute('data-done', 'true')
  await nb.getByTestId('setup-billing').click()
  await expect(nb).toHaveURL(/tab=billing/)
  const status = nb.getByTestId('plan-status')
  await expect(status).toContainText(/free until .* \((29|30) days left\)/)
  await expect(nb.getByLabel('Legal name of the business')).toHaveValue(DETAILS.legalName)   // saved elsewhere, shown here
  await expect(nb.getByTestId('invite-brands')).toContainText('one month free')
  await nb.screenshot({ path: 'test-results/phase12-brand-hub.png', fullPage: true })
  await list.getByRole('button', { name: 'Hide the set-up list' }).click()
  await expect(nb.getByTestId('setup-show')).toContainText('3 of 6')
  await nb.getByTestId('setup-show').click()
  await expect(list).toBeVisible()

  // the new brand pays after its trial: the referrer (not paying) gets Growth time
  endTrial(email)
  const sub = await api(nb, 'post', '/brand/billing/subscribe', { plan: 'starter' })
  const sid = String(sub.url).split('/').pop()
  await api(nb, 'post', `/dev/razorpay/${sid}/paid`)
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  await ctx.close()

  await page.request.post('/api/v1/auth/login', { data: { email: ref.email, password: 'Phase12pass' } })
  await page.goto('/brand?tab=billing')
  await expect(page.getByTestId('invite-joined')).toContainText(brandName)
  await expect(page.getByTestId('invite-joined')).toContainText('Paying')
  await expect(page.getByTestId('invite-rewards')).toContainText('Growth added to your plan')
  await expect(page.getByTestId('plan-status')).toContainText('On FitVerse')
})

test('staff: demo requests and referral refunds', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'staff use the console on a desktop')
  // a paying brand refers another, which pays: one refund owed
  const ref = await referrer(page, `Vaigai Weaves ${Date.now() % 1e5}`)
  const refName = (await api(page, 'get', '/brand')).brand.name as string
  endTrial(ref.email)
  await api(page, 'put', '/brand/billing/details', DETAILS)
  const s1 = String((await api(page, 'post', '/brand/billing/subscribe', { plan: 'starter' })).url).split('/').pop()
  await api(page, 'post', `/dev/razorpay/${s1}/paid`)
  await page.request.post('/api/v1/auth/logout')
  const email = uniqueEmail('ref12b')
  await page.request.post('/api/v1/auth/signup', { data: { name: 'Second Brand', email, password: 'Phase12pass', acceptPrivacy: true } })
  await api(page, 'post', '/brand', { name: `Second Weaves ${Date.now() % 1e5}`, ref: ref.code })
  endTrial(email)
  await api(page, 'put', '/brand/billing/details', DETAILS)
  const s2 = String((await api(page, 'post', '/brand/billing/subscribe', { plan: 'growth' })).url).split('/').pop()
  await api(page, 'post', `/dev/razorpay/${s2}/paid`)
  const company = `Demo Co ${Date.now() % 1e6}`
  await api(page, 'post', '/demo-requests', { name: 'Ravi Shankar', email: uniqueEmail('demo12b'), company, city: 'Erode' })

  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:5180', viewport: { width: 1440, height: 900 } })
  const s = await ctx.newPage()
  await s.goto('/')
  const staff = uniqueEmail('staff12')
  await s.request.post('/api/v1/auth/signup', { data: { name: 'Staff Twelve', email: staff, password: 'Phase12pass', acceptPrivacy: true } })
  manage('admin', 'grant', staff)
  try {
    await s.goto('/admin')
    await expect(s.getByTestId('admin-health')).toContainText('Winning brands')
    await s.getByRole('tab', { name: 'Demos & referrals' }).click()
    const card = s.getByTestId('admin-demos').locator('li', { hasText: company })
    await expect(card).toContainText('Ravi Shankar')
    await card.getByPlaceholder(/Note/).fill('Visit on Friday')
    await card.getByRole('button', { name: 'Mark contacted' }).click()
    await expect(s.getByTestId('admin-demos').locator('li', { hasText: company })).toContainText('contacted')

    const reward = s.getByTestId('admin-rewards').locator('li', { hasText: refName })
    await expect(reward).toContainText('One month to refund')
    s.once('dialog', (d) => d.accept())
    await reward.getByRole('button', { name: 'Mark refunded' }).click()
    await expect(s.getByTestId('admin-rewards').locator('li', { hasText: refName })).toContainText('Refunded')
    await s.screenshot({ path: 'test-results/phase12-admin-demos.png', fullPage: true })
    await s.getByRole('tab', { name: 'Audit log' }).click()
    for (const a of ['update_demo', 'refund_referral']) await expect(s.getByTestId('admin-audit')).toContainText(a)
  } finally {
    manage('admin', 'revoke', staff)
    await ctx.close()
  }
})
