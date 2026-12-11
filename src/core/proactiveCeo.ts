/**
 * CorpOS v4.0.0-stage4c Proactive AI CEO Discovery Engine (`src/core/proactiveCeo.ts`).
 *
 * Continuous executive loop:
 *   DISCOVER -> ANALYZE -> PLAN -> DECIDE -> DELEGATE -> EXECUTE -> VERIFY -> RECORD -> OPTIMIZE
 *
 * - Immediately halts on Emergency Kill Switch (`emergencyStopped`) or L0 (`autonomyLevel === 0`).
 * - Scans 6 real operational signal sources (zero fabricated signals):
 *   1. Stalled or unfinished `tasks` / `objectives` in SQLite
 *   2. `OPEN` items in `dead_letter_queue`
 *   3. Unqualified `crm_leads` (`stage === 'NEW'`) & `DRAFT` items in `content_calendar`
 *   4. Security or Data Quality alerts from `sec-ciso` / `data-quality`
 *   5. Free-tier quota warnings (> 80% daily usage in `quota_ledger`)
 *   6. Optional GitHub open issues & failed CI workflow runs (via `githubClient`)
 * - Deduplicates every discovered action with deterministic `idempotency_key`:
 *   `discover:<source>:<ref>:<YYYY-MM-DD>`
 * - Enforces hard `maxAutoTasks` cap (default 5 per cycle) and routes every proposed
 *   action through `policyEngine` (L0–L5).
 * - Strictly separates `observedFacts`, `createdTasks`, `skippedByPolicy`, and `escalations`.
 */

import { runDataQualityAudit } from './analytics.ts';
import { generateId, sha256Canonical } from './crypto.ts';
import type { CorpOSOrchestrator } from './orchestrator.ts';
import { evaluateActionPolicy } from './policyEngine.ts';
import type {
  CeoDiscoveryReport,
  CeoEscalation,
  CeoObservedFact,
  CeoPolicySkip,
  CeoSignalSource,
  DepartmentId,
  ObjectiveSpec,
  PolicyActionCategory,
  Task,
} from './types.ts';
import {
  listFailedWorkflowRuns,
  listRepoIssues,
  parseRepoSlug,
} from '../integrations/githubClient.ts';

export interface ProactiveDiscoveryOptions {
  repo?: string;
  maxAutoTasks?: number;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: Date;
}

interface CandidateSignal extends CeoObservedFact {
  taskTitle: string;
  taskDescription: string;
  targetScope: string;
  riskCategory: Task['riskCategory'];
}

