import { expect, test, type Browser, type Page } from '@playwright/test'
import { collectErrors, uniqueEmail } from './helpers'

/**
 * Phase 8 · Tailor Connect, order tracking, Bulk Fitting, Creator Shop, Maker Network.
 * Every test works around a random spot in India so tailors left by earlier runs don't show up.
 */
test.describe.configure({ timeout: 180_000 })

const KURTA = { template: 'kurta', neckline: 'round', color: '#1e2747', print: { kind: 'buta', color: '#f0e2c0', scale: 1 }, border: { on: true, color: '#c9a227', width: 4 } }
const spot = () => ({ latitude: 12 + Math.random() * 10, longitude: 74 + Math.random() * 8 })
const KM_PER_DEG_LAT = 111.195

async function person(browser: Browser, name: string, where?: { latitude: number; longitude: number }, mobile = false) {
  const ctx = await browser.newContext({
    baseURL: 'http://127.0.0.1:5180',
    ...(mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } }),
    ...(where ? { geolocation: where, permissions: ['geolocation'] } : {}),
  })
  const page = await ctx.newPage()
  const errors = collectErrors(page)
  await page.goto('/')
  const email = uniqueEmail(name.split(' ')[0].toLowerCase())
  const r = await page.request.post('/api/v1/auth/signup', { data: { name, email, password: 'Phase8pass', acceptPrivacy: true } })
  expect(r.status()).toBe(201)
  return Object.assign(page, { email, errors })
}

async function api(page: Page, method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, data?: unknown) {
  const r = await page.request[method](`/api/v1${url}`, data !== undefined ? { data } : undefined)
  expect(r.ok(), `${method} ${url}: ${r.status()} ${await r.text()}`).toBeTruthy()
  return r.status() === 204 ? null : r.json()
}

async function openShop(page: Page, name: string, lat: number, lng: number, services: Record<string, number>, extra: Record<string, unknown> = {}) {
  return (await api(page, 'post', '/tailor/me', {
    name, phone: '9843012345', address: '12, Big Bazaar Street', area: 'Main Guard Gate', city: 'Tiruchirappalli', pincode: '620008',
    lat, lng, services, languages: ['ta', 'en'], ...extra,
  })).tailor
}

async function publishDesign(page: Page, name: string) {
  const { design } = await api(page, 'post', '/designs', { name, params: KURTA })
  const png = await page.evaluate(async (p) => {
    const { renderDesign } = await import('/src/lib/design/render.ts')
    return renderDesign(p as never, { pxPerCm: 4 }).canvas.toDataURL('image/png')
  }, design.params)
  const up = await page.request.put(`/api/v1/designs/${design.id}/thumb`, { headers: { 'X-FitVerse': '1' },
    multipart: { thumb: { name: 'front.png', mimeType: 'image/png', buffer: Buffer.from(png.split(',')[1], 'base64') } } })
  expect(up.ok()).toBeTruthy()
  await api(page, 'post', `/designs/${design.id}/publish`)
  return design
}

const isMobile = () => test.info().project.name === 'mobile'

