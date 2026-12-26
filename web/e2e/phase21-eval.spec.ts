import { readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { expect, test } from '@playwright/test'
import { browserWithLens, tryOn } from './lens-helpers'

/**
 * Phase 21 · accuracy and precision of Lens 1.1 (writes docs/eval-phase21.json).
 * Stand-in stores with 5 ways of refusing (or not) × 8 kinds of product page, plus right-clicking the
 * picture itself. For each: did Lens find the product picture (not an icon), fetch it, and land it in
 * the Trial Room with the right name? And what would FitVerse's server have got on its own?
 */
test.describe.configure({ timeout: 900_000 })
test.skip(() => test.info().project.name !== 'desktop', 'extensions run on desktop Chrome only')

const PORT = 4472
const STORE = `http://localhost:${PORT}`
const SHIRT = readFileSync('e2e/fixtures/garment-shirt.jpg')
// a small square "icon" (a real PNG, 1×1), shown at 24 px: must never be picked
const ICON = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

const RULES = {
  open: 'serves everyone',
  'refuses-servers': 'refuses anything that is not a person\u2019s browser (like H&M)',
  'own-pages-only': 'serves pictures only to its own pages (Referer check)',
  cookie: 'serves pictures only with a cookie its product page sets',
  broken: 'the picture is missing (404)',
} as const
type Rule = keyof typeof RULES

const LAYOUTS = {
  'og-absolute': (img: string) => `<meta property="og:title" content="TITLE"><meta property="og:image" content="${STORE}${img}">`,
  'og-relative': (img: string) => `<meta property="og:title" content="TITLE"><meta property="og:image" content="${img}">`,
  'og-secure': (img: string) => `<meta property="og:title" content="TITLE"><meta property="og:image:secure_url" content="${img}">`,
  'twitter-only': (img: string) => `<meta name="twitter:image" content="${img}">`,
  'og-as-name': (img: string) => `<meta name="og:image" content="${img}">`,
  'no-tags-big-picture': () => '',
  'no-tags-lazy-srcset': () => '',
  'no-picture': () => '',
} as const
type Layout = keyof typeof LAYOUTS

function page(rule: Rule, layout: Layout) {
  const base = `/s/${rule}/${layout}`
  const img = `${base}/product.jpg`
  const head = LAYOUTS[layout](img).replace('TITLE', `${rule} ${layout} kurta`)
  const icons = `<img src="${base}/icon.png" width="24" height="24" alt=""><img src="${base}/icon.png?2" width="32" height="32" alt="">`
  const body = layout === 'no-picture' ? '<p>Sold out</p>'
    : layout === 'no-tags-lazy-srcset' ? `${icons}<img srcset="${img} 800w" sizes="400px" width="400" height="500" loading="lazy" alt="kurta">`
    : `${icons}<img src="${img}" width="400" height="500" alt="kurta">`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${rule} ${layout} page</title>${head}</head><body><h1>Kurta</h1>${body}</body></html>`
}

function allowed(rule: Rule, req: IncomingMessage) {
  const ua = req.headers['user-agent'] ?? ''
  if (rule === 'broken') return false
  if (rule === 'refuses-servers') return /Chrome\//.test(ua) && !/FitVerseLens/.test(ua) && req.headers['sec-fetch-mode'] !== undefined
  if (rule === 'own-pages-only') return (req.headers.referer ?? '').startsWith(`${STORE}/s/`)
  if (rule === 'cookie') return /(^|;\s*)bm=ok/.test(req.headers.cookie ?? '')
  return true
}

const fetchedByLens: string[] = []                              // pictures fetched with fetch() (Lens), not by <img> tags
function startStore(): Promise<Server> {
  const server = createServer((req, res) => {
    const m = (req.url ?? '').match(/^\/s\/([a-z-]+)\/([a-z-]+)\/(product\.jpg|icon\.png|product)(?:\?.*)?$/)
    if (!m) { res.writeHead(404); res.end(); return }
    const [, rule, layout, what] = m as unknown as [string, Rule, Layout, string]
    if (what === 'product') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...(rule === 'cookie' ? { 'Set-Cookie': 'bm=ok; Path=/; SameSite=Lax' } : {}) })
      res.end(page(rule, layout)); return
    }
    const ok = allowed(rule, req) || (what === 'icon.png' && rule !== 'broken')
    if (req.headers['sec-fetch-dest'] === 'empty' && ok) fetchedByLens.push(req.url!)
    if (!ok) { res.writeHead(rule === 'broken' ? 404 : 403); res.end('Access Denied'); return }
    const body = what === 'icon.png' ? ICON : SHIRT
    res.writeHead(200, { 'Content-Type': what === 'icon.png' ? 'image/png' : 'image/jpeg', 'Content-Length': body.length }); res.end(body)
  })
  return new Promise((ok) => server.listen(PORT, '127.0.0.1', () => ok(server)))
}

test('Lens 1.1 on 40 product pages and 5 pictures', async () => {
  const server = await startStore()
  const lens = await browserWithLens()
  const rows: Record<string, unknown>[] = []
  try {
    const run = async (rule: Rule, layout: Layout | 'right-click picture') => {
      const base = `/s/${rule}/${layout === 'right-click picture' ? 'og-absolute' : layout}`
      const store = await lens.ctx.newPage()
      await store.goto(`${STORE}${base}/product`)
      await store.waitForLoadState('load')
      const tabId = await lens.sw.evaluate(async (u) => (await chrome.tabs.query({ url: u }))[0].id!, `${STORE}${base}/product`)
      fetchedByLens.length = 0
      const opened = lens.ctx.waitForEvent('page', { timeout: 20_000 }).catch(() => null)
      const outcome = layout === 'right-click picture'
        ? await tryOn(lens.sw, { kind: 'image', tabId, srcUrl: `${STORE}${base}/product.jpg`, pageUrl: `${STORE}${base}/product` })
        : await tryOn(lens.sw, { kind: 'page', tabId, pageUrl: `${STORE}${base}/product` })
      const room = await opened
      let inTrialRoom = false, name = ''
      if (room && outcome === 'sent') {
        const btn = room.locator('aside button[aria-pressed="true"]').filter({ has: room.locator('img') })
        try {
          await expect(btn).toHaveCount(1, { timeout: 60_000 })
          name = (await btn.locator('img').getAttribute('alt')) ?? ''
          inTrialRoom = true
        } catch { /* recorded as not landed */ }
      }
      // what FitVerse's server would get for the product picture on its own (it says who it is)
      const asServer = (await fetch(`${STORE}${base}/product.jpg`, { headers: { 'User-Agent': 'FitVerseLens/1.0 (+garment preview)' } })).status
      const pickedIcon = fetchedByLens.some((u) => u.includes('icon.png'))
      const pickedProduct = fetchedByLens.some((u) => u.includes('product.jpg'))
      rows.push({ rule, layout, outcome, pickedProduct, pickedIcon, inTrialRoom, name, serverAlone: asServer })
      await room?.close()
      await store.close()
    }
    for (const rule of Object.keys(RULES) as Rule[]) {
      for (const layout of Object.keys(LAYOUTS) as Layout[]) await run(rule, layout)
      await run(rule, 'right-click picture')
    }
  } finally {
    await lens.close()
    server.close()
  }

  // expected: a picture to find and the store serves it → "sent", in the Trial Room with the right name;
  // no picture on the page → "link"; picture missing → "address" (the Trial Room explains)
  // (a page with no tags whose only picture failed to load shows no picture at all: Lens sends the page
  // address then, like a page with no picture)
  const expectOutcome = (r: Record<string, unknown>) => r.layout === 'no-picture' || (r.rule === 'broken' && String(r.layout).startsWith('no-tags')) ? 'link'
    : r.rule === 'broken' ? 'address' : 'sent'
  const expectName = (r: Record<string, unknown>) => r.layout === 'right-click picture' ? 'From localhost'
    : ['og-absolute', 'og-relative', 'og-secure'].includes(r.layout as string) ? `${r.rule} ${r.layout} kurta` : `${r.rule} ${r.layout} page`
  const shouldSend = rows.filter((r) => expectOutcome(r) === 'sent')
  const sent = rows.filter((r) => r.outcome === 'sent')
  const byRule = Object.fromEntries((Object.keys(RULES) as Rule[]).map((rule) => {
    const rs = rows.filter((r) => r.rule === rule && expectOutcome(r) === 'sent')
    return [rule, { means: RULES[rule], lens: `${rs.filter((r) => r.inTrialRoom).length}/${rs.length}`, serverAlone: `${rs.filter((r) => r.serverAlone === 200).length}/${rs.length}` }]
  }))
  const out = {
    samples: rows.length,
    outcomeRight: `${rows.filter((r) => r.outcome === expectOutcome(r)).length}/${rows.length}`,
    pictureFound: {
      recall: `${shouldSend.filter((r) => r.pickedProduct || r.outcome === 'sent').length}/${shouldSend.length}`,
      iconsPickedInstead: rows.filter((r) => r.pickedIcon).length,
      precision: `${sent.filter((r) => !r.pickedIcon).length}/${sent.length}`,
    },
    landedInTrialRoom: `${shouldSend.filter((r) => r.inTrialRoom).length}/${shouldSend.length}`,
    nameRight: `${shouldSend.filter((r) => r.name === expectName(r)).length}/${shouldSend.length}`,
    byRule,
    serverAloneWouldWork: `${shouldSend.filter((r) => r.serverAlone === 200).length}/${shouldSend.length}`,
    rows,
  }
  writeFileSync('../docs/eval-phase21.json', JSON.stringify(out, null, 2) + '\n')
  console.log(JSON.stringify({ ...out, rows: undefined }, null, 2))
})
