# CorpOS v4.0 (Stage 4C — Proactive AI CEO Discovery Loop, Watchdog Self-Recovery & 24/7 Cloudflare Workers Free Edge Ingress) — Google AI Studio Prompt 6

Copy everything below the line and paste it into your existing **CorpOS** project in **Google AI Studio (Web App build mode)** to implement **Stage 4C** cleanly on top of `v4.0.0-stage4b` without breaking any of the 45 existing tests.

================================================================================

Upgrade our existing **CorpOS v4.0.0-stage4b** repository to **CorpOS v4.0.0-stage4c** incrementally. Strictly preserve all 45 existing passing tests, ₹0/month budget, zero `@google/genai`, zero native C++ addons, no `esbuild` pin in `package.json`, Node.js 24 built-in `node:sqlite`, `base: './'` in `vite.config.ts`, hermetic test isolation, and < 120 MB RSS on Termux ARM64.

### 1. PROACTIVE AI CEO DISCOVERY ENGINE (`src/core/proactiveCeo.ts`)
Upgrade the AI CEO from reactive command handling to a true continuous executive loop (**`DISCOVER -> ANALYZE -> PLAN -> DECIDE -> DELEGATE -> EXECUTE -> VERIFY -> RECORD -> OPTIMIZE`**):
- Implement `runProactiveDiscoveryCycle({ repo, maxAutoTasks = 5 })`:
  - Immediately aborts if `emergency_stopped === 1` or `autonomy_level === 0` (`L0` Disabled).
  - Scans 6 real operational signal sources (zero fabricated signals):
    1. Stalled or unfinished `tasks` / `objectives` in SQLite.
    2. `OPEN` items in `dead_letter_queue`.
    3. Unqualified `crm_leads` (`stage = 'NEW'`) and `DRAFT` items in `content_calendar`.
    4. Security or Data Quality alerts from `sec-ciso` / `data-quality`.
    5. Free-tier quota warnings (> 80% daily usage in `quota_ledger`).
    6. Optional GitHub open issues & failed CI workflow runs (via `githubClient` when `repo` + token/mock are provided).
  - Deduplicates every discovered action with a deterministic `idempotency_key` (`discover:<source>:<ref>:<YYYY-MM-DD>`) so repeated discovery runs NEVER create duplicate tasks or infinite loops.
  - Enforces hard `maxAutoTasks` cap (default `5` per cycle) and routes every proposed action through `policyEngine` (`L0–L5`).
  - Returns a structured `CeoDiscoveryReport` strictly separating `observedFacts`, `createdTasks`, `skippedByPolicy`, and `escalations`.
- Add CLI command: `node cli.mjs discover [--repo owner/repo] [--max-tasks 5]`.

### 2. WATCHDOG, HEARTBEAT & AUTONOMOUS SELF-RECOVERY (`src/core/watchdog.ts`)
Add a `STRICT` `system_heartbeats` table in `sqliteAdapter.mjs` (idempotent migration, zero data loss) and implement `runWatchdogSweep()`:
- Detects stalled `IN_PROGRESS` tasks older than their timeout threshold, safely marks them for idempotent retry (respecting `max_retries`), or moves exhausted failures into `dead_letter_queue` + logs `WATCHDOG_RECOVERY` in the SHA-256 `audit_log`.
- Checks SHA-256 audit chain integrity and provider health, writing a heartbeat record (`status: 'HEALTHY' | 'DEGRADED' | 'HALTED'`).
- Add CLI command: `node cli.mjs watchdog`.
- Update `.github/workflows/autonomous-ops.yml` to execute `npm test`, `node cli.mjs init`, `node cli.mjs watchdog`, `node cli.mjs discover`, `node cli.mjs tick`, and `node cli.mjs audit verify` on schedule (₹0/month on public repos).

### 3. 24/7 ZERO-COST CLOUDFLARE WORKERS FREE + D1 FREE EDGE INGRESS (`edge/`)
Create a clean, self-contained, zero-card Cloudflare Edge Ingress module (strictly using Workers Free 100K req/day + D1 Free — NO paid Workers Queues and NO card-required R2):
- `edge/d1-schema.sql` — Lightweight `edge_events` table (`event_id`, `source`, `event_type`, `payload_json`, `status`, `received_at`).
- `edge/wrangler.toml` — Ready-to-deploy Cloudflare Worker config with D1 binding placeholder.
- `edge/cloudflare-worker.js` — Exports standard `fetch(request, env)` handler (and pure testable helper functions):
  - `GET /health` — Returns edge worker status & queued D1 event count.
  - `POST /webhook/github` — Verifies **`X-Hub-Signature-256` HMAC-SHA256** using Web Crypto (`crypto.subtle.sign` + constant-time comparison); returns `401` on missing/invalid signature; stores valid `issues` / `workflow_run` failure events in D1 `edge_events`.
  - `POST /webhook/telegram` — Verifies `X-Telegram-Bot-Api-Secret-Token` and strict Owner `chat_id` lock (`403` for any foreign `chat_id`); stores Owner commands (`/status`, `/kill`, `/approve`, `/discover`) in D1 `edge_events` and optionally dispatches a GitHub `repository_dispatch` event when `GITHUB_DISPATCH_TOKEN` is configured.

### 4. OWNER CONTROL CENTER PWA & LOCAL SERVER UPGRADES
- Expose `POST /api/ceo/discover` and `POST /api/watchdog/sweep` in `src/server/localServer.mjs`.
- Add a **Proactive CEO & Watchdog** section inside the Owner Control Center PWA showing:
  - 1-tap `Run CEO Discovery` and `Run Watchdog Sweep` buttons.
  - Real `observedFacts` vs `createdTasks` vs `skippedByPolicy` feed.
  - Latest Watchdog heartbeat status + Cloudflare Edge Ingress readiness card.
- Update `scripts/bench.mjs` banner to `CorpOS v4.0.0-stage4c` and keep Peak RSS < 120 MB.

### 5. EXPANDED HERMETIC TEST SUITE (52+ TESTS)
Keep all 45 existing tests green and add 7 new hermetic tests (`tests/corpos.test.mjs`, zero live network calls):
- 46. Proactive CEO Discovery Engine detects unfinished tasks, open DLQ items, stale CRM leads, and mocked GitHub failed CI runs, creating idempotent tasks and deduplicating on immediate re-run.
- 47. Proactive CEO strictly enforces `maxAutoTasks` cap, halts on `L0` Disabled mode, and halts on Emergency Kill Switch.
- 48. Watchdog detects stalled `IN_PROGRESS` tasks, safely retries or escalates to DLQ without duplicates, verifies audit chain, and records `system_heartbeats`.
- 49. Cloudflare Edge Worker `POST /webhook/github` accepts valid HMAC-SHA256 signature into mock D1 and rejects tampered/missing signatures with HTTP `401`.
- 50. Cloudflare Edge Worker `POST /webhook/telegram` rejects foreign `chat_id` with HTTP `403` and accepts Owner `/kill` & `/status` commands into mock D1.
- 51. End-to-end `cli.mjs discover`, `cli.mjs watchdog`, and Stage 4C Local Server endpoints work hermetically.
- 52. `v4.0.0-stage4c` idempotent migration preserves all existing rows and passes full SHA-256 audit chain verification.

Run `npm run build`, `npm test` (52+ passing, hermetic), and `npm run bench`.

================================================================================
