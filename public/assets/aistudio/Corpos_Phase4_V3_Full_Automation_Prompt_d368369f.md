# CorpOS v3.0.0 (Phase 4 — Full 12-Department Autonomous Corporation) — Google AI Studio Prompt 3

Copy everything below the line and paste it into your existing **CorpOS** project in **Google AI Studio (Web App build mode)** to upgrade `v2.0.0` to the complete **12-Department, 29-Agent Autonomous AI Corporation (`v3.0.0`)**.

================================================================================

Upgrade our existing **CorpOS v2.0.0** repository to **CorpOS v3.0.0 — Full 12-Department Autonomous AI Corporation** while strictly preserving all core constraints: ₹0/month budget, zero `@google/genai`, zero native C++ addons, no `esbuild` pin in `package.json`, Node.js 24 built-in `node:sqlite`, `base: './'` in `vite.config.ts`, active late-2026 default models (`gemini-3.5-flash-lite` -> `gemini-3.8-flash` fallback, Groq `openai/gpt-oss-120b`), and < 120 MB RSS on Termux ARM64.

### 1. FIX HERMETIC TEST ISOLATION FIRST (`tests/corpos.test.mjs`)
Ensure `npm test` is **100% hermetic and fast (< 15 seconds)** even when `CORPOS_GEMINI_KEY`, `CORPOS_GROQ_KEY`, `CORPOS_CF_TOKEN`, or `CORPOS_OPENROUTER_KEY` are exported in the developer's Termux shell:
- At the top of `tests/corpos.test.mjs`, clear those `CORPOS_*_KEY` / `CORPOS_CF_*` environment variables before running the suite (only temporarily setting them inside the env-auto-detection test with a mocked `fetch`).
- Never make live external network calls during `npm test`.

### 2. COMPLETE 12-DEPARTMENT, 29-AGENT ORGANIZATION (`src/core/registry.ts` & Idempotent SQLite Migration)
Upgrade the registry cleanly from 7 departments / 16 agents to **ALL 12 Departments / 29 Specialized Agents** with idempotent `init` migration (existing `v1.0.0` / `v2.0.0` `.corpos/corpos.sqlite` databases MUST upgrade smoothly to 29 agents without losing any existing tasks, approvals, or audit log entries):

1. **Executive Management (`executive`):** `exec-ceo` (Nexus CEO), `exec-cso` (Chief Strategy Officer)
2. **Operations & Administration (`operations`):** `ops-coo` (Pulse COO), `ops-continuity` (Business Continuity & Backup Agent)
3. **Human Resources (`hr`):** `hr-manager` (Roster HR), `hr-evaluator` (Performance & Prompt Evaluator)
4. **Cybersecurity (`cybersecurity`):** `sec-ciso` (Aegis CISO), `sec-appsec` (AppSec & Supply-Chain Scanner)
5. **Technology & Engineering (`engineering`):** `eng-cto` (Forge CTO), `eng-dev` (Builder Dev), `eng-qa` (Verifier QA), `eng-devops` (DevOps & Release Health Agent)
6. **Finance & Accounting (`finance`):** `fin-cfo` (Ledger CFO), `fin-cost` (Cost & Free-Tier Quota Optimizer)
7. **Marketing (`marketing`):** `mkt-director` (Marketing Director), `mkt-seo` (SEO & Competitor Research Agent), `mkt-content` (Content Calendar & Copy Agent — draft-only)
8. **Sales & Customer Relations (`sales`):** `sales-director` (Sales & CRM Director), `sales-support` (Customer Support & Feedback Analyst — draft-only)
9. **Research & Development (`rnd`):** `rnd-researcher` (Scout R&D), `rnd-feasibility` (Feasibility & Prototype Analyst)
10. **Legal & Compliance (`legal_compliance`):** `legal-manager`, `legal-privacy`, `legal-policy` (all outputs deterministically stamped `[PRELIMINARY AI ASSESSMENT — NOT LEGAL ADVICE]`)
11. **Product & Design (`product_design`):** `prod-docs` (Atlas Product), `prod-ux` (UI/UX & Accessibility Auditor)
12. **Data & Business Intelligence (`data_bi`):** `data-cdo`, `data-analyst`, `data-quality`

Every agent must have a SHA-256 signed Capability Manifest, A2A v1.0 `AgentCard`, strict RBAC permissions, and scoped memory namespace.

