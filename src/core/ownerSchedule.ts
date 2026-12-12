/**
 * CorpOS v4.15.0 — Part 11: Owner Smart Routine, Quiet Hours & Nightly Telegram Schedule Planner.
 *
 * Pure Node.js ESM built-ins only (zero external npm packages, ₹0/month).
 * - Exact IST (UTC+05:30) time evaluation independent of server/host local timezone
 * - Daily schedule presets: NORMAL_COLLEGE, HOLIDAY_FREE, HALF_DAY, CUSTOM
 * - Instant overrides: AUTO, FORCE_BUSY (/busy), FORCE_FREE (/free)
 * - Automatic quiet-hours notification queueing with EMERGENCY bypass & secret/UPI redaction
 * - Idempotent single-message Break/Free Digest flushing (zero duplicates)
 * - Nightly 21:30–22:30 IST 1-Click Tomorrow Schedule Check-In card (skipped under CORPOS_CLOUD_EPHEMERAL=1)
 */

import { generateId } from './crypto.ts';
import type { TelegramInlineKeyboardMarkup } from './types.ts';

export type SchedulePreset =
  | 'NORMAL_COLLEGE'
  | 'HOLIDAY_FREE'
  | 'HALF_DAY'
  | 'CUSTOM';

export type OwnerOverrideMode = 'AUTO' | 'FORCE_BUSY' | 'FORCE_FREE';

export type OwnerAvailabilityStatus = 'ACTIVE' | 'BUSY_QUIET' | 'BREAK_DIGEST';

export type OwnerAlertUrgency = 'NORMAL' | 'EMERGENCY';

export interface IstTimeInfo {
  dateIst: string;
  tomorrowDateIst: string;
  dayOfWeek: number; // 0 = Sun, 1 = Mon, ..., 6 = Sat
  dayName: string;
  minutesOfDay: number;
  hhmm: string;
}

export interface SchedulePresetDefinition {
  preset: SchedulePreset;
  label: string;
  shortLabel: string;
  busyWindows: string[];
  breakWindows: string[];
}

export interface OwnerDailySchedule {
  dateIst: string;
  preset: SchedulePreset;
  busyWindows: string[];
  breakWindows: string[];
  overrideMode: OwnerOverrideMode;
  nightlyPromptSentAt: string | null;
  updatedAt: string;
  persisted: boolean;
}

export interface OwnerAvailabilityEvaluation {
  status: OwnerAvailabilityStatus;
  dateIst: string;
  tomorrowDateIst: string;
  preset: SchedulePreset;
  overrideMode: OwnerOverrideMode;
  hhmm: string;
  minutesOfDay: number;
  busyWindows: string[];
  breakWindows: string[];
  sleepQuietActive: boolean;
  nextFreeHint: string;
}

export interface QueuedOwnerNotification {
  id: string;
  createdAt: string;
  category: string;
  dealId: string | null;
  summary: string;
  payload: Record<string, unknown>;
  deliveredAt: string | null;
}

export interface OwnerAlertDispatchInput {
  category: string;
  dealId?: string | null;
  summary: string;
  payload?: Record<string, unknown>;
  urgency?: OwnerAlertUrgency;
  now?: Date;
  sendFn?: (
    msg: {
      text: string;
      category: string;
      dealId: string | null;
      urgency: OwnerAlertUrgency;
      payload: Record<string, unknown>;
      availability: OwnerAvailabilityEvaluation;
    },
  ) => Promise<{ ok?: boolean } | void> | { ok?: boolean } | void;
}

export interface OwnerAlertDispatchResult {
  queued: boolean;
  sent: boolean;
  bypassedQuietHours: boolean;
  notificationId: string | null;
  status: OwnerAvailabilityStatus;
  availability: OwnerAvailabilityEvaluation;
  text: string;
}

export interface OwnerDigestFlushResult {
  flushed: boolean;
  count: number;
  markedDelivered: number;
  reason: 'FLUSHED' | 'OWNER_BUSY_QUIET' | 'NO_QUEUED_ALERTS' | 'SEND_FAILED';
  status: OwnerAvailabilityStatus;
  ids: string[];
  text: string | null;
}

export interface NightlyScheduleCard {
  tomorrowDateIst: string;
  text: string;
  reply_markup: TelegramInlineKeyboardMarkup;
}

export interface NightlySchedulePromptResult {
  sent: boolean;
  reason:
    | 'SENT'
    | 'EPHEMERAL_CLOUD_RUNNER'
    | 'OUTSIDE_NIGHTLY_WINDOW'
    | 'ALREADY_SENT'
    | 'SEND_FAILED';
  tomorrowDateIst: string;
  card: NightlyScheduleCard | null;
}

