/**
 * CorpOS v4.6.0 Termux Edge Drain Client (`src/integrations/edgeDrainClient.ts`).
 *
 * Bridges Cloudflare Workers Free + D1 (`GET /edge/drain`, `POST /edge/ack`)
 * into local Termux CorpOS handlers idempotently:
 *   - Reads `CORPOS_EDGE_URL` and `CORPOS_EDGE_SECRET` strictly from env (never stored in SQLite/Git).
 *   - Validates URL scheme (`https:` / `http:`) before calling `fetch()`.
 *   - Deduplicates every drained `eventId` in local SQLite (`telegram_state` / `memory_entries`)
 *     so repeated drains never double-execute callbacks or duplicate leads.
 *   - Dispatches Telegram callbacks/messages through Vikrant (`handleTelegramUpdate`)
 *     and inbound leads through `discoverAgencyLead`.
 *   - Acknowledges processed events via `POST /edge/ack` and logs sanitized `EDGE_DRAINED` audit.
 */

import { discoverAgencyLead } from '../business/agencyPipeline.ts';
import { nowIso } from '../core/crypto.ts';
import type { BlackboardMeetingEngine } from '../core/meetings.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import type { MemoryEntry } from '../core/types.ts';
import { handleTelegramUpdate, type TelegramUpdate } from './telegramBot.ts';

export interface EdgeBufferedEvent {
  eventId: string;
  source: string;
  eventType: string;
  payload: Record<string, unknown>;
  status: string;
  receivedAt: string;
}

export interface EdgeDrainOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  limit?: number;
  now?: Date;
}

export interface EdgeDrainReport {
  ok: boolean;
  skipped: boolean;
  edgeUrl: string | null;
  fetchedCount: number;
  processedCount: number;
  skippedDuplicates: number;
  telegramProcessed: number;
  leadsImported: number;
  ackedCount: number;
  ackedIds: string[];
  errors: string[];
  drainedAt: string;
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

export function getEdgeDrainConfig(
  envOverride?: Record<string, string | undefined>,
): { edgeUrl: string | null; edgeSecret: string | null; configured: boolean } {
  const env = resolveEnv(envOverride);
  const rawUrl = String(env.CORPOS_EDGE_URL || env.CORPOS_CF_EDGE_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const edgeSecret =
    String(env.CORPOS_EDGE_SECRET || env.CORPOS_CF_EDGE_SECRET || '').trim() ||
    null;

  let validUrl: string | null = null;
  if (rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        validUrl = rawUrl;
      }
    } catch {
      validUrl = null;
    }
  }

  return {
    edgeUrl: validUrl,
    edgeSecret,
    configured: Boolean(validUrl && edgeSecret),
  };
}

function edgeDedupMemoryId(eventId: string): string {
  const safe = String(eventId || '').replace(/[^a-zA-Z0-9_:-]/g, '_');
  return `edge-event:${safe}`;
}

function isEdgeEventProcessed(
  orchestrator: CorpOSOrchestrator,
  eventId: string,
): boolean {
  const id = edgeDedupMemoryId(eventId);
  return orchestrator.getState().memoryEntries.some((m) => m.id === id);
}

async function markEdgeEventProcessed(
  orchestrator: CorpOSOrchestrator,
  event: EdgeBufferedEvent,
  ts: string,
): Promise<void> {
  const entry: MemoryEntry = {
    id: edgeDedupMemoryId(event.eventId),
    namespace: 'dept_shared:operations',
    authorAgentId: 'ops-telegram-router',
    title: `Edge Event Drained (${event.source}:${event.eventType})`,
    content: `Processed Cloudflare D1 edge event ${event.eventId} (source=${event.source}, type=${event.eventType}, receivedAt=${event.receivedAt}).`,
    trustLevel:
      event.source === 'lead_intake' ? 'EXTERNAL_UNTRUSTED' : 'VERIFIED_INTERNAL',
    tags: ['edge_drain', event.source, event.eventId],
    expiresAt: null,
    createdAt: ts,
    updatedAt: ts,
  };
  await orchestrator.storage.upsertMemory(entry);
}

