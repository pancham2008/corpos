/**
 * CorpOS v4.0.0-stage4b Real Sandboxed Autonomous Coding, Test & Rollback Engine
 * (`src/engineering/codeRunner.mjs`).
 *
 * Gives `eng-dev`, `eng-qa`, and `sec-appsec` real, safe software engineering
 * execution on any target git repository, routed through `policyEngine` & `toolEngine`:
 * - Unbreakable Path-Jail & Protected-File Lock (even at Autonomy L5)
 * - Isolated branch creation (`corpos/auto-<taskId>`) — NEVER edits main/master directly
 * - Pre-commit `sec-ciso` secret scan across modified files with instant abort & rollback
 * - Real test execution in a child process (`shell: false`, bounded timeout)
 * - Automatic Safe Rollback on test or security failure (`RECOVERY_ROLLBACK` + DLQ enqueue)
 * - Canonical SHA-256 `EngineeringVerificationReceipt` on verified commit
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { generateId, nowIso, sha256Hex } from '../core/crypto.ts';
import {
  evaluateActionPolicy,
  isProtectedSecurityTarget,
} from '../core/policyEngine.ts';
import { scanForSecrets } from '../core/security.ts';
import { ToolExecutionEngine } from '../core/toolEngine.ts';
import { PathJailError, resolveJailedPath } from '../tools/workspaceScanner.mjs';

const HARD_PROTECTED_PATTERNS = [
  /^src\/core\/security\.ts$/i,
  /^src\/core\/policyEngine\.ts$/i,
  /^src\/core\/registry\.ts$/i,
  /^src\/core\/toolEngine\.ts$/i,
  /^src\/storage\/sqliteAdapter\.mjs$/i,
  /^src\/storage\/browserAdapter\.ts$/i,
  /^\.github\/workflows(?:\/|$)/i,
  /(?:^|\/)\.env(?:\..+)?$/i,
  /^tests\/corpos\.test\.mjs$/i,
];

function normalizeRepoRelPath(relPath) {
  return String(relPath || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
}

/**
 * Checks whether a target repository relative path is protected by the
 * Unbreakable Protected-File Lock (enforced even at Autonomy L5).
 * @param {string} relPath
 * @returns {boolean}
 */
export function isProtectedEngineeringPath(relPath) {
  const normalized = normalizeRepoRelPath(relPath);
  if (!normalized) return true;
  if (HARD_PROTECTED_PATTERNS.some((re) => re.test(normalized))) {
    return true;
  }
  return isProtectedSecurityTarget(normalized);
}

/**
 * Resolves a patch file path strictly inside `repoDir` while also verifying
 * ancestor directories cannot escape via symlinks before creating new files.
 */
export function resolveSafeRepoFile(repoDir, relPath) {
  const candidate = resolveJailedPath(repoDir, relPath);
  const realBase = fs.realpathSync(path.resolve(repoDir));

  // Walk up to the nearest existing ancestor and confirm it resolves inside realBase
  let probe = path.dirname(candidate);
  while (probe && probe !== path.dirname(probe)) {
    if (fs.existsSync(probe)) {
      const realProbe = fs.realpathSync(probe);
      if (realProbe !== realBase && !realProbe.startsWith(realBase + path.sep)) {
        throw new PathJailError(
          `Ancestor symlink for "${relPath}" escapes repository root.`,
        );
      }
      break;
    }
    probe = path.dirname(probe);
  }

  return candidate;
}

/**
 * Computes the canonical SHA-256 hash for an EngineeringVerificationReceipt.
 */
export async function computeEngineeringReceiptHash(fields) {
  const canonical = JSON.stringify({
    taskId: fields.taskId,
    actorId: fields.actorId,
    branch: fields.branch,
    commitHash: fields.commitHash,
    testCommand: fields.testCommand,
    testExitCode: fields.testExitCode,
    scannedFilesCount: fields.scannedFilesCount,
    secretsFound: fields.secretsFound,
    verifiedBy: fields.verifiedBy,
    verifiedAt: fields.verifiedAt,
  });
  return sha256Hex(canonical);
}