export interface ParsedCustomScheduleCommand {
  ok: boolean;
  dateIst?: string;
  busyWindows?: string[];
  breakWindows?: string[];
  error?: string;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const SLEEP_QUIET_START_MIN = 23 * 60; // 23:00 IST
const SLEEP_QUIET_END_MIN = 7 * 60; // 07:00 IST
const NIGHTLY_PROMPT_START_MIN = 21 * 60 + 30; // 21:30 IST
const NIGHTLY_PROMPT_END_MIN = 22 * 60 + 30; // 22:30 IST

export const SCHEDULE_PRESETS: Record<SchedulePreset, SchedulePresetDefinition> = {
  NORMAL_COLLEGE: {
    preset: 'NORMAL_COLLEGE',
    label: 'Normal College (10:00–17:30, Break 13:00–13:30)',
    shortLabel: '🎓 Normal College',
    busyWindows: ['10:00-13:00', '13:30-17:30'],
    breakWindows: ['13:00-13:30'],
  },
  HOLIDAY_FREE: {
    preset: 'HOLIDAY_FREE',
    label: 'Holiday / Full Day Free',
    shortLabel: '🎉 Holiday / Full Day Free',
    busyWindows: [],
    breakWindows: [],
  },
  HALF_DAY: {
    preset: 'HALF_DAY',
    label: 'Half Day (10:00–13:30, Break 13:30–14:00)',
    shortLabel: '⏱️ Half Day',
    busyWindows: ['10:00-13:30'],
    breakWindows: ['13:30-14:00'],
  },
  CUSTOM: {
    preset: 'CUSTOM',
    label: 'Custom Schedule',
    shortLabel: '✏️ Custom Time',
    busyWindows: [],
    breakWindows: [],
  },
};

export const VALID_SCHEDULE_PRESETS: ReadonlySet<SchedulePreset> = new Set([
  'NORMAL_COLLEGE',
  'HOLIDAY_FREE',
  'HALF_DAY',
  'CUSTOM',
]);

export const VALID_OVERRIDE_MODES: ReadonlySet<OwnerOverrideMode> = new Set([
  'AUTO',
  'FORCE_BUSY',
  'FORCE_FREE',
]);

// ============================================================================
// Secret / UPI Scrubbing (Zero-Secret-Leak Guardrail)
// ============================================================================

const SECRET_SCRUB_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z_-]{20,}/g,
  /\bgsk_[0-9A-Za-z_-]{16,}/g,
  /\bsk-(?:proj-|or-v1-)?[0-9A-Za-z_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}/g,
  /\b1\/\/[0-9A-Za-z_-]{20,}/g, // Google OAuth refresh token
  /\bya29\.[0-9A-Za-z._-]{20,}/g, // Google OAuth access token
  /\b\d{8,11}:[0-9A-Za-z_-]{25,}/g, // Telegram bot token
  /\bBearer\s+[0-9A-Za-z._-]{16,}/gi,
  /\b[a-zA-Z0-9._-]{2,}@(?:upi|okaxis|okhdfcbank|okicici|oksbi|ybl|ibl|axl|paytm|icici|hdfcbank|sbi|apl|fbl|waicici|wahdfcbank|wasbi)\b/gi,
];

export function scrubSensitiveText(input: string): string {
  let out = String(input ?? '');
  for (const re of SECRET_SCRUB_PATTERNS) {
    out = out.replace(re, '[REDACTED]');
  }
  return out;
}

export function scrubSensitivePayload(
  payload: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!payload || typeof payload !== 'object') return {};
  const clean = (val: unknown): unknown => {
    if (typeof val === 'string') return scrubSensitiveText(val);
    if (Array.isArray(val)) return val.map(clean);
    if (val && typeof val === 'object') {
      const result: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (/token|secret|password|apikey|api_key|upi|auth|cookie/i.test(k)) {
          result[k] = '[REDACTED]';
        } else {
          result[k] = clean(v);
        }
      }
      return result;
    }
    return val;
  };
  return clean(payload) as Record<string, unknown>;
}

// ============================================================================
// IST Time & Window Utilities
// ============================================================================

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatUtcDateParts(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function getIstTimeInfo(now: Date = new Date()): IstTimeInfo {
  const shifted = new Date(now.getTime() + IST_OFFSET_MS);
  const tomorrowShifted = new Date(shifted.getTime() + DAY_MS);
  const hours = shifted.getUTCHours();
  const minutes = shifted.getUTCMinutes();
  const dayOfWeek = shifted.getUTCDay();
  return {
    dateIst: formatUtcDateParts(shifted),
    tomorrowDateIst: formatUtcDateParts(tomorrowShifted),
    dayOfWeek,
    dayName: DAY_NAMES[dayOfWeek],
    minutesOfDay: hours * 60 + minutes,
    hhmm: `${pad2(hours)}:${pad2(minutes)}`,
  };
}

export function getDayOfWeekForDateIst(dateIst: string): number {
  const m = dateIst.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    throw new Error(`Invalid IST date "${dateIst}". Expected YYYY-MM-DD.`);
  }
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
  return dt.getUTCDay();
}

export function resolveTargetDateIst(
  dateToken: string | undefined,
  now: Date = new Date(),
): string {
  const ist = getIstTimeInfo(now);
  const raw = String(dateToken ?? '').trim().toLowerCase();
  if (!raw || raw === 'today') return ist.dateIst;
  if (raw === 'tomorrow' || raw === 'tmrw') return ist.tomorrowDateIst;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const dt = new Date(`${raw}T12:00:00Z`);
    if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== raw) {
      throw new Error(`Invalid calendar date "${dateToken}".`);
    }
    return raw;
  }
  throw new Error(
    `Invalid date "${dateToken}". Use today, tomorrow, or YYYY-MM-DD.`,
  );
}

export function parseTimeToMinutes(hhmm: string): number {
  const m = hhmm.trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) {
    throw new Error(`Invalid time "${hhmm}". Expected HH:MM (24-hour).`);
  }
  return Number(m[1]) * 60 + Number(m[2]);
}

