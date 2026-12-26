// FitVerse Lens, on FitVerse's own pages only: when the Trial Room opens with ?lens=<token>, it asks
// for the picture you right-clicked; this passes it from the extension to the page, once.
(() => {
  const token = new URLSearchParams(location.search).get('lens')
  if (!token) return
  let sent = false
  window.addEventListener('message', (e) => {
    if (sent || e.source !== window || e.origin !== location.origin) return
    if (e.data?.type !== 'fitverse-lens-ready' || e.data.token !== token) return
    sent = true
    chrome.runtime.sendMessage({ type: 'fitverse-lens-take', token }, (pic) => {
      window.postMessage(pic ? { type: 'fitverse-lens-image', token, dataUrl: pic.dataUrl, title: pic.title, source: pic.source }
        : { type: 'fitverse-lens-image', token, missing: true }, location.origin)
    })
  })
  // tell the page Lens is here, so it waits for the picture instead of giving up
  document.documentElement.dataset.fitverseLens = '1.1'
})()
