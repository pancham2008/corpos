/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Box,
  Briefcase,
  Building2,
  CalendarClock,
  CheckSquare,
  LayoutDashboard,
  ListChecks,
  Network,
  Plug,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { AgentDeskDrawer } from './components/AgentDeskDrawer.tsx';
import { ApprovalCenterView } from './components/ApprovalCenterView.tsx';
import { ConnectionCenterView } from './components/ConnectionCenterView.tsx';
import { GatewayKernelDrawer } from './components/GatewayKernelDrawer.tsx';
import { GrowthCrmView } from './components/GrowthCrmView.tsx';
import { MeetingsView } from './components/MeetingsView.tsx';
import { ObjectivesTasksView } from './components/ObjectivesTasksView.tsx';
import { OrgAgentsView } from './components/OrgAgentsView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton.tsx';
import { SecurityAuditView } from './components/SecurityAuditView.tsx';
import { VirtualOfficeView } from './components/VirtualOfficeView.tsx';
import { buildVirtualOfficePresences } from './core/virtualOffice.ts';
import { useCorpOS } from './hooks/useCorpOS.ts';

const VirtualOffice3D = lazy(() =>
  import('./components/VirtualOffice3D.tsx').then((m) => ({
    default: m.VirtualOffice3D,
  })),
);

type ShellMode = 'hq3d' | 'control_center';

type TabId =
  | 'overview'
  | 'office'
  | 'agents'
  | 'objectives'
  | 'growth'
  | 'approvals'
  | 'meetings'
  | 'connections'
  | 'security';

const NAV_ITEMS: ReadonlyArray<{
  id: TabId;
  label: string;
  shortLabel: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'overview',
    label: 'Command Overview',
    shortLabel: 'Home',
    title: 'Command Overview',
    icon: LayoutDashboard,
  },
  {
    id: 'office',
    label: 'Virtual Office',
    shortLabel: 'Office',
    title: 'Virtual AI Company Office (37 Agents)',
    icon: Building2,
  },
  {
    id: 'agents',
    label: 'Org & Agents',
    shortLabel: 'Org',
    title: 'Organization & Agent Roster',
    icon: Network,
  },
  {
    id: 'objectives',
    label: 'Objectives & Tasks',
    shortLabel: 'Tasks',
    title: 'Objectives & Deterministic Pipeline',
    icon: ListChecks,
  },
  {
    id: 'growth',
    label: 'Growth & CRM',
    shortLabel: 'Growth',
    title: 'Growth, Marketing & Local CRM',
    icon: Briefcase,
  },
  {
    id: 'approvals',
    label: 'Approval Center',
    shortLabel: 'Approve',
    title: 'Anti-Spoofing Approval Center',
    icon: CheckSquare,
  },
  {
    id: 'meetings',
    label: 'Blackboard Meetings',
    shortLabel: 'Meet',
    title: 'Blackboard Meetings',
    icon: CalendarClock,
  },
  {
    id: 'connections',
    label: 'Connection Center',
    shortLabel: 'Connect',
    title: 'Connection Center (12 Integrations)',
    icon: Plug,
  },
  {
    id: 'security',
    label: 'Security & Policies',
    shortLabel: 'Audit',
    title: 'Security, Policies (L0–L5) & DLQ',
    icon: ShieldCheck,
  },
];

const MOBILE_NAV_ITEMS = NAV_ITEMS.filter(
  (item) => item.id !== 'connections' && item.id !== 'meetings',
);

