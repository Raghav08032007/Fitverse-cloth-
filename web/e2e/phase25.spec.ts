import { expect, test, type Browser, type Page } from '@playwright/test'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 25 · Place mode. A brand uploads models the way real files arrive (centimetres with the pivot at a
 * corner, Z-up lying on its back); the browser fixes them; the server measures them; the brand approves.
 * Shoppers see true size in 3D, use the parts, get AR; the room planner keeps products apart, shows door
 * clearance and TV advice, and a saved room opens from its link in another browser.
 */
test.describe.configure({ timeout: 300_000, mode: 'serial' })

const FV = 'http://127.0.0.1:5180'
const FIX = 'e2e/fixtures/place'
const isMobile = () => test.info().project.name === 'mobile'
const ctxOpts = () => (isMobile() ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } })

const PRODUCTS = [
  { sku: 'SOFA-210', name: 'Kaveri 3-seater sofa', kind: 'sofa', widthCm: 210, depthCm: 90, heightCm: 85, priceInr: 38999, file: 'sofa-210-cm-corner.glb',
    setup: { parts: [{ node: 'back', role: 'recline', hinge: 'bottom', angle: 22 }], variants: [{ name: 'Indigo', color: '#2b3a67', material: 'fabric' }, { name: 'Rust', color: '#a4502c', material: 'fabric' }],
      hotspots: [{ label: 'Pocket springs', text: 'Seat cushions with pocket springs.', pos: [0, 0.47, 0.35] }], specs: [{ label: 'Seats', value: '3' }] } },
  { sku: 'TV-55', name: 'Vega 55-inch 4K TV', kind: 'tv', widthCm: 124, depthCm: 6, heightCm: 71, priceInr: 45990, screenInches: 55, file: 'tv-55.glb',
    setup: { parts: [{ node: 'screen', role: 'screen' }], specs: [{ label: 'Refresh rate', value: '120 Hz' }, { label: 'Energy', value: '4 star' }], hotspots: [], variants: [] } },
  { sku: 'FR-70', name: 'Frost 330 L fridge', kind: 'fridge', widthCm: 70, depthCm: 75, heightCm: 180, priceInr: 32490, file: 'fridge-70.glb',
    setup: { parts: [{ node: 'door_upper', role: 'door', hinge: 'right', angle: 110 }, { node: 'door_lower', role: 'door', hinge: 'right', angle: 110 }], hotspots: [], variants: [], specs: [] } },
  { sku: 'LAMP-160', name: 'Arc floor lamp', kind: 'lamp', widthCm: 40, depthCm: 40, heightCm: 160, priceInr: 4999, file: 'lamp-160.glb',
    setup: { parts: [{ node: 'shade', role: 'lamp', light: 'warm' }], hotspots: [], variants: [], specs: [] } },
  { sku: 'CHEST-100', name: 'Oak chest of drawers', kind: 'drawers', widthCm: 100, depthCm: 47.5, heightCm: 80, priceInr: 18500, file: 'drawers-100.glb',
    setup: { parts: [1, 2, 3].map((i) => ({ node: `drawer_${i}`, role: 'drawer', slideCm: 30 })), hotspots: [], variants: [], specs: [] } },
]

let slug = ''

async function ownerPage(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: FV, ...ctxOpts() })
  const page = await ctx.newPage()
  expect((await page.request.post('/api/v1/auth/signup', { data: { name: 'Place Owner', email: uniqueEmail('place25'), password: 'Phase25pass', acceptPrivacy: true } })).status()).toBe(201)
  const b = await (await page.request.post('/api/v1/brand', { data: { name: `Cauvery Living ${Date.now() % 100000}`, city: 'Tiruchirappalli' } })).json()
  return { page, slug: b.brand.slug as string }
}

