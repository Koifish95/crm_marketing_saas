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

test('Martial Arts page has no login and reaches the demo form', async ({ page }) => {
  await page.goto('/martial-arts')
  await expect(page.getByRole('link', { name: 'Login' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Request a Demo' }).first()).toBeVisible()
  await page.goto('/demo')
  await expect(page.locator('input[name="website"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Request a Demo' }).click()
  await expect(page.getByText('Enter your name.')).toBeVisible()
  await page.getByLabel('Name').fill('Avery Chen')
  await page.getByLabel('Academy').fill('Northshore Martial Arts')
  await page.getByLabel('Email').fill('avery@northshore.example')
  await page.getByLabel('Phone').fill('8015550142')
  await page.getByRole('button', { name: 'Request a Demo' }).click()
  await expect(page.getByRole('status')).toContainText('Request received.')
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
