import React, { useState } from 'react';
import {
  CheckCircle2,
  Play,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { DEMO_OBJECTIVES } from '../core/orchestrator.ts';
import type {
  ObjectiveSpec,
  PersistedCorpState,
  ResearchBrief,
  ResearchSourceMode,
  Task,
  TaskStatus,
} from '../core/types.ts';
import {
  EngineeringResearchView,
  type GitHubOpsSnapshot,
} from './EngineeringResearchView.tsx';

interface ObjectivesTasksViewProps {
  state: PersistedCorpState;
  busy: boolean;
  onSubmitObjective: (input: {
    title: string;
    description: string;
    priority?: ObjectiveSpec['priority'];
    idempotencyKey?: string;
  }) => Promise<{ deduplicated: boolean; objectiveId: string } | null>;
  onTestSelfVerify: (taskId: string) => Promise<string>;
  onRunResearch: (input: {
    query: string;
    source: ResearchSourceMode;
    rssUrl?: string;
  }) => Promise<ResearchBrief | null>;
  onFetchGitHubOps: (repoSlug: string) => Promise<GitHubOpsSnapshot | null>;
  onGoToApprovals: () => void;
  onGoToSecurity: () => void;
}

const STATUS_STYLE: Record<TaskStatus, string> = {
  PROPOSED: 'text-amber-400',
  APPROVED: 'text-sky-400',
  QUEUED: 'text-sky-300',
  IN_PROGRESS: 'text-sky-400',
  COMPLETED: 'text-emerald-300',
  VERIFIED: 'text-emerald-400',
  FAILED: 'text-rose-400',
  ESCALATED: 'text-amber-400',
};

export const ObjectivesTasksView: React.FC<ObjectivesTasksViewProps> = ({
  state,
  busy,
  onSubmitObjective,
  onTestSelfVerify,
  onRunResearch,
  onFetchGitHubOps,
  onGoToApprovals,
  onGoToSecurity,
}) => {
  const [subTab, setSubTab] = useState<'pipeline' | 'engineering'>('pipeline');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<ObjectiveSpec['priority']>('HIGH');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [selfVerifyFeedback, setSelfVerifyFeedback] = useState<string | null>(
    null,
  );
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setStatusBanner(null);

    if (title.trim().length < 4) {
      setValidationError(
        'Enter an objective title of at least 4 characters before submitting.',
      );
      return;
    }

    const res = await onSubmitObjective({
      title: title.trim(),
      description:
        description.trim() ||
        `Execute deterministic multi-agent workflow for "${title.trim()}".`,
      priority,
    });

    if (res) {
      setTitle('');
      setDescription('');
      setStatusBanner(
        res.deduplicated
          ? `Idempotent hit: reused existing Objective ${res.objectiveId}.`
          : `Objective ${res.objectiveId} decomposed by Nexus CEO, built by Builder Dev, verified by Verifier QA, and high-risk stage paused in Approval Center.`,
      );
    }
  };

  const handleRunDemo = async (preset: (typeof DEMO_OBJECTIVES)[number]) => {
    setValidationError(null);
    setStatusBanner(null);
    const res = await onSubmitObjective({
      title: preset.title,
      description: preset.description,
      priority: preset.priority,
      idempotencyKey: preset.idempotencyKey,
    });
    if (res) {
      setStatusBanner(
        res.deduplicated
          ? `Idempotency key "${preset.idempotencyKey}" already executed (crash-safe deduplication active).`
          : `Executed "${preset.title}" — artifacts verified by Verifier QA and final high-risk step paused in Approval Center.`,
      );
    }
  };

  const filteredTasks =
    statusFilter === 'ALL'
      ? state.tasks
      : state.tasks.filter((t) => t.status === statusFilter);

  const selectedTask: Task | null = selectedTaskId
    ? state.tasks.find((t) => t.id === selectedTaskId) ?? null
    : state.tasks.find((t) => t.verificationReceipt !== null) ??
      state.tasks[0] ??
      null;

  const handleSelfVerifyTest = async (task: Task) => {
    const reason = await onTestSelfVerify(task.id);
    setSelfVerifyFeedback(reason);
  };

  const researchBriefCount = state.memoryEntries.filter(
    (entry) =>
      entry.trustLevel === 'EXTERNAL_UNTRUSTED' &&
      entry.tags.includes('research'),
  ).length;

  return (
    <div className="space-y-8">
      {/* Sub-navigation: Objective Pipeline vs Engineering & Research Ops */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div
          role="tablist"
          aria-label="Objectives and Engineering Views"
          className="inline-flex rounded-lg border border-slate-800 bg-[#0F1624] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'pipeline'}
            onClick={() => setSubTab('pipeline')}
            className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'pipeline'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Objective Pipeline
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'engineering'}
            onClick={() => setSubTab('engineering')}
            className={`min-h-[38px] rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              subTab === 'engineering'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Engineering &amp; Research Ops
          </button>
        </div>

        <div className="font-mono text-xs tabular-nums text-slate-400">
          {state.tasks.length} tasks · {researchBriefCount} cited briefs
        </div>
      </div>

      {subTab === 'engineering' ? (
        <EngineeringResearchView
          state={state}
          busy={busy}
          onRunResearch={onRunResearch}
          onFetchGitHubOps={onFetchGitHubOps}
          onGoToSecurity={onGoToSecurity}
        />
      ) : (
        <>
          {/* Objective Submission + 1-Tap Demo Objectives */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-7"
        >
          <h2 className="text-base font-semibold text-slate-100">
            Submit Immutable Objective
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Signed with SHA-256 and decomposed deterministically by Nexus CEO into
            scoped department tasks with independent Verifier QA receipts.
          </p>

          <div className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="objective-title-input"
                className="block text-xs font-medium text-slate-300"
              >
                Objective Title
              </label>
              <input
                id="objective-title-input"
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (validationError) setValidationError(null);
                }}
                placeholder="e.g., Audit Mobile Sync Storage & Stage Release v1.2"
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="objective-desc-input"
                className="block text-xs font-medium text-slate-300"
              >
                Scope & Acceptance Criteria
              </label>
              <textarea
                id="objective-desc-input"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe deliverables, security constraints, and release target..."
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            {validationError && (
              <p role="alert" className="text-xs font-medium text-rose-400">
                {validationError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="objective-priority"
                  className="text-xs text-slate-400"
                >
                  Priority
                </label>
                <select
                  id="objective-priority"
                  value={priority}
                  onChange={(e) =>
                    setPriority(e.target.value as ObjectiveSpec['priority'])
                  }
                  className="min-h-[40px] rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
                >
                  <option value="LOW">Low</option>
                  <option value="NORMAL">Normal</option>
                  <option value="HIGH">High</option>
                  <option value="CRITICAL">Critical</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={busy || state.company.emergencyStopped}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-sky-600 px-5 py-2 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="h-4 w-4 shrink-0" />
                <span>Execute Objective</span>
              </button>
            </div>
          </div>
        </form>

        {/* 1-Tap Demo Objectives */}
        <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-5">
          <h2 className="text-base font-semibold text-slate-100">
            One-Tap Demo Objectives
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Run deterministic end-to-end pipelines immediately with zero API keys.
            Re-clicking demonstrates crash-safe idempotency deduplication.
          </p>

          <div className="mt-4 space-y-3">
            {DEMO_OBJECTIVES.map((preset) => {
              const alreadyRan = state.objectives.some(
                (o) => o.idempotencyKey === preset.idempotencyKey,
              );
              return (
                <div
                  key={preset.id}
                  className="rounded-lg border border-slate-800 bg-[#090D16] p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-100">
                        {preset.title}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-400">
                        {preset.description}
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-slate-500">
                      {preset.priority} · {alreadyRan ? 'Executed (Idempotent)' : 'Ready'}
                    </span>
                    <button
                      type="button"
                      disabled={busy || state.company.emergencyStopped}
                      onClick={() => handleRunDemo(preset)}
                      aria-label={
                        alreadyRan
                          ? `Test idempotent re-run for ${preset.title}`
                          : `Run demo: ${preset.title}`
                      }
                      className="min-h-[36px] rounded-md border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50 whitespace-nowrap"
                    >
                      {alreadyRan ? 'Test Idempotent Re-Run' : 'Run Demo'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {statusBanner && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 text-xs text-emerald-200"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>{statusBanner}</span>
          </div>
          {state.approvals.some((a) => a.status === 'PENDING') && (
            <button
              type="button"
              onClick={onGoToApprovals}
              className="font-semibold text-amber-300 underline-offset-4 hover:underline whitespace-nowrap"
            >
              Open Approval Center
            </button>
          )}
        </div>
      )}

      {/* Deterministic Task Pipeline & Artifact Verification Inspector */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Deterministic Task Pipeline
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                PROPOSED → APPROVED → QUEUED → IN_PROGRESS → COMPLETED → VERIFIED
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-[#090D16] p-1">
              {['ALL', 'VERIFIED', 'PROPOSED', 'QUEUED', 'FAILED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                    statusFilter === st
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {st === 'ALL' ? 'All' : st}
                </button>
              ))}
            </div>
          </div>

          {filteredTasks.length === 0 ? (
            <div className="mt-6 rounded-lg border border-dashed border-slate-800 bg-[#090D16] p-8 text-center">
              <p className="text-sm font-medium text-slate-300">
                No tasks in this pipeline view yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Submit a custom objective or tap &ldquo;Audit PocketPDF Security &amp;
                Prepare Release&rdquo; above to run the 10-agent workflow.
              </p>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-slate-800/80">
              {filteredTasks.map((task) => {
                const isSelected = selectedTask?.id === task.id;
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => {
                      setSelectedTaskId(task.id);
                      setSelfVerifyFeedback(null);
                    }}
                    className={`flex w-full flex-col gap-1.5 px-3 py-3.5 text-left transition-colors ${
                      isSelected ? 'bg-slate-800/50' : 'hover:bg-slate-800/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="truncate text-sm font-medium text-slate-100">
                        {task.title}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-xs font-semibold ${STATUS_STYLE[task.status]}`}
                      >
                        {task.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono">{task.assignedAgentId}</span>
                      <span aria-hidden="true">·</span>
                      <span>Risk: {task.riskCategory}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {task.tokensUsed} / {task.tokenBudget} tok
                      </span>
                      {task.verificationReceipt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-emerald-400">
                            Verified by {task.verificationReceipt.verifiedBy}
                          </span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Task Artifact & Independent QA Receipt */}
        <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-5">
          <h2 className="text-base font-semibold text-slate-100">
            Artifact &amp; Verification Receipt
          </h2>
          {!selectedTask ? (
            <p className="mt-4 text-sm text-slate-400">
              Select any task from the pipeline to inspect its signed artifact,
              idempotency key, and independent QA receipt.
            </p>
          ) : (
            <div className="mt-4 space-y-4">
              <div>
                <div className="text-sm font-semibold text-slate-100">
                  {selectedTask.title}
                </div>
                <div className="mt-1 font-mono text-xs text-slate-400">
                  {selectedTask.id} · assignee: {selectedTask.assignedAgentId} ·
                  key: {selectedTask.idempotencyKey}
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="flex items-center gap-1.5 font-medium text-slate-200">
                    <Terminal className="h-3.5 w-3.5 text-sky-400" />
                    Produced Artifact
                  </span>
                  {selectedTask.artifactSha256 && (
                    <span className="font-mono text-[11px] text-slate-500">
                      sha256:{selectedTask.artifactSha256.slice(0, 12)}
                    </span>
                  )}
                </div>
                <pre className="mt-2.5 overflow-x-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-slate-300">
                  {selectedTask.artifact ??
                    (selectedTask.approvalTicketId
                      ? 'Execution paused pending human owner sign-off in Approval Center (ASI09).'
                      : 'Artifact not yet generated.')}
                </pre>
              </div>

              {selectedTask.verificationReceipt ? (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/15 p-4 text-xs">
                  <div className="flex items-center justify-between text-emerald-300">
                    <span className="flex items-center gap-1.5 font-semibold">
                      <ShieldCheck className="h-4 w-4" />
                      Independent QA Receipt
                    </span>
                    <span className="font-mono tabular-nums">
                      {selectedTask.verificationReceipt.receiptSha256.slice(0, 14)}
                    </span>
                  </div>
                  <p className="mt-2 text-slate-300">
                    {selectedTask.verificationReceipt.notes}
                  </p>
                  <div className="mt-2 font-mono text-[11px] text-emerald-400/90">
                    Checks:{' '}
                    {selectedTask.verificationReceipt.checksPassed.join(' · ')}
                  </div>
                </div>
              ) : (
                selectedTask.approvalTicketId && (
                  <button
                    type="button"
                    onClick={onGoToApprovals}
                    className="min-h-[42px] w-full rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-300 hover:bg-amber-500/20"
                  >
                    Inspect Pending Ticket in Approval Center
                  </button>
                )
              )}

              {/* Live ASI03 Self-Verification Blocker Test */}
              <div className="border-t border-slate-800 pt-4">
                <button
                  type="button"
                  disabled={busy || state.company.emergencyStopped}
                  onClick={() => handleSelfVerifyTest(selectedTask)}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 disabled:opacity-50"
                >
                  <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                  <span>
                    Test ASI03 Self-Verify Block ({selectedTask.assignedAgentId})
                  </span>
                </button>
                {selfVerifyFeedback && (
                  <p className="mt-2 font-mono text-xs text-rose-300">
                    {selfVerifyFeedback}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
        </>
      )}
    </div>
  );
};
