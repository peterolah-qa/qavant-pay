import { defineConfig, devices } from '@playwright/test'

// BASE_URL is set in CI (deploy preview or production).
// Locally it is empty → Playwright builds the app and serves it with `vite preview`.
const BASE_URL = process.env.BASE_URL || 'http://localhost:4173'
const isLocal = BASE_URL.includes('localhost')

// #77: a deployment allows 1 new sandbox per client per hour. CI creates ~50 per run, so it sends a secret
// token that exempts it from that limit (never from the global cap). tests/api/rate-limit.spec.ts opens its
// own contexts without it. Without the token a run against a deployment would fail on 429 everywhere, so it
// stops here with the reason instead.
const CI_TOKEN = process.env.QP_CI_TOKEN?.trim()
if (process.env.CI && !isLocal && !CI_TOKEN) {
  throw new Error('QP_CI_TOKEN is not set: add it as a GitHub secret and as a Netlify environment variable (see docs/qa-trace/V1-77-rate-limit.md)')
}

export default defineConfig({
  testDir: './tests',
  // against a deployment: one request first proves the CI token is accepted, or stops with the reason (#77)
  globalSetup: isLocal ? undefined : './tests/playwright-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [['html', { open: 'never' }], ['github'], ['json', { outputFile: 'reports/playwright.json' }]] // json: for the triage (W6)
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    extraHTTPHeaders: CI_TOKEN ? { 'x-qp-ci-token': CI_TOKEN } : {},
    trace: 'retain-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'api', testDir: './tests/api' },
    { name: 'mobile-chrome', testDir: './tests/e2e', use: { ...devices['Pixel 7'] } },
    { name: 'desktop-chrome', testDir: './tests/e2e', testMatch: /a11y\.spec\.ts/, use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: isLocal
    ? {
        command: 'npm run build && npm run preview -w apps/web -- --port 4173 --strictPort',
        url: 'http://localhost:4173',
        reuseExistingServer: true,
        timeout: 120_000,
      }
    : undefined,
})
