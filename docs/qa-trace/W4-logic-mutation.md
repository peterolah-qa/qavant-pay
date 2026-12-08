# QA trace · W4 · Mutation testing of the logic layer (`packages/core`)

**Status:** 4 · proven in the PR: 100 % of 613 mutants detected, none disabled (journal 6.12)

Not a feature but an audit: the first full mutation run over `packages/core/src` asked every test of the domain
logic to prove that it can fail. Each test below was written because a mutant lived; each is proven by that
mutant now being killed.

## 1 · Requirement

The domain rules of the transfer, history, IBAN and seed code: **TRF-01, TRF-03, TRF-08, TRF-10** (new), **HIST-05** (new),
**DASH-01, DASH-03**. Two limits were enforced in code but written down nowhere; they became TRF-10 (field limits,
any single error blocks Review) and HIST-05 (search length).

## 2 · What can go wrong

A green suite that cannot fail: boundaries tested on one side only, a branch no test reaches, a value no test
looks at. Mutation testing changes the code one small step at a time and asks whether any test notices.

## 3 · AI proposal

The tool (StrykerJS 10.1.1, vitest runner) proposed the 630 mutants; the AI ran it and sorted the 43 survivors
into "test gap", "equivalent mutant", "demo content" and "dead code", and first proposed disabling the
equivalent ones and the demo content with a reason (55 mutants disabled).

## 4 · Human decision

- **The disables were rejected, after measuring them.** A `Stryker disable next-line <mutator>` switches off every
  mutant of that mutator on the line, not just the equivalent one: the 55 disables hid **41 mutants that the tests
  kill**, among them the transaction types `'income'`/`'bills'` the filters depend on. Lesson **L-008**.
- So: no disable at all. Equivalent mutants were removed by writing the code so that they cannot arise; the demo
  content got a test of its own; the rest got boundary tests.
- **Time zone:** the Mac and this container run in Europe/Bratislava, CI and Netlify in UTC. The test that proves
  the bank-day logic only failed when the machine was *not* in Bratislava, so the mutation result depended on the
  laptop. The unit tests now always run in `Pacific/Kiritimati` (set in `vitest.config.ts`, the main process:
  set in a setup file it did not reach Stryker's test processes, which was measured, not assumed).

## 5 · Tests and seen failures

| Survivor (file:line, mutator) | Test that kills it now | Layer |
| --- | --- | --- |
| `transfer.ts` amount `> MAX_AMOUNT_CENTS` → `>=` / `false` | `transfer.test.ts` › the largest amount the server accepts is €1,000,000.00 (TRF-10) | unit |
| `transfer.ts` note `?? ''` → `"Stryker was here!"` | `transfer.test.ts` › a transfer without a note books a transaction without a note (TRF-01) | unit |
| `transfer.ts` id padding `'0'` → `""` | `transfer.test.ts` › a new transaction id continues the sandbox numbering with two digits (TRF-01) | unit |
| `transfer.ts` empty sandbox: no coverage, `?.` → `.` | `transfer.test.ts` › in a sandbox without transactions the first id is tx_00000000_01 (TRF-01) | unit |
| `transfer.ts` `localDay` without `timeZone` | the existing "daily limit uses the Bratislava calendar day" tests, once they ran in a foreign zone | unit |
| `transfer-draft.ts` `amount > balance` → `>=` | `transfer-draft.test.ts` › the whole balance can be sent; one cent more cannot (TRF-03) | unit |
| `transfer-draft.ts` `note.length > NOTE_MAX` → `>=` | `transfer-draft.test.ts` › a note of exactly 140 characters is fine; 141 is too long (TRF-10) | unit |
| `transfer-draft.ts` "any error blocks Review" (4 mutants) | `transfer-draft.test.ts` › one error alone blocks Review (TRF-10) | unit |
| `transfer-draft.ts` `EMPTY_DRAFT` (4 mutants) | `transfer-draft.test.ts` › the form starts empty, and an empty form cannot be reviewed (TRF-10) | unit |
| `history.ts` `q.length > 50` → `>=` | `history.test.ts` › a search of exactly 50 characters is allowed; 51 is INVALID_QUERY (HIST-05) | unit |
| `iban.ts` 4 bank names → `""` | `iban.test.ts` › bank code %s resolves to %s (TRF-08), check digits from an independent BigInt oracle | unit |
| `seed.ts` prefix regex without `^` | `seed.test.ts` › rejects an invalid prefix "a0f1e2d3c" / "tx_0f1e2d3c" (#83) | unit |
| `seed.ts` `minutesAgo * 60_000` → `/` | `seed.test.ts` › the demo history spans the last three weeks (DASH-03) | unit |
| `seed.ts` holder, currency, 7 labels | `seed.test.ts` › the demo content is exactly these 12 transactions (DASH-01); the account has a holder and is in EUR (DASH-01) | unit |

**Equivalent mutants removed from the code, not disabled:**

| Survivor | Why it could not fail | Now |
| --- | --- | --- |
| `iban.ts`, `money.ts` `/\s+/g` → `/\s/g` | with `g`, both remove the same characters | `/\s/g` |
| `iban.ts` `/^SK\d{22}$/` without `^` or `$` | prefix and length are checked on the lines above | `/\D/.test(iban.slice(2))` |
| `pin.ts` `lockedUntil !== null` → `true` | `now < null` is false in JavaScript | `now < (lockedUntil ?? -Infinity)` |
| `dashboard.ts` `instant - instant % 1000` → `+` | every caller passes whole seconds: the floor was dead code | removed |
| `transfer.ts` `/^tx_…/` without `^` | every id starts with `tx_` | `id.slice(0, 11)` |
| `history.ts` `needle === '' \|\|` | `''.includes('')` is true | removed |

**Result:** 93.17 % → **100 % of 613 mutants**, 0 survived, 0 without coverage, **0 disabled**; 4 timeouts are
endless paging loops, which count as detected. 213 → 237 unit tests.

## 6 · Lessons

L-008: a line-level Stryker disable hides every mutant of that mutator on the line, also the ones a test kills.
