#!/usr/bin/env node
/**
 * CorpOS v3.0.0 Termux ARM64 & Node.js 24 CLI (12 Departments, 29 Agents).
 * Commands:
 *   corpos init
 *   corpos status
 *   corpos objective "<text>" [--provider <name>]
 *   corpos approvals
 *   corpos approve <approval_id> [note]
 *   corpos reject <approval_id> [note]
 *   corpos meeting [daily|executive] [--provider <name>]
 *   corpos tick [--provider <name>]
 *   corpos daemon [--interval-min 30] [--provider <name>]
 *   corpos crm [list | add "<company>" "<notes>"]
 *   corpos marketing [list | draft "<campaign>" "<title>"]
 *   corpos audit verify
 *   corpos backup [outputPath]
 *   corpos scan [licenses|secrets] [relPath]
 *   corpos serve [--port 4317]
 *   corpos bench
 */

import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SqliteStorageAdapter } from './src/storage/sqliteAdapter.mjs';
import {
  ALL_PROVIDER_IDS,
  LIVE_FREE_PROVIDER_PRIORITY,
  ModelGateway,
} from './src/core/gateway.ts';
import { CorpOSOrchestrator } from './src/core/orchestrator.ts';
import { BlackboardMeetingEngine } from './src/core/meetings.ts';
import { runAutonomousTick } from './src/core/scheduler.ts';
import { computeOperationalBiReport, runDataQualityAudit } from './src/core/analytics.ts';
import { CORE_DEPARTMENTS } from './src/core/registry.ts';
import { verifyAuditChain } from './src/core/security.ts';
import { createLocalControlServer } from './src/server/localServer.mjs';
import {
  scanWorkspaceLicenses,
  scanWorkspaceSecrets,
} from './src/tools/workspaceScanner.mjs';

const DB_PATH = process.env.CORPOS_DB_PATH || path.resolve('.corpos/corpos.sqlite');

function printHelp() {
  console.log(`CorpOS v3.0.0 CLI (Termux ARM64 / Node.js 24 LTS — 12 Departments, 29 Agents)
Usage:
  node cli.mjs init
  node cli.mjs status
  node cli.mjs objective "<title>" [--provider <name>]
  node cli.mjs approvals
  node cli.mjs approve <approval_id> [note]
  node cli.mjs reject <approval_id> [note]
  node cli.mjs meeting [daily|executive] [--provider <name>]
  node cli.mjs tick [--provider <name>]
  node cli.mjs daemon [--interval-min 30] [--provider <name>]
  node cli.mjs crm list
  node cli.mjs crm add "<company>" "<notes>"
  node cli.mjs marketing list
  node cli.mjs marketing draft "<campaign>" "<title>"
  node cli.mjs audit verify
  node cli.mjs backup [output.enc]
  node cli.mjs scan [licenses|secrets] [relativePath]
  node cli.mjs serve [--port 4317]
  node cli.mjs bench

Providers for --provider:
  ${ALL_PROVIDER_IDS.join(' | ')}`);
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

function parseIntervalMinArg(args) {
  const idx = args.indexOf('--interval-min');
  if (idx >= 0 && args[idx + 1]) {
    const parsed = Number(args[idx + 1]);
    if (Number.isFinite(parsed) && parsed >= 0.05 && parsed <= 1440) {
      return parsed;
    }
    throw new Error(`Invalid --interval-min value: "${args[idx + 1]}"`);
  }
  return 30;
}

/**
 * Extracts optional `--provider <name>` or `--provider=<name>` from CLI args
 * and returns `{ provider, positionalArgs }`.
 */
function extractProviderFlag(args) {
  let provider = null;
  const positionalArgs = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === '--provider') {
      const next = args[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error(
          `Missing value after --provider. Allowed: ${ALL_PROVIDER_IDS.join(', ')}`,
        );
      }
      provider = next.trim();
      i += 1;
      continue;
    }
    if (token.startsWith('--provider=')) {
      provider = token.slice('--provider='.length).trim();
      continue;
    }
    positionalArgs.push(token);
  }

  if (provider && !ALL_PROVIDER_IDS.includes(provider)) {
    throw new Error(
      `Unknown provider "${provider}". Allowed: ${ALL_PROVIDER_IDS.join(', ')}`,
    );
  }
  return { provider, positionalArgs };
}

function createGatewayForCli(storage, forcedProvider) {
  if (!forcedProvider) {
    return new ModelGateway(storage);
  }
  if (forcedProvider === 'deterministic_offline') {
    return new ModelGateway(storage, {
      preferredOrder: ['deterministic_offline'],
    });
  }
  const rest = LIVE_FREE_PROVIDER_PRIORITY.filter((p) => p !== forcedProvider);
  return new ModelGateway(storage, {
    preferredOrder: [forcedProvider, ...rest, 'deterministic_offline'],
  });
}

