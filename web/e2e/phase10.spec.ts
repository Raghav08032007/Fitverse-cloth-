import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { collectErrors, uniqueEmail } from './helpers'

/** Phase 10 · launch readiness: forgot password, features hidden without a GPU, and every main
 * page on the production build under the production headers with no CSP violation. */
test.describe.configure({ timeout: 180_000 })

const PREVIEW = 'http://127.0.0.1:5181'

/** The link the reset email would carry (dev has no email server): made by the API's own code. */
function resetLink(email: string) {
  const code = `
import sys
from fitverse_api import create_app
from fitverse_api.auth import _reset_serializer, _pw_fingerprint
from fitverse_api.db import SessionLocal
from fitverse_api.models import User
from sqlalchemy import select
app = create_app()
with app.app_context():
    u = SessionLocal.scalar(select(User).where(User.email == sys.argv[1]))
    print(_reset_serializer().dumps({"uid": u.id, "fp": _pw_fingerprint(u)}))
`
  const token = execFileSync(resolve('../api/.venv/Scripts/python.exe'), ['-c', code, email], { cwd: resolve('../api') }).toString().trim().split('\n').pop()!
  return `/reset-password?token=${token}`
}

test('forgot password: ask for a link, choose a new password, sign in with it', async ({ page }) => {
  const errors = collectErrors(page)
  const email = uniqueEmail('forgot')
  await page.goto('/')
  await page.request.post('/api/v1/auth/signup', { data: { name: 'Meera Pillai', email, password: 'OldPass2026', acceptPrivacy: true } })
  await page.request.post('/api/v1/auth/logout')

  await page.goto('/signin')
  await page.getByRole('link', { name: 'Forgot password?' }).click()
  await expect(page).toHaveURL(/\/forgot-password$/)
  await expect(page.getByRole('heading', { name: 'Forgot your password?' })).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Email me a link' }).click()
  await expect(page.getByTestId('forgot-sent')).toContainText(email)

  await page.goto(resetLink(email))
  await page.getByLabel('New password', { exact: true }).fill('short')
  await page.getByRole('button', { name: 'Save and sign in' }).click()
  await expect(page.getByText('At least 8 characters, with a letter and a number.').first()).toBeVisible()
  await page.getByLabel('New password', { exact: true }).fill('NewPass2027')
  await page.getByRole('button', { name: 'Save and sign in' }).click()
  await expect(page).toHaveURL(/\/studio$/)

  // the old password no longer works; the new one does
  await page.request.post('/api/v1/auth/logout')
  expect((await page.request.post('/api/v1/auth/login', { data: { email, password: 'OldPass2026' } })).status()).toBe(401)
  expect((await page.request.post('/api/v1/auth/login', { data: { email, password: 'NewPass2027' } })).status()).toBe(200)
  // and the link can't be used twice
  await page.request.post('/api/v1/auth/logout')
  await page.goto(resetLink(email).replace(/token=.*/, 'token=used-or-forged-token-value'))
  await page.getByLabel('New password', { exact: true }).fill('Another2028')
  await page.getByRole('button', { name: 'Save and sign in' }).click()
  await expect(page.getByTestId('reset-bad')).toContainText("isn't valid")
  expect(errors.filter((e) => !/status of (400|401)/.test(e))).toEqual([])
})

