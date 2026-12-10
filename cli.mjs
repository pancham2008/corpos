#!/usr/bin/env node
/**
 * CorpOS v1.0.0 Termux ARM64 & Node.js 24 CLI.
 * Commands:
 *   corpos init
 *   corpos status
 *   corpos objective "<text>"
 *   corpos meeting daily
 *   corpos audit verify
 *   corpos backup [outputPath]
 *   corpos bench
 */

import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SqliteStorageAdapter } from './src/storage/sqliteAdapter.mjs';
import { CorpOSOrchestrator } from './src/core/orchestrator.ts';
import { BlackboardMeetingEngine } from './src/core/meetings.ts';
import { verifyAuditChain } from './src/core/security.ts';

const DB_PATH = process.env.CORPOS_DB_PATH || path.resolve('.corpos/corpos.sqlite');

function printHelp() {
  console.log(`CorpOS v1.0.0 CLI (Termux ARM64 / Node.js 24 LTS)
Usage:
  npm run corpos -- init
  npm run corpos -- status
  npm run corpos -- objective "<title>"
  npm run corpos -- meeting daily
  npm run corpos -- audit verify
  npm run corpos -- backup [output.enc]
  npm run corpos -- bench`);
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }

  if (cmd === 'bench') {
    const res = spawnSync(process.execPath, ['scripts/bench.mjs'], {
      stdio: 'inherit',
    });
    process.exit(res.status ?? 0);
  }

  const storage = new SqliteStorageAdapter(DB_PATH);
  try {
    await storage.init();
    const orchestrator = new CorpOSOrchestrator(storage);
    const meetings = new BlackboardMeetingEngine(orchestrator);

    if (cmd === 'init') {
      const state = storage.getState();
      const pragmas = storage.getPragmas();
      console.log(`CorpOS initialized at ${DB_PATH}`);
      console.log(
        `SQLite: journal_mode=${pragmas.journal_mode}, foreign_keys=${pragmas.foreign_keys}, busy_timeout=${pragmas.busy_timeout}ms`,
      );
      console.log(
        `Registry: ${state.agents.length} agents, ${state.mcpTools.length} signed MCP tools, ${state.auditLog.length} audit entries`,
      );
      return;
    }

    if (cmd === 'status') {
      const state = storage.getState();
      const pendingApprovals = state.approvals.filter((a) => a.status === 'PENDING').length;
      const verifiedTasks = state.tasks.filter((t) => t.status === 'VERIFIED').length;
      const chain = await verifyAuditChain(storage.readAuditLogFromDisk());
      console.log(`=== CorpOS Status ===`);
      console.log(`Company:           ${state.company.companyName}`);
      console.log(`Autonomy Level:    L${state.company.autonomyLevel}`);
      console.log(`Kill Switch:       ${state.company.emergencyStopped ? 'ENGAGED (HALTED)' : 'DISENGAGED (NOMINAL)'}`);
      console.log(`Provider Mode:     ${state.company.activeProvider} (${state.company.degradedOfflineMode ? 'Degraded Offline' : '₹0 Local'})`);
      console.log(`Agents Active:     ${state.agents.filter((a) => a.status === 'ACTIVE').length}/${state.agents.length}`);
      console.log(`Tasks Verified:    ${verifiedTasks}/${state.tasks.length}`);
      console.log(`Pending Approvals: ${pendingApprovals}`);
      console.log(`Audit Chain:       ${chain.valid ? 'VALID' : 'TAMPERED'} (${chain.checkedEntries} entries, head ${chain.headHash.slice(0, 16)}...)`);
      return;
    }

    if (cmd === 'objective') {
      const text = args.slice(1).join(' ').trim();
      if (!text) {
        console.error('Error: Provide an objective text, e.g. corpos objective "Audit PocketPDF Security"');
        process.exit(1);
      }
      const res = await orchestrator.submitAndExecuteObjective({
        title: text,
        description: text,
      });
      console.log(`Objective ${res.objective.id} (${res.objective.status})`);
      for (const t of res.tasks) {
        console.log(`  - [${t.status}] ${t.assignedAgentId}: ${t.title}`);
      }
      if (res.approvals.length > 0) {
        console.log(`Paused for Human Approval (ASI09):`);
        for (const a of res.approvals) {
          console.log(`  * Ticket ${a.id} [${a.riskCategory}] -> ${a.targetResource}`);
        }
      }
      return;
    }

    if (cmd === 'meeting') {
      const subtype = args[1] === 'executive' ? 'EXECUTIVE_REVIEW' : 'DAILY_STANDUP';
      const mtg = await meetings.runMeeting(subtype);
      console.log(`=== ${mtg.title} ===`);
      console.log(`Snapshot Tokens: ${mtg.snapshot.llmTokensUsedForSnapshot} | Total Tokens: ${mtg.totalTokensUsed}`);
      console.log(`CEO Minutes: ${mtg.ceoMinutes}`);
      console.log(`Decisions:`);
      for (const d of mtg.decisions) console.log(`  - ${d}`);
      console.log(`Queued Action Items: ${mtg.createdTaskIds.join(', ')}`);
      return;
    }

    if (cmd === 'audit' && args[1] === 'verify') {
      const chain = await verifyAuditChain(storage.readAuditLogFromDisk());
      console.log(JSON.stringify(chain, null, 2));
      if (!chain.valid) process.exit(2);
      return;
    }

    if (cmd === 'backup') {
      const outPath =
        args[1] ||
        path.resolve(`.corpos/backups/corpos-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite.enc`);
      const passphrase =
        process.env.CORPOS_BACKUP_PASSPHRASE || 'corpos-local-termux-default-key';
      const result = storage.createEncryptedBackup(outPath, passphrase);
      await orchestrator.appendAudit({
        actorId: 'human-owner',
        eventType: 'BACKUP_CREATED',
        targetId: path.basename(result.path),
        outcome: 'INFO',
        details: `Created AES-256-GCM online VACUUM INTO backup (${result.bytes} bytes, sha256:${result.sha256.slice(0, 12)}).`,
      });
      console.log(`Encrypted backup written: ${result.path}`);
      console.log(`Cipher: ${result.algorithm} | Size: ${result.bytes} bytes | SHA-256: ${result.sha256}`);
      return;
    }

    console.error(`Unknown command: "${cmd}"`);
    printHelp();
    process.exit(1);
  } finally {
    storage.close();
  }
}

main().catch((err) => {
  console.error('CorpOS CLI error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
