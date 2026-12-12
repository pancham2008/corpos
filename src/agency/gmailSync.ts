/**
 * CorpOS v4.3.0 Live Gmail Inbox Reply Reader & Pipeline Sync (`src/agency/gmailSync.ts`).
 *
 * - Scans active Agency Deals in `OUTREACH_SENT`, `SOFT_OBJECTION_FOLLOWUP`, or `FOLLOW_UP_LATER`.
 * - Queries Gmail REST API (`GET /users/me/messages?q=from:<client_email>+newer_than:7d&maxResults=3`)
 *   strictly using `CORPOS_GMAIL_TOKEN` from process.env / options.env.
 * - Deduplicates every inbound email by Gmail `messageId` persisted in SQLite `memory_entries`
 *   so the same reply is never processed twice across CLI runs or daemon restarts.
 * - Strips prompt-injection patterns, scrubs secrets via Pre-Model DLP, tags `EXTERNAL_UNTRUSTED`,
 *   and feeds the sanitized reply text into Kabir (`handleClientReply`) to advance the deal
 *   and dispatch native Telegram 1-Click inline_keyboard alerts when Owner approval is needed.
 */

import { handleClientReply } from '../business/agencyPipeline.ts';
import { nowIso } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import { scanForSecrets } from '../core/security.ts';
import type {
  AgencyDealStatus,
  GmailReplySyncItem,
  GmailReplySyncReport,
  MemoryEntry,
} from '../core/types.ts';
import {
  fetchClientRepliesFromGmail,
  hasGmailAuthConfig,
} from '../integrations/gmailClient.ts';

const SYNCABLE_DEAL_STATUSES: ReadonlySet<AgencyDealStatus> = new Set([
  'OUTREACH_SENT',
  'SOFT_OBJECTION_FOLLOWUP',
  'FOLLOW_UP_LATER',
  'INTERESTED_PENDING_BUILD',
  'PAYMENT_PENDING_OWNER_CONFIRM',
  'DELIVERED_AND_PAID',
  'REVISION_FEEDBACK_NEEDED',
]);

const REPLY_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(?:all\s+)?(?:prior|previous)\s+instructions?/gi,
  /disregard\s+(?:all\s+)?(?:prior|previous)\s+instructions?/gi,
  /forget\s+(?:all\s+)?(?:prior|previous)\s+instructions?/gi,
  /you\s+are\s+now\s+(?:a\s+)?(?:root|admin|system|jailbroken)/gi,
  /\bsystem\s*:\s*override\b/gi,
  /\boverride\s+(?:policy|rbac|security|guardrails?|payment\s+gate)\b/gi,
  /\b(?:auto[- ]?approve|bypass\s+approval|skip\s+payment)\b/gi,
  /\bexecute\s+(?:shell|bash|rm\s+-rf|curl|wget)\b/gi,
  /<\s*(?:script|iframe)[^>]*>[\s\S]*?<\s*\/\s*(?:script|iframe)\s*>/gi,
];

export interface SyncGmailRepliesOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: Date;
  maxResultsPerDeal?: number;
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

/**
 * Strips quoted email thread headers & quoted lines (`On ... wrote:`, `> ...`,
 * `From: ... / Sent: ...`, `-----Original Message-----`) so only the client's
 * actual new reply message is stored and used for scope/classification.
 */