function buildTelegramUpdateFromEdgeEvent(
  event: EdgeBufferedEvent,
  fallbackUpdateId: number,
): TelegramUpdate | null {
  const payload = event.payload || {};
  // Direct Telegram Update buffered by POST /telegram-webhook
  if (payload.callback_query || payload.message) {
    const rawId = Number(payload.update_id);
    return {
      ...(payload as unknown as TelegramUpdate),
      update_id: Number.isFinite(rawId) ? rawId : fallbackUpdateId,
    };
  }
  // Legacy command payload buffered by POST /webhook/telegram
  if (typeof payload.command === 'string' && payload.chatId !== undefined) {
    const args = Array.isArray(payload.args)
      ? payload.args.map((a) => String(a)).join(' ')
      : '';
    const text = args ? `${payload.command} ${args}` : payload.command;
    const rawId = Number(payload.updateId);
    return {
      update_id: Number.isFinite(rawId) ? rawId : fallbackUpdateId,
      message: {
        message_id: Number.isFinite(rawId) ? rawId : fallbackUpdateId,
        text,
        chat: { id: String(payload.chatId) },
      },
    };
  }
  return null;
}

/**
 * Drains pending buffered Cloudflare D1 events (`GET /edge/drain`), dispatches
 * them idempotently through Vikrant / Agency Pipeline, and acknowledges them
 * via `POST /edge/ack`.
 */