function formatArtifactPreview(artifact) {
  const lines = String(artifact)
    .trim()
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  const sliced = lines.slice(0, 6);
  let text = sliced.join('\n');
  if (text.length > 420) {
    text = `${text.slice(0, 417).trimEnd()}...`;
  } else if (lines.length > 6) {
    text = `${text}\n...`;
  }
  return text
    .split('\n')
    .map((line) => `      ${line}`)
    .join('\n');
}

async function runCliTick(storage, orchestrator, meetings, forceDue = true) {
  return runAutonomousTick(orchestrator, meetings, {
    forceDue,
    onSecurityScan: () => {
      const sec = scanWorkspaceSecrets(process.cwd(), '.');
      return `workspace secrets=${sec.findings.length} (${sec.scannedFiles} files)`;
    },
    onEncryptedBackup: () => {
      const outPath = path.resolve(
        `.corpos/backups/corpos-auto-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite.enc`,
      );
      const passphrase =
        process.env.CORPOS_BACKUP_PASSPHRASE || 'corpos-local-termux-default-key';
      const result = storage.createEncryptedBackup(outPath, passphrase);
      return `AES-256-GCM backup ${path.basename(result.path)} (${result.bytes}B, sha256:${result.sha256.slice(0, 12)})`;
    },
  });
}

