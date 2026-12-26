import { expect, test, type Page } from '@playwright/test'
import { holdToDelete, signUp, uniqueEmail } from './helpers'

/**
 * Phase 6 · Complete Look (hair colour, makeup, styling).
 * Accuracy is measured against things marked by hand on public-domain photos (e2e/fixtures/CREDITS.md):
 * the lip outline of three faces, solid-hair and not-hair points on two photos, and headscarf points
 * on two photos where the hair is covered.
 */
test.describe.configure({ timeout: 240_000 })

type P = [number, number]
/** Lip outlines traced by hand on 6–8× zoomed crops (photo pixels). inner = the open mouth (teeth). */
const LIPS: Record<string, { outer: P[]; inner: P[] }> = {
  'face-colour-1.jpg': {
    outer: [[567, 305], [572, 300], [580, 296], [592, 293], [605, 294], [618, 293], [630, 296], [638, 300], [642, 304], [630, 312], [622, 318], [608, 323], [595, 322], [583, 318], [575, 312]],
    inner: [[568, 305], [575, 302], [588, 300], [605, 300], [625, 301], [637, 303], [630, 307], [618, 310], [605, 313], [593, 312], [580, 308]],
  },
  'face-colour-2.jpg': {
    outer: [[287, 247], [293, 241], [302, 237], [312, 235], [320, 236], [330, 235], [340, 239], [350, 247], [342, 252], [333, 257], [320, 260], [307, 259], [297, 256], [290, 251]],
    inner: [],
  },
  'face-colour-3.jpg': {
    outer: [[566, 324], [572, 321], [580, 318], [590, 317], [600, 319], [608, 317], [620, 317], [633, 318], [643, 320], [652, 321], [643, 326], [633, 337], [625, 347], [615, 352], [603, 353], [592, 351], [582, 344], [575, 337], [570, 330]],
    inner: [],
  },
}

/** Points clearly inside the hair, and clearly not hair (skin, lips, background, clothes). */
const HAIR_PTS: Record<string, { hair: P[]; not: P[] }> = {
  'face-colour-3.jpg': {
    hair: [[500, 60], [560, 40], [640, 60], [455, 250], [720, 260], [760, 380], [700, 480], [740, 560]],
    not: [[100, 100], [150, 300], [200, 400], [600, 260], [610, 330], [590, 380], [480, 400], [600, 470], [900, 480]],
  },
  'face-colour-4.jpg': {
    hair: [[300, 80], [230, 250], [200, 400], [560, 250], [580, 430], [620, 600], [650, 700], [250, 560]],
    not: [[360, 330], [420, 395], [330, 180], [900, 300], [80, 150], [300, 700], [450, 750]],
  },
}
/** Headscarf points: hair dye must leave these alone. (A little real hair shows at the forehead; dyeing that is right.) */
const SCARF_PTS: Record<string, P[]> = {
  'face-colour-1.jpg': [[500, 115], [640, 110], [720, 250], [745, 180], [470, 180], [470, 300], [720, 340], [620, 70]],
  'face-colour-2.jpg': [[300, 40], [380, 60], [260, 80], [420, 150], [430, 130], [410, 220]],
}

/** In the page: load a photo, find the face (single-image mode), and return helpers. */
async function inPage<T>(page: Page, file: string, body: string, arg?: unknown): Promise<T> {
  return page.evaluate(async ({ src, body, arg }) => {
    const { loadFace, faceOf } = await import('/src/lib/accessories.ts')
    const mk = await import('/src/lib/makeup.ts')
    const { loadSegmenter } = await import('/src/lib/pose.ts')
    const img = new Image(); img.src = src; await img.decode()
    const W = img.naturalWidth, H = img.naturalHeight
    const fl = await loadFace()
    await fl.setOptions({ runningMode: 'IMAGE' })
    const res = fl.detect(img)
    await fl.setOptions({ runningMode: 'VIDEO' })
    const face = res.faceLandmarks[0] ? faceOf(res.faceLandmarks[0], W, H) : null
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H
    const ctx = canvas.getContext('2d')! // GPU-backed, like the Trial Room's stage
    ctx.drawImage(img, 0, 0)
    const before = ctx.getImageData(0, 0, W, H).data
    const fn = new Function('ctx', 'canvas', 'img', 'face', 'mk', 'loadSegmenter', 'before', 'W', 'H', 'arg', `return (async () => { ${body} })()`)
    return fn(ctx, canvas, img, face, mk, loadSegmenter, before, W, H, arg)
  }, { src: `/e2e/fixtures/${file}`, body, arg }) as Promise<T>
}