test('find a tailor nearby, book an alteration, and the measurements stay private', async ({ browser }) => {
  const here = spot()
  const near = { lat: here.latitude + 2 / KM_PER_DEG_LAT, lng: here.longitude }      // 2.0 km north
  const nearer = { lat: here.latitude, lng: here.longitude + 0.9 / (KM_PER_DEG_LAT * Math.cos(here.latitude * Math.PI / 180)) }  // 0.9 km east
  const tag = Date.now() % 100000
  const raju = await person(browser, 'Raju Selvam')
  const shop = await openShop(raju, `Raju Tailors ${tag}`, near.lat, near.lng, { alteration: 80, kurta: 650 }, { homeVisit: true })
  const latha = await person(browser, 'Latha M')
  await openShop(latha, `Latha Boutique ${tag}`, nearer.lat, nearer.lng, { blouse: 500 }, { womenRun: true })
  const far = await person(browser, 'Far Away')
  await openShop(far, `Far Tailors ${tag}`, here.latitude + 0.4, here.longitude, { alteration: 60 })      // ~44 km

  const meena = await person(browser, 'Meena Kumari', here, isMobile())
  await api(meena, 'put', '/measurements', { values: { height: 160, chest: 88, waist: 74, hip: 98, shoulder: 37, sleeve: 56 } })

  // search: nearest first, the far one left out, no phone or street address in the results
  await meena.goto('/tailors')
  await meena.getByRole('button', { name: 'Use my location' }).click()
  const cards = meena.getByTestId('tailor-card')
  await expect(cards).toHaveCount(2)
  await expect(cards.nth(0)).toContainText(`Latha Boutique ${tag}`)
  await expect(cards.nth(1)).toContainText(`Raju Tailors ${tag}`)
  await expect(cards.nth(0).getByTestId('distance')).toHaveText(/^0\.9 km/)
  await expect(cards.nth(1).getByTestId('distance')).toHaveText(/^2(\.0)? km/)
  const found = await api(meena, 'get', `/tailors?lat=${here.latitude}&lng=${here.longitude}&radius=10`)
  expect(JSON.stringify(found)).not.toContain('9843012345')
  expect(JSON.stringify(found)).not.toContain('Big Bazaar')
  // the "Run by women" filter
  await meena.getByRole('button', { name: 'Run by women' }).click()
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('Latha')
  await meena.getByRole('button', { name: 'Run by women' }).click()
  await expect(cards).toHaveCount(2)

  // book Raju for an alteration, sharing measurements
  await cards.nth(1).getByRole('link').first().click()
  await expect(meena).toHaveURL(new RegExp(`/tailors/${shop.slug}`))
  const form = meena.getByTestId('book-form')
  await form.getByRole('button', { name: 'Alterations' }).click()
  await form.getByLabel('Which garment?').fill('Blue cotton shirt')
  await form.getByLabel('What needs doing?').fill('Take in the waist by 2 cm')
  await form.getByText(/Share my measurements/).click()
  await form.getByRole('button', { name: /Send request/ }).click()
  await expect(meena).toHaveURL(/\/studio\/orders\/FV-[A-Z2-9]{6}$/)
  const code = meena.url().split('/').pop()!
  await expect(meena.getByTestId('timeline')).toBeVisible()
  await expect(meena.getByText('Phone and address appear once they accept.')).toBeVisible()

  // the tailor can't see the measurements before accepting (page and API)
  await raju.goto(`/studio/orders/${code}`)
  await expect(raju.getByTestId('measurements')).toContainText("once you accept")
  expect((await api(raju, 'get', `/orders/${code}`)).order.measurements ?? null).toBeNull()

  // accept with a price and date: now they can
  await raju.getByRole('button', { name: 'Accept and set the price' }).click()
  await raju.getByLabel('Your price (₹)').fill('120')
  await raju.getByRole('button', { name: 'Confirm' }).click()
  await expect(raju.getByTestId('measurements')).toContainText('74 cm')
  await raju.getByLabel('Message').fill('Bring it on Saturday, please.')
  await raju.getByRole('button', { name: 'Send' }).click()
  await expect(raju.getByTestId('messages')).toContainText('Bring it on Saturday')

  // the customer sees the price, the phone, the message
  await meena.reload()
  await expect(meena.getByRole('link', { name: '9843012345' })).toBeVisible()
  await expect(meena.getByTestId('messages')).toContainText('Bring it on Saturday')
  await expect(meena.getByText('₹120').or(meena.getByText('120', { exact: true })).first()).toBeVisible()
  // a stranger can't open the order
  const stranger = await person(browser, 'Some One')
  expect((await stranger.request.get(`/api/v1/orders/${code}`)).status()).toBe(404)

  // ready, delivered: the measurements are wiped
  await raju.getByRole('button', { name: 'Ready to collect' }).click()
  await expect(raju.getByTestId('status')).toContainText(/Ready/)
  await raju.getByRole('button', { name: 'Mark delivered' }).click()
  await expect(raju.getByTestId('measurements')).toContainText('measurements were removed')
  expect((await api(raju, 'get', `/orders/${code}`)).order.measurements ?? null).toBeNull()

  // rating shows on the profile
  await meena.reload()
  await meena.getByTestId('rate').getByRole('radio', { name: '5 stars' }).click()
  await meena.getByLabel('A few words (optional)').fill('Perfect fit, on time.')
  await meena.getByRole('button', { name: 'Post rating' }).click()
  await expect(meena.getByText('Your rating')).toBeVisible()
  await meena.goto(`/tailors/${shop.slug}`)
  await expect(meena.getByTestId('reviews')).toContainText('Perfect fit, on time.')

  for (const p of [raju, meena]) expect(p.errors.filter((e) => !/tile\.openstreetmap|Failed to load resource/.test(e))).toEqual([])
})

