import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  balanceTrend,
  channelOf,
  localDay,
  seedSandbox,
  startOfLocalDay,
  statusOf,
  trendWindowStart,
  type Transaction,
} from '@qavant-pay/core'

const tx = (amountCents: number, bookedAt: string, type: Transaction['type'] = 'spending', category = 'Groceries'): Transaction => ({
  id: `tx_00000000_${Math.random()}`,
  name: 'x',
  type,
  category,
  amountCents,
  bookedAt,
  status: 'COMPLETED',
})

describe('balanceTrend – S1 (DASH-03)', () => {
  const now = new Date('2026-12-08T10:00:00Z')

  it('positive: 1 000.00 → 1 100.00 is +10.0 %', () => {
    expect(balanceTrend(110_000, [tx(10_000, '2026-12-01T10:00:00Z', 'income', 'Salary')], now).percent).toBe(10)
  })
  it('negative: 1 000.00 → 900.00 is −10.0 %', () => {
    expect(balanceTrend(90_000, [tx(-10_000, '2026-12-01T10:00:00Z')], now).percent).toBe(-10)
  })
  it('no movement is 0, never −0', () => {
    expect(Object.is(balanceTrend(50_000, [], now).percent, 0)).toBe(true)
  })
  it('one decimal, rounded half away from zero (+12.25 → +12.3, −12.25 → −12.3)', () => {
    expect(balanceTrend(112_250, [tx(12_250, '2026-12-01T10:00:00Z', 'income', 'Salary')], now).percent).toBe(12.3)
    expect(balanceTrend(87_750, [tx(-12_250, '2026-12-01T10:00:00Z')], now).percent).toBe(-12.3)
  })
  it.each([
    ['zero', 0],
    ['negative', -5_000],
  ])('no base to compare (start balance %s) → percent null, shown as "—"', (_label, start) => {
    const trend = balanceTrend(start + 20_000, [tx(20_000, '2026-12-01T10:00:00Z', 'income', 'Salary')], now)
    expect(trend.startCents).toBe(start)
    expect(trend.percent).toBeNull()
  })
  it('the seeded sandbox: +86.6 % over 30 days (the real number, not the design\'s "+8.4 %")', () => {
    const sandbox = seedSandbox('6282f31c-0c2a-470c-b488-b42e84ba2d7b', now, '0f1e2d3c')
    const trend = balanceTrend(sandbox.account.balanceCents, sandbox.transactions, now)
    expect(trend).toEqual({ windowDays: 30, startCents: 229_364, percent: 86.6 })
  })
})

describe('trend window – S2, Europe/Bratislava calendar days (DASH-03)', () => {
  it.each([
    // [now, window start] – 00:00 bank time, 30 calendar days before today (bank time)
    ['2026-12-08T10:00:00Z', '2026-11-07T23:00:00Z'], // winter: CET = UTC+1
    ['2026-07-31T21:59:00Z', '2026-06-30T22:00:00Z'], // summer, still 31 Jul in Bratislava
    ['2026-07-31T22:00:00Z', '2026-07-01T22:00:00Z'], // 00:00 on 1 Aug in Bratislava → new day
    ['2026-11-20T12:00:00Z', '2026-10-20T22:00:00Z'], // window starts before the October DST change
    ['2026-04-20T12:00:00Z', '2026-03-20T23:00:00Z'], // window starts before the March DST change
  ])('now %s → window starts %s', (now, start) => {
    expect(trendWindowStart(new Date(now)).toISOString()).toBe(new Date(start).toISOString())
  })

  it.each([
    ['2026-03-29', '2026-03-28T23:00:00Z'], // the day clocks go forward: midnight is still CET
    ['2026-10-25', '2026-10-24T22:00:00Z'], // the day clocks go back: midnight is still CEST
    ['2026-03-30', '2026-03-29T22:00:00Z'],
    ['2026-10-26', '2026-10-25T23:00:00Z'],
  ])('00:00 on %s in Bratislava is %s', (day, instant) => {
    expect(startOfLocalDay(day).toISOString()).toBe(new Date(instant).toISOString())
  })

  it('a transaction at 00:00:00 bank time on the first day counts, one millisecond earlier does not', () => {
    const now = new Date('2026-12-08T10:00:00Z')
    const start = trendWindowStart(now).getTime()
    const at = (ms: number) => balanceTrend(100_000, [tx(10_000, new Date(ms).toISOString(), 'income', 'Salary')], now).startCents
    expect(at(start)).toBe(90_000)
    expect(at(start - 1)).toBe(100_000)
  })
})

