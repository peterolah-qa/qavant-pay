import { channelOf, formatCents, statusOf, type Transaction, type Trend } from '@qavant-pay/core'
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { api, type Dashboard } from '../api/client.ts'
import { formatShortDateTime, signedCents } from '../format.ts'
import { useHiddenAmounts } from '../hooks/useHiddenAmounts.ts'
import { ArrowDownLeftIcon, EyeIcon, EyeOffIcon, SendIcon, SwapIcon, TrendIcon } from '../icons.tsx'
import { navigate } from '../router.ts'
import styles from './DashboardScreen.module.css'

type State = { kind: 'loading' } | { kind: 'ready'; data: Dashboard } | { kind: 'error' }

/** Real links (open in new tab, screen readers) with client-side navigation on a normal click. */
const go = (path: string) => (e: MouseEvent<HTMLAnchorElement>) => {
  e.preventDefault()
  navigate(path)
}

/**
 * DASH-02: a hidden amount is not in the page at all – not as text, not for screen readers.
 * The dots are decoration (aria-hidden); assistive technology hears only "hidden".
 */
function Amount({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  if (!hidden) return <>{children}</>
  return (
    <>
      <span aria-hidden="true">••••</span>
      <span className="sr-only">hidden</span>
    </>
  )
}

function TrendLine({ trend, hidden }: { trend: Trend; hidden: boolean }) {
  const { percent, windowDays } = trend
  const direction = percent === null || percent === 0 ? 'flat' : percent > 0 ? 'up' : 'down'
  const value = percent === null ? '—' : `${percent > 0 ? '+' : percent < 0 ? '−' : ''}${Math.abs(percent).toFixed(1)} %`
  return (
    <p className={styles.trendLine} data-testid="trend" data-direction={hidden ? 'hidden' : direction}>
      {/* hidden: no colour either – a green pill would still say "the balance went up" */}
      <span className={`${styles.trendPill} ${styles[hidden ? 'flat' : direction]}`}>
        {!hidden && direction !== 'flat' && <TrendIcon down={direction === 'down'} />}
        <Amount hidden={hidden}>{value}</Amount>
      </span>
      <span className={styles.muted}>
        vs. {windowDays} days ago
        {percent === null && !hidden && <span className="sr-only"> – no balance to compare with</span>}
      </span>
    </p>
  )
}

/** Request and Convert come with R5. Visible, so the layout is honest about what is coming, but inert. */
function ComingSoon({ testId, icon, label }: { testId: string; icon: ReactNode; label: string }) {
  return (
    <button
      type="button"
      className={styles.soon}
      data-testid={testId}
      aria-disabled="true"
      aria-describedby="actions-coming"
      onClick={(e) => e.preventDefault()}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}

function ActivityRow({ t, hidden }: { t: Transaction; hidden: boolean }) {
  const channel = channelOf(t)
  return (
    <li data-testid={`recent-tx-${t.id}`}>
      <a href={`/transactions/${t.id}`} className={styles.row} onClick={go(`/transactions/${t.id}`)}>
        <span className={`${styles.initial} ${t.amountCents > 0 ? styles.initialIn : ''}`} aria-hidden="true">
          {t.name.slice(0, 1)}
        </span>
        <span className={styles.rowText}>
          <span className={styles.rowName}>
            {t.name}
            <span className={`${styles.tag} ${styles[`tag${channel}`]}`} data-testid="tx-channel">
              {channel}
            </span>
          </span>
          <span className={styles.muted}>
            {t.category} · {formatShortDateTime(t.bookedAt)}
          </span>
        </span>
        <span className={styles.rowEnd}>
          <span className={`${styles.amount} ${t.amountCents > 0 ? styles.income : ''}`} data-testid="tx-amount">
            <Amount hidden={hidden}>{signedCents(t.amountCents)}</Amount>
          </span>
          <span className={styles.status} data-testid="tx-status">
            {statusOf(t)}
          </span>
        </span>
      </a>
    </li>
  )
}

export function DashboardScreen({ onSessionLost }: { onSessionLost: () => void }) {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [hidden, toggleHidden] = useHiddenAmounts()

  useEffect(() => {
    let cancelled = false
    void api.dashboard().then((res) => {
      if (cancelled) return
      if (res.ok) setState({ kind: 'ready', data: res.data })
      else if (res.error.status === 401) onSessionLost()
      else setState({ kind: 'error' })
    })
    return () => {
      cancelled = true
    }
  }, [onSessionLost])

  if (state.kind === 'loading') {
    return (
      <main className={styles.screen} data-testid="dashboard-screen" aria-busy="true">
        <div className={`${styles.hero} ${styles.skeleton}`} />
      </main>
    )
  }

  if (state.kind === 'error') {
    return (
      <main className={styles.screen} data-testid="dashboard-screen">
        <p role="alert" data-testid="dashboard-error">
          Could not load your account.
        </p>
      </main>
    )
  }

  const { account, recent, operationalId, trend } = state.data
  return (
    <main className={styles.screen} data-testid="dashboard-screen">
      <section className={`${styles.hero} cyber-card`} aria-labelledby="welcome">
        <p className={styles.opId}>
          Operational ID <span data-testid="operational-id">{operationalId}</span>
        </p>
        <h1 id="welcome" className={styles.welcome}>
          Welcome back, <span data-testid="dashboard-holder">{account.holder}</span>
        </h1>

        <div className={styles.balanceRow}>
          <p className={styles.balance} data-testid="balance-amount">
            <Amount hidden={hidden}>{formatCents(account.balanceCents)}</Amount>
          </p>
          <button
            type="button"
            className={styles.eye}
            onClick={toggleHidden}
            aria-pressed={hidden}
            aria-label="Hide amounts"
            data-testid="toggle-amounts"
          >
            {hidden ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        </div>

        <TrendLine trend={trend} hidden={hidden} />

        <ul className={styles.pockets} aria-label="Currency pockets">
          <li className={`${styles.pocket} ${styles.pocketActive}`} data-testid="pocket-EUR">
            <span className={styles.pocketCode}>{account.currency}</span>
            <Amount hidden={hidden}>{formatCents(account.balanceCents)}</Amount>
          </li>
        </ul>
      </section>

      <div className={styles.actions} role="group" aria-label="Actions">
        <a href="/transfer" className={styles.send} data-testid="dashboard-send" onClick={go('/transfer')}>
          <span className={styles.sendIcon}>
            <SendIcon />
          </span>
          Send <small>Instant</small>
        </a>
        <ComingSoon testId="action-request" icon={<ArrowDownLeftIcon />} label="Request" />
        <ComingSoon testId="action-convert" icon={<SwapIcon />} label="Convert" />
        <p id="actions-coming" className={styles.comingNote} data-testid="actions-coming">
          Request and Convert are coming in v2.
        </p>
      </div>

      <section aria-labelledby="recent-heading">
        <div className={styles.sectionHead}>
          <h2 id="recent-heading" className={styles.sectionTitle}>
            Recent activity <span className={styles.count}>{recent.length}</span>
          </h2>
          <a href="/history" className={styles.seeAll} data-testid="dashboard-see-all" onClick={go('/history')}>
            See all
          </a>
        </div>
        <ul className={styles.list}>
          {recent.map((t) => (
            <ActivityRow key={t.id} t={t} hidden={hidden} />
          ))}
        </ul>
      </section>
    </main>
  )
}