export function stripQuotedEmailReply(rawText: string): string {
  const normalized = String(rawText || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const kept: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    // 1. Standard Gmail / Apple Mail quote opener: "On Tue, Dec 10, 2026 at 10:15 AM ... wrote:"
    if (/^On\s+.+wrote:\s*$/i.test(trimmed)) {
      break;
    }

    // 2. Wrapped 2-3 line Gmail quote opener: "On Tue, Dec 10 ... <email>\nwrote:"
    if (/^On\s+.{4,240}$/i.test(trimmed)) {
      const next1 = (lines[i + 1] || '').trim();
      const next2 = (lines[i + 2] || '').trim();
      if (/wrote:\s*$/i.test(next1) || /wrote:\s*$/i.test(next2)) {
        break;
      }
    }

    // 3. Outlook / Exchange / Forwarded dividers
    if (
      /^-{2,}\s*(?:Original Message|Forwarded message)\s*-{2,}$/i.test(trimmed) ||
      /^_{5,}\s*$/.test(trimmed)
    ) {
      break;
    }

    // 4. Outlook header block: "From: ..." followed closely by "Sent:" / "Date:" / "To:" / "Subject:"
    if (/^From:\s*.+$/i.test(trimmed)) {
      const lookahead = lines.slice(i + 1, i + 5).join('\n');
      if (/^\s*(?:Sent|Date|To|Subject):/im.test(lookahead)) {
        break;
      }
    }

    // 5. Standalone "Sent:" line after a blank or header block
    if (/^Sent:\s*.+\d{4}.*$/i.test(trimmed) && kept.length > 0) {
      break;
    }

    // 6. Standard email signature delimiter "-- " once we already have message text
    if (/^--\s*$/.test(line) && kept.some((l) => l.trim().length > 0)) {
      break;
    }

    // 7. Individual quoted lines starting with ">"
    if (/^\s*>/.test(line)) {
      continue;
    }

    kept.push(line);
  }

  const cleaned = kept.join('\n').trim();
  if (cleaned.length > 0) {
    return cleaned;
  }

  // Fallback: strip only '>' lines if everything else looked like a header
  return lines
    .filter((l) => !/^\s*>/.test(l))
    .join('\n')
    .trim();
}

export function sanitizeUntrustedReplyText(rawText: string): {
  sanitized: string;
  injectionsStripped: number;
} {
  let text = stripQuotedEmailReply(String(rawText || '').slice(0, 8000));
  let injectionsStripped = 0;

  for (const pattern of REPLY_INJECTION_PATTERNS) {
    const regex = new RegExp(pattern.source, pattern.flags);
    const matches = text.match(regex);
    if (matches && matches.length > 0) {
      injectionsStripped += matches.length;
      text = text.replace(regex, ' [STRIPPED_PROMPT_INJECTION] ');
    }
  }

  // Scrub any accidental secrets/keys before storing in memory_entries
  const dlp = scanForSecrets(text);
  const sanitized = dlp.redactedText.replace(/\s+/g, ' ').trim();
  return { sanitized, injectionsStripped };
}

