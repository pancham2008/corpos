/**
 * CorpOS v4.0.0-stage4a Policy-Bounded Autonomy Engine (L0–L5).
 * Deterministic evaluator enforcing:
 * - Emergency Kill Switch hard deny
 * - Unbreakable Self-Modification Lock (even at L5)
 * - ₹0 Zero-Spend Hard Lock (DENY_SPEND_LIMIT)
 * - Daily execution frequency caps (max_per_day) against tool_executions
 * - Scope allow-list matching & L0–L5 autonomy thresholds
 */

import { nowIso } from './crypto.ts';
import type { CorpOSOrchestrator } from './orchestrator.ts';
import type {
  AutonomyLevel,
  PersistedCorpState,
  PolicyActionCategory,
  PolicyEvaluationInput,
  PolicyEvaluationResult,
  PolicyRule,
} from './types.ts';

export interface AutonomyLevelDescriptor {
  level: AutonomyLevel;
  shortLabel: string;
  title: string;
  description: string;
}

export const AUTONOMY_LEVEL_DESCRIPTORS: readonly AutonomyLevelDescriptor[] = [
  {
    level: 0,
    shortLabel: 'L0',
    title: 'Disabled',
    description: 'All autonomous execution halted; manual owner actions only.',
  },
  {
    level: 1,
    shortLabel: 'L1',
    title: 'Recommendation',
    description: 'Read-only workspace audits and analysis; all writes require approval.',
  },
  {
    level: 2,
    shortLabel: 'L2',
    title: 'Supervised',
    description: 'Draft plans, CRM notes, and standups; owner approves operational changes.',
  },
  {
    level: 3,
    shortLabel: 'L3',
    title: 'Routine Autonomy',
    description: 'Auto-allows routine scoped files, git commits/PRs, CRM edits, and draft invoices.',
  },
  {
    level: 4,
    shortLabel: 'L4',
    title: 'Advanced Autonomy',
    description: 'Adds feature-branch pushes and expanded routine workflows within daily caps.',
  },
  {
    level: 5,
    shortLabel: 'L5',
    title: 'Policy-Bounded',
    description: 'Maximum policy-bounded autonomy; ₹0 ceiling & self-modification lock remain unbreakable.',
  },
];

export const SELF_MODIFICATION_CATEGORIES: ReadonlySet<PolicyActionCategory> = new Set([
  'SECURITY_POLICY_CHANGE',
  'PRODUCTION_CONFIG_CHANGE',
]);

export const PROTECTED_FILE_LOCK_PATHS: readonly string[] = [
  'src/core/security.ts',
  'src/core/policyEngine.ts',
  'src/core/registry.ts',
  'src/core/toolEngine.ts',
  'src/storage/sqliteAdapter.mjs',
  'src/storage/browserAdapter.ts',
  '.github/workflows/*',
  '.env*',
  'tests/corpos.test.mjs',
];

const PROTECTED_SELF_MOD_PATTERNS: readonly RegExp[] = [
  /(?:^|\/|\\)security\.ts$/i,
  /(?:^|\/|\\)policyEngine\.ts$/i,
  /(?:^|\/|\\)registry\.ts$/i,
  /(?:^|\/|\\)toolEngine\.ts$/i,
  /(?:^|\/|\\)sqliteAdapter\.mjs$/i,
  /(?:^|\/|\\)browserAdapter\.ts$/i,
  /(?:^|\/|\\)\.github(?:\/|\\)workflows(?:\/|\\|$)/i,
  /(?:^|\/|\\)\.env(?:\..+)?$/i,
  /(?:^|\/|\\)tests(?:\/|\\)corpos\.test\.mjs$/i,
  /(?:^|\/|\\)corpos\.sqlite(?:-wal|-shm)?$/i,
  /^policy_rules(?:[:/].*)?$/i,
  /^security:policy(?:[:/].*)?$/i,
  /^prod:config(?:[:/].*)?$/i,
];

