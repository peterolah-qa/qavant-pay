export const LABEL: string
export const TITLE: string
export type NightlyAction = { kind: 'create' } | { kind: 'comment'; issue: number } | { kind: 'close'; issue: number } | { kind: 'none' }
export function withTriage(text: string, triage: string | null, limit?: number): string
export function nightlyAction(state: { outcome: string; openIssue: { number: number } | null }): NightlyAction
