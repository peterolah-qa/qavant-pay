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

  // the last two end in 8 valid hex characters: a prefix cut out of something longer must not pass (#83, W4)
  it.each(['', '0F1E2D3C', '0f1e2d3', 'xyzxyzxy', '6282f31c-0c2a', 'a0f1e2d3c', 'tx_0f1e2d3c'])('rejects an invalid prefix %j', (prefix) => {
    expect(() => seedSandbox(ID, NOW, prefix)).toThrow(/8 lowercase hex/)
  })

  // Found by mutation testing (W4, journal 6.12): "newest first, all in the past" also held when every
  // transaction was booked within the same second. The trend (30 days) and paging need a real spread.
  it('the demo history spans the last three weeks: newest within the hour, oldest inside the 30-day trend window (DASH-03)', () => {
    const ageDays = sandbox.transactions.map((t) => (NOW.getTime() - Date.parse(t.bookedAt)) / 86_400_000)
    expect(Math.min(...ageDays)).toBeLessThan(1 / 24)
    expect(Math.max(...ageDays)).toBeGreaterThan(14)
    expect(Math.max(...ageDays)).toBeLessThan(30)
  })

  // The demo content is a product decision, not filler: the live tests search for these names, the README
  // shows them, and every channel tag on Home comes from one of these rows. Mutation testing (W4) showed that
  // seven of the labels could change without any test noticing.
  it('the demo content is exactly these 12 transactions, newest first (DASH-01)', () => {
    expect(sandbox.transactions.map((t) => [t.name, t.type, t.category, t.amountCents])).toEqual([
      ['Lidl', 'spending', 'Groceries', -3890],
      ['Martin K.', 'income', 'Transfer in', 12000],
      ['Bistro Kaviareň', 'spending', 'Food', -460],
      ['Spotify', 'bills', 'Subscription', -1099],
      ['Qavant s.r.o.', 'income', 'Invoice payment', 20240],
      ['Orange SK', 'bills', 'Mobile', -1900],
      ['Tesco', 'spending', 'Groceries', -5214],
      ['Demo Corp', 'income', 'Salary', 185000],
      ['ZSE Energia', 'bills', 'Electricity', -6400],
      ['Bolt', 'spending', 'Transport', -890],
      ['Jana N.', 'income', 'Transfer in', 2500],
      ['Netflix', 'bills', 'Subscription', -1199],
    ])
  })

  it('the account has a holder for Home and is in EUR (DASH-01)', () => {
    expect(sandbox.account.holder.length).toBeGreaterThan(0)
    expect(sandbox.account.currency).toBe('EUR')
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