test('lipstick lands on the lips marked by hand, in the chosen colour', async ({ page }) => {
  await page.goto('/')
  const all: { iou: number; spill: number; miss: number; dE: number }[] = []
  for (const [file, truth] of Object.entries(LIPS)) {
    for (const shade of [{ name: 'Classic red', hex: '#b8262f' }, { name: 'Rose nude', hex: '#c98f88' }]) {
      const r = await inPage<{ iou: number; spill: number; miss: number; dE: number; meanLab: number[]; target: number[] }>(page, file, `
        const m = new mk.MakeupRenderer()
        const { box, alpha } = m.lipMask(face, W, H)
        // ground truth: outer outline minus the open mouth
        const t = document.createElement('canvas'); t.width = W; t.height = H
        const tx = t.getContext('2d', { willReadFrequently: true })
        tx.fillStyle = '#fff'; tx.beginPath(); arg.outer.forEach(([x, y], i) => i ? tx.lineTo(x, y) : tx.moveTo(x, y)); tx.closePath(); tx.fill()
        if (arg.inner.length) { tx.globalCompositeOperation = 'destination-out'; tx.beginPath(); arg.inner.forEach(([x, y], i) => i ? tx.lineTo(x, y) : tx.moveTo(x, y)); tx.closePath(); tx.fill() }
        const td = tx.getImageData(0, 0, W, H).data
        let inter = 0, pred = 0, gt = 0
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const g = td[(y * W + x) * 4 + 3] > 127
          const bx = x - box.x, by = y - box.y
          const p = bx >= 0 && by >= 0 && bx < box.w && by < box.h && alpha[(by * box.w + bx) * 4 + 3] > 127
          if (g) gt++; if (p) pred++; if (g && p) inter++
        }
        // paint and read back the colour on the solid part of the lips
        m.draw(ctx, face, { ...mk.NO_MAKEUP, lipstick: arg.shade, finish: 'matte', intensity: 1 })
        const d = ctx.getImageData(box.x, box.y, box.w, box.h).data
        let n = 0, L = 0, A = 0, B = 0
        for (let i = 0; i < box.w * box.h; i++) {
          if (alpha[i * 4 + 3] < 250) continue
          const [l, a, b] = mk.rgbToLab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); L += l; A += a; B += b; n++
        }
        const meanLab = [L / n, A / n, B / n], target = mk.hexLab(arg.shade.hex)
        return { iou: inter / (pred + gt - inter), spill: (pred - inter) / pred, miss: (gt - inter) / gt, dE: mk.deltaE(meanLab, target), meanLab, target }
      `, { ...truth, shade })
      console.log(file, shade.name, JSON.stringify({ iou: +r.iou.toFixed(3), spill: +r.spill.toFixed(3), miss: +r.miss.toFixed(3), dE: +r.dE.toFixed(1), lab: r.meanLab.map((v) => +v.toFixed(1)), target: r.target.map((v) => +v.toFixed(1)) }))
      all.push(r)
      expect(r.iou).toBeGreaterThan(0.6)
      expect(r.spill).toBeLessThan(0.25)
      expect(r.dE).toBeLessThan(10)
    }
  }
  const mean = (k: 'iou' | 'spill' | 'miss' | 'dE') => all.reduce((s, r) => s + r[k], 0) / all.length
  console.log('LIPS MEAN', JSON.stringify({ iou: +mean('iou').toFixed(3), spill: +mean('spill').toFixed(3), miss: +mean('miss').toFixed(3), dE: +mean('dE').toFixed(1) }))
})

