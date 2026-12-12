/**
 * CorpOS v2.0.0 Multi-Provider Free Model Gateway (ASI01/ASI06/ASI08).
 * - Zero paid APIs, standard fetch() ONLY (zero @google/genai)
 * - Real live fetch() adapters for:
 *     1. Google Gemini Free Tier (generativelanguage.googleapis.com, gemini-3.5-flash-lite -> gemini-3.8-flash fallback)
 *     2. Groq Free Plan (api.groq.com/openai/v1/chat/completions, openai/gpt-oss-120b)
 *     3. Cloudflare Workers AI (api.cloudflare.com/client/v4/accounts/{accountId}/ai/run/{model})
 *     4. OpenRouter :free (openrouter.ai/api/v1/chat/completions)
 *     5. Local llama.cpp Server (http://127.0.0.1:8080/v1/chat/completions)
 *     6. Deterministic Offline Engine (zero-key ₹0 default)
 * - Mandatory Pre-Model Secret Scanner before every fetch()
 * - Mandatory Legal Guardrail stamp on all legal-* agent responses
 * - Records prompt_tokens, completion_tokens, latency_ms, and http_status into quota_ledger
 * - Automatic HTTP 429 / 5xx / timeout failover -> Degraded Offline Mode
 */

import { formatAgentSystemPrompt } from './agentSops.ts';
import { stampLegalOutput } from './analytics.ts';
import { nowIso } from './crypto.ts';
import { CORE_DEPARTMENTS } from './registry.ts';
import { createAuditEntry, scanForSecrets } from './security.ts';
import type {
  Agent,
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
  /** Optional explicit SOP system prompt override; auto-resolved from agent SOP contract when omitted */
  systemPrompt?: string;
  maxTokens?: number;
  timeoutMs?: number;
  /** Optional deterministic local response generator when offline or failed over */
  deterministicFallback?: () => string;
}

/**
 * Pure helper assembling an agent's strict SOP Contract system prompt + user task prompt.
 */
export function assembleAgentPromptPayload(
  agent: Agent,
  userPrompt: string,
): { systemPrompt: string; userPrompt: string } {
  return {
    systemPrompt: formatAgentSystemPrompt(agent),
    userPrompt,
  };
}

export interface GatewayResponse {
  ok: boolean;
  providerUsed: ProviderId;
  degradedOffline: boolean;
  text: string;
  tokensUsed: number;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  httpStatus: number;
  failoverTrail: Array<{ provider: ProviderId; reason: string; httpStatus?: number }>;
  blockedByDlp?: boolean;
  dlpResult?: SecretScanResult;
}

export interface ProviderTestResult {
  providerId: ProviderId;
  ok: boolean;
  httpStatus: number;
  latencyMs: number;
  message: string;
}

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export const LIVE_FREE_PROVIDER_PRIORITY: readonly ProviderId[] = [
  'gemini_free',
  'groq_free',
  'cloudflare_ai',
  'openrouter_free',
];

export const ALL_PROVIDER_IDS: readonly ProviderId[] = [
  'deterministic_offline',
  'gemini_free',
  'groq_free',
  'cloudflare_ai',
  'openrouter_free',
  'local_llamacpp',
];

const DEFAULT_OFFLINE_ORDER: ProviderId[] = [
  'deterministic_offline',
  'local_llamacpp',
  'gemini_free',
  'groq_free',
  'cloudflare_ai',
  'openrouter_free',
];

export const DEFAULT_PROVIDER_MODELS = {
  gemini_free: 'gemini-3.5-flash-lite',
  groq_free: 'openai/gpt-oss-120b',
  cloudflare_ai: '@cf/meta/llama-3.1-8b-instruct',
  openrouter_free: 'meta-llama/llama-3.3-70b-instruct:free',
  local_llamacpp: 'local-gguf',
} as const;

export const GEMINI_FALLBACK_MODEL = 'gemini-3.8-flash';

/**
 * Safely reads optional Node/Termux environment variables (keys + model overrides)
 * without ever touching SQLite or git.
 */
