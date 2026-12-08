import { expect, test } from '@playwright/test'

// W6 check, closed without merging: fails on purpose with the real session cookie in its message
test('triage check: the real cookie must come out masked (DASH-01)', async ({ request }) => {
  const res = await request.post('/api/session')
  expect(res.headers()['set-cookie']).toBe('qp_session=not-this')
})
