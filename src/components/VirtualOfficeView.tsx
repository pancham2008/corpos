import React, { Suspense, useMemo, useState } from 'react';
import {
  ArrowRight,
  Box,
  CheckCircle2,
  Map as MapIcon,
  Maximize2,
  Rocket,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AgencyActionName,
  AgencyActionResult,
  AgentStatus,
  ObjectiveSpec,
  PersistedCorpState,
} from '../core/types.ts';
import type { DiscoverAgencyLeadInput } from '../business/agencyPipeline.ts';
import {
  buildVirtualOfficePresences,
  deriveActiveSequenceFlow,
  filterOfficeAgents,
  getZoneForAgentId,
  OFFICE_FILTER_OPTIONS,
  OFFICE_ZONES,
  type AgentOfficePresence,
  type OfficeFilterId,
} from '../core/virtualOffice.ts';
import { AgentDeskDrawer, AgentPortraitSvg } from './AgentDeskDrawer.tsx';
import {
  LazyVirtualOffice3D,
  VirtualOffice3DBoundary,
} from './office3d/VirtualOffice3DLoader.tsx';

interface VirtualOfficeViewProps {
  state: PersistedCorpState;
  busy: boolean;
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
  onDiscoverAgencyDeal: (
    input: DiscoverAgencyLeadInput,
  ) => Promise<AgencyActionResult | null>;
  onRunAgencyDealAction: (
    dealId: string,
    action: AgencyActionName,
  ) => Promise<AgencyActionResult | null>;
  onProcessAgencyClientReply: (
    dealId: string,
    replyText: string,
  ) => Promise<AgencyActionResult | null>;
  onLaunchFullScreen3D?: () => void;
}

/**
 * Custom SVG workstation & animated character body rendered at (deskCoords.x, deskCoords.y)
 * inside the 1200x820 architectural floorplan.
 */
