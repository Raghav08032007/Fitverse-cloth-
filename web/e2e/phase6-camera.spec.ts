import { expect, test, type Page } from '@playwright/test'

// "camera" project: the webcam is fed from e2e/fixtures/camera.y4m (a real public-domain photo).
// Frame rate of the live Trial Room with nothing on, then with makeup and hair colour on.

async function fps(page: Page, ms = 6000) {
  const a = await page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0)
  await page.waitForTimeout(ms)
  const b = await page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0)
  return ((b - a) * 1000) / ms
}

test('live camera: frame rate with makeup and hair colour on', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/trial-room?tab=look')
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await expect(page.getByTestId('tracking')).toHaveText(/Tracking you/, { timeout: 60_000 })
  await page.waitForTimeout(2000)
  const plain = await fps(page)
  await page.getByRole('button', { name: 'Classic red lipstick' }).click()
  await page.getByRole('button', { name: 'Kajal' }).click()
  await page.getByRole('radio', { name: 'Winged' }).click()
  await page.waitForTimeout(4000) // face tracker warms up
  const makeup = await fps(page)
  await page.getByRole('radio', { name: 'Hair colour' }).click()
  await page.getByRole('button', { name: 'Burgundy hair' }).click()
  await page.waitForTimeout(4000) // segmenter warms up
  const look = await fps(page)
  console.log('LIVE FPS', JSON.stringify({ plain: +plain.toFixed(1), makeupOnly: +makeup.toFixed(1), makeupAndHair: +look.toFixed(1), kept: +(look / plain).toFixed(2) }))
  // Turning the whole look on keeps the plain Trial Room's frame rate (this was 26 → 7 fps before
  // the segmenter moved to a worker and hair colour to the GPU).
  expect(look).toBeGreaterThan(15)
  expect(look / plain).toBeGreaterThan(0.8)
})
