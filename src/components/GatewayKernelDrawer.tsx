import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  KeyRound,
  Plug,
  Radio,
  Server,
  Unplug,
  X,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_PROVIDER_MODELS,
  type ProviderTestResult,
} from '../core/gateway.ts';
import type {
  KernelConnectionConfig,
  PersistedCorpState,
  ProviderByokConfig,
  ProviderId,
} from '../core/types.ts';
import type { KernelStatus } from '../hooks/useCorpOS.ts';
import { PROVIDER_DAILY_LIMITS } from '../storage/adapter.ts';

interface GatewayKernelDrawerProps {
  open: boolean;
  onClose: () => void;
  state: PersistedCorpState;
  byokConfig: ProviderByokConfig;
  kernelConfig: KernelConnectionConfig;
  kernelStatus: KernelStatus;
  kernelError: string | null;
  onUpdateByok: (next: ProviderByokConfig) => void;
  onTestProvider: (providerId: ProviderId) => Promise<ProviderTestResult>;
  onConnectKernel: (baseUrl: string, bearerToken: string) => Promise<boolean>;
  onDisconnectKernel: () => Promise<void>;
}

export const GatewayKernelDrawer: React.FC<GatewayKernelDrawerProps> = ({
  open,
  onClose,
  state,
  byokConfig,
  kernelConfig,
  kernelStatus,
  kernelError,
  onUpdateByok,
  onTestProvider,
  onConnectKernel,
  onDisconnectKernel,
}) => {
  const [draftByok, setDraftByok] = useState<ProviderByokConfig>(byokConfig);
  const [kernelUrl, setKernelUrl] = useState(kernelConfig.baseUrl);
  const [kernelToken, setKernelToken] = useState(kernelConfig.bearerToken);
  const [savedNotice, setSavedNotice] = useState(false);
  const [testingProvider, setTestingProvider] = useState<ProviderId | null>(null);
  const [testResults, setTestResults] = useState<
    Partial<Record<ProviderId, ProviderTestResult>>
  >({});

  useEffect(() => {
    if (open) {
      setDraftByok(byokConfig);
      setKernelUrl(kernelConfig.baseUrl);
    }
  }, [open, byokConfig, kernelConfig.baseUrl]);

  if (!open) return null;

  const moveProvider = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draftByok.preferredOrder.length) return;
    const order = [...draftByok.preferredOrder];
    const [item] = order.splice(index, 1);
    order.splice(nextIdx, 0, item);
    const updated = { ...draftByok, preferredOrder: order };
    setDraftByok(updated);
    onUpdateByok(updated);
  };

  const handleSaveByok = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateByok(draftByok);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2400);
  };

  const handleTest = async (providerId: ProviderId) => {
    onUpdateByok(draftByok);
    setTestingProvider(providerId);
    try {
      const res = await onTestProvider(providerId);
      setTestResults((prev) => ({ ...prev, [providerId]: res }));
    } finally {
      setTestingProvider(null);
    }
  };

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onConnectKernel(kernelUrl, kernelToken);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Model Gateway and Termux Kernel Settings"
    >
      <div className="flex h-full w-full max-w-xl flex-col border-l border-slate-800 bg-[#0B111D] text-slate-200 shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Model Gateway & Termux Kernel
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Switch between Browser Sandbox and Live Termux SQLite Kernel, or test
              optional free-tier adapters.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Gateway and Kernel Settings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-[#090D16] text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Section 1: Connection Mode Switch */}
          <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Runtime Connection Mode
                </h3>
              </div>
              <span
                className={`font-mono text-xs ${
                  kernelStatus === 'connected'
                    ? 'text-emerald-400'
                    : kernelStatus === 'error'
                      ? 'text-rose-400'
                      : 'text-slate-400'
                }`}
              >
                {kernelStatus === 'connected'
                  ? 'Live Termux Kernel'
                  : kernelStatus === 'connecting'
                    ? 'Connecting...'
                    : 'Browser Sandbox'}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={onDisconnectKernel}
                className={`rounded-lg border p-3 text-left text-xs ${
                  kernelConfig.mode === 'browser_sandbox'
                    ? 'border-sky-500 bg-sky-500/10 text-slate-100'
                    : 'border-slate-800 bg-[#090D16] text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="font-semibold text-slate-100">Browser Sandbox</div>
                <div className="mt-1 text-slate-400">
                  Offline local IndexedDB runtime. Zero server required.
                </div>
              </button>
              <div
                className={`rounded-lg border p-3 text-left text-xs ${
                  kernelConfig.mode === 'termux_kernel'
                    ? 'border-emerald-500 bg-emerald-500/10 text-slate-100'
                    : 'border-slate-800 bg-[#090D16] text-slate-400'
                }`}
              >
                <div className="font-semibold text-slate-100">
                  Live Termux Kernel (127.0.0.1:4317)
                </div>
                <div className="mt-1 text-slate-400">
                  Streams SSE updates from local SQLite + CLI server.
                </div>
              </div>
            </div>

            <form onSubmit={handleConnectSubmit} className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="kernel-base-url"
                  className="block text-xs font-medium text-slate-300"
                >
                  Loopback Control Server URL
                </label>
                <input
                  id="kernel-base-url"
                  type="url"
                  value={kernelUrl}
                  onChange={(e) => setKernelUrl(e.target.value)}
                  placeholder="http://127.0.0.1:4317"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="kernel-bearer-token"
                  className="block text-xs font-medium text-slate-300"
                >
                  Owner Bearer Token (memory-only, printed by `node cli.mjs serve`)
                </label>
                <input
                  id="kernel-bearer-token"
                  type="password"
                  value={kernelToken}
                  onChange={(e) => setKernelToken(e.target.value)}
                  placeholder="Paste 64-char Owner Bearer Token"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>

              {kernelError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
                  {kernelError}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={kernelStatus === 'connecting'}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  <Plug className="h-3.5 w-3.5" />
                  <span>
                    {kernelStatus === 'connected'
                      ? 'Reconnect Kernel'
                      : 'Connect Termux Kernel'}
                  </span>
                </button>
                {kernelConfig.mode === 'termux_kernel' && (
                  <button
                    type="button"
                    onClick={onDisconnectKernel}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
                  >
                    <Unplug className="h-3.5 w-3.5" />
                    <span>Return to Sandbox</span>
                  </button>
                )}
              </div>
            </form>
          </section>

          {/* Section 2: Fallback Order & Live Connection Tests */}
          <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Provider Failover Order & Health
                </h3>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                Top = Primary
              </span>
            </div>

            <div className="mt-4 space-y-2.5">
              {draftByok.preferredOrder.map((pid, idx) => {
                const quota = state.quotaRecords.find((q) => q.providerId === pid);
                const meta = PROVIDER_DAILY_LIMITS[pid];
                const test = testResults[pid];
                return (
                  <div
                    key={pid}
                    className="rounded-lg border border-slate-800 bg-[#090D16] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                          <span className="font-mono text-slate-500">
                            #{idx + 1}
                          </span>
                          <span className="truncate">{meta?.label ?? pid}</span>
                        </div>
                        <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                          {quota
                            ? `${quota.requestsUsed} req · ${quota.promptTokens}p / ${quota.completionTokens}c tok${
                                quota.lastLatencyMs !== null
                                  ? ` · ${quota.lastLatencyMs}ms`
                                  : ''
                              }${
                                quota.lastHttpStatus !== null
                                  ? ` · HTTP ${quota.lastHttpStatus}`
                                  : ''
                              }`
                            : 'No usage recorded today'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveProvider(idx, -1)}
                          aria-label={`Move ${meta?.label ?? pid} up`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-800 text-slate-400 hover:border-slate-600 hover:text-white disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === draftByok.preferredOrder.length - 1}
                          onClick={() => moveProvider(idx, 1)}
                          aria-label={`Move ${meta?.label ?? pid} down`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded border border-slate-800 text-slate-400 hover:border-slate-600 hover:text-white disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={testingProvider === pid}
                          onClick={() => handleTest(pid)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50 whitespace-nowrap"
                        >
                          <Zap className="h-3 w-3" />
                          <span>
                            {testingProvider === pid ? 'Testing...' : 'Test'}
                          </span>
                        </button>
                      </div>
                    </div>
                    {test && (
                      <div
                        className={`mt-2 font-mono text-[11px] ${
                          test.ok ? 'text-emerald-400' : 'text-amber-400'
                        }`}
                      >
                        {test.message}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Section 3: Optional BYOK Free-Tier Adapter Keys */}
          <form
            onSubmit={handleSaveByok}
            className="rounded-xl border border-slate-800 bg-[#0F1624] p-5"
          >
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Optional Free-Tier Adapter Keys (Standard fetch() Only)
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Leave blank to run 100% offline at ₹0/month. Pre-Model DLP scans every
              prompt before any outbound fetch(). Keys are never written to SQLite.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="drawer-gemini-key"
                  className="block text-xs font-medium text-slate-300"
                >
                  Google Gemini Free Key ({DEFAULT_PROVIDER_MODELS.gemini_free})
                </label>
                <input
                  id="drawer-gemini-key"
                  type="password"
                  value={draftByok.geminiApiKey ?? ''}
                  onChange={(e) =>
                    setDraftByok({ ...draftByok, geminiApiKey: e.target.value })
                  }
                  placeholder="AIza... (optional)"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="drawer-groq-key"
                  className="block text-xs font-medium text-slate-300"
                >
                  Groq Free Key ({DEFAULT_PROVIDER_MODELS.groq_free})
                </label>
                <input
                  id="drawer-groq-key"
                  type="password"
                  value={draftByok.groqApiKey ?? ''}
                  onChange={(e) =>
                    setDraftByok({ ...draftByok, groqApiKey: e.target.value })
                  }
                  placeholder="gsk_... (optional)"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="drawer-cf-account"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Cloudflare Account ID
                  </label>
                  <input
                    id="drawer-cf-account"
                    type="text"
                    value={draftByok.cloudflareAccountId ?? ''}
                    onChange={(e) =>
                      setDraftByok({
                        ...draftByok,
                        cloudflareAccountId: e.target.value,
                      })
                    }
                    placeholder="Account ID (optional)"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="drawer-cf-token"
                    className="block text-xs font-medium text-slate-300"
                  >
                    Cloudflare AI Token
                  </label>
                  <input
                    id="drawer-cf-token"
                    type="password"
                    value={draftByok.cloudflareApiToken ?? ''}
                    onChange={(e) =>
                      setDraftByok({
                        ...draftByok,
                        cloudflareApiToken: e.target.value,
                      })
                    }
                    placeholder="CF Token (optional)"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="drawer-openrouter-key"
                  className="block text-xs font-medium text-slate-300"
                >
                  OpenRouter :free Key ({DEFAULT_PROVIDER_MODELS.openrouter_free})
                </label>
                <input
                  id="drawer-openrouter-key"
                  type="password"
                  value={draftByok.openrouterApiKey ?? ''}
                  onChange={(e) =>
                    setDraftByok({ ...draftByok, openrouterApiKey: e.target.value })
                  }
                  placeholder="sk-or-v1-... (optional)"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="drawer-llama-url"
                  className="block text-xs font-medium text-slate-300"
                >
                  Local llama.cpp Server URL
                </label>
                <input
                  id="drawer-llama-url"
                  type="url"
                  value={draftByok.localLlamaUrl ?? ''}
                  onChange={(e) =>
                    setDraftByok({ ...draftByok, localLlamaUrl: e.target.value })
                  }
                  placeholder="http://127.0.0.1:8080"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="submit"
                  className="min-h-[38px] rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
                >
                  Save Adapter Settings
                </button>
                {savedNotice && (
                  <span className="flex items-center gap-1 text-xs text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Saved locally</span>
                  </span>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
