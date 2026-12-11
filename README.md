# CorpOS v4.0.0

**A Zero-Cost, Local-First, OWASP-Hardened Autonomous AI Company Operating System**

[![Live Offline PWA](https://img.shields.io/badge/Live%20Offline%20PWA-GitHub%20Pages-0ea5e9?style=flat-square)](https://praduman-supanekar.github.io/corpos/)
[![CI & Autonomous Ops](https://github.com/praduman-supanekar/corpos/actions/workflows/autonomous-ops.yml/badge.svg)](https://github.com/praduman-supanekar/corpos/actions/workflows/autonomous-ops.yml)
[![Node.js 24 LTS](https://img.shields.io/badge/Node.js-24%20LTS%20(node%3Asqlite)-22c55e?style=flat-square)](https://nodejs.org/)
[![Monthly Budget](https://img.shields.io/badge/Runtime%20Cost-%E2%82%B90%2Fmonth-10b981?style=flat-square)](#3-plane-zero-cost-architecture)
[![Security](https://img.shields.io/badge/OWASP%20Agentic-ASI01--ASI10%20Verified-6366f1?style=flat-square)](#owasp-agentic-top-10-asi01asi10-compliance)

CorpOS runs a complete **12-department, 29-agent autonomous company** with **45 signed MCP tools**, a **19-rule Autonomy Policy Engine (L0–L5)**, **SHA-256 tamper-evident audit logging**, and **zero native C++ addons** directly on an Android smartphone in Termux, synced to a Cloudflare Workers + D1 Edge plane and GitHub Actions automation — all for **₹0/month**.

---

## 3-Plane Zero-Cost Architecture

| Plane | Runtime & Storage | Responsibility | Monthly Cost |
| :--- | :--- | :--- | :--- |
| **Plane 1: Edge Webhook & Relay** | Cloudflare Workers Free + D1 Free (`edge/`) | Receives GitHub webhooks (`HMAC-SHA256` verified), queues commands, serves lightweight mobile relay endpoints | **₹0** (100k req/day free) |
| **Plane 2: Autonomous Cloud Ops** | GitHub Actions Free (`.github/workflows/autonomous-ops.yml`) | Scheduled CEO discovery, watchdog sweeps, security audits, hermetic E2E test suite, and GitHub Pages PWA deploys | **₹0** (public repo / free minutes) |
| **Plane 3: Local Sovereignty Kernel** | Android Termux + Node.js 24 LTS (`node:sqlite` WAL + FTS5) + Offline PWA | Authoritative SQLite state, 29 agents, sandboxed `corpos/auto-*` code runner, AES-256-GCM backups, loopback-only Owner Control Center (`127.0.0.1:4317`) | **₹0** (your phone) |

### Free-Tier Model Gateway Chain (Zero `@google/genai` SDK)

CorpOS routes inference through standard `fetch()` across a resilient zero-cost fallback chain:

1. **Google Gemini Free Tier** (`gemini-3.5-flash-lite` default, `CORPOS_GEMINI_MODEL` override / `gemini-3.8-flash` fallback)
2. **Groq Free Tier** (`openai/gpt-oss-120b` default, `CORPOS_GROQ_MODEL` override)
3. **Cloudflare Workers AI Free** (`@cf/meta/llama-3.1-8b-instruct`, `CORPOS_CF_MODEL` override)
4. **OpenRouter Free** (`CORPOS_OPENROUTER_MODEL` override)
5. **Local `llama.cpp` Server** (`http://127.0.0.1:8080`, zero cloud dependency)
6. **Deterministic Offline Fallback** (100% hermetic, zero network calls)

---

## Verified Benchmarks (Galaxy A17 5G · Termux ARM64)

Measured on Samsung Galaxy A17 5G (`arm64/android`, Termux, Node `v24.17.0`, built-in `node:sqlite`) via `npm run bench` and `npm test`:

| Metric | Verified Result | Production Target |
| :--- | :--- | :--- |
| **Peak RSS Memory** | **~75 MB** | `< 120 MB` |
| **SQLite Indexed Query Avg** | **< 0.1 ms** (200 runs) | `< 1.0 ms` |
| **Organization Registry** | **12 departments · 29 agents · 45 MCP tools · 19 L0–L5 rules** | Full Org |
| **Hermetic E2E & Security Suite** | **60 / 60 passing** (`< 15s`, zero live network calls) | `60+` |
| **Native C++ Addons** | **0** (pure ESM + Node 24 built-in `node:sqlite`) | `0` |

---

## Unified Business Studios (3 Business Models)

1. **Indie Tech Studio (`runStudioWorkflow`)**: Discovers open GitHub issues, executes cited zero-cost research (DuckDuckGo / Hacker News / RSS / optional Tavily), runs sandboxed code patches on isolated `corpos/auto-*` branches with `npm test` + DLP secret scanning, and produces verified PR drafts without ever touching protected security core files.
2. **Freelance Agency (`runAgencyWorkflow` & `createInvoiceDraft`)**: Captures CRM leads with explicit outreach consent (`consent_granted` / `opted_out`), qualifies prospects, drafts proposals and `STRICT` SQLite invoices (`invoices` table), and gates external Gmail follow-ups through the consent + DLP + policy engine. **Hard Invariant**: `FINANCIAL_TX` is permanently locked at **₹0** — CorpOS prepares and tracks invoices only; automated bank/UPI transfers are strictly impossible.
3. **Digital Media / YouTube Studio (`runMediaWorkflow`)**: Generates SEO keywords, structured scripts, and thumbnail briefs, and queues YouTube video drafts inside `content_calendar` with mandatory `privacyStatus: 'private'` safety default and a strict `10,000 units/day` YouTube Data API v3 quota guard.

---

## OWASP Agentic Top 10 (`ASI01–ASI10`) Compliance

| Code | OWASP Agentic Risk | CorpOS v4.0.0 Control |
| :--- | :--- | :--- |
| **ASI01** | Agent Goal Hijacking | Prompt-injection delimiter isolation, signed agent manifests, DLP outbound secret scanner |
| **ASI02** | Tool Misuse & Exploitation | 45 SHA-256-hashed MCP tool manifests, explicit allow-lists, per-tool scope validation, `corpos/auto-*` sandboxed code runner |
| **ASI03** | Identity & Privilege Abuse | Strict role-scoped actor IDs, zero self-verification (`assignedAgentId !== verifierAgentId`), loopback-only bearer-authenticated local server |
| **ASI04** | Agentic Supply Chain Vulnerabilities | Zero native C++ addons, zero `@google/genai`, manifest digest verification on boot, immutable core security paths |
| **ASI05** | Unexpected Code Execution | Dedicated `codeRunner` allowlist blocking `src/core/security.ts`, `src/core/policyEngine.ts`, `.github/workflows/`, `cli.mjs`; test-gated commits |
| **ASI06** | Memory & Context Poisoning | Pre-model & outbound DLP secret scanner (`scanForSecrets`), FTS5-indexed typed memory, consent/opt-out hard enforcement |
| **ASI07** | Insecure Inter-Agent Communication | Blackboard meeting engine (0-token structured state snapshots), signed handoffs, idempotency keys |
| **ASI08** | Cascading Failures | Watchdog sweep with stall detection, bounded retries with backoff, Dead-Letter Queue (DLQ) with owner retry/discard, circuit breakers |
| **ASI09** | Human-Agent Trust Exploitation | Anti-spoofing Approval Center with SHA-256 payload digests, explicit `EXTERNAL_COMMS` & `DEPLOY` gates, irreversible `FINANCIAL_TX` ₹0 cap |
| **ASI10** | Rogue Agents | Instant Emergency Kill Switch (`emergencyStopped`), 19-rule L0–L5 Autonomy Policy Engine, tamper-evident SHA-256 `audit_log` chain + AES-256-GCM encrypted `VACUUM INTO` backups |

---

## Consolidated One-Time Setup

> **Security Rule:** Never commit API keys, OAuth access tokens, or `.sqlite` database files to Git. Keep all tokens strictly in environment variables (Termux `~/.bashrc` / GitHub Secrets / Cloudflare `wrangler secret`).

### 1. Local & Android Termux Setup

```bash
# On Android Termux (Node.js 24 LTS) or Linux/macOS:
pkg update && pkg install -y nodejs-lts git   # Termux only
git clone https://github.com/praduman-supanekar/corpos.git
cd corpos
npm install

# Initialize local SQLite kernel, verify 60/60 hermetic tests & benchmark:
node cli.mjs init
npm test
npm run bench
```

### 2. Optional Free-Tier Environment Variables (Zero Secrets in Git)

```bash
# Free-tier LLM providers (all optional; falls back to deterministic offline)
export CORPOS_GEMINI_KEY="..."
export CORPOS_GEMINI_MODEL="gemini-3.5-flash-lite"   # optional override (e.g. gemini-3.8-flash)
export CORPOS_GROQ_KEY="..."
export CORPOS_GROQ_MODEL="openai/gpt-oss-120b"       # optional override
export CORPOS_CF_TOKEN="..."
export CORPOS_CF_ACCOUNT_ID="..."
export CORPOS_OPENROUTER_KEY="..."

# Optional integrations (strictly env-only; never stored in SQLite or localStorage)
export CORPOS_GITHUB_TOKEN="..."
export CORPOS_TAVILY_KEY="..."
export CORPOS_TELEGRAM_BOT_TOKEN="..."
export CORPOS_TELEGRAM_CHAT_ID="..."
export CORPOS_GMAIL_TOKEN="..."
export CORPOS_YOUTUBE_TOKEN="..."
```

### 3. Essential CLI Commands

```bash
# Start loopback-only Owner Control Center kernel (prints ephemeral Bearer token)
node cli.mjs serve --port 4317

# Run CEO autonomous operations & watchdog
node cli.mjs status
node cli.mjs tick
node cli.mjs discover --repo owner/repo
node cli.mjs watchdog

# Business Studios CLI
node cli.mjs agency lead "Acme Corp" "Meera Patel" --consent
node cli.mjs agency invoice <lead_id> 45000 "Phase 1 Automation Architecture"
node cli.mjs media plan "Zero-Cost Autonomous AI on Android Termux"

# Live OAuth adapters (reads CORPOS_GMAIL_TOKEN / CORPOS_YOUTUBE_TOKEN from env)
node cli.mjs gmail test founder@example.com
node cli.mjs youtube stats

# Encrypted AES-256-GCM Disaster Recovery Backup
node cli.mjs backup --out ./corpos-backup.enc
```

### 4. Edge Plane (Cloudflare Workers + D1 Free) & GitHub Actions

```bash
# Deploy Plane 1 Edge Webhook Worker
cd edge
npx wrangler d1 create corpos-edge
npx wrangler secret put GITHUB_WEBHOOK_SECRET
npx wrangler secret put CORPOS_EDGE_TOKEN
npx wrangler deploy
```

Configure optional repository secrets in GitHub Settings (`CORPOS_GEMINI_KEY`, `CORPOS_GROQ_KEY`, `CORPOS_TELEGRAM_BOT_TOKEN`, `CORPOS_TELEGRAM_CHAT_ID`) to enable scheduled runs in `.github/workflows/autonomous-ops.yml`.

---

## License

Apache-2.0
