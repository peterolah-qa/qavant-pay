// #77: when the server refuses a new sandbox, the start screen says why and when – not "not reachable".
import { expect, test } from './fixtures.ts'
import { mockBank } from './support/mock-bank.ts'

test.describe('App start · new sandbox refused (mocked API)', () => {
  test('rate limited: the visitor learns that a demo was started from their network and when to come back (API-08) @p2', async ({ page }) => {
    await mockBank(page, { start: 'rate-limited' })
    await page.goto('/')
    const error = page.getByTestId('app-error')
    await expect(error.getByRole('alert')).toHaveText('A new demo was started from your network recently. Please try again in 18 minutes.')
    await expect(error).not.toContainText('not reachable')
  })

  test('demo full: the visitor learns it is full, not that the app is down (API-09) @p2', async ({ page }) => {
    await mockBank(page, { start: 'full' })
    await page.goto('/')
    const error = page.getByTestId('app-error')
    await expect(error.getByRole('alert')).toHaveText('The demo is full right now. Please try again in 10 minutes.')
    await expect(error).not.toContainText('not reachable')
  })
})
