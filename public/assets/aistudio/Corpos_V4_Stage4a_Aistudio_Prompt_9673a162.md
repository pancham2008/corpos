# CorpOS v4.0 (Stage 4A — Policy Engine L0–L5, Tool Execution Engine, Connection Center, DLQ & Telegram Bot) — Google AI Studio Prompt 4

Copy everything below the line and paste it into your existing **CorpOS** project in **Google AI Studio (Web App build mode)** to implement **Stage 4A** incrementally without breaking any of the 31 existing tests.

================================================================================

Upgrade our existing **CorpOS v3.0.0** repository to **CorpOS v4.0.0-stage4a** incrementally. Strictly preserve all existing working features, all 31 passing tests, ₹0/month budget, zero `@google/genai`, zero native C++ addons, no `esbuild` pin in `package.json`, Node.js 24 built-in `node:sqlite`, `base: './'` in `vite.config.ts`, hermetic test isolation, and < 120 MB RSS on Termux ARM64.

### 1. IDEMPOTENT SQLITE MIGRATION (`v3.0.0 -> v4.0.0`) (`src/storage/sqliteAdapter.mjs`)
Upgrade `.corpos/corpos.sqlite` cleanly without losing any existing 29 agents, tasks, approvals, CRM/marketing records, or SHA-256 audit log entries:
- Safely migrate `company_state` so `autonomy_level` supports **`0` through `5`** (`CHECK (autonomy_level BETWEEN 0 AND 5)`).
- Add 4 new `STRICT` tables (and mirror in `browserAdapter.ts`):
  1. `policy_rules` (`rule_id`, `action_category` UNIQUE, `min_autonomy_level`, `auto_approve`, `allowed_scope_json`, `max_per_day`, `financial_limit_inr`, `requires_verification`, `rollback_strategy`, `escalation_condition`, `locked_by_owner`, `updated_at`) — seeded with all **19 governance categories** (File Read/Create/Edit/Delete, Git Commit/Push/PR, Code Deploy, Email Send, Customer Comms, Social Publish, CRM Modify, Invoice Prep, Financial Tx, Subscription Purchase, Agent Create/Retire, Security Policy Change, Production Config Change).
  2. `integrations` (`integration_id`, `name`, `category`, `auth_type`, `required_env_json`, `status` in `CONNECTED|DISCONNECTED|ERROR|EXPIRED`, `last_tested_at`, `last_error`, `quota_summary_json`, `updated_at`) — **NEVER store raw API keys or tokens in SQLite**.
  3. `dead_letter_queue` (`dlq_id`, `task_id`, `agent_id`, `tool_id`, `error_message`, `attempts`, `payload_json`, `status` in `OPEN|RETRIED|RESOLVED|DISCARDED`, `created_at`, `updated_at`).
  4. `tool_executions` (`exec_id`, `tool_id`, `agent_id`, `task_id`, `policy_verdict`, `status`, `latency_ms`, `attempts`, `error_message`, `created_at`).

### 2. POLICY-BOUNDED AUTONOMY ENGINE (`L0–L5`) (`src/core/policyEngine.ts`)
Implement a deterministic policy evaluator:
- Levels: `L0` (Disabled), `L1` (Recommendation), `L2` (Supervised), `L3` (Routine Autonomy), `L4` (Advanced Autonomy), `L5` (Policy-Bounded Autonomy).
- `evaluateActionPolicy({ actorId, actionCategory, targetScope, estimatedSpendInr })`:
  - Checks `emergency_stopped` (immediate `DENY`).
  - **Unbreakable Self-Modification Lock:** Any agent attempting `SECURITY_POLICY_CHANGE`, `PRODUCTION_CONFIG_CHANGE`, or editing protected security/policy files is **ALWAYS** blocked from auto-execution (`REQUIRE_OWNER_APPROVAL`), even at `L5`.
  - **Zero-Spend Hard Lock:** If `estimatedSpendInr > rule.financial_limit_inr` (default `0`), immediately returns `DENY_SPEND_LIMIT` and logs `SECURITY_DENY`.
  - Checks daily execution frequency against `tool_executions` (`max_per_day`). If exceeded, escalates to Owner Approval.
  - If `company.autonomy_level >= rule.min_autonomy_level && rule.auto_approve === 1` and scope matches `allowed_scope_json`, returns `AUTO_ALLOW` (eliminating repetitive manual approvals for pre-authorized routine work!). Otherwise returns `REQUIRE_OWNER_APPROVAL`.

### 3. CENTRAL TOOL EXECUTION ENGINE & DLQ (`src/core/toolEngine.ts`)
Build a unified, audited execution pipeline for every agent tool call:
1. Validate agent is `ACTIVE` (not `PAUSED`/`QUARANTINED`) and authorized via Capability RBAC (`ASI03`).
2. Verify MCP tool `schema_sha256` in `mcp_tools` (`ASI04`).
3. Evaluate `policyEngine.evaluateActionPolicy(...)`.
4. Run Pre-Model / Outbound Secret Scanner on parameters (`ASI01`/`ASI06`).
5. Validate input schema and execute with configurable timeout + exponential backoff retries (default `maxRetries = 2`).
6. On exhausted retries, automatically push the failed job into `dead_letter_queue` (`status = 'OPEN'`), record in `tool_executions`, and log to SHA-256 `audit_log`.
7. Add `retryDlqItem(dlqId)` so failed jobs can be safely re-executed with idempotency protection.

