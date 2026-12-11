/**
 * CorpOS v4.2.0 Connection Center (12 Zero-Cost Integrations).
 * - Evaluates configuration and runs real non-destructive health checks via native fetch()
 * - STRICT SECRET ISOLATION: NEVER stores raw API keys, PATs, bot tokens, or OAuth tokens in SQLite or audit logs
 * - All error strings are scrubbed through Pre-Model Secret Scanner before persistence
 */

import { nowIso } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import { scanForSecrets } from '../core/security.ts';
import type {
  IntegrationId,
  IntegrationRecord,
  IntegrationStatus,
  PersistedCorpState,
} from '../core/types.ts';
import { createDefaultIntegrations, type StorageAdapter } from '../storage/adapter.ts';

export interface ConnectionSnapshot extends IntegrationRecord {
  configuredEnv: string[];
  missingEnv: string[];
  isConfigured: boolean;
}

export interface ConnectionTestOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface ConnectionTestResult {
  integration: IntegrationRecord;
  ok: boolean;
  httpStatus: number | null;
  message: string;
  configuredEnv: string[];
  missingEnv: string[];
}

function resolveEnvMap(
  override?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  if (override) return override;
  if (typeof process !== 'undefined' && process.env) {
    return process.env;
  }
  return {};
}

function sanitizeErrorMessage(raw: string): string {
  return scanForSecrets(raw).redactedText.slice(0, 240);
}

/**
 * Evaluates all 12 integrations against process.env (never exposing or storing secret values).
 */
export function getConnectionSnapshots(
  state: PersistedCorpState,
  envOverride?: Record<string, string | undefined>,
): ConnectionSnapshot[] {
  const env = resolveEnvMap(envOverride);
  const existingMap = new Map(
    (state.integrations || []).map((i) => [i.integrationId, i]),
  );
  const baseList = createDefaultIntegrations();

  return baseList.map((defaults) => {
    const stored = existingMap.get(defaults.integrationId) ?? defaults;
    const configuredEnv: string[] = [];
    const missingEnv: string[] = [];

    for (const envName of stored.requiredEnv) {
      const val = env[envName];
      if (typeof val === 'string' && val.trim().length > 0) {
        configuredEnv.push(envName);
      } else {
        missingEnv.push(envName);
      }
    }

    const isConfigured = missingEnv.length === 0;
    let derivedStatus: IntegrationStatus = stored.status;
    if (!isConfigured) {
      derivedStatus = 'DISCONNECTED';
    } else if (stored.status === 'DISCONNECTED') {
      derivedStatus = 'CONNECTED';
    }

    return {
      ...stored,
      status: derivedStatus,
      configuredEnv,
      missingEnv,
      isConfigured,
    };
  });
}

/**
 * Synchronizes integration connection status into SQLite/Browser storage without persisting any raw secret values.
 */
export async function syncConnectionsToStorage(
  storage: StorageAdapter,
  envOverride?: Record<string, string | undefined>,
): Promise<ConnectionSnapshot[]> {
  const snapshots = getConnectionSnapshots(storage.getState(), envOverride);
  const ts = nowIso();
  for (const snap of snapshots) {
    const record: IntegrationRecord = {
      integrationId: snap.integrationId,
      name: snap.name,
      category: snap.category,
      authType: snap.authType,
      requiredEnv: [...snap.requiredEnv],
      status: snap.status,
      lastTestedAt: snap.lastTestedAt,
      lastError: snap.isConfigured
        ? snap.lastError
        : `Missing env: ${snap.missingEnv.join(', ')}`,
      quotaSummary: {
        ...snap.quotaSummary,
        configuredEnvCount: snap.configuredEnv.length,
        requiredEnvCount: snap.requiredEnv.length,
      },
      updatedAt: ts,
    };
    await storage.upsertIntegration(record);
  }
  return snapshots;
}

async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs a real non-destructive health check for a single integration using native fetch().
 */