test('a brand uploads real-world model files: fixed in the browser, measured, approved', async ({ browser }) => {
  test.skip(isMobile(), 'brand set-up runs once (desktop); shoppers are tested on both')
  const o = await ownerPage(browser)
  slug = o.slug
  const page = o.page
  const errors = collectErrors(page)
  await page.goto('/brand?tab=place')
  // the first product through the form, the rest by API (all models go through the browser uploader)
  const s = PRODUCTS[0]
  const form = page.getByTestId('place-new')
  await form.locator('[data-field=sku]').fill(s.sku)
  await form.locator('[data-field=name]').fill(s.name)
  await form.locator('[data-field=widthCm]').fill(String(s.widthCm))
  await form.locator('[data-field=depthCm]').fill(String(s.depthCm))
  await form.locator('[data-field=heightCm]').fill(String(s.heightCm))
  await form.locator('[data-field=priceInr]').fill(String(s.priceInr))
  await page.getByTestId('place-create').click()
  for (const p of PRODUCTS.slice(1)) {
    const { file: _f, setup: _s, ...body } = p
    expect((await page.request.post('/api/v1/brand/place-products', { data: body })).status()).toBe(201)
  }
  await page.reload()
  for (const p of PRODUCTS) {
    const card = page.locator(`[data-place="${p.sku}"]`)
    await card.getByTestId('model-input').setInputFiles(`${FIX}/${p.file}`)
    await expect(card.getByTestId('model-check')).toHaveAttribute('data-true', 'true', { timeout: 30_000 })
    await expect(card.getByTestId('model-check')).toContainText(`${p.widthCm} × ${p.depthCm} × ${p.heightCm} cm: true size`)
    await expect(card.getByTestId('place-status')).toHaveAttribute('data-status', 'draft')
  }
  const sofa = page.locator('[data-place="SOFA-210"]')
  await expect(sofa.getByTestId('prepare-report')).toBeVisible()
  await sofa.getByTestId('model-input').setInputFiles(`${FIX}/sofa-210-cm-corner.glb`)
  await expect(sofa.getByTestId('prepare-report')).toContainText('centimetres → metres')
  const fridge = page.locator('[data-place="FR-70"]')
  await fridge.getByTestId('model-input').setInputFiles(`${FIX}/fridge-70.glb`)
  await expect(fridge.getByTestId('prepare-report')).toContainText('stood upright')

  // parts and specs, then approve the sofa by looking at it, the others by API
  const mine = (await (await page.request.get('/api/v1/brand/place-products')).json()).products as { id: number; sku: string }[]
  for (const p of PRODUCTS) {
    const id = mine.find((m) => m.sku === p.sku)!.id
    const r = await page.request.put(`/api/v1/brand/place-products/${id}/setup`, { data: p.setup })
    expect(r.status(), await r.text()).toBe(200)
  }
  // a draft is not visible to shoppers
  const anon = await browser.newContext({ baseURL: FV })
  expect((await anon.request.get(`/api/v1/place/${slug}/SOFA-210`)).status()).toBe(404)
  await page.reload()
  await sofa.getByTestId('open-review').click()
  await expect(page.getByTestId('review').getByTestId('place-viewer')).toHaveAttribute('data-status', 'ready', { timeout: 30_000 })
  await page.getByTestId('review').screenshot({ path: test.info().outputPath('brand-review.png') })
  await page.getByTestId('approve').click()
  await expect(sofa.getByTestId('place-status')).toHaveAttribute('data-status', 'live')
  for (const p of PRODUCTS.slice(1)) expect((await page.request.post(`/api/v1/brand/place-products/${mine.find((m) => m.sku === p.sku)!.id}/approve`, { data: {} })).status()).toBe(200)
  expect((await anon.request.get(`/api/v1/place/${slug}/SOFA-210`)).status()).toBe(200)
  const sizes = (await (await page.request.get('/api/v1/brand/place-products')).json()).products.map((p: { sku: string; modelBytes: number; check: { triangles: number; worstPct: number; trueSize: boolean } }) => ({ sku: p.sku, kb: Math.round(p.modelBytes / 1024), tri: p.check.triangles, offPct: p.check.worstPct, trueSize: p.check.trueSize }))
  test.info().annotations.push({ type: 'model sizes', description: JSON.stringify(sizes) })

  // a shape mismatch: the brand typed 7 cm deep, the model is 6 cm. It must be looked at and confirmed before shoppers see it
  const tv = PRODUCTS.find((p) => p.sku === 'TV-55')!
  const { file: _tf, setup: _ts, ...tvBody } = tv
  const odd = await (await page.request.post('/api/v1/brand/place-products', { data: { ...tvBody, sku: 'TV-55-OLD', depthCm: 7 } })).json()
  await page.reload()
  const oddCard = page.locator('[data-place="TV-55-OLD"]')
  await oddCard.getByTestId('model-input').setInputFiles(`${FIX}/tv-55.glb`)
  await expect(oddCard.getByTestId('model-check')).toHaveAttribute('data-off', 'true', { timeout: 30_000 })
  await expect(oddCard.getByTestId('model-check')).toHaveAttribute('data-true', 'false')
  await oddCard.getByTestId('open-review').click()
  await oddCard.getByTestId('approve').click()                                     // not confirmed: stays a draft
  await expect(page.getByText(/shape is up to [\d.]+% off/).first()).toBeVisible()  // the brand is told why
  await expect(oddCard.getByTestId('place-status')).toHaveAttribute('data-status', 'draft')
  errors.splice(errors.findIndex((e) => e.includes('422')), 1)                    // that refusal was expected
  await expect(oddCard.getByTestId('confirm-shape')).toBeVisible()
  await oddCard.getByTestId('confirm-shape').check()
  await oddCard.getByTestId('approve').click()
  await expect(oddCard.getByTestId('place-status')).toHaveAttribute('data-status', 'live')
  expect((await page.request.delete(`/api/v1/brand/place-products/${odd.product.id}`)).status()).toBe(204)
  for (const z of sizes) expect(z.offPct, z.sku).toBeLessThanOrEqual(2)                          // every product within 2% of its real size
  expect(errors).toEqual([])
})

