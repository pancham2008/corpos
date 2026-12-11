import React, { useState } from 'react';
import {
  AlertOctagon,
  ArrowRight,
  Clock,
  Cpu,
  Link2,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { AUTONOMY_LEVEL_DESCRIPTORS } from '../core/policyEngine.ts';
import { PROVIDER_DAILY_LIMITS } from '../storage/adapter.ts';
import type {
  AuditChainVerification,
  AutonomousTickResult,
  AutonomyLevel,
  CeoDiscoveryReport,
  PersistedCorpState,
  WatchdogSweepReport,
} from '../core/types.ts';
import type { KernelStatus } from '../hooks/useCorpOS.ts';
import { CollapsibleSection, QuickJumpBar } from './CollapsibleSection.tsx';
import { ProactiveCeoWatchdogPanel } from './ProactiveCeoWatchdogPanel.tsx';

interface OverviewViewProps {
  state: PersistedCorpState;
  chainStatus: AuditChainVerification;
  kernelStatus: KernelStatus;
  lastTickResult: AutonomousTickResult | null;
  lastDiscoveryReport: CeoDiscoveryReport | null;
  lastWatchdogReport: WatchdogSweepReport | null;
  busy: boolean;
  onSetAutonomy: (level: AutonomyLevel) => Promise<void>;
  onToggleKillSwitch: (reason?: string) => Promise<void>;
  onRunAutonomousTick: () => Promise<AutonomousTickResult | null>;
  onRunCeoDiscovery: () => Promise<CeoDiscoveryReport | null>;
  onRunWatchdogSweep: () => Promise<WatchdogSweepReport | null>;
  onToggleScheduledJob: (jobId: string, enabled: boolean) => Promise<void>;
  onOpenGatewayDrawer: () => void;
  onNavigate: (
    tab:
      | 'overview'
      | 'office'
      | 'agents'
      | 'objectives'
      | 'growth'
      | 'approvals'
      | 'meetings'
      | 'connections'
      | 'security',
  ) => void;
  onReset: () => Promise<void>;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  state,
  chainStatus,
  kernelStatus,
  lastTickResult,
  lastDiscoveryReport,
  lastWatchdogReport,
  busy,
  onSetAutonomy,
  onToggleKillSwitch,
  onRunAutonomousTick,
  onRunCeoDiscovery,
  onRunWatchdogSweep,
  onToggleScheduledJob,
  onOpenGatewayDrawer,
  onNavigate,
  onReset,
}) => {
  const [activeJump, setActiveJump] = useState<string>('home-kpis');
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    'home-ceo': true,
    'home-scheduler': false,
    'home-gateway': false,
    'home-audit': false,
  });

  const handleJump = (sectionId: string) => {
    setActiveJump(sectionId);
    if (sectionId in openSections && !openSections[sectionId]) {
      setOpenSections((prev) => ({ ...prev, [sectionId]: true }));
    }
    requestAnimationFrame(() => {
      document
        .getElementById(sectionId)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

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
  const enabledJobs = state.scheduledJobs.filter((j) => j.enabled).length;

  return (
    <div className="space-y-6">
      <QuickJumpBar
        ariaLabel="Home section quick jump"
        activeId={activeJump}
        onSelect={handleJump}
        items={[
          { id: 'home-kpis', label: 'KPIs' },
          { id: 'home-autonomy', label: `Autonomy L${state.company.autonomyLevel}` },
          { id: 'home-ceo', label: 'CEO & Watchdog' },
          { id: 'home-scheduler', label: 'Scheduler', count: enabledJobs },
          { id: 'home-gateway', label: 'Gateway', count: state.quotaRecords.length },
          { id: 'home-audit', label: 'Audit', count: state.auditLog.length },
        ]}
      />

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

      {/* Primary KPI Strip */}
      <section id="home-kpis" aria-label="Operational KPIs" className="scroll-mt-28">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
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
              <span className="text-xs text-slate-400">across 12 departments</span>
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
              <span className="text-xs text-slate-400">ASI09 high-risk gate</span>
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
                / month ·{' '}
                {kernelStatus === 'connected'
                  ? 'Termux Live'
                  : state.company.degradedOfflineMode
                    ? 'Degraded Offline'
                    : 'Local Engine'}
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

      {/* Main Governance Controls: Autonomy Level Selector (L0-L5) + Emergency Kill Switch */}
      <section
        id="home-autonomy"
        className="scroll-mt-28 grid grid-cols-1 gap-6 lg:grid-cols-12"
      >
        <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Policy-Bounded Autonomy Selector (L0–L5)
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Governs all {state.policyRules.length} policy categories. The ₹0
                spend ceiling and Self-Modification Lock remain unbreakable even
                at Level 5.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs tabular-nums text-sky-400">
                Current: L{state.company.autonomyLevel}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('security')}
                className="text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
              >
                Policies &amp; DLQ
              </button>
            </div>
          </div>

          <div
            role="radiogroup"
            aria-label="Autonomy Level Selector"
            className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
          >
            {AUTONOMY_LEVEL_DESCRIPTORS.map((item) => {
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
                    {item.shortLabel} {item.title}
                  </span>
                  <span className="mt-1.5 text-xs leading-relaxed text-slate-400">
                    {item.description}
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

      {/* Proactive AI CEO Discovery, Watchdog Heartbeat & 24/7 Edge Ingress */}
      <div id="home-ceo" className="scroll-mt-28">
        <ProactiveCeoWatchdogPanel
          state={state}
          lastDiscoveryReport={lastDiscoveryReport}
          lastWatchdogReport={lastWatchdogReport}
          busy={busy}
          onRunCeoDiscovery={onRunCeoDiscovery}
          onRunWatchdogSweep={onRunWatchdogSweep}
          onGoToTasks={() => onNavigate('objectives')}
          onGoToSecurity={() => onNavigate('security')}
        />
      </div>

      {/* Autonomous Ops Scheduler & A2A v1.0 External Worker Bridge */}
      <CollapsibleSection
        id="home-scheduler"
        title="Autonomous Ops Scheduler & A2A Bridge"
        subtitle={`Runs due scheduled jobs under L${state.company.autonomyLevel}; halts instantly on Kill Switch.`}
        summaryText={`${enabledJobs}/${state.scheduledJobs.length} enabled`}
        icon={<Clock className="h-4 w-4 text-sky-400" />}
        open={openSections['home-scheduler']}
        onToggle={(v) =>
          setOpenSections((prev) => ({ ...prev, 'home-scheduler': v }))
        }
        headerAction={
          <button
            type="button"
            disabled={busy}
            onClick={() => onRunAutonomousTick()}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            <span>Run Tick</span>
          </button>
        }
      >

        {lastTickResult && (
          <div className="mt-4 rounded-lg border border-slate-800 bg-[#090D16] px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">
                Last Tick ({lastTickResult.ranAt.slice(11, 19)} UTC)
              </span>
              <span
                className={`font-mono tabular-nums ${
                  lastTickResult.haltedByKillSwitch
                    ? 'text-rose-400'
                    : 'text-emerald-400'
                }`}
              >
                {lastTickResult.haltedByKillSwitch
                  ? 'HALTED BY KILL SWITCH'
                  : `${lastTickResult.executedCount} ran · ${lastTickResult.skippedCount} skipped · ${lastTickResult.failedCount} failed`}
              </span>
            </div>
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {state.scheduledJobs.map((job) => {
            const eligibleByAutonomy =
              state.company.autonomyLevel >= job.minAutonomyLevel;
            return (
              <div
                key={job.jobId}
                className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#090D16] p-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-100">
                      {job.name}
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[11px] ${
                        !job.enabled
                          ? 'text-slate-500'
                          : job.lastStatus === 'OK'
                            ? 'text-emerald-400'
                            : (job.lastStatus ?? '').startsWith('ERROR')
                              ? 'text-rose-400'
                              : 'text-amber-400'
                      }`}
                    >
                      {job.enabled ? (job.lastStatus ?? 'READY') : 'DISABLED'}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                    {job.cadence} · requires L{job.minAutonomyLevel}
                    {!eligibleByAutonomy && ' (gated)'}
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-3 text-[11px]">
                  <span className="font-mono tabular-nums text-slate-500">
                    {job.lastRunAt
                      ? `Last: ${job.lastRunAt.slice(11, 19)} UTC`
                      : 'Never run'}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onToggleScheduledJob(job.jobId, !job.enabled)}
                    className={`min-h-[32px] rounded-md border px-2.5 py-1 text-xs font-medium ${
                      job.enabled
                        ? 'border-slate-700 text-slate-300 hover:border-slate-500 hover:text-white'
                        : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                    }`}
                  >
                    {job.enabled ? 'Disable' : 'Enable'}
                  </button>
                </div>
              </div>
            );
          })}

          {/* A2A v1.0 External Worker Bridge Card */}
          <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#090D16] p-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
                  <Link2 className="h-3.5 w-3.5 text-sky-400" />
                  <span>A2A v1.0 Worker Bridge</span>
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  JSON-RPC 2.0
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                Set <span className="font-mono text-slate-300">CORPOS_A2A_WORKER_URL</span>{' '}
                in Termux CLI to delegate tasks to free Cloudflare Workers with
                Pre-Model DLP & SHA-256 receipts.
              </p>
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-3 font-mono text-[11px] text-slate-500">
              <span>Tool: a2a.delegate_external</span>
              <span className="text-emerald-400">DLP Armed</span>
            </div>
          </div>
        </div>
      </CollapsibleSection>

      {/* Quota Health Bars + Gateway & Kernel Settings Trigger */}
      <CollapsibleSection
        id="home-gateway"
        title="Free-Tier Model Gateway & Quota Health"
        subtitle="Defaults to Local Deterministic Engine (₹0) with automatic 429 failover."
        summaryText={`${state.quotaRecords.length} providers`}
        icon={<Cpu className="h-4 w-4 text-sky-400" />}
        open={openSections['home-gateway']}
        onToggle={(v) =>
          setOpenSections((prev) => ({ ...prev, 'home-gateway': v }))
        }
        headerAction={
          <button
            type="button"
            onClick={onOpenGatewayDrawer}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-600 whitespace-nowrap"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Configure</span>
          </button>
        }
      >

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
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
                    {(q.promptTokens ?? 0).toLocaleString()}p /{' '}
                    {(q.completionTokens ?? 0).toLocaleString()}c
                    {q.lastLatencyMs !== null && q.lastLatencyMs !== undefined
                      ? ` · ${q.lastLatencyMs}ms`
                      : ''}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </CollapsibleSection>

      {/* Recent Cryptographic Audit Activity */}
      <CollapsibleSection
        id="home-audit"
        title="Recent Hash-Chained Audit Activity"
        subtitle="SHA-256 tamper-evident log of governance, tool, and owner override events."
        summaryText={`${chainStatus.checkedEntries} entries · ${chainStatus.valid ? 'Intact' : 'Alert'}`}
        icon={<ShieldCheck className="h-4 w-4 text-emerald-400" />}
        open={openSections['home-audit']}
        onToggle={(v) =>
          setOpenSections((prev) => ({ ...prev, 'home-audit': v }))
        }
        headerAction={
          <button
            type="button"
            onClick={() => onNavigate('security')}
            className="inline-flex min-h-[34px] items-center gap-1 text-xs font-medium text-sky-400 hover:text-sky-300 whitespace-nowrap"
          >
            <span>Security</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        }
      >

        <div className="overflow-x-auto">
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
      </CollapsibleSection>
    </div>
  );
};
