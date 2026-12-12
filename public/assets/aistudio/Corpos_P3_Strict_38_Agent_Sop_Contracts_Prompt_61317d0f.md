# CorpOS v4.6.0 — Upgrade Part 3 AI Studio Prompt
## Strict, Detailed SOP Contracts for All 38 Agents (`src/core/agentSops.ts` + `registry.ts` + Gateway Injection)

Copy and paste the entire prompt below into Google AI Studio (against your `~/corpos` repository at `HEAD` with 110/110 tests passing).

---

```text
You are executing **Upgrade Part 3** of CorpOS v4.6.0 (Node.js v24.17.0 ESM `.mjs`, Termux `android/arm64`, zero paid APIs, zero external npm packages, pure built-in `node:sqlite`, `fetch`, `node:test`).

CURRENT STATE:
- 38 agents, 110/110 hermetic tests passing.
- Part 1 (4-Bug Hotfix + Indian/Marathi/Hindi Common-Sense Entity Intelligence + Zoya Client-Eye QA + Live SQLite Sync) and Part 2 (₹25,000+ Boutique 2026 Agency Web Studio Overhaul) are live and verified.
- AUDIT FINDING IN `src/core/registry.ts`: Every one of the 38 agents currently has only a short 1-sentence `description` (avg 121 chars). Grounded in UC Berkeley's MAST study (41.8% of multi-agent failures stem from Specification/Role Drift and 21.3% from Verification Gaps) and 2026 Agent Engineering best practices, every specialist needs a strict, structured **SOP Contract** (`mission`, `inputContract`, `stepByStepSop`, `hardConstraints` / never-do rules, `outputContract`, `selfCheckRubric`) wired into runtime prompt assembly.

STRICT GUARDRAILS (DO NOT VIOLATE):
1. ZERO new npm dependencies (pure Node.js built-ins only).
2. NEVER store secrets, tokens, or UPI IDs in SQLite, SOPs, or Git.
3. PRESERVE all 110 existing tests with 100% backward compatibility. All new tests must be 100% hermetic (`npm test` makes zero live network calls).
4. PRESERVE `HARD_OPT_OUT`, Protected-File Lock, `ASI03` independent verification, `ASI09` human approval gates, and `FINANCIAL_TX ₹0` locks.
5. Keep agent count at **38** for Part 3 (we will add the 3-agent YouTube Training Academy in Part 4 next!).

====================================================================
PART 1: `AgentSopContract` TYPE & MODULAR SOP CATALOG (`src/core/agentSops.ts`)
====================================================================

1. Add `AgentSopContract` interface to `src/core/types.ts` and attach `sopContract?: AgentSopContract` onto `Agent`:
   ```ts
   export interface AgentSopContract {
     version: string;            // e.g. "v1.0.0"
     mission: string;            // Clear 1–2 sentence core responsibility
     inputContract: string[];    // Exact structured inputs this agent requires
     stepByStepSop: string[];    // >= 4 concrete sequential execution steps
     hardConstraints: string[];  // >= 4 explicit NEVER-DO safety & quality rules
     outputContract: string;     // Exact expected deliverable/format
     selfCheckRubric: string[];  // >= 3 pre-handoff verification checks
   }
   ```

2. Create a dedicated, clean module `src/core/agentSops.ts` defining a **unique, role-tailored, non-generic `AgentSopContract`** for EVERY SINGLE ONE of the **38 agents** in `src/core/registry.ts` (mapped by exact `agent.id`):
   - **Zero copy-paste boilerplate**: Each agent's `mission`, `stepByStepSop`, `hardConstraints`, and `selfCheckRubric` MUST be deeply specific to that specialist's real tools, department, and failure modes!
   - **Priority Ultra-Strict Contracts for Core Revenue & Ops Specialists**:
     - `sales-prospector` (**Raghav**): Keyless OSM/Nominatim discovery, deterministic 0–100 lead scoring, strict CRM deduplication by normalized business/city/email, 1-Click Google Maps URL, never re-prospect `HARD_OPT_OUT` domains.
     - `sales-auditor` (**Kavya**): SSRF-safe website audit (block loopback/private/metadata IPs, 50 KB cap), structured `audit_json` with quantified `pain_points` and concrete `primary_hook`, never fabricate audit findings on unreachable sites.
     - `sales-copywriter` (**Meera**): 2026 human-tone B2B outreach (75–125 words, 3–7 word subject, zero hype words, always cite `Kavya`'s real `primary_hook`), plus Boutique Conversion Web Copy (plain-spoken local Indian business voice, zero raw email leakage, zero fake doctor names/licenses).
     - `sales-followup` (**Kabir**): 3-touch spaced follow-up cadence (Day 3 bump + Day 7 polite breakup, strict `max_followups = 2`), preserve Gmail `threadId`, unconditionally skip `HARD_OPT_OUT` and `snooze_until` deals, always require owner 1-click approval.
     - `sales-portfolio` / `sales-closer` (**Ananya**): Indian SMB Objection Mastery (`OBJECTION_PRICE`, `OBJECTION_ALREADY_HAVE`, `OBJECTION_TIMING` with `snooze_until`, `OBJECTION_TRUST` using `sample_projects`), never promise unauthorized discounts without owner approval.
     - `sales-support` (**Priya**): Clarification-First Client Onboarding (collect Business WhatsApp E.164, Services, Timings, Address, Brand Colors, Doctor/Founder Name & Qualification), Marathi/Hindi/English common-sense field boundary parsing (never confuse Indian/Maharashtra road/village/city names with services!), and strict 4-Stage Client Revision Loop (`Collect -> Acknowledge -> Apply -> Close Loop`).
     - `revops-analyst` / Revenue Intelligence (**Rajesh**): Deterministic SQLite funnel & ₹ revenue analytics (`pipeline analytics` & `/stats`), never estimate or hallucinate revenue figures.
     - `ux-architect` (**Aditi**): Boutique 2026 Design System Blueprint (industry-specific Editorial Display + Body font pairing, layered color tokens, asymmetric Bento grid hierarchy, WCAG AA `>= 4.5:1` contrast, dynamic client/revision color overrides).
     - `eng-frontend` (**Devansh**): Self-contained interactive HTML5/CSS/vanilla JS modules (WhatsApp Appointment Form with service auto-select, Meet the Doctor/Founder spotlight, 3-Step Journey, FAQ accordion, Indian mobile-first sticky bottom bar, `prefers-reduced-motion` scroll-reveal), zero external broken dependencies, zero blank `wa.me/?`.
     - `qa-design-critic` (**Zoya**): Executable HTML/JS/Mobile + Client-Eye Realism QA (`new Function()` JS check, zero field-label leaks `Address:`/`Colors:`, zero CLI flag leaks `--name`, zero Indian place/road tokens in services, Preview vs. Final watermark gate, auto-repair trigger before `Isha` sign-off).
     - `ops-telegram-router` (**Vikrant**): `< 500ms` `answerCallbackQuery` + `editMessageReplyMarkup` anti-double-click locking, strict `CORPOS_TELEGRAM_CHAT_ID` lock (`403`/audit on foreign chat), SQLite callback idempotency, live SQLite reload per cycle, zero-bash owner commands (`/status`, `/deals`, `/sync`, `/brief`, `/stats`, `/health`, `/heal`).
     - `ops-auth-keeper` (**Aryan**): Volatile in-memory Gmail OAuth2 auto-refresh via `CORPOS_GMAIL_REFRESH_TOKEN`, 1-shot HTTP `401` retry recovery, `auth health` & `/health` diagnostics, NEVER persist tokens/secrets to SQLite, disk, or logs.
     - Plus complete, strict, tailored SOP contracts for ALL remaining Executive (`Aarav`, `Naina`), Operations (`Devika`, `Sameer`, `Nikhil`, COO), Security (`CISO`, `Arjun`), Finance (strict `FINANCIAL_TX ₹0`), Legal (mandatory legal disclaimer guardrail), Engineering (`CTO`, `Rohan`, `Isha`, backend/architects), Marketing, Media/YouTube, HR, Data/BI (`Harsh` CDO), R&D (`EXTERNAL_UNTRUSTED` + zero fabricated URLs), and Product/Docs agents so **38/38** agents have 100% coverage!

3. Implement helper functions in `src/core/agentSops.ts`:
   - `getAgentSopContract(agentId: string): AgentSopContract`
   - `formatAgentSystemPrompt(agent: Agent): string` -> Produces a crisp, deterministic Markdown system prompt containing: Agent Identity, Mission, Input Contract, Step-by-Step SOP, Hard Constraints (NEVER DO), Output Contract, and Pre-Handoff Self-Check Rubric (`>= 450` chars per agent).
   - `auditAllAgentSops(agents: readonly Agent[]): { total: number; passed: number; failures: Array<{ agentId: string; issues: string[] }> }` -> Verifies 100% coverage across all 38 agents (unique missions, `>= 4` SOP steps, `>= 4` hard constraints, `>= 3` self-check items, formatted prompt `>= 450` chars).

====================================================================
PART 2: WIRE SOP CONTRACTS INTO REGISTRY, GATEWAY & CLI
====================================================================

1. In `src/core/registry.ts`:
   - Attach `sopContract: getAgentSopContract(def.id)` to every created `Agent` in the 38-agent registry.
   - Ensure initial `PromptVersion` records (`v1.0.0`) use `formatAgentSystemPrompt(agent)` (or store a clean reference) while preserving 100% of existing SHA-256 manifest/A2A tests!
2. In `src/core/orchestrator.ts` / `src/core/gateway.ts`:
   - Inject `formatAgentSystemPrompt(agent)` cleanly into live LLM system prompt construction so every agent actually obeys its strict SOP contract during execution.
3. In `cli.mjs`:
   - Add two crisp read-only CLI inspection commands:
     - `node cli.mjs agent sop <agent_id>` -> Prints the complete formatted SOP Contract for any of the 38 agents.
     - `node cli.mjs agent audit-sops` -> Runs `auditAllAgentSops()` and prints `38/38 PASSED` (or exact issues if any).

====================================================================
PART 3: VERIFICATION & HERMETIC TEST SUITE
====================================================================

1. Confirm ALL 110 existing tests pass with zero regressions.
2. Add comprehensive new hermetic tests covering:
   - `auditAllAgentSops(agents)` passes **38/38** with `failures.length === 0`, every agent having unique `mission`, `stepByStepSop.length >= 4`, `hardConstraints.length >= 4`, `selfCheckRubric.length >= 3`, and `formatAgentSystemPrompt(agent).length >= 450`.
   - Domain-specific hard constraint assertions on key agents (`Priya`, `Aditi`, `Meera`, `Devansh`, `Zoya`, `Vikrant`, `Aryan`, `Raghav`, `Kavya`, `Kabir`, `Ananya`, `Rajesh`).
   - Gateway/orchestrator system prompt assembly includes the agent's strict `HARD CONSTRAINTS` and `SELF-CHECK RUBRIC`.
   - CLI `node cli.mjs agent sop sales-support` and `node cli.mjs agent audit-sops` succeed cleanly with exit code 0.

Provide a concise summary of modified/created files and the exact `npm test` pass count.
```
