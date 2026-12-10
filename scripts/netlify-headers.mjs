// Reads the [[headers]] rules of netlify.toml (#37). One source for three readers: Netlify itself, `vite preview`
// in local test runs (apps/web/vite.config.ts) and the tests that check the policy. Only the subset of TOML this
// file uses: [[headers]] tables with `for = "…"` and a [headers.values] table of `Name = "value"` lines.
import { readFileSync } from 'node:fs'

/** @returns {{ for: string, values: Record<string, string> }[]} */
export function headerRules(tomlPath) {
  const rules = []
  let current = null
  let inValues = false
  for (const raw of readFileSync(tomlPath, 'utf8').split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    if (line.startsWith('[')) {
      if (line === '[[headers]]') rules.push((current = { for: '', values: {} }))
      else if (line !== '[headers.values]') current = null
      inValues = line === '[headers.values]' && current !== null
      continue
    }
    if (!current) continue
    const m = /^([A-Za-z0-9-]+)\s*=\s*"((?:[^"\\]|\\.)*)"\s*$/.exec(line)
    if (!m) throw new Error(`netlify.toml: cannot read the headers line: ${line}`)
    if (inValues) current.values[m[1]] = m[2]
    else if (m[1] === 'for') current.for = m[2]
  }
  return rules
}

/** The headers of the rule for exactly `pattern` (e.g. "/*"). */
export function headersFor(tomlPath, pattern) {
  const rule = headerRules(tomlPath).find((r) => r.for === pattern)
  if (!rule) throw new Error(`netlify.toml: no [[headers]] rule for "${pattern}"`)
  return rule.values
}
