# CorpOS v4.0.0 (Final Stage 4D & 4E — Agency CRM, Gmail/YouTube OAuth, 3-Business-Model Ops, Flagship README & 60+ E2E Tests) — Google AI Studio Prompt 7

Copy everything below the line and paste it into your existing **CorpOS** project in **Google AI Studio (Web App build mode)** to ship the final production **CorpOS v4.0.0** release without breaking any of the 52 existing tests.

================================================================================

Upgrade our existing **CorpOS v4.0.0-stage4c** repository to the final production release **CorpOS v4.0.0** incrementally. Strictly preserve all 52 existing passing tests, ₹0/month budget, zero `@google/genai`, zero native C++ addons, no `esbuild` pin in `package.json`, Node.js 24 built-in `node:sqlite`, `base: './'` in `vite.config.ts`, hermetic test isolation, and < 120 MB RSS on Termux ARM64.

### 1. GMAIL OAUTH & YOUTUBE DATA API v3 ADAPTERS (`src/integrations/gmailClient.ts`, `src/integrations/youtubeClient.ts`)
Build clean, zero-dependency native `fetch()` adapters (never store OAuth tokens in SQLite or Git — read strictly from `CORPOS_GMAIL_TOKEN` / `CORPOS_YOUTUBE_TOKEN`):
- **Gmail OAuth Adapter (`gmailClient.ts`):**
  - `sendAuthorizedEmail({ to, subject, body, actorId, taskId, contactRecord })`:
    - Runs Pre-Model/Outbound Secret Scanner (`ASI01`/`ASI06`).
    - Enforces **Consent & Opt-Out Policy**: hard-blocks if `contactRecord.opted_out === 1` or `contactRecord.consent_granted !== 1` (`SECURITY_DENY`).
    - Evaluates `policyEngine` (`EMAIL_SEND` daily cap + recipient scope); if outside policy, pauses at `ASI09` Approval Gate instead of sending.
    - When authorized, calls `https://gmail.googleapis.com/gmail/v1/users/me/messages/send` with RFC 2822 base64url payload and logs `GMAIL_SENT` to the SHA-256 `audit_log`.
- **YouTube Data API v3 Adapter (`youtubeClient.ts`):**
  - `fetchChannelStats()` — Reads channel subscriber/view/video counts via `https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true`.
  - `prepareVideoDraft({ title, description, tags, script })` — Validates YouTube metadata limits (title ≤ 100 chars, description ≤ 5000 chars), enforces `privacyStatus: 'private'` safety default, tracks daily quota units (`10,000/day` limit), and stores the draft in `content_calendar`.

### 2. UNIFIED 3-BUSINESS-MODEL WORKFLOWS (`src/business/studioOps.ts` & Idempotent SQLite Migration)
Add idempotent SQLite migration (zero data loss) adding:
- `consent_granted INTEGER NOT NULL DEFAULT 0` and `opted_out INTEGER NOT NULL DEFAULT 0` columns to `crm_leads` (safely via `ALTER TABLE` if absent).
- New `STRICT` table `invoices` (`invoice_id`, `lead_id`, `client_name`, `amount_inr`, `currency`, `line_items_json`, `status` in `DRAFT|OWNER_APPROVED|SENT|PAID|CANCELLED`, `due_date`, `created_at`) — **Hard Invariant:** CorpOS prepares and tracks invoices ONLY; automated bank/UPI payment execution remains permanently locked (`FINANCIAL_TX` ₹0 cap).
- Implement 3 clean operational workflows in `src/business/studioOps.ts`:
  1. **Indie Tech Studio (`runStudioWorkflow`)**: Open issue → cited research → sandboxed branch/test → verified PR draft → release notes.
  2. **Freelance Agency (`runAgencyWorkflow`)**: Lead intake → qualification score → proposal & quotation draft → `invoices` draft → consent-checked follow-up.
  3. **Digital Media / YouTube Studio (`runMediaWorkflow`)**: Topic research → `content_calendar` entry → script + SEO tags + thumbnail brief + `private` upload metadata draft.
