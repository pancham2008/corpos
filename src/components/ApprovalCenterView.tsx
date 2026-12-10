import React, { useState } from 'react';
import {
  Check,
  FileCode2,
  Lock,
  MessageSquareText,
  X,
} from 'lucide-react';
import type { PersistedCorpState } from '../core/types.ts';

interface ApprovalCenterViewProps {
  state: PersistedCorpState;
  busy: boolean;
  onDecide: (
    ticketId: string,
    decision: 'APPROVED' | 'REJECTED',
    note?: string,
  ) => Promise<void>;
  onGoToObjectives: () => void;
}

export const ApprovalCenterView: React.FC<ApprovalCenterViewProps> = ({
  state,
  busy,
  onDecide,
  onGoToObjectives,
}) => {
  const [notesById, setNotesById] = useState<Record<string, string>>({});

  const pending = state.approvals.filter((a) => a.status === 'PENDING');
  const resolved = state.approvals.filter((a) => a.status !== 'PENDING');

  return (
    <div className="space-y-8">
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Anti-Spoofing Human Approval Gate (OWASP ASI09)
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              High-risk operations (Deploy, Security Policy, Hire Agent, External
              Comms, Delete, Finance) always pause — even at Autonomy Level 4.
              Compare the agent narrative against the immutable runtime preview
              before signing off.
            </p>
          </div>
          <span className="font-mono text-xs tabular-nums text-amber-400">
            {pending.length} Pending · {resolved.length} Resolved
          </span>
        </div>

        {pending.length === 0 ? (
          <div className="mt-6 rounded-lg border border-dashed border-slate-800 bg-[#090D16] p-8 text-center">
            <p className="text-sm font-medium text-slate-200">
              No high-risk approval tickets pending
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Run an objective such as &ldquo;Audit PocketPDF Security &amp; Prepare
              Release&rdquo; to trigger a real ASI09 approval pause with an
              immutable runtime action preview.
            </p>
            <button
              type="button"
              onClick={onGoToObjectives}
              className="mt-4 min-h-[40px] rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500"
            >
              Go to Objectives &amp; Tasks
            </button>
          </div>
        ) : (
          <div className="mt-6 space-y-6">
            {pending.map((ticket) => (
              <article
                key={ticket.id}
                className="rounded-xl border border-amber-500/30 bg-[#090D16] p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-100">
                      <span className="font-mono text-rose-400">
                        {ticket.riskCategory}
                      </span>
                      <span aria-hidden="true" className="text-slate-600">
                        /
                      </span>
                      <span>{ticket.targetResource}</span>
                    </div>
                    <div className="mt-1 font-mono text-xs text-slate-500">
                      Ticket {ticket.id} · Requested by {ticket.requestedByAgentId} ·
                      Task {ticket.taskId}
                    </div>
                  </div>
                  <span className="font-mono text-xs text-amber-400">
                    PENDING OWNER DECISION
                  </span>
                </div>

                {/* TWO DISTINCT ANTI-SPOOFING PANELS */}
                <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Panel 1: Agent Summary (LLM-authored, untrusted narrative) */}
                  <div className="rounded-lg border border-slate-800 bg-[#0F1624] p-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-200">
                        <MessageSquareText className="h-3.5 w-3.5 text-slate-400" />
                        Agent Summary
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        Narrative from {ticket.requestedByAgentId}
                      </span>
                    </div>
                    <p className="mt-3 text-sm leading-relaxed text-slate-300">
                      {ticket.agentSummary}
                    </p>
                  </div>

                  {/* Panel 2: Runtime-Generated Raw Action Preview (read-only monospace, uneditable by LLM) */}
                  <div className="rounded-lg border border-sky-500/35 bg-[#060910] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-semibold text-sky-300">
                        <FileCode2 className="h-3.5 w-3.5 text-sky-400" />
                        Runtime-Generated Raw Action Preview
                      </span>
                      <span className="flex items-center gap-1 font-mono text-[11px] text-emerald-400">
                        <Lock className="h-3 w-3" />
                        Read-Only · sha256:{ticket.rawPreviewSha256.slice(0, 12)}
                      </span>
                    </div>
                    <pre
                      aria-label={`Runtime raw action preview for ${ticket.id}`}
                      className="mt-3 overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-200"
                    >
                      {ticket.rawActionPreview}
                    </pre>
                  </div>
                </div>

                {/* Owner Decision Controls */}
                <div className="mt-4 flex flex-col gap-3 border-t border-slate-800 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex-1">
                    <label
                      htmlFor={`note-${ticket.id}`}
                      className="sr-only"
                    >
                      Owner Decision Note for {ticket.id}
                    </label>
                    <input
                      id={`note-${ticket.id}`}
                      type="text"
                      value={notesById[ticket.id] ?? ''}
                      onChange={(e) =>
                        setNotesById((prev) => ({
                          ...prev,
                          [ticket.id]: e.target.value,
                        }))
                      }
                      placeholder="Optional audit note recorded in SHA-256 log..."
                      className="min-h-[42px] w-full rounded-lg border border-slate-800 bg-[#0F1624] px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onDecide(ticket.id, 'REJECTED', notesById[ticket.id])
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 whitespace-nowrap"
                    >
                      <X className="h-4 w-4" />
                      <span>Reject Action</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        onDecide(ticket.id, 'APPROVED', notesById[ticket.id])
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Check className="h-4 w-4" />
                      <span>Approve Action</span>
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Resolved Approval History */}
      {resolved.length > 0 && (
        <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
          <h3 className="text-base font-semibold text-slate-100">
            Resolved Approval Decisions
          </h3>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Ticket</th>
                  <th className="py-2.5 pr-4 font-medium">Risk Class</th>
                  <th className="py-2.5 pr-4 font-medium">Target Resource</th>
                  <th className="py-2.5 pr-4 font-medium">Decision</th>
                  <th className="py-2.5 pr-4 font-medium">Owner Note</th>
                  <th className="py-2.5 text-right font-medium">Preview Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {resolved.map((t) => (
                  <tr key={t.id}>
                    <td className="py-3 pr-4 font-mono text-slate-300">{t.id}</td>
                    <td className="py-3 pr-4 font-mono text-slate-200">
                      {t.riskCategory}
                    </td>
                    <td className="py-3 pr-4 font-mono text-slate-300">
                      {t.targetResource}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`font-mono font-semibold ${
                          t.status === 'APPROVED'
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }`}
                      >
                        {t.status}
                      </span>
                    </td>
                    <td className="max-w-xs truncate py-3 pr-4 text-slate-400">
                      {t.decisionNote}
                    </td>
                    <td className="py-3 text-right font-mono tabular-nums text-slate-500">
                      {t.rawPreviewSha256.slice(0, 12)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
