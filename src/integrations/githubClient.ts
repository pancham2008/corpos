/**
 * CorpOS v4.0.0-stage4b Real GitHub REST API v3 Client (`src/integrations/githubClient.ts`).
 *
 * Uses native `fetch()` ONLY and reads `CORPOS_GITHUB_TOKEN` strictly from `process.env`
 * (never persisted in SQLite or audit logs).
 * - `listRepoIssues(owner, repo)` — fetches open repository issues
 * - `listFailedWorkflowRuns(owner, repo)` — fetches recent failed GitHub Actions runs
 * - `createPullRequest(...)` — enforces valid SHA-256 `EngineeringVerificationReceipt`,
 *   `policyEngine` (`GIT_PR` + daily cap), Outbound DLP, and appends verification receipt to PR body
 */

import { generateId, nowIso, sha256Hex } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import { evaluateActionPolicy } from '../core/policyEngine.ts';
import { scanForSecrets } from '../core/security.ts';
import type {
  EngineeringVerificationReceipt,
  GitHubIssueSummary,
  GitHubPullRequestSummary,
  GitHubWorkflowRunSummary,
} from '../core/types.ts';

const GITHUB_API_BASE = 'https://api.github.com';
const SAFE_SLUG_RE = /^[A-Za-z0-9_.-]+$/;

export interface GitHubClientOptions {
  token?: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface CreatePullRequestInput {
  owner: string;
  repo: string;
  title: string;
  head: string;
  base: string;
  body: string;
  actorId?: string;
  taskId?: string | null;
  ownerApproved?: boolean;
  verificationReceipt?: EngineeringVerificationReceipt | null;
}

export interface CreatePullRequestOutcome {
  ok: boolean;
  blockedByVerification?: boolean;
  blockedByPolicy?: boolean;
  blockedByDlp?: boolean;
  pullRequest?: GitHubPullRequestSummary;
  attachedBody?: string;
  error?: string;
}

function resolveToken(options: GitHubClientOptions): string | undefined {
  if (options.token && options.token.trim()) return options.token.trim();
  const env =
    options.env ??
    (typeof process !== 'undefined' && process.env ? process.env : {});
  const fromEnv = env.CORPOS_GITHUB_TOKEN?.trim();
  return fromEnv || undefined;
}

function assertRepoSlug(owner: string, repo: string): void {
  if (!SAFE_SLUG_RE.test(owner) || !SAFE_SLUG_RE.test(repo)) {
    throw new Error(
      `Invalid GitHub repository identifier "${owner}/${repo}".`,
    );
  }
}

export function parseRepoSlug(slug: string): { owner: string; repo: string } {
  const parts = String(slug || '')
    .trim()
    .split('/')
    .filter(Boolean);
  if (parts.length !== 2) {
    throw new Error(
      `Expected "<owner>/<repo>" format, received "${slug}".`,
    );
  }
  assertRepoSlug(parts[0], parts[1]);
  return { owner: parts[0], repo: parts[1] };
}

async function githubFetchJson<T>(
  endpointPath: string,
  init: RequestInit,
  options: GitHubClientOptions = {},
): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 8000;
  const token = resolveToken(options);

  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'CorpOS-v4-GitHubClient',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchImpl(`${GITHUB_API_BASE}${endpointPath}`, {
      ...init,
      headers,
      signal: controller.signal,
    });
    const text = await resp.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }

    if (!resp.ok) {
      const apiMsg =
        parsed && typeof parsed === 'object' && 'message' in parsed
          ? String((parsed as { message?: string }).message)
          : `HTTP ${resp.status}`;
      return {
        ok: false,
        status: resp.status,
        error: scanForSecrets(apiMsg).redactedText,
      };
    }

    return { ok: true, status: resp.status, data: parsed as T };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: 0,
      error: scanForSecrets(msg).redactedText,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Verifies that an EngineeringVerificationReceipt is well-formed, passing, and untampered.
 */
export async function verifyEngineeringReceipt(
  receipt: EngineeringVerificationReceipt | null | undefined,
): Promise<{ valid: boolean; reason?: string }> {
  if (!receipt || typeof receipt !== 'object') {
    return {
      valid: false,
      reason: 'Missing EngineeringVerificationReceipt — untested PRs are blocked.',
    };
  }
  if (!receipt.commitHash || !receipt.branch || !receipt.taskId) {
    return {
      valid: false,
      reason: 'Incomplete EngineeringVerificationReceipt (commitHash, branch, or taskId missing).',
    };
  }
  if (receipt.testExitCode !== 0) {
    return {
      valid: false,
      reason: `Verification receipt shows failing testExitCode=${receipt.testExitCode}.`,
    };
  }
  if (receipt.secretsFound !== 0) {
    return {
      valid: false,
      reason: `Verification receipt shows secretsFound=${receipt.secretsFound}.`,
    };
  }
  if (
    typeof receipt.receiptSha256 !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(receipt.receiptSha256)
  ) {
    return {
      valid: false,
      reason: 'Invalid SHA-256 format on EngineeringVerificationReceipt.',
    };
  }

  const canonical = JSON.stringify({
    taskId: receipt.taskId,
    actorId: receipt.actorId,
    branch: receipt.branch,
    commitHash: receipt.commitHash,
    testCommand: receipt.testCommand,
    testExitCode: receipt.testExitCode,
    scannedFilesCount: receipt.scannedFilesCount,
    secretsFound: receipt.secretsFound,
    verifiedBy: receipt.verifiedBy,
    verifiedAt: receipt.verifiedAt,
  });
  const expected = await sha256Hex(canonical);
  if (expected !== receipt.receiptSha256) {
    return {
      valid: false,
      reason: 'EngineeringVerificationReceipt SHA-256 digest mismatch (tampering detected).',
    };
  }

  return { valid: true };
}

