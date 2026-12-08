import { test, expect, request as playwrightRequest } from '@playwright/test'
import { LEAK_RUN, sharedRun } from '../support/secret-leak.ts'

// R1 (#62) on the deployment. Trace: docs/qa-trace/R1-home-dashboard.md, scenarios S8 and S9.
type Dashboard = {
  account: { balanceCents: number }
  recent: { id: string }[]
  operationalId: string
  trend: { windowDays: number; startCents: number; percent: number | null }
}

test.describe('API · dashboard', () => {
  test.skip(({ baseURL }) => !baseURL || baseURL.includes('localhost'), 'API runs on Netlify only')

  test('contract: account, 4 recent, the real 30-day trend and an operational ID (DASH-03) @p1', async ({ request }) => {
    await request.post('/api/session')
    await request.post('/api/auth/pin', { data: { pin: '1234' } })
    const res = await request.get('/api/dashboard')
    expect(res.status()).toBe(200)

    const body = (await res.json()) as Dashboard
    expect(body.recent).toHaveLength(4)
    expect(body.operationalId).toMatch(/^QP-[0-9A-F]{4}-[0-9A-F]{4}$/)
    // the seed's 12 transactions all lie inside the window: €2,293.64 → €4,280.52
    expect(body.trend).toEqual({ windowDays: 30, startCents: 229_364, percent: 86.6 })
  })

  test(`operational ID: stable for a visitor, different for another, no run of ${LEAK_RUN} with the session cookie (DASH-05) @p1 @security`, async ({ request, baseURL }) => {
    await request.post('/api/session')
    await request.post('/api/auth/pin', { data: { pin: '1234' } })
    const first = ((await (await request.get('/api/dashboard')).json()) as Dashboard).operationalId
    const second = ((await (await request.get('/api/dashboard')).json()) as Dashboard).operationalId
    expect(second).toBe(first)

    const secret = (await request.storageState()).cookies.find((c) => c.name === 'qp_session')!.value
    expect(sharedRun(first, secret), `${first} vs session cookie`).toBeNull()

    const other = await playwrightRequest.newContext({ baseURL })
    await other.post('/api/session')
    await other.post('/api/auth/pin', { data: { pin: '1234' } })
    const theirs = ((await (await other.get('/api/dashboard')).json()) as Dashboard).operationalId
    expect(theirs).not.toBe(first)
    await other.dispose()
  })
})
