import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  History,
  Network,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Scale,
  Search,
  ShieldBan,
  AlertTriangle,
  Users,
} from 'lucide-react';
import { CORE_DEPARTMENTS } from '../core/registry.ts';
import type {
  Agent,
  AgentStatus,
  DataQualityReport,
  DepartmentId,
  OperationalBiReport,
  PersistedCorpState,
} from '../core/types.ts';
import { CollapsibleSection, QuickJumpBar } from './CollapsibleSection.tsx';

interface OrgAgentsViewProps {
  state: PersistedCorpState;
  biReport: OperationalBiReport | null;
  dataQuality: DataQualityReport | null;
  busy: boolean;
  onSetAgentStatus: (agentId: string, status: AgentStatus) => Promise<void>;
  onRollbackPrompt: (agentId: string, version: number) => Promise<void>;
  onRunLegalSampleAudit: (params: {
    agentId: 'legal-manager' | 'legal-privacy' | 'legal-policy';
    topic: string;
    findingsSummary: string;
  }) => Promise<{ agentId: string; assessment: string; digestSha256: string } | null>;
}

export const OrgAgentsView: React.FC<OrgAgentsViewProps> = ({
  state,
  biReport,
  dataQuality,
  busy,
  onSetAgentStatus,
  onRollbackPrompt,
  onRunLegalSampleAudit,
}) => {
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [inspectAgentId, setInspectAgentId] = useState<string | null>(null);
  const [legalResult, setLegalResult] = useState<{
    agentId: string;
    assessment: string;
    digestSha256: string;
  } | null>(null);
  const [activeJump, setActiveJump] = useState<string>('org-chart');
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    'org-chart': true,
    'org-bi-legal': false,
    'org-directory': false,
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

  const departments = useMemo(
    () => [
      { id: 'ALL', label: `All (${CORE_DEPARTMENTS.length})` },
      ...CORE_DEPARTMENTS.map((d) => ({ id: d.id, label: d.shortLabel })),
    ],
    [],
  );

  const filteredAgents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.agents.filter((a) => {
      if (selectedDept !== 'ALL' && a.department !== selectedDept) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q) ||
        a.title.toLowerCase().includes(q) ||
        a.departmentLabel.toLowerCase().includes(q)
      );
    });
  }, [state.agents, selectedDept, searchQuery]);

  const inspectedAgent: Agent | null = inspectAgentId
    ? state.agents.find((a) => a.id === inspectAgentId) ?? null
    : null;

  const inspectedPrompts = inspectedAgent
    ? state.promptVersions
        .filter((pv) => pv.agentId === inspectedAgent.id)
        .sort((a, b) => b.version - a.version)
    : [];

  const maxDeptTokens = useMemo(() => {
    if (!biReport) return 1;
    const vals = Object.values(biReport.tokensByDepartment);
    return Math.max(1, ...vals);
  }, [biReport]);

  const handleRunLegalCheck = async () => {
    const res = await onRunLegalSampleAudit({
      agentId: 'legal-manager',
      topic: 'CorpOS v4.2.0 Dependency & Governance Review',
      findingsSummary:
        'Reviewed runtime package manifest across all 12 departments (React, Vite, Tailwind, Lucide, Three.js — all MIT/Apache permissive), zero paid third-party SDKs, strict loopback control server.',
    });
    if (res) setLegalResult(res);
  };

  const renderStatusText = (status: AgentStatus) => {
    if (status === 'ACTIVE') return <span className="font-mono text-emerald-400">Active</span>;
    if (status === 'PAUSED') return <span className="font-mono text-amber-400">Paused</span>;
    return <span className="font-mono text-rose-400">Quarantined</span>;
  };

  return (
    <div className="space-y-6">
      <QuickJumpBar
        ariaLabel="Organization section quick jump"
        activeId={activeJump}
        onSelect={handleJump}
        items={[
          { id: 'org-chart', label: 'Org Chart', count: state.agents.length },
          { id: 'org-bi-legal', label: 'BI & Legal' },
          { id: 'org-directory', label: `${state.agents.length}-Agent Table`, count: state.agents.length },
        ]}
      />

      {/* Visual 3-Tier Org Chart (12 Departments / 34 Agents) */}
      <CollapsibleSection
        id="org-chart"
        title="3-Tier Autonomous Organization Chart"
        subtitle={`${CORE_DEPARTMENTS.length} Departments · ${state.agents.length} A2A v1.0 Agents with SHA-256 signed Capability Manifests.`}
        summaryText={`T1:${tier1.length} · T2:${tier2.length} · T3:${tier3.length}`}
        icon={<Network className="h-4 w-4 text-sky-400" />}
        open={openSections['org-chart']}
        onToggle={(v) => setOpenSections((prev) => ({ ...prev, 'org-chart': v }))}
      >
        <div className="space-y-5">
          {/* Tier 1 (Executive Leadership) */}
          <div className="flex flex-wrap justify-center gap-3">
            {tier1.map((agent) => (
              <button
                key={agent.id}
                type="button"
                onClick={() => setInspectAgentId(agent.id)}
                className="w-full max-w-sm rounded-lg border border-sky-500/40 bg-[#090D16] p-3.5 text-left hover:border-sky-400"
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

          <div className="mx-auto h-3 w-px bg-slate-700" aria-hidden="true" />

          {/* Tier 2 (Department Leads) */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            {tier2.map((agent) => (
              <button
                key={agent.id}
                type="button"
                onClick={() => setInspectAgentId(agent.id)}
                className="rounded-lg border border-slate-800 bg-[#090D16] p-3 text-left hover:border-slate-600"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-xs font-semibold text-slate-100 sm:text-sm">
                    {agent.name}
                  </span>
                  <span className="shrink-0 text-[11px]">
                    {renderStatusText(agent.status)}
                  </span>
                </div>
                <div className="mt-1 truncate text-[11px] text-slate-400">
                  {agent.departmentLabel}
                </div>
                <div className="mt-1.5 font-mono text-[10px] tabular-nums text-slate-500">
                  {agent.manifest.allowedTools.length} tools · cap{' '}
                  {agent.manifest.perTaskTokenCap.toLocaleString()}
                </div>
              </button>
            ))}
          </div>

          <div className="mx-auto h-3 w-px bg-slate-700" aria-hidden="true" />

          {/* Tier 3 (Specialists) */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            {tier3.map((agent) => (
              <button
                key={agent.id}
                type="button"
                onClick={() => setInspectAgentId(agent.id)}
                className="rounded-lg border border-slate-800 bg-[#090D16] p-3 text-left hover:border-slate-600"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-xs font-semibold text-slate-100 sm:text-sm">
                    {agent.name}
                  </span>
                  <span className="shrink-0 text-[11px]">
                    {renderStatusText(agent.status)}
                  </span>
                </div>
                <div className="mt-1 truncate text-[11px] text-slate-400">
                  {agent.id}
                </div>
                <div className="mt-1.5 font-mono text-[10px] tabular-nums text-slate-500">
                  {agent.manifest.canVerifyOthers ? 'Verifier · ' : ''}
                  {agent.manifest.allowedTools.length} tools · v
                  {agent.activePromptVersion}
                </div>
              </button>
            ))}
          </div>
        </div>
      </CollapsibleSection>

      {/* Data & BI Operational Telemetry + Data Quality Audit + Legal Guardrail */}
      {biReport && dataQuality && (
        <CollapsibleSection
          id="org-bi-legal"
          title="Data BI Telemetry & Legal Guardrail"
          subtitle="Per-department token consumption, data quality audit, and stamped legal checks."
          summaryText={`${biReport.verificationRatePercent}% verified · ${dataQuality.healthy ? 'Healthy' : 'Attention'}`}
          icon={<BarChart3 className="h-4 w-4 text-sky-400" />}
          open={openSections['org-bi-legal']}
          onToggle={(v) => setOpenSections((prev) => ({ ...prev, 'org-bi-legal': v }))}
        >
        <div
          aria-label="Data BI Telemetry and Legal Compliance"
          className="grid grid-cols-1 gap-6 lg:grid-cols-12"
        >
          {/* Operational BI Analyst Card */}
          <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-sky-400" />
                <h3 className="text-base font-semibold text-slate-100">
                  Data & BI Operational Telemetry
                </h3>
              </div>
              <span className="font-mono text-xs text-slate-400">
                Computed by data-analyst
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                <div className="text-[11px] text-slate-400">Verified Rate</div>
                <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-400">
                  {biReport.verificationRatePercent}%
                </div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                  {biReport.verifiedTasks}/{biReport.totalTasks} tasks
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                <div className="text-[11px] text-slate-400">Failure Rate</div>
                <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-100">
                  {biReport.failureRatePercent}%
                </div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                  {biReport.failedOrEscalatedTasks} halted/failed
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                <div className="text-[11px] text-slate-400">Token Burn</div>
                <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-sky-400">
                  {biReport.totalTokensBurned.toLocaleString()}
                </div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                  {biReport.totalPromptTokens}p / {biReport.totalCompletionTokens}c
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                <div className="text-[11px] text-slate-400">Guard Blocks</div>
                <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-amber-400">
                  {biReport.securityInterventions}
                </div>
                <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                  {biReport.auditEventsCount} audit events
                </div>
              </div>
            </div>

            <div className="mt-5">
              <div className="text-xs font-medium text-slate-300">
                Per-Department Token Consumption ({CORE_DEPARTMENTS.length}{' '}
                Departments)
              </div>
              <div className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2">
                {CORE_DEPARTMENTS.map((dept) => {
                  const used =
                    biReport.tokensByDepartment[dept.id as DepartmentId] ?? 0;
                  const pct = Math.min(
                    100,
                    Math.round((used / maxDeptTokens) * 100),
                  );
                  const taskCount =
                    biReport.tasksByDepartment[dept.id as DepartmentId] ?? 0;
                  return (
                    <div key={dept.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-300">{dept.label}</span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-400">
                          {used.toLocaleString()} tok · {taskCount}{' '}
                          {taskCount === 1 ? 'task' : 'tasks'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className="h-full rounded-full bg-sky-500"
                          style={{ width: `${used > 0 ? Math.max(pct, 4) : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Column: Data Quality Audit + Legal Compliance Guardrail */}
          <div className="flex flex-col gap-6 lg:col-span-5">
            <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-emerald-400" />
                  <h3 className="text-base font-semibold text-slate-100">
                    Data Quality Audit
                  </h3>
                </div>
                <span
                  className={`font-mono text-xs font-medium ${
                    dataQuality.healthy ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {dataQuality.healthy ? 'Healthy' : 'Attention'}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Audited by <span className="font-mono">data-quality</span> across
                task receipts, token caps, and memory TTLs.
              </p>

              <ul className="mt-4 space-y-2 text-xs text-slate-300">
                {dataQuality.findings.map((finding, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-3 py-2"
                  >
                    {dataQuality.healthy ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    )}
                    <span>{finding}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Scale className="h-4 w-4 text-amber-400" />
                  <h3 className="text-base font-semibold text-slate-100">
                    Legal & Compliance Guardrail
                  </h3>
                </div>
                <span className="font-mono text-xs text-slate-400">
                  legal-manager
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Every output from <span className="font-mono">legal-*</span> agents
                is deterministically stamped by the runtime before delivery.
              </p>

              <div className="mt-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRunLegalCheck}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                >
                  <Scale className="h-3.5 w-3.5" />
                  <span>Run Stamped Legal Assessment</span>
                </button>
              </div>

              {legalResult && (
                <div className="mt-3 rounded-lg border border-slate-800 bg-[#090D16] p-3 text-xs">
                  <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-200">
                    {legalResult.assessment}
                  </pre>
                  <div className="mt-2 font-mono text-[11px] text-slate-500">
                    Digest: sha256:{legalResult.digestSha256.slice(0, 16)}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        </CollapsibleSection>
      )}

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

      {/* 34-Agent Directory Table (Collapsed by default for crisp mobile scroll) */}
      <CollapsibleSection
        id="org-directory"
        testId="org-agent-directory-section"
        title={`Agent Directory & Governance Controls`}
        subtitle="Full 34-agent RBAC matrix, token telemetry, prompt rollback, and pause/quarantine controls."
        summaryText={`${filteredAgents.length}/${state.agents.length} shown`}
        icon={<Users className="h-4 w-4 text-sky-400" />}
        open={openSections['org-directory']}
        onToggle={(v) =>
          setOpenSections((prev) => ({ ...prev, 'org-directory': v }))
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="font-mono text-xs text-slate-400">
              Showing {filteredAgents.length} of {state.agents.length} agents
            </span>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter agents or departments..."
                aria-label="Filter agents or departments"
                className="min-h-[38px] w-full rounded-lg border border-slate-700 bg-[#090D16] pl-8 pr-3 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Department Filter"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-[#090D16] p-1"
          >
            {departments.map((d) => (
              <button
                key={d.id}
                type="button"
                role="tab"
                aria-selected={selectedDept === d.id}
                onClick={() => setSelectedDept(d.id)}
                className={`min-h-[36px] rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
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
      </CollapsibleSection>
    </div>
  );
};
