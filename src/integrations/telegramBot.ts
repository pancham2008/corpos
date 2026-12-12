/**
 * CorpOS v4.0.0-stage4a Telegram Owner Bot Controller.
 * - Zero-cost native `fetch()` ONLY (`https://api.telegram.org/bot<token>/...`)
 * - Reads CORPOS_TELEGRAM_BOT_TOKEN and CORPOS_TELEGRAM_CHAT_ID strictly from process.env
 *   (NEVER persisted to SQLite or Git)
 * - Strict Owner Chat-ID Lock: any incoming update with chat.id !== ownerChatId
 *   is immediately rejected and logged as SECURITY_DENY in audit_log
 * - Supported Owner commands: /status, /approvals, /approve <id>, /reject <id>, /tick, /kill, /resume
 * - Intelligent Alert Helper: sendOwnerAlert(severity, title, body)
 */

import {
  createEmptyClientBrief,
  formatClientBriefSummary,
} from '../agency/clientOnboarding.ts';
import { syncGmailReplies } from '../agency/gmailSync.ts';
import {
  buildBuildApprovalKeyboard,
  buildFollowupApprovalKeyboard,
  buildLeadApprovalKeyboard,
  buildNextActionKeyboardForDeal,
  buildObjectionApprovalKeyboard,
  buildOnboardingReceivedKeyboard,
  buildPaymentConfirmKeyboard,
  buildRevisionApproveKeyboard,
  buildRevisionFeedbackKeyboard,
  buildWorkReadyKeyboard,
  formatPipelineAnalyticsSummary,
  getPipelineAnalytics,
  handleOwnerDealAction,
} from '../business/agencyPipeline.ts';
import { nowIso } from '../core/crypto.ts';
import type { BlackboardMeetingEngine } from '../core/meetings.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import { runAutonomousTick } from '../core/scheduler.ts';
import { verifyAuditChain } from '../core/security.ts';
import {
  approveSopUpgrade,
  rejectSopUpgrade,
  rollbackSopUpgrade,
  runAcademyTrainingCycle,
} from '../agency/trainingAcademy.ts';
import {
  buildAcademyRunNextKeyboard,
  formatAcademyScheduleCard,
  getAcademyScheduleStatus,
  runNextAcademyRotation,
} from '../agency/academySchedule.ts';
import {
  collectAuthSystemHealth,
  formatAuthHealthReport,
  formatSelfHealingSummary,
  runSelfHealingCycle,
} from '../core/selfHealing.ts';
import {
  formatInr,
  formatPricingRateCard,
  getPricingService,
} from '../core/pricingCatalog.ts';
import { prepareOutreachForLeadOrDeal } from '../agency/omnichannelOutreach.ts';
import {
  flushOwnerDigestIfDue,
  formatOwnerScheduleStatusCard,
  parseTelegramScheduleSetCommand,
  SCHEDULE_PRESETS,
  setOwnerDailySchedule,
  setOwnerOverrideMode,
  type SchedulePreset,
} from '../core/ownerSchedule.ts';
import type {
  AgencyActionName,
  AgencyDealStatus,
  TelegramCallbackQuery,
  TelegramInlineKeyboardMarkup,
} from '../core/types.ts';

export {
  buildBuildApprovalKeyboard,
  buildFollowupApprovalKeyboard,
  buildLeadApprovalKeyboard,
  buildNextActionKeyboardForDeal,
  buildObjectionApprovalKeyboard,
  buildOnboardingReceivedKeyboard,
  buildPaymentConfirmKeyboard,
  buildRevisionApproveKeyboard,
  buildRevisionFeedbackKeyboard,
  buildWorkReadyKeyboard,
};

const DEAL_ACTION_LOCKS = new Map<string, Promise<unknown>>();

async function withDealLock<T>(dealId: string, fn: () => Promise<T>): Promise<T> {
  const prev = DEAL_ACTION_LOCKS.get(dealId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  DEAL_ACTION_LOCKS.set(dealId, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (DEAL_ACTION_LOCKS.get(dealId) === chained) {
      DEAL_ACTION_LOCKS.delete(dealId);
    }
  }
}

function getActionLabel(action: AgencyActionName): string {
  switch (action) {
    case 'lead_approve':
      return 'Send Outreach Email';
    case 'lead_reject':
      return 'Reject Lead';
    case 'onboarding_send':
      return 'Send Onboarding Questions';
    case 'build_approve':
      return 'Build Website';
    case 'work_approve':
      return 'Send Preview & Invoice';
    case 'pay_confirm':
      return 'Confirm Payment & Deliver';
    case 'pay_wait':
      return 'Hold Final Delivery';
    case 'revision_feedback_send':
      return 'Send Feedback Questions';
    case 'revision_approve':
      return 'Rebuild Revision';
    case 'followup_due':
    case 'followup_approve':
      return 'Send Follow-Up';
    case 'objection_send':
      return 'Send Objection Reply';
    default:
      return String(action);
  }
}

function getFinalStatusLabel(action: AgencyActionName, dealStatus: AgencyDealStatus): string {
  switch (action) {
    case 'lead_approve':
      return 'Outreach Sent';
    case 'lead_reject':
      return 'Rejected by Owner';
    case 'onboarding_send':
      return 'Onboarding Questions Sent';
    case 'build_approve':
      return 'Build Ready for Preview';
    case 'work_approve':
      return 'Preview & Invoice Sent';
    case 'pay_confirm':
      return 'Paid & Final Delivered';
    case 'pay_wait':
      return 'Holding Until Payment';
    case 'revision_feedback_send':
      return 'Feedback Questions Sent';
    case 'revision_approve':
      return 'Revision Built & Ready';
    case 'followup_approve':
    case 'followup_due':
      return 'Follow-Up Sent';
    case 'objection_send':
      return 'Objection Reply Sent';
    default:
      return dealStatus;
  }
}

function readRssMb(): string {
  try {
    if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
      return (process.memoryUsage().rss / (1024 * 1024)).toFixed(1);
    }
  } catch {
    // Browser-safe fallback
  }
  return '0.0';
}

export type TelegramAlertSeverity = 'INFO' | 'WARNING' | 'CRITICAL';

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    text?: string;
    chat: {
      id: number | string;
      username?: string;
      first_name?: string;
    };
    from?: {
      id: number | string;
      username?: string;
    };
  };
  callback_query?: TelegramCallbackQuery;
}

export interface TelegramRuntimeOptions {
  botToken?: string;
  ownerChatId?: string;
  fetchImpl?: typeof fetch;
  orchestrator?: CorpOSOrchestrator;
  env?: Record<string, string | undefined>;
  replyMarkup?: TelegramInlineKeyboardMarkup;
  now?: Date;
}

export interface TelegramCommandOutcome {
  accepted: boolean;
  command: string;
  replyText: string;
  sentToTelegram: boolean;
  securityDenied: boolean;
  updateId: number;
  callbackData?: string;
  dealId?: string;
  dealStatus?: AgencyDealStatus;
  replyMarkup?: TelegramInlineKeyboardMarkup;
  gmailSent?: boolean;
  gmailMessageId?: string | null;
}

function readEnv(
  key: string,
  envOverride?: Record<string, string | undefined>,
): string | undefined {
  if (envOverride) return envOverride[key];
  if (typeof process !== 'undefined' && process.env) {
    return process.env[key];
  }
  return undefined;
}

function resolveTelegramConfig(options: TelegramRuntimeOptions = {}): {
  botToken: string | null;
  ownerChatId: string | null;
  fetchImpl: typeof fetch;
} {
  const botToken =
    options.botToken?.trim() ||
    readEnv('CORPOS_TELEGRAM_BOT_TOKEN', options.env)?.trim() ||
    null;
  const ownerChatId =
    options.ownerChatId?.trim() ||
    readEnv('CORPOS_TELEGRAM_CHAT_ID', options.env)?.trim() ||
    null;
  return {
    botToken,
    ownerChatId,
    fetchImpl: options.fetchImpl ?? fetch,
  };
}