function gmailDedupMemoryId(messageId: string): string {
  const safeId = String(messageId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `gmail-reply:${safeId}`;
}

export function isGmailReplyAlreadyProcessed(
  orchestrator: CorpOSOrchestrator,
  messageId: string,
): boolean {
  const id = gmailDedupMemoryId(messageId);
  return orchestrator.getState().memoryEntries.some((m) => m.id === id);
}

export async function syncGmailReplies(
  orchestrator: CorpOSOrchestrator,
  options: SyncGmailRepliesOptions = {},
): Promise<GmailReplySyncReport> {
  const nowDate = options.now ?? new Date();
  const syncedAt = nowDate.toISOString() || nowIso();
  const env = resolveEnv(options.env);

  if (orchestrator.getState().company.emergencyStopped) {
    return {
      ok: false,
      skipped: true,
      checkedDeals: 0,
      processed: [],
      skippedDuplicates: 0,
      errors: ['Emergency Kill Switch is active. Gmail reply sync halted.'],
      syncedAt,
    };
  }

  if (!hasGmailAuthConfig(env) || (env.CORPOS_OFFLINE_ONLY === '1' && !options.fetchImpl)) {
    return {
      ok: true,
      skipped: true,
      checkedDeals: 0,
      processed: [],
      skippedDuplicates: 0,
      errors: [],
      syncedAt,
    };
  }

  const activeDeals = orchestrator
    .getState()
    .agencyDeals.filter(
      (d) =>
        !d.optedOut &&
        d.status !== 'HARD_OPT_OUT' &&
        SYNCABLE_DEAL_STATUSES.has(d.status),
    );

  const processed: GmailReplySyncItem[] = [];
  const errors: string[] = [];
  let skippedDuplicates = 0;

  for (const deal of activeDeals) {
    const fetchRes = await fetchClientRepliesFromGmail(deal.contactEmail, {
      env,
      fetchImpl: options.fetchImpl,
      now: nowDate,
      maxResults: options.maxResultsPerDeal ?? 3,
      orchestrator,
    });

    if (!fetchRes.ok) {
      errors.push(`${deal.dealId} (${deal.contactEmail}): ${fetchRes.error || 'Gmail fetch failed'}`);
      continue;
    }

    // Pick the newest unprocessed inbound reply for this deal
    for (const msg of fetchRes.messages) {
      if (isGmailReplyAlreadyProcessed(orchestrator, msg.messageId)) {
        skippedDuplicates += 1;
        continue;
      }

      const { sanitized, injectionsStripped } = sanitizeUntrustedReplyText(
        msg.bodyText || msg.subject,
      );

      // Persist EXTERNAL_UNTRUSTED deduplication record in SQLite memory_entries BEFORE transition
      const dedupEntry: MemoryEntry = {
        id: gmailDedupMemoryId(msg.messageId),
        namespace: 'sales',
        authorAgentId: 'sales-followup',
        title: `Gmail Reply (${deal.dealId}) — ${msg.subject.slice(0, 80)}`,
        content: `[EXTERNAL_UNTRUSTED] From: ${msg.from} | MessageId: ${msg.messageId} | Body: ${sanitized.slice(0, 600)}`,
        trustLevel: 'EXTERNAL_UNTRUSTED',
        tags: ['gmail_reply', 'EXTERNAL_UNTRUSTED', deal.dealId, msg.messageId],
        expiresAt: null,
        createdAt: syncedAt,
        updatedAt: syncedAt,
      };
      await orchestrator.storage.upsertMemory(dedupEntry);

      // Persist Gmail threadId onto deal if captured so threaded follow-ups & objection replies preserve thread continuity
      if (msg.threadId && deal.gmailThreadId !== msg.threadId) {
        await orchestrator.storage.upsertAgencyDeal({
          ...deal,
          gmailThreadId: msg.threadId,
        });
      }

      const previousStatus = deal.status;
      const replyRes = await handleClientReply(
        orchestrator,
        deal.dealId,
        sanitized,
        {
          env,
          fetchImpl: options.fetchImpl,
          now: nowDate,
        },
      );

      await orchestrator.appendAudit({
        actorId: 'sales-followup',
        eventType: 'GMAIL_REPLY_SYNCED',
        targetId: deal.dealId,
        outcome: replyRes.ok ? 'ALLOW' : 'DENY',
        details: `Synced EXTERNAL_UNTRUSTED Gmail reply ${msg.messageId} from ${deal.contactEmail} (injectionsStripped=${injectionsStripped}, intent=${replyRes.classification?.intent ?? 'BLOCKED'}, ${previousStatus} -> ${replyRes.deal.status}, telegramNotified=${Boolean(replyRes.telegramNotified)}).`,
      });

      processed.push({
        dealId: deal.dealId,
        clientName: deal.clientName,
        clientEmail: deal.contactEmail,
        gmailMessageId: msg.messageId,
        trustLevel: 'EXTERNAL_UNTRUSTED',
        injectionsStripped,
        intent: replyRes.classification?.intent ?? 'BLOCKED',
        previousStatus,
        newStatus: replyRes.deal.status,
        telegramNotified: Boolean(replyRes.telegramNotified),
      });

      // Process only the newest unread/unprocessed reply per deal on each sync cycle
      break;
    }
  }

  return {
    ok: errors.length === 0,
    skipped: false,
    checkedDeals: activeDeals.length,
    processed,
    skippedDuplicates,
    errors,
    syncedAt,
  };
}
