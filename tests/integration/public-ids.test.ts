// #83: nothing a visitor can see may contain part of the session secret.
// The qp_session cookie value IS the sandbox id; transaction ids end up in URLs, history and screenshots.
// Real handlers + the configured store (real Postgres in CI), along the visitor's real path.
import { beforeAll, describe, expect, it } from 'vitest'
import { LEAK_RUN, sharedRun } from '../support/secret-leak.ts'

type Handler = (req: Request) => Promise<Response>
let appStart: Handler, demoSession: Handler, authPin: Handler, list: Handler, transfers: Handler

beforeAll(async () => {
  appStart = (await import('../../api/routes/session.ts')).default
  demoSession = (await import('../../api/routes/demo-session.ts')).default
  authPin = (await import('../../api/routes/auth-pin.ts')).default
  list = (await import('../../api/routes/transactions.ts')).default
  transfers = (await import('../../api/routes/transfers.ts')).default
})

const URL = 'https://pay.qavant.dev'
const secretOf = (cookie: string) => cookie.split('=')[1]

async function visitor(start: Handler, path: string): Promise<string> {
  const res = await start(new Request(`${URL}${path}`, { method: 'POST' }))
  const cookie = res.headers.get('set-cookie')!.split(';')[0]
  await authPin(new Request(`${URL}/api/auth/pin`, { method: 'POST', headers: { cookie }, body: '{"pin":"1234"}' }))
  return cookie
}

async function transactionIds(cookie: string): Promise<string[]> {
  const body = await (await list(new Request(`${URL}/api/transactions?limit=50`, { headers: { cookie } }))).json()
  return body.items.map((t: { id: string }) => t.id)
}

describe(`transaction ids share no run of ${LEAK_RUN} hex characters with the session cookie (API-06, #83)`, () => {
  it.each([
    ['app start (POST /api/session)', () => appStart, '/api/session'],
    ['demo session (POST /api/demo/session)', () => demoSession, '/api/demo/session'],
  ] as const)('seeded ids – %s', async (_label, start, path) => {
    const cookie = await visitor(start(), path)
    const ids = await transactionIds(cookie)
    expect(ids).toHaveLength(12)
    for (const id of ids) expect(sharedRun(id, secretOf(cookie)), `${id} vs cookie`).toBeNull()
  })

  it('the id of a new transfer too', async () => {
    const cookie = await visitor(appStart, '/api/session')
    const res = await transfers(
      new Request(`${URL}/api/transfers`, {
        method: 'POST',
        headers: { cookie, 'Idempotency-Key': crypto.randomUUID(), 'content-type': 'application/json' },
        body: JSON.stringify({ recipientName: 'Jana Nováková', iban: 'SK6409000000005123456789', amountCents: 100 }),
      }),
    )
    expect(res.status).toBe(201)
    const ids = await transactionIds(cookie)
    expect(ids).toHaveLength(13)
    expect(sharedRun(ids[0], secretOf(cookie)), `${ids[0]} vs cookie`).toBeNull()
  })
})
