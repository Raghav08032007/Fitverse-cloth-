import { chromium, expect, test, type Page } from '@playwright/test'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

// Live camera with real stock videos (EVAL_VIDEO=<folder of .y4m> to run). Each video becomes
// Chrome's webcam, so the whole live pipeline runs on moving people: camera → MediaPipe in the
// browser → garment on the body. For each video × garment it samples four times a second for
// SECONDS: is the person tracked, the Trial Room's own fit numbers (alignStats: torso covered,
// cloth off the body), and where the cloth sits against the shoulders, to see how much it jitters.
// Frames and numbers go to EVAL_OUT (video.json). The videos are CC BY (credits in their folder)
// and are not kept in the project.

test.skip(!process.env.EVAL_VIDEO, 'needs stock videos: EVAL_VIDEO=<folder of .y4m>')
const DIR = process.env.EVAL_VIDEO ?? ''
const OUT = process.env.EVAL_OUT ?? 'test-results/camera-video'
const SECONDS = Number(process.env.EVAL_SECONDS ?? 12)
const GARMENTS: { name: string; sample?: string; file?: string }[] = [
  { name: 'Indigo tee', sample: 'Indigo tee' },
  { name: 'hoodie-on-hanger', file: 'e2e/fixtures/store/hoodie-on-hanger.jpg' },
  { name: 'model-blue-tee', file: 'e2e/fixtures/store/model-blue-tee.jpg' },
]
type Pt = { x: number; y: number }
type Win = { __fvAlign?: () => { covered: number; spill: number; offset: number } | null; __fvRig?: { lm: number[][]; torso: Pt[] | Pt[][]; w: number; h: number } | null }

async function wear(page: Page, g: (typeof GARMENTS)[number]) {
  const chip = page.getByRole('button', { name: g.name, exact: true })
  if (await chip.count()) await chip.click()
  else if (g.sample) await page.getByRole('button', { name: `Try the ${g.sample}` }).click()
  else await page.getByTestId('garment-input').setInputFiles(g.file!)
  await expect(chip).toHaveAttribute('aria-pressed', 'true', { timeout: 90_000 })
}

test('garments follow people in real videos', async () => {
  test.setTimeout(3_600_000)
  mkdirSync(OUT, { recursive: true })
  const videos = readdirSync(DIR).filter((f) => f.endsWith('.y4m'))
  const rows: object[] = []
  for (const v of videos) {
    const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${resolve(DIR, v)}`] })
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera'], baseURL: 'http://127.0.0.1:5180' })
    const page = await ctx.newPage()
    await page.route('**/api/v1/trial/realistic/ready', (r) => r.fulfill({ json: { ready: false } }))
    await page.goto('/trial-room')
    for (const [gi, g] of GARMENTS.entries()) {
      await wear(page, g)
      if (gi === 0) {
        await page.getByRole('button', { name: 'Turn on camera' }).click()
        await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 90_000 })
      }
      await page.waitForTimeout(1500) // the cloth settles on the body
      const samples: { t: number; tracked: boolean; align: unknown; rel: number[] | null }[] = []
      const t0 = Date.now()
      let shot = 0
      while (Date.now() - t0 < SECONDS * 1000) {
        const s = await page.evaluate(() => {
          const w = window as unknown as Win
          const tracked = document.querySelector('[data-testid="tracking"]')?.textContent === 'Tracking you'
          const rig = w.__fvRig
          let rel: number[] | null = null
          if (rig && rig.lm[11] && rig.lm[12]) {
            const pts = (rig.torso as unknown[]).flat() as Pt[]
            const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length
            const [l, r] = [rig.lm[11], rig.lm[12]]
            const sw = Math.hypot(l[0] - r[0], l[1] - r[1]) || 1
            // where the cloth's middle sits against the shoulders, in shoulder widths
            rel = [(cx - (l[0] + r[0]) / 2) / sw, (cy - (l[1] + r[1]) / 2) / sw, sw / rig.w]
          }
          return { tracked, align: w.__fvAlign?.() ?? null, rel }
        })
        samples.push({ t: Date.now() - t0, ...s })
        if (Date.now() - t0 > shot * (SECONDS * 1000) / 4 && shot < 4) {
          const png = await page.getByTestId('stage').locator('canvas').first().evaluate((c) => (c as HTMLCanvasElement).toDataURL('image/jpeg', 0.85))
          writeFileSync(join(OUT, `${basename(v, '.y4m')}--${g.name.replace(/\W+/g, '-')}--${shot}.jpg`), Buffer.from(png.split(',')[1], 'base64'))
          shot++
        }
        await page.waitForTimeout(250)
      }
      rows.push({ video: v, garment: g.name, samples })
      const tracked = samples.filter((s) => s.tracked).length / samples.length
      console.log(`VIDEO ${v} | ${g.name} | ${samples.length} samples | tracked ${(tracked * 100).toFixed(0)}%`)
    }
    await browser.close()
  }
  writeFileSync(join(OUT, 'video.json'), JSON.stringify(rows))
  expect(rows.length).toBe(videos.length * GARMENTS.length)
})
