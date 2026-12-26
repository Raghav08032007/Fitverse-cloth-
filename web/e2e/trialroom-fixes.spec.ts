import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { collectErrors } from './helpers'

/**
 * Trial Room fixes (reported 2026-12-22):
 * - a store that refuses links (H&M answers 403) gets clear steps instead of "error (403)", and a
 *   picture copied from the store page can be pasted (Ctrl+V) or dropped on the Trial Room;
 * - the camera message says whether there is no camera, or it is busy or switched off;
 * - the menu bar on dark pages turns to dark glass once the page moves, so nothing shows through it.
 */
test.describe.configure({ timeout: 180_000 })

const SHIRT = readFileSync('e2e/fixtures/garment-shirt.jpg').toString('base64')

async function picture(page: Page, how: 'paste' | 'drop') {
  await page.evaluate(([b64, how]) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const file = new File([bytes], 'shirt.jpg', { type: 'image/jpeg' })
    const dt = new DataTransfer()
    dt.items.add(file)
    if (how === 'paste') document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }))
    else document.querySelector('[data-testid="garment-drop"]')!.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  }, [SHIRT, how] as const)
}

test('a store that refuses links explains the way round, and pasted or dropped pictures become clothes', async ({ page }) => {
  const errors = collectErrors(page)
  // what the server says for H&M (tested against the server in test_lens.py; H&M itself isn't called from tests)
  await page.route('**/api/v1/lens', (r) => r.fulfill({ status: 422, contentType: 'application/json',
    body: JSON.stringify({ error: { code: 'store_blocked', message: "That store doesn't let other websites open its pages.", fields: {} } }) }))
  await page.goto('/trial-room')
  await page.locator('#lens-link').fill('https://www2.hm.com/en_in/productpage.1227183001.html')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByTestId('link-error')).toContainText("This store doesn't let other websites open its pages.")
  await expect(page.getByTestId('copy-steps')).toContainText('Copy image')
  await expect(page.getByTestId('link-error')).not.toContainText('403')

  // right-click → Copy image on the store page, then Ctrl+V here
  await picture(page, 'paste')
  await expect(page.getByRole('button', { name: 'Pasted picture', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
  await expect(page.getByTestId('link-error')).toHaveCount(0)

  // or dragged onto the upload box
  await picture(page, 'drop')
  await expect(page.getByRole('button', { name: 'shirt', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })

  // typing in the link box still pastes text as usual (no picture in the clipboard)
  await page.locator('#lens-link').focus()
  await page.evaluate(() => {
    const dt = new DataTransfer()
    dt.setData('text/plain', 'https://example.com/x')
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }))
  })
  await expect(page.getByRole('button', { name: 'Pasted picture' })).toHaveCount(1)
  expect(errors.filter((e) => !/status of 422/.test(e))).toEqual([])
})

test('the camera message says what is wrong', async ({ page }) => {
  for (const [name, reason, text, retry] of [
    ['NotFoundError', 'missing', "Your computer isn't showing any camera right now.", true],
    ['NotReadableError', 'busy', 'Close other apps using it (Zoom, Teams, Meet)', true],
    ['NotAllowedError', 'denied', 'Camera permission is off.', false],
  ] as const) {
    await page.addInitScript((n) => {
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => Promise.reject(new DOMException('no', n)) } })
    }, name)
    await page.goto('/trial-room')
    await page.getByRole('button', { name: 'Turn on camera' }).click()
    const box = page.getByTestId('camera-problem')
    await expect(box).toHaveAttribute('data-reason', reason)
    await expect(box).toContainText(text)
    await expect(box.getByRole('button', { name: 'Try the camera again' })).toHaveCount(retry ? 1 : 0)
  }
})

test('a camera that was switched off opens by itself when it comes back', async ({ page }) => {
  await page.addInitScript(() => {
    const md = new EventTarget() as EventTarget & Record<string, unknown>
    const w = window as unknown as { __plug: () => void; __plugged: boolean }
    w.__plugged = false
    md.getUserMedia = () => {
      if (!w.__plugged) return Promise.reject(new DOMException('none', 'NotFoundError'))
      const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480
      canvas.getContext('2d')!.fillRect(0, 0, 640, 480)
      return Promise.resolve(canvas.captureStream(10))
    }
    md.enumerateDevices = () => Promise.resolve(w.__plugged ? [{ kind: 'videoinput', deviceId: 'cam', label: '', groupId: '' }] : [])
    w.__plug = () => { w.__plugged = true; md.dispatchEvent(new Event('devicechange')) }
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: md })
  })
  await page.goto('/trial-room')
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await expect(page.getByTestId('camera-problem')).toHaveAttribute('data-reason', 'missing')
  await page.evaluate(() => (window as unknown as { __plug: () => void }).__plug())   // the camera key is pressed again
  await expect(page.getByRole('button', { name: 'Turn off camera' })).toBeVisible()
  await expect(page.getByTestId('camera-problem')).toHaveCount(0)
})

test('a camera that refuses the size request still opens on the second try', async ({ page }) => {
  await page.addInitScript(() => {
    let calls = 0
    const real = navigator.mediaDevices
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: (c: MediaStreamConstraints) => {
      calls++
      ;(window as unknown as { __camCalls: number }).__camCalls = calls
      if (typeof c.video === 'object') return Promise.reject(new DOMException('busy', 'NotReadableError'))
      const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 480
      canvas.getContext('2d')!.fillRect(0, 0, 640, 480)
      return Promise.resolve(canvas.captureStream(10))
    }, enumerateDevices: real?.enumerateDevices?.bind(real) } })
  })
  await page.goto('/trial-room')
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await expect(page.getByTestId('camera-problem')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (window as unknown as { __camCalls: number }).__camCalls)).toBe(2)
  await expect(page.getByRole('button', { name: 'Turn off camera' })).toBeVisible()
})

test('the menu bar on dark pages never lets the page show through', async ({ page }) => {
  for (const path of ['/trial-room', '/lens']) {
    await page.goto(path)
    // the header's colour as [r, g, b, alpha 0–255], whatever colour format the browser reports
    const bg = () => page.getByTestId('site-header').evaluate((h) => {
      const c = document.createElement('canvas').getContext('2d')!
      c.fillStyle = getComputedStyle(h).backgroundColor
      c.fillRect(0, 0, 1, 1)
      return Array.from(c.getImageData(0, 0, 1, 1).data)
    })
    await expect.poll(async () => (await bg())[3]).toBe(0)                          // clear at the very top
    // the page grows as it loads: scroll until it has moved
    await expect.poll(() => page.evaluate(() => { window.scrollTo(0, 60); return window.scrollY })).toBeGreaterThan(4)
    await expect.poll(async () => { const [r, g, b, a] = await bg(); return a >= 204 && Math.max(r, g, b) < 40 }).toBe(true)  // dark glass, 80%+ solid
  }
})