const HAIR_BODY = `
  const seg = await loadSegmenter()
  const res = seg.segmentForVideo(img, performance.now() + Math.random() * 1000)
  const c = res.confidenceMasks[1]
  const mask = { data: c.getAsFloat32Array().slice(), w: c.width, h: c.height }
  res.confidenceMasks.forEach((m) => m.close())
  const hc = new mk.HairColourer()
  hc.draw(ctx, mask, { shade: 'Burgundy', hex: '#5c1628', style: 'full', strength: 1 }, face)
  const after = ctx.getImageData(0, 0, W, H).data
  const dE = (x, y) => { const i = (Math.round(y) * W + Math.round(x)) * 4
    return mk.deltaE(mk.rgbToLab(before[i], before[i + 1], before[i + 2]), mk.rgbToLab(after[i], after[i + 1], after[i + 2])) }
  const maskAt = (x, y) => mask.data[Math.min(mask.h - 1, Math.floor(y / H * mask.h)) * mask.w + Math.min(mask.w - 1, Math.floor(x / W * mask.w))]
  let changed = 0, inMask = 0, inMaskChanged = 0, outMask = 0, leak = 0
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    const d = dE(x, y), m = maskAt(x, y)
    if (d > 5) changed++
    if (m > 0.6) { inMask++; if (d > 5) inMaskChanged++ }
    if (m < 0.05) { outMask++; if (d > 2) leak++ }
  }
  const faceArea = face ? face.faceW * face.faceH : W * H
  return {
    pts: (arg.pts || []).map(([x, y]) => +dE(x, y).toFixed(1)),
    not: (arg.not || []).map(([x, y]) => +dE(x, y).toFixed(1)),
    changedOfFace: changed * 4 / faceArea, coverage: inMask ? inMaskChanged / inMask : 0, leak: outMask ? leak / outMask : 0,
  }
`

test('hair colour covers the hair and nothing else', async ({ page }) => {
  await page.goto('/')
  for (const [file, t] of Object.entries(HAIR_PTS)) {
    const r = await inPage<{ pts: number[]; not: number[]; coverage: number; leak: number; changedOfFace: number }>(page, file, HAIR_BODY, { pts: t.hair, not: t.not })
    const hit = r.pts.filter((d) => d > 8).length
    console.log(file, JSON.stringify({ hairPointsDyed: `${hit}/${r.pts.length}`, hairDE: r.pts, notHairDE: r.not, coverage: +r.coverage.toFixed(3), leak: +r.leak.toFixed(4) }))
    expect(hit / r.pts.length).toBeGreaterThanOrEqual(0.85)
    expect(Math.max(...r.not)).toBeLessThan(2)
    expect(r.coverage).toBeGreaterThan(0.9)
    expect(r.leak).toBeLessThan(0.002)
  }
})

test('hair colour looks the same on the GPU and on the CPU fallback', async ({ page }) => {
  await page.goto('/')
  for (const file of ['face-colour-3.jpg', 'face-colour-4.jpg']) {
    for (const style of ['full', 'highlights', 'ombre']) {
      const r = await inPage<{ meanDE: number; p95: number; n: number }>(page, file, `
        const seg = await loadSegmenter()
        const res = seg.segmentForVideo(img, performance.now() + Math.random() * 1000)
        const c = res.confidenceMasks[1]
        const mask = { data: c.getAsFloat32Array().slice(), w: c.width, h: c.height }
        res.confidenceMasks.forEach((m) => m.close())
        const hs = { shade: 'Copper', hex: '#9a4a22', style: arg.style, strength: 0.9 }
        const out = []
        for (const cpu of [false, true]) {
          ctx.drawImage(img, 0, 0)
          const hc = new mk.HairColourer(); if (cpu) hc.cpuOnly(4e6) // same resolution as the GPU
          hc.draw(ctx, mask, hs, face)
          out.push(ctx.getImageData(0, 0, W, H).data)
        }
        const ds = []
        for (let i = 0; i < W * H; i += 3) {
          const q = i * 4
          if (out[0][q] === before[q] && out[1][q] === before[q] && out[0][q + 1] === before[q + 1] && out[1][q + 1] === before[q + 1]) continue
          ds.push(mk.deltaE(mk.rgbToLab(out[0][q], out[0][q + 1], out[0][q + 2]), mk.rgbToLab(out[1][q], out[1][q + 1], out[1][q + 2])))
        }
        ds.sort((a, b) => a - b)
        return { meanDE: ds.reduce((a, b) => a + b, 0) / ds.length, p95: ds[Math.floor(ds.length * 0.95)], n: ds.length }
      `, { style })
      console.log(file, style, JSON.stringify({ meanDE: +r.meanDE.toFixed(2), p95: +r.p95.toFixed(2), pixels: r.n }))
      // compared at the same resolution; the CPU path works in colour bins, so tiny differences remain
      expect(r.meanDE).toBeLessThan(2)
      expect(r.p95).toBeLessThan(5)
    }
  }
})

