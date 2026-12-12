/**
 * CorpOS v4.6.0 Unified Zero-Bash Agency Runner (`src/agency/runAgency.ts`).
 *
 * Powers `node cli.mjs run-agency [--once]`:
 *   1. Drains buffered Cloudflare Worker D1 events (when `CORPOS_EDGE_URL` + `CORPOS_EDGE_SECRET` are set)
 *   2. Runs Vikrant (`ops-telegram-router`) Telegram long-polling (`getUpdates?timeout=25`)
 *   3. Runs periodic maintenance every 5 minutes (and always on `--once` / first cycle):
 *        - Gmail reply sync (`syncGmailReplies` with Aryan #38 auto-refresh)
 *        - Kabir 3-Touch Follow-Up Due check (`dispatchFollowupsDueAlerts`)
 *        - Sameer + Nikhil + Devika Self-Healing Ops (`runSelfHealingCycle`)
 *   4. Shuts down cleanly on `AbortSignal` (`SIGINT` / `SIGTERM`) with zero orphaned timers.
 */

import { dispatchFollowupsDueAlerts } from '../business/agencyPipeline.ts';
import type { BlackboardMeetingEngine } from '../core/meetings.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import {
  collectAuthSystemHealth,
  runSelfHealingCycle,
  type AuthSystemHealthReport,
  type SelfHealingReport,
} from '../core/selfHealing.ts';
import {
  flushOwnerDigestIfDue,
  maybeSendNightlySchedulePrompt,
} from '../core/ownerSchedule.ts';
import {
  drainEdgeEvents,
  getEdgeDrainConfig,
  type EdgeDrainReport,
} from '../integrations/edgeDrainClient.ts';
import { hasGmailAuthConfig } from '../integrations/gmailClient.ts';
import {
  watchTelegramLoop,
  type TelegramCommandOutcome,
  type WatchTelegramLoopResult,
} from '../integrations/telegramBot.ts';
import type {
  AcademyRotationRunResult,
  GmailReplySyncReport,
} from '../core/types.ts';
import { runScheduledAcademyTrainingIfDue } from './academySchedule.ts';
import { syncGmailReplies } from './gmailSync.ts';
import type { AcademySourceOverrideInput } from './trainingAcademy.ts';

export interface RunAgencyOptions {
  /** Execute a single unified cycle and exit cleanly (great for cron & hermetic tests). */
  once?: boolean;
  /** Optional upper bound on loop cycles. */
  maxCycles?: number;
  /** Telegram long-poll timeout in seconds during continuous mode (default 25; 0 when --once). */
  pollTimeoutSec?: number;
  /** Interval between periodic Gmail sync + Follow-Up Due + Self-Heal runs in ms (default 5 min). */
  maintenanceIntervalMs?: number;
  /** Delay between continuous loop iterations when Telegram is not long-polling (default 2000ms). */
  idleDelayMs?: number;
  /** Optional stall threshold passed to `runSelfHealingCycle`. */
  stallThresholdMs?: number;
  /** Optional max retries passed to `runSelfHealingCycle`. */
  maxRetries?: number;
  /** Optional AbortSignal for clean SIGINT/SIGTERM shutdown. */
  signal?: AbortSignal;
  /** Optional environment map override. */
  env?: Record<string, string | undefined>;
  /** Optional fetch implementation for hermetic testing. */
  fetchImpl?: typeof fetch;
  /** Optional clock override for deterministic tests. */
  now?: Date;
  /** Optional hermetic Academy training sources override for tests. */
  academySourcesOverride?: AcademySourceOverrideInput[];
  /** Skip scheduled Academy training (also auto-enabled when CORPOS_CLOUD_EPHEMERAL === '1'). */
  skipAcademy?: boolean;
  /** Optional per-cycle progress hook. */
  onCycleComplete?: (cycle: RunAgencyCycleResult) => void;
  /** Optional Telegram update hook. */
  onTelegramUpdate?: (outcome: TelegramCommandOutcome) => void;
}