export function formatMinutesToHhmm(totalMinutes: number): string {
  const clamped = ((totalMinutes % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(clamped / 60))}:${pad2(clamped % 60)}`;
}

export function validateTimeWindow(win: string): {
  normalized: string;
  startMin: number;
  endMin: number;
} {
  const cleaned = win.trim().replace(/[–—]/g, '-');
  const m = cleaned.match(/^([01]?\d|2[0-3]:[0-5]\d|[01]?\d:[0-5]\d)\s*-\s*([01]?\d|2[0-3]:[0-5]\d|[01]?\d:[0-5]\d)$/);
  const parts = cleaned.split('-').map((s) => s.trim());
  if (!m || parts.length !== 2) {
    throw new Error(
      `Invalid time window "${win}". Expected HH:MM-HH:MM (e.g. 10:00-13:00).`,
    );
  }
  const startMin = parseTimeToMinutes(parts[0]);
  const endMin = parseTimeToMinutes(parts[1]);
  if (endMin <= startMin) {
    throw new Error(
      `Invalid time window "${win}". End time must be strictly after start time.`,
    );
  }
  return {
    normalized: `${formatMinutesToHhmm(startMin)}-${formatMinutesToHhmm(endMin)}`,
    startMin,
    endMin,
  };
}

export function normalizeWindowsList(windows: string[] | string | undefined): string[] {
  if (!windows) return [];
  const rawList = Array.isArray(windows)
    ? windows
    : String(windows)
        .split(/[,\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
  const out: string[] = [];
  for (const item of rawList) {
    if (!item || item.toLowerCase() === 'none') continue;
    out.push(validateTimeWindow(item).normalized);
  }
  return out;
}

function findContainingWindow(
  minutesOfDay: number,
  windows: string[],
): { window: string; startMin: number; endMin: number } | null {
  for (const w of windows) {
    try {
      const parsed = validateTimeWindow(w);
      if (minutesOfDay >= parsed.startMin && minutesOfDay < parsed.endMin) {
        return { window: parsed.normalized, startMin: parsed.startMin, endMin: parsed.endMin };
      }
    } catch {
      // Ignore any malformed stored window gracefully
    }
  }
  return null;
}

// ============================================================================
// Polymorphic Store Adapter (SqliteStorageAdapter, InMemoryStorageAdapter,
// CorpOSOrchestrator, or raw node:sqlite DatabaseSync)
// ============================================================================

interface ScheduleStoreOps {
  getScheduleRow(dateIst: string): Record<string, unknown> | null;
  upsertScheduleRow(row: {
    dateIst: string;
    preset: SchedulePreset;
    busyWindows: string[];
    breakWindows: string[];
    overrideMode: OwnerOverrideMode;
    nightlyPromptSentAt?: string | null;
    updatedAt: string;
  }): Record<string, unknown> | null;
  enqueueNotificationRow(row: {
    id: string;
    createdAt: string;
    category: string;
    dealId: string | null;
    summary: string;
    payload: Record<string, unknown>;
    deliveredAt?: string | null;
  }): void;
  listUndeliveredNotifications(): QueuedOwnerNotification[];
  markNotificationsDelivered(ids: string[], deliveredAt: string): number;
}

function resolveScheduleStore(dbOrOrchestrator: unknown): ScheduleStoreOps {
  const candidate = dbOrOrchestrator as Record<string, unknown> | null | undefined;
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('ownerSchedule requires a valid storage adapter, orchestrator, or SQLite db.');
  }

  // Unwrap CorpOSOrchestrator -> storage
  const target =
    candidate.storage && typeof candidate.storage === 'object'
      ? (candidate.storage as Record<string, unknown>)
      : candidate;

  // Case 1: SqliteStorageAdapter or InMemoryStorageAdapter with Part 11 CRUD methods
  if (
    typeof target.getOwnerDailyScheduleRow === 'function' &&
    typeof target.upsertOwnerDailyScheduleRow === 'function' &&
    typeof target.enqueueOwnerNotificationRow === 'function' &&
    typeof target.listUndeliveredOwnerNotifications === 'function' &&
    typeof target.markOwnerNotificationsDelivered === 'function'
  ) {
    return {
      getScheduleRow: (dateIst) =>
        (target.getOwnerDailyScheduleRow as (d: string) => Record<string, unknown> | null)(dateIst),
      upsertScheduleRow: (row) =>
        (target.upsertOwnerDailyScheduleRow as (r: Record<string, unknown>) => Record<string, unknown> | null)(row),
      enqueueNotificationRow: (row) => {
        (target.enqueueOwnerNotificationRow as (r: Record<string, unknown>) => void)(row);
      },
      listUndeliveredNotifications: () =>
        (target.listUndeliveredOwnerNotifications as () => QueuedOwnerNotification[])(),
      markNotificationsDelivered: (ids, deliveredAt) =>
        (target.markOwnerNotificationsDelivered as (i: string[], dt: string) => number)(ids, deliveredAt),
    };
  }

  // Case 2: Raw node:sqlite DatabaseSync (has `.prepare`) or wrapper exposing `.db.prepare`
  const rawDb =
    typeof target.prepare === 'function'
      ? (target as { prepare: (sql: string) => { get: (...a: unknown[]) => Record<string, unknown> | undefined; all: (...a: unknown[]) => Array<Record<string, unknown>>; run: (...a: unknown[]) => { changes?: number } } })
      : target.db && typeof (target.db as Record<string, unknown>).prepare === 'function'
        ? (target.db as { prepare: (sql: string) => { get: (...a: unknown[]) => Record<string, unknown> | undefined; all: (...a: unknown[]) => Array<Record<string, unknown>>; run: (...a: unknown[]) => { changes?: number } } })
        : null;

  if (rawDb) {
    return {
      getScheduleRow(dateIst: string) {
        const r = rawDb
          .prepare('SELECT * FROM owner_daily_schedules WHERE date_ist = ?')
          .get(dateIst);
        if (!r) return null;
        return {
          dateIst: String(r.date_ist),
          preset: String(r.preset),
          busyWindows: JSON.parse(String(r.busy_windows_json || '[]')),
          breakWindows: JSON.parse(String(r.break_windows_json || '[]')),
          overrideMode: String(r.override_mode || 'AUTO'),
          nightlyPromptSentAt: r.nightly_prompt_sent_at ? String(r.nightly_prompt_sent_at) : null,
          updatedAt: String(r.updated_at),
        };
      },
      upsertScheduleRow(row) {
        rawDb
          .prepare(
            `INSERT INTO owner_daily_schedules (
              date_ist, preset, busy_windows_json, break_windows_json,
              override_mode, nightly_prompt_sent_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(date_ist) DO UPDATE SET
              preset = excluded.preset,
              busy_windows_json = excluded.busy_windows_json,
              break_windows_json = excluded.break_windows_json,
              override_mode = excluded.override_mode,
              nightly_prompt_sent_at = COALESCE(excluded.nightly_prompt_sent_at, owner_daily_schedules.nightly_prompt_sent_at),
              updated_at = excluded.updated_at`,
          )
          .run(
            row.dateIst,
            row.preset,
            JSON.stringify(row.busyWindows),
            JSON.stringify(row.breakWindows),
            row.overrideMode,
            row.nightlyPromptSentAt ?? null,
            row.updatedAt,
          );
        return this.getScheduleRow(row.dateIst);
      },
      enqueueNotificationRow(row) {
        rawDb
          .prepare(
            `INSERT INTO queued_owner_notifications (
              id, created_at, category, deal_id, summary, payload_json, delivered_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            row.id,
            row.createdAt,
            row.category,
            row.dealId,
            row.summary,
            JSON.stringify(row.payload ?? {}),
            row.deliveredAt ?? null,
          );
      },
      listUndeliveredNotifications() {
        return rawDb
          .prepare(
            'SELECT * FROM queued_owner_notifications WHERE delivered_at IS NULL ORDER BY created_at ASC, id ASC',
          )
          .all()
          .map((r) => ({
            id: String(r.id),
            createdAt: String(r.created_at),
            category: String(r.category),
            dealId: r.deal_id ? String(r.deal_id) : null,
            summary: String(r.summary),
            payload: JSON.parse(String(r.payload_json || '{}')) as Record<string, unknown>,
            deliveredAt: r.delivered_at ? String(r.delivered_at) : null,
          }));
      },
      markNotificationsDelivered(ids: string[], deliveredAt: string) {
        let count = 0;
        const stmt = rawDb.prepare(
          'UPDATE queued_owner_notifications SET delivered_at = ? WHERE id = ? AND delivered_at IS NULL',
        );
        for (const id of ids) {
          const info = stmt.run(deliveredAt, id);
          count += Number(info?.changes ?? 0);
        }
        return count;
      },
    };
  }

  throw new Error('Unsupported storage/database handle passed to ownerSchedule.');
}

