import React, { useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  CheckCircle2,
  Crosshair,
  History,
  Lock,
  MessageCircle,
  Pause,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AgencyActionName,
  AgencyActionResult,
  AgentStatus,
  ObjectiveSpec,
  PersistedCorpState,
} from '../core/types.ts';
import {
  computeAgentDeskMetrics,
  getZoneForAgentId,
  type AgentOfficePresence,
} from '../core/virtualOffice.ts';
import { buildWaMeLink } from '../integrations/whatsapp.ts';
import { AgentStatusIndicator } from './HqCommandBar.tsx';

interface AgentDeskDrawerProps {
  presence: AgentOfficePresence | null;
  state: PersistedCorpState;
  busy: boolean;
  onClose: () => void;
  onLocateIn3D?: (agentId: string) => void;
  onSetAgentStatus: (agentId: string, status: AgentStatus) => Promise<void>;
  onRollbackPrompt: (agentId: string, version: number) => Promise<void>;
  onDecideApproval: (
    ticketId: string,
    decision: 'APPROVED' | 'REJECTED',
    note?: string,
  ) => Promise<void>;
  onSubmitObjective: (input: {
    title: string;
    description: string;
    priority?: ObjectiveSpec['priority'];
  }) => Promise<{ deduplicated: boolean; objectiveId: string } | null>;
  onRunDealAction: (
    dealId: string,
    action: AgencyActionName,
  ) => Promise<AgencyActionResult | null>;
  onProcessDealReply: (
    dealId: string,
    replyText: string,
  ) => Promise<AgencyActionResult | null>;
}

/**
 * Reusable crisp SVG character portrait used inside the Drawer header & 2D Roster.
 */
export function AgentPortraitSvg({
  presence,
  size = 52,
}: {
  presence: AgentOfficePresence;
  size?: number;
}) {
  const zone = getZoneForAgentId(presence.agent.id);
  const { visualState } = presence;
  const isLocked = visualState === 'PAUSED' || visualState === 'QUARANTINED';
  const isWorking = visualState === 'WORKING';
  const isApproval = visualState === 'AWAITING_APPROVAL';

  const ringColor = isApproval
    ? '#F59E0B'
    : isWorking
      ? '#22D3EE'
      : isLocked
        ? '#475569'
        : zone.accentHex;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {/* Status Halo Ring */}
      <circle
        cx="32"
        cy="32"
        r="29"
        fill="#080E1B"
        stroke={ringColor}
        strokeWidth={isApproval || isWorking ? '2.2' : '1.4'}
        strokeOpacity={isLocked ? 0.45 : 0.9}
        className={
          isApproval
            ? 'office-anim-approval'
            : isWorking
              ? 'office-anim-cyan'
              : undefined
        }
      />

      {/* Sculpted Droid Character Figure */}
      <g
        opacity={isLocked ? 0.48 : 1}
        className={
          isWorking
            ? 'office-anim-working'
            : visualState === 'IDLE'
              ? 'office-anim-idle'
              : undefined
        }
      >
        {/* Shoulders / Executive Armor Jacket */}
        <path
          d="M17 48C17 39.5 23.2 35 32 35C40.8 35 47 39.5 47 48V51H17V48Z"
          fill={zone.jacketHex}
          stroke={zone.accentHex}
          strokeWidth="1.25"
        />
        {/* Jacket Lapel Accent */}
        <path
          d="M27.5 36L32 43.5L36.5 36"
          stroke={zone.visorHex}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Rounded Sculpted Helmet */}
        <ellipse
          cx="32"
          cy="23.5"
          rx="9.5"
          ry="10.2"
          fill="#1B2538"
          stroke={zone.accentHex}
          strokeWidth="1.25"
        />
        {/* Glossy Curved Visor */}
        <path
          d="M25.5 22.2C27.5 20.8 36.5 20.8 38.5 22.2C38.8 24.4 37.8 26.2 32 26.5C26.2 26.2 25.2 24.4 25.5 22.2Z"
          fill={isLocked ? '#64748B' : zone.visorHex}
          fillOpacity={isLocked ? 0.6 : 0.92}
        />
        {/* Desk Bar */}
        <rect x="13" y="49" width="38" height="4" rx="2" fill="#27344A" />
      </g>

      {/* Lock/Shield Overlay for Quarantined / Paused */}
      {isLocked && (
        <g transform="translate(42, 41)">
          <circle
            cx="8"
            cy="8"
            r="8"
            fill={visualState === 'QUARANTINED' ? '#881337' : '#1E293B'}
            stroke={visualState === 'QUARANTINED' ? '#FB7185' : '#64748B'}
            strokeWidth="1.2"
          />
          <rect x="5" y="7.5" width="6" height="4.5" rx="1" fill="#E2E8F0" />
          <path
            d="M6.2 7.5V6.2C6.2 5.2 7 4.5 8 4.5C9 4.5 9.8 5.2 9.8 6.2V7.5"
            stroke="#E2E8F0"
            strokeWidth="1.1"
          />
        </g>
      )}
    </svg>
  );
}

