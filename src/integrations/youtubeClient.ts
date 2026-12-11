/**
 * CorpOS v4.0.0 YouTube Data API v3 Adapter (`src/integrations/youtubeClient.ts`).
 *
 * Zero-dependency native `fetch()` adapter.
 * - Reads OAuth bearer token strictly from `CORPOS_YOUTUBE_TOKEN` (never stored in SQLite or Git).
 * - `fetchChannelStats()` reads channel subscriber/view/video counts via
 *   `https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true`.
 * - `prepareVideoDraft()` validates YouTube metadata limits (title <= 100 chars,
 *   description <= 5000 chars), enforces `privacyStatus: 'private'` safety default,
 *   enforces the 10,000 units/day quota guard, and stores the draft in `content_calendar`.
 */

import { generateId, nowIso } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import { scanForSecrets } from '../core/security.ts';
import type {
  ContentCalendarItem,
  YouTubeChannelStats,
  YouTubeVideoDraftMetadata,
  YouTubeVideoDraftResult,
} from '../core/types.ts';

export const YOUTUBE_DAILY_QUOTA_LIMIT = 10000;
export const YOUTUBE_STATS_QUOTA_COST = 1;
export const YOUTUBE_DRAFT_UPLOAD_QUOTA_COST = 1600;
export const YOUTUBE_MAX_TITLE_LEN = 100;
export const YOUTUBE_MAX_DESCRIPTION_LEN = 5000;

const YOUTUBE_CHANNELS_STATS_URL =
  'https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true';

export interface YouTubeClientOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: Date;
  quotaUnitsCost?: number;
}

export interface PrepareVideoDraftInput {
  title: string;
  description: string;
  tags?: string[];
  script?: string;
  campaign?: string;
  scheduledFor?: string | null;
  privacyStatus?: string;
}

function resolveEnv(
  override?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  if (override) return override;
  if (typeof process !== 'undefined' && process.env) {
    return process.env;
  }
  return {};
}

function utcDateKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function getYouTubeDailyQuotaState(
  orchestrator: CorpOSOrchestrator,
  now = new Date(),
): { dateKey: string; unitsUsed: number; remaining: number } {
  const dateKey = utcDateKey(now);
  const record = orchestrator
    .getState()
    .integrations.find((i) => i.integrationId === 'youtube_oauth');
  const summary = record?.quotaSummary ?? {};
  const storedDate = typeof summary.dateKey === 'string' ? summary.dateKey : '';
  const storedUnits =
    storedDate === dateKey && typeof summary.unitsUsed === 'number'
      ? Math.max(0, Math.floor(summary.unitsUsed))
      : 0;
  return {
    dateKey,
    unitsUsed: storedUnits,
    remaining: Math.max(0, YOUTUBE_DAILY_QUOTA_LIMIT - storedUnits),
  };
}

async function recordYouTubeQuotaUsage(
  orchestrator: CorpOSOrchestrator,
  addedUnits: number,
  now = new Date(),
  statusOverride?: 'CONNECTED' | 'ERROR',
): Promise<{ unitsUsed: number; remaining: number }> {
  const current = getYouTubeDailyQuotaState(orchestrator, now);
  const nextUnits = current.unitsUsed + Math.max(0, Math.floor(addedUnits));
  const remaining = Math.max(0, YOUTUBE_DAILY_QUOTA_LIMIT - nextUnits);
  const ts = now.toISOString();

  const existing = orchestrator
    .getState()
    .integrations.find((i) => i.integrationId === 'youtube_oauth');
  if (existing) {
    await orchestrator.storage.upsertIntegration({
      ...existing,
      status: statusOverride ?? existing.status,
      lastTestedAt: statusOverride ? ts : existing.lastTestedAt,
      lastError: statusOverride === 'CONNECTED' ? null : existing.lastError,
      quotaSummary: {
        ...existing.quotaSummary,
        tier: '₹0 Free Quota',
        limit: '10,000 units/day',
        dateKey: current.dateKey,
        unitsUsed: nextUnits,
        unitsRemaining: remaining,
      },
      updatedAt: ts,
    });
  }
  return { unitsUsed: nextUnits, remaining };
}

