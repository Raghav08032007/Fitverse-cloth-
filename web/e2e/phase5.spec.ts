import { expect, test } from '@playwright/test'

/**
 * Phase 5 · Accessory Try-On.
 * Placement is measured against positions marked by hand on public-domain photos
 * (e2e/fixtures/CREDITS.md): pupils and the left nostril on two portraits, and the real watch
 * and ring worn in a CC0 photo of hands.
 */
test.describe.configure({ timeout: 180_000 })

const TRUTH = {
  'face-portrait-1.jpg': { eyes: [[280, 224], [332, 229]], nostrilL: [316, 260] },
  'face-portrait-2.jpg': { eyes: [[397, 277], [494, 263]], nostrilL: [467, 335] },
}

test('glasses and nose pin land on the eyes and nostril (marked by hand)', async ({ page }) => {
  await page.goto('/')
  for (const [file, t] of Object.entries(TRUTH)) {
    const r = await page.evaluate(async (src) => {
      const { loadFace, faceOf } = await import('/src/lib/accessories.ts')
      const img = new Image(); img.src = src; await img.decode()
      const fl = await loadFace()
      // single-image mode: video mode would follow the face from the previous photo
      await fl.setOptions({ runningMode: 'IMAGE' })
      const res = fl.detect(img)
      await fl.setOptions({ runningMode: 'VIDEO' })
      const f = faceOf(res.faceLandmarks[0], img.naturalWidth, img.naturalHeight)
      const mid = (a: number, b: number) => ({ x: (f.lm[a].x + f.lm[b].x) / 2, y: (f.lm[a].y + f.lm[b].y) / 2 })
      const lerp = (a: { x: number; y: number }, b: { x: number; y: number }, k: number) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k })
      return { eyeR: mid(33, 133), eyeL: mid(362, 263), nose: lerp(f.lm[327], f.lm[358], 0.3), faceMm: f.faceW * f.mmPerPx, yaw: f.yaw }
    }, `/e2e/fixtures/${file}`)
    const ipd = Math.hypot(t.eyes[1][0] - t.eyes[0][0], t.eyes[1][1] - t.eyes[0][1])
    const e1 = Math.hypot(r.eyeR.x - t.eyes[0][0], r.eyeR.y - t.eyes[0][1]) / ipd
    const e2 = Math.hypot(r.eyeL.x - t.eyes[1][0], r.eyeL.y - t.eyes[1][1]) / ipd
    const en = Math.hypot(r.nose.x - t.nostrilL[0], r.nose.y - t.nostrilL[1]) / ipd
    console.log(file, JSON.stringify({ eyeErr: [e1, e2].map((v) => +(v * 100).toFixed(1)), noseErr: +(en * 100).toFixed(1), faceMm: Math.round(r.faceMm), yaw: +r.yaw.toFixed(2) }), '(errors in % of eye distance)')
    expect(e1).toBeLessThan(0.12)
    expect(e2).toBeLessThan(0.12)
    expect(en).toBeLessThan(0.2)
    expect(r.faceMm).toBeGreaterThan(105)
    expect(r.faceMm).toBeLessThan(165)
  }
})

test('watch and ring land on the real watch and ring in a photo of hands', async ({ page }) => {
  await page.goto('/')
  const r = await page.evaluate(async () => {
    const { loadHands, handsOf, watchSpot, ringSpot } = await import('/src/lib/accessories.ts')
    const img = new Image(); img.src = '/e2e/fixtures/hands-cc0.jpg'; await img.decode()
    const hl = await loadHands()
    await hl.setOptions({ runningMode: 'IMAGE' })
    const hands = handsOf(hl.detect(img), img.naturalWidth, img.naturalHeight)
    await hl.setOptions({ runningMode: 'VIDEO' })
    const left = hands.find((h) => h.side === 'left')!
    const w = watchSpot(left), g = ringSpot(left)
    return { n: hands.length, sides: hands.map((h) => h.side), watch: w.centre, ring: g.centre, handW: w.handW, wrist: left.lm[0] }
  })
  const we = Math.hypot(r.watch.x - 468, r.watch.y - 423) / r.handW
  const re = Math.hypot(r.ring.x - 302, r.ring.y - 423) / r.handW
  console.log('hands', JSON.stringify({ ...r, watchErr: +(we * 100).toFixed(1), ringErr: +(re * 100).toFixed(1) }), '(errors in % of hand width)')
  expect(r.n).toBe(2)
  expect(r.sides.sort()).toEqual(['left', 'right'])
  expect(r.wrist.y).toBeGreaterThan(380) // the person's left hand is the lower one, with the real watch
  expect(we).toBeLessThan(0.35)
  expect(re).toBeLessThan(0.3)
})

