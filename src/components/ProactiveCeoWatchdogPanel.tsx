import React from 'react';
import {
  Activity,
  Cloud,
  Compass,
  Radar,
  ShieldAlert,
} from 'lucide-react';
import type {
  CeoDiscoveryReport,
  PersistedCorpState,
  SystemHeartbeat,
  WatchdogSweepReport,
} from '../core/types.ts';

interface ProactiveCeoWatchdogPanelProps {
  state: PersistedCorpState;
  lastDiscoveryReport: CeoDiscoveryReport | null;
  lastWatchdogReport: WatchdogSweepReport | null;
  busy: boolean;
  onRunCeoDiscovery: () => Promise<CeoDiscoveryReport | null>;
  onRunWatchdogSweep: () => Promise<WatchdogSweepReport | null>;
  onGoToTasks: () => void;
  onGoToSecurity: () => void;
}

const SOURCE_LABELS: Record<string, string> = {
  unfinished_task: 'Unfinished Task',
  open_dlq: 'Open DLQ',
  crm_lead: 'CRM Lead',
  content_draft: 'Content Draft',
  security_dq_alert: 'Security / DQ',
  quota_warning: 'Quota >80%',
  github_issue: 'GitHub Issue',
  github_ci_failure: 'GitHub CI',
};

function formatShortUtc(iso: string | null | undefined): string {
  if (!iso) return 'Not recorded yet';
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

export const ProactiveCeoWatchdogPanel: React.FC<ProactiveCeoWatchdogPanelProps> = ({
  state,
  lastDiscoveryReport,
  lastWatchdogReport,
  busy,
  onRunCeoDiscovery,
  onRunWatchdogSweep,
  onGoToTasks,
  onGoToSecurity,
}) => {
  const latestHeartbeat: SystemHeartbeat | null =
    lastWatchdogReport?.heartbeat ??
    (state.systemHeartbeats && state.systemHeartbeats.length > 0
      ? state.systemHeartbeats[0]
      : null);

  const heartbeatColor =
    !latestHeartbeat
      ? 'text-slate-400'
      : latestHeartbeat.status === 'HEALTHY'
        ? 'text-emerald-400'
        : latestHeartbeat.status === 'DEGRADED'
          ? 'text-amber-400'
          : 'text-rose-400';

  const openDlqCount = state.deadLetterQueue.filter(
    (d) => d.status === 'OPEN' || d.status === 'RETRIED',
  ).length;
  const newLeadsCount = state.crmLeads.filter((l) => l.stage === 'NEW').length;
  const draftContentCount = state.contentCalendar.filter(
    (c) => c.status === 'DRAFT',
  ).length;

  return (
    <section
      aria-label="Proactive AI CEO and Watchdog Operations"
      className="rounded-xl border border-slate-800 bg-[#0F1624] p-6"
    >
      {/* Header & 1-Tap Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Radar className="h-4 w-4 text-sky-400" />
            <h2 className="text-base font-semibold text-slate-100">
              Proactive AI CEO &amp; Autonomous Watchdog
            </h2>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Scans real operational signals across SQLite, DLQ, CRM, Content, Security,
            and Quota to propose policy-bounded work—and sweeps stalled tasks into
            self-recovery or deduplicated DLQ escalation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={() => onRunCeoDiscovery()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
          >
            <Compass className="h-3.5 w-3.5 shrink-0" />
            <span>Run CEO Discovery</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onRunWatchdogSweep()}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-700 bg-[#090D16] px-4 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 hover:text-white disabled:opacity-50 whitespace-nowrap"
          >
            <Activity className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span>Run Watchdog Sweep</span>
          </button>
        </div>
      </div>

      {/* Status Row: Watchdog Heartbeat + Cloudflare Workers Free Edge Ingress */}
      <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Watchdog Heartbeat Card */}
        <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              <span>Watchdog Heartbeat</span>
            </span>
            <span className={`font-mono text-xs font-semibold ${heartbeatColor}`}>
              {latestHeartbeat ? latestHeartbeat.status : 'STANDBY'}
            </span>
          </div>

          {latestHeartbeat ? (
            <div className="mt-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-slate-300">
                <span>{latestHeartbeat.activeAgents} active agents</span>
                <span className="text-slate-600">·</span>
                <span>{latestHeartbeat.stalledTasksRecovered} stalled recovered</span>
                <span className="text-slate-600">·</span>
                <span>{latestHeartbeat.dlqEscalated} DLQ escalated</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                {latestHeartbeat.details}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 font-mono text-[11px] tabular-nums text-slate-500">
                <span>
                  Audit:{' '}
                  <span
                    className={
                      latestHeartbeat.auditChainValid
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }
                  >
                    {latestHeartbeat.auditChainValid ? 'VALID' : 'BROKEN'}
                  </span>{' '}
                  · {latestHeartbeat.activeProvider}
                </span>
                <span>{formatShortUtc(latestHeartbeat.createdAt)}</span>
              </div>
            </div>
          ) : (
            <div className="mt-3 space-y-2 text-xs text-slate-400">
              <p className="leading-relaxed">
                No heartbeat sweep recorded in this session yet. Run a Watchdog
                Sweep to verify stalled tasks, SHA-256 audit continuity, and
                provider health.
              </p>
              <div className="flex items-center justify-between border-t border-slate-800/80 pt-2.5 font-mono text-[11px] tabular-nums text-slate-500">
                <span>
                  Signals live: {openDlqCount} DLQ · {newLeadsCount} NEW leads ·{' '}
                  {draftContentCount} drafts
                </span>
                <button
                  type="button"
                  onClick={onGoToSecurity}
                  className="font-sans font-medium text-sky-400 hover:text-sky-300"
                >
                  DLQ &amp; Audit
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 24/7 Cloudflare Workers Free + D1 Free Edge Ingress Card */}
        <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
          <div className="flex items-start justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-100">
              <Cloud className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              <span>24/7 Edge Ingress (Cloudflare Workers Free + D1)</span>
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-emerald-400">
              ₹0 / mo · Ready
            </span>
          </div>
          <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
            Zero-card edge webhook router in{' '}
            <span className="font-mono text-slate-200">edge/cloudflare-worker.js</span>{' '}
            buffers GitHub HMAC-SHA256 events and Owner-locked Telegram commands
            in Cloudflare D1 while your phone sleeps.
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 font-mono text-[11px] text-slate-400">
            <span>GET /health · /webhook/github · /webhook/telegram</span>
            <span className="text-slate-500">wrangler.toml</span>
          </div>
        </div>
      </div>

      {/* Discovery Cycle Report Feed */}
      <div className="mt-5">
        {lastDiscoveryReport ? (
          <div className="space-y-4">
            {/* Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#090D16] px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold text-slate-100">
                  CEO Discovery Cycle
                </span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                  {formatShortUtc(lastDiscoveryReport.ranAt)} · Autonomy L
                  {lastDiscoveryReport.autonomyLevel} · Cap{' '}
                  {lastDiscoveryReport.maxAutoTasks}
                </span>
              </div>
              {lastDiscoveryReport.halted ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-rose-400">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  <span>HALTED: {lastDiscoveryReport.haltedReason}</span>
                </span>
              ) : (
                <span className="font-mono text-[11px] tabular-nums text-slate-300">
                  <span className="text-sky-400">
                    {lastDiscoveryReport.observedFacts.length}{' '}
                    {lastDiscoveryReport.observedFacts.length === 1 ? 'fact' : 'facts'}
                  </span>{' '}
                  ·{' '}
                  <span className="text-emerald-400">
                    {lastDiscoveryReport.createdTasks.length} created
                  </span>{' '}
                  ·{' '}
                  <span className="text-amber-400">
                    {lastDiscoveryReport.skippedByPolicy.length} policy/dedup
                  </span>
                  {lastDiscoveryReport.escalations.length > 0 && (
                    <>
                      {' '}
                      ·{' '}
                      <span className="text-rose-400">
                        {lastDiscoveryReport.escalations.length} escalated
                      </span>
                    </>
                  )}
                </span>
              )}
            </div>

            {!lastDiscoveryReport.halted && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {/* Column 1: Observed Facts */}
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-100">
                      Observed Facts
                    </span>
                    <span className="font-mono tabular-nums text-sky-400">
                      {lastDiscoveryReport.observedFacts.length}
                    </span>
                  </div>
                  {lastDiscoveryReport.observedFacts.length === 0 ? (
                    <p className="mt-3 text-xs text-slate-500">
                      No open operational signals detected across active sources.
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-2.5">
                      {lastDiscoveryReport.observedFacts.slice(0, 6).map((fact) => (
                        <li
                          key={`${fact.idempotencyKey}-${fact.refId}`}
                          className="border-b border-slate-800/70 pb-2.5 last:border-b-0 last:pb-0"
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                            <span className="text-slate-300">
                              {SOURCE_LABELS[fact.source] ?? fact.source}
                            </span>
                            <span
                              className={
                                fact.severity === 'CRITICAL'
                                  ? 'text-rose-400'
                                  : fact.severity === 'HIGH'
                                    ? 'text-amber-400'
                                    : 'text-slate-400'
                              }
                            >
                              {fact.severity}
                            </span>
                          </div>
                          <p className="mt-1 text-xs leading-snug text-slate-400">
                            {fact.summary}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Column 2: Created Tasks */}
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-100">
                      Created Tasks
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums text-emerald-400">
                        {lastDiscoveryReport.createdTasks.length}
                      </span>
                      {lastDiscoveryReport.createdTasks.length > 0 && (
                        <button
                          type="button"
                          onClick={onGoToTasks}
                          className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
                        >
                          View Pipeline
                        </button>
                      )}
                    </div>
                  </div>
                  {lastDiscoveryReport.createdTasks.length === 0 ? (
                    <p className="mt-3 text-xs text-slate-500">
                      Zero new tasks created this cycle (all signals either
                      deduplicated or gated by L{lastDiscoveryReport.autonomyLevel}{' '}
                      policy).
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-2.5">
                      {lastDiscoveryReport.createdTasks.map((task) => (
                        <li
                          key={task.id}
                          className="border-b border-slate-800/70 pb-2.5 last:border-b-0 last:pb-0"
                        >
                          <div className="text-xs font-medium text-slate-200">
                            {task.title}
                          </div>
                          <div className="mt-1 font-mono text-[11px] text-slate-400">
                            {task.assignedAgentId} · {task.department} · {task.status}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Column 3: Skipped by Policy & Escalations */}
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-100">
                      Policy Skips &amp; Escalations
                    </span>
                    <span className="font-mono tabular-nums text-amber-400">
                      {lastDiscoveryReport.skippedByPolicy.length}
                    </span>
                  </div>
                  {lastDiscoveryReport.skippedByPolicy.length === 0 &&
                  lastDiscoveryReport.escalations.length === 0 ? (
                    <p className="mt-3 text-xs text-slate-500">
                      All observed signals cleared L{lastDiscoveryReport.autonomyLevel}{' '}
                      policy without escalation or cap skips.
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-2.5">
                      {lastDiscoveryReport.skippedByPolicy
                        .slice(0, 6)
                        .map((skip, idx) => (
                          <li
                            key={`${skip.idempotencyKey}-${idx}`}
                            className="border-b border-slate-800/70 pb-2.5 last:border-b-0 last:pb-0"
                          >
                            <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                              <span className="text-slate-300">
                                {SOURCE_LABELS[skip.source] ?? skip.source}
                              </span>
                              <span
                                className={
                                  skip.verdict === 'DEDUPLICATED'
                                    ? 'text-slate-400'
                                    : skip.verdict === 'REQUIRE_OWNER_APPROVAL'
                                      ? 'text-amber-400'
                                      : 'text-rose-400'
                                }
                              >
                                {skip.verdict}
                              </span>
                            </div>
                            <p className="mt-1 text-xs leading-snug text-slate-400">
                              {skip.reason}
                            </p>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-slate-800/80 bg-[#090D16] px-4 py-3 text-xs text-slate-400">
            Click <span className="font-semibold text-slate-200">Run CEO Discovery</span>{' '}
            to scan live local signals (unfinished tasks, open DLQ items, NEW CRM
            leads, DRAFT content items, security/data-quality alerts, and &gt;80%
            free-tier quota warnings) with deterministic daily deduplication and
            strict L0–L5 policy enforcement.
          </div>
        )}
      </div>
    </section>
  );
};
