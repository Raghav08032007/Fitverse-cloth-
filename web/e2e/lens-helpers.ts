import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type BrowserContext, type Worker } from '@playwright/test'

/**
 * The Lens extension as shipped, except that store access is granted up front: Chrome's "Allow" prompt
 * can't be clicked by a test, so optional_host_permissions become host_permissions in this copy.
 */
export function extensionCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'fitverse-lens-'))
  cpSync('lens-extension', dir, { recursive: true })
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  m.host_permissions = m.optional_host_permissions
  delete m.optional_host_permissions
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(m, null, 2))
  return dir
}

/** Playwright's own Chromium (Chrome itself no longer loads unpacked extensions from the command line):
 * the one this Playwright expects, or any Playwright Chromium already on this computer. */
function chromiumPath(): string | undefined {
  if (existsSync(chromium.executablePath())) return undefined
  const root = join(process.env.LOCALAPPDATA ?? join(process.env.HOME ?? '', '.cache'), 'ms-playwright')
  if (!existsSync(root)) return undefined
  for (const d of readdirSync(root).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse()) {
    const exe = join(root, d, 'chrome-win64', 'chrome.exe')
    if (existsSync(exe)) return exe
  }
  return undefined
}

export type LensBrowser = { ctx: BrowserContext; sw: Worker; close: () => Promise<void> }

/** A Chromium with Lens loaded, and its background service worker. */
export async function browserWithLens(): Promise<LensBrowser> {
  const ext = extensionCopy()
  const profile = mkdtempSync(join(tmpdir(), 'fitverse-profile-'))
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', executablePath: chromiumPath(), headless: true, viewport: { width: 1440, height: 900 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  })
  const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker')
  return {
    ctx, sw,
    close: async () => {
      await ctx.close()
      for (const d of [ext, profile]) try { rmSync(d, { recursive: true, force: true }) } catch { /* Windows may hold a file */ }
    },
  }
}

/** What the right-click menu calls, from the test. */
export function tryOn(sw: Worker, args: { kind: 'image' | 'page' | 'link'; tabId?: number; pageUrl?: string; srcUrl?: string; linkUrl?: string }) {
  return sw.evaluate((a) => (globalThis as unknown as { __fitverseLens: { tryOn: (x: object) => Promise<string> } }).__fitverseLens.tryOn(a), args)
}
