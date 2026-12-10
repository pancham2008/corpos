import React, { useMemo, useState } from 'react';
import { History, PauseCircle, PlayCircle, RotateCcw, ShieldBan } from 'lucide-react';
import type { Agent, AgentStatus, PersistedCorpState } from '../core/types.ts';

interface OrgAgentsViewProps {
  state: PersistedCorpState;
  busy: boolean;
  onSetAgentStatus: (agentId: string, status: AgentStatus) => Promise<void>;
  onRollbackPrompt: (agentId: string, version: number) => Promise<void>;
}

export const OrgAgentsView: React.FC<OrgAgentsViewProps> = ({
  state,
  busy,
  onSetAgentStatus,
  onRollbackPrompt,
}) => {
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [inspectAgentId, setInspectAgentId] = useState<string | null>(null);

  const metricsByAgent = useMemo(() => {
    const map: Record<
      string,
      { assigned: number; verified: number; tokens: number; denies: number }
    > = {};
    for (const a of state.agents) {
      map[a.id] = { assigned: 0, verified: 0, tokens: 0, denies: 0 };
    }
    for (const t of state.tasks) {
      if (map[t.assignedAgentId]) {
        map[t.assignedAgentId].assigned += 1;
        map[t.assignedAgentId].tokens += t.tokensUsed;
        if (t.status === 'VERIFIED') map[t.assignedAgentId].verified += 1;
      }
      if (t.verificationReceipt && map[t.verificationReceipt.verifiedBy]) {
        map[t.verificationReceipt.verifiedBy].verified += 1;
      }
    }
    for (const aud of state.auditLog) {
      if (
        (aud.eventType === 'SECURITY_DENY' ||
          aud.eventType === 'SELF_VERIFY_BLOCK' ||
          aud.eventType === 'DLP_BLOCK') &&
        map[aud.actorId]
      ) {
        map[aud.actorId].denies += 1;
      }
    }
    return map;
  }, [state.agents, state.tasks, state.auditLog]);

  const tier1 = state.agents.filter((a) => a.tier === 1);
  const tier2 = state.agents.filter((a) => a.tier === 2);
  const tier3 = state.agents.filter((a) => a.tier === 3);

  const departments = [
    { id: 'ALL', label: 'All Departments' },
    { id: 'executive', label: 'Executive' },
    { id: 'operations', label: 'Operations' },
    { id: 'cybersecurity', label: 'Cybersecurity' },
    { id: 'engineering', label: 'Engineering' },
    { id: 'product_rnd', label: 'Product & R&D' },
  ];

  const filteredAgents =
    selectedDept === 'ALL'
      ? state.agents
      : state.agents.filter((a) => a.department === selectedDept);

  const inspectedAgent: Agent | null = inspectAgentId
    ? state.agents.find((a) => a.id === inspectAgentId) ?? null
    : null;

  const inspectedPrompts = inspectedAgent
    ? state.promptVersions
        .filter((pv) => pv.agentId === inspectedAgent.id)
        .sort((a, b) => b.version - a.version)
    : [];

  const renderStatusText = (status: AgentStatus) => {
    if (status === 'ACTIVE') return <span className="font-mono text-emerald-400">Active</span>;
    if (status === 'PAUSED') return <span className="font-mono text-amber-400">Paused</span>;
    return <span className="font-mono text-rose-400">Quarantined</span>;
  };

  return (
    <div className="space-y-8">
      {/* Visual 3-Tier Org Chart */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              3-Tier Autonomous Organization Chart
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              5 Core Departments · 10 A2A v1.0 Agents with SHA-256 signed Capability
              Manifests. Click any agent to inspect prompt revisions.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-400">
            Tier 1 Executive → Tier 2 Dept Leads → Tier 3 Specialists
          </span>
        </div>

        <div className="mt-6 space-y-5">
          {/* Tier 1 */}
          <div className="flex justify-center">
            {tier1.map((agent) => (
              <button
                key={agent.id}
                type="button"
                onClick={() => setInspectAgentId(agent.id)}
                className="w-full max-w-sm rounded-lg border border-sky-500/40 bg-[#090D16] p-4 text-left hover:border-sky-400"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-100">
                    {agent.name}
                  </span>
                  <span className="text-xs">{renderStatusText(agent.status)}</span>
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  {agent.id} · {agent.departmentLabel} · v{agent.activePromptVersion}
                </div>
              </button>
            ))}
          </div>

          <div className="mx-auto h-4 w-px bg-slate-700" aria-hidden="true" />

          {/* Tier 2 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {tier2.map((agent) => (
              <button
                key={agent.id}
                type="button"
                onClick={() => setInspectAgentId(agent.id)}
                className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 text-left hover:border-slate-600"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-slate-100">
                    {agent.name}
                  </span>
                  <span className="shrink-0 text-xs">
                    {renderStatusText(agent.status)}
                  </span>
                </div>
                <div className="mt-1 truncate text-xs text-slate-400">
                  {agent.id} · reports to {agent.managerId}
                </div>
                <div className="mt-2 font-mono text-[11px] tabular-nums text-slate-500">
                  {agent.manifest.allowedTools.length} tools · cap{' '}
                  {agent.manifest.perTaskTokenCap.toLocaleString()}
                </div>
              </button>
            ))}
          </div>

          <div className="mx-auto h-4 w-px bg-slate-700" aria-hidden="true" />

          {/* Tier 3 */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {tier3.map((agent) => (
              <button
                key={agent.id}
                type="button"
                onClick={() => setInspectAgentId(agent.id)}
                className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 text-left hover:border-slate-600"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-slate-100">
                    {agent.name}
                  </span>
                  <span className="shrink-0 text-xs">
                    {renderStatusText(agent.status)}
                  </span>
                </div>
                <div className="mt-1 truncate text-xs text-slate-400">
                  {agent.id} · reports to {agent.managerId}
                </div>
                <div className="mt-2 font-mono text-[11px] tabular-nums text-slate-500">
                  {agent.manifest.canVerifyOthers
                    ? 'Independent Verifier · '
                    : ''}
                  {agent.manifest.allowedTools.length} tools · v
                  {agent.activePromptVersion}
                </div>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Prompt Version History & 1-Click Rollback Inspector */}
      {inspectedAgent && (
        <section
          aria-label="Prompt Version History Inspector"
          className="rounded-xl border border-sky-500/40 bg-[#0F1624] p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                {inspectedAgent.name} — Prompt History & Capability Manifest
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                {inspectedAgent.id} · A2A v{inspectedAgent.agentCard.protocolVersion} ·
                Manifest SHA-256:{' '}
                <span className="font-mono text-slate-300">
                  {inspectedAgent.manifest.signatureSha256.slice(0, 16)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setInspectAgentId(null)}
              className="min-h-[36px] rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
            >
              Close Inspector
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-slate-300">
                Signed Prompt Versions (1-Click Rollback)
              </h4>
              {inspectedPrompts.map((pv) => {
                const isActive = pv.version === inspectedAgent.activePromptVersion;
                return (
                  <div
                    key={pv.id}
                    className={`rounded-lg border p-4 ${
                      isActive
                        ? 'border-emerald-500/40 bg-[#090D16]'
                        : 'border-slate-800 bg-[#090D16]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-100">
                        v{pv.version} — {pv.label}
                      </div>
                      {isActive ? (
                        <span className="font-mono text-xs text-emerald-400">
                          Active Version
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            onRollbackPrompt(inspectedAgent.id, pv.version)
                          }
                          className="flex min-h-[34px] items-center gap-1.5 rounded-md border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Roll Back to v{pv.version}</span>
                        </button>
                      )}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-300">
                      {pv.systemPrompt}
                    </p>
                    <div className="mt-2 font-mono text-[11px] text-slate-500">
                      Authored by {pv.authoredBy} · sha256:{pv.promptSha256.slice(0, 14)}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-slate-300">
                RBAC Capability Manifest & Memory Scope
              </h4>
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 text-xs">
                <div className="text-slate-400">Allowed MCP Tools</div>
                <div className="mt-1.5 font-mono leading-relaxed text-slate-200">
                  {inspectedAgent.manifest.allowedTools.join(' · ')}
                </div>
                <div className="mt-4 text-slate-400">Authorized Memory Namespaces</div>
                <div className="mt-1.5 font-mono leading-relaxed text-slate-200">
                  {inspectedAgent.manifest.memoryNamespaces.join(' · ')}
                </div>
                <div className="mt-4 text-slate-400">Allowed Message Bus Receivers</div>
                <div className="mt-1.5 font-mono leading-relaxed text-slate-200">
                  {inspectedAgent.manifest.allowedReceivers.join(' · ')}
                </div>
                <div className="mt-4 text-slate-400">
                  Per-Task Token Cap & Verification Role
                </div>
                <div className="mt-1.5 font-mono tabular-nums text-slate-200">
                  {inspectedAgent.manifest.perTaskTokenCap.toLocaleString()} tokens ·{' '}
                  {inspectedAgent.manifest.canVerifyOthers
                    ? 'Independent Verifier Authority'
                    : 'Standard Execution Agent (Self-Verify Blocked)'}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 10-Agent Directory Table */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-100">
            Agent Directory & Governance Controls
          </h2>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#090D16] p-1">
            {departments.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setSelectedDept(d.id)}
                className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                  selectedDept === d.id
                    ? 'bg-slate-800 text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-3 pr-4 font-medium">Agent</th>
                <th className="py-3 pr-4 font-medium">Department / Manager</th>
                <th className="py-3 pr-4 font-medium">RBAC Scope</th>
                <th className="py-3 pr-4 text-right font-medium">Verified / Tasks</th>
                <th className="py-3 pr-4 text-right font-medium">Tokens</th>
                <th className="py-3 pr-4 font-medium">Status</th>
                <th className="py-3 text-right font-medium">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredAgents.map((agent) => {
                const m = metricsByAgent[agent.id] ?? {
                  assigned: 0,
                  verified: 0,
                  tokens: 0,
                  denies: 0,
                };
                return (
                  <tr key={agent.id} className="hover:bg-slate-800/30">
                    <td className="py-3.5 pr-4">
                      <div className="font-semibold text-slate-100">
                        {agent.name}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {agent.id} · prompt v{agent.activePromptVersion}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4 text-slate-300">
                      <div>{agent.departmentLabel}</div>
                      <div className="text-[11px] text-slate-500">
                        Manager: {agent.managerId ?? 'Human Owner'}
                      </div>
                    </td>
                    <td className="py-3.5 pr-4 text-slate-300">
                      <div className="font-mono text-[11px] text-slate-300">
                        {agent.manifest.allowedTools.slice(0, 3).join(', ')}
                        {agent.manifest.allowedTools.length > 3
                          ? ` +${agent.manifest.allowedTools.length - 3}`
                          : ''}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {agent.manifest.memoryNamespaces.length} namespaces ·{' '}
                        {m.denies} denials
                      </div>
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono tabular-nums text-slate-200">
                      {m.verified} / {m.assigned}
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono tabular-nums text-slate-300">
                      {m.tokens.toLocaleString()}
                    </td>
                    <td className="py-3.5 pr-4">{renderStatusText(agent.status)}</td>
                    <td className="py-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setInspectAgentId(agent.id)}
                          aria-label={`Prompt history for ${agent.name}`}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-slate-700 bg-[#090D16] px-2.5 py-1 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white whitespace-nowrap"
                        >
                          <History className="h-3.5 w-3.5" />
                          <span>Prompts</span>
                        </button>
                        {agent.status === 'ACTIVE' ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => onSetAgentStatus(agent.id, 'PAUSED')}
                              aria-label={`Pause ${agent.name}`}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20 whitespace-nowrap"
                            >
                              <PauseCircle className="h-3.5 w-3.5" />
                              <span>Pause</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                onSetAgentStatus(agent.id, 'QUARANTINED')
                              }
                              aria-label={`Quarantine ${agent.name}`}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/20 whitespace-nowrap"
                            >
                              <ShieldBan className="h-3.5 w-3.5" />
                              <span>Quarantine</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onSetAgentStatus(agent.id, 'ACTIVE')}
                            aria-label={`Restore ${agent.name}`}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 whitespace-nowrap"
                          >
                            <PlayCircle className="h-3.5 w-3.5" />
                            <span>Restore</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