test('an earring swings when the head moves, then settles straight down', async ({ page }) => {
  await page.goto('/')
  const r = await page.evaluate(async () => {
    const { Pendulum } = await import('/src/lib/accessories.ts')
    const p = new Pendulum()
    const g = 9810 / 0.6 // gravity in px/s² at ~0.6 mm per pixel
    let x = 300
    p.step({ x, y: 200 }, 40, 1 / 60, g)
    let peak = 0
    for (let i = 0; i < 12; i++) { x += 6; peak = Math.max(peak, Math.abs(p.step({ x, y: 200 }, 40, 1 / 60, g))) } // head moves right
    for (let i = 0; i < 240; i++) p.step({ x, y: 200 }, 40, 1 / 60, g) // still for 4 s
    return { peak, rest: Math.abs(p.angle) }
  })
  console.log('earring swing', JSON.stringify(r))
  expect(r.peak).toBeGreaterThan(0.05)   // it swings
  expect(r.rest).toBeLessThan(0.01)      // and settles
})

test('Trial Room: wear accessories on a photo, resize, Frame Fit, upload a real accessory photo', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/trial-room')
  await page.getByRole('tab', { name: /accessories/i }).click()
  await expect(page.getByTestId('accessory-panel')).toBeVisible()
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/face-portrait-1.jpg')
  await page.getByRole('button', { name: 'Try the Aviator sunglasses' }).click()
  await page.getByRole('button', { name: 'Try the Gold jhumkas' }).click()
  await expect(page.getByRole('tab', { name: /accessories · 2/i })).toBeVisible()
  await expect(page.getByTestId('tracking')).toHaveText(/Tracking you/, { timeout: 60_000 })
  await expect(page.getByTestId('frame-fit')).toContainText(/Frame Fit: size [SML]/, { timeout: 30_000 })
  await expect(page.getByTestId('acc-controls')).toBeVisible()
  await page.getByLabel('Accessory size').fill('1.3')
  await expect(page.getByTestId('acc-controls')).toContainText('130%')
  // tapping a worn sample takes it off
  await page.getByRole('button', { name: 'Try the Gold jhumkas' }).click()
  await expect(page.getByRole('tab', { name: /accessories · 1/i })).toBeVisible()
  // a real product-style photo: drawn glasses through the cut-out and type models
  const png = await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 300
    const x = c.getContext('2d')!
    x.fillStyle = '#fafafa'; x.fillRect(0, 0, 600, 300)
    x.fillStyle = '#20302a'; x.strokeStyle = '#a07a20'; x.lineWidth = 10
    for (const cx of [180, 420]) { x.beginPath(); x.ellipse(cx, 150, 95, 70, 0, 0, Math.PI * 2); x.fill(); x.stroke() }
    x.beginPath(); x.moveTo(275, 130); x.lineTo(325, 130); x.stroke()
    return c.toDataURL('image/png').split(',')[1]
  })
  await page.getByTestId('acc-input').setInputFiles({ name: 'my-glasses.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(page.getByRole('tab', { name: /accessories · 1/i })).toBeVisible({ timeout: 120_000 })
  await expect(page.getByRole('button', { name: /my-glasses/ })).toHaveAttribute('aria-pressed', 'true', { timeout: 120_000 })
  expect(errors).toEqual([])
})