// ============================================================================
// Schedule Read / Write / Evaluation
// ============================================================================

function defaultPresetForDateIst(dateIst: string): SchedulePreset {
  const dow = getDayOfWeekForDateIst(dateIst);
  return dow === 0 ? 'HOLIDAY_FREE' : 'NORMAL_COLLEGE';
}

function hydrateScheduleRow(
  row: Record<string, unknown>,
  persisted: boolean,
): OwnerDailySchedule {
  const presetCandidate = String(row.preset ?? 'NORMAL_COLLEGE').toUpperCase() as SchedulePreset;
  const preset: SchedulePreset = VALID_SCHEDULE_PRESETS.has(presetCandidate)
    ? presetCandidate
    : 'NORMAL_COLLEGE';
  const overrideCandidate = String(row.overrideMode ?? 'AUTO').toUpperCase() as OwnerOverrideMode;
  const overrideMode: OwnerOverrideMode = VALID_OVERRIDE_MODES.has(overrideCandidate)
    ? overrideCandidate
    : 'AUTO';
  return {
    dateIst: String(row.dateIst),
    preset,
    busyWindows: Array.isArray(row.busyWindows)
      ? row.busyWindows.map(String)
      : [...SCHEDULE_PRESETS[preset].busyWindows],
    breakWindows: Array.isArray(row.breakWindows)
      ? row.breakWindows.map(String)
      : [...SCHEDULE_PRESETS[preset].breakWindows],
    overrideMode,
    nightlyPromptSentAt: row.nightlyPromptSentAt ? String(row.nightlyPromptSentAt) : null,
    updatedAt: String(row.updatedAt ?? new Date().toISOString()),
    persisted,
  };
}

export function getOwnerDailySchedule(
  db: unknown,
  dateIst: string,
): OwnerDailySchedule {
  const store = resolveScheduleStore(db);
  const existing = store.getScheduleRow(dateIst);
  if (existing) {
    return hydrateScheduleRow(existing, true);
  }
  const fallbackPreset = defaultPresetForDateIst(dateIst);
  const def = SCHEDULE_PRESETS[fallbackPreset];
  return {
    dateIst,
    preset: fallbackPreset,
    busyWindows: [...def.busyWindows],
    breakWindows: [...def.breakWindows],
    overrideMode: 'AUTO',
    nightlyPromptSentAt: null,
    updatedAt: new Date().toISOString(),
    persisted: false,
  };
}

