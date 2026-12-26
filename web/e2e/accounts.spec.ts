import { expect, test } from '@playwright/test'
import { collectErrors, holdToDelete, signIn, signUp, uniqueEmail } from './helpers'

// Several sample shoppers run the whole account journey end to end.
const SHOPPERS = [
  { name: 'Asha Raman', first: 'Asha', password: 'Saree2026' },
  { name: 'முருகன் செல்வம்', first: 'முருகன்', password: 'tamil2026x' },
  { name: 'Priya Sharma', first: 'Priya', password: 'Lehenga9!' },
  { name: "O'Neil D'Souza", first: "O'Neil", password: 'P4ssword long one' },
  { name: 'Karthik', first: 'Karthik', password: 'kurta12345' },
]

for (const [i, s] of SHOPPERS.entries()) {
  test(`full journey ${i + 1}: ${s.name}`, async ({ page }) => {
    const errors = collectErrors(page)
    const email = uniqueEmail(`journey${i}`)

    await signUp(page, s.name, email, s.password)
    await expect(page.getByTestId('greeting')).toContainText(s.first)
    await expect(page.getByText(`Welcome to FitVerse, ${s.first}`)).toBeVisible()

    // Session survives a reload.
    await page.reload()
    await expect(page.getByTestId('greeting')).toContainText(s.first)

    // Keepsafe: rename.
    await page.getByRole('link', { name: 'Open settings' }).click()
    await expect(page).toHaveURL(/\/studio\/settings$/)
    await page.getByLabel('Name', { exact: true }).fill(`${s.first} Updated`)
    await page.getByRole('button', { name: 'Save name' }).click()
    await expect(page.getByText('Name saved')).toBeVisible()

    // Sign out, then back in.
    await page.getByRole('button', { name: /^Sign out$/ }).click()
    await expect(page).toHaveURL(/\/signin$/)
    await signIn(page, email, s.password)
    await expect(page).toHaveURL(/\/studio$/)
    await expect(page.getByTestId('greeting')).toContainText(s.first)

    // Delete everything with the hold button.
    await page.goto('/studio/settings')
    await page.getByLabel('Your password').fill(s.password)
    await holdToDelete(page)
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByText('Your account and all its data are deleted')).toBeVisible()

    // The account is really gone.
    await signIn(page, email, s.password)
    await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.')
    expect(errors.filter((e) => !e.includes('401'))).toEqual([])
  })
}

test('sign-up form shows every missing field under its own input', async ({ page }) => {
  await page.goto('/join')
  await page.getByRole('button', { name: 'Create my profile' }).click()
  await expect(page.getByText('Please tell us your name.')).toBeVisible()
  await expect(page.getByText('Enter a valid email address.')).toBeVisible()
  await expect(page.getByText('Use at least 8 characters.')).toBeVisible()
  await expect(page.getByText('Please accept the privacy promise to continue.')).toBeVisible()
  await expect(page).toHaveURL(/\/join$/)
})

const BAD_SIGNUPS = [
  { name: 'Asha', email: 'asha@', password: 'Saree2026', field: 'Enter a valid email address.' },
  { name: 'Asha', email: 'pw@example.com', password: 'abcdefgh', field: 'Use at least one letter and one number.' },
  { name: 'Asha', email: 'pw2@example.com', password: '1234567', field: 'Use at least 8 characters.' },
]
for (const b of BAD_SIGNUPS) {
  test(`sign-up rejects: ${b.field}`, async ({ page }) => {
    await page.goto('/join')
    await page.getByLabel('Your name').fill(b.name)
    await page.getByLabel('Email').fill(b.email)
    await page.getByLabel('Password', { exact: true }).fill(b.password)
    await page.getByText('My privacy promise:').click()
    await page.getByRole('button', { name: 'Create my profile' }).click()
    await expect(page.getByText(b.field)).toBeVisible()
    await expect(page).toHaveURL(/\/join$/)
  })
}

test('duplicate email is caught by the server and shown on the field', async ({ page, browser }) => {
  const email = uniqueEmail('dup')
  await signUp(page, 'First Owner', email, 'Saree2026')
  const other = await browser.newPage()
  await other.goto('/join')
  await other.getByLabel('Your name').fill('Second Person')
  await other.getByLabel('Email').fill(email.toUpperCase())
  await other.getByLabel('Password', { exact: true }).fill('Kurta2026')
  await other.getByText('My privacy promise:').click()
  await other.getByRole('button', { name: 'Create my profile' }).click()
  await expect(other.getByText('This email is already registered. Try signing in.')).toBeVisible()
  await other.close()
  // clean up
  await page.goto('/studio/settings')
  await page.getByLabel('Your password').fill('Saree2026')
  await holdToDelete(page)
  await expect(page).toHaveURL(/\/$/)
})

test('wrong password is refused with one clear message', async ({ page }) => {
  await signIn(page, 'nobody-here@example.com', 'Wrong12345')
  await expect(page.getByRole('alert')).toHaveText('Email or password is incorrect.')
})

test('studio is private: visitors are sent to sign in, then returned', async ({ page }) => {
  await page.goto('/studio/settings')
  await expect(page).toHaveURL(/\/signin$/)
  const email = uniqueEmail('guard')
  await page.goto('/join')
  await signUp(page, 'Guard Test', email, 'Guard2026')
  await page.goto('/join')
  await expect(page).toHaveURL(/\/studio$/)
  await page.goto('/studio/settings')
  await page.getByLabel('Your password').fill('Guard2026')
  await holdToDelete(page)
})

test('releasing the hold early cancels the deletion', async ({ page }) => {
  const email = uniqueEmail('cancel')
  await signUp(page, 'Cancel Test', email, 'Cancel2026')
  await page.goto('/studio/settings')
  await page.getByLabel('Your password').fill('Cancel2026')
  const btn = page.getByRole('button', { name: /Hold to delete everything/ })
  const box = (await btn.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(600)
  await page.mouse.up()
  await page.waitForTimeout(500)
  await expect(page).toHaveURL(/\/studio\/settings$/)
  await page.reload()
  await expect(page).toHaveURL(/\/studio\/settings$/)
  await page.getByLabel('Your password').fill('Cancel2026')
  await holdToDelete(page)
  await expect(page).toHaveURL(/\/$/)
})

test('wrong password blocks deletion', async ({ page }) => {
  const email = uniqueEmail('wrongdel')
  await signUp(page, 'Wrong Delete', email, 'Right2026')
  await page.goto('/studio/settings')
  await page.getByLabel('Your password').fill('Wrong2026')
  await holdToDelete(page)
  await expect(page.getByText(/Wrong password|doesn't match/).first()).toBeVisible()
  await page.getByLabel('Your password').fill('Right2026')
  await holdToDelete(page)
  await expect(page).toHaveURL(/\/$/)
})

test('sign out everywhere ends the session', async ({ page }) => {
  const email = uniqueEmail('everywhere')
  await signUp(page, 'Everywhere Test', email, 'Every2026')
  await page.goto('/studio/settings')
  await page.getByRole('button', { name: /Sign out everywhere/ }).click()
  await expect(page).toHaveURL(/\/signin$/)
  await page.goto('/studio')
  await expect(page).toHaveURL(/\/signin$/)
  await signIn(page, email, 'Every2026')
  await expect(page).toHaveURL(/\/studio$/)
  await page.goto('/studio/settings')
  await page.getByLabel('Your password').fill('Every2026')
  await holdToDelete(page)
})