export interface RunAgencyCycleResult {
  cycleNumber: number;
  ranAt: string;
  haltedByKillSwitch: boolean;
  edgeDrain: EdgeDrainReport | null;
  telegramPoll: WatchTelegramLoopResult | null;
  maintenanceRan: boolean;
  gmailAuthHealth?: AuthSystemHealthReport | null;
  gmailSync: GmailReplySyncReport | null;
  followupsDueCount: number;
  followupsTelegramSent: number;
  selfHeal: SelfHealingReport | null;
  academyTrained: 0 | 1;
  academyResult: AcademyRotationRunResult | null;
  academySkippedReason?: 'EPHEMERAL_CLOUD_RUNNER' | 'SKIPPED_BY_FLAG' | null;
  ownerDigestFlushed?: number;
  nightlySchedulePromptSent?: boolean;
  errors: string[];
}

export interface RunAgencyLoopResult {
  ok: boolean;
  cycles: RunAgencyCycleResult[];
  stoppedReason: 'ONCE' | 'MAX_CYCLES' | 'ABORTED';
  totalEdgeProcessed: number;
  totalTelegramProcessed: number;
  totalGmailRepliesProcessed: number;
  totalFollowupsAlerted: number;
  totalDealsRecovered: number;
  totalAcademyTrained: number;
  errors: string[];
}

