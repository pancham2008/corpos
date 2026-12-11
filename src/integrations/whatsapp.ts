/**
 * CorpOS v4.2.0 WhatsApp 1-Click Deep Link Builder + Official Meta WhatsApp Cloud API Adapter.
 *
 * Security Invariants:
 *   - `CORPOS_WHATSAPP_TOKEN` and `CORPOS_WHATSAPP_PHONE_ID` are read STRICTLY from
 *     `options.env` or `process.env` — NEVER persisted to SQLite, integrations,
 *     audit_log, or memory_entries.
 *   - Pre-Model DLP (`scanForSecrets`) runs before every outbound message.
 *   - `HARD_OPT_OUT` prospects are permanently blocked with `SECURITY_DENY`.
 *   - Uses native `fetch()` to Meta Graph API (`graph.facebook.com`) with zero paid SDKs.
 */

import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import { scanForSecrets } from '../core/security.ts';
import type { WhatsAppSendResult } from '../core/types.ts';

export interface WhatsAppSendInput {
  toPhone: string;
  text: string;
  actorId?: string;
  dealId?: string;
}

export interface WhatsAppAdapterOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  graphApiVersion?: string;
}

function readEnv(
  env?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  if (env) return env;
  if (typeof process !== 'undefined' && process.env) {
    return process.env as Record<string, string | undefined>;
  }
  return {};
}

/**
 * Strips non-digit characters from a phone number.
 * Returns null if fewer than 7 digits (not a valid callable/WhatsApp number).
 */
export function sanitizeWhatsAppDigits(rawPhone: string | null | undefined): string | null {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return digits;
}

/**
 * Builds a zero-cost 1-Click WhatsApp deep link:
 *   https://wa.me/<sanitized_digits>?text=<url_encoded_msg>
 */
export function buildWaMeLink(
  rawPhone: string | null | undefined,
  message: string,
): string | null {
  const digits = sanitizeWhatsAppDigits(rawPhone);
  if (!digits) return null;
  const trimmedMsg = String(message || '').trim();
  if (!trimmedMsg) return `https://wa.me/${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(trimmedMsg)}`;
}

/**
 * Official Meta WhatsApp Cloud API adapter (free service tier via native fetch).
 * Secrets are read ONLY from env and never stored in SQLite or audit logs.
 */
export async function sendWhatsAppCloudMessage(
  orchestrator: CorpOSOrchestrator | null,
  input: WhatsAppSendInput,
  options?: WhatsAppAdapterOptions,
): Promise<WhatsAppSendResult> {
  const actorId = input.actorId || 'sales-copywriter';
  const digits = sanitizeWhatsAppDigits(input.toPhone);
  if (!digits) {
    return {
      ok: false,
      status: 'ERROR',
      reason: 'Invalid WhatsApp recipient phone number (must be 7–15 digits).',
    };
  }

  const text = String(input.text || '').trim();
  if (!text) {
    return {
      ok: false,
      status: 'ERROR',
      reason: 'WhatsApp message text cannot be empty.',
    };
  }

  // Enforce HARD_OPT_OUT check across active agency deals & CRM leads
  if (orchestrator) {
    const state = orchestrator.getState();
    const tail10 = digits.slice(-10);
    const dealBlocked = (state.agencyDeals || []).some(
      (d) =>
        (d.optedOut || d.status === 'HARD_OPT_OUT') &&
        ((input.dealId && d.dealId === input.dealId) ||
          `${d.requirementsText} ${d.outreachBody}`.replace(/\D/g, '').includes(tail10)),
    );
    const leadBlocked = (state.crmLeads || []).some(
      (l) =>
        l.optedOut &&
        `${l.notes} ${l.draftOutreach}`.replace(/\D/g, '').includes(tail10),
    );
    if (dealBlocked || leadBlocked) {
      await orchestrator.appendAudit({
        actorId,
        eventType: 'SECURITY_DENY',
        targetId: input.dealId || `wa:***${digits.slice(-4)}`,
        outcome: 'DENY',
        details: `Blocked WhatsApp Cloud send to permanently opted-out prospect (***${digits.slice(-4)}).`,
      });
      return {
        ok: false,
        status: 'BLOCKED_OPT_OUT',
        reason: 'Recipient is permanently marked HARD_OPT_OUT.',
      };
    }
  }

  // Pre-Model DLP check before any outbound send
  const dlp = scanForSecrets(text);
  if (!dlp.clean) {
    if (orchestrator) {
      await orchestrator.appendAudit({
        actorId,
        eventType: 'DLP_BLOCK',
        targetId: input.dealId || `wa:***${digits.slice(-4)}`,
        outcome: 'DENY',
        details: `Blocked WhatsApp Cloud send due to secret pattern match (${dlp.findings.map((f) => f.ruleId).join(', ')}).`,
      });
    }
    return {
      ok: false,
      status: 'BLOCKED_DLP',
      reason: `Blocked by Pre-Model DLP (${dlp.findings.map((f) => f.ruleId).join(', ')}).`,
    };
  }

  const env = readEnv(options?.env);
  const token = String(env.CORPOS_WHATSAPP_TOKEN || '').trim();
  const phoneId = String(env.CORPOS_WHATSAPP_PHONE_ID || '').trim();

  if (!token || !phoneId) {
    return {
      ok: false,
      status: 'BLOCKED_CONFIG',
      reason:
        'Missing env vars CORPOS_WHATSAPP_TOKEN / CORPOS_WHATSAPP_PHONE_ID. Use wa.me 1-Click link or export env vars locally.',
    };
  }

  const fetchImpl = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetchImpl) {
    return {
      ok: false,
      status: 'ERROR',
      reason: 'No fetch implementation available.',
    };
  }

  const version = options?.graphApiVersion || 'v21.0';
  const endpoint = `https://graph.facebook.com/${encodeURIComponent(version)}/${encodeURIComponent(phoneId)}/messages`;

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: digits,
        type: 'text',
        text: {
          preview_url: false,
          body: text,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return {
        ok: false,
        status: 'ERROR',
        httpStatus: res.status,
        reason: `Meta WhatsApp Cloud API error (HTTP ${res.status}): ${errText.slice(0, 120)}`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
    };
    const messageId = data.messages?.[0]?.id || `wamid.local.${Date.now()}`;

    if (orchestrator) {
      await orchestrator.appendAudit({
        actorId,
        eventType: 'WHATSAPP_SENT',
        targetId: input.dealId || `wa:***${digits.slice(-4)}`,
        outcome: 'ALLOW',
        details: `Dispatched WhatsApp Cloud API text message (id=${messageId}, recipient=***${digits.slice(-4)}).`,
      });
    }

    return {
      ok: true,
      status: 'SENT',
      messageId,
      httpStatus: res.status,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'ERROR',
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}