test('a tailor opens a shop and runs the desk', async ({ browser }) => {
  const here = spot()
  const t = await person(browser, 'New Tailor', here, isMobile())
  await t.goto('/studio/tailor')
  const form = t.getByTestId('shop-form')
  await form.getByLabel('Shop name').fill(`Kavitha Tailors ${Date.now() % 100000}`)
  await form.getByLabel('Mobile number').fill('9876543210')
  await form.getByLabel(/^Address/).fill('4, Thillai Nagar 5th Cross')
  await form.getByLabel('Area').fill('Thillai Nagar')
  await form.getByLabel('City').fill('Tiruchirappalli')
  await form.getByLabel('Pincode').fill('620018')
  // no pin yet: refused with a clear message
  await form.getByRole('button', { name: 'Open my shop' }).click()
  await expect(form.getByRole('alert')).toContainText('Put the pin on your shop')
  await form.getByRole('button', { name: "I'm at the shop" }).click()
  await form.getByRole('checkbox', { name: 'Blouse stitching' }).check()
  await form.getByLabel('Blouse stitching starting price').fill('450')
  await form.getByRole('button', { name: 'Open my shop' }).click()
  await expect(t.getByRole('switch', { name: 'Taking orders' })).toBeVisible()
  const me = (await api(t, 'get', '/tailor/me')).tailor
  expect(me.lat).toBeCloseTo(here.latitude, 4)
  expect(me.lng).toBeCloseTo(here.longitude, 4)
  // the public view rounds the position to ~100 m
  const pub = (await api(t, 'get', `/tailors/${me.slug}`)).tailor
  expect(Math.abs(pub.lat - here.latitude)).toBeLessThanOrEqual(0.0005 + 1e-9)
  expect(pub.lat).toBeCloseTo(Number(here.latitude.toFixed(3)), 6)
  expect(pub.phone ?? null).toBeNull()
  // pause new orders
  await t.getByRole('switch', { name: /Taking orders/ }).click()
  await expect.poll(async () => (await api(t, 'get', '/tailor/me')).tailor.accepting).toBe(false)
  expect(t.errors.filter((e) => !/tile\.openstreetmap|Failed to load resource/.test(e))).toEqual([])
})

test('Bulk Fitting: one link sizes a group, the organiser gets totals and a CSV', async ({ browser }) => {
  const org = await person(browser, 'Mrs Principal')
  await org.goto('/studio/bulk')
  const form = org.getByTestId('new-bulk')
  await form.getByLabel('What is it for?').fill('Class 10 shirts')
  await form.getByLabel('Organisation').fill("St. Joseph's School")
  await form.getByLabel('Ask everyone for (optional)').fill('Roll number')
  await form.getByRole('button', { name: 'Shirt', exact: true }).click()
  await form.getByRole('button', { name: 'Make the link' }).click()
  await expect(org.getByTestId('size-bars')).toBeVisible()
  const link = (await org.getByTestId('bulk-link').textContent())!.trim()
  expect(link).toMatch(/\/size\/[A-Za-z0-9_-]+$/)
  const path = new URL(link).pathname

  // students on phones, not signed in
  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:5180', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const phone = await ctx.newPage()
  const expected: Record<string, string> = {}
  for (const [name, ref, chest, waist, size, share] of [['Arun', '10A-01', '88', '76', 'S', true], ['Divya', '10A-02', '80', '68', 'XS', false], ['Sam', '10A-03', '100', '90', 'L', false]] as const) {
    await phone.goto(path)
    await phone.getByRole('textbox', { name: 'Your name' }).fill(name)
    await phone.getByLabel('Roll number').fill(ref)
    await phone.getByLabel(/Chest/).fill(chest)
    await phone.getByLabel(/^Waist/).fill(waist)
    if (share) await phone.getByText(/Share my measurements/).click()
    await phone.getByRole('button', { name: 'Get my size' }).click()
    await expect(phone.getByTestId('my-size')).toHaveText(size)
    expected[ref] = size
  }
  // a missing measurement is caught
  await phone.goto(path)
  await phone.getByRole('textbox', { name: 'Your name' }).fill('Late')
  await phone.getByLabel('Roll number').fill('10A-04')
  await phone.getByLabel(/Chest/).fill('90')
  await phone.getByRole('button', { name: 'Get my size' }).click()
  await expect(phone.getByRole('alert')).toBeVisible()

  await org.reload()
  const rows = org.getByTestId('members').locator('tbody tr')
  await expect(rows).toHaveCount(3)
  for (const [ref, size] of Object.entries(expected)) await expect(org.locator(`tr[data-ref="${ref}"]`)).toContainText(size)
  await expect(org.locator('tr[data-ref="10A-01"]')).toContainText('chest 88')
  await expect(org.locator('tr[data-ref="10A-02"]')).toContainText('private')
  for (const s of ['XS', 'S', 'L']) await expect(org.locator(`[data-testid="size-bars"] li[data-size="${s}"]`)).toHaveAttribute('data-count', '1')
  const csv = await org.request.get((await org.getByTestId('csv').getAttribute('href'))!)
  const text = await csv.text()
  expect(text).toContain('Roll number')
  expect(text).toMatch(/Arun,10A-01,S/)
  expect(text.split('\n').find((l) => l.startsWith('Divya'))!.trim()).toMatch(/,,,,$/)

  // close it: the link stops taking entries
  await org.getByRole('button', { name: 'Close the fitting' }).click()
  await phone.goto(path)
  await expect(phone.getByText('This fitting has closed.')).toBeVisible()
  await ctx.close()
})

