/**
 * CorpOS v4.0.0-stage4c Watchdog, Heartbeat & Autonomous Self-Recovery (`src/core/watchdog.ts`).
 *
 * - Detects stalled `IN_PROGRESS` tasks older than their timeout threshold.
 * - Safely marks stalled tasks for idempotent retry (respecting `maxTaskRetries`),
 *   or escalates exhausted tasks into `dead_letter_queue` with deterministic dedup IDs.
 * - Logs `WATCHDOG_RECOVERY` in the tamper-evident SHA-256 `audit_log`.
 * - Verifies SHA-256 audit chain integrity and provider health, writing a `system_heartbeats`
 *   record (`HEALTHY` | `DEGRADED` | `HALTED`).
 */

import { generateId, nowIso } from './crypto.ts';
import type { CorpOSOrchestrator } from './orchestrator.ts';
import { verifyAuditChain } from './security.ts';
import type {
  DeadLetterItem,
  SystemHeartbeat,
  SystemHeartbeatStatus,
  WatchdogSweepReport,
} from './types.ts';

export const DEFAULT_STALLED_THRESHOLD_MS = 15 * 60 * 1000; // 15 minutes
export const DEFAULT_MAX_TASK_RETRIES = 2;

export interface WatchdogSweepOptions {
  stalledThresholdMs?: number;
  maxTaskRetries?: number;
  now?: Date;
}

function extractWatchdogRetryCount(errorMessage: string | null): number {
  if (!errorMessage) return 0;
  const match = /\[watchdog-retries=(\d+)\]/.exec(errorMessage);
  return match ? Number(match[1]) : 0;
}

function stampWatchdogRetryCount(
  existingError: string | null,
  nextCount: number,
  reason: string,
): string {
  const cleaned = (existingError ?? '')
    .replace(/\s*\[watchdog-retries=\d+\]/g, '')
    .trim();
  const prefix = cleaned ? `${cleaned} | ` : '';
  return `${prefix}${reason} [watchdog-retries=${nextCount}]`;
}

