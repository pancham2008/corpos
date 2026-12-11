/**
 * CorpOS v4.0.0-stage4c 24/7 Zero-Cost Cloudflare Workers Free + D1 Free Edge Ingress.
 *
 * Strictly uses Cloudflare Workers Free (100K req/day) + D1 Free — NO paid Queues, NO R2.
 * Endpoints:
 *   - GET  /health           -> Worker status + queued D1 edge_events count
 *   - POST /webhook/github   -> Constant-time HMAC-SHA256 verification (`X-Hub-Signature-256`)
 *                               -> stores `issues` & failed `workflow_run` events in D1
 *   - POST /webhook/telegram -> Verifies `X-Telegram-Bot-Api-Secret-Token` + strict Owner `chat_id` lock
 *                               -> stores Owner commands (`/status`, `/kill`, `/approve`, `/discover`)
 *                               -> optionally triggers GitHub `repository_dispatch`
 */

const ALLOWED_TELEGRAM_COMMANDS = new Set([
  '/status',
  '/kill',
  '/approve',
  '/discover',
]);

const SAFE_REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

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

  return jsonResponse({ ok: false, error: 'Not Found' }, 404);
}

export default {
  async fetch(request, env) {
    return handleEdgeRequest(request, env);
  },
};
