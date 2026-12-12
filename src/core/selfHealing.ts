/**
 * CorpOS v4.6.0 Self-Healing Operations & Auth Continuity Diagnostics
 * (`src/core/selfHealing.ts`).
 *
 * Agents:
 *   - Agent #38 `Aryan` (`ops-auth-keeper`): Gmail OAuth2 continuity & `auth health` / `/health`
 *   - `Devika` (`ops-coo`) + `Nikhil` (`ops-continuity`): Stalled `WORK_IN_PROGRESS` deal recovery
 *   - `Sameer` (`eng-devops`): Transient DLQ auto-triage, SHA-256 audit chain integrity & RSS watchdog
 *
 * STRICT SECURITY GUARANTEES:
 *   - NEVER retries DLQ entries caused by DLP_BLOCK, HARD_OPT_OUT, SECURITY_DENY,
 *     FINANCIAL_TX, PROTECTED_FILE, SELF_VERIFY_BLOCK, or KILL_SWITCH.
 *   - NEVER reads, logs, or persists raw OAuth/bot/edge secrets in reports or SQLite.
 *   - Respects Emergency Kill Switch unconditionally.
 */

import { generateId, nowIso } from './crypto.ts';
import type { CorpOSOrchestrator } from './orchestrator.ts';
import { createAuditEntry, verifyAuditChain } from './security.ts';
import type {
  AgencyDeal,
  AgencyDealStatus,
  AuditEntry,
  DeadLetterItem,
  DealEvent,
  PersistedCorpState,
  SystemHeartbeat,
} from './types.ts';
import { getEdgeDrainConfig } from '../integrations/edgeDrainClient.ts';
import {
  getGmailAuthMode,
  type GmailAuthMode,
} from '../integrations/gmailClient.ts';
import type { StorageAdapter } from '../storage/adapter.ts';

export interface AuthSystemHealthReport {
  gmailAuthMode: GmailAuthMode;
  telegramBotStatus: 'CONFIGURED' | 'UNCONFIGURED';
  cloudflareEdgeStatus: 'CONFIGURED' | 'UNCONFIGURED';
  sqliteWalMode: string;
  auditChainStatus: 'OK' | 'TAMPERED';
  auditCheckedEntries: number;
  openDlqCount: number;
  rssMb: number;
  rssWarning: boolean;
  agentCount: number;
  checkedAt: string;
}

export interface StalledDealRecoveryRecord {
  dealId: string;
  clientName: string;
  fromStatus: AgencyDealStatus;
  toStatus: AgencyDealStatus;
  stalledMs: number;
  revisionCount: number;
}

export interface SelfHealingOptions {
  /** Threshold in ms before a WORK_IN_PROGRESS deal is treated as stalled (default 30 min). */
  stallThresholdMs?: number;
  /** Maximum controlled retries for transient DLQ failures (default 3). */
  maxRetries?: number;
  /** RSS warning threshold in MB (default 250 MB). */
  rssWarningThresholdMb?: number;
  /** Optional clock override for deterministic tests. */
  now?: Date;
  /** Optional environment map override. */
  env?: Record<string, string | undefined>;
}

export interface SelfHealingReport {
  ok: boolean;
  cycleId: string;
  ranAt: string;
  haltedByKillSwitch: boolean;
  recoveredDeals: StalledDealRecoveryRecord[];
  triagedTransientDlqIds: string[];
  blockedSecurityDlqIds: string[];
  exhaustedDlqIds: string[];
  auditChainValid: boolean;
  auditChainCheckedEntries: number;
  rssMb: number;
  rssWarning: boolean;
  rssThresholdMb: number;
  openDlqCountAfter: number;
  warnings: string[];
}

type StorageWithExtras = StorageAdapter & {
  getPragmas?: () => { journal_mode?: string };
  readAuditLogFromDisk?: () => AuditEntry[];
};

export type SelfHealingTarget = CorpOSOrchestrator | StorageWithExtras;

function isOrchestrator(target: SelfHealingTarget): target is CorpOSOrchestrator {
  return (
    typeof target === 'object' &&
    target !== null &&
    'storage' in target &&
    typeof (target as CorpOSOrchestrator).appendAudit === 'function'
  );
}