export async function runWatchdogSweep(
  orchestrator: CorpOSOrchestrator,
  options: WatchdogSweepOptions = {},
): Promise<WatchdogSweepReport> {
  const nowDate = options.now ?? new Date();
  const nowMs = nowDate.getTime();
  const ranAt = nowDate.toISOString();
  const sweepId = generateId('wd');
  const stalledThresholdMs =
    typeof options.stalledThresholdMs === 'number' &&
    options.stalledThresholdMs >= 0
      ? options.stalledThresholdMs
      : DEFAULT_STALLED_THRESHOLD_MS;
  const maxTaskRetries =
    typeof options.maxTaskRetries === 'number' && options.maxTaskRetries >= 0
      ? options.maxTaskRetries
      : DEFAULT_MAX_TASK_RETRIES;

  const state = orchestrator.getState();

  // 1. Verify SHA-256 audit chain BEFORE appending new recovery events so tampering is never masked
  const diskAuditReader = (
    orchestrator.storage as unknown as {
      readAuditLogFromDisk?: () => typeof state.auditLog;
    }
  ).readAuditLogFromDisk;
  const auditEntries =
    typeof diskAuditReader === 'function'
      ? diskAuditReader.call(orchestrator.storage)
      : state.auditLog;
  const chainCheck = await verifyAuditChain(auditEntries);

  const retriedTaskIds: string[] = [];
  const dlqEscalatedTaskIds: string[] = [];
  const dlqItemIds: string[] = [];
  let stalledDetected = 0;

  // 2. Scan stalled IN_PROGRESS tasks (only recover if Emergency Kill Switch is NOT engaged)
  if (!state.company.emergencyStopped) {
    const stalledTasks = state.tasks.filter((task) => {
      if (task.status !== 'IN_PROGRESS') return false;
      const updatedMs = Date.parse(task.updatedAt);
      if (Number.isNaN(updatedMs)) return false;
      return nowMs - updatedMs >= stalledThresholdMs;
    });

    stalledDetected = stalledTasks.length;

    for (const task of stalledTasks) {
      const priorRetries = extractWatchdogRetryCount(task.errorMessage);

      if (priorRetries < maxTaskRetries) {
        const nextRetry = priorRetries + 1;
        const recoveredTask = {
          ...task,
          status: 'QUEUED' as const,
          errorMessage: stampWatchdogRetryCount(
            task.errorMessage,
            nextRetry,
            `Watchdog recovered stalled task (attempt ${nextRetry}/${maxTaskRetries})`,
          ),
          updatedAt: ranAt,
        };
        await orchestrator.storage.upsertTask(recoveredTask);
        retriedTaskIds.push(task.id);

        await orchestrator.appendAudit({
          actorId: 'ops-sre',
          eventType: 'WATCHDOG_RECOVERY',
          targetId: task.id,
          outcome: 'INFO',
          details: `Watchdog detected stalled IN_PROGRESS task "${task.title}" and re-queued for idempotent retry (${nextRetry}/${maxTaskRetries}).`,
        });
      } else {
        // Exhausted retries -> mark ESCALATED and enqueue deterministic deduplicated DLQ entry
        const escalatedTask = {
          ...task,
          status: 'ESCALATED' as const,
          errorMessage: stampWatchdogRetryCount(
            task.errorMessage,
            priorRetries,
            `Watchdog escalated after ${priorRetries} stalled retries`,
          ),
          updatedAt: ranAt,
        };
        await orchestrator.storage.upsertTask(escalatedTask);
        dlqEscalatedTaskIds.push(task.id);

        const deterministicDlqId = `dlq-wd-${task.id}`;
        const existingDlq = orchestrator
          .getState()
          .deadLetterQueue.find((d) => d.dlqId === deterministicDlqId);
        if (!existingDlq) {
          const dlqItem: DeadLetterItem = {
            dlqId: deterministicDlqId,
            taskId: task.id,
            agentId: task.assignedAgentId,
            toolId: 'task.watchdog_timeout',
            errorMessage: `Task "${task.title}" exceeded stalled threshold after ${priorRetries} watchdog retry attempt(s).`,
            attempts: priorRetries + 1,
            payload: {
              taskId: task.id,
              objectiveId: task.objectiveId,
              assignedAgentId: task.assignedAgentId,
              stalledThresholdMs,
              escalatedAt: ranAt,
            },
            status: 'OPEN',
            createdAt: ranAt,
            updatedAt: ranAt,
          };
          await orchestrator.storage.upsertDlqItem(dlqItem);
        }
        dlqItemIds.push(deterministicDlqId);

        await orchestrator.appendAudit({
          actorId: 'ops-sre',
          eventType: 'WATCHDOG_RECOVERY',
          targetId: task.id,
          outcome: 'DENY',
          details: `Watchdog escalated stalled task "${task.title}" to Dead Letter Queue (${deterministicDlqId}) after exhausting ${maxTaskRetries} retries.`,
        });
      }
    }
  }

  // 3. Determine overall runtime heartbeat status
  const latestState = orchestrator.getState();
  const activeAgents = latestState.agents.filter(
    (a) => a.status === 'ACTIVE',
  ).length;
  const openDlqCount = latestState.deadLetterQueue.filter(
    (d) => d.status === 'OPEN',
  ).length;

  let status: SystemHeartbeatStatus = 'HEALTHY';
  const notes: string[] = [];

  if (latestState.company.emergencyStopped) {
    status = 'HALTED';
    notes.push('Emergency Kill Switch active');
  } else if (!chainCheck.valid) {
    status = 'HALTED';
    notes.push(`Audit chain integrity failed (${chainCheck.reason})`);
  } else {
    if (retriedTaskIds.length > 0) {
      status = 'DEGRADED';
      notes.push(`re-queued ${retriedTaskIds.length} stalled task(s)`);
    }
    if (dlqEscalatedTaskIds.length > 0) {
      status = 'DEGRADED';
      notes.push(`escalated ${dlqEscalatedTaskIds.length} task(s) to DLQ`);
    }
    if (openDlqCount > 0) {
      status = 'DEGRADED';
      notes.push(`${openDlqCount} open DLQ item(s)`);
    }
    if (latestState.company.degradedOfflineMode) {
      status = 'DEGRADED';
      notes.push('degraded offline fallback active');
    }
  }

  const heartbeat: SystemHeartbeat = {
    heartbeatId: generateId('hb'),
    status,
    activeAgents,
    stalledTasksRecovered: retriedTaskIds.length,
    dlqEscalated: dlqEscalatedTaskIds.length,
    auditChainValid: chainCheck.valid,
    activeProvider: latestState.company.activeProvider,
    details:
      notes.length > 0
        ? `Watchdog sweep ${sweepId}: ${notes.join('; ')}.`
        : `Watchdog sweep ${sweepId}: all ${activeAgents} active agents healthy, audit chain verified (${chainCheck.checkedEntries} rows), 0 stalled tasks.`,
    createdAt: ranAt || nowIso(),
  };

  await orchestrator.storage.appendHeartbeat(heartbeat);

  // Only append HEARTBEAT_RECORDED if the chain was intact so we never mask a tampered chain
  if (chainCheck.valid) {
    await orchestrator.appendAudit({
      actorId: 'ops-sre',
      eventType: 'HEARTBEAT_RECORDED',
      targetId: heartbeat.heartbeatId,
      outcome: status === 'HEALTHY' ? 'ALLOW' : 'INFO',
      details: heartbeat.details,
    });
  }

  return {
    sweepId,
    ranAt,
    stalledThresholdMs,
    maxTaskRetries,
    stalledDetected,
    retriedTaskIds,
    dlqEscalatedTaskIds,
    dlqItemIds,
    auditChainValid: chainCheck.valid,
    heartbeat,
  };
}
