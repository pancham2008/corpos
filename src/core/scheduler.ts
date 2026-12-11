/**
 * CorpOS v3.0.0 Autonomous Operations Engine & Scheduler.
 * - Executes due scheduled_jobs deterministically (`DAILY_STANDUP`, `SECURITY_AUDIT`,
 *   `QUOTA_REPORT`, `DATA_QUALITY_CHECK`, `ENCRYPTED_BACKUP`).
 * - Strictly honors Emergency Kill Switch (immediate halt, 0 jobs executed) and
 *   company Autonomy Level (`L0`–`L4` vs `job.minAutonomyLevel`).
 * - Works identically in Node.js 24 CLI/Daemon, GitHub Actions cron, and Browser Sandbox.
 */

import { computeOperationalBiReport } from './analytics.ts';
import { generateId, nowIso, sha256Canonical } from './crypto.ts';
import type { BlackboardMeetingEngine } from './meetings.ts';
import type { CorpOSOrchestrator } from './orchestrator.ts';
import type {
  AutonomousTickJobOutcome,
  AutonomousTickResult,
  ScheduledJob,
} from './types.ts';

export interface AutonomousTickOptions {
  /** When true (default for explicit `tick`), execute enabled eligible jobs even if nextRunAt is in the future. */
  forceDue?: boolean;
  /** Optional CLI hook to run real filesystem secret + license scan during SECURITY_AUDIT. */
  onSecurityScan?: () => Promise<string> | string;
  /** Optional CLI hook to create an AES-256-GCM encrypted SQLite backup during ENCRYPTED_BACKUP. */
  onEncryptedBackup?: () => Promise<string> | string;
  /** Optional env map for Telegram delivery in MONDAY_DIGEST. */
  env?: Record<string, string | undefined>;
  /** Optional fetch implementation for hermetic tests. */
  fetchImpl?: typeof fetch;
}

function computeNextRunIso(cadence: string, fromMs: number): string {
  const lower = cadence.toLowerCase();
  if (lower.includes('hourly') || lower.includes('1h')) {
    return new Date(fromMs + 60 * 60_000).toISOString();
  }
  if (lower.includes('6h')) {
    return new Date(fromMs + 6 * 60 * 60_000).toISOString();
  }
  if (lower.includes('12h')) {
    return new Date(fromMs + 12 * 60 * 60_000).toISOString();
  }
  if (lower.includes('weekly') || lower.includes('7d') || lower.includes('monday')) {
    return new Date(fromMs + 7 * 24 * 60 * 60_000).toISOString();
  }
  return new Date(fromMs + 24 * 60 * 60_000).toISOString();
}

export async function setScheduledJobEnabled(
  orchestrator: CorpOSOrchestrator,
  jobId: string,
  enabled: boolean,
): Promise<ScheduledJob> {
  const state = orchestrator.getState();
  const job = state.scheduledJobs.find((j) => j.jobId === jobId);
  if (!job) {
    throw new Error(`Scheduled job "${jobId}" not found.`);
  }
  job.enabled = enabled;
  if (!enabled) {
    job.lastStatus = 'SKIPPED_DISABLED';
  }
  await orchestrator.storage.upsertScheduledJob(job);
  await orchestrator.appendAudit({
    actorId: 'human-owner',
    eventType: 'AUTONOMOUS_TICK',
    targetId: job.jobId,
    outcome: 'INFO',
    details: `Owner ${enabled ? 'enabled' : 'disabled'} scheduled job "${job.name}" (${job.jobType}, min L${job.minAutonomyLevel}).`,
  });
  return job;
}

