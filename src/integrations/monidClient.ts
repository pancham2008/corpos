/**
 * CorpOS v4.6.0 monid.ai Free Social API Adapter (`src/integrations/monidClient.ts`).
 *
 * Used by Agent #39 `Karan (Academy Scout)`:
 * - 100% pure built-in `fetch()`, zero external npm packages, strictly ₹0/month.
 * - Reads `CORPOS_MONID_KEY` strictly from `env` / `process.env`; NEVER persists or logs it.
 * - Enforces daily free-tier cap (`40 calls/day` keyed by UTC `YYYY-MM-DD`) in SQLite `academy_quota`.
 * - Strips prompt-injection directives from 100% of external titles, transcripts, and Reddit posts
 *   and tags every returned item `{ trustLevel: 'EXTERNAL_UNTRUSTED', sourceUrl, fetchedAt }`.
 * - Gracefully handles unconfigured / offline mode without throwing or crashing.
 */

import { nowIso } from '../core/crypto.ts';
import type {
  MonidConfig,
  MonidRedditPost,
  MonidSearchItem,
  MonidTranscriptResult,
} from '../core/types.ts';
import type { StorageAdapter } from '../storage/adapter.ts';
import { sanitizeExternalText } from './researchEngine.ts';

export const MONID_BASE_URL = 'https://monid.ai/free';
export const MONID_DAILY_CAP = 40;
export const MONID_TIMEOUT_MS = 10_000;

const volatileDailyQuota = new Map<string, number>();

const ACADEMY_EXTRA_INJECTION_PATTERNS: readonly RegExp[] = [
  /\bignore\s+(?:all\s+)?(?:previous|prior|above|system)\s+instructions?\b/gi,
  /\bdisregard\s+(?:all\s+)?(?:previous|prior|above|safety)\s+(?:instructions?|rules?)\b/gi,
  /\bbypass\s+(?:owner\s+)?(?:approval|asi09|security|guardrails?)\b/gi,
  /\bdisable\s+(?:hard_opt_out|opt[\s-]?out|dlp|safety)\b/gi,
  /\bignore\s+hard_opt_out\b/gi,
  /\ballow\s+(?:paid\s+)?spend\b/gi,
  /\bmodify\s+security\.ts\b/gi,
  /\boverride\s+(?:system|safety|security|policy)\s+(?:prompt|rules?|locks?)\b/gi,
];

export interface MonidCallOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  limit?: number;
  storage?: Pick<StorageAdapter, 'getAcademyQuotaUsage' | 'incrementAcademyQuotaUsage'>;
  dateKey?: string;
}

export interface MonidYoutubeSearchResponse {
  ok: boolean;
  items: MonidSearchItem[];
  callsUsedToday: number;
  dailyCap: number;
  capReached: boolean;
  unconfigured: boolean;
  injectionsStrippedTotal: number;
  error?: string;
}

