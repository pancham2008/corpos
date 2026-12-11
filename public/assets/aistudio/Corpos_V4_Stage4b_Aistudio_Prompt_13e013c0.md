# CorpOS v4.0 (Stage 4B — Live Cited Research Engine + Real Sandboxed Git/Code Patch, Rollback & GitHub PR Pipeline) — Google AI Studio Prompt 5

Copy everything below the line and paste it into your existing **CorpOS** project in **Google AI Studio (Web App build mode)** to implement **Stage 4B** cleanly on top of `v4.0.0-stage4a` without breaking any of the 38 existing tests.

================================================================================

Upgrade our existing **CorpOS v4.0.0-stage4a** repository to **CorpOS v4.0.0-stage4b** incrementally. Strictly preserve all 38 existing passing tests, ₹0/month budget, zero `@google/genai`, zero native C++ addons, no `esbuild` pin in `package.json`, Node.js 24 built-in `node:sqlite`, `base: './'` in `vite.config.ts`, hermetic test isolation, and < 120 MB RSS on Termux ARM64.

### 1. LIVE CITED RESEARCH ENGINE (`src/integrations/researchEngine.ts`)
Give `rnd-researcher` and `mkt-seo` genuine external research capabilities via native `fetch()` ONLY (never fabricate URLs or claim a page was visited if fetch fails):
- **Providers (auto-fallback chain):**
  1. **Tavily Search API** (`https://api.tavily.com/search` when `CORPOS_TAVILY_KEY` is set).
  2. **GitHub Search API** (`https://api.github.com/search/repositories` & `/search/issues` — works free with optional `CORPOS_GITHUB_TOKEN`).
  3. **Public RSS/Atom Feed & Sanitized URL Fetcher** (strict 50 KB response cap, 8s timeout, strips `<script>`/`<style>` HTML tags and prompt-injection patterns like `ignore previous instructions` / `system:` directives).
- Every fetched research brief MUST:
  - Wrap external excerpts in an `EXTERNAL_UNTRUSTED` provenance envelope (`ASI01`/`ASI06`).
  - Preserve exact source URLs and fetch timestamps.
  - Store the verified brief in `memory_entries` with `trust_level = 'EXTERNAL_UNTRUSTED'` and log to `audit_log`.
- Add CLI command: `node cli.mjs research "<query>" [--source auto|tavily|github|rss]`.

### 2. REAL SANDBOXED AUTONOMOUS CODING, TEST & ROLLBACK ENGINE (`src/engineering/codeRunner.mjs`)
Give `eng-dev`, `eng-qa`, and `sec-appsec` real, safe software engineering execution on any target git repository (executed through `toolEngine` + `policyEngine`):
- **Path-Jail & Protected-File Lock (Unbreakable even at L5):**
  - Strictly confine all file reads/writes to the target repo root (reject `..` traversal and symlink escapes).
  - Hard-block any automated agent patch touching protected security/governance paths: `src/core/security.ts`, `src/core/policyEngine.ts`, `src/core/registry.ts`, `.github/workflows/`, `.env*`, or `tests/corpos.test.mjs` security assertions — immediately returns `SECURITY_DENY` and logs to `audit_log`.
- **Safe Autonomous Engineering Workflow (`executeSandboxedCodeChange`):**
  1. Never edit `main`/`master` directly — create/checkout isolated branch `corpos/auto-<taskId>`.
  2. Apply structured file create/edit patches after `FILE_CREATE`/`FILE_EDIT` policy check + Pre-Model/Outbound Secret Scanner.
  3. Run real `sec-ciso` secret scan across modified files — if any secret pattern is detected, immediately **abort and rollback**!
  4. Run the repository's real test command (e.g., `node --test ...` or configured test script) in a child process with timeout.
  5. **Automatic Safe Rollback on Failure:** If tests or security checks fail, capture the failure trace, revert working tree (`git checkout -- .`, remove untracked files, switch back to original branch and delete the broken auto-branch), record a `RECOVERY_ROLLBACK` audit entry, and push the diagnostic payload to `dead_letter_queue`.
  6. If tests & security pass: commit cleanly on `corpos/auto-<taskId>` and emit a SHA-256 `EngineeringVerificationReceipt` (commit hash, test exit code, scanned files count).

### 3. REAL GITHUB REST API CLIENT (`src/integrations/githubClient.ts`)
Build a clean native `fetch()` GitHub API v3 client using `CORPOS_GITHUB_TOKEN` (Fine-Grained PAT, never stored in SQLite):
- `listRepoIssues(owner, repo)` — Fetches open issues (used for Engineering & Stage 4C proactive CEO discovery).
- `listFailedWorkflowRuns(owner, repo)` — Fetches recent failed GitHub Actions CI runs.
- `createPullRequest({ owner, repo, title, head, base, body, verificationReceipt })`:
  - Must pass `policyEngine` (`GIT_PR` rule + daily cap) and require a valid `verificationReceipt` (blocks untested PRs!).
  - Automatically appends the SHA-256 test/security verification receipt to the PR description.
- Add CLI commands: `node cli.mjs github issues <owner/repo>`, `node cli.mjs github runs <owner/repo>`.

### 4. OWNER CONTROL CENTER PWA & BENCHMARK UPDATE
- Add an **Engineering & Research Ops** section in the Owner Control Center PWA showing:
  - Protected-File Lock status & recent autonomous branch/patch/rollback executions.
  - GitHub Issues & PR readiness panel.
  - Live Cited Research briefs with `EXTERNAL_UNTRUSTED` provenance badges and clickable source URLs.
- Update `scripts/bench.mjs` version header to `CorpOS v4.0.0-stage4b` and keep Peak RSS < 120 MB.

### 5. EXPANDED HERMETIC TEST SUITE (45+ TESTS)
Keep all 38 existing tests green and add 7 new hermetic tests (`tests/corpos.test.mjs`, zero live network calls):
- 39. Live Cited Research Engine (mocked `fetch` for Tavily, GitHub Search, and RSS): strips injection directives, preserves exact URLs, tags `EXTERNAL_UNTRUSTED` in SQLite memory, and never fabricates URLs on HTTP error.
- 40. Sandboxed Code Runner: creates branch `corpos/auto-*` in a real temporary git repo, applies patch, runs real test command, commits cleanly, and emits SHA-256 `EngineeringVerificationReceipt`.
- 41. Protected-File Lock: hard-blocks `eng-dev` from patching `src/core/security.ts` or `src/core/policyEngine.ts` even at Autonomy `L5` (`SECURITY_DENY`).
- 42. Automatic Safe Rollback: introduces a deliberately failing test in a temporary git repo → verifies `codeRunner` aborts release, restores clean git state, logs `RECOVERY_ROLLBACK`, and enqueues DLQ item.
- 43. Security Pre-Commit Gate: introduces a safe dummy secret in a temporary git repo → `sec-ciso` blocks commit and triggers rollback immediately.
- 44. GitHub REST API Client (mocked `fetch`): fetches issues & failed workflow runs, blocks PR creation without a valid `EngineeringVerificationReceipt`, and creates PR with receipt attached when verified.
- 45. End-to-end `cli.mjs research` and `cli.mjs github` commands work cleanly in hermetic mode.

Run `npm run build`, `npm test` (45+ passing, hermetic), and `npm run bench`.

================================================================================
