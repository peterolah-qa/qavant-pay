# QA trace · R1 · PIN + Home dashboard (#62)

**Status:** 5 · merged in #86, proven on the deploy preview and on production (139 tests, 0 skipped; journal 6.8)
**Workflow:** [qavant-qa-workflow v1.1.0](https://github.com/peterolah-qa/qavant-qa-workflow/tree/v1.1.0), prompts [test-design](https://github.com/peterolah-qa/qavant-qa-workflow/blob/v1.1.0/prompts/test-design.md) + [layer-filter](https://github.com/peterolah-qa/qavant-qa-workflow/blob/v1.1.0/prompts/layer-filter.md)
**Inputs read:** issue #62, `docs/design/PRD.md` (Screen 1), `docs/design/home_dashboard.png`, `apps/web/src/screens/DashboardScreen.tsx`, `api/lib/views.ts`, `packages/core/src/seed.ts`, `transfer.ts`

## 1 · Requirement

From #62: balance card ("Welcome back, holder", operational ID derived from the sandbox, total balance, eye toggle to hide amounts, remembered per session, trend vs previous month computed from transactions), currency pockets (EUR only until R5), action deck (Send, Request, Convert), active card widget (from R4), recent activity: 4 items with channel tag (POS · P2P · TAP · AUTO), category, date, status (Completed · Settled · Recurring), signed amount, "See all". Transactions get `channel`, `merchant`, `status`; seed updated; migration safe for existing sandboxes. Dashboard stays 1 request.

Plus the rest of #33: **AUTH-06, DASH-02, DASH-03**.

## 2 · What can go wrong (risk analysis)

| # | Risk | Why it matters here |
| --- | --- | --- |
| K1 | **The operational ID leaks part of the session secret** | The session cookie *is* the sandbox UUID. Deriving the visible ID by cutting the UUID would print part of a bearer secret on screen. See finding F1: transaction IDs already do this |
| K2 | **"Hide amounts" hides them only visually** | Amounts left in the DOM are still read by screen readers, copied, and visible in the accessibility tree; a half-hidden screen (balance hidden, recent amounts visible) defeats the purpose |
| K3 | **Trend is wrong at boundaries** | Month boundary in Europe/Bratislava (and DST), previous period with zero balance (division by zero), negative trend, rounding to one decimal |
| K4 | **Trend number is decorative** | The design shows "+8.4 %". The seed has 20 days of data and would really give about +86.6 % over 30 days. Showing a fixed "+8.4 %" would be the same class of dishonest claim the design review rejected (R.0) |
| K5 | **New fields break existing sandboxes** | Rows written before the migration have no `channel`/`merchant`/`status`; a dashboard read must not fail for a visitor who opened the app yesterday |
| K6 | **Performance budget regresses** | Trend and pockets tempt a second query or a second request; budget is 1 request and 1 SQL round trip for reads |
| K7 | **Buttons that do nothing** | Request and Convert (R5) and the card widget (R4) do not exist in v1.0; a dead button is a usability and honesty bug |
| K8 | **Tags/status mapping drifts** | Channel and status labels computed in the UI and the server separately can disagree |
| K9 | **Accessibility regressions** | New toggle without name/state, tags conveyed by colour only, contrast of new tokens |
| K10 | **Requirement IDs with no definition** | Finding F2: AUTH-06 and DASH-01..03 are referenced by tests and issues but defined nowhere in the repository |

## 3 · Findings made during test design

- **F1 · Transaction IDs embed part of the session secret (security, low).** `seedSandbox` builds IDs as `tx_<first 8 hex of the sandbox UUID>_NN` (`packages/core/src/seed.ts:63`), and `transfer.ts:48` reuses that prefix. The sandbox UUID is the `qp_session` cookie value. So 32 of its 122 random bits appear in every transaction URL, browser history entry and screenshot. Not exploitable on its own (90 bits remain), but a public identifier must not be derived from a bearer secret. Proposed: own issue, derive the prefix from a one-way hash; the IDOR tests stay as they are.
- **F2 · Requirement IDs without definitions.** `AUTH-06`, `DASH-01`, `DASH-02`, `DASH-03` exist only in issue titles. Proposed: `docs/requirements.md` as the one list of IDs, and the config's `requirements.sources` points to it.

## 4 · Open questions (need an answer before code)

| # | Question | AI suggestion |
| --- | --- | --- |
| Q1 | Trend: **30-day change of the balance** (balance now vs balance 30 days ago, from transactions) or **this calendar month vs last calendar month**? | 30-day balance change: works with the seed's 20 days of data, matches the PRD wording ("30-day liquidity trend"). Show the real computed value, not "+8.4 %" |
| Q2 | Request and Convert (R5) in v1.0: **hide**, or **show disabled with "in v2"**? | Show them disabled with a visible "Coming in v2" label and `aria-disabled`, so the layout matches the design and nothing pretends to work |
| Q3 | Active card widget (R4): **leave out** or **placeholder linking to the Cards tab**? | Leave out in v1.0. A card that cannot be frozen or revealed is decoration |
| Q4 | What did **AUTH-06** mean? (DASH-02/03 below are proposals) | Proposal: AUTH-06 = "the session ends after 24 h; the next request shows the PIN screen with a clear message" |
| Q5 | "Remembered per session": per **browser tab** (`sessionStorage`) or per **sandbox** (server)? | Per tab, `sessionStorage`: no request, no server state, privacy by default (a new tab starts visible) |

## 5 · Proposed requirement IDs for R1

| ID | Requirement (proposed wording) |
| --- | --- |
| DASH-01 | After the PIN, Home shows the holder, the balance and the 4 most recent transactions, newest first |
| DASH-02 | "Hide amounts" hides **every** amount on Home (balance, pockets, recent), in the DOM and for screen readers; it persists in the tab until shown again |
| DASH-03 | The trend shows the real 30-day change of the balance, signed, one decimal; "—" when there is no data 30 days back |
| DASH-04 | Each recent transaction shows its channel tag, category, date, status and signed amount; "See all" opens History |
| DASH-05 | The operational ID is stable for a sandbox, differs between sandboxes and contains no part of the session secret |
| DASH-06 | Home needs exactly 1 API request after the PIN answer, and reads stay at 1 SQL round trip |
| AUTH-06 | (Q4) After the 24 h session expiry, the next action returns to the PIN screen with an explanation |

## 6 · Proposed scenarios (after the layer filter)

Layer = the cheapest layer that can prove it. "Seen failure" = the mutant or injected fault that must make the test fail.

| # | Scenario | Req | Layer | Why this layer | Seen failure | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Trend: +/−/0, rounding to one decimal, "—" when the start balance is 0 | DASH-03 | unit | pure function | remove the zero guard → `Infinity %`; round with `toFixed(0)` | keep |
| S2 | Trend window uses the Europe/Bratislava day, across the DST change (29–30 March, 25–26 Oct) | DASH-03 | unit | time logic, exhaustive dates cheap here | compute the window in UTC | keep |
| S3 | Property: trend start balance = balance − sum of transactions inside the window, for random transaction lists | DASH-03 | unit (property-based) | thousands of cases in milliseconds | off-by-one at the window edge (`<` vs `<=`) | keep |
| S4 | Operational ID: deterministic per sandbox, different across 1 000 sandboxes, shares no 4+ char run with the UUID | DASH-05 | unit (property-based) | pure function | derive it by slicing the UUID | keep |
| S5 | Channel and status mapping for every seed transaction type; unknown → safe default | DASH-04 | unit | shared by server and mock | drop one mapping | keep |
| S6 | Dashboard read of a sandbox written **before** the migration (no channel/merchant/status) | K5 | integration (real Postgres) | needs the real schema and an old row | make the new column `NOT NULL` without default | keep |
| S7 | Dashboard read stays **1 SQL round trip** with trend and pockets | DASH-06 | integration (budget) | existing budget test, extended | compute the trend with a second query | keep |
| S8 | `GET /api/dashboard` contract: `trend`, `operationalId`, `recent[].channel/status`; operational ID equal across two requests, different for a second visitor | DASH-05 | API | contract + two real sessions | return the sandbox prefix as the ID | keep |
| S9 | Operational ID never appears in or overlaps the `qp_session` cookie (real deploy) | DASH-05 | API | proves it on the deployed stack | same mutant as S8 | keep |
| S10 | Hide amounts: balance, pockets and all 4 recent amounts are gone **from the accessibility tree**, the toggle says "Show amounts" with `aria-pressed` | DASH-02 | E2E (mocked) | only the browser has the a11y tree | hide with CSS only (`opacity:0`) | keep |
| S11 | Hidden state survives navigation to History and back, and a reload; a new tab starts visible | DASH-02 | E2E (mocked) | browser storage | store in React state only | keep |
| S12 | Trend renders sign and colour, and "—" (mocked bank returns each case) | DASH-03 | E2E (mocked) | UI wiring only; the math is in S1–S3 | always render "+" | keep |
| S13 | Recent: 4 rows newest first, tag + status + signed amount, "See all" → History | DASH-01, DASH-04 | E2E (mocked) | wiring; existing dashboard test extended | render `recent.slice(0,3)` | keep |
| S14 | Request and Convert are disabled with "Coming in v2" and do nothing on click/Enter (Q2) | K7 | E2E (mocked) | user-visible behaviour | wire them to `navigate('/convert')` | keep |
| S15 | Keyboard: toggle, Send, See all reachable in order; axe WCAG 2.2 AA in visible **and** hidden state, mobile + desktop | K9 | E2E (a11y) | existing a11y suite extended | remove the toggle's accessible name | keep |
| S16 | Home makes 1 request after the PIN (existing perf spec, unchanged) | DASH-06 | E2E (budget) | existing test, must stay green | fetch the trend separately | keep |
| S17 | Live smoke: after the PIN on the deploy preview, Home shows the operational ID and a trend computed from the real seed | DASH-01 | E2E (live) | one real path through the stack | – (smoke) | keep |
| S18 | Session expiry (Q4): an expired session on any Home action shows the PIN screen with the message | AUTH-06 | E2E (mocked) | UI reaction to a 401 | ignore 401 on Home | keep |

**Rejected by the layer filter (proposed by the AI, moved down):**
- "Trend for 50 different transaction lists in the browser" → S3 (property-based unit test)
- "Every channel tag rendered for every seed row in E2E" → S5 (unit) + one row in S13
- "Operational ID format in E2E" → S4/S8

**Riskiest three:** S10 (privacy promise), S4/S8/S9 (secret leaking into a visible ID, given F1), S6 (old sandboxes in production).

## 7 · Human decision

Reviewer: Peter, 8 Dec 2026.

| Item | Decision | Note |
| --- | --- | --- |
| Q1 trend | **30-day change of the balance**, real computed value | The design's "+8.4 %" is not reproduced; the seed gives about +86.6 % |
| Q2 Request / Convert | **Shown disabled**, "Coming in v2", `aria-disabled` | |
| Q3 card widget | **Left out** of v1.0 | Comes with R4 |
| Q4 AUTH-06 | AI suggestion taken by default (not discussed) | Session expiry → PIN screen with an explanation |
| Q5 hidden state | AI suggestion taken by default (not discussed) | Per browser tab, `sessionStorage` |
| S1–S18 | **All kept** | Rejected-by-filter rows stay documented in section 6 |
| F1 | **Issue in v1.0** | Derive the transaction ID prefix with a one-way hash |
| F2 | **Issue in v1.0** | `docs/requirements.md` as the single list of requirement IDs |

## 8 · Tests and seen failures

### Done first, as their own issues: F1 (#83) and F2 (#84)

| Test | Layer | Seen failure |
| --- | --- | --- |
| `tests/unit/public-id.test.ts` – prefix is 8 hex, stable, not the start of the sandbox id, shares no 6-character run with the secret over 2 000 random sandboxes | unit | prefix mutated back to `sandboxId.slice(0, 8)` → 2 failed |
| `tests/integration/public-ids.test.ts` – seeded ids for both session routes, and the id of a new transfer (API-06) | integration, real Postgres | same mutant → 3 failed: `tx_a84e0066_01 vs cookie: expected 'a84e00' to be null` |
| `tests/api/public-ids.spec.ts` – the same on the deployment, compared with the real `qp_session` cookie (API-06) | API | runs on every deploy preview and on production |
| `tests/unit/requirements.test.ts` – every ID in a test title is defined in `docs/requirements.md`; every "covered" requirement has a test; every "planned" one names its issue | unit | 3 controls: an undefined ID in a title, a "covered" requirement without a test, a "planned" one without an issue → each failed with the ID named |

**Why a run of 6 characters, not 4:** an honest 8-hex-character hash shares *some* 4-character run with a 32-character UUID in about 0.2 % of sessions (5 × 29 / 16⁴). A threshold of 4 would make the API test fail about once in 450 runs for no reason. A run of 6 happens by chance about once in 200 000 sessions; the old leak shared 8.

**A control that did not run:** the first "covered without a test" control used a pattern that matched nothing, and the follow-up check matched another row, so the test looked unable to fail. The control was rewritten to assert that the change was applied, and failed as expected. This became lesson L-005.

### Changes found while implementing (recorded, not silent)

| What | Why | Effect |
| --- | --- | --- |
| DASH-03 wording: "—" when the start balance is ≤ 0 (was "no data 30 days back") | The seed has no data older than 21 days; read literally, the trend would never show | Seed shows +86.6 % |
| AUTH-06 wording: expiry **during use** (401 `SESSION_EXPIRED`) | On app start an expired cookie just gets a new sandbox | S18 tests the real path |
| Channel and status **derived**, not stored | No migration → old sandboxes cannot break | **S6 dropped** (risk K5 removed by design) |
| `merchant` field | Not shown on Home | Moved to R3 (receipt) |
| Tag `SEPA` added | A salary is not "P2P" | Five tags instead of four |

### R1 scenarios

| # | Test | Layer | Seen failure | State |
| --- | --- | --- | --- | --- |
| S1 | `tests/unit/dashboard.test.ts` – balanceTrend +/−/0, rounding, ≤ 0 → null, seed = +86.6 % | unit | M1 zero guard → killed; M2 truncation → killed; M6 asymmetric rounding → killed | ✅ |
| S2 | same file – window start for 5 dates incl. both DST changes; local midnight on DST days; edge ±1 ms | unit | M3 window in UTC → 6 failed; M4 `>` instead of `>=` → killed **only here** | ✅ |
| S3 | same file – property: start balance and percent vs an exact BigInt oracle, 2 000 runs; window starts at local midnight 30 days back, 2 000 runs | unit (fast-check) | M2 and M6 → killed | ✅ |
| S4 | `tests/unit/public-id.test.ts` – format, stable, unrelated to the transaction prefix; 2 000 random sandboxes: no 6-run with the secret, all different | unit | ID mutated to a slice of the sandbox id → killed | ✅ |
| S5 | same unit file – channel and status for every seed row, outgoing transfer, unknown category | unit | M5 one mapping dropped → killed | ✅ |
| S6 | – | – | dropped: nothing stored, nothing to migrate | – |
| S7 | `tests/integration/perf-budget.test.ts` – dashboard read = 1 round trip, PIN = 4, **with** trend and operational ID asserted | integration | existing budget test | ✅ |
| S8 | `tests/api/dashboard.spec.ts` – contract incl. trend +86.6 % | API | – | ✅ locally vs lab |
| S9 | `tests/api/dashboard.spec.ts` – operational ID vs the real cookie | API | – | ✅ locally vs lab |
| S10 | `tests/e2e/dashboard.spec.ts` – hiding removes every amount from the text **and** the accessibility tree; the trend pill turns neutral | E2E | E1 hidden by CSS only → killed (2 tests); E2 trend keeps its colour → killed | ✅ |
| S11 | same – hidden survives History, back, reload; a new tab starts visible; can be shown again | E2E | E3 state not remembered → killed (after the compiler-killed attempt, see L-006) | ✅ |
| S12 | same – falling "−12.3 %", "—" with an explanation for screen readers, "0.0 %" | E2E | E4 always "+" → killed | ✅ |
| S13 | same – 4 rows newest first, channel, status, signed amount; See all → History | E2E | E5 only 3 rows → killed | ✅ |
| S14 | same – Request and Convert: `toBeDisabled`, described as coming in v2; click, Enter and Space do nothing | E2E | E6 wired to navigate → killed | ✅ |
| S15 | `tests/e2e/a11y.spec.ts` – axe WCAG 2.2 AA with amounts hidden and with the "—" trend, mobile + desktop; `dashboard.spec.ts` – the eye toggle by keyboard, Tab order to Send | E2E (a11y) | – (axe) | ✅ |
| S16 | `tests/e2e/perf.spec.ts` – 1 request after the PIN, unchanged | E2E (budget) | existing test | ✅ |
| S17 | `tests/e2e/dashboard.live.spec.ts` – real stack: operational ID and +86.6 % after the PIN | E2E (live) | – (smoke) | runs on the preview |
| S18 | `tests/e2e/dashboard.spec.ts` – session expires during use → PIN with the notice → back on History with fresh data; a normal start has no notice | E2E | E7 no notice → killed | ✅ |

**Mutants: 7 in the core and the API, 7 in the UI – all 14 killed by a named test.** One more (E3a) was killed by the compiler, not by a test, and is not counted (L-006).

## 9 · Lessons

- **L-005 · A control run must prove that the fault was injected** (from the F2 work above)
- **L-006 · A mutant killed by the compiler proves nothing** (from S11)
