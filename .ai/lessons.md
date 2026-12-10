# Lessons – Qavant Pay

Do/Don't pairs from real reviews. Each one is a mistake that was made once, with the code that fixed it.
Add a lesson whenever a PR with the label `ai-lesson` corrects something the next test could repeat.

## L-001 · A double-submit test must click twice within one JS task
**Source:** peterolah-qa/qavant-pay#50 (journal 2.4)
**Why:** React re-renders the disabled button between two separate Playwright clicks, so the guard is never exercised. The test passed even with the guard removed.

**Don't**
```ts
// passes without the guard: the button is already disabled when the second click arrives
await transfer.sendButton.dblclick()
expect(bank.transferRequests).toHaveLength(1)
```

**Do**
```ts
// a real double tap on a slow phone: both clicks land before React re-renders
await transfer.sendButton.evaluate((button: HTMLButtonElement) => {
  button.click()
  button.click()
})
expect(bank.transferRequests).toHaveLength(1)
```

## L-002 · Never freeze time at a fixed date when the database keeps its own clock
**Source:** peterolah-qa/qavant-pay#49 (journal 2.1)
**Why:** sandboxes were stored with the frozen JavaScript date, while the cleanup query used Postgres `now()`. One day later the test deleted its own sandbox and failed with no code change.

**Don't**
```ts
vi.useFakeTimers()
vi.setSystemTime(new Date('2026-10-03T10:00:00Z'))
```

**Do**
```ts
// fake only Date, starting from the real now; move it with relative jumps
vi.useFakeTimers({ toFake: ['Date'] })
vi.advanceTimersByTime(29_999)
```

## L-003 · Inject the fault the user can actually meet: booked, but the response is lost
**Source:** peterolah-qa/qavant-pay#50 (journal 2.5)
**Why:** aborting the request before the bank books it proves nothing about double booking. The risky case is a transfer that was booked and whose response never reached the phone.

**Don't**
```ts
// the bank never saw the request, so a retry cannot book twice anyway
await page.route('**/api/transfers', (route) => route.abort())
```

**Do**
```ts
const bank = await mockBank(page, {
  loggedIn: true,
  onTransfer: (_request, attempt) => (attempt === 1 ? 'lost-response' : undefined),
})
// …send, see "Trying again is safe", retry
expect(bank.transferRequests[1].idempotencyKey).toBe(bank.transferRequests[0].idempotencyKey)
```

## L-004 · Prepare state with the mocked bank, test only the feature through the UI
**Source:** peterolah-qa/qavant-pay#50 (journal 2.6)
**Why:** logging in through the PIN screen in every transfer test makes it slower and lets a PIN bug fail twenty unrelated tests. The mocked bank uses the real domain code, so it cannot drift from the server.

**Don't**
```ts
await mockBank(page)
await pin.open()
await pin.enter('1234') // login is not what this test is about
await transfer.openFromDashboard()
```

**Do**
```ts
const bank = await mockBank(page, { loggedIn: true })
await openTransfer(page, dashboard, transfer)
```

## L-005 · A control run must prove that the fault was injected
**Source:** peterolah-qa/qavant-pay#84 (journal 6.4)
**Why:** a control meant to break `docs/requirements.md` used a pattern that matched nothing; the check that followed matched another row, so the unchanged file "passed" and the test looked unable to fail. A control that did not run looks exactly like a green result (same trap as journal R.3).

**Don't**
```ts
// silently replaces nothing when OLD is not in the file – the "control" proves nothing
await writeFile(file, (await readFile(file, 'utf8')).replace(OLD, NEW))
```

**Do**
```ts
const before = await readFile(file, 'utf8')
expect(before.split(OLD), 'OLD must occur exactly once').toHaveLength(2)
const after = before.replace(OLD, NEW)
expect(after, 'the fault was not injected').not.toBe(before)
await writeFile(file, after)
```

## L-006 · A mutant killed by the compiler proves nothing
**Source:** peterolah-qa/qavant-pay#62 (journal 6.7)
**Why:** a mutant for the hidden-amounts state left a function unused; the TypeScript build failed, Playwright's web server never started, and the run exited red with **no failing test**. It was counted as "killed". The test it was meant for was never exercised. Re-done so that it compiles, it was killed by the right test.

**Don't**
```ts
// leaves `read` unused → TS6133 → the app never builds → "red", but no test ran
const [hidden, setHidden] = useState(() => false)
```

**Do**
```ts
// a mutant must compile; count it as killed only when a named test failed
const [hidden, setHidden] = useState<boolean>(() => read() && false)
// …and the mutation runner reports "INVALID (did not build)" instead of "KILLED"
```

## L-007 · Wait for the request, not for a guessed time
**Source:** peterolah-qa/qavant-qa-workflow#3 (W2 guardrails, journal 6.10)
**Why:** the race-condition test in History slept 400 ms "past the debounce" and 1 500 ms "until the slow answer arrives". Both numbers were guesses about timing on someone else's machine: too short on a slow CI runner, 1.9 s wasted on a fast one. The first guardrail run found it. Waiting for what the browser actually did made the test deterministic; with the stale-response guard removed it still fails 5 out of 5 runs.

**Don't**
```ts
await history.search.fill('netflix')
await page.waitForTimeout(400) // past the debounce → the slow request is on its way
await history.search.fill('bolt')
await page.waitForTimeout(1_500) // the netflix answer arrives now …
```

**Do**
```ts
const isNetflix = (r: Request) => new URL(r.url()).searchParams.get('q') === 'netflix'
const slowSent = page.waitForRequest(isNetflix)
const slowSettled = Promise.race([page.waitForEvent('requestfinished', isNetflix), page.waitForEvent('requestfailed', isNetflix)])
await history.search.fill('netflix')
await slowSent
await history.search.fill('bolt')
await slowSettled // answered late, or cancelled by the app
```

## L-008 · A Stryker disable switches off every mutant of that kind on the line
**Source:** peterolah-qa/qavant-qa-workflow#5 (W4 mutation baseline, journal 6.12)
**Why:** the first triage disabled the equivalent mutants with `// Stryker disable next-line <mutator>: reason`. Measured afterwards: the 55 disables hid **41 mutants that the tests kill**, because a disable covers every mutant of that mutator on the line, not the one meant. The seed-table disable even hid the transaction types the filters depend on. Rewriting the code removed every equivalent mutant; 0 disables, 100 % of 613 detected.

**Don't**
```ts
// Stryker disable next-line ConditionalExpression: `now < null` is false, the null check only narrows the type
return state.lockedUntil !== null && now < state.lockedUntil // also hides 3 mutants the tests kill
```

**Do**
```ts
// write it so the equivalent mutant cannot arise; then no disable is needed
return now < (state.lockedUntil ?? -Infinity)
```

## L-009 · A request context made inside the test runner inherits the config's headers
**Source:** peterolah-qa/qavant-pay#77 (rate limit, journal 6.18)
**Why:** the test for the sandbox limit had to send requests **without** the CI token that `playwright.config.ts` adds to every request. It created fresh contexts with `request.newContext({ baseURL })`, assumed they were bare, and got 201, 201 instead of a 429: inside the test runner a new context inherits `use` from the config, `extraHTTPHeaders` included. A test meant to prove a limit ran with the exemption and could not fail.

**Don't**
```ts
// inherits extraHTTPHeaders from the config: this "anonymous" client carries the CI token
const anonymous = await request.newContext({ baseURL })
```

**Do**
```ts
// say what the client is NOT sending
const anonymous = await request.newContext({ baseURL, extraHTTPHeaders: {} })
```