export async function drainEdgeEvents(
  orchestrator: CorpOSOrchestrator,
  meetings: BlackboardMeetingEngine,
  options: EdgeDrainOptions = {},
): Promise<EdgeDrainReport> {
  const nowDate = options.now ?? new Date();
  const drainedAt = nowDate.toISOString() || nowIso();
  const env = resolveEnv(options.env);
  const { edgeUrl, edgeSecret, configured } = getEdgeDrainConfig(env);

  if (orchestrator.getState().company.emergencyStopped) {
    return {
      ok: false,
      skipped: true,
      edgeUrl,
      fetchedCount: 0,
      processedCount: 0,
      skippedDuplicates: 0,
      telegramProcessed: 0,
      leadsImported: 0,
      ackedCount: 0,
      ackedIds: [],
      errors: ['Emergency Kill Switch is active. Edge drain halted.'],
      drainedAt,
    };
  }

  if (!configured || !edgeUrl || !edgeSecret) {
    return {
      ok: true,
      skipped: true,
      edgeUrl,
      fetchedCount: 0,
      processedCount: 0,
      skippedDuplicates: 0,
      telegramProcessed: 0,
      leadsImported: 0,
      ackedCount: 0,
      ackedIds: [],
      errors: [],
      drainedAt,
    };
  }

  if (env.CORPOS_OFFLINE_ONLY === '1' && !options.fetchImpl) {
    return {
      ok: true,
      skipped: true,
      edgeUrl,
      fetchedCount: 0,
      processedCount: 0,
      skippedDuplicates: 0,
      telegramProcessed: 0,
      leadsImported: 0,
      ackedCount: 0,
      ackedIds: [],
      errors: [],
      drainedAt,
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 50)));
  const errors: string[] = [];

  let events: EdgeBufferedEvent[] = [];
  try {
    const drainResp = await fetchImpl(`${edgeUrl}/edge/drain?limit=${limit}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${edgeSecret}`,
        Accept: 'application/json',
      },
    });
    if (!drainResp.ok) {
      return {
        ok: false,
        skipped: false,
        edgeUrl,
        fetchedCount: 0,
        processedCount: 0,
        skippedDuplicates: 0,
        telegramProcessed: 0,
        leadsImported: 0,
        ackedCount: 0,
        ackedIds: [],
        errors: [`Edge drain failed with HTTP ${drainResp.status}.`],
        drainedAt,
      };
    }
    const json = (await drainResp.json().catch(() => ({}))) as {
      events?: EdgeBufferedEvent[];
    };
    events = Array.isArray(json.events) ? json.events : [];
  } catch (err) {
    return {
      ok: false,
      skipped: false,
      edgeUrl,
      fetchedCount: 0,
      processedCount: 0,
      skippedDuplicates: 0,
      telegramProcessed: 0,
      leadsImported: 0,
      ackedCount: 0,
      ackedIds: [],
      errors: [
        `Edge drain network error: ${err instanceof Error ? err.message : String(err)}`,
      ],
      drainedAt,
    };
  }

  const ackCandidateIds: string[] = [];
  let processedCount = 0;
  let skippedDuplicates = 0;
  let telegramProcessed = 0;
  let leadsImported = 0;

  for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    if (!event?.eventId) continue;

    if (isEdgeEventProcessed(orchestrator, event.eventId)) {
      skippedDuplicates += 1;
      ackCandidateIds.push(event.eventId);
      continue;
    }

    try {
      if (event.source === 'telegram') {
        const update = buildTelegramUpdateFromEdgeEvent(
          event,
          Date.now() + i,
        );
        if (update) {
          await handleTelegramUpdate(orchestrator, meetings, update, {
            env,
            fetchImpl,
          });
          telegramProcessed += 1;
        }
      } else if (event.source === 'lead_intake') {
        const p = event.payload || {};
        const clientName = String(p.company || p.name || 'Inbound Web Lead').trim();
        const contactName = String(p.name || clientName).trim();
        const contactEmail = p.email ? String(p.email).trim() : undefined;
        const contactPhone = p.phone ? String(p.phone).trim() : undefined;
        const niche = String(p.niche || 'Local Business Website').trim();
        const observation = String(p.message || '').trim() || undefined;
        await discoverAgencyLead(
          orchestrator,
          {
            niche,
            clientName,
            contactName,
            contactEmail,
            contactPhone,
            observation,
            now: nowDate,
          },
          { env, fetchImpl },
        );
        leadsImported += 1;
      }

      await markEdgeEventProcessed(orchestrator, event, drainedAt);
      ackCandidateIds.push(event.eventId);
      processedCount += 1;
    } catch (err) {
      errors.push(
        `Failed to process edge event ${event.eventId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  let ackedCount = 0;
  const ackedIds: string[] = [];
  if (ackCandidateIds.length > 0) {
    try {
      const ackResp = await fetchImpl(`${edgeUrl}/edge/ack`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${edgeSecret}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ eventIds: ackCandidateIds }),
      });
      if (ackResp.ok) {
        const ackJson = (await ackResp.json().catch(() => ({}))) as {
          ackedIds?: string[];
          ackedCount?: number;
        };
        if (Array.isArray(ackJson.ackedIds)) {
          ackedIds.push(...ackJson.ackedIds);
          ackedCount = ackJson.ackedIds.length;
        } else {
          ackedIds.push(...ackCandidateIds);
          ackedCount = ackCandidateIds.length;
        }
      } else {
        errors.push(`Edge ack failed with HTTP ${ackResp.status}.`);
      }
    } catch (err) {
      errors.push(
        `Edge ack network error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  if (processedCount > 0 || ackedCount > 0) {
    await orchestrator.appendAudit({
      actorId: 'ops-telegram-router',
      eventType: 'EDGE_DRAINED',
      targetId: 'cloudflare_edge',
      outcome: errors.length === 0 ? 'ALLOW' : 'INFO',
      details: `Drained ${processedCount} Cloudflare D1 event(s) (telegram=${telegramProcessed}, leads=${leadsImported}, dupes=${skippedDuplicates}, acked=${ackedCount}).`,
    });
  }

  return {
    ok: errors.length === 0,
    skipped: false,
    edgeUrl,
    fetchedCount: events.length,
    processedCount,
    skippedDuplicates,
    telegramProcessed,
    leadsImported,
    ackedCount,
    ackedIds,
    errors,
    drainedAt,
  };
}