export async function testIntegrationHealth(
  orchestrator: CorpOSOrchestrator,
  integrationId: IntegrationId,
  options: ConnectionTestOptions = {},
): Promise<ConnectionTestResult> {
  const env = resolveEnvMap(options.env);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 6000;
  const snapshots = getConnectionSnapshots(orchestrator.getState(), env);
  const target = snapshots.find((s) => s.integrationId === integrationId);

  if (!target) {
    throw new Error(`Unknown integration "${integrationId}"`);
  }

  const ts = nowIso();

  if (!target.isConfigured) {
    const msg = `Missing required env var(s): ${target.missingEnv.join(', ')}`;
    const updated: IntegrationRecord = {
      integrationId: target.integrationId,
      name: target.name,
      category: target.category,
      authType: target.authType,
      requiredEnv: [...target.requiredEnv],
      status: 'DISCONNECTED',
      lastTestedAt: ts,
      lastError: msg,
      quotaSummary: {
        ...target.quotaSummary,
        configuredEnvCount: target.configuredEnv.length,
        requiredEnvCount: target.requiredEnv.length,
      },
      updatedAt: ts,
    };
    await orchestrator.storage.upsertIntegration(updated);
    await orchestrator.appendAudit({
      actorId: 'human-owner',
      eventType: 'CONNECTION_TESTED',
      targetId: integrationId,
      outcome: 'INFO',
      details: `Health check for "${target.name}" (${integrationId}): DISCONNECTED (${msg}).`,
    });
    return {
      integration: updated,
      ok: false,
      httpStatus: null,
      message: msg,
      configuredEnv: target.configuredEnv,
      missingEnv: target.missingEnv,
    };
  }

  let status: IntegrationStatus = 'CONNECTED';
  let httpStatus: number | null = null;
  let message = 'Connected and verified';
  let lastError: string | null = null;

  try {
    let res: Response;
    switch (integrationId) {
      case 'telegram': {
        const token = env.CORPOS_TELEGRAM_BOT_TOKEN!.trim();
        res = await fetchWithTimeout(
          fetchImpl,
          `https://api.telegram.org/bot${token}/getMe`,
          { method: 'GET' },
          timeoutMs,
        );
        break;
      }
      case 'github': {
        const token = env.CORPOS_GITHUB_TOKEN!.trim();
        res = await fetchWithTimeout(
          fetchImpl,
          'https://api.github.com/user',
          {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: 'application/vnd.github+json',
              'User-Agent': 'CorpOS-v4',
            },
          },
          timeoutMs,
        );
        break;
      }
      case 'cloudflare_edge':
      case 'cloudflare_ai': {
        const token = env.CORPOS_CF_TOKEN!.trim();
        res = await fetchWithTimeout(
          fetchImpl,
          'https://api.cloudflare.com/client/v4/user/tokens/verify',
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
          },
          timeoutMs,
        );
        break;
      }
      case 'gemini_free': {
        const key = env.CORPOS_GEMINI_KEY!.trim();
        res = await fetchWithTimeout(
          fetchImpl,
          `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1&key=${encodeURIComponent(key)}`,
          { method: 'GET' },
          timeoutMs,
        );
        break;
      }
      case 'groq_free': {
        const key = env.CORPOS_GROQ_KEY!.trim();
        res = await fetchWithTimeout(
          fetchImpl,
          'https://api.groq.com/openai/v1/models',
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${key}` },
          },
          timeoutMs,
        );
        break;
      }
      case 'openrouter_free': {
        const key = env.CORPOS_OPENROUTER_KEY!.trim();
        res = await fetchWithTimeout(
          fetchImpl,
          'https://openrouter.ai/api/v1/models',
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${key}` },
          },
          timeoutMs,
        );
        break;
      }
      case 'local_llamacpp': {
        const base = (env.CORPOS_LLAMACPP_URL || env.CORPOS_LOCAL_LLAMA_URL || '')
          .trim()
          .replace(/\/+$/, '');
        res = await fetchWithTimeout(
          fetchImpl,
          `${base}/health`,
          { method: 'GET' },
          timeoutMs,
        );
        break;
      }
      case 'tavily_search': {
        const key = env.CORPOS_TAVILY_KEY!.trim();
        res = await fetchWithTimeout(
          fetchImpl,
          'https://api.tavily.com/search',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              api_key: key,
              query: 'corpos health check',
              max_results: 1,
            }),
          },
          timeoutMs,
        );
        break;
      }
      case 'gmail_oauth': {
        const token = env.CORPOS_GMAIL_TOKEN!.trim();
        res = await fetchWithTimeout(
          fetchImpl,
          `https://www.googleapis.com/oauth2/v1/tokeninfo?access_token=${encodeURIComponent(token)}`,
          { method: 'GET' },
          timeoutMs,
        );
        break;
      }
      case 'youtube_oauth': {
        const token = env.CORPOS_YOUTUBE_TOKEN!.trim();
        res = await fetchWithTimeout(
          fetchImpl,
          `https://www.googleapis.com/oauth2/v1/tokeninfo?access_token=${encodeURIComponent(token)}`,
          { method: 'GET' },
          timeoutMs,
        );
        break;
      }
      case 'whatsapp_cloud': {
        const token = env.CORPOS_WHATSAPP_TOKEN!.trim();
        const phoneId = env.CORPOS_WHATSAPP_PHONE_ID!.trim();
        res = await fetchWithTimeout(
          fetchImpl,
          `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}`,
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
          },
          timeoutMs,
        );
        break;
      }
    }

    httpStatus = res.status;
    if (res.ok) {
      status = 'CONNECTED';
      message = `Verified (HTTP ${res.status})`;
      lastError = null;
    } else if (res.status === 401 || res.status === 403) {
      status = 'EXPIRED';
      lastError = `Authentication rejected or expired (HTTP ${res.status})`;
      message = lastError;
    } else {
      status = 'ERROR';
      lastError = `Endpoint returned HTTP ${res.status}`;
      message = lastError;
    }
  } catch (err) {
    status = 'ERROR';
    const rawMsg = err instanceof Error ? err.message : String(err);
    lastError = sanitizeErrorMessage(rawMsg);
    message = lastError;
  }

  const updated: IntegrationRecord = {
    integrationId: target.integrationId,
    name: target.name,
    category: target.category,
    authType: target.authType,
    requiredEnv: [...target.requiredEnv],
    status,
    lastTestedAt: ts,
    lastError,
    quotaSummary: {
      ...target.quotaSummary,
      configuredEnvCount: target.configuredEnv.length,
      requiredEnvCount: target.requiredEnv.length,
      lastHttpStatus: httpStatus,
    },
    updatedAt: ts,
  };

  await orchestrator.storage.upsertIntegration(updated);
  await orchestrator.appendAudit({
    actorId: 'human-owner',
    eventType: 'CONNECTION_TESTED',
    targetId: integrationId,
    outcome: status === 'CONNECTED' ? 'ALLOW' : 'DENY',
    details: `Health check for "${target.name}" (${integrationId}): ${status} (${message}).`,
  });

  return {
    integration: updated,
    ok: status === 'CONNECTED',
    httpStatus,
    message,
    configuredEnv: target.configuredEnv,
    missingEnv: target.missingEnv,
  };
}

export async function testAllIntegrations(
  orchestrator: CorpOSOrchestrator,
  options: ConnectionTestOptions = {},
): Promise<ConnectionTestResult[]> {
  const snapshots = getConnectionSnapshots(orchestrator.getState(), options.env);
  const results: ConnectionTestResult[] = [];
  for (const snap of snapshots) {
    results.push(
      await testIntegrationHealth(orchestrator, snap.integrationId, options),
    );
  }
  return results;
}