async function telegramApiCall<T = unknown>(
  botToken: string,
  method: string,
  body: Record<string, unknown> | undefined,
  fetchImpl: typeof fetch,
): Promise<{ ok: boolean; status: number; result?: T; description?: string }> {
  const url = `https://api.telegram.org/bot${botToken}/${method}`;
  const res = await fetchImpl(url, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let parsed: { ok?: boolean; result?: T; description?: string } = {};
  try {
    parsed = (await res.json()) as {
      ok?: boolean;
      result?: T;
      description?: string;
    };
  } catch {
    // Non-JSON response fallback
  }
  return {
    ok: res.ok && parsed.ok !== false,
    status: res.status,
    result: parsed.result,
    description: parsed.description ?? (res.ok ? undefined : `HTTP ${res.status}`),
  };
}

/**
 * Intelligent Alert Helper for critical security incidents, DLQ spikes, and approval requests.
 */
export async function sendOwnerAlert(
  severity: TelegramAlertSeverity,
  title: string,
  body: string,
  options: TelegramRuntimeOptions = {},
): Promise<{ sent: boolean; status?: number; error?: string }> {
  const { botToken, ownerChatId, fetchImpl } = resolveTelegramConfig(options);
  if (!botToken || !ownerChatId) {
    return {
      sent: false,
      error:
        'Missing CORPOS_TELEGRAM_BOT_TOKEN or CORPOS_TELEGRAM_CHAT_ID in process.env',
    };
  }

  const prefix =
    severity === 'CRITICAL'
      ? '[CRITICAL]'
      : severity === 'WARNING'
        ? '[WARNING]'
        : '[INFO]';
  const text = `${prefix} CorpOS — ${title}\n\n${body}`;

  try {
    const payload: Record<string, unknown> = {
      chat_id: ownerChatId,
      text,
      disable_web_page_preview: true,
    };
    if (options.replyMarkup) {
      payload.reply_markup = options.replyMarkup;
    }

    const resp = await telegramApiCall(
      botToken,
      'sendMessage',
      payload,
      fetchImpl,
    );

    if (options.orchestrator) {
      await options.orchestrator.appendAudit({
        actorId: 'telegram-bot',
        eventType: 'TELEGRAM_ALERT',
        targetId: `chat:${ownerChatId}`,
        outcome: resp.ok ? 'ALLOW' : 'DENY',
        details: `Telegram ${severity} alert "${title}" ${resp.ok ? 'delivered' : `failed (${resp.description ?? resp.status})`}.`,
      });
    }

    return resp.ok
      ? { sent: true, status: resp.status }
      : { sent: false, status: resp.status, error: resp.description ?? `HTTP ${resp.status}` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { sent: false, error: msg };
  }
}

/**
 * Sends a 1-Click Inline Keyboard Action Card strictly to CORPOS_TELEGRAM_CHAT_ID.
 */
export async function sendOwnerActionCard(
  title: string,
  body: string,
  replyMarkup: TelegramInlineKeyboardMarkup,
  options: TelegramRuntimeOptions = {},
): Promise<{ sent: boolean; status?: number; error?: string }> {
  return sendOwnerAlert('INFO', title, body, {
    ...options,
    replyMarkup,
  });
}

/**
 * Verifies Telegram Bot connectivity via non-destructive `getMe` and optionally sends a ping.
 */
export async function testTelegramBot(
  options: TelegramRuntimeOptions & { sendTestMessage?: boolean } = {},
): Promise<{
  ok: boolean;
  botUsername?: string;
  alertSent?: boolean;
  error?: string;
}> {
  const { botToken, ownerChatId, fetchImpl } = resolveTelegramConfig(options);
  if (!botToken || !ownerChatId) {
    return {
      ok: false,
      error:
        'Missing CORPOS_TELEGRAM_BOT_TOKEN or CORPOS_TELEGRAM_CHAT_ID in environment.',
    };
  }

  try {
    const me = await telegramApiCall<{ username?: string; first_name?: string }>(
      botToken,
      'getMe',
      undefined,
      fetchImpl,
    );
    if (!me.ok) {
      return { ok: false, error: me.description ?? `HTTP ${me.status}` };
    }

    let alertSent = false;
    if (options.sendTestMessage) {
      const alert = await sendOwnerAlert(
        'INFO',
        'Telegram Owner Bot Connected',
        'CorpOS v4.0.0-stage4a Owner Lock is active. Use /status, /approvals, /tick, /kill, or /resume.',
        options,
      );
      alertSent = alert.sent;
    }

    return {
      ok: true,
      botUsername: me.result?.username ?? me.result?.first_name ?? 'corpos_bot',
      alertSent,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Processes a single Telegram update with Strict Owner Chat-ID Lock.
 */
export async function handleTelegramUpdate(
  orchestrator: CorpOSOrchestrator,
  meetings: BlackboardMeetingEngine,
  update: TelegramUpdate,
  options: TelegramRuntimeOptions = {},
): Promise<TelegramCommandOutcome> {
  // Refresh latest SQLite state before handling any slash command or 1-click callback
  if (typeof orchestrator.reloadFromStorage === 'function') {
    orchestrator.reloadFromStorage();
  }

  const { botToken, ownerChatId, fetchImpl } = resolveTelegramConfig(options);

  if (!ownerChatId) {
    await orchestrator.appendAudit({
      actorId: 'telegram-bot',
      eventType: 'SECURITY_DENY',
      targetId: 'telegram_owner_bot',
      outcome: 'DENY',
      details: 'Rejected Telegram update because CORPOS_TELEGRAM_CHAT_ID is not configured.',
    });
    return {
      accepted: false,
      command:
        update.callback_query?.data ||
        (update.message?.text ?? '').trim() ||
        '(empty)',
      replyText: 'Owner chat lock not configured.',
      sentToTelegram: false,
      securityDenied: true,
      updateId: update.update_id,
    };
  }

  // Handle native Telegram 1-Click Inline Keyboard callback_query (Agent #35 Vikrant)
  if (update.callback_query) {
    const cb = update.callback_query;
    const cbChatId = cb.message?.chat?.id ?? cb.from?.id;
    const cbFromId = cb.from?.id;
    const callbackData = String(cb.data ?? '').trim();

    // STRICT OWNER CHAT-ID LOCK on callback_query (both chat.id and from.id)
    if (
      cbChatId === undefined ||
      String(cbChatId) !== String(ownerChatId) ||
      (cbFromId !== undefined && String(cbFromId) !== String(ownerChatId))
    ) {
      const foreignId = String(cbChatId ?? cbFromId ?? 'unknown');
      await orchestrator.appendAudit({
        actorId: 'ops-telegram-router',
        eventType: 'TELEGRAM_UNAUTHORIZED',
        targetId: 'telegram_callback_query',
        outcome: 'DENY',
        details: `Vikrant silently rejected unauthorized Telegram callback_query "${callbackData}" from foreign chat/user "${foreignId}".`,
      });
      await orchestrator.appendAudit({
        actorId: `telegram-foreign:${foreignId}`,
        eventType: 'SECURITY_DENY',
        targetId: 'telegram_callback_query',
        outcome: 'DENY',
        details: `Rejected unauthorized Telegram callback_query "${callbackData}" from foreign chat/user "${foreignId}" (expected owner chat_id).`,
      });
      return {
        accepted: false,
        command: callbackData || '(empty-callback)',
        callbackData,
        replyText: 'Unauthorized callback_query rejected.',
        sentToTelegram: false,
        securityDenied: true,
        updateId: update.update_id,
      };
    }

    // Cleanly handle already-locked noop buttons
    if (callbackData === 'noop') {
      if (botToken) {
        try {
          await telegramApiCall(
            botToken,
            'answerCallbackQuery',
            {
              callback_query_id: cb.id,
              text: 'Already completed',
            },
            fetchImpl,
          );
        } catch {
          // Ignore network errors on noop ack
        }
      }
      return {
        accepted: true,
        command: 'noop',
        callbackData: 'noop',
        replyText: 'Already completed',
        sentToTelegram: false,
        securityDenied: false,
        updateId: update.update_id,
      };
    }

    // Idempotency check in SQLite telegram_callbacks (prevents duplicate execution)
    const existingCb =
      typeof orchestrator.storage.getTelegramCallback === 'function'
        ? await orchestrator.storage.getTelegramCallback(cb.id)
        : null;
    if (existingCb) {
      if (botToken) {
        try {
          await telegramApiCall(
            botToken,
            'answerCallbackQuery',
            {
              callback_query_id: cb.id,
              text: 'Already processed',
            },
            fetchImpl,
          );
        } catch {
          // Ignore network errors on duplicate ack
        }
      }
      return {
        accepted: false,
        command: callbackData,
        callbackData,
        dealId: existingCb.dealId,
        replyText: 'Already processed',
        sentToTelegram: false,
        securityDenied: false,
        updateId: update.update_id,
      };
    }

    // Handle Part 11 Owner Schedule 1-Click Preset Callbacks (`sched_set:<YYYY-MM-DD>:<PRESET>`)
    const schedSetMatch = callbackData.match(
      /^sched_set:(\d{4}-\d{2}-\d{2}):(NORMAL_COLLEGE|HOLIDAY_FREE|HALF_DAY|CUSTOM)$/,
    );
    if (schedSetMatch) {
      const targetDateIst = schedSetMatch[1];
      const preset = schedSetMatch[2] as SchedulePreset;
      const nowDate = options.now ?? new Date();
      const hasMessageId = cb.message?.message_id !== undefined;

      const saved = setOwnerDailySchedule(orchestrator, {
        dateIst: targetDateIst,
        preset,
        now: nowDate,
      });

      const presetDef = SCHEDULE_PRESETS[saved.preset];
      const busyText =
        saved.busyWindows.length > 0 ? saved.busyWindows.join(', ') : 'None (Full Day Free)';
      const breakText =
        saved.breakWindows.length > 0 ? saved.breakWindows.join(', ') : 'None';
      const replyText = [
        `✅ Schedule Saved for ${saved.dateIst}`,
        `• Preset: ${presetDef.shortLabel} (${saved.preset})`,
        `• Busy Windows: ${busyText}`,
        `• Break Windows: ${breakText}`,
        'Use /schedule anytime to view or adjust, or /busy and /free for instant overrides.',
      ].join('\n');

      if (typeof orchestrator.storage.recordTelegramCallback === 'function') {
        await orchestrator.storage.recordTelegramCallback({
          callbackQueryId: cb.id,
          dealId: `schedule:${saved.dateIst}`,
          action: callbackData,
          status: 'COMPLETED',
          processedAt: nowDate.toISOString(),
        });
      }

      await orchestrator.appendAudit({
        actorId: `owner:telegram:${ownerChatId}`,
        eventType: 'TELEGRAM_CALLBACK',
        targetId: `schedule:${saved.dateIst}`,
        outcome: 'ALLOW',
        details: `Owner set schedule for ${saved.dateIst} -> ${saved.preset} (busy=${busyText}, break=${breakText}).`,
      });

      let sentToTelegram = false;
      if (botToken) {
        try {
          await telegramApiCall(
            botToken,
            'answerCallbackQuery',
            {
              callback_query_id: cb.id,
              text: `Saved ${presetDef.shortLabel} for ${saved.dateIst}`,
            },
            fetchImpl,
          );
        } catch {
          // Ignore callback ack failure
        }
        if (hasMessageId) {
          try {
            await telegramApiCall(
              botToken,
              'editMessageReplyMarkup',
              {
                chat_id: ownerChatId,
                message_id: cb.message!.message_id,
                reply_markup: {
                  inline_keyboard: [
                    [
                      {
                        text: `✅ Saved: ${presetDef.shortLabel} (${saved.dateIst})`,
                        callback_data: 'noop',
                      },
                    ],
                  ],
                },
              },
              fetchImpl,
            );
          } catch {
            // Ignore edit errors
          }
        }
        try {
          const sent = await telegramApiCall(
            botToken,
            'sendMessage',
            {
              chat_id: ownerChatId,
              text: replyText,
              disable_web_page_preview: true,
            },
            fetchImpl,
          );
          sentToTelegram = sent.ok;
        } catch {
          sentToTelegram = false;
        }
      }

      return {
        accepted: true,
        command: callbackData,
        callbackData,
        replyText,
        sentToTelegram,
        securityDenied: false,
        updateId: update.update_id,
      };
    }

    // Handle Part 11 Custom Schedule Help Callback (`sched_custom_help:<YYYY-MM-DD>`)
    const schedCustomMatch = callbackData.match(/^sched_custom_help:(\d{4}-\d{2}-\d{2})$/);
    if (schedCustomMatch) {
      const targetDateIst = schedCustomMatch[1];
      const nowDate = options.now ?? new Date();
      const replyText = [
        `✏️ Custom Schedule for ${targetDateIst}`,
        'Copy & reply with your custom busy/break timings (24h IST):',
        '',
        `/schedule set tomorrow 11:00-16:00 break 13:00-13:30`,
        `/schedule set ${targetDateIst} 09:30-12:30,14:00-17:00 break 12:30-13:30`,
      ].join('\n');

      if (typeof orchestrator.storage.recordTelegramCallback === 'function') {
        await orchestrator.storage.recordTelegramCallback({
          callbackQueryId: cb.id,
          dealId: `schedule:${targetDateIst}`,
          action: callbackData,
          status: 'COMPLETED',
          processedAt: nowDate.toISOString(),
        });
      }

      await orchestrator.appendAudit({
        actorId: `owner:telegram:${ownerChatId}`,
        eventType: 'TELEGRAM_CALLBACK',
        targetId: `schedule:${targetDateIst}`,
        outcome: 'ALLOW',
        details: `Sent custom schedule syntax guide for ${targetDateIst}.`,
      });

      let sentToTelegram = false;
      if (botToken) {
        try {
          await telegramApiCall(
            botToken,
            'answerCallbackQuery',
            {
              callback_query_id: cb.id,
              text: 'Sent custom /schedule set example',
            },
            fetchImpl,
          );
        } catch {
          // Ignore callback ack failure
        }
        try {
          const sent = await telegramApiCall(
            botToken,
            'sendMessage',
            {
              chat_id: ownerChatId,
              text: replyText,
              disable_web_page_preview: true,
            },
            fetchImpl,
          );
          sentToTelegram = sent.ok;
        } catch {
          sentToTelegram = false;
        }
      }

      return {
        accepted: true,
        command: callbackData,
        callbackData,
        replyText,
        sentToTelegram,
        securityDenied: false,
        updateId: update.update_id,
      };
    }

    // Handle CorpOS Training Academy 1-Click Rotation Trigger (`academy_run_next`)
    if (callbackData === 'academy_run_next') {
      const hasMessageId = cb.message?.message_id !== undefined;

      if (typeof orchestrator.storage.recordTelegramCallback === 'function') {
        await orchestrator.storage.recordTelegramCallback({
          callbackQueryId: cb.id,
          dealId: 'academy-rotation',
          action: 'academy_run_next',
          status: 'IN_PROGRESS',
          processedAt: nowIso(),
        });
      }

      if (botToken) {
        try {
          await telegramApiCall(
            botToken,
            'answerCallbackQuery',
            {
              callback_query_id: cb.id,
              text: 'Training next specialist in 38-agent rotation...',
            },
            fetchImpl,
          );
        } catch {
          // Continue executing rotation even if immediate ack fails
        }
        if (hasMessageId) {
          try {
            await telegramApiCall(
              botToken,
              'editMessageReplyMarkup',
              {
                chat_id: ownerChatId,
                message_id: cb.message!.message_id,
                reply_markup: {
                  inline_keyboard: [
                    [{ text: '⏳ Training Next Agent (In Progress)', callback_data: 'noop' }],
                  ],
                },
              },
              fetchImpl,
            );
          } catch {
            // Ignore edit errors
          }
        }
      }

      if (typeof orchestrator.reloadFromStorage === 'function') {
        orchestrator.reloadFromStorage();
      }

      const resolvedEnv =
        options.env ?? (typeof process !== 'undefined' ? process.env : {});
      const rotRes = await runNextAcademyRotation(orchestrator, {
        env: resolvedEnv,
        fetchImpl,
        skipAutoTelegramNotify: true,
      });

      const okOutcome = rotRes.ran && rotRes.ok;
      const replyText =
        rotRes.cycleResult?.summaryText ||
        `Training Academy rotation skipped (${rotRes.reason ?? 'UNKNOWN'}).`;
      const replyMarkup = okOutcome ? rotRes.cycleResult?.replyMarkup : undefined;

      if (typeof orchestrator.storage.recordTelegramCallback === 'function') {
        await orchestrator.storage.recordTelegramCallback({
          callbackQueryId: cb.id,
          dealId: rotRes.cycleResult?.proposal?.id ?? rotRes.trainedAgentId ?? 'academy-rotation',
          action: 'academy_run_next',
          status: okOutcome ? 'COMPLETED' : 'FAILED',
          processedAt: nowIso(),
        });
      }

      await orchestrator.appendAudit({
        actorId: `owner:telegram:${ownerChatId}`,
        eventType: 'TELEGRAM_CALLBACK',
        targetId: rotRes.trainedAgentId ?? 'academy-rotation',
        outcome: okOutcome ? 'ALLOW' : 'DENY',
        details: `Vikrant processed academy_run_next callback -> ran=${rotRes.ran} ok=${rotRes.ok} agent=${rotRes.trainedAgentId ?? 'none'} cursor=${rotRes.nextCursorIndex}/38.`,
      });

      let sentToTelegram = false;
      if (botToken) {
        if (hasMessageId) {
          try {
            const finalBtn = okOutcome
              ? `✅ Trained ${rotRes.trainedAgentName ?? rotRes.trainedAgentId}`
              : '❌ Failed — Retry Train Next Agent';
            await telegramApiCall(
              botToken,
              'editMessageReplyMarkup',
              {
                chat_id: ownerChatId,
                message_id: cb.message!.message_id,
                reply_markup: {
                  inline_keyboard: [
                    [
                      {
                        text: finalBtn,
                        callback_data: okOutcome ? 'noop' : 'academy_run_next',
                      },
                    ],
                  ],
                },
              },
              fetchImpl,
            );
          } catch {
            // Ignore markup edit failures
          }
        }
        try {
          const msgPayload: Record<string, unknown> = {
            chat_id: ownerChatId,
            text: replyText,
            disable_web_page_preview: true,
          };
          if (replyMarkup) {
            msgPayload.reply_markup = replyMarkup;
          }
          const sent = await telegramApiCall(botToken, 'sendMessage', msgPayload, fetchImpl);
          sentToTelegram = sent.ok;
        } catch {
          sentToTelegram = false;
        }
      }

      return {
        accepted: okOutcome,
        command: callbackData,
        callbackData,
        replyText,
        replyMarkup,
        sentToTelegram,
        securityDenied: false,
        updateId: update.update_id,
      };
    }

    // Handle CorpOS Training Academy 1-Click Callbacks (academy_approve:<id>, academy_reject:<id>, academy_rollback:<id>)
    const academyMatch = callbackData.match(
      /^(academy_approve|academy_reject|academy_rollback):([a-zA-Z0-9_-]+)$/,
    );
    if (academyMatch) {
      const academyAction = academyMatch[1] as
        | 'academy_approve'
        | 'academy_reject'
        | 'academy_rollback';
      const proposalId = academyMatch[2];
      const academyLabel =
        academyAction === 'academy_approve'
          ? 'Approve SOP Upgrade'
          : academyAction === 'academy_reject'
            ? 'Reject SOP Upgrade'
            : 'Rollback SOP';
      const hasMessageId = cb.message?.message_id !== undefined;

      if (typeof orchestrator.storage.recordTelegramCallback === 'function') {
        await orchestrator.storage.recordTelegramCallback({
          callbackQueryId: cb.id,
          dealId: proposalId,
          action: academyAction,
          status: 'IN_PROGRESS',
          processedAt: nowIso(),
        });
      }

      if (botToken) {
        try {
          await telegramApiCall(
            botToken,
            'answerCallbackQuery',
            {
              callback_query_id: cb.id,
              text: `Processing ${academyLabel}...`,
            },
            fetchImpl,
          );
        } catch {
          // Continue executing Academy action even if immediate ack fails
        }
        if (hasMessageId) {
          try {
            await telegramApiCall(
              botToken,
              'editMessageReplyMarkup',
              {
                chat_id: ownerChatId,
                message_id: cb.message!.message_id,
                reply_markup: {
                  inline_keyboard: [
                    [{ text: `⏳ ${academyLabel} (In Progress)`, callback_data: 'noop' }],
                  ],
                },
              },
              fetchImpl,
            );
          } catch {
            // Ignore edit errors
          }
        }
      }

      if (typeof orchestrator.reloadFromStorage === 'function') {
        orchestrator.reloadFromStorage();
      }

      const resolvedAcademyEnv =
        options.env ?? (typeof process !== 'undefined' ? process.env : {});
      const academyRes =
        academyAction === 'academy_approve'
          ? await approveSopUpgrade(orchestrator, proposalId, {
              env: resolvedAcademyEnv,
              fetchImpl,
              skipAutoTelegramNotify: true,
            })
          : academyAction === 'academy_reject'
            ? await rejectSopUpgrade(orchestrator, proposalId)
            : await rollbackSopUpgrade(orchestrator, proposalId);

      if (typeof orchestrator.storage.recordTelegramCallback === 'function') {
        await orchestrator.storage.recordTelegramCallback({
          callbackQueryId: cb.id,
          dealId: proposalId,
          action: academyAction,
          status: academyRes.ok ? 'COMPLETED' : 'FAILED',
          processedAt: nowIso(),
        });
      }

      await orchestrator.appendAudit({
        actorId: `owner:telegram:${ownerChatId}`,
        eventType: 'TELEGRAM_CALLBACK',
        targetId: proposalId,
        outcome: academyRes.ok ? 'ALLOW' : 'DENY',
        details: `Vikrant processed Training Academy callback ${callbackData} -> ok=${academyRes.ok} (${academyRes.proposal?.status ?? 'UNKNOWN'}).`,
      });

      let sentToTelegram = false;
      if (botToken) {
        if (hasMessageId) {
          try {
            const finalBtn = academyRes.ok
              ? academyAction === 'academy_approve'
                ? '✅ SOP Upgraded'
                : academyAction === 'academy_reject'
                  ? '❌ SOP Rejected'
                  : '↩️ SOP Rolled Back'
              : `❌ Failed — ${academyLabel}`;
            await telegramApiCall(
              botToken,
              'editMessageReplyMarkup',
              {
                chat_id: ownerChatId,
                message_id: cb.message!.message_id,
                reply_markup: {
                  inline_keyboard: [
                    [
                      {
                        text: finalBtn,
                        callback_data: academyRes.ok ? 'noop' : callbackData,
                      },
                    ],
                  ],
                },
              },
              fetchImpl,
            );
          } catch {
            // Ignore markup edit failures
          }
        }
        try {
          const msgPayload: Record<string, unknown> = {
            chat_id: ownerChatId,
            text: academyRes.message,
            disable_web_page_preview: true,
          };
          if (academyRes.replyMarkup) {
            msgPayload.reply_markup = academyRes.replyMarkup;
          }
          const sent = await telegramApiCall(
            botToken,
            'sendMessage',
            msgPayload,
            fetchImpl,
          );
          sentToTelegram = sent.ok;
        } catch {
          sentToTelegram = false;
        }
      }

      return {
        accepted: academyRes.ok,
        command: callbackData,
        callbackData,
        replyText: academyRes.message,
        replyMarkup: academyRes.replyMarkup,
        sentToTelegram,
        securityDenied: false,
        updateId: update.update_id,
      };
    }

    const priceCbMatch = callbackData.match(
      /^price_(approve|reject):([a-z0-9_]+):(\d+):([a-zA-Z0-9_-]+)$/,
    );
    if (priceCbMatch) {
      const priceDecision = priceCbMatch[1] as 'approve' | 'reject';
      const serviceId = priceCbMatch[2];
      const requestedInr = Number(priceCbMatch[3]);
      const dealRef = priceCbMatch[4];
      const svc = getPricingService(serviceId);
      const hasMessageId = cb.message?.message_id !== undefined;

      if (typeof orchestrator.storage.recordTelegramCallback === 'function') {
        await orchestrator.storage.recordTelegramCallback({
          callbackQueryId: cb.id,
          dealId: dealRef,
          action: `price_${priceDecision}`,
          status: 'COMPLETED',
          processedAt: nowIso(),
        });
      }

      if (botToken) {
        try {
          await telegramApiCall(
            botToken,
            'answerCallbackQuery',
            {
              callback_query_id: cb.id,
              text:
                priceDecision === 'approve'
                  ? `✅ Approved ₹${formatInr(requestedInr)}`
                  : '❌ Held at Hard Floor',
            },
            fetchImpl,
          );
          if (hasMessageId && cb.message) {
            await telegramApiCall(
              botToken,
              'editMessageReplyMarkup',
              {
                chat_id: cb.message.chat.id,
                message_id: cb.message.message_id,
                reply_markup: { inline_keyboard: [] },
              },
              fetchImpl,
            );
          }
        } catch {
          // Non-fatal
        }
      }

      const svcLabel = svc ? svc.serviceName : serviceId;
      const floorStr = svc ? `₹${formatInr(svc.hardFloorInr)}` : 'Hard Floor';
      const replyText =
        priceDecision === 'approve'
          ? `✅ Owner Approved Below-Floor Discount (${dealRef}): ${svcLabel} at ₹${formatInr(requestedInr)} INR.`
          : `❌ Below-Floor Discount Rejected (${dealRef}): Holding ${svcLabel} at ${floorStr} Hard Floor.`;

      await orchestrator.appendAudit({
        actorId: 'human-owner',
        eventType: 'TELEGRAM_CALLBACK',
        targetId: dealRef,
        outcome: priceDecision === 'approve' ? 'ALLOW' : 'DENY',
        details: replyText,
      });

      let sentToTelegram = false;
      if (botToken) {
        try {
          const sent = await telegramApiCall(
            botToken,
            'sendMessage',
            {
              chat_id: ownerChatId,
              text: replyText,
              disable_web_page_preview: true,
            },
            fetchImpl,
          );
          sentToTelegram = sent.ok;
        } catch {
          sentToTelegram = false;
        }
      }

      return {
        accepted: true,
        command: callbackData,
        callbackData,
        replyText,
        sentToTelegram,
        securityDenied: false,
        updateId: update.update_id,
      };
    }

    const match = callbackData.match(
      /^cb:(lead_approve|lead_reject|onboarding_send|build_approve|work_approve|pay_confirm|pay_wait|revision_feedback_send|revision_approve|followup_approve|objection_send):([a-zA-Z0-9_-]+)$/,
    );
    if (!match) {
      const replyText = `Unsupported callback payload: ${callbackData || '(empty)'}`;
      if (botToken) {
        try {
          await telegramApiCall(
            botToken,
            'answerCallbackQuery',
            {
              callback_query_id: cb.id,
              text: 'Unsupported action',
            },
            fetchImpl,
          );
        } catch {
          // Ignore network errors
        }
      }
      return {
        accepted: false,
        command: callbackData || '(invalid-callback)',
        callbackData,
        replyText,
        sentToTelegram: false,
        securityDenied: false,
        updateId: update.update_id,
      };
    }

    const action = match[1] as AgencyActionName;
    const dealId = match[2];
    const actionLabel = getActionLabel(action);
    const hasMessageId = cb.message?.message_id !== undefined;

    if (typeof orchestrator.storage.recordTelegramCallback === 'function') {
      await orchestrator.storage.recordTelegramCallback({
        callbackQueryId: cb.id,
        dealId,
        action,
        status: 'IN_PROGRESS',
        processedAt: nowIso(),
      });
    }

    // Immediate <500ms Telegram callback ack + anti-double-click inline keyboard lock BEFORE work
    if (botToken) {
      try {
        await telegramApiCall(
          botToken,
          'answerCallbackQuery',
          {
            callback_query_id: cb.id,
            text: `Processing ${actionLabel}...`,
          },
          fetchImpl,
        );
      } catch {
        // Continue executing pipeline action even if immediate ack fails
      }
      if (hasMessageId) {
        try {
          await telegramApiCall(
            botToken,
            'editMessageReplyMarkup',
            {
              chat_id: ownerChatId,
              message_id: cb.message!.message_id,
              reply_markup: {
                inline_keyboard: [
                  [{ text: `⏳ ${actionLabel} (In Progress)`, callback_data: 'noop' }],
                ],
              },
            },
            fetchImpl,
          );
        } catch {
          // Ignore edit errors (e.g. message not modified or mock fetch)
        }
      }
    }

    let actionRes;
    try {
      actionRes = await withDealLock(dealId, () => {
        if (typeof orchestrator.reloadFromStorage === 'function') {
          orchestrator.reloadFromStorage();
        }
        return handleOwnerDealAction(orchestrator, dealId, action, {
          env: options.env,
          fetchImpl,
          skipAutoTelegramNotify: true,
        });
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (typeof orchestrator.storage.recordTelegramCallback === 'function') {
        await orchestrator.storage.recordTelegramCallback({
          callbackQueryId: cb.id,
          dealId,
          action,
          status: 'FAILED',
          processedAt: nowIso(),
        });
      }
      if (botToken && hasMessageId) {
        try {
          await telegramApiCall(
            botToken,
            'editMessageReplyMarkup',
            {
              chat_id: ownerChatId,
              message_id: cb.message!.message_id,
              reply_markup: {
                inline_keyboard: [
                  [{ text: `❌ Failed — Retry ${actionLabel}`, callback_data: callbackData }],
                ],
              },
            },
            fetchImpl,
          );
        } catch {
          // Ignore edit errors
        }
      }
      return {
        accepted: false,
        command: callbackData,
        callbackData,
        dealId,
        replyText: errMsg,
        sentToTelegram: false,
        securityDenied: false,
        updateId: update.update_id,
      };
    }

    if (typeof orchestrator.storage.recordTelegramCallback === 'function') {
      await orchestrator.storage.recordTelegramCallback({
        callbackQueryId: cb.id,
        dealId,
        action,
        status: actionRes.ok ? 'COMPLETED' : 'FAILED',
        processedAt: nowIso(),
      });
    }

    const baseReply = actionRes.ownerPrompt || actionRes.message;
    const summaryExtras: string[] = [];
    if (actionRes.gmailSent && !baseReply.includes('Gmail')) {
      summaryExtras.push(`Gmail Sent: true (messageId: ${actionRes.gmailMessageId ?? 'ok'})`);
    }
    if (actionRes.invoice && !baseReply.includes(actionRes.invoice.invoiceId)) {
      summaryExtras.push(`Invoice: ${actionRes.invoice.invoiceId} (INR ${actionRes.invoice.amountInr})`);
    }
    if (!baseReply.includes(actionRes.deal.status)) {
      summaryExtras.push(`Deal Status: ${actionRes.deal.status}`);
    }
    const replyText =
      summaryExtras.length > 0 ? `${baseReply}\n${summaryExtras.join('\n')}` : baseReply;

    await orchestrator.appendAudit({
      actorId: `owner:telegram:${ownerChatId}`,
      eventType: 'TELEGRAM_CALLBACK',
      targetId: dealId,
      outcome: actionRes.ok ? 'ALLOW' : 'DENY',
      details: `Vikrant processed 1-click Telegram callback ${callbackData} -> deal status ${actionRes.deal.status} (gmailSent=${Boolean(actionRes.gmailSent)}, messageId=${actionRes.gmailMessageId ?? 'none'}).`,
    });

    let sentToTelegram = false;
    if (botToken) {
      if (hasMessageId) {
        try {
          const finalButtonText = actionRes.ok
            ? `✅ ${getFinalStatusLabel(action, actionRes.deal.status)}`
            : `❌ Failed — Retry ${actionLabel}`;
          const finalButtonData = actionRes.ok ? 'noop' : callbackData;
          await telegramApiCall(
            botToken,
            'editMessageReplyMarkup',
            {
              chat_id: ownerChatId,
              message_id: cb.message!.message_id,
              reply_markup: {
                inline_keyboard: [[{ text: finalButtonText, callback_data: finalButtonData }]],
              },
            },
            fetchImpl,
          );
        } catch {
          // Ignore markup edit failures
        }
      }
      try {
        const msgPayload: Record<string, unknown> = {
          chat_id: ownerChatId,
          text: replyText,
          disable_web_page_preview: true,
        };
        if (actionRes.replyMarkup) {
          msgPayload.reply_markup = actionRes.replyMarkup;
        }
        const sent = await telegramApiCall(
          botToken,
          'sendMessage',
          msgPayload,
          fetchImpl,
        );
        sentToTelegram = sent.ok;
      } catch {
        sentToTelegram = false;
      }
    }

    return {
      accepted: actionRes.ok,
      command: callbackData,
      callbackData,
      dealId,
      dealStatus: actionRes.deal.status,
      replyText,
      replyMarkup: actionRes.replyMarkup,
      sentToTelegram,
      securityDenied: Boolean(actionRes.securityDenied),
      gmailSent: actionRes.gmailSent,
      gmailMessageId: actionRes.gmailMessageId ?? null,
      updateId: update.update_id,
    };
  }

  const message = update.message;
  const rawText = (message?.text ?? '').trim();
  const incomingChatId = message?.chat?.id;

  // STRICT OWNER CHAT-ID LOCK (ASI03 / ASI09)
  if (
    incomingChatId === undefined ||
    String(incomingChatId) !== String(ownerChatId)
  ) {
    const foreignId = incomingChatId !== undefined ? String(incomingChatId) : 'unknown';
    await orchestrator.appendAudit({
      actorId: 'ops-telegram-router',
      eventType: 'TELEGRAM_UNAUTHORIZED',
      targetId: 'telegram_owner_bot',
      outcome: 'DENY',
      details: `Vikrant silently rejected unauthorized Telegram message from foreign chat_id="${foreignId}".`,
    });
    await orchestrator.appendAudit({
      actorId: `telegram-foreign:${foreignId}`,
      eventType: 'SECURITY_DENY',
      targetId: 'telegram_owner_bot',
      outcome: 'DENY',
      details: `Rejected unauthorized Telegram message from foreign chat_id="${foreignId}" (expected owner chat_id).`,
    });
    return {
      accepted: false,
      command: rawText || '(empty)',
      replyText: 'Unauthorized chat_id rejected.',
      sentToTelegram: false,
      securityDenied: true,
      updateId: update.update_id,
    };
  }

  const parts = rawText.split(/\s+/).filter(Boolean);
  const cmd = (parts[0] ?? '').toLowerCase().split('@')[0];
  const arg = parts[1] ?? '';

  let replyText = '';
  let commandReplyMarkup: TelegramInlineKeyboardMarkup | undefined;

  if (cmd === '/status') {
    const state = orchestrator.getState();
    const audit = await verifyAuditChain(state.auditLog);
    const activeAgents = state.agents.filter((a) => a.status === 'ACTIVE').length;
    const pendingApprovals = state.approvals.filter((a) => a.status === 'PENDING').length;
    const openDlq = state.deadLetterQueue.filter((d) => d.status === 'OPEN').length;
    const activeDeals = state.agencyDeals.filter(
      (d) =>
        d.status !== 'DELIVERED_AND_PAID' &&
        d.status !== 'HARD_OPT_OUT' &&
        d.status !== 'REJECTED_BY_OWNER',
    ).length;
    replyText = [
      `CorpOS Status (${state.company.companyName})`,
      `Autonomy: L${state.company.autonomyLevel} | Kill Switch: ${state.company.emergencyStopped ? 'ENGAGED' : 'OFF'}`,
      `Agents: ${activeAgents}/${state.agents.length} ACTIVE | Pending Approvals: ${pendingApprovals}`,
      `Active Deals: ${activeDeals}/${state.agencyDeals.length} | Memory RSS: ${readRssMb()} MB`,
      `Open DLQ: ${openDlq} | Audit Chain: ${audit.valid ? 'VALID' : 'BROKEN'} (${audit.checkedEntries} entries)`,
    ].join('\n');
  } else if (cmd === '/deals') {
    const deals = orchestrator.getState().agencyDeals.filter(
      (d) => d.status !== 'REJECTED_BY_OWNER' && d.status !== 'HARD_OPT_OUT',
    );
    if (deals.length === 0) {
      replyText = 'No active agency deals right now.';
    } else {
      const lines = [
        `Active Agency Deals (${deals.length}):`,
        ...deals.slice(0, 8).map(
          (d) =>
            `- ${d.dealId} | ${d.clientName} | ${d.status} | v${(d.revisionCount ?? 0) + 1} | onboarding=${d.onboardingStatus ?? 'NONE'} | INR ${d.amountInr}`,
        ),
      ];
      replyText = lines.join('\n');
      // Attach 1-Click inline buttons for the first actionable deal(s)
      const actionableRows: TelegramInlineKeyboardMarkup['inline_keyboard'] = [];
      for (const d of deals.slice(0, 3)) {
        const kb = buildNextActionKeyboardForDeal(d);
        if (kb && kb.inline_keyboard.length > 0) {
          for (const row of kb.inline_keyboard) {
            actionableRows.push(row);
          }
          if (actionableRows.length >= 3) break;
        }
      }
      if (actionableRows.length > 0) {
        commandReplyMarkup = { inline_keyboard: actionableRows.slice(0, 4) };
      }
    }
  } else if (cmd === '/sync') {
    const report = await syncGmailReplies(orchestrator, {
      env: options.env,
      fetchImpl,
    });
    if (report.skipped) {
      replyText =
        report.errors.length > 0
          ? `Gmail Sync Skipped: ${report.errors.join('; ')}`
          : 'Gmail Sync Skipped: CORPOS_GMAIL_TOKEN is not configured.';
    } else if (report.processed.length === 0) {
      replyText = `Gmail Sync Complete: Checked ${report.checkedDeals} deal(s), 0 new replies (skipped ${report.skippedDuplicates} duplicate(s)).`;
    } else {
      replyText = [
        `Gmail Sync Complete (${report.processed.length} new reply/replies):`,
        ...report.processed.map(
          (item) =>
            `- ${item.dealId} (${item.clientName}): ${item.intent} | ${item.previousStatus} -> ${item.newStatus} (msg=${item.gmailMessageId})`,
        ),
      ].join('\n');
      const firstUpdated = orchestrator
        .getState()
        .agencyDeals.find((d) => d.dealId === report.processed[0].dealId);
      if (firstUpdated) {
        commandReplyMarkup = buildNextActionKeyboardForDeal(firstUpdated);
      }
    }
  } else if (cmd === '/brief') {
    if (!arg) {
      replyText = 'Usage: /brief <deal_id>';
    } else {
      const deal = orchestrator.getState().agencyDeals.find((d) => d.dealId === arg);
      if (!deal) {
        replyText = `Deal not found: ${arg}`;
      } else {
        const brief =
          deal.clientBrief ??
          createEmptyClientBrief({
            businessName: deal.clientName,
            contactName: deal.contactName,
          });
        replyText = [
          formatClientBriefSummary(brief, deal.dealId),
          `Status: ${deal.status} | Version: v${(deal.revisionCount ?? 0) + 1} | Onboarding: ${deal.onboardingStatus ?? 'NONE'}`,
        ].join('\n');
        commandReplyMarkup = buildNextActionKeyboardForDeal(deal);
      }
    }
  } else if (cmd === '/approvals') {
    const pending = orchestrator
      .getState()
      .approvals.filter((a) => a.status === 'PENDING');
    if (pending.length === 0) {
      replyText = 'No pending ASI09 approval tickets.';
    } else {
      replyText = [
        `Pending Approvals (${pending.length}):`,
        ...pending.slice(0, 10).map(
          (t) =>
            `- ${t.id} [${t.riskCategory}] ${t.targetResource} (by ${t.requestedByAgentId})`,
        ),
      ].join('\n');
    }
  } else if (cmd === '/approve') {
    if (!arg) {
      replyText = 'Usage: /approve <approval_id>';
    } else {
      try {
        const ticket = await orchestrator.decideApproval(
          arg,
          'APPROVED',
          'Approved remotely by Owner via Telegram Bot',
        );
        replyText = `Approved ticket ${ticket.id} (${ticket.riskCategory} -> ${ticket.targetResource}).`;
      } catch (err) {
        replyText = `Failed to approve "${arg}": ${err instanceof Error ? err.message : String(err)}`;
      }
    }
  } else if (cmd === '/reject') {
    if (!arg) {
      replyText = 'Usage: /reject <approval_id>';
    } else {
      try {
        const ticket = await orchestrator.decideApproval(
          arg,
          'REJECTED',
          'Rejected remotely by Owner via Telegram Bot',
        );
        replyText = `Rejected ticket ${ticket.id} (${ticket.riskCategory}).`;
      } catch (err) {
        replyText = `Failed to reject "${arg}": ${err instanceof Error ? err.message : String(err)}`;
      }
    }
  } else if (cmd === '/tick') {
    const tick = await runAutonomousTick(orchestrator, meetings, { forceDue: true });
    replyText = tick.haltedByKillSwitch
      ? `Autonomous tick halted: Emergency Kill Switch is engaged.`
      : `Autonomous tick ${tick.tickId} complete (L${tick.autonomyLevel}): executed=${tick.executedCount}, skipped=${tick.skippedCount}, failed=${tick.failedCount}.`;
  } else if (cmd === '/kill') {
    await orchestrator.triggerKillSwitch(
      'Owner engaged Emergency Kill Switch via Telegram /kill',
    );
    replyText = 'EMERGENCY KILL SWITCH ENGAGED. All autonomous execution halted immediately.';
  } else if (cmd === '/stats') {
    const analytics = getPipelineAnalytics(orchestrator);
    replyText = formatPipelineAnalyticsSummary(analytics);
  } else if (cmd === '/pricing') {
    replyText = formatPricingRateCard();
  } else if (cmd === '/outreach') {
    const targetId = parts[1] ?? '';
    if (!targetId) {
      replyText = 'Usage: /outreach <lead_or_deal_id>';
    } else {
      const resolvedEnv =
        options.env ?? (typeof process !== 'undefined' ? process.env : {});
      const outRes = await prepareOutreachForLeadOrDeal(orchestrator, targetId, {
        env: resolvedEnv,
        fetchImpl,
        sendTelegram: false,
      });
      replyText = outRes.plan
        ? outRes.plan.telegramCardText
        : outRes.error || `Unable to prepare outreach for ${targetId}.`;
      if (outRes.plan?.replyMarkup) {
        commandReplyMarkup = outRes.plan.replyMarkup;
      }
    }
  } else if (cmd === '/health') {
    const report = await collectAuthSystemHealth(orchestrator, options.env);
    replyText = formatAuthHealthReport(report);
  } else if (cmd === '/heal') {
    const report = await runSelfHealingCycle(orchestrator, {
      env: options.env,
    });
    replyText = formatSelfHealingSummary(report);
  } else if (cmd === '/academy') {
    const resolvedEnv =
      options.env ?? (typeof process !== 'undefined' ? process.env : {});
    const status = getAcademyScheduleStatus(orchestrator, { env: resolvedEnv });
    replyText = formatAcademyScheduleCard(status);
    commandReplyMarkup = buildAcademyRunNextKeyboard();
  } else if (cmd === '/train') {
    const targetAgentId = parts[1] ?? '';
    const topic = parts.slice(2).join(' ').trim();
    if (!targetAgentId || !topic) {
      replyText =
        'Usage: /train <agent_id> <topic> (e.g. /train sales-copywriter 2026 conversion copywriting)';
    } else {
      const resolvedEnv =
        options.env ?? (typeof process !== 'undefined' ? process.env : {});
      const trainRes = await runAcademyTrainingCycle(orchestrator, {
        targetAgentId,
        topic,
        env: resolvedEnv,
        fetchImpl,
        skipAutoTelegramNotify: true,
      });
      replyText = trainRes.summaryText;
      if (trainRes.ok && trainRes.replyMarkup) {
        commandReplyMarkup = trainRes.replyMarkup;
      }
    }
  } else if (cmd === '/schedule') {
    const nowDate = options.now ?? new Date();
    const sub = (parts[1] ?? '').toLowerCase();
    if (sub === 'set') {
      const parsed = parseTelegramScheduleSetCommand(rawText, nowDate);
      if (!parsed.ok || !parsed.dateIst) {
        replyText = `⚠️ ${parsed.error ?? 'Invalid /schedule set command.'}`;
      } else {
        const saved = setOwnerDailySchedule(orchestrator, {
          dateIst: parsed.dateIst,
          preset: 'CUSTOM',
          busyWindows: parsed.busyWindows ?? [],
          breakWindows: parsed.breakWindows ?? [],
          now: nowDate,
        });
        replyText = [
          `✅ Custom Schedule Saved for ${saved.dateIst}`,
          `• Preset: CUSTOM`,
          `• Busy Windows: ${saved.busyWindows.length > 0 ? saved.busyWindows.join(', ') : 'None'}`,
          `• Break Windows: ${saved.breakWindows.length > 0 ? saved.breakWindows.join(', ') : 'None'}`,
        ].join('\n');
      }
    } else {
      const card = formatOwnerScheduleStatusCard(orchestrator, nowDate);
      replyText = card.text;
      commandReplyMarkup = card.replyMarkup;
    }
  } else if (cmd === '/busy') {
    const nowDate = options.now ?? new Date();
    const saved = setOwnerOverrideMode(orchestrator, 'FORCE_BUSY', nowDate);
    replyText = [
      `🔕 Quiet Hours Override ON (${saved.dateIst}, mode=FORCE_BUSY)`,
      '• Non-emergency alerts are now queued silently for your next digest.',
      '• Emergency alerts (Kill Switch / Critical Failure) will still reach you immediately.',
      '• Send /free whenever you are ready to receive your bundled digest.',
    ].join('\n');
  } else if (cmd === '/free') {
    const nowDate = options.now ?? new Date();
    const saved = setOwnerOverrideMode(orchestrator, 'FORCE_FREE', nowDate);
    const flushRes = await flushOwnerDigestIfDue(orchestrator, {
      now: nowDate,
      force: true,
    });
    if (flushRes.flushed && flushRes.text) {
      replyText = [
        `🟢 Available Mode ON (${saved.dateIst}, mode=FORCE_FREE) — Flushed ${flushRes.count} queued alert${flushRes.count === 1 ? '' : 's'}:`,
        '',
        flushRes.text,
      ].join('\n');
    } else {
      replyText = `🟢 Available Mode ON (${saved.dateIst}, mode=FORCE_FREE). No queued quiet-hours alerts pending.`;
    }
  } else if (cmd === '/resume') {
    await orchestrator.resumeFromKillSwitch(
      'Owner resumed operations via Telegram /resume',
    );
    replyText = 'Emergency Kill Switch disengaged. Autonomous operations resumed.';
  } else {
    replyText =
      'Supported commands: /status, /health, /heal, /stats, /pricing, /outreach <id>, /deals, /sync, /brief <deal_id>, /schedule, /busy, /free, /academy, /train <agent_id> <topic>, /approvals, /approve <id>, /reject <id>, /tick, /kill, /resume';
  }

  await orchestrator.appendAudit({
    actorId: 'human-owner',
    eventType: 'TELEGRAM_COMMAND',
    targetId: cmd || 'unknown',
    outcome: 'ALLOW',
    details: `Executed Telegram Owner command "${rawText}" -> ${replyText.slice(0, 160)}`,
  });

  let sentToTelegram = false;
  if (botToken) {
    try {
      const msgPayload: Record<string, unknown> = {
        chat_id: ownerChatId,
        text: replyText,
        disable_web_page_preview: true,
      };
      if (commandReplyMarkup) {
        msgPayload.reply_markup = commandReplyMarkup;
      }
      const sent = await telegramApiCall(
        botToken,
        'sendMessage',
        msgPayload,
        fetchImpl,
      );
      sentToTelegram = sent.ok;
    } catch {
      sentToTelegram = false;
    }
  }

  return {
    accepted: true,
    command: cmd,
    replyText,
    replyMarkup: commandReplyMarkup,
    sentToTelegram,
    securityDenied: false,
    updateId: update.update_id,
  };
}

/**
 * Polls pending Telegram updates once and processes each through Strict Owner Chat-ID Lock.
 */
export async function pollTelegramUpdates(
  orchestrator: CorpOSOrchestrator,
  meetings: BlackboardMeetingEngine,
  options: TelegramRuntimeOptions & { offset?: number; limit?: number } = {},
): Promise<{
  ok: boolean;
  processed: TelegramCommandOutcome[];
  nextOffset: number | null;
  error?: string;
}> {
  const { botToken, fetchImpl } = resolveTelegramConfig(options);
  if (!botToken) {
    return {
      ok: false,
      processed: [],
      nextOffset: null,
      error: 'CORPOS_TELEGRAM_BOT_TOKEN is not set in process.env.',
    };
  }

  try {
    const query = new URLSearchParams();
    if (options.offset !== undefined) query.set('offset', String(options.offset));
    query.set('limit', String(options.limit ?? 20));
    const resp = await telegramApiCall<TelegramUpdate[]>(
      botToken,
      `getUpdates?${query.toString()}`,
      undefined,
      fetchImpl,
    );

    if (!resp.ok || !Array.isArray(resp.result)) {
      return {
        ok: false,
        processed: [],
        nextOffset: null,
        error: resp.description ?? `HTTP ${resp.status}`,
      };
    }

    const processed: TelegramCommandOutcome[] = [];
    let maxUpdateId: number | null = null;
    for (const update of resp.result) {
      maxUpdateId =
        maxUpdateId === null ? update.update_id : Math.max(maxUpdateId, update.update_id);
      const outcome = await handleTelegramUpdate(
        orchestrator,
        meetings,
        update,
        options,
      );
      processed.push(outcome);
    }

    return {
      ok: true,
      processed,
      nextOffset: maxUpdateId !== null ? maxUpdateId + 1 : options.offset ?? null,
    };
  } catch (err) {
    return {
      ok: false,
      processed: [],
      nextOffset: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface WatchTelegramLoopOptions extends TelegramRuntimeOptions {
  /** Telegram long-poll timeout in seconds (default 25). */
  timeoutSec?: number;
  /** Run a single poll cycle and exit (great for tests / cron). */
  once?: boolean;
  /** Optional upper bound on poll cycles. */
  maxCycles?: number;
  /** Optional AbortSignal for graceful cancellation. */
  signal?: AbortSignal;
  /** Exponential backoff sequence in ms (defaults to [2000, 5000, 15000, 30000]). */
  backoffMs?: number[];
  /** Optional callback fired for every processed Telegram update. */
  onUpdate?: (outcome: TelegramCommandOutcome) => void;
  /** Optional callback fired on recoverable network/API errors. */
  onError?: (error: string, delayMs: number) => void;
}

export interface WatchTelegramLoopResult {
  ok: boolean;
  cycles: number;
  processed: TelegramCommandOutcome[];
  lastUpdateId: number | null;
  errors: string[];
  stoppedReason: 'ONCE' | 'MAX_CYCLES' | 'ABORTED' | 'MISSING_TOKEN';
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
 * Agent #35 (Vikrant) 24x7 Zero-Bash Telegram Long-Polling Controller.
 * Persists `last_update_id` in SQLite `telegram_state`, polls `getUpdates?timeout=25`,
 * applies exponential backoff (2s -> 5s -> 15s -> 30s), and shuts down cleanly on AbortSignal.
 */
export async function watchTelegramLoop(
  orchestrator: CorpOSOrchestrator,
  meetings: BlackboardMeetingEngine,
  options: WatchTelegramLoopOptions = {},
): Promise<WatchTelegramLoopResult> {
  const { botToken, fetchImpl } = resolveTelegramConfig(options);
  if (!botToken) {
    return {
      ok: false,
      cycles: 0,
      processed: [],
      lastUpdateId: null,
      errors: ['CORPOS_TELEGRAM_BOT_TOKEN is not set in process.env.'],
      stoppedReason: 'MISSING_TOKEN',
    };
  }

  const timeoutSec = Math.max(0, Math.min(50, Math.round(options.timeoutSec ?? 25)));
  const backoffSequence =
    options.backoffMs && options.backoffMs.length > 0
      ? options.backoffMs
      : [2000, 5000, 15000, 30000];
  const maxCycles = options.once ? 1 : options.maxCycles;

  let lastUpdateId: number | null = null;
  if (typeof orchestrator.storage.getTelegramState === 'function') {
    const saved = await orchestrator.storage.getTelegramState('last_update_id');
    if (saved !== null && saved !== '' && Number.isFinite(Number(saved))) {
      lastUpdateId = Math.floor(Number(saved));
    }
  }

  const processed: TelegramCommandOutcome[] = [];
  const errors: string[] = [];
  let cycles = 0;
  let consecutiveErrors = 0;
  let stoppedReason: WatchTelegramLoopResult['stoppedReason'] = options.once
    ? 'ONCE'
    : 'ABORTED';

  while (!options.signal?.aborted) {
    if (maxCycles !== undefined && cycles >= maxCycles) {
      stoppedReason = options.once ? 'ONCE' : 'MAX_CYCLES';
      break;
    }
    cycles += 1;

    try {
      const query = new URLSearchParams();
      query.set('timeout', String(timeoutSec));
      if (lastUpdateId !== null) {
        query.set('offset', String(lastUpdateId + 1));
      }
      query.set('allowed_updates', JSON.stringify(['message', 'callback_query']));

      const resp = await telegramApiCall<TelegramUpdate[]>(
        botToken,
        `getUpdates?${query.toString()}`,
        undefined,
        fetchImpl,
      );

      if (!resp.ok || !Array.isArray(resp.result)) {
        const errMsg = resp.description ?? `HTTP ${resp.status}`;
        errors.push(errMsg);
        const delayMs =
          backoffSequence[Math.min(consecutiveErrors, backoffSequence.length - 1)];
        consecutiveErrors += 1;
        options.onError?.(errMsg, delayMs);
        if (options.once || (maxCycles !== undefined && cycles >= maxCycles)) {
          stoppedReason = options.once ? 'ONCE' : 'MAX_CYCLES';
          break;
        }
        await sleepWithAbort(delayMs, options.signal);
        continue;
      }

      consecutiveErrors = 0;
      for (const update of resp.result) {
        if (options.signal?.aborted) break;
        const outcome = await handleTelegramUpdate(
          orchestrator,
          meetings,
          update,
          options,
        );
        processed.push(outcome);
        options.onUpdate?.(outcome);

        if (lastUpdateId === null || update.update_id > lastUpdateId) {
          lastUpdateId = update.update_id;
          if (typeof orchestrator.storage.setTelegramState === 'function') {
            await orchestrator.storage.setTelegramState(
              'last_update_id',
              String(lastUpdateId),
            );
          }
        }
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      errors.push(errMsg);
      const delayMs =
        backoffSequence[Math.min(consecutiveErrors, backoffSequence.length - 1)];
      consecutiveErrors += 1;
      options.onError?.(errMsg, delayMs);
      if (options.once || (maxCycles !== undefined && cycles >= maxCycles)) {
        stoppedReason = options.once ? 'ONCE' : 'MAX_CYCLES';
        break;
      }
      await sleepWithAbort(delayMs, options.signal);
    }
  }

  return {
    ok: errors.length === 0,
    cycles,
    processed,
    lastUpdateId,
    errors,
    stoppedReason,
  };
}
