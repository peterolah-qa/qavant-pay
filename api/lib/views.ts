// Response shapes shared by several routes – one definition, so /api/account, /api/dashboard,
// /api/session and the PIN response can never drift apart.
import { balanceTrend, maskIban, type Sandbox, type Transaction, type Trend } from '@qavant-pay/core'
import { operationalId } from './public-id.ts'

export const RECENT_COUNT = 4

export type AccountView = { holder: string; ibanMasked: string; balanceCents: number; currency: 'EUR' }
export type DashboardView = { account: AccountView; recent: Transaction[]; operationalId: string; trend: Trend }

export function accountView(sandbox: Sandbox): AccountView {
  const { holder, iban, balanceCents, currency } = sandbox.account
  return { holder, ibanMasked: maskIban(iban), balanceCents, currency }
}

/**
 * Everything the dashboard shows – sent with the PIN answer, so the dashboard needs no extra request (DASH-06).
 * The trend is computed from the transactions already loaded for the sandbox: no extra SQL round trip.
 */
export function dashboardView(sandbox: Sandbox, now = new Date()): DashboardView {
  return {
    account: accountView(sandbox),
    recent: sandbox.transactions.slice(0, RECENT_COUNT),
    operationalId: operationalId(sandbox.id),
    trend: balanceTrend(sandbox.account.balanceCents, sandbox.transactions, now),
  }
}