export function readEnvGatewayConfig(): Partial<ProviderByokConfig> {
  if (typeof process === 'undefined' || !process.env) return {};
  const env = process.env;
  const cfg: Partial<ProviderByokConfig> = {};
  if (env.CORPOS_GEMINI_KEY) cfg.geminiApiKey = env.CORPOS_GEMINI_KEY;
  if (env.CORPOS_GEMINI_MODEL) cfg.geminiModel = env.CORPOS_GEMINI_MODEL.trim();
  if (env.CORPOS_GROQ_KEY) cfg.groqApiKey = env.CORPOS_GROQ_KEY;
  if (env.CORPOS_GROQ_MODEL) cfg.groqModel = env.CORPOS_GROQ_MODEL.trim();
  if (env.CORPOS_CF_ACCOUNT_ID) cfg.cloudflareAccountId = env.CORPOS_CF_ACCOUNT_ID;
  if (env.CORPOS_CF_TOKEN) cfg.cloudflareApiToken = env.CORPOS_CF_TOKEN;
  if (env.CORPOS_CF_MODEL) cfg.cloudflareModel = env.CORPOS_CF_MODEL.trim();
  if (env.CORPOS_OPENROUTER_KEY) cfg.openrouterApiKey = env.CORPOS_OPENROUTER_KEY;
  if (env.CORPOS_OPENROUTER_MODEL) {
    cfg.openrouterModel = env.CORPOS_OPENROUTER_MODEL.trim();
  }
  if (env.CORPOS_LLAMACPP_URL) cfg.localLlamaUrl = env.CORPOS_LLAMACPP_URL;
  return cfg;
}

/** Backwards-compatible alias for `readEnvGatewayConfig()`. */
export const loadEnvByokConfig = readEnvGatewayConfig;

/**
 * Returns configured live cloud free-tier providers in priority order:
 * gemini_free -> groq_free -> cloudflare_ai -> openrouter_free.
 */
export function detectConfiguredLiveProviders(
  cfg: Partial<ProviderByokConfig>,
): ProviderId[] {
  const configured: ProviderId[] = [];
  if (cfg.geminiApiKey?.trim()) configured.push('gemini_free');
  if (cfg.groqApiKey?.trim()) configured.push('groq_free');
  if (cfg.cloudflareAccountId?.trim() && cfg.cloudflareApiToken?.trim()) {
    configured.push('cloudflare_ai');
  }
  if (cfg.openrouterApiKey?.trim()) configured.push('openrouter_free');
  return configured;
}

/**
 * Builds the effective provider failover chain.
 * - Honors explicit `preferredOrder` when supplied (e.g. `--provider deterministic_offline`).
 * - Otherwise auto-detects live free providers from env/config and appends `deterministic_offline` as failover.
 * - Falls back to zero-key `deterministic_offline` primary when no live keys are configured.
 */
