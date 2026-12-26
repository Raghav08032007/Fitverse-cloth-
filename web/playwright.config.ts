import { defineConfig, devices } from '@playwright/test'
import { resolve } from 'node:path'

// Runs against the local dev servers (web :5180 → API :5100 → MySQL :3317).
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: 'test-results/e2e.json' }]],
  use: { baseURL: 'http://127.0.0.1:5180', channel: 'chrome', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', testIgnore: /camera\.spec/, use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', testIgnore: /camera\.spec|capture-checks|cloth-physics|phase2\.spec|phase3\.spec/, use: { ...devices['Pixel 7'], channel: 'chrome' } },
    {
      // Webcam fed from a real (public-domain) photo, so the live camera pipeline runs for real.
      name: 'camera',
      testMatch: /camera\.spec/,
      use: {
        ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1440, height: 900 },
        permissions: ['camera'],
        launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${resolve('e2e/fixtures/camera.y4m')}`] },
      },
    },
  ],
  webServer: [
    { command: 'cd ../api && .venv/Scripts/python wsgi.py', url: 'http://127.0.0.1:5100/api/v1/health', reuseExistingServer: true },
    { command: 'npx vite --host 127.0.0.1', url: 'http://127.0.0.1:5180', reuseExistingServer: true },
    // the production build, for the installable-app (service worker) test
    { command: 'npm run build && npx vite preview --host 127.0.0.1', url: 'http://127.0.0.1:5181', reuseExistingServer: true, timeout: 240_000 },
  ],
})
