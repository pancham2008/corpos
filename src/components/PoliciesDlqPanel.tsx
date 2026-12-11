import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  SELF_MODIFICATION_CATEGORIES,
  countDailyExecutionsForCategory,
  type PolicyRulePatch,
} from '../core/policyEngine.ts';
import type {
  PersistedCorpState,
  PolicyActionCategory,
} from '../core/types.ts';

interface PoliciesDlqPanelProps {
  state: PersistedCorpState;
  busy: boolean;
  isSandbox: boolean;
  onUpdatePolicyRule: (
    category: PolicyActionCategory,
    patch: PolicyRulePatch,
  ) => Promise<void>;
  onRetryDlqItem: (dlqId: string) => Promise<void>;
  onDiscardDlqItem: (dlqId: string, reason?: string) => Promise<void>;
  onSimulateDlqFailure: () => Promise<void>;
}

export const PoliciesDlqPanel: React.FC<PoliciesDlqPanelProps> = ({
  state,
  busy,
  isSandbox,
  onUpdatePolicyRule,
  onRetryDlqItem,
  onDiscardDlqItem,
  onSimulateDlqFailure,
}) => {
  const [policyFilter, setPolicyFilter] = useState<
    'all' | 'auto' | 'locked' | 'approval'
  >('all');

  const autonomyLevel = state.company.autonomyLevel;

  const filteredRules = useMemo(() => {
    return state.policyRules.filter((rule) => {
      const isSelfMod = SELF_MODIFICATION_CATEGORIES.has(rule.actionCategory);
      const effectiveAuto =
        !isSelfMod &&
        !rule.lockedByOwner &&
        rule.autoApprove &&
        autonomyLevel >= rule.minAutonomyLevel;
      if (policyFilter === 'auto') return effectiveAuto;
      if (policyFilter === 'locked') return rule.lockedByOwner || isSelfMod;
      if (policyFilter === 'approval') return !effectiveAuto;
      return true;
    });
  }, [state.policyRules, policyFilter, autonomyLevel]);

  const openDlqCount = state.deadLetterQueue.filter(
    (d) => d.status === 'OPEN' || d.status === 'RETRIED',
  ).length;

  return (
    <div className="space-y-8">
      {/* L0-L5 Governance Policy Rules Matrix (19 Categories) */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Policy-Bounded Autonomy Rules (L0–L5 · {state.policyRules.length} Categories)
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Active Autonomy:{' '}
              <span className="font-mono text-sky-400">L{autonomyLevel}</span>.
              Every rule enforces a hard{' '}
              <span className="font-mono text-emerald-400">₹0</span> financial
              ceiling, daily execution caps, and an unbreakable Self-Modification
              Lock even at L5.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {(
              [
                ['all', `All (${state.policyRules.length})`],
                ['auto', 'Auto-Allowed Now'],
                ['locked', 'Owner-Locked'],
                ['approval', 'Approval Required'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPolicyFilter(key)}
                className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  policyFilter === key
                    ? 'border-sky-500 bg-sky-500/10 text-sky-300'
                    : 'border-slate-800 bg-[#090D16] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[880px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Action Category</th>
                <th className="py-2.5 pr-4 font-medium">Min Level</th>
                <th className="py-2.5 pr-4 font-medium">Effective at L{autonomyLevel}</th>
                <th className="py-2.5 pr-4 font-medium">Daily Cap</th>
                <th className="py-2.5 pr-4 font-medium">Spend Cap</th>
                <th className="py-2.5 pr-4 font-medium">Allowed Scope</th>
                <th className="py-2.5 text-right font-medium">Policy Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredRules.map((rule) => {
                const isSelfMod = SELF_MODIFICATION_CATEGORIES.has(
                  rule.actionCategory,
                );
                const todayUsed = countDailyExecutionsForCategory(
                  state,
                  rule.actionCategory,
                );
                const effectiveAuto =
                  !isSelfMod &&
                  !rule.lockedByOwner &&
                  rule.autoApprove &&
                  autonomyLevel >= rule.minAutonomyLevel &&
                  todayUsed < rule.maxPerDay;

                return (
                  <tr key={rule.ruleId} className="hover:bg-slate-800/25">
                    <td className="py-3 pr-4">
                      <div className="font-mono font-semibold text-slate-100">
                        {rule.actionCategory}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Rollback: {rule.rollbackStrategy}
                      </div>
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-slate-200">
                      L{rule.minAutonomyLevel}
                    </td>
                    <td className="py-3 pr-4 font-mono font-semibold whitespace-nowrap">
                      {isSelfMod ? (
                        <span className="inline-flex items-center gap-1 text-rose-400">
                          <Lock className="h-3.5 w-3.5" />
                          SELF-MOD LOCK
                        </span>
                      ) : effectiveAuto ? (
                        <span className="text-emerald-400">AUTO_ALLOW</span>
                      ) : (
                        <span className="text-amber-400">OWNER_APPROVAL</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {todayUsed} / {rule.maxPerDay}
                    </td>
                    <td className="py-3 pr-4 font-mono tabular-nums text-emerald-400 whitespace-nowrap">
                      ₹{rule.financialLimitInr} Hard Lock
                    </td>
                    <td className="max-w-[200px] truncate py-3 pr-4 font-mono text-[11px] text-slate-400">
                      {rule.allowedScope.join(', ')}
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      {rule.lockedByOwner || isSelfMod ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500">
                          <Lock className="h-3 w-3" />
                          Owner Locked
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onUpdatePolicyRule(rule.actionCategory, {
                              autoApprove: !rule.autoApprove,
                            })
                          }
                          className={`min-h-[34px] rounded-md border px-2.5 py-1 text-xs font-medium ${
                            rule.autoApprove
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                              : 'border-slate-700 bg-[#090D16] text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          {rule.autoApprove ? 'Auto: ON' : 'Auto: OFF'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Dead Letter Queue (DLQ) & Central Tool Execution Telemetry */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-sky-400" />
              <h2 className="text-base font-semibold text-slate-100">
                Dead Letter Queue (DLQ) &amp; Tool Execution Recovery
              </h2>
            </div>
            <p className="mt-1 text-sm text-slate-400">
              Exhausted tool retries land here for safe, idempotent Owner recovery.{' '}
              <span className="font-mono tabular-nums text-slate-300">
                {openDlqCount} open
              </span>{' '}
              ·{' '}
              <span className="font-mono tabular-nums text-slate-300">
                {state.toolExecutions.length} recorded tool runs
              </span>
              .
            </p>
          </div>

          {isSandbox && (
            <button
              type="button"
              disabled={busy}
              onClick={onSimulateDlqFailure}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 whitespace-nowrap"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>Simulate DLQ Failure</span>
            </button>
          )}
        </div>

        {state.deadLetterQueue.length === 0 ? (
          <div className="mt-5 flex items-center gap-3 rounded-lg border border-slate-800 bg-[#090D16] p-5 text-xs text-slate-400">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              Dead Letter Queue is clean (0 failed tool executions). Exhausted
              tool retries automatically appear here with 1-tap Retry and Discard
              controls.
            </span>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">DLQ ID</th>
                  <th className="py-2.5 pr-4 font-medium">Tool &amp; Agent</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Attempts</th>
                  <th className="py-2.5 pr-4 font-medium">Last Error</th>
                  <th className="py-2.5 text-right font-medium">Recovery</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {state.deadLetterQueue.map((item) => {
                  const isTerminal =
                    item.status === 'RESOLVED' || item.status === 'DISCARDED';
                  return (
                    <tr key={item.dlqId} className="hover:bg-slate-800/25">
                      <td className="py-3 pr-4 font-mono text-slate-300 whitespace-nowrap">
                        {item.dlqId}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-mono font-semibold text-slate-100">
                          {item.toolId}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {item.agentId}
                        </div>
                      </td>
                      <td className="py-3 pr-4 font-mono font-semibold">
                        <span
                          className={
                            item.status === 'RESOLVED'
                              ? 'text-emerald-400'
                              : item.status === 'DISCARDED'
                                ? 'text-slate-500'
                                : 'text-amber-400'
                          }
                        >
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3 pr-4 font-mono tabular-nums text-slate-300">
                        {item.attempts}
                      </td>
                      <td className="max-w-xs py-3 pr-4 text-slate-300">
                        {item.errorMessage}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        {isTerminal ? (
                          <span className="font-mono text-[11px] text-slate-500">
                            {item.status}
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onRetryDlqItem(item.dlqId)}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                            >
                              <RefreshCw className="h-3 w-3" />
                              <span>Retry</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                onDiscardDlqItem(
                                  item.dlqId,
                                  'Discarded by Owner in Control Center',
                                )
                              }
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-slate-700 bg-[#090D16] px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-50"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>Discard</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
