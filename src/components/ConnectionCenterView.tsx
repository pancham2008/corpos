import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Plug,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { IntegrationCategory, IntegrationId } from '../core/types.ts';
import type {
  ConnectionSnapshot,
  ConnectionTestResult,
} from '../integrations/connectionCenter.ts';

interface ConnectionCenterViewProps {
  connections: ConnectionSnapshot[];
  busy: boolean;
  onTestConnection: (
    integrationId?: IntegrationId,
  ) => Promise<ConnectionTestResult[] | null>;
}

const CATEGORY_LABELS: Record<'all' | IntegrationCategory, string> = {
  all: 'All (11)',
  llm: 'LLM Gateways',
  messaging: 'Messaging',
  vcs: 'VCS',
  edge: 'Edge',
  search: 'Search',
  workspace: 'Workspace',
  media: 'Media',
};

export const ConnectionCenterView: React.FC<ConnectionCenterViewProps> = ({
  connections,
  busy,
  onTestConnection,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<
    'all' | IntegrationCategory
  >('all');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [lastBanner, setLastBanner] = useState<string | null>(null);

  const counts = useMemo(() => {
    let connected = 0;
    let disconnected = 0;
    let issues = 0;
    for (const c of connections) {
      if (c.status === 'CONNECTED') connected += 1;
      else if (c.status === 'DISCONNECTED') disconnected += 1;
      else issues += 1;
    }
    return { connected, disconnected, issues };
  }, [connections]);

  const filtered = useMemo(() => {
    if (categoryFilter === 'all') return connections;
    return connections.filter((c) => c.category === categoryFilter);
  }, [connections, categoryFilter]);

  const handleTestSingle = async (id: IntegrationId) => {
    setTestingId(id);
    setLastBanner(null);
    try {
      const results = await onTestConnection(id);
      const first = results?.[0];
      if (first) {
        setLastBanner(
          `${first.integration.name}: ${first.integration.status} — ${first.message}`,
        );
      }
    } finally {
      setTestingId(null);
    }
  };

  const handleTestAll = async () => {
    setTestingId('__all__');
    setLastBanner(null);
    try {
      const results = await onTestConnection();
      if (results) {
        const okCount = results.filter((r) => r.ok).length;
        setLastBanner(
          `Completed health checks across ${results.length} integrations: ${okCount} connected, ${results.length - okCount} disconnected or unverified.`,
        );
      }
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* KPI Strip */}
      <section aria-label="Connection Center Summary">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Total Integrations</span>
              <Plug className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {connections.length}
              </span>
              <span className="text-xs text-slate-400">₹0 free-tier adapters</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Connected</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold tabular-nums text-emerald-400">
                {counts.connected}
              </span>
              <span className="text-xs text-slate-400">env configured &amp; ready</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Disconnected / Errors</span>
              <AlertCircle className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {counts.disconnected + counts.issues}
              </span>
              <span className="text-xs text-slate-400">
                {counts.disconnected} missing env · {counts.issues} error/expired
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Secret Storage Policy</span>
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-lg font-semibold text-slate-100">
                process.env Only
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              Zero raw API keys or tokens stored in SQLite.
            </p>
          </div>
        </div>
      </section>

      {/* Filter Toolbar & Test All */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Zero-Cost Integration Directory
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Export optional keys in Termux <span className="font-mono text-slate-300">.env</span>{' '}
              or connect the local kernel to run live non-destructive health probes.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || testingId !== null}
            onClick={handleTestAll}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${testingId === '__all__' ? 'animate-spin' : ''}`}
            />
            <span>Test All Health</span>
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="mt-5 flex flex-wrap gap-2 border-b border-slate-800 pb-4">
          {(Object.keys(CATEGORY_LABELS) as Array<'all' | IntegrationCategory>).map(
            (cat) => {
              const active = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'border-sky-500 bg-sky-500/10 text-sky-300'
                      : 'border-slate-800 bg-[#090D16] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              );
            },
          )}
        </div>

        {lastBanner && (
          <div className="mt-4 rounded-lg border border-slate-800 bg-[#090D16] px-4 py-3 font-mono text-xs text-slate-200">
            {lastBanner}
          </div>
        )}

        {/* Integration Cards Grid */}
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((conn) => {
            const isTesting = testingId === conn.integrationId || testingId === '__all__';
            const statusColor =
              conn.status === 'CONNECTED'
                ? 'text-emerald-400'
                : conn.status === 'EXPIRED'
                  ? 'text-amber-400'
                  : conn.status === 'ERROR'
                    ? 'text-rose-400'
                    : 'text-slate-400';

            return (
              <div
                key={conn.integrationId}
                className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#090D16] p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-slate-100">
                        {conn.name}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {conn.integrationId} · {conn.category} · {conn.authType}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-[11px] font-semibold ${statusColor}`}
                    >
                      {conn.status}
                    </span>
                  </div>

                  {/* Env Var Hints */}
                  <div className="mt-3 space-y-1.5 border-t border-slate-800/80 pt-3">
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                      <KeyRound className="h-3 w-3 shrink-0 text-slate-500" />
                      <span>Required Environment Variables</span>
                    </div>
                    <div className="space-y-1 font-mono text-[11px]">
                      {conn.requiredEnv.map((envVar) => {
                        const isPresent = conn.configuredEnv.includes(envVar);
                        return (
                          <div
                            key={envVar}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="truncate text-slate-300">{envVar}</span>
                            <span
                              className={
                                isPresent ? 'text-emerald-400' : 'text-amber-400'
                              }
                            >
                              {isPresent ? 'SET' : 'MISSING'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {conn.lastError && (
                    <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">
                      {conn.lastError}
                    </p>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {conn.lastTestedAt
                      ? `Tested ${conn.lastTestedAt.slice(11, 19)}Z`
                      : 'Not tested yet'}
                  </span>
                  <button
                    type="button"
                    disabled={busy || testingId !== null}
                    onClick={() => handleTestSingle(conn.integrationId)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-700 bg-[#0F1624] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-500/60 hover:text-white disabled:opacity-50 whitespace-nowrap"
                  >
                    <Activity
                      className={`h-3.5 w-3.5 ${isTesting ? 'animate-pulse text-sky-400' : 'text-sky-400'}`}
                    />
                    <span>{isTesting ? 'Testing...' : 'Test Health'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
