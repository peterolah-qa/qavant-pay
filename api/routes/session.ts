// POST /api/session → "make sure I have a session" – the ONE request the app sends on start.
//   valid session, PIN entered → 200 { stage: 'app', dashboard }   (straight to the dashboard)
//   valid session, no PIN yet  → 200 { stage: 'pin' }
//   no / unknown / old session → 201 { stage: 'pin', expiresAt } + new sandbox + Set-Cookie
//                                 or 429 RATE_LIMITED / 503 DEMO_FULL and nothing created (#77)
// Before: GET /api/account (401) → POST /api/demo/session → … = two round trips before the PIN screen.
import { json, methodNotAllowed } from '../lib/http.ts'
import { createSandbox } from '../lib/create-sandbox.ts'
import { SESSION_TTL_MS, isExpired, readSessionId, sessionCookie } from '../lib/session.ts'
import { sandboxRepo } from '../lib/store.ts'
import { dashboardView } from '../lib/views.ts'

const handler = async (req: Request) => {
  if (req.method !== 'POST') return methodNotAllowed('POST')

  const repo = sandboxRepo()
  const now = new Date()
  const id = readSessionId(req.headers.get('cookie'))
  const existing = id ? await repo.get(id) : null

  if (existing && !isExpired(existing.createdAt, now)) {
    return json(
      existing.authenticated ? { stage: 'app', dashboard: dashboardView(existing) } : { stage: 'pin' },
      200,
      { 'Cache-Control': 'no-store' },
    )
  }

  // a visitor with a valid session never reaches this line, so it is never limited or counted (API-08)
  const made = await createSandbox(req, now)
  if ('refused' in made) return made.refused
  const { sandbox } = made
  return json(
    { stage: 'pin', expiresAt: new Date(now.getTime() + SESSION_TTL_MS).toISOString() },
    201,
    { 'Set-Cookie': sessionCookie(sandbox.id), 'Cache-Control': 'no-store' },
  )
}

export default handler