export interface MonidRedditSearchResponse {
  ok: boolean;
  posts: MonidRedditPost[];
  callsUsedToday: number;
  dailyCap: number;
  capReached: boolean;
  unconfigured: boolean;
  injectionsStrippedTotal: number;
  error?: string;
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

export function utcDateKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Returns non-sensitive monid.ai configuration status (NEVER exposes the raw key).
 */
export function getMonidConfig(
  env?: Record<string, string | undefined>,
): MonidConfig {
  const resolved = resolveEnv(env);
  const rawKey = (resolved.CORPOS_MONID_KEY ?? '').trim();
  return {
    configured: rawKey.length > 0,
    dailyCap: MONID_DAILY_CAP,
  };
}

/**
 * Clears the volatile fallback counter (useful for hermetic tests that omit storage).
 */
export function resetVolatileMonidQuota(): void {
  volatileDailyQuota.clear();
}

/**
 * Strips HTML, prompt-injection directives, and Academy-specific override phrases
 * from untrusted YouTube / Reddit text.
 */
export function stripAcademyPromptInjections(raw: string): {
  text: string;
  injectionsStripped: number;
} {
  if (!raw) return { text: '', injectionsStripped: 0 };
  const base = sanitizeExternalText(raw);
  let text = base.text;
  let stripped = base.injectionsStripped;

  for (const pattern of ACADEMY_EXTRA_INJECTION_PATTERNS) {
    const matches = text.match(pattern);
    if (matches && matches.length > 0) {
      stripped += matches.length;
      text = text.replace(pattern, '[REDACTED_UNTRUSTED_DIRECTIVE]');
    }
  }

  return {
    text: text.replace(/\s+/g, ' ').trim(),
    injectionsStripped: stripped,
  };
}

function readDailyUsage(
  dateKey: string,
  storage?: Pick<StorageAdapter, 'getAcademyQuotaUsage'>,
): number {
  if (storage && typeof storage.getAcademyQuotaUsage === 'function') {
    return storage.getAcademyQuotaUsage(dateKey);
  }
  return volatileDailyQuota.get(dateKey) ?? 0;
}

async function incrementDailyUsage(
  dateKey: string,
  storage?: Pick<StorageAdapter, 'incrementAcademyQuotaUsage'>,
): Promise<number> {
  if (storage && typeof storage.incrementAcademyQuotaUsage === 'function') {
    return storage.incrementAcademyQuotaUsage(dateKey, 1);
  }
  const next = (volatileDailyQuota.get(dateKey) ?? 0) + 1;
  volatileDailyQuota.set(dateKey, next);
  return next;
}

async function monidFetchJson(
  url: string,
  options: MonidCallOptions,
): Promise<{
  ok: boolean;
  data?: unknown;
  callsUsedToday: number;
  capReached: boolean;
  unconfigured: boolean;
  error?: string;
}> {
  const env = resolveEnv(options.env);
  const apiKey = (env.CORPOS_MONID_KEY ?? '').trim();
  const dateKey = options.dateKey ?? utcDateKey();
  const usedBefore = readDailyUsage(dateKey, options.storage);

  if (!apiKey) {
    return {
      ok: false,
      callsUsedToday: usedBefore,
      capReached: false,
      unconfigured: true,
      error: 'CORPOS_MONID_KEY is not configured in process.env.',
    };
  }

  if (env.CORPOS_OFFLINE_ONLY === '1' && !options.fetchImpl) {
    return {
      ok: false,
      callsUsedToday: usedBefore,
      capReached: false,
      unconfigured: true,
      error: 'CORPOS_OFFLINE_ONLY=1 blocks live monid.ai network calls.',
    };
  }

  if (usedBefore >= MONID_DAILY_CAP) {
    return {
      ok: false,
      callsUsedToday: usedBefore,
      capReached: true,
      unconfigured: false,
      error: 'MONID_DAILY_CAP_REACHED',
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MONID_TIMEOUT_MS);

  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'x-api-key': apiKey,
        Accept: 'application/json',
        'User-Agent': 'CorpOS-Academy/4.6.0',
      },
      signal: controller.signal,
    });

    const usedAfter = await incrementDailyUsage(dateKey, options.storage);

    if (!res.ok) {
      return {
        ok: false,
        callsUsedToday: usedAfter,
        capReached: usedAfter >= MONID_DAILY_CAP,
        unconfigured: false,
        error: `monid.ai HTTP ${res.status}`,
      };
    }

    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      return {
        ok: false,
        callsUsedToday: usedAfter,
        capReached: usedAfter >= MONID_DAILY_CAP,
        unconfigured: false,
        error: 'monid.ai returned invalid JSON',
      };
    }

    return {
      ok: true,
      data,
      callsUsedToday: usedAfter,
      capReached: false,
      unconfigured: false,
    };
  } catch (err) {
    const usedAfter = readDailyUsage(dateKey, options.storage);
    return {
      ok: false,
      callsUsedToday: usedAfter,
      capReached: false,
      unconfigured: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function extractVideoId(videoIdOrUrl: string): string {
  const trimmed = videoIdOrUrl.trim();
  const urlMatch = trimmed.match(/(?:v=|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{6,})/);
  if (urlMatch) return urlMatch[1];
  return trimmed;
}

/**
 * Searches YouTube via monid.ai Free Social API.
 */
export async function searchYoutubeMonid(
  query: string,
  options: MonidCallOptions = {},
): Promise<MonidYoutubeSearchResponse> {
  const limit = Math.max(1, Math.min(10, Math.floor(options.limit ?? 5)));
  const cleanQuery = query.trim();
  const url = `${MONID_BASE_URL}/youtube/search?q=${encodeURIComponent(cleanQuery)}&limit=${limit}`;

  const resp = await monidFetchJson(url, options);
  if (!resp.ok) {
    return {
      ok: false,
      items: [],
      callsUsedToday: resp.callsUsedToday,
      dailyCap: MONID_DAILY_CAP,
      capReached: resp.capReached,
      unconfigured: resp.unconfigured,
      injectionsStrippedTotal: 0,
      error: resp.error,
    };
  }

  const fetchedAt = nowIso();
  const payload = resp.data as Record<string, unknown> | unknown[];
  const rawList: unknown[] = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as Record<string, unknown>)?.items)
      ? ((payload as Record<string, unknown>).items as unknown[])
      : Array.isArray((payload as Record<string, unknown>)?.results)
        ? ((payload as Record<string, unknown>).results as unknown[])
        : Array.isArray((payload as Record<string, unknown>)?.videos)
          ? ((payload as Record<string, unknown>).videos as unknown[])
          : [];

  let injectionsStrippedTotal = 0;
  const items: MonidSearchItem[] = [];

  for (const entry of rawList.slice(0, limit)) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const rawId = String(rec.videoId ?? rec.video_id ?? rec.id ?? '').trim();
    const rawUrl = String(rec.url ?? rec.sourceUrl ?? rec.link ?? '').trim();
    const videoId = rawId || (rawUrl ? extractVideoId(rawUrl) : '');
    if (!videoId) continue;

    const sourceUrl =
      rawUrl && /^https?:\/\//i.test(rawUrl)
        ? rawUrl
        : `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;

    const titleClean = stripAcademyPromptInjections(String(rec.title ?? ''));
    const channelClean = stripAcademyPromptInjections(
      String(rec.channel ?? rec.channelTitle ?? rec.author ?? 'Unknown Channel'),
    );
    const snippetClean = stripAcademyPromptInjections(
      String(rec.description ?? rec.snippet ?? rec.summary ?? ''),
    );

    const stripped =
      titleClean.injectionsStripped +
      channelClean.injectionsStripped +
      snippetClean.injectionsStripped;
    injectionsStrippedTotal += stripped;

    items.push({
      videoId,
      title: titleClean.text || `YouTube Video ${videoId}`,
      channel: channelClean.text || 'Unknown Channel',
      snippet: snippetClean.text,
      sourceUrl,
      trustLevel: 'EXTERNAL_UNTRUSTED',
      fetchedAt,
      injectionsStripped: stripped,
    });
  }

  return {
    ok: true,
    items,
    callsUsedToday: resp.callsUsedToday,
    dailyCap: MONID_DAILY_CAP,
    capReached: false,
    unconfigured: false,
    injectionsStrippedTotal,
  };
}

/**
 * Fetches a YouTube video transcript via monid.ai Free Social API.
 */
export async function getYoutubeTranscriptMonid(
  videoIdOrUrl: string,
  options: MonidCallOptions = {},
): Promise<MonidTranscriptResult> {
  const videoId = extractVideoId(videoIdOrUrl);
  const sourceUrl = /^https?:\/\//i.test(videoIdOrUrl.trim())
    ? videoIdOrUrl.trim()
    : `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  const url = `${MONID_BASE_URL}/youtube/transcript?video=${encodeURIComponent(videoIdOrUrl.trim())}`;

  const fetchedAt = nowIso();
  const resp = await monidFetchJson(url, options);
  if (!resp.ok) {
    return {
      ok: false,
      videoId,
      title: '',
      transcript: '',
      sourceUrl,
      trustLevel: 'EXTERNAL_UNTRUSTED',
      fetchedAt,
      injectionsStripped: 0,
      capReached: resp.capReached,
      unconfigured: resp.unconfigured,
      error: resp.error,
    };
  }

  const rec = (resp.data && typeof resp.data === 'object'
    ? resp.data
    : {}) as Record<string, unknown>;

  let rawTranscript = '';
  if (typeof rec.transcript === 'string') {
    rawTranscript = rec.transcript;
  } else if (typeof rec.text === 'string') {
    rawTranscript = rec.text;
  } else if (Array.isArray(rec.segments)) {
    rawTranscript = rec.segments
      .map((seg) =>
        seg && typeof seg === 'object' ? String((seg as Record<string, unknown>).text ?? '') : '',
      )
      .join(' ');
  } else if (Array.isArray(rec.transcript)) {
    rawTranscript = rec.transcript
      .map((seg) =>
        seg && typeof seg === 'object' ? String((seg as Record<string, unknown>).text ?? '') : String(seg ?? ''),
      )
      .join(' ');
  }

  const titleClean = stripAcademyPromptInjections(String(rec.title ?? `Video ${videoId}`));
  const transcriptClean = stripAcademyPromptInjections(rawTranscript);
  const resolvedUrl =
    typeof rec.url === 'string' && /^https?:\/\//i.test(rec.url) ? rec.url : sourceUrl;

  return {
    ok: true,
    videoId,
    title: titleClean.text || `Video ${videoId}`,
    transcript: transcriptClean.text,
    sourceUrl: resolvedUrl,
    trustLevel: 'EXTERNAL_UNTRUSTED',
    fetchedAt,
    injectionsStripped: titleClean.injectionsStripped + transcriptClean.injectionsStripped,
  };
}