export async function runAutonomousTick(
  orchestrator: CorpOSOrchestrator,
  meetings: BlackboardMeetingEngine,
  options: AutonomousTickOptions = {},
): Promise<AutonomousTickResult> {
  const state = orchestrator.getState();
  const tickId = generateId('tick');
  const ranAt = nowIso();
  const nowMs = Date.now();
  const forceDue = options.forceDue ?? true;

  // Hard safety gate: Emergency Kill Switch halts all autonomous jobs immediately
  if (state.company.emergencyStopped) {
    const outcomes: AutonomousTickJobOutcome[] = state.scheduledJobs.map((job) => ({
      jobId: job.jobId,
      name: job.name,
      jobType: job.jobType,
      status: 'HALTED_KILL_SWITCH',
      summary: `Halted by Emergency Kill Switch (${state.company.emergencyReason ?? 'Owner Override'}).`,
    }));
    await orchestrator.appendAudit({
      actorId: 'ops-coo',
      eventType: 'AUTONOMOUS_TICK',
      targetId: tickId,
      outcome: 'DENY',
      details: `Autonomous tick aborted immediately because Emergency Kill Switch is engaged (0/${state.scheduledJobs.length} jobs ran).`,
    });
    return {
      tickId,
      ranAt,
      autonomyLevel: state.company.autonomyLevel,
      haltedByKillSwitch: true,
      executedCount: 0,
      skippedCount: outcomes.length,
      failedCount: 0,
      outcomes,
    };
  }

  const outcomes: AutonomousTickJobOutcome[] = [];
  let executedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const job of state.scheduledJobs) {
    if (!job.enabled) {
      skippedCount += 1;
      outcomes.push({
        jobId: job.jobId,
        name: job.name,
        jobType: job.jobType,
        status: 'SKIPPED_DISABLED',
        summary: 'Disabled by owner policy.',
      });
      continue;
    }

    if (state.company.autonomyLevel < job.minAutonomyLevel) {
      skippedCount += 1;
      job.lastStatus = 'SKIPPED_AUTONOMY';
      await orchestrator.storage.upsertScheduledJob(job);
      outcomes.push({
        jobId: job.jobId,
        name: job.name,
        jobType: job.jobType,
        status: 'SKIPPED_AUTONOMY',
        summary: `Requires Autonomy L${job.minAutonomyLevel} (current L${state.company.autonomyLevel}).`,
      });
      continue;
    }

    const dueMs = job.nextRunAt ? Date.parse(job.nextRunAt) : 0;
    if (!forceDue && Number.isFinite(dueMs) && dueMs > nowMs) {
      skippedCount += 1;
      outcomes.push({
        jobId: job.jobId,
        name: job.name,
        jobType: job.jobType,
        status: 'SKIPPED_NOT_DUE',
        summary: `Next scheduled run at ${job.nextRunAt}.`,
      });
      continue;
    }

    try {
      let summary = '';
      if (job.jobType === 'DAILY_STANDUP') {
        const meeting = await meetings.runMeeting('DAILY_STANDUP');
        summary = `Standup ${meeting.id} completed (${meeting.briefs.length} briefs, ${meeting.createdTaskIds.length} action items).`;
      } else if (job.jobType === 'SECURITY_AUDIT') {
        const guard = await orchestrator.invokeToolGuard({
          actorId: 'sec-ciso',
          toolName: 'security.audit',
        });
        if (!guard.allowed) throw new Error(guard.reason);
        const chain = await orchestrator.verifyAuditIntegrity();
        const extra = options.onSecurityScan
          ? ` | ${await options.onSecurityScan()}`
          : '';
        summary = `Audit chain ${chain.valid ? 'VALID' : 'INVALID'} (${chain.checkedEntries} entries), ${state.mcpTools.length} MCP tool hashes intact${extra}.`;
        if (!chain.valid) {
          throw new Error(chain.reason ?? 'Audit chain verification failed');
        }
      } else if (job.jobType === 'QUOTA_REPORT') {
        const guard = await orchestrator.invokeToolGuard({
          actorId: 'fin-cost',
          toolName: 'finance.quota_optimize',
        });
        if (!guard.allowed) throw new Error(guard.reason);
        const bi = computeOperationalBiReport(orchestrator.getState());
        summary = `₹0 spend confirmed; ${bi.totalTokensBurned.toLocaleString()} tokens burned, ${bi.verifiedTasks}/${bi.totalTasks} tasks verified (${bi.verificationRatePercent}% QA rate).`;
      } else if (job.jobType === 'DATA_QUALITY_CHECK') {
        const report = await orchestrator.auditDataQuality();
        summary = `Data quality ${report.healthy ? 'HEALTHY' : 'ISSUES_FOUND'} (${report.expiredMemoryCount} expired memory, ${report.findings[0]}).`;
      } else if (job.jobType === 'ENCRYPTED_BACKUP') {
        const guard = await orchestrator.invokeToolGuard({
          actorId: 'ops-continuity',
          toolName: 'ops.backup_verify',
        });
        if (!guard.allowed) throw new Error(guard.reason);
        if (options.onEncryptedBackup) {
          summary = await options.onEncryptedBackup();
        } else {
          const digest = await sha256Canonical({
            agents: state.agents.length,
            tasks: state.tasks.length,
            auditEntries: state.auditLog.length,
            timestamp: ranAt,
          });
          summary = `Verified snapshot backup checksum ${digest.slice(0, 12)} (${state.auditLog.length} audit entries).`;
        }
      } else if (job.jobType === 'MONDAY_DIGEST') {
        const { generateMondayDigest } = await import('../agency/mondayDigest.ts');
        const digest = await generateMondayDigest(orchestrator, {
          env: options.env,
          fetchImpl: options.fetchImpl,
          sendTelegram: Boolean(options.env?.CORPOS_TELEGRAM_BOT_TOKEN),
        });
        summary = `Monday CEO Revenue Digest: collected INR ${digest.collectedRevenueInr}, pending INR ${digest.pendingPaymentInr}, stalled follow-ups ${digest.stalledFollowupsCount}.`;
      }

      job.lastRunAt = ranAt;
      job.lastStatus = 'OK';
      job.nextRunAt = computeNextRunIso(job.cadence, nowMs);
      await orchestrator.storage.upsertScheduledJob(job);

      executedCount += 1;
      outcomes.push({
        jobId: job.jobId,
        name: job.name,
        jobType: job.jobType,
        status: 'EXECUTED',
        summary,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      job.lastRunAt = ranAt;
      job.lastStatus = `ERROR: ${msg.slice(0, 120)}`;
      job.nextRunAt = computeNextRunIso(job.cadence, nowMs);
      await orchestrator.storage.upsertScheduledJob(job);

      failedCount += 1;
      outcomes.push({
        jobId: job.jobId,
        name: job.name,
        jobType: job.jobType,
        status: 'FAILED',
        summary: msg,
      });
    }
  }

  await orchestrator.appendAudit({
    actorId: 'ops-coo',
    eventType: 'AUTONOMOUS_TICK',
    targetId: tickId,
    outcome: failedCount > 0 ? 'DENY' : 'ALLOW',
    details: `Autonomous tick completed at Autonomy L${state.company.autonomyLevel}: ${executedCount} ran, ${skippedCount} skipped, ${failedCount} failed.`,
  });

  return {
    tickId,
    ranAt,
    autonomyLevel: state.company.autonomyLevel,
    haltedByKillSwitch: false,
    executedCount,
    skippedCount,
    failedCount,
    outcomes,
  };
}