export function setOwnerDailySchedule(
  db: unknown,
  input: {
    dateIst: string;
    preset: SchedulePreset | string;
    busyWindows?: string[];
    breakWindows?: string[];
    overrideMode?: OwnerOverrideMode;
    nightlyPromptSentAt?: string | null;
    now?: Date;
  },
): OwnerDailySchedule {
  const store = resolveScheduleStore(db);
  const dateIst = resolveTargetDateIst(input.dateIst, input.now);
  const presetUpper = String(input.preset ?? '').trim().toUpperCase() as SchedulePreset;
  if (!VALID_SCHEDULE_PRESETS.has(presetUpper)) {
    throw new Error(
      `Invalid schedule preset "${input.preset}". Allowed: NORMAL_COLLEGE, HOLIDAY_FREE, HALF_DAY, CUSTOM.`,
    );
  }

  const prev = store.getScheduleRow(dateIst);
  const prevHydrated = prev ? hydrateScheduleRow(prev, true) : null;

  let busyWindows: string[];
  let breakWindows: string[];

  if (presetUpper === 'CUSTOM') {
    busyWindows = normalizeWindowsList(input.busyWindows ?? []);
    breakWindows = normalizeWindowsList(input.breakWindows ?? []);
    // Split any busy window that encloses a break window cleanly? Keep explicit windows,
    // because breakWindows take precedence over busyWindows during evaluation!
  } else {
    const def = SCHEDULE_PRESETS[presetUpper];
    busyWindows =
      input.busyWindows !== undefined
        ? normalizeWindowsList(input.busyWindows)
        : [...def.busyWindows];
    breakWindows =
      input.breakWindows !== undefined
        ? normalizeWindowsList(input.breakWindows)
        : [...def.breakWindows];
  }

  const overrideMode: OwnerOverrideMode =
    input.overrideMode && VALID_OVERRIDE_MODES.has(input.overrideMode)
      ? input.overrideMode
      : prevHydrated?.overrideMode ?? 'AUTO';

  const updatedAt = (input.now ?? new Date()).toISOString();
  const saved = store.upsertScheduleRow({
    dateIst,
    preset: presetUpper,
    busyWindows,
    breakWindows,
    overrideMode,
    nightlyPromptSentAt:
      input.nightlyPromptSentAt !== undefined
        ? input.nightlyPromptSentAt
        : prevHydrated?.nightlyPromptSentAt ?? null,
    updatedAt,
  });

  return hydrateScheduleRow(
    saved ?? {
      dateIst,
      preset: presetUpper,
      busyWindows,
      breakWindows,
      overrideMode,
      nightlyPromptSentAt: input.nightlyPromptSentAt ?? prevHydrated?.nightlyPromptSentAt ?? null,
      updatedAt,
    },
    true,
  );
}

export function setOwnerOverrideMode(
  db: unknown,
  mode: OwnerOverrideMode,
  now: Date = new Date(),
): OwnerDailySchedule {
  if (!VALID_OVERRIDE_MODES.has(mode)) {
    throw new Error(`Invalid override mode "${mode}". Expected AUTO, FORCE_BUSY, or FORCE_FREE.`);
  }
  const ist = getIstTimeInfo(now);
  const current = getOwnerDailySchedule(db, ist.dateIst);
  return setOwnerDailySchedule(db, {
    dateIst: ist.dateIst,
    preset: current.preset,
    busyWindows: current.busyWindows,
    breakWindows: current.breakWindows,
    overrideMode: mode,
    nightlyPromptSentAt: current.nightlyPromptSentAt,
    now,
  });
}

export function evaluateOwnerAvailability(
  db: unknown,
  now: Date = new Date(),
): OwnerAvailabilityEvaluation {
  const ist = getIstTimeInfo(now);
  const sched = getOwnerDailySchedule(db, ist.dateIst);
  const sleepQuietActive =
    ist.minutesOfDay >= SLEEP_QUIET_START_MIN || ist.minutesOfDay < SLEEP_QUIET_END_MIN;

  const base = {
    dateIst: ist.dateIst,
    tomorrowDateIst: ist.tomorrowDateIst,
    preset: sched.preset,
    overrideMode: sched.overrideMode,
    hhmm: ist.hhmm,
    minutesOfDay: ist.minutesOfDay,
    busyWindows: [...sched.busyWindows],
    breakWindows: [...sched.breakWindows],
    sleepQuietActive,
  };

  if (sched.overrideMode === 'FORCE_BUSY') {
    return {
      ...base,
      status: 'BUSY_QUIET',
      nextFreeHint: 'Manual /busy override active — send /free when available',
    };
  }

  if (sched.overrideMode === 'FORCE_FREE') {
    return {
      ...base,
      status: 'ACTIVE',
      nextFreeHint: 'Available now (manual /free override active)',
    };
  }

  const activeBreak = findContainingWindow(ist.minutesOfDay, sched.breakWindows);
  if (activeBreak) {
    return {
      ...base,
      status: 'BREAK_DIGEST',
      nextFreeHint: `Break digest window (${activeBreak.window} IST)`,
    };
  }

  const activeBusy = findContainingWindow(ist.minutesOfDay, sched.busyWindows);
  if (activeBusy) {
    const endHhmm = formatMinutesToHhmm(activeBusy.endMin);
    return {
      ...base,
      status: 'BUSY_QUIET',
      nextFreeHint: `Busy (${activeBusy.window} IST) — next break/free at ${endHhmm} IST`,
    };
  }

  if (sleepQuietActive) {
    return {
      ...base,
      status: 'BUSY_QUIET',
      nextFreeHint: 'Quiet sleep hours (23:00–07:00 IST) — next free at 07:00 IST',
    };
  }

  return {
    ...base,
    status: 'ACTIVE',
    nextFreeHint: 'Available now for instant Telegram alerts',
  };
}

