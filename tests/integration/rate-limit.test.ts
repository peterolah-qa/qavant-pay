// API-08 / API-09: the sandbox-creation limit (#77) through the real API handler, on real Postgres when
// TEST_DATABASE_URL is set (CI, `npm run test:db`), otherwise on the in-memory store with the same contract.
// Every test uses its own random client address: counters live for an hour and survive between runs.
import pg from 'pg'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const POSTGRES = process.env.SANDBOX_STORE === 'postgres'
type Handler = (req: Request, context?: { ip?: string }) => Promise<Response>
let api: Handler
beforeAll(async () => {
  api = (await import('../../api/functions/api.mts')).default as Handler
})
afterEach(() => vi.unstubAllEnvs())

const URL = 'https://pay.qavant.dev'
const byte = () => Math.floor(Math.random() * 256)
const randomV4 = () => `10.${byte()}.${byte()}.${byte()}`
const randomV6Prefix = () => Array.from({ length: 4 }, () => Math.floor(Math.random() * 0x10000).toString(16)).join(':')

function post(path: string, ip: string | undefined, headers: Record<string, string> = {}) {
  return api(new Request(URL + path, { method: 'POST', headers }), ip === undefined ? undefined : { ip })
}
const cookieOf = (res: Response) => res.headers.get('set-cookie')?.split(';')[0] ?? null

