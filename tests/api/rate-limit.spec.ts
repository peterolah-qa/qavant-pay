// API-08 on the real stack (#77): the limit is wired to the platform's client address and holds. The rest of
// the suite sends the CI token (playwright.config.ts) and is exempt; these requests deliberately do not
// (and say so explicitly: a context made inside the test runner inherits the config's headers).
// With 1 new sandbox per client per hour this runner may have used its one already (a retry, the burn-in),
// so the test accepts 201 or 429 first – and demands a 429 within limit + 1 requests.
import { request as playwrightRequest, test, expect } from '@playwright/test'

const LIMIT = 1 // api/lib/rate-limit.ts DEFAULT_LIMIT_PER_HOUR

/** n requests for a NEW sandbox, each from a fresh context: no cookie and no CI token. */
async function newSandboxAttempts(baseURL: string, n: number, path = '/api/session') {
  const attempts: { status: number; body: unknown; headers: Record<string, string> }[] = []
  for (let i = 0; i < n; i++) {
    // explicit: inside the test runner a new context inherits `use` from the config, the CI token included
    const fresh = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: {} })
    const res = await fresh.post(path)
    attempts.push({ status: res.status(), body: await res.json(), headers: res.headers() })
    await fresh.dispose()
  }
  return attempts
}

test.describe('API · sandbox creation limit', () => {
  test.skip(({ baseURL }) => !baseURL || baseURL.includes('localhost'), 'API runs on Netlify only')

  test('without the CI token a client gets 429 + Retry-After within limit + 1 new sandboxes, and no cookie (API-08) @security @p1', async ({ baseURL }) => {
    const attempts = await newSandboxAttempts(baseURL!, LIMIT + 1)
    // the limit's worth of 201 (or fewer, if this runner already used some), then only 429
    expect(attempts.map((a) => a.status).join(','), 'a 429 within limit + 1 new sandboxes').toMatch(/^(201,)*429(,429)*$/)
    const refused = attempts.find((a) => a.status === 429)!
    expect(refused.body).toMatchObject({ code: 'RATE_LIMITED' })
    expect(Number(refused.headers['retry-after'])).toBeGreaterThanOrEqual(1)
    expect(Number(refused.headers['retry-after'])).toBeLessThanOrEqual(3600)
    expect(refused.headers['set-cookie'], 'refused: no sandbox, no cookie').toBeUndefined()

    // the other creation endpoint is no way around it
    const [other] = await newSandboxAttempts(baseURL!, 1, '/api/demo/session')
    expect(other.status).toBe(429)
  })

  test('a visitor with a session is never limited, even from a client that is over the limit (API-08) @p1', async ({ request, baseURL }) => {
    // the session is created with the token (the suite's request fixture) …
    expect((await request.post('/api/session')).status()).toBe(201)
    const cookie = (await request.storageState()).cookies.find((c) => c.name === 'qp_session')!
    // … this runner is pushed over the limit (whatever ran before) …
    await newSandboxAttempts(baseURL!, LIMIT + 1)
    // … and the session is used WITHOUT the token, from that same runner
    const visitor = await playwrightRequest.newContext({ baseURL, extraHTTPHeaders: { cookie: `qp_session=${cookie.value}` } })
    try {
      for (let i = 0; i < 3; i++) {
        const res = await visitor.post('/api/session')
        expect(res.status()).toBe(200)
        expect(await res.json()).toEqual({ stage: 'pin' })
      }
      expect((await visitor.post('/api/session', { headers: { cookie: '' } })).status(), 'and without the cookie it is limited').toBe(429)
    } finally {
      await visitor.dispose()
    }
  })
})