function unwrapStorage(target: SelfHealingTarget): StorageWithExtras {
  return isOrchestrator(target)
    ? (target.storage as StorageWithExtras)
    : target;
}

function resolveEnv(
  override?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  if (override) return override;
  if (typeof process !== 'undefined' && process.env) {
    return process.env as Record<string, string | undefined>;
  }
  return {};
}

function measureProcessRssMb(): number {
  try {
    if (
      typeof process !== 'undefined' &&
      typeof process.memoryUsage === 'function'
    ) {
      return Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(1));
    }
  } catch {
    // Browser-safe fallback
  }
  return 0;
}

const SECURITY_BLOCKED_DLQ_PATTERNS: RegExp[] = [
  /\bDLP_BLOCK\b/i,
  /\bHARD_OPT_OUT\b/i,
  /\bOPT_OUT\b/i,
  /\bSECURITY_DENY\b/i,
  /\bFINANCIAL_TX\b/i,
  /\bDENY_SPEND_LIMIT\b/i,
  /\bPROTECTED_FILE\b/i,
  /\bSELF_VERIFY_BLOCK\b/i,
  /\bKILL_SWITCH\b/i,
  /\bASI09\b/i,
  /\bOWNER_LOCK\b/i,
  /\bUNBREAKABLE\b/i,
  /\bSECRET_LEAK\b/i,
  /opt(?:ed)?[-\s]?out/i,
  /financial.*lock/i,
];

const TRANSIENT_DLQ_PATTERNS: RegExp[] = [
  /\b429\b/,
  /\b502\b/,
  /\b503\b/,
  /\b504\b/,
  /\b401\b/,
  /\bECONNRESET\b/i,
  /\bETIMEDOUT\b/i,
  /\bENOTFOUND\b/i,
  /\bEAI_AGAIN\b/i,
  /\bECONNREFUSED\b/i,
  /\bFETCH_FAILED\b/i,
  /\bNETWORK\b/i,
  /\bTIMEOUT\b/i,
  /\bRATE[_ -]?LIMIT\b/i,
  /\bTEMPORARY\b/i,
  /\bTRANSIENT\b/i,
  /\bBAD GATEWAY\b/i,
  /\bSERVICE UNAVAILABLE\b/i,
  /\bGATEWAY TIMEOUT\b/i,
  /\bTOKEN EXPIRED\b/i,
];

function classifyDlqItem(
  item: DeadLetterItem,
): 'SECURITY_BLOCKED' | 'TRANSIENT' | 'NON_TRANSIENT' {
  let payloadText = '';
  try {
    payloadText = JSON.stringify(item.payload ?? {});
  } catch {
    payloadText = '';
  }
  const combined = `${item.toolId} ${item.errorMessage} ${payloadText}`;

  for (const pat of SECURITY_BLOCKED_DLQ_PATTERNS) {
    if (pat.test(combined)) {
      return 'SECURITY_BLOCKED';
    }
  }
  for (const pat of TRANSIENT_DLQ_PATTERNS) {
    if (pat.test(combined)) {
      return 'TRANSIENT';
    }
  }
  return 'NON_TRANSIENT';
}

async function appendAuditToTarget(
  target: SelfHealingTarget,
  input: {
    actorId: string;
    eventType: 'SELF_HEAL_CYCLE';
    targetId: string;
    outcome: 'ALLOW' | 'DENY' | 'INFO';
    details: string;
    timestamp: string;
  },
): Promise<void> {
  if (isOrchestrator(target)) {
    await target.appendAudit({
      actorId: input.actorId,
      eventType: input.eventType,
      targetId: input.targetId,
      outcome: input.outcome,
      details: input.details,
    });
    return;
  }
  const storage = unwrapStorage(target);
  const state = storage.getState();
  const prevEntry = state.auditLog[state.auditLog.length - 1];
  const entry = await createAuditEntry({
    prevEntry,
    actorId: input.actorId,
    eventType: input.eventType,
    targetId: input.targetId,
    outcome: input.outcome,
    details: input.details,
    timestamp: input.timestamp,
  });
  await storage.appendAudit(entry);
}

/**
 * Collects zero-secret integration, SQLite WAL, SHA-256 audit chain, DLQ, and RSS diagnostics
 * owned by Agent #38 (`Aryan`, `ops-auth-keeper`).
 */
