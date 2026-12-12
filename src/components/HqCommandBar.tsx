import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  CheckCircle2,
  CheckSquare,
  LayoutDashboard,
  List,
  ListChecks,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { PersistedCorpState } from '../core/types.ts';
import {
  getZoneForAgentId,
  type AgentOfficePresence,
} from '../core/virtualOffice.ts';
import type { GraphicsQualityMode } from './VirtualOffice3D.tsx';

export type HqSurfaceMode = '3d' | '2d';

interface HqCommandBarProps {
  state: PersistedCorpState;
  presences: AgentOfficePresence[];
  auditValid: boolean;
  busy: boolean;
  hqViewMode: HqSurfaceMode;
  graphicsMode: GraphicsQualityMode;
  onChangeHqViewMode: (mode: HqSurfaceMode) => void;
  onToggleGraphicsMode: () => void;
  onSelectSearchAgent: (agentId: string) => void;
  onOpenControlCenter: (initialTab?: 'overview' | 'approvals' | 'objectives' | 'security') => void;
  onToggleKillSwitch: () => void;
}

function shortStatusText(state: AgentOfficePresence['visualState']): string {
  switch (state) {
    case 'WORKING':
      return 'Working';
    case 'AWAITING_APPROVAL':
      return 'Approval';
    case 'PAUSED':
      return 'Paused';
    case 'QUARANTINED':
      return 'Quarantined';
    case 'IDLE':
    default:
      return 'Standby';
  }
}

