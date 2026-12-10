// #77: who counts as "one client" for the sandbox-creation limit, and the pieces of the limit that need no
// database. The limit itself is one SQL statement in store.ts (create), so it costs no extra round trip.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

/** New sandboxes per client per hour. Peter's decision (qa-trace V1-77, Q4): 1. */
export const DEFAULT_LIMIT_PER_HOUR = 1
/** Live sandboxes at most (API-09): the free database stays bounded whatever the number of clients. */
export const DEFAULT_MAX_LIVE = 5000
/** Header the CI sends with its token; the token itself lives only in GitHub secrets and Netlify env. */
export const CI_TOKEN_HEADER = 'x-qp-ci-token'
/** Internal header the router sets from the platform's client address (context.ip); never trusted from outside. */
export const CLIENT_IP_HEADER = 'x-qp-client-ip'

const WINDOW_MS = 60 * 60 * 1000

export function limits(): { perHour: number; maxLive: number } {
  const number = (raw: string | undefined, fallback: number) => {
    const n = Number(raw)
    return raw !== undefined && raw !== '' && Number.isInteger(n) && n >= 0 ? n : fallback
  }
  return {
    perHour: number(process.env.QP_SANDBOX_LIMIT_PER_HOUR, DEFAULT_LIMIT_PER_HOUR),
    maxLive: number(process.env.QP_SANDBOX_MAX_LIVE, DEFAULT_MAX_LIVE),
  }
}

/** Start of the fixed one-hour window `now` falls into. */
export function windowStart(now: Date): Date {
  return new Date(Math.floor(now.getTime() / WINDOW_MS) * WINDOW_MS)
}

/** Seconds until the next window opens, rounded up, at least 1. */
export function retryAfterSeconds(now: Date): number {
  return Math.max(1, Math.ceil((windowStart(now).getTime() + WINDOW_MS - now.getTime()) / 1000))
}

const V4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/

function ipv6Groups(ip: string): number[] | null {
  if (!/^[0-9a-f:]+$/i.test(ip) || ip.split('::').length > 2) return null
  const [head, tail] = ip.includes('::') ? ip.split('::') : [ip, null]
  const parse = (part: string) => (part === '' ? [] : part.split(':'))
  const left = parse(head)
  const right = tail === null ? [] : parse(tail)
  const missing = 8 - left.length - right.length
  if (tail === null ? left.length !== 8 : missing < 1) return null
  const groups = [...left, ...Array(tail === null ? 0 : missing).fill('0'), ...right]
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null
  return groups.map((g) => parseInt(g, 16))
}

/**
 * The client a creation is counted against: an IPv4 address, or the /64 network of an IPv6 address
 * (one subscriber owns a whole /64, so counting single IPv6 addresses would be no limit). null = unknown.
 */
export function clientKey(ip: string | null | undefined): string | null {
  const raw = ip?.trim().toLowerCase()
  if (!raw) return null
  if (V4.test(raw)) return `v4:${raw}`
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(raw)
  if (mapped) return V4.test(mapped[1]) ? `v4:${mapped[1]}` : null
  const groups = ipv6Groups(raw)
  return groups ? `v6:${groups.slice(0, 4).map((g) => g.toString(16)).join(':')}` : null
}

/** Stored instead of the address: an HMAC, so the table holds no personal data and cannot be reversed by brute force. */
export function hashClient(key: string, secret: string): string {
  return createHmac('sha256', secret).update(key).digest('hex')
}

/**
 * The HMAC key, derived from DATABASE_URL (a secret the function already has; no new one to manage).
 * Domain-separated, so it is not the connection string itself. Without a database (tests, local) a fixed key.
 */
export function clientHashSecret(): string {
  const url = process.env.DATABASE_URL
  return url ? createHash('sha256').update(`qavant-pay/rate-limit/v1\0${url}`).digest('hex') : 'local-without-database'
}

/** The bucket a request is counted in; an unknown address is one shared, strict bucket – never a free pass. */
export function bucketOf(ip: string | null | undefined): string {
  return hashClient(clientKey(ip) ?? 'unknown', clientHashSecret())
}

/** First 8 hex of SHA-256: enough to tell two tokens apart, nothing to rebuild one from (a 256-bit random value). */
export function fingerprint(token: string): string {
  return createHash('sha256').update(token.trim()).digest('hex').slice(0, 8)
}

/**
 * Why a request that SENT a CI token was not exempt – for the CI preflight, so a configuration problem is named
 * instead of guessed (journal 6.18). Never the token; only fingerprints. null when no token was sent.
 */
export function ciTokenDiagnosis(sent: string | null | undefined, configured: string | undefined): string | null {
  const got = sent?.trim()
  if (!got) return null
  const want = configured?.trim()
  if (!want) return 'server-has-no-token'
  if (want.length < 32) return `server-token-too-short; length=${want.length}`
  return isCiToken(got, want) ? 'ok' : `mismatch; sent=${fingerprint(got)}; server=${fingerprint(want)}`
}

/**
 * True only for a configured token of at least 32 characters, compared in constant time. Surrounding
 * whitespace is ignored on both sides: a token pasted into a settings page or piped into `gh secret set`
 * easily gains a newline, and a hex token never contains one.
 */
export function isCiToken(sent: string | null | undefined, configured: string | undefined): boolean {
  const want = configured?.trim()
  const got = sent?.trim()
  if (!want || want.length < 32 || !got) return false
  const a = Buffer.from(got)
  const b = Buffer.from(want)
  return a.length === b.length && timingSafeEqual(a, b)
}
