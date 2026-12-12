import React, { useMemo, useState } from 'react';
import {
  Activity,
  Box,
  Briefcase,
  CheckCircle2,
  CheckSquare,
  Code2,
  Crown,
  FlaskConical,
  PauseCircle,
  Shield,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type { PersistedCorpState } from '../core/types.ts';
import {
  getZoneForAgentId,
  OFFICE_ZONES,
  type AgentOfficePresence,
  type OfficeZoneId,
} from '../core/virtualOffice.ts';
import { AgentPortraitSvg } from './AgentDeskDrawer.tsx';
import { AgentStatusIndicator } from './HqCommandBar.tsx';

interface Hq2DListViewProps {
  state: PersistedCorpState;
  presences: AgentOfficePresence[];
  selectedAgentId: string | null;
  onSelectAgent: (agentId: string) => void;
  onFocusZoneIn3D: (zoneId: OfficeZoneId) => void;
  onFocusAgentIn3D: (agentId: string) => void;
}

const ZONE_ICONS: Record<OfficeZoneId, React.ComponentType<{ className?: string; style?: React.CSSProperties }>> = {
  executive: Crown,
  cybersecurity: Shield,
  engineering: Code2,
  sales_growth: TrendingUp,
  ops_admin: Briefcase,
  rnd_data: FlaskConical,
};

export function Hq2DListView({
  state,
  presences,
  selectedAgentId,
  onSelectAgent,
  onFocusZoneIn3D,
  onFocusAgentIn3D,
}: Hq2DListViewProps) {
  const [selectedZone, setSelectedZone] = useState<OfficeZoneId | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<
    'all' | AgentOfficePresence['visualState']
  >('all');

  const statusCounts = useMemo(() => {
    const working = presences.filter((p) => p.visualState === 'WORKING').length;
    const approval = presences.filter(
      (p) => p.visualState === 'AWAITING_APPROVAL',
    ).length;
    const standby = presences.filter((p) => p.visualState === 'IDLE').length;
    const paused = presences.filter((p) => p.visualState === 'PAUSED').length;
    const quarantined = presences.filter(
      (p) => p.visualState === 'QUARANTINED',
    ).length;
    return { working, approval, standby, paused, quarantined };
  }, [presences]);

  const filteredAgents = useMemo(() => {
    return presences.filter((p) => {
      if (selectedZone !== 'all' && p.zoneId !== selectedZone) return false;
      if (statusFilter !== 'all' && p.visualState !== statusFilter) return false;
      return true;
    });
  }, [presences, selectedZone, statusFilter]);

  return (
    <div
      data-testid="hq-2d-list-view"
      className="h-dvh w-screen overflow-y-auto bg-[#060A12] px-3 pb-12 pt-[72px] text-slate-100 sm:px-6"
    >
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Top Real Status Summary Bar (Zero fake metrics) */}
        <section
          aria-label="Real-time agent status summary"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-5"
        >
          {(
            [
              {
                id: 'WORKING',
                label: 'Working',
                count: statusCounts.working,
                icon: Activity,
                tone: 'text-cyan-300',
              },
              {
                id: 'AWAITING_APPROVAL',
                label: 'Needs Approval',
                count: statusCounts.approval,
                icon: CheckSquare,
                tone: 'text-amber-300',
              },
              {
                id: 'IDLE',
                label: 'Standby',
                count: statusCounts.standby,
                icon: CheckCircle2,
                tone: 'text-emerald-400',
              },
              {
                id: 'PAUSED',
                label: 'Paused',
                count: statusCounts.paused,
                icon: PauseCircle,
                tone: 'text-slate-400',
              },
              {
                id: 'QUARANTINED',
                label: 'Quarantined',
                count: statusCounts.quarantined,
                icon: ShieldAlert,
                tone: 'text-rose-400',
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = statusFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  setStatusFilter((prev) => (prev === item.id ? 'all' : item.id))
                }
                className={`flex min-h-[60px] items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-sky-400 ${
                  active
                    ? 'border-sky-500/70 bg-sky-500/12'
                    : 'border-slate-800 bg-[#0B1220] hover:border-slate-700'
                }`}
              >
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-300">
                    <Icon className={`h-3.5 w-3.5 ${item.tone}`} />
                    <span>{item.label}</span>
                  </div>
                  <div className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-100">
                    {item.count}
                  </div>
                </div>
              </button>
            );
          })}
        </section>

        {/* 6 Color-Coded Department Cards (Match Reference Design) */}
        <section aria-label="Departments" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-100">
              Departments · {OFFICE_ZONES.length} Zones ({state.agents.length}{' '}
              Agents)
            </h2>
            {selectedZone !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedZone('all')}
                className="text-xs font-semibold text-sky-400 hover:text-sky-300 focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                Show All Zones
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {OFFICE_ZONES.map((zone) => {
              const Icon = ZONE_ICONS[zone.id];
              const zonePresences = presences.filter((p) => p.zoneId === zone.id);
              const activeCount = zonePresences.filter(
                (p) =>
                  p.visualState === 'WORKING' ||
                  p.visualState === 'AWAITING_APPROVAL',
              ).length;
              const isSelected = selectedZone === zone.id;

              return (
                <div
                  key={zone.id}
                  className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                    isSelected
                      ? 'border-sky-500/70 bg-[#0F1A2E]'
                      : 'border-slate-800 bg-[#0B1220] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedZone((prev) =>
                          prev === zone.id ? 'all' : zone.id,
                        )
                      }
                      className="flex min-w-0 flex-1 items-start gap-3 text-left focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      <div
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border"
                        style={{
                          borderColor: `${zone.accentHex}55`,
                          backgroundColor: `${zone.accentHex}1A`,
                        }}
                      >
                        <Icon
                          className="h-5 w-5"
                          style={{ color: zone.accentHex }}
                        />
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-sm font-bold text-slate-100">
                          {zone.name}
                        </h3>
                        <p className="mt-0.5 truncate text-xs text-slate-400">
                          {zone.subtitle}
                        </p>
                        <div className="mt-2 font-mono text-[11px] tabular-nums text-slate-300">
                          {zonePresences.length} desks
                          {activeCount > 0 ? ` · ${activeCount} active` : ' · Standby'}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onFocusZoneIn3D(zone.id)}
                      aria-label={`Focus ${zone.name} in 3D HQ`}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-slate-700/80 bg-[#070C17] px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-sky-500/60 hover:text-sky-200 focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      <Box className="h-3.5 w-3.5 text-sky-400" />
                      <span>3D</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Keyboard-Navigable 41-Agent Specialist Roster */}
        <section aria-label="Agent directory" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-slate-100">
              Specialists ({filteredAgents.length})
            </h2>
            {(selectedZone !== 'all' || statusFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSelectedZone('all');
                  setStatusFilter('all');
                }}
                className="text-xs font-semibold text-sky-400 hover:text-sky-300 focus-visible:outline-2 focus-visible:outline-sky-400"
              >
                Reset Filters
              </button>
            )}
          </div>

          {filteredAgents.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-8 text-center text-xs text-slate-400">
              No agents currently match the active department or status filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredAgents.map((presence) => {
                const zone = getZoneForAgentId(presence.agent.id);
                const isSelected = selectedAgentId === presence.agent.id;
                const currentTaskLine =
                  presence.activeTask?.title ||
                  (presence.pendingDeal
                    ? `${presence.pendingDeal.clientName} (${presence.pendingDeal.status.replace(/_/g, ' ')})`
                    : null);

                return (
                  <div
                    key={presence.agent.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-3 transition-colors ${
                      isSelected
                        ? 'border-sky-400 bg-sky-950/30'
                        : 'border-slate-800 bg-[#0B1220] hover:border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectAgent(presence.agent.id)}
                      className="flex min-h-[48px] min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      <AgentPortraitSvg presence={presence} size={44} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-display text-sm font-bold text-slate-100">
                            {presence.shortName}
                          </span>
                          <span className="shrink-0 font-mono text-[10px] text-slate-400">
                            {presence.roleTag}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                          <AgentStatusIndicator
                            visualState={presence.visualState}
                          />
                          <span aria-hidden="true" className="text-slate-600">
                            ·
                          </span>
                          <span
                            className="truncate font-medium"
                            style={{ color: zone.accentHex }}
                          >
                            {zone.name}
                          </span>
                        </div>
                        {currentTaskLine && (
                          <div className="mt-1 truncate text-[11px] text-slate-300">
                            {currentTaskLine}
                          </div>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onFocusAgentIn3D(presence.agent.id)}
                      aria-label={`Locate ${presence.shortName} in 3D HQ`}
                      title="Locate in 3D HQ"
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-[#070C17] text-slate-300 hover:border-sky-500/60 hover:text-sky-300 focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      <Box className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