export function HqCommandBar({
  state,
  presences,
  auditValid,
  busy,
  hqViewMode,
  graphicsMode,
  onChangeHqViewMode,
  onToggleGraphicsMode,
  onSelectSearchAgent,
  onOpenControlCenter,
  onToggleKillSwitch,
}: HqCommandBarProps) {
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearchExpanded, setMobileSearchExpanded] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const searchWrapRef = useRef<HTMLDivElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);

  const pendingApprovals = useMemo(
    () => state.approvals.filter((a) => a.status === 'PENDING').length,
    [state.approvals],
  );
  const activeTasksCount = useMemo(
    () =>
      state.tasks.filter(
        (t) =>
          t.status === 'IN_PROGRESS' ||
          t.status === 'QUEUED' ||
          t.status === 'ESCALATED',
      ).length,
    [state.tasks],
  );
  const totalTasksCount = state.tasks.length;
  const auditCount = state.auditLog.length;

  const filteredMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return presences.slice(0, 8);
    return presences
      .filter((p) => {
        const zone = getZoneForAgentId(p.agent.id);
        return (
          p.agent.name.toLowerCase().includes(q) ||
          p.shortName.toLowerCase().includes(q) ||
          p.roleTag.toLowerCase().includes(q) ||
          p.agent.title.toLowerCase().includes(q) ||
          p.agent.department.toLowerCase().includes(q) ||
          zone.name.toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [presences, query]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        searchWrapRef.current &&
        !searchWrapRef.current.contains(e.target as Node)
      ) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (mobileSearchExpanded) {
      mobileInputRef.current?.focus();
    }
  }, [mobileSearchExpanded]);

  function commitSelection(agentId: string) {
    onSelectSearchAgent(agentId);
    setQuery('');
    setSearchOpen(false);
    setMobileSearchExpanded(false);
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSearchOpen(true);
      setHighlightIdx((i) =>
        filteredMatches.length > 0 ? (i + 1) % filteredMatches.length : 0,
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSearchOpen(true);
      setHighlightIdx((i) =>
        filteredMatches.length > 0
          ? (i - 1 + filteredMatches.length) % filteredMatches.length
          : 0,
      );
    } else if (e.key === 'Enter' && filteredMatches[highlightIdx]) {
      e.preventDefault();
      commitSelection(filteredMatches[highlightIdx].agent.id);
    } else if (e.key === 'Escape') {
      setSearchOpen(false);
      setMobileSearchExpanded(false);
    }
  }

  const emergencyStopped = Boolean(state.company.emergencyStopped);

  return (
    <header
      data-testid="hq-command-bar"
      className="pointer-events-auto fixed inset-x-0 top-0 z-30 border-b border-slate-800/90 bg-[#070C17]/95 shadow-2xl"
    >
      <div className="mx-auto flex h-[56px] w-full max-w-[1600px] items-center justify-between gap-2 px-2.5 sm:px-4">
        {/* LEFT ZONE: Brand Emblem + CorpOS HQ + Real KPIs */}
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
          <div className="flex shrink-0 items-center gap-2">
            {/* Geometric Hexagonal HQ Emblem */}
            <svg
              width="28"
              height="28"
              viewBox="0 0 32 32"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <path
                d="M16 2.5L27.5 9.2V22.8L16 29.5L4.5 22.8V9.2L16 2.5Z"
                fill="#0B192E"
                stroke="#38BDF8"
                strokeWidth="2"
              />
              <path
                d="M16 8.5L22.5 12.2V19.8L16 23.5L9.5 19.8V12.2L16 8.5Z"
                fill="#0EA5E9"
                fillOpacity="0.24"
                stroke="#22D3EE"
                strokeWidth="1.5"
              />
              <circle cx="16" cy="16" r="2.6" fill="#38BDF8" />
            </svg>
            <div className="min-w-0 leading-tight">
              <div className="font-display text-sm font-bold tracking-tight text-slate-100 whitespace-nowrap sm:text-[15px]">
                CorpOS HQ
              </div>
              <div className="font-mono text-[10px] tabular-nums text-slate-400 whitespace-nowrap">
                {state.agents.length} Agents
                {emergencyStopped ? ' · STOPPED' : ''}
              </div>
            </div>
          </div>

          <span
            aria-hidden="true"
            className="hidden h-6 w-px shrink-0 bg-slate-800 xl:inline-block"
          />

          {/* Real Telemetry Indicators (Strictly derived from state; clickable to real Control Center views) */}
          <div className="hidden items-center gap-1.5 xl:flex">
            <button
              type="button"
              onClick={() => onOpenControlCenter('security')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                emergencyStopped
                  ? 'border-rose-500/50 bg-rose-950/50 text-rose-300'
                  : auditValid
                    ? 'border-slate-800 bg-[#0B1220] text-slate-200 hover:border-emerald-500/50'
                    : 'border-rose-500/50 bg-rose-950/50 text-rose-300'
              }`}
              title="Open Security & Audit Chain"
            >
              {emergencyStopped || !auditValid ? (
                <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              )}
              <span className="font-mono tabular-nums">
                {emergencyStopped
                  ? 'Stopped'
                  : auditValid
                    ? `Audit ${auditCount}`
                    : 'Audit Alert'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenControlCenter('approvals')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                pendingApprovals > 0
                  ? 'border-amber-500/50 bg-amber-950/35 text-amber-200 hover:border-amber-400'
                  : 'border-slate-800 bg-[#0B1220] text-slate-300 hover:border-slate-600'
              }`}
              title="Open Approval Center"
            >
              <CheckSquare className="h-3.5 w-3.5 text-amber-400" />
              <span className="font-mono tabular-nums">
                {pendingApprovals} Approvals
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenControlCenter('objectives')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B1220] px-2.5 py-1 text-xs font-medium text-slate-300 whitespace-nowrap transition-colors hover:border-sky-500/50 focus-visible:outline-2 focus-visible:outline-sky-400"
              title="Open Objectives & Tasks"
            >
              <ListChecks className="h-3.5 w-3.5 text-sky-400" />
              <span className="font-mono tabular-nums">
                {activeTasksCount > 0 ? `${activeTasksCount} Active` : `${totalTasksCount} Tasks`}
              </span>
            </button>
          </div>
        </div>

        {/* CENTER-RIGHT: Agent Search + 2D/3D Switch + Graphics Toggle + Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Desktop Live Agent Search */}
          <div ref={searchWrapRef} className="relative hidden md:block">
            <label htmlFor="hq-agent-search" className="sr-only">
              Search agents by name or role
            </label>
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                id="hq-agent-search"
                data-testid="hq-agent-search-input"
                type="search"
                value={query}
                onFocus={() => setSearchOpen(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSearchOpen(true);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search agent or role…"
                autoComplete="off"
                className="h-[36px] w-[180px] rounded-lg border border-slate-700/90 bg-[#0B1220] pl-8 pr-7 text-xs text-slate-100 placeholder-slate-400 focus:border-sky-500 focus:outline-none lg:w-[225px]"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear agent search"
                  onClick={() => {
                    setQuery('');
                    setSearchOpen(false);
                  }}
                  className="absolute right-2 text-slate-400 hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {searchOpen && (
              <div
                role="listbox"
                aria-label="Agent search results"
                className="absolute right-0 top-[42px] z-50 w-[300px] overflow-hidden rounded-xl border border-slate-700/90 bg-[#090F1D] shadow-2xl"
              >
                {filteredMatches.length === 0 ? (
                  <div className="px-3.5 py-3 text-xs text-slate-400">
                    No matching agents found for “{query}”.
                  </div>
                ) : (
                  <ul className="max-h-[300px] divide-y divide-slate-800/70 overflow-y-auto">
                    {filteredMatches.map((p, idx) => {
                      const zone = getZoneForAgentId(p.agent.id);
                      const isActive = idx === highlightIdx;
                      return (
                        <li key={p.agent.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            onClick={() => commitSelection(p.agent.id)}
                            onMouseEnter={() => setHighlightIdx(idx)}
                            className={`flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors ${
                              isActive
                                ? 'bg-sky-500/15 text-white'
                                : 'text-slate-200 hover:bg-slate-800/70'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span
                                aria-hidden="true"
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: zone.accentHex }}
                              />
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-slate-100">
                                  {p.shortName}{' '}
                                  <span className="font-mono text-[10px] font-normal text-slate-400">
                                    ({p.roleTag})
                                  </span>
                                </div>
                                <div className="truncate text-[10px] text-slate-400">
                                  {zone.name}
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 font-mono text-[10px] text-slate-300">
                              {shortStatusText(p.visualState)}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Mobile Search Toggle Button (>= 44px touch target) */}
          <button
            type="button"
            aria-label="Search agents"
            aria-expanded={mobileSearchExpanded}
            onClick={() => setMobileSearchExpanded((v) => !v)}
            className="inline-flex h-[40px] w-[40px] shrink-0 items-center justify-center rounded-lg border border-slate-700/90 bg-[#0B1220] text-slate-200 hover:border-sky-500/60 focus-visible:outline-2 focus-visible:outline-sky-400 md:hidden"
          >
            {mobileSearchExpanded ? (
              <X className="h-4 w-4" />
            ) : (
              <Search className="h-4 w-4" />
            )}
          </button>

          {/* 2D List / 3D HQ Segmented Switch */}
          <div
            role="group"
            aria-label="Switch between 3D HQ and 2D List"
            className="inline-flex shrink-0 rounded-lg border border-slate-700/90 bg-[#0B1220] p-0.5"
          >
            <button
              type="button"
              data-testid="hq-switch-3d"
              aria-pressed={hqViewMode === '3d'}
              onClick={() => onChangeHqViewMode('3d')}
              className={`inline-flex min-h-[36px] items-center gap-1 rounded-md px-2 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 sm:px-2.5 ${
                hqViewMode === '3d'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <Box className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">3D</span>
              <span className="hidden sm:inline">3D HQ</span>
            </button>
            <button
              type="button"
              data-testid="hq-switch-2d"
              aria-pressed={hqViewMode === '2d'}
              onClick={() => onChangeHqViewMode('2d')}
              className={`inline-flex min-h-[36px] items-center gap-1 rounded-md px-2 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 sm:px-2.5 ${
                hqViewMode === '2d'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <List className="h-3.5 w-3.5 shrink-0" />
              <span className="sm:hidden">2D</span>
              <span className="hidden sm:inline">2D List</span>
            </button>
          </div>

          {/* Graphics: Ultra / Balanced Toggle (visible in 3D HQ mode) */}
          {hqViewMode === '3d' && (
            <button
              type="button"
              data-testid="hq-graphics-toggle"
              onClick={onToggleGraphicsMode}
              aria-label={`Graphics quality: ${graphicsMode === 'ultra' ? 'Ultra' : 'Balanced'}. Click to switch.`}
              title="Toggle 3D Graphics Quality (Ultra Bloom vs Balanced)"
              className={`hidden min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 sm:inline-flex ${
                graphicsMode === 'ultra'
                  ? 'border-cyan-500/55 bg-cyan-500/12 text-cyan-200 hover:bg-cyan-500/20'
                  : 'border-slate-700 bg-[#0B1220] text-slate-300 hover:border-slate-500'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>{graphicsMode === 'ultra' ? 'Ultra' : 'Balanced'}</span>
            </button>
          )}

          {/* Control Center Button */}
          <button
            type="button"
            data-testid="open-control-center-btn"
            onClick={() => onOpenControlCenter('overview')}
            aria-label="Open Control Center"
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-sky-500/55 bg-sky-500/12 px-2.5 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/22 focus-visible:outline-2 focus-visible:outline-sky-400 whitespace-nowrap sm:px-3"
          >
            <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            <span className="hidden sm:inline">Control Center</span>
            {pendingApprovals > 0 && (
              <span className="font-mono text-[10px] font-bold tabular-nums text-amber-300">
                {pendingApprovals}
              </span>
            )}
          </button>

          {/* Emergency Kill Switch */}
          <button
            type="button"
            disabled={busy}
            onClick={onToggleKillSwitch}
            aria-label={
              emergencyStopped
                ? 'Resume operations'
                : 'Engage emergency kill switch'
            }
            title={
              emergencyStopped ? 'Resume Operations' : 'Emergency Kill Switch'
            }
            className={`inline-flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-rose-400 ${
              emergencyStopped
                ? 'border border-emerald-400/70 bg-emerald-600 text-white hover:bg-emerald-500'
                : 'border border-rose-500/50 bg-[#1B0D14] text-rose-300 hover:bg-rose-950'
            }`}
          >
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span className="hidden lg:inline">
              {emergencyStopped ? 'Resume' : 'Kill Switch'}
            </span>
          </button>
        </div>
      </div>

      {/* Expandable Mobile Search Bar + Graphics Toggle Row */}
      {mobileSearchExpanded && (
        <div className="border-t border-slate-800 bg-[#070C17] px-3 py-2.5 md:hidden">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={mobileInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search 41 agents by name or role…"
                className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-[#0B1220] pl-9 pr-3 text-sm text-slate-100 placeholder-slate-400 focus:border-sky-500 focus:outline-none"
              />
            </div>
            {hqViewMode === '3d' && (
              <button
                type="button"
                onClick={onToggleGraphicsMode}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border border-slate-700 bg-[#0B1220] px-3 text-xs font-semibold text-cyan-200"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{graphicsMode === 'ultra' ? 'Ultra' : 'Balanced'}</span>
              </button>
            )}
          </div>

          <ul className="mt-2 max-h-[240px] divide-y divide-slate-800/70 overflow-y-auto rounded-lg border border-slate-800 bg-[#090F1D]">
            {filteredMatches.length === 0 ? (
              <li className="px-3 py-3 text-xs text-slate-400">
                No matching agents found.
              </li>
            ) : (
              filteredMatches.map((p) => {
                const zone = getZoneForAgentId(p.agent.id);
                return (
                  <li key={p.agent.id}>
                    <button
                      type="button"
                      onClick={() => commitSelection(p.agent.id)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs text-slate-100 hover:bg-slate-800/70"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: zone.accentHex }}
                        />
                        <span className="truncate font-semibold">
                          {p.shortName}
                        </span>
                        <span className="truncate font-mono text-[10px] text-slate-400">
                          {p.roleTag}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-slate-300">
                        {shortStatusText(p.visualState)}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </header>
  );
}

/**
 * Compact static icon + label badge used across 2D List and Agent Detail Panel
 * (never hue-only; accessible WCAG AA contrast; zero pulsating dots).
 */
export function AgentStatusIndicator({
  visualState,
}: {
  visualState: AgentOfficePresence['visualState'];
}) {
  if (visualState === 'WORKING') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-cyan-300">
        <Activity className="h-3.5 w-3.5 shrink-0" />
        <span>Working</span>
      </span>
    );
  }
  if (visualState === 'AWAITING_APPROVAL') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-amber-300">
        <CheckSquare className="h-3.5 w-3.5 shrink-0" />
        <span>Needs Approval</span>
      </span>
    );
  }
  if (visualState === 'QUARANTINED') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-rose-400">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
        <span>Quarantined</span>
      </span>
    );
  }
  if (visualState === 'PAUSED') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-slate-400">
        <Users className="h-3.5 w-3.5 shrink-0" />
        <span>Paused</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-400">
      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
      <span>Standby</span>
    </span>
  );
}
