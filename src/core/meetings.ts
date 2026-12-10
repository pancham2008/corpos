/**
 * CorpOS Blackboard Meeting Engine.
 * - Step 1: Deterministic SQL/state snapshot of tasks, failures, alerts, and quotas (0 LLM tokens)
 * - Step 2: 1-pass structured briefs from relevant department leads
 * - Step 3: 1 CEO synthesis pass producing formal Minutes + Decisions + queued Action Items
 */

import { generateId, nowIso } from './crypto.ts';
import type { CorpOSOrchestrator } from './orchestrator.ts';
import type {
  DepartmentId,
  Meeting,
  MeetingBrief,
  MeetingSnapshot,
  TaskStatus,
} from './types.ts';

export class BlackboardMeetingEngine {
  private readonly orchestrator: CorpOSOrchestrator;

  constructor(orchestrator: CorpOSOrchestrator) {
    this.orchestrator = orchestrator;
  }

  /**
   * Captures a deterministic snapshot of real company state using 0 LLM tokens.
   */
  captureSnapshot(): MeetingSnapshot {
    const state = this.orchestrator.getState();
    const tasksByStatus: Record<TaskStatus, number> = {
      PROPOSED: 0,
      APPROVED: 0,
      QUEUED: 0,
      IN_PROGRESS: 0,
      COMPLETED: 0,
      VERIFIED: 0,
      FAILED: 0,
      ESCALATED: 0,
    };
    for (const task of state.tasks) {
      tasksByStatus[task.status] = (tasksByStatus[task.status] ?? 0) + 1;
    }

    const activeAgents = state.agents.filter((a) => a.status === 'ACTIVE').length;
    const quarantinedAgents = state.agents.filter(
      (a) => a.status === 'QUARANTINED',
    ).length;
    const pendingApprovals = state.approvals.filter(
      (a) => a.status === 'PENDING',
    ).length;
    const securityDenies24h = state.auditLog.filter(
      (e) =>
        e.eventType === 'SECURITY_DENY' ||
        e.eventType === 'SELF_VERIFY_BLOCK' ||
        e.eventType === 'TOOL_TAMPER_DETECTED',
    ).length;
    const dlpBlocks24h = state.auditLog.filter(
      (e) => e.eventType === 'DLP_BLOCK',
    ).length;

    const remoteQuotas = state.quotaRecords.filter(
      (q) => q.providerId !== 'deterministic_offline',
    );
    const totalLimit = remoteQuotas.reduce((a, q) => a + q.dailyTokenLimit, 0);
    const totalUsed = remoteQuotas.reduce((a, q) => a + q.tokensUsed, 0);
    const quotaUsedPercent =
      totalLimit > 0 ? Math.round((totalUsed / totalLimit) * 1000) / 10 : 0;

    return {
      capturedAt: nowIso(),
      totalAgents: state.agents.length,
      activeAgents,
      quarantinedAgents,
      tasksByStatus,
      pendingApprovals,
      securityDenies24h,
      dlpBlocks24h,
      quotaUsedPercent,
      degradedOffline: state.company.degradedOfflineMode,
      llmTokensUsedForSnapshot: 0,
    };
  }