function FloorplanAgentFigure({
  presence,
  dimmed,
  selected,
  onSelect,
}: {
  presence: AgentOfficePresence;
  dimmed: boolean;
  selected: boolean;
  onSelect: (agentId: string) => void;
}) {
  const zone = getZoneForAgentId(presence.agent.id);
  const { x, y } = presence.deskCoords;
  const { visualState, bubbleText, shortName, roleTag } = presence;

  const isWorking = visualState === 'WORKING';
  const isApproval = visualState === 'AWAITING_APPROVAL';
  const isLocked = visualState === 'PAUSED' || visualState === 'QUARANTINED';

  const haloStroke = isApproval
    ? '#F59E0B'
    : isWorking
      ? '#22D3EE'
      : selected
        ? '#38BDF8'
        : isLocked
          ? '#475569'
          : zone.accentHex;

  const bubbleFill = isApproval ? '#451A03' : '#083344';
  const bubbleStroke = isApproval ? '#F59E0B' : '#22D3EE';
  const bubbleTextFill = isApproval ? '#FDE68A' : '#A5F3FC';

  return (
    <g
      transform={`translate(${x}, ${y})`}
      opacity={dimmed ? 0.18 : 1}
      role="button"
      tabIndex={0}
      aria-label={`${presence.agent.name} — ${visualState.replace(/_/g, ' ')}. Click for 1-Click Control Drawer.`}
      onClick={() => onSelect(presence.agent.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(presence.agent.id);
        }
      }}
      className="cursor-pointer focus:outline-none"
    >
      {/* Invisible generous click/tap hit target */}
      <rect x="-56" y="-38" width="112" height="76" rx="10" fill="transparent" />

      {/* Selection outline */}
      {selected && (
        <rect
          x="-54"
          y="-34"
          width="108"
          height="68"
          rx="10"
          fill="#0EA5E9"
          fillOpacity="0.08"
          stroke="#38BDF8"
          strokeWidth="1.4"
          strokeDasharray="4 3"
        />
      )}

      {/* Status Halo under Desk/Character */}
      <ellipse
        cx="0"
        cy="8"
        rx="30"
        ry="12"
        fill="none"
        stroke={haloStroke}
        strokeWidth={isApproval || isWorking ? '2' : '1'}
        strokeOpacity={isApproval || isWorking ? 0.9 : 0.35}
        className={
          isApproval
            ? 'office-anim-approval'
            : isWorking
              ? 'office-anim-cyan'
              : undefined
        }
      />

      {/* Animated Character Body + Workstation */}
      <g
        opacity={isLocked ? 0.45 : 1}
        className={
          isWorking
            ? 'office-anim-working'
            : visualState === 'IDLE'
              ? 'office-anim-idle'
              : undefined
        }
      >
        {/* Chair Backrest */}
        <rect
          x="-11"
          y="-22"
          width="22"
          height="18"
          rx="5"
          fill="#0F172A"
          stroke="#334155"
          strokeWidth="1"
        />

        {/* Character Torso / Department-Colored Jacket */}
        <path
          d="M-15 6 C-15 -3 -9 -7 0 -7 C9 -7 15 -3 15 6 Z"
          fill={zone.jacketHex}
          stroke={zone.accentHex}
          strokeWidth="1.2"
        />
        {/* Jacket Collar */}
        <path
          d="M-4 -6 L0 -1 L4 -6"
          stroke={zone.visorHex}
          strokeWidth="1.2"
          fill="none"
          strokeLinecap="round"
        />

        {/* Character Head */}
        <rect
          x="-9"
          y="-23"
          width="18"
          height="15"
          rx="6"
          fill="#1E293B"
          stroke={zone.accentHex}
          strokeWidth="1.2"
        />
        {/* Visor */}
        <rect
          x="-6"
          y="-18"
          width="12"
          height="4"
          rx="2"
          fill={isLocked ? '#64748B' : zone.visorHex}
        />

        {/* Desk Surface */}
        <rect
          x="-32"
          y="4"
          width="64"
          height="10"
          rx="3"
          fill="#172033"
          stroke="#334155"
          strokeWidth="1"
        />

        {/* Workstation Monitor */}
        <rect
          x="-14"
          y="-3"
          width="28"
          height="9"
          rx="2"
          fill="#090D16"
          stroke={isWorking ? '#22D3EE' : '#475569'}
          strokeWidth="1"
        />
        {/* Monitor Screen Glow when WORKING */}
        <rect
          x="-11"
          y="-1"
          width="22"
          height="5"
          rx="1"
          fill={
            isWorking
              ? '#22D3EE'
              : isApproval
                ? '#F59E0B'
                : isLocked
                  ? '#334155'
                  : zone.accentHex
          }
          fillOpacity={isWorking ? 0.85 : isApproval ? 0.75 : 0.28}
          className={isWorking ? 'office-anim-cyan' : undefined}
        />

        {/* Status Indicator Dot on Desk Right */}
        <circle
          cx="24"
          cy="9"
          r="2.6"
          fill={
            isApproval
              ? '#F59E0B'
              : isWorking
                ? '#22D3EE'
                : visualState === 'QUARANTINED'
                  ? '#F43F5E'
                  : visualState === 'PAUSED'
                    ? '#64748B'
                    : '#10B981'
          }
        />
      </g>

      {/* Shield / Lock Overlay when Paused or Quarantined */}
      {isLocked && (
        <g transform="translate(15, -24)">
          <circle
            cx="7"
            cy="7"
            r="7"
            fill={visualState === 'QUARANTINED' ? '#881337' : '#1E293B'}
            stroke={visualState === 'QUARANTINED' ? '#FB7185' : '#64748B'}
            strokeWidth="1.2"
          />
          <rect x="4.5" y="6.8" width="5" height="3.8" rx="0.8" fill="#E2E8F0" />
          <path
            d="M5.6 6.8V5.6C5.6 4.8 6.2 4.2 7 4.2C7.8 4.2 8.4 4.8 8.4 5.6V6.8"
            stroke="#E2E8F0"
            strokeWidth="1"
            fill="none"
          />
        </g>
      )}

      {/* Unique Name + Role Tag below Desk */}
      <text
        x="0"
        y="25"
        textAnchor="middle"
        fill="#F1F5F9"
        fontSize="10.5"
        fontWeight="700"
        fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
      >
        {shortName}
      </text>
      <text
        x="0"
        y="35"
        textAnchor="middle"
        fill="#94A3B8"
        fontSize="8.5"
        fontWeight="500"
        fontFamily="JetBrains Mono, monospace"
      >
        {roleTag}
      </text>

      {/* Live Speech Bubble (STRICTLY rendered only when real WORKING or AWAITING_APPROVAL) */}
      {bubbleText && !dimmed && (
        <g transform="translate(0, -42)">
          <rect
            x="-58"
            y="-10"
            width="116"
            height="19"
            rx="6"
            fill={bubbleFill}
            stroke={bubbleStroke}
            strokeWidth="1.2"
          />
          <polygon points="-4,9 4,9 0,14" fill={bubbleStroke} />
          <text
            x="0"
            y="2.5"
            textAnchor="middle"
            fill={bubbleTextFill}
            fontSize="8.5"
            fontWeight="700"
            fontFamily="DM Sans, system-ui, sans-serif"
          >
            {bubbleText.length > 20 ? `${bubbleText.slice(0, 19)}…` : bubbleText}
          </text>
        </g>
      )}
    </g>
  );
}

