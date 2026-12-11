# CorpOS v4.0.0 — Module 3 AI Studio Implementation Prompt
## Sales, Map Discovery & Objection Mastery (`Raghav` + `Kavya` + `Kabir` + `Ananya` + `Rajesh`)

Copy and paste the entire prompt below into Google AI Studio (against your `~/corpos` repository at `HEAD` `b185fee`).

---

```text
You are upgrading CorpOS v4.0.0 (Node.js v24.17.0 ESM `.mjs`, Termux `android/arm64`, zero paid APIs, zero external npm packages, pure built-in `node:sqlite`, `fetch`, `node:test`).

CURRENT STATE:
- 37 agents in registry (including #35 `Vikrant` Instant Telegram Controller, upgraded `Priya` Onboarding & 4-Stage Revision Loop, #36 `Devansh` Interactive Frontend Engineer, and #37 `Zoya` Executable HTML/JS/Mobile QA Critic).
- 90/90 hermetic tests passing (`b185fee`).
- `agency_deals` has `client_brief_json`, `revision_count`, `revision_notes_json`, and `deal_events` Full-Trace table.
- NOW UPGRADING: The Sales & Revenue Pod (`Raghav`, `Kavya`, `Kabir`, `Ananya`, `Rajesh`) with MAST Full-Trace shared context, 3-touch follow-up cadence, Indian SMB Objection Mastery, Revenue Analytics, and a permanent fix for `.corpos/corpos.sqlite` git pull conflicts.

STRICT GUARDRAILS (DO NOT VIOLATE):
1. ZERO new npm dependencies (pure Node.js built-ins only).
2. NEVER store secrets, tokens, or UPI IDs in SQLite or Git.
3. PRESERVE `HARD_OPT_OUT` (highest priority unconditionally) and `FINANCIAL_TX ₹0` locks.
4. PRESERVE all 90 existing tests with 100% backward compatibility. All new tests must be 100% hermetic (zero live network calls in `npm test`).
5. Every external email/follow-up/objection reply MUST remain gated by Owner 1-Click approval (`ASI09` human-in-the-loop).

====================================================================
PART 1: PERMANENT GIT CONFLICT FIX FOR `.corpos/corpos.sqlite`
====================================================================

1. Ensure `.gitignore` includes:
   ```gitignore
   .corpos/corpos.sqlite
   .corpos/corpos.sqlite-wal
   .corpos/corpos.sqlite-shm
   .corpos/corpos.sqlite-journal
   ```
2. Verify that `npm test` NEVER mutates `.corpos/corpos.sqlite` inside the repository working tree (all tests must use isolated temporary directories via `os.tmpdir()`).

====================================================================
PART 2: FULL-TRACE PROSPECTING & AUDIT (`Raghav` + `Kavya`)
====================================================================

1. Safe Idempotent SQLite Migrations on `agency_deals` (check `PRAGMA table_info(agency_deals)` first):
   - `lead_score INTEGER NOT NULL DEFAULT 0`
   - `audit_json TEXT NOT NULL DEFAULT '{}'`
   - `followup_count INTEGER NOT NULL DEFAULT 0`
   - `last_contacted_at TEXT`
   - `snooze_until TEXT`
   - `objection_type TEXT`
   - `objection_draft TEXT`

2. Upgrade `Raghav` (`sales-prospector` — Local Map & Niche Lead Prospector):
   - **Lead Deduplication**: Normalize `(business_name, city)` and `email` / `website_domain` before inserting a newly discovered lead so the same local business is never prospected twice.
   - **Deterministic Lead Quality Scoring (`0–100`)**:
     - Score leads based on verifiable signals: valid email/contact (+25), missing or outdated website (+30 — highest agency buying signal), local phone/address/OSM coordinates (+20), high-value agency niche like dental/clinic/salon/gym/real-estate/coaching (+15), Google Maps search URL attached (+10).
   - Log `LEAD_DISCOVERED` (including `lead_score`, `google_maps_url`, and niche) to `deal_events`.

3. Upgrade `Kavya` (`sales-auditor` — SSRF-Safe Website & Pain-Point Auditor):
   - Produce a structured `audit_json` object stored on the deal and logged to `deal_events` (`LEAD_AUDITED`):
     ```json
     {
       "has_website": false,
       "is_https": false,
       "has_viewport_meta": false,
       "has_whatsapp_cta": false,
       "pain_points": ["NO_WEBSITE"],
       "primary_hook": "Not showing up with a mobile-ready site or 1-click WhatsApp booking"
     }
     ```
   - Wire `audit_json.primary_hook` directly into `Meera`'s initial outreach email so every pitch cites a REAL, concrete observation about the prospect's digital presence (never generic boilerplate).

====================================================================
PART 3: 3-TOUCH FOLLOW-UP CADENCE (`Kabir`)
====================================================================

Grounded in B2B cold-outreach research (70%+ of replies arrive on follow-ups):

1. Upgrade `Kabir` (`sales-followup` — Multi-Touch Follow-Up Specialist):
   - Eligibility rules (`getFollowupsDue(db, now)`):
     - Deal status is `OUTREACH_SENT`.
     - `followup_count < 2` (max 2 follow-ups = 3 total touches: Day 0 initial + Day 3 bump + Day 7 breakup).
     - Deal is NOT opted out (`HARD_OPT_OUT` / `OPTED_OUT` strictly excluded).
     - `snooze_until` is null or `<= now`.
     - Elapsed time since `last_contacted_at` (or `updated_at`) is `>= 3 days` for Touch 2 (`followup_count === 0`) or `>= 4 days` after Touch 2 for Touch 3 (`followup_count === 1`).
   - **Touch 2 (Day 3 Short Bump)**: Ultra-concise, warm bump referencing the exact business name and `Kavya`'s `primary_hook` (`"Hi <Name>, just floating this to the top of your inbox — would love your thoughts on the quick preview idea for <Business>."`).
   - **Touch 3 (Day 7 Polite Breakup)**: Zero-pressure closing note (`"Closing the loop so I don't crowd your inbox. If you ever want a mobile-ready site with 1-click WhatsApp booking for <Business>, just reply anytime."`).
   - Add CLI commands & Telegram 1-Click wiring:
     - `node cli.mjs pipeline followups-due` -> Lists eligible deals with Touch # and sends 1-Click Telegram cards (`Approve Follow-Up #2` / `Approve Follow-Up #3` -> `followup_approve`).
     - `node cli.mjs pipeline action <deal_id> followup_approve` -> Sends the clean HTML follow-up email via Gmail (preserving thread if `gmail_thread_id` exists), increments `followup_count`, updates `last_contacted_at`, logs `FOLLOWUP_SENT` in `deal_events`, and confirms on Telegram.

