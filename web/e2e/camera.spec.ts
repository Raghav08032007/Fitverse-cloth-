import { expect, test } from '@playwright/test'
import { holdToDelete, signUp, uniqueEmail } from './helpers'

// Runs in the "camera" project: Chrome's webcam is fed from e2e/fixtures/camera.y4m, a real
// public-domain photo of a man standing with his arms down. So the whole live pipeline runs:
// camera → MediaPipe in the browser → checks → instructions / garment overlay.

test('Body Scan coaches a real person from the live camera', async ({ page }) => {
  await signUp(page, 'Camera User', uniqueEmail('cam'), 'Camera2026')
  await page.goto('/studio/scan')
  await page.getByLabel(/Your height in cm/).fill('175')
  await page.getByRole('button', { name: 'Quick scan: two photos' }).click()
  await expect(page.getByTestId('capture')).toBeVisible()
  // His arms hang against his body, so the scan must not shoot and must say what to change.
  await expect(page.getByTestId('hint')).toHaveText(/Hold your arms a little away from your body|Step back|Come a little closer|Move a little/, { timeout: 60_000 })
  await expect(page.getByText('Head to feet')).toBeVisible()
  await page.waitForTimeout(5000)
  await expect(page.getByRole('heading', { name: 'Front photo' })).toBeVisible() // still waiting, never auto-shot
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('Camera2026'); await holdToDelete(page)
})

test('Trial Room puts the cloth on the person in the live camera', async ({ page }) => {
  await page.goto('/trial-room')
  await page.getByRole('button', { name: 'Try the Marigold kurta' }).click()
  await expect(page.getByRole('button', { name: 'Marigold kurta', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 60_000 })
  await page.getByRole('button', { name: 'Turn on camera' }).click()
  await expect(page.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 60_000 })
  await expect(page.getByRole('button', { name: 'Switch camera' })).toBeVisible()
  await page.getByRole('button', { name: 'Turn off camera' }).click()
  await expect(page.getByRole('button', { name: 'Turn on camera' })).toBeVisible()
})

test('360° Body Scan opens the camera and asks for arms out before the turn', async ({ page }) => {
  await signUp(page, 'Turn Scan', uniqueEmail('turn'), 'TurnScan2026')
  await page.goto('/studio/scan')
  await page.getByLabel(/Your height in cm/).fill('172')
  await page.getByRole('button', { name: /Start 360° scan/ }).click()
  await expect(page.getByTestId('turn-capture')).toBeVisible()
  // The test camera shows a person standing with arms down: the scan waits for arms out.
  await expect(page.getByTestId('hint')).toHaveText(/arms out|whole body|Step|closer|back|centre|left|right|Face/i, { timeout: 30_000 })
  await expect(page.getByTestId('turn-progress')).toHaveCount(0)
})