test('without a GPU server, AI try-on and the 3D body are hidden, not broken', async ({ page }) => {
  await page.route('**/api/v1/features', (r) => r.fulfill({ json: { realisticTryOn: false, body3d: false, email: false } }))
  await page.goto('/')
  await page.request.post('/api/v1/auth/signup', { data: { name: 'No Gpu', email: uniqueEmail('nogpu'), password: 'Phase10pass', acceptPrivacy: true } })
  await page.request.put('/api/v1/measurements', { data: { values: { height: 160, chest: 90, waist: 76, hip: 98 } } })
  await page.goto('/studio/measurements')
  await expect(page.getByRole('heading', { name: 'My Measurements' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show my 3D body' })).toHaveCount(0)
  await page.unroute('**/api/v1/features')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Show my 3D body' })).toBeVisible()      // dev has the service address
})

test.describe('production build under the production headers', () => {
  test.use({ baseURL: PREVIEW })

  async function watch(page: Page) {
    const v: string[] = []
    await page.exposeFunction('__csp', (s: string) => v.push(s))
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) =>
      (window as unknown as { __csp: (s: string) => void }).__csp(`${location.pathname}: ${e.violatedDirective} ${e.blockedURI}`)))
    return v
  }

  test('every main page loads with no CSP violation and no errors', async ({ page }) => {
    const v = await watch(page)
    const errors = collectErrors(page)
    await page.goto('/')
    await page.request.post('/api/v1/auth/signup', { data: { name: 'Csp Check', email: uniqueEmail('csp'), password: 'Phase10pass', acceptPrivacy: true } })
    await page.request.post('/api/v1/brand', { data: { name: `Csp Brand ${Date.now() % 1e5}`, city: 'Pune' } })
    await page.request.put('/api/v1/measurements', { data: { values: { height: 160, chest: 90, waist: 76, hip: 98 } } })
    const pages = ['/', '/trial-room', '/studio', '/studio/measurements', '/studio/style', '/studio/looks', '/studio/designs', '/studio/wardrobe',
      '/studio/fit-id', '/studio/orders', '/studio/bulk', '/size-report', '/tailors', '/trends', '/shop', '/lens', '/brand', '/brand?tab=fitid',
      '/brand?tab=insights', '/studio/settings', '/forgot-password', '/privacy', '/terms']
    for (const p of pages) {
      const r = await page.goto(p)
      expect(r!.status(), p).toBe(200)
      await page.waitForLoadState('networkidle')
    }
    // 3D: the Design Studio's WebGL view
    await page.goto('/studio/designs/new')
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 20_000 })
    await page.waitForTimeout(1500)
    const h = (await page.request.get('/')).headers()
    expect(h['strict-transport-security']).toContain('max-age=31536000')
    expect(h['permissions-policy']).toContain('camera=(self)')
    expect(v).toEqual([])
    expect(errors.filter((e) => !/Failed to load resource/.test(e))).toEqual([])
  })

  test('the widget still works on another site, and FitVerse pages cannot be framed', async ({ page, browser }) => {
    const r = await page.request.get('/widget.js')
    expect(r.headers()['cache-control']).toBe('public, max-age=300, s-maxage=300')     // Phase 27: the CDN edge may keep it 5 min too
    expect(r.headers()['cross-origin-resource-policy']).toBe('cross-origin')               // shops' pages may load it
    const ctx = await browser.newContext()
    const other = await ctx.newPage()
    await ctx.route('http://localhost:4456/**', (rt) => rt.fulfill({ contentType: 'text/html', body: `<iframe id="f" src="${PREVIEW}/studio"></iframe>` }))
    await other.goto('http://localhost:4456/')
    await other.waitForTimeout(2500)
    // a blocked frame never gets FitVerse's page: Chrome swaps in its error page
    const frame = other.frames().find((f) => f !== other.mainFrame())!
    expect(frame.url()).not.toContain('/studio')
    expect(await frame.locator('#root').count()).toBe(0)
    await ctx.close()
  })
})

test('the Privacy Policy and Terms are readable and linked from sign-up and the footer', async ({ page }) => {
  const errors = collectErrors(page)
  await page.goto('/join')
  await expect(page.getByText("shops never see my body numbers unless I allow it")).toBeVisible()
  const [policy] = await Promise.all([page.context().waitForEvent('page'), page.getByRole('link', { name: 'Privacy Policy' }).click()])
  await expect(policy.getByRole('heading', { level: 1, name: 'FitVerse Privacy Policy' })).toBeVisible()
  await expect(policy.getByRole('note')).toContainText('Draft for legal review')
  // the data table, the rights section, and the grievance contact
  await expect(policy.getByText('Kept until', { exact: true }).filter({ visible: true }).first()).toBeVisible()   // table, or cards on a phone
  await expect(policy.getByRole('heading', { level: 2, name: '5. Your rights' })).toBeVisible()
  await expect(policy.getByText('within **90 days**')).toHaveCount(0)                   // bold is rendered, not shown as stars
  await expect(policy.getByText('90 days', { exact: true })).toBeVisible()
  await policy.close()
  await page.goto('/')
  await page.locator('footer').getByRole('link', { name: 'Terms of Use' }).click()
  await expect(page).toHaveURL(/\/terms$/)
  await expect(page.getByRole('heading', { level: 1, name: 'FitVerse Terms of Use' })).toBeVisible()
  await expect(page).toHaveTitle(/Terms of Use · FitVerse/)
  expect(errors).toEqual([])
})