/**
 * Lists open GitHub issues (excluding pull requests) for `<owner>/<repo>`.
 */
export async function listRepoIssues(
  owner: string,
  repo: string,
  options: GitHubClientOptions = {},
): Promise<{ ok: boolean; issues: GitHubIssueSummary[]; error?: string }> {
  assertRepoSlug(owner, repo);
  const resp = await githubFetchJson<
    Array<{
      number: number;
      title: string;
      state: string;
      html_url: string;
      pull_request?: unknown;
      user?: { login?: string };
      labels?: Array<{ name?: string }>;
      updated_at?: string;
    }>
  >(`/repos/${owner}/${repo}/issues?state=open&per_page=20`, { method: 'GET' }, options);

  if (!resp.ok || !Array.isArray(resp.data)) {
    return {
      ok: false,
      issues: [],
      error: resp.error ?? `GitHub issues request failed (HTTP ${resp.status})`,
    };
  }

  const issues: GitHubIssueSummary[] = resp.data
    .filter((item) => !item.pull_request)
    .map((item) => ({
      number: item.number,
      title: item.title,
      state: item.state,
      url: item.html_url,
      author: item.user?.login ?? 'unknown',
      labels: (item.labels ?? [])
        .map((l) => l.name ?? '')
        .filter(Boolean),
      updatedAt: item.updated_at ?? nowIso(),
    }));

  return { ok: true, issues };
}

/**
 * Lists recent failed GitHub Actions workflow runs for `<owner>/<repo>`.
 */
export async function listFailedWorkflowRuns(
  owner: string,
  repo: string,
  options: GitHubClientOptions = {},
): Promise<{ ok: boolean; runs: GitHubWorkflowRunSummary[]; error?: string }> {
  assertRepoSlug(owner, repo);
  const resp = await githubFetchJson<{
    workflow_runs?: Array<{
      id: number;
      name?: string;
      head_branch?: string;
      conclusion?: string | null;
      status?: string;
      html_url?: string;
      created_at?: string;
    }>;
  }>(
    `/repos/${owner}/${repo}/actions/runs?status=failure&per_page=10`,
    { method: 'GET' },
    options,
  );

  if (!resp.ok || !resp.data) {
    return {
      ok: false,
      runs: [],
      error: resp.error ?? `GitHub workflow runs request failed (HTTP ${resp.status})`,
    };
  }

  const runs: GitHubWorkflowRunSummary[] = (resp.data.workflow_runs ?? []).map(
    (run) => ({
      id: run.id,
      name: run.name ?? `Run #${run.id}`,
      headBranch: run.head_branch ?? 'unknown',
      conclusion: run.conclusion ?? 'failure',
      status: run.status ?? 'completed',
      url: run.html_url ?? `https://github.com/${owner}/${repo}/actions/runs/${run.id}`,
      createdAt: run.created_at ?? nowIso(),
    }),
  );

  return { ok: true, runs };
}

/**
 * Formats the immutable SHA-256 verification footer appended to every CorpOS Pull Request.
 */
export function formatVerificationReceiptFooter(
  receipt: EngineeringVerificationReceipt,
): string {
  return [
    '',
    '---',
    '### CorpOS Engineering Verification Receipt',
    `- **Receipt SHA-256:** \`${receipt.receiptSha256}\``,
    `- **Commit Hash:** \`${receipt.commitHash}\``,
    `- **Isolated Branch:** \`${receipt.branch}\``,
    `- **Test Command:** \`${receipt.testCommand}\` (exit code \`${receipt.testExitCode}\`)`,
    `- **Security Scan:** \`${receipt.scannedFilesCount}\` file(s) scanned, \`${receipt.secretsFound}\` secret(s) found`,
    `- **Verified By:** \`${receipt.verifiedBy}\` at \`${receipt.verifiedAt}\``,
  ].join('\n');
}

/**
 * Creates a GitHub Pull Request after verifying:
 * 1. Valid SHA-256 `EngineeringVerificationReceipt` (blocks untested PRs!)
 * 2. Policy Engine (`GIT_PR` rule + daily cap)
 * 3. Outbound DLP secret scan
 * 4. Automatic attachment of the verification receipt to PR body
 */
