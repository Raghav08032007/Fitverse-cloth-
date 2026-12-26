import { expect, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { signUp, uniqueEmail } from './helpers'

/** The test shopper: a typical adult male, cm. Torso and sleeve are what Body Scan measures between
 *  the same pose points the Trial Room tracks. */
export const BODY = { height: 172, shoulder: 44, chest: 96, waist: 84, hip: 98, sleeve: 60, torso: 50 }

/** A shirt chart from too tight (XS) to loose (XL), in cm. */
export const CHART = [
  { label: 'XS', chest: 90, waist: 80, hip: 90, shoulder: 40.5, sleeve: 57, length: 68 },
  { label: 'S', chest: 98, waist: 88, hip: 96, shoulder: 42.5, sleeve: 58.5, length: 70 },
  { label: 'M', chest: 104, waist: 94, hip: 102, shoulder: 44.5, sleeve: 60.5, length: 72 },
  { label: 'L', chest: 112, waist: 104, hip: 110, shoulder: 46.5, sleeve: 62, length: 74 },
  { label: 'XL', chest: 122, waist: 114, hip: 120, shoulder: 48.5, sleeve: 63.5, length: 76 },
]

export type Drawn = {
  label: string; settled: boolean; w: number; h: number
  drawn: {
    shape: { label: string; chest?: number; waist?: number; hip?: number; shoulder?: number; lengthCm?: number; sleeveCm?: number; tightCm: number; loose: number }
    ppc: number | null; cues: Record<string, number>
    levels: Record<'chest' | 'waist' | 'hip', { cloth: number; body: number | null; at: { x: number; y: number } }>
    hemCm: number | null; sleeveCm: number | null; seamDropCm: number
  }
  compare: { label: string; drawn: Drawn['drawn'] } | null
}

/** A brand with a shirt that has a photo and a size chart (one with no chart too). */
export async function makeShop(browser: Browser, withChart = true) {
  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:5180' })
  const owner = await ctx.newPage()
  await signUp(owner, 'Size Owner', uniqueEmail('p26owner'), 'Owner2026x')
  const sku = `P26-${Date.now() % 1e7}`
  const b = await owner.request.post('/api/v1/brand', { data: { name: `Kaveri Shirts ${sku}`, city: 'Madurai' } })
  expect(b.status(), await b.text()).toBe(201)
  const slug = (await b.json()).brand.slug as string
  const r = await owner.request.post('/api/v1/brand/products', {
    data: { sku, name: 'Indigo cotton shirt', category: 'shirt', fitStyle: 'regular', priceInr: 1299, active: true, sizes: withChart ? CHART.map((c) => ({ ...c })) : [] },
  })
  expect(r.status(), await r.text()).toBe(201)
  const id = (await r.json()).product.id
  // the cut-out runs on the server (~30 s warm, more the first time)
  const ph = await owner.request.post(`/api/v1/brand/products/${id}/photo`, {
    headers: { 'X-FitVerse': '1' }, timeout: 180_000,
    multipart: { photo: { name: 'shirt.jpg', mimeType: 'image/jpeg', buffer: readFileSync('e2e/fixtures/garment-shirt.jpg') } },
  })
  expect(ph.status(), await ph.text()).toBe(200)
  await ctx.close()
  return { slug, sku }
}

export async function shopper(page: Page, measured = true) {
  await signUp(page, 'Size Shopper', uniqueEmail('p26shop'), 'Shopper2026')
  if (measured) expect((await page.request.put('/api/v1/measurements', { data: { values: BODY } })).status()).toBe(200)
}

export const drawn = (page: Page) => page.evaluate(() => (window as unknown as { __fvSize?: Drawn | null }).__fvSize ?? null)

/** Wait until the chosen size has finished easing in, and return what was drawn. */
export async function settled(page: Page, label: string): Promise<Drawn> {
  await expect.poll(async () => { const d = await drawn(page); return d && d.label === label && d.settled ? 'ok' : JSON.stringify(d?.label) }, { timeout: 30_000 }).toBe('ok')
  await page.waitForTimeout(250)
  return (await drawn(page))!
}

/** Wait until the Trial Room has drawn n more frames (a fixed pause isn't enough on a busy machine). */
export async function frames(page: Page, n = 4) {
  const f0 = await page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0), { timeout: 20_000 }).toBeGreaterThanOrEqual(f0 + n)
}