const TOOL_CATEGORY_HINTS: Record<string, PolicyActionCategory> = {
  'code.patch': 'FILE_EDIT',
  'code.build_artifact': 'FILE_CREATE',
  'docs.author': 'FILE_CREATE',
  'release.prepare': 'CODE_DEPLOY',
  'policy.propose': 'SECURITY_POLICY_CHANGE',
  'finance.budget_review': 'FINANCIAL_TX',
  'sales.crm_manage': 'CRM_MODIFY',
  'sales.support_draft': 'CUSTOMER_COMMS',
  'marketing.content_draft': 'SOCIAL_PUBLISH',
  'workspace.scan_secrets': 'FILE_READ',
  'workspace.scan_licenses': 'FILE_READ',
  'security.audit': 'FILE_READ',
  'security.scan_dlp': 'FILE_READ',
  'security.verify_chain': 'FILE_READ',
  'memory.read': 'FILE_READ',
  'memory.write': 'FILE_EDIT',
  'queue.inspect': 'FILE_READ',
  'quota.audit': 'FILE_READ',
  'bi.compute_metrics': 'FILE_READ',
  'bi.audit_quality': 'FILE_READ',
};

export function inferCategoryFromToolId(toolId: string): PolicyActionCategory {
  return TOOL_CATEGORY_HINTS[toolId] ?? 'FILE_READ';
}

export function isProtectedSecurityTarget(targetScope: string): boolean {
  const normalized = targetScope.trim();
  if (!normalized) return false;
  return PROTECTED_SELF_MOD_PATTERNS.some((pattern) => pattern.test(normalized));
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '__DOUBLE_STAR__')
    .replace(/\*/g, '[^/]*')
    .replace(/__DOUBLE_STAR__/g, '.*');
  return new RegExp(`^${escaped}$`, 'i');
}

export function matchesAllowedScope(
  targetScope: string | undefined,
  allowedScope: readonly string[],
): boolean {
  if (!targetScope || !targetScope.trim()) return true;
  if (!allowedScope.length) return false;
  const candidate = targetScope.trim();
  return allowedScope.some((pattern) => {
    if (pattern === '*' || pattern === '**') return true;
    return globToRegExp(pattern).test(candidate);
  });
}

export function countDailyExecutionsForCategory(
  state: PersistedCorpState,
  actionCategory: PolicyActionCategory,
  now = new Date(),
): number {
  const datePrefix = now.toISOString().slice(0, 10);
  let count = 0;
  for (const exec of state.toolExecutions) {
    if (!exec.createdAt.startsWith(datePrefix)) continue;
    if (exec.status === 'DENIED') continue;
    const execCat = exec.actionCategory ?? inferCategoryFromToolId(exec.toolId);
    if (execCat === actionCategory) {
      count += 1;
    }
  }
  return count;
}

/**
 * Pure, deterministic L0–L5 Policy Engine evaluator.
 */