export function resolveProviderOrder(
  cfg: Partial<ProviderByokConfig>,
  explicitLocalLlamaConfigured = false,
): ProviderId[] {
  if (cfg.preferredOrder && cfg.preferredOrder.length > 0) {
    const deduped = Array.from(new Set(cfg.preferredOrder));
    if (!deduped.includes('deterministic_offline')) {
      deduped.push('deterministic_offline');
    }
    return deduped;
  }

  const liveConfigured = detectConfiguredLiveProviders(cfg);
  if (liveConfigured.length > 0) {
    const order: ProviderId[] = [...liveConfigured];
    if (explicitLocalLlamaConfigured && cfg.localLlamaUrl?.trim()) {
      order.push('local_llamacpp');
    }
    order.push('deterministic_offline');
    return order;
  }

  if (explicitLocalLlamaConfigured && cfg.localLlamaUrl?.trim()) {
    return ['local_llamacpp', 'deterministic_offline'];
  }

  return [...DEFAULT_OFFLINE_ORDER];
}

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
    const envCfg = readEnvGatewayConfig();
    const mergedKeys: Partial<ProviderByokConfig> = {
      preferredOrder: config?.preferredOrder,
      geminiApiKey: config?.geminiApiKey ?? envCfg.geminiApiKey,
      groqApiKey: config?.groqApiKey ?? envCfg.groqApiKey,
      cloudflareAccountId: config?.cloudflareAccountId ?? envCfg.cloudflareAccountId,
      cloudflareApiToken: config?.cloudflareApiToken ?? envCfg.cloudflareApiToken,
      openrouterApiKey: config?.openrouterApiKey ?? envCfg.openrouterApiKey,
      localLlamaUrl: config?.localLlamaUrl ?? envCfg.localLlamaUrl,
    };
    const explicitLocalLlama = Boolean(
      config?.localLlamaUrl?.trim() || envCfg.localLlamaUrl?.trim(),
    );

    this.config = {
      preferredOrder: resolveProviderOrder(mergedKeys, explicitLocalLlama),
      geminiApiKey: mergedKeys.geminiApiKey,
      geminiModel:
        config?.geminiModel ?? envCfg.geminiModel ?? DEFAULT_PROVIDER_MODELS.gemini_free,
      groqApiKey: mergedKeys.groqApiKey,
      groqModel:
        config?.groqModel ?? envCfg.groqModel ?? DEFAULT_PROVIDER_MODELS.groq_free,
      cloudflareAccountId: mergedKeys.cloudflareAccountId,
      cloudflareApiToken: mergedKeys.cloudflareApiToken,
      cloudflareModel:
        config?.cloudflareModel ??
        envCfg.cloudflareModel ??
        DEFAULT_PROVIDER_MODELS.cloudflare_ai,
      openrouterApiKey: mergedKeys.openrouterApiKey,
      openrouterModel:
        config?.openrouterModel ??
        envCfg.openrouterModel ??
        DEFAULT_PROVIDER_MODELS.openrouter_free,
      localLlamaUrl:
        mergedKeys.localLlamaUrl ?? 'http://127.0.0.1:8080',
      localLlamaModel:
        config?.localLlamaModel ?? DEFAULT_PROVIDER_MODELS.local_llamacpp,
    };
    this.fetchImpl = fetchImpl ?? globalThis.fetch.bind(globalThis);

    // Sync activeProvider in company state when storage is already initialized
    try {
      const state = this.storage.getState();
      const primary = this.getPrimaryProvider();
      if (state.company.activeProvider !== primary) {
        state.company.activeProvider = primary;
      }
    } catch {
      // Storage may not be initialized yet; ignored safely
    }
  }

  getPrimaryProvider(): ProviderId {
    return this.config.preferredOrder[0] ?? 'deterministic_offline';
  }

  isLiveMode(): boolean {
    const primary = this.getPrimaryProvider();
    if (primary === 'deterministic_offline') return false;
    return this.config.preferredOrder.some(
      (p) => p !== 'deterministic_offline' && this.isProviderConfigured(p),
    );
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
    if (existing) {
      // Backfill v2 fields cleanly if loaded from older snapshot
      existing.promptTokens = existing.promptTokens ?? 0;
      existing.completionTokens = existing.completionTokens ?? 0;
      existing.lastLatencyMs = existing.lastLatencyMs ?? null;
      existing.lastHttpStatus = existing.lastHttpStatus ?? null;
      existing.departmentTokens = {
        executive: existing.departmentTokens?.executive ?? 0,
        operations: existing.departmentTokens?.operations ?? 0,
        hr: existing.departmentTokens?.hr ?? 0,
        cybersecurity: existing.departmentTokens?.cybersecurity ?? 0,
        engineering: existing.departmentTokens?.engineering ?? 0,
        finance: existing.departmentTokens?.finance ?? 0,
        marketing: existing.departmentTokens?.marketing ?? 0,
        sales: existing.departmentTokens?.sales ?? 0,
        rnd: existing.departmentTokens?.rnd ?? 0,
        legal_compliance: existing.departmentTokens?.legal_compliance ?? 0,
        product_design: existing.departmentTokens?.product_design ?? 0,
        data_bi: existing.departmentTokens?.data_bi ?? 0,
      };
      return existing;
    }

    const limits = PROVIDER_DAILY_LIMITS[providerId];
    const fresh: QuotaRecord = {
      id,
      providerId,
      dateKey,
      requestsUsed: 0,
      dailyRequestLimit: limits.requests,
      tokensUsed: 0,
      promptTokens: 0,
      completionTokens: 0,
      dailyTokenLimit: limits.tokens,
      departmentTokens: {
        executive: 0,
        operations: 0,
        hr: 0,
        cybersecurity: 0,
        engineering: 0,
        finance: 0,
        marketing: 0,
        sales: 0,
        rnd: 0,
        legal_compliance: 0,
        product_design: 0,
        data_bi: 0,
      },
      lastLatencyMs: null,
      lastHttpStatus: null,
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
    return Math.max(8, Math.ceil(text.length / 4));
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

  private resolveSystemPromptForActor(
    actorId: string,
    explicitSystemPrompt?: string,
  ): string {
    if (typeof explicitSystemPrompt === 'string' && explicitSystemPrompt.trim()) {
      return explicitSystemPrompt.trim();
    }
    try {
      const state = this.storage.getState();
      const agent = state.agents.find((a) => a.id === actorId);
      if (agent) {
        return formatAgentSystemPrompt(agent);
      }
    } catch {
      // Storage may not be initialized yet; safely skip auto-resolution
    }
    return '';
  }

  private async invokeRemoteProvider(
    providerId: Exclude<ProviderId, 'deterministic_offline'>,
    prompt: string,
    maxTokens: number,
    timeoutMs: number,
    systemPrompt = '',
  ): Promise<{
    status: number;
    latencyMs: number;
    text?: string;
    promptTokens?: number;
    completionTokens?: number;
    error?: string;
  }> {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      let url = '';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      let body: Record<string, unknown> = {};
      const chatMessages = systemPrompt
        ? [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt },
          ]
        : [{ role: 'user', content: prompt }];

      if (providerId === 'gemini_free') {
        const model = this.config.geminiModel || DEFAULT_PROVIDER_MODELS.gemini_free;
        url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
        headers['x-goog-api-key'] = this.config.geminiApiKey ?? '';
        body = {
          ...(systemPrompt
            ? { systemInstruction: { parts: [{ text: systemPrompt }] } }
            : {}),
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: maxTokens, temperature: 0.2 },
        };
      } else if (providerId === 'groq_free') {
        url = 'https://api.groq.com/openai/v1/chat/completions';
        headers.Authorization = `Bearer ${this.config.groqApiKey ?? ''}`;
        body = {
          model: this.config.groqModel || DEFAULT_PROVIDER_MODELS.groq_free,
          messages: chatMessages,
          max_tokens: maxTokens,
          temperature: 0.2,
        };
      } else if (providerId === 'cloudflare_ai') {
        const model =
          this.config.cloudflareModel || DEFAULT_PROVIDER_MODELS.cloudflare_ai;
        url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.config.cloudflareAccountId ?? '')}/ai/run/${model}`;
        headers.Authorization = `Bearer ${this.config.cloudflareApiToken ?? ''}`;
        body = {
          messages: chatMessages,
          max_tokens: maxTokens,
        };
      } else if (providerId === 'openrouter_free') {
        url = 'https://openrouter.ai/api/v1/chat/completions';
        headers.Authorization = `Bearer ${this.config.openrouterApiKey ?? ''}`;
        headers['HTTP-Referer'] = 'https://praduman-supanekar.github.io';
        headers['X-Title'] = 'CorpOS v4.6.0';
        body = {
          model:
            this.config.openrouterModel || DEFAULT_PROVIDER_MODELS.openrouter_free,
          messages: chatMessages,
          max_tokens: maxTokens,
        };
      } else if (providerId === 'local_llamacpp') {
        const base = (this.config.localLlamaUrl ?? 'http://127.0.0.1:8080').replace(
          /\/$/,
          '',
        );
        url = `${base}/v1/chat/completions`;
        body = {
          model:
            this.config.localLlamaModel || DEFAULT_PROVIDER_MODELS.local_llamacpp,
          messages: chatMessages,
          max_tokens: maxTokens,
          temperature: 0.2,
        };
      }

      let response = await this.fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      // Automatic Gemini model fallback (e.g., gemini-3.5-flash-lite -> gemini-3.8-flash on 404/400/429)
      if (
        providerId === 'gemini_free' &&
        !response.ok &&
        (response.status === 404 || response.status === 400 || response.status === 429)
      ) {
        const primaryModel =
          this.config.geminiModel || DEFAULT_PROVIDER_MODELS.gemini_free;
        if (primaryModel !== GEMINI_FALLBACK_MODEL) {
          const fallbackUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_FALLBACK_MODEL)}:generateContent`;
          response = await this.fetchImpl(fallbackUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            signal: controller.signal,
          });
        }
      }

      const latencyMs = Math.max(1, Date.now() - started);

      if (!response.ok) {
        return {
          status: response.status,
          latencyMs,
          error: `HTTP ${response.status} from ${providerId}`,
        };
      }

      const json = (await response.json()) as Record<string, unknown>;
      let text = '';
      let promptTokens: number | undefined;
      let completionTokens: number | undefined;

      if (providerId === 'gemini_free') {
        const candidates = json.candidates as
          | Array<{ content?: { parts?: Array<{ text?: string }> } }>
          | undefined;
        text = candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        const meta = json.usageMetadata as
          | { promptTokenCount?: number; candidatesTokenCount?: number }
          | undefined;
        promptTokens = meta?.promptTokenCount;
        completionTokens = meta?.candidatesTokenCount;
      } else if (providerId === 'cloudflare_ai') {
        const result = json.result as
          | {
              response?: string;
              usage?: { prompt_tokens?: number; completion_tokens?: number };
            }
          | undefined;
        text = result?.response ?? '';
        promptTokens = result?.usage?.prompt_tokens;
        completionTokens = result?.usage?.completion_tokens;
      } else {
        const choices = json.choices as
          | Array<{ message?: { content?: string } }>
          | undefined;
        text = choices?.[0]?.message?.content ?? '';
        const usage = json.usage as
          | { prompt_tokens?: number; completion_tokens?: number }
          | undefined;
        promptTokens = usage?.prompt_tokens;
        completionTokens = usage?.completion_tokens;
      }

      return {
        status: response.status,
        latencyMs,
        text: text.trim() || '[empty model response]',
        promptTokens,
        completionTokens,
      };
    } catch (err) {
      const latencyMs = Math.max(1, Date.now() - started);
      const msg = err instanceof Error ? err.message : String(err);
      return {
        status: msg.toLowerCase().includes('abort') ? 408 : 503,
        latencyMs,
        error: msg,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Tests connectivity against a single provider without exposing secrets.
   */
  async testProviderConnection(
    providerId: ProviderId,
  ): Promise<ProviderTestResult> {
    if (providerId === 'deterministic_offline') {
      return {
        providerId,
        ok: true,
        httpStatus: 200,
        latencyMs: 1,
        message: 'Local Deterministic Engine ready (₹0/month, 100% offline).',
      };
    }
    if (!this.isProviderConfigured(providerId)) {
      return {
        providerId,
        ok: false,
        httpStatus: 400,
        latencyMs: 0,
        message: `Provider "${providerId}" is missing required credentials or URL.`,
      };
    }
    const res = await this.invokeRemoteProvider(
      providerId,
      'Respond with OK for CorpOS connectivity probe.',
      16,
      5000,
    );
    const quota = this.getOrCreateQuota(providerId);
    quota.lastLatencyMs = res.latencyMs;
    quota.lastHttpStatus = res.status;
    quota.lastError = res.status === 200 ? null : (res.error ?? `HTTP_${res.status}`);
    quota.updatedAt = nowIso();
    await this.storage.upsertQuota(quota);

    return {
      providerId,
      ok: res.status === 200,
      httpStatus: res.status,
      latencyMs: res.latencyMs,
      message:
        res.status === 200
          ? `Connected to ${providerId} in ${res.latencyMs}ms (HTTP 200).`
          : `Connection failed (${res.error ?? `HTTP ${res.status}`}) in ${res.latencyMs}ms.`,
    };
  }

  /**
   * Executes a model inference request with mandatory Pre-Model DLP scanning,
   * real token & latency telemetry, legal-* disclaimer stamping, and automatic 429 failover.
   */
  async complete(req: GatewayRequest): Promise<GatewayResponse> {
    const started = Date.now();
    const effectiveSystemPrompt = this.resolveSystemPromptForActor(
      req.actorId,
      req.systemPrompt,
    );
    // 1. Mandatory Pre-Model Secret Scanner (ASI01 / ASI06)
    const dlpInput = effectiveSystemPrompt
      ? `${effectiveSystemPrompt}\n\n${req.prompt}`
      : req.prompt;
    const dlp = scanForSecrets(dlpInput);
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
        promptTokens: 0,
        completionTokens: 0,
        latencyMs: Math.max(1, Date.now() - started),
        httpStatus: 403,
        failoverTrail: [{ provider: 'deterministic_offline', reason: 'DLP_BLOCK', httpStatus: 403 }],
        blockedByDlp: true,
        dlpResult: dlp,
      };
    }

    const failoverTrail: Array<{
      provider: ProviderId;
      reason: string;
      httpStatus?: number;
    }> = [];
    const maxTokens = req.maxTokens ?? 512;
    const timeoutMs = req.timeoutMs ?? 6000;
    const deptThrottled = this.isDepartmentSoftThrottled(req.department);

    const orderedProviders: ProviderId[] = [
      ...this.config.preferredOrder.filter((p) => p !== 'deterministic_offline'),
      'deterministic_offline',
    ];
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
        const rawText =
          req.deterministicFallback?.() ??
          `[Deterministic Offline Engine] Completed ${req.purpose} for ${req.actorId} at ₹0 cost.`;
        const finalText = stampLegalOutput(req.actorId, rawText);
        const promptTokens = this.estimateTokens(req.prompt);
        const completionTokens = this.estimateTokens(finalText);
        const tokensUsed = promptTokens + completionTokens;
        const latencyMs = Math.max(1, Date.now() - started);

        const quota = this.getOrCreateQuota('deterministic_offline');
        quota.requestsUsed += 1;
        quota.promptTokens += promptTokens;
        quota.completionTokens += completionTokens;
        quota.tokensUsed += tokensUsed;
        quota.lastLatencyMs = latencyMs;
        quota.lastHttpStatus = 200;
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
          text: finalText,
          tokensUsed,
          promptTokens,
          completionTokens,
          latencyMs,
          httpStatus: 200,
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
        failoverTrail.push({ provider: providerId, reason: 'DAILY_QUOTA_EXCEEDED', httpStatus: 429 });
        continue;
      }

      attemptedRemote = true;
      const remoteResult = await this.invokeRemoteProvider(
        providerId,
        req.prompt,
        maxTokens,
        timeoutMs,
        effectiveSystemPrompt,
      );

      if (remoteResult.status === 200 && remoteResult.text) {
        const outputScan = scanForSecrets(remoteResult.text);
        const safeText = outputScan.clean ? remoteResult.text : outputScan.redactedText;
        const finalText = stampLegalOutput(req.actorId, safeText);
        const promptTokens =
          remoteResult.promptTokens ?? this.estimateTokens(req.prompt);
        const completionTokens =
          remoteResult.completionTokens ?? this.estimateTokens(finalText);
        const tokensUsed = promptTokens + completionTokens;

        quota.requestsUsed += 1;
        quota.promptTokens += promptTokens;
        quota.completionTokens += completionTokens;
        quota.tokensUsed += tokensUsed;
        quota.lastLatencyMs = remoteResult.latencyMs;
        quota.lastHttpStatus = remoteResult.status;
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
          text: finalText,
          tokensUsed,
          promptTokens,
          completionTokens,
          latencyMs: remoteResult.latencyMs,
          httpStatus: remoteResult.status,
          failoverTrail,
        };
      }

      const reason =
        remoteResult.status === 429
          ? 'HTTP_429_RATE_LIMITED'
          : remoteResult.status === 408
            ? 'TIMEOUT'
            : remoteResult.error ?? `HTTP_${remoteResult.status}`;
      quota.lastError = reason;
      quota.lastLatencyMs = remoteResult.latencyMs;
      quota.lastHttpStatus = remoteResult.status;
      if (remoteResult.status === 429) {
        quota.rateLimitedUntil = new Date(Date.now() + 60_000).toISOString();
      }
      quota.updatedAt = nowIso();
      await this.storage.upsertQuota(quota);
      failoverTrail.push({
        provider: providerId,
        reason,
        httpStatus: remoteResult.status,
      });
    }

    const fallbackText = stampLegalOutput(
      req.actorId,
      req.deterministicFallback?.() ??
        `[Degraded Offline Mode] Deterministic completion for ${req.purpose}.`,
    );
    return {
      ok: true,
      providerUsed: 'deterministic_offline',
      degradedOffline: true,
      text: fallbackText,
      tokensUsed: 24,
      promptTokens: 12,
      completionTokens: 12,
      latencyMs: Math.max(1, Date.now() - started),
      httpStatus: 200,
      failoverTrail,
    };
  }
}
