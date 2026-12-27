import { expect, test, type Page } from '@playwright/test'
import { collectErrors } from './helpers'
import { BODY, CHART, drawn, frames, makeShop, settled, shopper } from './phase26-helpers'

// Phase 26: size-aware live try-on. Each size is drawn to its real measurements on the shopper.
test.describe.configure({ mode: 'serial' })
let shop: { slug: string; sku: string } | null = null
let bare: { slug: string; sku: string } | null = null

const expectedRatio = (g: number, b: number) => Math.max(1.01, g / b)
const ride = (label: string) => { const c = CHART.find((x) => x.label === label)!; return Math.min(6, Math.max(0, BODY.chest - c.chest, BODY.waist - c.waist) * 0.5) }

async function openWithPhoto(page: Page, slug: string, sku: string) {
  await page.goto(`/trial-room?product=${slug}/${sku}`)
  await expect(page.getByRole('heading', { name: /Indigo cotton shirt/ })).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front.jpg')
}

/** Mean colour of a small patch of the canvas. */
const patch = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => {
  const c = document.querySelector('[data-testid=stage] canvas') as HTMLCanvasElement
  const d = c.getContext('2d')!.getImageData(Math.round(x) - 4, Math.round(y) - 4, 9, 9).data
  let r = 0, g = 0, b = 0
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2] }
  const n = d.length / 4
  return { r: r / n, g: g / n, b: b / n }
}, [x, y])

/** Width (px) of the region the cloth changes along canvas row y, through x. */
const clothRun = (page: Page, before: number[], y: number, x: number) => page.evaluate(([before, y, x]) => {
  const c = document.querySelector('[data-testid=stage] canvas') as HTMLCanvasElement
  const row = c.getContext('2d')!.getImageData(0, Math.round(y as number), c.width, 1).data
  const b = before as number[]
  const changed = (i: number) => Math.abs(row[i * 4] - b[i * 4]) + Math.abs(row[i * 4 + 1] - b[i * 4 + 1]) + Math.abs(row[i * 4 + 2] - b[i * 4 + 2]) > 60
  let l = Math.round(x as number), r = l, gap = 0
  for (let i = l; i > 0; i--) { if (changed(i)) { l = i; gap = 0 } else if (++gap > 4) break }
  gap = 0
  for (let i = r; i < c.width; i++) { if (changed(i)) { r = i; gap = 0 } else if (++gap > 4) break }
  return r - l + 1
}, [before, y, x] as [number[], number, number])
const rowPixels = (page: Page, y: number) => page.evaluate((y) => {
  const c = document.querySelector('[data-testid=stage] canvas') as HTMLCanvasElement
  return Array.from(c.getContext('2d')!.getImageData(0, Math.round(y), c.width, 1).data)
}, y)