test('hair colour leaves headscarves and dupattas alone', async ({ page }) => {
  await page.goto('/')
  for (const [file, pts] of Object.entries(SCARF_PTS)) {
    const r = await inPage<{ pts: number[]; changedOfFace: number }>(page, file, HAIR_BODY, { pts })
    console.log(file, JSON.stringify({ scarfDE: r.pts, dyedAreaOfFace: +r.changedOfFace.toFixed(3) }))
    expect(Math.max(...r.pts)).toBeLessThan(2)
    // only the bit of real hair at the forehead may change: far less than the scarf's area
    expect(r.changedOfFace).toBeLessThan(0.15)
  }
})

test('Trial Room on a photo stays smooth with full makeup and hair colour', async ({ page }) => {
  test.skip(test.info().project.name === 'mobile', 'frame rate measured on desktop')
  const fps = async (ms = 6000) => {
    const a = await page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0)
    await page.waitForTimeout(ms)
    const b = await page.evaluate(() => (window as unknown as { __fvFrames?: number }).__fvFrames ?? 0)
    return ((b - a) * 1000) / ms
  }
  await page.goto('/trial-room?tab=look')
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/face-colour-3.jpg')
  await expect(page.getByTestId('tracking')).toHaveText(/Tracking you/, { timeout: 60_000 })
  // Two rounds of plain → makeup → makeup + hair, averaged, so a busy machine's drift hits all three alike.
  const sum = { plain: 0, makeup: 0, look: 0 }
  for (let round = 0; round < 2; round++) {
    await page.waitForTimeout(1500)
    sum.plain += await fps(5000)
    await page.getByRole('radio', { name: 'Makeup' }).click()
    await page.getByRole('button', { name: 'Classic red lipstick' }).click()
    await page.getByRole('button', { name: 'Kajal' }).click()
    await page.getByRole('radio', { name: 'Winged' }).click()
    await page.getByRole('button', { name: 'Peach blush' }).click()
    await page.getByRole('button', { name: 'Red bindi' }).click()
    await page.waitForTimeout(round ? 1500 : 4000) // the face tracker loads the first time
    sum.makeup += await fps(5000)
    await page.getByRole('radio', { name: 'Hair colour' }).click()
    await page.getByRole('button', { name: 'Copper hair' }).click()
    await page.getByRole('radio', { name: 'Highlights' }).click()
    await page.waitForTimeout(round ? 1500 : 5000) // the segmenter loads the first time
    sum.look += await fps(5000)
    await page.getByRole('button', { name: 'Back to my own colour' }).click()
    await page.getByRole('radio', { name: 'Makeup' }).click()
    await page.getByRole('button', { name: 'Remove all makeup' }).click()
  }
  const plain = sum.plain / 2, makeup = sum.makeup / 2, look = sum.look / 2
  console.log('PHOTO-MODE FPS', JSON.stringify({ plain: +plain.toFixed(1), makeup: +makeup.toFixed(1), makeupAndHair: +look.toFixed(1), hairKeeps: +(look / makeup).toFixed(2) }))
  // a still photo is tracked and segmented once; recolouring runs on the GPU
  expect(look).toBeGreaterThan(30)
  expect(makeup).toBeGreaterThan(30)
})

