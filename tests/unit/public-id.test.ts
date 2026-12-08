import { describe, expect, it } from 'vitest'
import { transactionIdPrefix } from '../../api/lib/public-id.ts'
import { LEAK_RUN, sharedRun } from '../support/secret-leak.ts'

describe('transactionIdPrefix (#83)', () => {
  const id = '6282f31c-0c2a-470c-b488-b42e84ba2d7b'

  it('is 8 lowercase hex characters and the same for the same sandbox', () => {
    expect(transactionIdPrefix(id)).toMatch(/^[0-9a-f]{8}$/)
    expect(transactionIdPrefix(id)).toBe(transactionIdPrefix(id))
  })

  it('is not the beginning of the sandbox id (the old leak)', () => {
    expect(transactionIdPrefix(id)).not.toBe('6282f31c')
  })

  it(`shares no run of ${LEAK_RUN} hex characters with the secret, and differs between sandboxes – 2 000 random sandboxes`, () => {
    const seen = new Set<string>()
    for (let i = 0; i < 2000; i++) {
      const secret = crypto.randomUUID()
      const prefix = transactionIdPrefix(secret)
      expect(sharedRun(prefix, secret), `prefix ${prefix} vs ${secret}`).toBeNull()
      seen.add(prefix)
    }
    expect(seen.size).toBeGreaterThan(1990) // 32 bits: a handful of collisions at most, never "all the same"
  })
})

describe('sharedRun (the test helper itself)', () => {
  it('finds the old leak and ignores dashes and case', () => {
    expect(sharedRun('tx_6282F31C_01', '6282f31c-0c2a-470c-b488-b42e84ba2d7b')).toBe('6282f3')
  })
  it('returns null when nothing is shared', () => {
    expect(sharedRun('tx_aaaaaaaa_01', '6282f31c-0c2a-470c-b488-b42e84ba2d7b')).toBeNull()
  })
})
