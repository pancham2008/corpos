/**
 * CorpOS Multi-Provider Free Model Gateway (ASI01/ASI06/ASI08).
 * - Zero paid APIs, standard fetch() ONLY (no @google/genai)
 * - Supports gemini_free, groq_free, cloudflare_ai, openrouter_free, local_llamacpp,
 *   and deterministic_offline (default zero-key engine)
 * - Automatic HTTP 429 / 5xx / timeout failover -> Degraded Offline Mode
 * - Per-provider daily quota tracking & per-department soft throttles
 * - Mandatory Pre-Model Secret Scanner on every outbound request
 */

import { nowIso } from './crypto.ts';
import { CORE_DEPARTMENTS } from './registry.ts';
import { createAuditEntry, scanForSecrets } from './security.ts';
import type {
  DepartmentId,
  ProviderByokConfig,
  ProviderId,
  QuotaRecord,
  SecretScanResult,
} from './types.ts';
import { PROVIDER_DAILY_LIMITS, todayDateKey } from '../storage/adapter.ts';
import type { StorageAdapter } from '../storage/adapter.ts';

export interface GatewayRequest {
  actorId: string;
  department: DepartmentId;
  purpose: string;
  prompt: string;
  maxTokens?: number;
  timeoutMs?: number;
  /** Optional deterministic local response generator when offline or failed over */
  deterministicFallback?: () => string;
}

export interface GatewayResponse {
  ok: boolean;
  providerUsed: ProviderId;
  degradedOffline: boolean;
  text: string;
  tokensUsed: number;
  failoverTrail: Array<{ provider: ProviderId; reason: string }>;
  blockedByDlp?: boolean;
  dlpResult?: SecretScanResult;
}

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

const DEFAULT_PROVIDER_ORDER: ProviderId[] = [
  'deterministic_offline',
  'local_llamacpp',
  'gemini_free',
  'groq_free',
  'cloudflare_ai',
  'openrouter_free',
];

export class ModelGateway {
  private readonly storage: StorageAdapter;
  private config: ProviderByokConfig;
  private readonly fetchImpl: FetchLike;

