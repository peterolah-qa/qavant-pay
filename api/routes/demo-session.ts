// POST /api/demo/session → creates a fresh sandbox (seeded account + 12 transactions)
// and returns it via an HttpOnly session cookie. Every visitor gets their own data. Limited like
// /api/session: 429 RATE_LIMITED or 503 DEMO_FULL (#77).
import { json, methodNotAllowed } from '../lib/http.ts'
import { createSandbox } from '../lib/create-sandbox.ts'
import { SESSION_TTL_MS, sessionCookie } from '../lib/session.ts'

const handler = async (req: Request) => {
  if (req.method !== 'POST') return methodNotAllowed('POST')

  const now = new Date()
  const made = await createSandbox(req, now) // same limit as /api/session (#77)
  if ('refused' in made) return made.refused
  const { sandbox } = made

  return json(
    { expiresAt: new Date(now.getTime() + SESSION_TTL_MS).toISOString() },
    201,
    { 'Set-Cookie': sessionCookie(sandbox.id), 'Cache-Control': 'no-store' },
  )
}

export default handler