export async function createPullRequest(
  orchestrator: CorpOSOrchestrator,
  input: CreatePullRequestInput,
  options: GitHubClientOptions = {},
): Promise<CreatePullRequestOutcome> {
  const startedAt = Date.now();
  const actorId = input.actorId ?? 'eng-dev';
  assertRepoSlug(input.owner, input.repo);

  // 1. Mandatory EngineeringVerificationReceipt gate (blocks untested PRs)
  const verification = await verifyEngineeringReceipt(input.verificationReceipt);
  if (!verification.valid || !input.verificationReceipt) {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: `github:${input.owner}/${input.repo}#pr`,
      outcome: 'DENY',
      details: `Blocked PR creation "${input.title}": ${verification.reason}`,
    });
    return {
      ok: false,
      blockedByVerification: true,
      error: verification.reason,
    };
  }

  // 2. Policy Engine (`GIT_PR` rule + daily cap)
  const policy = evaluateActionPolicy(orchestrator.getState(), {
    actorId,
    actionCategory: 'GIT_PR',
    targetScope: `branch:${input.head}`,
    estimatedSpendInr: 0,
  });

  if (
    policy.verdict !== 'AUTO_ALLOW' &&
    !(policy.verdict === 'REQUIRE_OWNER_APPROVAL' && input.ownerApproved)
  ) {
    await orchestrator.appendAudit({
      actorId,
      eventType:
        policy.verdict === 'DENY' || policy.verdict === 'DENY_SPEND_LIMIT'
          ? 'SECURITY_DENY'
          : 'POLICY_EVALUATED',
      targetId: `github:${input.owner}/${input.repo}:${input.head}`,
      outcome: policy.verdict === 'REQUIRE_OWNER_APPROVAL' ? 'PAUSED' : 'DENY',
      details: policy.reason,
    });
    return {
      ok: false,
      blockedByPolicy: true,
      error: policy.reason,
    };
  }

  // 3. Outbound DLP check on PR title & body before leaving the machine
  const attachedBody = `${input.body.trim()}${formatVerificationReceiptFooter(input.verificationReceipt)}`;
  const dlp = scanForSecrets(`${input.title}\n${attachedBody}`);
  if (!dlp.clean) {
    const labels = dlp.findings.map((m) => m.label).join(', ');
    await orchestrator.appendAudit({
      actorId,
      eventType: 'DLP_BLOCK',
      targetId: `github:${input.owner}/${input.repo}`,
      outcome: 'DENY',
      details: `Outbound DLP blocked GitHub PR creation containing secret pattern(s): ${labels}.`,
    });
    return {
      ok: false,
      blockedByDlp: true,
      error: `Outbound DLP blocked secret(s) in Pull Request payload: ${labels}`,
    };
  }

  const token = resolveToken(options);
  if (!token) {
    return {
      ok: false,
      error: 'Missing CORPOS_GITHUB_TOKEN in process.env — cannot create GitHub Pull Request.',
    };
  }

  // 4. Submit Pull Request to GitHub REST API v3
  const resp = await githubFetchJson<{
    number: number;
    title: string;
    html_url: string;
    state: string;
    created_at?: string;
  }>(
    `/repos/${input.owner}/${input.repo}/pulls`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: input.title,
        head: input.head,
        base: input.base,
        body: attachedBody,
      }),
    },
    { ...options, token },
  );

  if (!resp.ok || !resp.data) {
    await orchestrator.storage.appendToolExecution({
      execId: generateId('exec'),
      toolId: 'code.patch',
      agentId: actorId,
      taskId: input.taskId ?? input.verificationReceipt.taskId,
      actionCategory: 'GIT_PR',
      policyVerdict: policy.verdict,
      status: 'FAILED',
      latencyMs: Date.now() - startedAt,
      attempts: 1,
      errorMessage: resp.error ?? `GitHub PR creation failed (HTTP ${resp.status})`,
      createdAt: nowIso(),
    });
    return {
      ok: false,
      error: resp.error ?? `GitHub PR creation failed (HTTP ${resp.status})`,
    };
  }

  const pr: GitHubPullRequestSummary = {
    number: resp.data.number,
    title: resp.data.title,
    url: resp.data.html_url,
    head: input.head,
    base: input.base,
    state: resp.data.state ?? 'open',
    receiptSha256: input.verificationReceipt.receiptSha256,
    createdAt: resp.data.created_at ?? nowIso(),
  };

  await orchestrator.storage.appendToolExecution({
    execId: generateId('exec'),
    toolId: 'code.patch',
    agentId: actorId,
    taskId: input.taskId ?? input.verificationReceipt.taskId,
    actionCategory: 'GIT_PR',
    policyVerdict: policy.verdict,
    status: 'SUCCESS',
    latencyMs: Date.now() - startedAt,
    attempts: 1,
    errorMessage: null,
    createdAt: nowIso(),
  });

  await orchestrator.appendAudit({
    actorId,
    eventType: 'GITHUB_PR_CREATED',
    targetId: `${input.owner}/${input.repo}#${pr.number}`,
    outcome: 'ALLOW',
    details: `Opened GitHub PR #${pr.number} (${input.head} -> ${input.base}) with verified receipt ${pr.receiptSha256.slice(0, 16)}.`,
  });

  return {
    ok: true,
    pullRequest: pr,
    attachedBody,
  };
}
