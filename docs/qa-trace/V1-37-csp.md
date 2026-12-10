# QA trace · v1.0 · Content Security Policy and security headers (#37)

**Status:** 4 · decided, tests seen failing, headers in place, 5 of 5 faults killed locally; waiting for the PR checks
**Workflow:** [qavant-qa-workflow v1.8.0](https://github.com/peterolah-qa/qavant-qa-workflow/tree/v1.8.0)
**Inputs read:** issue #37, `netlify.toml`, the built `apps/web/dist` (HTML, bundle, CSS), `apps/web/vite.config.ts`, `playwright.config.ts` (local web server), `tests/e2e/fixtures.ts`, `tests/e2e/support/netlify.ts`

## 1 · Requirement

API-05 (planned since R0): a Content Security Policy and security headers that allow no third-party origin.

## 2 · What can go wrong (risk analysis)

| # | Risk | Why it matters here |
| --- | --- | --- |
| K1 | **The policy breaks the app** | An inline script, an inline style tag, `eval`, a `data:` font or a library that injects `<style>` would be blocked; a broken app in production is worse than no CSP |
| K2 | **Local runs never see the CSP** | `vite preview` does not read `netlify.toml`: every local run would pass, and a violation would show up first in CI, or in production |
| K3 | **A policy that looks strict but is not** | `'unsafe-inline'`, a `*`, `https:` or `data:` anywhere quietly reopens the door |
| K4 | **Netlify's own preview tooling** | On deploy previews Netlify injects a script from our origin (`/.netlify/scripts/cdp`) that loads its drawer from `app.netlify.com`: our CSP blocks it, and its violations must not fail our tests – while ours must |
| K5 | **A guard that cannot fail** | A runtime check that ignores too much (every inline violation, every same-origin path) passes forever |
| K6 | **HSTS that cannot be taken back** | `preload` takes months to undo; `includeSubDomains` on the wrong host covers more than meant |
| K7 | **Headers on some paths only** | The SPA fallback (`/transactions/…`) and the hashed assets must carry them too |

## 3 · Findings made during test design

- **F1 · The built app needs nothing but its own origin:** one script and one stylesheet from `/assets`, local fonts, no inline script or style, no `eval`, no `new Function`, no `data:` or `blob:` URL. React sets styles through the CSSOM, which CSP does not restrict. So the strictest policy fits: `default-src 'none'` and `'self'` where something is needed.
- **F2 · No `upgrade-insecure-requests`:** HSTS covers production, and the directive would rewrite `http://localhost` in local runs.
- **F3 · One source for three readers:** Netlify, `vite preview` and the tests all read the headers from `netlify.toml` (`scripts/netlify-headers.mjs`), so the local server cannot drift from production.
- **F4 · A fault of mine was INVALID (L-006):** removing the preview headers left a variable unused and the build failed, so no test ran. Rewritten so it compiles; then killed by the right test.

## 4 · Open questions (need an answer before code)

| # | Question | AI suggestion |
| --- | --- | --- |
| Q1 | Enforce at once, or Report-Only first? | Enforce: nothing in the app needs more than our origin (F1), and every E2E test fails on a violation |
| Q2 | Collect violation reports at our own endpoint? | No: the tests guard the policy; a public write endpoint is one more thing to flood |
| Q3 | How strong an HSTS? | One year with subdomains, no preload (K6) |
| Q4 | Allow Netlify's drawer on previews? | No: the same policy everywhere, so previews test what production serves |

## 5 · Requirement IDs

| ID | Requirement |
| --- | --- |
| API-05 | Content Security Policy and security headers allow no third-party origin, no inline code, no eval and no framing; HSTS for a year with subdomains; every E2E test fails on a CSP violation |

## 6 · Scenarios (after the layer filter)

| # | Scenario | Req | Layer | Why this layer | Seen failure | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The policy in `netlify.toml`: `default-src 'none'`, every needed directive `'self'`, `base-uri`, `frame-ancestors`, `object-src` `'none'`; no `unsafe-`, `*`, scheme or `data:` anywhere; the reader proves it sees every rule | API-05 | unit | it is text in a file | H1 | keep |
| S2 | HSTS one year with subdomains; nosniff, DENY, referrer, COOP, CORP, Permissions-Policy | API-05 | unit | | H2 | keep |
| S3 | What a server sends: `/`, a deep link and a hashed script carry exactly the headers of `netlify.toml` – `vite preview` locally, Netlify in CI and in the nightly run | API-05 | E2E (request) | the wiring is the risk (K2, K7) | H4 | keep |
| S4 | The browser enforces it: an injected inline script does not run, a third-party image is not loaded, both reported as violations | API-05 | E2E | only a browser enforces CSP | H5 | keep |
| S5 | Every E2E test fails on a CSP violation of ours (fixture); Netlify's tooling is forgiven by blocked host or by the script it came from | API-05 | E2E (fixture) + unit (the filter) | ~90 tests become CSP regression tests (K1, K5) | H3; the filter's controls in the unit test | keep |

**Rejected by the layer filter:**
- "Scan the production page with a security scanner" → a scanner reports the same headers S3 asserts; it would add a third-party tool for no new fact.
- "Test every directive with a provoked violation in the browser" → S1 checks every directive; S4 proves the browser enforces the two that matter for XSS (script, exfiltration).

## 7 · Human decision

Reviewer: Peter, 10 Dec 2026, before the tests.

| Item | Decision | Note |
| --- | --- | --- |
| Q1 | **Enforce** | |
| Q2 | **No endpoint**; the tests guard the policy | |
| Q3 | **One year with subdomains, no preload** | |
| Q4 | **Not used**; blocked on previews as everywhere | |
| S1–S5 | **All kept** | |

## 8 · Tests and seen failures

The tests were run first against the code without the headers: the unit tests failed (no CSP, no HSTS), the header test got `undefined` where it wanted `nosniff`, and the injected inline script **ran** (`true` where `false` was demanded).

| # | Test | Layer | Seen failure | State |
| --- | --- | --- | --- | --- |
| S1 | `tests/unit/security-headers.test.ts` › the reader sees every rule … · the CSP allows our own origin only … | unit | red without the headers; H1 (`'unsafe-inline'`) → KILLED | ✅ |
| S2 | same › HSTS for a year with subdomains … | unit | red without the headers; H2 (`max-age=0`) → KILLED | ✅ |
| S3 | `tests/e2e/security-headers.spec.ts` › the page, a deep link and a script file all carry the security headers … | E2E | red without the headers; H4 (the local server stops sending them) → KILLED after F4 | ✅ |
| S4 | same › an injected inline script does not run, and a third-party image is not loaded | E2E | red without the headers (the script ran); H5 (the CSP header renamed) → KILLED | ✅ |
| S5 | `tests/e2e/fixtures.ts` (every E2E test) + `tests/unit/security-headers.test.ts` › the E2E guard forgives Netlify's preview tooling only … | E2E + unit | H3 (a tracking pixel in the page) → KILLED by the shell test, which knows nothing about CSP; the filter's controls: our own inline violation, a third-party image, a look-alike `/.netlify/` path on another host and `eval` are never forgiven | ✅ |

Faults: [`V1-37-csp.faults.json`](V1-37-csp.faults.json), 5 of 5 KILLED by the named test.
Locally: unit 307, mocked E2E 88 (mobile and desktop) with the CSP enforced by `vite preview`, axe included; guardrails clean.

## 9 · Lessons

No new lesson in `.ai/lessons.md`: F4 is L-006 again (a fault the compiler kills proves nothing), caught by `faults.mjs` reporting INVALID instead of KILLED.