export function VirtualOfficeView({
  state,
  busy,
  onSetAgentStatus,
  onRollbackPrompt,
  onDecideApproval,
  onSubmitObjective,
  onDiscoverAgencyDeal,
  onRunAgencyDealAction,
  onProcessAgencyClientReply,
  onLaunchFullScreen3D,
}: VirtualOfficeViewProps) {
  const [activeFilter, setActiveFilter] = useState<OfficeFilterId>('all');
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [zoomed, setZoomed] = useState(false);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [bannerNote, setBannerNote] = useState<string | null>(null);

  const presences = useMemo(() => buildVirtualOfficePresences(state), [state]);
  const filteredPresences = useMemo(
    () => filterOfficeAgents(presences, activeFilter),
    [presences, activeFilter],
  );
  const visibleIds = useMemo(
    () => new Set(filteredPresences.map((p) => p.agent.id)),
    [filteredPresences],
  );
  const sequenceFlow = useMemo(
    () => deriveActiveSequenceFlow(state, presences),
    [state, presences],
  );

  const selectedPresence = useMemo(
    () =>
      selectedAgentId
        ? presences.find((p) => p.agent.id === selectedAgentId) ?? null
        : null,
    [presences, selectedAgentId],
  );

  const counts = useMemo(() => {
    const working = presences.filter((p) => p.visualState === 'WORKING').length;
    const awaiting = presences.filter(
      (p) => p.visualState === 'AWAITING_APPROVAL',
    ).length;
    const active = filterOfficeAgents(presences, 'active').length;
    const sales = filterOfficeAgents(presences, 'sales_floor').length;
    const eng = filterOfficeAgents(presences, 'engineering_lab').length;
    return { working, awaiting, active, sales, eng };
  }, [presences]);

  const activeDeal = useMemo(
    () =>
      sequenceFlow.dealId
        ? state.agencyDeals.find((d) => d.dealId === sequenceFlow.dealId) ?? null
        : null,
    [sequenceFlow.dealId, state.agencyDeals],
  );

  function countForFilter(id: OfficeFilterId): number {
    switch (id) {
      case 'all':
        return presences.length;
      case 'active':
        return counts.active;
      case 'needs_approval':
        return counts.awaiting;
      case 'sales_floor':
        return counts.sales;
      case 'engineering_lab':
        return counts.eng;
    }
  }

  async function handleLaunchSampleDeal() {
    const res = await onDiscoverAgencyDeal({
      niche: 'Dental & Medical Clinics',
      clientName: 'Arogya Dental Care',
      contactName: 'Dr. Kavita Sharma',
      contactEmail: 'dr.kavita@arogyadental.example.com',
      amountInr: 18500,
    });
    if (res) {
      setBannerNote(res.message);
    }
  }

  async function handleFlowNextAction() {
    if (!sequenceFlow.nextOwnerAction) return;
    const res = await onRunAgencyDealAction(
      sequenceFlow.nextOwnerAction.dealId,
      sequenceFlow.nextOwnerAction.action,
    );
    if (res) setBannerNote(res.message);
  }

  async function handleSimulateClientInterested() {
    if (!activeDeal) return;
    const res = await onProcessAgencyClientReply(
      activeDeal.dealId,
      'Yes, sounds good — let us proceed with the clinic booking site.',
    );
    if (res) setBannerNote(res.message);
  }

  return (
    <div className="space-y-4">
      {/* Compact Header & Filter Strip */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#0F1624] p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-slate-100">
              Virtual AI Company Office
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {presences.length} agents across 6 zones ·{' '}
              <span className="font-mono tabular-nums text-cyan-400">
                {counts.working} working
              </span>{' '}
              ·{' '}
              <span className="font-mono tabular-nums text-amber-400">
                {counts.awaiting} awaiting 1-click
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Launch Sample Deal to watch pipeline flow live */}
            <button
              type="button"
              disabled={busy}
              onClick={handleLaunchSampleDeal}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
            >
              <Rocket className="h-3.5 w-3.5" />
              <span>{activeDeal ? 'New Deal' : 'Launch Sample Deal'}</span>
            </button>

            {/* Prominent 1-Click Segmented Toggle: 2D Floorplan | 3D Office */}
            <div
              role="group"
              aria-label="Office view mode"
              className="inline-flex rounded-lg border border-slate-700 bg-[#090D16] p-0.5"
            >
              <button
                type="button"
                aria-pressed={viewMode === '2d'}
                onClick={() => setViewMode('2d')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                  viewMode === '2d'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <MapIcon className="h-3.5 w-3.5" />
                <span>2D Floorplan</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === '3d'}
                onClick={() => setViewMode('3d')}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-md px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
                  viewMode === '3d'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Box className="h-3.5 w-3.5" />
                <span>3D Office</span>
              </button>
            </div>

            {onLaunchFullScreen3D && (
              <button
                type="button"
                onClick={onLaunchFullScreen3D}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 whitespace-nowrap"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>Full-Screen 3D</span>
              </button>
            )}

            {viewMode === '2d' && (
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                aria-label={zoomed ? 'Fit floorplan to screen' : 'Zoom in floorplan'}
                className="hidden min-h-[38px] items-center gap-1 rounded-lg border border-slate-700 bg-[#090D16] px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 lg:inline-flex"
              >
                {zoomed ? (
                  <>
                    <ZoomOut className="h-3.5 w-3.5" />
                    <span>Fit</span>
                  </>
                ) : (
                  <>
                    <ZoomIn className="h-3.5 w-3.5" />
                    <span>Zoom</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Mobile-First Filter Buttons */}
        <div
          role="group"
          aria-label="Filter agents on virtual office floor"
          className="flex flex-wrap items-center gap-1.5"
        >
          {OFFICE_FILTER_OPTIONS.map((opt) => {
            const isSelected = activeFilter === opt.id;
            const count = countForFilter(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setActiveFilter(opt.id)}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  isSelected
                    ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                    : 'border-slate-800 bg-[#0B111D] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <span>{opt.label}</span>
                {opt.id !== 'all' && (
                  <span className="font-mono text-[11px] tabular-nums opacity-75">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Feedback Note */}
      {bannerNote && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-sky-500/30 bg-sky-950/30 px-3.5 py-2.5 text-xs text-sky-200">
          <span>{bannerNote}</span>
          <button
            type="button"
            onClick={() => setBannerNote(null)}
            className="shrink-0 font-semibold text-sky-300 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Live Sequence Flow Visualizer Strip (when Deal or Objective is Active) */}
      {sequenceFlow.kind !== 'idle' && (
        <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-100">
                Live Sequence Flow · {sequenceFlow.title}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                {sequenceFlow.subtitle}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {sequenceFlow.nextOwnerAction && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleFlowNextAction}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{sequenceFlow.nextOwnerAction.label}</span>
                </button>
              )}
              {activeDeal?.status === 'OUTREACH_SENT' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSimulateClientInterested}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <span>Log Client “Interested” Reply</span>
                </button>
              )}
            </div>
          </div>

          {/* Step Chain */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
            {sequenceFlow.nodes.map((node, idx) => (
              <React.Fragment key={node.id}>
                <button
                  type="button"
                  onClick={() => setSelectedAgentId(node.agentId)}
                  className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-md border px-2.5 py-1 font-medium ${
                    node.status === 'completed'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : node.status === 'active'
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                        : node.status === 'blocked'
                          ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                          : 'border-slate-800 bg-[#0B111D] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <span>{node.label}</span>
                </button>
                {idx < sequenceFlow.nodes.length - 1 && (
                  <ArrowRight
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 text-slate-600"
                  />
                )}
              </React.Fragment>
            ))}
          </div>
        </div>
      )}

      {/* Main 2D Floorplan (Responsive Zero-Overflow Mobile + Desktop SVG) OR 3D Isometric Office */}
      {viewMode === '3d' ? (
        <VirtualOffice3DBoundary onFallbackTo2D={() => setViewMode('2d')}>
          <Suspense
            fallback={
              <div className="flex h-[460px] w-full flex-col items-center justify-center gap-2 rounded-xl border border-slate-800 bg-[#070b14] p-6 text-center sm:h-[540px]">
                <Box className="h-7 w-7 text-sky-400" />
                <div className="text-sm font-semibold text-slate-100">
                  Loading 3D Isometric Virtual Office...
                </div>
                <p className="text-xs text-slate-400">
                  Building {presences.length} procedural desks, 6 zones, and the Central Holographic War Room
                </p>
              </div>
            }
          >
            <LazyVirtualOffice3D
              state={state}
              presences={presences}
              visibleAgentIds={visibleIds}
              selectedAgentId={selectedAgentId}
              onSelectAgent={setSelectedAgentId}
              onFallbackTo2D={() => setViewMode('2d')}
            />
          </Suspense>
        </VirtualOffice3DBoundary>
      ) : (
        <div className="w-full overflow-x-hidden">
          {/* Mobile & Tablet (< lg): Responsive Zero-Overflow 2-Column Compact Zone Floorplan */}
          <div className="space-y-3.5 lg:hidden" data-testid="mobile-2d-floorplan">
            {OFFICE_ZONES.map((zone) => {
              const zoneAgents = filteredPresences.filter(
                (p) => p.zoneId === zone.id,
              );
              if (zoneAgents.length === 0) return null;
              const liveCount = zoneAgents.filter(
                (p) =>
                  p.visualState === 'WORKING' ||
                  p.visualState === 'AWAITING_APPROVAL',
              ).length;

              return (
                <section
                  key={zone.id}
                  className="w-full overflow-hidden rounded-xl border border-slate-800 bg-[#0D1422]"
                >
                  <div
                    className="h-[2px] w-full"
                    style={{ backgroundColor: zone.accentHex }}
                    aria-hidden="true"
                  />
                  <div className="p-3">
                    <div className="mb-2.5 flex items-baseline justify-between gap-2 border-b border-slate-800/80 pb-2">
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-xs font-bold text-slate-100">
                          {zone.name}
                        </h3>
                        <p className="truncate text-[11px] text-slate-400">
                          {zone.subtitle}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-slate-400">
                        {zoneAgents.length} desks
                        {liveCount > 0 ? ` · ${liveCount} live` : ''}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {zoneAgents.map((presence) => {
                        const isApproval =
                          presence.visualState === 'AWAITING_APPROVAL';
                        const isWorking = presence.visualState === 'WORKING';
                        const isSelected = selectedAgentId === presence.agent.id;
                        return (
                          <button
                            key={presence.agent.id}
                            type="button"
                            onClick={() => setSelectedAgentId(presence.agent.id)}
                            className={`flex min-h-[68px] min-w-0 items-center gap-2 rounded-lg border p-2 text-left transition-colors ${
                              isSelected
                                ? 'border-sky-400 bg-sky-950/35'
                                : isApproval
                                  ? 'border-amber-500/50 bg-amber-950/20'
                                  : isWorking
                                    ? 'border-cyan-500/50 bg-cyan-950/20'
                                    : 'border-slate-800 bg-[#090D16] hover:border-slate-600'
                            }`}
                          >
                            <AgentPortraitSvg presence={presence} size={36} />
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-bold text-slate-100">
                                {presence.shortName}
                              </div>
                              <div className="truncate font-mono text-[10px] text-slate-400">
                                {presence.roleTag}
                              </div>
                              <div
                                className={`mt-0.5 truncate text-[10px] font-medium ${
                                  isApproval
                                    ? 'text-amber-300'
                                    : isWorking
                                      ? 'text-cyan-300'
                                      : presence.visualState === 'QUARANTINED'
                                        ? 'text-rose-400'
                                        : presence.visualState === 'PAUSED'
                                          ? 'text-slate-500'
                                          : 'text-emerald-400'
                                }`}
                              >
                                {presence.bubbleText ??
                                  (presence.visualState === 'IDLE'
                                    ? 'Standby'
                                    : presence.visualState)}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>
              );
            })}

            {filteredPresences.length === 0 && (
              <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 text-center text-xs text-slate-400">
                No agents currently match the “
                {OFFICE_FILTER_OPTIONS.find((o) => o.id === activeFilter)?.label}”
                filter.
              </div>
            )}
          </div>

          {/* Desktop (>= lg): Full 1200x820 Architectural Blueprint SVG Floorplan */}
          <div className="hidden overflow-x-auto rounded-xl border border-slate-800 bg-[#080C14] lg:block">
            <div className={zoomed ? 'min-w-[1160px] p-2' : 'w-full p-2'}>
              <svg
                viewBox="0 0 1200 820"
                className="block h-auto w-full select-none"
                role="img"
                aria-label={`CorpOS Interactive ${presences.length}-Agent Virtual Office Floorplan across 6 Departmental Zones`}
              >
                <defs>
                  {/* Architectural Blueprint Hairline Grid */}
                  <pattern
                    id="office-blueprint-grid"
                    width="32"
                    height="32"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M 32 0 L 0 0 0 32"
                      fill="none"
                      stroke="#131C2E"
                      strokeWidth="1"
                    />
                  </pattern>
                  <marker
                    id="seq-arrow-cyan"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#22D3EE" />
                  </marker>
                  <marker
                    id="seq-arrow-amber"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="#F59E0B" />
                  </marker>
                </defs>

                {/* Floor Background */}
                <rect width="1200" height="820" fill="#080C14" />
                <rect width="1200" height="820" fill="url(#office-blueprint-grid)" />

                {/* 6 Architectural Departmental Office Zones */}
                {OFFICE_ZONES.map((zone) => {
                  const { x, y, w, h } = zone.rect;
                  const zonePresences = presences.filter((p) => p.zoneId === zone.id);
                  const zoneWorking = zonePresences.filter(
                    (p) =>
                      p.visualState === 'WORKING' ||
                      p.visualState === 'AWAITING_APPROVAL',
                  ).length;

                  return (
                    <g key={zone.id}>
                      {/* Room Slab */}
                      <rect
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        rx="12"
                        fill="#0D1422"
                        fillOpacity="0.92"
                        stroke="#1E293B"
                        strokeWidth="1.5"
                      />
                      {/* Top Architectural Zone Accent Line */}
                      <line
                        x1={x + 12}
                        y1={y + 1}
                        x2={x + w - 12}
                        y2={y + 1}
                        stroke={zone.accentHex}
                        strokeWidth="2"
                        strokeOpacity="0.7"
                      />
                      {/* Room Header Bar */}
                      <line
                        x1={x}
                        y1={y + 42}
                        x2={x + w}
                        y2={y + 42}
                        stroke="#1E293B"
                        strokeWidth="1"
                      />
                      <text
                        x={x + 16}
                        y={y + 20}
                        fill="#F1F5F9"
                        fontSize="12.5"
                        fontWeight="700"
                        fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
                      >
                        {zone.name}
                      </text>
                      <text
                        x={x + 16}
                        y={y + 34}
                        fill="#64748B"
                        fontSize="9.5"
                        fontFamily="DM Sans, system-ui, sans-serif"
                      >
                        {zone.subtitle}
                      </text>
                      <text
                        x={x + w - 14}
                        y={y + 25}
                        textAnchor="end"
                        fill={zoneWorking > 0 ? zone.accentHex : '#64748B'}
                        fontSize="10"
                        fontWeight="600"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {zonePresences.length} DESKS
                        {zoneWorking > 0 ? ` · ${zoneWorking} LIVE` : ''}
                      </text>
                    </g>
                  );
                })}

                {/* Animated SVG Sequence Flow Connectors between Active Pipeline Agents */}
                {sequenceFlow.edges.length > 0 && (
                  <g aria-label="Live pipeline sequence connectors">
                    {sequenceFlow.edges.map((edge) => {
                      const midX = (edge.from.x + edge.to.x) / 2;
                      const midY = (edge.from.y + edge.to.y) / 2 - 28;
                      const d = `M ${edge.from.x} ${edge.from.y} Q ${midX} ${midY} ${edge.to.x} ${edge.to.y}`;
                      const strokeColor = edge.awaitingOwner
                        ? '#F59E0B'
                        : edge.active
                          ? '#22D3EE'
                          : '#334155';
                      return (
                        <path
                          key={edge.id}
                          d={d}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={edge.active || edge.awaitingOwner ? 2.4 : 1.2}
                          strokeOpacity={edge.active || edge.awaitingOwner ? 0.85 : 0.3}
                          markerEnd={
                            edge.awaitingOwner
                              ? 'url(#seq-arrow-amber)'
                              : edge.active
                                ? 'url(#seq-arrow-cyan)'
                                : undefined
                          }
                          className={
                            edge.active || edge.awaitingOwner
                              ? 'office-anim-flow'
                              : undefined
                          }
                        />
                      );
                    })}
                  </g>
                )}

                {/* All Animated SVG Agent Characters */}
                {presences.map((presence) => (
                  <FloorplanAgentFigure
                    key={presence.agent.id}
                    presence={presence}
                    dimmed={!visibleIds.has(presence.agent.id)}
                    selected={selectedAgentId === presence.agent.id}
                    onSelect={setSelectedAgentId}
                  />
                ))}
              </svg>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 px-4 py-2.5 text-[11px] text-slate-400">
              <span>
                Tap any agent character to open their 1-Click Control Drawer.
              </span>
              <span className="font-mono text-slate-500">
                Cyan = Working · Amber = Needs 1-Click · Emerald = Standby · Shield = Locked
              </span>
            </div>
          </div>
        </div>
      )}

      {/* 1-Click Agent Desk & Deal Control Drawer */}
      <AgentDeskDrawer
        presence={selectedPresence}
        state={state}
        busy={busy}
        onClose={() => setSelectedAgentId(null)}
        onSetAgentStatus={onSetAgentStatus}
        onRollbackPrompt={onRollbackPrompt}
        onDecideApproval={onDecideApproval}
        onSubmitObjective={onSubmitObjective}
        onRunDealAction={onRunAgencyDealAction}
        onProcessDealReply={onProcessAgencyClientReply}
      />
    </div>
  );
}