export async function collectAuthSystemHealth(
  target: SelfHealingTarget,
  envOverride?: Record<string, string | undefined>,
): Promise<AuthSystemHealthReport> {
  const env = resolveEnv(envOverride);
  const storage = unwrapStorage(target);
  const state: PersistedCorpState = storage.getState();

  const gmailAuthMode = getGmailAuthMode(env);
  const telegramBotStatus =
    Boolean((env.CORPOS_TELEGRAM_BOT_TOKEN || '').trim()) &&
    Boolean((env.CORPOS_TELEGRAM_CHAT_ID || '').trim())
      ? 'CONFIGURED'
      : 'UNCONFIGURED';

  const edgeCfg = getEdgeDrainConfig(env);
  const cloudflareEdgeStatus =
    edgeCfg.configured ||
    Boolean((env.CORPOS_TELEGRAM_WEBHOOK_SECRET || '').trim())
      ? 'CONFIGURED'
      : 'UNCONFIGURED';

  let sqliteWalMode = 'in-memory';
  if (typeof storage.getPragmas === 'function') {
    try {
      sqliteWalMode = String(storage.getPragmas()?.journal_mode || 'unknown');
    } catch {
      sqliteWalMode = 'unknown';
    }
  }

  const auditEntries =
    typeof storage.readAuditLogFromDisk === 'function'
      ? storage.readAuditLogFromDisk()
      : state.auditLog;
  const auditCheck = await verifyAuditChain(auditEntries);
  const openDlqCount = state.deadLetterQueue.filter(
    (d) => d.status === 'OPEN',
  ).length;
  const rssMb = measureProcessRssMb();

  return {
    gmailAuthMode,
    telegramBotStatus,
    cloudflareEdgeStatus,
    sqliteWalMode,
    auditChainStatus: auditCheck.valid ? 'OK' : 'TAMPERED',
    auditCheckedEntries: auditCheck.checkedEntries,
    openDlqCount,
    rssMb,
    rssWarning: rssMb > 250,
    agentCount: state.agents.length,
    checkedAt: nowIso(),
  };
}

/**
 * Formats the Aryan (`ops-auth-keeper`) health diagnostic report for CLI and Telegram `/health`.
 */
export function formatAuthHealthReport(report: AuthSystemHealthReport): string {
  const lines = [
    `=== CorpOS Auth & System Health (Aryan #38) ===`,
    `Gmail Auth Mode:          ${report.gmailAuthMode}`,
    `Telegram Bot Status:      ${report.telegramBotStatus}`,
    `Cloudflare Edge Webhook:  ${report.cloudflareEdgeStatus}`,
    `SQLite WAL & Audit Chain: WAL=${report.sqliteWalMode} | SHA-256=${report.auditChainStatus} (${report.auditCheckedEntries} entries)`,
    `Open DLQ Count:           ${report.openDlqCount}`,
    `Process RSS Memory:       ${report.rssMb.toFixed(1)} MB${report.rssWarning ? ' [WARNING >250 MB]' : ' (nominal)'}`,
    `Active Specialist Roster: ${report.agentCount} agents`,
  ];
  return lines.join('\n');
}

/**
 * Runs a single Self-Healing Ops cycle (Devika + Nikhil + Sameer):
 *  1. Verifies SHA-256 audit chain integrity & process RSS memory budget (Sameer).
 *  2. Recovers stalled `WORK_IN_PROGRESS` deals older than `stallThresholdMs` (Devika + Nikhil).
 *  3. Auto-triages transient `OPEN` DLQ items up to `maxRetries` while strictly blocking
 *     DLP_BLOCK, HARD_OPT_OUT, SECURITY_DENY, and FINANCIAL_TX retries (Sameer).
 */