test('Colours That Suit You: selfie → tone → quiz → palette → save', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await signUp(page, 'Meera', uniqueEmail('style'), 'Colours2026')
  await page.goto('/studio/style')
  await page.getByTestId('selfie-input').setInputFiles('e2e/fixtures/face-colour-2.jpg')
  await expect(page.getByTestId('tone-arc')).toBeVisible({ timeout: 60_000 })
  await page.getByRole('button', { name: /That's me: tone \d+/ }).click()
  await expect(page.getByTestId('quiz')).toBeVisible()
  const groups = page.getByTestId('quiz').getByRole('radiogroup')
  await expect(groups).toHaveCount(3)
  for (let i = 0; i < 3; i++) await groups.nth(i).getByRole('radio').first().click()
  await page.getByRole('button', { name: 'Show my colours' }).click()
  await expect(page.getByTestId('style-result')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('palette').locator('button, [role=button], span').first()).toBeVisible()
  await expect(page.getByTestId('drape')).toBeVisible()
  await page.getByTestId('save-profile').click()
  await expect(page.getByTestId('save-profile')).toHaveText(/Update my style profile/, { timeout: 15_000 })
  await expect(page.getByTestId('face-tips')).toBeVisible()
  // the profile is kept: reload goes straight to the results
  await page.reload()
  await expect(page.getByTestId('style-result')).toBeVisible({ timeout: 15_000 })
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('Colours2026'); await holdToDelete(page)
  expect(errors).toEqual([])
})

test('Complete Look: suggest, save from the Trial Room, compare, send to a Family Board', async ({ page, browser }) => {
  test.skip(test.info().project.name === 'mobile', 'desktop flow; mobile covered by the Trial Room tab test')
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await signUp(page, 'Kavya', uniqueEmail('looks'), 'Looks2026')

  // 1 · plan a look from colours
  await page.goto('/studio/looks')
  await page.getByRole('radiogroup', { name: 'Occasion' }).getByRole('radio').first().click()
  await page.getByRole('tab', { name: 'Pick its colours' }).click()
  const cols = page.getByTestId('colour-pick').getByRole('button')
  await cols.nth(0).click(); await cols.nth(3).click()
  await page.getByRole('button', { name: /Suggest the complete look/ }).click()
  await expect(page.getByTestId('look-suggestion-card')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Save this look' }).click()
  await expect(page.getByTestId('saved-looks').locator('p.text-xl')).toHaveCount(1, { timeout: 15_000 })

  // 2 · two looks with photos from the Trial Room's Hair & makeup tab
  for (const shade of ['Classic red lipstick', 'Coral lipstick']) {
    await page.goto('/trial-room?tab=look')
    await page.getByTestId('person-input').setInputFiles('e2e/fixtures/face-colour-2.jpg')
    await expect(page.getByTestId('look-panel')).toBeVisible()
    await page.getByRole('button', { name: shade }).click()
    await expect(page.getByRole('button', { name: shade })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('tracking')).toHaveText(/Tracking you/, { timeout: 60_000 })
    await page.getByTestId('save-look').click()
    await expect(page.getByText('Look saved. Find it in Complete Look.')).toBeVisible({ timeout: 20_000 })
  }

  // 3 · compare them
  await page.goto('/studio/looks')
  await expect(page.getByTestId('saved-looks').locator('p.text-xl')).toHaveCount(3)
  const boxes = page.getByTestId('saved-looks').getByRole('checkbox')
  await expect(boxes).toHaveCount(2)
  await boxes.nth(0).check(); await boxes.nth(1).check()
  await page.getByTestId('compare-btn').click()
  await expect(page.getByTestId('compare')).toBeVisible()
  await page.getByLabel('Compare divider').fill('0.2')
  await page.getByTestId('compare').getByRole('button', { name: 'Close' }).click()

  // 4 · send one to a Family Board; family see the photo without an account
  await page.goto('/studio/boards')
  await page.getByLabel('Event').fill('Diwali at home')
  await page.getByRole('button', { name: /Party/ }).click()
  await page.getByRole('button', { name: 'Create board' }).click()
  await expect(page).toHaveURL(/\/b\/[\w-]{20,}$/)
  const boardUrl = page.url()
  await page.goto('/studio/looks')
  await page.getByRole('button', { name: 'Family Board' }).first().click()
  const dlg = page.getByRole('dialog', { name: 'Send to a Family Board' })
  await dlg.getByLabel('Whose look is it?').fill('Kavya')
  await dlg.getByRole('button', { name: /Diwali at home/ }).click()
  await expect(dlg).toBeHidden({ timeout: 15_000 })
  const ctx = await browser.newContext()
  const anon = await ctx.newPage()
  await anon.goto(boardUrl)
  await expect(anon.getByTestId('board-look')).toHaveCount(1, { timeout: 15_000 })
  await expect(anon.getByTestId('board-look').locator('img')).toBeVisible()
  await ctx.close()

  // 5 · wear a saved look again, then delete its photo
  await page.getByRole('link', { name: 'Wear again' }).first().click()
  await expect(page).toHaveURL(/savedLook=\d+/)
  await expect(page.getByTestId('look-panel')).toBeVisible()
  await page.goto('/studio/looks')
  await page.getByRole('button', { name: /^Delete the photo of/ }).first().click()
  await expect(page.getByTestId('saved-looks').getByRole('checkbox')).toHaveCount(1, { timeout: 10_000 })

  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('Looks2026'); await holdToDelete(page)
  expect(errors).toEqual([])
})

test('Trial Room Hair & makeup tab works on a photo (also on phones)', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/trial-room?tab=look')
  await page.getByTestId('person-input').setInputFiles('e2e/fixtures/face-colour-3.jpg')
  await expect(page.getByTestId('tracking')).toHaveText(/Tracking you/, { timeout: 60_000 })
  const stage = page.getByTestId('stage').locator('canvas').first()
  const plain = await stage.screenshot()
  await expect(page.getByTestId('makeup-controls')).toBeVisible()
  await page.getByRole('button', { name: 'Classic red lipstick' }).click()
  await page.getByRole('button', { name: 'Kajal' }).click()
  await page.getByRole('radio', { name: 'Winged' }).click()
  await page.getByRole('radio', { name: 'Hair colour' }).click()
  await expect(page.getByTestId('hair-controls')).toBeVisible()
  await page.getByRole('button', { name: 'Burgundy hair' }).click()
  await page.getByRole('radio', { name: 'Highlights' }).click()
  // the stage changes once the face tracker and segmenter have loaded
  await expect.poll(async () => Buffer.compare(await stage.screenshot(), plain) !== 0, { timeout: 60_000 }).toBe(true)
  await page.waitForTimeout(1500)
  const withLook = await stage.screenshot()
  // "hold for before" shows the plain photo while held
  const ba = page.getByTestId('before-after')
  // held with the keyboard: on phones the button is below the garment controls, off screen,
  // and pressing the mouse at off-screen coordinates (as this test once did) hits nothing
  await ba.focus()
  await page.keyboard.down(' ')
  await expect.poll(async () => Buffer.compare(await stage.screenshot(), withLook) !== 0, { timeout: 10_000 }).toBe(true)
  await page.keyboard.up(' ')
  // on phones the same button is on the photo itself, so you can see the change while you hold it
  if (test.info().project.name === 'mobile') {
    const onStage = page.getByTestId('before-after-stage')
    await stage.scrollIntoViewIfNeeded()
    await expect(onStage).toBeInViewport()
    // canvas pixels (not a screenshot, which would include the button itself)
    const pixels = () => stage.evaluate((c: HTMLCanvasElement) => Array.from(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.filter((_, i) => i % 4096 === 0)))
    const diff = (a: number[], b: number[]) => a.reduce((t, v, i) => t + Math.abs(v - b[i]), 0) / a.length
    const look = await pixels()
    const sb = (await onStage.boundingBox())!
    await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2)
    await page.mouse.down()
    await expect.poll(async () => diff(await pixels(), look), { timeout: 10_000 }).toBeGreaterThan(0.5)
    await page.mouse.up()
    await expect.poll(async () => diff(await pixels(), look), { timeout: 10_000 }).toBeLessThan(0.5)
  } else {
    await expect(page.getByTestId('before-after-stage')).toBeHidden()
  }
  // signed out: saving asks you to sign in (button disabled)
  await expect(page.getByTestId('save-look')).toBeDisabled()
  expect(errors).toEqual([])
})
