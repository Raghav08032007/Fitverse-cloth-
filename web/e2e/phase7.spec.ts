import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { collectErrors, holdToDelete, signUp, uniqueEmail } from './helpers'

/**
 * Phase 7 · Design Studio, Spec Sheet, Trend Board.
 * The drawn garment must give the same anchors the server finds for a photo (so it goes on the
 * body like a product), and the drawing's geometry must equal the spec sheet's numbers.
 */
test.describe.configure({ timeout: 240_000 })

const BASE = { neckDepth: 9, backDepth: 3, sleeveStyle: 'straight', fit: 'regular', slits: false, fabric: 'cotton', color: '#1e2747',
  print: { kind: 'none', color: '#f0e2c0', scale: 1 }, border: { on: false, color: '#c2a046', width: 5 } }
const VARIANTS = [
  { template: 'kurta', neckline: 'round', sleeve: 0.75, level: 3, silhouette: 'straight', slits: true, print: { kind: 'buta', color: '#f0e2c0', scale: 1 } },
  { template: 'kurta', neckline: 'v', neckDepth: 16, sleeve: 1, level: 5, silhouette: 'flared', fabric: 'silk', color: '#6a1b26', border: { on: true, color: '#c2a046', width: 8 } },
  { template: 'kurti', neckline: 'boat', neckDepth: 5, sleeve: 0.5, level: 2, silhouette: 'a_line', color: '#c42a2a', print: { kind: 'polka', color: '#f2d23c', scale: 1 } },
  { template: 'blouse', neckline: 'sweetheart', neckDepth: 13, backDepth: 8, sleeve: 0.25, sleeveStyle: 'puff', level: -0.4, silhouette: 'fitted', fit: 'slim' },
  { template: 'shirt', neckline: 'collar', neckDepth: 2, sleeve: 1, level: 1.5, silhouette: 'straight', fit: 'relaxed', print: { kind: 'checks', color: '#f6f6f3', scale: 1 } },
  { template: 'dress', neckline: 'square', neckDepth: 12, sleeve: 0.5, sleeveStyle: 'bell', level: 3, silhouette: 'a_line', fabric: 'georgette', color: '#cf9f1f' },
  { template: 'kurta', neckline: 'mandarin', neckDepth: 3, sleeve: 0, level: 3, silhouette: 'straight', slits: true, fabric: 'linen', color: '#eee8da' },
  { template: 'kurta', neckline: 'keyhole', neckDepth: 8, sleeve: 0.12, level: 4, silhouette: 'a_line', color: '#137474', print: { kind: 'ikat', color: '#f0e2c0', scale: 1 } },
  { template: 'dress', neckline: 'round', sleeve: 0.25, level: 4, silhouette: 'flared', fit: 'slim', color: '#b7a5d8' },
  { template: 'kurti', neckline: 'v', neckDepth: 14, sleeve: 0.75, sleeveStyle: 'puff', level: 1.3, silhouette: 'straight', fit: 'relaxed', color: '#2f8a4f' },
].map((v) => ({ ...BASE, ...v }))

const PY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../api/.venv/Scripts/python')

test('a drawn design gets the same anchors the server finds for a photo', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'a pure calculation: once is enough')
  await page.goto('/')
  const drawn = await page.evaluate(async (vs) => {
    const { renderDesign } = await import('/src/lib/design/render.ts')
    return vs.map((v) => { const r = renderDesign(v as never, { pxPerCm: 6 }); return { png: r.canvas.toDataURL('image/png'), anchors: r.anchors } })
  }, VARIANTS)
  const dir = test.info().outputPath('drawn'); mkdirSync(dir, { recursive: true })
  const files = drawn.map((d, i) => { const f = path.join(dir, `v${i}.png`); writeFileSync(f, Buffer.from(d.png.split(',')[1], 'base64')); return f })
  const server = JSON.parse(execFileSync(PY, [path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'py/anchors_of.py'), ...files], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  let worst = 0
  const keys = ['neckX', 'shoulderY', 'torsoWidth', 'torsoLeft', 'torsoRight', 'armpitY', 'aspect'] as const
  drawn.forEach((d, i) => {
    const a = d.anchors as unknown as Record<string, number> & { sleeves: Record<string, Record<string, number>> }, s = server[i]
    for (const k of keys) { worst = Math.max(worst, Math.abs(a[k] - s[k])); expect(a[k], `${VARIANTS[i].template} ${k}`).toBeCloseTo(s[k], 3) }
    expect(Object.keys(a.sleeves).sort(), `${VARIANTS[i].template} sleeves`).toEqual(Object.keys(s.sleeves).sort())
    for (const side of Object.keys(s.sleeves)) for (const k of Object.keys(s.sleeves[side])) {
      worst = Math.max(worst, Math.abs(a.sleeves[side][k] - s.sleeves[side][k]))
      expect(a.sleeves[side][k], `${VARIANTS[i].template} ${side} ${k}`).toBeCloseTo(s.sleeves[side][k], 2)
    }
  })
  console.log(`anchors: ${drawn.length} designs, largest difference ${worst.toFixed(4)} (fraction of the garment box)`)
})

