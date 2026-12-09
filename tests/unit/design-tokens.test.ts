// VIS-03: every colour of the app comes from the design tokens, and the token pairs the UI uses are readable.
// Why a test: Detail kept a green from the old lime palette and the PIN screen kept the old red after the Ion
// Violet redesign (#76), the same kind of drift as journal 3.3. tokens.css also claimed a contrast script that
// did not exist. Both are checked here, from the files themselves.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '../../apps/web/src')
const TOKENS = join(SRC, 'styles/tokens.css')

/** A colour written as a literal: hex, rgb()/rgba(), hsl()/hsla(). */
const LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\([^)]*\)/g
/** Neutral black and white (shadows, sheens, mask fills) belong to no palette, so they may stay inline. */
const NEUTRAL = /^(?:#000(?:000)?|#fff(?:fff)?|rgba?\(\s*(?:0[\s,]+0[\s,]+0|255[\s,]+255[\s,]+255)\b[^)]*\))$/i

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.(css|tsx?)$/.test(e.name) ? [join(dir, e.name)] : [],
  )
}

/** Every palette colour written as a literal in `text`, with its line number. */
function paletteLiterals(text: string): { line: number; literal: string }[] {
  return text.split('\n').flatMap((content, i) =>
    [...content.matchAll(LITERAL)].map((m) => m[0]).filter((l) => !NEUTRAL.test(l)).map((literal) => ({ line: i + 1, literal })),
  )
}

function tokens(): Map<string, string> {
  const map = new Map<string, string>()
  for (const [, name, value] of readFileSync(TOKENS, 'utf8').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) map.set(name, value.trim())
  return map
}

function resolve(map: Map<string, string>, name: string, seen: string[] = []): string {
  const value = map.get(name)
  if (value === undefined) throw new Error(`unknown token ${name}`)
  const alias = /^var\((--[\w-]+)\)$/.exec(value)
  if (!alias) return value
  if (seen.includes(name)) throw new Error(`alias loop at ${name}`)
  return resolve(map, alias[1], [...seen, name])
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) throw new Error(`not an opaque #rrggbb colour: ${hex}`)
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG 2.x contrast ratio. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('design tokens (VIS-03)', () => {
  it('no palette colour is written outside tokens.css (VIS-03)', () => {
    const all = files(SRC)
    // the scan must really see the app, and the detector must really detect: tokens.css itself is full of literals
    expect(all.length, 'source files scanned').toBeGreaterThan(20)
    expect(paletteLiterals(readFileSync(TOKENS, 'utf8')).length, 'the detector finds the palette in tokens.css').toBeGreaterThan(10)
    expect(paletteLiterals('border: 1px dashed #3a414d; box-shadow: 0 1px 0 rgb(168 139 255 / 0.12), 0 8px 32px rgb(0 0 0 / 0.6);')).toEqual([
      { line: 1, literal: '#3a414d' },
      { line: 1, literal: 'rgb(168 139 255 / 0.12)' },
    ])

    const found = all
      .filter((f) => f !== TOKENS)
      .flatMap((f) => paletteLiterals(readFileSync(f, 'utf8')).map(({ line, literal }) => `${relative(SRC, f)}:${line} ${literal}`))
    expect(found, 'use a token from styles/tokens.css (translucent: color-mix(in srgb, var(--token) N%, transparent))').toEqual([])
  })

  it('every text token is readable on every surface it can sit on, and UI-state outlines reach 3:1 (VIS-03)', () => {
    const map = tokens()
    const c = (fg: string, bg: string) => Math.round(contrast(resolve(map, fg), resolve(map, bg)) * 100) / 100
    // the WCAG formula itself: black on white is 21:1, a colour on itself 1:1
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrast('#a88bff', '#a88bff')).toBe(1)

    const TEXT = ['--text-high', '--on-surface', '--on-surface-variant', '--muted', '--violet', '--mint', '--negative', '--warning']
    // --surface-highest is for borders and gradients, never under text
    const SURFACES = ['--surface-lowest', '--surface', '--surface-low', '--surface-mid', '--surface-high']
    const low: string[] = []
    for (const fg of TEXT) for (const bg of SURFACES) if (c(fg, bg) < 4.5) low.push(`${fg} on ${bg}: ${c(fg, bg)}:1`)
    for (const [fg, bg] of [
      ['--on-violet', '--violet'],
      ['--negative', '--negative-bg'],
      ['--mint', '--mint-bg'],
      ['--warning', '--warning-bg'],
    ])
      if (c(fg, bg) < 4.5) low.push(`${fg} on ${bg}: ${c(fg, bg)}:1`)
    // WCAG 1.4.11: the empty PIN dot is a UI state and needs 3:1 against what it sits on
    for (const bg of ['--surface-lowest', '--surface', '--surface-low']) if (c('--outline', bg) < 3) low.push(`--outline on ${bg}: ${c('--outline', bg)}:1`)
    expect(low).toEqual([])
  })
})
