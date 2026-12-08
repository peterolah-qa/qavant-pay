#!/usr/bin/env bash
# Board for the next stage (8 Dec 2026): Qavant Pay v1.0 + the reusable AI QA workflow.
# Decisions behind it: docs/journal.md, Phase 6 (6.0–6.2).
#
# Run in the repo root:   bash scripts/board/2026-12-08-v1-and-workflow.sh
# Safe to run twice: milestones, labels, the repo and issues are created only when missing
# (lesson from 29 Oct, when a cleanup script ran twice and created duplicates #59 and #60).
set -euo pipefail

OWNER=peterolah-qa
R=$OWNER/qavant-pay
W=$OWNER/qavant-qa-workflow
PROJECT=5
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# ---------- helpers ----------
milestone() { # repo title description → prints the milestone title (gh uses titles)
  local repo=$1 title=$2 desc=$3
  if ! gh api "repos/$repo/milestones?state=all&per_page=100" --jq '.[].title' | grep -Fxq "$title"; then
    gh api "repos/$repo/milestones" -f title="$title" -f description="$desc" >/dev/null
    echo "  + milestone $repo · $title" >&2
  fi
}

label() { gh label create "$2" --repo "$1" --color "$3" --description "$4" --force >/dev/null; }

existing_issue() { # repo title → number of an issue with exactly this title (open or closed), or nothing
  gh issue list --repo "$1" --state all --limit 200 --search "in:title \"$2\"" --json number,title \
    --jq ".[] | select(.title == \"$2\") | .number" | head -1
}

board() { gh project item-add "$PROJECT" --owner "@me" --url "$1" >/dev/null 2>&1 || echo "   (add $1 to the board by hand)"; }

new_issue() { # repo milestone bodyfile title labels…
  local repo=$1 ms=$2 body=$3 title=$4; shift 4
  local n; n=$(existing_issue "$repo" "$title")
  if [[ -n "$n" ]]; then echo "  = #$n $title (exists)"; return; fi
  local args=(); for l in "$@"; do args+=(--label "$l"); done
  local url; url=$(gh issue create --repo "$repo" --milestone "$ms" --title "$title" --body-file "$body" "${args[@]}" | tail -1)
  board "$url"
  echo "  + $url  $title"
}

move() { # repo issue milestone [comment]
  gh issue edit "$2" --repo "$1" --milestone "$3" >/dev/null
  [[ -n "${4:-}" ]] && gh issue comment "$2" --repo "$1" --body "$4" >/dev/null
  echo "  → #$2 to $3"
}

close_done() { # repo issue comment
  if [[ $(gh issue view "$2" --repo "$1" --json state --jq .state) == OPEN ]]; then
    gh issue close "$2" --repo "$1" --comment "$3" >/dev/null; echo "  ✓ closed #$2"
  fi
}

# ---------- 1. the workflow repository ----------
echo "-> repository $W"
if ! gh repo view "$W" >/dev/null 2>&1; then
  gh repo create "$W" --public --add-readme \
    --description "Reusable AI-assisted QA workflow: rules, prompts, guardrails, gates and a golden set. First used by Qavant Pay."
  echo "  + created $W"
else
  echo "  = exists"
fi
label "$W" ai-workflow 7C5CFF "AI QA workflow"
label "$W" P1 B60205 "Must have"
label "$W" P2 FBCA04 "Should have"
milestone "$W" "v1" "First usable version: used by Qavant Pay and adopted by a second project."

# ---------- 2. qavant-pay labels and milestones ----------
echo "-> labels and milestones in $R"
label "$R" phase-6 3FE0C5 "v1.0 + AI QA workflow"
label "$R" ai-workflow 7C5CFF "AI QA workflow"
milestone "$R" "v1.0" "Everything the app shows is finished, tested and honest. Order: workflow adoption → R1 through the workflow → gates → shell restyle → security → docs and release."
milestone "$R" "v2" "Roadmap after v1.0: R2–R9 features, mobile (Android), API contract, published report."

# ---------- 3. workflow issues (W0–W7) ----------
echo "-> workflow issues"
cat > "$TMP/w0.md" <<'EOF'
Skeleton of the reusable workflow.

- `README.md` with the workflow on one diagram: rules → test design → generation → automatic gates → human review → metrics and learning
- `qa-workflow.config.json` (+ JSON schema): what differs per project (test dirs, layers, commands, fixtures catalogue)
- Reusable workflows called with `uses: peterolah-qa/qavant-qa-workflow/.github/workflows/<name>.yml@v1`
- Semantic versions, tag `v1` moves with compatible releases

**Done when:** Qavant Pay can reference the repo, and the README explains the flow in under 2 minutes.
EOF
new_issue "$W" v1 "$TMP/w0.md" "W0 · Repo skeleton, config schema, README with the workflow diagram, versioning" P1 ai-workflow