export async function runSelfHealingCycle(
  target: SelfHealingTarget,
  options: SelfHealingOptions = {},
): Promise<SelfHealingReport> {
  const storage = unwrapStorage(target);
  const state = storage.getState();
  const nowDate = options.now ?? new Date();
  const nowMs = nowDate.getTime();
  const ranAt = nowDate.toISOString();
  const cycleId = generateId('heal');

  const stallThresholdMs = Math.max(
    1,
    Math.floor(options.stallThresholdMs ?? 30 * 60 * 1000),
  );
  const maxRetries = Math.max(1, Math.floor(options.maxRetries ?? 3));
  const rssThresholdMb = options.rssWarningThresholdMb ?? 250;

  const warnings: string[] = [];

  // 1. Audit Chain Integrity & Memory Watchdog (Sameer)
  const auditEntries =
    typeof storage.readAuditLogFromDisk === 'function'
      ? storage.readAuditLogFromDisk()
      : state.auditLog;
  const auditCheck = await verifyAuditChain(auditEntries);
  if (!auditCheck.valid) {
    warnings.push(
      `SHA-256 audit chain integrity failure at seq ${auditCheck.brokenAtSeq ?? 'unknown'}.`,
    );
  }

  const rssMb = measureProcessRssMb();
  const rssWarning = rssMb > rssThresholdMb;
  if (rssWarning) {
    warnings.push(
      `Process RSS memory ${rssMb.toFixed(1)} MB exceeds ${rssThresholdMb} MB budget.`,
    );
  }

  const recoveredDeals: StalledDealRecoveryRecord[] = [];
  const triagedTransientDlqIds: string[] = [];
  const blockedSecurityDlqIds: string[] = [];
  const exhaustedDlqIds: string[] = [];

  const haltedByKillSwitch = Boolean(state.company.emergencyStopped);

  if (!haltedByKillSwitch) {
    // 2. Stalled Deal Recovery (Devika + Nikhil)
    const dealsSnapshot: AgencyDeal[] = [...(state.agencyDeals ?? [])];
    for (const deal of dealsSnapshot) {
      if (deal.status !== 'WORK_IN_PROGRESS' || deal.optedOut) {
        continue;
      }
      const updatedMs = Date.parse(deal.updatedAt || deal.createdAt);
      if (!Number.isFinite(updatedMs)) continue;
      const stalledMs = nowMs - updatedMs;
      if (stalledMs < stallThresholdMs) continue;

      const revisionCount = Number(deal.revisionCount ?? 0);
      const nextStatus: AgencyDealStatus =
        revisionCount > 0
          ? 'REVISION_PENDING_REBUILD'
          : 'INTERESTED_PENDING_BUILD';

      const updatedDeal: AgencyDeal = {
        ...deal,
        status: nextStatus,
        updatedAt: ranAt,
      };
      await storage.upsertAgencyDeal(updatedDeal);

      const event: DealEvent = {
        id: generateId('devevt'),
        dealId: deal.dealId,
        agentId: 'ops-continuity',
        eventType: 'SELF_HEAL_STALLED_DEAL',
        payload: {
          fromStatus: 'WORK_IN_PROGRESS',
          toStatus: nextStatus,
          stalledMinutes: Math.round(stalledMs / 60000),
          revisionCount,
          details: `Nikhil & Devika recovered stalled WORK_IN_PROGRESS deal (stalled ${Math.round(stalledMs / 60000)} min, revisionCount=${revisionCount}) -> ${nextStatus}.`,
        },
        createdAt: ranAt,
      };
      await storage.appendDealEvent(event);

      recoveredDeals.push({
        dealId: deal.dealId,
        clientName: deal.clientName,
        fromStatus: 'WORK_IN_PROGRESS',
        toStatus: nextStatus,
        stalledMs,
        revisionCount,
      });
    }

    // 3. Transient DLQ Auto-Triage (Sameer)
    const dlqSnapshot: DeadLetterItem[] = [...(state.deadLetterQueue ?? [])];
    for (const item of dlqSnapshot) {
      if (item.status !== 'OPEN') continue;

      const category = classifyDlqItem(item);
      if (category === 'SECURITY_BLOCKED') {
        blockedSecurityDlqIds.push(item.dlqId);
        continue;
      }
      if (category !== 'TRANSIENT') {
        continue;
      }

      if (item.attempts >= maxRetries) {
        exhaustedDlqIds.push(item.dlqId);
        warnings.push(
          `DLQ ${item.dlqId} reached maxRetries (${item.attempts}/${maxRetries}); manual review required.`,
        );
        continue;
      }

      const nextItem: DeadLetterItem = {
        ...item,
        status: 'RETRIED',
        attempts: item.attempts + 1,
        payload: {
          ...(item.payload ?? {}),
          selfHealTriagedAt: ranAt,
          selfHealCycleId: cycleId,
          selfHealReason: 'transient_auto_triage',
        },
        updatedAt: ranAt,
      };
      await storage.upsertDlqItem(nextItem);
      triagedTransientDlqIds.push(item.dlqId);
    }
  } else {
    warnings.push('Emergency Kill Switch engaged; skipped deal recovery and DLQ auto-triage.');
  }

  const openDlqCountAfter = storage
    .getState()
    .deadLetterQueue.filter((d) => d.status === 'OPEN').length;

  const activeAgentsCount = state.agents.filter(
    (a) => a.status === 'ACTIVE',
  ).length;
  const heartbeat: SystemHeartbeat = {
    heartbeatId: generateId('hb'),
    status: !auditCheck.valid
      ? 'HALTED'
      : rssWarning || exhaustedDlqIds.length > 0
        ? 'DEGRADED'
        : 'HEALTHY',
    activeAgents: activeAgentsCount,
    stalledTasksRecovered: recoveredDeals.length,
    dlqEscalated: openDlqCountAfter,
    auditChainValid: auditCheck.valid,
    activeProvider: state.company.activeProvider,
    details: `Self-Healing Ops (${cycleId}): recoveredDeals=${recoveredDeals.length}, triagedTransientDlq=${triagedTransientDlqIds.length}, blockedSecurityDlq=${blockedSecurityDlqIds.length}, rss=${rssMb.toFixed(1)}MB.`,
    createdAt: ranAt,
  };
  await storage.appendHeartbeat(heartbeat);

  if (auditCheck.valid) {
    await appendAuditToTarget(target, {
      actorId: 'eng-devops',
      eventType: 'SELF_HEAL_CYCLE',
      targetId: cycleId,
      outcome: rssWarning ? 'INFO' : 'ALLOW',
      details: `Sameer/Nikhil/Devika self-healing cycle: recoveredDeals=${recoveredDeals.length}, triagedTransientDlq=${triagedTransientDlqIds.length}, blockedSecurityDlq=${blockedSecurityDlqIds.length}, auditChain=OK, rss=${rssMb.toFixed(1)}MB.`,
      timestamp: ranAt,
    });
  }

  return {
    ok: auditCheck.valid && !rssWarning,
    cycleId,
    ranAt,
    haltedByKillSwitch,
    recoveredDeals,
    triagedTransientDlqIds,
    blockedSecurityDlqIds,
    exhaustedDlqIds,
    auditChainValid: auditCheck.valid,
    auditChainCheckedEntries: auditCheck.checkedEntries,
    rssMb,
    rssWarning,
    rssThresholdMb,
    openDlqCountAfter,
    warnings,
  };
}