test('each size is drawn to its real measurements on the shopper', async ({ page, browser }) => {
  test.setTimeout(420_000)
  shop = shop ?? await makeShop(browser)
  const errors = collectErrors(page)
  await shopper(page)
  await openWithPhoto(page, shop.slug, shop.sku)

  // the recommended size is chosen and marked
  const panel = page.getByTestId('size-panel')
  await expect(panel).toHaveAttribute('data-state', 'ready', { timeout: 30_000 })
  await expect(page.locator('[data-size="M"]')).toHaveAttribute('aria-checked', 'true')
  await expect(page.locator('[data-size="M"]').getByTestId('size-best')).toBeVisible()
  await expect(page.locator('[data-size="XS"]')).toHaveAttribute('data-verdict', 'red')
  await expect(page.getByTestId('size-summary')).toBeVisible()
  await expect(page.getByTestId('stage-sizes')).toContainText('M')
  await expect(page.getByText('Fit', { exact: true })).toHaveCount(0)               // the by-hand fit slider gives way to sizes

  const rows: Record<string, unknown>[] = []
  const widths: number[] = [], hems: number[] = []
  for (const c of CHART) {
    await page.locator(`[data-size="${c.label}"]`).click()
    const d = await settled(page, c.label)
    const lv = d.drawn.levels
    const ratio = (k: 'chest' | 'waist') => lv[k].cloth / lv[k].body!
    const want = { chest: expectedRatio(c.chest, BODY.chest), waist: expectedRatio(c.waist, BODY.waist) }
    const hemWant = c.length - ride(c.label)
    rows.push({ size: c.label, chestDrawn: +ratio('chest').toFixed(4), chestWant: +want.chest.toFixed(4), waistDrawn: +ratio('waist').toFixed(4), waistWant: +want.waist.toFixed(4),
      hemCm: d.drawn.hemCm && +d.drawn.hemCm.toFixed(2), hemWant, sleeveCm: d.drawn.sleeveCm && +d.drawn.sleeveCm.toFixed(2), sleeveWant: c.sleeve,
      seamDropCm: +d.drawn.seamDropCm.toFixed(2), tightCm: d.drawn.shape.tightCm, ppc: d.drawn.ppc && +d.drawn.ppc.toFixed(3), cues: d.drawn.cues })
    test.info().annotations.push({ type: `size ${c.label}`, description: JSON.stringify(rows[rows.length - 1]) })
    expect(Math.abs(ratio('chest') / want.chest - 1), `${c.label} chest`).toBeLessThan(0.02)
    expect(Math.abs(ratio('waist') / want.waist - 1), `${c.label} waist`).toBeLessThan(0.02)
    expect(Math.abs(d.drawn.hemCm! - hemWant), `${c.label} hem`).toBeLessThan(1.5)
    if (d.drawn.sleeveCm !== null) expect(Math.abs(d.drawn.sleeveCm - c.sleeve), `${c.label} sleeve`).toBeLessThan(1)
    widths.push(ratio('chest')); hems.push(d.drawn.hemCm!)      // relative to the body: the outline is still being learned in the first seconds
  }
  test.info().annotations.push({ type: 'sizes drawn', description: JSON.stringify(rows) })
  for (let i = 1; i < widths.length; i++) { expect(widths[i]).toBeGreaterThan(widths[i - 1]); expect(hems[i]).toBeGreaterThan(hems[i - 1]) }

  // too tight: clings, strain lines, rides up; the summary says so
  await page.locator('[data-size="XS"]').click()
  const xs = await settled(page, 'XS')
  expect(xs.drawn.shape.tightCm).toBe(6)
  await expect(page.getByTestId('size-summary')).toContainText(/snug|tight/i)
  await page.getByTestId('stage').screenshot({ path: test.info().outputPath('xs-tight.png') })

  // what the shopper actually sees: cloth width on screen matches the drawn size (sleeves off so
  // only the body of the shirt changes those pixels)
  await page.getByRole('radio', { name: 'None', exact: true }).click()
  const pixel: Record<string, unknown>[] = []
  for (const label of ['S', 'M', 'XL']) {
    await page.locator(`[data-size="${label}"]`).click()
    const d = await settled(page, label)
    const at = d.drawn.levels.chest.at
    await page.getByRole('button', { name: /Hide the cloth/i }).click()
    await frames(page)
    const before = await rowPixels(page, at.y)
    await page.getByRole('button', { name: /Show the cloth/i }).click()
    await frames(page, 6)
    const run = await clothRun(page, before, at.y, at.x)
    const want = 2 * d.drawn.levels.chest.cloth
    pixel.push({ size: label, onScreenPx: run, drawnPx: Math.round(want), errPct: +((run / want - 1) * 100).toFixed(1) })
    expect(Math.abs(run / want - 1), `${label} on-screen width`).toBeLessThan(0.06)
  }
  test.info().annotations.push({ type: 'on-screen width', description: JSON.stringify(pixel) })
  await page.getByRole('radio', { name: 'Auto', exact: true }).click()

  // fit map: snug zones turn red, just-right green, loose blue
  const tint: Record<string, unknown>[] = []
  for (const [label, colour] of [['XS', 'red'], ['M', 'green'], ['XL', 'blue']] as const) {
    await page.locator(`[data-size="${label}"]`).click()
    const d = await settled(page, label)
    const { x, y } = d.drawn.levels.chest.at
    const off = await patch(page, x, y)
    await page.getByTestId('fit-map').click()
    await frames(page)
    const on = await patch(page, x, y)
    await page.getByTestId('fit-map').click()
    // the fabric is greyed then coloured, so the patch's own colour says the zone, whatever the shirt's colour
    const lead = colour === 'red' ? on.r - Math.max(on.g, on.b) : colour === 'green' ? on.g - Math.max(on.r, on.b) : on.b - Math.max(on.r, on.g)
    tint.push({ size: label, off: [off.r, off.g, off.b].map(Math.round), on: [on.r, on.g, on.b].map(Math.round), lead: Math.round(lead) })
    expect(lead, `${label} fit map ${colour}`).toBeGreaterThan(15)
  }
  test.info().annotations.push({ type: 'fit map tint', description: JSON.stringify(tint) })
  await page.getByTestId('fit-map').click()
  await expect(page.getByTestId('fit-legend')).toContainText('Just right')
  await page.getByTestId('stage').screenshot({ path: test.info().outputPath('fit-map-xl.png') })
  await page.getByTestId('fit-map').click()

  // changing size eases in rather than jumping. Up to 3 tries: the 300 ms ease has no in-between
  // frame if the page happens to pause then (the AI picture being pasted back holds it ~1 s);
  // without easing every try fails.
  const m = 104 / 96, l = 112 / 96
  const tries: number[][] = []
  for (let k = 0; k < 3 && !tries.some((seen) => seen.some((v) => v > m + 0.005 && v < l - 0.005)); k++) {
    await page.locator('[data-size="M"]').click()
    await settled(page, 'M')
    await page.locator('[data-size="L"]').click()
    const seen: number[] = []
    for (let i = 0; i < 25; i++) { const d = await drawn(page); if (d) seen.push(d.drawn.shape.chest!); await page.waitForTimeout(15) }
    tries.push(seen)
    await settled(page, 'L')
  }
  expect(tries.some((seen) => seen.some((v) => v > m + 0.005 && v < l - 0.005)), JSON.stringify(tries)).toBe(true)

  // compare two sizes side by side
  await page.locator('[data-size="M"]').click()
  await page.getByTestId('compare-sizes').click()
  await expect(page.locator('[data-compare="L"]')).toHaveAttribute('aria-checked', 'true')
  await expect.poll(async () => (await drawn(page))?.compare?.label).toBe('L')
  await expect(page.getByTestId('stage-sizes')).toContainText('L')
  await page.getByTestId('divider').fill('0.5')
  await page.getByTestId('stage').screenshot({ path: test.info().outputPath('compare-m-l.png') })
  await page.locator('[data-compare="XL"]').click()
  await expect.poll(async () => (await drawn(page))?.compare?.label).toBe('XL')
  await page.getByTestId('compare-sizes').click()
  await expect.poll(async () => (await drawn(page))?.compare ?? null).toBeNull()
  expect(errors).toEqual([])
})

