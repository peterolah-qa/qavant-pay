// App shell of the redesign (#61): header, bottom navigation, tab screens – and no third-party requests.
import { expect, test } from './fixtures.ts'
import { expectNoA11yViolations } from './support/axe.ts'
import { mockBank } from './support/mock-bank.ts'
import { isDeployPreview, isNetlifyTooling } from './support/netlify.ts'

const TABS = [
  { id: 'home', label: 'Home', path: /\/$/, screen: 'dashboard-screen' },
  { id: 'cards', label: 'Cards', path: /\/cards$/, screen: 'cards-screen' },
  { id: 'send', label: 'Send', path: /\/transfer$/, screen: 'transfer-screen' },
  { id: 'stats', label: 'Stats', path: /\/stats$/, screen: 'stats-screen' },
  { id: 'vaults', label: 'Vaults', path: /\/vaults$/, screen: 'vaults-screen' },
] as const

test.describe('App shell · redesign foundation (mocked API)', () => {
  test('every tab of the bottom navigation opens its screen and marks itself as current @smoke @p1', async ({ page, dashboard }) => {
    await mockBank(page, { loggedIn: true })
    await page.goto('/')
    await expect(dashboard.balance).toBeVisible()

    for (const tab of TABS) {
      await page.getByTestId(`nav-${tab.id}`).click()
      await expect(page).toHaveURL(tab.path)
      await expect(page.getByTestId(tab.screen)).toBeVisible()
      await expect(page.getByTestId(`nav-${tab.id}`)).toHaveAttribute('aria-current', 'page')
      await expect(page.getByTestId('app-header-label')).toHaveText(tab.label)
      // exactly one tab is current
      await expect(page.locator('[data-testid^="nav-"][aria-current="page"]')).toHaveCount(1)
    }
  })

  test('History and a transaction sit inside the shell, with Home as the current tab (VIS-02) @p2', async ({ page, history, detail }) => {
    await mockBank(page, { loggedIn: true })
    await history.open()
    await expect(page.getByTestId('app-header-label')).toHaveText('History')
    await expect(page.getByTestId('nav-home')).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('[data-testid^="nav-"][aria-current="page"]')).toHaveCount(1)

    await history.row('tx_aaaaaaaa_01').click()
    await expect(detail.name).toHaveText('Lidl')
    await expect(page.getByTestId('app-header-label')).toHaveText('Transaction')
    await expect(page.getByTestId('nav-home')).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('[data-testid^="nav-"][aria-current="page"]')).toHaveCount(1)

    // the screen's own Back still works inside the shell
    await detail.backButton.click()
    await expect(history.screen).toBeVisible()
  })

  test('the navigation leaves while a transfer is reviewed and confirmed, and is back after Done (VIS-02) @p1', async ({ page, transfer }) => {
    await mockBank(page, { loggedIn: true })
    await page.goto('/transfer')
    await expect(transfer.form).toBeVisible()
    await expect(page.getByTestId('bottom-nav')).toBeVisible()
    await expect(page.getByTestId('nav-send')).toHaveAttribute('aria-current', 'page')
    // the floating navigation must not cover the form's main button on a phone (found by screenshot: it did)
    const button = (await transfer.reviewButton.boundingBox())!
    const bar = (await page.getByTestId('bottom-nav').locator('div').first().boundingBox())!
    expect(button.y + button.height, 'Review transfer ends above the navigation').toBeLessThanOrEqual(bar.y)

    // money is being confirmed: no tab to leave through by accident, the header stays
    await transfer.fillAndReview({ recipient: 'Jana Nováková', iban: 'SK6409000000005123456789', amount: '25.00' })
    await expect(page.getByTestId('bottom-nav')).toHaveCount(0)
    await expect(page.getByTestId('app-header-label')).toHaveText('Send')

    await transfer.sendButton.click()
    await expect(transfer.success).toBeVisible()
    await expect(page.getByTestId('bottom-nav')).toHaveCount(0)

    await transfer.doneButton.click()
    await expect(page.getByTestId('dashboard-screen')).toBeVisible()
    await expect(page.getByTestId('nav-home')).toHaveAttribute('aria-current', 'page')
  })

  test('Send tab opens the transfer flow; browser Back returns to the tab @p2', async ({ page, transfer }) => {
    await mockBank(page, { loggedIn: true })
    await page.goto('/stats')
    await page.getByTestId('nav-send').click()
    await expect(transfer.form).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('stats-screen')).toBeVisible()
  })

  test('navigation works with the keyboard alone @a11y @p2', async ({ page, dashboard }) => {
    await mockBank(page, { loggedIn: true })
    await page.goto('/')
    await expect(dashboard.balance).toBeVisible()

    await page.getByTestId('nav-cards').focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('cards-screen')).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Cards' })).toHaveAttribute('aria-current', 'page')
  })

  test('tab screens pass axe WCAG 2.2 AA @a11y @p2', async ({ page, dashboard }, testInfo) => {
    await mockBank(page, { loggedIn: true })
    await page.goto('/')
    await expect(dashboard.balance).toBeVisible()
    await expectNoA11yViolations(page, testInfo, 'shell-home')
    for (const id of ['cards', 'stats', 'vaults']) {
      await page.getByTestId(`nav-${id}`).click()
      await expect(page.getByTestId(`${id}-screen`)).toBeVisible()
      await expectNoA11yViolations(page, testInfo, `shell-${id}`)
    }
  })

  test('the app loads nothing from third parties – fonts, icons and images are self-hosted @security @p1', async ({ page, pin, baseURL }) => {
    const app = new URL(baseURL!)
    const foreign: string[] = []
    page.on('request', (r) => {
      const url = new URL(r.url())
      if (url.origin === app.origin || url.protocol.startsWith('data')) return
      // Netlify's review drawer exists only on deploy previews (and is blocked there); the run against
      // PRODUCTION after every merge checks with no exception at all.
      if (isDeployPreview(baseURL) && isNetlifyTooling(url, app.host)) return
      foreign.push(r.url())
    })
    await mockBank(page)
    await pin.open()
    await pin.enter('1234')
    await page.getByTestId('nav-cards').click()
    await page.evaluate(() => document.fonts.ready)

    expect(foreign).toEqual([]) // no Google Fonts, no CDN, no hot-linked photos (GDPR, CSP #37)
    expect(await page.evaluate(() => document.fonts.check('16px "Space Grotesk"'))).toBe(true)
    expect(await page.evaluate(() => document.fonts.check('16px "Hanken Grotesk"'))).toBe(true)
  })

  test('favicon and home-screen icon are served and declared @p3', async ({ page, request, pin }) => {
    await mockBank(page)
    await pin.open()
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg')
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/apple-touch-icon.png')
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#0b0a12')

    const svg = await request.get('/favicon.svg')
    expect(svg.status()).toBe(200)
    expect(await svg.text()).toContain('#a88bff') // the Ion Violet mark, not the old lime one
    const png = await request.get('/apple-touch-icon.png')
    expect(png.status()).toBe(200)
    expect((await png.body()).subarray(1, 4).toString()).toBe('PNG')
  })
})
