import React, { useMemo, useState } from 'react';
import {
  ExternalLink,
  GitBranch,
  GitPullRequest,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { PROTECTED_FILE_LOCK_PATHS } from '../core/policyEngine.ts';
import type {
  GitHubIssueSummary,
  GitHubWorkflowRunSummary,
  MemoryEntry,
  PersistedCorpState,
  ResearchBrief,
  ResearchSourceMode,
} from '../core/types.ts';

export interface GitHubOpsSnapshot {
  repo: string;
  issues: GitHubIssueSummary[];
  runs: GitHubWorkflowRunSummary[];
  issuesError?: string;
  runsError?: string;
  fetchedAt: string;
}

interface EngineeringResearchViewProps {
  state: PersistedCorpState;
  busy: boolean;
  onRunResearch: (input: {
    query: string;
    source: ResearchSourceMode;
    rssUrl?: string;
  }) => Promise<ResearchBrief | null>;
  onFetchGitHubOps: (repoSlug: string) => Promise<GitHubOpsSnapshot | null>;
  onGoToSecurity: () => void;
}

function getSafeExternalHref(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s)>"']+/g) ?? [];
  const seen = new Set<string>();
  const safeUrls: string[] = [];
  for (const raw of matches) {
    const trimmed = raw.replace(/[.,;]+$/, '');
    const safe = getSafeExternalHref(trimmed);
    if (safe && !seen.has(safe)) {
      seen.add(safe);
      safeUrls.push(safe);
    }
  }
  return safeUrls;
}

function formatShortTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const EngineeringResearchView: React.FC<EngineeringResearchViewProps> = ({
  state,
  busy,
  onRunResearch,
  onFetchGitHubOps,
  onGoToSecurity,
}) => {
  const [researchQuery, setResearchQuery] = useState('');
  const [researchSource, setResearchSource] =
    useState<ResearchSourceMode>('auto');
  const [rssUrl, setRssUrl] = useState('');
  const [lastBrief, setLastBrief] = useState<ResearchBrief | null>(null);
  const [researchValidation, setResearchValidation] = useState<string | null>(
    null,
  );

  const [repoSlug, setRepoSlug] = useState('octocat/Hello-World');
  const [githubSnapshot, setGithubSnapshot] =
    useState<GitHubOpsSnapshot | null>(null);
  const [githubValidation, setGithubValidation] = useState<string | null>(null);
  const [loadingGithub, setLoadingGithub] = useState(false);

  const engineeringEvents = useMemo(() => {
    const targetTypes = new Set([
      'CODE_PATCH_COMMITTED',
      'RECOVERY_ROLLBACK',
      'GITHUB_PR_CREATED',
      'SECURITY_DENY',
      'DLP_BLOCK',
    ]);
    return [...state.auditLog]
      .filter((entry) => targetTypes.has(entry.eventType))
      .reverse()
      .slice(0, 12);
  }, [state.auditLog]);

  const savedResearchBriefs = useMemo<MemoryEntry[]>(() => {
    return [...state.memoryEntries]
      .filter(
        (entry) =>
          entry.trustLevel === 'EXTERNAL_UNTRUSTED' &&
          entry.tags.includes('research'),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 10);
  }, [state.memoryEntries]);

  const gitPrPolicy = useMemo(
    () => state.policyRules.find((r) => r.actionCategory === 'GIT_PR') ?? null,
    [state.policyRules],
  );
  const gitPrDailyUsed = useMemo(() => {
    const todayPrefix = new Date().toISOString().slice(0, 10);
    return state.toolExecutions.filter(
      (exec) =>
        exec.actionCategory === 'GIT_PR' &&
        exec.status === 'SUCCESS' &&
        exec.createdAt.startsWith(todayPrefix),
    ).length;
  }, [state.toolExecutions]);
  const gitCommitPolicy = useMemo(
    () =>
      state.policyRules.find((r) => r.actionCategory === 'GIT_COMMIT') ?? null,
    [state.policyRules],
  );
  const fileEditPolicy = useMemo(
    () =>
      state.policyRules.find((r) => r.actionCategory === 'FILE_EDIT') ?? null,
    [state.policyRules],
  );
  const openDlqCount = useMemo(
    () =>
      state.deadLetterQueue.filter(
        (d) => d.status === 'OPEN' || d.status === 'RETRIED',
      ).length,
    [state.deadLetterQueue],
  );

  const handleResearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResearchValidation(null);
    if (researchQuery.trim().length < 2) {
      setResearchValidation('Enter a research query of at least 2 characters.');
      return;
    }
    if (researchSource === 'rss' && rssUrl.trim()) {
      if (!getSafeExternalHref(rssUrl.trim())) {
        setResearchValidation(
          'RSS/URL override must be a valid http:// or https:// URL.',
        );
        return;
      }
    }
    const brief = await onRunResearch({
      query: researchQuery.trim(),
      source: researchSource,
      rssUrl: researchSource === 'rss' && rssUrl.trim() ? rssUrl.trim() : undefined,
    });
    if (brief) {
      setLastBrief(brief);
    }
  };

  const handleGithubFetch = async (e: React.FormEvent) => {
    e.preventDefault();
    setGithubValidation(null);
    const trimmed = repoSlug.trim();
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(trimmed)) {
      setGithubValidation('Enter a valid repository slug in "<owner>/<repo>" format.');
      return;
    }
    setLoadingGithub(true);
    try {
      const snap = await onFetchGitHubOps(trimmed);
      if (snap) {
        setGithubSnapshot(snap);
      }
    } finally {
      setLoadingGithub(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Row 1: Protected-File Lock & Autonomous Engineering Executions */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
                <Lock className="h-4 w-4 text-emerald-400" />
                <span>Protected-File Lock (L0–L5)</span>
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Unbreakable code-runner guard: autonomous branches (
                <span className="font-mono text-slate-300">corpos/auto-*</span>)
                are hard-blocked from mutating security, policy, workflow, env,
                or verification suite files at every autonomy level.
              </p>
            </div>
            <span className="shrink-0 font-mono text-xs font-semibold text-emerald-400">
              LOCKED
            </span>
          </div>

          <div className="mt-4 divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-[#090D16]">
            {PROTECTED_FILE_LOCK_PATHS.map((lockedPath) => (
              <div
                key={lockedPath}
                className="flex items-center justify-between gap-2 px-3.5 py-2 text-xs"
              >
                <span className="truncate font-mono text-slate-200">
                  {lockedPath}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-emerald-400">
                  DENY L0–L5
                </span>
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-3 text-xs text-slate-400">
            <span className="font-mono tabular-nums">
              Autonomy L{state.company.autonomyLevel} · DLQ Open: {openDlqCount}
            </span>
            <button
              type="button"
              onClick={onGoToSecurity}
              className="font-medium text-sky-400 underline-offset-4 hover:underline"
            >
              Manage Policies &amp; DLQ
            </button>
          </div>
        </div>

        {/* Autonomous Branch, Patch & Rollback Feed */}
        <div className="rounded-xl border border-slate-800 bg-[#0F1624] p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
                <GitBranch className="h-4 w-4 text-sky-400" />
                <span>Autonomous Branch, Patch &amp; Rollback Log</span>
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Tracks verified commits, pre-commit secret blocks, protected-file
                denials, and automatic safe rollbacks.
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-400">
              {engineeringEvents.length} recent events
            </span>
          </div>

          {engineeringEvents.length === 0 ? (
            <div className="mt-5 rounded-lg border border-dashed border-slate-800 bg-[#090D16] p-6 text-center">
              <p className="text-sm font-medium text-slate-300">
                No autonomous engineering commits or rollbacks recorded yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Every code patch runs inside an isolated{' '}
                <span className="font-mono text-slate-400">corpos/auto-*</span>{' '}
                branch, undergoes CISO secret scanning and real test execution,
                and automatically rolls back on failure.
              </p>
            </div>
          ) : (
            <div className="mt-4 divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-[#090D16]">
              {engineeringEvents.map((ev) => {
                const outcomeColor =
                  ev.eventType === 'CODE_PATCH_COMMITTED' ||
                  ev.eventType === 'GITHUB_PR_CREATED'
                    ? 'text-emerald-400'
                    : ev.eventType === 'RECOVERY_ROLLBACK'
                      ? 'text-amber-400'
                      : 'text-rose-400';
                return (
                  <div key={ev.id} className="px-4 py-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className={`font-mono font-semibold ${outcomeColor}`}>
                        {ev.eventType}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {ev.actorId} · {formatShortTime(ev.timestamp)}
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-slate-300">
                      {ev.details}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Row 2: GitHub Issues, Failed CI Runs & PR Verification Readiness */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <GitPullRequest className="h-4 w-4 text-sky-400" />
              <span>GitHub Issues, CI Runs &amp; PR Readiness</span>
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Live GitHub REST API v3 inspection. Pull request creation is
              hard-gated by a valid SHA-256 EngineeringVerificationReceipt,
              policy caps, and Outbound DLP.
            </p>
          </div>

          <form
            onSubmit={handleGithubFetch}
            className="flex flex-wrap items-center gap-2"
          >
            <label htmlFor="github-repo-input" className="sr-only">
              GitHub Repository Slug
            </label>
            <input
              id="github-repo-input"
              type="text"
              value={repoSlug}
              onChange={(e) => {
                setRepoSlug(e.target.value);
                if (githubValidation) setGithubValidation(null);
              }}
              placeholder="owner/repo"
              className="min-h-[40px] w-56 rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || loadingGithub}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3.5 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingGithub ? 'animate-spin' : ''}`}
              />
              <span>Fetch Issues &amp; CI Runs</span>
            </button>
          </form>
        </div>

        {githubValidation && (
          <p role="alert" className="mt-3 text-xs font-medium text-rose-400">
            {githubValidation}
          </p>
        )}

        {/* PR Readiness Strip */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              FILE_EDIT / GIT_COMMIT Policy
            </div>
            <div className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-slate-100">
              {fileEditPolicy ? `Min L${fileEditPolicy.minAutonomyLevel}` : 'N/A'}{' '}
              ·{' '}
              {gitCommitPolicy
                ? `Commit L${gitCommitPolicy.minAutonomyLevel}`
                : 'N/A'}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Branch scope: <span className="font-mono">corpos/auto-*</span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              GIT_PR Daily Cap &amp; Gate
            </div>
            <div className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-slate-100">
              {gitPrPolicy
                ? `${gitPrDailyUsed} / ${gitPrPolicy.maxPerDay} used`
                : 'Unconfigured'}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {gitPrPolicy
                ? `Min L${gitPrPolicy.minAutonomyLevel} · ${gitPrPolicy.autoApprove ? 'Auto within Cap' : 'Owner Approval Required'}`
                : 'Configure in Security & Policies'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              PR Verification Guard
            </div>
            <div className="mt-1.5 flex items-center gap-1.5 font-mono text-sm font-semibold text-emerald-400">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>SHA-256 Receipt Mandatory</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Untested PRs are blocked before GitHub API call
            </div>
          </div>
        </div>

        {/* Live GitHub Issues & Failed CI Runs Results */}
        {githubSnapshot && (
          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">
                  Open Issues ({githubSnapshot.repo})
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {githubSnapshot.issues.length} found
                </span>
              </div>
              {githubSnapshot.issuesError ? (
                <p className="mt-3 text-xs text-amber-300">
                  {githubSnapshot.issuesError}
                </p>
              ) : githubSnapshot.issues.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">
                  No open issues returned for {githubSnapshot.repo}.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-slate-800/70">
                  {githubSnapshot.issues.slice(0, 8).map((issue) => {
                    const safeHref = getSafeExternalHref(issue.url);
                    return (
                      <div key={issue.number} className="py-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-medium text-slate-200">
                            <span className="font-mono text-slate-400">
                              #{issue.number}
                            </span>{' '}
                            {issue.title}
                          </span>
                          {safeHref && (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex shrink-0 items-center gap-1 text-sky-400 hover:underline"
                            >
                              <span>Open</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-slate-500">
                          @{issue.author}
                          {issue.labels.length > 0
                            ? ` · ${issue.labels.join(', ')}`
                            : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">
                  Failed Workflow Runs ({githubSnapshot.repo})
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {githubSnapshot.runs.length} failed
                </span>
              </div>
              {githubSnapshot.runsError ? (
                <p className="mt-3 text-xs text-amber-300">
                  {githubSnapshot.runsError}
                </p>
              ) : githubSnapshot.runs.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">
                  No failed workflow runs returned for {githubSnapshot.repo}.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-slate-800/70">
                  {githubSnapshot.runs.slice(0, 8).map((run) => {
                    const safeHref = getSafeExternalHref(run.url);
                    return (
                      <div key={run.id} className="py-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-medium text-slate-200">
                            {run.name}
                          </span>
                          {safeHref && (
                            <a
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex shrink-0 items-center gap-1 text-sky-400 hover:underline"
                            >
                              <span>Logs</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-slate-500">
                          branch:{run.headBranch} · {run.conclusion} ·{' '}
                          {formatShortTime(run.createdAt)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Row 3: Live Cited Research Engine (EXTERNAL_UNTRUSTED) */}
      <section className="rounded-xl border border-slate-800 bg-[#0F1624] p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <Search className="h-4 w-4 text-sky-400" />
              <span>Live Cited Research Briefs</span>
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Auto-fallback chain: Tavily → GitHub Search → Public RSS/URL (50 KB
              cap, 8s timeout, SSRF guard, prompt-injection stripping). Zero
              fabricated URLs on failure.
            </p>
          </div>
          <span className="font-mono text-xs font-semibold text-amber-400">
            PROVENANCE: EXTERNAL_UNTRUSTED
          </span>
        </div>

        <form onSubmit={handleResearchSubmit} className="mt-5 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row">
            <label htmlFor="research-query-input" className="sr-only">
              Research Query
            </label>
            <input
              id="research-query-input"
              type="text"
              value={researchQuery}
              onChange={(e) => {
                setResearchQuery(e.target.value);
                if (researchValidation) setResearchValidation(null);
              }}
              placeholder="e.g., node sqlite zero-dependency local-first patterns"
              className="min-h-[42px] flex-1 rounded-lg border border-slate-700 bg-[#090D16] px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <label htmlFor="research-source-select" className="sr-only">
              Research Source Mode
            </label>
            <select
              id="research-source-select"
              value={researchSource}
              onChange={(e) =>
                setResearchSource(e.target.value as ResearchSourceMode)
              }
              className="min-h-[42px] rounded-lg border border-slate-700 bg-[#090D16] px-3 py-2 text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
            >
              <option value="auto">Auto (Tavily → GitHub → RSS)</option>
              <option value="tavily">Tavily Search</option>
              <option value="github">GitHub Search</option>
              <option value="rss">Public RSS / URL</option>
            </select>
            <button
              type="submit"
              disabled={busy || state.company.emergencyStopped}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 whitespace-nowrap"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Run Cited Research</span>
            </button>
          </div>

          {researchSource === 'rss' && (
            <div>
              <label
                htmlFor="research-rss-url"
                className="block text-xs text-slate-400"
              >
                Optional Public RSS/Atom Feed URL (SSRF-guarded)
              </label>
              <input
                id="research-rss-url"
                type="url"
                value={rssUrl}
                onChange={(e) => setRssUrl(e.target.value)}
                placeholder="https://hnrss.org/newest?q=sqlite"
                className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-700 bg-[#090D16] px-3 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
          )}

          {researchValidation && (
            <p role="alert" className="text-xs font-medium text-rose-400">
              {researchValidation}
            </p>
          )}
        </form>

        {/* Latest Research Execution Outcome */}
        {lastBrief && (
          <div
            className={`mt-5 rounded-lg border p-4 text-xs ${
              lastBrief.ok
                ? 'border-amber-500/30 bg-amber-950/15'
                : 'border-rose-500/30 bg-rose-950/15'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-semibold text-slate-100">
                <ShieldAlert className="h-4 w-4 text-amber-400" />
                <span>
                  {lastBrief.ok
                    ? `Fetched ${lastBrief.citations.length} citation(s) via ${lastBrief.sourceUsed.toUpperCase()}`
                    : 'Live fetch failed (0 fabricated URLs)'}
                </span>
              </span>
              <span className="font-mono text-[11px] text-amber-300 tabular-nums">
                {lastBrief.trustLevel} · stripped:{' '}
                {lastBrief.injectionsStrippedTotal} ·{' '}
                {formatShortTime(lastBrief.fetchedAt)}
              </span>
            </div>

            {lastBrief.error && (
              <p className="mt-2 font-mono text-rose-300">{lastBrief.error}</p>
            )}

            {lastBrief.citations.length > 0 && (
              <div className="mt-3 divide-y divide-slate-800/70">
                {lastBrief.citations.map((cit, idx) => {
                  const safeHref = getSafeExternalHref(cit.url);
                  return (
                    <div key={`${cit.url}-${idx}`} className="py-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium text-slate-100">
                          {cit.title}
                        </span>
                        {safeHref && (
                          <a
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center gap-1 text-sky-400 hover:underline"
                          >
                            <span>Source</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      <p className="mt-1 text-slate-300">{cit.excerpt}</p>
                      <div className="mt-1 font-mono text-[11px] text-slate-500">
                        {cit.source} · {cit.url}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Saved Memory Research Briefs */}
        <div className="mt-6">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-200">
              Persisted Research Memory Entries
            </span>
            <span className="font-mono tabular-nums text-slate-500">
              {savedResearchBriefs.length} saved
            </span>
          </div>

          {savedResearchBriefs.length === 0 ? (
            <div className="mt-3 rounded-lg border border-dashed border-slate-800 bg-[#090D16] p-6 text-center">
              <p className="text-sm font-medium text-slate-300">
                No external research briefs stored yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Run a query above or via{' '}
                <span className="font-mono text-slate-400">
                  node cli.mjs research &quot;&lt;query&gt;&quot;
                </span>
                . Verified briefs are saved with{' '}
                <span className="font-mono text-amber-400">
                  EXTERNAL_UNTRUSTED
                </span>{' '}
                provenance and clickable source URLs.
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              {savedResearchBriefs.map((entry) => {
                const links = extractUrlsFromText(entry.content);
                return (
                  <article
                    key={entry.id}
                    className="rounded-lg border border-slate-800 bg-[#090D16] p-4 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold text-slate-100">
                        {entry.title}
                      </h3>
                      <span className="font-mono text-[11px] text-amber-400">
                        {entry.trustLevel} · {entry.authorAgentId} ·{' '}
                        {formatShortTime(entry.createdAt)}
                      </span>
                    </div>
                    <pre className="mt-2.5 max-h-40 overflow-y-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-slate-300">
                      {entry.content}
                    </pre>
                    {links.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-800 pt-2.5">
                        <span className="text-[11px] font-medium text-slate-400">
                          Cited URLs:
                        </span>
                        {links.slice(0, 6).map((url) => (
                          <a
                            key={url}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex max-w-[260px] items-center gap-1 truncate font-mono text-[11px] text-sky-400 hover:underline"
                          >
                            <span className="truncate">{url}</span>
                            <ExternalLink className="h-3 w-3 shrink-0" />
                          </a>
                        ))}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