- Add CLI commands in `cli.mjs`:
  - `node cli.mjs agency lead "<company>" "<contact>" [--consent]`
  - `node cli.mjs agency invoice <lead_id> <amount_inr> "<description>"`
  - `node cli.mjs media plan "<topic>"`
  - `node cli.mjs gmail test <to_email>`
  - `node cli.mjs youtube stats`

### 3. COMPLETE OWNER CONTROL CENTER PWA (`v4.0.0` POLISH)
- Add **Business Studios (Agency / Indie / Media)** panel inside Growth & CRM showing real `crm_leads` (with consent/opt-out badges), `invoices` drafts, and YouTube `content_calendar` scripts/SEO drafts — every metric strictly derived from live SQLite/state records (zero fake numbers).
- Ensure all navigation sections are cleanly grouped and effortless to use on mobile Android screens (Overview, Proactive CEO & Watchdog, Org & 29 Agents, Engineering & GitHub, Business Studios & CRM, Connections & `L0–L5` Policies, Security/DLQ & Audit Chain, Encrypted Backup & Emergency Kill Switch).

### 4. PRODUCTION VERSIONING & FLAGSHIP `README.md` (`v4.0.0`)
- Bump `package.json` version to **`4.0.0`** and `scripts/bench.mjs` banner to **`CorpOS v4.0.0`**.
- Update `README.md` into a crisp, enterprise-grade **CorpOS v4.0.0** documentation page featuring:
  - Live Offline PWA badge (`https://praduman-supanekar.github.io/corpos/`) & CI status badge.
  - 3-Plane Zero-Cost Architecture (Cloudflare Workers/D1 Free + GitHub Actions Free + Android Termux Node 24).
  - Verified Galaxy A17 5G (`arm64/android`, Node `v24.17.0`) benchmarks (`~75 MB` Peak RSS, `< 0.1 ms` SQLite indexed query, `60/60` passing tests).
  - OWASP Agentic Top 10 (`ASI01–ASI10`) security compliance table & Consolidated One-Time Setup guide (strictly zero secrets in Git).

### 5. FINAL 60+ HERMETIC E2E TEST SUITE (`tests/corpos.test.mjs`)
Keep all 52 existing tests green and add 8 final `v4.0.0` E2E tests (0 live network calls):
- 53. Gmail OAuth Adapter (mocked `fetch`): sends authorized email within policy, hard-blocks `opted_out = 1` or unconsented recipients (`SECURITY_DENY`), and enforces daily frequency cap.
- 54. YouTube Data API v3 Adapter (mocked `fetch`): retrieves channel stats, enforces `10,000` daily quota guard, and creates `private`-only SEO video draft.
- 55. Freelance Agency E2E: creates lead with consent → qualifies → generates proposal & `STRICT` `invoices` draft → confirms `FINANCIAL_TX` ₹0 automated spend lock remains unbreakable.
- 56. Digital Media / YouTube Studio E2E: plans topic → stores script, SEO keywords, and `private` draft in `content_calendar`.
- 57. Controlled Self-Improvement E2E: discovers issue → runs sandboxed `corpos/auto-*` branch patch + test + secret scan → emits SHA-256 receipt while blocking any edit to `src/core/security.ts`.
- 58. Full Disaster Recovery E2E: creates AES-256-GCM encrypted `VACUUM INTO` backup → wipes working DB → decrypts & restores cleanly with intact SHA-256 `audit_log` chain.
- 59. CLI `v4.0.0` commands (`agency`, `media`) and Stage 4D/4E Local Server routes work hermetically.
- 60. Full idempotent `v4.0.0` migration from `v4.0.0-stage4c` preserves all 29 agents, tasks, approvals, and audit rows while adding `invoices` and CRM consent columns.

Run `npm run build`, `npm test` (60+ passing, hermetic), and `npm run bench` to certify **CorpOS v4.0.0**.

================================================================================