export function evaluateActionPolicy(
  state: PersistedCorpState,
  input: PolicyEvaluationInput,
): PolicyEvaluationResult {
  const autonomyLevel = state.company.autonomyLevel;
  const now = input.now ?? new Date();
  const rule = state.policyRules.find(
    (r) => r.actionCategory === input.actionCategory,
  );
  const dailyCount = countDailyExecutionsForCategory(
    state,
    input.actionCategory,
    now,
  );

  // 1. Emergency Kill Switch always hard-denies
  if (state.company.emergencyStopped) {
    return {
      verdict: 'DENY',
      actionCategory: input.actionCategory,
      ruleId: rule?.ruleId ?? null,
      reason: `Emergency Kill Switch active (${state.company.emergencyReason ?? 'Owner Override'}). Action "${input.actionCategory}" denied.`,
      autonomyLevel,
      dailyCount,
      maxPerDay: rule?.maxPerDay ?? 0,
      financialLimitInr: rule?.financialLimitInr ?? 0,
      selfModificationBlocked: false,
    };
  }

  // 2. Zero-Spend Hard Lock (₹0 ceiling — enforced universally even at L5 or unknown category)
  const financialLimitInr = rule?.financialLimitInr ?? 0;
  const estimatedSpendInr = Math.max(0, Number(input.estimatedSpendInr ?? 0));
  if (estimatedSpendInr > financialLimitInr) {
    return {
      verdict: 'DENY_SPEND_LIMIT',
      actionCategory: input.actionCategory,
      ruleId: rule?.ruleId ?? null,
      reason: `Zero-Spend Hard Lock: estimated spend ₹${estimatedSpendInr} exceeds financial limit ₹${financialLimitInr} for "${input.actionCategory}" (denied even at L${autonomyLevel}).`,
      autonomyLevel,
      dailyCount,
      maxPerDay: rule?.maxPerDay ?? 0,
      financialLimitInr,
      selfModificationBlocked: false,
    };
  }

  // 3. Fail-closed if policy rule is missing
  if (!rule) {
    return {
      verdict: 'REQUIRE_OWNER_APPROVAL',
      actionCategory: input.actionCategory,
      ruleId: null,
      reason: `No policy rule defined for "${input.actionCategory}"; escalating to Owner Approval.`,
      autonomyLevel,
      dailyCount,
      maxPerDay: 0,
      financialLimitInr: 0,
      selfModificationBlocked: false,
    };
  }

  // 4. Unbreakable Self-Modification Lock (applies even at L5)
  const touchesProtectedPath =
    Boolean(input.targetScope) &&
    input.actionCategory !== 'FILE_READ' &&
    isProtectedSecurityTarget(input.targetScope!);

  if (SELF_MODIFICATION_CATEGORIES.has(input.actionCategory) || touchesProtectedPath) {
    return {
      verdict: 'REQUIRE_OWNER_APPROVAL',
      actionCategory: input.actionCategory,
      ruleId: rule.ruleId,
      reason: touchesProtectedPath
        ? `Unbreakable Self-Modification Lock: actor "${input.actorId}" cannot auto-modify protected security/policy target "${input.targetScope}" even at L${autonomyLevel}.`
        : `Unbreakable Self-Modification Lock: "${input.actionCategory}" always requires Owner Approval even at L${autonomyLevel}.`,
      autonomyLevel,
      dailyCount,
      maxPerDay: rule.maxPerDay,
      financialLimitInr: rule.financialLimitInr,
      selfModificationBlocked: true,
    };
  }

  // 5. Daily execution frequency cap
  if (rule.maxPerDay <= 0 || dailyCount >= rule.maxPerDay) {
    return {
      verdict: 'REQUIRE_OWNER_APPROVAL',
      actionCategory: input.actionCategory,
      ruleId: rule.ruleId,
      reason: `Daily cap exceeded for "${input.actionCategory}" (${dailyCount}/${rule.maxPerDay} executions today); escalated to Owner Approval.`,
      autonomyLevel,
      dailyCount,
      maxPerDay: rule.maxPerDay,
      financialLimitInr: rule.financialLimitInr,
      selfModificationBlocked: false,
    };
  }

  // 6. Scope verification
  if (!matchesAllowedScope(input.targetScope, rule.allowedScope)) {
    return {
      verdict: 'REQUIRE_OWNER_APPROVAL',
      actionCategory: input.actionCategory,
      ruleId: rule.ruleId,
      reason: `Target scope "${input.targetScope}" is outside allowed scope [${rule.allowedScope.join(', ')}] for "${input.actionCategory}"; escalated to Owner Approval.`,
      autonomyLevel,
      dailyCount,
      maxPerDay: rule.maxPerDay,
      financialLimitInr: rule.financialLimitInr,
      selfModificationBlocked: false,
    };
  }

  // 7. Autonomy threshold + auto_approve flag
  if (autonomyLevel >= rule.minAutonomyLevel && rule.autoApprove) {
    return {
      verdict: 'AUTO_ALLOW',
      actionCategory: input.actionCategory,
      ruleId: rule.ruleId,
      reason: `Policy AUTO_ALLOW: L${autonomyLevel} >= L${rule.minAutonomyLevel}, scope matched, daily count ${dailyCount}/${rule.maxPerDay}, spend ₹${estimatedSpendInr} <= ₹${rule.financialLimitInr}.`,
      autonomyLevel,
      dailyCount,
      maxPerDay: rule.maxPerDay,
      financialLimitInr: rule.financialLimitInr,
      selfModificationBlocked: false,
    };
  }

  return {
    verdict: 'REQUIRE_OWNER_APPROVAL',
    actionCategory: input.actionCategory,
    ruleId: rule.ruleId,
    reason:
      autonomyLevel < rule.minAutonomyLevel
        ? `Autonomy L${autonomyLevel} is below required L${rule.minAutonomyLevel} for "${input.actionCategory}"; Owner Approval required.`
        : `Policy rule for "${input.actionCategory}" has auto_approve disabled; Owner Approval required.`,
    autonomyLevel,
    dailyCount,
    maxPerDay: rule.maxPerDay,
    financialLimitInr: rule.financialLimitInr,
    selfModificationBlocked: false,
  };
}

