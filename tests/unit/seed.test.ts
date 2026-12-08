import { describe, expect, it } from 'vitest'
import { SEED_BALANCE_CENTS, maskIban, seedSandbox, validateIban } from '@qavant-pay/core'

const NOW = new Date('2026-10-03T12:00:00Z')
const ID = '6282f31c-0c2a-470c-b488-b42e84ba2d7b'
const PREFIX = '0f1e2d3c' // in production a hash of ID (api/lib/public-id.ts); here just test data

describe('seedSandbox', () => {
  const sandbox = seedSandbox(ID, NOW, PREFIX)

  it('starts with the demo balance, a valid IBAN and a fresh PIN state', () => {
    expect(sandbox.account.balanceCents).toBe(SEED_BALANCE_CENTS)
    expect(validateIban(sandbox.account.iban).valid).toBe(true)
    expect(sandbox.pin).toEqual({ failedAttempts: 0, lockedUntil: null })
    expect(sandbox.authenticated).toBe(false)
  })

  it('has 12 transactions, newest first, all in the past', () => {
    const times = sandbox.transactions.map((t) => Date.parse(t.bookedAt))
    expect(times).toHaveLength(12)
    expect(times).toEqual([...times].sort((a, b) => b - a))
    expect(Math.max(...times)).toBeLessThan(NOW.getTime())
  })

  it('amounts are integer cents and the sign matches the type', () => {
    for (const t of sandbox.transactions) {
      expect(Number.isInteger(t.amountCents)).toBe(true)
      expect(t.type === 'income' ? t.amountCents > 0 : t.amountCents < 0).toBe(true)
    }
  })

  it('transaction ids are unique and scoped to the sandbox (needed for IDOR tests)', () => {
    const ids = sandbox.transactions.map((t) => t.id)
    expect(new Set(ids).size).toBe(ids.length)
    const other = seedSandbox('11111111-1111-4111-8111-111111111111', NOW, 'a1b2c3d4')
    expect(other.transactions.map((t) => t.id)).not.toContain(ids[0])
  })

  it('uses the given public prefix for every transaction id, never the sandbox id (#83)', () => {
    for (const t of sandbox.transactions) expect(t.id).toMatch(/^tx_0f1e2d3c_\d{2}$/)
  })

  it.each(['', '0F1E2D3C', '0f1e2d3', 'xyzxyzxy', '6282f31c-0c2a'])('rejects an invalid prefix %j', (prefix) => {
    expect(() => seedSandbox(ID, NOW, prefix)).toThrow(/8 lowercase hex/)
  })

  it('is deterministic – same input, same sandbox', () => {
    expect(seedSandbox(ID, NOW, PREFIX)).toEqual(sandbox)
  })
})

describe('maskIban', () => {
  it('shows only the last 4 digits', () => {
    expect(maskIban('SK2575000000004017757541')).toBe('•••• 7541')
  })
})
