// FitVerse Lens: adds "Try on in FitVerse" to the right-click menu of pictures and product pages.
//
// Version 1.1: your browser fetches the product picture itself (the store already shows it to you)
// and hands it straight to the FitVerse Trial Room. FitVerse's server never visits the store, so
// stores that refuse other websites (H&M, Zara…) work too. Only the picture you chose is sent, to the
// Trial Room tab on your own computer; nothing about the page or you.
const DEFAULT = 'http://127.0.0.1:5180'
const MAX_BYTES = 8 * 1024 * 1024

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'fitverse-image', title: 'Try on in FitVerse', contexts: ['image'] })
  chrome.contextMenus.create({ id: 'fitverse-page', title: 'Try this product on in FitVerse', contexts: ['page'] })
  chrome.contextMenus.create({ id: 'fitverse-link', title: 'Try this product on in FitVerse', contexts: ['link'] })
})

/** In the store's page (we have it through activeTab): the product picture, the way link previews find it. */
function findProductPicture() {
  const meta = (k) => document.querySelector(`meta[property="${k}"],meta[name="${k}"]`)?.content
  const og = meta('og:image:secure_url') || meta('og:image') || meta('twitter:image')
  const title = (meta('og:title') || document.title || '').trim().slice(0, 120)
  if (og) return { src: new URL(og, location.href).href, title }
  let best = null
  for (const img of document.images) {
    const r = img.getBoundingClientRect()
    const area = r.width * r.height
    if (img.currentSrc && /^https?:/.test(img.currentSrc) && area > 40000 && (!best || area > best.area)) best = { src: img.currentSrc, area }
  }
  return best ? { src: best.src, title } : null
}

async function toDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(bin)}`
}

/** Fetch the picture in the browser, as the store page itself does (with its cookies), and check it. */
async function fetchPicture(src) {
  const r = await fetch(src, { credentials: 'include', referrerPolicy: 'strict-origin-when-cross-origin' })
  if (!r.ok) throw new Error(`The store answered ${r.status}.`)
  const blob = await r.blob()
  if (!blob.type.startsWith('image/')) throw new Error('That isn\u2019t a picture.')
  if (blob.size > MAX_BYTES) throw new Error('That picture is too large.')
  return blob
}

/** Second try, from inside the store's own page: the request then carries the page's address and
 * cookies, as when the page loads its own pictures (stores that only serve pictures to their own pages). */
function fetchInPage(src, max) {
  return fetch(src, { credentials: 'include' }).then(async (r) => {
    if (!r.ok) return { error: r.status }
    const blob = await r.blob()
    if (!blob.type.startsWith('image/') || blob.size > max) return { error: 'not a picture' }
    return await new Promise((ok) => { const f = new FileReader(); f.onload = () => ok({ dataUrl: f.result }); f.readAsDataURL(blob) })
  }).catch((e) => ({ error: String(e) }))
}

async function hasStoreAccess(src) {
  try { return await chrome.permissions.contains({ origins: [new URL(src).origin + '/*'] }) } catch { return false }
}

/** Hand the picture to a new Trial Room tab: it is kept for a minute for that tab only. */
async function openTrialRoom(base, picture) {
  const token = crypto.randomUUID()
  await chrome.storage.session.set({ [`lens:${token}`]: { ...picture, at: Date.now() } })
  await chrome.tabs.create({ url: `${base}/trial-room?lens=${token}` })
  return token
}

/** The whole right-click: find the picture, fetch it in the browser, open the Trial Room with it. */
async function tryOn({ srcUrl, pageUrl, linkUrl, tabId, kind }) {
  const { base } = await chrome.storage.sync.get({ base: DEFAULT })
  let found = null
  if (kind === 'image' && srcUrl && /^https?:/.test(srcUrl)) found = { src: srcUrl, title: '' }
  else if (kind === 'page' && tabId != null) {
    try {
      const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: findProductPicture })
      found = res?.result ?? null
    } catch { /* a page we can't read (chrome://, the web store): use its address */ }
  }
  if (!found) {
    // a link to another product page, or no picture found: the Trial Room reads the link as before
    const target = linkUrl || pageUrl
    if (target && /^https?:/.test(target)) await chrome.tabs.create({ url: `${base}/trial-room?link=${encodeURIComponent(target)}` })
    return 'link'
  }
  if (!(await hasStoreAccess(found.src))) {
    // not allowed to fetch pictures yet: ask once in the Lens window (a click there can grant it)
    await chrome.storage.session.set({ pending: { ...found, pageUrl } })
    await chrome.tabs.create({ url: chrome.runtime.getURL('options.html?ask=1') })
    return 'ask'
  }
  const source = (() => { try { return new URL(pageUrl || found.src).hostname.replace(/^www\d*\./, '') } catch { return '' } })()
  let dataUrl = null
  try { dataUrl = await toDataUrl(await fetchPicture(found.src)) } catch { /* try from the page below */ }
  if (!dataUrl && tabId != null) {
    try {
      const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: fetchInPage, args: [found.src, MAX_BYTES] })
      if (res?.result?.dataUrl?.startsWith('data:image/')) dataUrl = res.result.dataUrl
    } catch { /* a page we can't run in */ }
  }
  if (dataUrl) {
    await openTrialRoom(base, { dataUrl, title: found.title, source })
    return 'sent'
  }
  // the picture couldn't be fetched either way: fall back to its address, so the Trial Room can explain
  await chrome.tabs.create({ url: `${base}/trial-room?image=${encodeURIComponent(found.src)}` })
  return 'address'
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const kind = info.menuItemId === 'fitverse-image' ? 'image' : info.menuItemId === 'fitverse-page' ? 'page' : 'link'
  tryOn({ srcUrl: info.srcUrl, pageUrl: info.pageUrl || tab?.url, linkUrl: info.linkUrl, tabId: tab?.id, kind })
})

// The FitVerse page (through fitverse.js) collects its picture once, then it is forgotten.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'fitverse-lens-take' && typeof msg.token === 'string') {
    const key = `lens:${msg.token}`
    chrome.storage.session.get(key).then(async (v) => {
      const pic = v[key]
      await chrome.storage.session.remove(key)
      reply(pic && Date.now() - pic.at < 60_000 ? pic : null)
    })
    return true
  }
  if (msg?.type === 'fitverse-lens-retry') {
    // after access was granted in the Lens window: fetch the picture that was waiting
    chrome.storage.session.get('pending').then(async ({ pending }) => {
      await chrome.storage.session.remove('pending')
      if (!pending) return reply('none')
      reply(await tryOn({ srcUrl: pending.src, pageUrl: pending.pageUrl, kind: 'image' }))
    })
    return true
  }
  return false
})

// for the browser tests (they can't click a right-click menu)
globalThis.__fitverseLens = { tryOn, findProductPicture }