/** When the brand test didn't run in this worker (mobile), set the brand up through the API with true-size files. */
async function ensureBrand(browser: Browser) {
  if (slug) return
  const o = await ownerPage(browser)
  slug = o.slug
  const ready: Record<string, string> = { 'sofa-210-cm-corner.glb': 'sofa-210.glb', 'fridge-70.glb': 'fridge-70-upright.glb' }
  const fs = await import('node:fs')
  for (const p of PRODUCTS) {
    const { file, setup, ...body } = p
    const made = await (await o.page.request.post('/api/v1/brand/place-products', { data: body })).json()
    const id = made.product.id
    const buf = fs.readFileSync(`${FIX}/${ready[file] ?? file}`)
    const r = await o.page.request.post(`/api/v1/brand/place-products/${id}/model`, { headers: { 'X-FitVerse': '1' },
      multipart: { model: { name: 'm.glb', mimeType: 'model/gltf-binary', buffer: buf } } })
    expect(r.status(), await r.text()).toBe(200)
    expect((await o.page.request.put(`/api/v1/brand/place-products/${id}/setup`, { data: setup })).status()).toBe(200)
    expect((await o.page.request.post(`/api/v1/brand/place-products/${id}/approve`, { data: {} })).status()).toBe(200)
  }
  await o.page.context().close()
}

async function shopperPage(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: FV, ...ctxOpts() })
  return ctx.newPage()
}

