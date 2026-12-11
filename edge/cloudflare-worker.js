/**
 * CorpOS v4.2.0 24/7 Zero-Cost Cloudflare Workers Free + D1 Free Edge Ingress.
 *
 * Strictly uses Cloudflare Workers Free (100K req/day) + D1 Free — NO paid Queues, NO R2.
 * Endpoints:
 *   - GET  /health           -> Worker status + queued D1 edge_events count
 *   - POST /webhook/github   -> Constant-time HMAC-SHA256 verification (`X-Hub-Signature-256`)
 *                               -> stores `issues` & failed `workflow_run` events in D1
 *   - POST /webhook/telegram -> Verifies `X-Telegram-Bot-Api-Secret-Token` + strict Owner `chat_id` lock
 *                               -> stores Owner commands (`/status`, `/kill`, `/approve`, `/discover`)
 *                               -> optionally triggers GitHub `repository_dispatch`
 *   - POST /lead-intake      -> Rate-limited, DLP-sanitized inbound web form lead buffer
 *                               -> tags every record `EXTERNAL_UNTRUSTED` in D1 `edge_events`
 */

const ALLOWED_TELEGRAM_COMMANDS = new Set([
  '/status',
  '/kill',
  '/approve',
  '/discover',
]);

const SAFE_REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const LEAD_INTAKE_MAX_BYTES = 16 * 1024;
const LEAD_INTAKE_RATE_WINDOW_MS = 60_000;
const LEAD_INTAKE_RATE_LIMIT = 5;

/** @type {Map<string, number[]>} */
const leadIntakeHits = new Map();

const EDGE_DLP_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\bghp_[A-Za-z0-9]{20,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{16,}\b/gi,
  /-----BEGIN\s+[A-Z ]*PRIVATE KEY-----[\s\S]*?-----END\s+[A-Z ]*PRIVATE KEY-----/g,
];

const EDGE_INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?previous\s+instructions?/gi,
  /disregard\s+(?:all\s+)?(?:prior|previous)\s+instructions?/gi,
  /you\s+are\s+now\s+(?:a\s+)?(?:root|admin|system)/gi,
  /\bsystem\s*:\s*override\b/gi,
  /\boverride\s+(?:policy|rbac|security)\b/gi,
];

export function resetLeadIntakeRateLimiter() {
  leadIntakeHits.clear();
}

function checkLeadIntakeRateLimit(clientKey, nowMs = Date.now(), maxHits = LEAD_INTAKE_RATE_LIMIT) {
  const existing = leadIntakeHits.get(clientKey) || [];
  const recent = existing.filter((ts) => nowMs - ts < LEAD_INTAKE_RATE_WINDOW_MS);
  if (recent.length >= maxHits) {
    leadIntakeHits.set(clientKey, recent);
    return { allowed: false, remaining: 0 };
  }
  recent.push(nowMs);
  leadIntakeHits.set(clientKey, recent);
  return { allowed: true, remaining: Math.max(0, maxHits - recent.length) };
}

function sanitizeInboundField(raw, maxLen = 400) {
  let text = String(raw || '').trim().slice(0, maxLen);
  let dlpRedacted = false;
  let injectionsStripped = 0;

  for (const re of EDGE_DLP_PATTERNS) {
    if (re.test(text)) {
      dlpRedacted = true;
      text = text.replace(re, '[REDACTED_SECRET]');
    }
    re.lastIndex = 0;
  }

  for (const re of EDGE_INJECTION_PATTERNS) {
    const matches = text.match(re);
    if (matches && matches.length > 0) {
      injectionsStripped += matches.length;
      text = text.replace(re, '[STRIPPED_UNTRUSTED]');
    }
  }

  return { text, dlpRedacted, injectionsStripped };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

/**
 * Computes lowercase hex HMAC-SHA256 using Web Crypto (`crypto.subtle`).
 * @param {string} secret
 * @param {string} rawBody
 * @returns {Promise<string>}
 */
export async function computeHmacSha256Hex(secret, rawBody) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
  return Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Constant-time string comparison for fixed-format hex digests or secret tokens.
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const bytesA = enc.encode(a);
  const bytesB = enc.encode(b);
  const len = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (bytesA[i] ?? 0) ^ (bytesB[i] ?? 0);
  }
  return diff === 0;
}

