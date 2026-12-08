// Public identifiers derived from the sandbox id – which IS the session secret (the qp_session cookie).
// Anything a visitor can see (transaction ids in URLs, the operational id on Home) must never contain
// part of it. A one-way hash with a purpose label gives stable ids per sandbox that reveal nothing,
// and different purposes give unrelated values. (#83, docs/qa-trace/R1-home-dashboard.md F1)
import { createHash } from 'node:crypto'

const digest = (purpose: string, sandboxId: string) =>
  createHash('sha256').update(`qavant-pay:${purpose}:${sandboxId}`).digest('hex')

/** 8 hex characters used in every transaction id of a sandbox: tx_<prefix>_01. */
export const transactionIdPrefix = (sandboxId: string): string => digest('transaction-id', sandboxId).slice(0, 8)

/** DASH-05: the operational ID shown on Home, e.g. "QP-9F4A-21C7". Unrelated to the transaction prefix. */
export const operationalId = (sandboxId: string): string => {
  const hex = digest('operational-id', sandboxId).slice(0, 8).toUpperCase()
  return `QP-${hex.slice(0, 4)}-${hex.slice(4)}`
}
