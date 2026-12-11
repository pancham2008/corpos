/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import {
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
import { useCorpOS } from './hooks/useCorpOS.ts';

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
    title: 'Virtual AI Company Office (32 Agents)',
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
    title: 'Connection Center (11 Integrations)',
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
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [gatewayDrawerOpen, setGatewayDrawerOpen] = useState(false);
  const corp = useCorpOS();

  if (!corp.ready || !corp.state || !corp.chainStatus) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#090D16] p-6 text-slate-300">
        <div className="w-full max-w-sm rounded-xl border border-slate-800 bg-[#0F1624] p-6">
          <div className="text-base font-semibold text-slate-100">
            Initializing CorpOS v4.0.0
          </div>
          <p className="mt-2 text-xs text-slate-400">
            Verifying 32 signed agent manifests across 12 departments, 45 MCP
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
  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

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
          {/* Compact Top Header (52px on mobile, 56px on desktop) */}
          <header className="sticky top-0 z-30 flex h-[52px] items-center justify-between gap-2 border-b border-slate-800 bg-[#090D16]/95 px-3 backdrop-blur-md sm:px-4 lg:h-14 lg:px-8">
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-display text-base font-bold tracking-tight text-slate-100 whitespace-nowrap lg:hidden">
                CorpOS
              </span>
              <span aria-hidden="true" className="text-slate-600 lg:hidden">
                /
              </span>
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
                <span>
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

      {/* Mobile Fixed Bottom Navigation (60px height; 52 + 60 = 112px <= 13.3% of 844px mobile viewport) */}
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
