import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

/** The preview server (production build) sends the same headers as vercel.json, so the browser
 * tests check the real Content-Security-Policy before it goes live. Later rules win, as on Vercel. */
function vercelHeaders(): Plugin {
  const rules = (JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')).headers as { source: string; headers: { key: string; value: string }[] }[])
    .map((r) => ({ re: new RegExp('^' + r.source.split('(.*)').map((part) => part.replace(/\./g, '\\.')).join('.*') + '$'), headers: r.headers }))
  return {
    name: 'vercel-headers',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '/').split('?')[0]
        if (!path.startsWith('/api/')) for (const r of rules) if (r.re.test(path)) for (const h of r.headers) res.setHeader(h.key, h.value)
        next()
      })
    },
  }
}

// Ports 5173 and 5000 are taken by other projects on this machine.
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    vercelHeaders(),
    // Installable app. The service worker is only built for production (npm run build); dev is untouched.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,                       // registered in main.tsx, production only
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        id: '/studio',
        name: 'FitVerse — Know your size',
        short_name: 'FitVerse',
        description: 'Measure yourself once with your phone camera and see your size in every Indian brand.',
        start_url: '/studio',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#16120F',
        theme_color: '#16120F',
        categories: ['shopping', 'lifestyle'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Share → FitVerse from any shopping app: a picture opens in the Trial Room (handled on the device
        // by share-target-sw.js), a link is read as a product link
        share_target: {
          action: '/share-target', method: 'POST', enctype: 'multipart/form-data',
          params: { title: 'title', text: 'text', url: 'url', files: [{ name: 'image', accept: ['image/*'] }] },
        },
        shortcuts: [
          { name: 'My measurements', url: '/studio/measurements', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
          { name: 'My Fit ID', url: '/studio/fit-id', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        importScripts: ['/share-target-sw.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: ['samples/**', 'mediapipe/**', 'plugins/**', 'demo-store.html'],
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: '/index.html',
        // shops' pages, the widget and the API are never answered with the app shell
        navigateFallbackDenylist: [/^\/api\//, /^\/widget\.js/, /^\/demo-store/, /^\/plugins\//, /^\/mediapipe\//, /^\/samples\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          // the camera models: big, never change, fetched on first scan, then work offline
          { urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/mediapipe/'),
            handler: 'CacheFirst', options: { cacheName: 'fitverse-models', expiration: { maxEntries: 20 } } },
          // only your own measurements and session, so My Measurements opens offline.
          // Network first: online you always see fresh data. Cleared on sign-out and account deletion.
          { urlPattern: ({ url, sameOrigin, request }) => sameOrigin && request.method === 'GET' && /^\/api\/v1\/(auth\/session|measurements(\/history)?)$/.test(url.pathname),
            handler: 'NetworkFirst', options: { cacheName: 'fitverse-me', networkTimeoutSeconds: 4, expiration: { maxEntries: 5 } } },
        ],
      },
    }),
  ],
  server: {
    port: 5180,
    strictPort: true,
    // Tests and the API proxy use 127.0.0.1; "localhost" can resolve to IPv6 only on Windows.
    host: '127.0.0.1',
    proxy: { '/api': 'http://127.0.0.1:5100' },
    // the Privacy Policy and Terms pages show docs/legal directly (one copy for the lawyer and the site)
    fs: { allow: ['.', '../docs/legal'] },
  },
  // Pre-bundle dependencies that only lazily loaded pages and the segmenter worker use. Found
  // mid-session, they made Vite re-bundle and answer "504 Outdated Optimize Dep" to open pages.
  optimizeDeps: { include: ['qrcode', '@mediapipe/tasks-vision'] },
  worker: { format: 'es' },
  preview: { port: 5181, strictPort: true, proxy: { '/api': 'http://127.0.0.1:5100' } },
  build: {
    rollupOptions: {
      output: { manualChunks: (id) => (id.includes('three') || id.includes('@react-three') ? 'three' : undefined) },
    },
  },
})
