import { expect, type Page } from '@playwright/test'

export const uniqueEmail = (tag: string) => `e2e.${tag}.${Date.now()}${Math.floor(Math.random() * 1e4)}@example.com`

export async function signUp(page: Page, name: string, email: string, password: string) {
  await page.goto('/join')
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByText('My privacy promise:').click()
  await page.getByRole('button', { name: 'Create my profile' }).click()
  await expect(page).toHaveURL(/\/studio$/)
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto('/signin')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Press and hold the delete button until it confirms. */
export async function holdToDelete(page: Page) {
  const btn = page.getByRole('button', { name: /Hold to delete everything/ })
  await btn.scrollIntoViewIfNeeded()
  const box = (await btn.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(2100)
  await page.mouse.up()
}

export function collectErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  return errors
}
