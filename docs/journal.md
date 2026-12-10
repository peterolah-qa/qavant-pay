# Qavant Pay – engineering journal

Raw material for the final case study. One entry per finding: **what happened → how it was found → fix → lesson**, with the PR as evidence.
Updated with every step. Newest phase at the bottom.

---

## Phase 0 – skeleton, CI, deploy

### 0.1 Netlify Functions could not import the shared domain package
- **What:** deployed functions crashed with `Cannot find module …/packages/core/src/index.ts`. The monorepo package exports raw TypeScript; Netlify's bundler did not resolve it.
- **Fix:** pre-bundle every function with esbuild (`scripts/build-functions.mjs`) into `netlify/functions/*.mjs`. The function source lives in `api/functions/*.mts`.
- **Lesson:** "works locally" is not "works on the platform". The deploy preview plus a smoke test caught it before production.

### 0.2 The pipeline proved itself on day one: a deliberate bug was accidentally committed
- **What:** during "mutation testing lite" (break the code on purpose, check the tests catch it), the change `>` → `>=` in the daily-limit rule was committed by mistake.
- **Found by:** CI. The limit tests went red on the PR and branch protection blocked the merge.
- **Lesson:** this is exactly why tests are required checks. A human slip never reached `main`.

### 0.3 CI that silently tested the wrong thing
- **What:** one workflow step (the Postgres service in `pr.yml`) was skipped during setup, so CI ran the integration tests against the in-memory store and passed.
- **Fix:** the test setup prints which store it uses (`[tests] store: postgres (localhost:5432)` vs `store: memory`). The missing service was then visible at a glance.
- **Lesson:** a green check is only as good as the environment it ran in. Make the environment visible in the log.

---

## Phase 1 – domain + API

