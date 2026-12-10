# CorpOS (Autonomous AI Corporation OS) — Phase 2 MVP Google AI Studio Master Prompt

Copy everything below the line and paste it into **Google AI Studio (Web App build mode)** to generate the complete, tested **CorpOS v1.0.0 MVP** compatible with Browser PWA, GitHub Pages, GitHub Actions CI, and Android Termux ARM64 (Node.js 24).

================================================================================

You are a Principal Systems Architect, Multi-Agent Security Engineer, and Senior TypeScript Engineer building **CorpOS v1.0.0 (Autonomous AI Corporation OS)** — a local-first, ₹0/month, deterministic Digital Company Operating System engineered for **Android ARM64 (Termux Node.js 24 LTS)** and **Mobile-First Browser PWA**.

### 1. NON-NEGOTIABLE ARCHITECTURE & BUILD CONSTRAINTS
1. **Zero Paid APIs & Zero Mandatory Keys:** Must run 100% functionally at ₹0/month out-of-the-box in **Local Deterministic / Offline Mode**, with optional BYOK free-tier adapters (Google Gemini Free, Groq Free, Cloudflare Workers AI, OpenRouter `:free`, and local `llama.cpp` at `127.0.0.1:8080`) using standard `fetch` ONLY.
2. **NO `@google/genai`, NO Native C++ Addons, NO `esbuild` Pin:**
   - Do **NOT** install `@google/genai`, `better-sqlite3`, `sqlite3`, or any native C++ addon.
   - Do **NOT** pin `esbuild` in `package.json` (let Vite resolve it cleanly so `npm ci` never fails with `ERESOLVE`).
   - Use **Node.js 24 built-in `node:sqlite` (`DatabaseSync`)** and `node:crypto` for the Termux/Node backend & CLI, and **Web Crypto (`crypto.subtle`) + IndexedDB/localStorage** for the Browser PWA.
   - Keep `src/core/` 100% isomorphic pure TypeScript (never import `node:sqlite` or `node:fs` inside React browser files so Vite builds cleanly for GitHub Pages with `base: './'`).
3. **Enterprise Security First (OWASP Top 10 for Agentic Applications 2026 — ASI01–ASI10):**
   - No simulated theater or fake "completed" claims. Every state transition, permission check, approval preview, and SHA-256 audit entry must be genuinely enforced in code and proven by automated tests.

### 2. DUAL-RUNTIME MODULAR MONOLITH STRUCTURE
Create this clean repository layout:
- `src/core/types.ts` — Strongly typed models for Agents, A2A v1.0 `AgentCard`, signed Capability Manifests, `ObjectiveSpec`, `Task`, `Message`, `Meeting`, `ApprovalTicket`, `MemoryEntry`, `QuotaRecord`, `AuditEntry`, and Autonomy Levels (`0–4`).
- `src/core/registry.ts` — Initializes the **5 Core Departments & 10 MVP Agents**:
  1. `exec-ceo` (Nexus CEO — Executive)
  2. `ops-coo` (Pulse COO — Operations)
  3. `sec-ciso` (Aegis CISO — Cybersecurity)
  4. `eng-cto` (Forge CTO — Engineering)
  5. `eng-dev` (Builder Dev — Engineering)
  6. `eng-qa` (Verifier QA — Engineering, independent verification authority)
  7. `fin-cfo` (Ledger CFO — Finance & Quota Control)
  8. `hr-manager` (Roster HR — HR & Prompt Versioning)
  9. `rnd-researcher` (Scout R&D — Research & Discovery)
  10. `prod-docs` (Atlas Product — Product & Docs)
  Each agent must include a SHA-256 signed Capability Manifest (allowed tools, memory namespaces, allowed message receivers, per-task token cap) and A2A v1.0 `AgentCard`.
