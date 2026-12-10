import React, { useState } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { PROVIDER_DAILY_LIMITS } from '../storage/adapter.ts';
import type {
  AuditChainVerification,
  AutonomyLevel,
  PersistedCorpState,
  ProviderByokConfig,
  ProviderId,
} from '../core/types.ts';

interface OverviewViewProps {
  state: PersistedCorpState;
  chainStatus: AuditChainVerification;
  byokConfig: ProviderByokConfig;
  busy: boolean;
  onSetAutonomy: (level: AutonomyLevel) => Promise<void>;
  onToggleKillSwitch: (reason?: string) => Promise<void>;
  onUpdateByok: (next: ProviderByokConfig) => void;
  onNavigate: (
    tab: 'overview' | 'agents' | 'objectives' | 'approvals' | 'meetings' | 'security',
  ) => void;
  onReset: () => Promise<void>;
}

const AUTONOMY_LEVELS: ReadonlyArray<{
  level: AutonomyLevel;
  name: string;
  policy: string;
}> = [
  {
    level: 0,
    name: 'L0 Manual',
    policy: 'Owner approves every task before execution.',
  },
  {
    level: 1,
    name: 'L1 Supervised',
    policy: 'Low-risk tasks run; medium & high-risk pause.',
  },
  {
    level: 2,
    name: 'L2 Balanced',
    policy: 'Dev/QA execute autonomously; ASI09 high-risk pauses.',
  },
  {
    level: 3,
    name: 'L3 Delegated',
    policy: 'Full department delegation; ASI09 high-risk pauses.',
  },
  {
    level: 4,
    name: 'L4 Max Guarded',
    policy: 'Maximum velocity; Deploy, Security, and Finance still pause.',
  },
];

