/**
 * CorpOS v4.3.0 Gmail OAuth Adapter (`src/integrations/gmailClient.ts`).
 *
 * Zero-dependency native `fetch()` adapter.
 * - Reads OAuth bearer token strictly from `CORPOS_GMAIL_TOKEN` (never stored in SQLite or Git).
 * - Runs Pre-Model / Outbound Secret Scanner (`ASI01`/`ASI06`) before any outbound call.
 * - Enforces Consent & Opt-Out Policy: hard-blocks if `opted_out === 1` or `consent_granted !== 1` (`SECURITY_DENY`).
 * - Evaluates `policyEngine` (`EMAIL_SEND` daily cap + recipient scope):
 *     * Autonomous sends pause at `ASI09` Approval Gate when outside scope (`internal@corpos.local`).
 *     * Explicit Owner-approved agency pipeline actions (`ownerApproved: true`) bypass only the
 *       `internal@corpos.local` scope restriction while still strictly enforcing Kill Switch,
 *       HARD_OPT_OUT, Outbound DLP, and daily frequency caps.
 * - Calls `https://gmail.googleapis.com/gmail/v1/users/me/messages/send` with RFC 2822 base64url payload and logs `GMAIL_SENT`.
 * - Reads inbound client replies via `GET https://gmail.googleapis.com/gmail/v1/users/me/messages`.
 */

import { generateId, sha256Canonical } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import { evaluateActionPolicy } from '../core/policyEngine.ts';
import { scanForSecrets } from '../core/security.ts';
import type {
  ApprovalTicket,
  EmailAttachment,
  GmailContactRecord,
  GmailReplyFetchResult,
  GmailReplyMessage,
  GmailSendResult,
} from '../core/types.ts';

const GMAIL_USER_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
const GMAIL_API_BASE = `${GMAIL_USER_BASE}/messages`;
const GMAIL_SEND_ENDPOINT = `${GMAIL_API_BASE}/send`;
const GOOGLE_OAUTH_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GMAIL_TOKEN_BUFFER_MS = 60_000;

const SIMPLE_EMAIL_RE = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]{2,}$/;

export type GmailAuthMode = 'AUTO_REFRESH_READY' | 'STATIC_TOKEN_ONLY' | 'UNCONFIGURED';

interface VolatileGmailTokenCache {
  accessToken: string;
  expiresAtMs: number;
  credentialFingerprint: string;
}

/**
 * Volatile process-local Gmail access token cache owned by Agent #38 (Aryan).
 * Strictly in-memory ONLY — NEVER persisted to SQLite, logs, or Git.
 */
let volatileGmailTokenCache: VolatileGmailTokenCache | null = null;

/**
 * Clears the process-local Gmail OAuth token cache (useful for hermetic tests).
 */
export function resetGmailTokenCache(): void {
  volatileGmailTokenCache = null;
}

export interface SendAuthorizedEmailInput {
  to: string;
  subject: string;
  body: string;
  /** Optional UTF-8 HTML email body. When provided, sends Content-Type: text/html; charset="UTF-8". */
  htmlBody?: string;
  /** Optional file attachments (encoded via multipart/mixed + RFC 2045 base64). */
  attachments?: EmailAttachment[];
  actorId?: string;
  taskId?: string | null;
  contactRecord?: GmailContactRecord | null;
  /** Optional Gmail threadId to preserve thread continuity on follow-ups and replies. */
  threadId?: string | null;
  /**
   * True ONLY when the Owner explicitly approved this specific outbound action
   * (agency pipeline 1-click decision or explicit CLI `--live` flag).
   * Bypasses only the `internal@corpos.local` scope restriction while strictly
   * enforcing Kill Switch, HARD_OPT_OUT, Outbound DLP, and daily frequency cap.
   */
  ownerApproved?: boolean;
}

export interface GmailClientOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: Date;
  orchestrator?: CorpOSOrchestrator;
}

export interface ResolveGmailAccessTokenOptions {
  forceRefresh?: boolean;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  nowMs?: number;
}