// ============================================================================
// Quiet-Hours Alert Queue & Idempotent Break Digest Flusher
// ============================================================================

export function listPendingOwnerNotifications(db: unknown): QueuedOwnerNotification[] {
  const store = resolveScheduleStore(db);
  return store.listUndeliveredNotifications();
}

export async function enqueueOrDispatchOwnerAlert(
  db: unknown,
  input: OwnerAlertDispatchInput,
): Promise<OwnerAlertDispatchResult> {
  const now = input.now ?? new Date();
  const urgency: OwnerAlertUrgency = input.urgency ?? 'NORMAL';
  const availability = evaluateOwnerAvailability(db, now);
  const category = String(input.category || 'GENERAL').trim().toUpperCase();
  const dealId = input.dealId ? String(input.dealId).trim() : null;
  const cleanSummary = scrubSensitiveText(input.summary);
  const cleanPayload = scrubSensitivePayload(input.payload);
  const dealSuffix = dealId ? ` (${dealId})` : '';
  const alertText =
    urgency === 'EMERGENCY'
      ? `🚨 [EMERGENCY · ${category}]${dealSuffix}\n${cleanSummary}`
      : `🔔 [${category}]${dealSuffix}\n${cleanSummary}`;

  // EMERGENCY always bypasses quiet hours; ACTIVE and BREAK_DIGEST dispatch immediately.
  if (urgency === 'EMERGENCY' || availability.status !== 'BUSY_QUIET') {
    let sent = false;
    if (typeof input.sendFn === 'function') {
      const res = await input.sendFn({
        text: alertText,
        category,
        dealId,
        urgency,
        payload: cleanPayload,
        availability,
      });
      sent = res && typeof res === 'object' && 'ok' in res ? Boolean(res.ok) : true;
    }
    return {
      queued: false,
      sent,
      bypassedQuietHours: urgency === 'EMERGENCY' && availability.status === 'BUSY_QUIET',
      notificationId: null,
      status: availability.status,
      availability,
      text: alertText,
    };
  }

  // Owner is BUSY_QUIET and urgency is NORMAL -> store silently for next Break/Free digest
  const store = resolveScheduleStore(db);
  const notificationId = generateId('qnotif');
  store.enqueueNotificationRow({
    id: notificationId,
    createdAt: now.toISOString(),
    category,
    dealId,
    summary: cleanSummary,
    payload: cleanPayload,
    deliveredAt: null,
  });

  return {
    queued: true,
    sent: false,
    bypassedQuietHours: false,
    notificationId,
    status: availability.status,
    availability,
    text: alertText,
  };
}

export async function flushOwnerDigestIfDue(
  db: unknown,
  options: {
    now?: Date;
    force?: boolean;
    sendFn?: (
      digest: {
        text: string;
        count: number;
        ids: string[];
        items: QueuedOwnerNotification[];
        availability: OwnerAvailabilityEvaluation;
      },
    ) => Promise<{ ok?: boolean } | void> | { ok?: boolean } | void;
  } = {},
): Promise<OwnerDigestFlushResult> {
  const now = options.now ?? new Date();
  const availability = evaluateOwnerAvailability(db, now);

  if (!options.force && availability.status === 'BUSY_QUIET') {
    return {
      flushed: false,
      count: 0,
      markedDelivered: 0,
      reason: 'OWNER_BUSY_QUIET',
      status: availability.status,
      ids: [],
      text: null,
    };
  }

  const store = resolveScheduleStore(db);
  const items = store.listUndeliveredNotifications();
  if (items.length === 0) {
    return {
      flushed: false,
      count: 0,
      markedDelivered: 0,
      reason: 'NO_QUEUED_ALERTS',
      status: availability.status,
      ids: [],
      text: null,
    };
  }

  // Group counts by category for compact executive summary header
  const countsByCategory = new Map<string, number>();
  for (const item of items) {
    const cat = String(item.category || 'GENERAL').toUpperCase();
    countsByCategory.set(cat, (countsByCategory.get(cat) ?? 0) + 1);
  }
  const categoryLine = [...countsByCategory.entries()]
    .map(([cat, count]) => `${cat}: ${count}`)
    .join(' | ');

  const windowHeading =
    availability.status === 'BREAK_DIGEST'
      ? `☕ Break Digest (${availability.hhmm} IST)`
      : `📋 Quiet-Hours Digest (${availability.hhmm} IST)`;

  const bulletLines = items.slice(0, 20).map((item, idx) => {
    const dealTag = item.dealId ? ` [${item.dealId}]` : '';
    return `${idx + 1}. [${item.category}]${dealTag} ${scrubSensitiveText(item.summary)}`;
  });
  if (items.length > 20) {
    bulletLines.push(`… +${items.length - 20} more queued updates`);
  }

  const digestText = [
    `${windowHeading} — ${items.length} Queued Update${items.length === 1 ? '' : 's'}`,
    `Summary: ${categoryLine}`,
    '',
    ...bulletLines,
    '',
    'Commands: /deals · /approvals · /schedule · /busy · /free',
  ].join('\n');

  const ids = items.map((i) => i.id);

  if (typeof options.sendFn === 'function') {
    try {
      const sendRes = await options.sendFn({
        text: digestText,
        count: items.length,
        ids,
        items,
        availability,
      });
      if (sendRes && typeof sendRes === 'object' && 'ok' in sendRes && !sendRes.ok) {
        return {
          flushed: false,
          count: items.length,
          markedDelivered: 0,
          reason: 'SEND_FAILED',
          status: availability.status,
          ids,
          text: digestText,
        };
      }
    } catch {
      return {
        flushed: false,
        count: items.length,
        markedDelivered: 0,
        reason: 'SEND_FAILED',
        status: availability.status,
        ids,
        text: digestText,
      };
    }
  }

  const markedDelivered = store.markNotificationsDelivered(ids, now.toISOString());

  return {
    flushed: true,
    count: items.length,
    markedDelivered,
    reason: 'FLUSHED',
    status: availability.status,
    ids,
    text: digestText,
  };
}

