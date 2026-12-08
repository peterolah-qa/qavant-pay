#!/usr/bin/env node
// Nightly run against production (#75): one issue per outage, never duplicates (the #59/#60 lesson),
// and the issue closes itself when the next night is green again.
//
//   OUTCOME=failure|success|cancelled|skipped  node scripts/nightly-issue.mjs
//   needs GITHUB_TOKEN (issues: write), GITHUB_REPOSITORY, GITHUB_SERVER_URL, GITHUB_RUN_ID
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'

export const LABEL = 'nightly-failure'
export const TITLE = 'Nightly check against production failed'

/**
 * Pure decision, unit-tested (tests/unit/nightly-issue.test.ts).
 * @param {{ outcome: string, openIssue: { number: number } | null }} state
 * @returns {{ kind: 'create' } | { kind: 'comment', issue: number } | { kind: 'close', issue: number } | { kind: 'none' }}
 */
export function nightlyAction({ outcome, openIssue }) {
  if (outcome === 'failure') return openIssue ? { kind: 'comment', issue: openIssue.number } : { kind: 'create' }
  if (outcome === 'success' && openIssue) return { kind: 'close', issue: openIssue.number }
  return { kind: 'none' } // success with nothing open, cancelled, skipped: nothing to say
}

/**
 * The masked triage summary (W6) appended to an issue text, cut to what GitHub accepts (65,536 characters).
 * @param {string} text
 * @param {string | null} triage
 */
export function withTriage(text, triage, limit = 60_000) {
  if (!triage?.trim()) return text
  const room = limit - text.length - 200
  const body = triage.length > room ? `${triage.slice(0, Math.max(0, room))}\n\n… (cut; the full triage is in the run's artifacts)` : triage
  return `${text}\n\n<details><summary>Triage (masked)</summary>\n\n${body}\n\n</details>`
}

async function main() {
  const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SERVER_URL = 'https://github.com', GITHUB_RUN_ID, OUTCOME } = process.env
  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY) throw new Error('GITHUB_TOKEN and GITHUB_REPOSITORY are required')
  const api = async (method, path, body) => {
    const res = await fetch(`${process.env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${GITHUB_REPOSITORY}${path}`, {
      method,
      headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok && !(method === 'POST' && path === '/labels' && res.status === 422)) {
      throw new Error(`${method} ${path} → ${res.status} ${await res.text()}`)
    }
    return res.status === 204 ? null : res.json()
  }

  const run = `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
  const open = await api('GET', `/issues?state=open&labels=${LABEL}&per_page=10`)
  const openIssue = open.find((i) => !i.pull_request) ?? null
  const action = nightlyAction({ outcome: OUTCOME, openIssue })
  const date = new Date().toISOString().slice(0, 10)
  const triage = await readFile('triage/summary.md', 'utf8').catch(() => null)

  switch (action.kind) {
    case 'create': {
      await api('POST', '/labels', { name: LABEL, color: 'B60205', description: 'The nightly run against production failed' })
      const created = await api('POST', '/issues', {
        title: TITLE,
        labels: [LABEL],
        body: withTriage(`The nightly run against **https://pay.qavant.dev** failed on ${date}.\n\nRun, report and traces: ${run}\n\nThis issue gets a comment for every further failed night and closes itself after the first green one.`, triage),
      })
      console.log(`opened #${created.number}`)
      break
    }
    case 'comment':
      await api('POST', `/issues/${action.issue}/comments`, { body: withTriage(`Failed again on ${date}: ${run}`, triage) })
      console.log(`commented on #${action.issue}`)
      break
    case 'close':
      await api('POST', `/issues/${action.issue}/comments`, { body: `Recovered: the nightly run on ${date} is green. ${run}` })
      await api('PATCH', `/issues/${action.issue}`, { state: 'closed', state_reason: 'completed' })
      console.log(`closed #${action.issue}`)
      break
    default:
      console.log(`nothing to do (outcome: ${OUTCOME}, open issue: ${openIssue ? `#${openIssue.number}` : 'none'})`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message)
    process.exit(1)
  })
}