export interface GmailAuthedFetchResult {
  response: Response | null;
  refreshed: boolean;
  missingToken: boolean;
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

export function hasGmailRefreshCredentials(
  envOverride?: Record<string, string | undefined>,
): boolean {
  const env = resolveEnv(envOverride);
  return Boolean(
    (env.CORPOS_GMAIL_CLIENT_ID || '').trim() &&
      (env.CORPOS_GMAIL_CLIENT_SECRET || '').trim() &&
      (env.CORPOS_GMAIL_REFRESH_TOKEN || '').trim(),
  );
}

export function getGmailAuthMode(
  envOverride?: Record<string, string | undefined>,
): GmailAuthMode {
  const env = resolveEnv(envOverride);
  if (hasGmailRefreshCredentials(env)) {
    return 'AUTO_REFRESH_READY';
  }
  const staticToken = (
    env.CORPOS_GMAIL_ACCESS_TOKEN ||
    env.CORPOS_GMAIL_TOKEN ||
    ''
  ).trim();
  if (staticToken) {
    return 'STATIC_TOKEN_ONLY';
  }
  return 'UNCONFIGURED';
}

export function hasGmailAuthConfig(
  envOverride?: Record<string, string | undefined>,
): boolean {
  return getGmailAuthMode(envOverride) !== 'UNCONFIGURED';
}

function buildCredentialFingerprint(
  clientId: string,
  refreshToken: string,
): string {
  // Strictly in-memory disambiguation key (never logged or persisted)
  return `${clientId.length}:${clientId.slice(0, 8)}:${refreshToken.length}:${refreshToken.slice(0, 4)}:${refreshToken.slice(-4)}`;
}

/**
 * Resolves a usable Gmail OAuth2 Bearer access token strictly in volatile memory.
 * Owned by Agent #38 — Aryan (ops-auth-keeper).
 *
 * 1. Returns cached in-memory token when `!forceRefresh` and `> 60_000ms` remain.
 * 2. When `CORPOS_GMAIL_CLIENT_ID`, `CORPOS_GMAIL_CLIENT_SECRET`, and
 *    `CORPOS_GMAIL_REFRESH_TOKEN` are set, exchanges the refresh token via
 *    `POST https://oauth2.googleapis.com/token` and caches strictly in memory.
 * 3. Falls back to `CORPOS_GMAIL_ACCESS_TOKEN || CORPOS_GMAIL_TOKEN || null`.
 */
export async function resolveGmailAccessToken(
  options: ResolveGmailAccessTokenOptions = {},
): Promise<string | null> {
  const env = resolveEnv(options.env);
  const fetchImpl = options.fetchImpl ?? fetch;
  const forceRefresh = Boolean(options.forceRefresh);
  const nowMs = options.nowMs ?? Date.now();

  const clientId = (env.CORPOS_GMAIL_CLIENT_ID || '').trim();
  const clientSecret = (env.CORPOS_GMAIL_CLIENT_SECRET || '').trim();
  const refreshToken = (env.CORPOS_GMAIL_REFRESH_TOKEN || '').trim();

  if (clientId && clientSecret && refreshToken) {
    const fingerprint = buildCredentialFingerprint(clientId, refreshToken);
    if (
      !forceRefresh &&
      volatileGmailTokenCache &&
      volatileGmailTokenCache.credentialFingerprint === fingerprint &&
      volatileGmailTokenCache.expiresAtMs - nowMs > GMAIL_TOKEN_BUFFER_MS
    ) {
      return volatileGmailTokenCache.accessToken;
    }

    const formBody = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }).toString();

    const resp = await fetchImpl(GOOGLE_OAUTH_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: formBody,
    });

    if (resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number | string;
      };
      const freshAccessToken = String(data.access_token || '').trim();
      if (freshAccessToken) {
        const expiresInSec = Number(data.expires_in || 3600);
        const ttlMs =
          Number.isFinite(expiresInSec) && expiresInSec > 0
            ? expiresInSec * 1000
            : 3600 * 1000;
        volatileGmailTokenCache = {
          accessToken: freshAccessToken,
          expiresAtMs: nowMs + ttlMs,
          credentialFingerprint: fingerprint,
        };
        return freshAccessToken;
      }
    }

    if (forceRefresh) {
      return null;
    }
  }

  const staticToken = (
    env.CORPOS_GMAIL_ACCESS_TOKEN ||
    env.CORPOS_GMAIL_TOKEN ||
    ''
  ).trim();
  return staticToken || null;
}

function mergeAuthHeaders(
  init: RequestInit | undefined,
  accessToken: string,
): RequestInit {
  const headers: Record<string, string> = {};
  const rawHeaders = init?.headers;
  if (rawHeaders instanceof Headers) {
    rawHeaders.forEach((value, key) => {
      headers[key] = value;
    });
  } else if (Array.isArray(rawHeaders)) {
    for (const [key, value] of rawHeaders) {
      headers[key] = value;
    }
  } else if (rawHeaders && typeof rawHeaders === 'object') {
    for (const [key, value] of Object.entries(rawHeaders)) {
      if (value !== undefined) {
        headers[key] = String(value);
      }
    }
  }
  headers.Authorization = `Bearer ${accessToken}`;
  if (!headers.Accept && !headers.accept) {
    headers.Accept = 'application/json';
  }
  return {
    ...init,
    headers,
  };
}

