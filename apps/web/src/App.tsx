import { useCallback, useEffect, useState } from 'react'
import { api, type ApiError } from './api/client.ts'
import { matchTransactionPath, usePath } from './router.ts'
import { DashboardScreen } from './screens/DashboardScreen.tsx'
import { HistoryScreen } from './screens/history/HistoryScreen.tsx'
import { TransactionDetailScreen } from './screens/history/TransactionDetailScreen.tsx'
import { NotFoundScreen } from './screens/NotFoundScreen.tsx'
import { ComingSoonScreen } from './screens/ComingSoonScreen.tsx'
import { AppShell } from './shell/AppShell.tsx'
import { CardIcon, LockIcon, StatsIcon } from './icons.tsx'
import { PinScreen } from './screens/PinScreen.tsx'
import { TransferScreen } from './screens/transfer/TransferScreen.tsx'

type Stage = 'loading' | 'pin' | 'app' | 'error'
type Start = { stage: Stage; reason?: string }

const minutes = (ms: number | undefined) => {
  const n = Math.max(1, Math.ceil((ms ?? 600_000) / 60_000))
  return `${n} minute${n === 1 ? '' : 's'}`
}

/** #77: why the start failed, in words: a refused new sandbox is not an outage. */
function startProblem(error: ApiError): string {
  if (error.code === 'RATE_LIMITED')
    return `A new demo was started from your network recently. Please try again in ${minutes(error.retryInMs)}.`
  if (error.code === 'DEMO_FULL') return `The demo is full right now. Please try again in ${minutes(error.retryInMs)}.`
  return 'Qavant Pay is not reachable right now.'
}

/**
 * Where does the visitor start? ONE request (it used to be two in a row: GET /api/account → 401 →
 * POST /api/demo/session). The server answers 'app' (PIN already entered – with the dashboard data)
 * or 'pin' (and creates a fresh sandbox if there was none), or refuses a new one (#77).
 */
async function resolveStage(): Promise<Start> {
  const start = await api.session()
  if (!start.ok) return { stage: 'error', reason: startProblem(start.error) }
  return { stage: start.data.stage === 'app' ? 'app' : 'pin' }
}

/** Screens behind the PIN. The URL survives the login: a deep link to /transfer lands on /transfer. */
function Routes({ onSessionLost }: { onSessionLost: () => void }) {
  const path = usePath()
  if (path === '/')
    return (
      <AppShell label="Home">
        <DashboardScreen onSessionLost={onSessionLost} />
      </AppShell>
    )
  if (path === '/cards')
    return (
      <AppShell label="Cards">
        <ComingSoonScreen
          id="cards"
          icon={<CardIcon size={26} />}
          issue="#65"
          title="Cards hub"
          text="Your virtual card with real controls, stored on the server."
          features={['Reveal the card number after PIN / passkey', 'Freeze, online, ATM and wallet switches', 'Monthly spending limit', 'One-time burner cards and a rotating card number']}
        />
      </AppShell>
    )
  if (path === '/stats')
    return (
      <AppShell label="Stats">
        <ComingSoonScreen
          id="stats"
          icon={<StatsIcon size={26} />}
          issue="#67"
          title="Spending analytics"
          text="Where your money goes, computed from your own ledger."
          features={['Income vs spending this month', 'Spending by category and top merchants', 'Daily trend']}
        />
      </AppShell>
    )
  if (path === '/vaults')
    return (
      <AppShell label="Vaults">
        <ComingSoonScreen
          id="vaults"
          icon={<LockIcon size={26} />}
          issue="#68"
          title="Savings vaults"
          text="Put money aside for a goal – by hand or automatically."
          features={['Vaults with a goal and progress', 'Deposit and withdraw', 'Round-up of card payments']}
        />
      </AppShell>
    )
  // the transfer flow wraps itself: it hides the navigation while a transfer is reviewed and confirmed
  if (path === '/transfer') return <TransferScreen onSessionLost={onSessionLost} />
  if (path === '/history')
    return (
      <AppShell label="History">
        <HistoryScreen onSessionLost={onSessionLost} />
      </AppShell>
    )
  const txId = matchTransactionPath(path)
  // key: a different id is a different screen (fresh loading state, no stale data)
  if (txId)
    return (
      <AppShell label="Transaction">
        <TransactionDetailScreen key={txId} id={txId} onSessionLost={onSessionLost} />
      </AppShell>
    )
  return <NotFoundScreen />
}

export default function App() {
  const [stage, setStage] = useState<Stage>('loading')
  const [problem, setProblem] = useState<string | undefined>()

  const load = useCallback(() => {
    void resolveStage().then((start) => {
      setProblem(start.reason)
      setStage(start.stage)
    })
  }, [])

  // AUTH-06: why the PIN screen is shown again. Set only when the session ended during use,
  // not on a normal start or after a network error.
  const [notice, setNotice] = useState<string | null>(null)

  // after a lost session or a failed start: show the spinner again and re-resolve
  const restart = useCallback(() => {
    setStage('loading')
    load()
  }, [load])

  const sessionLost = useCallback(() => {
    setNotice('Your session has ended, so the demo starts again with fresh data. Enter the PIN to continue.')
    restart()
  }, [restart])

  useEffect(() => {
    load()
  }, [load])

  return (
    <>
      <div className="demo-banner" data-testid="demo-banner">
        Demo app · no real money
      </div>

      {stage === 'loading' && (
        <main className="center" data-testid="app-loading" aria-busy="true">
          Loading…
        </main>
      )}

      {stage === 'error' && (
        <main className="center" data-testid="app-error">
          <p role="alert">{problem ?? 'Qavant Pay is not reachable right now.'}</p>
          <button type="button" className="text-button" onClick={restart}>
            Try again
          </button>
        </main>
      )}

      {stage === 'pin' && (
        <PinScreen
          notice={notice}
          onSuccess={() => {
            setNotice(null)
            setStage('app')
          }}
          onSessionLost={sessionLost}
        />
      )}
      {stage === 'app' && <Routes onSessionLost={sessionLost} />}
    </>
  )
}
