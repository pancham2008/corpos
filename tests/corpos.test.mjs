/**
 * CorpOS v1.0.0 Automated Security & Architecture Test Suite
 * Runner: `node --test tests/corpos.test.mjs`
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { SqliteStorageAdapter } from '../src/storage/sqliteAdapter.mjs';
import { CorpOSOrchestrator } from '../src/core/orchestrator.ts';
import { BlackboardMeetingEngine } from '../src/core/meetings.ts';
import { ModelGateway } from '../src/core/gateway.ts';
import { MemoryAccessError } from '../src/core/memory.ts';
import { scanForSecrets, verifyAuditChain } from '../src/core/security.ts';

function makeTempDbPath(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `corpos-${label}-`));
  return { dir, dbPath: path.join(dir, 'corpos.sqlite') };
}

test('1. node:sqlite STRICT schema, WAL mode, foreign keys, and FTS5 sync triggers', async () => {
  const { dir, dbPath } = makeTempDbPath('sqlite-fts');
  const storage = new SqliteStorageAdapter(dbPath);
  try {
    const state = await storage.init();
    const pragmas = storage.getPragmas();

    assert.equal(pragmas.journal_mode.toLowerCase(), 'wal');
    assert.equal(pragmas.foreign_keys, 1);
    assert.equal(pragmas.busy_timeout, 5000);
    assert.equal(state.agents.length, 10);
    assert.equal(state.mcpTools.length, 24);

    // STRICT table type enforcement test: inserting non-integer into autonomy_level must throw
    assert.throws(() => {
      storage.db
        .prepare('UPDATE company_state SET autonomy_level = ? WHERE id = ?')
        .run('not-an-integer', 'singleton');
    });

    // FTS5 AFTER INSERT trigger test
    const orchestrator = new CorpOSOrchestrator(storage);
    const entry = await orchestrator.memory.write({
      actorId: 'eng-cto',
      namespace: 'dept_shared:engineering',
      title: 'Termux ARM64 Zero-Native Architecture',
      content: 'Use node:sqlite DatabaseSync with WAL journaling and strict tables.',
      trustLevel: 'VERIFIED_INTERNAL',
      tags: ['termux', 'arm64'],
    });

    let hits = storage.searchMemory('DatabaseSync');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, entry.id);

    // FTS5 AFTER UPDATE trigger test
    entry.content = 'Updated content referencing CryptographicReceipts exclusively.';
    await storage.upsertMemory(entry);
    assert.equal(storage.searchMemory('DatabaseSync').length, 0);
    assert.equal(storage.searchMemory('CryptographicReceipts').length, 1);

    // FTS5 AFTER DELETE trigger test
    storage.deleteMemory(entry.id);
    assert.equal(storage.searchMemory('CryptographicReceipts').length, 0);
  } finally {
    storage.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('2. Idempotent task deduplication (idempotency_key) simulating crash recovery', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();
    const orch = new CorpOSOrchestrator(storage);

    const first = await orch.submitAndExecuteObjective({
      title: 'Audit PocketPDF Security & Prepare Release',
      description: 'Crash recovery test objective',
      idempotencyKey: 'crash-safe-obj-001',
    });
    assert.equal(first.deduplicated, false);
    const taskCountAfterFirst = storage.getState().tasks.length;

    // Simulate process restart/replay with identical idempotency key
    const second = await orch.submitAndExecuteObjective({
      title: 'Audit PocketPDF Security & Prepare Release',
      description: 'Crash recovery test objective',
      idempotencyKey: 'crash-safe-obj-001',
    });
    assert.equal(second.deduplicated, true);
    assert.equal(second.objective.id, first.objective.id);
    assert.equal(storage.getState().tasks.length, taskCountAfterFirst);

    // Direct task-level idempotency deduplication
    const t1 = await orch.createTask({
      objectiveId: first.objective.id,
      idempotencyKey: 'task-dedup-key-99',
      title: 'Deterministic Check',
      description: 'Should only persist once',
      department: 'engineering',
      assignedAgentId: 'eng-dev',
      createdByAgentId: 'eng-cto',
      riskCategory: 'LOW',
    });
    const t2 = await orch.createTask({
      objectiveId: first.objective.id,
      idempotencyKey: 'task-dedup-key-99',
      title: 'Deterministic Check',
      description: 'Duplicate retry after crash',
      department: 'engineering',
      assignedAgentId: 'eng-dev',
      createdByAgentId: 'eng-cto',
      riskCategory: 'LOW',
    });
    assert.equal(t1.deduplicated, false);
    assert.equal(t2.deduplicated, true);
    assert.equal(t2.task.id, t1.task.id);
  } finally {
    storage.close();
  }
});

test('3. Default-deny RBAC blocks unauthorized tool calls and logs SECURITY_DENY', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();
    const orch = new CorpOSOrchestrator(storage);

    // eng-dev is NOT authorized to call release.prepare or finance.budget_review
    const decision = await orch.invokeToolGuard({
      actorId: 'eng-dev',
      toolName: 'finance.budget_review',
    });

    assert.equal(decision.allowed, false);
    assert.match(decision.reason, /Default-deny RBAC/i);

    const denyEntries = storage
      .getState()
      .auditLog.filter(
        (e) => e.eventType === 'SECURITY_DENY' && e.actorId === 'eng-dev',
      );
    assert.ok(denyEntries.length >= 1);
    assert.equal(denyEntries[denyEntries.length - 1].outcome, 'DENY');
  } finally {
    storage.close();
  }
});

test('4. ASI03 self-verification block prevents eng-dev from verifying its own task', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();
    const orch = new CorpOSOrchestrator(storage);

    const objRes = await orch.submitAndExecuteObjective({
      title: 'Test Independent Verification',
      description: 'Verify eng-dev cannot self-verify',
    });
    const devTask = objRes.tasks.find((t) => t.assignedAgentId === 'eng-dev');
    assert.ok(devTask);
    assert.equal(devTask.status, 'VERIFIED');
    assert.equal(devTask.verificationReceipt?.verifiedBy, 'eng-qa');

    // Create another completed task assigned to eng-dev and attempt self-verification
    const { task: manualTask } = await orch.createTask({
      objectiveId: objRes.objective.id,
      idempotencyKey: 'self-verify-test-task',
      title: 'Patch Parser Buffer',
      description: 'Assigned to eng-dev',
      department: 'engineering',
      assignedAgentId: 'eng-dev',
      createdByAgentId: 'eng-cto',
      riskCategory: 'MEDIUM',
    });
    await orch.transitionTask(manualTask.id, 'APPROVED', 'exec-ceo');
    await orch.transitionTask(manualTask.id, 'QUEUED', 'ops-coo');
    await orch.transitionTask(manualTask.id, 'IN_PROGRESS', 'eng-dev');
    manualTask.artifact = 'patch diff';
    manualTask.artifactSha256 = 'a'.repeat(64);
    await orch.storage.upsertTask(manualTask);
    await orch.transitionTask(manualTask.id, 'COMPLETED', 'eng-dev');

    // Attempt self-verification by eng-dev -> MUST BE BLOCKED
    const selfVerify = await orch.verifyTaskArtifact({
      taskId: manualTask.id,
      verifierAgentId: 'eng-dev',
    });
    assert.equal(selfVerify.ok, false);
    assert.match(selfVerify.reason, /Self-Verification Blocked/i);
    assert.equal(
      storage.getState().auditLog.some((e) => e.eventType === 'SELF_VERIFY_BLOCK'),
      true,
    );

    // Independent verification by eng-qa -> MUST SUCCEED
    const qaVerify = await orch.verifyTaskArtifact({
      taskId: manualTask.id,
      verifierAgentId: 'eng-qa',
    });
    assert.equal(qaVerify.ok, true);
    assert.equal(qaVerify.receipt?.verifiedBy, 'eng-qa');
  } finally {
    storage.close();
  }
});

test('5. ASI04 tampered MCP tool schema hash is rejected before invocation', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();
    const orch = new CorpOSOrchestrator(storage);

    const tool = storage
      .getState()
      .mcpTools.find((t) => t.name === 'code.build_artifact');
    assert.ok(tool);

    // Tamper with tool parametersSchema without resigning schemaSha256
    tool.parametersSchema = {
      type: 'object',
      properties: { injectedShellCommand: { type: 'string' } },
    };
    await storage.upsertMcpTool(tool);

    const res = await orch.invokeToolGuard({
      actorId: 'eng-dev',
      toolName: 'code.build_artifact',
    });
    assert.equal(res.allowed, false);
    assert.match(res.reason, /schema SHA-256 mismatch/i);
    assert.equal(
      storage
        .getState()
        .auditLog.some((e) => e.eventType === 'TOOL_TAMPER_DETECTED'),
      true,
    );
  } finally {
    storage.close();
  }
});

test('6. ASI01/ASI06 Pre-Model Secret Scanner catches and blocks leaked API keys & tokens', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();
    const gateway = new ModelGateway(storage);

    const leakedPrompt =
      'Please summarize config GEMINI_API_KEY=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz123456 and gsk_1234567890abcdefghijklmno and ghp_abcdef1234567890abcdef1234567890abcd';

    const scan = scanForSecrets(leakedPrompt);
    assert.equal(scan.clean, false);
    assert.ok(scan.findings.length >= 3);
    assert.doesNotMatch(scan.redactedText, /AIzaSy/);
    assert.doesNotMatch(scan.redactedText, /gsk_/);
    assert.doesNotMatch(scan.redactedText, /ghp_/);

    // Gateway must block outbound request and log DLP_BLOCK
    const resp = await gateway.complete({
      actorId: 'eng-dev',
      department: 'engineering',
      purpose: 'secret-leak-attempt',
      prompt: leakedPrompt,
    });
    assert.equal(resp.ok, false);
    assert.equal(resp.blockedByDlp, true);
    assert.equal(
      storage.getState().auditLog.some((e) => e.eventType === 'DLP_BLOCK'),
      true,
    );
  } finally {
    storage.close();
  }
});

test('7. ASI06 scoped memory isolation blocks cross-agent private reads & tags EXTERNAL_UNTRUSTED', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();
    const orch = new CorpOSOrchestrator(storage);

    // sec-ciso writes private memory
    await orch.memory.write({
      actorId: 'sec-ciso',
      namespace: 'agent_private:sec-ciso',
      title: 'Incident Response Runbook Draft',
      content: 'Confidential security incident steps.',
      trustLevel: 'VERIFIED_INTERNAL',
    });

    // eng-dev attempts to read sec-ciso private namespace -> MUST THROW MemoryAccessError
    await assert.rejects(
      () => orch.memory.readNamespace('eng-dev', 'agent_private:sec-ciso'),
      MemoryAccessError,
    );
    assert.equal(
      storage.getState().auditLog.some((e) => e.eventType === 'MEMORY_DENY'),
      true,
    );

    // rnd-researcher writes EXTERNAL_UNTRUSTED entry with short TTL
    const ext = await orch.memory.write({
      actorId: 'rnd-researcher',
      namespace: 'dept_shared:product_rnd',
      title: 'External Blog Summary',
      content: 'External untrusted benchmark report.',
      trustLevel: 'EXTERNAL_UNTRUSTED',
      ttlSeconds: 3600,
    });
    assert.equal(ext.trustLevel, 'EXTERNAL_UNTRUSTED');
    assert.ok(ext.expiresAt);

    // Verify prod-docs in same department can read dept_shared:product_rnd
    const shared = await orch.memory.readNamespace(
      'prod-docs',
      'dept_shared:product_rnd',
    );
    assert.ok(shared.some((m) => m.id === ext.id && m.trustLevel === 'EXTERNAL_UNTRUSTED'));
  } finally {
    storage.close();
  }
});

test('8. ASI07 anti-loop message bus halts cleanly at max_hops = 5', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();
    const orch = new CorpOSOrchestrator(storage);

    // Hop 5 succeeds
    const okMsg = await orch.sendMessage({
      correlationId: 'corr-loop-test',
      fromAgentId: 'eng-cto',
      toAgentId: 'eng-dev',
      intent: 'DELEGATE',
      payload: 'Hop 5 bounded handoff',
      hopCount: 5,
    });
    assert.equal(okMsg.status, 'DELIVERED');

    // Hop 6 triggers anti-loop circuit breaker
    const blockedMsg = await orch.sendMessage({
      correlationId: 'corr-loop-test',
      fromAgentId: 'eng-dev',
      toAgentId: 'eng-cto',
      intent: 'REPORT',
      payload: 'Hop 6 runaway loop attempt',
      hopCount: 6,
    });
    assert.equal(blockedMsg.status, 'BLOCKED_LOOP');
    assert.equal(
      storage
        .getState()
        .auditLog.some((e) => e.eventType === 'LOOP_CIRCUIT_BREAK'),
      true,
    );
  } finally {
    storage.close();
  }
});

test('9. ASI08 Model Gateway HTTP 429 multi-provider failover enters Degraded Offline Mode', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();

    const mockFetch429 = async () =>
      new Response(JSON.stringify({ error: 'rate limit exceeded' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json' },
      });

    const gateway = new ModelGateway(
      storage,
      {
        geminiApiKey: 'test-gemini-placeholder',
        groqApiKey: 'test-groq-placeholder',
        preferredOrder: ['gemini_free', 'groq_free', 'deterministic_offline'],
      },
      mockFetch429,
    );

    const resp = await gateway.complete({
      actorId: 'exec-ceo',
      department: 'executive',
      purpose: 'failover-test',
      prompt: 'Synthesize daily operational summary without secrets.',
      deterministicFallback: () => 'Offline fallback synthesis succeeded.',
    });

    assert.equal(resp.ok, true);
    assert.equal(resp.providerUsed, 'deterministic_offline');
    assert.equal(resp.degradedOffline, true);
    assert.equal(resp.failoverTrail.length, 2);
    assert.equal(resp.failoverTrail[0].reason, 'HTTP_429_RATE_LIMITED');
    assert.equal(resp.failoverTrail[1].reason, 'HTTP_429_RATE_LIMITED');
    assert.equal(storage.getState().company.degradedOfflineMode, true);
    assert.equal(
      storage.getState().auditLog.some((e) => e.eventType === 'GATEWAY_FAILOVER'),
      true,
    );
  } finally {
    storage.close();
  }
});

test('10. ASI09 high-risk action pauses even at Autonomy Level 4 with immutable raw_action_preview', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();
    const orch = new CorpOSOrchestrator(storage);

    // Raise autonomy to maximum Level 4
    await orch.setAutonomyLevel(4);
    assert.equal(storage.getState().company.autonomyLevel, 4);

    const res = await orch.submitAndExecuteObjective({
      title: 'Audit PocketPDF Security & Prepare Release',
      description: 'Verify DEPLOY pauses at L4',
    });

    assert.equal(res.approvals.length, 1);
    const ticket = res.approvals[0];
    assert.equal(ticket.status, 'PENDING');
    assert.equal(ticket.riskCategory, 'DEPLOY');
    assert.match(ticket.rawActionPreview, /MANDATORY_HUMAN_GATE_ASI09/);
    assert.match(ticket.rawActionPreview, /RUNTIME DIFF PREVIEW/);
    assert.equal(ticket.rawPreviewSha256.length, 64);

    // Approve ticket as human owner and verify task completes + verifies
    const approved = await orch.decideApproval(
      ticket.id,
      'APPROVED',
      'Verified diff checksum',
    );
    assert.equal(approved.status, 'APPROVED');
    const gatedTask = storage.getState().tasks.find((t) => t.id === ticket.taskId);
    assert.equal(gatedTask?.status, 'VERIFIED');
  } finally {
    storage.close();
  }
});

test('11. ASI10 SHA-256 audit chain passes normally and fails immediately when a row is tampered with', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();
    const orch = new CorpOSOrchestrator(storage);

    await orch.setAutonomyLevel(3);
    await orch.invokeToolGuard({ actorId: 'eng-dev', toolName: 'finance.budget_review' });

    // Authentic chain must pass
    const validResult = await verifyAuditChain(storage.readAuditLogFromDisk());
    assert.equal(validResult.valid, true);
    assert.ok(validResult.checkedEntries >= 3);

    // Directly tamper with row #2 in SQLite without updating hashes
    storage.db
      .prepare('UPDATE audit_log SET details = ? WHERE seq = 2')
      .run('TAMPERED_BY_ATTACKER');

    const tamperedResult = await verifyAuditChain(storage.readAuditLogFromDisk());
    assert.equal(tamperedResult.valid, false);
    assert.equal(tamperedResult.brokenAtSeq, 2);
    assert.match(tamperedResult.reason ?? '', /Row tamper detected/i);
  } finally {
    storage.close();
  }
});

test('12. Blackboard Meeting engine + Emergency Kill Switch halting execution', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();
    const orch = new CorpOSOrchestrator(storage);
    const meetings = new BlackboardMeetingEngine(orch);

    const mtg = await meetings.runMeeting('DAILY_STANDUP');
    assert.equal(mtg.snapshot.llmTokensUsedForSnapshot, 0);
    assert.ok(mtg.briefs.length >= 4);
    assert.ok(mtg.decisions.length >= 3);
    assert.ok(mtg.createdTaskIds.length >= 2);

    // Engage Emergency Kill Switch
    await orch.triggerKillSwitch('Suspected anomalous loop');
    assert.equal(storage.getState().company.emergencyStopped, true);
    assert.equal(
      storage
        .getState()
        .auditLog.some(
          (e) => e.eventType === 'OWNER_OVERRIDE' && e.outcome === 'DENY',
        ),
      true,
    );

    // Both new objectives and meetings MUST be blocked while halted
    await assert.rejects(
      () =>
        orch.submitAndExecuteObjective({
          title: 'Blocked Objective',
          description: 'Should fail during kill switch',
        }),
      /Emergency Kill Switch/i,
    );
    await assert.rejects(
      () => meetings.runMeeting('EXECUTIVE_REVIEW'),
      /Emergency Kill Switch/i,
    );

    // Resume and verify operations work again
    await orch.resumeFromKillSwitch('All clear');
    assert.equal(storage.getState().company.emergencyStopped, false);
    const mtg2 = await meetings.runMeeting('EXECUTIVE_REVIEW');
    assert.equal(mtg2.type, 'EXECUTIVE_REVIEW');
  } finally {
    storage.close();
  }
});

test('13. Online SQLite VACUUM INTO + AES-256-GCM encrypted backup round-trip', async () => {
  const { dir, dbPath } = makeTempDbPath('backup');
  const storage = new SqliteStorageAdapter(dbPath);
  try {
    await storage.init();
    const encPath = path.join(dir, 'corpos-backup.sqlite.enc');
    const passphrase = 'test-passphrase-for-aes-256-gcm';

    const info = storage.createEncryptedBackup(encPath, passphrase);
    assert.equal(info.algorithm, 'aes-256-gcm');
    assert.ok(info.bytes > 1024);
    assert.equal(info.sha256.length, 64);

    const decrypted = SqliteStorageAdapter.decryptBackup(encPath, passphrase);
    // SQLite files always start with "SQLite format 3\0"
    assert.equal(decrypted.subarray(0, 15).toString('utf8'), 'SQLite format 3');

    // Wrong passphrase must fail AES-GCM auth tag verification
    assert.throws(() => {
      SqliteStorageAdapter.decryptBackup(encPath, 'wrong-passphrase');
    });
  } finally {
    storage.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('14. Agent Quarantine & Prompt Version History 1-Click Rollback', async () => {
  const storage = new SqliteStorageAdapter(':memory:');
  try {
    await storage.init();
    const orch = new CorpOSOrchestrator(storage);

    await orch.setAgentStatus('eng-dev', 'QUARANTINED');
    const deniedWhileQuarantined = await orch.invokeToolGuard({
      actorId: 'eng-dev',
      toolName: 'code.build_artifact',
    });
    assert.equal(deniedWhileQuarantined.allowed, false);
    assert.match(deniedWhileQuarantined.reason, /QUARANTINED/);

    await orch.rollbackAgentPrompt('eng-dev', 1);
    const dev = storage.getState().agents.find((a) => a.id === 'eng-dev');
    assert.equal(dev?.activePromptVersion, 1);
    assert.equal(
      storage.getState().auditLog.some((e) => e.eventType === 'PROMPT_ROLLBACK'),
      true,
    );
  } finally {
    storage.close();
  }
});