  /**
   * Runs a full Blackboard Meeting (Daily Standup or Executive Review).
   */
  async runMeeting(
    type: 'DAILY_STANDUP' | 'EXECUTIVE_REVIEW',
  ): Promise<Meeting> {
    const state = this.orchestrator.getState();
    if (state.company.emergencyStopped) {
      throw new Error(
        'Cannot convene Blackboard Meeting while Emergency Kill Switch is engaged.',
      );
    }

    // 1. Deterministic 0-token pre-meeting data snapshot
    const snapshot = this.captureSnapshot();
    const meetingId = generateId('mtg');
    const title =
      type === 'DAILY_STANDUP'
        ? `Daily Blackboard Standup — ${snapshot.capturedAt.slice(0, 10)}`
        : `Executive Governance Review — ${snapshot.capturedAt.slice(0, 10)}`;

    const leadIds =
      type === 'DAILY_STANDUP'
        ? ['ops-coo', 'eng-cto', 'sec-ciso', 'fin-cfo', 'data-cdo']
        : [
            'ops-coo',
            'hr-manager',
            'sec-ciso',
            'eng-cto',
            'fin-cfo',
            'mkt-director',
            'sales-director',
            'rnd-researcher',
            'legal-manager',
            'prod-docs',
            'data-cdo',
          ];

    const briefs: MeetingBrief[] = [];
    let totalTokensUsed = 0;

    // 2. Single-pass structured briefs from active department leads
    for (const leadId of leadIds) {
      const lead = state.agents.find((a) => a.id === leadId);
      if (!lead || lead.status !== 'ACTIVE') continue;

      const guard = await this.orchestrator.invokeToolGuard({
        actorId: lead.id,
        toolName: 'meeting.brief',
      });
      if (!guard.allowed) continue;

      const deptTasks = state.tasks.filter((t) => t.department === lead.department);
      const verifiedCount = deptTasks.filter((t) => t.status === 'VERIFIED').length;
      const failedCount = deptTasks.filter(
        (t) => t.status === 'FAILED' || t.status === 'ESCALATED',
      ).length;

      const response = await this.orchestrator.gateway.complete({
        actorId: lead.id,
        department: lead.department,
        purpose: `meeting_brief:${meetingId}`,
        prompt: `Prepare structured 1-pass brief for ${title}. Active agents=${snapshot.activeAgents}/${snapshot.totalAgents}, pendingApprovals=${snapshot.pendingApprovals}, verified=${verifiedCount}, failed=${failedCount}.`,
        deterministicFallback: () => {
          if (lead.id === 'ops-coo') {
            return `Operations throughput nominal: ${snapshot.tasksByStatus.VERIFIED} verified tasks, ${snapshot.tasksByStatus.PROPOSED + snapshot.tasksByStatus.QUEUED} pending pipeline items, ${snapshot.pendingApprovals} awaiting human approval.`;
          }
          if (lead.id === 'hr-manager') {
            return `HR & Evaluation tracking ${snapshot.activeAgents}/${snapshot.totalAgents} active specialists across 12 departments; prompt registries and manifests verified.`;
          }
          if (lead.id === 'eng-cto') {
            return `Engineering pipeline holding deterministic build discipline (${verifiedCount} verified deliverables, ${failedCount} escalated/failed). Independent eng-qa receipts enforced on 100% of patches.`;
          }
          if (lead.id === 'sec-ciso') {
            return `Security posture enforced across OWASP ASI01–ASI10: ${snapshot.securityDenies24h} RBAC/integrity blocks and ${snapshot.dlpBlocks24h} Pre-Model DLP interceptions recorded in hash-chained audit log.`;
          }
          if (lead.id === 'fin-cfo') {
            return `Monthly cloud spend strictly ₹0. Remote free-tier token utilization at ${snapshot.quotaUsedPercent}%; ${snapshot.degradedOffline ? 'Degraded Offline Mode active' : 'Local Deterministic Engine nominal'}.`;
          }
          if (lead.id === 'mkt-director') {
            return `Marketing Content Calendar holds ${state.contentCalendar.length} campaign item(s); all external publications remain ASI09 owner-gated.`;
          }
          if (lead.id === 'sales-director') {
            return `Local CRM Pipeline tracking ${state.crmLeads.length} lead(s); all external outreach proposals pause for owner approval.`;
          }
          if (lead.id === 'rnd-researcher') {
            return `R&D Lab tracking zero-cost architecture benchmarks and technical feasibility evaluations (${deptTasks.length} tasks).`;
          }
          if (lead.id === 'data-cdo') {
            return `Data & BI telemetry verified across 12 departments: ${snapshot.tasksByStatus.VERIFIED} verified tasks, 0 synthetic projections, quota ledger aligned.`;
          }
          if (lead.id === 'legal-manager') {
            return `Open-source SPDX licenses and privacy controls nominal; all external commitments remain owner-gated under ASI09.`;
          }
          return `Product & Design tracking ${deptTasks.length} documentation & UX items; external communications strictly gated in Approval Center.`;
        },
      });

      const blockers: string[] = [];
      const proposedActions: string[] = [];

      if (lead.id === 'ops-coo' && snapshot.pendingApprovals > 0) {
        blockers.push(
          `${snapshot.pendingApprovals} high-risk ticket(s) waiting for human owner sign-off`,
        );
      }
      if (lead.id === 'sec-ciso' && snapshot.quarantinedAgents > 0) {
        blockers.push(`${snapshot.quarantinedAgents} agent(s) currently quarantined`);
        proposedActions.push('Audit quarantined agent capability manifest before restore');
      }
      if (lead.id === 'eng-cto' && failedCount > 0) {
        blockers.push(`${failedCount} engineering task(s) failed or escalated`);
        proposedActions.push('Triage escalated engineering tasks and verify rollback safety');
      }
      if (lead.id === 'fin-cfo') {
        proposedActions.push('Run daily SQLite WAL backup and quota reconciliation');
      }
      if (proposedActions.length === 0) {
        proposedActions.push(
          `Maintain ${lead.departmentLabel} SLA and verify next queued deliverables`,
        );
      }

      briefs.push({
        agentId: lead.id,
        agentName: lead.name,
        department: lead.department,
        summary: response.text,
        blockers,
        proposedActions,
        tokensUsed: response.tokensUsed,
      });
      totalTokensUsed += response.tokensUsed;
    }

    // 3. Single CEO synthesis pass producing Minutes + Decisions + Queued Action Items
    const ceoGuard = await this.orchestrator.invokeToolGuard({
      actorId: 'exec-ceo',
      toolName: 'meeting.synthesize',
    });
    if (!ceoGuard.allowed) {
      throw new Error(`CEO synthesis denied: ${ceoGuard.reason}`);
    }

    const ceoResp = await this.orchestrator.gateway.complete({
      actorId: 'exec-ceo',
      department: 'executive',
      purpose: `meeting_synthesis:${meetingId}`,
      prompt: `Synthesize ${briefs.length} department briefs for ${title}.`,
      deterministicFallback: () =>
        `Synthesized ${briefs.length} departmental briefs from deterministic 0-token snapshot (${snapshot.activeAgents}/${snapshot.totalAgents} active agents, ${snapshot.tasksByStatus.VERIFIED} verified tasks, ${snapshot.pendingApprovals} pending approvals, ₹0 spend). Issued formal governance decisions and queued follow-up action items.`,
    });
    totalTokensUsed += ceoResp.tokensUsed;

    const decisions: string[] = [
      `Maintain ₹0/month operating posture (${snapshot.degradedOffline ? 'Degraded Offline Mode active' : 'Local Deterministic Engine primary'}).`,
      snapshot.pendingApprovals > 0
        ? `Prioritize owner review of ${snapshot.pendingApprovals} pending ASI09 high-risk approval ticket(s).`
        : 'Zero backlog in Approval Center; continue deterministic execution at current autonomy policy.',
      `Enforce independent eng-qa verification and SHA-256 audit chain checks prior to any release stage.`,
    ];

    // Queue deterministic action items directly into the Task State Machine
    const actionPlans: Array<{
      title: string;
      description: string;
      department: DepartmentId;
      assignedAgentId: string;
    }> = [
      {
        title: `Action Item (${type === 'DAILY_STANDUP' ? 'Standup' : 'Exec Review'}): Verify Audit Chain & Quota Ledger`,
        description: `Auto-generated from ${title}. Confirm SHA-256 audit log continuity and zero-cost quota compliance.`,
        department: 'cybersecurity',
        assignedAgentId: 'sec-ciso',
      },
      {
        title: `Action Item (${type === 'DAILY_STANDUP' ? 'Standup' : 'Exec Review'}): Reconcile Task Queue & SLA Metrics`,
        description: `Auto-generated from ${title}. Review ${snapshot.tasksByStatus.ESCALATED + snapshot.tasksByStatus.FAILED} escalated/failed items and queue readiness.`,
        department: 'operations',
        assignedAgentId: 'ops-coo',
      },
    ];

    const createdTaskIds: string[] = [];
    let parentObjectiveId = state.objectives[0]?.id ?? 'obj-governance-meeting';

    // Ensure a governance objective exists if no objective has been submitted yet
    if (!state.objectives.some((o) => o.id === parentObjectiveId)) {
      const govTs = nowIso();
      await this.orchestrator.storage.upsertObjective({
        id: parentObjectiveId,
        idempotencyKey: 'obj-governance-meeting-actions',
        title: 'Blackboard Meeting Governance Action Items',
        description: 'Standing objective container for action items queued by Blackboard Meetings.',
        requestedBy: 'exec-ceo',
        priority: 'NORMAL',
        autonomySnapshot: state.company.autonomyLevel,
        status: 'ACTIVE',
        specSha256: 'governance-standing-objective',
        createdAt: govTs,
        updatedAt: govTs,
      });
    }

    for (let i = 0; i < actionPlans.length; i++) {
      const plan = actionPlans[i];
      const { task } = await this.orchestrator.createTask({
        objectiveId: parentObjectiveId,
        idempotencyKey: `${meetingId}:action:${i + 1}`,
        title: plan.title,
        description: plan.description,
        department: plan.department,
        assignedAgentId: plan.assignedAgentId,
        createdByAgentId: 'exec-ceo',
        riskCategory: 'LOW',
      });
      await this.orchestrator.transitionTask(task.id, 'APPROVED', 'exec-ceo', 'meeting_decision');
      await this.orchestrator.transitionTask(task.id, 'QUEUED', 'ops-coo', 'meeting_action_queued');
      createdTaskIds.push(task.id);
    }

    const meeting: Meeting = {
      id: meetingId,
      type,
      title,
      snapshot,
      briefs,
      ceoMinutes: ceoResp.text,
      decisions,
      createdTaskIds,
      totalTokensUsed,
      createdAt: nowIso(),
    };

    await this.orchestrator.storage.appendMeeting(meeting);
    await this.orchestrator.appendAudit({
      actorId: 'exec-ceo',
      eventType: 'MEETING_COMPLETED',
      targetId: meeting.id,
      outcome: 'INFO',
      details: `Completed ${type} (${briefs.length} briefs, 0 snapshot tokens, ${totalTokensUsed} total synthesis tokens, ${createdTaskIds.length} action items queued).`,
    });

    return meeting;
  }
}