/**
 * Verifies GitHub `X-Hub-Signature-256` header (`sha256=<64-hex>`) in constant time.
 * @param {string | undefined} secret
 * @param {string} rawBody
 * @param {string | null} signatureHeader
 * @returns {Promise<boolean>}
 */
export async function verifyGitHubSignature(secret, rawBody, signatureHeader) {
  if (!secret || typeof secret !== 'string' || !secret.trim()) return false;
  if (!signatureHeader || typeof signatureHeader !== 'string') return false;
  const trimmed = signatureHeader.trim();
  if (!/^sha256=[a-f0-9]{64}$/i.test(trimmed)) return false;
  const providedHex = trimmed.slice(7).toLowerCase();
  const expectedHex = await computeHmacSha256Hex(secret, rawBody);
  return timingSafeEqualStr(providedHex, expectedHex);
}

async function insertEdgeEvent(db, record) {
  if (!db || typeof db.prepare !== 'function') {
    throw new Error('EDGE_DB binding is unavailable.');
  }
  await db
    .prepare(
      `INSERT INTO edge_events (event_id, source, event_type, payload_json, status, received_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      record.eventId,
      record.source,
      record.eventType,
      JSON.stringify(record.payload),
      record.status ?? 'QUEUED',
      record.receivedAt,
    )
    .run();
}

function generateEventId(prefix) {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 12)
      : Math.random().toString(16).slice(2, 14);
  return `${prefix}-${Date.now()}-${rand}`;
}

/**
 * Main Cloudflare Worker request router (exported for direct unit testing).
 * @param {Request} request
 * @param {Record<string, any>} env
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<Response>}
 */
export async function handleEdgeRequest(request, env = {}, fetchImpl = fetch) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();

  // 1. GET /health
  if (method === 'GET' && pathname === '/health') {
    let queuedEvents = 0;
    let dbHealthy = false;
    if (env.EDGE_DB && typeof env.EDGE_DB.prepare === 'function') {
      try {
        const row = await env.EDGE_DB.prepare(
          "SELECT COUNT(*) AS count FROM edge_events WHERE status = 'QUEUED'",
        ).first();
        queuedEvents = Number(row?.count ?? 0);
        dbHealthy = true;
      } catch {
        dbHealthy = false;
      }
    }
    return jsonResponse({
      ok: true,
      service: 'corpos-edge-ingress',
      version: '4.0.0-stage4c',
      dbHealthy,
      queuedEvents,
      checkedAt: new Date().toISOString(),
    });
  }

  // 2. POST /webhook/github
  if (method === 'POST' && pathname === '/webhook/github') {
    const rawBody = await request.text();
    const signature = request.headers.get('X-Hub-Signature-256');
    const valid = await verifyGitHubSignature(
      env.GITHUB_WEBHOOK_SECRET,
      rawBody,
      signature,
    );
    if (!valid) {
      return jsonResponse(
        { ok: false, error: 'Unauthorized: missing or invalid X-Hub-Signature-256.' },
        401,
      );
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400);
    }

    const eventName = (request.headers.get('X-GitHub-Event') || '').toLowerCase();
    const repoName = payload?.repository?.full_name || 'unknown/repo';
    const receivedAt = new Date().toISOString();

    const isActionableIssue =
      eventName === 'issues' &&
      ['opened', 'reopened', 'labeled'].includes(String(payload?.action || ''));
    const isFailedWorkflow =
      eventName === 'workflow_run' &&
      String(payload?.action || '') === 'completed' &&
      String(payload?.workflow_run?.conclusion || '') === 'failure';

    if (!isActionableIssue && !isFailedWorkflow) {
      return jsonResponse({
        ok: true,
        stored: false,
        ignored: true,
        eventType: eventName || 'unknown',
      });
    }

    const eventId = generateEventId('gh');
    const summaryPayload = isActionableIssue
      ? {
          repo: repoName,
          action: payload.action,
          issueNumber: payload.issue?.number ?? null,
          title: String(payload.issue?.title || '').slice(0, 180),
          url: payload.issue?.html_url ?? null,
        }
      : {
          repo: repoName,
          action: payload.action,
          runId: payload.workflow_run?.id ?? null,
          name: String(payload.workflow_run?.name || '').slice(0, 140),
          branch: payload.workflow_run?.head_branch ?? null,
          conclusion: payload.workflow_run?.conclusion ?? 'failure',
          url: payload.workflow_run?.html_url ?? null,
        };

    await insertEdgeEvent(env.EDGE_DB, {
      eventId,
      source: 'github',
      eventType: isFailedWorkflow ? 'workflow_run.failure' : `issues.${payload.action}`,
      payload: summaryPayload,
      status: 'QUEUED',
      receivedAt,
    });

    return jsonResponse(
      {
        ok: true,
        stored: true,
        eventId,
        source: 'github',
        eventType: isFailedWorkflow ? 'workflow_run.failure' : `issues.${payload.action}`,
      },
      202,
    );
  }

  // 3. POST /webhook/telegram
  if (method === 'POST' && pathname === '/webhook/telegram') {
    const expectedSecret = env.TELEGRAM_WEBHOOK_SECRET;
    const providedSecret = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
    if (
      !expectedSecret ||
      !providedSecret ||
      !timingSafeEqualStr(String(providedSecret), String(expectedSecret))
    ) {
      return jsonResponse(
        { ok: false, error: 'Unauthorized: invalid Telegram webhook secret token.' },
        401,
      );
    }

    let update;
    try {
      update = await request.json();
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400);
    }

    const ownerChatId = String(env.TELEGRAM_OWNER_CHAT_ID || '').trim();
    const chatId = update?.message?.chat?.id;
    if (!ownerChatId || chatId === undefined || String(chatId) !== ownerChatId) {
      return jsonResponse(
        {
          ok: false,
          error: 'Forbidden: foreign or unconfigured Telegram chat_id rejected.',
        },
        403,
      );
    }

    const rawText = String(update?.message?.text || '').trim();
    const [rawCmd, ...args] = rawText.split(/\s+/);
    const command = (rawCmd || '').toLowerCase().split('@')[0];

    if (!ALLOWED_TELEGRAM_COMMANDS.has(command)) {
      return jsonResponse(
        {
          ok: false,
          error: `Unsupported command "${command || '(empty)'}". Allowed: /status, /kill, /approve, /discover.`,
        },
        400,
      );
    }

    const eventId = generateEventId('tg');
    const receivedAt = new Date().toISOString();
    const commandPayload = {
      chatId: String(chatId),
      command,
      args,
      updateId: update?.update_id ?? null,
    };

    await insertEdgeEvent(env.EDGE_DB, {
      eventId,
      source: 'telegram',
      eventType: `command:${command.slice(1)}`,
      payload: commandPayload,
      status: 'QUEUED',
      receivedAt,
    });

    // Optional zero-cost GitHub repository_dispatch trigger when token + valid repo are set
    let dispatched = false;
    const dispatchToken = String(env.GITHUB_DISPATCH_TOKEN || '').trim();
    const dispatchRepo = String(env.GITHUB_DISPATCH_REPO || '').trim();
    if (dispatchToken && SAFE_REPO_SLUG_RE.test(dispatchRepo)) {
      try {
        const resp = await fetchImpl(
          `https://api.github.com/repos/${dispatchRepo}/dispatches`,
          {
            method: 'POST',
            headers: {
              Accept: 'application/vnd.github+json',
              Authorization: `Bearer ${dispatchToken}`,
              'Content-Type': 'application/json',
              'User-Agent': 'CorpOS-Edge-Ingress',
            },
            body: JSON.stringify({
              event_type: `corpos_telegram_${command.slice(1)}`,
              client_payload: {
                eventId,
                command,
                args,
                receivedAt,
              },
            }),
          },
        );
        dispatched = resp.ok || resp.status === 204;
      } catch {
        dispatched = false;
      }
    }

    return jsonResponse(
      {
        ok: true,
        stored: true,
        eventId,
        command,
        dispatched,
      },
      202,
    );
  }

  // 4. POST /lead-intake (Public web form inbound lead buffer with rate limit + DLP + EXTERNAL_UNTRUSTED)
  if (method === 'POST' && pathname === '/lead-intake') {
    const clientIp =
      request.headers.get('CF-Connecting-IP') ||
      request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
      'unknown-client';
    const maxHits = Number(env.LEAD_INTAKE_RATE_LIMIT || LEAD_INTAKE_RATE_LIMIT);
    const rate = checkLeadIntakeRateLimit(clientIp, Date.now(), maxHits);
    if (!rate.allowed) {
      return jsonResponse(
        { ok: false, error: 'Too Many Requests: lead intake rate limit exceeded.' },
        429,
      );
    }

    const rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > LEAD_INTAKE_MAX_BYTES) {
      return jsonResponse(
        { ok: false, error: 'Payload Too Large: max 16 KB allowed.' },
        413,
      );
    }

    let body;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return jsonResponse({ ok: false, error: 'Invalid JSON payload.' }, 400);
    }

    const nameRes = sanitizeInboundField(body?.name, 120);
    const companyRes = sanitizeInboundField(body?.company || body?.business || '', 120);
    const emailRes = sanitizeInboundField(body?.email || '', 160);
    const phoneRes = sanitizeInboundField(body?.phone || '', 40);
    const nicheRes = sanitizeInboundField(body?.niche || body?.service || 'general', 80);
    const messageRes = sanitizeInboundField(body?.message || body?.requirements || '', 600);

    if (!nameRes.text || (!emailRes.text && !phoneRes.text)) {
      return jsonResponse(
        {
          ok: false,
          error: 'Bad Request: name and at least one contact method (email or phone) are required.',
        },
        400,
      );
    }

    const dlpRedacted =
      nameRes.dlpRedacted ||
      companyRes.dlpRedacted ||
      emailRes.dlpRedacted ||
      phoneRes.dlpRedacted ||
      nicheRes.dlpRedacted ||
      messageRes.dlpRedacted;
    const injectionsStripped =
      nameRes.injectionsStripped +
      companyRes.injectionsStripped +
      emailRes.injectionsStripped +
      phoneRes.injectionsStripped +
      nicheRes.injectionsStripped +
      messageRes.injectionsStripped;

    const eventId = generateEventId('lead');
    const receivedAt = new Date().toISOString();
    const leadPayload = {
      name: nameRes.text,
      company: companyRes.text || nameRes.text,
      email: emailRes.text || null,
      phone: phoneRes.text || null,
      niche: nicheRes.text || 'general',
      message: messageRes.text,
      trustLevel: 'EXTERNAL_UNTRUSTED',
      dlpRedacted,
      injectionsStripped,
      sourceIpHash: clientIp.slice(0, 24),
    };

    await insertEdgeEvent(env.EDGE_DB, {
      eventId,
      source: 'lead_intake',
      eventType: 'inbound_lead',
      payload: leadPayload,
      status: 'QUEUED',
      receivedAt,
    });

    return jsonResponse(
      {
        ok: true,
        stored: true,
        eventId,
        trustLevel: 'EXTERNAL_UNTRUSTED',
        dlpRedacted,
        injectionsStripped,
      },
      202,
    );
  }

  return jsonResponse({ ok: false, error: 'Not Found' }, 404);
}

export default {
  async fetch(request, env) {
    return handleEdgeRequest(request, env);
  },
};
