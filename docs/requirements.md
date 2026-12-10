# Requirements

The single list of requirement IDs. Test titles carry these IDs in parentheses, the qa-traces refer to them, and `AGENTS.md` tells the AI to use them.
`tests/unit/requirements.test.ts` keeps this file honest: every ID used in a test title must be listed here, and every requirement marked **covered** must have at least one test that carries its ID.

Status: **covered** = at least one automated test carries the ID · **planned** = accepted, with the issue that delivers it.

## Authentication

| ID | Requirement | Status |
| --- | --- | --- |
| AUTH-01 | A fresh visitor gets a private sandbox, logs in with PIN 1234 and sees the seeded balance | covered |
| AUTH-02 | A wrong PIN is rejected by the server; the screen says how many attempts are left (singular on the last one) and clears the dots | covered |
| AUTH-03 | Three wrong PINs lock the login on the server; the screen shows the lockout | covered |
| AUTH-04 | The lockout lasts 30 s, shown as a countdown; the keypad is enabled again at 0 | covered |
| AUTH-05 | Each digit fills one dot; backspace removes the last one | covered |
| AUTH-06 | When the session expires during use (the API answers 401 `SESSION_EXPIRED`), the app returns to the PIN screen and says why | covered |

## Dashboard

| ID | Requirement | Status |
| --- | --- | --- |
| DASH-01 | After the PIN, Home shows the holder, the balance and the 4 most recent transactions, newest first | covered |
| DASH-02 | "Hide amounts" hides every amount on Home (balance, pockets, recent) in the DOM and for screen readers, and persists in the browser tab until shown again | covered |
| DASH-03 | The trend shows the real change of the balance since 00:00 bank time 30 calendar days ago, computed from the transactions; signed, one decimal, rounded half away from zero; "—" when the balance at the start of the window is zero or negative | covered |
| DASH-04 | Each recent transaction shows its channel tag, category, date, status and signed amount; "See all" opens History | covered |
| DASH-05 | The operational ID is stable for a sandbox, differs between sandboxes and contains no part of the session secret | covered |
| DASH-06 | Home needs exactly 1 API request after the PIN answer; reads stay at 1 SQL round trip | covered |

## Transfers

| ID | Requirement | Status |
| --- | --- | --- |
| TRF-01 | A valid transfer lowers the balance, returns 201 and appears first in History and Recent | covered |
| TRF-02 | An IBAN with a wrong check digit is rejected (422 `INVALID_IBAN`); Review stays disabled | covered |
| TRF-03 | An amount over the balance is rejected (422 `INSUFFICIENT_FUNDS`), nothing is booked | covered |
| TRF-04 | The amount is greater than 0 with at most 2 decimals: 0, −1 and 0.001 are rejected, 0.01 is allowed | covered |
| TRF-05 | Outgoing transfers are limited to €2,000.00 per day (Europe/Bratislava day); the message says what is left and Edit keeps the form | covered |
| TRF-06 | A double click, two parallel requests or a retry with the same `Idempotency-Key` book exactly one transfer | covered |
| TRF-07 | A valid form produces the normalized API request body | covered |
| TRF-08 | Review shows exactly what will be sent: formatted IBAN, resolved bank | covered |
| TRF-10 | Every field is checked before Review: recipient 2–70 characters, note at most 140, amount at most €1,000,000.00 on the server; any single error blocks Review | covered |
| TRF-09 | Quick amounts and Max fill the right value; Max = min(balance, remaining daily limit) | covered |

## Business rules

| ID | Requirement | Status |
| --- | --- | --- |
| BR-01 | PIN attempts are counted per sandbox; the lockout state machine is pure and time-injected | covered |
| BR-02 | IBAN validation: country, length, characters and mod-97 check digits | covered |
| BR-03 | Amount parsing: decimal separators, at most 2 decimals, integer cents | covered |
| BR-04 | The balance is checked before the daily limit | covered |
| BR-05 | A single transfer over the daily limit is blocked before sending | covered |
| BR-06 | A retry after a lost response reuses the same `Idempotency-Key`; the money leaves once | covered |

## History and detail

| ID | Requirement | Status |
| --- | --- | --- |
| HIST-01 | Filter by type (income, spending, bills); the filter is in the URL | covered |
| HIST-02 | Search is case- and diacritics-insensitive ("kaviaren" finds "Kaviareň") | covered |
| HIST-03 | A search without results shows an empty state | covered |
| HIST-04 | Paging returns every transaction exactly once, newest first | covered |
| HIST-05 | A search longer than 50 characters is rejected (400 `INVALID_QUERY`); 50 is allowed | covered |
| DET-01 | The detail shows the same transaction as its list row | covered |
| DET-02 | An unknown id, or another visitor's id, shows 404 and no data | covered |

## API and security

| ID | Requirement | Status |
| --- | --- | --- |
| API-03 | IDOR: another visitor's transaction returns 404 | covered |
| API-05 | Content Security Policy and security headers allow no third-party origin, no inline code, no eval and no framing; HSTS for a year with subdomains; every E2E test fails on a CSP violation | covered |
| API-06 | Public identifiers (transaction ids, the operational ID) contain no part of the session secret | covered |
| API-07 | Production is tested every night; a failure opens one issue (further failures comment on it), the first green night closes it | covered |
| API-08 | New sandboxes are limited per client (IPv4 address, IPv6 /64): over the limit both creation endpoints answer 429 `RATE_LIMITED` with `Retry-After` and create nothing; a request with a valid session is never limited or counted; the address is stored only as a keyed hash, for one hour; a valid CI token skips this limit | covered |
| API-09 | At most 5 000 sandboxes live at once; beyond it, creation answers 503 `DEMO_FULL`, creates nothing and does not count against the client | covered |

## Quality

| ID | Requirement | Status |
| --- | --- | --- |
| VIS-01 | Every screen and key state matches its visual baseline | planned (#35) |
| VIS-02 | Every screen behind the PIN sits in the app shell (header with the screen's label, bottom navigation with exactly one current tab: Home for History and a transaction); the navigation is hidden while a transfer is reviewed and confirmed | covered |
| VIS-03 | Every colour comes from the design tokens (neutral black/white shadows excepted); every text token reaches 4.5:1 on every surface it can sit on, and UI-state outlines 3:1 | covered |
| MOB-01 | Login and a transfer work in mobile Chrome on an Android emulator | planned (#41, v2) |
| MOB-02 | Rotating the screen during a transfer keeps the entered data | planned (#42, v2) |