test('without measurements or a size chart it says what to do', async ({ page, browser }) => {
  test.setTimeout(300_000)
  shop = shop ?? await makeShop(browser)
  bare = bare ?? await makeShop(browser, false)
  // signed out
  await page.goto(`/trial-room?product=${shop.slug}/${shop.sku}`)
  await expect(page.getByTestId('person-input')).toBeAttached({ timeout: 30_000 })
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front.jpg')
  await expect(page.getByTestId('size-panel')).toHaveAttribute('data-state', 'signin', { timeout: 30_000 })
  await expect(page.getByTestId('size-panel').getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/signin')
  await expect(page.getByText('Fit', { exact: true })).toBeVisible()               // by-hand fit stays
  // signed in, never measured
  await shopper(page, false)
  await openWithPhoto(page, shop.slug, shop.sku)
  await expect(page.getByTestId('size-panel')).toHaveAttribute('data-state', 'scan', { timeout: 30_000 })
  await expect(page.getByTestId('size-panel').getByRole('link', { name: 'Body Scan' })).toHaveAttribute('href', '/studio/scan')
  // a product with no size chart
  await openWithPhoto(page, bare.slug, bare.sku)
  await expect(page.getByTestId('size-panel')).toHaveAttribute('data-state', 'nochart', { timeout: 30_000 })
})
