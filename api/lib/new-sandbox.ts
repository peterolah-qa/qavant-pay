import { seedSandbox, type Sandbox } from '@qavant-pay/core'
import { transactionIdPrefix } from './public-id.ts'

/** A fresh visitor sandbox: a random secret id, and public ids that are derived from it one way only. */
export function newSandbox(now: Date): Sandbox {
  const id = crypto.randomUUID()
  return seedSandbox(id, now, transactionIdPrefix(id))
}
