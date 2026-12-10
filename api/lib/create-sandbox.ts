// #77: the ONE way a new sandbox is made. Both /api/session and /api/demo/session go through it, so the
// limit cannot be bypassed by switching the path (qa-trace V1-77, F1).
import type { Sandbox } from '@qavant-pay/core'
import { error } from './http.ts'
import { newSandbox } from './new-sandbox.ts'
import { bucketOf, CI_TOKEN_HEADER, ciTokenDiagnosis, CLIENT_IP_HEADER, isCiToken, limits, retryAfterSeconds, windowStart } from './rate-limit.ts'
import { sandboxRepo } from './store.ts'

/** A full demo frees up as old sandboxes expire; ten minutes is an honest guess, not a promise. */
const FULL_RETRY_AFTER_S = 600

export async function createSandbox(req: Request, now: Date): Promise<{ sandbox: Sandbox } | { refused: Response }> {
  const { perHour, maxLive } = limits()
  // CI is exempt from the per-client limit only, never from the global cap (K11)
  const exempt = isCiToken(req.headers.get(CI_TOKEN_HEADER), process.env.QP_CI_TOKEN)
  const sandbox = newSandbox(now)
  const result = await sandboxRepo().create(sandbox, {
    bucket: bucketOf(req.headers.get(CLIENT_IP_HEADER)),
    window: windowStart(now),
    perHour: exempt ? null : perHour,
    maxLive,
  })
  if (result === 'created') return { sandbox }
  const headers = { 'Cache-Control': 'no-store' }
  if (result === 'full')
    return {
      refused: error(503, 'DEMO_FULL', 'The demo is full right now. Please try again later.', {
        ...headers,
        'Retry-After': String(FULL_RETRY_AFTER_S),
      }),
    }
  // a request that sent a CI token and still was limited learns why (fingerprints only, never the token)
  const diagnosis = ciTokenDiagnosis(req.headers.get(CI_TOKEN_HEADER), process.env.QP_CI_TOKEN)
  return {
    refused: error(429, 'RATE_LIMITED', 'A new demo was started from your network recently. Please try again later.', {
      ...headers,
      'Retry-After': String(retryAfterSeconds(now)),
      ...(diagnosis ? { 'X-QP-CI-Token': diagnosis } : {}),
    }),
  }
}
