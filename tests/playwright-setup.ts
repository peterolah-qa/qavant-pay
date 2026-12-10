// Runs once before a test run against a deployment (#77). The suite creates ~50 sandboxes from one runner;
// only the CI token exempts it from the 1-per-hour limit. If the deployment does not accept the token, every
// test that needs a sandbox fails later with a confusing 401 (journal 6.18: ten tests, no hint of the cause).
// One request here turns that into one clear message.
import { createHash } from 'node:crypto'
import { request, type FullConfig } from '@playwright/test'

export default async function globalSetup(config: FullConfig) {
  const { baseURL, ignoreHTTPSErrors } = config.projects[0]?.use ?? {}
  const token = process.env.QP_CI_TOKEN?.trim()
  if (!baseURL || !token) return
  // twice: the first could pass on the runner's own hourly allowance; the second only with the token
  const statuses: number[] = []
  let diagnosis = ''
  for (let i = 0; i < 2; i++) {
    const fresh = await request.newContext({ baseURL, ignoreHTTPSErrors, extraHTTPHeaders: { 'x-qp-ci-token': token } })
    const res = await fresh.post('/api/demo/session')
    statuses.push(res.status())
    diagnosis ||= res.headers()['x-qp-ci-token'] ?? ''
    await fresh.dispose()
  }
  if (statuses.some((s) => s !== 201)) {
    // the server says why (fingerprints only): no token configured, or a different one; nothing = the header never arrived
    const mine = createHash('sha256').update(token).digest('hex').slice(0, 8)
    const why = diagnosis ? `server says: ${diagnosis}` : 'server says nothing: the x-qp-ci-token header did not reach the function'
    throw new Error(
      `The deployment at ${baseURL} does not accept the CI token (new sandboxes: ${statuses.join(', ')}; ${why}; this run's token=${mine}). ` +
        'Check the Netlify environment variable QP_CI_TOKEN: it exists, its scopes include Functions, it has a value for this deploy context ' +
        '(Deploy Previews for a PR, Production after the merge), it equals the GitHub secret, and the site was deployed after it was set.',
    )
  }
}