export function AgentDeskDrawer({
  presence,
  state,
  busy,
  onClose,
  onLocateIn3D,
  onSetAgentStatus,
  onRollbackPrompt,
  onDecideApproval,
  onSubmitObjective,
  onRunDealAction,
  onProcessDealReply,
}: AgentDeskDrawerProps) {
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [drawerTab, setDrawerTab] = useState<'logs' | 'prompts'>('logs');
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!presence) return;
    setFeedback(null);
    setQuickTaskTitle('');
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [presence, onClose]);

  const metrics = useMemo(
    () => (presence ? computeAgentDeskMetrics(presence.agent.id, state) : null),
    [presence, state],
  );

  if (!presence || !metrics) return null;

  const { agent } = presence;
  const zone = getZoneForAgentId(agent.id);

  const currentTaskTitle =
    presence.activeTask?.title ??
    (presence.pendingDeal
      ? `${presence.pendingDeal.clientName} · ${presence.pendingDeal.status.replace(/_/g, ' ')}`
      : null);

  async function handleAssignQuickTask(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = quickTaskTitle.trim();
    if (!cleaned) return;
    const res = await onSubmitObjective({
      title: `${presence!.shortName}: ${cleaned}`,
      description: `Direct 1-click task assigned from Virtual Office desk to ${agent.name} (${agent.department}): ${cleaned}`,
      priority: 'HIGH',
    });
    if (res) {
      setQuickTaskTitle('');
      setFeedback(`Assigned objective ${res.objectiveId} via ${presence!.shortName}.`);
    }
  }

  async function handleDealAction(dealId: string, action: AgencyActionName) {
    const res = await onRunDealAction(dealId, action);
    if (res) setFeedback(res.message);
  }

  async function handleSimulateReply(dealId: string, replyText: string) {
    const res = await onProcessDealReply(dealId, replyText);
    if (res) setFeedback(res.message);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-end bg-black/75 sm:items-stretch"
      role="dialog"
      aria-modal="true"
      aria-label={`${agent.name} Agent Detail Panel`}
      data-testid="agent-detail-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="office-drawer-enter flex max-h-[86dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-slate-700/85 bg-[#080E1B] text-slate-100 shadow-2xl pb-safe sm:h-full sm:max-h-none sm:w-[448px] sm:rounded-none sm:border-l sm:border-t-0">
        {/* Zone Accent Hairline */}
        <div
          className="h-[2px] w-full shrink-0"
          style={{ backgroundColor: zone.accentHex }}
          aria-hidden="true"
        />

        {/* Top Mobile Drag Handle */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
          <div className="h-1.5 w-11 rounded-full bg-slate-700" />
        </div>

        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800/90 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <AgentPortraitSvg presence={presence} size={56} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-display text-base font-bold text-slate-100">
                  {agent.name}
                </h2>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-400">{agent.title}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <AgentStatusIndicator visualState={presence.visualState} />
                <span
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: zone.accentHex }}
                    aria-hidden="true"
                  />
                  <span>{zone.name}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onLocateIn3D && (
              <button
                type="button"
                onClick={() => onLocateIn3D(agent.id)}
                aria-label={`Focus 3D camera on ${agent.name}`}
                title="Focus camera on desk"
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700/85 bg-[#0D1526] text-sky-300 transition-colors hover:border-sky-500/60 hover:bg-sky-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <Crosshair className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close agent detail panel"
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700/85 bg-[#0D1526] text-slate-300 transition-colors hover:border-slate-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Drawer Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Current Task / Live Assignment Card */}
          <div className="rounded-xl border border-slate-800/90 bg-[#0D1526] p-3.5">
            <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Briefcase className="h-3.5 w-3.5 text-sky-400" />
                Current Task
              </span>
              <span className="font-mono text-slate-500">
                {agent.department} · v{agent.activePromptVersion}
              </span>
            </div>
            <p className="mt-1.5 text-xs font-medium leading-relaxed text-slate-100">
              {currentTaskTitle ??
                (presence.visualState === 'PAUSED'
                  ? 'Agent paused by Owner — ready to resume on command.'
                  : presence.visualState === 'QUARANTINED'
                    ? 'Agent quarantined under ASI03 lock — review audit logs before re-enabling.'
                    : 'No active task assigned — Standing by at desk.')}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 border-t border-slate-800/80 pt-2 text-[11px] text-slate-400">
              <span>
                Manager:{' '}
                <strong className="font-medium text-slate-200">
                  {metrics.managerName}
                </strong>
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="font-mono tabular-nums text-slate-300">
                {metrics.toolCount} RBAC tools
              </span>
            </div>
          </div>

          {/* Action Feedback Banner */}
          {feedback && (
            <div className="rounded-xl border border-sky-500/35 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-200">
              {feedback}
            </div>
          )}

          {/* Real SQLite Performance Metrics */}
          <div className="grid grid-cols-4 gap-2 rounded-xl border border-slate-800/90 bg-[#0D1526] p-3">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">
                Tasks
              </div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-100">
                {metrics.totalTasks}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">
                Verified
              </div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-emerald-400">
                {metrics.verifiedTasks}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">
                Active
              </div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-cyan-400">
                {metrics.inProgressTasks}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500">
                Tokens
              </div>
              <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-200">
                {metrics.tokensBurned.toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          {/* Pending 1-Click Approval Gate (ASI09 Ticket or Agency Deal Gate) */}
          {(metrics.pendingApprovals.length > 0 || presence.pendingDeal) && (
            <section className="space-y-2.5 rounded-xl border border-amber-500/35 bg-amber-950/20 p-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                  Pending 1-Click Owner Gate
                </h3>
                <span className="font-mono text-[11px] text-amber-400">
                  ASI09 / Deal Gate
                </span>
              </div>

              {metrics.pendingApprovals.map((ticket) => (
                <div
                  key={ticket.id}
                  className="space-y-2 rounded-lg border border-slate-800 bg-[#0B111D] p-3"
                >
                  <div className="text-xs font-semibold text-slate-100">
                    {ticket.riskCategory} · {ticket.targetResource}
                  </div>
                  <p className="text-xs text-slate-300">{ticket.agentSummary}</p>
                  <pre className="overflow-x-auto rounded border border-slate-800 bg-[#080C14] p-2 font-mono text-[10px] text-amber-200">
                    {ticket.rawActionPreview}
                  </pre>
                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await onDecideApproval(
                          ticket.id,
                          'APPROVED',
                          'Approved via Virtual Office 1-Click Drawer',
                        );
                        setFeedback(`Approved ticket ${ticket.id}.`);
                      }}
                      className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve Ticket
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await onDecideApproval(
                          ticket.id,
                          'REJECTED',
                          'Rejected via Virtual Office Drawer',
                        );
                        setFeedback(`Rejected ticket ${ticket.id}.`);
                      }}
                      className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                </div>
              ))}

              {presence.pendingDeal && (
                <div className="space-y-2 rounded-lg border border-slate-800 bg-[#0B111D] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-slate-100">
                      {presence.pendingDeal.clientName}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-emerald-400">
                      ₹{presence.pendingDeal.amountInr.toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-400">
                    {presence.pendingDeal.dealId} ·{' '}
                    {presence.pendingDeal.status.replace(/_/g, ' ')}
                  </div>
                  {presence.pendingDealAction && presence.pendingDealActionLabel ? (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleDealAction(
                            presence.pendingDeal!.dealId,
                            presence.pendingDealAction!,
                          )
                        }
                        className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {presence.pendingDealActionLabel}
                      </button>
                      {presence.pendingDealAction !== 'pay_confirm' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleDealAction(
                              presence.pendingDeal!.dealId,
                              'lead_reject',
                            )
                          }
                          className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          Reject
                        </button>
                      )}
                    </div>
                  ) : presence.pendingDeal.status === 'OUTREACH_SENT' ? (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleSimulateReply(
                            presence.pendingDeal!.dealId,
                            'Yes, sounds good — let us proceed with the mobile booking portal build.',
                          )
                        }
                        className="inline-flex min-h-[38px] flex-1 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                      >
                        Log Client “Yes” Reply
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleSimulateReply(
                            presence.pendingDeal!.dealId,
                            'Not sure right now, budget is tight — can you send a sample?',
                          )
                        }
                        className="inline-flex min-h-[38px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                      >
                        Soft Objection
                      </button>
                    </div>
                  ) : null}
                  {/* 1-Click WhatsApp Outreach Link */}
                  {(() => {
                    const waText = `Hi ${presence.pendingDeal.contactName || 'there'}, quick note regarding ${presence.pendingDeal.clientName} — we prepared a lightweight ${presence.pendingDeal.niche} preview for you.`;
                    const phoneMatch = `${presence.pendingDeal.requirementsText || ''} ${presence.pendingDeal.outreachBody || ''}`.match(
                      /(?:\+?\d[\d\s-]{7,16}\d)/,
                    );
                    const waUrl =
                      buildWaMeLink(phoneMatch?.[0], waText) ||
                      `https://wa.me/?text=${encodeURIComponent(waText)}`;
                    return (
                      <div className="pt-1">
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span>Send on WhatsApp (1-Click)</span>
                        </a>
                      </div>
                    );
                  })()}
                </div>
              )}
            </section>
          )}

          {/* 1-Click Assign Quick Task */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Assign Quick Task
            </h3>
            <form onSubmit={handleAssignQuickTask} className="flex gap-2">
              <input
                type="text"
                value={quickTaskTitle}
                onChange={(e) => setQuickTaskTitle(e.target.value)}
                placeholder={`Give ${presence.shortName} a quick directive...`}
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-700/85 bg-[#0D1526] px-3.5 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              />
              <button
                type="submit"
                disabled={busy || !quickTaskTitle.trim()}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-500 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <Send className="h-3.5 w-3.5" />
                Assign
              </button>
            </form>
          </section>

          {/* 1-Click Status Controls (Pause / Activate / Quarantine) */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Agent Status Control
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {agent.status === 'ACTIVE' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    await onSetAgentStatus(agent.id, 'PAUSED');
                    setFeedback(`${presence.shortName} paused.`);
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-700/85 bg-[#0D1526] px-3 py-2 text-xs font-semibold text-slate-200 transition-colors hover:border-amber-500/50 hover:text-amber-300 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                  <Pause className="h-3.5 w-3.5" />
                  Pause Agent
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    await onSetAgentStatus(agent.id, 'ACTIVE');
                    setFeedback(`${presence.shortName} activated.`);
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
                >
                  <Play className="h-3.5 w-3.5" />
                  Activate Agent
                </button>
              )}

              <button
                type="button"
                disabled={busy || agent.status === 'QUARANTINED'}
                onClick={async () => {
                  await onSetAgentStatus(agent.id, 'QUARANTINED');
                  setFeedback(`${presence.shortName} quarantined (ASI03 lock).`);
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                {agent.status === 'QUARANTINED' ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5" />
                )}
                {agent.status === 'QUARANTINED' ? 'Quarantined' : 'Quarantine'}
              </button>
            </div>
          </section>

          {/* Inspector Sub-Tabs: Memory & Audit Logs vs Prompt Version History */}
          <section className="space-y-3">
            <div className="flex border-b border-slate-800">
              <button
                type="button"
                onClick={() => setDrawerTab('logs')}
                className={`inline-flex min-h-[44px] items-center gap-1.5 border-b-2 px-3 text-xs font-semibold ${
                  drawerTab === 'logs'
                    ? 'border-sky-400 text-sky-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Terminal className="h-3.5 w-3.5" />
                Memory & Audit ({metrics.recentMemory.length + metrics.recentAudits.length})
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('prompts')}
                className={`inline-flex min-h-[44px] items-center gap-1.5 border-b-2 px-3 text-xs font-semibold ${
                  drawerTab === 'prompts'
                    ? 'border-sky-400 text-sky-300'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <History className="h-3.5 w-3.5" />
                Prompts ({metrics.promptVersions.length})
              </button>
            </div>

            {drawerTab === 'logs' ? (
              <div className="space-y-3">
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Recent Memory Entries
                  </div>
                  {metrics.recentMemory.length === 0 ? (
                    <p className="rounded-lg border border-slate-800/80 bg-[#0F1624] px-3 py-2.5 text-xs text-slate-500">
                      No scoped memory records written by {presence.shortName} yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {metrics.recentMemory.map((m) => (
                        <div
                          key={m.id}
                          className="rounded-lg border border-slate-800 bg-[#0F1624] px-3 py-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-slate-500">
                            <span className="truncate">{m.namespace}</span>
                            <span className="shrink-0">{m.createdAt.slice(11, 19)}</span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-slate-300">{m.content}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Recent Hash-Chained Audit Logs
                  </div>
                  {metrics.recentAudits.length === 0 ? (
                    <p className="rounded-lg border border-slate-800/80 bg-[#0F1624] px-3 py-2.5 text-xs text-slate-500">
                      No direct audit rows logged for {presence.shortName} yet.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {metrics.recentAudits.map((entry) => (
                        <div
                          key={entry.seq}
                          className="rounded-lg border border-slate-800 bg-[#0F1624] px-3 py-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                            <span className="font-semibold text-sky-400">
                              #{entry.seq} · {entry.eventType}
                            </span>
                            <span
                              className={
                                entry.outcome === 'DENY'
                                  ? 'text-rose-400'
                                  : entry.outcome === 'PAUSED'
                                    ? 'text-amber-400'
                                    : 'text-emerald-400'
                              }
                            >
                              {entry.outcome}
                            </span>
                          </div>
                          <p className="mt-1 text-slate-300">{entry.details}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {metrics.promptVersions.length === 0 ? (
                  <p className="rounded-lg border border-slate-800/80 bg-[#0F1624] px-3 py-2.5 text-xs text-slate-500">
                    Active system prompt v{agent.activePromptVersion} is baseline-signed.
                  </p>
                ) : (
                  metrics.promptVersions.map((pv) => {
                    const isCurrent = pv.version === agent.activePromptVersion;
                    return (
                      <div
                        key={pv.id}
                        className="rounded-lg border border-slate-800 bg-[#0F1624] p-3 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-slate-200">
                            v{pv.version}{' '}
                            {isCurrent && (
                              <span className="font-sans font-medium text-emerald-400">
                                · Active
                              </span>
                            )}
                          </span>
                          {!isCurrent && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                await onRollbackPrompt(agent.id, pv.version);
                                setFeedback(
                                  `Rolled back ${presence.shortName} to prompt v${pv.version}.`,
                                );
                              }}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Rollback
                            </button>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-slate-400">
                          {pv.label} · {pv.authoredBy}
                        </p>
                        <p className="mt-1.5 line-clamp-3 font-mono text-[11px] text-slate-300">
                          {pv.systemPrompt}
                        </p>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
