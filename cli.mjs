#!/usr/bin/env node
/**
 * CorpOS v2.0.0 Termux ARM64 & Node.js 24 CLI.
 * Commands:
 *   corpos init
 *   corpos status
 *   corpos objective "<text>"
 *   corpos approvals
 *   corpos approve <approval_id> [note]
 *   corpos reject <approval_id> [note]
 *   corpos meeting [daily|executive]
 *   corpos audit verify
 *   corpos backup [outputPath]
 *   corpos scan [licenses|secrets] [relPath]
 *   corpos serve [--port 4317]
 *   corpos bench
 */

import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SqliteStorageAdapter } from './src/storage/sqliteAdapter.mjs';
import { CorpOSOrchestrator } from './src/core/orchestrator.ts';
import { BlackboardMeetingEngine } from './src/core/meetings.ts';
import { computeOperationalBiReport, runDataQualityAudit } from './src/core/analytics.ts';
import { verifyAuditChain } from './src/core/security.ts';
import { createLocalControlServer } from './src/server/localServer.mjs';
import {
  scanWorkspaceLicenses,
  scanWorkspaceSecrets,
} from './src/tools/workspaceScanner.mjs';

const DB_PATH = process.env.CORPOS_DB_PATH || path.resolve('.corpos/corpos.sqlite');

function printHelp() {
  console.log(`CorpOS v2.0.0 CLI (Termux ARM64 / Node.js 24 LTS)
Usage:
  node cli.mjs init
  node cli.mjs status
  node cli.mjs objective "<title>"
  node cli.mjs approvals
  node cli.mjs approve <approval_id> [note]
  node cli.mjs reject <approval_id> [note]
  node cli.mjs meeting [daily|executive]
  node cli.mjs audit verify
  node cli.mjs backup [output.enc]
  node cli.mjs scan [licenses|secrets] [relativePath]
  node cli.mjs serve [--port 4317]
  node cli.mjs bench`);
}