  constructor(
    storage: StorageAdapter,
    config?: Partial<ProviderByokConfig>,
    fetchImpl?: FetchLike,
  ) {
    this.storage = storage;
    this.config = {
      preferredOrder: config?.preferredOrder ?? [...DEFAULT_PROVIDER_ORDER],
      geminiApiKey: config?.geminiApiKey,
      groqApiKey: config?.groqApiKey,
      cloudflareAccountId: config?.cloudflareAccountId,
      cloudflareApiToken: config?.cloudflareApiToken,
      openrouterApiKey: config?.openrouterApiKey,
      localLlamaUrl: config?.localLlamaUrl ?? 'http://127.0.0.1:8080',
    };
    this.fetchImpl = fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  getConfig(): ProviderByokConfig {
    return { ...this.config, preferredOrder: [...this.config.preferredOrder] };
  }

  updateConfig(partial: Partial<ProviderByokConfig>): void {
    this.config = {
      ...this.config,
      ...partial,
      preferredOrder: partial.preferredOrder ?? this.config.preferredOrder,
    };
  }

  private getOrCreateQuota(providerId: ProviderId): QuotaRecord {
    const state = this.storage.getState();
    const dateKey = todayDateKey();
    const id = `${providerId}:${dateKey}`;
    const existing = state.quotaRecords.find((q) => q.id === id);
    if (existing) return existing;

    const limits = PROVIDER_DAILY_LIMITS[providerId];
    const fresh: QuotaRecord = {
      id,
      providerId,
      dateKey,
      requestsUsed: 0,
      dailyRequestLimit: limits.requests,
      tokensUsed: 0,
      dailyTokenLimit: limits.tokens,
      departmentTokens: {
        executive: 0,
        operations: 0,
        cybersecurity: 0,
        engineering: 0,
        product_rnd: 0,
      },
      lastError: null,
      rateLimitedUntil: null,
      updatedAt: nowIso(),
    };
    state.quotaRecords.push(fresh);
    return fresh;
  }

  private isDepartmentSoftThrottled(department: DepartmentId): boolean {
    const deptMeta = CORE_DEPARTMENTS.find((d) => d.id === department);
    if (!deptMeta) return false;
    const state = this.storage.getState();
    const dateKey = todayDateKey();
    const used = state.quotaRecords
      .filter((q) => q.dateKey === dateKey && q.providerId !== 'deterministic_offline')
      .reduce((acc, q) => acc + (q.departmentTokens[department] ?? 0), 0);
    return used >= deptMeta.dailyTokenSoftCap;
  }

  private isProviderConfigured(providerId: ProviderId): boolean {
    switch (providerId) {
      case 'deterministic_offline':
        return true;
      case 'gemini_free':
        return Boolean(this.config.geminiApiKey?.trim());
      case 'groq_free':
        return Boolean(this.config.groqApiKey?.trim());
      case 'cloudflare_ai':
        return Boolean(
          this.config.cloudflareAccountId?.trim() &&
            this.config.cloudflareApiToken?.trim(),
        );
      case 'openrouter_free':
        return Boolean(this.config.openrouterApiKey?.trim());
      case 'local_llamacpp':
        return Boolean(this.config.localLlamaUrl?.trim());
    }
  }

  private estimateTokens(text: string): number {
    return Math.max(12, Math.ceil(text.length / 4));
  }

  private async appendAudit(
    actorId: string,
    eventType: 'DLP_BLOCK' | 'GATEWAY_FAILOVER',
    targetId: string,
    outcome: 'DENY' | 'INFO',
    details: string,
  ): Promise<void> {
    const state = this.storage.getState();
    const prevEntry = state.auditLog[state.auditLog.length - 1];
    const entry = await createAuditEntry({
      prevEntry,
      actorId,
      eventType,
      targetId,
      outcome,
      details,
    });
    await this.storage.appendAudit(entry);
  }

  private async invokeRemoteProvider(
    providerId: Exclude<ProviderId, 'deterministic_offline'>,
    prompt: string,
    maxTokens: number,
    timeoutMs: number,
  ): Promise<{ status: number; text?: string; error?: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      let url = '';
      let headers: Record<string, string> = { 'Content-Type': 'application/json' };
      let body: Record<string, unknown> = {};

      if (providerId === 'gemini_free') {
        const key = this.config.geminiApiKey ?? '';
        url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`;
        body = {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: maxTokens },
        };
      } else if (providerId === 'groq_free') {
        url = 'https://api.groq.com/openai/v1/chat/completions';
        headers.Authorization = `Bearer ${this.config.groqApiKey ?? ''}`;
        body = {
          model: 'llama-3.1-8b-instant',
          messages: [{ role: 'user', content: prompt }],
          max_tokens: maxTokens,
        };
      } else if (providerId === 'cloudflare_ai') {
        url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.config.cloudflareAccountId ?? '')}/ai/run/@cf/meta/llama-3.1-8b-instruct`;
        headers.Authorization = `Bearer ${this.config.cloudflareApiToken ?? ''}`;
        body = {
          messages: [{ role: 'user', content: prompt }],
          max_tokens: maxTokens,
        };
      } else if (providerId === 'openrouter_free') {
        url = 'https://openrouter.ai/api/v1/chat/completions';
        headers.Authorization = `Bearer ${this.config.openrouterApiKey ?? ''}`;
        headers['HTTP-Referer'] = 'https://corpos.local';
        body = {
          model: 'meta-llama/llama-3.1-8b-instruct:free',
          messages: [{ role: 'user', content: prompt }],
          max_tokens: maxTokens,
        };
      } else if (providerId === 'local_llamacpp') {
        const base = (this.config.localLlamaUrl ?? 'http://127.0.0.1:8080').replace(
          /\/$/,
          '',
        );
        url = `${base}/v1/chat/completions`;
        body = {
          model: 'local-gguf',
          messages: [{ role: 'user', content: prompt }],
          max_tokens: maxTokens,
        };
      }

      const response = await this.fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        return {
          status: response.status,
          error: `HTTP ${response.status} from ${providerId}`,
        };
      }

      const json = (await response.json()) as Record<string, unknown>;
      let text = '';
      if (providerId === 'gemini_free') {
        const candidates = json.candidates as
          | Array<{ content?: { parts?: Array<{ text?: string }> } }>
          | undefined;
        text = candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      } else if (providerId === 'cloudflare_ai') {
        const result = json.result as { response?: string } | undefined;
        text = result?.response ?? '';
      } else {
        const choices = json.choices as
          | Array<{ message?: { content?: string } }>
          | undefined;
        text = choices?.[0]?.message?.content ?? '';
      }

      return { status: 200, text: text.trim() || '[empty model response]' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        status: msg.toLowerCase().includes('abort') ? 408 : 503,
        error: msg,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Executes a model inference request with mandatory Pre-Model DLP scanning,
   * department soft-throttle enforcement, and automatic HTTP 429/timeout failover.
   */
  async complete(req: GatewayRequest): Promise<GatewayResponse> {
    // 1. Mandatory Pre-Model Secret Scanner (ASI01 / ASI06)
    const dlp = scanForSecrets(req.prompt);
    if (!dlp.clean) {
      const summary = dlp.findings.map((f) => `${f.ruleId}(${f.maskedSample})`).join(', ');
      await this.appendAudit(
        req.actorId,
        'DLP_BLOCK',
        req.purpose,
        'DENY',
        `Pre-Model Secret Scanner blocked outbound prompt containing sensitive material: ${summary}`,
      );
      return {
        ok: false,
        providerUsed: 'deterministic_offline',
        degradedOffline: false,
        text: '',
        tokensUsed: 0,
        failoverTrail: [{ provider: 'deterministic_offline', reason: 'DLP_BLOCK' }],
        blockedByDlp: true,
        dlpResult: dlp,
      };
    }

    const failoverTrail: Array<{ provider: ProviderId; reason: string }> = [];
    const maxTokens = req.maxTokens ?? 512;
    const timeoutMs = req.timeoutMs ?? 6000;
    const deptThrottled = this.isDepartmentSoftThrottled(req.department);

    const orderedProviders: ProviderId[] = [
      ...this.config.preferredOrder.filter((p) => p !== 'deterministic_offline'),
      'deterministic_offline',
    ];
    // If deterministic_offline is explicitly first in preferredOrder, honor it immediately without network calls
    const effectiveOrder: ProviderId[] =
      this.config.preferredOrder[0] === 'deterministic_offline' || deptThrottled
        ? ['deterministic_offline']
        : orderedProviders;

    if (deptThrottled) {
      failoverTrail.push({
        provider: 'deterministic_offline',
        reason: `Department "${req.department}" hit daily soft throttle; routed to ₹0 local engine`,
      });
    }

    let attemptedRemote = false;

    for (const providerId of effectiveOrder) {
      if (providerId === 'deterministic_offline') {
        const text =
          req.deterministicFallback?.() ??
          `[Deterministic Offline Engine] Completed ${req.purpose} for ${req.actorId} at ₹0 cost.`;
        const tokensUsed = this.estimateTokens(req.prompt) + this.estimateTokens(text);
        const quota = this.getOrCreateQuota('deterministic_offline');
        quota.requestsUsed += 1;
        quota.tokensUsed += tokensUsed;
        quota.departmentTokens[req.department] =
          (quota.departmentTokens[req.department] ?? 0) + tokensUsed;
        quota.updatedAt = nowIso();
        await this.storage.upsertQuota(quota);

        const state = this.storage.getState();
        const enteredDegraded = attemptedRemote && failoverTrail.length > 0;
        if (enteredDegraded) {
          state.company.degradedOfflineMode = true;
          state.company.activeProvider = 'deterministic_offline';
          state.company.updatedAt = nowIso();
          await this.storage.saveCompany(state.company);
          await this.appendAudit(
            req.actorId,
            'GATEWAY_FAILOVER',
            req.purpose,
            'INFO',
            `All remote providers failed over (${failoverTrail.map((f) => `${f.provider}:${f.reason}`).join(' -> ')}); switched to Degraded Offline Mode.`,
          );
        }

        return {
          ok: true,
          providerUsed: 'deterministic_offline',
          degradedOffline: enteredDegraded || state.company.degradedOfflineMode,
          text,
          tokensUsed,
          failoverTrail,
        };
      }

      if (!this.isProviderConfigured(providerId)) {
        continue;
      }

      const quota = this.getOrCreateQuota(providerId);
      if (
        quota.requestsUsed >= quota.dailyRequestLimit ||
        quota.tokensUsed >= quota.dailyTokenLimit
      ) {
        failoverTrail.push({ provider: providerId, reason: 'DAILY_QUOTA_EXCEEDED' });
        continue;
      }

      attemptedRemote = true;
      const remoteResult = await this.invokeRemoteProvider(
        providerId,
        req.prompt,
        maxTokens,
        timeoutMs,
      );

      if (remoteResult.status === 200 && remoteResult.text) {
        // Post-Tool/Model Secret Scanner check on output too
        const outputScan = scanForSecrets(remoteResult.text);
        const safeText = outputScan.clean ? remoteResult.text : outputScan.redactedText;
        const tokensUsed =
          this.estimateTokens(req.prompt) + this.estimateTokens(safeText);
        quota.requestsUsed += 1;
        quota.tokensUsed += tokensUsed;
        quota.departmentTokens[req.department] =
          (quota.departmentTokens[req.department] ?? 0) + tokensUsed;
        quota.lastError = null;
        quota.updatedAt = nowIso();
        await this.storage.upsertQuota(quota);

        const state = this.storage.getState();
        state.company.degradedOfflineMode = false;
        state.company.activeProvider = providerId;
        state.company.updatedAt = nowIso();
        await this.storage.saveCompany(state.company);

        return {
          ok: true,
          providerUsed: providerId,
          degradedOffline: false,
          text: safeText,
          tokensUsed,
          failoverTrail,
        };
      }

      // HTTP 429 or timeout / 5xx -> record rate limit & fail over to next provider
      const reason =
        remoteResult.status === 429
          ? 'HTTP_429_RATE_LIMITED'
          : remoteResult.status === 408
            ? 'TIMEOUT'
            : remoteResult.error ?? `HTTP_${remoteResult.status}`;
      quota.lastError = reason;
      if (remoteResult.status === 429) {
        quota.rateLimitedUntil = new Date(Date.now() + 60_000).toISOString();
      }
      quota.updatedAt = nowIso();
      await this.storage.upsertQuota(quota);
      failoverTrail.push({ provider: providerId, reason });
    }

    // Fallback safety net (should always resolve inside loop)
    return {
      ok: true,
      providerUsed: 'deterministic_offline',
      degradedOffline: true,
      text:
        req.deterministicFallback?.() ??
        `[Degraded Offline Mode] Deterministic completion for ${req.purpose}.`,
      tokensUsed: 24,
      failoverTrail,
    };
  }
}
