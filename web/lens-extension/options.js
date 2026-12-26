const ALL = ['https://*/*', 'http://*/*']
const $ = (id) => document.getElementById(id)

const input = $('base')
chrome.storage.sync.get({ base: 'http://127.0.0.1:5180' }, (v) => { input.value = v.base })
$('save').onclick = () => {
  const base = input.value.trim().replace(/\/+$/, '')
  if (!/^https?:\/\//.test(base)) { $('ok').textContent = 'Use http(s)://'; return }
  chrome.storage.sync.set({ base }, () => { $('ok').textContent = 'Saved' })
}

async function showAccess() {
  const all = await chrome.permissions.contains({ origins: ALL })
  const { origins = [] } = await chrome.permissions.getAll()
  const stores = origins.filter((o) => !ALL.includes(o))
  $('access').textContent = all ? 'Allowed on every store.' : stores.length ? `Allowed on ${stores.map((o) => new URL(o.replace('/*', '/')).hostname).join(', ')}.` : 'Not allowed yet: Lens will ask the first time.'
  $('remove').style.display = all || stores.length ? '' : 'none'
}

// a click here is what lets Chrome ask you (the right-click menu alone can't)
async function allow(origins) {
  if (!(await chrome.permissions.request({ origins }))) return false
  await showAccess()
  return true
}
$('allow-all').onclick = () => allow(ALL)
$('remove').onclick = async () => {
  const { origins = [] } = await chrome.permissions.getAll()
  await chrome.permissions.remove({ origins })
  showAccess()
}

// opened by a right-click that needed access: show the picture and ask once
if (new URLSearchParams(location.search).get('ask')) {
  chrome.storage.session.get('pending').then(({ pending }) => {
    if (!pending) return
    $('ask').style.display = 'block'
    const host = new URL(pending.src).hostname
    $('ask-store').textContent = `Lens fetches the picture from ${host} in your browser, so stores that block other websites work too.`
    $('ask-img').src = pending.src
    const go = async (origins) => {
      if (!(await allow(origins))) return
      chrome.runtime.sendMessage({ type: 'fitverse-lens-retry' }, () => window.close())
    }
    $('allow-store').onclick = () => go([new URL(pending.src).origin + '/*'])
    $('allow-all-ask').onclick = () => go(ALL)
  })
}
showAccess()