test('Creator Shop: sell a design, get paid directly, the buyer gets a copy', async ({ browser }) => {
  const anu = await person(browser, 'Anu Priya')
  const design = await publishDesign(anu, `Indigo buta kurta ${Date.now() % 100000}`)
  await anu.goto('/studio/designs')
  const card = anu.getByTestId('my-design').filter({ hasText: design.name })
  await card.getByRole('button', { name: 'Sell' }).click()
  await card.getByLabel('Price in rupees').fill('149')
  await card.getByRole('button', { name: 'Put on sale' }).click()
  await expect(card.getByTestId('for-sale')).toContainText('149')

  const kavya = await person(browser, 'Kavya R', undefined, isMobile())
  // a listed design can't be remixed for free
  expect((await kavya.request.post(`/api/v1/trends/${design.id}/remix`)).status()).toBe(403)
  await kavya.goto('/shop')
  const listing = kavya.getByTestId('listing').filter({ hasText: design.name })
  await expect(listing.getByTestId('price')).toHaveText('₹149')
  await listing.getByRole('button', { name: /Get it/ }).click()
  await kavya.getByRole('dialog').getByLabel('Message (optional)').fill('For my sister’s wedding')
  await kavya.getByRole('dialog').getByRole('button', { name: 'Send request' }).click()
  await expect(listing.getByTestId('my-request')).toBeVisible()

  // Anu sends payment details, then marks it paid
  await anu.goto('/studio/requests')
  await anu.getByRole('tab', { name: /Sales/ }).click()
  const sale = anu.getByTestId('sale').filter({ hasText: design.name })
  await sale.getByLabel('How to pay you').fill('UPI: anu@okbank')
  await sale.getByRole('button', { name: 'Send payment details' }).click()
  await expect(sale).toContainText('anu@okbank')

  await kavya.goto('/studio/requests')
  await kavya.getByRole('tab', { name: /My purchases/ }).click()
  await expect(kavya.getByTestId('purchase').filter({ hasText: design.name })).toContainText('anu@okbank')

  await sale.getByRole('button', { name: /I've been paid/ }).click()
  await expect(sale.getByRole('button', { name: /I've been paid/ })).toHaveCount(0)

  await kavya.reload()
  await kavya.getByRole('tab', { name: /My purchases/ }).click()
  await kavya.getByTestId('purchase').filter({ hasText: design.name }).getByRole('link', { name: 'Open in my studio' }).click()
  await expect(kavya).toHaveURL(/\/studio\/designs\/\d+$/)
  const copyId = Number(kavya.url().split('/').pop())
  const copy = (await api(kavya, 'get', '/designs')).designs.find((d: { id: number }) => d.id === copyId)
  expect(copy.bought).toBe(true)
  expect(copy.params.print.kind).toBe('buta')
  // a bought copy can't be published or resold
  expect((await kavya.request.post(`/api/v1/designs/${copyId}/publish`)).status()).toBe(403)
  expect((await kavya.request.put(`/api/v1/designs/${copyId}/listing`, { data: { priceInr: 99 } })).status()).toBeGreaterThanOrEqual(400)
})

test('Maker Network: a brand asks to produce a design and gets graded spec sheets', async ({ browser }) => {
  test.skip(isMobile(), 'a desk task for brands; the API rules are covered by test_makers.py')
  const meena = await person(browser, 'Meena Designer')
  const design = await publishDesign(meena, `Pongal kurta ${Date.now() % 100000}`)
  const brand = await person(browser, 'Brand Owner')
  await api(brand, 'post', '/brand', { name: `Trichy Threads ${Date.now() % 100000}`, city: 'Tiruchirappalli' })

  await brand.goto(`/brand/maker?design=${design.id}`)
  const ask = brand.getByTestId('ask-form')
  for (const [size, n] of Object.entries({ XS: '', S: '', M: '40', L: '25', XL: '', XXL: '' })) await ask.getByLabel(`Pieces of ${size}`).fill(n)
  await expect(ask.getByTestId('total')).toHaveText('65')
  await ask.getByLabel(/Your offer/).fill('8000')
  await ask.getByRole('button', { name: 'Send request' }).click()
  const sent = brand.getByTestId('sent-request').filter({ hasText: design.name })
  await expect(sent).toBeVisible()
  await expect(sent).not.toContainText(meena.email)          // no email before the designer accepts

  await meena.goto('/studio/requests')
  const pr = meena.getByTestId('pr').filter({ hasText: design.name })
  await expect(pr).toContainText('65 pieces')
  await pr.getByRole('button', { name: 'Accept' }).click()
  await expect(pr).toContainText(/Accepted/)

  await brand.reload()
  await expect(sent).toContainText(meena.email)
  await sent.getByRole('button', { name: /Spec sheets/ }).click()
  const graded = brand.getByTestId('graded')
  await expect(graded).toContainText('M')
  await expect(graded).toContainText('L')
  // graded by FitVerse's rule: chest 5 cm a size
  const spec = await api(brand, 'get', `/production-requests/${(await api(brand, 'get', '/production-requests?role=brand')).requests.find((r: { design: { id: number } }) => r.design.id === design.id).id}/spec`)
  const chest = (label: string) => spec.sizes.find((s: { label: string }) => s.label === label).body.chest
  expect(chest('L') - chest('M')).toBeCloseTo(5, 1)
  expect(spec.sizes.map((s: { label: string; pieces: number }) => `${s.label}${s.pieces}`)).toEqual(['M40', 'L25'])
})

test('a Fit Check alteration leads to booking a tailor with the work filled in', async ({ browser }) => {
  const here = spot()
  const t = await person(browser, 'Ravi Tailor')
  const shop = await openShop(t, `Ravi Alterations ${Date.now() % 100000}`, here.latitude + 0.005, here.longitude, { alteration: 70 })
  const owner = await person(browser, 'Shop Owner')
  const { brand } = await api(owner, 'post', '/brand', { name: `Loom House ${Date.now() % 100000}`, city: 'Chennai' })
  const sku = `SH${Date.now() % 100000}`
  await api(owner, 'post', '/brand/products', { sku, name: 'Oxford shirt', category: 'shirt', fitStyle: 'regular',
    sizes: [{ label: 'L', chest: 102, waist: 106 }, { label: 'XL', chest: 108, waist: 112 }] })

  const asha = await person(browser, 'Asha Shopper', here, isMobile())
  await api(asha, 'put', '/measurements', { values: { height: 168, chest: 92, waist: 86, hip: 96, shoulder: 41.5, sleeve: 59 } })
  await asha.goto(`/p/${brand.slug}/${sku}`)
  await expect(asha.getByTestId('alteration')).toBeVisible({ timeout: 30_000 })
  const work = 'A tailor can take in the waist by 2 cm.'
  await expect(asha.getByTestId('alteration')).toContainText(work)
  await asha.getByTestId('book-alteration').click()
  await expect(asha).toHaveURL(/\/tailors\?service=alteration&work=/)
  await asha.getByRole('button', { name: 'Use my location' }).click()
  const card = asha.getByTestId('tailor-card').filter({ hasText: shop.name })
  await card.getByRole('link').first().click()
  const form = asha.getByTestId('book-form')
  await expect(form.getByLabel('What needs doing?')).toHaveValue(work)
  await expect(form.getByLabel('Which garment?')).toHaveValue(/Oxford shirt, size L/)
})