/**
 * Wraps Gmail REST API calls (`messages/send`, `messages`, `threads`, `profile`, `attachments`)
 * with volatile token resolution and automatic 1-shot HTTP 401 refresh & retry recovery.
 * Never logs or persists any OAuth token, refresh token, or client secret.
 */
export async function gmailAuthedFetch(
  url: string,
  init: RequestInit = {},
  options: GmailClientOptions = {},
): Promise<GmailAuthedFetchResult> {
  const env = resolveEnv(options.env);
  const fetchImpl = options.fetchImpl ?? fetch;
  const nowMs = options.now?.getTime() ?? Date.now();

  const token = await resolveGmailAccessToken({
    forceRefresh: false,
    fetchImpl,
    env,
    nowMs,
  });

  if (!token) {
    return {
      response: null,
      refreshed: false,
      missingToken: true,
      error:
        'CORPOS_GMAIL_TOKEN is not configured in environment. Export Gmail OAuth refresh credentials or a scoped token without storing secrets in SQLite or Git.',
    };
  }

  const firstResp = await fetchImpl(url, mergeAuthHeaders(init, token));

  if (firstResp.status === 401 && hasGmailRefreshCredentials(env)) {
    const refreshedToken = await resolveGmailAccessToken({
      forceRefresh: true,
      fetchImpl,
      env,
      nowMs: Date.now(),
    });
    if (refreshedToken) {
      const retryResp = await fetchImpl(url, mergeAuthHeaders(init, refreshedToken));
      if (options.orchestrator) {
        await options.orchestrator.appendAudit({
          actorId: 'ops-auth-keeper',
          eventType: 'GMAIL_TOKEN_REFRESHED',
          targetId: 'gmail_oauth',
          outcome: retryResp.ok ? 'ALLOW' : 'DENY',
          details: `Aryan refreshed volatile Gmail OAuth2 access token after HTTP 401 and retried Gmail API request once (retry HTTP ${retryResp.status}).`,
        });
      }
      return {
        response: retryResp,
        refreshed: true,
        missingToken: false,
      };
    }
  }

  return {
    response: firstResp,
    refreshed: false,
    missingToken: false,
  };
}