export async function fetchChannelStats(
  orchestrator: CorpOSOrchestrator,
  options: YouTubeClientOptions = {},
): Promise<YouTubeChannelStats> {
  const nowDate = options.now ?? new Date();
  const fetchedAt = nowDate.toISOString();
  const cost =
    typeof options.quotaUnitsCost === 'number' && options.quotaUnitsCost >= 0
      ? options.quotaUnitsCost
      : YOUTUBE_STATS_QUOTA_COST;

  const quota = getYouTubeDailyQuotaState(orchestrator, nowDate);
  if (quota.unitsUsed + cost > YOUTUBE_DAILY_QUOTA_LIMIT) {
    return {
      ok: false,
      subscriberCount: 0,
      viewCount: 0,
      videoCount: 0,
      quotaUnitsUsed: quota.unitsUsed,
      quotaUnitsRemaining: quota.remaining,
      fetchedAt,
      error: `YouTube daily quota guard triggered (${quota.unitsUsed}/${YOUTUBE_DAILY_QUOTA_LIMIT} units used; request needs ${cost}).`,
    };
  }

  const env = resolveEnv(options.env);
  const token = (env.CORPOS_YOUTUBE_TOKEN || '').trim();
  if (!token) {
    return {
      ok: false,
      subscriberCount: 0,
      viewCount: 0,
      videoCount: 0,
      quotaUnitsUsed: quota.unitsUsed,
      quotaUnitsRemaining: quota.remaining,
      fetchedAt,
      error:
        'CORPOS_YOUTUBE_TOKEN is not configured in environment. Export a scoped YouTube Data API v3 OAuth token without storing it in SQLite or Git.',
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const resp = await fetchImpl(YOUTUBE_CHANNELS_STATS_URL, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        subscriberCount: 0,
        viewCount: 0,
        videoCount: 0,
        quotaUnitsUsed: quota.unitsUsed,
        quotaUnitsRemaining: quota.remaining,
        fetchedAt,
        error: `YouTube Data API v3 returned HTTP ${resp.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`,
      };
    }

    const payload = (await resp.json().catch(() => ({}))) as {
      items?: Array<{
        id?: string;
        statistics?: {
          subscriberCount?: string;
          viewCount?: string;
          videoCount?: string;
        };
      }>;
    };

    const channel = payload.items?.[0];
    const stats = channel?.statistics ?? {};
    const subscriberCount = Number(stats.subscriberCount ?? 0) || 0;
    const viewCount = Number(stats.viewCount ?? 0) || 0;
    const videoCount = Number(stats.videoCount ?? 0) || 0;

    const updatedQuota = await recordYouTubeQuotaUsage(
      orchestrator,
      cost,
      nowDate,
      'CONNECTED',
    );

    await orchestrator.appendAudit({
      actorId: 'mkt-seo',
      eventType: 'YOUTUBE_STATS_FETCHED',
      targetId: channel?.id || 'youtube:mine',
      outcome: 'ALLOW',
      details: `Fetched YouTube channel stats (${subscriberCount} subscribers, ${viewCount} views, ${videoCount} videos; quota ${updatedQuota.unitsUsed}/${YOUTUBE_DAILY_QUOTA_LIMIT}).`,
    });

    return {
      ok: true,
      channelId: channel?.id,
      subscriberCount,
      viewCount,
      videoCount,
      quotaUnitsUsed: updatedQuota.unitsUsed,
      quotaUnitsRemaining: updatedQuota.remaining,
      fetchedAt,
    };
  } catch (err) {
    return {
      ok: false,
      subscriberCount: 0,
      viewCount: 0,
      videoCount: 0,
      quotaUnitsUsed: quota.unitsUsed,
      quotaUnitsRemaining: quota.remaining,
      fetchedAt,
      error: `YouTube Data API v3 request failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function prepareVideoDraft(
  orchestrator: CorpOSOrchestrator,
  input: PrepareVideoDraftInput,
  options: YouTubeClientOptions = {},
): Promise<YouTubeVideoDraftResult> {
  const nowDate = options.now ?? new Date();
  const ts = nowDate.toISOString() || nowIso();
  const cost =
    typeof options.quotaUnitsCost === 'number' && options.quotaUnitsCost >= 0
      ? options.quotaUnitsCost
      : YOUTUBE_DRAFT_UPLOAD_QUOTA_COST;

  const quota = getYouTubeDailyQuotaState(orchestrator, nowDate);
  if (quota.unitsUsed + cost > YOUTUBE_DAILY_QUOTA_LIMIT) {
    await orchestrator.appendAudit({
      actorId: 'mkt-content',
      eventType: 'SECURITY_DENY',
      targetId: 'youtube:quota',
      outcome: 'DENY',
      details: `YouTube video draft blocked by 10,000 units/day quota guard (${quota.unitsUsed} used + ${cost} requested > ${YOUTUBE_DAILY_QUOTA_LIMIT}).`,
    });
    return {
      ok: false,
      quotaUnitsUsed: quota.unitsUsed,
      quotaUnitsRemaining: quota.remaining,
      error: `YouTube daily quota limit exceeded (${quota.unitsUsed}/${YOUTUBE_DAILY_QUOTA_LIMIT} units used; draft requires ${cost} units).`,
    };
  }

  const title = String(input.title || '').trim();
  const description = String(input.description || '').trim();
  const script = String(input.script || '').trim();
  const tags = (input.tags || [])
    .map((t) => String(t).trim())
    .filter(Boolean)
    .slice(0, 20);

  if (!title) {
    return {
      ok: false,
      quotaUnitsUsed: quota.unitsUsed,
      quotaUnitsRemaining: quota.remaining,
      error: 'YouTube video title is required.',
    };
  }
  if (title.length > YOUTUBE_MAX_TITLE_LEN) {
    return {
      ok: false,
      quotaUnitsUsed: quota.unitsUsed,
      quotaUnitsRemaining: quota.remaining,
      error: `YouTube video title exceeds ${YOUTUBE_MAX_TITLE_LEN} character limit (${title.length} chars).`,
    };
  }
  if (description.length > YOUTUBE_MAX_DESCRIPTION_LEN) {
    return {
      ok: false,
      quotaUnitsUsed: quota.unitsUsed,
      quotaUnitsRemaining: quota.remaining,
      error: `YouTube video description exceeds ${YOUTUBE_MAX_DESCRIPTION_LEN} character limit (${description.length} chars).`,
    };
  }

  // Pre-Model / Outbound DLP scan before saving draft
  const scan = scanForSecrets(`${title}\n${description}\n${tags.join(', ')}\n${script}`);
  if (!scan.clean) {
    await orchestrator.appendAudit({
      actorId: 'mkt-content',
      eventType: 'DLP_BLOCK',
      targetId: 'youtube:draft',
      outcome: 'DENY',
      details: `YouTube draft blocked by DLP scanner (${scan.findings.length} secret finding(s)).`,
    });
    return {
      ok: false,
      quotaUnitsUsed: quota.unitsUsed,
      quotaUnitsRemaining: quota.remaining,
      error: 'YouTube video draft blocked: detected secret credentials in metadata or script.',
    };
  }

  // Safety invariant: always enforce privacyStatus = 'private' for autonomous drafts
  const metadata: YouTubeVideoDraftMetadata = {
    title,
    description,
    tags,
    privacyStatus: 'private',
    quotaUnitsCost: cost,
  };

  const updatedQuota = await recordYouTubeQuotaUsage(orchestrator, cost, nowDate);

  const itemId = generateId('yt-draft');
  const draftBody = [
    `[YouTube Metadata | privacyStatus: private | quotaReserved: ${cost}u]`,
    description,
    script ? `\n--- SCRIPT ---\n${script}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const contentItem: ContentCalendarItem = {
    itemId,
    campaign: (input.campaign || 'YouTube Studio Pipeline').trim(),
    channel: 'youtube',
    title,
    seoKeywords: tags.join(', ') || 'youtube, local-first, automation',
    draftBody,
    status: 'DRAFT',
    approvalId: null,
    scheduledFor:
      input.scheduledFor ??
      new Date(nowDate.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    createdAt: ts,
  };

  await orchestrator.storage.upsertContentItem(contentItem);

  await orchestrator.appendAudit({
    actorId: 'mkt-content',
    eventType: 'YOUTUBE_DRAFT_PREPARED',
    targetId: itemId,
    outcome: 'ALLOW',
    details: `Prepared private YouTube video draft "${title}" (privacyStatus=private, ${tags.length} tags, quota ${updatedQuota.unitsUsed}/${YOUTUBE_DAILY_QUOTA_LIMIT}).`,
  });

  return {
    ok: true,
    contentItem,
    metadata,
    quotaUnitsUsed: updatedQuota.unitsUsed,
    quotaUnitsRemaining: updatedQuota.remaining,
  };
}