function runGit(repoDir, args) {
  return execFileSync('git', args, {
    cwd: repoDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function sanitizeBranchSuffix(taskId) {
  const cleaned = String(taskId || 'task')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || `task-${Date.now()}`;
}

function rollbackBranchAndTree(repoDir, originalBranch, autoBranch) {
  try {
    runGit(repoDir, ['checkout', '--', '.']);
  } catch {
    // ignore if nothing modified
  }
  try {
    runGit(repoDir, ['clean', '-fd']);
  } catch {
    // ignore if nothing untracked
  }
  if (originalBranch) {
    try {
      runGit(repoDir, ['checkout', originalBranch]);
    } catch {
      // ignore
    }
  }
  if (autoBranch && autoBranch !== originalBranch) {
    try {
      runGit(repoDir, ['branch', '-D', autoBranch]);
    } catch {
      // ignore if branch was not yet created
    }
  }
}

/**
 * Executes a real, sandboxed autonomous code change on a target git repository:
 * 1. Path-Jail & Unbreakable Protected-File Lock check (even at L5)
 * 2. Policy Engine (`FILE_CREATE`/`FILE_EDIT` & `GIT_COMMIT`) + Tool Engine RBAC check
 * 3. Isolated branch checkout (`corpos/auto-<taskId>`) — never edits main/master directly
 * 4. Applies structured patches inside path jail
 * 5. Runs real `sec-ciso` secret scan across modified files -> aborts & rolls back on any hit
 * 6. Runs repository test command in child process with timeout -> aborts & rolls back on failure
 * 7. Commits cleanly and returns SHA-256 EngineeringVerificationReceipt
 *
 * @param {import('../core/orchestrator.ts').CorpOSOrchestrator} orchestrator
 * @param {{
 *   repoDir: string;
 *   taskId: string;
 *   actorId?: string;
 *   commitMessage?: string;
 *   patches: Array<{ path: string; action: 'create' | 'edit'; content: string }>;
 *   testCommand?: string[];
 *   timeoutMs?: number;
 *   toolEngine?: ToolExecutionEngine;
 * }} options
 */
export async function executeSandboxedCodeChange(orchestrator, options) {
  const startedAt = Date.now();
  const actorId = options.actorId ?? 'eng-dev';
  const taskId = options.taskId || generateId('task');
  const repoDir = path.resolve(options.repoDir);
  const patches = Array.isArray(options.patches) ? options.patches : [];
  const testCommand =
    Array.isArray(options.testCommand) && options.testCommand.length > 0
      ? options.testCommand
      : [process.execPath, '--test'];
  const timeoutMs = options.timeoutMs ?? 30_000;
  const toolEngine = options.toolEngine ?? new ToolExecutionEngine(orchestrator);

  const state = orchestrator.getState();

  if (state.company.emergencyStopped) {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: `codeRunner:${taskId}`,
      outcome: 'DENY',
      details: `Sandboxed code execution halted while Emergency Kill Switch is active.`,
    });
    return {
      ok: false,
      taskId,
      actorId,
      branch: null,
      originalBranch: null,
      commitHash: null,
      verdict: 'SECURITY_DENY',
      blockedByProtectedFileLock: false,
      blockedBySecretScan: false,
      rolledBack: false,
      testExitCode: null,
      error: 'Emergency Kill Switch active.',
    };
  }

  if (patches.length === 0) {
    return {
      ok: false,
      taskId,
      actorId,
      branch: null,
      originalBranch: null,
      commitHash: null,
      verdict: 'ERROR',
      blockedByProtectedFileLock: false,
      blockedBySecretScan: false,
      rolledBack: false,
      testExitCode: null,
      error: 'At least one patch operation is required.',
    };
  }

  // 1. Validate Path-Jail & Unbreakable Protected-File Lock on EVERY patch before touching git/disk
  const resolvedPatches = [];
  for (const patch of patches) {
    const normalizedRel = normalizeRepoRelPath(patch.path);
    if (isProtectedEngineeringPath(normalizedRel)) {
      await orchestrator.appendAudit({
        actorId,
        eventType: 'SECURITY_DENY',
        targetId: normalizedRel || '(empty)',
        outcome: 'DENY',
        details: `Unbreakable Protected-File Lock: actor "${actorId}" blocked from modifying protected file "${normalizedRel}" even at Autonomy L${state.company.autonomyLevel}.`,
      });
      await orchestrator.storage.appendToolExecution({
        execId: generateId('exec'),
        toolId: 'code.patch',
        agentId: actorId,
        taskId,
        actionCategory: patch.action === 'create' ? 'FILE_CREATE' : 'FILE_EDIT',
        policyVerdict: 'DENY',
        status: 'DENIED',
        latencyMs: Date.now() - startedAt,
        attempts: 1,
        errorMessage: `Protected-File Lock denied "${normalizedRel}"`,
        createdAt: nowIso(),
      });
      return {
        ok: false,
        taskId,
        actorId,
        branch: null,
        originalBranch: null,
        commitHash: null,
        verdict: 'SECURITY_DENY',
        blockedByProtectedFileLock: true,
        blockedBySecretScan: false,
        rolledBack: false,
        testExitCode: null,
        error: `SECURITY_DENY: Unbreakable Protected-File Lock blocked modification of "${normalizedRel}".`,
      };
    }

    try {
      const absPath = resolveSafeRepoFile(repoDir, normalizedRel);
      resolvedPatches.push({
        relPath: normalizedRel,
        absPath,
        action: patch.action === 'create' ? 'create' : 'edit',
        content: String(patch.content ?? ''),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await orchestrator.appendAudit({
        actorId,
        eventType: 'SECURITY_DENY',
        targetId: normalizedRel || '(invalid)',
        outcome: 'DENY',
        details: `Path-Jail violation blocked for "${actorId}": ${msg}`,
      });
      return {
        ok: false,
        taskId,
        actorId,
        branch: null,
        originalBranch: null,
        commitHash: null,
        verdict: 'SECURITY_DENY',
        blockedByProtectedFileLock: true,
        blockedBySecretScan: false,
        rolledBack: false,
        testExitCode: null,
        error: msg,
      };
    }
  }

  // 2. Validate Policy Engine (FILE_CREATE/FILE_EDIT + GIT_COMMIT) & Tool Engine RBAC
  const autoBranch = `corpos/auto-${sanitizeBranchSuffix(taskId)}`;
  for (const rp of resolvedPatches) {
    const category = rp.action === 'create' ? 'FILE_CREATE' : 'FILE_EDIT';
    const pol = evaluateActionPolicy(orchestrator.getState(), {
      actorId,
      actionCategory: category,
      targetScope: rp.relPath,
      estimatedSpendInr: 0,
    });
    if (pol.verdict !== 'AUTO_ALLOW') {
      await orchestrator.appendAudit({
        actorId,
        eventType: pol.selfModificationBlocked ? 'SECURITY_DENY' : 'POLICY_EVALUATED',
        targetId: rp.relPath,
        outcome: pol.verdict === 'REQUIRE_OWNER_APPROVAL' ? 'PAUSED' : 'DENY',
        details: pol.reason,
      });
      return {
        ok: false,
        taskId,
        actorId,
        branch: null,
        originalBranch: null,
        commitHash: null,
        verdict: pol.selfModificationBlocked ? 'SECURITY_DENY' : 'POLICY_ESCALATED',
        blockedByProtectedFileLock: pol.selfModificationBlocked,
        blockedBySecretScan: false,
        rolledBack: false,
        testExitCode: null,
        error: pol.reason,
      };
    }
  }

  const commitPolicy = evaluateActionPolicy(orchestrator.getState(), {
    actorId,
    actionCategory: 'GIT_COMMIT',
    targetScope: `branch:${autoBranch}`,
    estimatedSpendInr: 0,
  });
  if (commitPolicy.verdict !== 'AUTO_ALLOW') {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'POLICY_EVALUATED',
      targetId: `branch:${autoBranch}`,
      outcome: commitPolicy.verdict === 'REQUIRE_OWNER_APPROVAL' ? 'PAUSED' : 'DENY',
      details: commitPolicy.reason,
    });
    return {
      ok: false,
      taskId,
      actorId,
      branch: null,
      originalBranch: null,
      commitHash: null,
      verdict: 'POLICY_ESCALATED',
      blockedByProtectedFileLock: false,
      blockedBySecretScan: false,
      rolledBack: false,
      testExitCode: null,
      error: commitPolicy.reason,
    };
  }

  // Verify agent RBAC & MCP schema integrity via ToolExecutionEngine (metadata payload only;
  // file contents are scanned by sec-ciso in Step 3 so secret pre-commit rollback is exercised deterministically)
  const toolCheck = await toolEngine.executeTool({
    actorId,
    toolName: 'code.patch',
    actionCategory: 'FILE_EDIT',
    targetScope: resolvedPatches[0].relPath,
    taskId,
    params: {
      taskId,
      files: resolvedPatches.map((p) => p.relPath),
    },
    maxRetries: 0,
    handler: () => ({ authorized: true, branch: autoBranch }),
  });

  if (!toolCheck.ok) {
    return {
      ok: false,
      taskId,
      actorId,
      branch: null,
      originalBranch: null,
      commitHash: null,
      verdict: 'SECURITY_DENY',
      blockedByProtectedFileLock: false,
      blockedBySecretScan: false,
      rolledBack: false,
      testExitCode: null,
      error: toolCheck.error ?? 'Tool execution denied by RBAC/MCP guard.',
    };
  }

  let originalBranch = null;
  try {
    // 3. Checkout isolated branch `corpos/auto-<taskId>` — NEVER edit main/master directly
    originalBranch = runGit(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (autoBranch === 'main' || autoBranch === 'master') {
      throw new Error('Refusing to edit protected main/master branch directly.');
    }

    // Delete stale auto branch if it already existed from an aborted prior run
    try {
      const existing = runGit(repoDir, ['branch', '--list', autoBranch]);
      if (existing) {
        runGit(repoDir, ['branch', '-D', autoBranch]);
      }
    } catch {
      // ignore
    }

    runGit(repoDir, ['checkout', '-b', autoBranch]);

    // 4. Write structured file create/edit patches inside jail
    for (const rp of resolvedPatches) {
      fs.mkdirSync(path.dirname(rp.absPath), { recursive: true });
      fs.writeFileSync(rp.absPath, rp.content, 'utf8');
    }

    // 5. Real `sec-ciso` Pre-Commit Secret Scan across all modified/created files
    const secretHits = [];
    for (const rp of resolvedPatches) {
      const diskContent = fs.readFileSync(rp.absPath, 'utf8');
      const scan = scanForSecrets(diskContent);
      if (!scan.clean) {
        secretHits.push({
          file: rp.relPath,
          labels: scan.findings.map((m) => m.label),
        });
      }
    }

    if (secretHits.length > 0) {
      rollbackBranchAndTree(repoDir, originalBranch, autoBranch);
      const hitSummary = secretHits
        .map((h) => `${h.file} (${h.labels.join(', ')})`)
        .join('; ');

      await orchestrator.appendAudit({
        actorId: 'sec-ciso',
        eventType: 'DLP_BLOCK',
        targetId: `branch:${autoBranch}`,
        outcome: 'DENY',
        details: `Pre-commit secret scan blocked commit on ${autoBranch}: detected ${hitSummary}. Triggering immediate rollback.`,
      });
      await orchestrator.appendAudit({
        actorId: 'sec-ciso',
        eventType: 'RECOVERY_ROLLBACK',
        targetId: `branch:${autoBranch}`,
        outcome: 'INFO',
        details: `Rolled back ${autoBranch} to clean ${originalBranch} after secret leak detection in ${hitSummary}.`,
      });

      const dlqItem = {
        dlqId: generateId('dlq'),
        toolId: 'code.patch',
        agentId: actorId,
        taskId,
        payloadJson: JSON.stringify({
          taskId,
          branch: autoBranch,
          files: resolvedPatches.map((p) => p.relPath),
          reason: 'PRE_COMMIT_SECRET_SCAN_BLOCKED',
        }),
        errorMessage: `sec-ciso blocked secret pattern in ${hitSummary}`,
        attempts: 1,
        status: 'OPEN',
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      await orchestrator.storage.upsertDlqItem(dlqItem);

      return {
        ok: false,
        taskId,
        actorId,
        branch: autoBranch,
        originalBranch,
        commitHash: null,
        verdict: 'ROLLED_BACK_SECRET',
        blockedByProtectedFileLock: false,
        blockedBySecretScan: true,
        rolledBack: true,
        testExitCode: null,
        error: `sec-ciso pre-commit gate blocked secret(s) in ${hitSummary} and rolled back ${autoBranch}.`,
        dlqItem,
        dlqItemId: dlqItem.dlqId,
      };
    }

    // 6. Run real repository test command in child process with timeout (shell: false)
    // Strip NODE_TEST_CONTEXT (so nested `node --test` reports real non-zero exit codes)
    // and strip CORPOS_* secret env vars so sandboxed tests cannot read owner credentials.
    const childEnv = { ...process.env };
    delete childEnv.NODE_TEST_CONTEXT;
    for (const key of Object.keys(childEnv)) {
      if (key.startsWith('CORPOS_')) {
        delete childEnv[key];
      }
    }
    const [cmd, ...cmdArgs] = testCommand;
    const testRun = spawnSync(cmd, cmdArgs, {
      cwd: repoDir,
      encoding: 'utf8',
      shell: false,
      timeout: timeoutMs,
      env: childEnv,
    });

    const testExitCode =
      typeof testRun.status === 'number' ? testRun.status : -1;
    const rawTrace = [
      testRun.stdout || '',
      testRun.stderr || '',
      testRun.error ? String(testRun.error.message || testRun.error) : '',
    ]
      .filter(Boolean)
      .join('\n')
      .trim();
    const safeTrace = scanForSecrets(rawTrace).redactedText.slice(0, 2000);

    if (testExitCode !== 0 || testRun.error) {
      rollbackBranchAndTree(repoDir, originalBranch, autoBranch);

      await orchestrator.appendAudit({
        actorId: 'eng-qa',
        eventType: 'RECOVERY_ROLLBACK',
        targetId: `branch:${autoBranch}`,
        outcome: 'DENY',
        details: `Tests failed (exit=${testExitCode}) on ${autoBranch}; automatically rolled back working tree and restored ${originalBranch}.`,
      });

      const dlqItem = {
        dlqId: generateId('dlq'),
        toolId: 'code.patch',
        agentId: actorId,
        taskId,
        payloadJson: JSON.stringify({
          taskId,
          branch: autoBranch,
          files: resolvedPatches.map((p) => p.relPath),
          testCommand: testCommand.join(' '),
          testExitCode,
          failureTrace: safeTrace.slice(0, 800),
        }),
        errorMessage: `Automated test suite failed (exit ${testExitCode}): ${safeTrace.slice(0, 220)}`,
        attempts: 1,
        status: 'OPEN',
        createdAt: nowIso(),
        updatedAt: nowIso(),
      };
      await orchestrator.storage.upsertDlqItem(dlqItem);

      await orchestrator.storage.appendToolExecution({
        execId: generateId('exec'),
        toolId: 'code.patch',
        agentId: actorId,
        taskId,
        actionCategory: 'GIT_COMMIT',
        policyVerdict: 'AUTO_ALLOW',
        status: 'DLQ_ENQUEUED',
        latencyMs: Date.now() - startedAt,
        attempts: 1,
        errorMessage: `Test suite failed (exit ${testExitCode}); rolled back cleanly`,
        createdAt: nowIso(),
      });

      return {
        ok: false,
        taskId,
        actorId,
        branch: autoBranch,
        originalBranch,
        commitHash: null,
        verdict: 'ROLLED_BACK_TEST_FAILURE',
        blockedByProtectedFileLock: false,
        blockedBySecretScan: false,
        rolledBack: true,
        testExitCode,
        failureTrace: safeTrace,
        error: `Tests failed with exit code ${testExitCode}; rolled back cleanly to ${originalBranch}.`,
        dlqItem,
        dlqItemId: dlqItem.dlqId,
      };
    }

    // 7. Tests & Security passed: commit cleanly on isolated branch and emit SHA-256 Receipt
    runGit(repoDir, ['add', '--', ...resolvedPatches.map((p) => p.relPath)]);
    const commitMsg =
      options.commitMessage?.trim() ||
      `chore(corpos): verified autonomous patch for ${taskId}`;
    runGit(repoDir, [
      '-c',
      'user.name=CorpOS Autonomous Engineer',
      '-c',
      'user.email=corpos-eng@local.invalid',
      'commit',
      '-m',
      commitMsg,
    ]);
    const commitHash = runGit(repoDir, ['rev-parse', 'HEAD']);
    const verifiedAt = nowIso();
    const receiptFields = {
      taskId,
      actorId,
      branch: autoBranch,
      commitHash,
      testCommand: testCommand.join(' '),
      testExitCode: 0,
      scannedFilesCount: resolvedPatches.length,
      secretsFound: 0,
      verifiedBy: 'eng-qa+sec-ciso',
      verifiedAt,
    };
    const receiptSha256 = await computeEngineeringReceiptHash(receiptFields);
    const receipt = {
      receiptSha256,
      ...receiptFields,
    };

    await orchestrator.storage.appendToolExecution({
      execId: generateId('exec'),
      toolId: 'code.patch',
      agentId: actorId,
      taskId,
      actionCategory: 'GIT_COMMIT',
      policyVerdict: 'AUTO_ALLOW',
      status: 'SUCCESS',
      latencyMs: Date.now() - startedAt,
      attempts: 1,
      errorMessage: null,
      createdAt: verifiedAt,
    });

    await orchestrator.appendAudit({
      actorId,
      eventType: 'CODE_PATCH_COMMITTED',
      targetId: `${autoBranch}@${commitHash.slice(0, 12)}`,
      outcome: 'ALLOW',
      details: `Committed verified patch (${resolvedPatches.length} file(s), testExit=0, secrets=0) on ${autoBranch}. Receipt SHA-256: ${receiptSha256.slice(0, 16)}.`,
    });

    return {
      ok: true,
      taskId,
      actorId,
      branch: autoBranch,
      originalBranch,
      commitHash,
      verdict: 'COMMITTED',
      blockedByProtectedFileLock: false,
      blockedBySecretScan: false,
      rolledBack: false,
      testExitCode: 0,
      receipt,
    };
  } catch (err) {
    rollbackBranchAndTree(repoDir, originalBranch, autoBranch);
    const safeMsg = scanForSecrets(
      err instanceof Error ? err.message : String(err),
    ).redactedText;
    await orchestrator.appendAudit({
      actorId,
      eventType: 'RECOVERY_ROLLBACK',
      targetId: `branch:${autoBranch}`,
      outcome: 'DENY',
      details: `Unexpected codeRunner error on ${autoBranch}; rolled back safely: ${safeMsg.slice(0, 180)}`,
    });
    return {
      ok: false,
      taskId,
      actorId,
      branch: autoBranch,
      originalBranch,
      commitHash: null,
      verdict: 'ERROR',
      blockedByProtectedFileLock: false,
      blockedBySecretScan: false,
      rolledBack: true,
      testExitCode: null,
      error: safeMsg,
    };
  }
}
