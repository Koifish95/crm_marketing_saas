import { expect, test } from '@playwright/test'

const routes = ['/', '/martial-arts', '/product', '/how-it-works', '/about', '/demo', '/privacy', '/terms']

test('every commercial route loads', async ({ page }) => {
  for (const path of routes) {
    const response = await page.goto(path)
    expect(response?.ok()).toBeTruthy()
    await expect(page.locator('h1')).toBeVisible()
  }
})

test('home page sells Website + Sales and links to Martial Arts, not to the draft legal pages', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toContainText('quote request')
  await expect(page.getByRole('link', { name: 'Login' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'See Nuxxion Martial Arts' })).toBeVisible()
  await expect(page.locator('a[href="/privacy"], a[href="/terms"]')).toHaveCount(0)
  await expect(page.locator('body')).not.toContainText('$')
  await page.getByRole('link', { name: 'See Nuxxion Martial Arts' }).click()
  await expect(page).toHaveURL(/\/martial-arts$/)
  await expect(page.locator('h1')).toContainText('martial arts inquiries')
})

test('no page footer links the unapproved legal pages, and the sitemap leaves them out', async ({ page, request }) => {
  for (const path of ['/', '/martial-arts', '/product', '/how-it-works', '/about', '/demo', '/privacy', '/terms']) {
    await page.goto(path)
    await expect(page.locator('a[href="/privacy"], a[href="/terms"]')).toHaveCount(0)
  }
  await page.goto('/privacy')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
  await page.goto('/terms')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
  const sitemap = await request.get('/sitemap.xml')
  expect(await sitemap.text()).not.toMatch(/\/privacy|\/terms/)
})

test('robots, sitemap, canonical, and Open Graph use the configured site address', async ({ page, request }) => {
  const robots = await (await request.get('/robots.txt')).text()
  const sitemap = await (await request.get('/sitemap.xml')).text()
  expect(robots).toContain('Sitemap: https://nuxxion.example/sitemap.xml')
  expect(robots).not.toMatch(/localhost/i)
  expect(sitemap).toContain('https://nuxxion.example/demo')
  expect(sitemap).not.toMatch(/localhost/i)
  await page.goto('/demo')
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://nuxxion.example/demo')
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', 'https://nuxxion.example/demo')
})

test('Martial Arts page has no login and reaches the demo form', async ({ page }) => {
  await page.goto('/martial-arts')
  await expect(page.getByRole('link', { name: 'Login' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Request a Demo' }).first()).toBeVisible()
  await page.goto('/demo')
  await expect(page.locator('input[name="website"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Request a Demo' }).click()
  await expect(page.getByText('Enter your first name.')).toBeVisible()
  await expect(page.getByText('Enter your last name.')).toBeVisible()
  await fillDemoForm(page)
  await page.getByRole('button', { name: 'Request a Demo' }).click()
  await expect(page.getByRole('status')).toContainText('Request received.')
})

async function fillDemoForm(page: import('@playwright/test').Page) {
  await page.getByLabel('First name').fill('Avery')
  await page.getByLabel('Last name').fill('Chen')
  await page.getByLabel('Academy').fill('Northshore Martial Arts')
  await page.getByLabel('Email').fill('avery@northshore.example')
  await page.getByLabel('Phone').fill('8015550142')
}

test('a failed demo forward shows an error and keeps what was typed', async ({ page }) => {
  await page.route('**/api/demo-request', route => route.fulfill({ status: 502, body: '{}' }))
  await page.goto('/demo')
  await fillDemoForm(page)
  await page.getByRole('button', { name: 'Request a Demo' }).click()
  await expect(page.getByRole('alert')).toContainText('was not sent')
  await expect(page.getByLabel('First name')).toHaveValue('Avery')
  await expect(page.getByLabel('Last name')).toHaveValue('Chen')
  await expect(page.getByLabel('Academy')).toHaveValue('Northshore Martial Arts')
  await expect(page.getByLabel('Email')).toHaveValue('avery@northshore.example')
  await expect(page.getByLabel('Phone')).toHaveValue('8015550142')
})

async function fillCallForm(page: import('@playwright/test').Page) {
  await page.getByLabel('First name').fill('Jordan')
  await page.getByLabel('Last name').fill('Reyes')
  await page.getByLabel('Email').fill('jordan@example.test')
  await page.getByLabel('Business name').fill('Example Lawn Care')
  await page.getByLabel('Type of business').selectOption('Landscaping or lawn care')
  await page.getByLabel('What would you like to talk about?').fill('We miss calls during jobs.')
}

test('call form validates and acknowledges with forwarding off', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#book-call input[name="website"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Book a 15-minute call' }).click()
  await expect(page.getByText('Enter your first name.')).toBeVisible()
  await expect(page.getByText('Enter your last name.')).toBeVisible()
  await expect(page.getByText('Choose the type of business.')).toBeVisible()
  await fillCallForm(page)
  await page.getByRole('button', { name: 'Book a 15-minute call' }).click()
  await expect(page.getByRole('status')).toContainText('Request received.')
})

test('a failed forward shows an error and keeps what was typed', async ({ page }) => {
  await page.route('**/api/call-request', route => route.fulfill({ status: 502, body: '{}' }))
  await page.goto('/')
  await fillCallForm(page)
  await page.getByRole('button', { name: 'Book a 15-minute call' }).click()
  await expect(page.getByRole('alert')).toContainText('was not sent')
  await expect(page.getByLabel('First name')).toHaveValue('Jordan')
  await expect(page.getByLabel('Business name')).toHaveValue('Example Lawn Care')
  await expect(page.getByLabel('What would you like to talk about?')).toHaveValue('We miss calls during jobs.')
})

test('a retry after editing the form sends a new idempotency key', async ({ page }) => {
  const ids: string[] = []
  let calls = 0
  await page.route('**/api/call-request', async (route) => {
    ids.push(route.request().postDataJSON().requestId)
    calls += 1
    await route.fulfill({ status: calls === 1 ? 502 : 200, contentType: 'application/json', body: calls === 1 ? '{}' : '{"ok":true}' })
  })
  await page.goto('/')
  await fillCallForm(page)
  await page.getByRole('button', { name: 'Book a 15-minute call' }).click()
  await expect(page.getByRole('alert')).toContainText('was not sent')
  await page.getByLabel('Business name').fill('Example Lawn and Snow')
  await page.getByRole('button', { name: 'Book a 15-minute call' }).click()
  await expect(page.getByRole('status')).toContainText('Request received.')
  expect(ids).toHaveLength(2)
  expect(ids[0]).not.toBe(ids[1])
})

test('the mobile menu closes after the in-page call link', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The menu button only shows below md.')
  const viewport = page.viewportSize()
  test.skip(!viewport || viewport.width >= 768, 'The menu button only shows below md.')
  await page.goto('/')
  await page.getByRole('button', { name: 'Open menu' }).click()
  const menu = page.locator('#mobile-nav')
  await expect(menu).toBeVisible()
  await menu.getByRole('link', { name: 'Book a call' }).click()
  await expect(menu).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open menu' })).toHaveAttribute('aria-expanded', 'false')
})
