// R1 smoke against the REAL deployed stack (UI + function + Postgres). Trace: R1 scenario S17.
import { expect, test } from './fixtures.ts'

test.describe('Home · live API', () => {
  test.skip(({ baseURL }) => !baseURL || baseURL.includes('localhost'), 'needs the deployed API')

  test('after the PIN, Home shows the operational ID and the trend computed from the real seed (DASH-01) @smoke @p1', async ({ pin, dashboard }) => {
    await pin.open()
    await pin.enter('1234')
    await expect(dashboard.balance).toHaveText('€4,280.52')
    await expect(dashboard.operationalId).toHaveText(/^QP-[0-9A-F]{4}-[0-9A-F]{4}$/)
    await expect(dashboard.trend).toContainText('+86.6 %')
    await expect(dashboard.recentTransactions).toHaveCount(4)
  })
})
