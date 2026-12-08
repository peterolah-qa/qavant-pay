// docs/requirements.md is the single list of requirement IDs (#84). This test keeps it and the tests in step:
//  - every ID a test title carries is defined there (no more IDs that exist only in an issue title),
//  - every requirement marked "covered" really has a test carrying its ID.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '../..')
const config = JSON.parse(readFileSync(path.join(ROOT, 'qa-workflow.config.json'), 'utf8'))
const ID = new RegExp(config.requirements.idPattern.replace(/^\^|\$$/g, ''), 'g')

const doc = readFileSync(path.join(ROOT, 'docs/requirements.md'), 'utf8')
const defined = new Map<string, string>()
for (const [, id, status] of doc.matchAll(/^\| ([A-Z]+-\d{2}) \| .+ \| (covered|planned[^|]*) \|$/gm)) defined.set(id, status.trim())

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name)
    return statSync(p).isDirectory() ? files(p) : /\.(spec|test)\.ts$/.test(name) ? [p] : []
  })
}
// IDs in test or describe titles only – not in comments or in this file's own examples
const TITLE = /\b(?:test|it|describe)(?:\.each\([^)]*\))?\(\s*(['"`])(.*?)\1/g
const used = new Map<string, string[]>()
for (const file of files(path.join(ROOT, 'tests'))) {
  const source = readFileSync(file, 'utf8')
  for (const [, , title] of source.matchAll(TITLE)) {
    for (const [id] of title.matchAll(ID)) used.set(id, [...(used.get(id) ?? []), path.relative(ROOT, file)])
  }
}

describe('requirement IDs (docs/requirements.md, #84)', () => {
  it('the list is parsed (sanity check of this test itself)', () => {
    expect(defined.size).toBeGreaterThan(30)
    expect(defined.get('TRF-04')).toBe('covered')
  })

  it('every ID used in a test title is defined', () => {
    const undefinedIds = [...used.keys()].filter((id) => !defined.has(id))
    expect(undefinedIds, `define these in docs/requirements.md: ${undefinedIds.join(', ')}`).toEqual([])
  })

  it('every requirement marked "covered" has a test carrying its ID', () => {
    const untested = [...defined].filter(([id, status]) => status === 'covered' && !used.has(id)).map(([id]) => id)
    expect(untested, `no test carries: ${untested.join(', ')}`).toEqual([])
  })

  it('every "planned" requirement names the issue that delivers it', () => {
    const noIssue = [...defined].filter(([, status]) => status.startsWith('planned') && !/#\d+/.test(status)).map(([id]) => id)
    expect(noIssue).toEqual([])
  })
})
