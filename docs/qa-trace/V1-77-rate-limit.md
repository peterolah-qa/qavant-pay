# QA trace · v1.0 · Rate limit on sandbox creation (#77)

**Status:** 4 · decided, tests seen failing, code done, 9 of 9 faults killed locally; waiting for the CI token and the PR checks
**Workflow:** [qavant-qa-workflow v1.7.0](https://github.com/peterolah-qa/qavant-qa-workflow/tree/v1.7.0)
**Inputs read:** issue #77, `api/routes/session.ts`, `demo-session.ts`, `api/lib/store.ts` (create, cleanup), `db/schema.sql`, `api/functions/api.mts`, `apps/web/src/App.tsx`, every test that creates a sandbox (`tests/api`, `*.live.spec.ts`, `tests/integration`)

## 1 · Requirement

From #77: `POST /api/session` creates a sandbox for anyone without a cookie. A script can call it thousands of times and fill the free database.
- Limit sandbox creation per client (429 + `Retry-After`)
- API test: the limit holds, a normal visitor is never affected
- Journal entry as a security finding

## 2 · What can go wrong (risk analysis)

| # | Risk | Why it matters here |
| --- | --- | --- |
| K1 | **A second door stays open** | `POST /api/demo/session` creates sandboxes too; a limit on `/api/session` alone is bypassed by switching the path |
| K2 | **The limit hits the wrong people** | A visitor who already has a session, or the app's own start request, must never be counted |
| K3 | **One attacker, many addresses** | An IPv6 client owns a whole /64 (2⁶⁴ addresses); counting per address is no limit |
| K4 | **Many attackers** | A per-client limit does not bound the database: 10 000 addresses × the limit still fill it |
| K5 | **The IP address becomes stored personal data** | A rate limiter that writes plain IPs into Postgres creates a GDPR problem the demo did not have |
| K6 | **The client chooses its own address** | Reading `X-Forwarded-For` (or any header the client can set) lets a script pick a fresh "IP" per request |
| K7 | **CI locks itself out** | One CI run creates about 50 sandboxes from one runner address; a burn-in of the API specs about 175 in minutes |
| K8 | **The check costs a round trip** | Creation is budgeted at 1 SQL round trip (DASH-06, `perf-budget.test.ts`) |
| K9 | **Races** | Two parallel requests at the limit must not both pass; a rejected request must not create half a sandbox |
| K10 | **A refused visitor sees "Qavant Pay is not reachable"** | The app maps every failed start to the network error; a 429 would look like an outage |
| K11 | **The bypass becomes the hole** | A CI exemption that is guessable, compared with `===`, or exempts from the global cap too |

## 3 · Findings made during test design

- **F1 · Two creation endpoints** (K1). Both now go through one function, `createSandboxLimited`, so neither can drift.
- **F2 · The client address must come from the platform.** Netlify hands the function `context.ip`; headers are the client's. The router now strips any client-sent `x-qp-client-ip` and sets it from `context.ip` only.
- **F3 · The HMAC key needs no new secret.** It is derived from `DATABASE_URL` (domain-separated, never logged); it rotates with the database password. Rows live one hour.
- **F4 · A full demo must not cost the visitor their hour.** If the global cap refuses, the per-client counter is not incremented.

## 4 · Open questions (need an answer before code)

| # | Question | AI suggestion |
| --- | --- | --- |
| Q1 | Count in our database or with Netlify's built-in limiter? | Our database: counts only new sandboxes, any window, testable with real Postgres; Netlify's window is at most 3 minutes and counts every request to the path |
| Q2 | How does CI avoid the limit? | A secret token in a header (GitHub secret ↔ Netlify env), compared in constant time, exempt from the per-client limit only |
| Q3 | A global cap on live sandboxes? | Yes, 5 000 in 24 h, 503 `DEMO_FULL` |
| Q4 | How many new sandboxes per client per hour? | 30 (a school or office behind one NAT) |

## 5 · Requirement IDs

| ID | Requirement |
| --- | --- |
| API-08 | New sandboxes are limited per client (IPv4 address, IPv6 /64): over the limit both creation endpoints answer 429 `RATE_LIMITED` with `Retry-After` and create nothing; a request with a valid session is never limited or counted; the address is stored only as a keyed hash, for one hour; a valid CI token skips this limit |
| API-09 | At most 5 000 sandboxes live at once; beyond it, creation answers 503 `DEMO_FULL`, creates nothing and does not count against the client |

## 6 · Scenarios (after the layer filter)

| # | Scenario | Req | Layer | Why this layer | Seen failure | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Client key: IPv4 as is, IPv6 → its /64, IPv4-mapped IPv6 → IPv4, case and zero-compression normalised, garbage → none | API-08 | unit | pure function, many cases | key by full IPv6 address | keep |
| S2 | CI token: equal → true, different length or empty or unset server value → false | API-08 | unit | pure function | `===` with an unset value (`undefined === undefined`) | keep |
| S3 | Limit on real Postgres: the first N pass, N+1 gets 429 with `Retry-After` ≤ 3 600 s and no row; another client is unaffected; next hour passes | API-08 | integration | needs the real SQL and clock | count every request including revisits; off-by-one `<` | keep |
| S4 | Both endpoints share one counter (K1) | API-08 | integration | | limit only `/api/session` | keep |
| S5 | A visitor with a valid cookie is never counted (K2) | API-08 | integration | | count before checking the cookie | keep |
| S6 | Global cap: at the cap 503 `DEMO_FULL`, nothing created, the client's counter unchanged (F4) | API-09 | integration | | increment before the cap check | keep |
| S7 | Parallel: 10 requests from one client at once → exactly N created (K9) | API-08 | integration | real row locking | read-then-write instead of an upsert | keep |
| S8 | The table holds no IP address: only 64-hex keys | API-08 | integration | reads the table | store the address | keep |
| S9 | Creation stays 1 SQL round trip with the limiter (K8) | API-08 | integration (budget) | existing budget test | a separate count query | keep |
| S10 | A client-sent `x-qp-client-ip` is ignored (F2) | API-08 | unit (router) | | trust the header | keep |
| S11 | On the deployment, without the token: within N+1 new sandboxes a 429 with `Retry-After`, no cookie; with a session cookie the same client still gets 200 | API-08 | API | proves the wiring and the platform IP on the real stack | – | keep |
| S12 | The app's start screen on 429 and 503 says why and when, not "not reachable" (K10) | API-08, API-09 | E2E (mocked) | UI wording | map every error to the network message | keep |

**Rejected by the layer filter:**
- "Hit the deployment 31 times from CI to see the 429 at the configured limit" → S3 proves the number; S11 proves the wiring with at most N+1 requests.
- "Load-test the global cap on the deployment" → S6 on real Postgres with a lowered cap.

## 7 · Human decision

Reviewer: Peter, 9 Dec 2026, before any code.

| Item | Decision | Note |
| --- | --- | --- |
| Q1 where | **Our database** | |
| Q2 CI | **Token in a header** | Peter creates the token and sets it in GitHub and Netlify; it never appears in the chat |
| Q3 global cap | **Yes**, 5 000 | |
| Q4 per client | **1 per hour** (not the suggested 30) | Consequence recorded: a second visitor behind the same address (an office, a school, a phone network's NAT) waits up to an hour and sees a clear message (S12). The number is one constant |
| S1–S12 | **All kept** | |

## 8 · Tests and seen failures

All written before the code and seen failing first (the unit file could not even import `api/lib/rate-limit.ts`; the integration tests got 201 where they demanded 429; the start screen said "not reachable").

| # | Test | Layer | Seen failure | State |
| --- | --- | --- | --- | --- |
| S1 | `tests/unit/rate-limit.test.ts` › IPv4 is the address itself; IPv6 is its /64 … · normalises … · the stored key is a keyed hash … | unit | L4 → KILLED (in S1's integration twin) | ✅ |
| S2 | same file › exempts only an exact match with a configured token | unit | L7 (a short token counts) → KILLED | ✅ |
| – | same file › a fixed hour window; Retry-After is the time to the next one, never 0 | unit | red before the code | ✅ |
| S3 | `tests/integration/rate-limit.test.ts` › the first N new sandboxes pass, the next gets 429 … | integration, real Postgres | L1 (off by one) → KILLED | ✅ |
| S4 | same › both creation endpoints share one counter | integration | L8 (the old endpoint counted elsewhere) → KILLED | ✅ |
| S5 | same › a visitor with a valid session is never limited and never counted | integration | red before the code | ✅ |
| S6 | same › at the global cap: 503 DEMO_FULL, nothing created, and the client keeps its hour | integration | L2 (the cap still costs the hour) → KILLED; L6 (the token lifts the cap) → KILLED | ✅ |
| S7 | same › ten parallel requests from one client create exactly the limit | integration, real Postgres only | red before the code; 3 × 201, 7 × 429 | ✅ |
| S8 | same › the table keeps no address: only 64-hex keyed hashes | integration, real Postgres only | red before the code (no table) | ✅ |
| – | same › a request without a known address is still limited, never waved through | integration | L5 → KILLED | ✅ |
| S9 | `tests/integration/perf-budget.test.ts` (unchanged): creation is still **1** SQL round trip | integration | the limit lives in the same statement | ✅ |
| S10 | `tests/integration/rate-limit.test.ts` › a client-sent x-qp-client-ip is ignored … | integration | **L3 first SURVIVED**: the router overwrote the header whenever the platform gave an address, so deleting it mattered only when it gave none, and no test sent that case. The test now does; L3 → KILLED | ✅ |
| S11 | `tests/api/rate-limit.spec.ts` › without the CI token a client gets 429 … · a visitor with a session is never limited … | API | run before the PR against a local HTTPS stand-in for Netlify (the bundled function, `context.ip` from the socket, real Postgres): 49 of 49 API tests green with the token; without it 34 fail, which is why `playwright.config.ts` stops a CI run that has no token | ✅ locally |
| S12 | `tests/e2e/app-start.spec.ts` › rate limited … · demo full … | E2E (mocked) | L9 → KILLED | ✅ |

Faults: [`V1-77-rate-limit.faults.json`](V1-77-rate-limit.faults.json), 9 of 9 KILLED by the named test (after S10 was fixed).
Locally: unit 302, unit + integration on real Postgres 308, mocked E2E 86, all green; guardrails, lint and build clean.

**Found while testing (recorded, not silent):** a request context created inside the Playwright test runner inherits `use` from the config, the CI token included. The first version of S11 therefore ran *with* the token and got 201, 201. It now opens its contexts with `extraHTTPHeaders: {}`.

**Found on the first PR run:** ten API tests failed with 401, not 429, because their setup does not check that the sandbox was created; the deploy preview did not accept the token yet. Added a preflight (`tests/playwright-setup.ts`, Playwright `globalSetup` against deployments) that stops the run with the cause, and whitespace-tolerant token comparison (unit test extended: a trailing newline on either side is the same token, whitespace alone is none).

## 9 · Lessons

**L-009** added to `.ai/lessons.md` (and so to `AGENTS.md`): a request context made inside the Playwright test runner inherits the config's headers; a test that must send a request *without* them says so with `extraHTTPHeaders: {}`.

## 10 · Before merging (Peter)

The token must exist in both places **before** the PR runs, or every test against the deploy preview gets 429 (the config stops the run with the reason):
1. Generate it locally, never in the chat.
2. GitHub: repository secret `QP_CI_TOKEN`.
3. Netlify: environment variable `QP_CI_TOKEN`, all deploy contexts, scope Functions.