### 4. TELEGRAM OWNER BOT CONTROLLER (`src/integrations/telegramBot.ts`)
Build a real zero-cost Telegram Bot API integration using native `fetch()` ONLY (`https://api.telegram.org/bot<token>/...`):
- Reads `CORPOS_TELEGRAM_BOT_TOKEN` and `CORPOS_TELEGRAM_CHAT_ID` strictly from `process.env` (never persisted to SQLite/Git).
- **Strict Owner Chat-ID Lock:** Any incoming update where `String(update.message.chat.id) !== String(ownerChatId)` MUST be immediately rejected and logged as `SECURITY_DENY` in `audit_log`.
- Supported Owner Commands:
  - `/status` — Concise company health summary (Autonomy Level, 29 agents, pending approvals, DLQ count, audit integrity).
  - `/approvals` — Lists pending `ASI09` tickets with IDs and targets.
  - `/approve <approval_id>` / `/reject <approval_id>` — Approves or rejects a pending ticket remotely.
  - `/tick` — Runs one `runAutonomousTick()` cycle and replies with the summary.
  - `/kill` — Immediately engages the Emergency Kill Switch (`OWNER_OVERRIDE`).
  - `/resume` — Disengages Emergency Kill Switch.
- Intelligent Alert Helper (`sendOwnerAlert(severity, title, body)`) for critical security incidents, DLQ spikes, and approval requests.

### 5. CONNECTION CENTER & CLI UPGRADES (`src/integrations/connectionCenter.ts`, `cli.mjs`)
- Seed and evaluate health for all **11 integrations**: `github`, `telegram`, `cloudflare_edge`, `gemini_free`, `groq_free`, `cloudflare_ai`, `openrouter_free`, `local_llamacpp`, `tavily_search`, `gmail_oauth`, `youtube_oauth`.
- Add CLI commands in `cli.mjs`:
  - `node cli.mjs connections` — Print table of all 11 integrations with status & missing env vars (never printing secret values).
  - `node cli.mjs connections test [id]` — Run real non-destructive health check (e.g., Telegram `getMe`, GitHub `/user`, etc.).
  - `node cli.mjs policies` — List all 19 `L0–L5` autonomy policy rules.
  - `node cli.mjs dlq list | retry <dlq_id> | discard <dlq_id>` — Inspect and recover Dead Letter Queue jobs.
  - `node cli.mjs telegram test | poll` — Test Telegram alert delivery or process pending Owner commands.
- Expose matching REST endpoints in `src/server/localServer.mjs`: `GET /api/connections`, `POST /api/connections/test`, `GET /api/policies`, `PATCH /api/policies/:category`, `GET /api/dlq`, `POST /api/dlq/:id/retry`.

### 6. OWNER CONTROL CENTER PWA UPGRADES
- Upgrade Autonomy Selector to **`L0–L5`** with clear policy descriptions.
- Add **Connection Center** view (11 integrations, live status badges, missing env var hints, 1-tap `Test Health`).
- Add **Governance Policies & DLQ** panel (view all 19 policy rules with daily caps & ₹0 financial lock badges + Dead Letter Queue retry/discard table).

### 7. EXPANDED HERMETIC TEST SUITE (38+ TESTS)
Keep all 31 existing tests green and add 7 new hermetic tests (`tests/corpos.test.mjs`):
- 32. Idempotent `v3.0.0 -> v4.0.0` SQLite migration preserves all 29 agents, tasks, and audit rows while adding `L5` support and the 4 new `STRICT` tables.
- 33. Policy Engine `L0–L5`: auto-approves routine policy actions within `max_per_day`, escalates when daily cap is exceeded, and blocks any `> ₹0` spend even at `L5`.
- 34. Self-Modification Lock: blocks agents from modifying `SECURITY_POLICY_CHANGE` or `PRODUCTION_CONFIG_CHANGE` even at `L5`.
- 35. Central Tool Execution Engine: enforces RBAC + MCP hash + timeout/retries and routes exhausted failures into `dead_letter_queue`.
- 36. Telegram Owner Bot Controller: rejects foreign `chat_id` (`SECURITY_DENY`), executes Owner `/status`, `/approve <id>`, and `/kill` (engaging Kill Switch) via mocked `fetch`.
- 37. Connection Center: detects configured vs. missing integrations accurately without ever storing raw secret values in SQLite.
- 38. End-to-end DLQ recovery: `retryDlqItem` recovers a failed execution and logs verified audit entry.

Run `npm run build`, `npm test` (38+ passing, hermetic), and `npm run bench` (verify Peak RSS < 120 MB).

================================================================================