describe(`sandbox creation limit – ${POSTGRES ? 'Postgres' : 'memory store'}`, () => {
  it('the first N new sandboxes pass, the next gets 429 with Retry-After and creates nothing (API-08)', async () => {
    vi.stubEnv('QP_SANDBOX_LIMIT_PER_HOUR', '2')
    const ip = randomV4()
    expect((await post('/api/session', ip)).status).toBe(201)
    expect((await post('/api/session', ip)).status).toBe(201)

    const refused = await post('/api/session', ip)
    expect(refused.status).toBe(429)
    expect((await refused.json()).code).toBe('RATE_LIMITED')
    const retry = Number(refused.headers.get('retry-after'))
    expect(retry).toBeGreaterThanOrEqual(1)
    expect(retry).toBeLessThanOrEqual(3600)
    expect(cookieOf(refused), 'no sandbox, so no cookie').toBeNull()

    // another client is not affected
    expect((await post('/api/session', randomV4())).status).toBe(201)
  })

  it('both creation endpoints share one counter – switching the path is no way around it (API-08)', async () => {
    vi.stubEnv('QP_SANDBOX_LIMIT_PER_HOUR', '1')
    const ip = randomV4()
    expect((await post('/api/demo/session', ip)).status).toBe(201)
    expect((await post('/api/session', ip)).status).toBe(429)
    expect((await post('/api/demo/session', ip)).status).toBe(429)
  })

  it('a visitor with a valid session is never limited and never counted (API-08)', async () => {
    vi.stubEnv('QP_SANDBOX_LIMIT_PER_HOUR', '1')
    const ip = randomV4()
    const first = await post('/api/session', ip)
    expect(first.status).toBe(201)
    const cookie = cookieOf(first)!
    for (let i = 0; i < 5; i++) expect((await post('/api/session', ip, { cookie })).status).toBe(200)
    // the five visits used nothing: the limit is still exactly at 1 creation
    expect((await post('/api/session', ip)).status).toBe(429)
  })

  it('every address of one IPv6 /64 is one client (API-08)', async () => {
    vi.stubEnv('QP_SANDBOX_LIMIT_PER_HOUR', '1')
    const prefix = randomV6Prefix()
    expect((await post('/api/session', `${prefix}::1`)).status).toBe(201)
    expect((await post('/api/session', `${prefix}:ffff:ffff:ffff:ffff`)).status).toBe(429)
  })

  it('a client-sent x-qp-client-ip is ignored: the address comes from the platform (API-08)', async () => {
    vi.stubEnv('QP_SANDBOX_LIMIT_PER_HOUR', '1')
    const ip = randomV4()
    expect((await post('/api/session', ip)).status).toBe(201)
    // a script pretending to be someone else each time
    expect((await post('/api/session', ip, { 'x-qp-client-ip': randomV4() })).status).toBe(429)
    expect((await post('/api/session', ip, { 'x-nf-client-connection-ip': randomV4(), 'x-forwarded-for': randomV4() })).status).toBe(429)

    // … and when the platform gives no address, the client's header must not become one (the router drops it):
    // the request stays in the one strict bucket for unknown clients, which is used up by now
    await post('/api/session', undefined)
    await post('/api/session', undefined)
    expect((await post('/api/session', undefined, { 'x-qp-client-ip': randomV4() })).status).toBe(429)
  })

  it('a valid CI token skips the per-client limit; a wrong one does not (API-08)', async () => {
    vi.stubEnv('QP_SANDBOX_LIMIT_PER_HOUR', '1')
    vi.stubEnv('QP_CI_TOKEN', 'ci-token-for-tests-0123456789abcdef0123')
    const ip = randomV4()
    expect((await post('/api/session', ip)).status).toBe(201)
    expect((await post('/api/session', ip, { 'x-qp-ci-token': 'ci-token-for-tests-0123456789abcdef0124' })).status).toBe(429)
    for (let i = 0; i < 3; i++)
      expect((await post('/api/session', ip, { 'x-qp-ci-token': 'ci-token-for-tests-0123456789abcdef0123' })).status).toBe(201)
  })

  it('a request without a known address is still limited, never waved through (API-08)', async () => {
    vi.stubEnv('QP_SANDBOX_LIMIT_PER_HOUR', '0')
    expect((await post('/api/session', undefined)).status).toBe(429)
  })

  it('at the global cap: 503 DEMO_FULL, nothing created, and the client keeps its hour (API-09)', async () => {
    vi.stubEnv('QP_SANDBOX_LIMIT_PER_HOUR', '1')
    const someone = await post('/api/session', randomV4()) // at least one live sandbox exists now
    expect(someone.status).toBe(201)

    vi.stubEnv('QP_SANDBOX_MAX_LIVE', '1')
    const ip = randomV4()
    const full = await post('/api/session', ip)
    expect(full.status).toBe(503)
    expect((await full.json()).code).toBe('DEMO_FULL')
    expect(cookieOf(full)).toBeNull()
    expect(full.headers.get('retry-after')).toMatch(/^\d+$/)

    // the CI token does not lift the global cap
    vi.stubEnv('QP_CI_TOKEN', 'ci-token-for-tests-0123456789abcdef0123')
    expect((await post('/api/session', randomV4(), { 'x-qp-ci-token': 'ci-token-for-tests-0123456789abcdef0123' })).status).toBe(503)

    // the refused request did not use the client's one sandbox for this hour
    vi.stubEnv('QP_SANDBOX_MAX_LIVE', '1000000')
    expect((await post('/api/session', ip)).status).toBe(201)
  })

  it.skipIf(!POSTGRES)('ten parallel requests from one client create exactly the limit (API-08)', async () => {
    vi.stubEnv('QP_SANDBOX_LIMIT_PER_HOUR', '3')
    const ip = randomV4()
    const statuses = (await Promise.all(Array.from({ length: 10 }, () => post('/api/session', ip)))).map((r) => r.status)
    expect(statuses.filter((s) => s === 201)).toHaveLength(3)
    expect(statuses.filter((s) => s === 429)).toHaveLength(7)
  })

  it.skipIf(!POSTGRES)('the table keeps no address: only 64-hex keyed hashes (API-08)', async () => {
    vi.stubEnv('QP_SANDBOX_LIMIT_PER_HOUR', '5')
    const ip = randomV4()
    expect((await post('/api/session', ip)).status).toBe(201)
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
    await client.connect()
    try {
      const { rows } = await client.query('SELECT * FROM sandbox_creations')
      expect(rows.length).toBeGreaterThan(0)
      expect(Object.keys(rows[0]).sort()).toEqual(['count', 'key_hash', 'window_start'])
      for (const row of rows) expect(row.key_hash).toMatch(/^[0-9a-f]{64}$/)
      expect(JSON.stringify(rows)).not.toContain(ip)
    } finally {
      await client.end()
    }
  })
})
