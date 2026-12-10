// API-05 (#37): the security headers every page and file gets, read from netlify.toml – the file Netlify serves
// them from and `vite preview` copies them from. What a server really sends is tests/e2e/security-headers.spec.ts.
import { describe, expect, it } from 'vitest'
import { headerRules, headersFor } from '../../scripts/netlify-headers.mjs'
import { isNetlifyViolation } from '../e2e/support/netlify.ts'

const TOML = new URL('../../netlify.toml', import.meta.url).pathname
const directives = (csp: string) =>
  new Map(
    csp
      .split(';')
      .map((d) => d.trim().split(/\s+/))
      .filter((d) => d[0])
      .map(([name, ...sources]) => [name, sources] as const),
  )

describe('security headers (API-05)', () => {
  it('the reader sees every rule of netlify.toml, and a broken line is an error, not a missing header (API-05)', () => {
    // the control: the reader must find the rules that are there
    expect(headerRules(TOML).map((r) => r.for)).toEqual(['/assets/*', '/*'])
    expect(() => headersFor(TOML, '/nothing')).toThrow(/no \[\[headers\]\] rule/)
  })

  it('the CSP allows our own origin only: no third party, no inline code, no eval, no framing (API-05)', () => {
    const csp = headersFor(TOML, '/*')['Content-Security-Policy']
    expect(csp, 'a Content-Security-Policy for every page').toBeTruthy()
    const d = directives(csp)
    expect(d.get('default-src')).toEqual(["'none'"])
    for (const name of ['script-src', 'style-src', 'img-src', 'font-src', 'connect-src', 'manifest-src', 'form-action'])
      expect(d.get(name), name).toEqual(["'self'"])
    for (const name of ['base-uri', 'frame-ancestors', 'object-src']) expect(d.get(name), name).toEqual(["'none'"])
    // nothing anywhere that opens the door again
    const every = [...d.values()].flat()
    expect(every.filter((s) => !["'self'", "'none'"].includes(s)), 'only self or none').toEqual([])
    expect(csp).not.toMatch(/unsafe-|\*|https?:|data:|blob:|upgrade-insecure-requests/)
  })

  it('HSTS for a year with subdomains, no preload; the rest of the hardening headers (API-05)', () => {
    const h = headersFor(TOML, '/*')
    expect(h['Strict-Transport-Security']).toBe('max-age=31536000; includeSubDomains')
    expect(h['X-Content-Type-Options']).toBe('nosniff')
    expect(h['X-Frame-Options']).toBe('DENY')
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
    expect(h['Cross-Origin-Opener-Policy']).toBe('same-origin')
    expect(h['Cross-Origin-Resource-Policy']).toBe('same-origin')
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment']) expect(h['Permissions-Policy']).toContain(`${feature}=()`)
  })

  it("the E2E guard forgives Netlify's preview tooling only, never a violation of our own (API-05)", () => {
    const host = 'deploy-preview-105--qavant-pay.netlify.app'
    const app = `https://${host}`
    // Netlify's: its drawer iframe, and an inline style its injected script adds
    expect(isNetlifyViolation({ blockedURI: 'https://app.netlify.com/drawer', sourceFile: '' }, host)).toBe(true)
    expect(isNetlifyViolation({ blockedURI: 'inline', sourceFile: `${app}/.netlify/scripts/cdp` }, host)).toBe(true)
    // ours: an inline style from our bundle, a third-party image, our own host, a look-alike path elsewhere
    expect(isNetlifyViolation({ blockedURI: 'inline', sourceFile: `${app}/assets/index-Al1szD1B.js` }, host)).toBe(false)
    expect(isNetlifyViolation({ blockedURI: 'https://third-party.invalid/pixel.png', sourceFile: '' }, host)).toBe(false)
    expect(isNetlifyViolation({ blockedURI: `${app}/x.png`, sourceFile: '' }, host)).toBe(false)
    expect(isNetlifyViolation({ blockedURI: 'inline', sourceFile: 'https://evil.example/.netlify/scripts/cdp' }, host)).toBe(false)
    expect(isNetlifyViolation({ blockedURI: 'eval', sourceFile: '' }, host)).toBe(false)
  })
})