====================================================================
PART 4: INDIAN SMB OBJECTION MASTERY (`Ananya`)
====================================================================

1. Upgrade Reply Intent Classifier in `pipeline sync-replies`:
   - Keep `HARD_OPT_OUT` at #1 highest priority unconditionally!
   - Keep `REVISION_VAGUE` and `REVISION_SPECIFIC` (for deals with previews/deliveries) and `ONBOARDING_REPLY` intact!
   - Add 4 Indian SMB Objection Intents (for `OUTREACH_SENT` / pre-build deals):
     1. `OBJECTION_PRICE`: matches `"too expensive"`, `"budget"`, `"costly"`, `"price is high"`, `"kam karo"`, `"discount"`, `"mahag"`, `"cheaper"`.
        - `Ananya` drafts a calm, value-anchored reply offering a **Starter Package (₹7,500)** or **Zero-Risk Preview First (pay only if you love the preview)** option.
     2. `OBJECTION_ALREADY_HAVE`: matches `"already have a website"`, `"already have site"`, `"someone manages"`, `"already working with"`.
        - `Ananya` drafts a respectful reply pointing out `Kavya`'s specific gap (e.g., mobile speed or missing 1-click WhatsApp booking) as a lightweight upgrade.
     3. `OBJECTION_TIMING`: matches `"busy"`, `"next month"`, `"later"`, `"not right now"`, `"after"`, `"few weeks"`.
        - `Ananya` sets `snooze_until` to `+14 days` (or `+30 days` for `"next month"`), logs `DEAL_SNOOZED` in `deal_events`, and drafts a polite 2-line `"No problem at all, I'll check back next month"` reply.
     4. `OBJECTION_TRUST`: matches `"sample"`, `"portfolio"`, `"previous work"`, `"examples"`, `"proof"`.
        - `Ananya` queries `sample_projects` from SQLite and drafts a proof-led reply showcasing relevant sample work.
   - Store `objection_type` + `objection_draft` on the deal, log `OBJECTION_DETECTED` in `deal_events`, and alert the owner on Telegram with `Ananya`'s drafted reply + 1-Click button `Approve & Send Objection Reply` (`objection_send`).
   - Implement `node cli.mjs pipeline action <deal_id> objection_send` to send the approved draft via Gmail, log `OBJECTION_REPLY_SENT` in `deal_events`, and confirm on Telegram.

====================================================================
PART 5: REVENUE & CONVERSION INTELLIGENCE (`Rajesh`) + `/stats`
====================================================================

1. Upgrade `Rajesh` (`revops-analyst` — Revenue & Conversion Intelligence):
   - Implement `getPipelineAnalytics(db)` computing deterministically from `agency_deals` + `deal_events` + `invoices`:
     - `total_leads`, `outreach_sent`, `interested_count`, `reply_rate_pct`
     - `followups_sent`, `objections_handled`, `snoozed_count`, `opt_out_count`
     - `revisions_completed`, `active_pipeline_inr`, `collected_revenue_inr`
     - `top_niche` (by interested/paid conversion)
   - Add CLI command `node cli.mjs pipeline analytics` printing a crisp executive summary.
   - Wire Telegram owner command `/stats` inside `Vikrant`'s Telegram router so the owner can check live agency numbers & ₹ revenue in 1 tap from Telegram.

====================================================================
PART 6: VERIFICATION & HERMETIC TEST SUITE
====================================================================

1. Confirm ALL 90 existing tests pass with zero regressions.
2. Add comprehensive new hermetic tests covering:
   - `Raghav` lead deduplication + deterministic `lead_score` (`0–100`) + `LEAD_DISCOVERED` in `deal_events`.
   - `Kavya` structured `audit_json` pain points wired into `Meera`'s outreach hook.
   - `Kabir` 3-Touch Follow-Up Cadence: `followups-due` returns eligible Day-3/Day-7 deals, `followup_approve` increments `followup_count` and logs `FOLLOWUP_SENT`, while `HARD_OPT_OUT` and snoozed deals are strictly skipped.
   - `Ananya` Objection Mastery: detects `OBJECTION_PRICE`, `OBJECTION_ALREADY_HAVE`, `OBJECTION_TIMING` (sets `snooze_until`), and `OBJECTION_TRUST`, generates tailored `objection_draft`, and sends cleanly via `objection_send`.
   - `Rajesh` Analytics: `pipeline analytics` and Telegram `/stats` return exact counts and ₹ totals.
   - `HARD_OPT_OUT` continues to override all objection and follow-up flows unconditionally.

Provide a concise summary of modified/created files and the exact `npm test` pass count.
```
