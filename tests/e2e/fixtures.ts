import { test as base } from '@playwright/test'
import { DashboardPage } from './pages/DashboardPage.ts'
import { DetailPage } from './pages/DetailPage.ts'
import { HistoryPage } from './pages/HistoryPage.ts'
import { PinPage } from './pages/PinPage.ts'
import { TransferPage } from './pages/TransferPage.ts'
import { DRAWER_SELECTOR, isDeployPreview, isNetlifyTooling, isNetlifyViolation, removeNetlifyDrawer } from './support/netlify.ts'

type Pages = { pin: PinPage; dashboard: DashboardPage; transfer: TransferPage; history: HistoryPage; detail: DetailPage }
/** API-05 (#37): every E2E test fails on a Content-Security-Policy violation; off only where one is provoked on purpose. */
type Options = { cspGuard: boolean }

/** Every E2E test gets ready-made page objects: test('…', async ({ pin, dashboard, history }) => …) */
export const test = base.extend<Pages & Options>({
  cspGuard: [true, { option: true }],
  // On deploy previews, remove Netlify's injected review drawer: it covers the bottom navigation and clicks
  // would land on its iframe. The app itself is untouched; production has no drawer. (docs/journal.md R.1, R.3)
  page: async ({ page, baseURL, cspGuard }, use) => {
    // API-05: the browser reports every CSP violation; the suite's ~90 tests double as a CSP regression test
    type Violation = { directive: string; blockedURI: string; sourceFile: string }
    const violations: Violation[] = []
    await page.exposeFunction('__qpCspViolation', (v: Violation) => violations.push(v))
    await page.addInitScript(() =>
      document.addEventListener('securitypolicyviolation', (e) =>
        (window as unknown as { __qpCspViolation: (v: unknown) => void }).__qpCspViolation({
          directive: e.violatedDirective,
          blockedURI: e.blockedURI,
          sourceFile: e.sourceFile,
        }),
      ),
    )
    if (isDeployPreview(baseURL)) {
      await page.addInitScript(removeNetlifyDrawer, DRAWER_SELECTOR)
      // and nothing of it loads from netlify.com
      const appHost = new URL(baseURL!).host
      await page.route((url) => isNetlifyTooling(url, appHost), (route) => route.abort('blockedbyclient'))
    }
    await use(page)
    // Netlify's preview tooling is blocked by our CSP on purpose: its violations are not ours
    const appHost = baseURL ? new URL(baseURL).host : ''
    const ours = violations.filter((v) => !isNetlifyViolation(v, appHost))
    if (cspGuard && ours.length)
      throw new Error(`Content-Security-Policy violation(s) (API-05): ${ours.map((v) => `${v.directive} ${v.blockedURI} from ${v.sourceFile || 'the page'}`).join('; ')}`)
  },
  pin: async ({ page }, use) => use(new PinPage(page)),
  dashboard: async ({ page }, use) => use(new DashboardPage(page)),
  transfer: async ({ page }, use) => use(new TransferPage(page)),
  history: async ({ page }, use) => use(new HistoryPage(page)),
  detail: async ({ page }, use) => use(new DetailPage(page)),
})

export { expect } from '@playwright/test'