async function api(page: Page, method: 'get' | 'post' | 'put', url: string, data?: unknown) {
  const r = await page.request[method](`/api/v1${url}`, data !== undefined ? { data } : undefined)
  expect(r.ok(), `${method} ${url}: ${r.status()} ${await r.text()}`).toBeTruthy()
  return r.json()
}

test('the drawing and the spec sheet agree on every measurement', async ({ page }) => {
  test.skip(test.info().project.name !== 'desktop', 'a pure calculation: once is enough')
  await signUp(page, 'Spec Check', uniqueEmail('speccheck'), 'SpecCheck26')
  let compared = 0
  for (const v of VARIANTS) {
    const { design } = await api(page, 'post', '/designs', { name: `${v.template} check`, params: v })
    const spec = await api(page, 'get', `/designs/${design.id}/spec?standard=1`)
    const server: Record<string, number> = Object.fromEntries(spec.spec.measurements.map((m: { key: string; value: number }) => [m.key, m.value]))
    const mine: Record<string, number> = await page.evaluate(async (p) => (await import('/src/lib/design/geometry.ts')).specValues(p as never), design.params)
    for (const [k, val] of Object.entries(mine)) { expect(server[k], `${v.template} ${k}`).toBeCloseTo(val, 1); compared++ }
  }
  console.log(`spec: ${compared} measurements over ${VARIANTS.length} designs agree`)
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('SpecCheck26'); await holdToDelete(page)
})

