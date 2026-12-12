/**
 * CorpOS v4.6.0 monid.ai Free Social API Adapter (`src/integrations/monidClient.ts`).
 *
 * Official `$0.00` Monid REST API protocol:
 *   - `POST https://api.monid.ai/v1/run`
 *     - Headers: `Authorization: Bearer <CORPOS_MONID_KEY>`, `Content-Type: application/json`
 *     - Body: `{ provider: "sft", endpoint: "/free/youtube/search" | "/free/youtube/transcript" | "/free/reddit/search", input: { ... } }`
 *   - Supports both synchronous results (`output` / `result` / `data` / `items` / `videos` / `text`)
 *     and asynchronous run polling via `GET https://api.monid.ai/v1/runs/<runId>` (up to 12 attempts, 1.5s backoff).
 *
 * Used by Agent #39 `Karan (Academy Scout)`:
 * - 100% pure built-in `fetch()`, zero external npm packages, strictly ₹0/month.
 * - Reads `CORPOS_MONID_KEY` strictly from `env` / `process.env`; NEVER persists or logs it.
 * - Enforces daily free-tier cap (`40 calls/day` keyed by UTC `YYYY-MM-DD`) in SQLite `academy_quota`.
 * - Strips prompt-injection directives from 100% of external titles, transcripts, and Reddit posts
 *   and tags every returned item `{ trustLevel: 'EXTERNAL_UNTRUSTED', sourceUrl, fetchedAt }`.
 * - Gracefully handles 404 / unconfigured / offline mode without throwing or crashing.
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

export const MONID_API_BASE_URL = 'https://api.monid.ai/v1';
export const MONID_RUN_URL = `${MONID_API_BASE_URL}/run`;
export const MONID_BASE_URL = MONID_API_BASE_URL;
export const MONID_PROVIDER = 'sft';
export const MONID_DAILY_CAP = 40;
export const MONID_TIMEOUT_MS = 15_000;
export const MONID_POLL_MAX_ATTEMPTS = 12;
export const MONID_POLL_BACKOFF_MS = 1_500;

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
  /** Override async poll backoff in ms (defaults to 0ms when fetchImpl is mocked, 1500ms live). */
  pollDelayMs?: number;
}

export interface MonidYoutubeSearchResponse {
  ok: boolean;
  items: MonidSearchItem[];
  callsUsedToday: number;
  dailyCap: number;
  capReached: boolean;
  unconfigured: boolean;
  injectionsStrippedTotal: number;
  statusCode?: number;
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
  statusCode?: number;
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

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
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

const ASYNC_PENDING_STATUSES = new Set(['PENDING', 'RUNNING', 'QUEUED', 'IN_PROGRESS', 'PROCESSING']);
const ASYNC_DONE_STATUSES = new Set(['COMPLETED', 'SUCCEEDED', 'SUCCESS', 'DONE']);
const ASYNC_FAIL_STATUSES = new Set(['FAILED', 'ERROR', 'CANCELLED', 'CANCELED', 'TIMED_OUT']);

function hasDirectPayloadFields(obj: Record<string, unknown>): boolean {
  return (
    obj.output !== undefined ||
    obj.result !== undefined ||
    obj.data !== undefined ||
    obj.items !== undefined ||
    obj.videos !== undefined ||
    obj.posts !== undefined ||
    obj.results !== undefined ||
    obj.text !== undefined ||
    obj.transcript !== undefined ||
    obj.segments !== undefined
  );
}

function unwrapRunOutput(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return raw;
  }
  const rec = raw as Record<string, unknown>;
  if (rec.output !== undefined && rec.output !== null) {
    return unwrapRunOutput(rec.output);
  }
  if (rec.result !== undefined && rec.result !== null) {
    return unwrapRunOutput(rec.result);
  }
  if (rec.data !== undefined && rec.data !== null) {
    return unwrapRunOutput(rec.data);
  }
  return rec;
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MONID_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Invokes `POST https://api.monid.ai/v1/run` for a `$0.00` `sft` endpoint,
 * automatically handling both synchronous output and async `GET /v1/runs/<runId>` polling.
 */
async function monidRunEndpoint(
  endpoint: '/free/youtube/search' | '/free/youtube/transcript' | '/free/reddit/search',
  input: Record<string, unknown>,
  options: MonidCallOptions,
): Promise<{
  ok: boolean;
  data?: unknown;
  callsUsedToday: number;
  capReached: boolean;
  unconfigured: boolean;
  statusCode?: number;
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
  const pollDelayMs =
    options.pollDelayMs !== undefined
      ? Math.max(0, options.pollDelayMs)
      : options.fetchImpl
        ? 0
        : MONID_POLL_BACKOFF_MS;

  try {
    const res = await fetchWithTimeout(fetchImpl, MONID_RUN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'CorpOS-Academy/4.6.0',
      },
      body: JSON.stringify({
        provider: MONID_PROVIDER,
        endpoint,
        input,
      }),
    });