function parsePortArg(args) {
  const idx = args.indexOf('--port');
  if (idx >= 0 && args[idx + 1]) {
    const parsed = Number(args[idx + 1]);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
      return parsed;
    }
    throw new Error(`Invalid --port value: "${args[idx + 1]}"`);
  }
  return 4317;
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
  let keepOpenForServer = false;

  try {
    await storage.init();
    const orchestrator = new CorpOSOrchestrator(storage);
    const meetings = new BlackboardMeetingEngine(orchestrator);

    if (cmd === 'init') {
      const state = storage.getState();
      const pragmas = storage.getPragmas();
      console.log(`CorpOS v2.0.0 initialized at ${DB_PATH}`);
      console.log(
        `SQLite: journal_mode=${pragmas.journal_mode}, foreign_keys=${pragmas.foreign_keys}, busy_timeout=${pragmas.busy_timeout}ms`,
      );
      console.log(
        `Registry: 7 departments, ${state.agents.length} agents, ${state.mcpTools.length} signed MCP tools, ${state.auditLog.length} audit entries`,
      );
      return;
    }

    if (cmd === 'status') {
      const state = storage.getState();
      const pendingApprovals = state.approvals.filter((a) => a.status === 'PENDING').length;
      const bi = computeOperationalBiReport(state);
      const dq = runDataQualityAudit(state);
      const chain = await verifyAuditChain(storage.readAuditLogFromDisk());
      console.log(`=== CorpOS v2.0.0 Status ===`);
      console.log(`Company:           ${state.company.companyName}`);
      console.log(`Autonomy Level:    L${state.company.autonomyLevel}`);
      console.log(`Kill Switch:       ${state.company.emergencyStopped ? 'ENGAGED (HALTED)' : 'DISENGAGED (NOMINAL)'}`);
      console.log(`Provider Mode:     ${state.company.activeProvider} (${state.company.degradedOfflineMode ? 'Degraded Offline' : '₹0 Local'})`);
      console.log(`Agents Active:     ${state.agents.filter((a) => a.status === 'ACTIVE').length}/${state.agents.length} (7 departments)`);
      console.log(`Tasks Verified:    ${bi.verifiedTasks}/${bi.totalTasks} (${bi.verificationRatePercent}% verified, ${bi.failureRatePercent}% failed)`);
      console.log(`Tokens Burned:     ${bi.totalTokensBurned} (prompt=${bi.totalPromptTokens}, completion=${bi.totalCompletionTokens})`);
      console.log(`Data Quality:      ${dq.healthy ? 'HEALTHY' : 'ATTENTION'} — ${dq.findings[0]}`);
      console.log(`Pending Approvals: ${pendingApprovals}`);
      console.log(`Audit Chain:       ${chain.valid ? 'VALID' : 'TAMPERED'} (${chain.checkedEntries} entries, head ${chain.headHash.slice(0, 16)}...)`);
      return;
    }

    if (cmd === 'objective') {
      const text = args.slice(1).join(' ').trim();
      if (!text) {
        console.error('Error: Provide an objective text, e.g. node cli.mjs objective "Audit PocketPDF Security"');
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

    if (cmd === 'approvals') {
      const pending = storage
        .getState()
        .approvals.filter((a) => a.status === 'PENDING');
      if (pending.length === 0) {
        console.log('No pending high-risk approvals.');
        return;
      }
      console.log(`=== Pending Approvals (${pending.length}) ===`);
      for (const a of pending) {
        console.log(`Ticket:   ${a.id}`);
        console.log(`Risk:     ${a.riskCategory} | Requested By: ${a.requestedByAgentId}`);
        console.log(`Target:   ${a.targetResource}`);
        console.log(`Digest:   sha256:${a.rawPreviewSha256}`);
        console.log(`Summary:  ${a.agentSummary}`);
        console.log(`Raw Action Preview:\n${a.rawActionPreview}`);
        console.log('----------------------------------------');
      }
      return;
    }

    if (cmd === 'approve' || cmd === 'reject') {
      const ticketId = args[1];
      if (!ticketId) {
        console.error(`Error: Usage: node cli.mjs ${cmd} <approval_id> [note]`);
        process.exit(1);
      }
      const note = args.slice(2).join(' ').trim();
      const decision = cmd === 'approve' ? 'APPROVED' : 'REJECTED';
      const ticket = await orchestrator.decideApproval(ticketId, decision, note);
      console.log(
        `Ticket ${ticket.id} -> ${ticket.status} (${ticket.riskCategory}: ${ticket.targetResource})`,
      );
      console.log(`Note: ${ticket.decisionNote}`);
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

    if (cmd === 'scan') {
      const mode = args[1] === 'secrets' ? 'secrets' : 'licenses';
      const relTarget = args[2] || (mode === 'licenses' ? 'package.json' : '.');
      if (mode === 'licenses') {
        const report = scanWorkspaceLicenses(process.cwd(), relTarget);
        await orchestrator.appendAudit({
          actorId: 'legal-manager',
          eventType: 'WORKSPACE_SCAN',
          targetId: report.manifestPath,
          outcome: 'INFO',
          details: `Audited ${report.summary.totalDependencies} dependencies (${report.summary.permissive} permissive, ${report.summary.copyleft} copyleft).`,
        });
        console.log(report.assessment);
      } else {
        const report = scanWorkspaceSecrets(process.cwd(), relTarget);
        await orchestrator.appendAudit({
          actorId: 'sec-ciso',
          eventType: 'WORKSPACE_SCAN',
          targetId: relTarget,
          outcome: report.clean ? 'ALLOW' : 'DENY',
          details: `Scanned ${report.scannedFiles} workspace files: ${report.findings.length} secret finding(s).`,
        });
        console.log(JSON.stringify(report, null, 2));
      }
      return;
    }

    if (cmd === 'serve') {
      const port = parsePortArg(args.slice(1));
      const controlServer = createLocalControlServer({
        storage,
        orchestrator,
        meetings,
        port,
        host: '127.0.0.1',
      });
      const info = await controlServer.start();
      keepOpenForServer = true;
      console.log(`=== CorpOS v2.0.0 Local Control Server ===`);
      console.log(`Listening:    http://${info.host}:${info.port}`);
      console.log(`Owner Token:  ${info.ownerToken}`);
      console.log(`CORS Policy:  localhost / 127.0.0.1 / https://praduman-supanekar.github.io`);
      console.log(`SSE Stream:   GET http://${info.host}:${info.port}/api/events/stream`);
      console.log(`Press Ctrl+C to shut down gracefully.`);

      const shutdown = async () => {
        console.log('\nShutting down CorpOS Control Server...');
        await controlServer.stop();
        storage.close();
        process.exit(0);
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
      return;
    }

    console.error(`Unknown command: "${cmd}"`);
    printHelp();
    process.exit(1);
  } finally {
    if (!keepOpenForServer) {
      storage.close();
    }
  }
}

main().catch((err) => {
  console.error('CorpOS CLI error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
