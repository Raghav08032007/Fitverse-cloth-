/*!
 * FitVerse "Find my size" widget.
 *   <script src="https://YOUR-FITVERSE/widget.js" data-key="pk_live_…"></script>
 *   <button data-fitverse-product="SKU-123">Find my size</button>
 * Optional Fit ID: add data-fitid="fvc_…" (a Brand Hub connection). The shopper says yes once,
 * then every button on the shop shows their size (fitverse:sizes event).
 * The key is checked against this page's domain. Clicking a button opens FitVerse in a small
 * window (so the shopper's FitVerse sign-in works); the recommended size comes back by
 * postMessage, is shown on the button, and is announced with a "fitverse:size" DOM event.
 * Language: data-lang="en" | "ta" | "hi" | "te" | "kn" | "ml" on the script tag, else the shop page's <html lang>; the
 * pop-up and the size badge follow it (FitVerse.setLanguage("hi") changes it later).
 * FitVerse.sizedItems() gives { sku: size } for products this shopper saw their size for (30 days),
 * to send with an order to /api/v1/sales; the fv_sized cookie carries the same for a shop's server.
 */
(function () {
  var script = document.currentScript
  if (!script) return
  var key = script.getAttribute('data-key') || ''
  var base = new URL(script.src).origin
  var brand = null
  var ready = null
  var LANGS = { en: 'Your size: ', ta: 'உங்கள் சைஸ்: ', hi: 'आपका साइज़: ', te: 'మీ సైజు: ', kn: 'ನಿಮ್ಮ ಸೈಜ್: ', ml: 'നിങ്ങളുടെ സൈസ്: ' }
  function pickLang(v) { v = String(v || '').slice(0, 2).toLowerCase(); return LANGS[v] ? v : null }
  var lang = pickLang(script.getAttribute('data-lang')) || pickLang(document.documentElement.lang) || 'en'

  function session() {
    if (!ready) {
      ready = fetch(base + '/api/v1/widget/session', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit',
        body: JSON.stringify({ key: key, origin: window.location.origin }),
      }).then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error((d.error && d.error.message) || 'FitVerse key error'); brand = d.brand; return d }) })
      ready.catch(function (e) { console.warn('[FitVerse]', e.message) })
    }
    return ready
  }

  function label(btn, size) {
    var badge = btn.querySelector('.fitverse-size')
    if (!badge) {
      badge = document.createElement('span')
      badge.className = 'fitverse-size'
      badge.style.cssText = 'margin-left:.5em;padding:.1em .55em;border-radius:999px;background:#2E9E6B;color:#fff;font-weight:700;font-size:.85em'
      btn.appendChild(badge)
    }
    badge.textContent = LANGS[lang] + size
    badge.setAttribute('data-size', size)
  }

  // ---------------------------------------------------------------- sized items (for the brand's results)
  // Which products this shopper saw their size for, and which size: kept in this browser on the shop's
  // own site for 30 days (localStorage, and a first-party cookie the shop's checkout can read). No
  // measurements, no identity. On Shopify it also rides on the cart, so it shows in the order export.
  var SIZED = 'fitverse.sized', DAY = 864e5
  function sizedMap() {
    var m = {}
    try { m = JSON.parse(localStorage.getItem(SIZED) || '{}') || {} } catch (e) { m = {} }
    var now = Date.now()
    Object.keys(m).forEach(function (k) { if (!m[k] || now - m[k].at > 30 * DAY) delete m[k] })
    return m
  }
  function sizedValue(m) {
    return Object.keys(m).sort(function (a, b) { return m[b].at - m[a].at }).slice(0, 30)
      .map(function (k) { return k + ':' + m[k].size }).join(',')
  }
  function remember(sku, size) {
    if (!sku || !size) return
    var m = sizedMap()
    if (m[sku] && m[sku].size === size && Date.now() - m[sku].at < DAY) return
    m[sku] = { size: String(size).toUpperCase(), at: Date.now() }
    var v = sizedValue(m)
    try { localStorage.setItem(SIZED, JSON.stringify(m)) } catch (e) { /* private mode */ }
    document.cookie = 'fv_sized=' + encodeURIComponent(v) + ';path=/;max-age=' + 30 * 86400 + ';SameSite=Lax' + (location.protocol === 'https:' ? ';Secure' : '')
    if (window.Shopify && window.Shopify.shop) {
      fetch('/cart/update.js', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attributes: { _fitverse: v } }) }).catch(function () {})
    }
  }
  function sizedItems() {
    var m = sizedMap(), out = {}
    Object.keys(m).forEach(function (k) { out[k] = m[k].size })
    return out
  }

  function open(btn) {
    var sku = btn.getAttribute('data-fitverse-product')
    session().then(function () {
      var url = base + '/fit/' + encodeURIComponent(brand) + '/' + encodeURIComponent(sku) +
        '?k=' + encodeURIComponent(key) + '&o=' + encodeURIComponent(window.location.origin) + '&lang=' + lang
      var w = window.open(url, 'fitverse', 'width=520,height=780,noopener=no')
      if (!w) window.location.href = url // pop-ups blocked: go there directly
    }).catch(function () {})
  }

  window.addEventListener('message', function (e) {
    if (e.origin !== base || !e.data || e.data.type !== 'fitverse:size') return
    var btns = document.querySelectorAll('[data-fitverse-product="' + CSS.escape(e.data.sku) + '"]')
    btns.forEach(function (b) { label(b, e.data.size) })
    remember(e.data.sku, e.data.size)
    document.dispatchEvent(new CustomEvent('fitverse:size', { detail: { sku: e.data.sku, size: e.data.size, score: e.data.score } }))
  })

  // ---------------------------------------------------------------- Fit ID (optional: data-fitid="fvc_…")
  // The shopper says yes once (OAuth 2.0 + PKCE in a pop-up); then every button on the shop shows
  // their size. The token can only read sizes for this brand's products, and the shopper can take
  // it back from FitVerse at any time.
  var fitidClient = script.getAttribute('data-fitid') || ''
  var store = 'fitverse.fitid.' + fitidClient
  var pending = {}
  var known = {}

  function b64url(bytes) {
    var s = ''
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  }
  function random(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return b64url(a) }
  function tokens() { try { return JSON.parse(localStorage.getItem(store) || 'null') } catch (e) { return null } }
  function keep(t) { if (t) localStorage.setItem(store, JSON.stringify({ access: t.access_token, refresh: t.refresh_token })); else localStorage.removeItem(store) }
  function form(data) { return Object.keys(data).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(data[k]) }).join('&') }
  function tokenCall(data) {
    return fetch(base + '/api/v1/oauth/token', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(data) })
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error_description || d.error || 'Fit ID error'); return d }) })
  }
  function refresh() {
    var t = tokens()
    if (!t || !t.refresh) return Promise.reject(new Error('not connected'))
    return tokenCall({ grant_type: 'refresh_token', refresh_token: t.refresh, client_id: fitidClient })
      .then(function (d) { keep(d); return d }, function (e) { keep(null); throw e })
  }
  function sizes(retried) {
    var t = tokens()
    if (!t) return Promise.resolve(null)
    var list = []
    document.querySelectorAll('[data-fitverse-product]').forEach(function (b) { var s = b.getAttribute('data-fitverse-product'); if (list.indexOf(s) < 0) list.push(s) })
    if (!list.length) return Promise.resolve(null)
    return fetch(base + '/api/v1/fitid/sizes?' + list.slice(0, 50).map(function (s) { return 'sku=' + encodeURIComponent(s) }).join('&'),
      { credentials: 'omit', headers: { Authorization: 'Bearer ' + t.access } })
      .then(function (r) {
        if (r.status === 401 && !retried) return refresh().then(function () { return sizes(true) }, function () { return null })
        if (!r.ok) return null
        return r.json().then(function (d) {
          Object.keys(d.sizes).forEach(function (sku) {
            known[sku] = d.sizes[sku]
            remember(sku, d.sizes[sku].size)
            document.querySelectorAll('[data-fitverse-product="' + CSS.escape(sku) + '"]').forEach(function (b) { label(b, d.sizes[sku].size) })
          })
          document.dispatchEvent(new CustomEvent('fitverse:sizes', { detail: d }))
          return d
        })
      })
  }
  function connect() {
    var verifier = random(48), state = random(16)
    return crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)).then(function (h) {
      pending[state] = verifier
      var q = form({ response_type: 'code', client_id: fitidClient, redirect_uri: base + '/fitid/done', scope: 'size',
        state: state, code_challenge: b64url(new Uint8Array(h)), code_challenge_method: 'S256' })
      var w = window.open(base + '/fitid/authorize?' + q + '&lang=' + lang, 'fitverse-fitid', 'width=520,height=780')
      if (!w) console.warn('[FitVerse] Allow pop-ups to connect Fit ID')
    })
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== base || !e.data || e.data.type !== 'fitverse:fitid') return
    var verifier = pending[e.data.state]
    if (!verifier) return                       // not a request this page made
    delete pending[e.data.state]
    tokenCall({ grant_type: 'authorization_code', code: e.data.code, redirect_uri: base + '/fitid/done', client_id: fitidClient, code_verifier: verifier })
      .then(function (d) { keep(d); document.dispatchEvent(new CustomEvent('fitverse:connected')); return sizes() })
      .catch(function (err) { console.warn('[FitVerse]', err.message) })
  })
  window.FitVerse = {
    connect: connect,
    setLanguage: function (v) {
      lang = pickLang(v) || lang
      document.querySelectorAll('.fitverse-size').forEach(function (b) { var sz = b.getAttribute('data-size'); if (sz) b.textContent = LANGS[lang] + sz })
    },
    sizedItems: sizedItems,
    connected: function () { return !!tokens() },
    disconnect: function () {
      var t = tokens()
      keep(null)
      if (t) fetch(base + '/api/v1/oauth/revoke', { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form({ token: t.refresh || t.access, client_id: fitidClient }) })
      document.querySelectorAll('.fitverse-size').forEach(function (b) { b.remove() })
    },
  }

  function click(btn) {
    var sku = btn.getAttribute('data-fitverse-product')
    // with Fit ID: connect once; after that a click opens the full fit map for that product
    if (fitidClient && !tokens()) return connect()
    if (fitidClient && !known[sku]) return sizes().then(function () { if (!known[sku]) open(btn) })
    open(btn)
  }

  function bind(root) {
    var added = false
    root.querySelectorAll('[data-fitverse-product]').forEach(function (btn) {
      if (btn.__fitverse) return
      btn.__fitverse = true
      added = true
      btn.addEventListener('click', function (ev) { ev.preventDefault(); click(btn) })
      var sku = btn.getAttribute('data-fitverse-product')
      if (known[sku]) label(btn, known[sku].size)
    })
    if (added && fitidClient) sizes()
  }
  session()
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { bind(document) })
  else bind(document)
  new MutationObserver(function () { bind(document) }).observe(document.documentElement, { childList: true, subtree: true })
})()