async function main() {
  const rawArgs = process.argv.slice(2);
  const cmd = rawArgs[0];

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

  const { provider: forcedProvider, positionalArgs } = extractProviderFlag(
    rawArgs.slice(1),
  );

  const storage = new SqliteStorageAdapter(DB_PATH);
  let keepOpenForLongRunning = false;

  try {
    await storage.init();
    const gateway = createGatewayForCli(storage, forcedProvider);
    const activeProvider = gateway.getPrimaryProvider();
    const companyState = storage.getState().company;
    if (companyState.activeProvider !== activeProvider) {
      companyState.activeProvider = activeProvider;
      companyState.updatedAt = new Date().toISOString();
      await storage.saveCompany(companyState);
    }

    const orchestrator = new CorpOSOrchestrator(storage, gateway);
    const meetings = new BlackboardMeetingEngine(orchestrator);

    if (cmd === 'init') {
      const state = storage.getState();
      const pragmas = storage.getPragmas();
      console.log(`CorpOS v3.0.0 initialized at ${DB_PATH}`);
      console.log(
        `SQLite: journal_mode=${pragmas.journal_mode}, foreign_keys=${pragmas.foreign_keys}, busy_timeout=${pragmas.busy_timeout}ms`,
      );
      console.log(
        `Registry: ${CORE_DEPARTMENTS.length} departments, ${state.agents.length} agents, ${state.mcpTools.length} signed MCP tools, ${state.scheduledJobs.length} scheduled jobs, ${state.auditLog.length} audit entries`,
      );
      console.log(
        `Provider Mode: ${gateway.getPrimaryProvider()}${gateway.isLiveMode() ? ' (live free-tier auto-detected)' : ' (₹0 deterministic offline)'}`,
      );
      return;
    }

    if (cmd === 'status') {
      const state = storage.getState();
      const pendingApprovals = state.approvals.filter((a) => a.status === 'PENDING').length;
      const bi = computeOperationalBiReport(state);
      const dq = runDataQualityAudit(state);
      const chain = await verifyAuditChain(storage.readAuditLogFromDisk());
      console.log(`=== CorpOS v3.0.0 Status ===`);
      console.log(`Company:           ${state.company.companyName}`);
      console.log(`Autonomy Level:    L${state.company.autonomyLevel}`);
      console.log(`Kill Switch:       ${state.company.emergencyStopped ? 'ENGAGED (HALTED)' : 'DISENGAGED (NOMINAL)'}`);
      console.log(`Provider Mode:     ${state.company.activeProvider} (${state.company.degradedOfflineMode ? 'Degraded Offline' : gateway.isLiveMode() ? 'Live Free Tier' : '₹0 Local'})`);
      console.log(`Agents Active:     ${state.agents.filter((a) => a.status === 'ACTIVE').length}/${state.agents.length} (${CORE_DEPARTMENTS.length} departments)`);
      console.log(`Tasks Verified:    ${bi.verifiedTasks}/${bi.totalTasks} (${bi.verificationRatePercent}% verified, ${bi.failureRatePercent}% failed)`);
      console.log(`Tokens Burned:     ${bi.totalTokensBurned} (prompt=${bi.totalPromptTokens}, completion=${bi.totalCompletionTokens})`);
      console.log(`CRM / Marketing:   ${state.crmLeads.length} lead(s), ${state.contentCalendar.length} content draft(s)`);
      console.log(`Scheduled Jobs:    ${state.scheduledJobs.filter((j) => j.enabled).length}/${state.scheduledJobs.length} enabled`);
      console.log(`Data Quality:      ${dq.healthy ? 'HEALTHY' : 'ATTENTION'} — ${dq.findings[0]}`);
      console.log(`Pending Approvals: ${pendingApprovals}`);
      console.log(`Audit Chain:       ${chain.valid ? 'VALID' : 'TAMPERED'} (${chain.checkedEntries} entries, head ${chain.headHash.slice(0, 16)}...)`);
      return;
    }

    if (cmd === 'objective') {
      const text = positionalArgs.join(' ').trim();
      if (!text) {
        console.error('Error: Provide an objective text, e.g. node cli.mjs objective "Audit PocketPDF Security"');
        process.exit(1);
      }
      const res = await orchestrator.submitAndExecuteObjective({
        title: text,
        description: text,
      });
      console.log(`Objective ${res.objective.id} (${res.objective.status})`);
      console.log(
        `Provider: ${res.providerUsed}${res.degradedOffline ? ' (failover -> degraded offline)' : ''}`,
      );
      for (const t of res.tasks) {
        console.log(
          `  - [${t.status}] ${t.assignedAgentId}: ${t.title} (${t.tokensUsed} tok)`,
        );
        if (t.artifact) {
          console.log(formatArtifactPreview(t.artifact));
        }
      }
      if (res.approvals.length > 0) {
        console.log(`Paused for Human Approval (ASI09):`);
        for (const a of res.approvals) {
          console.log(`  * Ticket ${a.id} [${a.riskCategory}] -> ${a.targetResource}`);
        }
      }
      return;
    }

    if (cmd === 'tick') {
      const result = await runCliTick(storage, orchestrator, meetings, true);
      console.log(`=== CorpOS v3.0.0 Autonomous Tick (${result.ranAt}) ===`);
      console.log(
        `Autonomy: L${result.autonomyLevel} | Kill Switch: ${result.haltedByKillSwitch ? 'HALTED' : 'NOMINAL'} | Executed: ${result.executedCount} | Skipped: ${result.skippedCount} | Failed: ${result.failedCount}`,
      );
      for (const o of result.outcomes) {
        console.log(`  - [${o.status}] ${o.name} (${o.jobType}): ${o.summary}`);
      }
      return;
    }

    if (cmd === 'daemon') {
      const intervalMin = parseIntervalMinArg(positionalArgs);
      const intervalMs = Math.round(intervalMin * 60_000);
      keepOpenForLongRunning = true;
      let stopped = false;
      let timer = null;

      console.log(`=== CorpOS v3.0.0 Autonomous Daemon ===`);
      console.log(`Interval: ${intervalMin} min | DB: ${DB_PATH}`);
      console.log(`Press Ctrl+C to shut down gracefully.`);

      const cycle = async () => {
        if (stopped) return;
        const result = await runCliTick(storage, orchestrator, meetings, false);
        console.log(
          `[${result.ranAt}] Tick: ran=${result.executedCount}, skipped=${result.skippedCount}, failed=${result.failedCount}${result.haltedByKillSwitch ? ' (HALTED BY KILL SWITCH)' : ''}`,
        );
        if (!stopped) {
          timer = setTimeout(cycle, intervalMs);
        }
      };

      const shutdown = () => {
        stopped = true;
        if (timer) clearTimeout(timer);
        console.log('\nShutting down CorpOS Autonomous Daemon...');
        storage.close();
        process.exit(0);
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);

      await cycle();
      return;
    }

    if (cmd === 'crm') {
      const sub = positionalArgs[0] || 'list';
      if (sub === 'list') {
        const leads = storage.getState().crmLeads;
        if (leads.length === 0) {
          console.log('No CRM leads recorded.');
          return;
        }
        console.log(`=== Local CRM Pipeline (${leads.length}) ===`);
        for (const l of leads) {
          console.log(
            `  - ${l.leadId} | ${l.companyName} (${l.contactName}) | stage=${l.stage} | score=${l.score}${l.approvalId ? ` | approval=${l.approvalId}` : ''}`,
          );
          console.log(`      Notes: ${l.notes}`);
        }
        return;
      }
      if (sub === 'add') {
        const companyName = positionalArgs[1];
        const notes = positionalArgs.slice(2).join(' ').trim();
        if (!companyName) {
          console.error('Error: Usage: node cli.mjs crm add "<company>" "<notes>"');
          process.exit(1);
        }
        const lead = await orchestrator.addCrmLead({ companyName, notes });
        console.log(`CRM Lead created: ${lead.leadId} | ${lead.companyName} (stage=${lead.stage}, score=${lead.score})`);
        console.log(`Draft Outreach: ${lead.draftOutreach}`);
        console.log(`Note: External outreach remains paused until owner approves ASI09 EXTERNAL_COMMS ticket.`);
        return;
      }
      console.error('Usage: node cli.mjs crm [list | add "<company>" "<notes>"]');
      process.exit(1);
    }

    if (cmd === 'marketing') {
      const sub = positionalArgs[0] || 'list';
      if (sub === 'list') {
        const items = storage.getState().contentCalendar;
        if (items.length === 0) {
          console.log('No marketing content drafts recorded.');
          return;
        }
        console.log(`=== Marketing Content Calendar (${items.length}) ===`);
        for (const item of items) {
          console.log(
            `  - ${item.itemId} | [${item.status}] ${item.title} (${item.campaign} / ${item.channel})${item.approvalId ? ` | approval=${item.approvalId}` : ''}`,
          );
        }
        return;
      }
      if (sub === 'draft') {
        const campaign = positionalArgs[1];
        const title = positionalArgs.slice(2).join(' ').trim();
        if (!campaign || !title) {
          console.error('Error: Usage: node cli.mjs marketing draft "<campaign>" "<title>"');
          process.exit(1);
        }
        const item = await orchestrator.addContentDraft({ campaign, title });
        console.log(`Content Draft created: ${item.itemId} | "${item.title}" (campaign=${item.campaign}, status=${item.status})`);
        console.log(`SEO Keywords: ${item.seoKeywords}`);
        console.log(`Note: Publishing remains paused until owner approves ASI09 EXTERNAL_COMMS ticket.`);
        return;
      }
      console.error('Usage: node cli.mjs marketing [list | draft "<campaign>" "<title>"]');
      process.exit(1);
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
      const ticketId = positionalArgs[0];
      if (!ticketId) {
        console.error(`Error: Usage: node cli.mjs ${cmd} <approval_id> [note]`);
        process.exit(1);
      }
      const note = positionalArgs.slice(1).join(' ').trim();
      const decision = cmd === 'approve' ? 'APPROVED' : 'REJECTED';
      const ticket = await orchestrator.decideApproval(ticketId, decision, note);
      console.log(
        `Ticket ${ticket.id} -> ${ticket.status} (${ticket.riskCategory}: ${ticket.targetResource})`,
      );
      console.log(`Note: ${ticket.decisionNote}`);
      return;
    }

    if (cmd === 'meeting') {
      const subtype =
        positionalArgs[0] === 'executive' ? 'EXECUTIVE_REVIEW' : 'DAILY_STANDUP';
      const mtg = await meetings.runMeeting(subtype);
      console.log(`=== ${mtg.title} ===`);
      console.log(`Provider: ${storage.getState().company.activeProvider}`);
      console.log(`Snapshot Tokens: ${mtg.snapshot.llmTokensUsedForSnapshot} | Total Tokens: ${mtg.totalTokensUsed}`);
      console.log(`CEO Minutes: ${mtg.ceoMinutes}`);
      console.log(`Decisions:`);
      for (const d of mtg.decisions) console.log(`  - ${d}`);
      console.log(`Queued Action Items: ${mtg.createdTaskIds.join(', ')}`);
      return;
    }

    if (cmd === 'audit' && positionalArgs[0] === 'verify') {
      const chain = await verifyAuditChain(storage.readAuditLogFromDisk());
      console.log(JSON.stringify(chain, null, 2));
      if (!chain.valid) process.exit(2);
      return;
    }

    if (cmd === 'backup') {
      const outPath =
        positionalArgs[0] ||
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
      const mode = positionalArgs[0] === 'secrets' ? 'secrets' : 'licenses';
      const relTarget = positionalArgs[1] || (mode === 'licenses' ? 'package.json' : '.');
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
      const port = parsePortArg(positionalArgs);
      const controlServer = createLocalControlServer({
        storage,
        orchestrator,
        meetings,
        port,
        host: '127.0.0.1',
      });
      const info = await controlServer.start();
      keepOpenForLongRunning = true;
      console.log(`=== CorpOS v3.0.0 Local Control Server ===`);
      console.log(`Listening:    http://${info.host}:${info.port}`);
      console.log(`Owner Token:  ${info.ownerToken}`);
      console.log(`Provider:     ${gateway.getPrimaryProvider()}`);
      console.log(`Registry:     ${CORE_DEPARTMENTS.length} departments, ${storage.getState().agents.length} agents`);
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
    if (!keepOpenForLongRunning) {
      storage.close();
    }
  }
}

main().catch((err) => {
  console.error('CorpOS CLI error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