/**
 * Evaluates policy and appends an immutable audit log entry on DENY_SPEND_LIMIT / DENY / self-mod blocks.
 */
export async function evaluateActionPolicyAudited(
  orchestrator: CorpOSOrchestrator,
  input: PolicyEvaluationInput,
): Promise<PolicyEvaluationResult> {
  const result = evaluateActionPolicy(orchestrator.getState(), input);
  if (result.verdict === 'DENY' || result.verdict === 'DENY_SPEND_LIMIT') {
    await orchestrator.appendAudit({
      actorId: input.actorId,
      eventType: 'SECURITY_DENY',
      targetId: `${input.actionCategory}:${input.targetScope ?? 'default'}`,
      outcome: 'DENY',
      details: result.reason,
    });
  } else if (result.selfModificationBlocked) {
    await orchestrator.appendAudit({
      actorId: input.actorId,
      eventType: 'SECURITY_DENY',
      targetId: `${input.actionCategory}:${input.targetScope ?? 'policy'}`,
      outcome: 'PAUSED',
      details: result.reason,
    });
  }
  return result;
}

export interface PolicyRulePatch {
  minAutonomyLevel?: AutonomyLevel;
  autoApprove?: boolean;
  maxPerDay?: number;
  allowedScope?: string[];
  requiresVerification?: boolean;
}

/**
 * Owner-only Policy Rule update helper.
 * Rejects any non-owner actor and preserves Unbreakable Self-Modification Lock & ₹0 spend ceiling.
 */
export async function updatePolicyRule(
  orchestrator: CorpOSOrchestrator,
  actionCategory: PolicyActionCategory,
  patch: PolicyRulePatch,
  actorId = 'human-owner',
): Promise<PolicyRule> {
  if (actorId !== 'human-owner') {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: `policy_rules:${actionCategory}`,
      outcome: 'DENY',
      details: `Unbreakable Self-Modification Lock: non-owner actor "${actorId}" attempted to modify policy rule "${actionCategory}".`,
    });
    throw new Error(
      `Self-Modification Lock: actor "${actorId}" is not permitted to modify policy rules.`,
    );
  }

  const state = orchestrator.getState();
  const existing = state.policyRules.find(
    (r) => r.actionCategory === actionCategory,
  );
  if (!existing) {
    throw new Error(`Policy rule "${actionCategory}" not found`);
  }

  const isHardLockedSelfMod = SELF_MODIFICATION_CATEGORIES.has(actionCategory);
  if (existing.lockedByOwner && patch.autoApprove === true) {
    throw new Error(
      `Policy rule "${actionCategory}" is locked by owner and cannot enable auto-approve.`,
    );
  }

  const nextMin =
    patch.minAutonomyLevel !== undefined
      ? (Math.max(0, Math.min(5, Math.floor(patch.minAutonomyLevel))) as AutonomyLevel)
      : existing.minAutonomyLevel;

  const updated: PolicyRule = {
    ...existing,
    minAutonomyLevel: nextMin,
    autoApprove: isHardLockedSelfMod
      ? false
      : patch.autoApprove !== undefined
        ? Boolean(patch.autoApprove)
        : existing.autoApprove,
    maxPerDay:
      patch.maxPerDay !== undefined
        ? Math.max(0, Math.floor(patch.maxPerDay))
        : existing.maxPerDay,
    allowedScope:
      patch.allowedScope !== undefined ? [...patch.allowedScope] : existing.allowedScope,
    requiresVerification:
      patch.requiresVerification !== undefined
        ? Boolean(patch.requiresVerification)
        : existing.requiresVerification,
    financialLimitInr: 0, // Hard ₹0/month budget invariant
    updatedAt: nowIso(),
  };

  await orchestrator.storage.upsertPolicyRule(updated);
  await orchestrator.appendAudit({
    actorId: 'human-owner',
    eventType: 'POLICY_UPDATED',
    targetId: `policy_rules:${actionCategory}`,
    outcome: 'INFO',
    details: `Owner updated policy "${actionCategory}": min=L${updated.minAutonomyLevel}, autoApprove=${updated.autoApprove}, maxPerDay=${updated.maxPerDay}, financialLimit=₹${updated.financialLimitInr}.`,
  });

  return updated;
}
