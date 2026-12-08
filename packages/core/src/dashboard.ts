// What Home shows besides the account: the 30-day trend, and how each transaction is labelled.
// Pure functions, shared by the server (api/lib/views.ts) and the mocked bank in E2E, so they cannot drift.
// Requirements: DASH-03 (trend), DASH-04 (channel tag and status). Trace: docs/qa-trace/R1-home-dashboard.md
import type { Cents } from './money.ts'
import type { Transaction } from './seed.ts'
import { BANK_TIME_ZONE, TRANSFER_OUT_CATEGORY, localDay } from './transfer.ts'

export const TREND_WINDOW_DAYS = 30

export type Trend = {
  windowDays: number
  /** balance at the start of the window = balance now − everything booked inside the window */
  startCents: Cents
  /** change in percent, one decimal, rounded half away from zero; null when there is no base to compare (start ≤ 0) */
  percent: number | null
}

/** Offset of a time zone from UTC at an instant, in ms (positive east of Greenwich). */
function zoneOffsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant))
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value)
  // `instant` is always a whole second here (UTC midnight, minus whole-second offsets), so no flooring is needed (W4)
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - instant
}

/** The instant of 00:00 on a calendar day ("2026-10-25") in a time zone – correct on DST change days too. */
export function startOfLocalDay(day: string, timeZone = BANK_TIME_ZONE): Date {
  const [y, m, d] = day.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d)
  let instant = guess - zoneOffsetMs(guess, timeZone)
  instant = guess - zoneOffsetMs(instant, timeZone) // second pass: the offset at midnight itself
  return new Date(instant)
}

/** Start of the trend window: 00:00 bank time, `days` calendar days before today (bank time). */
export function trendWindowStart(now: Date, days = TREND_WINDOW_DAYS, timeZone = BANK_TIME_ZONE): Date {
  const [y, m, d] = localDay(now, timeZone).split('-').map(Number)
  const day = new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10)
  return startOfLocalDay(day, timeZone)
}

/** DASH-03: the real change of the balance over the window, from the transactions – never a made-up number. */
export function balanceTrend(balanceCents: Cents, transactions: Transaction[], now: Date, days = TREND_WINDOW_DAYS): Trend {
  const from = trendWindowStart(now, days).getTime()
  const inWindow = transactions.filter((t) => Date.parse(t.bookedAt) >= from).reduce((sum, t) => sum + t.amountCents, 0)
  const startCents = balanceCents - inWindow
  if (startCents <= 0) return { windowDays: days, startCents, percent: null }
  const tenths = ((balanceCents - startCents) * 1000) / startCents
  const rounded = Math.sign(tenths) * Math.round(Math.abs(tenths)) // half away from zero: −12.25 → −12.3
  return { windowDays: days, startCents, percent: rounded / 10 + 0 } // + 0 turns −0 into 0
}

export type Channel = 'POS' | 'TAP' | 'P2P' | 'SEPA' | 'AUTO'
export type StatusLabel = 'Completed' | 'Settled' | 'Recurring'

const CONTACTLESS = new Set(['Food', 'Transport'])
const PERSON_TO_PERSON = new Set(['Transfer in', TRANSFER_OUT_CATEGORY])

/** DASH-04: how the payment happened. Derived from type and category, so old sandboxes need no migration. */
export function channelOf(t: Pick<Transaction, 'type' | 'category'>): Channel {
  if (t.type === 'bills') return 'AUTO'
  if (PERSON_TO_PERSON.has(t.category)) return 'P2P'
  if (t.type === 'income') return 'SEPA'
  return CONTACTLESS.has(t.category) ? 'TAP' : 'POS'
}

/** DASH-04: the status shown under the amount. */
export function statusOf(t: Pick<Transaction, 'type'>): StatusLabel {
  if (t.type === 'bills') return 'Recurring'
  return t.type === 'income' ? 'Settled' : 'Completed'
}
