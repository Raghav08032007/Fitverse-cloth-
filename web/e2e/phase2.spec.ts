import { expect, test, type Page } from '@playwright/test'
import { holdToDelete, signUp, uniqueEmail } from './helpers'

const SIZES = [
  { label: 'S', chest: '98', waist: '92', hip: '100', shoulder: '40', sleeve: '58', length: '104' },
  { label: 'M', chest: '104', waist: '98', hip: '106', shoulder: '42', sleeve: '59.5', length: '106' },
  { label: 'L', chest: '110', waist: '104', hip: '112', shoulder: '44', sleeve: '61', length: '108' },
]

async function deleteAccount(page: Page, password: string) {
  await page.goto('/studio/settings')
  await page.getByLabel('Your password').fill(password)
  await holdToDelete(page)
  await expect(page).toHaveURL(/\/$/)
}

test('a shop and a shopper, end to end: product, QR tag, Fit Check, Fit Verified, return desk, insights, widget', async ({ browser }) => {
  test.setTimeout(420_000)
  const sku = `KUR-${Date.now().toString().slice(-6)}`

  // ---- the shop owner sets up
  const ownerCtx = await browser.newContext()
  const owner = await ownerCtx.newPage()
  await signUp(owner, 'Shop Owner', uniqueEmail('owner'), 'Owner2026x')
  await owner.goto('/brand')
  await owner.getByLabel('Brand or shop name').fill(`Trichy Threads ${sku}`)
  await owner.getByLabel('City (optional)').fill('Tiruchirappalli')
  await owner.getByRole('button', { name: 'Create my Brand Hub' }).click()
  await expect(owner.getByRole('tab', { name: 'Products' })).toBeVisible()

  await owner.getByRole('link', { name: 'Add a product' }).click()
  await owner.getByLabel('Product name').fill('Marigold cotton kurta')
  await owner.getByLabel('SKU').fill(sku)
  await owner.getByLabel('Price (₹, optional)').fill('1499')
  // fill the size chart (default rows S M L XL; remove XL)
  await owner.getByRole('button', { name: 'Remove size XL' }).click()
  for (const s of SIZES) {
    for (const [k, v] of Object.entries(s)) {
      if (k === 'label') continue
      const label = { chest: 'Chest', waist: 'Waist', hip: 'Hips', shoulder: 'Shoulder', sleeve: 'Sleeve', length: 'Length' }[k]!
      await owner.getByLabel(`${s.label} ${label}`, { exact: true }).fill(v)
    }
  }
  await owner.getByTestId('product-photo').setInputFiles('e2e/fixtures/garment-shirt.jpg')
  await owner.getByRole('button', { name: 'Add product' }).click()
  // The sharp cut-out (BiRefNet on the CPU) takes ~30 s warm and ~50 s or more the first time
  // after the API starts, when the model loads.
  await expect(owner.getByRole('link', { name: 'Open the product page' })).toBeVisible({ timeout: 150_000 })
  await expect(owner.locator('img[alt="Marigold cotton kurta"]')).toBeVisible()
  const productPath = await owner.getByRole('link', { name: 'Open the product page' }).getAttribute('href')

  // QR tag sheet
  await owner.goto('/brand/tags')
  await expect(owner.getByTestId('qr-tag')).toHaveCount(1)
  const tagText = await owner.getByTestId('qr-tag').locator('p.font-mono').textContent()
  const tagCode = tagText!.split('·')[0].trim()

  // keys: a test publishable key (works on localhost) and a secret key
  await owner.goto('/brand?tab=widget')
  await owner.getByRole('button', { name: 'Create key' }).click()
  const pk = (await owner.getByRole('status').locator('code').textContent())!.trim()
  expect(pk).toMatch(/^pk_test_/)

  // ---- a shopper scans the tag in the shop
  const shopCtx = await browser.newContext()
  const shopper = await shopCtx.newPage()
  await signUp(shopper, 'Shopper Asha', uniqueEmail('shopper'), 'Shopper2026')
  await shopper.goto('/studio/measurements?manual=1')
  for (const [label, v] of [['Height', '168'], ['Chest', '92'], ['Waist', '82'], ['Hips', '96'], ['Shoulder width', '41.5'], ['Sleeve length', '59']]) {
    await shopper.getByLabel(label, { exact: true }).fill(v)
  }
  await shopper.getByRole('button', { name: 'Save measurements' }).click()
  await expect(shopper.getByText('Measurements saved')).toBeVisible()

  await shopper.goto(`/t/${tagCode}`)
  await expect(shopper).toHaveURL(new RegExp(`${productPath!.replace(/[/]/g, '\\/')}\\?src=qr$`))
  await expect(shopper.getByTestId('fit-result')).toBeVisible({ timeout: 30_000 })
  await expect(shopper.getByTestId('fit-summary')).toHaveText('Size M: Comfortable everywhere.')
  await shopper.getByRole('radio', { name: /^S/ }).click()
  await expect(shopper.getByTestId('fit-summary')).toContainText('Snug')
  await expect(shopper.getByText('Fit Verified is available for sizes with a great (green) fit.')).toBeVisible()
  await shopper.getByRole('radio', { name: /^M/ }).click()
  await shopper.getByRole('button', { name: 'Get Fit Verified' }).click()
  await expect(shopper.getByTestId('certificate')).toBeVisible()
  const code = (await shopper.getByTestId('verification-code').textContent())!.trim()
  expect(code).toMatch(/^FV-[A-Z2-9]{4}-[A-Z2-9]{4}$/)

  // try it on from the product page
  await shopper.getByRole('link', { name: 'Try it on' }).click()
  await expect(shopper.getByRole('button', { name: 'Marigold cotton kurta', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 })
  await shopper.getByTestId('person-input').setInputFiles('e2e/fixtures/person-front.jpg')
  await expect(shopper.getByTestId('tracking')).toHaveText('Tracking you', { timeout: 60_000 })
  await shopper.waitForTimeout(800)

  // ---- the widget on a store website gets the size back
  await shopper.goto(`/demo-store.html?key=${encodeURIComponent(pk)}&sku=${sku}&autoload=1`)
  const popupPromise = shopper.waitForEvent('popup')
  await shopper.getByRole('button', { name: 'Find my size' }).click()
  const popup = await popupPromise
  await expect(popup.getByTestId('fit-result')).toBeVisible({ timeout: 30_000 })
  await expect(shopper.locator('.fitverse-size')).toHaveText('Your size: M', { timeout: 15_000 })
  await expect(shopper.locator('#log')).toContainText('"size":"M"')
  await popup.close()

  // ---- back at the shop's return desk
  await owner.goto('/brand?tab=desk')
  await owner.getByLabel('Code (FV-XXXX-XXXX)').fill(code)
  await owner.getByRole('button', { name: 'Check code' }).click()
  await expect(owner.getByTestId('desk-result')).toContainText('Valid: free exchange')
  await owner.getByRole('button', { name: 'Record the exchange' }).click()
  await expect(owner.getByTestId('desk-result')).toContainText('Already used')
  await owner.getByLabel('SKU').fill(sku)
  await owner.getByLabel('Size').fill('l')
  await owner.getByLabel('Reason (e.g. tight at chest)').fill('too loose')
  await owner.getByRole('button', { name: 'Record return' }).click()
  await expect(owner.getByText('Return recorded')).toBeVisible()

  // insights reflect everything that happened
  await owner.goto('/brand?tab=insights')
  const totals = owner.getByTestId('insight-totals')
  await expect(totals).toContainText('QR scans in shop1')
  await expect(totals).toContainText('Fit Verified1')
  await expect(totals).toContainText('Try-ons1')
  await expect(totals).toContainText('Returns2') // the exchange + the reported return

  await deleteAccount(shopper, 'Shopper2026')
  await deleteAccount(owner, 'Owner2026x')
  await ownerCtx.close().catch(() => {}); await shopCtx.close().catch(() => {})
})

test('CSV import adds products and reports bad rows', async ({ page }) => {
  await signUp(page, 'Csv Owner', uniqueEmail('csv'), 'CsvOwner26')
  await page.goto('/brand')
  await page.getByLabel('Brand or shop name').fill(`Csv Shop ${Date.now()}`)
  await page.getByRole('button', { name: 'Create my Brand Hub' }).click()
  const csv = 'sku,name,category,fit_style,price_inr,size,chest,waist,hip,shoulder,sleeve,length,inseam\nTEE-1,Indigo tee,tshirt,regular,599,M,102,100,,42,,70,\nJN-1,Jeans,jeans,slim,1899,32,,83,98,,,,79\nX-1,Bad,spacesuit,regular,1,M,1,,,,,,\n'
  await page.getByTestId('csv-input').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await expect(page.getByRole('status').filter({ hasText: 'added' })).toContainText('2 added, 0 updated.')
  await expect(page.getByText(/X-1:/)).toBeVisible()
  await expect(page.getByRole('link', { name: /Indigo tee/ })).toBeVisible()
  await deleteAccount(page, 'CsvOwner26')
})

test('a product page asks visitors to sign in, and a missing product says so', async ({ page }) => {
  await page.goto('/p/no-such-brand/NOPE')
  await expect(page.getByRole('heading', { name: "We couldn't find that product." })).toBeVisible()
  await page.goto('/t/ZZZZZZZZ')
  await expect(page.getByRole('heading', { name: "This tag isn't linked to a product any more." })).toBeVisible()
  await page.goto('/brand')
  await expect(page).toHaveURL(/\/signin$/)
})
