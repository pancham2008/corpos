import React, { useState } from 'react';
import { CalendarClock, CheckSquare, FileText, Users } from 'lucide-react';
import type { Meeting, PersistedCorpState } from '../core/types.ts';

interface MeetingsViewProps {
  state: PersistedCorpState;
  busy: boolean;
  onRunMeeting: (type: 'DAILY_STANDUP' | 'EXECUTIVE_REVIEW') => Promise<void>;
  onGoToTasks: () => void;
}

export const MeetingsView: React.FC<MeetingsViewProps> = ({
  state,
  busy,
  onRunMeeting,
  onGoToTasks,
}) => {
  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);

  const activeMeeting: Meeting | null = selectedMeetingId
    ? state.meetings.find((m) => m.id === selectedMeetingId) ??
      state.meetings[0] ??
      null
    : state.meetings[0] ?? null;

  return (
    <div className="space-y-8">
      {/* Trigger Bar */}
      <section className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-[#0F1624] p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            Blackboard Meeting Engine
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Pulls a deterministic 0-token snapshot of real tasks, failures, alerts,
            and quotas, collects 1-pass department lead briefs, and runs a single
            Nexus CEO synthesis pass to queue action items.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={busy || state.company.emergencyStopped}
            onClick={() => onRunMeeting('DAILY_STANDUP')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
          >
            <CalendarClock className="h-4 w-4" />
            <span>Run Daily Standup</span>
          </button>
          <button
            type="button"
            disabled={busy || state.company.emergencyStopped}
            onClick={() => onRunMeeting('EXECUTIVE_REVIEW')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-700 bg-[#090D16] px-4 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 disabled:opacity-50 whitespace-nowrap"
          >
            <Users className="h-4 w-4" />
            <span>Run Executive Review</span>
          </button>
        </div>
      </section>

      {state.meetings.length === 0 ? (
        <section className="rounded-xl border border-dashed border-slate-800 bg-[#0F1624] p-10 text-center">
          <p className="text-sm font-medium text-slate-200">
            No Blackboard Meetings recorded yet
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Trigger a Daily Standup or Executive Review above to generate a 0-token
            state snapshot, departmental briefs, and queued action items.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Meeting History Rail */}
          <aside className="rounded-xl border border-slate-800 bg-[#0F1624] p-4 lg:col-span-4">
            <h3 className="px-2 text-xs font-semibold text-slate-400">
              Meeting Archive ({state.meetings.length})
            </h3>
            <div className="mt-3 divide-y divide-slate-800/70">
              {state.meetings.map((mtg) => {
                const isSelected = activeMeeting?.id === mtg.id;
                return (
                  <button
                    key={mtg.id}
                    type="button"
                    onClick={() => setSelectedMeetingId(mtg.id)}
                    className={`w-full rounded-lg px-3 py-3 text-left transition-colors ${
                      isSelected ? 'bg-slate-800/60' : 'hover:bg-slate-800/30'
                    }`}
                  >
                    <div className="text-sm font-semibold text-slate-100">
                      {mtg.title}
                    </div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                      {mtg.type} · {mtg.briefs.length} briefs ·{' '}
                      {mtg.createdTaskIds.length} tasks queued
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Active Meeting Blackboard Inspection */}
          {activeMeeting && (
            <div className="space-y-6 lg:col-span-8">
              {/* Step 1: 0-Token Deterministic Pre-Meeting Data Snapshot */}
              <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-100">
                    1. Pre-Meeting Data Snapshot (Deterministic)
                  </h3>
                  <span className="font-mono text-xs text-emerald-400">
                    0 LLM Tokens Used
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <div className="text-[11px] text-slate-400">Active Agents</div>
                    <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-100">
                      {activeMeeting.snapshot.activeAgents}/
                      {activeMeeting.snapshot.totalAgents}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <div className="text-[11px] text-slate-400">Verified Tasks</div>
                    <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-400">
                      {activeMeeting.snapshot.tasksByStatus.VERIFIED}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <div className="text-[11px] text-slate-400">
                      Pending Approvals
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-400">
                      {activeMeeting.snapshot.pendingApprovals}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <div className="text-[11px] text-slate-400">
                      Security / DLP Blocks
                    </div>
                    <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-100">
                      {activeMeeting.snapshot.securityDenies24h} /{' '}
                      {activeMeeting.snapshot.dlpBlocks24h}
                    </div>
                  </div>
                </div>
              </section>

              {/* Step 2: 1-Pass Department Lead Briefs */}
              <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
                <h3 className="text-base font-semibold text-slate-100">
                  2. Department Lead Briefs (1-Pass)
                </h3>
                <div className="mt-4 space-y-3">
                  {activeMeeting.briefs.map((brief) => (
                    <div
                      key={brief.agentId}
                      className="rounded-lg border border-slate-800 bg-[#090D16] p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-100">
                          {brief.agentName}{' '}
                          <span className="font-mono font-normal text-slate-400">
                            ({brief.agentId})
                          </span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {brief.tokensUsed} tokens
                        </span>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-slate-300">
                        {brief.summary}
                      </p>
                      {brief.blockers.length > 0 && (
                        <div className="mt-2 text-xs text-amber-300">
                          Blockers: {brief.blockers.join(' · ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>

              {/* Step 3: CEO Synthesis Minutes, Decisions & Auto-Created Action Items */}
              <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-base font-semibold text-slate-100">
                    <FileText className="h-4 w-4 text-sky-400" />
                    <span>3. Nexus CEO Minutes &amp; Queued Action Items</span>
                  </h3>
                  <span className="font-mono text-xs tabular-nums text-slate-400">
                    Total meeting tokens: {activeMeeting.totalTokensUsed}
                  </span>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-slate-300">
                  {activeMeeting.ceoMinutes}
                </p>

                <div className="mt-5">
                  <h4 className="text-xs font-semibold text-slate-400">
                    Formal Decisions
                  </h4>
                  <ul className="mt-2 space-y-1.5 text-sm text-slate-200">
                    {activeMeeting.decisions.map((dec, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="font-mono text-xs text-sky-400">
                          0{idx + 1}.
                        </span>
                        <span>{dec}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="mt-5 border-t border-slate-800 pt-4">
                  <div className="flex items-center justify-between">
                    <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-400">
                      <CheckSquare className="h-3.5 w-3.5 text-emerald-400" />
                      <span>
                        Auto-Queued Action Items ({activeMeeting.createdTaskIds.length})
                      </span>
                    </h4>
                    <button
                      type="button"
                      onClick={onGoToTasks}
                      className="text-xs font-medium text-sky-400 hover:text-sky-300"
                    >
                      View in Task Pipeline
                    </button>
                  </div>
                  <div className="mt-3 space-y-2">
                    {activeMeeting.createdTaskIds.map((tid) => {
                      const task = state.tasks.find((t) => t.id === tid);
                      return (
                        <div
                          key={tid}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#090D16] px-3.5 py-2.5 text-xs"
                        >
                          <span className="text-slate-200">
                            {task ? task.title : tid}
                          </span>
                          <span className="font-mono text-sky-400">
                            {task
                              ? `${task.assignedAgentId} · ${task.status}`
                              : 'QUEUED'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
