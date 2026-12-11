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
import { CollapsibleSection, QuickJumpBar } from './CollapsibleSection.tsx';

interface ConnectionCenterViewProps {
  connections: ConnectionSnapshot[];
  busy: boolean;
  onTestConnection: (
    integrationId?: IntegrationId,
  ) => Promise<ConnectionTestResult[] | null>;
}

const CATEGORY_LABELS: Record<'all' | IntegrationCategory, string> = {
  all: 'All (12)',
  llm: 'LLM',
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
  const [connectedOpen, setConnectedOpen] = useState(true);
  const [optionalOpen, setOptionalOpen] = useState(false);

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

  const connectedList = useMemo(
    () => filtered.filter((c) => c.status === 'CONNECTED'),
    [filtered],
  );
  const unconfiguredList = useMemo(
    () => filtered.filter((c) => c.status !== 'CONNECTED'),
    [filtered],
  );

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

  const renderCard = (conn: ConnectionSnapshot) => {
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

          <div className="mt-3 space-y-1.5 border-t border-slate-800/80 pt-3">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
              <KeyRound className="h-3 w-3 shrink-0 text-slate-500" />
              <span>Required Env Vars</span>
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
              className={`h-3.5 w-3.5 ${isTesting ? 'animate-spin text-sky-400' : 'text-sky-400'}`}
            />
            <span>{isTesting ? 'Testing...' : 'Test Health'}</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Sticky Horizontal Category Filter Quick-Jump Pills */}
      <QuickJumpBar
        ariaLabel="Integration category filter"
        activeId={categoryFilter}
        onSelect={(id) => {
          setCategoryFilter(id as 'all' | IntegrationCategory);
          if (id !== 'all') {
            setConnectedOpen(true);
            setOptionalOpen(true);
          }
        }}
        items={(Object.keys(CATEGORY_LABELS) as Array<'all' | IntegrationCategory>).map(
          (cat) => ({
            id: cat,
            label: CATEGORY_LABELS[cat],
          }),
        )}
      />

      {/* Compact KPI Strip */}
      <section aria-label="Connection Center Summary">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Adapters</span>
              <Plug className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold tabular-nums text-slate-100 sm:text-3xl">
                {connections.length}
              </span>
              <span className="text-[11px] text-slate-400">₹0 free-tier</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Connected</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold tabular-nums text-emerald-400 sm:text-3xl">
                {counts.connected}
              </span>
              <span className="text-[11px] text-slate-400">ready</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Optional / Off</span>
              <AlertCircle className="h-4 w-4 text-amber-400" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold tabular-nums text-slate-100 sm:text-3xl">
                {counts.disconnected + counts.issues}
              </span>
              <span className="text-[11px] text-slate-400">missing env</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Secret Policy</span>
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 font-mono text-sm font-semibold text-slate-100 sm:text-base">
              process.env Only
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Zero SQLite keys</p>
          </div>
        </div>
      </section>

      {lastBanner && (
        <div className="rounded-lg border border-slate-800 bg-[#0F1624] px-4 py-3 font-mono text-xs text-slate-200">
          {lastBanner}
        </div>
      )}

      {/* Primary Section: Connected Integrations (Expanded by default) */}
      <CollapsibleSection
        id="connect-active"
        title="Active & Connected Integrations"
        subtitle="Verified free-tier adapters ready for live operations."
        summaryText={`${connectedList.length} connected`}
        icon={<CheckCircle2 className="h-4 w-4 text-emerald-400" />}
        open={connectedOpen}
        onToggle={setConnectedOpen}
        headerAction={
          <button
            type="button"
            disabled={busy || testingId !== null}
            onClick={handleTestAll}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${testingId === '__all__' ? 'animate-spin' : ''}`}
            />
            <span>Test All</span>
          </button>
        }
      >
        {connectedList.length === 0 ? (
          <p className="text-xs text-slate-400">
            No integrations in this category have env keys configured yet. CorpOS runs 100% locally at ₹0/mo without external keys — expand the optional directory below to configure any adapter.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {connectedList.map(renderCard)}
          </div>
        )}
      </CollapsibleSection>

      {/* Secondary Section: Unconfigured / Optional Adapters (Collapsed by default on 'all') */}
      <CollapsibleSection
        id="connect-directory"
        title="Optional Free-Tier Integration Directory"
        subtitle="Export optional keys in Termux .env or connect the local kernel to activate."
        summaryText={`${unconfiguredList.length} available`}
        icon={<Plug className="h-4 w-4 text-sky-400" />}
        open={optionalOpen}
        onToggle={setOptionalOpen}
      >
        {unconfiguredList.length === 0 ? (
          <p className="text-xs text-emerald-400">
            All integrations in this category are connected.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {unconfiguredList.map(renderCard)}
          </div>
        )}
      </CollapsibleSection>
    </div>
  );
};

