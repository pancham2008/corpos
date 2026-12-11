/**
 * CorpOS Lightweight Telegram Owner Dispatch Helper (`src/integrations/telegramDispatch.ts`).
 *
 * Zero-dependency, cycle-free helper shared by `agencyPipeline.ts` and `telegramBot.ts`:
 *   - Reads `CORPOS_TELEGRAM_BOT_TOKEN` & `CORPOS_TELEGRAM_CHAT_ID` strictly from env.
 *   - Sends native Telegram `inline_keyboard` 1-Click decision cards ONLY to the Owner's chat ID.
 *   - Never persists bot tokens or chat IDs in SQLite.
 */

import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import type { TelegramInlineKeyboardMarkup } from '../core/types.ts';

export interface TelegramDispatchOptions {
  env?: Record<string, string | undefined>;
  botToken?: string;
  ownerChatId?: string;
  fetchImpl?: typeof fetch;
  orchestrator?: CorpOSOrchestrator;
}

function readEnvMap(
  override?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  if (override) return override;
  if (typeof process !== 'undefined' && process.env) {
    return process.env as Record<string, string | undefined>;
  }
  return {};
}

export function hasTelegramOwnerConfig(
  options: TelegramDispatchOptions = {},
): boolean {
  const env = readEnvMap(options.env);
  if (env.CORPOS_OFFLINE_ONLY === '1' && !options.fetchImpl) return false;
  const token = (options.botToken ?? env.CORPOS_TELEGRAM_BOT_TOKEN ?? '').trim();
  const chatId = (options.ownerChatId ?? env.CORPOS_TELEGRAM_CHAT_ID ?? '').trim();
  return token.length > 0 && chatId.length > 0;
}

export async function dispatchOwnerTelegramCard(
  title: string,
  body: string,
  replyMarkup: TelegramInlineKeyboardMarkup,
  options: TelegramDispatchOptions = {},
): Promise<{ sent: boolean; status?: number; error?: string }> {
  const env = readEnvMap(options.env);
  if (env.CORPOS_OFFLINE_ONLY === '1' && !options.fetchImpl) {
    return { sent: false, error: 'Offline mode active.' };
  }
  const botToken = (options.botToken ?? env.CORPOS_TELEGRAM_BOT_TOKEN ?? '').trim();
  const ownerChatId = (options.ownerChatId ?? env.CORPOS_TELEGRAM_CHAT_ID ?? '').trim();
  if (!botToken || !ownerChatId) {
    return {
      sent: false,
      error: 'Missing CORPOS_TELEGRAM_BOT_TOKEN or CORPOS_TELEGRAM_CHAT_ID in env.',
    };
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return { sent: false, error: 'fetch is unavailable in this runtime.' };
  }

  const text = `[INFO] CorpOS — ${title}\n\n${body}`;
  try {
    const res = await fetchImpl(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: ownerChatId,
          text,
          disable_web_page_preview: true,
          reply_markup: replyMarkup,
        }),
      },
    );

    let parsed: { ok?: boolean; description?: string } = {};
    try {
      parsed = (await res.json()) as { ok?: boolean; description?: string };
    } catch {
      // Non-JSON response fallback
    }

    const ok = res.ok && parsed.ok !== false;
    if (options.orchestrator) {
      await options.orchestrator.appendAudit({
        actorId: 'telegram-bot',
        eventType: 'TELEGRAM_ALERT',
        targetId: `chat:${ownerChatId}`,
        outcome: ok ? 'ALLOW' : 'DENY',
        details: `Telegram 1-Click decision card "${title}" ${ok ? 'delivered' : `failed (${parsed.description ?? `HTTP ${res.status}`})`}.`,
      });
    }

    return ok
      ? { sent: true, status: res.status }
      : { sent: false, status: res.status, error: parsed.description ?? `HTTP ${res.status}` };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
