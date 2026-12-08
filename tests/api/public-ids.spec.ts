import { test, expect } from '@playwright/test'
import { LEAK_RUN, sharedRun } from '../support/secret-leak.ts'

// #83 on the real deployment: the qp_session cookie value is the session secret, and nothing the
// visitor sees – here, transaction ids that end up in URLs and screenshots – may contain part of it.
test.describe('API · public ids reveal nothing of the session', () => {
  test.skip(({ baseURL }) => !baseURL || baseURL.includes('localhost'), 'API runs on Netlify only')

  test(`transaction ids share no run of ${LEAK_RUN} hex characters with the session cookie (API-06) @p1`, async ({ request }) => {
    await request.post('/api/session')
    await request.post('/api/auth/pin', { data: { pin: '1234' } })

    const secret = (await request.storageState()).cookies.find((c) => c.name === 'qp_session')?.value
    expect(secret, 'the session cookie').toMatch(/^[0-9a-f-]{36}$/)

    const { items } = (await (await request.get('/api/transactions')).json()) as { items: { id: string }[] }
    expect(items).toHaveLength(12)
    for (const { id } of items) expect(sharedRun(id, secret!), `${id} vs session cookie`).toBeNull()
  })
})