test('shoppers see true size in 3D, use the parts, and get AR', async ({ browser }) => {
  await ensureBrand(browser)
  const page = await shopperPage(browser)
  const errors = collectErrors(page)
  const t0 = Date.now()
  await page.goto(`/place/${slug}/SOFA-210`)
  const viewer = page.getByTestId('place-viewer')
  await expect(viewer).toHaveAttribute('data-status', 'ready', { timeout: 30_000 })
  const firstView = Date.now() - t0
  const size = await page.evaluate(() => window.__fvPlace!.sizeCm)
  for (const [k, want] of [['w', 210], ['d', 90], ['h', 85]] as const) expect(Math.abs(size[k] / want - 1)).toBeLessThanOrEqual(0.02)
  await expect(viewer.locator('[data-dim="210 cm"]')).toBeVisible()
  await expect(page.getByTestId('place-size')).toContainText('W 210 × D 90 × H 85 cm')
  await expect(page.getByTestId('ar-badge')).toContainText('True size 210 × 90 × 85 cm')
  const mv = page.getByTestId('model-viewer')
  await expect(mv).toHaveAttribute('ar-scale', 'fixed')
  await expect(mv).toHaveAttribute('ar-modes', 'webxr scene-viewer quick-look')
  await expect(mv).toHaveAttribute('ar-placement', 'floor')
  if (isMobile()) {
    // Android: model-viewer hands off to Google's Scene Viewer; the link must carry our plain AR copy, locked to true size
    await expect(page.getByTestId('ar-open')).toHaveAttribute('data-can', 'true', { timeout: 10_000 })
    await page.evaluate(() => { HTMLAnchorElement.prototype.click = function () { (window as unknown as { __arHref: string }).__arHref = this.href } })
    await page.getByTestId('ar-open').click()
    const href = await expect.poll(() => page.evaluate(() => (window as unknown as { __arHref?: string }).__arHref ?? ''), { timeout: 10_000 }).toContain('scene-viewer')
      .then(() => page.evaluate(() => (window as unknown as { __arHref: string }).__arHref))
    expect(href).toContain('intent://arvr.google.com/scene-viewer')
    expect(href).toContain('resizable=false')                                 // scale locked to true size
    const arPath = await page.evaluate(() => new URL((document.querySelector('[data-testid=model-viewer]') as HTMLElement & { src: string }).src, location.href).pathname)
    expect(decodeURIComponent(href)).toContain(arPath)
    test.info().annotations.push({ type: 'scene viewer link', description: href.slice(0, 300) })
  } else {
    await expect(page.getByTestId('ar-open')).toHaveAttribute('data-can', 'false', { timeout: 10_000 })
    await page.getByTestId('ar-open').click()
    await expect(page.getByTestId('ar-qr')).toBeVisible()                    // no AR on this computer: QR to a phone
  }
  await page.locator('[data-variant="Rust"]').click()
  await page.locator('[data-hotspot="Pocket springs"]').click()
  await expect(page.getByTestId('hotspot-card')).toContainText('pocket springs')
  await page.getByTestId('hotspot-card').getByText('Close').click()
  await page.locator('[data-part="back"]').click()
  await expect.poll(() => page.evaluate(() => window.__fvPlace!.parts.back)).toBe(true)
  await page.getByTestId('toggle-light').click()
  await expect.poll(() => page.evaluate(() => window.__fvPlace!.light)).toBe('room')
  const f0 = await page.evaluate(() => window.__fvPlace!.frames)
  await page.waitForTimeout(2000)
  const fps = ((await page.evaluate(() => window.__fvPlace!.frames)) - f0) / 2
  await viewer.screenshot({ path: test.info().outputPath('sofa-viewer.png') })

  await page.goto(`/place/${slug}/TV-55`)
  await expect(page.getByTestId('place-viewer')).toHaveAttribute('data-status', 'ready', { timeout: 30_000 })
  await expect(page.getByTestId('model-viewer')).toHaveAttribute('ar-placement', 'wall')
  await expect(page.getByTestId('place-specs')).toContainText('120 Hz')
  await page.locator('[data-part="screen"]').click()
  await expect.poll(() => page.evaluate(() => window.__fvPlace!.screenFrames), { timeout: 5000 }).toBeGreaterThan(20)   // the screen is playing
  await page.getByTestId('place-viewer').screenshot({ path: test.info().outputPath('tv-on.png') })

  await page.goto(`/place/${slug}/FR-70`)
  await expect(page.getByTestId('place-viewer')).toHaveAttribute('data-status', 'ready', { timeout: 30_000 })
  const fr = await page.evaluate(() => window.__fvPlace!.sizeCm)
  expect(Math.abs(fr.h / 180 - 1)).toBeLessThanOrEqual(0.02)                // the Z-up file now stands upright
  await page.locator('[data-part="door_upper"]').click()
  await expect.poll(() => page.evaluate(() => window.__fvPlace!.parts.door_upper)).toBe(true)
  await page.waitForTimeout(800)
  await page.getByTestId('place-viewer').screenshot({ path: test.info().outputPath('fridge-open.png') })

  await page.goto(`/place/${slug}/LAMP-160`)
  await expect(page.getByTestId('place-viewer')).toHaveAttribute('data-status', 'ready', { timeout: 30_000 })
  await page.locator('[data-part="shade"]').click()
  await expect.poll(() => page.evaluate(() => window.__fvPlace!.lampOn)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  test.info().annotations.push({ type: 'viewer', description: JSON.stringify({ firstViewMs: firstView, fps }) })
  expect(errors).toEqual([])
})

async function roomInfo(page: Page) {
  return page.evaluate(() => window.__fvRoom?.info() ?? { items: [], blocked: 0, frames: 0, arcs: [], tv: null })
}

test('the room planner keeps products apart, checks doors, advises the TV size, and shares the room', async ({ browser }) => {
  await ensureBrand(browser)
  const page = await shopperPage(browser)
  const errors = collectErrors(page)
  await page.goto(`/room?shop=${slug}&add=SOFA-210`)
  await expect.poll(async () => (await roomInfo(page)).items.length, { timeout: 30_000 }).toBe(1)
  for (const sku of ['TV-55', 'FR-70', 'LAMP-160']) {
    const n = (await roomInfo(page)).items.length
    await page.locator(`[data-tray="${sku}"]`).click()
    await expect.poll(async () => (await roomInfo(page)).items.length, { timeout: 30_000 }).toBe(n + 1)
  }
  let info = await roomInfo(page)
  const id = (sku: string) => info.items.find((i) => i.sku === sku)!.uid
  const sofaSize = info.items.find((i) => i.sku === 'SOFA-210')!.sizeCm
  expect(Math.abs(sofaSize.w / 210 - 1)).toBeLessThanOrEqual(0.02)
  const tv = info.items.find((i) => i.sku === 'TV-55')!
  expect(tv.on).toBe('wall')
  expect(Math.abs(tv.y + 71 / 2 - 105)).toBeLessThan(1)                    // TV centre at seated eye height

  // drag the sofa with the pointer, far past the back wall: it stops at the wall
  const sofaId = id('SOFA-210')
  const from = await page.evaluate((u) => window.__fvRoom!.scene.screenOf(u), sofaId)
  if (!isMobile()) {
    await page.mouse.move(from!.x, from!.y)
    await page.mouse.down()
    for (let i = 1; i <= 12; i++) await page.mouse.move(from!.x - i * 30, from!.y - i * 25)
    await page.mouse.up()
  } else {
    await page.evaluate((u) => window.__fvRoom!.scene.moveTo(u, -400, -600), sofaId)
  }
  info = await roomInfo(page)
  let s = info.items.find((i) => i.uid === sofaId)!
  // stays inside the 400 × 450 room, whichever way it turned
  const ext = (it: typeof s) => { const r = (it.rot * Math.PI) / 180; return { x: (Math.abs(Math.cos(r)) * it.sizeCm.w + Math.abs(Math.sin(r)) * it.sizeCm.d) / 2, z: (Math.abs(Math.sin(r)) * it.sizeCm.w + Math.abs(Math.cos(r)) * it.sizeCm.d) / 2 } }
  const inside = (it: typeof s) => Math.abs(it.x) + ext(it).x <= 200.5 && Math.abs(it.z) + ext(it).z <= 225.5
  expect(inside(s)).toBe(true)
  // push it straight into the back wall: it ends flush (within 1 cm) and the move reports being stopped
  const stopped = await page.evaluate((u) => window.__fvRoom!.scene.moveTo(u, 0, -999), sofaId)
  info = await roomInfo(page); s = info.items.find((i) => i.uid === sofaId)!
  expect(stopped).toBe(true)
  // flush against the wall, or against the TV hanging there if the sofa's 85 cm back reaches it (TV from 69.5 cm up)
  const tvNow = info.items.find((i) => i.sku === 'TV-55')!
  const underTv = Math.abs(tvNow.x - s.x) < tvNow.sizeCm.w / 2 + ext(s).x && s.sizeCm.h > tvNow.y
  const gap = (s.z - ext(s).z) - -225
  expect(Math.abs(gap - (underTv ? tvNow.sizeCm.d : 0))).toBeLessThan(1)
  test.info().annotations.push({ type: 'sofa stop', description: JSON.stringify({ gapCm: +gap.toFixed(1), stoppedBy: underTv ? 'TV on the wall' : 'wall' }) })

  // push the fridge into the sofa: never overlaps
  const frId = id('FR-70')
  await page.evaluate(([f, x, z]) => window.__fvRoom!.scene.moveTo(f, x, z), [frId, s.x, s.z + 200] as const)
  await page.evaluate(([f, x, z]) => window.__fvRoom!.scene.moveTo(f, x, z), [frId, s.x, s.z] as const)
  info = await roomInfo(page)
  const fr = info.items.find((i) => i.uid === frId)!
  s = info.items.find((i) => i.uid === sofaId)!
  const overlapX = Math.abs(fr.x - s.x) < ext(fr).x + ext(s).x - 0.5
  const overlapZ = Math.abs(fr.z - s.z) < ext(fr).z + ext(s).z - 0.5
  expect(overlapX && overlapZ).toBe(false)
  expect(info.blocked).toBeGreaterThan(0)

  // fridge door (hinged on the right, opens toward the front): clear in open floor, blocked facing a wall
  await page.evaluate(([f]) => window.__fvRoom!.scene.moveTo(f, 60, 0), [frId] as const)
  info = await roomInfo(page)
  const arcsOpen = info.arcs.filter((a) => a.uid === frId)
  expect(arcsOpen.length).toBe(2)
  expect(arcsOpen.every((a) => a.clear)).toBe(true)
  await expect(page.getByTestId('clearance').locator('[data-clear=true]').first()).toBeVisible()
  await page.getByTestId('room-canvas').screenshot({ path: test.info().outputPath('fridge-clear.png') })
  await page.evaluate(([f]) => window.__fvRoom!.scene.moveTo(f, -150, 0), [frId] as const)
  await page.evaluate(([f]) => window.__fvRoom!.scene.moveTo(f, -150, 999), [frId] as const)    // front against the wall
  info = await roomInfo(page)
  const arcsNearWall = info.arcs.filter((a) => a.uid === frId)
  expect(arcsNearWall.every((a) => !a.clear)).toBe(true)
  await expect(page.getByTestId('clearance').locator('[data-clear=false]').first()).toBeVisible()
  await page.evaluate(([f]) => window.__fvRoom!.scene.moveTo(f, 60, 0), [frId] as const)
  info = await roomInfo(page)

  // TV advice from the sofa's distance, and two sizes compared on the wall
  await expect(page.getByTestId('tv-advice')).toContainText('inch')
  const adv = info.tv!
  expect(adv.min).toBeLessThan(adv.max)
  await page.getByTestId('compare-43-55').click()
  await expect(page.locator('[data-compare="43"]')).toBeAttached()
  await expect(page.locator('[data-compare="55"]')).toBeAttached()

  // use parts: TV on, lamp on; dim the room
  await page.evaluate(([t]) => window.__fvRoom!.scene.toggle(t, 'screen'), [id('TV-55')] as const)
  await page.evaluate(([l]) => window.__fvRoom!.scene.toggle(l, 'shade'), [id('LAMP-160')] as const)
  await page.getByTestId('room-light').fill('0.15')
  info = await roomInfo(page)
  expect(info.items.find((i) => i.sku === 'TV-55')!.state.screen).toBe(true)
  expect(info.items.find((i) => i.sku === 'LAMP-160')!.state.shade).toBe(true)
  const f0 = info.frames
  await page.waitForTimeout(2000)
  const fps = ((await roomInfo(page)).frames - f0) / 2
  await page.getByTestId('room-canvas').screenshot({ path: test.info().outputPath('room-dim.png') })

  // shop this room, save and open the link elsewhere
  await expect(page.getByTestId('room-total')).toContainText('₹1,22,478')
  await page.getByTestId('save-room').click()
  await expect(page.getByTestId('room-link')).toContainText('/room/')
  const link = (await page.getByTestId('room-link').innerText()).trim()
  const before = (await roomInfo(page)).items.map((i) => ({ sku: i.sku, x: Math.round(i.x), z: Math.round(i.z), rot: i.rot, state: i.state }))
  const family = await shopperPage(browser)
  await family.goto(link.replace(/^https?:\/\/[^/]+/, ''))
  await expect.poll(async () => (await roomInfo(family)).items.length, { timeout: 30_000 }).toBe(4)
  const after = (await roomInfo(family)).items.map((i) => ({ sku: i.sku, x: Math.round(i.x), z: Math.round(i.z), rot: i.rot, state: i.state }))
  expect(after).toEqual(before)
  await family.getByTestId('room-canvas').screenshot({ path: test.info().outputPath('room-shared.png') })
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
  test.info().annotations.push({ type: 'planner', description: JSON.stringify({ fps, tv: adv }) })
  expect(errors).toEqual([])
})