function resolveEnv(
  override?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  if (override) return override;
  if (typeof process !== 'undefined' && process.env) {
    return process.env as Record<string, string | undefined>;
  }
  return {};
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Executes one complete agency operations cycle:
 * Edge D1 drain -> Vikrant Telegram poll -> Gmail reply sync + Kabir Follow-Ups Due + Self-Healing Ops.
 */
export async function runAgencyOnce(
  orchestrator: CorpOSOrchestrator,
  meetings: BlackboardMeetingEngine,
  options: RunAgencyOptions & { cycleNumber?: number; runMaintenance?: boolean } = {},
): Promise<RunAgencyCycleResult> {
  const env = resolveEnv(options.env);
  const fetchImpl = options.fetchImpl;
  const nowDate = options.now ?? new Date();
  const ranAt = nowDate.toISOString();
  const cycleNumber = options.cycleNumber ?? 1;
  const runMaintenance = options.runMaintenance ?? true;
  const errors: string[] = [];

  // Refresh state from SQLite on disk so deals discovered in another terminal are visible immediately
  orchestrator.reloadFromStorage();

  const haltedByKillSwitch = Boolean(orchestrator.getState().company.emergencyStopped);

  // 1. Drain Cloudflare Worker D1 queue if configured
  let edgeDrain: EdgeDrainReport | null = null;
  const offlineBlocked = env.CORPOS_OFFLINE_ONLY === '1' && !fetchImpl;
  const edgeCfg = getEdgeDrainConfig(env);
  if (!haltedByKillSwitch && edgeCfg.configured && !offlineBlocked) {
    try {
      edgeDrain = await drainEdgeEvents(orchestrator, meetings, {
        env,
        fetchImpl,
        now: nowDate,
      });
      if (edgeDrain.errors.length > 0) {
        errors.push(...edgeDrain.errors);
      }
    } catch (err) {
      errors.push(
        `Edge drain error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // 2. Vikrant Telegram long-poll (1 cycle) if configured
  let telegramPoll: WatchTelegramLoopResult | null = null;
  const hasTelegram = Boolean((env.CORPOS_TELEGRAM_BOT_TOKEN || '').trim());
  if (!options.signal?.aborted && hasTelegram && !offlineBlocked) {
    try {
      telegramPoll = await watchTelegramLoop(orchestrator, meetings, {
        once: true,
        timeoutSec: options.once ? 0 : (options.pollTimeoutSec ?? 25),
        env,
        fetchImpl,
        signal: options.signal,
        onUpdate: options.onTelegramUpdate,
      });
      if (telegramPoll.errors.length > 0) {
        errors.push(...telegramPoll.errors);
      }
    } catch (err) {
      errors.push(
        `Telegram poll error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // 3. Periodic Maintenance: Gmail OAuth Health + Gmail Sync + Kabir Follow-Ups Due + Self-Healing Ops + Academy IST Auto-Training
  let gmailAuthHealth: AuthSystemHealthReport | null = null;
  let gmailSync: GmailReplySyncReport | null = null;
  let followupsDueCount = 0;
  let followupsTelegramSent = 0;
  let selfHeal: SelfHealingReport | null = null;
  let academyTrained: 0 | 1 = 0;
  let academyResult: AcademyRotationRunResult | null = null;
  let academySkippedReason: 'EPHEMERAL_CLOUD_RUNNER' | 'SKIPPED_BY_FLAG' | null = null;
  let ownerDigestFlushed = 0;
  let nightlySchedulePromptSent = false;

  if (!options.signal?.aborted && runMaintenance) {
    try {
      gmailAuthHealth = await collectAuthSystemHealth(orchestrator, env);
    } catch (err) {
      errors.push(
        `Auth health check error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    if (!haltedByKillSwitch && hasGmailAuthConfig(env) && !offlineBlocked) {
      try {
        gmailSync = await syncGmailReplies(orchestrator, {
          env,
          fetchImpl,
          now: nowDate,
        });
        if (gmailSync.errors.length > 0) {
          errors.push(...gmailSync.errors);
        }
      } catch (err) {
        errors.push(
          `Gmail reply sync error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (!haltedByKillSwitch) {
      try {
        const fu = await dispatchFollowupsDueAlerts(orchestrator, {
          env,
          fetchImpl,
          now: nowDate,
        });
        followupsDueCount = fu.due.length;
        followupsTelegramSent = fu.telegramSentCount;
      } catch (err) {
        errors.push(
          `Follow-ups check error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    try {
      selfHeal = await runSelfHealingCycle(orchestrator, {
        env,
        now: nowDate,
        stallThresholdMs: options.stallThresholdMs,
        maxRetries: options.maxRetries,
      });
    } catch (err) {
      errors.push(
        `Self-healing error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const isEphemeralCloud = String(env.CORPOS_CLOUD_EPHEMERAL || '').trim() === '1';
    const shouldSkipAcademy = isEphemeralCloud || Boolean(options.skipAcademy);

    if (shouldSkipAcademy) {
      academyTrained = 0;
      academyResult = null;
      academySkippedReason = isEphemeralCloud ? 'EPHEMERAL_CLOUD_RUNNER' : 'SKIPPED_BY_FLAG';
    } else {
      try {
        academyResult = await runScheduledAcademyTrainingIfDue(orchestrator, {
          env,
          fetchImpl,
          now: nowDate,
          sourcesOverride: options.academySourcesOverride,
        });
        academyTrained = academyResult.ran ? 1 : 0;
      } catch (err) {
        errors.push(
          `Academy scheduled training error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    // Part 11: Owner Smart Routine — Break/Free Digest Flush & Nightly 21:30–22:30 IST Tomorrow Check-In
    if (!isEphemeralCloud) {
      const botToken = String(env.CORPOS_TELEGRAM_BOT_TOKEN || '').trim();
      const chatId = String(env.CORPOS_TELEGRAM_CHAT_ID || '').trim();
      const effectiveFetch = fetchImpl ?? fetch;
      const sendTelegramPayload =
        botToken && chatId && !offlineBlocked
          ? async (payload: { text: string; reply_markup?: unknown }) => {
              const res = await effectiveFetch(
                `https://api.telegram.org/bot${botToken}/sendMessage`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    chat_id: chatId,
                    text: payload.text,
                    disable_web_page_preview: true,
                    ...(payload.reply_markup ? { reply_markup: payload.reply_markup } : {}),
                  }),
                },
              );
              return { ok: res.ok };
            }
          : undefined;

      try {
        const digestRes = await flushOwnerDigestIfDue(orchestrator, {
          now: nowDate,
          sendFn: sendTelegramPayload
            ? ({ text }) => sendTelegramPayload({ text })
            : undefined,
        });
        ownerDigestFlushed = digestRes.flushed ? digestRes.count : 0;
      } catch (err) {
        errors.push(
          `Owner digest flush error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      try {
        const nightlyRes = await maybeSendNightlySchedulePrompt(orchestrator, {
          now: nowDate,
          env,
          sendFn: sendTelegramPayload
            ? (card) =>
                sendTelegramPayload({
                  text: card.text,
                  reply_markup: card.reply_markup,
                })
            : undefined,
        });
        nightlySchedulePromptSent = nightlyRes.sent;
      } catch (err) {
        errors.push(
          `Nightly schedule prompt error: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  const result: RunAgencyCycleResult = {
    cycleNumber,
    ranAt,
    haltedByKillSwitch,
    edgeDrain,
    telegramPoll,
    maintenanceRan: runMaintenance,
    gmailAuthHealth,
    gmailSync,
    followupsDueCount,
    followupsTelegramSent,
    selfHeal,
    academyTrained,
    academyResult,
    academySkippedReason,
    ownerDigestFlushed,
    nightlySchedulePromptSent,
    errors,
  };
  options.onCycleComplete?.(result);
  return result;
}

/**
 * Bounded single-cycle ₹0/month Cloud Pulse runner (`node cli.mjs cloud-pulse` / `run-agency --once`).
 * Always executes exactly 1 cycle and resolves cleanly with zero infinite polling loops.
 */
export async function runCloudPulse(
  orchestrator: CorpOSOrchestrator,
  meetings: BlackboardMeetingEngine,
  options: Omit<RunAgencyOptions, 'once' | 'maxCycles'> = {},
): Promise<RunAgencyLoopResult> {
  return runAgencyLoop(orchestrator, meetings, {
    ...options,
    once: true,
    maxCycles: 1,
    pollTimeoutSec: 0,
  });
}

/**
 * Unified zero-bash 24x7 agency runner loop (`node cli.mjs run-agency [--once]`).
 */
export async function runAgencyLoop(
  orchestrator: CorpOSOrchestrator,
  meetings: BlackboardMeetingEngine,
  options: RunAgencyOptions = {},
): Promise<RunAgencyLoopResult> {
  const once = Boolean(options.once);
  const maxCycles = once ? 1 : options.maxCycles;
  const maintenanceIntervalMs = Math.max(
    1_000,
    Math.floor(options.maintenanceIntervalMs ?? 5 * 60_000),
  );
  const idleDelayMs = Math.max(0, Math.floor(options.idleDelayMs ?? 2_000));
  const env = resolveEnv(options.env);
  const hasTelegram = Boolean((env.CORPOS_TELEGRAM_BOT_TOKEN || '').trim());

  const cycles: RunAgencyCycleResult[] = [];
  const allErrors: string[] = [];
  let lastMaintenanceMs = 0;
  let stoppedReason: RunAgencyLoopResult['stoppedReason'] = once
    ? 'ONCE'
    : 'ABORTED';

  while (!options.signal?.aborted) {
    if (maxCycles !== undefined && cycles.length >= maxCycles) {
      stoppedReason = once ? 'ONCE' : 'MAX_CYCLES';
      break;
    }

    const cycleNumber = cycles.length + 1;
    const currentNow = options.now ? options.now.getTime() : Date.now();
    const shouldRunMaintenance =
      cycleNumber === 1 || currentNow - lastMaintenanceMs >= maintenanceIntervalMs;
    if (shouldRunMaintenance) {
      lastMaintenanceMs = currentNow;
    }

    const cycleResult = await runAgencyOnce(orchestrator, meetings, {
      ...options,
      once,
      cycleNumber,
      runMaintenance: shouldRunMaintenance,
    });
    cycles.push(cycleResult);
    allErrors.push(...cycleResult.errors);

    if (once || (maxCycles !== undefined && cycles.length >= maxCycles)) {
      stoppedReason = once ? 'ONCE' : 'MAX_CYCLES';
      break;
    }

    // If Telegram long-polling wasn't active, pause cleanly so the loop doesn't hot-spin
    if (!hasTelegram || !cycleResult.telegramPoll?.ok) {
      await sleepWithAbort(idleDelayMs, options.signal);
    }
  }

  return {
    ok: allErrors.length === 0,
    cycles,
    stoppedReason,
    totalEdgeProcessed: cycles.reduce(
      (sum, c) => sum + (c.edgeDrain?.processedCount ?? 0),
      0,
    ),
    totalTelegramProcessed: cycles.reduce(
      (sum, c) => sum + (c.telegramPoll?.processed.length ?? 0),
      0,
    ),
    totalGmailRepliesProcessed: cycles.reduce(
      (sum, c) => sum + (c.gmailSync?.processed.length ?? 0),
      0,
    ),
    totalFollowupsAlerted: cycles.reduce(
      (sum, c) => sum + c.followupsDueCount,
      0,
    ),
    totalDealsRecovered: cycles.reduce(
      (sum, c) => sum + (c.selfHeal?.recoveredDeals.length ?? 0),
      0,
    ),
    totalAcademyTrained: cycles.reduce((sum, c) => sum + c.academyTrained, 0),
    errors: allErrors,
  };
}
