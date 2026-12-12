# CorpOS v4.15.0 — Part 11: Owner Smart Routine, Quiet Hours & Nightly Telegram Schedule Planner

You are executing **Part 11** of the CorpOS v4.15.0 upgrade (pure Node.js ESM built-ins, zero external npm dependencies, 100% hermetic `npm test`, zero secrets in SQLite or Git).

## OBJECTIVE
Give the solo founder (who has college hours **10:00–17:30 IST**, a midday lunch break **13:00–13:30 IST**, and occasional holidays/half-days) a **dynamic, Telegram-controllable Daily Routine & Quiet-Hours Engine** (`src/core/ownerSchedule.ts`) so:
1. During **Busy / College Hours**, background agency work keeps running silently while non-emergency Telegram notifications are **queued** (zero lecture interruptions).
2. During **Lunch Break (`13:00–13:30 IST`)** (and when returning to **Active** at `17:30 IST`), Vikrant sends **ONE clean bundled Telegram Digest** of everything queued with 1-Click approval summaries.
3. Every night around **21:30 IST**, Vikrant sends a **1-Click Tomorrow Routine Card** (`Normal College`, `Holiday / Full Free`, `Half Day`, `Custom`) so the Owner can lock in tomorrow's schedule in 1 tap — plus instant `/busy`, `/free`, and `/schedule` overrides anytime via Telegram or CLI.

---

## 1. Idempotent SQLite STRICT Migration (`src/core/storage.ts` / `db.ts`)
Add two STRICT tables idempotently (preserving all existing rows & SHA-256 audit chain):
1. `owner_daily_schedules`:
   ```sql
   CREATE TABLE IF NOT EXISTS owner_daily_schedules (
     date_ist TEXT PRIMARY KEY,
     preset TEXT NOT NULL CHECK (preset IN ('NORMAL_COLLEGE', 'HOLIDAY_FREE', 'HALF_DAY', 'CUSTOM')),
     busy_windows_json TEXT NOT NULL,
     break_windows_json TEXT NOT NULL,
     override_mode TEXT NOT NULL DEFAULT 'AUTO' CHECK (override_mode IN ('AUTO', 'FORCE_BUSY', 'FORCE_FREE')),
     nightly_prompt_sent_at TEXT,
     updated_at TEXT NOT NULL
   ) STRICT;
   ```
2. `queued_owner_notifications`:
   ```sql
   CREATE TABLE IF NOT EXISTS queued_owner_notifications (
     id TEXT PRIMARY KEY,
     created_at TEXT NOT NULL,
     category TEXT NOT NULL,
     deal_id TEXT,
     summary TEXT NOT NULL,
     payload_json TEXT NOT NULL,
     delivered_at TEXT
   ) STRICT;
   ```
- Zero secrets, tokens, or UPI strings may ever be stored in either table.

---

## 2. Create `src/core/ownerSchedule.ts`
Use ONLY Node.js ESM built-ins.

### A. IST Clock & Presets
Export:
- `getIstTimeInfo(now?: Date): { dateIst: string; tomorrowDateIst: string; dayOfWeek: number; minutesOfDay: number; hhmm: string }` (using exact UTC+05:30 IST math).
- `SCHEDULE_PRESETS`:
  - `NORMAL_COLLEGE`: `busy: ['10:00-13:00', '13:30-17:30']`, `break: ['13:00-13:30']`
  - `HOLIDAY_FREE`: `busy: []`, `break: []`
  - `HALF_DAY`: `busy: ['10:00-13:30']`, `break: ['13:30-14:00']`
  - `CUSTOM`: user-supplied validated `HH:MM-HH:MM` windows.
- `setOwnerDailySchedule(db, { dateIst, preset, busyWindows?, breakWindows?, overrideMode? })`
- `setOwnerOverrideMode(db, mode: 'AUTO' | 'FORCE_BUSY' | 'FORCE_FREE', now?: Date)`
- `getOwnerDailySchedule(db, dateIst)` — falls back to `HOLIDAY_FREE` on Sunday (`dayOfWeek === 0`) and `NORMAL_COLLEGE` on Mon–Sat if no explicit row is saved yet.

### B. Live Availability & Quiet-Hours Evaluator
Export `evaluateOwnerAvailability(db, now?: Date)`:
- Returns `{ status: 'ACTIVE' | 'BUSY_QUIET' | 'BREAK_DIGEST', dateIst, preset, overrideMode, hhmm, nextFreeHint }`:
  - If `overrideMode === 'FORCE_BUSY'` -> `'BUSY_QUIET'`.
  - If `overrideMode === 'FORCE_FREE'` -> `'ACTIVE'`.
  - Else:
    - If `minutesOfDay` falls in any `break_windows` -> `'BREAK_DIGEST'`.
    - Else if `minutesOfDay` falls in any `busy_windows` OR late-night sleep quiet window (`23:00–07:00`) -> `'BUSY_QUIET'`.
    - Else -> `'ACTIVE'`.

