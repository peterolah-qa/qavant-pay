# QA trace · API-07 · Nightly run against production (#75)

**Status:** 5 · merged in #88, proven by the first nightly run on 8 Dec 2026 (139 passed against https://pay.qavant.dev; journal 6.9)

> Written after the fact. The QA gate's first run (W3, journal 6.11) found that the test for API-07 had no trace.
> Everything below is taken from the PR, the journal and the commands that were run at the time; nothing was re-run for this file.

## 1 · Requirement

**API-07:** production is tested every night; a failure opens one issue (further failures comment on it), the first green night closes it. Defined in `docs/requirements.md`. Issue #75.

## 2 · What can go wrong

- **Noise:** a new issue every failed night buries the first one (the duplicates of #59/#60 were exactly this).
- **A false all-clear:** a cancelled or skipped run closes the open issue although production was never checked.
- **Silence:** a red night that opens nothing, or a recovered production whose issue stays open forever.
- **Wrong target:** testing the Netlify alias instead of the domain visitors use, so DNS and the certificate are never checked.

## 3 · AI proposal

Proposed by the AI in the session that built #75: split the script into a pure decision `nightlyAction({ outcome, openIssue })` and a thin side-effecting part; unit-test the decision table; prove the side effects against a local fake GitHub; target `https://pay.qavant.dev`.

## 4 · Human decision

Kept as proposed; the order (nightly before the remaining v1.0 items) was Peter's choice. The domain, not the alias, was decided explicitly. No scenario was moved to another layer: the decision is pure logic (unit), the API calls were proven once end to end, and the real run is the nightly itself.

## 5 · Tests and seen failures

| Scenario | Layer | Test | Seen failure |
| --- | --- | --- | --- |
| first failed night → one issue | unit | `tests/unit/nightly-issue.test.ts` › failure with no open issue → create (API-07) | mutant N1 "a new issue every failed night" killed |
| another failed night → comment, not a second issue | unit | … › failure with open issue → comment (API-07) | N1 killed by this case |
| green night → close | unit | … › success with open issue → close (API-07) | mutant N3 "never closes" killed |
| cancelled / skipped → nothing | unit | … › cancelled / skipped → none (API-07) | mutant N2 "a cancelled run closes the issue" killed |
| the real API calls | script against a fake GitHub | green, red, red, cancelled, green, green | exactly 1 issue, 2 comments, closed (journal 6.9) |
| production really is tested | nightly run | `nightly.yml` via workflow_dispatch | first run green, 139 passed; a red night has not happened yet |
| the issue carries the masked triage (W6) | unit | … › nightly issue text with the triage (API-07): appended collapsed / no triage → text unchanged / too long → cut, says where the rest is | 3 hand mutants killed (empty triage treated as present, no cut, a different section title) |

## 6 · Lessons

None added to `.ai/lessons.md`. The lesson of this trace is in the gate itself: a test without a trace is now a red check, not a reviewer's memory.