// ============================================================================
// Nightly Tomorrow-Schedule 1-Click Check-In (21:30–22:30 IST)
// ============================================================================

export function buildNightlyScheduleTelegramCard(
  tomorrowDateIst: string,
): NightlyScheduleCard {
  const dow = getDayOfWeekForDateIst(tomorrowDateIst);
  const dayLabel = DAY_NAMES[dow];
  const defaultHint =
    dow === 0
      ? 'Default if ignored: Holiday / Full Day Free (Sunday)'
      : 'Default if ignored: Normal College (10:00–17:30, Break 13:00–13:30)';

  const text = [
    `🌙 Tomorrow's Routine Check-In (${tomorrowDateIst}, ${dayLabel})`,
    '',
    'Pick tomorrow’s schedule in 1 tap so CorpOS respects your quiet hours and bundles break digests automatically:',
    `• ${defaultHint}`,
    '• Emergency alerts (Kill Switch / Critical Error) always reach you immediately.',
  ].join('\n');

  const reply_markup: TelegramInlineKeyboardMarkup = {
    inline_keyboard: [
      [
        {
          text: '🎓 Normal College (10:00–17:30, Break 13:00–13:30)',
          callback_data: `sched_set:${tomorrowDateIst}:NORMAL_COLLEGE`,
        },
      ],
      [
        {
          text: '🎉 Holiday / Full Day Free',
          callback_data: `sched_set:${tomorrowDateIst}:HOLIDAY_FREE`,
        },
      ],
      [
        {
          text: '⏱️ Half Day (10:00–13:30)',
          callback_data: `sched_set:${tomorrowDateIst}:HALF_DAY`,
        },
      ],
      [
        {
          text: '✏️ Custom Time',
          callback_data: `sched_custom_help:${tomorrowDateIst}`,
        },
      ],
    ],
  };

  return { tomorrowDateIst, text, reply_markup };
}

export async function maybeSendNightlySchedulePrompt(
  db: unknown,
  options: {
    now?: Date;
    env?: Record<string, string | undefined>;
    sendFn?: (
      card: NightlyScheduleCard,
    ) => Promise<{ ok?: boolean } | void> | { ok?: boolean } | void;
  } = {},
): Promise<NightlySchedulePromptResult> {
  const now = options.now ?? new Date();
  const env = options.env ?? (typeof process !== 'undefined' ? process.env : {});
  const ist = getIstTimeInfo(now);

  if (String(env.CORPOS_CLOUD_EPHEMERAL || '').trim() === '1') {
    return {
      sent: false,
      reason: 'EPHEMERAL_CLOUD_RUNNER',
      tomorrowDateIst: ist.tomorrowDateIst,
      card: null,
    };
  }

  if (
    ist.minutesOfDay < NIGHTLY_PROMPT_START_MIN ||
    ist.minutesOfDay > NIGHTLY_PROMPT_END_MIN
  ) {
    return {
      sent: false,
      reason: 'OUTSIDE_NIGHTLY_WINDOW',
      tomorrowDateIst: ist.tomorrowDateIst,
      card: null,
    };
  }

  const tomorrowSched = getOwnerDailySchedule(db, ist.tomorrowDateIst);
  if (tomorrowSched.nightlyPromptSentAt) {
    return {
      sent: false,
      reason: 'ALREADY_SENT',
      tomorrowDateIst: ist.tomorrowDateIst,
      card: null,
    };
  }

  const card = buildNightlyScheduleTelegramCard(ist.tomorrowDateIst);

  if (typeof options.sendFn === 'function') {
    try {
      const sendRes = await options.sendFn(card);
      if (sendRes && typeof sendRes === 'object' && 'ok' in sendRes && !sendRes.ok) {
        return {
          sent: false,
          reason: 'SEND_FAILED',
          tomorrowDateIst: ist.tomorrowDateIst,
          card,
        };
      }
    } catch {
      return {
        sent: false,
        reason: 'SEND_FAILED',
        tomorrowDateIst: ist.tomorrowDateIst,
        card,
      };
    }
  }

  // Persist nightly_prompt_sent_at on tomorrow's schedule row idempotently
  setOwnerDailySchedule(db, {
    dateIst: ist.tomorrowDateIst,
    preset: tomorrowSched.preset,
    busyWindows: tomorrowSched.busyWindows,
    breakWindows: tomorrowSched.breakWindows,
    overrideMode: tomorrowSched.overrideMode,
    nightlyPromptSentAt: now.toISOString(),
    now,
  });

  return {
    sent: true,
    reason: 'SENT',
    tomorrowDateIst: ist.tomorrowDateIst,
    card,
  };
}

