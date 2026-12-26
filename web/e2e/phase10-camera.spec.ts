import { expect, test, type Page } from '@playwright/test'

/**
 * Phase 10 · the live camera under the production Content-Security-Policy (vercel.json), on the
 * production build (:5181). MediaPipe's WebAssembly, the segmenter Web Worker and the WebGL hair
 * shader must all run with no CSP violation. ("camera" project: fake webcam from a real photo.)
 */
test.use({ baseURL: 'http://127.0.0.1:5181' })

async function watchCsp(page: Page) {
  const violations: string[] = []
  await page.exposeFunction('__cspViolation', (v: string) => violations.push(v))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) =>
      (window as unknown as { __cspViolation: (v: string) => void }).__cspViolation(`${e.violatedDirective} ${e.blockedURI}`))
  })
  return violations
}

test('Trial Room camera, pose, makeup and hair colour run under the production CSP', async ({ page }) => {
  test.setTimeout(180_000)
  const violations = await watchCsp(page)
  const res = await page.goto('/trial-room?tab=look')
  expect(res!.headers()['content-security-policy']).toContain("script-src 'self' 'wasm-unsafe-eval'")
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await expect(page.getByTestId('tracking')).toHaveText(/Tracking you/, { timeout: 60_000 })
  await page.getByRole('button', { name: 'Classic red lipstick' }).click()
  await page.getByRole('radio', { name: 'Hair colour' }).click()
  await page.getByRole('button', { name: 'Burgundy hair' }).click()
  const a = await page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0)
  await page.waitForTimeout(5000)
  const b = await page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0)
  expect((b - a) / 5).toBeGreaterThan(5)                        // still drawing frames
  expect(violations).toEqual([])
})