### C. Quiet-Hours Queue & Bundled Break Digest
Export:
- `enqueueOrDispatchOwnerAlert(db, { category, dealId?, summary, payload?, urgency?: 'NORMAL' | 'EMERGENCY', now?, sendFn? })`:
  - If `urgency === 'EMERGENCY'` (e.g., Kill Switch or critical security alert) OR `status === 'ACTIVE'` -> dispatch immediately via `sendFn` (do NOT suppress).
  - If `status === 'BUSY_QUIET'` -> insert into `queued_owner_notifications` (`delivered_at = NULL`) and return `{ queued: true, sent: false, status: 'BUSY_QUIET' }` without pinging Telegram!
- `flushOwnerDigestIfDue(db, { now?, sendFn? })`:
  - Runs when `status === 'BREAK_DIGEST'` OR `status === 'ACTIVE'`.
  - Fetches all rows from `queued_owner_notifications WHERE delivered_at IS NULL ORDER BY created_at ASC`.
  - If count > 0: formats **ONE crisp bundled Telegram Digest** (showing time window, counts by category, compact bullet list of summaries) -> calls `sendFn` -> marks all included rows `delivered_at = nowIso` idempotently so a second call sends 0 duplicates!

### D. Nightly Tomorrow-Schedule Check-In (`21:30–22:30 IST`)
Export:
- `buildNightlyScheduleTelegramCard(tomorrowDateIst: string)` -> returns `{ text, reply_markup: { inline_keyboard: [...] } }` with 1-Click buttons:
  - `🎓 Normal College (10:00–17:30, Break 13:00–13:30)` -> `sched_set:${tomorrowDateIst}:NORMAL_COLLEGE`
  - `🎉 Holiday / Full Day Free` -> `sched_set:${tomorrowDateIst}:HOLIDAY_FREE`
  - `⏱️ Half Day (10:00–13:30)` -> `sched_set:${tomorrowDateIst}:HALF_DAY`
  - `✏️ Custom Time` -> `sched_custom_help:${tomorrowDateIst}`
- `maybeSendNightlySchedulePrompt(db, { now?, sendFn? })`:
  - Triggers ONLY between `21:30` and `22:30` IST AND only if `nightly_prompt_sent_at` for `tomorrowDateIst` is not yet set AND `process.env.CORPOS_CLOUD_EPHEMERAL !== '1'`.
  - Marks `nightly_prompt_sent_at` idempotently after sending so it never repeats the same evening.

---

## 3. Wire into Telegram Router (`Vikrant`), `runAgencyOnce()` & `cli.mjs`
1. **Telegram Slash Commands & Callbacks:**
   - `/schedule` -> replies with today's status (`ACTIVE` / `BUSY_QUIET` / `BREAK_DIGEST`), active busy/break windows, tomorrow's preset, and the 1-Click preset keyboard.
   - `/schedule set [tomorrow] <HH:MM-HH:MM> [break <HH:MM-HH:MM>]` -> parses and saves a `CUSTOM` schedule cleanly.
   - `/busy` -> sets `FORCE_BUSY` immediately and confirms quiet mode is ON.
   - `/free` -> sets `FORCE_FREE` immediately and flushes any queued digest right away.
   - Callback `sched_set:<dateIst>:<preset>` -> saves schedule in SQLite and locks/updates the card with confirmation.
   - Callback `sched_custom_help:<dateIst>` -> replies with a 1-line copyable `/schedule set tomorrow 11:00-16:00 break 13:00-13:30` example.
2. **`runAgencyOnce()` (`src/business/agencyPipeline.ts`):**
   - Check `flushOwnerDigestIfDue()` and `maybeSendNightlySchedulePrompt()` safely within each cycle (skipping when `CORPOS_CLOUD_EPHEMERAL === '1'`).
3. **CLI (`cli.mjs`):**
   - `node cli.mjs schedule status [--json]`
   - `node cli.mjs schedule set --preset <NORMAL_COLLEGE|HOLIDAY_FREE|HALF_DAY|CUSTOM> [--date <YYYY-MM-DD|today|tomorrow>] [--busy <HH:MM-HH:MM,...>] [--break <HH:MM-HH:MM>]`
   - `node cli.mjs schedule mode <auto|busy|free>`

---

## 4. Add Hermetic Automated Tests (`tests/corpos.test.mjs`)
Append **Test 145** and **Test 146** to `tests/corpos.test.mjs`:
- **Test 145:** `Part 11 Owner Smart Routine & Quiet Hours (ownerSchedule.ts): evaluates NORMAL_COLLEGE (11:15 IST BUSY_QUIET, 13:10 IST BREAK_DIGEST, 18:00 IST ACTIVE), queues non-emergency alerts silently during college hours while allowing EMERGENCY bypass, flushes ONE bundled digest at 13:10 IST idempotently, and honors /busy & /free overrides.`
- **Test 146:** `Part 11 Nightly Tomorrow-Schedule Check-In, Telegram Callbacks & CLI: sends 21:35 IST 1-Click tomorrow planner card once per evening (and skips under CORPOS_CLOUD_EPHEMERAL=1), persists sched_set:<tomorrow>:HOLIDAY_FREE and custom '/schedule set' timings across SQLite reload preserving SHA-256 audit chain with zero secret leaks, and CLI 'schedule status/set/mode' executes hermetically.`

---

## VERIFICATION CHECKLIST
1. Run `npm test` — ALL **146 / 146** tests must pass with `0` failures and `0` live network calls.
2. Verify `git status` has zero untracked temp files or secrets.
3. Commit cleanly and push to `main`.