export default function App() {
  // Default landing experience: Full-Screen 100dvh 3D Virtual Company HQ
  const [shellMode, setShellMode] = useState<ShellMode>('hq3d');
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [gatewayDrawerOpen, setGatewayDrawerOpen] = useState(false);
  const [hqSelectedAgentId, setHqSelectedAgentId] = useState<string | null>(null);
  const corp = useCorpOS();

  const officePresences = useMemo(
    () => (corp.state ? buildVirtualOfficePresences(corp.state) : []),
    [corp.state],
  );

  const allAgentIds = useMemo(
    () => new Set(officePresences.map((p) => p.agent.id)),
    [officePresences],
  );

  const selectedHqPresence = useMemo(
    () => officePresences.find((p) => p.agent.id === hqSelectedAgentId) ?? null,
    [officePresences, hqSelectedAgentId],
  );

  if (!corp.ready || !corp.state || !corp.chainStatus) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#070B14] p-6 text-slate-300">
        <div className="w-full max-w-sm rounded-xl border border-slate-800 bg-[#0F1624] p-6">
          <div className="text-base font-semibold text-slate-100">
            Initializing CorpOS HQ v4.0
          </div>
          <p className="mt-2 text-xs text-slate-400">
            Verifying 37 signed agent manifests across 12 departments, 45 MCP
            tool hashes, 19 L0–L5 policy rules, and SHA-256 audit chain...
          </p>
        </div>
      </div>
    );
  }

  const pendingApprovals = corp.state.approvals.filter(
    (a) => a.status === 'PENDING',
  ).length;
  const openDlqCount = corp.state.deadLetterQueue.filter(
    (d) => d.status === 'OPEN' || d.status === 'RETRIED',
  ).length;
  const workingCount = officePresences.filter(
    (p) => p.visualState === 'WORKING',
  ).length;
  const awaitingCount = officePresences.filter(
    (p) => p.visualState === 'AWAITING_APPROVAL',
  ).length;
  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  // =========================================================================
  // FULL-SCREEN 3D-FIRST VIRTUAL COMPANY HQ (Default Launch View — 100dvh)
  // =========================================================================
  if (shellMode === 'hq3d') {
    return (
      <div
        data-testid="fullscreen-3d-hq"
        className="fixed inset-0 h-dvh w-screen overflow-hidden bg-[#070B14] text-[#E2E8F0]"
      >
        <Suspense
          fallback={
            <div className="flex h-dvh w-screen flex-col items-center justify-center gap-2 bg-[#070B14] text-center">
              <Box className="h-7 w-7 text-sky-400" />
              <div className="text-sm font-semibold text-slate-100">
                Loading Full-Screen 3D Virtual HQ...
              </div>
              <div className="text-xs text-slate-400">
                34 dual-monitor workstations · 10-chair Executive Scrum Room
              </div>
            </div>
          }
        >
          <VirtualOffice3D
            fullScreen
            state={corp.state}
            presences={officePresences}
            visibleAgentIds={allAgentIds}
            selectedAgentId={hqSelectedAgentId}
            onSelectAgent={setHqSelectedAgentId}
            onFallbackTo2D={() => {
              setActiveTab('office');
              setShellMode('control_center');
            }}
          />
        </Suspense>

        {/* Top-Left Compact Floating Pill (solid rgba — zero backdrop-filter over WebGL) */}
        <div
          data-testid="hq-top-left-pill"
          className="pointer-events-auto fixed left-3 top-3 z-30 flex max-w-[54vw] items-center gap-2 rounded-full border border-slate-700/90 bg-[#0B111D]/92 px-3 py-1.5 shadow-xl sm:max-w-none"
        >
          <span className="font-display text-xs font-bold tracking-tight text-slate-100 whitespace-nowrap sm:text-sm">
            CorpOS HQ
          </span>
          <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-slate-700" />
          <div className="flex min-w-0 items-center gap-1.5 truncate font-mono text-[10px] tabular-nums text-slate-300 sm:text-[11px]">
            <span className="text-slate-200 whitespace-nowrap">
              {corp.state.agents.length} Agents
            </span>
            <span aria-hidden="true" className="hidden text-slate-600 sm:inline">·</span>
            <span className="hidden text-cyan-300 whitespace-nowrap sm:inline">
              {workingCount} Active
            </span>
            {(pendingApprovals > 0 || awaitingCount > 0) && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="font-semibold text-amber-300 whitespace-nowrap">
                  {Math.max(pendingApprovals, awaitingCount)} Pending
                </span>
              </>
            )}
            {corp.state.company.emergencyStopped && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="font-semibold text-rose-400 whitespace-nowrap">
                  STOPPED
                </span>
              </>
            )}
          </div>
        </div>

        {/* Top-Right Compact Floating Action Pills (Control Center + Kill Switch) */}
        <div className="pointer-events-auto fixed right-3 top-3 z-30 flex items-center gap-1.5">
          <button
            type="button"
            data-testid="open-control-center-btn"
            onClick={() => {
              setHqSelectedAgentId(null);
              setShellMode('control_center');
            }}
            aria-label="Open Control Center"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-sky-500/60 bg-[#0B111D]/94 px-3 py-1.5 text-xs font-semibold text-slate-100 shadow-xl hover:border-sky-400 hover:bg-sky-600/20 whitespace-nowrap"
          >
            <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            <span>Control Center</span>
            {pendingApprovals > 0 && (
              <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-amber-300">
                {pendingApprovals}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={corp.busy}
            onClick={() => corp.toggleKillSwitch()}
            aria-label={
              corp.state.company.emergencyStopped
                ? 'Resume operations'
                : 'Engage emergency kill switch'
            }
            title={
              corp.state.company.emergencyStopped
                ? 'Resume Operations'
                : 'Emergency Kill Switch'
            }
            className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-semibold shadow-xl whitespace-nowrap sm:px-3 ${
              corp.state.company.emergencyStopped
                ? 'border border-emerald-400/70 bg-emerald-600 text-white hover:bg-emerald-500'
                : 'border border-rose-500/55 bg-[#1B0D14]/94 text-rose-300 hover:bg-rose-950'
            }`}
          >
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span className="hidden sm:inline">
              {corp.state.company.emergencyStopped ? 'Resume Ops' : 'Kill Switch'}
            </span>
          </button>
        </div>

        {/* Floating Runtime Error Toast */}
        {corp.error && (
          <div
            role="alert"
            className="fixed left-1/2 top-16 z-40 flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 rounded-lg border border-rose-500/50 bg-[#1B0D14]/95 px-4 py-2.5 text-xs text-rose-200 shadow-xl"
          >
            <span className="truncate">{corp.error}</span>
            <button
              type="button"
              onClick={corp.clearError}
              className="font-semibold text-rose-300 hover:text-white whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* In-Place 1-Click Agent Desk Drawer directly over Full-Screen 3D HQ */}
        {selectedHqPresence && (
          <AgentDeskDrawer
            presence={selectedHqPresence}
            state={corp.state}
            busy={corp.busy}
            onClose={() => setHqSelectedAgentId(null)}
            onSetAgentStatus={corp.setAgentStatus}
            onRollbackPrompt={corp.rollbackAgentPrompt}
            onDecideApproval={corp.decideApproval}
            onSubmitObjective={corp.submitObjective}
            onRunDealAction={corp.runAgencyDealAction}
            onProcessDealReply={corp.processAgencyClientReply}
          />
        )}

        <OfflineIndicator />
      </div>
    );
  }

  // =========================================================================
  // FULL CORPOS CONTROL CENTER (Sticky ← 3D HQ button jumps right back)
  // =========================================================================
  return (
    <div className="min-h-screen bg-[#090D16] text-[#E2E8F0]">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar (256px) */}
        <aside className="hidden w-64 shrink-0 flex-col justify-between border-r border-slate-800 bg-[#0B111D] lg:flex">
          <div>
            <div className="flex h-14 items-center justify-between border-b border-slate-800 px-6">
              <span className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap">
                CorpOS
              </span>
              <span className="font-mono text-[11px] text-slate-500">v4.0</span>
            </div>

            <div className="border-b border-slate-800/80 p-3">
              <button
                type="button"
                onClick={() => setShellMode('hq3d')}
                className="flex min-h-[40px] w-full items-center justify-between rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/20"
              >
                <span className="flex items-center gap-2">
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                  <span>Full-Screen 3D HQ</span>
                </span>
                <Box className="h-3.5 w-3.5 shrink-0 text-sky-400" />
              </button>
            </div>

            <nav aria-label="Primary Sidebar Navigation" className="space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => setActiveTab(item.id)}
                    className={`flex min-h-[42px] w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap ${
                      isActive
                        ? 'bg-slate-800/80 text-slate-100'
                        : 'text-slate-400 hover:bg-slate-800/40 hover:text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 shrink-0 ${
                          isActive ? 'text-sky-400' : 'text-slate-500'
                        }`}
                      />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'approvals' && pendingApprovals > 0 && (
                      <span className="font-mono text-xs font-semibold tabular-nums text-amber-400">
                        {pendingApprovals}
                      </span>
                    )}
                    {item.id === 'security' && openDlqCount > 0 && (
                      <span className="font-mono text-xs font-semibold tabular-nums text-amber-400">
                        {openDlqCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="border-t border-slate-800 p-4 text-xs">
            <div className="flex items-center justify-between text-slate-400">
              <span>Runtime</span>
              <span
                className={`font-mono ${
                  corp.kernelStatus === 'connected'
                    ? 'text-emerald-400'
                    : 'text-slate-200'
                }`}
              >
                {corp.kernelStatus === 'connected' ? 'Termux Live' : 'Sandbox'}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-slate-400">
              <span>Organization</span>
              <span className="font-mono tabular-nums text-slate-200">
                12 Depts · {corp.state.agents.length}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-slate-400">
              <span>Autonomy</span>
              <span className="font-mono tabular-nums text-slate-200">
                Level {corp.state.company.autonomyLevel}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-slate-400">
              <span>Audit Chain</span>
              <span
                className={`font-mono ${
                  corp.chainStatus.valid ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {corp.chainStatus.valid ? 'Verified' : 'Tampered'}
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between text-slate-400">
              <span>Runtime Cost</span>
              <span className="font-mono tabular-nums text-emerald-400">
                ₹0 / mo
              </span>
            </div>
          </div>
        </aside>

        {/* Main Viewport Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Compact Sticky Top Header with prominent ← 3D HQ button */}
          <header className="sticky top-0 z-30 flex h-[52px] items-center justify-between gap-2 border-b border-slate-800 bg-[#090D16]/95 px-3 backdrop-blur-md sm:px-4 lg:h-14 lg:px-8">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                data-testid="back-to-3d-hq-btn"
                onClick={() => setShellMode('hq3d')}
                aria-label="Back to Full-Screen 3D HQ"
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-sky-500/50 bg-sky-500/10 px-2.5 py-1 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
                <span>3D HQ</span>
              </button>
              <h1 className="truncate text-sm font-semibold text-slate-100 lg:text-base">
                <span className="sm:hidden">{activeNav.shortLabel}</span>
                <span className="hidden sm:inline">{activeNav.title}</span>
              </h1>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => setActiveTab('connections')}
                aria-label="Open Connection Center"
                title="Connection Center"
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 lg:hidden ${
                  activeTab === 'connections'
                    ? 'border-sky-500 bg-sky-500/10 text-sky-300'
                    : 'border-slate-700 bg-[#0F1624] text-slate-200 hover:border-slate-600'
                }`}
              >
                <Plug className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Connections</span>
              </button>
              <button
                type="button"
                onClick={() => setGatewayDrawerOpen(true)}
                aria-label="Open Model Gateway and Termux Kernel settings"
                title="Model Gateway & Termux Kernel"
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  corp.kernelStatus === 'connected'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                    : 'border-slate-700 bg-[#0F1624] text-slate-200 hover:border-slate-600'
                }`}
              >
                <Server className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">
                  {corp.kernelStatus === 'connected'
                    ? 'Kernel Live'
                    : 'Gateway / Kernel'}
                </span>
              </button>
              <button
                type="button"
                disabled={corp.busy}
                onClick={() => corp.toggleKillSwitch()}
                aria-label={
                  corp.state.company.emergencyStopped
                    ? 'Resume operations'
                    : 'Engage emergency kill switch'
                }
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                  corp.state.company.emergencyStopped
                    ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                    : 'border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                }`}
              >
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">
                  {corp.state.company.emergencyStopped
                    ? 'Resume Ops'
                    : 'Kill Switch'}
                </span>
              </button>
            </div>
          </header>

          {/* Runtime Error Banner */}
          {corp.error && (
            <div
              role="alert"
              className="mx-4 mt-4 flex items-center justify-between gap-3 rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200 lg:mx-8"
            >
              <span>{corp.error}</span>
              <button
                type="button"
                onClick={corp.clearError}
                className="font-semibold text-rose-300 hover:text-white whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Scrollable Main Content */}
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-24 pt-6 lg:px-8 lg:pb-12">
            {activeTab === 'overview' && (
              <OverviewView
                state={corp.state}
                chainStatus={corp.chainStatus}
                kernelStatus={corp.kernelStatus}
                lastTickResult={corp.lastTickResult}
                lastDiscoveryReport={corp.lastDiscoveryReport}
                lastWatchdogReport={corp.lastWatchdogReport}
                busy={corp.busy}
                onSetAutonomy={corp.setAutonomyLevel}
                onToggleKillSwitch={corp.toggleKillSwitch}
                onRunAutonomousTick={corp.runAutonomousTickNow}
                onRunCeoDiscovery={corp.runCeoDiscovery}
                onRunWatchdogSweep={corp.runWatchdogSweepNow}
                onToggleScheduledJob={corp.toggleScheduledJob}
                onOpenGatewayDrawer={() => setGatewayDrawerOpen(true)}
                onNavigate={setActiveTab}
                onReset={corp.resetWorkspace}
              />
            )}

            {activeTab === 'office' && (
              <VirtualOfficeView
                state={corp.state}
                busy={corp.busy}
                onSetAgentStatus={corp.setAgentStatus}
                onRollbackPrompt={corp.rollbackAgentPrompt}
                onDecideApproval={corp.decideApproval}
                onSubmitObjective={corp.submitObjective}
                onDiscoverAgencyDeal={corp.discoverAgencyDeal}
                onRunAgencyDealAction={corp.runAgencyDealAction}
                onProcessAgencyClientReply={corp.processAgencyClientReply}
                onLaunchFullScreen3D={() => setShellMode('hq3d')}
              />
            )}

            {activeTab === 'agents' && (
              <OrgAgentsView
                state={corp.state}
                biReport={corp.biReport}
                dataQuality={corp.dataQuality}
                busy={corp.busy}
                onSetAgentStatus={corp.setAgentStatus}
                onRollbackPrompt={corp.rollbackAgentPrompt}
                onRunLegalSampleAudit={corp.runLegalSampleAudit}
              />
            )}

            {activeTab === 'objectives' && (
              <ObjectivesTasksView
                state={corp.state}
                busy={corp.busy}
                onSubmitObjective={corp.submitObjective}
                onTestSelfVerify={corp.testSelfVerificationBlock}
                onRunResearch={corp.runResearchQuery}
                onFetchGitHubOps={corp.fetchGitHubOps}
                onGoToApprovals={() => setActiveTab('approvals')}
                onGoToSecurity={() => setActiveTab('security')}
              />
            )}

            {activeTab === 'growth' && (
              <GrowthCrmView
                state={corp.state}
                busy={corp.busy}
                onAddLead={corp.addCrmLead}
                onRequestLeadApproval={corp.requestCrmOutreachApproval}
                onAddContentDraft={corp.addContentDraft}
                onRequestContentApproval={corp.requestContentPublishApproval}
                onRunAgencyWorkflow={corp.runAgencyWorkflowAction}
                onCreateInvoiceDraft={corp.createInvoiceDraftAction}
                onRunMediaWorkflow={corp.runMediaWorkflowAction}
                onDiscoverProspects={corp.discoverProspects}
                onSaveBrainEntry={corp.saveCompanyBrainEntry}
                onDiscoverAgencyDeal={corp.discoverAgencyDeal}
                onGoToApprovals={() => setActiveTab('approvals')}
                onGoToObjectives={() => setActiveTab('objectives')}
              />
            )}

            {activeTab === 'approvals' && (
              <ApprovalCenterView
                state={corp.state}
                busy={corp.busy}
                onDecide={corp.decideApproval}
                onGoToObjectives={() => setActiveTab('objectives')}
              />
            )}

            {activeTab === 'meetings' && (
              <MeetingsView
                state={corp.state}
                busy={corp.busy}
                onRunMeeting={corp.runMeeting}
                onGoToTasks={() => setActiveTab('objectives')}
              />
            )}

            {activeTab === 'connections' && (
              <ConnectionCenterView
                connections={corp.connections}
                busy={corp.busy}
                onTestConnection={corp.testConnection}
              />
            )}

            {activeTab === 'security' && (
              <SecurityAuditView
                state={corp.state}
                chainStatus={corp.chainStatus}
                owaspMatrix={corp.owaspMatrix}
                tamperSimulated={corp.tamperSimulated}
                busy={corp.busy}
                isSandbox={corp.kernelStatus !== 'connected'}
                onVerifyChain={corp.verifyAuditNow}
                onSimulateTamperToggle={corp.simulateAuditTamperToggle}
                onRunSecretScanner={corp.runSecretScanner}
                onUpdatePolicyRule={corp.updatePolicyRule}
                onRetryDlqItem={corp.retryDlqItem}
                onDiscardDlqItem={corp.discardDlqItem}
                onSimulateDlqFailure={corp.simulateDlqFailure}
              />
            )}
          </main>
        </div>
      </div>

      {/* Model Gateway & Termux Kernel Settings Drawer */}
      <GatewayKernelDrawer
        open={gatewayDrawerOpen}
        onClose={() => setGatewayDrawerOpen(false)}
        state={corp.state}
        byokConfig={corp.byokConfig}
        kernelConfig={corp.kernelConfig}
        kernelStatus={corp.kernelStatus}
        kernelError={corp.kernelError}
        onUpdateByok={corp.updateByokConfig}
        onTestProvider={corp.testProvider}
        onConnectKernel={corp.connectTermuxKernel}
        onDisconnectKernel={corp.disconnectTermuxKernel}
      />

      {/* Mobile Fixed Bottom Navigation (60px height) */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-slate-800 bg-[#0B111D]/95 backdrop-blur-md pb-safe lg:hidden"
      >
        <div className="grid h-[60px] grid-cols-7 items-center">
          {MOBILE_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveTab(item.id)}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-0.5 ${
                  isActive ? 'text-sky-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-[17px] w-[17px]" />
                <span className="text-[10px] font-medium tracking-tight whitespace-nowrap">
                  {item.shortLabel}
                </span>
                {item.id === 'approvals' && pendingApprovals > 0 && (
                  <span className="absolute right-1.5 top-1 font-mono text-[10px] font-bold tabular-nums text-amber-400">
                    {pendingApprovals}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