    const usedAfter = await incrementDailyUsage(dateKey, options.storage);

    if (!res.ok) {
      return {
        ok: false,
        callsUsedToday: usedAfter,
        capReached: usedAfter >= MONID_DAILY_CAP,
        unconfigured: false,
        statusCode: res.status,
        error: `monid.ai HTTP ${res.status}`,
      };
    }

    let rawData: unknown = null;
    try {
      rawData = await res.json();
    } catch {
      return {
        ok: false,
        callsUsedToday: usedAfter,
        capReached: usedAfter >= MONID_DAILY_CAP,
        unconfigured: false,
        statusCode: res.status,
        error: 'monid.ai returned invalid JSON',
      };
    }

    // Check if the response is an asynchronous run requiring polling on GET /v1/runs/<runId>
    if (rawData && typeof rawData === 'object' && !Array.isArray(rawData)) {
      const rec = rawData as Record<string, unknown>;
      const statusUpper = String(rec.status ?? '').trim().toUpperCase();
      const runId = String(rec.runId ?? rec.run_id ?? (!hasDirectPayloadFields(rec) ? rec.id ?? '' : '')).trim();

      if (ASYNC_FAIL_STATUSES.has(statusUpper)) {
        return {
          ok: false,
          callsUsedToday: usedAfter,
          capReached: false,
          unconfigured: false,
          error: String(rec.error ?? rec.message ?? `monid.ai run failed (${statusUpper})`),
        };
      }

      const needsPolling =
        Boolean(runId) &&
        (ASYNC_PENDING_STATUSES.has(statusUpper) || (!statusUpper && !hasDirectPayloadFields(rec)));

      if (needsPolling) {
        const pollUrl = `${MONID_API_BASE_URL}/runs/${encodeURIComponent(runId)}`;
        for (let attempt = 1; attempt <= MONID_POLL_MAX_ATTEMPTS; attempt += 1) {
          if (pollDelayMs > 0) {
            await sleep(pollDelayMs);
          }
          const pollRes = await fetchWithTimeout(fetchImpl, pollUrl, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${apiKey}`,
              Accept: 'application/json',
              'User-Agent': 'CorpOS-Academy/4.6.0',
            },
          });

          if (!pollRes.ok) {
            return {
              ok: false,
              callsUsedToday: usedAfter,
              capReached: false,
              unconfigured: false,
              statusCode: pollRes.status,
              error: `monid.ai run poll HTTP ${pollRes.status}`,
            };
          }

          let pollData: unknown = null;
          try {
            pollData = await pollRes.json();
          } catch {
            return {
              ok: false,
              callsUsedToday: usedAfter,
              capReached: false,
              unconfigured: false,
              error: 'monid.ai run poll returned invalid JSON',
            };
          }

          if (pollData && typeof pollData === 'object' && !Array.isArray(pollData)) {
            const pRec = pollData as Record<string, unknown>;
            const pStatus = String(pRec.status ?? '').trim().toUpperCase();
            if (ASYNC_DONE_STATUSES.has(pStatus) || (!ASYNC_PENDING_STATUSES.has(pStatus) && hasDirectPayloadFields(pRec))) {
              return {
                ok: true,
                data: unwrapRunOutput(pRec),
                callsUsedToday: usedAfter,
                capReached: false,
                unconfigured: false,
                statusCode: pollRes.status,
              };
            }
            if (ASYNC_FAIL_STATUSES.has(pStatus)) {
              return {
                ok: false,
                callsUsedToday: usedAfter,
                capReached: false,
                unconfigured: false,
                error: String(pRec.error ?? pRec.message ?? `monid.ai async run ${runId} ${pStatus}`),
              };
            }
          }
        }

        return {
          ok: false,
          callsUsedToday: usedAfter,
          capReached: false,
          unconfigured: false,
          error: `monid.ai async run ${runId} timed out after ${MONID_POLL_MAX_ATTEMPTS} polls`,
        };
      }
    }

    return {
      ok: true,
      data: unwrapRunOutput(rawData),
      callsUsedToday: usedAfter,
      capReached: false,
      unconfigured: false,
      statusCode: res.status,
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
  }
}

function extractVideoId(videoIdOrUrl: string): string {
  const trimmed = videoIdOrUrl.trim();
  const urlMatch = trimmed.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([a-zA-Z0-9_-]{6,})/);
  if (urlMatch) return urlMatch[1];
  return trimmed;
}

/**
 * Searches YouTube via official Monid `$0.00` endpoint (`POST /v1/run` -> `/free/youtube/search`).
 */
export async function searchYoutubeMonid(
  query: string,
  options: MonidCallOptions = {},
): Promise<MonidYoutubeSearchResponse> {
  const limit = Math.max(1, Math.min(10, Math.floor(options.limit ?? 5)));
  const cleanQuery = query.trim().slice(0, 200);

  const resp = await monidRunEndpoint(
    '/free/youtube/search',
    { query: cleanQuery, limit },
    options,
  );
  if (!resp.ok) {
    return {
      ok: false,
      items: [],
      callsUsedToday: resp.callsUsedToday,
      dailyCap: MONID_DAILY_CAP,
      capReached: resp.capReached,
      unconfigured: resp.unconfigured,
      injectionsStrippedTotal: 0,
      statusCode: resp.statusCode,
      error: resp.error,
    };
  }

  const fetchedAt = nowIso();
  const payload = resp.data as Record<string, unknown> | unknown[];
  const rawList: unknown[] = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as Record<string, unknown>)?.videos)
      ? ((payload as Record<string, unknown>).videos as unknown[])
      : Array.isArray((payload as Record<string, unknown>)?.items)
        ? ((payload as Record<string, unknown>).items as unknown[])
        : Array.isArray((payload as Record<string, unknown>)?.results)
          ? ((payload as Record<string, unknown>).results as unknown[])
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
      String(rec.channel ?? rec.author ?? rec.channelTitle ?? 'Unknown Channel'),
    );
    const snippetClean = stripAcademyPromptInjections(
      String(rec.text ?? rec.description ?? rec.snippet ?? rec.summary ?? ''),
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
    statusCode: resp.statusCode,
  };
}

/**
 * Fetches a YouTube video transcript via official Monid `$0.00` endpoint
 * (`POST /v1/run` -> `/free/youtube/transcript`).
 */
export async function getYoutubeTranscriptMonid(
  videoIdOrUrl: string,
  options: MonidCallOptions = {},
): Promise<MonidTranscriptResult & { statusCode?: number }> {
  const trimmedInput = videoIdOrUrl.trim();
  const videoId = extractVideoId(trimmedInput);
  const sourceUrl = /^https?:\/\//i.test(trimmedInput)
    ? trimmedInput
    : `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;

  const fetchedAt = nowIso();
  const resp = await monidRunEndpoint(
    '/free/youtube/transcript',
    { video: trimmedInput, language: 'en' },
    options,
  );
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
      statusCode: resp.statusCode,
      error: resp.error,
    };
  }

  const rec = (resp.data && typeof resp.data === 'object'
    ? resp.data
    : {}) as Record<string, unknown>;

  let rawTranscript = '';
  if (typeof rec.text === 'string' && rec.text.trim().length > 0) {
    rawTranscript = rec.text;
  } else if (typeof rec.transcript === 'string' && rec.transcript.trim().length > 0) {
    rawTranscript = rec.transcript;
  } else if (Array.isArray(rec.segments)) {
    rawTranscript = rec.segments
      .map((seg) =>
        seg && typeof seg === 'object' ? String((seg as Record<string, unknown>).text ?? '') : '',
      )
      .filter(Boolean)
      .join(' ');
  } else if (Array.isArray(rec.transcript)) {
    rawTranscript = rec.transcript
      .map((seg) =>
        seg && typeof seg === 'object'
          ? String((seg as Record<string, unknown>).text ?? '')
          : String(seg ?? ''),
      )
      .filter(Boolean)
      .join(' ');
  }

  const titleClean = stripAcademyPromptInjections(String(rec.title ?? `Video ${videoId}`));
  const transcriptClean = stripAcademyPromptInjections(rawTranscript);
  const resolvedUrl =
    typeof rec.url === 'string' && /^https?:\/\//i.test(rec.url) ? rec.url : sourceUrl;

  return {
    ok: true,
    videoId: String(rec.videoId ?? videoId).trim() || videoId,
    title: titleClean.text || `Video ${videoId}`,
    transcript: transcriptClean.text,
    sourceUrl: resolvedUrl,
    trustLevel: 'EXTERNAL_UNTRUSTED',
    fetchedAt,
    injectionsStripped: titleClean.injectionsStripped + transcriptClean.injectionsStripped,
    statusCode: resp.statusCode,
  };
}

/**
 * Searches Reddit discussions via official Monid `$0.00` endpoint
 * (`POST /v1/run` -> `/free/reddit/search`).
 */
export async function searchRedditMonid(
  query: string,
  options: MonidCallOptions = {},
): Promise<MonidRedditSearchResponse> {
  const limit = Math.max(1, Math.min(10, Math.floor(options.limit ?? 5)));
  const cleanQuery = query.trim().slice(0, 200);

  const resp = await monidRunEndpoint(
    '/free/reddit/search',
    { query: cleanQuery, limit },
    options,
  );
  if (!resp.ok) {
    return {
      ok: false,
      posts: [],
      callsUsedToday: resp.callsUsedToday,
      dailyCap: MONID_DAILY_CAP,
      capReached: resp.capReached,
      unconfigured: resp.unconfigured,
      injectionsStrippedTotal: 0,
      statusCode: resp.statusCode,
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
    statusCode: resp.statusCode,
  };
}