test('Design Studio: describe, drag, colour, save, 3D, publish, spec sheet, try on', async ({ page, isMobile }) => {
  const errors = collectErrors(page)
  await signUp(page, 'Meena Designer', uniqueEmail('studio'), 'Studio2026')
  await page.goto('/studio')
  await page.getByRole('link', { name: 'Start designing' }).click()
  await expect(page).toHaveURL(/\/studio\/designs$/)
  await page.getByRole('link', { name: /Kurta/ }).first().click()
  await expect(page.getByTestId('flat-stage').locator('canvas')).toHaveCount(1)

  // Describe it
  await page.getByLabel('Describe it').fill('short kurti, boat neck, elbow sleeves, red with yellow polka dots')
  await page.getByRole('button', { name: 'Make it' }).click()
  await expect(page.getByTestId('heard')).toContainText('boat neck')
  await expect(page.getByRole('button', { name: 'Short kurti' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Boat', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Elbow' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Polka dots' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Name')).toHaveValue('Short kurti')

  // drag the hem handle down: longer
  const hem = page.locator('[data-handle="hem"]')
  const length = page.getByRole('slider', { name: 'Length' })
  const before = Number(await length.inputValue())
  const hb = (await hem.boundingBox())!
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down()
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 + 40, { steps: 6 }); await page.mouse.up()
  expect(Number(await length.inputValue())).toBeGreaterThan(before)
  // keyboard on the sleeve handle: shorter
  await page.locator('[data-handle="sleeve"]').focus()
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('button', { name: 'Elbow' })).toHaveAttribute('aria-pressed', 'false')

  // drag a colour swatch onto the garment
  const teal = page.getByTestId('swatches').getByRole('button', { name: 'teal', exact: true })
  await teal.scrollIntoViewIfNeeded()
  const tb = (await teal.boundingBox())!, stage = (await page.getByTestId('flat-stage').boundingBox())!
  await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2); await page.mouse.down()
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height * 0.45, { steps: 12 }); await page.mouse.up()
  await expect(teal).toHaveAttribute('aria-pressed', 'true')

  // 3D
  await page.getByRole('tab', { name: '3D' }).click()
  const three = page.getByTestId('design-3d').locator('canvas')
  await expect(three).toBeVisible({ timeout: 20_000 })
  await expect.poll(async () => three.evaluate((c: HTMLCanvasElement) => {
    const gl = c.getContext('webgl2') ?? c.getContext('webgl')
    if (!gl) return 0
    const px = new Uint8Array(4 * 64 * 64)
    gl.readPixels(Math.floor(c.width / 2) - 32, Math.floor(c.height / 2) - 32, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, px)
    let teal = 0
    for (let i = 0; i < px.length; i += 4) if (px[i + 1] > px[i] + 25 && px[i + 2] > px[i] + 15) teal++
    return teal
  }), { timeout: 15_000 }).toBeGreaterThan(300)          // the teal garment fills the middle of the view
  await page.getByRole('tab', { name: 'Flat' }).click()

  // save → URL with id, picture uploaded; publish
  await page.getByRole('button', { name: 'Save design' }).click()
  await expect(page).toHaveURL(/\/studio\/designs\/\d+$/)
  await expect(page.getByRole('button', { name: 'Saved' })).toBeVisible()
  await page.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByRole('button', { name: 'On the Trend Board' })).toBeVisible()

  // spec sheet: standard size until measured; then mine
  await page.getByRole('link', { name: 'Spec sheet' }).click()
  await expect(page.getByTestId('spec-sheet')).toContainText('Standard size M')
  await expect(page.locator('[data-key="chest"]')).toContainText('100.0')      // size M chest 90 + kurti regular ease 10
  const url = page.url()
  await page.request.put('/api/v1/measurements', { data: { values: { height: 168, neck: 36, shoulder: 39, chest: 94, waist: 80, hip: 100, sleeve: 58, torso: 48, outseam: 103 } } })
  await page.goto(url)
  await expect(page.getByTestId('spec-sheet')).toContainText('Meena Designer')
  await expect(page.locator('[data-key="chest"]')).toContainText('104.0')     // 94 + 10
  await expect(page.getByTestId('fabric').locator('li')).toHaveCount(2)
  await expect(page.locator('[data-key="neckFront"]')).toContainText('முன் கழுத்து ஆழம்')

  // try it on: the design is worn in the Trial Room on a real photo
  await page.getByRole('link', { name: 'Try it on' }).click()
  await expect(page).toHaveURL(/trial-room\?design=\d+/)
  await expect(page.getByRole('button', { name: 'Short kurti', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front.jpg')
  await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 60_000 })
  if (!isMobile) {
    // the torso of the photo turns teal
    await expect.poll(async () => page.evaluate(() => {
      const c = document.querySelector('canvas') as HTMLCanvasElement
      const d = c.getContext('2d')!.getImageData(Math.round(c.width * 0.42), Math.round(c.height * 0.38), Math.round(c.width * 0.16), Math.round(c.height * 0.12)).data
      let t = 0
      for (let i = 0; i < d.length; i += 4) if (d[i + 1] > d[i] + 25 && d[i + 2] > d[i] + 15) t++
      return t / (d.length / 4)
    }), { timeout: 20_000 }).toBeGreaterThan(0.3)
  }
  expect(errors.filter((e) => !/favicon|404|WebGL|GPU stall|mediapipe/i.test(e))).toEqual([])
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('Studio2026'); await holdToDelete(page)
})