/**
 * Formats the Self-Healing Ops summary for `node cli.mjs ops heal` and Telegram `/heal`.
 */
export function formatSelfHealingSummary(report: SelfHealingReport): string {
  const lines = [
    `=== CorpOS Self-Healing Ops (${report.cycleId}) ===`,
    `Status:              ${report.ok ? 'HEALTHY' : 'ATTENTION'}${report.haltedByKillSwitch ? ' (KILL SWITCH ENGAGED)' : ''}`,
    `Stalled Deals Fixed: ${report.recoveredDeals.length}`,
    `Transient DLQ Fixed: ${report.triagedTransientDlqIds.length} (security-locked skipped: ${report.blockedSecurityDlqIds.length}, exhausted: ${report.exhaustedDlqIds.length})`,
    `Open DLQ Remaining:  ${report.openDlqCountAfter}`,
    `Audit Chain SHA-256: ${report.auditChainValid ? 'OK' : 'TAMPERED'} (${report.auditChainCheckedEntries} entries)`,
    `Process RSS Memory:  ${report.rssMb.toFixed(1)} MB${report.rssWarning ? ` [WARNING >${report.rssThresholdMb} MB]` : ' (nominal)'}`,
  ];
  for (const d of report.recoveredDeals) {
    lines.push(
      `  - Recovered ${d.dealId} (${d.clientName}): ${d.fromStatus} -> ${d.toStatus}`,
    );
  }
  for (const w of report.warnings) {
    lines.push(`  ! ${w}`);
  }
  return lines.join('\n');
}
