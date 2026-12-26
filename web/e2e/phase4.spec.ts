import { expect, test } from '@playwright/test'
import { collectErrors, holdToDelete, signUp, uniqueEmail } from './helpers'

// Real models run here (cut-out + FashionCLIP tagging), so allow time.
test.describe.configure({ timeout: 300_000 })

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

test('My Wardrobe → tag fixes → outfit for today → Occasion Planner → packing list → Trial Room', async ({ page }) => {
  const errors = collectErrors(page)
  await signUp(page, 'Meena Wardrobe', uniqueEmail('wardrobe'), 'Wardrobe2026')
  await page.goto('/studio/wardrobe')
  await expect(page.getByRole('heading', { name: /My Wardrobe/ })).toBeVisible()
  await expect(page.getByText('Your wardrobe is empty')).toBeVisible()

  await page.locator('#wardrobe-photos').setInputFiles([
    'e2e/fixtures/garment-shirt.jpg', 'e2e/fixtures/garment-trousers.jpg', 'e2e/fixtures/garment-jacket-nosleeves.jpg',
  ])
  await expect(page.getByTestId('wardrobe-item')).toHaveCount(3, { timeout: 120_000 })

  // Correct a tag: the navy pair are formal trousers.
  await page.getByTestId('wardrobe-item').filter({ hasText: /navy/i }).first().click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('Type').selectOption('trousers')
  await sheet.getByRole('button', { name: 'formal' }).click()
  await sheet.getByRole('button', { name: 'Save changes' }).click()
  await expect(sheet).toBeHidden()

  // Outfit for today, office: the T-shirt or jacket with the trousers.
  const today = page.getByTestId('today-panel')
  await today.getByRole('radio', { name: /Office/ }).click()
  await expect(today.getByTestId('outfit-stack')).toBeVisible({ timeout: 30_000 })
  await expect(today.getByTestId('outfit-stack').locator('img')).not.toHaveCount(0)
  await today.getByRole('button', { name: 'I’m wearing this' }).click()
  await expect(page.getByText(/Logged/)).toBeVisible()
  await expect(page.getByTestId('ready-for')).toContainText('Office')

  // A wedding: nothing festive in this wardrobe, so FitVerse says what to add.
  await page.goto('/studio/occasions')
  await page.getByRole('button', { name: 'Add occasion' }).click()
  let form = page.getByRole('dialog', { name: 'Add occasion' })
  await form.getByRole('button', { name: /Wedding/ }).click()
  await form.getByLabel('Name').fill('Priya’s wedding')
  await form.getByRole('button', { name: 'Add and plan outfits' }).click()
  await expect(page).toHaveURL(/\/studio\/occasions\/\d+$/)
  await expect(page.getByTestId('missing')).toBeVisible({ timeout: 30_000 })

  // A trip: an outfit per day and a packing list.
  await page.goto('/studio/occasions')
  await page.getByRole('button', { name: 'Add occasion' }).click()
  form = page.getByRole('dialog', { name: 'Add occasion' })
  await form.getByRole('button', { name: /Travel/ }).click()
  await form.getByLabel('Name').fill('Chennai trip')
  const start = new Date(); start.setDate(start.getDate() + 3)
  const end = new Date(start); end.setDate(end.getDate() + 2)
  await form.getByLabel('Date', { exact: true }).fill(iso(start))
  await form.getByLabel('Until (for trips)').fill(iso(end))
  await form.getByRole('button', { name: 'Add and plan outfits' }).click()
  await expect(page.getByTestId('suggestions').getByRole('article').first()).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('suggestions').getByRole('button', { name: 'Pick this outfit' }).first().click()
  await expect(page.getByTestId('chosen')).toBeVisible()
  await page.getByRole('tab', { name: /Packing list/ }).click()
  await expect(page.getByTestId('packing')).toContainText('pieces')
  await expect(page.getByTestId('packing').getByRole('checkbox').first()).toBeVisible()
  await expect(page.getByRole('link', { name: /Send list on WhatsApp/ })).toHaveAttribute('href', /wa\.me/)

  // The calendar shows it.
  await page.goto('/studio/occasions')
  await expect(page.getByTestId('upcoming')).toContainText('Chennai trip')

  // Try a wardrobe top on in the Trial Room.
  await page.goto('/studio/wardrobe')
  await page.getByTestId('wardrobe-item').filter({ hasNotText: /navy/i }).first().click()
  await page.getByRole('link', { name: 'Try it on in the Trial Room' }).click()
  await expect(page).toHaveURL(/trial-room\?wardrobe=\d+/)
  await expect(page.getByText('That piece has no picture to try on.')).toHaveCount(0)

  expect(errors.filter((e) => !/camera|getUserMedia|NotFound|404/i.test(e))).toEqual([])
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('Wardrobe2026'); await holdToDelete(page)
})

