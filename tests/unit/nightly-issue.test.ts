// #75: what the nightly run does with issues. One issue per outage, a comment per further failed night,
// closed by the first green night; never a second issue for the same outage (the #59/#60 lesson).
import { describe, expect, it } from 'vitest'
import { nightlyAction, withTriage } from '../../scripts/nightly-issue.mjs'

describe('nightly run → issue (API-07)', () => {
  it.each([
    ['failure', null, { kind: 'create' }],
    ['failure', { number: 90 }, { kind: 'comment', issue: 90 }],
    ['success', { number: 90 }, { kind: 'close', issue: 90 }],
    ['success', null, { kind: 'none' }],
    ['cancelled', { number: 90 }, { kind: 'none' }],
    ['cancelled', null, { kind: 'none' }],
    ['skipped', null, { kind: 'none' }],
  ])('%s with open issue %j → %j (API-07)', (outcome, openIssue, expected) => {
    expect(nightlyAction({ outcome, openIssue })).toEqual(expected)
  })
})

// W6: the masked triage travels with the issue, within what GitHub accepts
describe('nightly issue text with the triage (API-07)', () => {
  it('appends the triage in a collapsed section (API-07)', () => {
    expect(withTriage('Failed.', '## Triage · 1 failing test(s)')).toBe('Failed.\n\n<details><summary>Triage (masked)</summary>\n\n## Triage · 1 failing test(s)\n\n</details>')
  })

  it.each([null, '', '  \n'])('no triage (%j): the text stays as it was (API-07)', (triage) => {
    expect(withTriage('Failed.', triage)).toBe('Failed.')
  })

  it('a triage too long for GitHub is cut, and says where the rest is (API-07)', () => {
    const text = withTriage('Failed.', 'x'.repeat(100_000))
    expect(text.length).toBeLessThanOrEqual(60_000)
    expect(text).toContain("… (cut; the full triage is in the run's artifacts)")
    expect(text.endsWith('</details>')).toBe(true)
  })
})