test('Trend Board: vote, remix into your studio, report, not your own', async ({ browser }) => {
  // Anu publishes a design through the API; Bala finds it on the board.
  const a = await browser.newPage(), b = await browser.newPage()
  const anuEmail = uniqueEmail('anu'), balaEmail = uniqueEmail('bala')
  await signUp(a, 'Anu Priya', anuEmail, 'AnuPriya26')
  const params = { template: 'kurta', neckline: 'boat', color: '#6a1b26', print: { kind: 'paisley', color: '#c2a046' } }
  const name = `Wedding kurta ${Date.now() % 100000}`
  const { design } = await api(a, 'post', '/designs', { name, params })
  await a.goto('/')
  const png = await a.evaluate(async (p) => {
    const { renderDesign } = await import('/src/lib/design/render.ts')
    return renderDesign(p as never, { pxPerCm: 4 }).canvas.toDataURL('image/png')
  }, design.params)
  const up = await a.request.put(`/api/v1/designs/${design.id}/thumb`, { headers: { 'X-FitVerse': '1' },
    multipart: { thumb: { name: 'front.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') } } })
  expect(up.ok()).toBeTruthy()
  await api(a, 'post', `/designs/${design.id}/publish`)

  // Anu can't vote for her own design
  await a.goto('/trends?x=1')
  await a.getByRole('tab', { name: /New/ }).click()
  const mineCard = a.locator(`[data-testid="trend-card"][data-id="${design.id}"]`)
  await expect(mineCard).toContainText('by you')
  await expect(mineCard.getByRole('button', { name: /Your design has 0 votes/ })).toBeDisabled()

  // a visitor sees it; voting asks to sign in
  await b.goto('/trends')
  await b.getByRole('tab', { name: /New/ }).click()
  const card = b.locator(`[data-testid="trend-card"][data-id="${design.id}"]`)
  await expect(card).toContainText(name)
  await expect(card).toContainText('by Anu')
  await expect(card).not.toContainText('Priya')
  await expect(card.locator('img')).toHaveJSProperty('complete', true)
  await card.getByRole('button', { name: /^Vote for/ }).click()
  await expect(b).toHaveURL(/\/signin/)

  await signUp(b, 'Bala Kumar', balaEmail, 'BalaKumar26')
  await b.goto('/trends')
  await b.getByRole('tab', { name: /New/ }).click()
  await card.getByRole('button', { name: /^Vote for/ }).click()
  await expect(card.getByTestId('votes')).toHaveText('1')
  await b.reload(); await b.getByRole('tab', { name: /New/ }).click()
  await expect(card.getByRole('button', { name: /Remove your vote/ })).toHaveAttribute('aria-pressed', 'true')
  // filter
  await b.getByRole('button', { name: 'Blouses' }).click()
  await expect(card).toHaveCount(0)
  await b.getByRole('button', { name: 'Kurtas' }).click()
  await expect(card).toBeVisible()

  // remix → Bala's studio, credited, Anu's design unchanged
  await card.getByRole('button', { name: 'Remix' }).click()
  await expect(b).toHaveURL(/\/studio\/designs\/\d+$/)
  await expect(b.getByLabel('Name')).toHaveValue(`Remix of ${name}`)
  await expect(b.getByRole('button', { name: 'Boat', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await b.getByRole('button', { name: 'V-neck' }).click()
  await b.getByRole('button', { name: 'Save design' }).click()
  await expect(b.getByRole('button', { name: 'Saved' })).toBeVisible()
  expect((await api(a, 'get', `/trends/${design.id}`)).design.params.neckline).toBe('boat')
  await b.goto('/studio/designs')
  await expect(b.getByTestId('my-design')).toHaveCount(1)
  await expect(b.getByTestId('my-design')).toContainText(`Remix of ${name}`)

  // report
  await b.goto('/trends'); await b.getByRole('tab', { name: /New/ }).click()
  await card.getByRole('button', { name: `Report ${name}` }).click()
  await card.getByRole('menuitem', { name: 'Spam' }).click()
  await expect(b.getByText('Thanks for telling us.')).toBeVisible()

  for (const [p, pw] of [[a, 'AnuPriya26'], [b, 'BalaKumar26']] as const) {
    await p.goto('/studio/settings'); await p.getByLabel('Your password').fill(pw); await holdToDelete(p)
  }
})

test('My designs: delete asks once more', async ({ page }) => {
  await signUp(page, 'Del Designs', uniqueEmail('deldesign'), 'DelDesign26')
  await api(page, 'post', '/designs', { name: 'Throwaway', params: { template: 'shirt' } })
  await page.goto('/studio/designs')
  await expect(page.getByTestId('my-design')).toHaveCount(1)
  await page.getByRole('button', { name: 'Delete Throwaway' }).click()
  await page.getByRole('button', { name: 'Delete for good?' }).click()
  await expect(page.getByTestId('my-design')).toHaveCount(0)
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('DelDesign26'); await holdToDelete(page)
})