test('Family Board: add a look, share, vote without an account, colour harmony', async ({ page, browser }) => {
  await signUp(page, 'Kavya Family', uniqueEmail('board'), 'Family2026')
  await page.goto('/studio/wardrobe')
  await page.locator('#wardrobe-photos').setInputFiles(['e2e/fixtures/garment-shirt.jpg'])
  await expect(page.getByTestId('wardrobe-item')).toHaveCount(1, { timeout: 120_000 })

  await page.goto('/studio/boards')
  await page.getByLabel('Event').fill('Anu’s sangeet')
  await page.getByRole('button', { name: /Party/ }).click()
  await page.getByRole('button', { name: 'Create board' }).click()
  await expect(page).toHaveURL(/\/b\/[\w-]{20,}$/)
  await expect(page.getByTestId('board-title')).toHaveText('Anu’s sangeet')
  await expect(page.getByRole('link', { name: /Share on WhatsApp/ })).toHaveAttribute('href', /wa\.me\/\?text=.*%2Fb%2F/)

  await page.getByRole('button', { name: 'Add a look' }).click()
  const dlg = page.getByRole('dialog', { name: 'Add a look' })
  await dlg.getByLabel('Whose look is it?').fill('Kavya')
  await dlg.getByRole('button', { pressed: false }).filter({ has: page.locator('img') }).first().click()
  await dlg.getByRole('button', { name: 'Add to the board' }).click()
  await expect(page.getByTestId('board-entry')).toHaveCount(1)
  await expect(page.getByTestId('harmony')).toBeVisible()
  const url = page.url()

  // Grandma opens the WhatsApp link: no account, picks with her name.
  const ctx = await browser.newContext()
  const anon = await ctx.newPage()
  await anon.goto(url)
  await expect(anon.getByTestId('board-entry')).toHaveCount(1)
  await expect(anon.getByTestId('board-entry').locator('img').first()).toBeVisible()
  await anon.getByRole('button', { name: 'Vote for this look' }).click()
  await anon.getByRole('dialog', { name: 'Your name' }).getByLabel('Your name').fill('Paati')
  await anon.getByRole('button', { name: 'Vote', exact: true }).click()
  await expect(anon.getByTestId('vote-count')).toHaveText('1')
  await expect(anon.getByTestId('board-entry').getByText('Leading', { exact: true })).toBeVisible()
  await expect(anon.getByRole('button', { name: 'Add a look' })).toHaveCount(0)
  // A second tap removes the vote; one device, one pick.
  await anon.getByRole('button', { name: 'Remove my vote' }).click()
  await expect(anon.getByTestId('vote-count')).toHaveText('0')
  await anon.getByRole('button', { name: 'Vote for this look' }).click()
  await expect(anon.getByTestId('vote-count')).toHaveText('1')
  await ctx.close()

  await page.reload()
  await expect(page.getByTestId('board-entry')).toContainText('Paati')
  await page.getByRole('button', { name: 'Close voting' }).click()
  await expect(page.getByText('Voting closed')).toBeVisible()
  await page.goto('/studio/settings'); await page.getByLabel('Your password').fill('Family2026'); await holdToDelete(page)
})

test('a missing board says so', async ({ page }) => {
  await page.goto('/b/not-a-real-board-token-123')
  await expect(page.getByRole('heading', { name: 'This board doesn’t exist' })).toBeVisible()
})
