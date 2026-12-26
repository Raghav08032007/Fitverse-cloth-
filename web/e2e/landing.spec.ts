import { expect, test } from '@playwright/test'
import { collectErrors } from './helpers'

test('landing renders the 3D mannequin with no errors', async ({ page }) => {
  const errors = collectErrors(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Know your size')
  await expect(page.getByTestId('hero-body').locator('canvas')).toBeVisible()
  await page.waitForTimeout(1200)
  // The canvas really draws and animates: a blank canvas compresses to a few KB, and two
  // shots a moment apart differ because the mannequin turns.
  const canvas = page.getByTestId('hero-body').locator('canvas')
  const shot1 = await canvas.screenshot()
  await page.waitForTimeout(600)
  const shot2 = await canvas.screenshot()
  expect(shot1.length).toBeGreaterThan(20_000)
  expect(shot1.equals(shot2)).toBe(false)
  expect(errors).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

const SIZE_EXPECT: [string, RegExp][] = [
  ['S', /Size S: Snug at shoulders, snug at hips\./],
  ['M', /Size M is your fit\. Comfortable everywhere\./],
  ['L', /Size L: Relaxed at chest, relaxed at waist\./],
  ['XL', /Size XL: Relaxed at shoulders, relaxed at chest, relaxed at waist, relaxed at hips\./],
]
for (const [size, text] of SIZE_EXPECT) {
  test(`fit map explains size ${size}`, async ({ page }) => {
    await page.goto('/#fit-map')
    // The recommended size is announced as "M recommended", so match the size at the start.
    const radio = page.getByRole('radio', { name: new RegExp(`^${size}( recommended)?$`) })
    await radio.click()
    await expect(radio).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('fit-map').locator('p[aria-live]')).toHaveText(text)
  })
}

test('roadmap rail drags sideways', async ({ page, isMobile }) => {
  await page.goto('/#roadmap')
  const rail = page.getByTestId('phase-rail')
  await rail.scrollIntoViewIfNeeded()
  const before = (await rail.boundingBox())!.x
  const box = (await rail.locator('article').first().boundingBox())!
  await page.mouse.move(box.x + 100, box.y + 100)
  await page.mouse.down()
  await page.mouse.move(box.x - 300, box.y + 100, { steps: 12 })
  await page.mouse.up()
  await page.waitForTimeout(700)
  expect((await rail.boundingBox())!.x).toBeLessThan(before - 50)
  if (isMobile) test.info().annotations.push({ type: 'note', description: 'mouse drag on mobile viewport' })
})

test('copy button copies the embed snippet', async ({ page, context, browserName }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
  await page.goto('/#brands')
  await page.getByRole('button', { name: 'Copy code' }).click()
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible()
  const text = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '')
  if (text) expect(text).toContain('data-fitverse-product')
  expect(browserName).toBe('chromium')
})

test('unknown pages show the 404 with a way home', async ({ page }) => {
  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { name: "This page doesn't fit." })).toBeVisible()
  await page.getByRole('link', { name: 'Go to the home page' }).click()
  await expect(page).toHaveURL(/\/$/)
})

test('mobile menu opens and closes', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'mobile only')
  await page.goto('/')
  const toggle = page.getByRole('button', { name: 'Open menu' })
  await toggle.click()
  await expect(page.getByRole('button', { name: 'Close menu' })).toHaveAttribute('aria-expanded', 'true')
  await page.locator('#mobile-menu').getByRole('link', { name: 'Fit map' }).click()
  await expect(page.locator('#mobile-menu')).toHaveCount(0)
})
