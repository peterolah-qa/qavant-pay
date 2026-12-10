// API-08: the pure parts of the sandbox-creation limit (#77): who is "one client", the CI token, the window.
import { describe, expect, it } from 'vitest'
import { ciTokenDiagnosis, clientKey, fingerprint, hashClient, isCiToken, retryAfterSeconds, windowStart } from '../../api/lib/rate-limit.ts'

describe('client key (API-08)', () => {
  it('IPv4 is the address itself; IPv6 is its /64 – one attacker owns a whole /64 (API-08)', () => {
    expect(clientKey('203.0.113.7')).toBe('v4:203.0.113.7')
    expect(clientKey('2001:db8:aaaa:bbbb:1:2:3:4')).toBe('v6:2001:db8:aaaa:bbbb')
    // every address of the same /64 is the same client …
    expect(clientKey('2001:db8:aaaa:bbbb:ffff:ffff:ffff:ffff')).toBe(clientKey('2001:db8:aaaa:bbbb::1'))
    // … the next /64 is not
    expect(clientKey('2001:db8:aaaa:bbbc::1')).not.toBe(clientKey('2001:db8:aaaa:bbbb::1'))
  })

  it('normalises: zero compression, leading zeros, case, IPv4-mapped IPv6; garbage is no client (API-08)', () => {
    expect(clientKey('2001:DB8:0:0::1')).toBe('v6:2001:db8:0:0')
    expect(clientKey('2001:0db8:0000:0000:0000:0000:0000:0001')).toBe('v6:2001:db8:0:0')
    expect(clientKey('::ffff:203.0.113.7')).toBe('v4:203.0.113.7')
    expect(clientKey('::1')).toBe('v6:0:0:0:0')
    for (const bad of [null, undefined, '', 'unknown', '999.1.1.1', '1.2.3', '1:2:3:4:5:6:7:8:9', '2001:db8::1::2', '<script>'])
      expect(clientKey(bad), String(bad)).toBeNull()
  })

  it('the stored key is a keyed hash: 64 hex, stable, different per secret, never the address (API-08)', () => {
    const a = hashClient('v4:203.0.113.7', 'secret-a')
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(hashClient('v4:203.0.113.7', 'secret-a')).toBe(a)
    expect(hashClient('v4:203.0.113.7', 'secret-b')).not.toBe(a)
    expect(hashClient('v4:203.0.113.8', 'secret-a')).not.toBe(a)
    expect(a).not.toContain('203')
  })
})

describe('CI token (API-08)', () => {
  it('exempts only an exact match with a configured token (API-08)', () => {
    const token = 'c1-token-0123456789abcdef0123456789abcdef'
    expect(isCiToken(token, token)).toBe(true)
    expect(isCiToken(token.slice(0, -1) + 'x', token)).toBe(false)
    expect(isCiToken(token + 'x', token)).toBe(false) // different length must not throw, and not pass
    expect(isCiToken('', token)).toBe(false)
    expect(isCiToken(null, token)).toBe(false)
    // an unset server token never matches – not even a missing header (undefined === undefined)
    expect(isCiToken(null, undefined)).toBe(false)
    expect(isCiToken('', '')).toBe(false)
    expect(isCiToken('short', 'short')).toBe(false) // a token shorter than 32 characters is not a secret
    // a newline from a paste or a pipe on either side is not a different token
    expect(isCiToken(`${token}\n`, token)).toBe(true)
    expect(isCiToken(token, `${token}\n`)).toBe(true)
    expect(isCiToken(' \n', ' \n')).toBe(false)
  })
})

describe('CI token diagnosis (API-08)', () => {
  it('names why a sent token was not accepted, with fingerprints only – never the token (API-08)', () => {
    const token = 'c1-token-0123456789abcdef0123456789abcdef'
    const other = 'c1-token-0123456789abcdef0123456789abcdeX'
    expect(ciTokenDiagnosis(null, token)).toBeNull() // a normal visitor sent none: nothing to say
    expect(ciTokenDiagnosis(token, undefined)).toBe('server-has-no-token')
    expect(ciTokenDiagnosis(token, 'short')).toBe('server-token-too-short; length=5')
    expect(ciTokenDiagnosis(`${token}\n`, token)).toBe('ok')
    const mismatch = ciTokenDiagnosis(other, token)!
    expect(mismatch).toBe(`mismatch; sent=${fingerprint(other)}; server=${fingerprint(token)}`)
    expect(fingerprint(token)).toMatch(/^[0-9a-f]{8}$/)
    expect(mismatch).not.toContain(token.slice(9))
    expect(mismatch).not.toContain(other.slice(9))
  })
})

describe('window (API-08)', () => {
  it('a fixed hour window; Retry-After is the time to the next one, never 0 (API-08)', () => {
    const now = new Date('2026-12-09T15:42:10.300Z')
    expect(windowStart(now).toISOString()).toBe('2026-12-09T15:00:00.000Z')
    expect(retryAfterSeconds(now)).toBe(1070) // 17 min 49.7 s → rounded up
    expect(retryAfterSeconds(new Date('2026-12-09T15:00:00.000Z'))).toBe(3600)
    expect(retryAfterSeconds(new Date('2026-12-09T15:59:59.999Z'))).toBe(1)
  })
})