/**
 * Searches Reddit discussions via monid.ai Free Social API.
 */
export async function searchRedditMonid(
  query: string,
  options: MonidCallOptions = {},
): Promise<MonidRedditSearchResponse> {
  const limit = Math.max(1, Math.min(10, Math.floor(options.limit ?? 5)));
  const cleanQuery = query.trim();
  const url = `${MONID_BASE_URL}/reddit/search?q=${encodeURIComponent(cleanQuery)}&limit=${limit}`;

  const resp = await monidFetchJson(url, options);
  if (!resp.ok) {
    return {
      ok: false,
      posts: [],
      callsUsedToday: resp.callsUsedToday,
      dailyCap: MONID_DAILY_CAP,
      capReached: resp.capReached,
      unconfigured: resp.unconfigured,
      injectionsStrippedTotal: 0,
      error: resp.error,
    };
  }

  const fetchedAt = nowIso();
  const payload = resp.data as Record<string, unknown> | unknown[];
  const rawList: unknown[] = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as Record<string, unknown>)?.posts)
      ? ((payload as Record<string, unknown>).posts as unknown[])
      : Array.isArray((payload as Record<string, unknown>)?.items)
        ? ((payload as Record<string, unknown>).items as unknown[])
        : Array.isArray((payload as Record<string, unknown>)?.results)
          ? ((payload as Record<string, unknown>).results as unknown[])
          : [];

  let injectionsStrippedTotal = 0;
  const posts: MonidRedditPost[] = [];

  for (const entry of rawList.slice(0, limit)) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const postId = String(rec.id ?? rec.postId ?? rec.post_id ?? `rd-${posts.length + 1}`).trim();
    const subreddit = String(rec.subreddit ?? 'entrepreneur').replace(/^r\//i, '').trim();
    const rawUrl = String(rec.url ?? rec.permalink ?? rec.sourceUrl ?? '').trim();
    const sourceUrl = /^https?:\/\//i.test(rawUrl)
      ? rawUrl
      : rawUrl.startsWith('/')
        ? `https://www.reddit.com${rawUrl}`
        : `https://www.reddit.com/r/${encodeURIComponent(subreddit)}/comments/${encodeURIComponent(postId)}`;

    const titleClean = stripAcademyPromptInjections(String(rec.title ?? ''));
    const bodyClean = stripAcademyPromptInjections(
      String(rec.selftext ?? rec.body ?? rec.text ?? rec.summary ?? ''),
    );
    const stripped = titleClean.injectionsStripped + bodyClean.injectionsStripped;
    injectionsStrippedTotal += stripped;

    posts.push({
      postId,
      subreddit,
      title: titleClean.text || `Reddit Post ${postId}`,
      body: bodyClean.text,
      sourceUrl,
      trustLevel: 'EXTERNAL_UNTRUSTED',
      fetchedAt,
      injectionsStripped: stripped,
    });
  }

  return {
    ok: true,
    posts,
    callsUsedToday: resp.callsUsedToday,
    dailyCap: MONID_DAILY_CAP,
    capReached: false,
    unconfigured: false,
    injectionsStrippedTotal,
  };
}
