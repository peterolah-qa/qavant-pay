// R1 · Home (#62). Trace: docs/qa-trace/R1-home-dashboard.md, scenarios S10–S14 and S18.
// The trend maths, the window and the tag mapping are proven in tests/unit/dashboard.test.ts;
// here only what needs a browser: what is shown, what is hidden, what the keyboard and screen readers get.
import { expect, test } from './fixtures.ts'
import { MOCK_NOW, MOCK_OPERATIONAL_ID, mockBank } from './support/mock-bank.ts'

/** An amount or a percentage as the page writes it: €4,280.52 · −€38.90 · +86.6 % */
const AMOUNT = /€\s?[\d,]+\.\d{2}|\d+\.\d %/

test.describe('Home · dashboard', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(MOCK_NOW)
  })

  test('shows the operational ID, the real trend and the EUR pocket (DASH-01) @p1', async ({ page, dashboard }) => {
    await mockBank(page, { loggedIn: true })
    await page.goto('/')
    await expect(dashboard.holder).toHaveText('Peter')
    await expect(dashboard.operationalId).toHaveText(MOCK_OPERATIONAL_ID)
    await expect(dashboard.trend).toContainText('+86.6 %')
    await expect(dashboard.trend).toContainText('vs. 30 days ago')
    await expect(dashboard.pocketEur).toHaveText('EUR€4,280.52')
  })

  test('S10 · hiding removes every amount from the page and the accessibility tree, colour included (DASH-02) @p1', async ({ page, dashboard }) => {
    await mockBank(page, { loggedIn: true })
    await page.goto('/')
    await expect(dashboard.balance).toHaveText('€4,280.52')
    await expect(dashboard.hideAmounts).toHaveAttribute('aria-pressed', 'false')

    await dashboard.hideAmounts.click()

    await expect(dashboard.hideAmounts).toHaveAttribute('aria-pressed', 'true')
    const text = await dashboard.screen.innerText()
    expect(text, 'no amount left in the visible text').not.toMatch(AMOUNT)
    const tree = await dashboard.screen.ariaSnapshot()
    expect(tree, 'no amount left for screen readers').not.toMatch(AMOUNT)
    expect(tree).toContain('hidden')
    // the trend pill must not keep its green "up" colour: that alone says the balance grew
    const pill = dashboard.trend.locator('span').first()
    const neutral = await page.evaluate(() => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--on-surface-variant)'
      document.body.append(probe)
      const colour = getComputedStyle(probe).color
      probe.remove()
      return colour
    })
    await expect(pill).toHaveCSS('color', neutral)
  })

  test('S11 · hidden stays hidden across History, back and a reload; a new tab starts visible (DASH-02) @p1', async ({ page, dashboard, context }) => {
    await mockBank(page, { loggedIn: true })
    await page.goto('/')
    await dashboard.hideAmounts.click()

    await dashboard.seeAll.click()
    await expect(page).toHaveURL(/\/history$/)
    await page.goBack()
    await expect(dashboard.hideAmounts).toHaveAttribute('aria-pressed', 'true')
    await expect(dashboard.balance).not.toContainText('€')

    await page.reload()
    await expect(dashboard.hideAmounts).toHaveAttribute('aria-pressed', 'true')
    await expect(dashboard.balance).not.toContainText('€')

    const tab = await context.newPage()
    await tab.clock.setFixedTime(MOCK_NOW)
    await mockBank(tab, { loggedIn: true })
    await tab.goto('/')
    await expect(tab.getByTestId('balance-amount')).toHaveText('€4,280.52')
    await expect(tab.getByRole('button', { name: 'Hide amounts' })).toHaveAttribute('aria-pressed', 'false')

    await dashboard.hideAmounts.click() // and it can be shown again
    await expect(dashboard.balance).toHaveText('€4,280.52')
  })

  test.describe('S12 · trend states (DASH-03)', () => {
    for (const [label, trend, text, direction] of [
      ['falling', { windowDays: 30, startCents: 100_000, percent: -12.3 }, '−12.3 %', 'down'],
      ['no base to compare', { windowDays: 30, startCents: 0, percent: null }, '—', 'flat'],
      ['unchanged', { windowDays: 30, startCents: 428_052, percent: 0 }, '0.0 %', 'flat'],
    ] as const) {
      test(`${label} → "${text}" (DASH-03) @p2`, async ({ page, dashboard }) => {
        await mockBank(page, { loggedIn: true, trend })
        await page.goto('/')
        await expect(dashboard.trend).toContainText(text)
        await expect(dashboard.trend).toHaveAttribute('data-direction', direction)
      })
    }

    test('"—" is explained to screen readers (DASH-03) @p2', async ({ page, dashboard }) => {
      await mockBank(page, { loggedIn: true, trend: { windowDays: 30, startCents: 0, percent: null } })
      await page.goto('/')
      await expect(dashboard.trend).toContainText('no balance to compare with')
    })
  })

  test('S13 · recent: newest first, with channel, status and signed amount; See all opens History (DASH-04) @p1', async ({ page, dashboard }) => {
    await mockBank(page, { loggedIn: true })
    await page.goto('/')
    const rows = dashboard.recentTransactions
    await expect(rows).toHaveCount(4)
    const expected = [
      ['Lidl', 'POS', 'Completed', '−€38.90'],
      ['Martin K.', 'P2P', 'Settled', '+€120.00'],
      ['Bistro Kaviareň', 'TAP', 'Completed', '−€4.60'],
      ['Spotify', 'AUTO', 'Recurring', '−€10.99'],
    ]
    for (const [i, [name, channel, status, amount]] of expected.entries()) {
      const row = rows.nth(i)
      await expect(row).toContainText(name)
      await expect(row.getByTestId('tx-channel')).toHaveText(channel)
      await expect(row.getByTestId('tx-status')).toHaveText(status)
      await expect(row.getByTestId('tx-amount')).toHaveText(amount)
    }
    await dashboard.seeAll.click()
    await expect(page).toHaveURL(/\/history$/)
  })

  test('S14 · Request and Convert are announced as unavailable and do nothing – by mouse or keyboard (DASH-01) @p2', async ({ page, dashboard }) => {
    await mockBank(page, { loggedIn: true })
    await page.goto('/')
    for (const button of [dashboard.request, dashboard.convert]) {
      await expect(button).toBeDisabled() // aria-disabled: Playwright, like assistive tech, treats it as unavailable
      await expect(button).toHaveAccessibleDescription('Request and Convert are coming in v2.')
      // eslint-disable-next-line playwright/no-force-option -- deliberate: a user who taps a disabled button anyway must get nothing
      await button.click({ force: true })

      await button.focus()
      await page.keyboard.press('Enter')
      await page.keyboard.press('Space')
      await expect(page).toHaveURL(/\/$/)
      await expect(dashboard.screen).toBeVisible()
    }
  })

  test('S15 · the eye toggle works from the keyboard (DASH-02) @p2', async ({ page, dashboard }) => {
    await mockBank(page, { loggedIn: true })
    await page.goto('/')
    await dashboard.hideAmounts.focus()
    await page.keyboard.press('Space')
    await expect(dashboard.hideAmounts).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Enter')
    await expect(dashboard.hideAmounts).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('Tab')
    await expect(page.getByTestId('dashboard-send')).toBeFocused()
  })
})

test.describe('Session expiry during use', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(MOCK_NOW)
  })

  test('S18 · the session expires during use → PIN screen that says why; the PIN starts fresh (AUTH-06) @p1', async ({ page, dashboard, pin, history }) => {
    const bank = await mockBank(page, { loggedIn: true })
    await page.goto('/')
    await expect(dashboard.balance).toHaveText('€4,280.52')

    bank.expireSession()
    await dashboard.seeAll.click() // History asks the API → 401 SESSION_EXPIRED

    await expect(pin.screen).toBeVisible()
    await expect(page.getByTestId('pin-notice')).toContainText('Your session has ended')
    await pin.enter('1234')
    // back where the visitor was (History), with a fresh sandbox; the notice is gone
    await expect(page).toHaveURL(/\/history$/)
    await expect(history.rows).toHaveCount(10) // first page of the fresh sandbox (HIST-04 pages by 10)
    await expect(page.getByTestId('pin-notice')).toHaveCount(0)
  })

  test('a normal start shows no notice (AUTH-06) @p2', async ({ page, pin }) => {
    await mockBank(page)
    await pin.open()
    await expect(pin.screen).toBeVisible()
    await expect(page.getByTestId('pin-notice')).toHaveCount(0)
  })
})
