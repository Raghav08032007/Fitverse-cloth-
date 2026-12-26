import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { expect, test, type BrowserContext, type Worker } from '@playwright/test'
import { browserWithLens, tryOn, type LensBrowser } from './lens-helpers'

/**
 * Phase 21 · Lens works on every store.
 *  1. Lens 1.1 (the real extension, loaded into Chromium): on a store that refuses requests from servers,
 *     the shopper's browser fetches the product picture and hands it to the Trial Room. Works from the
 *     picture itself and from anywhere on the product page.
 *  2. Share → FitVerse on a phone (the installed app's share target, production build).
 */
test.describe.configure({ timeout: 240_000 })

const FV = 'http://127.0.0.1:5180'
const STORE_PORT = 4471
const STORE = `http://localhost:${STORE_PORT}`
const SHIRT = readFileSync('e2e/fixtures/garment-shirt.jpg')

/** A stand-in for H&M: the product picture is refused (403) to anything that isn't a person's browser. */
function startStore(): Promise<Server> {
  const server = createServer((req, res) => {
    const browser = (req.headers['sec-fetch-dest'] !== undefined || /Chrome\//.test(req.headers['user-agent'] ?? '')) && !/FitVerseLens/.test(req.headers['user-agent'] ?? '')
    if (req.url === '/product') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(`<!doctype html><html><head><title>Store</title><meta property="og:title" content="Mysore silk shirt">
        <meta property="og:image" content="/img/shirt.jpg"></head><body><h1>Mysore silk shirt</h1><img src="/img/shirt.jpg" width="400" height="500" alt="shirt"></body></html>`)
    } else if (req.url === '/img/shirt.jpg') {
      if (!browser) { res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Access Denied'); return }
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': SHIRT.length }); res.end(SHIRT)
    } else { res.writeHead(404); res.end() }
  })
  return new Promise((ok) => server.listen(STORE_PORT, '127.0.0.1', () => ok(server)))
}

test.describe('Lens 1.1 in a real browser', () => {
  test.skip(() => test.info().project.name !== 'desktop', 'extensions run on desktop Chrome only')
  let server: Server, lens: LensBrowser, ctx: BrowserContext, sw: Worker

  test.beforeAll(async () => {
    server = await startStore()
    lens = await browserWithLens()
    ctx = lens.ctx
    sw = lens.sw
  })
  test.afterAll(async () => {
    await lens?.close()
    server?.close()
  })

  test('the store refuses servers, so the picture comes from the browser', async () => {
    // what FitVerse's server would get (it says who it is): refused
    const asServer = await fetch(`${STORE}/img/shirt.jpg`, { headers: { 'User-Agent': 'FitVerseLens/1.0 (+garment preview)' } })
    expect(asServer.status).toBe(403)

    // right-click on the product page (the test calls what the menu calls)
    const store = await ctx.newPage()
    await store.goto(`${STORE}/product`)
    const tabId = await sw.evaluate(async (url) => (await chrome.tabs.query({ url: `${url}/*` }))[0].id, STORE)
    const trial = ctx.waitForEvent('page', (p) => p.url().includes('/trial-room?lens='))
    const result = await tryOn(sw, { kind: 'page', tabId, pageUrl: `${STORE}/product` })
    expect(result).toBe('sent')
    const room = await trial
    const tokenUrl = room.url()
    await expect(room.getByRole('button', { name: 'Mysore silk shirt', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
    await expect(room).not.toHaveURL(/lens=/)                                           // used once, then tidied away
    // the cut-out really is the picture: transparent corners
    const alpha = await room.getByRole('button', { name: 'Mysore silk shirt', exact: true }).locator('img').evaluate(async (img: HTMLImageElement) => {
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
      const g = c.getContext('2d')!; g.drawImage(img, 0, 0)
      return g.getImageData(1, c.height - 2, 1, 1).data[3]
    })
    expect(alpha).toBe(0)

    // the hand-over works once: opening the same address again gets nothing and says so
    await room.goto(tokenUrl)
    await expect(room.getByRole('alert')).toContainText("FitVerse Lens didn't send a picture.")
    await room.close()

    // right-click on the picture itself
    const trial2 = ctx.waitForEvent('page', (p) => p.url().includes('/trial-room?lens='))
    expect(await tryOn(sw, { kind: 'image', srcUrl: `${STORE}/img/shirt.jpg`, pageUrl: `${STORE}/img/shirt.jpg` })).toBe('sent')
    const room2 = await trial2
    await expect(room2.getByRole('button', { name: 'From localhost', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
    await room2.close()
    await store.close()
  })

  test('the Lens window shows the waiting picture and asks before fetching', async () => {
    await sw.evaluate((src) => chrome.storage.session.set({ pending: { src, title: 'x', pageUrl: src } }), `${STORE}/img/shirt.jpg`)
    const id = new URL(sw.url()).host
    const page = await ctx.newPage()
    await page.goto(`chrome-extension://${id}/options.html?ask=1`)
    await expect(page.getByRole('alert')).toContainText('Allow Lens to fetch this picture?')
    await expect(page.getByRole('alert')).toContainText('localhost')
    await expect(page.getByRole('button', { name: 'Allow for this store' })).toBeVisible()
    await expect(page.getByText('Allowed on every store.')).toBeVisible()                // this test copy has access already
    await page.close()
  })
})

test('the Trial Room says so when Lens sends nothing', async ({ page }) => {
  await page.goto('/trial-room?lens=no-extension-here')
  await expect(page.getByTestId('lens-wait')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText("FitVerse Lens didn't send a picture.", { timeout: 15_000 })
  await expect(page).not.toHaveURL(/lens=/)
})

test.describe('Share → FitVerse on a phone (installed app)', () => {
  test.use({ baseURL: 'http://127.0.0.1:5181', serviceWorkers: 'allow' })

  test('a shared picture opens in the Trial Room, a shared link is read as a link', async ({ page }) => {
    await page.goto('/trial-room')
    await page.evaluate(async () => { await navigator.serviceWorker.ready })
    await page.reload()
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

    const manifest = await (await page.request.get('/manifest.webmanifest')).json()
    expect(manifest.share_target).toMatchObject({ action: '/share-target', method: 'POST', enctype: 'multipart/form-data' })
    expect(manifest.share_target.params.files[0].accept).toContain('image/*')

    // what Android sends when you tap Share → FitVerse on a product photo
    const b64 = SHIRT.toString('base64')
    const where = await page.evaluate(async (b64) => {
      const form = new FormData()
      form.append('title', 'Kurta')
      form.append('image', new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'kurta.jpg', { type: 'image/jpeg' }))
      const r = await fetch('/share-target', { method: 'POST', body: form, redirect: 'manual' })
      return { type: r.type, cached: !!(await (await caches.open('fitverse-share')).match('/shared-image')) }
    }, b64)
    expect(where).toEqual({ type: 'opaqueredirect', cached: true })
    await page.goto('/trial-room?shared=1')
    await expect(page.getByRole('button', { name: 'Shared picture', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
    await expect(page).not.toHaveURL(/shared=/)
    expect(await page.evaluate(async () => !!(await (await caches.open('fitverse-share')).match('/shared-image')))).toBe(false)   // not kept

    // a shared link (shopping apps share text with the address in it)
    const link = await page.evaluate(async () => {
      const form = new FormData()
      form.append('text', 'Look at this kurta https://shop.example.in/products/kurta-12?utm=share')
      const r = await fetch('/share-target', { method: 'POST', body: form })
      return r.url
    })
    expect(link).toContain('/trial-room?link=' + encodeURIComponent('https://shop.example.in/products/kurta-12?utm=share'))
  })
})