export const OverviewView: React.FC<OverviewViewProps> = ({
  state,
  chainStatus,
  byokConfig,
  busy,
  onSetAutonomy,
  onToggleKillSwitch,
  onUpdateByok,
  onNavigate,
  onReset,
}) => {
  const [showGatewayConfig, setShowGatewayConfig] = useState(false);
  const [draftByok, setDraftByok] = useState<ProviderByokConfig>(byokConfig);
  const [savedNotice, setSavedNotice] = useState(false);

  const activeAgents = state.agents.filter((a) => a.status === 'ACTIVE').length;
  const pausedAgents = state.agents.filter((a) => a.status === 'PAUSED').length;
  const quarantinedAgents = state.agents.filter(
    (a) => a.status === 'QUARANTINED',
  ).length;

  const verifiedTasks = state.tasks.filter((t) => t.status === 'VERIFIED').length;
  const inFlightTasks = state.tasks.filter(
    (t) =>
      t.status === 'PROPOSED' ||
      t.status === 'APPROVED' ||
      t.status === 'QUEUED' ||
      t.status === 'IN_PROGRESS' ||
      t.status === 'COMPLETED',
  ).length;
  const failedTasks = state.tasks.filter(
    (t) => t.status === 'FAILED' || t.status === 'ESCALATED',
  ).length;

  const pendingApprovals = state.approvals.filter(
    (a) => a.status === 'PENDING',
  ).length;

  const recentAudit = [...state.auditLog].reverse().slice(0, 7);

  const handleSaveGateway = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateByok(draftByok);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2400);
  };

  const handlePrimaryProviderChange = (provider: ProviderId) => {
    const rest = draftByok.preferredOrder.filter((p) => p !== provider);
    setDraftByok({
      ...draftByok,
      preferredOrder: [provider, ...rest],
    });
  };

  return (
    <div className="space-y-8">
      {/* Emergency Kill Switch Banner (when active) */}
      {state.company.emergencyStopped && (
        <section
          role="alert"
          className="flex flex-col gap-4 rounded-xl border border-rose-500/40 bg-rose-950/30 p-5 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-300">
              <AlertOctagon className="h-4 w-4 shrink-0" />
              <span>Emergency Kill Switch Active — All Execution Halted</span>
            </div>
            <p className="text-sm text-rose-200/80">
              {state.company.emergencyReason ||
                'Autonomous task scheduling and blackboard meetings are locked until owner resume.'}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => onToggleKillSwitch('Owner resumed operations after inspection')}
            className="min-h-[44px] shrink-0 whitespace-nowrap rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            Resume Operations
          </button>
        </section>
      )}

      {/* Primary KPI Strip (4 equal-weight metrics, clean hairline dividers) */}
      <section aria-label="Operational KPIs">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Agent Roster</span>
              <span className="font-mono tabular-nums text-emerald-400">
                {activeAgents}/{state.agents.length} Active
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {state.agents.length}
              </span>
              <span className="text-xs text-slate-400">across 5 departments</span>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span>
                {pausedAgents} paused · {quarantinedAgents} quarantined
              </span>
              <button
                type="button"
                onClick={() => onNavigate('agents')}
                className="font-medium text-sky-400 hover:text-sky-300"
              >
                Inspect
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Task Pipeline</span>
              <span className="font-mono tabular-nums text-sky-400">
                {verifiedTasks} Verified
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {state.tasks.length}
              </span>
              <span className="text-xs text-slate-400">
                {state.tasks.length === 1 ? 'task' : 'tasks'} ({state.objectives.length}{' '}
                {state.objectives.length === 1 ? 'objective' : 'objectives'})
              </span>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span>
                {inFlightTasks} active · {failedTasks} escalated/failed
              </span>
              <button
                type="button"
                onClick={() => onNavigate('objectives')}
                className="font-medium text-sky-400 hover:text-sky-300"
              >
                Pipeline
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Pending Approvals</span>
              <span
                className={`font-mono tabular-nums ${
                  pendingApprovals > 0 ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {pendingApprovals > 0 ? 'Action Required' : 'Clear'}
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold tabular-nums text-slate-100">
                {pendingApprovals}
              </span>
              <span className="text-xs text-slate-400">
                ASI09 high-risk gate
              </span>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span>
                {state.approvals.length}{' '}
                {state.approvals.length === 1 ? 'governed ticket' : 'governed tickets'}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="font-medium text-sky-400 hover:text-sky-300"
              >
                Review
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Audit & Spend</span>
              <span
                className={`font-mono tabular-nums ${
                  chainStatus.valid ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {chainStatus.valid ? 'SHA-256 Intact' : 'Tamper Alert'}
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold tabular-nums text-slate-100">
                ₹0
              </span>
              <span className="text-xs text-slate-400">
                / month · {state.company.degradedOfflineMode ? 'Degraded Offline' : 'Local Engine'}
              </span>
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
              <span className="font-mono tabular-nums">
                {chainStatus.checkedEntries}{' '}
                {chainStatus.checkedEntries === 1 ? 'chained entry' : 'chained entries'}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('security')}
                className="font-medium text-sky-400 hover:text-sky-300"
              >
                Verify
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Main Governance Controls: Autonomy Level Selector (0-4) + Emergency Kill Switch */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Autonomy Level Policy
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Controls routine delegation thresholds. High-risk actions (Deploy,
                Security Policy, Finance, Delete, Hire, External Comms) always pause
                for human sign-off even at Level 4.
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-sky-400">
              Current: Level {state.company.autonomyLevel}
            </span>
          </div>

          <div
            role="radiogroup"
            aria-label="Autonomy Level Selector"
            className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-5"
          >
            {AUTONOMY_LEVELS.map((item) => {
              const selected = state.company.autonomyLevel === item.level;
              return (
                <button
                  key={item.level}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={busy}
                  onClick={() => onSetAutonomy(item.level)}
                  className={`flex min-h-[44px] flex-col justify-between rounded-lg border p-3 text-left transition-colors ${
                    selected
                      ? 'border-sky-500 bg-sky-500/10 text-slate-100'
                      : 'border-slate-800 bg-[#090D16] text-slate-300 hover:border-slate-700 hover:text-slate-100'
                  }`}
                >
                  <span className="font-mono text-xs font-semibold tabular-nums">
                    {item.name}
                  </span>
                  <span className="mt-2 text-xs leading-relaxed text-slate-400">
                    {item.policy}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Emergency Kill Switch Panel */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-100">
                Emergency Kill Switch
              </h2>
              <span
                className={`font-mono text-xs font-medium ${
                  state.company.emergencyStopped
                    ? 'text-rose-400'
                    : 'text-emerald-400'
                }`}
              >
                {state.company.emergencyStopped ? 'HALTED' : 'ARMED'}
              </span>
            </div>
            <p className="mt-2 text-sm text-slate-400">
              Immediately halts active task scheduling, locks blackboard meetings,
              and appends an immutable OWNER_OVERRIDE entry to the SHA-256 audit
              chain.
            </p>
          </div>

          <div className="mt-6 space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => onToggleKillSwitch()}
              className={`flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold whitespace-nowrap ${
                state.company.emergencyStopped
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-rose-600 text-white hover:bg-rose-500'
              } disabled:opacity-50`}
            >
              {state.company.emergencyStopped ? (
                <>
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>Resume Autonomous Operations</span>
                </>
              ) : (
                <>
                  <ShieldAlert className="h-4 w-4 shrink-0" />
                  <span>Engage Emergency Kill Switch</span>
                </>
              )}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onReset}
              className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2 text-xs font-medium text-slate-400 hover:border-slate-700 hover:text-slate-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Local Workspace</span>
            </button>
          </div>
        </div>
      </section>

      {/* Quota Health Bars + Optional BYOK Free-Tier Gateway */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Free-Tier Model Gateway & Quota Health
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Defaults to Local Deterministic Engine (₹0). Automatic HTTP 429 and
              timeout failover across optional BYOK free-tier adapters.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowGatewayConfig((v) => !v)}
            className="flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>
              {showGatewayConfig ? 'Hide BYOK Adapters' : 'Configure Optional BYOK'}
            </span>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {state.quotaRecords.map((q) => {
            const pct = Math.min(
              100,
              Math.round((q.tokensUsed / Math.max(1, q.dailyTokenLimit)) * 1000) /
                10,
            );
            const meta = PROVIDER_DAILY_LIMITS[q.providerId];
            const isActive = state.company.activeProvider === q.providerId;
            return (
              <div
                key={q.id}
                className="rounded-lg border border-slate-800 bg-[#090D16] p-4"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium text-slate-200">
                    {meta?.label ?? q.providerId}
                  </span>
                  <span
                    className={`shrink-0 font-mono ${
                      q.lastError
                        ? 'text-amber-400'
                        : isActive
                          ? 'text-emerald-400'
                          : 'text-slate-500'
                    }`}
                  >
                    {q.lastError ? 'Failover' : isActive ? 'Primary' : 'Standby'}
                  </span>
                </div>
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full rounded-full ${
                      pct >= 80
                        ? 'bg-amber-500'
                        : q.providerId === 'deterministic_offline'
                          ? 'bg-emerald-500'
                          : 'bg-sky-500'
                    }`}
                    style={{ width: `${Math.max(pct, q.requestsUsed > 0 ? 4 : 0)}%` }}
                  />
                </div>
                <div className="mt-2.5 flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-400">
                  <span>
                    {q.requestsUsed.toLocaleString()} /{' '}
                    {q.dailyRequestLimit.toLocaleString()} req
                  </span>
                  <span>
                    {q.tokensUsed.toLocaleString()} tok ({pct}%)
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {showGatewayConfig && (
          <form
            onSubmit={handleSaveGateway}
            className="mt-6 border-t border-slate-800 pt-5"
          >
            <div className="mb-4 flex items-center gap-2 text-xs text-slate-400">
              <KeyRound className="h-3.5 w-3.5 text-sky-400" />
              <span>
                Optional BYOK keys remain strictly in your local browser storage and
                use standard fetch() only. Leave blank to stay 100% offline.
              </span>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              <div>
                <label
                  htmlFor="primary-provider-select"
                  className="block text-xs font-medium text-slate-300"
                >
                  Primary Provider Route
                </label>
                <select
                  id="primary-provider-select"
                  value={draftByok.preferredOrder[0]}
                  onChange={(e) =>
                    handlePrimaryProviderChange(e.target.value as ProviderId)
                  }
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                >
                  {(Object.keys(PROVIDER_DAILY_LIMITS) as ProviderId[]).map((pid) => (
                    <option key={pid} value={pid}>
                      {PROVIDER_DAILY_LIMITS[pid].label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="local-llama-url"
                  className="block text-xs font-medium text-slate-300"
                >
                  Local llama.cpp URL
                </label>
                <input
                  id="local-llama-url"
                  type="url"
                  value={draftByok.localLlamaUrl ?? ''}
                  onChange={(e) =>
                    setDraftByok({ ...draftByok, localLlamaUrl: e.target.value })
                  }
                  placeholder="http://127.0.0.1:8080"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="groq-key-input"
                  className="block text-xs font-medium text-slate-300"
                >
                  Groq Free Key (Optional)
                </label>
                <input
                  id="groq-key-input"
                  type="password"
                  value={draftByok.groqApiKey ?? ''}
                  onChange={(e) =>
                    setDraftByok({ ...draftByok, groqApiKey: e.target.value })
                  }
                  placeholder="gsk_... (local browser only)"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="gemini-key-input"
                  className="block text-xs font-medium text-slate-300"
                >
                  Gemini Free Key (Optional)
                </label>
                <input
                  id="gemini-key-input"
                  type="password"
                  value={draftByok.geminiApiKey ?? ''}
                  onChange={(e) =>
                    setDraftByok({ ...draftByok, geminiApiKey: e.target.value })
                  }
                  placeholder="AIza... (local browser only)"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="openrouter-key-input"
                  className="block text-xs font-medium text-slate-300"
                >
                  OpenRouter :free Key (Optional)
                </label>
                <input
                  id="openrouter-key-input"
                  type="password"
                  value={draftByok.openrouterApiKey ?? ''}
                  onChange={(e) =>
                    setDraftByok({ ...draftByok, openrouterApiKey: e.target.value })
                  }
                  placeholder="sk-or-v1-... (local browser only)"
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div className="flex items-end gap-3">
                <button
                  type="submit"
                  className="min-h-[40px] rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 whitespace-nowrap"
                >
                  Save Gateway Route
                </button>
                {savedNotice && (
                  <span className="flex items-center gap-1 text-xs text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Saved locally
                  </span>
                )}
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Recent Cryptographic Audit Activity */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-100">
            Recent Hash-Chained Audit Activity
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('security')}
            className="flex items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
          >
            <span>Open Security Center</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Seq</th>
                <th className="py-2.5 pr-4 font-medium">Event</th>
                <th className="py-2.5 pr-4 font-medium">Actor</th>
                <th className="py-2.5 pr-4 font-medium">Outcome</th>
                <th className="py-2.5 pr-4 font-medium">Details</th>
                <th className="py-2.5 text-right font-medium">Entry SHA-256</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {recentAudit.map((entry) => (
                <tr key={entry.id} className="hover:bg-slate-800/30">
                  <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400">
                    #{entry.seq}
                  </td>
                  <td className="py-2.5 pr-4 font-mono text-slate-200">
                    {entry.eventType}
                  </td>
                  <td className="py-2.5 pr-4 text-slate-300">{entry.actorId}</td>
                  <td className="py-2.5 pr-4">
                    <span
                      className={`font-mono font-medium ${
                        entry.outcome === 'DENY'
                          ? 'text-rose-400'
                          : entry.outcome === 'PAUSED'
                            ? 'text-amber-400'
                            : entry.outcome === 'ALLOW'
                              ? 'text-emerald-400'
                              : 'text-slate-400'
                      }`}
                    >
                      {entry.outcome}
                    </span>
                  </td>
                  <td className="max-w-md truncate py-2.5 pr-4 text-slate-300">
                    {entry.details}
                  </td>
                  <td className="py-2.5 text-right font-mono tabular-nums text-slate-500">
                    {entry.entryHash.slice(0, 12)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
