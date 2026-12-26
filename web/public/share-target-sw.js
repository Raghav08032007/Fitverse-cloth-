// Share → FitVerse (the installed app on a phone). Loaded into the app's service worker.
// A shared picture is kept on this device only (never uploaded here) and the Trial Room opens with it.
// A shared link opens the Trial Room with the link, which reads it as before.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'POST' || url.origin !== self.location.origin || url.pathname !== '/share-target') return
  event.respondWith((async () => {
    try {
      const form = await event.request.formData()
      const file = form.getAll('image').find((f) => f && typeof f !== 'string' && f.type.startsWith('image/') && f.size > 0)
      if (file) {
        const cache = await caches.open('fitverse-share')
        await cache.put('/shared-image', new Response(file, { headers: { 'Content-Type': file.type } }))
        return Response.redirect('/trial-room?shared=1', 303)
      }
      const text = `${form.get('url') || ''} ${form.get('text') || ''}`
      const link = text.match(/https?:\/\/[^\s"<>]+/)
      return Response.redirect(link ? `/trial-room?link=${encodeURIComponent(link[0])}` : '/trial-room', 303)
    } catch {
      return Response.redirect('/trial-room', 303)
    }
  })())
})
