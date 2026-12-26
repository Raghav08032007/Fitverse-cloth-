import { expect, test, type Browser, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 11 · Run the business: plans and the Growth trial, the payment page (development simulator
 * standing in for Razorpay), GST invoices, plan gates with upgrade prompts, and the staff console.
 */
test.describe.configure({ timeout: 180_000 })

const API = resolve('../api')
const PY = resolve('../api/.venv/Scripts/python.exe')
const manage = (...args: string[]) => execFileSync(PY, ['manage.py', ...args], { cwd: API, encoding: 'utf8' })
/** Ends a brand's 14-day trial (no clock to wind in a browser test). */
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
    s = billing.subscription(b)
    s.trial_ends_at = utcnow() - timedelta(days=1)
    SessionLocal.commit()
`, email], { cwd: API, encoding: 'utf8' })

const SHIRT = {
  sku: 'E2E-KUR-11', name: 'Saffron linen kurta', category: 'kurta', fitStyle: 'regular', priceInr: 1899,
  sizes: [
    { label: 'S', chest: 98, waist: 92, hip: 100, shoulder: 40, sleeve: 58 },
    { label: 'M', chest: 104, waist: 98, hip: 106, shoulder: 42, sleeve: 59.5 },
    { label: 'L', chest: 110, waist: 104, hip: 112, shoulder: 44, sleeve: 61 },
  ],
}

async function api(page: Page, method: 'get' | 'post' | 'put' | 'delete', url: string, data?: unknown) {
  const r = await page.request[method](`/api/v1${url}`, data !== undefined ? { data } : undefined)
  expect(r.ok(), `${method} ${url}: ${r.status()} ${await r.text()}`).toBeTruthy()
  return r.status() === 204 ? null : r.json()
}

async function brandOwner(page: Page, brand: string) {
  await page.goto('/')
  const email = uniqueEmail('brand11')
  expect((await page.request.post('/api/v1/auth/signup', { data: { name: 'Kavya Brand', email, password: 'Phase11pass', acceptPrivacy: true } })).status()).toBe(201)
  const b = await api(page, 'post', '/brand', { name: brand, city: 'Coimbatore' })
  await api(page, 'post', '/brand/products', SHIRT)
  return { email, slug: b.brand.slug as string }
}

test('trial, billing details, payment page, invoice', async ({ page }, info) => {
  const errors = collectErrors(page)
  const { email } = await brandOwner(page, `Kovai Looms ${info.project.name} ${Date.now() % 1e5}`)
  await page.goto('/brand?tab=billing')

  // a new brand is on a Growth trial: ring, status and the three plans
  const status = page.getByTestId('plan-status')
  await expect(status).toContainText('Free trial')
  await expect(status).toContainText('Growth plan')
  await expect(page.getByTestId('usage-used')).toHaveText('0')
  for (const p of ['free', 'starter', 'growth']) await expect(page.getByTestId(`plan-${p}`)).toBeVisible()
  await expect(page.getByTestId('plan-starter')).toContainText('₹1,999')
  await expect(page.getByTestId('plan-starter')).toContainText('2,000 size checks a month')

  // choosing a plan before billing details asks for them
  await page.getByTestId('plan-starter').getByRole('button', { name: 'Choose Starter' }).click()
  await expect(page.getByRole('alert')).toContainText('Add your billing details first')

  const form = page.locator('#billing-details')
  await form.getByLabel('Legal name of the business').fill('Kovai Looms LLP')
  await form.getByLabel('GSTIN (optional)').fill('27AAPFU0939F1ZW')          // wrong check character
  await form.getByLabel('State (place of supply)').selectOption({ label: 'Tamil Nadu' })
  await form.getByLabel('Billing address').fill('18 Oppanakara Street, Coimbatore 641001')
  await form.getByRole('button', { name: 'Save billing details' }).click()
  await expect(form).toContainText(/GSTIN/i)
  await form.getByLabel('GSTIN (optional)').fill('')
  await form.getByRole('button', { name: 'Save billing details' }).click()
  await expect(page.getByText('Billing details saved')).toBeVisible()

  // Razorpay's page (the simulator in development): card set up during the trial
  await page.getByTestId('plan-starter').getByRole('button', { name: 'Choose Starter' }).click()
  await expect(page).toHaveURL(/\/dev\/razorpay\/sub_sim/)
  await expect(page.getByTestId('dev-razorpay')).toBeVisible()
  const sid = page.url().split('/').pop()!
  await page.getByTestId('sim-pay').click()
  await expect(page).toHaveURL(/\/brand\?tab=billing/)
  await expect(page.getByTestId('plan-status')).toContainText('Payment is set up')
  await expect(page.getByTestId('plan-starter')).toContainText('Your plan')

  // the trial ends and Razorpay charges: invoice appears and opens
  await api(page, 'post', `/dev/razorpay/${sid}/paid`)
  await page.reload()
  await expect(page.getByTestId('plan-status')).toContainText('Starter plan')
  await expect(page.getByTestId('plan-status')).toContainText('Active')
  const inv = page.getByTestId('invoice-list').getByRole('link').first()
  await expect(inv).toContainText('₹1,999.00')
  await inv.click()
  await expect(page).toHaveURL(/\/brand\/invoices\/FV\//)
  await expect(page.getByTestId('invoice-number')).toHaveText(/^FV\/\d\d-\d\d\/\d{5}$/)
  await expect(page.getByTestId('invoice-total')).toHaveText('₹1,999.00')
  await expect(page.getByTestId('invoice')).toContainText('Kovai Looms LLP')
  await expect(page.getByTestId('invoice')).toContainText('Rupees one thousand nine hundred ninety-nine only')
  // printing shows only the invoice
  await page.emulateMedia({ media: 'print' })
  await expect(page.locator('header').first()).toBeHidden()
  await expect(page.getByTestId('print-invoice')).toBeHidden()
  await expect(page.getByTestId('invoice')).toBeVisible()
  await page.emulateMedia({ media: 'screen' })
  if (info.project.name === 'desktop') await page.screenshot({ path: 'test-results/phase11-invoice.png', fullPage: true })

  // someone else gets "not found"
  const number = (await page.getByTestId('invoice-number').textContent())!
  const other = await page.context().browser()!.newContext({ baseURL: 'http://127.0.0.1:5180' })
  const op = await other.newPage()
  await op.request.post('/api/v1/auth/signup', { data: { name: 'Nosy Person', email: uniqueEmail('nosy'), password: 'Phase11pass', acceptPrivacy: true } })
  expect((await op.request.get(`/api/v1/brand/invoices/${number}`)).status()).toBe(404)
  await other.close()

  // cancel runs to the end of the paid month
  await page.goto('/brand?tab=billing')
  page.once('dialog', (d) => d.accept())
  await page.getByTestId('cancel-plan').click()
  await expect(page.getByTestId('plan-status')).toContainText('Ends soon')
  if (info.project.name === 'desktop') await page.screenshot({ path: 'test-results/phase11-billing.png', fullPage: true })
  expect(email).toContain('@')
  expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
})

test('after the trial: gated tools show the plan they need', async ({ page }) => {
  const { email } = await brandOwner(page, `Madurai Weaves ${Date.now() % 1e5}`)
  endTrial(email)
  await page.goto('/brand?tab=insights')
  const note = page.getByTestId('upgrade-note')
  await expect(note).toContainText('Insights come with the Growth plan')
  await note.getByRole('button', { name: 'See plans' }).click()
  await expect(page).toHaveURL(/tab=billing/)
  await expect(page.getByTestId('plan-status')).toContainText('Free plan')

  await page.goto('/brand?tab=widget')
  await page.getByRole('radio', { name: 'Secret (server)' }).click()
  await page.getByRole('button', { name: 'Create key' }).click()
  await expect(page.getByTestId('upgrade-note')).toContainText('Starter plan')

  // shoppers are never blocked: the product page still suggests a size
  const shop = await api(page, 'get', '/brand')
  const r = await page.request.get(`/api/v1/p/${shop.brand.slug}/${SHIRT.sku}`)
  expect(r.status()).toBe(200)
})

async function staff(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:5180', viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  await page.goto('/')
  const email = uniqueEmail('staff11')
  expect((await page.request.post('/api/v1/auth/signup', { data: { name: 'Staff Member', email, password: 'Phase11pass', acceptPrivacy: true } })).status()).toBe(201)
  expect(manage('admin', 'grant', email)).toContain('can now open')
  return Object.assign(page, { email, ctx })
}

test('admin console: numbers, brand actions, moderation, support, audit', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'staff use the console on a desktop')
  const owner = await brandOwner(page, `Salem Silks ${Date.now() % 1e5}`)
  const brandName = (await api(page, 'get', '/brand')).brand.name as string

  // not staff: no link, the page sends you away, the API pretends it doesn't exist
  await page.goto('/studio')
  await expect(page.getByTestId('nav-admin')).toHaveCount(0)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/studio/)
  expect((await page.request.get('/api/v1/admin/overview')).status()).toBe(404)

  const s = await staff(browser)
  const errors = collectErrors(s)
  try {
    await s.goto('/studio')
    await s.getByTestId('nav-admin').click()
    await expect(s).toHaveURL(/\/admin/)
    await expect(s.getByTestId('admin-health')).toContainText('Monthly recurring')
    await expect(s.getByTestId('admin-health')).toContainText('Photo jobs now')
    await s.screenshot({ path: 'test-results/phase11-admin-health.png', fullPage: true })

    // brands: find, extend the trial, give free time, pause and unpause
    await s.getByRole('tab', { name: 'Brands & billing' }).click()
    await s.getByPlaceholder('Brand name or owner email').fill(owner.email)
    await s.getByTestId('admin-brands').getByRole('button', { name: brandName }).click()
    const panel = s.getByTestId('admin-brand')
    await expect(panel).toContainText(owner.email)
    await panel.getByLabel(/Why/).fill('Asked for more time at the expo')
    await panel.getByTestId('extend-trial').click()
    await expect(s.getByText('Trial extended')).toBeVisible()
    await panel.getByLabel(/Why/).fill('Sorry for the outage')
    await panel.getByTestId('give-credit').click()
    await expect(panel).toContainText('until')
    await expect(panel.getByText('comp', { exact: true })).toBeVisible()

    await panel.getByLabel(/Why/).fill('Selling counterfeit products')
    s.once('dialog', (d) => d.accept())
    await panel.getByTestId('pause').click()
    await expect(panel.getByTestId('unpause')).toBeVisible()
    expect((await page.request.get(`/api/v1/p/${owner.slug}/${SHIRT.sku}`)).status()).toBe(404)
    await page.goto('/brand')
    await expect(page.getByTestId('plan-banner')).toContainText('Selling counterfeit products')
    await panel.getByTestId('unpause').click()
    await expect(panel.getByTestId('pause')).toBeVisible()
    expect((await page.request.get(`/api/v1/p/${owner.slug}/${SHIRT.sku}`)).status()).toBe(200)
    await s.screenshot({ path: 'test-results/phase11-admin-brand.png', fullPage: true })

    // plans and moderation load
    await s.getByRole('tab', { name: 'Plans' }).click()
    await expect(s.getByTestId('admin-plan-starter')).toBeVisible()
    await s.getByRole('tab', { name: 'Moderation' }).click()
    await expect(s.getByTestId('mod-tailors')).toBeVisible()

    // support lookup: facts only, and sign the person out everywhere
    await s.getByRole('tab', { name: 'Support lookup' }).click()
    await s.getByLabel('Their email').fill(owner.email)
    await s.getByRole('button', { name: 'Look up' }).click()
    const acc = s.getByTestId('support-account')
    await expect(acc).toContainText('Kavya Brand')
    await expect(acc).toContainText(brandName)
    s.once('dialog', (d) => d.accept())
    await acc.getByTestId('support-signout').click()
    await expect(s.getByText('Signed out everywhere')).toBeVisible()
    expect((await page.request.get('/api/v1/auth/session')).ok()).toBeTruthy()
    expect((await (await page.request.get('/api/v1/auth/session')).json()).user).toBeNull()

    // every one of those is in the audit log with the staff member's email
    await s.getByRole('tab', { name: 'Audit log' }).click()
    const log = s.getByTestId('admin-audit')
    for (const a of ['extend_trial', 'give_credit', 'pause_brand', 'unpause_brand', 'support_lookup', 'sign_out_everywhere']) await expect(log).toContainText(a)
    await expect(log).toContainText(s.email)
    expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  } finally {
    manage('admin', 'revoke', s.email)          // leave no staff accounts behind in the dev database
    await s.ctx.close()
  }
})