export async function fetchGmailProfile(
  options: GmailClientOptions = {},
): Promise<{ ok: boolean; emailAddress?: string; httpStatus?: number; error?: string }> {
  try {
    const res = await gmailAuthedFetch(`${GMAIL_USER_BASE}/profile`, { method: 'GET' }, options);
    if (!res.response) {
      return { ok: false, error: res.error || 'Gmail OAuth not configured.' };
    }
    if (!res.response.ok) {
      const errText = await res.response.text().catch(() => '');
      return {
        ok: false,
        httpStatus: res.response.status,
        error: formatGmailHttpError(res.response.status, errText),
      };
    }
    const data = (await res.response.json().catch(() => ({}))) as { emailAddress?: string };
    return { ok: true, emailAddress: data.emailAddress, httpStatus: res.response.status };
  } catch (err) {
    return {
      ok: false,
      error: `Gmail profile request failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function fetchGmailThread(
  threadId: string,
  options: GmailClientOptions = {},
): Promise<{ ok: boolean; thread?: Record<string, unknown>; httpStatus?: number; error?: string }> {
  const cleanId = String(threadId || '').trim();
  if (!cleanId || hasCrlf(cleanId)) {
    return { ok: false, error: 'Invalid Gmail threadId.' };
  }
  try {
    const res = await gmailAuthedFetch(
      `${GMAIL_USER_BASE}/threads/${encodeURIComponent(cleanId)}`,
      { method: 'GET' },
      options,
    );
    if (!res.response) {
      return { ok: false, error: res.error || 'Gmail OAuth not configured.' };
    }
    if (!res.response.ok) {
      const errText = await res.response.text().catch(() => '');
      return {
        ok: false,
        httpStatus: res.response.status,
        error: formatGmailHttpError(res.response.status, errText),
      };
    }
    const thread = (await res.response.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: true, thread, httpStatus: res.response.status };
  } catch (err) {
    return {
      ok: false,
      error: `Gmail thread request failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function fetchGmailAttachment(
  messageId: string,
  attachmentId: string,
  options: GmailClientOptions = {},
): Promise<{ ok: boolean; data?: string; size?: number; httpStatus?: number; error?: string }> {
  const cleanMsgId = String(messageId || '').trim();
  const cleanAttId = String(attachmentId || '').trim();
  if (!cleanMsgId || !cleanAttId || hasCrlf(cleanMsgId) || hasCrlf(cleanAttId)) {
    return { ok: false, error: 'Invalid Gmail messageId or attachmentId.' };
  }
  try {
    const res = await gmailAuthedFetch(
      `${GMAIL_API_BASE}/${encodeURIComponent(cleanMsgId)}/attachments/${encodeURIComponent(cleanAttId)}`,
      { method: 'GET' },
      options,
    );
    if (!res.response) {
      return { ok: false, error: res.error || 'Gmail OAuth not configured.' };
    }
    if (!res.response.ok) {
      const errText = await res.response.text().catch(() => '');
      return {
        ok: false,
        httpStatus: res.response.status,
        error: formatGmailHttpError(res.response.status, errText),
      };
    }
    const payload = (await res.response.json().catch(() => ({}))) as {
      data?: string;
      size?: number;
    };
    return {
      ok: true,
      data: payload.data,
      size: payload.size,
      httpStatus: res.response.status,
    };
  } catch (err) {
    return {
      ok: false,
      error: `Gmail attachment request failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function hasCrlf(value: string): boolean {
  return /[\r\n]/.test(value);
}

/**
 * Isomorphic UTF-8 -> standard RFC 4648 base64 encoder (works in Node.js 24 and browsers).
 */
export function encodeBase64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Isomorphic UTF-8 -> RFC 4648 base64url encoder (works in Node.js 24 and browsers).
 */
export function encodeBase64Url(input: string): string {
  return encodeBase64Utf8(input)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Isomorphic RFC 4648 base64url -> UTF-8 decoder (works in Node.js 24 and browsers).
 */
export function decodeBase64Url(input: string): string {
  const raw = String(input || '').trim();
  if (!raw) return '';
  let base64 = raw.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4 !== 0) base64 += '=';
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(base64, 'base64').toString('utf8');
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Encodes an email Subject header per RFC 2047 (`=?UTF-8?B?...?=`) whenever
 * non-ASCII characters appear so Gmail never displays UTF-8 mojibake (e.g. `â€”`).
 * Pure 7-bit printable ASCII subjects remain plain ASCII.
 */
export function encodeRfc2047Subject(subject: string): string {
  const clean = String(subject || '').replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${encodeBase64Utf8(clean)}?=`;
}

function sanitizeAttachmentFilename(filename: string): string {
  const cleaned = String(filename || 'attachment.html')
    .replace(/[\r\n\t\x00-\x1F\x7F"'\\/;]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .trim();
  return cleaned || 'attachment.html';
}

function wrapBase64Lines(base64: string, lineLength = 76): string {
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += lineLength) {
    chunks.push(base64.slice(i, i + lineLength));
  }
  return chunks.join('\r\n');
}

export function buildRfc2822Base64Url(params: {
  to: string;
  subject: string;
  body: string;
  htmlBody?: string;
  attachments?: EmailAttachment[];
}): string {
  const encodedSubject = encodeRfc2047Subject(params.subject);
  const hasHtml = Boolean(params.htmlBody && params.htmlBody.trim().length > 0);
  const attachments = (params.attachments || []).filter(
    (a) => a && typeof a.content === 'string' && a.filename,
  );

  if (attachments.length > 0) {
    const boundary = `----=_CorpOS_MIME_${generateId('b').replace(/[^a-zA-Z0-9]/g, '')}`;
    const bodyContentType = hasHtml
      ? 'text/html; charset="UTF-8"'
      : 'text/plain; charset="UTF-8"';
    const primaryBody = hasHtml ? String(params.htmlBody) : String(params.body || '');

    const parts: string[] = [
      `To: ${params.to}`,
      `Subject: ${encodedSubject}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      `Content-Type: ${bodyContentType}`,
      'Content-Transfer-Encoding: 8bit',
      '',
      primaryBody,
    ];

    for (const att of attachments) {
      const safeName = sanitizeAttachmentFilename(att.filename);
      const safeContentType =
        String(att.contentType || 'text/html; charset="UTF-8"')
          .replace(/[\r\n]+/g, ' ')
          .trim() || 'text/html; charset="UTF-8"';
      const b64 = wrapBase64Lines(encodeBase64Utf8(att.content));
      parts.push(
        `--${boundary}`,
        `Content-Type: ${safeContentType}; name="${safeName}"`,
        `Content-Disposition: attachment; filename="${safeName}"`,
        'Content-Transfer-Encoding: base64',
        '',
        b64,
      );
    }

    parts.push(`--${boundary}--`, '');
    return encodeBase64Url(parts.join('\r\n'));
  }

  const contentType = hasHtml
    ? 'text/html; charset="UTF-8"'
    : 'text/plain; charset="UTF-8"';
  const finalBody = hasHtml ? String(params.htmlBody) : String(params.body || '');

  const rfc2822 = [
    `To: ${params.to}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: ${contentType}`,
    'Content-Transfer-Encoding: 8bit',
    '',
    finalBody,
  ].join('\r\n');
  return encodeBase64Url(rfc2822);
}

function isOptedOut(contact?: GmailContactRecord | null): boolean {
  if (!contact) return false;
  return contact.opted_out === 1 || contact.opted_out === true || contact.optedOut === true;
}

function isConsentGranted(contact?: GmailContactRecord | null): boolean {
  if (!contact) return false;
  return (
    contact.consent_granted === 1 ||
    contact.consent_granted === true ||
    contact.consentGranted === true
  );
}

function formatGmailHttpError(status: number, errText: string): string {
  if (status === 401) {
    return `401 token expired or unauthorized — refresh CORPOS_GMAIL_TOKEN${errText ? ` (${errText.slice(0, 120)})` : ''}`;
  }
  if (status === 403) {
    return `403 Gmail scope/permission denied — ensure gmail.send & gmail.readonly scopes are granted${errText ? ` (${errText.slice(0, 120)})` : ''}`;
  }
  return `Gmail API returned HTTP ${status}${errText ? `: ${errText.slice(0, 160)}` : ''}`;
}

export async function sendAuthorizedEmail(
  orchestrator: CorpOSOrchestrator,
  input: SendAuthorizedEmailInput,
  options: GmailClientOptions = {},
): Promise<GmailSendResult> {
  const actorId = (input.actorId || 'sales-director').trim() || 'sales-director';
  const taskId = input.taskId ?? null;
  const to = String(input.to || '').trim();
  const subject = String(input.subject || '').trim();
  const body = String(input.body || '');
  const htmlBody = typeof input.htmlBody === 'string' ? input.htmlBody : undefined;
  const attachments = Array.isArray(input.attachments) ? input.attachments : [];
  const ownerApproved = Boolean(input.ownerApproved);
  const nowDate = options.now ?? new Date();
  const ts = nowDate.toISOString();

  // 0. Kill switch & header injection validation
  if (orchestrator.getState().company.emergencyStopped) {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: to || 'gmail:send',
      outcome: 'DENY',
      details: 'Gmail send blocked: Emergency Kill Switch is active.',
    });
    return {
      ok: false,
      status: 'BLOCKED_POLICY',
      reason: 'Emergency Kill Switch is active.',
    };
  }

  if (!to || hasCrlf(to) || !SIMPLE_EMAIL_RE.test(to)) {
    return {
      ok: false,
      status: 'ERROR',
      reason: 'Invalid recipient email address (CRLF and malformed addresses are rejected).',
    };
  }
  if (!subject || hasCrlf(subject)) {
    return {
      ok: false,
      status: 'ERROR',
      reason: 'Email subject is required and must not contain newline characters.',
    };
  }
  for (const att of attachments) {
    if (!att.filename || hasCrlf(att.filename) || hasCrlf(att.contentType || '')) {
      return {
        ok: false,
        status: 'ERROR',
        reason: 'Invalid email attachment header (CRLF in filename or contentType is rejected).',
      };
    }
  }

  // 1. Pre-Model / Outbound Secret Scanner (ASI01 / ASI06) — ALWAYS enforced across body, HTML & attachments
  const attachmentTextForScan = attachments
    .map((a) => `${a.filename}\n${a.content}`)
    .join('\n');
  const scan = scanForSecrets(
    `${to}\n${subject}\n${body}\n${htmlBody || ''}\n${attachmentTextForScan}`,
  );
  if (!scan.clean) {
    const labels = scan.findings.map((f) => f.label).join(', ');
    await orchestrator.appendAudit({
      actorId,
      eventType: 'DLP_BLOCK',
      targetId: to,
      outcome: 'DENY',
      details: `Outbound Gmail DLP blocked email to ${to} (${scan.findings.length} secret finding(s): ${labels}).`,
    });
    return {
      ok: false,
      status: 'BLOCKED_DLP',
      reason: `Outbound Secret Scanner blocked email containing sensitive credentials (${labels}).`,
    };
  }

  // 2. Strict Consent & Opt-Out Policy — ALWAYS enforced
  if (isOptedOut(input.contactRecord)) {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: to,
      outcome: 'DENY',
      details: `Consent & Opt-Out Policy hard-blocked Gmail send to ${to}: contact has opted_out = 1.`,
    });
    return {
      ok: false,
      status: 'BLOCKED_CONSENT',
      reason: `Recipient ${to} has opted out (opted_out = 1). Outbound email is permanently blocked.`,
    };
  }

  if (!isConsentGranted(input.contactRecord)) {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: to,
      outcome: 'DENY',
      details: `Consent & Opt-Out Policy hard-blocked Gmail send to ${to}: explicit consent_granted = 1 is required.`,
    });
    return {
      ok: false,
      status: 'BLOCKED_CONSENT',
      reason: `Recipient ${to} lacks explicit consent (consent_granted !== 1). Outbound email blocked.`,
    };
  }

  // 3. Policy Engine evaluation (EMAIL_SEND daily cap + recipient scope)
  const state = orchestrator.getState();
  const policy = evaluateActionPolicy(state, {
    actorId,
    actionCategory: 'EMAIL_SEND',
    targetScope: to,
    estimatedSpendInr: 0,
    now: nowDate,
  });

  if (policy.verdict === 'DENY' || policy.verdict === 'DENY_SPEND_LIMIT') {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: to,
      outcome: 'DENY',
      details: `EMAIL_SEND policy denied outbound email to ${to}: ${policy.reason}`,
    });
    return {
      ok: false,
      status: 'BLOCKED_POLICY',
      reason: policy.reason,
    };
  }

  // Hard daily frequency cap even when Owner explicitly approved a single deal action
  if (ownerApproved && policy.maxPerDay > 0 && policy.dailyCount >= policy.maxPerDay) {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: to,
      outcome: 'DENY',
      details: `EMAIL_SEND daily cap reached (${policy.dailyCount}/${policy.maxPerDay}) for ${to}.`,
    });
    return {
      ok: false,
      status: 'BLOCKED_POLICY',
      reason: `EMAIL_SEND daily cap reached (${policy.dailyCount}/${policy.maxPerDay}).`,
    };
  }

  if (policy.verdict === 'REQUIRE_OWNER_APPROVAL' && !ownerApproved) {
    const bodySha256 = await sha256Canonical({ to, subject, body });
    const rawActionPreview = [
      'ACTION: gmail.messages.send (EXTERNAL_COMMS)',
      `TO: ${to}`,
      `SUBJECT: ${subject}`,
      `BODY_SHA256: ${bodySha256}`,
      `POLICY_REASON: ${policy.reason}`,
      `BODY_EXCERPT: ${body.slice(0, 280)}`,
    ].join('\n');
    const rawPreviewSha256 = await sha256Canonical({ rawActionPreview });

    const ticketId = generateId('appr-gmail');
    const linkedTaskId =
      taskId || state.tasks[0]?.id || 'task-gmail-approval';
    const linkedObjectiveId =
      state.tasks.find((t) => t.id === linkedTaskId)?.objectiveId ||
      state.objectives[0]?.id ||
      'obj-gmail-approval';

    const hasLinkedTask = state.tasks.some((t) => t.id === linkedTaskId);
    if (hasLinkedTask) {
      const ticket: ApprovalTicket = {
        id: ticketId,
        taskId: linkedTaskId,
        objectiveId: linkedObjectiveId,
        requestedByAgentId: actorId,
        riskCategory: 'EXTERNAL_COMMS',
        agentSummary: `Requesting Owner sign-off to send Gmail message "${subject}" to ${to}.`,
        rawActionPreview,
        rawPreviewSha256,
        targetResource: `mailto:${to}`,
        status: 'PENDING',
        decidedBy: null,
        decisionNote: null,
        createdAt: ts,
        decidedAt: null,
      };
      await orchestrator.storage.upsertApproval(ticket);
    }

    await orchestrator.appendAudit({
      actorId,
      eventType: 'APPROVAL_PAUSED',
      targetId: hasLinkedTask ? ticketId : to,
      outcome: 'PAUSED',
      details: `EMAIL_SEND paused at ASI09 Approval Gate for ${to}: ${policy.reason}`,
    });

    return {
      ok: false,
      status: 'PAUSED_APPROVAL',
      approvalTicketId: hasLinkedTask ? ticketId : undefined,
      reason: policy.reason,
    };
  }

  // 4. Resolve OAuth token strictly from volatile memory / environment (never persisted)
  const env = resolveEnv(options.env);
  if (!hasGmailAuthConfig(env)) {
    return {
      ok: false,
      status: 'ERROR',
      reason:
        'CORPOS_GMAIL_TOKEN is not configured in environment. Export a scoped Gmail OAuth token without storing it in SQLite or Git.',
    };
  }

  const raw = buildRfc2822Base64Url({
    to,
    subject,
    body,
    htmlBody,
    attachments,
  });
  const startedAt = Date.now();

  const threadId = input.threadId ? String(input.threadId).trim() : '';
  const sendPayload: Record<string, string> = { raw };
  if (threadId && !hasCrlf(threadId)) {
    sendPayload.threadId = threadId;
  }

  try {
    const authed = await gmailAuthedFetch(
      GMAIL_SEND_ENDPOINT,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(sendPayload),
      },
      {
        env,
        fetchImpl: options.fetchImpl,
        now: nowDate,
        orchestrator,
      },
    );
    const latencyMs = Math.max(0, Date.now() - startedAt);

    if (!authed.response) {
      return {
        ok: false,
        status: 'ERROR',
        reason:
          authed.error ||
          'CORPOS_GMAIL_TOKEN is not configured in environment. Export a scoped Gmail OAuth token without storing it in SQLite or Git.',
      };
    }

    const resp = authed.response;
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        status: 'ERROR',
        httpStatus: resp.status,
        reason: formatGmailHttpError(resp.status, errText),
      };
    }

    const payload = (await resp.json().catch(() => ({}))) as {
      id?: string;
      threadId?: string;
    };

    // Record tool execution so Policy Engine daily EMAIL_SEND frequency cap increments accurately
    await orchestrator.storage.appendToolExecution({
      execId: generateId('exec-gmail'),
      toolId: 'gmail.messages.send',
      agentId: actorId,
      taskId,
      actionCategory: 'EMAIL_SEND',
      policyVerdict: ownerApproved ? 'AUTO_ALLOW' : policy.verdict,
      status: 'SUCCESS',
      latencyMs,
      attempts: 1,
      errorMessage: null,
      createdAt: ts,
    });

    await orchestrator.appendAudit({
      actorId,
      eventType: 'GMAIL_SENT',
      targetId: payload.id || to,
      outcome: 'ALLOW',
      details: `Authorized Gmail message sent to ${to} (subject: "${subject}", messageId: ${payload.id || 'n/a'}, ownerApproved=${ownerApproved}, dailyCount: ${policy.dailyCount + 1}/${policy.maxPerDay}).`,
    });

    return {
      ok: true,
      status: 'SENT',
      messageId: payload.id || generateId('gmail-msg'),
      threadId: payload.threadId,
      httpStatus: resp.status,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'ERROR',
      reason: `Gmail network request failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

// ============================================================================
// Live Gmail Inbox Reply Reader (GET users/me/messages + full body extraction)
// ============================================================================

interface GmailMessagePart {
  mimeType?: string;
  body?: { data?: string; size?: number };
  parts?: GmailMessagePart[];
}

interface GmailMessagePayload extends GmailMessagePart {
  headers?: Array<{ name?: string; value?: string }>;
}

interface GmailFullMessageResponse {
  id?: string;
  threadId?: string;
  snippet?: string;
  internalDate?: string;
  payload?: GmailMessagePayload;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTextFromGmailPayload(
  payload?: GmailMessagePayload,
  snippet?: string,
): string {
  if (!payload) return String(snippet || '').trim();

  const findPart = (
    node: GmailMessagePart,
    targetMime: string,
  ): string | null => {
    if (
      node.mimeType?.toLowerCase() === targetMime &&
      node.body?.data
    ) {
      return decodeBase64Url(node.body.data);
    }
    if (Array.isArray(node.parts)) {
      for (const child of node.parts) {
        const found = findPart(child, targetMime);
        if (found) return found;
      }
    }
    return null;
  };

  const plain = findPart(payload, 'text/plain');
  if (plain && plain.trim()) return plain.trim();

  const html = findPart(payload, 'text/html');
  if (html && html.trim()) return stripHtmlTags(html);

  if (payload.body?.data) {
    const direct = decodeBase64Url(payload.body.data);
    if (direct.trim()) {
      return payload.mimeType?.toLowerCase().includes('html')
        ? stripHtmlTags(direct)
        : direct.trim();
    }
  }

  return String(snippet || '').trim();
}

function getHeader(
  payload: GmailMessagePayload | undefined,
  headerName: string,
): string {
  const target = headerName.toLowerCase();
  const hit = payload?.headers?.find(
    (h) => String(h.name || '').toLowerCase() === target,
  );
  return String(hit?.value || '').trim();
}

/**
 * Fetches recent inbound Gmail replies from a specific client email address
 * (`GET /users/me/messages?q=from:<client_email>+newer_than:7d&maxResults=3`).
 */
export async function fetchClientRepliesFromGmail(
  clientEmail: string,
  options: GmailClientOptions & { maxResults?: number } = {},
): Promise<GmailReplyFetchResult> {
  const email = String(clientEmail || '').trim();
  if (!email || hasCrlf(email) || !SIMPLE_EMAIL_RE.test(email)) {
    return {
      ok: false,
      messages: [],
      error: 'Invalid client email address for Gmail inbox query.',
    };
  }

  const env = resolveEnv(options.env);
  if (!hasGmailAuthConfig(env)) {
    return {
      ok: false,
      messages: [],
      error: 'CORPOS_GMAIL_TOKEN is not configured in environment.',
    };
  }

  const maxResults = Math.max(1, Math.min(10, Number(options.maxResults ?? 3)));
  const q = `from:${email} newer_than:7d`;
  const listUrl = `${GMAIL_API_BASE}?q=${encodeURIComponent(q)}&maxResults=${maxResults}`;

  try {
    const listAuthed = await gmailAuthedFetch(
      listUrl,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
      },
      {
        env,
        fetchImpl: options.fetchImpl,
        now: options.now,
        orchestrator: options.orchestrator,
      },
    );

    if (!listAuthed.response) {
      return {
        ok: false,
        messages: [],
        error: listAuthed.error || 'CORPOS_GMAIL_TOKEN is not configured in environment.',
      };
    }

    const listResp = listAuthed.response;
    if (!listResp.ok) {
      const errText = await listResp.text().catch(() => '');
      return {
        ok: false,
        messages: [],
        httpStatus: listResp.status,
        error: formatGmailHttpError(listResp.status, errText),
      };
    }

    const listJson = (await listResp.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string; threadId?: string }>;
    };
    const refs = Array.isArray(listJson.messages) ? listJson.messages.slice(0, maxResults) : [];
    if (refs.length === 0) {
      return { ok: true, messages: [], httpStatus: listResp.status };
    }

    const messages: GmailReplyMessage[] = [];
    for (const ref of refs) {
      const id = String(ref.id || '').trim();
      if (!id) continue;
      const msgUrl = `${GMAIL_API_BASE}/${encodeURIComponent(id)}?format=full`;
      const msgAuthed = await gmailAuthedFetch(
        msgUrl,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
          },
        },
        {
          env,
          fetchImpl: options.fetchImpl,
          now: options.now,
          orchestrator: options.orchestrator,
        },
      );
      if (!msgAuthed.response) {
        continue;
      }
      const msgResp = msgAuthed.response;
      if (!msgResp.ok) {
        if (msgResp.status === 401) {
          return {
            ok: false,
            messages,
            httpStatus: 401,
            error: formatGmailHttpError(401, ''),
          };
        }
        continue;
      }

      const full = (await msgResp.json().catch(() => ({}))) as GmailFullMessageResponse;
      const bodyText = extractTextFromGmailPayload(full.payload, full.snippet);
      const internalMs = Number(full.internalDate);
      const receivedAt = Number.isFinite(internalMs) && internalMs > 0
        ? new Date(internalMs).toISOString()
        : (options.now ?? new Date()).toISOString();

      messages.push({
        messageId: String(full.id || id),
        threadId: full.threadId ?? ref.threadId ?? null,
        from: getHeader(full.payload, 'From') || email,
        subject: getHeader(full.payload, 'Subject') || '(no subject)',
        bodyText,
        receivedAt,
      });
    }

    return { ok: true, messages, httpStatus: listResp.status };
  } catch (err) {
    return {
      ok: false,
      messages: [],
      error: `Gmail inbox sync network request failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
