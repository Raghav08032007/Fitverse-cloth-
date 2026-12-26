/** The installable app: service worker registration and the private cache it keeps. */

export const ME_CACHE = 'fitverse-me'

export function registerApp() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true })).catch(() => {})
}

/** Forget the offline copy of your measurements (sign-out, account deletion). */
export async function forgetOfflineCopy() {
  try { if ('caches' in window) await caches.delete(ME_CACHE) } catch { /* private mode etc. */ }
}