### 3. LOCAL CRM, MARKETING CONTENT CALENDAR & AUTONOMOUS SCHEDULER (`STRICT` SQLite Tables)
Add 3 new `STRICT` tables to `src/storage/sqliteAdapter.mjs` (and mirrored browser storage):
- `crm_leads` (`lead_id`, `company_name`, `contact_name`, `stage` in `NEW|QUALIFIED|PROPOSAL_DRAFT|OWNER_APPROVED|CLOSED`, `score`, `notes`, `draft_outreach`, `approval_id`, `created_at`, `updated_at`) — **Hard Guardrail:** Any external outreach or sales commitment MUST pause at the **ASI09 Approval Gate** (`EXTERNAL_COMMS`).
- `content_calendar` (`item_id`, `campaign`, `channel`, `title`, `seo_keywords`, `draft_body`, `status` in `DRAFT|QA_REVIEW|OWNER_APPROVED|PUBLISHED`, `approval_id`, `scheduled_for`, `created_at`) — **Hard Guardrail:** Publishing externally MUST pause at the **ASI09 Approval Gate** (`EXTERNAL_COMMS`).
- `scheduled_jobs` (`job_id`, `name`, `cadence`, `job_type` in `DAILY_STANDUP|SECURITY_AUDIT|QUOTA_REPORT|ENCRYPTED_BACKUP|DATA_QUALITY_CHECK`, `min_autonomy_level`, `enabled`, `last_run_at`, `last_status`, `next_run_at`).

### 4. AUTONOMOUS OPERATIONS ENGINE (`src/core/scheduler.ts`, `cli.mjs daemon`, GitHub Actions Cron)
- Build a deterministic **Autonomous Tick Engine** (`runAutonomousTick()`):
  - Checks `emergency_stopped` (immediately aborts if engaged) and `autonomy_level` (runs only jobs allowed at the current Autonomy Level `0–4`, never running high-risk actions without Owner approval).
  - Executes due low-risk recurring jobs (Daily Blackboard Standup, Security & License Scan, Data Quality Check, Quota Health Report, Encrypted `VACUUM INTO` Backup) and logs every run to the SHA-256 `audit_log`.
- Add CLI commands in `cli.mjs`:
  - `node cli.mjs tick` — Execute one autonomous cycle immediately (great for Termux cron or manual check).
  - `node cli.mjs daemon [--interval-min 30]` — Lightweight event-driven Termux background loop (zero busy-wait polling, respects `SIGINT`/`SIGTERM` and Kill Switch).
  - `node cli.mjs crm list | add "<company>" "<notes>"` — Manage local CRM leads.
  - `node cli.mjs marketing list | draft "<campaign>" "<title>"` — Draft marketing calendar items.
- Add `.github/workflows/autonomous-ops.yml` — Scheduled daily GitHub Actions workflow (`cron: '0 0 * * *'` + `workflow_dispatch`) that runs `npm test`, `node cli.mjs init`, `node cli.mjs tick`, `node cli.mjs scan licenses`, `node cli.mjs scan secrets`, and `node cli.mjs audit verify` at ₹0/month.

### 5. A2A v1.0 EXTERNAL WORKER BRIDGE (`src/core/a2aBridge.ts`)
- Implement a clean, optional **A2A v1.0 JSON-RPC 2.0** delegation adapter (`delegateToExternalA2AWorker`) so `eng-cto` can delegate coding subtasks to an external A2A-compatible worker (such as **PocketSwarm**) when configured via `CORPOS_A2A_WORKER_URL`, validating the remote `AgentCard`, running the Pre-Model Secret Scanner on outbound payloads, and recording a SHA-256 receipt in `audit_log`.

### 6. OWNER CONTROL CENTER PWA UPGRADES
- Update **Org & Agents** to filter and display all **12 Departments / 29 Agents** cleanly on mobile and desktop.
- Add a **Growth & CRM** view (Local CRM Pipeline + Marketing Content Calendar with 1-tap draft creation that routes external send/publish actions straight to the **ASI09 Approval Center**).
- Add an **Autonomous Ops** panel inside Command Overview (toggle scheduled jobs, 1-tap `Run Autonomous Tick`, view last run status & A2A bridge status).

### 7. EXPANDED AUTOMATED TEST SUITE (30+ TESTS)
Expand `tests/corpos.test.mjs` to **at least 30 real, hermetic automated tests** covering all 25 existing tests plus:
- 26. Idempotent `v2.0.0 -> v3.0.0` migration upgrading 16 agents to 29 agents across all 12 departments without losing tasks/audit rows.
- 27. Local CRM lead creation & mandatory `ASI09` `EXTERNAL_COMMS` approval gate before outreach.
- 28. Marketing Content Calendar draft creation & mandatory `ASI09` `EXTERNAL_COMMS` approval gate before publishing.
- 29. Autonomous Scheduler `runAutonomousTick()` respects Autonomy Level (`L0–L4`) and halts immediately when Emergency Kill Switch is active.
- 30. A2A v1.0 JSON-RPC 2.0 delegation adapter blocks leaked secrets via Pre-Model DLP and logs verified SHA-256 receipt.
- 31. Hermetic test verification confirming zero accidental live API calls even if `CORPOS_GEMINI_KEY` is present in the environment.

Run `npm run build`, `npm test`, and `npm run bench` to verify all 30+ tests pass with zero TypeScript errors and < 120 MB RSS on ARM64.

================================================================================
