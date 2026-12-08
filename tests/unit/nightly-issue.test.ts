// #75: what the nightly run does with issues. One issue per outage, a comment per further failed night,
// closed by the first green night; never a second issue for the same outage (the #59/#60 lesson).
import { describe, expect, it } from 'vitest'
import { nightlyAction } from '../../scripts/nightly-issue.mjs'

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
