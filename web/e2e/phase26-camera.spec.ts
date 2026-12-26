import { expect, test } from '@playwright/test'
import { drawn, frames, makeShop, settled, shopper } from './phase26-helpers'

// Runs in the "camera" project: the webcam is a real photo played as video, so the whole live
// pipeline (pose tracking every frame, segmentation, cloth) runs. With the shopper standing
// still, everything drawn should stay put: this measures how steady the size drawing is.
test('a chosen size stays steady on a live camera', async ({ page, browser }) => {
  test.setTimeout(420_000)
  const shop = await makeShop(browser)
  await shopper(page)
  await page.goto(`/trial-room?product=${shop.slug}/${shop.sku}`)
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await expect(page.getByTestId('size-panel')).toHaveAttribute('data-state', 'ready', { timeout: 60_000 })
  await page.locator('[data-size="L"]').click()
  await settled(page, 'L')
  await page.waitForTimeout(1500) // let the outline and the cloth settle

  const ppc: number[] = [], hem: number[] = [], chest: number[] = [], waist: number[] = []
  const f0 = await page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0)
  const t0 = Date.now()
  for (let i = 0; i < 60; i++) {
    const d = await drawn(page)
    if (d?.drawn.ppc && d.drawn.hemCm) {
      ppc.push(d.drawn.ppc); hem.push(d.drawn.hemCm * d.drawn.ppc)          // where the hem is on screen (px)
      chest.push(d.drawn.levels.chest.cloth / d.drawn.levels.chest.body!)
      waist.push(d.drawn.levels.waist.cloth / d.drawn.levels.waist.body!)
    }
    await page.waitForTimeout(50)
  }
  const fps = (((await page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0)) - f0) * 1000) / (Date.now() - t0)
  const stats = (v: number[]) => {
    const m = v.reduce((a, b) => a + b, 0) / v.length
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length)
    return { mean: +m.toFixed(4), sd: +sd.toFixed(4), cvPct: +((sd / m) * 100).toFixed(2), range: +(Math.max(...v) - Math.min(...v)).toFixed(4) }
  }
  const hemPx = stats(hem)
  const hemJitterCm = +(hemPx.sd / stats(ppc).mean).toFixed(2)          // how far the hem moves, in cm on the body
  const out = { samples: ppc.length, fps: +fps.toFixed(1), ppc: stats(ppc), hemPx, hemJitterCm, chestRatio: stats(chest), waistRatio: stats(waist) }
  test.info().annotations.push({ type: 'steadiness', description: JSON.stringify(out) })
  expect(ppc.length).toBeGreaterThan(40)
  expect(out.ppc.cvPct).toBeLessThan(3)       // the cm scale holds within 3%
  expect(hemJitterCm).toBeLessThan(1)         // the hem stays within a centimetre
  expect(out.chestRatio.sd).toBeLessThan(0.01)
  await page.getByTestId('stage').screenshot({ path: test.info().outputPath('camera-l.png') })

  // frame rate: a plain size, a loose one (folds) and a tight one (strain lines), the same camera
  const rate: Record<string, number> = {}
  for (const label of ['M', 'XL', 'XS']) {
    await page.locator(`[data-size="${label}"]`).click()
    await settled(page, label)
    await frames(page, 5)
    const a = await page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0), ta = Date.now()
    await page.waitForTimeout(3000)
    const b = await page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0)
    rate[label] = +(((b - a) * 1000) / (Date.now() - ta)).toFixed(1)
  }
  test.info().annotations.push({ type: 'fps by size', description: JSON.stringify(rate) })
})