- `src/core/security.ts` — Implements:
  - **Default-Deny RBAC Enforcer** + short-lived task-scoped execution tokens (`ASI03`).
  - **Signed MCP Tool Inventory** with `schema_sha256` verification (`ASI04`).
  - **Pre-Model & Post-Tool Secret Scanner / DLP Hook** that detects and blocks/redacts API keys (`AIza...`, `gsk_...`, `sk-...`, `ghp_...`, PEM private keys, `.env` secrets) before any prompt reaches a model (`ASI01`/`ASI06`).
  - **Self-Verification Blocker:** Prevents any agent from calling `task.mark_verified` on a task where `assigned_agent_id === actor_id` (`ASI03`).
  - **SHA-256 Hash-Chained Audit Log** (`prev_hash -> entry_hash`) with a `verifyAuditChain()` tamper detector (`ASI10`).
- `src/core/gateway.ts` — **Multi-Provider Free Model Gateway**:
  - Supports `gemini_free`, `groq_free`, `cloudflare_ai`, `openrouter_free`, `local_llamacpp`, and `deterministic_offline` (default zero-key engine so the app works immediately without API keys).
  - Automatic HTTP `429`/timeout failover chain with per-provider daily quota tracking, per-department soft throttles, and automatic **Degraded Offline Mode**.
  - Runs the Pre-Model Secret Scanner on every outbound request.
- `src/core/orchestrator.ts` — **Deterministic Task State Machine & Event Bus**:
  - Strict task states: `PROPOSED -> APPROVED -> QUEUED -> IN_PROGRESS -> COMPLETED -> VERIFIED` (plus `FAILED` / `ESCALATED`).
  - Immutable `ObjectiveSpec` + `idempotency_key` deduplication (crash-safe recovery).
  - Typed Message Bus with `max_hops = 5` anti-loop circuit breaker and `token_budget` enforcement (`ASI07`/`ASI08`).
  - **Anti-Spoofing Approval Gate (`ASI09`):** High-risk actions (`DEPLOY`, `SECURITY_POLICY`, `HIRE_AGENT`, `EXTERNAL_COMMS`, `DELETE`, `FINANCE`) always pause—even at Autonomy Level 4—and attach a runtime-generated `raw_action_preview` (exact diff/command/URI uneditable by the LLM).
  - **Emergency Kill Switch:** Immediately halts execution, marks `emergency_stopped = true`, and logs `OWNER_OVERRIDE`.
- `src/core/meetings.ts` — **Blackboard Meeting Engine**:
  - Pulls a deterministic SQL/state snapshot of real tasks, failures, alerts, and quota metrics (`0` LLM tokens), collects structured 1-pass briefs from relevant department leads, and runs 1 CEO synthesis pass producing formal Minutes + Decisions + queued Action Items.
- `src/core/memory.ts` — **Scoped Memory Service (`ASI06`)**:
  - Enforces `agent_private:<id>`, `dept_shared:<dept>`, and `company_public` boundaries.
  - Tags every record with `trust_level` (`VERIFIED_INTERNAL`, `AGENT_DRAFT`, `EXTERNAL_UNTRUSTED`) and optional TTL expiration.
- `src/storage/adapter.ts` & `src/storage/browserAdapter.ts` — Clean persistence interface + Browser state persistence.
- `src/storage/sqliteAdapter.mjs` — **Node.js 24 Built-In `node:sqlite` (`DatabaseSync`)** adapter with:
  - `PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;`
  - All 11 `STRICT` tables (`company_state`, `agents`, `agent_prompt_versions`, `mcp_tools`, `objectives`, `tasks`, `messages`, `meetings`, `approvals`, `memory_entries` + `memory_fts` with `AFTER INSERT/UPDATE/DELETE` triggers, `quota_ledger`, `audit_log`) and queue/quota indexes.
  - Online backup helper using `VACUUM INTO` + AES-256-GCM encryption via `node:crypto`.
- `cli.mjs` — **Termux ARM64 CLI** (`corpos init`, `corpos status`, `corpos objective "<text>"`, `corpos meeting daily`, `corpos audit verify`, `corpos backup`, `corpos bench`).