function dateBucketUtc(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function sanitizeKeySegment(raw: string): string {
  return String(raw || 'ref')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'ref';
}

function buildDiscoveryIdempotencyKey(
  source: CeoSignalSource,
  refId: string,
  dayBucket: string,
): string {
  return `discover:${source}:${sanitizeKeySegment(refId)}:${dayBucket}`;
}

async function ensureDailyDiscoveryObjective(
  orchestrator: CorpOSOrchestrator,
  dayBucket: string,
  ranAt: string,
): Promise<ObjectiveSpec> {
  const objKey = `discover:ceo-loop:${dayBucket}`;
  const existing = orchestrator
    .getState()
    .objectives.find((o) => o.idempotencyKey === objKey);
  if (existing) {
    return existing;
  }

  const state = orchestrator.getState();
  const objectiveId = generateId('obj-ceo');
  const title = `Proactive CEO Discovery Cycle (${dayBucket})`;
  const description =
    'Autonomous executive signal scan across operations, DLQ, CRM, content, security/data-quality, free-tier quotas, and GitHub CI.';
  const specSha256 = await sha256Canonical({
    idempotencyKey: objKey,
    title,
    description,
    requestedBy: 'exec-ceo',
    priority: 'HIGH',
    autonomySnapshot: state.company.autonomyLevel,
  });

  const objective: ObjectiveSpec = {
    id: objectiveId,
    idempotencyKey: objKey,
    title,
    description,
    requestedBy: 'exec-ceo',
    priority: 'HIGH',
    autonomySnapshot: state.company.autonomyLevel,
    status: 'ACTIVE',
    specSha256,
    createdAt: ranAt,
    updatedAt: ranAt,
  };

  await orchestrator.storage.upsertObjective(objective);
  return objective;
}

export async function runProactiveDiscoveryCycle(
  orchestrator: CorpOSOrchestrator,
  options: ProactiveDiscoveryOptions = {},
): Promise<CeoDiscoveryReport> {
  const nowDate = options.now ?? new Date();
  const ranAt = nowDate.toISOString();
  const dayBucket = dateBucketUtc(nowDate);
  const cycleId = generateId('ceo-disc');
  const maxAutoTasks = Math.max(
    1,
    Math.min(20, Math.floor(options.maxAutoTasks ?? 5)),
  );
  const state = orchestrator.getState();
  const repoChecked = options.repo?.trim() || null;

  // Immediate halt on Emergency Kill Switch
  if (state.company.emergencyStopped) {
    await orchestrator.appendAudit({
      actorId: 'exec-ceo',
      eventType: 'CEO_DISCOVERY',
      targetId: cycleId,
      outcome: 'DENY',
      details: `Proactive CEO discovery halted immediately: Emergency Kill Switch is active.`,
    });
    return {
      cycleId,
      ranAt,
      autonomyLevel: state.company.autonomyLevel,
      halted: true,
      haltedReason: 'EMERGENCY_KILL_SWITCH',
      maxAutoTasks,
      repoChecked,
      observedFacts: [],
      createdTasks: [],
      skippedByPolicy: [],
      escalations: [
        {
          source: 'security_dq_alert',
          refId: 'kill-switch',
          reason: 'Emergency Kill Switch is engaged.',
          recommendedOwnerAction:
            'Inspect audit log and resume operations before running proactive CEO cycles.',
        },
      ],
      deduplicatedCount: 0,
    };
  }

  // Immediate halt on L0 Disabled mode
  if (state.company.autonomyLevel === 0) {
    await orchestrator.appendAudit({
      actorId: 'exec-ceo',
      eventType: 'CEO_DISCOVERY',
      targetId: cycleId,
      outcome: 'PAUSED',
      details: `Proactive CEO discovery aborted: Autonomy Level is L0 (Disabled).`,
    });
    return {
      cycleId,
      ranAt,
      autonomyLevel: 0,
      halted: true,
      haltedReason: 'AUTONOMY_DISABLED_L0',
      maxAutoTasks,
      repoChecked,
      observedFacts: [],
      createdTasks: [],
      skippedByPolicy: [],
      escalations: [],
      deduplicatedCount: 0,
    };
  }

  const candidates: CandidateSignal[] = [];
  const escalations: CeoEscalation[] = [];

  // --------------------------------------------------------------------------
  // Signal Source 1: Stalled or unfinished tasks / objectives in SQLite
  // (Exclude previously created `discover:*` tasks to prevent self-trigger loops)
  // --------------------------------------------------------------------------
  const unfinishedTasks = state.tasks.filter(
    (t) =>
      !t.idempotencyKey.startsWith('discover:') &&
      (t.status === 'FAILED' ||
        t.status === 'ESCALATED' ||
        t.status === 'IN_PROGRESS' ||
        t.status === 'QUEUED' ||
        t.status === 'PROPOSED'),
  );
  for (const task of unfinishedTasks) {
    const idempotencyKey = buildDiscoveryIdempotencyKey(
      'unfinished_task',
      task.id,
      dayBucket,
    );
    const severity =
      task.status === 'FAILED' || task.status === 'ESCALATED' ? 'HIGH' : 'MEDIUM';
    candidates.push({
      source: 'unfinished_task',
      refId: task.id,
      severity,
      summary: `Unfinished task "${task.title}" (${task.status}, owner: ${task.assignedAgentId}).`,
      idempotencyKey,
      proposedActionCategory: 'FILE_READ',
      targetDepartment: task.department,
      assignedAgentId: 'ops-sre',
      taskTitle: `Unblock & track unfinished task: ${task.title.slice(0, 72)}`,
      taskDescription: `Investigate stalled/unfinished task ${task.id} (${task.status}) assigned to ${task.assignedAgentId} and report concrete remediation.`,
      targetScope: `workspace/tasks/${task.id}`,
      riskCategory: 'LOW',
    });
  }

  // --------------------------------------------------------------------------
  // Signal Source 2: OPEN items in dead_letter_queue
  // --------------------------------------------------------------------------
  const openDlq = state.deadLetterQueue.filter((d) => d.status === 'OPEN');
  for (const item of openDlq) {
    const idempotencyKey = buildDiscoveryIdempotencyKey(
      'open_dlq',
      item.dlqId,
      dayBucket,
    );
    candidates.push({
      source: 'open_dlq',
      refId: item.dlqId,
      severity: 'HIGH',
      summary: `Open DLQ item ${item.dlqId} for tool "${item.toolId}" (${item.agentId}): ${item.errorMessage.slice(0, 100)}`,
      idempotencyKey,
      proposedActionCategory: 'FILE_READ',
      targetDepartment: 'operations',
      assignedAgentId: 'ops-sre',
      taskTitle: `Triage DLQ failure: ${item.toolId} (${item.dlqId.slice(0, 12)})`,
      taskDescription: `Diagnose root cause for open Dead Letter Queue entry ${item.dlqId} (${item.errorMessage}) and prepare safe retry verification.`,
      targetScope: `workspace/dlq/${item.dlqId}`,
      riskCategory: 'LOW',
    });
  }

  // --------------------------------------------------------------------------
  // Signal Source 3: Unqualified CRM leads (`stage = 'NEW'`) & `DRAFT` content
  // --------------------------------------------------------------------------
  const newLeads = state.crmLeads.filter((l) => l.stage === 'NEW');
  for (const lead of newLeads) {
    const idempotencyKey = buildDiscoveryIdempotencyKey(
      'crm_lead',
      lead.leadId,
      dayBucket,
    );
    candidates.push({
      source: 'crm_lead',
      refId: lead.leadId,
      severity: lead.score >= 80 ? 'HIGH' : 'MEDIUM',
      summary: `Unqualified NEW CRM lead "${lead.companyName}" (score ${lead.score}/100, contact: ${lead.contactName}).`,
      idempotencyKey,
      proposedActionCategory: 'CRM_MODIFY',
      targetDepartment: 'sales',
      assignedAgentId: 'sales-sdr',
      taskTitle: `Qualify NEW CRM lead: ${lead.companyName.slice(0, 64)}`,
      taskDescription: `Review CRM notes for ${lead.companyName} (${lead.leadId}) and prepare internal qualification brief (external outreach still gated by Owner Approval).`,
      targetScope: `crm:leads/${lead.leadId}`,
      riskCategory: 'MEDIUM',
    });
  }

  const draftContent = state.contentCalendar.filter((c) => c.status === 'DRAFT');
  for (const draft of draftContent) {
    const idempotencyKey = buildDiscoveryIdempotencyKey(
      'content_draft',
      draft.itemId,
      dayBucket,
    );
    candidates.push({
      source: 'content_draft',
      refId: draft.itemId,
      severity: 'LOW',
      summary: `DRAFT content item "${draft.title}" in campaign "${draft.campaign}" (${draft.channel}) awaiting internal QA review.`,
      idempotencyKey,
      proposedActionCategory: 'FILE_READ',
      targetDepartment: 'marketing',
      assignedAgentId: 'mkt-seo',
      taskTitle: `QA-review DRAFT content: ${draft.title.slice(0, 64)}`,
      taskDescription: `Perform SEO and factual verification on DRAFT content item ${draft.itemId} before owner publish approval.`,
      targetScope: `workspace/content/${draft.itemId}`,
      riskCategory: 'LOW',
    });
  }

  // --------------------------------------------------------------------------
  // Signal Source 4: Security or Data Quality alerts from sec-ciso / data-quality
  // --------------------------------------------------------------------------
  const dqReport = runDataQualityAudit(state);
  if (!dqReport.healthy && dqReport.findings.length > 0) {
    const refId = `dq-${dqReport.findings.length}`;
    const idempotencyKey = buildDiscoveryIdempotencyKey(
      'security_dq_alert',
      refId,
      dayBucket,
    );
    candidates.push({
      source: 'security_dq_alert',
      refId,
      severity: 'HIGH',
      summary: `Data Quality alert (${dqReport.findings.length} finding(s)): ${dqReport.findings[0].slice(0, 120)}`,
      idempotencyKey,
      proposedActionCategory: 'FILE_READ',
      targetDepartment: 'data_bi',
      assignedAgentId: 'data-quality',
      taskTitle: `Resolve Data Quality audit alert (${dqReport.findings.length} findings)`,
      taskDescription: `Investigate data-quality findings: ${dqReport.findings.join(' | ')}`,
      targetScope: 'workspace/data-quality',
      riskCategory: 'LOW',
    });
  }

  const recentSecEvents = state.auditLog.filter(
    (e) =>
      e.eventType === 'SECURITY_DENY' ||
      e.eventType === 'DLP_BLOCK' ||
      e.eventType === 'TOOL_TAMPER_DETECTED',
  );
  if (recentSecEvents.length > 0) {
    const latestSec = recentSecEvents[recentSecEvents.length - 1];
    const idempotencyKey = buildDiscoveryIdempotencyKey(
      'security_dq_alert',
      latestSec.id,
      dayBucket,
    );
    candidates.push({
      source: 'security_dq_alert',
      refId: latestSec.id,
      severity: 'CRITICAL',
      summary: `Security alert (${latestSec.eventType}) on ${latestSec.targetId}: ${latestSec.details.slice(0, 120)}`,
      idempotencyKey,
      proposedActionCategory: 'FILE_READ',
      targetDepartment: 'cybersecurity',
      assignedAgentId: 'sec-ciso',
      taskTitle: `Investigate ${latestSec.eventType} alert (${latestSec.targetId.slice(0, 32)})`,
      taskDescription: `Review security audit entry ${latestSec.id} and confirm containment without modifying protected security files.`,
      targetScope: 'workspace/security-audit',
      riskCategory: 'LOW',
    });
  }

  // --------------------------------------------------------------------------
  // Signal Source 5: Free-tier quota warnings (> 80% daily usage)
  // --------------------------------------------------------------------------
  for (const quota of state.quotaRecords) {
    const reqRatio =
      quota.dailyRequestLimit > 0
        ? quota.requestsUsed / quota.dailyRequestLimit
        : 0;
    const tokRatio =
      quota.dailyTokenLimit > 0 ? quota.tokensUsed / quota.dailyTokenLimit : 0;
    const maxPct = Math.round(Math.max(reqRatio, tokRatio) * 100);
    if (maxPct >= 80) {
      const idempotencyKey = buildDiscoveryIdempotencyKey(
        'quota_warning',
        quota.providerId,
        dayBucket,
      );
      candidates.push({
        source: 'quota_warning',
        refId: quota.providerId,
        severity: maxPct >= 95 ? 'CRITICAL' : 'HIGH',
        summary: `Free-tier quota warning for ${quota.providerId}: ${maxPct}% daily capacity used (${quota.requestsUsed}/${quota.dailyRequestLimit} req, ${quota.tokensUsed}/${quota.dailyTokenLimit} tok).`,
        idempotencyKey,
        proposedActionCategory: 'FILE_READ',
        targetDepartment: 'finance',
        assignedAgentId: 'fin-cfo',
        taskTitle: `Rebalance free-tier quota: ${quota.providerId} at ${maxPct}%`,
        taskDescription: `Audit daily quota burn on ${quota.providerId} and keep operational cost strictly at ₹0/month via failover routing.`,
        targetScope: `workspace/quota/${quota.providerId}`,
        riskCategory: 'LOW',
      });
    }
  }

  // --------------------------------------------------------------------------
  // Signal Source 6: Optional GitHub open issues & failed CI workflow runs
  // --------------------------------------------------------------------------
  if (repoChecked) {
    try {
      const { owner, repo } = parseRepoSlug(repoChecked);
      const ghOpts = {
        env: options.env,
        fetchImpl: options.fetchImpl,
      };
      const [issuesRes, runsRes] = await Promise.all([
        listRepoIssues(owner, repo, ghOpts),
        listFailedWorkflowRuns(owner, repo, ghOpts),
      ]);

      if (runsRes.ok) {
        for (const run of runsRes.runs.slice(0, 5)) {
          const idempotencyKey = buildDiscoveryIdempotencyKey(
            'github_ci_failure',
            String(run.id),
            dayBucket,
          );
          candidates.push({
            source: 'github_ci_failure',
            refId: `run-${run.id}`,
            severity: 'CRITICAL',
            summary: `Failed GitHub Actions run "${run.name}" (#${run.id}) on branch "${run.headBranch}" in ${owner}/${repo}.`,
            idempotencyKey,
            proposedActionCategory: 'FILE_READ',
            targetDepartment: 'engineering',
            assignedAgentId: 'eng-dev',
            taskTitle: `Triage failed CI workflow: ${run.name.slice(0, 56)} (#${run.id})`,
            taskDescription: `Inspect failed GitHub CI run #${run.id} (${run.url}) on branch ${run.headBranch} and plan a verified fix on an isolated corpos/auto-* branch.`,
            targetScope: `workspace/ci/${run.id}`,
            riskCategory: 'LOW',
          });
        }
      }

      if (issuesRes.ok) {
        for (const issue of issuesRes.issues.slice(0, 5)) {
          const idempotencyKey = buildDiscoveryIdempotencyKey(
            'github_issue',
            String(issue.number),
            dayBucket,
          );
          candidates.push({
            source: 'github_issue',
            refId: `issue-${issue.number}`,
            severity: 'MEDIUM',
            summary: `Open GitHub issue #${issue.number} in ${owner}/${repo}: "${issue.title}" (@${issue.author}).`,
            idempotencyKey,
            proposedActionCategory: 'FILE_READ',
            targetDepartment: 'engineering',
            assignedAgentId: 'eng-cto',
            taskTitle: `Triage GitHub issue #${issue.number}: ${issue.title.slice(0, 56)}`,
            taskDescription: `Analyze open issue #${issue.number} (${issue.url}) and scope verifiable acceptance tests.`,
            targetScope: `workspace/github/issue-${issue.number}`,
            riskCategory: 'LOW',
          });
        }
      }
    } catch (err) {
      escalations.push({
        source: 'github_issue',
        refId: repoChecked,
        reason: err instanceof Error ? err.message : String(err),
        recommendedOwnerAction:
          'Verify repo slug (<owner>/<repo>) and CORPOS_GITHUB_TOKEN environment configuration.',
      });
    }
  }

  // Sort by severity priority (CRITICAL -> HIGH -> MEDIUM -> LOW)
  const severityRank: Record<CeoObservedFact['severity'], number> = {
    CRITICAL: 0,
    HIGH: 1,
    MEDIUM: 2,
    LOW: 3,
  };
  candidates.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  const observedFacts: CeoObservedFact[] = candidates.map((c) => ({
    source: c.source,
    refId: c.refId,
    severity: c.severity,
    summary: c.summary,
    idempotencyKey: c.idempotencyKey,
    proposedActionCategory: c.proposedActionCategory,
    targetDepartment: c.targetDepartment,
    assignedAgentId: c.assignedAgentId,
  }));

  const existingKeys = new Set(state.tasks.map((t) => t.idempotencyKey));
  const createdTasks: Task[] = [];
  const skippedByPolicy: CeoPolicySkip[] = [];
  let deduplicatedCount = 0;
  let parentObjective: ObjectiveSpec | null = null;

  for (const candidate of candidates) {
    // Deterministic deduplication check
    if (existingKeys.has(candidate.idempotencyKey)) {
      deduplicatedCount += 1;
      skippedByPolicy.push({
        source: candidate.source,
        refId: candidate.refId,
        idempotencyKey: candidate.idempotencyKey,
        verdict: 'DEDUPLICATED',
        reason: `Idempotency key "${candidate.idempotencyKey}" already exists; skipped to prevent duplicate task creation.`,
      });
      continue;
    }

    // Hard per-cycle auto-task cap
    if (createdTasks.length >= maxAutoTasks) {
      skippedByPolicy.push({
        source: candidate.source,
        refId: candidate.refId,
        idempotencyKey: candidate.idempotencyKey,
        verdict: 'MAX_TASKS_CAP',
        reason: `Reached maxAutoTasks cap (${maxAutoTasks}) for cycle ${cycleId}.`,
      });
      continue;
    }

    // Route through Policy Engine (L0–L5)
    const policy = evaluateActionPolicy(orchestrator.getState(), {
      actorId: 'exec-ceo',
      actionCategory: candidate.proposedActionCategory as PolicyActionCategory,
      targetScope: candidate.targetScope,
      estimatedSpendInr: 0,
      now: nowDate,
    });

    if (policy.verdict !== 'AUTO_ALLOW') {
      skippedByPolicy.push({
        source: candidate.source,
        refId: candidate.refId,
        idempotencyKey: candidate.idempotencyKey,
        verdict: policy.verdict,
        reason: policy.reason,
      });
      escalations.push({
        source: candidate.source,
        refId: candidate.refId,
        reason: policy.reason,
        recommendedOwnerAction: `Review policy for ${candidate.proposedActionCategory} or approve manually.`,
      });
      continue;
    }

    if (!parentObjective) {
      parentObjective = await ensureDailyDiscoveryObjective(
        orchestrator,
        dayBucket,
        ranAt,
      );
    }

    // Verify assignee exists in agent registry; fallback to exec-ceo if missing
    const assigneeExists = orchestrator
      .getState()
      .agents.some((a) => a.id === candidate.assignedAgentId);
    const assignedAgentId = assigneeExists
      ? candidate.assignedAgentId
      : 'exec-ceo';

    const newTask: Task = {
      id: generateId('task-ceo'),
      objectiveId: parentObjective.id,
      idempotencyKey: candidate.idempotencyKey,
      title: candidate.taskTitle,
      description: candidate.taskDescription,
      department: candidate.targetDepartment as DepartmentId,
      assignedAgentId,
      createdByAgentId: 'exec-ceo',
      status: 'QUEUED',
      riskCategory: candidate.riskCategory,
      tokenBudget: 1200,
      tokensUsed: 0,
      artifact: null,
      artifactSha256: null,
      verificationReceipt: null,
      approvalTicketId: null,
      errorMessage: null,
      createdAt: ranAt,
      updatedAt: ranAt,
    };

    await orchestrator.storage.upsertTask(newTask);
    existingKeys.add(candidate.idempotencyKey);
    createdTasks.push(newTask);
  }

  await orchestrator.appendAudit({
    actorId: 'exec-ceo',
    eventType: 'CEO_DISCOVERY',
    targetId: cycleId,
    outcome: 'ALLOW',
    details: `Proactive CEO cycle ${cycleId} (L${state.company.autonomyLevel}): observed ${observedFacts.length} fact(s), created ${createdTasks.length} task(s), deduplicated ${deduplicatedCount}, skipped ${skippedByPolicy.length}, escalations ${escalations.length}.`,
  });

  return {
    cycleId,
    ranAt,
    autonomyLevel: state.company.autonomyLevel,
    halted: false,
    maxAutoTasks,
    repoChecked,
    observedFacts,
    createdTasks,
    skippedByPolicy,
    escalations,
    deduplicatedCount,
  };
}