// ============================================================================
// Telegram Command Parsers & Status Card Formatters
// ============================================================================

/**
 * Parses `/schedule set [tomorrow|today|YYYY-MM-DD] <HH:MM-HH:MM>[,...] [break <HH:MM-HH:MM>[,...]]`
 */
export function parseTelegramScheduleSetCommand(
  rawText: string,
  now: Date = new Date(),
): ParsedCustomScheduleCommand {
  const tokens = rawText.trim().split(/\s+/).filter(Boolean);
  let idx = 0;
  if (tokens[idx]?.toLowerCase() === '/schedule') idx += 1;
  if (tokens[idx]?.toLowerCase() === 'set') idx += 1;

  if (idx >= tokens.length) {
    return {
      ok: false,
      error:
        'Usage: /schedule set [tomorrow|today|YYYY-MM-DD] <HH:MM-HH:MM> [break <HH:MM-HH:MM>]',
    };
  }

  let dateToken: string | undefined;
  const firstArg = tokens[idx];
  if (
    firstArg &&
    (/^(today|tomorrow|tmrw)$/i.test(firstArg) || /^\d{4}-\d{2}-\d{2}$/.test(firstArg))
  ) {
    dateToken = firstArg;
    idx += 1;
  }

  let dateIst: string;
  try {
    dateIst = resolveTargetDateIst(dateToken ?? 'today', now);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  const remaining = tokens.slice(idx);
  if (remaining.length === 0) {
    return {
      ok: false,
      error:
        'Please specify busy window(s). Example: /schedule set tomorrow 11:00-16:00 break 13:00-13:30',
    };
  }

  const breakKeywordIdx = remaining.findIndex((t) => t.toLowerCase() === 'break');
  const busyTokens =
    breakKeywordIdx >= 0 ? remaining.slice(0, breakKeywordIdx) : remaining;
  const breakTokens =
    breakKeywordIdx >= 0 ? remaining.slice(breakKeywordIdx + 1) : [];

  try {
    const busyWindows = normalizeWindowsList(busyTokens.join(','));
    const breakWindows = normalizeWindowsList(breakTokens.join(','));
    if (busyWindows.length === 0 && breakWindows.length === 0) {
      return {
        ok: false,
        error:
          'At least one valid HH:MM-HH:MM window is required. Example: /schedule set tomorrow 11:00-16:00 break 13:00-13:30',
      };
    }
    return { ok: true, dateIst, busyWindows, breakWindows };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function formatOwnerScheduleStatusCard(
  db: unknown,
  now: Date = new Date(),
): {
  text: string;
  replyMarkup: TelegramInlineKeyboardMarkup;
  availability: OwnerAvailabilityEvaluation;
  todaySchedule: OwnerDailySchedule;
  tomorrowSchedule: OwnerDailySchedule;
  queuedCount: number;
} {
  const ist = getIstTimeInfo(now);
  const availability = evaluateOwnerAvailability(db, now);
  const todaySchedule = getOwnerDailySchedule(db, ist.dateIst);
  const tomorrowSchedule = getOwnerDailySchedule(db, ist.tomorrowDateIst);
  const queuedCount = listPendingOwnerNotifications(db).length;

  const statusEmoji =
    availability.status === 'ACTIVE'
      ? '🟢 ACTIVE'
      : availability.status === 'BREAK_DIGEST'
        ? '☕ BREAK_DIGEST'
        : '🔕 BUSY_QUIET';

  const busyStr =
    todaySchedule.busyWindows.length > 0
      ? todaySchedule.busyWindows.join(', ')
      : 'None (Full Day Free)';
  const breakStr =
    todaySchedule.breakWindows.length > 0
      ? todaySchedule.breakWindows.join(', ')
      : 'None';

  const text = [
    `🗓️ Owner Routine & Quiet Hours (${ist.dateIst} ${ist.dayName}, ${ist.hhmm} IST)`,
    `• Status: ${statusEmoji} (${availability.overrideMode})`,
    `• Today's Preset: ${todaySchedule.preset}`,
    `• Busy Windows: ${busyStr}`,
    `• Break Windows: ${breakStr}`,
    `• Sleep Quiet: 23:00–07:00 IST`,
    `• Queued Digest Alerts: ${queuedCount}`,
    `• Hint: ${availability.nextFreeHint}`,
    '',
    `🌙 Tomorrow (${ist.tomorrowDateIst}): ${tomorrowSchedule.preset}${
      tomorrowSchedule.busyWindows.length > 0
        ? ` (${tomorrowSchedule.busyWindows.join(', ')})`
        : ' (Free)'
    }`,
    '',
    'Quick Overrides: /busy · /free · /schedule set tomorrow 11:00-16:00 break 13:00-13:30',
  ].join('\n');

  const tomorrowCard = buildNightlyScheduleTelegramCard(ist.tomorrowDateIst);

  return {
    text,
    replyMarkup: tomorrowCard.reply_markup,
    availability,
    todaySchedule,
    tomorrowSchedule,
    queuedCount,
  };
}
