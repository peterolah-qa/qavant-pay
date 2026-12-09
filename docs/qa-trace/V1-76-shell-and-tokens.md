# QA trace · v1.0 · Transfer, History, Detail in the app shell; colours into tokens (#76)

**Status:** 4 · decided, tests seen failing, code done, all faults killed locally; waiting for the PR checks
**Workflow:** [qavant-qa-workflow v1.7.0](https://github.com/peterolah-qa/qavant-qa-workflow/tree/v1.7.0)
**Inputs read:** issue #76, `apps/web/src/App.tsx`, `shell/AppShell.tsx` and `.module.css`, the three screens and their CSS, `styles/tokens.css`, `styles/global.css`, `icons.tsx`, `tests/e2e/shell.spec.ts`, `a11y.spec.ts`, the page objects

## 1 · Requirement

From #76: Transfer, History and Detail still use the old layout without the bottom navigation, and colours are hard-coded outside the tokens (Detail still has a green from the old lime palette, the same kind of bug as journal 3.3).
- The three screens inside `AppShell`, Ion Violet tokens only
- No new features (those stay in R2 #63 and R3 #64)
- All existing tests green, `data-testid` unchanged

## 2 · What can go wrong (risk analysis)

| # | Risk | Why it matters here |
| --- | --- | --- |
| K1 | **A tab tap in the middle of a transfer throws the draft away** | The draft is not stored; with the navigation on the review step, one stray tap loses a transfer that was about to be confirmed |
| K2 | **The floating navigation covers content** | The shell keeps room at the bottom for the bar, but anything that sits at the bottom of the first screen (the form's main button) can end up under it |
| K3 | **Two current tabs, or none** | History and Detail are not tabs; a naive "starts with" rule marks nothing, a sloppy one marks two |
| K4 | **Back and browser history break** | The screens keep their own Back; deep links and `goBack` are already tested and must stay green |
| K5 | **Accessibility regressions** | A second header, landmark or `h1`; contrast of new token pairs |
| K6 | **The palette drifts again** | Moving 9 colours by hand fixes today; nothing stops the next hard-coded colour |
| K7 | **A comment that promises a check nobody runs** | `tokens.css` said contrast is "checked by script and by axe in CI"; there was no script |

## 3 · Findings made during test design

- **F1 · The PIN screen said "wrong" in another red.** `.danger` used `#f2766b` (pre-redesign palette); the rest of the app uses `--negative` `#ff7aa2`. Not in the issue's list, found by the new token test.
- **F2 · The Detail status pill was violet text on a lime-green background** (`#1e2a12` under `--accent`). The pill now uses the status colour of the palette (mint on `--mint-bg`, 9.7:1).
- **F3 · The contrast "script" did not exist** (K7). Now a unit test computes every text/surface pair from `tokens.css`.
- **F4 · Found by screenshot, after the first green run: the navigation covered "Review transfer"** on a Pixel 7 (button 748–804 px, bar from 767 px). Every test was green, because Playwright scrolls before clicking. A test now measures it and failed (804 > 767) before the fix: the button is sticky above the bar.
- The shell's glass and the page glows were palette colours written as `rgb()`; they are now derived from the tokens with `color-mix()`. The SVG brand mark reads the tokens through `style`, because a presentation attribute cannot read a custom property. The favicon stays a file with literals: it is served outside the app.

## 4 · Open questions (need an answer before code)

| # | Question | AI suggestion |
| --- | --- | --- |
| Q1 | Which tab is current on History and Detail? | Home: they are reached from Home ("See all", a recent row) |
| Q2 | Navigation on all three transfer steps, or only on the form? | Only on the form: no stray tap while money is being confirmed (K1) |
| Q3 | Colour guard: hex only, or every palette colour? | Every palette colour (hex, `rgb()`, `hsl()`); translucent ones via `color-mix()`; neutral black/white shadows allowed |
| Q4 | The missing contrast script: write the test or fix the comment? | Write the test |

## 5 · Requirement IDs

| ID | Requirement |
| --- | --- |
| VIS-02 | Every screen behind the PIN sits in the app shell (header with the screen's label, bottom navigation with exactly one current tab: Home for History and a transaction); the navigation is hidden while a transfer is reviewed and confirmed |
| VIS-03 | Every colour comes from the design tokens (neutral black/white shadows excepted); every text token reaches 4.5:1 on every surface it can sit on, and UI-state outlines 3:1 |

## 6 · Scenarios (after the layer filter)

| # | Scenario | Req | Layer | Why this layer | Seen failure | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | No palette colour literal in `apps/web/src` outside `tokens.css`; the detector proves itself on `tokens.css` and on a sample line | VIS-03 | unit | reading files is all it needs, milliseconds | 18 findings on the code before the change; G5 | keep |
| S2 | Every text token on every surface up to `--surface-high` ≥ 4.5:1; the four text/fill pairs ≥ 4.5:1; `--outline` ≥ 3:1 on page, surface and cards; the formula checked on 21:1 and 1:1 | VIS-03 | unit | pure arithmetic on the token file | G6 | keep |
| S3 | Every tab, Send included, opens its screen in the shell with one current tab (existing test, the Send exception removed) | VIS-02 | E2E (mocked) | only the browser renders the shell | red before the change (no current Send tab) | keep |
| S4 | History and a transaction: header label, Home current, exactly one current tab, the screen's own Back still works | VIS-02 | E2E (mocked) | routing and rendering | G1, G2 | keep |
| S5 | Transfer: navigation on the form, Send current, the main button ends above the bar; gone on review and success with the header kept; back on Home after Done | VIS-02 | E2E (mocked) | layout and step state | G3, G4 | keep |
| S6 | axe WCAG 2.2 AA on transfer (all steps), history, detail and 404, mobile and desktop | K5 | E2E (a11y) | existing suite, now renders inside the shell | – (existing, must stay green) | keep |

**Rejected by the layer filter:**
- "Screenshot every screen and compare" → that is VIS-01, visual regression (#35); here a before/after pair goes into this trace for the reviewer, not as a test.
- "Check the contrast of every rendered element in E2E" → axe already does it on the states the tests reach; the token arithmetic (S2) covers the pairs no test happens to render.

## 7 · Human decision

Reviewer: Peter, 9 Dec 2026, before any code.

| Item | Decision | Note |
| --- | --- | --- |
| Q1 current tab | **Home** for History and a transaction | |
| Q2 transfer navigation | **Only on the form** | Review and success keep the header, not the bar |
| Q3 colour guard | **Every palette colour** | `color-mix()` for translucent shades; neutral black/white shadows allowed |
| Q4 contrast | **Write the test** | The comment in `tokens.css` now names the test |
| S1–S6 | **All kept** | The two rows rejected by the layer filter stay documented in section 6 |
| F4 | **Fixed in this PR**, found after the decision | A layout bug this change introduced; the assertion is part of S5 |

## 8 · Tests and seen failures

| # | Test | Layer | Seen failure | State |
| --- | --- | --- | --- | --- |
| S1 | `tests/unit/design-tokens.test.ts` › no palette colour is written outside tokens.css | unit | before the change: 18 literals (PIN 6, Detail 1, Transfer 1, icons 5, shell 3, page glows 2); my own comment naming the old red was caught too; G5 → KILLED | ✅ |
| S2 | same file › every text token is readable … UI-state outlines reach 3:1 | unit | before the change: the new tokens did not exist; G6 (`--outline` 3.55 → below 3:1) → KILLED | ✅ |
| S3 | `tests/e2e/shell.spec.ts` › every tab of the bottom navigation opens its screen … | E2E | red before the change: `nav-send` not current | ✅ |
| S4 | same › History and a transaction sit inside the shell, with Home as the current tab (VIS-02) | E2E | red before the change; G1 → KILLED, G2 → KILLED | ✅ |
| S5 | same › the navigation leaves while a transfer is reviewed and confirmed, and is back after Done (VIS-02) | E2E | red before the change; F4: 804 > 767; G3 → KILLED, G4 → KILLED | ✅ |
| S6 | `tests/e2e/a11y.spec.ts` (unchanged) | E2E | – | ✅ |

Faults: [`V1-76-shell-and-tokens.faults.json`](V1-76-shell-and-tokens.faults.json), all 6 KILLED by the named test (run locally against real Google Chrome, before the PR).
Whole mocked suite locally: 84 passed, 10 skipped (live specs), 0 failed; unit 289 passed.

**Before / after** (Pixel 7, mocked bank):

![Before: Home, Transfer, History and Detail without the shell; the lime status pill](V1-76-before.png)
![After: Transfer form, review, success, History, Detail, 404 and the PIN error, inside the shell](V1-76-after.png)

## 9 · Lessons

No new lesson in `.ai/lessons.md`: F4 is about layout, not about how a test is written. It lives here and in S5. What it taught about the process is in the journal (6.17): when layout is the change, look at the screens, and turn what you see into an assertion.