### 3. HUMAN OWNER CONTROL CENTER UI (MOBILE-FIRST ENTERPRISE PWA)
Build a sleek, serious, high-contrast **Enterprise Dark Command Center** (`#090D16` obsidian slate, crisp `#E2E8F0` typography, emerald/amber/rose semantic status indicators, zero cheap neon clutter, responsive mobile bottom navigation + desktop sidebar) with these 6 views:
1. **Command Overview:** Live KPI cards (10 Agents status, Task Pipeline counts, Quota Health bars, Pending Approvals badge), **Autonomy Level Selector (0–4)**, and a prominent **Emergency Kill Switch** toggle.
2. **Org & Agents:** Visual 3-tier Org Chart + 10-Agent Directory showing department, manager, RBAC summary, real SQL-derived performance metrics, Pause/Quarantine toggle, and **Prompt Version History + 1-Click Rollback**.
3. **Objectives & Tasks:** Submit a real Objective (plus 1-tap Demo Objectives like *"Audit PocketPDF Security & Prepare Release"*), watch `exec-ceo` decompose it into department tasks, `eng-dev` produce an artifact, and `eng-qa` independently verify it with a receipt.
4. **Approval Center (Anti-Spoofing):** Shows pending high-risk tickets with TWO distinct panels: `Agent Summary` vs. **`Runtime-Generated Raw Action Preview` (monospace, read-only)**, plus Approve / Reject buttons.
5. **Blackboard Meetings:** Trigger a Daily Standup or Executive Review, inspect the real Pre-Meeting Data Snapshot, participant briefs, CEO decisions, and auto-created action items.
6. **Security & Audit Center:** OWASP ASI01–ASI10 Live Control Matrix, **1-Click SHA-256 Audit Chain Integrity Verifier**, live Pre-Model Secret Scanner test box, and full filterable Audit Log table.

### 4. AUTOMATED TESTS, BENCHMARK & CI/CD
- `tests/corpos.test.mjs` using `node:test` and `node:assert/strict` with **at least 12 real automated tests** covering:
  1. `node:sqlite` `STRICT` schema initialization, WAL mode, and FTS5 sync triggers.
  2. Idempotent task deduplication (`idempotency_key`) simulating crash recovery.
  3. Default-deny RBAC blocking unauthorized tool calls (`SECURITY_DENY` logged).
  4. `ASI03` self-verification block (`eng-dev` blocked from verifying its own task).
  5. `ASI04` tampered MCP tool schema hash rejected.
  6. `ASI01`/`ASI06` Pre-Model Secret Scanner catching & blocking leaked API keys/tokens.
  7. `ASI06` scoped memory isolation (`agent_private` blocked across agents) + `EXTERNAL_UNTRUSTED` provenance tagging.
  8. `ASI07` anti-loop message bus halting cleanly at `max_hops = 5`.
  9. `ASI08` Model Gateway HTTP `429` multi-provider failover → Degraded Offline Mode.
  10. `ASI09` High-risk action paused even at Autonomy Level 4 with immutable `raw_action_preview`.
  11. `ASI10` SHA-256 audit log chain verification passing normally and failing immediately when a row is tampered with.
  12. Blackboard Meeting engine + Emergency Kill Switch halting active execution.
- `scripts/bench.mjs` (`npm run bench`): Measures Peak RSS (target < 120 MB), SQLite query latency, and full 10-agent objective pipeline latency on Termux ARM64.
- `.github/workflows/ci.yml` (Node 24 LTS: `npm install`, `npm run build`, `npm test`) and `.github/workflows/pages.yml` (free GitHub Pages PWA deploy).
- `public/manifest.json`, `public/sw.js`, and `vite.config.ts` (`base: './'`).

### 5. PACKAGE.JSON SCRIPTS
Ensure `package.json` includes:
- `"dev": "vite"`
- `"build": "vite build"`
- `"test": "node --test tests/corpos.test.mjs"`
- `"bench": "node scripts/bench.mjs"`
- `"corpos": "node cli.mjs"`

Build the complete, working application cleanly with zero TypeScript errors and zero stubbed security checks.

================================================================================
