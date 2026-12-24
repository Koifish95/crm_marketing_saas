import { defineConfig, devices } from '@playwright/test'

// E2E_PORT lets a second checkout run the suite without sharing 5050.
const port = Number(process.env.E2E_PORT || 5050)
const baseURL = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  webServer: {
    command: `pnpm exec nuxt preview --port ${port}`,
    url: baseURL,
    // Never reuse a server that may have a real intake configured, and switch forwarding off here,
    // so no e2e run can write a lead to a Sales environment.
    reuseExistingServer: false,
    env: {
      NUXT_LEAD_INTAKE_URL: '',
      NUXT_LEAD_INTAKE_KEY: '',
      NUXT_PUBLIC_SITE_URL: process.env.NUXT_PUBLIC_SITE_URL || 'https://nuxxion.example',
    },
    timeout: 120_000,
  },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 5'] } },
    {
      name: 'tablet',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 768, height: 1024 },
        isMobile: true,
        hasTouch: true,
      },
    },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
  ],
})