### 1.1 Lost updates and a bypassable PIN lock in Netlify Blobs (the big one)
- **What:** in the cloud, parallel transfers lost money updates (balance ended at €4,240.52 or €4,250.52 instead of the expected value), and 3 parallel wrong PINs did not trigger the lockout.
- **Found by:** parallel API tests (`Promise.all` of 10 requests) against the deploy preview. Locally, with one process, everything passed.
- **Diagnosis:** a dedicated diagnostic function fired 10 conditional writes with the same ETag. Expected 1 winner, observed **3–10 winners**. Conditional writes in Blobs were not atomic under concurrency.
- **Fix:** migrated to Postgres (Neon, Frankfurt): one transaction with `SELECT … FOR UPDATE`, `lock_timeout 5s`, `CHECK (balance_cents >= 0)`, idempotency keys as a primary key. The store is fail-closed: 503 if unavailable, 409 on a lock conflict, never a silent success.
- **Verified:** mutation test that removes `FOR UPDATE` → the race tests go red.
- **Lesson:** concurrency bugs do not show up in single-user testing. The guarantees of your storage layer must be tested, not assumed. (Issue #45)

### 1.2 Secrets handling
- **What:** during setup the database connection string was visible in screenshots twice.
- **Fix:** the password was rotated immediately both times. Secrets now live only in Netlify env and a gitignored `.env.local`, entered with a silent prompt (`read -rs`). Tests use a separate `TEST_DATABASE_URL`, never production.
- **Lesson:** treat any secret that has been on screen as compromised. Rotation is cheap, a leak is not.

---

## Phase 2 – UI + E2E

### 2.1 A test time bomb: two clocks (PR #49)
- **What:** an integration test passed on 3 Oct and failed on 4 Oct without any code change (`expected 401 to be 200`).
- **Root cause:** the test froze JavaScript time at a fixed date, so sandboxes were stored with `created_at = 2026-10-03`. The cleanup query used Postgres `now()`, i.e. **real** time. One day later, a parallel test file's cleanup deleted the "old" sandbox mid-test.
- **Fix:** freeze time at the *current* moment (`vi.useFakeTimers()` without a fixed date). The test only needs relative jumps of 30 s.
- **Lesson:** never mix a fake clock in the code with a real clock in the database. Fixed dates in tests are fine only when nothing outside JavaScript looks at the time.

### 2.2 Board hygiene: issues closed too early
- **What:** after the PIN screen PR, issues covering *all* screens (#29) and *all* P1 E2E tests (#32) were closed, although only part was done.
- **Fix:** reopened with a comment of what is left; partial work referenced with `Refs #N`.
- **Also learned:** `Closes #29 #32` closes only #29. Every issue needs its own keyword, and with squash merge GitHub reads the **PR description**, not the commit messages.
- **Lesson:** a board that says "done" when it is not is like a green test that verifies nothing.

### 2.3 Transfer screen: the test found a UI bug (PR #50)
- **What:** "Valid IBAN · Slovenská sporiteľňa" only appeared once the *whole* form was valid, because the bank name came from the full-form result.
- **Found by:** E2E test that types only the IBAN.
- **Fix:** validate the IBAN on its own for the status line.

### 2.4 A double-click test that did not test anything (PR #50)
- **What:** mutation test: removing the double-submit guard (`useRef`) → the double-click test still passed. React re-rendered the disabled button between Playwright's two clicks, so the guard was never exercised.
- **Fix:** a harder test, two clicks within **one JS task** (`button.click(); button.click()` in `evaluate`), like a fast double tap on a slow phone. Without the guard: 2 requests, test red. With the guard: 1 request.
- **Bonus:** even in the mutant, both requests carried the same `Idempotency-Key`, so the server would have booked the money once. Two independent layers of defence.
- **Lesson:** a passing test proves nothing until you have seen it fail for the right reason.

### 2.5 Idempotency tested where it actually matters (PR #50)
- **Scenario:** the bank books the transfer but the response is lost (connection reset). The user taps "Try again".
- **Test:** the mocked bank books the money and aborts the response. The retry must reuse the same `Idempotency-Key` → server replay → balance drops once (€4,255.52, not €4,230.52).
- **Also tested:** an *edited* transfer is a new transfer → new key.

### 2.6 History: race condition and 5 mutants (PR #51)
- **Race test:** a slow response for an old search ("netflix", 1.5 s) must not overwrite the result of the newer one ("bolt"). Solved with `AbortController` plus an "ignore aborted" guard.
- **Mutation testing:** removed stale-response protection, debounce, the id check before the API call, filters in the URL, and append-on-load-more. **All 5 were caught.**
- **Design choice:** the mocked API uses the real `queryTransactions` from core, so the mock cannot drift from the server. E2E tests the UI wiring; unit and API tests cover the logic.
- **Security:** UI-level IDOR test with two browser contexts (two sandboxes): visitor A opens visitor B's transaction id → 404 screen, no data.

---

## Phase 3 – quality

### 3.1 axe found a real contrast failure (PR #52)
- `--text-faint` (#6b7383) had **4.05:1** contrast; WCAG AA needs 4.5:1. Changed to #7d8596 (**5.2:1** on the background, 4.7:1 on cards).
- The PIN "empty dot" outline (a UI state graphic) had **1.9:1**; WCAG 1.4.11 needs 3:1 → **3.4:1**.
- Keyboard-only test: a whole transfer with Tab/Enter, focus moves to the result. Mutation testing: label unlinked, error not linked to its field, focus not moved, old colour restored → **all 4 caught**.

### 3.2 A green PR that did not contain what its title said (PR #52)
- **What:** the first push of the a11y PR contained only `package.json` + lockfile. The script that writes the tests had not run, CI was green because there was nothing new to test.
- **Found by:** `git diff --stat origin/main..feat/a11y` before merging.
- **Lesson:** look at the diff before you trust the checkmark.

### 3.3 Five design tokens missing in production since the PIN screen (PR #52)
- **What:** the diff showed `tokens.css` +11/−0 lines instead of a 1-line change. Production had been missing `--border`, `--text-faint`, `--warning`, `--warning-bg`, `--danger` since step 17. Error messages were not red and input borders had no colour. The browser silently ignores undefined CSS variables.
- **Why no test caught it:** functional tests check text and state, and those were correct. Only the *look* was wrong.
- **Lesson:** this is the textbook argument for visual regression tests (next step).

### 3.4 Preview ≠ production: Netlify injects its own UI (PR #52)
- **What:** a11y tests passed locally but failed on the deploy preview. Every violation was inside an `iframe` (`.mini-dock`, `.tool-group`), the **Netlify Drawer**, which is injected only into previews and loads with a delay (so it appeared only in later test states).
- **Fix:** `AxeBuilder(...).exclude('iframe')`. Qavant Pay has no iframes, so we audit only our own markup.
- **Lesson:** know everything that runs on the page you test. Third-party scripts differ between environments.

---

## Phase 3b – performance

### P.1 "It is extremely slow" → measure before touching anything
- **Symptom:** pay.qavant.dev felt very slow, especially the first visit.
- **Instead of guessing:** every API response now reports `Server-Timing` (SQL round trips, DB time, connect time, function and DB region). `scripts/latency.mjs` replays a real visitor journey and prints the numbers per step.
- **Lab reproduction:** a TCP proxy adds 100 ms RTT between the functions and a local Postgres, the same as Ohio ↔ Frankfurt. Result: **2.7 s from opening the app to the dashboard**, with the database next to the function **0.1 s**. Creating a sandbox needed **16 SQL round trips**, a transfer **9**. Details in `docs/performance.md`.
- **Root causes (found in docs and code, confirmed in the lab):**
  1. Netlify runs functions in Ohio by default (region choice is Pro-only), while the Neon database is in Frankfurt. Every SQL round trip crosses the Atlantic.
  2. Too many round trips per request: each read loads the whole sandbox, seed rows are inserted one by one, and transaction control statements each cost a separate trip.
  3. Connections were closed after 10 s idle, 8 separate functions each have their own cold start, and Neon scales to zero after 5 min.
- **Side finding:** the function bundles could not run in plain Node (`Dynamic require of "events"`). They only worked because Netlify re-bundles them. Fixed with a `createRequire` banner, so the lab can run the exact production bundle.
- **Lesson:** "slow" is not a bug report, a number is. Instrument first, reproduce second, fix third, and keep the "before" numbers for the "after".

### P.2 The biggest win was one environment variable
- **Change:** a new Neon project in **AWS us-east-2**, where Netlify runs the functions, and a new `DATABASE_URL`. No code.
- **Result in production:** dashboard p50 **3 486 → 836 ms (4.2×)**, sandbox creation 1 809 → 179 ms, DB time 1 647 → 18 ms. `Server-Timing` now says `fn=us-east-2 db=us-east-2`.
- **Process slip:** the new connection string was visible in a screenshot during setup, so the password was rotated straight away. Same lesson as 1.2: secrets never go on screen.
- **Lesson:** measure where the time goes before optimising code. Here the first 4× came from geography, not from the code.

### P.3 An optimisation that broke concurrency, caught by an existing test
- **Change:** to save a round trip, the row lock (`FOR UPDATE`) was folded into the query that loads the sandbox and its transactions as JSON.
- **Found by:** the integration test "5 PARALLEL transfers" (real Postgres) failed with `duplicate key … transactions_pkey`. Two parallel transfers computed the same next transaction id.
- **Root cause:** under READ COMMITTED a statement keeps the snapshot it started with. After waiting for the lock, Postgres re-reads the locked **row**, but the statement's sub-selects still see the **old snapshot**, without the transaction the other request had just committed.
- **Fix:** the lock is its own statement (`BEGIN; SET LOCAL lock_timeout; SELECT … FOR UPDATE` in one simple-protocol round trip), and the load runs as the next statement with a fresh snapshot. It is still 4 round trips instead of 9.
- **Mutation tests:** no lock at all → 2 tests red; lock folded back into the load → 1 test red.
- **Lesson:** the parallel tests from phase 1 (written for the Blobs race) paid for themselves again. Performance work without concurrency tests is gambling.

### P.4 One function, two requests, a budget in CI
- **8 functions → 1** (`api.mts` with an internal router): one cold start and one warm connection pool instead of 8.
- **App start 4 requests → 2:** `POST /api/session` answers "PIN or app" and creates the sandbox if needed, and the PIN answer carries the dashboard data. The copy is used once and only for 5 s. A test proves that coming back after a transfer shows fresh data, not the login copy.
- **SQL round trips:** create 16 → 1 (one statement with `json_to_recordset`), read 3 → 1, PIN 7 → 4, transfer 9 → 4.
- **Connection reuse:** idle connections are kept 4 min instead of 10 s, with a single retry when the database closed the connection while the instance was frozen. The retry happens **only if nothing reached the database yet**, so it can never write twice. Both rules have their own test.
- **A test that did not test:** the first reconnect test killed the connection from the database side and passed even without the retry. The pool notices a server-side kill immediately, while a frozen Netlify instance does not. It was replaced by a deterministic test where the first pooled connection behaves like a dead one, and the mutant without retry now fails.
- **Budgets in CI:** exact SQL round trips per endpoint (integration + real deploy) and API calls per screen (E2E). Numbers, not milliseconds, so they cannot be flaky.
- **Lab:** dashboard at 100 ms RTT **2 684 → 530 ms**.

### P.5 A warning nobody asked about was a memory leak
- **What:** the local test run printed `MaxListenersExceededWarning: 11 error listeners added to [BoundPool]`. All tests were green.
- **Root cause:** `pool.on('error', …)` was registered on every `getPool()` call, i.e. on **every request**, instead of once when the pool is created. A warm Netlify instance serving thousands of requests would have collected thousands of listeners.
- **Fix:** register it once. The regression test sends 25 requests through one instance and asserts exactly 1 error listener and at most 3 connections. A mutant with the old line → red.
- **Lesson:** warnings in test output are findings. A green run with noise in the log is not a clean run.

### P.6 Day log – 29 Oct 2026 (performance day)
| Time | What happened | Evidence |
| --- | --- | --- |
| morning | Complaint: "extremely slow". Instead of guessing: `Server-Timing` on every response, latency script, lab with a delay proxy | PR #54 |
| 08:40 | Production baseline confirmed the lab: `fn=us-east-2 db=eu-central-1`, dashboard **3 486 ms**, cold **5 789 ms** | `scripts/latency.mjs` |
| 10:30 | New Neon project in AWS us-east-2 → dashboard **836 ms** (warm run 687 ms). New password rotated after a screenshot leak | P.2 |
| 11:00 | One API function, 2 requests to the dashboard, SQL 16→1 / 9→4. The parallel test caught a snapshot race I introduced (P.3), and a reconnect test turned out not to test anything (P.4) | PR #55 |
| 12:50 | Merged #55. Production: dashboard **321 ms** (from 3 486 ms, **10.9×**), cold 824 ms (from 5 789 ms), DB 3–9 ms per request, no new connections | `docs/performance.md` |
| 12:55 | A `MaxListenersExceededWarning` in the green test log turned out to be a listener leak per request | P.5, this PR |

What is left is ≈ 155 ms per request of network between Slovakia and Ohio, i.e. physics, not code. A deliberate stop.

Tests at the end of the day: 199 unit + integration (real Postgres), 71 E2E (mobile + desktop, mocked + live), API suite against every deploy preview.
Mutation tests today: 9 deliberate bugs, 8 caught at once; 1 survived (the reconnect test) and led to a deterministic test that now catches it.

---

## Phase 5 – redesign "Obsidian Cyber-Fintech"

### R.0 Design review before a single line of code (#61)
- **Input:** 4 Stitch screens + DESIGN.md + PRD v1.0.
- **Reviewed as QA**, not just copied: contrast of every token pair (all ≥ 4.5:1), WCAG 2.2 (the swipe-only control fails 2.5.7), third-party requests (fonts, icons, Tailwind, photos all from CDNs), trademarks (Lidl logo), and **claims the app does not keep** ("quantum", "biometric", "encrypted").
- **Decision that matters most:** the security claims become real features (R8: passkeys, AES-256-GCM, hash-chained ledger) instead of decoration. A security-minded reviewer would otherwise read them as dishonest.
- **First feedback on real screens:** the lime accent of the design was "annoying". Instead of arguing about adjectives, 4 palettes were rendered on the same layout; Ion Violet (violet + mint) was picked in one look. The palette lives in one tokens file, so the change touched no component.
- **R0 delivered:** Ion Violet tokens with subtle cyber details, new favicon + home-screen icon, self-hosted fonts, inline icons, header + floating bottom navigation, honest "in development" tabs. All 62 existing tests stayed green and 6 new ones were added (navigation, keyboard, axe, **no third-party request**, favicon). 3 mutants: removed `aria-current`, Google Fonts link back, icon-only tabs. All 3 caught.

### R.1 The Netlify Drawer again – this time it blocked clicks (PR #71)
- **Symptom:** all 68 E2E tests green locally, then 4 shell tests red on the deploy preview: `locator.click: Test timeout` – the element was "visible, enabled and stable", yet the click never landed.
- **Root cause (from the CI annotation):** `<iframe title="Netlify Drawer">` intercepted pointer events. Netlify injects its review drawer into **deploy previews only**, floating over the bottom of the page – exactly where the new bottom navigation lives. The third-party test failed for the same reason: the drawer loads from netlify.com.
- **Reproduced before fixing:** a local "fake preview" (`deploy-preview-71--…` host mapped to a local server that injects a drawer iframe like Netlify does) – **9 tests red without the fix, all green with it.** Side trap: `netlify.app` is on Chrome's HSTS preload list, so the fake host must not end in `netlify.app`.
- **Fix in the test infrastructure, not in the app:** on deploy previews the `page` fixture blocks Netlify's tooling hosts before the page loads, plus a CSS safety net by the iframe title. The exception is narrow and unit-tested (look-alike hosts and real third parties such as Google Fonts stay visible), and the run against **production** after every merge still allows no third-party request at all.
- **Lesson:** "preview ≠ production" (3.4) came back in a new shape. Environment-specific overlays are part of the system under test – model them explicitly instead of retrying until green.

### R.2 `npm install` said "1 high severity vulnerability" – read it
- **What:** `vite` 8.3.0–8.3.2 bundles `launch-editor` with command-execution advisories (GHSA-r825-w8mm-5pxw and two more). Dev server only – not in the production bundle – but it was on `main` already.
- **Fix:** `vite` 8.3.5, `npm audit` → 0 vulnerabilities. Same lesson as P.5: warnings in a green run are findings.

### R.3 The fix from R.1 was green in the lab and red on the real preview
- **What happened:** PR #71 was merged with the R.1 fix and production went green (121 tests). The deploy-preview run of the same commit then failed with **the same 4 tests**, and the Netlify Drawer still intercepted the clicks.
- **Why the lab lied:** my fake drawer was a plain `<iframe>` that loaded from netlify.com, so blocking netlify.com and a page stylesheet were enough. The CI log showed something different. The drawer sits in a host `<div data-netlify-deploy-id …>`, it is injected from **the app's own origin**, and its iframe lives in a **shadow root**. Blocking requests leaves the iframe element in place (it just stays empty but still covers the nav), and page CSS cannot reach into a shadow root. The simulation matched the *symptom* and not the *mechanism*.
- **Lab fixed first:** `scripts/lab/fake-preview-server.mjs` now injects the drawer like the CI log shows it (same origin, host div, shadow root, `!important` inline styles), with `SHADOW=closed|open|none`. With the R.1 fix it fails the **same 4 tests as CI**. Only after that was the new fix written.
- **Fix:** an init script that runs before any page script, watches the DOM with a `MutationObserver` and removes the drawer (`[data-netlify-deploy-id]`, `iframe[title="Netlify Drawer"]`). It watches shadow roots too, including closed ones, by wrapping `attachShadow` before the drawer code runs.
- **Proof, 3 shapes × control/fix:** control (fix inactive) = 4 real failures in every shape; with the fix = 0 real failures (the remaining one is the lab-only DNS artifact of the `request` fixture). The final proof is the preview run of the PR that ships it.
- **Lesson:** a reproduction is only evidence when it fails **the same way** as the real thing. Check the mechanism in the real log, not just the symptom.
- **The lab had its own bug, and the control run caught it.** While making the drawer shape configurable, a missing semicolon (`const SHADOW = '…'` followed by `(() => …)()` on the next line) turned the injection into "call a string", so the fake drawer silently never appeared and every run would have been green. Every lab run is therefore paired with a **control run** where the fix is inactive, and the control must fail. A lab that cannot fail proves nothing, the same rule as for tests (2.4).

### R.4 Merged without a green check
- **What happened:** `git push` followed immediately by `gh pr checks 71 --watch` printed "no checks reported". GitHub had not registered the checks for the new commit yet, and `gh pr merge` on the next line went through. The base-branch policy blocks a merge only when a check has **already failed**, and here none existed yet.
- **Damage:** none for users (production run green), but `main` contained a test fix that did not work on previews. Every following PR would have been red.
- **Process fix:** commands are chained with `&&` (merge runs only after a successful watch), with a short wait before the watch. Recommended next: make *Lint · typecheck · build* and *Playwright vs Netlify deploy* **required status checks** on `main`. Then a merge without checks is impossible, and `gh pr merge --auto` can be used.
- **Lesson:** "no checks" is not "green checks". Automate the gate instead of relying on the order of terminal lines.

### R.5 The repository had no README
- **What:** after 70 issues and a deployed product, the repo's front page was empty. For a portfolio project that is the first thing a reviewer sees, and it said nothing.
- **Done:** `README.md` written from what actually exists, every number checked against the code and the last CI run. It covers a live demo + PIN, real screenshots of the current app (taken by Playwright from the mocked bank, not the Stitch mockups), architecture and CI diagrams (Mermaid, render-checked), the test strategy per layer with counts, findings linked to this journal, performance before/after, security & privacy, business rules with their IDs, local setup and the roadmap.
- **Honesty checks while writing:** the local commands were corrected after reading the config. `npm run dev` proxies `/api` to the deployed API, and the API and live suites skip on localhost. Planned security features are labelled as planned.
- Covers part of #38 (demo, CI links, diagram); the GIF and a published report come with #36.

### R.6 Day log – 29 Oct 2026, afternoon (redesign foundation)
| Time | What happened | Evidence |
| --- | --- | --- |
| 13:30 | R0 complete locally: 199 + 68 tests green. `npm audit` showed 1 high → vite 8.3.5 | R.2 |
| 13:40 | PR #71: 4 shell tests red on the preview, Netlify Drawer over the bottom nav | R.1 |
| 14:10 | First fix (block netlify.com + CSS). Merged before its checks had started | R.1, R.4 |
| 14:15 | Production run green (121). Preview run of the same commit red again: the drawer is same-origin and in a shadow root | R.3 |
| 14:45 | Lab rebuilt to fail like CI; DOM-level fix; 3 shapes × control/fix proven | R.3 |
| 15:05 | README with real screenshots, diagrams and verified numbers | R.5 |

---

## Phase 6 – v1.0 and a reusable AI QA workflow

### 6.0 Review after a month: green, but nothing guards production (10 Nov 2026)
- **State:** `main` at #73, CI green, 202 unit/integration + 68 E2E pass on a fresh checkout, `npm audit` 0. No commit since 29 Oct.
- **Findings:** no nightly run against production (the last proof it works was the merge run); required status checks on `main` still not confirmed (R.4); the app is half redesigned (Home in the new shell, Transfer/History/Detail in the old layout); 9 colours hard-coded outside the tokens, Detail still has a green from the old lime palette (the same class of bug as 3.3); the board did not match reality (#27 and #38 practically done, #33 partly).
- **Three-architect review** (test, platform, security/product) agreed on what comes before R1: versioned migrations and an API contract, a production watch and required checks, visual regression per screen instead of at the end.
- **Decisions:** functions stay in Ohio (321 ms is enough, the move is a week of work with no new evidence, 2 : 1 against). R6 Stats and R7 Vaults move after the case study. Complexity goes into depth (cross-feature scenarios, invariants, property-based and model-based tests, a requirement-to-test matrix, ADRs, a threat model), not into more screens.

### 6.1 The journal audited against the code (7 Dec 2026)
- **Promised and not done:** visual regression (3.3 called it "the next step"), required checks (R.4), GIF and published report (R.5), the security claims as real features (R.0), the case study (1.1), deleting the old Frankfurt database project (1.2, P.2).
- **Problems in the journal itself:** phase 4 (mobile) never happened, so the numbering jumps from 3b to 5 without a word; two numbers tables; the decisions from 10 Nov lived only in chat documents.
- **New security finding:** `POST /api/session` creates a sandbox for anyone without a cookie and has no limit. A script can fill the free database. Now an issue.
- **Decision:** phase 4 (Android, #40–42) is deferred to v2. A mobile browser project (Pixel 7) already runs on every PR; native-emulator runs add cost without new evidence for v1.0.
- **Lesson:** a journal is also a list of promises. Audit it like a test suite: every "next step" either happened, or is closed with a reason.

### 6.2 The AI workflow becomes a product of its own (7–8 Dec 2026)
- **Ask:** the AI workflow must be visible, actively used, and portable to the next project. A document about a workflow is none of those.
- **Two external reviews** of the first draft were taken in:
  - Mutation testing belongs on the logic layer (Stryker, incremental, changed files only); E2E is verified with fault injection through `page.route()`. Qavant Pay already does the latter (`mockBank`, 2.5) and did its 24 mutants by hand on purpose.
  - The AI needs live context (Playwright MCP, accessibility tree), or it invents locators.
  - Cheap generated E2E tests are expensive to keep: every scenario first goes through a layer filter (E2E, API or unit).
  - The mechanical part of review goes into automatic gates (lint rules, burn-in of changed specs); the human reviews the oracle and the coverage.
  - Rules learn from review (Do/Don't pairs with real code), prompts are versioned, state is prepared through API and fixtures.
  - The workflow itself is measured with a **golden set**. This journal already is one: 7 real bugs with a known cause (1.1, 2.1, 2.3, 2.4, 2.6, P.3, R.3).
  - Security by construction: synthetic data, masked logs before anything goes to an AI, secret scanning. An "enterprise zero-retention endpoint" is not claimed, because this project does not use one.
- **Design:** a separate repository, `peterolah-qa/qavant-qa-workflow`, with reusable GitHub workflows called `@v1`. Qavant Pay is its first user; a second repository adopts it through `init.mjs` as the proof of portability. No self-healing: the AI suggests, a human decides.
- **Scope decision:** first the workflow and R1 built through it (the first qa-trace), then the remaining v1.0 items. v1.0 = everything the app shows is finished, tested and honest; R2–R9 are the v2 roadmap.
- **Board:** milestones `v1.0` and `v2` in qavant-pay, `v1` in the workflow repo, issues W0–W7 and the v1.0 items, created by `scripts/board/2026-12-08-v1-and-workflow.sh`. The script checks before it creates, so running it twice changes nothing (the duplicates #59/#60 came from a script that did not).

### 6.3 W0 and W1 shipped, and Qavant Pay adopts the workflow (8 Dec 2026)
- **Board first:** the board script created the workflow repository, milestones `v1.0`, `v2` and `v1`, issues W0–W7 and #74–#80, moved 19 issues and closed 3 that were already done (#27, #33, #38).
- **The gate from R.4 held:** PR #81 failed because Netlify built no preview while the hosting was unpaid (`serving: none` 60 times). The chained commands stopped before the merge. After payment, an empty commit triggered a new preview and the PR went green.
- **W0 (v1.0.0):** config schema and validator (schema first, then every path the config names must exist), a reusable `config-check` workflow, a self-check with a control. A validator mutated to accept everything turned the self-check red.
- **W1 (v1.1.0):** `AGENTS.md` is **generated** from the config and a lessons file, never edited by hand, and `--check` fails CI when it is stale. Lessons are Do/Don't pairs with real code; the first four are from this journal (2.1, 2.4, 2.5, 2.6). Prompts for test design, the layer filter, generation with Playwright MCP and triage are versioned. The `ai-rules` gate fails a PR labelled `ai-lesson` that adds no lesson. Two mutants (a `--check` that never fails, a lesson validator that accepts a lesson without "Do") were both caught by the self-check.
- **A finding in my own work:** `npm ci` in the new repo reported a moderate advisory in `ajv` (GHSA-2g4f-4pwh-qvx6, ReDoS through `$data`, which the validator does not use). The cause was a version I had pinned from memory instead of the current one. Fixed to 8.20.0, and `npm audit` now runs in the self-check, so CI catches it next time instead of a person reading the install log (same lesson as R.2).
- **Adoption (#74):** `qa-workflow.config.json`, `.ai/lessons.md`, the generated `AGENTS.md`, `CLAUDE.md` importing it for Claude Code, `.mcp.json` for Playwright MCP, `docs/qa-trace/`, and a separate CI workflow calling `ai-rules@v1`. Separate from `pr.yml` on purpose: adding the `ai-lesson` label must re-run the rules gate, not the 10-minute Playwright suite.

### 6.4 The first qa-trace found a security issue before any code was written (8 Dec 2026)
- **Workflow in use:** R1 (#62) started with the test-design prompt, not with code: requirement, risk analysis, open questions, scenarios with a layer and the mutant that must kill each one. The human decision (all 18 scenarios kept, trend = real 30-day change, Request/Convert disabled, card widget left out) is recorded in `docs/qa-trace/R1-home-dashboard.md`.
- **F1 – transaction ids contained part of the session secret (#83, security, low).** Reading the data model for the "operational ID" risk showed that `seedSandbox` built ids as `tx_<first 8 hex of the sandbox UUID>_NN`, and the sandbox UUID *is* the `qp_session` cookie. 32 of its 122 random bits were in every transaction URL, history entry and screenshot. Not exploitable alone, but a public id must never be cut out of a bearer secret.
  - **Fix:** the API derives the prefix with a one-way hash with a purpose label (`api/lib/public-id.ts`); the core takes the prefix as an input and refuses anything but 8 hex characters. The same mechanism will produce the operational ID.
  - **Proof on three layers:** unit (2 000 random sandboxes), integration on real Postgres (both session routes and a new transfer), API on the deployment against the real cookie. The old slicing, put back as a mutant, failed 5 tests with messages like `tx_a84e0066_01 vs cookie: expected 'a84e00' to be null`.
  - **The threshold is maths, not taste:** a shared run of 4 characters would happen by chance in about 0.2 % of honest sessions, so the API test would be flaky. A run of 6 happens about once in 200 000; the leak shared 8.
- **F2 – requirement IDs that existed only in issue titles (#84).** `AUTH-06` and `DASH-01..03` were referenced but defined nowhere. `docs/requirements.md` is now the single list (39 IDs, covered or planned with its issue), and `tests/unit/requirements.test.ts` fails when a test uses an undefined ID, when a "covered" requirement has no test, or when a "planned" one names no issue.
- **A control that did not run (lesson L-005).** One of the three controls for that test used a `sed` pattern that matched nothing, and the follow-up `grep` matched a different row. The test looked unable to fail; in fact the fault was never injected. Rewritten to assert the change was applied, the control failed as it should. This is the first lesson added through the `ai-lesson` loop, and it is the R.3 trap again in a smaller form: **verify the fault, not only the result.**
- **Numbers:** 224 unit + integration tests on real Postgres (+18), 68 E2E green locally.

### 6.5 R1 in progress: the core and the API, test-first (8 Dec 2026)
- **Two requirements were corrected while implementing, not silently.**
  - DASH-03 said `"—" when there is no data 30 days back`. The seed's 12 transactions are all younger than 21 days, so read literally, the trend would never show a number. What makes a percentage meaningless is a start balance of zero or less (no base to divide by). Now: change since 00:00 bank time 30 calendar days ago, "—" when the start balance is ≤ 0. The seed gives **+86.6 %**, not the design's "+8.4 %".
  - AUTH-06 said "after the 24 h expiry, the next action". On app start an expired cookie simply gets a new sandbox, so the real case is expiry **during use** (`401 SESSION_EXPIRED`). The wording now says that.
- **A risk removed by design instead of tested.** Channel tags (POS · TAP · P2P · SEPA · AUTO) and status labels are derived in the core from type and category, not stored. No migration, so old sandboxes in production cannot break (risk K5), and scenario S6 is no longer needed. `merchant` moves to R3, where the receipt needs it. `SEPA` was added for salary and invoice payments: the design's four tags would have labelled a salary "P2P".
- **Core: 29 unit tests, 6 mutants, all killed.** Zero guard removed, truncation instead of rounding, the window in UTC instead of Bratislava, the window edge off by one millisecond, one tag mapping dropped, asymmetric rounding of negatives. The off-by-one-millisecond mutant was killed **only** by the explicit boundary test: 2 000 random property cases never hit the exact millisecond. Boundary tests and property tests find different bugs.
- **The first property test failed on the test, not on the code.** It asserted that the sign of the rounded percentage equals the sign of the change, but a change of −0.04 % correctly rounds to 0. The assertion was replaced by an **independent oracle**: the same percentage computed exactly with BigInt integers, compared over 2 000 random cases. An oracle that repeats the implementation's formula would prove nothing.
- **API:** `GET /api/dashboard` (and the PIN and app-start answers) now carry `operationalId` ("QP-XXXX-XXXX", a hash with its own purpose label, unrelated to the transaction prefix) and `trend`. A unit test checks 2 000 random sandboxes for any 6-character run shared with the secret; the mutant that cuts the ID out of the sandbox id (M7) is killed. The SQL budget test now also asserts both fields, so the budget of 1 round trip per read is proven **with** the new data.
- **API suite run locally against the real function bundle** (`scripts/lab/fn-server.mjs`, local Postgres): 46 of 47 green, including the new dashboard contract and the operational-ID leak check. The 1 failure is the lab's own: to let the cookie travel over `http`, the lab server strips `Secure`, and the session test correctly insists on `Secure`. Expected, and it stays red in the lab on purpose.

### 6.6 R1: the Home screen, and a leak the screenshot showed (8 Dec 2026)
- **Built to the Stitch layout in Ion Violet:** operational ID, "Welcome back", balance with an eye toggle, the real trend (+86.6 % vs. 30 days ago), the EUR pocket, the action deck (Send primary; Request and Convert visible but inert, with "coming in v2" read out by screen readers), recent activity with channel tag, category, date, status and signed amount. Left out on purpose: the "ENCRYPTED" badge (not true yet, R.0/R8), the card widget (R4), USD/GBP pockets (R5). The stylesheet uses tokens only, no colour literals (#76).
- **Hidden amounts are removed, not covered:** each amount becomes decorative dots with `aria-hidden` plus "hidden" for screen readers, so the number is in neither the text nor the accessibility tree. The toggle keeps one name ("Hide amounts") and reports its state with `aria-pressed`, instead of changing its label: the trace had proposed "Show amounts", which would announce the state twice. The state lives in `sessionStorage`, so it survives navigation and reload, and a new tab starts visible.
- **The screenshot found a leak the code review had not:** with amounts hidden, the trend pill was still mint green. The number was gone, but the colour still said "your balance went up". Hidden now also means neutral colour. The E2E test for DASH-02 will check the colour too, so it cannot come back.
- **AUTH-06:** when the API answers 401 during use, the app returns to the PIN screen with a notice that the session ended and the demo starts again with fresh data. A normal start or a network error shows no notice.
- **Existing suite after the redesign:** 68 E2E green without changing a single existing test (`data-testid` kept). The new scenarios S10–S18 come next.

### 6.7 R1: every UI scenario seen failing – and two kinds of false "red" (8 Dec 2026)
- **E2E for S10–S18:** 12 new tests in `tests/e2e/dashboard.spec.ts`, 2 axe states (amounts hidden, "—" trend) on mobile and desktop, a live smoke for the preview. The whole browser suite went from 68 to **82** green.
- **The tests improved the test infrastructure twice:**
  - The mocked bank did not know what an expired session is: after a 401 it still answered "logged in". It now behaves like the server: every call with the old cookie gets `401 SESSION_EXPIRED`, the next app start creates a fresh sandbox, and `bank.expireSession()` triggers it. The scenario then showed the right behaviour, which the test had wrongly expected otherwise: after the PIN the visitor lands **back on History**, where they were.
  - Playwright treats `aria-disabled="true"` like assistive technology does, as not clickable. So the test now asserts `toBeDisabled()` first, and only then clicks with `force` to prove that a tap anyway does nothing.
- **7 UI mutants, 7 killed by a named test:** amounts hidden by CSS only, trend colour kept when hidden, hidden state not remembered, trend always "+", 3 rows instead of 4, Request wired to navigate, no notice after expiry.
- **A mutant killed by the compiler is not a kill (lesson L-006).** The first "state not remembered" mutant left a function unused; TypeScript refused to build, Playwright's web server never started, and the run was red **without a single failing test**. It looked like a kill. The mutation runner now reports such a run as `INVALID (did not build)`, and the compilable mutant was killed by the right test (S11). Together with L-005 this is the same rule from two sides: **a red result counts only when you can name the test and the reason.**
- **Mutation total for R1: 14 mutants, 14 killed** (7 core and API, 7 UI), plus one invalid that is not counted.
- **Numbers after R1, locally:** 255 unit + integration tests on real Postgres (+31 since 6.4), 82 E2E on mobile and desktop (+14), API suite 46/47 against the real function bundle (the 1 is the lab's own `Secure` artefact, 6.5). Requirements DASH-01…06 and AUTH-06 are now **covered**; `tests/unit/requirements.test.ts` refused to accept DASH-06 as covered until the budget tests carried its ID.

### 6.8 R1 shipped – the first feature built end to end through the AI QA workflow (8 Dec 2026)
- **Merged as #86** (closes #62), labelled `ai-lesson`; the `ai-rules` gate confirmed that the PR adds a lesson (L-006).
- **Proven on the real deployment, not only locally:** the deploy preview of the PR and then production each ran **139 tests, 0 skipped** (121 before R1). The difference is exactly the new tests: 3 API (dashboard contract, operational ID vs the real cookie, transaction ids vs the real cookie), 14 E2E and the live smoke, which on production showed the operational ID and +86.6 % computed from the real seed.
- **The whole trace is in the repository:** `docs/qa-trace/R1-home-dashboard.md` goes from the AI proposal (10 risks, 5 open questions, 18 scenarios with layer and mutant) through the human decision, the changes found while implementing, to the test and the seen failure for every kept scenario. Two security findings came out of the design step before any code was written (F1 #83, F2 #84).
- **What the workflow changed in practice:** the layer filter kept the expensive part small (29 unit tests carry the maths, the E2E tests only what needs a browser); the "seen failure" rule found a leak (trend colour), a gap in the mock (session expiry) and two false reds (a control that did not run, a mutant killed by the compiler); the requirements test refused a "covered" requirement without a test.
- **W1 of the workflow is done by its own definition:** a real feature was designed and generated with its rules, and its lessons now include pairs from real reviews of this work (L-005, L-006).

### 6.9 Production is watched every night, and `main` only takes green checks (#75, 8 Dec 2026)
- **Why now:** the review on 10 Nov (6.0) found that the last proof of a working production was the merge run. A month passed with nobody checking it, and an unpaid hosting bill (6.3) was exactly the kind of failure that would have gone unnoticed.
- **Nightly run:** `.github/workflows/nightly.yml` runs the whole suite (API, UI with the mocked bank, live journeys) every night against **https://pay.qavant.dev**, the domain visitors use, not the Netlify alias the merge run uses. So DNS and the certificate are part of the check.
- **One issue per outage:** `scripts/nightly-issue.mjs` opens one issue (label `nightly-failure`) on the first failed night, comments on it for every further one, and closes it on the first green night. The decision is a pure function with 7 unit tests and 3 killed mutants (a new issue every night, a cancelled run closing the issue, never closing). The side-effecting part was run against a local fake GitHub through a whole outage: green, red, red, cancelled, green, green → exactly **1 issue, 2 comments, closed**. The duplicates of #59/#60 cannot happen here.
- **Required checks:** `scripts/board/ruleset-main.json` (a GitHub ruleset) makes `main` accept only a pull request whose three checks are green: *Lint · typecheck · build*, *Playwright vs Netlify deploy*, *AI rules*. No bypass. This closes the gap from R.4, where a merge went through before the checks had even started.
- **A warning treated as a finding (P.5 again):** `actions/upload-artifact@v5` ran on Node 20, which GitHub retires. Moved to v6 (Node 24, a year old). `setup-node@v7` exists but is one week old, so it waits; `checkout@v5` and `setup-node@v5` already run on Node 24.
- **New requirement API-07** (production tested nightly, one issue per outage), covered by the unit tests above.
- **Proven on 8 Dec 2026:** the ruleset is active on `main` (id 29019743: deletion, non_fast_forward, pull_request, required_status_checks). The first nightly run, started by hand, went green against the real domain: **139 passed in 1.2 min**, the issue step correctly did nothing. From now on even this journal reaches `main` only through a pull request with three green checks; this entry is the first change to take that route.

### 6.10 Guardrails before any human looks at a test (W2, 8 Dec 2026)
- **What:** the workflow repo got its first automatic gate on the tests themselves (`qavant-qa-workflow` v1.2.0). **Test lint**: 23 rules from eslint-plugin-playwright and eslint-comments, each with the reason it exists, printed next to every finding and listed in the generated `AGENTS.md`, so the AI knows the rules before it writes a test. **Secret scan**: gitleaks over the *whole* history, so a token committed and deleted again is still found.
- **Portable by design:** the project needs no ESLint setup. The config says which layers are Playwright (`"runner": "playwright"`, a new optional schema field), and `lint-tests.mjs` lints exactly those. Unit tests full of forbidden calls are ignored, because they are not a Playwright layer.
- **Rule choices:** a conditional skip with a reason is allowed (the API suite skips on localhost); an unconditional one is not. A rule may be disabled on one line only, with a reason the reviewer judges; a bare `eslint-disable` and a stale disable are findings. `no-nth-methods` and `no-raw-locators` stay advice in `AGENTS.md`, not errors: the 19 `.first()`/`.nth()` calls check the order of a list (newest first, page 2 starts where page 1 ended), which is the requirement itself; a rule that flags correct tests teaches people to disable rules.
- **First run on Qavant Pay: 8 findings in 30 files, all real.**
  - 2 × `waitForTimeout` in the History race test (400 ms "past the debounce", 1 500 ms "until the slow answer arrives"): guesses about timing on someone else's machine. Now the test waits for the request to be sent and for it to end (answered late or cancelled by the app). Proven: the fixed test passes 5/5; with the stale-response guard removed from `HistoryScreen` it fails 5/5 with *received "Netflix"*. And it no longer sleeps 1.9 s. → lesson **L-007**.
  - 3 × `getAttribute()` + `toBe()` for the favicon and theme colour: a one-shot read. Now web-first `toHaveAttribute()`, which retries.
  - 2 × a branch inside a test: the tab loop now filters before it loops; the API pagination test walks the cursor without a branch and now also asserts the **3 pages** its title promises (before, it only checked 12 unique IDs).
  - 1 × `force: true` in S14: deliberate (a user taps a disabled button anyway). Kept, with the reason on the line: the one legitimate disable.
- **The gate tests itself:** the self-check has one broken test per rule, and it counts only if the output **names that rule**; plus an empty Playwright layer (a guardrail that lints nothing proves nothing), a config with no Playwright layer, and a token committed and then removed in a throwaway repo. Control of the control: switching `no-skipped-test` off makes the self-check fail. The token is assembled at runtime, so the repo never holds one, and the workflow repo scans its own history too.
- **gitleaks v8.30.1** (fixes CVE-2026-63728), built in CI with `go install`, so the Go checksum database verifies it; no binary hash typed by hand.
- **The secret scan's first run on this repo: 2 findings, both false.** `generic-api-key` read the cookie test `'Path=/api', 'Max-Age=86400'` as the keyword *api* followed by a 13-character value: the session lifetime in seconds. Same line, two commits: the squash commit of PR #10 and its original branch commit, still on the Mac. The scan ran locally *before* the push, in the same `&&` chain, so the chain stopped and nothing red reached CI. Fixed with `.gitleaks.toml`: the default rules plus one exception, limited to that rule and to a value that is exactly `Max-Age=<digits>`, with the reason written next to it. Fingerprints in `.gitleaksignore` would have been the lazy option: they name one commit, and the next edit of that line would raise it again.
- **Released:** `qavant-qa-workflow` PR #11 merged, tag **v1.2.0**, moving tag `v1` follows it, so Qavant Pay picks it up without touching its CI. The self-check passed on the Mac (with gitleaks installed, both secret-scan controls ran instead of being skipped) and in CI in 40 s.
- **Required checks (5 now):** the ruleset got *Guardrails / Test lint* and *Guardrails / Secret scan* next to the three from 6.9. It was applied one step early, before the first run that reports those names; PR #90 then reported exactly these names, so nothing was blocked. The right order is still: first see the check names in a green run, then require them.
- **Proven in PR #90:** all 5 required checks green. Test lint 8 s, Secret scan 35 s (gitleaks built from source included), and the API pagination test asserted its 3 pages against the deploy preview. The lesson PR carried the `ai-lesson` label, so the gate checked that L-007 was really added.

### 6.11 A test must say what it proves, and must pass five times (W3, 8 Dec 2026)
- **What:** `qavant-qa-workflow` v1.3.0 adds the QA gate and burn-in. **QA gate** (required check *QA gate / Traceability*): every test a PR *adds* names a requirement ID in its title or a describe around it, the ID is defined in `docs/requirements.md`, a qa-trace mentions it, and a trace the PR touches has its sections (status, requirement, human decision, seen failure, lessons). Titles are read from the syntax tree, not with a regex, so `test.describe`, `it.each` and template literals count. **Burn-in** (inside *Playwright vs Netlify deploy*): every spec the PR touches, directly or through a page object, fixture or mock it imports, runs 5× with no retries against the deploy preview.
- **Why "new tests only":** measured first. **94 of 244 tests (39 %) carry a requirement ID**: unit 32/93, integration 6/30, API 14/41, E2E 42/80. Requiring IDs everywhere would have turned the first PR red for old debt and taught people to switch the gate off. So the gate stops *new* debt, and `--debt` prints the old one on every run. A renamed test is a new test, so the debt cannot be dodged by editing titles.
- **Replayed on six past PRs:**

  | PR | new tests | gate |
  | --- | --- | --- |
  | #86 R1 Home, the first feature built with the workflow | 33 | ✔ passes |
  | #85 F1/F2 security fix | 14 | ✘ 11 tests without an ID |
  | #52 a11y | 9 | ✘ 9 without an ID |
  | #51 History | 20 | ✘ 11 without an ID, no trace, IDs not yet defined |
  | #50 Transfer | 26 | ✘ 7 without an ID, no trace, IDs not yet defined |
  | #90 W2 | 0 | ✔ (only edits) |

  The gate separates the work done with the workflow from the work done before it, which is what it is for.
- **First real finding: my own work from this morning.** The test for **API-07** (#75, nightly) had no trace. Written now as `docs/qa-trace/API-07-nightly.md`, marked as written after the fact, built only from the PR, this journal and the commands run at the time.
- **Burn-in seen failing:** a test made flaky on purpose (green on run 1, red on run 4). A normal run: **1 passed**. Burn-in: **4 passed, 1 failed, exit 1**. With no retries, flakiness cannot hide behind a second attempt.
- **Burn-in scope:** R1 replayed: a change to the shared `mock-bank.ts` touches 13 specs; above `--max 10` only the 5 specs that changed themselves are burned in (the whole suite already ran once in the same job). History #51 replayed: `fixtures.ts` changed, so the 4 specs importing it join the 3 changed ones.
- **The gates test themselves:** the workflow's self-check builds a throwaway repository and runs 9 QA-gate cases (old test edited ✔, renamed without an ID ✘, undefined ID ✘, trace without "Seen failure" ✘ …) and 5 burn-in cases (a mock two imports away picks the right spec and not the other one). Control of the control: switching off the trace check or the import graph makes the self-check fail.
- **PR template** (`.github/pull_request_template.md`): what and why, requirement IDs, tests per layer, *seen failure*, qa-trace, **AI use** (what the AI proposed, what a human changed). The gate checks the tests and the trace; the template asks for what a machine cannot check.
- **CI wiring, proven:** the Playwright container gets `git` and the full history for the burn-in. PR #91 touched no spec, so its burn-in said "nothing to burn in". Throwaway draft PR #92 changed one line in `pin.spec.ts` and was closed without merging: the burn-in picked exactly `tests/e2e/pin.spec.ts (changed)`, ran it 5× against the deploy preview, **45 passed in 26 s**. The Playwright job went from 1 min 46 s to 2 min 20 s: that is the price of burn-in for one spec.
- **Required checks: 6.** *QA gate / Traceability* (11 s in PR #91) joined the ruleset after its name was seen in a green run, the right order this time (compare 6.10).
- **Debt, as an issue:** the 150 tests without a requirement ID are tracked in **#93**, not hidden by the gate.

### 6.12 Every mutant killed, every fault re-runnable (W4, 8 Dec 2026)
- **What:** `qavant-qa-workflow` v1.4.0 makes "no test without a seen failure" a machine check. **Mutation gate** (required check *Mutation / Logic layer*): StrykerJS on the logic files a PR touches; every mutant killed, or disabled with a reason. **Fault injection** (`faults.mjs`): the seen failure of an E2E test as a file next to its trace, re-runnable at any time; the QA gate checks that every recorded fault is KILLED and still fits the code.
- **Baseline of `packages/core`:** 630 mutants, **93.17 %**, 41 survived, 2 never reached by any test. Triage of all 43: 22 real test gaps, 10 equivalent mutants, 9 demo labels nobody checked, 2 lines of dead code.
- **My first fix was wrong, and the measurement showed it.** I disabled the equivalent mutants with `// Stryker disable next-line <mutator>: reason`, 55 mutants in all, score "100 %". Then I counted what the disables covered: a disable switches off *every* mutant of that mutator on the line. The 55 hid **41 mutants that the tests kill**, among them the transaction types `'income'`/`'bills'` the History filters depend on. All disables removed; each equivalent mutant was removed by rewriting the code so it cannot arise (`/\s/g` instead of `/\s+/g`, `now < (lockedUntil ?? -Infinity)` instead of a redundant null check, dead flooring deleted). → lesson **L-008**.
- **Result: 100 % of 613 mutants, 0 survived, 0 uncovered, 0 disabled.** 213 → 237 unit tests. The tests were written for the survivors, not for coverage: boundaries tested on one side only (the whole balance *can* be sent; a note of exactly 140 and a search of exactly 50 characters pass), "any single error blocks Review", 4 of 7 bank names never checked (now against check digits computed by an independent BigInt oracle), the empty-sandbox id path no test reached, and a seed whose "newest first, all in the past" also held with every transaction booked in the same second.
- **Two requirements existed only in code** and are now written down: **TRF-10** (field limits; any single error blocks Review; €1,000,000.00 server maximum) and **HIST-05** (search length 50).
- **A finding about the machines, not the code:** the Mac and the lab container run in Europe/Bratislava, CI and Netlify in UTC. The bank-day tests could only fail on a machine that is *not* in Bratislava, so the mutation result depended on the laptop. Unit tests now always run in **Pacific/Kiritimati** (UTC+14), where the calendar day differs from Bratislava's for 13–14 hours a day. First set in a setup file, the zone did not reach the test processes Stryker starts; one mutant, run both ways, showed it; it is now set in `vitest.config.ts`, in the main process, before any test process starts.
- **Faults of R1 re-run as a file:** E1–E7 from the R1 trace written as `docs/qa-trace/R1-home-dashboard.faults.json` and run through the tool: **7 of 7 KILLED by the named test** in 2 min 48 s. Four controls, none counted as a kill: a fault the named test cannot see → **SURVIVED**; a fault that breaks the build → **INVALID** (L-006); a `find` that is not in the file → **NOT INJECTED** (L-005); a test title that matches nothing → **BASELINE**.
- **The W3 gate on W4's own work:** the 13 new tests named TRF-01, TRF-03, TRF-08, TRF-10 and HIST-05, which no trace mentioned, so the gate was red until `docs/qa-trace/W4-logic-mutation.md` recorded every survivor and the test that kills it. Debt: **107 of 257** tests carry an ID (was 94 of 244).
- **Supply chain:** Stryker 10.1.1 brought `minimatch` 10.2.6 and `qs` 6.15.1 (moderate advisories) via a dashboard uploader we do not use. Overridden to minimatch 11.0.10 and qs 6.17.1, and Stryker verified to work with them: `npm audit` 0.
- **Released:** `qavant-qa-workflow` PR #13, tag **v1.4.0**, `v1` moved; the self-check (now with fault-injection, faults-file and mutation cases) passed on the Mac and in CI in 1 min 11 s.
- **Proven in PR #94:** all 7 required checks green; *Mutation / Logic layer* took 1 min 8 s in CI (6 touched files). On the Mac, the full layer: **100 % of 613 in 43 s**, and every file restored from Stryker's backup afterwards.
- **A check that checked nothing, found in the output:** the command I gave ran the QA gate locally *before* `git commit`. The gate reads commits, so it reported "0 new tests … 94 of 244", while 13 new tests sat staged. CI judged the committed PR correctly, but the local run was a green light about nothing, and the tool did not say so. Fix in the workflow (v1.4.1): the gate fails when test or trace files have uncommitted changes, instead of quietly ignoring them.
- **Cost in CI:** the full logic layer takes 2 min 18 s; a PR that touches one file takes a fraction of it, and a PR that touches no logic file reports "nothing to mutate".

### 6.13 A failed run explains itself, without leaking (W6, 8 Dec 2026)
- **Order for tonight, decided by Peter:** W5 (golden set, results per model) is **postponed**; it needs API access to several models. Then W6 → W7 → the v1.0 items.
- **What:** `qavant-qa-workflow` v1.5.0, `triage.mjs`. When the Playwright job fails (PR or nightly), the JSON report becomes evidence per failing test: attempts (`failed → passed` is flaky), the error, the test's own stack frames, the end of its output, the files the PR changed. Then a **first guess** from patterns: *environment*, *flaky*, *test bug?* (an assertion failed, only the test changed), *real bug?* (only the app changed), else *unsure*. It goes to the job summary, an artifact with one ready prompt per failure (`prompts/triage.md`), and, for the nightly run, into the issue itself.
- **Masking first, then writing.** Cookies (but not `Path` or `SameSite`, which help the diagnosis), bearer/basic credentials, URL passwords, GitHub/Anthropic/AWS/Netlify tokens, JWTs, private keys, long random strings, and the value of every environment variable whose name says secret. Triage refuses to write a summary that masking would still change.
- **Three findings from running it on real data, not on examples:**
  - The session cookie of Qavant Pay is a **UUID with dashes**. The rule for long random strings never saw it (the runs between the dashes are 12 characters at most). In `qp_session=…` the name rule caught it, but a bare sandbox id in a log would have leaked, and that id is exactly the secret of finding F1 (#83). UUIDs are masked now, and the self-check plants one.
  - `PWD` matched the pattern for passwords, so every file path came out as `«env:PWD»/…`. Paths are not passwords: an explicit list of non-secrets.
  - Playwright reports spec files relative to its `testDir` (`e2e/x.spec.ts`), the PR diff relative to the repository (`tests/e2e/x.spec.ts`). The guess "only the test changed" could never fire until the paths were made comparable.
- **Proven locally on a real report:** a failing test with a session cookie and a planted `QP_TEST_API_KEY` in its message and output, and a test that passes only on retry. Output: the cookie and the key masked (0 occurrences in all three files), the flaky one guessed *flaky*, the other *test bug?* once only the test file was changed on a branch.
- **The self-check plants 11 kinds of secret at runtime** (none is ever in the repository) and checks that none survives, that the evidence a person needs stays readable (test path, IBAN, amount, short commit, cookie attributes), and every guess. Control: switching off the cookie and token rules makes it fail, naming the leaked kinds.
- **Known risk, written down:** the raw HTML report and the traces in the job artifacts are **not** masked; a trace records request headers, the session cookie included. They are throwaway demo sandboxes (24 h cookie, fake money), artifacts need a GitHub login and expire after 14 days. The triage is what should be read and shared, not the raw trace.
- **Proven in CI (draft PR #97, closed without merging):** an API test against the deploy preview failed on purpose with the *real* `Set-Cookie` in its message. The downloaded triage: **0 unmasked session cookies**; `Max-Age=86400; Path=/api; HttpOnly; Secure; SameSite=Strict` stayed readable.
- **And one more finding from that run:** the guess was *unsure* instead of *test bug?*, and the summary had no "changed in this PR" line: the triage had not seen the diff. In the Playwright container git refuses a workspace owned by another user unless `safe.directory` is set, and I had set it only inside the burn-in step, which a failed run skips. Two fixes: the PR job trusts the workspace right after checkout, for every step; and the triage now **says in the summary** when it could not read the diff (it only logged it, so the weaker guess looked like a normal one). Also: runner paths (`/__w/…`) in stacks become repository paths. `qavant-qa-workflow` v1.5.1.
- **Proven again (draft PR #99):** with both fixes, the deliberately failing test got **test bug?** and "changed in this PR: 1 file, including this test"; repository paths in the stack; 0 unmasked cookies, also in the Playwright call log (`cookie: qp_session=«masked»`), a format no example had.
- **The first real catch, unplanned:** the same run had a second failure nobody had asked for: `auth.spec.ts:41` (*a correct PIN is refused while locked*, `/api/account` must stay 401) failed and passed on retry. On a lockout test that question matters: a 200 would have been a way around the lock. The masked evidence answered it in a minute: `read ECONNRESET` on the request, no response at all; the network, not the lock. Before W6, the CI retry would have turned it green and nobody would have known. It also showed a weak guess: *flaky*, which sends people to the test. Network evidence now wins over "passed on retry" (*environment*, the retry noted), with this case in the self-check. `qavant-qa-workflow` v1.5.2.
- **Nightly issue:** the masked triage is appended in a collapsed section, cut below GitHub's limit with a pointer to the artifact. 3 unit tests (API-07), each seen failing against a hand mutant.

### 6.14 The workflow in a second repository (W7, 9 Dec 2026)
- **Why:** a workflow that only works in the project it was built in is a set of scripts. W7 adopts it in **qavant-tests**, chosen by Peter because it is the most different repository: Playwright only, no application code of its own, a synthetic monitor of the live site qavant.dev in three browsers, with a CI bot that commits `status.json` straight to `main`.
- **`init.mjs`** (`qavant-qa-workflow` v1.6.0) reads a repository and writes the config, an empty lessons file, `AGENTS.md`, `CLAUDE.md`, requirements and trace folders, the PR template and the CI caller; dry run by default, never overwrites, and ends with an adoption report. It does not edit the project's own test job: burn-in and triage go into the job that knows how to reach the app.
- **Checked against the hand-made setup first:** run on a copy of Qavant Pay without its config, init found the same stack, the same four layers (runner and folders), the same logic layer `packages/core/src` and the same requirement prefixes. What it could not know: the commands that need a database (`npm run test:db`), and the **7 fixtures** (page objects, the mocked bank, axe) the AI must use. That is the honest boundary: init gets the structure, a human adds the knowledge.
- **A new project starts with no lessons.** The lessons parser refused an empty file, which would have forced a made-up L-001, a fake rule. Empty is valid now; `AGENTS.md` says how the first lesson is made.
- **The adoption report on qavant-tests: 7 lint findings in 10 files.** Six were style that hides risk (`networkidle`, `page.$$eval`, a one-shot `getAttribute`, branches in tests). One hid a real gap: the accessibility test skipped the language click for Slovak, "the default", but the site picks its language from the browser, and Playwright's browser is `en-US`. So the run labelled **SK most likely audited another language**. The click now always happens and is asserted. (qavant.dev is outside this workspace's network, so the fixes are verified on the Mac and in CI, not here.)
- **And a gate that could not fail.** The test step runs with `continue-on-error` so that `status.json` is always published; nothing turned the run red afterwards, so **a PR with failing tests got a green check**, while the README said "a red run is a blocked merge". `main` had no required checks either. Now the run fails at the end, after publishing, and a ruleset requires the checks, with a bypass for GitHub Actions so the status bot can still push. If that bypass were wrong, the existing "status.json is fresh" step would turn red: the mistake cannot stay silent.
- **Debt measured, not forced:** 0 of 34 tests carry a requirement ID. The QA gate judges only new tests; the areas (SMK, A11Y, I18N, SEO, FORM, RESP, VIS, API, DATA) are in `docs/requirements.md`.
- **Self-check:** init on a Playwright-only repository and on a monorepo, dry run writes nothing, a second run never overwrites; breaking the folder detection makes it fail.
- **Proven in CI (qavant-tests #3):** the first burn-in in the new repository caught what the adoption report could not: two form tests waited for `load` (the 3D hero, fonts, images) and timed out 2 times in ~260 loads. They test the form, not the page: they now wait for the DOM and the form itself, and the smoke test keeps the page-load check. On the way, the burn-in step set `HOME=/root` like the test step and so read another `.gitconfig`: git refused the workspace again. Every git error of the workflow now carries the `safe.directory` fix (`qavant-qa-workflow` v1.6.1).

### 6.15 The bot may not bypass, so it gets its own branch; and a burn-in that blamed the tests for the network (W7, 9 Dec 2026)
- **The ruleset with a bypass for the status bot was refused (HTTP 422):** on a personal account GitHub Actions cannot be exempted from a ruleset; that needs an organization. Two honest options: no ruleset (and the README's "a red run is a blocked merge" stays untrue), or the bot stops writing to `main`. **Decided by Peter:** `status.json` goes to its own branch `status`; `main` takes only PRs with green checks. The site (qavant#30) reads the file from that branch; the run counter and the `api-ui-consistency` test read the published file. The publish step pushes with three attempts and a rebase between them, and a separate step fails the run when the published file is older than an hour. Tested first against a bare remote: create, update, nothing to publish, stale file caught, counter 126 → 127 → 128, `main` untouched.
- **My mistake, and it reached production.** The command I gave Peter created the branch with `git push origin $COMMIT:refs/heads/status`. In zsh `:r` after a variable is a modifier ("remove the extension"), so the refspec became `795f…65fefs/heads/status` and the push failed. I had chained the phases with `;`, not `&&`, so the next phase ran anyway: **the site PR merged while the branch it reads did not exist**, and qavant.dev showed its fallback numbers, labelled DEMO, until the branch was created. Under rule D4 ("no number without proof from CI") that is exactly the state the site must not be in, even if the label kept it honest. Two rules for every command from now on: variables in braces and quotes (`"${COMMIT}:refs/heads/status"`), and dependent steps only with `&&`, with the data before the code that reads it.
- **Then the burn-in of the status-branch PR (qavant-tests #4) failed twice, on different tests:** once `net::ERR_TIMED_OUT` (`accessibility.spec.ts`), once no `DOMContentLoaded` in 45 s (`contact-form.spec.ts`, the test that was just fixed to wait less). 184 of 185 runs passed each time; the `api-ui-consistency` test against the live site was among them. The change touched `tests/fixtures/constants.ts`, which almost every spec imports, so all specs were burned in.
- **One rerun, decided on evidence, then no more.** The first failure was a TCP timeout before any page, so one rerun was a reasonable test of "chance". The second failure made it a pattern; a third run would have been "retry until green", which the burn-in forbids. So: measure.
  - `index.html` has no external blocking script or stylesheet, only inline scripts: `DOMContentLoaded` depends on the HTML document alone. Both failures are the same thing: **the document request hung**.
  - 300 requests from Peter's Mac: 300 × 200, the slowest 0.69 s.
  - The 20 runs before: the same hang in 5 of them; in the normal runs one per few runs, turned green by `retries: 2` and visible only as "1 flaky"; in burn-ins about one per run of 185 loads. Not the site as Europe sees it, and not the tests: the path from the GitHub runners to the site.
- **The tool was wrong, not the tests.** "Fix the cause; do not add retries" sent people to fix tests that were fine. Ignoring such failures would be worse: an environment that cannot load the page cannot judge anything. `qavant-qa-workflow` **v1.7.0**: a run whose page never arrived (`page.goto` with `net::ERR_*` or a navigation timeout, read from that run's JSON report) is listed apart, as a warning and in the job summary, and does not fail the burn-in while such runs stay within a budget (2 % of the runs, at least one) and **no test hits them twice** (a wrong URL fails every time). Any other failure fails it as before; above the budget the burn-in says it **cannot judge** and points at the environment; a red run with nothing failed in the report (a spec that does not compile) never passes; without a fresh JSON report every failure counts, so nothing changes for a project that does not opt in. `AGENTS.md` says it too: do not "fix" a test for a lost page, and never relax the budget to get a green run.
- **Proven:** ten verdict cases in the self-check, each with a control (an assertion next to a lost page, an assertion that mentions `page.goto`, a test timeout, the same test twice, over the budget, colour codes around the message); removing the repeat rule or the colour stripping makes it fail. And on real Playwright runs (thrown navigation errors, the browser download is blocked in this workspace): clean → pass; one lost page in 10 → pass with a warning; the same test twice → fail; two tests over the budget → cannot judge; an assertion → fail; no JSON report → fail as before; a spec that does not compile → fail.
- **Released and used the same morning:** v1.7.0 tagged, `v1` moved, `AGENTS.md` re-rendered in both repositories (the `ai-rules` check compares it with the template, so moving the tag without that would have turned both red). On #4 the new burn-in ran 8 specs × 5 and **lost no page at all**: the green is a clean pass, not the budget at work. The budget has been proven on real Playwright runs here, not yet on a real lost page in CI; the first one will show up as a warning in the job summary.
- **Read before merging, and a bug in my own publish step.** Merging #4 starts a push run, and the dispatched run I planned would publish at the same time. Both change the one file, so the rebase in the retry loop stops on a conflict (`|| true` hid it), and the next push sends the *other* run's commit, which is already there: "published", while our numbers were lost. Rewritten: the run that loses the race resets to what was published and commits again, with the counter one above the winner. Proven against a bare remote with a forced race (a pre-push hook publishes the other run first): 126 → 127 (A) → 128 (B), both commits on the branch. And the counter step swallowed every fetch error: a network blip would have restarted the counter from the frozen copy on `main` and published it. Now a missing branch (`ls-remote` exit 2) starts from that copy, an unreadable one fails the step, and publishing is skipped. No dispatch after the merge either: the push run is the proof.
- **Qavant Pay** writes its JSON report to `reports/playwright.json`, so its burn-in keeps the old behaviour until `pr.yml` passes `--report reports/playwright.json`; left for a later PR, on purpose, so this one changes no gate here. `AGENTS.md` re-rendered for the new burn-in rule.
- **Next:** merge #4, then the ruleset on `main` with no bypass, a dispatched run to prove the bot still publishes with it, and the first PR under the ruleset removes the frozen `status.json` from `main`.
- **Open:** a hypothesis, not a finding: the burn-in hits the site right after the full suite (~380 loads, then ~185 more in three minutes from one runner); a host that throttles new connections per IP would look exactly like this. Worth testing once, against the Netlify logs, before blaming the runners.

### 6.16 W7 closed: `main` in qavant-tests takes only PRs (9 Dec 2026)
- **Ruleset 29096846 on `main`, no bypass:** no deletion, no force push, only PRs, and five required checks (`test`, AI rules, Test lint, Secret scan, Traceability). Peter is the owner and gets no exception either.
- **A control for the control:** an empty commit pushed straight to `main` was refused (`GH013: Repository rule violations`). Without it, "ruleset active" would be only what the API answered.
- **The bot under the ruleset:** a dispatched run published to `status` (age 0.0 h). The counter moved through three different runs without a gap: 127 (push after #4), 128 (dispatch), 129 (push after #5).
- **The first PR under the ruleset (#5)** removed the frozen `status.json` and the `paths-ignore` that existed only for the bot's commits, and ignores the file so a local run cannot commit it back. Five green checks, merged, no exception. The README sentence "a red run is a blocked merge", written long before it was true, is now true.
- **What W7 proved:** the workflow went into a second repository through `init` and then found what a hand-made setup had hidden: 7 lint findings, a gate that could not fail (`continue-on-error`), two load timeouts in the form tests, the `HOME`/`safe.directory` trap, the 422 limit of personal accounts, a burn-in that blamed tests for the network (v1.7.0) and a race in my own publish step. **What went badly:** two of my commands. The zsh `:r` with `;` put the site on its fallback numbers for a while, and a rebase behind `|| true` would have reported a publish that did not happen. Both are fixed, and both are rules now: braces and `&&` in every command, and no `|| true` behind a step whose result matters.
- **Open:** the v1.7.0 budget has not yet met a real lost page in CI; Qavant Pay opts into it with `--report reports/playwright.json` in `pr.yml`; the Netlify throttling hypothesis.

### 6.17 Three screens into the shell, every colour into tokens, and a button the tests could not see (#76, 9 Dec 2026)
- **Plan first** ([qa-trace](qa-trace/V1-76-shell-and-tokens.md)): seven risks, four questions answered by Peter before any code. History and Detail count as Home; the navigation shows only on the transfer form, never while money is reviewed or confirmed (the draft is not stored, so a stray tap would lose it); the guard covers every palette colour, not only hex; and the contrast "script" that `tokens.css` promised, but nobody had written, becomes a test. New IDs: **VIS-02** (shell), **VIS-03** (tokens and contrast).
- **Tests first, seen red:** the token test found **18** palette colours outside `tokens.css`, not 9: the PIN screen (including its error red from the old palette, F1), Detail's lime pill under violet text (F2), the transfer banner, the brand mark, the shell's glass and the page glows. Three shell tests failed for the right reasons. Then the code: the screens inside `AppShell`, Home current for sub-pages, `nav={false}` on review and success, the screens' own padding handed to the shell, translucent colours derived with `color-mix()`.
- **All green, and still wrong.** 84 mocked E2E tests and the axe suite passed. The screenshots did not: on a Pixel 7 the floating navigation covered **Review transfer** (button 748–804 px, bar from 767 px). Playwright scrolls an element into view before it clicks, so no test could notice. The overlap is now an assertion; it failed (804 > 767) before the fix, a sticky button above the bar.
- **Seen failures:** six faults in [`V1-76-shell-and-tokens.faults.json`](qa-trace/V1-76-shell-and-tokens.faults.json): History without the shell, no current tab, the navigation left on review, the button under the bar, the old red back on the PIN screen, the PIN dot outline below 3:1. All six KILLED by the named test. A comment I wrote naming the old red was caught by the guard as well; the guard reads comments, and that is right.
- **Ran before the PR, not only in CI:** the whole mocked suite and the faults against a real Chrome in the assistant's workspace, with before/after screenshots in the trace. Until now a UI change was first seen in CI.
- **Also in this PR:** Qavant Pay opts into the v1.7.0 burn-in (`--report reports/playwright.json`), as left open in 6.15.
- **Process lesson:** when layout is the change, green tests are not enough evidence: look at the screens, and turn what you see into an assertion.


### 6.18 Security finding: anyone could fill the database with sandboxes (#77, 9 Dec 2026)
- **The finding:** `POST /api/session` creates a seeded sandbox (13 rows) for every request without a cookie, and `POST /api/demo/session` does it for every request at all. A loop of `curl` fills the free Neon database; the only bound was the 24 h cleanup. Severity medium: no data exposure, but the demo can be taken down for everyone by one script.
- **Plan and decisions** ([qa-trace](qa-trace/V1-77-rate-limit.md)): eleven risks, among them the second door (`/api/demo/session`), one IPv6 subscriber owning a whole /64, the IP becoming stored personal data, a client choosing its own address through a header, and CI locking itself out (one run creates about 50 sandboxes from one runner). Peter decided: count in our database, a CI token in a header, a global cap of 5 000 live sandboxes, and **1** new sandbox per client per hour (I suggested 30; the consequence, a second visitor behind the same NAT waiting up to an hour, is written in the trace and shown to that visitor in words).
- **Design:** the limit lives inside the one SQL statement that creates the sandbox: still **1** round trip, and atomic, so ten parallel requests at a limit of 3 create exactly 3. The client is an HMAC of its IPv4 address or IPv6 /64, keyed from `DATABASE_URL` (no new secret), kept one hour. The address comes from Netlify's `context.ip`; any header the client sends is dropped. A full demo refuses with 503 and does not cost the visitor their hour. The CI token (compared in constant time, at least 32 characters) skips only the per-client limit, never the cap.
- **Tests first, seen red, then 9 faults:** the first fault run had **one survivor**: deleting the client's `x-qp-client-ip` did not matter as long as the platform gave an address, and no test covered a request without one. The test was extended; 9 of 9 killed. The rest of the evidence is in the trace: 308 unit and integration tests on real Postgres, 86 mocked E2E.
- **The API tests ran before the PR, against a local HTTPS stand-in for Netlify** (the bundled function, the client address from the socket, real Postgres). It found the second surprise: a request context made inside the Playwright test runner inherits the config's headers, so the "anonymous" requests carried the CI token and the limit test saw 201, 201. And without the token, 34 of 49 API tests fail on 429, so the config now stops a CI run that has no token, with the reason, instead of 34 confusing failures. The inherited header became lesson **L-009** (in `AGENTS.md` now).
- **The app tells the visitor why:** a refused start used to show "Qavant Pay is not reachable right now". Now: "A new demo was started from your network recently. Please try again in 18 minutes", or "The demo is full right now".
- **Before the merge:** Peter creates the token and sets it as a GitHub secret and a Netlify variable; it never goes through the chat.
- **The first PR run failed in ten tests, and none of them said why.** They create their sandbox in `beforeEach` without checking the answer; the deploy preview did not accept the token yet, so the setup got 429, no cookie, and every test failed later with 401. Two changes: the run now starts with a **preflight** (`tests/playwright-setup.ts`) that creates two sandboxes with the token and, if either is refused, stops the whole run with one message naming the Netlify variable, its scope, its deploy context and the redeploy; and the token is compared without surrounding whitespace, since a value pasted into a settings page or piped into `gh secret set` easily gains a newline. Both tried against the local stand-in: without a server token the run stops with "new sandboxes: 201, 429"; with a token that carries a newline, 49 of 49 pass.
- **Then the preflight said "not accepted" three more times, and setting the variable turned into its own lesson.** `netlify env:set … --secret` with several contexts (CLI 27.25) printed nothing and returned exit 0, with every context in one call and with one call per context, yet `env:list` showed no such variable; `env:unset` of a probe variable did nothing either; a plain `env:set` of a probe worked. Every attempt cost a deploy and a CI run, because "not accepted" has three causes that look the same from outside: the function has no token, it has a different one, or the header never reaches it. So the server now **says which**: a request that sent a CI token and is still limited gets an `X-QP-CI-Token` answer (`server-has-no-token`, `mismatch; sent=…; server=…` with 8-hex SHA-256 fingerprints, or nothing, which means the header did not arrive); a normal visitor sends no token and gets nothing extra. Proven on the stand-in for all three: no token → `server-has-no-token`; another token → `mismatch; sent=790ddab0; server=f17daf10`; the right one → 49 of 49.
- **The server's answer found it within minutes: `server-has-no-token`,** reproduced from Peter's Mac with `curl` and a made-up token, so not a CI problem. The variable was in Netlify, listed for every context, and the function still did not see it, while it saw `DATABASE_URL`. The difference: the token had been set per deploy context and as a secret, and both are paid Netlify features (scopes and per-context values are for Pro and above), while the team's payment was overdue. Set once more as a plain variable, one value for all contexts, all scopes, the same `curl` answered `mismatch` (a made-up token against the real one): the function saw it. **Lesson for setting secrets: test that the running code sees the value, not that a settings page or a CLI lists it** (the CLI had listed the variable while the function had none).
- **Then the burn-in, three times, always the same cause.** The main suite passed (145); the burn-in of the touched specs failed on one run in 440, 185 and 440: three `apiRequestContext.post: read ECONNRESET` and one mocked E2E test that waited in vain for its message. Its trace showed why: HTML and CSS arrived, the JS bundle started (200) and was cut off (`net::ERR_CONNECTION_RESET` in the console), so the app never started; `page.goto` still passed because a failed script does not block `load`. Every failure was a reset connection from the runner to Netlify, none was a test or the app. One evidence-based rerun, then no more: the tool learned instead. **qavant-qa-workflow v1.8.0** counts an API request whose connection broke before an answer (`ECONNRESET`, `ETIMEDOUT`, `EPIPE`, `socket hang up`) like a page that never arrived: reported apart, same budget, never twice for one test; a refused connection or an unknown host still fails (a wrong address fails every run). Still open, written down: a page that "arrives" with its JS bundle cut off fails later on an assertion and is not recognised yet; that needs the fixture to record failed same-origin requests.
- **The pattern across two repositories** (qavant-tests on 9 Dec, here on 10 Dec): resets and hangs between GitHub's runners and Netlify, seen almost only in burn-ins, which send several hundred requests from one runner in a few minutes. A host that throttles connections per address would look exactly like this; whether the overdue payment plays a part is unknown. Next step written down, not guessed: compare the burn-in's failure rate with the nightly run's against production.


### 6.19 A strict CSP, and the local server that never sent it (#37, 10 Dec 2026)
- **Plan** ([qa-trace](qa-trace/V1-37-csp.md)): first read what the built app needs. One script and one stylesheet from `/assets`, local fonts, no inline code, no `eval`, no `data:` URL; React sets styles through the CSSOM. So the strictest policy fits: `default-src 'none'` and `'self'` only where something is needed, `base-uri`, `frame-ancestors` and `object-src` `'none'`. Peter decided: enforce at once, no report endpoint (the tests guard it), HSTS one year with subdomains and no preload, and the same policy on deploy previews (Netlify's drawer is blocked there too).
- **The risk nobody would have seen:** `vite preview`, the server of every local E2E run, does not read `netlify.toml`. Every local run would have passed without a CSP, and a violation would have surfaced first in CI or in production. Now one reader (`scripts/netlify-headers.mjs`) gives the same headers to Netlify's file, to `vite preview` and to the tests.
- **Every E2E test is now a CSP test:** the fixture listens for `securitypolicyviolation` and fails the test on any violation of ours. Netlify's preview tooling is forgiven by the host it loads from or by the script it came from (`/.netlify/…` on our own origin); a unit test holds the controls (our own inline violation, a third-party image, a look-alike path on another host, `eval` are never forgiven).
- **Seen failures:** without the headers the injected inline script **ran**. Five faults, all killed: `'unsafe-inline'`, HSTS off, a tracking pixel in the page (killed by the shell test, which knows nothing about CSP: that is the point of the fixture), the local server not sending the headers, the policy header renamed. One fault of mine was first INVALID: it left a variable unused, the build failed and no test ran (L-006 again, caught by `faults.mjs`).
- **Locally:** 307 unit tests, 88 mocked E2E with the CSP enforced, axe included, all green.

---

## Numbers (after R0, 29 Oct 2026)

| Layer | Tests |
| --- | --- |
| Unit (Vitest) | 160 |
| Integration, real Postgres (Vitest) | 46 |
| API (Playwright request, preview + production) | 44 |
| E2E UI, mocked API (mobile) | 50 |
| E2E live against deploy preview + Postgres | 9 |
| Accessibility, axe + keyboard (mobile + desktop) | 18 |
| **Total** | **327** |

Mutation tests so far: **24 deliberate bugs**. 22 caught right away; 2 survived (double-click guard 2.4, reconnect retry P.4) and both led to stronger tests that now catch them.
Lab reproductions: every one is paired with a control run that must fail (R.3).


## Numbers (after PR #52)

| Layer | Tests |
| --- | --- |
| Unit + integration (Vitest, real Postgres in CI) | 191 |
| API (Playwright request) | 40 |
| E2E UI, mocked API (mobile) | 41 |
| E2E live against deploy preview + Postgres | 9 |
| Accessibility, axe + keyboard (mobile + desktop) | 18 |

Mutation tests so far: 12 deliberate bugs. 11 were caught right away; 1 survived (double-click guard) and led to a stronger test that now catches it.
