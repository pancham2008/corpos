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
  buildBuildApprovalKeyboard,
  buildLeadApprovalKeyboard,
  buildPaymentConfirmKeyboard,
  buildWorkReadyKeyboard,
  handleOwnerDealAction,
} from '../business/agencyPipeline.ts';
import type { BlackboardMeetingEngine } from '../core/meetings.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import { runAutonomousTick } from '../core/scheduler.ts';
import { verifyAuditChain } from '../core/security.ts';
import type {
  AgencyActionName,
  AgencyDealStatus,
  TelegramCallbackQuery,
  TelegramInlineKeyboardMarkup,
} from '../core/types.ts';

export {
  buildBuildApprovalKeyboard,
  buildLeadApprovalKeyboard,
  buildPaymentConfirmKeyboard,
  buildWorkReadyKeyboard,
};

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

  // Handle native Telegram 1-Click Inline Keyboard callback_query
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

    const match = callbackData.match(
      /^cb:(lead_approve|lead_reject|build_approve|work_approve|pay_confirm|pay_wait):([a-zA-Z0-9_-]+)$/,
    );
    if (!match) {
      const replyText = `Unsupported callback payload: ${callbackData || '(empty)'}`;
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
    let actionRes;
    try {
      actionRes = await handleOwnerDealAction(orchestrator, dealId, action, {
        env: options.env,
        fetchImpl,
        skipAutoTelegramNotify: true,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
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

    const baseReply = actionRes.ownerPrompt || actionRes.message;
    const replyText =
      actionRes.gmailSent && !baseReply.includes('Gmail')
        ? `${baseReply}\nGmail Sent: true (messageId: ${actionRes.gmailMessageId ?? 'ok'})`
        : baseReply;

    await orchestrator.appendAudit({
      actorId: `owner:telegram:${ownerChatId}`,
      eventType: 'TELEGRAM_CALLBACK',
      targetId: dealId,
      outcome: actionRes.ok ? 'ALLOW' : 'DENY',
      details: `Processed 1-click Telegram callback ${callbackData} -> deal status ${actionRes.deal.status} (gmailSent=${Boolean(actionRes.gmailSent)}, messageId=${actionRes.gmailMessageId ?? 'none'}).`,
    });

    let sentToTelegram = false;
    if (botToken) {
      try {
        await telegramApiCall(
          botToken,
          'answerCallbackQuery',
          {
            callback_query_id: cb.id,
            text: actionRes.message.slice(0, 180),
          },
          fetchImpl,
        );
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

  if (cmd === '/status') {
    const state = orchestrator.getState();
    const audit = await verifyAuditChain(state.auditLog);
    const activeAgents = state.agents.filter((a) => a.status === 'ACTIVE').length;
    const pendingApprovals = state.approvals.filter((a) => a.status === 'PENDING').length;
    const openDlq = state.deadLetterQueue.filter((d) => d.status === 'OPEN').length;
    replyText = [
      `CorpOS Status (${state.company.companyName})`,
      `Autonomy: L${state.company.autonomyLevel} | Kill Switch: ${state.company.emergencyStopped ? 'ENGAGED' : 'OFF'}`,
      `Agents: ${activeAgents}/${state.agents.length} ACTIVE | Pending Approvals: ${pendingApprovals}`,
      `Open DLQ: ${openDlq} | Audit Chain: ${audit.valid ? 'VALID' : 'BROKEN'} (${audit.checkedEntries} entries)`,
    ].join('\n');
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
  } else if (cmd === '/resume') {
    await orchestrator.resumeFromKillSwitch(
      'Owner resumed operations via Telegram /resume',
    );
    replyText = 'Emergency Kill Switch disengaged. Autonomous operations resumed.';
  } else {
    replyText =
      'Supported commands: /status, /approvals, /approve <id>, /reject <id>, /tick, /kill, /resume';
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
    command: cmd,
    replyText,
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