cat > "$TMP/w1.md" <<'EOF'
Rules and prompts the AI works with, versioned in the repo.

- `.ai/AGENTS.md`: layer filter ("does this belong in E2E, or does an API/unit test cover it?"), locators only from `data-testid`/roles, requirement IDs in test names, "no test without a seen failure", state through API/fixtures and UI only for the feature under test
- **Do / Don't pairs with real code** from the consuming repo, each linked to the PR where the mistake was corrected
- Fixtures and API helper catalogue (generated from the project's config)
- `.ai/prompts/`: test design from PRD/ADR, layer triage, generation with live DOM context (Playwright MCP), failure triage
- Feedback loop: PR label `ai-lesson` → a reminder to add a Do/Don't pair

**Done when:** Qavant Pay's R1 tests were designed and generated with these files, and at least one Do/Don't pair comes from a real review.
EOF
new_issue "$W" v1 "$TMP/w1.md" "W1 · AGENTS.md with Do/Don't pairs and fixtures catalogue, versioned prompts, ai-lesson feedback loop" P1 ai-workflow

cat > "$TMP/w2.md" <<'EOF'
Move the mechanical part of the review checklist into automatic gates.

- `eslint-plugin-playwright` + custom rules: no `waitForTimeout`, no `.nth()`, no raw CSS selectors in specs, no test without `expect`
- gitleaks (secret scanning) in CI
- Reusable workflow `lint-gate.yml`

**Done when:** a mutant spec with `waitForTimeout(3000)` and a fake secret are both rejected in CI (seen red, then green).
EOF
new_issue "$W" v1 "$TMP/w2.md" "W2 · Guardrails: eslint-plugin-playwright with custom rules, secret scanning" P1 ai-workflow

cat > "$TMP/w3.md" <<'EOF'
Gate for every PR that adds or changes tests.

- PR template with the human part of the checklist only: oracle (does the test check the business requirement?) and coverage
- `qa-trace.md` template: AI proposal → human decision (kept / rejected and why) → test → layer → seen failure
- Burn-in: changed specs only, `--repeat-each=5`
- `qa-gate.yml` fails a PR with changed tests and no trace

**Done when:** a Qavant Pay PR without a trace is red, the same PR with a trace is green, and a deliberately flaky spec fails the burn-in.
EOF
new_issue "$W" v1 "$TMP/w3.md" "W3 · QA gate: PR template, qa-trace per feature, burn-in of changed specs" P1 ai-workflow

cat > "$TMP/w4.md" <<'EOF'
Mutation testing where it is fast and meaningful: the logic layer only.

- StrykerJS in incremental mode on changed files of the logic package (Qavant Pay: `packages/core`)
- Reusable workflow `mutation.yml`, score threshold in config
- E2E is verified with fault injection (`page.route()`), not mutation runs — documented in the README

**Done when:** a PR that weakens a test in `packages/core` drops the score below the threshold and fails.
EOF
new_issue "$W" v1 "$TMP/w4.md" "W4 · Mutation testing on the logic layer (Stryker incremental), fault injection for E2E" P2 ai-workflow

cat > "$TMP/w5.md" <<'EOF'
Measure the workflow instead of trusting it.

- `golden-set/`: 7 real bugs from the Qavant Pay journal with known cause (1.1 Blobs race, 2.1 two clocks, 2.3 IBAN status, 2.4 double click, 2.6 stale search, P.3 snapshot race, R.3 Netlify Drawer)
- Each case: input (requirement / diff / log), known risk, expected finding
- Runner prints how many the AI found; result with date and model goes to the README
- Run when the model or `AGENTS.md` changes

**Done when:** the first result is in the README, whatever the score.
EOF
new_issue "$W" v1 "$TMP/w5.md" "W5 · Golden set from 7 journal bugs, runner, results per model in the README" P1 ai-workflow

cat > "$TMP/w6.md" <<'EOF'
AI triage when a test fails in CI. Suggests, never fixes; no self-healing.

- Collect the failing test's log, error and diff; mask tokens, cookies and URLs with secrets before sending
- Comment on the PR: real bug or flaky test, likely cause, where to look
- API key only as a GitHub secret; synthetic test data only
- Accuracy measured on the golden set (W5)

**Done when:** a deliberately broken PR gets a triage comment, and its accuracy on the golden set is recorded.
EOF
new_issue "$W" v1 "$TMP/w6.md" "W6 · Failure triage in CI with masked logs, measured on the golden set" P2 ai-workflow

cat > "$TMP/w7.md" <<'EOF'
Prove the workflow is portable.

- `init.mjs`: asks for stack, test dirs and commands, writes `qa-workflow.config.json`, `AGENTS.md`, PR template and the workflow calls
- Adopt it in a second repository (qavant-tests or team-pulse – decision pending) and take one PR through the whole flow

**Done when:** the second repo has a merged PR with a qa-trace and green gates, set up only through `init.mjs`.
EOF
new_issue "$W" v1 "$TMP/w7.md" "W7 · init.mjs and adoption in a second repository" P1 ai-workflow

# ---------- 4. qavant-pay v1.0 ----------
echo "-> qavant-pay v1.0"
cat > "$TMP/q0.md" <<'EOF'
Qavant Pay is the first user of peterolah-qa/qavant-qa-workflow.

- `AGENTS.md` and prompts from the workflow, with Qavant Pay's fixtures (`pin`, `mockBank`, sandbox per visitor) in the catalogue
- CI calls the reusable gates `@v1`
- `docs/qa-trace/` exists; R1 (#62) is the first feature built through it

Depends on W0–W3.
EOF
new_issue "$R" v1.0 "$TMP/q0.md" "v1.0 · Adopt the AI QA workflow (AGENTS.md, gates, qa-trace)" P1 phase-6 ai-workflow

cat > "$TMP/q1.md" <<'EOF'
Nobody watches production today; the last proof that it works is the merge run.

- Nightly workflow: API + live E2E against https://pay.qavant.dev, issue opened on failure
- Required status checks on `main`: *Lint · typecheck · build* and *Playwright vs Netlify deploy* (journal R.4)

Part of #36 (the published report stays in v2).
EOF
new_issue "$R" v1.0 "$TMP/q1.md" "v1.0 · Nightly run against production + required status checks on main" P1 phase-6

cat > "$TMP/q2.md" <<'EOF'
Transfer, History and Detail still use the old layout without the bottom navigation, and 9 colours are hard-coded outside the tokens (Detail still has a green from the old lime palette – the same kind of bug as journal 3.3).

- The three screens inside `AppShell`, Ion Violet tokens only
- No new features (those stay in R2 #63 and R3 #64)
- All existing tests green, `data-testid` unchanged
EOF
new_issue "$R" v1.0 "$TMP/q2.md" "v1.0 · Transfer, History, Detail in the app shell; hard-coded colours into tokens" P1 phase-6 redesign

cat > "$TMP/q3.md" <<'EOF'
`POST /api/session` creates a sandbox for anyone without a cookie. A script can call it thousands of times and fill the free database.

- Limit sandbox creation per client (429 + `Retry-After`)
- API test: the limit holds, a normal visitor is never affected
- Journal entry as a security finding
EOF
new_issue "$R" v1.0 "$TMP/q3.md" "v1.0 · Rate limit on sandbox creation (POST /api/session)" P1 phase-6 security

cat > "$TMP/q4.md" <<'EOF'
- Phase 4 (mobile, #40–42) recorded as a deliberate deferral, so the numbering has no silent gap
- Decisions since 10 Nov recorded (done in 6.0–6.2; keep updated)
- One numbers table; the table "after PR #52" moves to a history section
- Closing summary of v1.0: what is proven, what is deliberately not done
EOF
new_issue "$R" v1.0 "$TMP/q4.md" "v1.0 · Journal: phase 4 decision, one numbers table, v1.0 summary" P2 phase-6 documentation

cat > "$TMP/q5.md" <<'EOF'
- README numbers and screenshots updated
- Release notes, tag `v1.0`
- Case study from journal 1.1 + P.3 (#45)
EOF
new_issue "$R" v1.0 "$TMP/q5.md" "v1.0 · Release: README, release notes, tag v1.0" P1 phase-6 documentation

cat > "$TMP/q6.md" <<'EOF'
One schema (zod) shared by the server, the mocked bank in E2E and the API tests, so the mock cannot drift from the server. Rest of #27.
EOF
new_issue "$R" v2 "$TMP/q6.md" "API contract: one zod schema for server, mock and API tests" P2

echo "-> existing issues to milestones"
move "$R" 62 v1.0 "Part of v1.0. Built through the AI QA workflow (first qa-trace). Includes the rest of #33: AUTH-06, DASH-02..03."
move "$R" 35 v1.0 "Part of v1.0: baselines on every screen after the shell restyle (journal 3.3)."
move "$R" 37 v1.0
move "$R" 45 v1.0 "Written as part of the v1.0 release."
for n in 63 64 65 66 67 68 69 70 40 41 42 39 57 25 36; do move "$R" "$n" v2; done

echo "-> close what is done"
close_done "$R" 27 "Done: 44 API tests incl. contract, 401, IDOR, idempotency and limits. The zod contract moved to its own v2 issue."
close_done "$R" 33 "Done except AUTH-06 and DASH-02..03, which move to R1 (#62)."
close_done "$R" 38 "Done in #73 (demo, screenshots, CI links, diagrams). GIF and published report stay with #36."

echo ""
echo "qavant-pay v1.0:";  gh issue list --repo "$R" --milestone v1.0 --state open
echo ""
echo "qavant-qa-workflow v1:"; gh issue list --repo "$W" --milestone v1 --state open