/** Independent oracle: exact integer arithmetic, rounding half away from zero to tenths of a percent. */
function exactPercent(balance: number, start: number): number {
  const num = BigInt(balance - start) * 1000n
  const den = BigInt(start)
  const abs = num < 0n ? -num : num
  const tenths = (2n * abs + den) / (2n * den) // floor((|num| / den) + 0.5)
  const signed = num < 0n ? -tenths : tenths
  return Number(signed) / 10 + 0
}

describe('trend – S3, property-based (DASH-03)', () => {
  const now = new Date('2026-12-08T10:00:00Z')
  const nowMs = now.getTime()
  const DAY = 86_400_000
  const anyTx = fc.record({
    amountCents: fc.integer({ min: -500_000, max: 500_000 }).filter((a) => a !== 0),
    ageMs: fc.integer({ min: 0, max: 60 * DAY }),
  })

  it('start balance = balance − the sum of exactly the transactions inside the window', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000_000 }), fc.array(anyTx, { maxLength: 40 }), (balance, list) => {
        const transactions = list.map((t) => tx(t.amountCents, new Date(nowMs - t.ageMs).toISOString()))
        const from = trendWindowStart(now).getTime()
        const expected = balance - list.filter((t) => nowMs - t.ageMs >= from).reduce((s, t) => s + t.amountCents, 0)
        const trend = balanceTrend(balance, transactions, now)
        expect(trend.startCents).toBe(expected)
        if (expected <= 0) expect(trend.percent).toBeNull()
        else expect(trend.percent).toBe(exactPercent(balance, expected))
      }),
      { numRuns: 2000 },
    )
  }, 30_000) // 2000 runs; ~1 s plain, 5× slower under mutation instrumentation (W4)

  it('every bank-time calendar day: the window starts at a local midnight exactly 30 days before today', () => {
    fc.assert(
      fc.property(fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2028, 11, 31) }), (ms) => {
        const now = new Date(ms)
        const start = trendWindowStart(now)
        expect(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bratislava', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(start)).toBe('00:00')
        const days = (Date.parse(localDay(now)) - Date.parse(localDay(start))) / 86_400_000
        expect(days).toBe(30)
      }),
      { numRuns: 2000 },
    )
  }, 30_000) // 2000 runs; ~1 s plain, 5× slower under mutation instrumentation (W4)
})

describe('channel and status – S5 (DASH-04)', () => {
  const seed = seedSandbox('6282f31c-0c2a-470c-b488-b42e84ba2d7b', new Date('2026-12-08T10:00:00Z'), '0f1e2d3c').transactions
  const label = (name: string) => {
    const t = seed.find((x) => x.name === name)!
    return `${channelOf(t)} ${statusOf(t)}`
  }

  it.each([
    ['Lidl', 'POS Completed'],
    ['Martin K.', 'P2P Settled'],
    ['Bistro Kaviareň', 'TAP Completed'],
    ['Spotify', 'AUTO Recurring'],
    ['Qavant s.r.o.', 'SEPA Settled'],
    ['Orange SK', 'AUTO Recurring'],
    ['Bolt', 'TAP Completed'],
    ['Demo Corp', 'SEPA Settled'],
  ])('%s → %s', (name, expected) => {
    expect(label(name)).toBe(expected)
  })

  it('an outgoing transfer is P2P, Completed', () => {
    const out = { type: 'spending' as const, category: 'Transfer out' }
    expect(`${channelOf(out)} ${statusOf(out)}`).toBe('P2P Completed')
  })

  it('an unknown spending category falls back to POS, never throws', () => {
    expect(channelOf({ type: 'spending', category: 'Something new' })).toBe('POS')
  })
})
