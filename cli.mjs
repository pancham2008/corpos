#!/usr/bin/env node
/**
 * CorpOS v4.6.0 Termux ARM64 & Node.js 24 CLI (12 Departments, 41 Agents, L0–L5 Policy Engine).
 * Commands:
 *   corpos init
 *   corpos status
 *   corpos auth health
 *   corpos edge drain
 *   corpos ops heal [--stall-ms <ms>]
 *   corpos run-agency [--once]
 *   corpos objective "<text>" [--provider <name>]
 *   corpos approvals
 *   corpos approve <approval_id> [note]
 *   corpos reject <approval_id> [note]
 *   corpos meeting [daily|executive] [--provider <name>]
 *   corpos discover [--repo owner/repo] [--max-tasks 5]
 *   corpos watchdog
 *   corpos tick [--provider <name>]
 *   corpos daemon [--interval-min 30] [--provider <name>]
 *   corpos connections [test [id]]
 *   corpos policies
 *   corpos dlq [list | retry <dlq_id> | discard <dlq_id>]
 *   corpos telegram [test | poll | watch [--once]]
 *   corpos research "<query>" [--source auto|tavily|github|rss] [--url <feedUrl>]
 *   corpos github [issues <owner/repo> | runs <owner/repo>]
 *   corpos agency [discover "<city>" "<category>" | audit <url> | brain [list|set <cat> <title> <content>] | digest | lead | invoice]
 *   corpos pipeline [list | discover "<niche>" | reply <deal_id> "<text>" | sync-replies | followups-due | analytics | action <deal_id> <action>]
 *   corpos media plan "<topic>"
 *   corpos gmail test <to_email> [--live]
 *   corpos youtube stats
 *   corpos crm [list | add "<company>" "<notes>"]
 *   corpos marketing [list | draft "<campaign>" "<title>"]
 *   corpos audit verify
 *   corpos backup [outputPath]
 *   corpos scan [licenses|secrets] [relPath]
 *   corpos serve [--port 4317]
 *   corpos bench
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { SqliteStorageAdapter } from './src/storage/sqliteAdapter.mjs';
import {
  ALL_PROVIDER_IDS,
  LIVE_FREE_PROVIDER_PRIORITY,
  ModelGateway,
} from './src/core/gateway.ts';
import { CorpOSOrchestrator } from './src/core/orchestrator.ts';
import { BlackboardMeetingEngine } from './src/core/meetings.ts';
import { runProactiveDiscoveryCycle } from './src/core/proactiveCeo.ts';
import { runAutonomousTick } from './src/core/scheduler.ts';
import { runWatchdogSweep } from './src/core/watchdog.ts';
import {
  auditAllAgentSops,
  formatAgentSystemPrompt,
  resolveCanonicalAgentSopId,
} from './src/core/agentSops.ts';
import { computeOperationalBiReport, runDataQualityAudit } from './src/core/analytics.ts';
import { CORE_DEPARTMENTS } from './src/core/registry.ts';
import { verifyAuditChain } from './src/core/security.ts';
import { ToolExecutionEngine } from './src/core/toolEngine.ts';
import {
  evaluateOwnerAvailability,
  flushOwnerDigestIfDue,
  formatOwnerScheduleStatusCard,
  getIstTimeInfo,
  getOwnerDailySchedule,
  listPendingOwnerNotifications,
  normalizeWindowsList,
  resolveTargetDateIst,
  setOwnerDailySchedule,
  setOwnerOverrideMode,
} from './src/core/ownerSchedule.ts';
import {
  getConnectionSnapshots,
  syncConnectionsToStorage,
  testAllIntegrations,
  testIntegrationHealth,
} from './src/integrations/connectionCenter.ts';
import {
  listFailedWorkflowRuns,
  listRepoIssues,
  parseRepoSlug,
} from './src/integrations/githubClient.ts';
import {
  addSampleProject,
  discoverAgencyLead,
  dispatchFollowupsDueAlerts,
  formatPipelineAnalyticsSummary,
  getPipelineAnalytics,
  handleOwnerDealAction,
  listAgencyDeals,
  listSampleProjects,
  processClientReply,
} from './src/business/agencyPipeline.ts';
import {
  createInvoiceDraft,
  runAgencyWorkflow,
  runMediaWorkflow,
} from './src/business/studioOps.ts';
import {
  listCompanyBrain,
  setCompanyBrainEntry,
} from './src/core/companyBrain.ts';
import { discoverProspectsFromMap } from './src/agency/prospectFinder.ts';
import { auditProspectWebsite } from './src/agency/websiteAuditor.ts';
import { generateMondayDigest } from './src/agency/mondayDigest.ts';
import { syncGmailReplies } from './src/agency/gmailSync.ts';
import { runAgencyLoop, runCloudPulse } from './src/agency/runAgency.ts';
import {
  evaluateNegotiationOffer,
  formatInr,
  formatPricingRateCard,
  getPricingService,
} from './src/core/pricingCatalog.ts';
import { prepareOutreachForLeadOrDeal } from './src/agency/omnichannelOutreach.ts';
import {
  buildMultiPageWebsiteWithWebStudio,
  buildQrMicroAppWithWebStudio,
  listDesignDnaCatalog,
  QR_MICRO_APP_TYPES,
  slugifyServiceName,
} from './src/agency/web-studio.mjs';
import { classifyAndExtractPhoto } from './src/agency/visionExtractor.ts';
import { ingestClientPhotoAsset } from './src/agency/clientOnboarding.ts';
import {
  answerClientMessage,
  formatUnexpectedQuestionTelegramCard,
} from './src/agency/smartClientBrain.ts';
import { deployDirectoryToCloudflarePages } from './src/integrations/cloudflarePages.ts';
import {
  approveSopUpgrade,
  listSopUpgradeProposals,
  rejectSopUpgrade,
  rollbackSopUpgrade,
  runAcademyTrainingCycle,
} from './src/agency/trainingAcademy.ts';
import {
  formatAcademyScheduleCard,
  getAcademyScheduleStatus,
  runNextAcademyRotation,
} from './src/agency/academySchedule.ts';
import {
  collectAuthSystemHealth,
  formatAuthHealthReport,
  formatSelfHealingSummary,
  runSelfHealingCycle,
} from './src/core/selfHealing.ts';
import { drainEdgeEvents } from './src/integrations/edgeDrainClient.ts';
import {
  hasGmailAuthConfig,
  sendAuthorizedEmail,
} from './src/integrations/gmailClient.ts';
import { runLiveCitedResearch } from './src/integrations/researchEngine.ts';
import {
  pollTelegramUpdates,
  testTelegramBot,
  watchTelegramLoop,
} from './src/integrations/telegramBot.ts';
import { fetchChannelStats } from './src/integrations/youtubeClient.ts';
import { createLocalControlServer } from './src/server/localServer.mjs';
import {
  scanWorkspaceLicenses,
  scanWorkspaceSecrets,
} from './src/tools/workspaceScanner.mjs';

function resolveDbPath(override, env = process.env) {
  return (
    override ||
    env?.CORPOS_DB_PATH ||
    process.env.CORPOS_DB_PATH ||
    path.resolve('.corpos/corpos.sqlite')
  );
}

function printHelp() {
  console.log(`CorpOS v4.7.0 CLI (Termux ARM64 / Node.js 24 LTS — 12 Departments, 41 Agents, L0–L5 Policy Engine)
Usage:
  node cli.mjs init
  node cli.mjs status
  node cli.mjs pricing [quote <service_id> [requested_inr]]
  node cli.mjs outreach prepare <lead_or_deal_id> [--send-telegram] [--service <service_id>] [--lang marathi|hinglish|english]
  node cli.mjs cloud-pulse
  node cli.mjs agent sop <agent_id>
  node cli.mjs agent audit-sops
  node cli.mjs academy schedule
  node cli.mjs academy run-next
  node cli.mjs academy train <agent_id> "<topic>"
  node cli.mjs academy list [agent_id]
  node cli.mjs academy approve <proposal_id>
  node cli.mjs academy reject <proposal_id>
  node cli.mjs academy rollback <proposal_id>
  node cli.mjs auth health
  node cli.mjs edge drain
  node cli.mjs ops heal [--stall-ms <ms>]
  node cli.mjs run-agency [--once]
  node cli.mjs objective "<title>" [--provider <name>]
  node cli.mjs approvals
  node cli.mjs approve <approval_id> [note]
  node cli.mjs reject <approval_id> [note]
  node cli.mjs meeting [daily|executive] [--provider <name>]
  node cli.mjs discover [--repo owner/repo] [--max-tasks 5]
  node cli.mjs watchdog
  node cli.mjs tick [--provider <name>]
  node cli.mjs daemon [--interval-min 30] [--provider <name>]
  node cli.mjs connections
  node cli.mjs connections test [integration_id]
  node cli.mjs policies
  node cli.mjs dlq list
  node cli.mjs dlq retry <dlq_id>
  node cli.mjs dlq discard <dlq_id>
  node cli.mjs telegram test
  node cli.mjs telegram poll
  node cli.mjs telegram watch [--once]
  node cli.mjs research "<query>" [--source auto|tavily|github|rss] [--url <feedUrl>]
  node cli.mjs github issues <owner/repo>
  node cli.mjs github runs <owner/repo>
  node cli.mjs agency discover "<city>" "<category>"
  node cli.mjs agency audit <url>
  node cli.mjs agency brain [list | set <SERVICE|PRICING|CASE_STUDY|RULE|TONE> "<title>" "<content>"]
  node cli.mjs agency digest
  node cli.mjs agency lead "<company>" "<contact>" [--consent]
  node cli.mjs agency invoice <lead_id> <amount_inr> "<description>"
  node cli.mjs pipeline list
  node cli.mjs pipeline discover "<niche>" [--company|--name "<name>"] [--contact|--doctor|--owner "<name>"] [--email "<email>"] [--amount <inr>]
  node cli.mjs pipeline reply <deal_id> "<text>"
  node cli.mjs pipeline sync-replies
  node cli.mjs pipeline followups-due
  node cli.mjs pipeline analytics
  node cli.mjs pipeline action <deal_id> <lead_approve|lead_reject|onboarding_send|build_approve|work_approve|pay_confirm|pay_wait|followup_due|followup_approve|objection_send|revision_feedback_send|revision_approve>
  node cli.mjs vision scan --file <path> [--deal <deal_id>] [--source-url <url>] [--mock-category <category>] [--json]
  node cli.mjs client reply-brain --message "<text>" [--service <service_id>] [--deal <deal_id>] [--json]
  node cli.mjs samples list
  node cli.mjs samples add "<title>" "<niche>" "<demo_url>" [--summary "<text>"] [--outcomes "<text>"]
  node cli.mjs media plan "<topic>"
  node cli.mjs gmail test <to_email> [--live]
  node cli.mjs youtube stats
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

async function runCliTick(
  storage,
  orchestrator,
  meetings,
  forceDue = true,
  runtimeOpts = {},
) {
  const tickResult = await runAutonomousTick(orchestrator, meetings, {
    forceDue,
    onSecurityScan: () => {
      const sec = scanWorkspaceSecrets(process.cwd(), '.');
      return `workspace secrets=${sec.findings.length} (${sec.scannedFiles} files)`;
    },
    onEncryptedBackup: () => {
      const baseDir =
        storage.dbPath && storage.dbPath !== ':memory:'
          ? path.dirname(path.resolve(storage.dbPath))
          : path.resolve('.corpos');
      const outPath = path.join(
        baseDir,
        'backups',
        `corpos-auto-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite.enc`,
      );
      const passphrase =
        process.env.CORPOS_BACKUP_PASSPHRASE || 'corpos-local-termux-default-key';
      const result = storage.createEncryptedBackup(outPath, passphrase);
      return `AES-256-GCM backup ${path.basename(result.path)} (${result.bytes}B, sha256:${result.sha256.slice(0, 12)})`;
    },
  });

  const env = runtimeOpts.env ?? process.env;
  const fetchImpl = runtimeOpts.fetchImpl;
  const hasGmailToken = hasGmailAuthConfig(env);
  const offlineBlocked = env.CORPOS_OFFLINE_ONLY === '1' && !runtimeOpts.hasInjectedFetch;

  let gmailReplySync = null;
  if (!tickResult.haltedByKillSwitch && hasGmailToken && !offlineBlocked) {
    gmailReplySync = await syncGmailReplies(orchestrator, {
      env,
      fetchImpl,
    });
  }

  return {
    ...tickResult,
    gmailReplySync,
  };
}

function extractFlagValue(args, flagName) {
  let value = null;
  const remaining = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (token === flagName) {
      const next = args[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error(`Missing value after ${flagName}`);
      }
      value = next.trim();
      i += 1;
      continue;
    }
    if (token.startsWith(`${flagName}=`)) {
      value = token.slice(flagName.length + 1).trim();
      continue;
    }
    remaining.push(token);
  }
  return { value, remaining };
}

export async function runCli(rawArgs = process.argv.slice(2), runtimeDeps = {}) {
  const cmd = rawArgs[0];
  const fetchImpl = runtimeDeps.fetchImpl ?? globalThis.fetch;
  const env = runtimeDeps.env ?? process.env;
  const dbPath = resolveDbPath(runtimeDeps.dbPath, env);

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

  const storage = new SqliteStorageAdapter(dbPath);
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
    const toolEngine = new ToolExecutionEngine(orchestrator);

    if (cmd === 'init') {
      await syncConnectionsToStorage(storage, env);
      const state = storage.getState();
      const pragmas = storage.getPragmas();
      console.log(`CorpOS v4.0.0 initialized at ${dbPath}`);
      console.log(
        `SQLite: journal_mode=${pragmas.journal_mode}, foreign_keys=${pragmas.foreign_keys}, busy_timeout=${pragmas.busy_timeout}ms`,
      );
      console.log(
        `Registry: ${CORE_DEPARTMENTS.length} departments, ${state.agents.length} agents, ${state.mcpTools.length} signed MCP tools, ${state.policyRules.length} policy rules, ${state.integrations.length} integrations, ${state.scheduledJobs.length} scheduled jobs, ${state.auditLog.length} audit entries`,
      );
      console.log(
        `Provider Mode: ${gateway.getPrimaryProvider()}${gateway.isLiveMode() ? ' (live free-tier auto-detected)' : ' (₹0 deterministic offline)'}`,
      );
      return;
    }

    if (cmd === 'status') {
      const state = storage.getState();
      const pendingApprovals = state.approvals.filter((a) => a.status === 'PENDING').length;
      const openDlq = state.deadLetterQueue.filter((d) => d.status === 'OPEN').length;
      const connectedCount = getConnectionSnapshots(state, env).filter((c) => c.isConfigured).length;
      const bi = computeOperationalBiReport(state);
      const dq = runDataQualityAudit(state);
      const chain = await verifyAuditChain(storage.readAuditLogFromDisk());
      console.log(`=== CorpOS v4.0.0 Status ===`);
      console.log(`Company:           ${state.company.companyName}`);
      console.log(`Autonomy Level:    L${state.company.autonomyLevel} (L0–L5 Policy-Bounded)`);
      console.log(`Kill Switch:       ${state.company.emergencyStopped ? 'ENGAGED (HALTED)' : 'DISENGAGED (NOMINAL)'}`);
      console.log(`Provider Mode:     ${state.company.activeProvider} (${state.company.degradedOfflineMode ? 'Degraded Offline' : gateway.isLiveMode() ? 'Live Free Tier' : '₹0 Local'})`);
      console.log(`Agents Active:     ${state.agents.filter((a) => a.status === 'ACTIVE').length}/${state.agents.length} (${CORE_DEPARTMENTS.length} departments)`);
      console.log(`Policies / DLQ:    ${state.policyRules.length} L0–L5 rules (₹0 cap) | ${openDlq} open DLQ job(s)`);
      console.log(`Connections:       ${connectedCount}/${state.integrations.length} configured via process.env`);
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
      const result = await runCliTick(storage, orchestrator, meetings, true, {
        env,
        fetchImpl,
        hasInjectedFetch: Boolean(runtimeDeps.fetchImpl),
      });
      console.log(`=== CorpOS v3.0.0 Autonomous Tick (${result.ranAt}) ===`);
      console.log(
        `Autonomy: L${result.autonomyLevel} | Kill Switch: ${result.haltedByKillSwitch ? 'HALTED' : 'NOMINAL'} | Executed: ${result.executedCount} | Skipped: ${result.skippedCount} | Failed: ${result.failedCount}`,
      );
      for (const o of result.outcomes) {
        console.log(`  - [${o.status}] ${o.name} (${o.jobType}): ${o.summary}`);
      }
      if (result.gmailReplySync) {
        const gs = result.gmailReplySync;
        console.log(
          `Gmail Reply Sync: checked=${gs.checkedDeals} processed=${gs.processed.length} dupes=${gs.skippedDuplicates} errors=${gs.errors.length}`,
        );
        for (const item of gs.processed) {
          console.log(
            `  - reply ${item.gmailMessageId} -> ${item.dealId} [${item.intent}] ${item.previousStatus} -> ${item.newStatus} (telegram=${item.telegramNotified})`,
          );
        }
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
      console.log(`Interval: ${intervalMin} min | DB: ${dbPath}`);
      console.log(`Press Ctrl+C to shut down gracefully.`);

      const cycle = async () => {
        if (stopped) return;
        const result = await runCliTick(storage, orchestrator, meetings, false, {
          env,
          fetchImpl,
          hasInjectedFetch: Boolean(runtimeDeps.fetchImpl),
        });
        console.log(
          `[${result.ranAt}] Tick: ran=${result.executedCount}, skipped=${result.skippedCount}, failed=${result.failedCount}${result.gmailReplySync ? `, gmailReplies=${result.gmailReplySync.processed.length}` : ''}${result.haltedByKillSwitch ? ' (HALTED BY KILL SWITCH)' : ''}`,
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

    if (cmd === 'connections') {
      const sub = positionalArgs[0];
      if (sub === 'test') {
        const targetId = positionalArgs[1];
        if (targetId) {
          const result = await testIntegrationHealth(orchestrator, targetId);
          console.log(
            `[${result.integration.status}] ${result.integration.integrationId} (${result.integration.name}) — ${result.message}`,
          );
          if (result.missingEnv.length > 0) {
            console.log(`  Missing env vars: ${result.missingEnv.join(', ')}`);
          }
          return;
        }
        const results = await testAllIntegrations(orchestrator);
        console.log(`=== CorpOS Connection Center Health Checks (${results.length}) ===`);
        for (const r of results) {
          console.log(
            `  ${r.integration.integrationId.padEnd(18)} ${r.integration.status.padEnd(13)} ${r.message}`,
          );
        }
        return;
      }

      const snapshots = await syncConnectionsToStorage(storage);
      console.log(`=== CorpOS Connection Center (${snapshots.length} Integrations — Zero Secrets in SQLite) ===`);
      for (const s of snapshots) {
        const envHint =
          s.missingEnv.length > 0
            ? `missing: ${s.missingEnv.join(', ')}`
            : `env ok (${s.configuredEnv.join(', ')})`;
        console.log(
          `  ${s.integrationId.padEnd(18)} ${s.category.padEnd(10)} ${s.status.padEnd(13)} ${envHint}`,
        );
      }
      return;
    }

    if (cmd === 'policies') {
      const state = storage.getState();
      console.log(
        `=== CorpOS L0–L5 Autonomy Policies (${state.policyRules.length} rules | Active: L${state.company.autonomyLevel}) ===`,
      );
      for (const r of state.policyRules) {
        const mode = r.lockedByOwner
          ? 'OWNER-LOCK'
          : r.autoApprove
            ? 'AUTO_ALLOW'
            : 'APPROVAL  ';
        console.log(
          `  ${r.actionCategory.padEnd(26)} min=L${r.minAutonomyLevel}  ${mode}  cap=${String(r.maxPerDay).padStart(3)}/day  limit=₹${r.financialLimitInr}  scope=[${r.allowedScope.join(', ')}]`,
        );
      }
      return;
    }

    if (cmd === 'dlq') {
      const sub = positionalArgs[0] || 'list';
      if (sub === 'list') {
        const items = storage.getState().deadLetterQueue;
        if (items.length === 0) {
          console.log('Dead Letter Queue is empty (0 failed tool jobs).');
          return;
        }
        console.log(`=== Dead Letter Queue (${items.length}) ===`);
        for (const d of items) {
          console.log(
            `  - ${d.dlqId} [${d.status}] tool=${d.toolId} agent=${d.agentId} attempts=${d.attempts} err="${d.errorMessage}"`,
          );
        }
        return;
      }
      if (sub === 'retry') {
        const dlqId = positionalArgs[1];
        if (!dlqId) {
          console.error('Error: Usage: node cli.mjs dlq retry <dlq_id>');
          process.exit(1);
        }
        const outcome = await toolEngine.retryDlqItem(dlqId);
        console.log(
          `DLQ ${outcome.item.dlqId} -> ${outcome.item.status} (ok=${outcome.ok}, attempts=${outcome.item.attempts})${outcome.error ? ` — ${outcome.error}` : ''}`,
        );
        return;
      }
      if (sub === 'discard') {
        const dlqId = positionalArgs[1];
        if (!dlqId) {
          console.error('Error: Usage: node cli.mjs dlq discard <dlq_id>');
          process.exit(1);
        }
        const item = await toolEngine.discardDlqItem(dlqId);
        console.log(`DLQ ${item.dlqId} -> ${item.status}`);
        return;
      }
      console.error('Usage: node cli.mjs dlq [list | retry <dlq_id> | discard <dlq_id>]');
      process.exit(1);
    }

    if (cmd === 'telegram') {
      const sub = positionalArgs[0] || 'test';
      if (sub === 'test') {
        const res = await testTelegramBot({
          sendTestMessage: true,
          orchestrator,
          env,
          fetchImpl,
        });
        if (!res.ok) {
          console.log(`Telegram test: DISCONNECTED / ERROR — ${res.error}`);
        } else {
          console.log(
            `Telegram test: CONNECTED (@${res.botUsername}) | alertSent=${res.alertSent}`,
          );
        }
        return;
      }
      if (sub === 'poll') {
        const res = await pollTelegramUpdates(orchestrator, meetings, {
          env,
          fetchImpl,
        });
        if (!res.ok) {
          console.log(`Telegram poll failed: ${res.error}`);
          return;
        }
        console.log(`Telegram poll processed ${res.processed.length} update(s).`);
        for (const p of res.processed) {
          const extras = [
            p.dealId ? `deal=${p.dealId}` : '',
            p.dealStatus ? `status=${p.dealStatus}` : '',
            p.gmailSent ? `gmailSent=true${p.gmailMessageId ? `(${p.gmailMessageId})` : ''}` : '',
          ]
            .filter(Boolean)
            .join(' ');
          console.log(
            `  - update=${p.updateId} accepted=${p.accepted} denied=${p.securityDenied} cmd=${p.command}${extras ? ` ${extras}` : ''}`,
          );
        }
        return;
      }
      if (sub === 'watch') {
        const once = positionalArgs.includes('--once');
        const controller = new AbortController();
        const onSignal = () => {
          console.log('\nStopping Vikrant Telegram long-polling controller gracefully...');
          controller.abort();
        };
        if (!once) {
          process.once('SIGINT', onSignal);
          process.once('SIGTERM', onSignal);
          console.log(
            '=== CorpOS v4.3.0 Vikrant (Agent #35) 24x7 Telegram Long-Polling Controller ===',
          );
          console.log(
            'Listening via getUpdates?timeout=25 (message + callback_query). Press Ctrl+C to stop.',
          );
        }
        const res = await watchTelegramLoop(orchestrator, meetings, {
          env,
          fetchImpl,
          once,
          signal: controller.signal,
          onUpdate: (p) => {
            const extras = [
              p.dealId ? `deal=${p.dealId}` : '',
              p.dealStatus ? `status=${p.dealStatus}` : '',
              p.gmailSent ? `gmailSent=true${p.gmailMessageId ? `(${p.gmailMessageId})` : ''}` : '',
            ]
              .filter(Boolean)
              .join(' ');
            console.log(
              `  - update=${p.updateId} accepted=${p.accepted} denied=${p.securityDenied} cmd=${p.command}${extras ? ` ${extras}` : ''}`,
            );
          },
          onError: (errMsg, delayMs) => {
            console.error(`Telegram watch error: ${errMsg} (retrying in ${delayMs}ms)`);
          },
        });
        console.log(
          `Telegram watch finished: cycles=${res.cycles} processed=${res.processed.length} lastUpdateId=${res.lastUpdateId ?? 'none'} reason=${res.stoppedReason}`,
        );
        return;
      }
      console.error('Usage: node cli.mjs telegram [test | poll | watch [--once]]');
      process.exit(1);
    }

    if (cmd === 'research') {
      const { value: sourceRaw, remaining: afterSource } = extractFlagValue(
        positionalArgs,
        '--source',
      );
      const { value: rssUrl, remaining: queryTokens } = extractFlagValue(
        afterSource,
        '--url',
      );
      const query = queryTokens.filter((t) => t !== '--offline').join(' ').trim();
      const offlineFlag = queryTokens.includes('--offline') || env.CORPOS_OFFLINE_ONLY === '1';
      if (!query) {
        console.error(
          'Error: Usage: node cli.mjs research "<query>" [--source auto|tavily|github|rss] [--url <feedUrl>]',
        );
        process.exit(1);
      }
      const allowedSources = ['auto', 'tavily', 'github', 'rss'];
      const source = sourceRaw || 'auto';
      if (!allowedSources.includes(source)) {
        console.error(`Error: Unknown --source "${source}". Allowed: ${allowedSources.join(' | ')}`);
        process.exit(1);
      }
      if (offlineFlag && !runtimeDeps.fetchImpl) {
        console.log(`=== CorpOS Live Cited Research (Hermetic Offline Mode) ===`);
        console.log(`Query:        ${query}`);
        console.log(`Source:       ${source}`);
        console.log(`Citations:    0 (network disabled in hermetic offline mode; 0 fabricated URLs)`);
        return;
      }
      const brief = await runLiveCitedResearch(orchestrator, query, {
        source,
        rssUrl: rssUrl || undefined,
        env,
        fetchImpl,
      });
      console.log(`=== CorpOS Live Cited Research (${brief.sourceUsed.toUpperCase()}) ===`);
      console.log(`Query:        ${brief.query}`);
      console.log(`Trust Level:  ${brief.trustLevel}`);
      console.log(`Fetched At:   ${brief.fetchedAt}`);
      if (!brief.ok) {
        console.log(`Status:       FAILED (0 fabricated URLs) — ${brief.error}`);
        return;
      }
      console.log(`Memory ID:    ${brief.memoryEntryId}`);
      console.log(`Injections:   ${brief.injectionsStrippedTotal} stripped`);
      console.log(`Citations (${brief.citations.length}):`);
      for (const c of brief.citations) {
        console.log(`  - ${c.title}`);
        console.log(`    URL: ${c.url}`);
      }
      return;
    }

    if (cmd === 'github') {
      const sub = positionalArgs[0];
      const slug = positionalArgs[1];
      const offlineFlag = positionalArgs.includes('--offline') || env.CORPOS_OFFLINE_ONLY === '1';
      if ((sub !== 'issues' && sub !== 'runs') || !slug) {
        console.error('Error: Usage: node cli.mjs github [issues|runs] <owner/repo>');
        process.exit(1);
      }
      const { owner, repo } = parseRepoSlug(slug);
      if (offlineFlag && !runtimeDeps.fetchImpl) {
        console.log(`=== CorpOS GitHub ${sub.toUpperCase()} (${owner}/${repo}) — Hermetic Offline Mode ===`);
        console.log(`Token Configured: ${env.CORPOS_GITHUB_TOKEN ? 'YES' : 'NO'} | Network calls skipped in offline mode.`);
        return;
      }
      if (sub === 'issues') {
        const res = await listRepoIssues(owner, repo, { env, fetchImpl });
        console.log(`=== CorpOS GitHub Open Issues (${owner}/${repo}) ===`);
        if (!res.ok) {
          console.log(`Status: ERROR — ${res.error}`);
          return;
        }
        if (res.issues.length === 0) {
          console.log('No open issues found.');
          return;
        }
        for (const issue of res.issues) {
          console.log(`  #${issue.number} [${issue.state}] ${issue.title} (${issue.url})`);
        }
        return;
      }
      const res = await listFailedWorkflowRuns(owner, repo, { env, fetchImpl });
      console.log(`=== CorpOS GitHub Failed Workflow Runs (${owner}/${repo}) ===`);
      if (!res.ok) {
        console.log(`Status: ERROR — ${res.error}`);
        return;
      }
      if (res.runs.length === 0) {
        console.log('No failed workflow runs found.');
        return;
      }
      for (const run of res.runs) {
        console.log(`  #${run.id} [${run.conclusion}] ${run.name} (${run.headBranch}) — ${run.url}`);
      }
      return;
    }

    if (cmd === 'discover') {
      let repo = undefined;
      let maxAutoTasks = 5;
      for (let i = 0; i < positionalArgs.length; i += 1) {
        const arg = positionalArgs[i];
        if (arg === '--repo' && positionalArgs[i + 1]) {
          repo = positionalArgs[i + 1];
          i += 1;
        } else if (arg.startsWith('--repo=')) {
          repo = arg.slice('--repo='.length);
        } else if (arg === '--max-tasks' && positionalArgs[i + 1]) {
          maxAutoTasks = Number(positionalArgs[i + 1]) || 5;
          i += 1;
        } else if (arg.startsWith('--max-tasks=')) {
          maxAutoTasks = Number(arg.slice('--max-tasks='.length)) || 5;
        }
      }
      const report = await runProactiveDiscoveryCycle(orchestrator, {
        repo,
        maxAutoTasks,
        env,
        fetchImpl,
      });
      console.log(`=== CorpOS v4.0.0 Proactive CEO Discovery (${report.cycleId}) ===`);
      console.log(`Autonomy Level:   L${report.autonomyLevel} | Max Auto Tasks: ${report.maxAutoTasks}`);
      if (report.halted) {
        console.log(`Status:           HALTED (${report.haltedReason})`);
        return;
      }
      console.log(
        `Observed Facts:   ${report.observedFacts.length} | Created Tasks: ${report.createdTasks.length} | Skipped: ${report.skippedByPolicy.length} | Escalations: ${report.escalations.length}`,
      );
      for (const t of report.createdTasks) {
        console.log(`  + [${t.department}] ${t.title} (${t.idempotencyKey})`);
      }
      for (const sk of report.skippedByPolicy) {
        console.log(`  ~ [${sk.verdict}] ${sk.source}:${sk.refId} — ${sk.reason}`);
      }
      return;
    }

    if (cmd === 'watchdog') {
      const sweep = await runWatchdogSweep(orchestrator);
      console.log(`=== CorpOS v4.0.0 Watchdog Sweep (${sweep.sweepId}) ===`);
      console.log(`Heartbeat Status: ${sweep.heartbeat.status} (${sweep.heartbeat.heartbeatId})`);
      console.log(`Audit Chain:      ${sweep.auditChainValid ? 'VALID' : 'TAMPERED'}`);
      console.log(
        `Stalled Tasks:    ${sweep.stalledDetected} detected | ${sweep.retriedTaskIds.length} retried | ${sweep.dlqEscalatedTaskIds.length} escalated to DLQ`,
      );
      console.log(`Details:          ${sweep.heartbeat.details}`);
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
      const baseDir =
        dbPath && dbPath !== ':memory:'
          ? path.dirname(path.resolve(dbPath))
          : path.resolve('.corpos');
      const outPath =
        positionalArgs[0] ||
        path.join(
          baseDir,
          'backups',
          `corpos-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite.enc`,
        );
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

    if (cmd === 'agency') {
      const sub = (positionalArgs[0] || '').toLowerCase();

      if (sub === 'discover') {
        const city = positionalArgs[1];
        const category = positionalArgs[2];
        if (!city || !category) {
          throw new Error(
            'Usage: node cli.mjs agency discover "<city>" "<category>"',
          );
        }
        const report = await discoverProspectsFromMap(orchestrator, {
          city,
          category,
          env,
          fetchImpl,
        });
        console.log(`=== CorpOS v4.2.0 Map Prospect Discovery (Raghav) ===`);
        console.log(
          `Query:            ${report.category} in ${report.city} | Source: ${report.sourceUsed} (${report.trustLevel})`,
        );
        console.log(
          `Found:            ${report.discovered.length} new | Skipped Dupes: ${report.skippedDuplicates} | Skipped Opt-Out: ${report.skippedOptOut}`,
        );
        for (const p of report.discovered) {
          console.log(
            `  - ${p.name} | ${p.address} | site=${p.website || 'NO_WEBSITE'} | phone=${p.phone || 'n/a'} | Maps: ${p.googleMapsUrl}`,
          );
        }
        return;
      }

      if (sub === 'audit') {
        const targetUrl = positionalArgs[1] === 'NO_WEBSITE' ? '' : positionalArgs[1] || '';
        const result = await auditProspectWebsite(orchestrator, targetUrl, {
          fetchImpl,
        });
        console.log(`=== CorpOS v4.2.0 Prospect Website Audit (Kavya + Arjun) ===`);
        console.log(`URL:              ${result.url || 'NO_WEBSITE'}`);
        console.log(`SSRF Blocked:     ${result.ssrfBlocked ? `YES (${result.ssrfReason})` : 'NO'}`);
        console.log(
          `Fit Score:        ${result.fitScore}/100 | Owner Queue (>=70): ${result.qualifiedForOwnerQueue ? 'QUALIFIED' : 'HOLD'}`,
        );
        console.log(
          `Signals:          website=${result.hasWebsite} https=${result.hasHttps} mobile=${result.hasMobileViewport} whatsapp/booking=${result.hasWhatsAppOrBookingCta}`,
        );
        console.log(`Pain-Point Hook:  ${result.painPointHook}`);
        return;
      }

      if (sub === 'brain') {
        const brainSub = (positionalArgs[1] || 'list').toLowerCase();
        if (brainSub === 'list') {
          const entries = listCompanyBrain(orchestrator);
          console.log(`=== CorpOS Company Brain (${entries.length} entries — Harsh CDO) ===`);
          for (const e of entries) {
            console.log(`  - [${e.category}] ${e.title}: ${e.content}`);
          }
          return;
        }
        if (brainSub === 'set') {
          const category = String(positionalArgs[2] || '').toUpperCase();
          const title = positionalArgs[3];
          const content = positionalArgs.slice(4).join(' ').trim();
          if (!category || !title || !content) {
            throw new Error(
              'Usage: node cli.mjs agency brain set <SERVICE|PRICING|CASE_STUDY|RULE|TONE> "<title>" "<content>"',
            );
          }
          const saved = await setCompanyBrainEntry(orchestrator, {
            category,
            title,
            content,
          });
          console.log(`=== CorpOS Company Brain Updated (Harsh CDO) ===`);
          console.log(`ID:       ${saved.id}`);
          console.log(`Category: ${saved.category}`);
          console.log(`Title:    ${saved.title}`);
          console.log(`Content:  ${saved.content}`);
          return;
        }
        throw new Error(
          'Usage: node cli.mjs agency brain [list | set <SERVICE|PRICING|CASE_STUDY|RULE|TONE> "<title>" "<content>"]',
        );
      }

      if (sub === 'digest') {
        const report = await generateMondayDigest(orchestrator, {
          env,
          fetchImpl,
        });
        console.log(`=== CorpOS v4.2.0 Monday CEO Revenue Digest ===`);
        console.log(report.summaryText);
        console.log(`Telegram Dispatched: ${report.telegramSent ? 'YES' : 'NO (local summary only)'}`);
        return;
      }

      if (sub === 'lead') {
        const hasConsent = positionalArgs.includes('--consent');
        const cleaned = positionalArgs.slice(1).filter((a) => a !== '--consent');
        const companyName = cleaned[0];
        const contactName = cleaned[1] || 'Operations Lead';
        if (!companyName) {
          throw new Error(
            'Usage: node cli.mjs agency lead "<company>" "<contact>" [--consent]',
          );
        }
        const report = await runAgencyWorkflow(orchestrator, {
          companyName,
          contactName,
          consentGranted: hasConsent,
        });
        console.log(`=== CorpOS v4.0.0 Freelance Agency Lead & Proposal ===`);
        console.log(
          `Lead:             ${report.lead.leadId} (${report.lead.companyName} / ${report.lead.contactName})`,
        );
        console.log(
          `Qualification:    ${report.qualificationTier} (${report.lead.score}/100) | Consent: ${report.lead.consentGranted ? 'GRANTED' : 'REQUIRED'}`,
        );
        console.log(
          `Draft Invoice:    ${report.invoice.invoiceId} (₹${report.invoice.amountInr} ${report.invoice.currency}, status=${report.invoice.status}, due=${report.invoice.dueDate})`,
        );
        console.log(
          `Follow-up Gate:   ${report.followUpStatus} | FINANCIAL_TX ₹0 Lock: ${report.financialLockVerified ? 'VERIFIED' : 'ALERT'}`,
        );
        return;
      }

      if (sub === 'invoice') {
        const leadRef = positionalArgs[1];
        const amountRaw = positionalArgs[2];
        const description = positionalArgs.slice(3).join(' ') || 'Agency Delivery Milestone';
        if (!leadRef || !amountRaw) {
          throw new Error(
            'Usage: node cli.mjs agency invoice <lead_id> <amount_inr> "<description>"',
          );
        }
        const amountInr = Number(amountRaw);
        if (!Number.isFinite(amountInr) || amountInr < 0) {
          throw new Error(`Invalid invoice amount_inr: "${amountRaw}"`);
        }
        const existingLead = storage
          .getState()
          .crmLeads.find((l) => l.leadId === leadRef);
        const { invoice, financialLockVerified } = await createInvoiceDraft(
          orchestrator,
          {
            leadId: existingLead ? existingLead.leadId : leadRef,
            clientName: existingLead ? existingLead.companyName : leadRef,
            amountInr,
            description,
          },
        );
        console.log(`=== CorpOS v4.0.0 Invoice Draft ===`);
        console.log(`Invoice ID:       ${invoice.invoiceId}`);
        console.log(`Client:           ${invoice.clientName} (Lead: ${invoice.leadId ?? 'none'})`);
        console.log(`Amount:           ₹${invoice.amountInr} ${invoice.currency} | Status: ${invoice.status}`);
        console.log(`Due Date:         ${invoice.dueDate}`);
        console.log(
          `Financial Lock:   ${financialLockVerified ? 'VERIFIED (FINANCIAL_TX ₹0 automated spend cap active)' : 'CHECK POLICY'}`,
        );
        return;
      }

      throw new Error(
        'Usage: node cli.mjs agency [discover "<city>" "<category>" | audit <url> | brain [list|set] | digest | lead "<company>" "<contact>" [--consent] | invoice <lead_id> <amount_inr> "<description>"]',
      );
    }

    if (cmd === 'pipeline') {
      const sub = (positionalArgs[0] || 'list').toLowerCase();
      if (sub === 'list') {
        const deals = listAgencyDeals(orchestrator);
        console.log(`=== CorpOS Agency Client Pipeline (${deals.length} deals) ===`);
        if (deals.length === 0) {
          console.log('No agency deals yet. Run: node cli.mjs pipeline discover "<niche>"');
        }
        for (const d of deals) {
          console.log(
            `  - ${d.dealId} | ${d.status} | ${d.clientName} (${d.niche}) | ₹${d.amountInr} | followups=${d.followupCount}/${d.maxFollowups} | opted_out=${d.optedOut ? 1 : 0}`,
          );
        }
        return;
      }

      if (sub === 'discover') {
        const rest = positionalArgs.slice(1);
        let clientName;
        let contactName;
        let contactEmail;
        let amountInr;
        const nicheTokens = [];
        const usageHint =
          'Usage: node cli.mjs pipeline discover "<niche>" [--company|--name "<name>"] [--contact|--doctor|--owner "<name>"] [--email "<email>"] [--amount <inr>]';
        const readOptionValue = (flagToken, nextVal) => {
          const eqIdx = flagToken.indexOf('=');
          if (eqIdx >= 0) {
            const inlineVal = flagToken.slice(eqIdx + 1).trim();
            if (!inlineVal) {
              throw new Error(`Missing value for "${flagToken.slice(0, eqIdx)}". ${usageHint}`);
            }
            return { val: inlineVal, consumedNext: false };
          }
          if (!nextVal || nextVal.startsWith('--')) {
            throw new Error(`Missing value for "${flagToken}". ${usageHint}`);
          }
          return { val: nextVal.trim(), consumedNext: true };
        };

        for (let i = 0; i < rest.length; i += 1) {
          const token = rest[i];
          if (token.startsWith('--')) {
            const flagKey = token.includes('=') ? token.slice(0, token.indexOf('=')) : token;
            if (flagKey === '--company' || flagKey === '--name') {
              const { val, consumedNext } = readOptionValue(token, rest[i + 1]);
              clientName = val;
              if (consumedNext) i += 1;
            } else if (
              flagKey === '--contact' ||
              flagKey === '--doctor' ||
              flagKey === '--owner'
            ) {
              const { val, consumedNext } = readOptionValue(token, rest[i + 1]);
              contactName = val;
              if (consumedNext) i += 1;
            } else if (flagKey === '--email') {
              const { val, consumedNext } = readOptionValue(token, rest[i + 1]);
              contactEmail = val;
              if (consumedNext) i += 1;
            } else if (flagKey === '--amount') {
              const { val, consumedNext } = readOptionValue(token, rest[i + 1]);
              const parsedAmount = Number(val);
              if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
                throw new Error(`Invalid value for "--amount": "${val}". ${usageHint}`);
              }
              amountInr = parsedAmount;
              if (consumedNext) i += 1;
            } else {
              throw new Error(
                `Unknown option "${flagKey}" for "pipeline discover". Allowed flags: --company, --name, --contact, --doctor, --owner, --email, --amount. ${usageHint}`,
              );
            }
          } else {
            nicheTokens.push(token);
          }
        }
        const niche = nicheTokens.join(' ').trim();
        if (!niche) {
          throw new Error(usageHint);
        }
        const res = await discoverAgencyLead(
          orchestrator,
          {
            niche,
            clientName,
            contactName,
            contactEmail,
            amountInr,
          },
          { env, fetchImpl },
        );
        console.log(`=== CorpOS Agency Pipeline Discovery ===`);
        console.log(`Deal ID:       ${res.deal.dealId}`);
        console.log(`Client:        ${res.deal.clientName} (${res.deal.contactName} <${res.deal.contactEmail}>)`);
        console.log(`Status:        ${res.deal.status}`);
        console.log(`Subject:       ${res.deal.outreachSubject}`);
        console.log(`Draft Words:   ${res.outreachDraft?.validation.wordCount ?? 0}`);
        console.log(`Sample Match:  ${res.sampleProject?.title ?? 'none'}`);
        console.log(`Telegram Sent: ${res.telegramNotified ? 'YES' : 'NO'}`);
        return;
      }

      if (sub === 'sync-replies') {
        const report = await syncGmailReplies(orchestrator, {
          env,
          fetchImpl,
        });
        console.log(`=== CorpOS Agency Gmail Reply Sync ===`);
        console.log(`Status:            ${report.ok ? 'OK' : 'ATTENTION'}`);
        console.log(
          `Checked Deals:     ${report.checkedDeals} | Processed: ${report.processed.length} | Skipped Dupes: ${report.skippedDuplicates} | Errors: ${report.errors.length}`,
        );
        for (const item of report.processed) {
          console.log(
            `  - ${item.dealId} (${item.clientEmail}) | msg=${item.gmailMessageId} | intent=${item.intent} | ${item.previousStatus} -> ${item.newStatus} | injectionsStripped=${item.injectionsStripped} | telegram=${item.telegramNotified}`,
          );
        }
        for (const err of report.errors) {
          console.log(`  ! Error: ${err}`);
        }
        return;
      }

      if (sub === 'reply') {
        const dealId = positionalArgs[1];
        const replyText = positionalArgs.slice(2).join(' ').trim();
        if (!dealId || !replyText) {
          throw new Error('Usage: node cli.mjs pipeline reply <deal_id> "<text>"');
        }
        const res = await processClientReply(orchestrator, dealId, replyText, {
          env,
          fetchImpl,
        });
        console.log(`=== CorpOS Agency Reply Processed ===`);
        console.log(`Deal ID:         ${res.deal.dealId}`);
        console.log(`Intent:          ${res.classification?.intent ?? 'BLOCKED'}`);
        console.log(`Status:          ${res.deal.status}`);
        console.log(`Opted Out:       ${res.deal.optedOut ? 'YES (PERMANENT)' : 'NO'}`);
        if (res.deal.nextFollowupAt) {
          console.log(`Next Follow-Up:  ${res.deal.nextFollowupAt}`);
        }
        if (res.sampleProject) {
          console.log(`Sample Attached: ${res.sampleProject.title} (${res.sampleProject.demoUrl})`);
        }
        console.log(`Telegram Sent:   ${res.telegramNotified ? 'YES' : 'NO'}`);
        console.log(`Message:         ${res.message}`);
        return;
      }

      if (sub === 'followups-due') {
        const result = await dispatchFollowupsDueAlerts(orchestrator, {
          env,
          fetchImpl,
        });
        console.log(`=== CorpOS Kabir Follow-Ups Due ===`);
        console.log(
          `Due Deals:      ${result.due.length} | Telegram Cards Sent: ${result.telegramSentCount}`,
        );
        if (result.due.length === 0) {
          console.log('  (no follow-ups due right now)');
        }
        for (const item of result.due) {
          console.log(
            `  - ${item.deal.dealId} | ${item.deal.clientName} | Touch #${item.touchNumber} (${item.daysSinceLastContact}d since contact) | Score=${item.deal.leadScore ?? 0} | ${item.deal.contactEmail}`,
          );
        }
        return;
      }

      if (sub === 'analytics') {
        const report = getPipelineAnalytics(orchestrator);
        console.log(formatPipelineAnalyticsSummary(report));
        return;
      }

      if (sub === 'action') {
        const dealId = positionalArgs[1];
        const actionName = (positionalArgs[2] || '').toLowerCase();
        const validActions = new Set([
          'lead_approve',
          'lead_reject',
          'onboarding_send',
          'build_approve',
          'work_approve',
          'pay_confirm',
          'pay_wait',
          'followup_due',
          'followup_approve',
          'objection_send',
          'revision_feedback_send',
          'revision_approve',
        ]);
        if (!dealId || !validActions.has(actionName)) {
          throw new Error(
            'Usage: node cli.mjs pipeline action <deal_id> <lead_approve|lead_reject|onboarding_send|build_approve|work_approve|pay_confirm|pay_wait|followup_due|followup_approve|objection_send|revision_feedback_send|revision_approve>',
          );
        }
        const res = await handleOwnerDealAction(orchestrator, dealId, actionName, {
          env,
          fetchImpl,
        });
        console.log(`=== CorpOS Agency Pipeline Action ===`);
        console.log(`Deal ID:       ${res.deal.dealId}`);
        console.log(`Action:        ${actionName} (ok=${res.ok})`);
        console.log(`Status:        ${res.deal.status}`);
        if (res.invoice) {
          console.log(`Invoice:       ${res.invoice.invoiceId} (${res.invoice.status}, ₹${res.invoice.amountInr})`);
        }
        if (res.gmailSent !== undefined) {
          console.log(`Gmail Sent:    ${res.gmailSent ? 'YES' : 'NO'}`);
        }
        if (res.gmailMessageId) {
          console.log(`Gmail Msg ID:  ${res.gmailMessageId}`);
        }
        if (res.gmailError) {
          console.log(`Gmail Error:   ${res.gmailError}`);
        }
        if (res.qaScore !== undefined && res.qaScore !== null) {
          console.log(`QA Score:      ${res.qaScore}/100 (Zoya QA Critic, passed=${res.qaPassed !== false})`);
        }
        if (res.telegramNotified !== undefined) {
          console.log(`Telegram Sent: ${res.telegramNotified ? 'YES' : 'NO'}`);
        }
        console.log(`Message:       ${res.message}`);
        return;
      }

      throw new Error(
        'Usage: node cli.mjs pipeline [list | discover "<niche>" | sync-replies | followups-due | analytics | reply <deal_id> "<text>" | action <deal_id> <action>]',
      );
    }

    if (cmd === 'samples') {
      const sub = (positionalArgs[0] || 'list').toLowerCase();
      if (sub === 'list') {
        const samples = listSampleProjects(orchestrator);
        console.log(`=== CorpOS Verified Sample Projects (${samples.length}) ===`);
        for (const s of samples) {
          console.log(
            `  - ${s.sampleId} | ${s.title} | ${s.niche} | ${s.demoUrl}`,
          );
        }
        return;
      }

      if (sub === 'add') {
        const rest = positionalArgs.slice(1);
        let summary;
        let outcomesText;
        const pos = [];
        for (let i = 0; i < rest.length; i += 1) {
          if (rest[i] === '--summary' && rest[i + 1]) {
            summary = rest[++i];
          } else if (rest[i] === '--outcomes' && rest[i + 1]) {
            outcomesText = rest[++i];
          } else {
            pos.push(rest[i]);
          }
        }
        const [title, niche, demoUrl] = pos;
        if (!title || !niche || !demoUrl) {
          throw new Error(
            'Usage: node cli.mjs samples add "<title>" "<niche>" "<demo_url>"',
          );
        }
        const created = await addSampleProject(orchestrator, {
          title,
          niche,
          demoUrl,
          summary,
          outcomesText,
        });
        console.log(`=== CorpOS Sample Project Added ===`);
        console.log(`Sample ID: ${created.sampleId}`);
        console.log(`Title:     ${created.title}`);
        console.log(`Niche:     ${created.niche}`);
        console.log(`Demo URL:  ${created.demoUrl}`);
        return;
      }

      throw new Error(
        'Usage: node cli.mjs samples [list | add "<title>" "<niche>" "<demo_url>"]',
      );
    }

    if (cmd === 'media') {
      const sub = (positionalArgs[0] || '').toLowerCase();
      if (sub !== 'plan') {
        throw new Error('Usage: node cli.mjs media plan "<topic>"');
      }
      const topic = positionalArgs.slice(1).join(' ').trim();
      if (!topic) {
        throw new Error('Usage: node cli.mjs media plan "<topic>"');
      }
      const report = await runMediaWorkflow(orchestrator, {
        topic,
        runResearch: Boolean(fetchImpl),
        env,
        fetchImpl,
      });
      console.log(`=== CorpOS v4.0.0 Digital Media / YouTube Studio Plan ===`);
      console.log(`Content Item:     ${report.contentItem.itemId} (${report.contentItem.status})`);
      console.log(`Title:            ${report.youtubeMetadata.title}`);
      console.log(`Privacy Default:  ${report.youtubeMetadata.privacyStatus}`);
      console.log(`SEO Tags:         ${report.seoTags.join(', ')}`);
      console.log(`Thumbnail Brief:  ${report.thumbnailBrief}`);
      return;
    }

    if (cmd === 'gmail') {
      const sub = (positionalArgs[0] || '').toLowerCase();
      const isLive = positionalArgs.includes('--live');
      const cleanedArgs = positionalArgs.slice(1).filter((a) => a !== '--live');
      const toEmail = cleanedArgs[0];
      if (sub !== 'test' || !toEmail) {
        throw new Error('Usage: node cli.mjs gmail test <to_email> [--live]');
      }
      const res = await sendAuthorizedEmail(
        orchestrator,
        {
          to: toEmail,
          subject: 'CorpOS v4.0.0 Authorized Connectivity Check',
          body: 'Policy-governed Gmail connectivity test initiated by CorpOS Owner CLI.',
          actorId: isLive ? 'human-owner' : 'sales-director',
          ownerApproved: isLive,
          contactRecord: { email: toEmail, consentGranted: true, optedOut: false },
        },
        {
          env,
          fetchImpl,
        },
      );
      console.log(`=== CorpOS v4.0.0 Gmail OAuth Test ===`);
      console.log(`Recipient:        ${toEmail}`);
      console.log(`Live Mode:        ${isLive ? 'YES (Owner CLI override)' : 'NO (Policy scope enforced)'}`);
      console.log(`Status:           ${res.status} (ok=${res.ok})`);
      console.log(`Gmail Sent:       ${res.ok && res.status === 'SENT' ? 'YES' : 'NO'}`);
      if (res.messageId) console.log(`Message ID:       ${res.messageId}`);
      if (res.approvalTicketId) console.log(`Approval Ticket:  ${res.approvalTicketId}`);
      if (res.reason) console.log(`Details:          ${res.reason}`);
      return;
    }

    if (cmd === 'youtube') {
      const sub = (positionalArgs[0] || '').toLowerCase();
      if (sub !== 'stats') {
        throw new Error('Usage: node cli.mjs youtube stats');
      }
      const stats = await fetchChannelStats(orchestrator, {
        env,
        fetchImpl,
      });
      console.log(`=== CorpOS v4.0.0 YouTube Data API v3 Stats ===`);
      if (!stats.ok) {
        console.log(`Status:           UNAVAILABLE (${stats.error})`);
        console.log(`Daily Quota:      ${stats.quotaUnitsUsed} / 10000 units used`);
        return;
      }
      console.log(`Channel ID:       ${stats.channelId || 'mine'}`);
      console.log(
        `Subscribers:      ${stats.subscriberCount} | Views: ${stats.viewCount} | Videos: ${stats.videoCount}`,
      );
      console.log(
        `Daily Quota:      ${stats.quotaUnitsUsed} / 10000 units used (${stats.quotaUnitsRemaining} remaining)`,
      );
      return;
    }

    if (cmd === 'agent') {
      const sub = (positionalArgs[0] || '').toLowerCase();
      const agents = orchestrator.getState().agents;
      if (sub === 'sop') {
        const targetId = (positionalArgs[1] || '').trim();
        if (!targetId) {
          throw new Error('Usage: node cli.mjs agent sop <agent_id>');
        }
        const canonicalId = resolveCanonicalAgentSopId(targetId);
        const agent = agents.find((a) => a.id === canonicalId);
        if (!agent) {
          const validIds = agents.map((a) => a.id).join(', ');
          throw new Error(`Unknown agent "${targetId}". Valid agent IDs: ${validIds}`);
        }
        console.log(formatAgentSystemPrompt(agent));
        return;
      }
      if (sub === 'audit-sops') {
        const result = auditAllAgentSops(agents);
        console.log(`=== CorpOS ${result.total}-Agent SOP Contract Audit ===`);
        if (result.failures.length === 0) {
          console.log(`${result.passed}/${result.total} PASSED`);
        } else {
          console.log(`${result.passed}/${result.total} PASSED (${result.failures.length} FAILED)`);
          for (const fail of result.failures) {
            console.log(`  - ${fail.agentId}: ${fail.issues.join(', ')}`);
          }
          process.exitCode = 1;
        }
        return;
      }
      throw new Error('Usage: node cli.mjs agent [sop <agent_id> | audit-sops]');
    }

    if (cmd === 'auth') {
      const sub = (positionalArgs[0] || 'health').toLowerCase();
      if (sub !== 'health') {
        throw new Error('Usage: node cli.mjs auth health');
      }
      const report = await collectAuthSystemHealth(orchestrator, env);
      console.log(formatAuthHealthReport(report));
      return;
    }

    if (cmd === 'edge') {
      const sub = (positionalArgs[0] || 'drain').toLowerCase();
      if (sub !== 'drain') {
        throw new Error('Usage: node cli.mjs edge drain');
      }
      const report = await drainEdgeEvents(orchestrator, meetings, {
        env,
        fetchImpl,
      });
      console.log(`=== CorpOS Cloudflare Edge D1 Drain ===`);
      if (report.skipped && report.errors.length === 0) {
        console.log(
          'Status:     SKIPPED (CORPOS_EDGE_URL / CORPOS_EDGE_SECRET not configured or offline mode)',
        );
        return;
      }
      console.log(`Status:     ${report.ok ? 'OK' : 'ERROR'}`);
      console.log(
        `Events:     fetched=${report.fetchedCount} processed=${report.processedCount} dupes=${report.skippedDuplicates} telegram=${report.telegramProcessed} leads=${report.leadsImported} acked=${report.ackedCount}`,
      );
      for (const err of report.errors) {
        console.log(`  ! ${err}`);
      }
      return;
    }

    if (cmd === 'ops') {
      const sub = (positionalArgs[0] || 'heal').toLowerCase();
      if (sub !== 'heal') {
        throw new Error('Usage: node cli.mjs ops heal [--stall-ms <ms>]');
      }
      const { value: stallMsRaw } = extractFlagValue(
        positionalArgs.slice(1),
        '--stall-ms',
      );
      const stallThresholdMs =
        stallMsRaw && Number.isFinite(Number(stallMsRaw))
          ? Number(stallMsRaw)
          : undefined;
      const report = await runSelfHealingCycle(orchestrator, {
        env,
        stallThresholdMs,
      });
      console.log(formatSelfHealingSummary(report));
      return;
    }

    if (cmd === 'academy') {
      const sub = (positionalArgs[0] || 'list').toLowerCase();
      if (sub === 'schedule') {
        const status = getAcademyScheduleStatus(orchestrator, { env });
        console.log(formatAcademyScheduleCard(status));
        return;
      }

      if (sub === 'run-next') {
        const res = await runNextAcademyRotation(orchestrator, {
          env,
          fetchImpl,
          sourcesOverride: runtimeDeps.sourcesOverride,
        });
        if (res.cycleResult?.summaryText) {
          console.log(res.cycleResult.summaryText);
        } else {
          console.log(
            `Training Academy rotation skipped (${res.reason ?? 'UNKNOWN'}).`,
          );
        }
        if (res.cycleResult?.proposal) {
          const p = res.cycleResult.proposal;
          console.log(
            `Proposal: ${p.id} | Agent: ${res.trainedAgentId} | Eval Score: ${p.evalScore}/100 | Status: ${p.status} | Telegram Sent: ${res.cycleResult.telegramSent} | Next Cursor: ${res.nextCursorIndex}/38 (Cycle #${res.cycleNumber})`,
          );
        } else {
          console.log(
            `Rotation Status: ran=${res.ran} reason=${res.reason ?? 'NONE'} | Cursor: ${res.nextCursorIndex}/38 (Cycle #${res.cycleNumber})`,
          );
        }
        if (!res.ran || !res.ok) {
          process.exitCode = 1;
        }
        return;
      }

      if (sub === 'train') {
        const targetAgentId = positionalArgs[1];
        const topic = positionalArgs.slice(2).join(' ').trim();
        if (!targetAgentId || !topic) {
          throw new Error('Usage: node cli.mjs academy train <agent_id> "<topic>"');
        }
        const res = await runAcademyTrainingCycle(orchestrator, {
          targetAgentId,
          topic,
          env,
          fetchImpl,
          sourcesOverride: runtimeDeps.sourcesOverride,
        });
        console.log(res.summaryText);
        if (res.proposal) {
          console.log(
            `Proposal: ${res.proposal.id} | Status: ${res.proposal.status} | Score: ${res.proposal.evalScore}/100 | Version: ${res.proposal.fromVersion} -> ${res.proposal.toVersion}`,
          );
        }
        if (!res.ok) {
          process.exitCode = 1;
        }
        return;
      }

      if (sub === 'list') {
        const filterAgentId = positionalArgs[1] || undefined;
        const proposals = listSopUpgradeProposals(orchestrator, filterAgentId);
        console.log(`=== CorpOS Training Academy Proposals (${proposals.length}) ===`);
        if (proposals.length === 0) {
          console.log('No SOP upgrade proposals yet. Run: node cli.mjs academy train <agent_id> "<topic>"');
          return;
        }
        for (const p of proposals) {
          console.log(
            `- ${p.id} | ${p.targetAgentId} | ${p.fromVersion} -> ${p.toVersion} | ${p.status} | score=${p.evalScore}/100 | rules=${p.addedRules.length} | "${p.topic}"`,
          );
        }
        return;
      }

      if (sub === 'approve') {
        const proposalId = positionalArgs[1];
        if (!proposalId) {
          throw new Error('Usage: node cli.mjs academy approve <proposal_id>');
        }
        const res = await approveSopUpgrade(orchestrator, proposalId, {
          env,
          fetchImpl,
        });
        console.log(res.message);
        if (!res.ok) process.exitCode = 1;
        return;
      }

      if (sub === 'reject') {
        const proposalId = positionalArgs[1];
        if (!proposalId) {
          throw new Error('Usage: node cli.mjs academy reject <proposal_id>');
        }
        const res = await rejectSopUpgrade(orchestrator, proposalId);
        console.log(res.message);
        if (!res.ok) process.exitCode = 1;
        return;
      }

      if (sub === 'rollback') {
        const proposalId = positionalArgs[1];
        if (!proposalId) {
          throw new Error('Usage: node cli.mjs academy rollback <proposal_id>');
        }
        const res = await rollbackSopUpgrade(orchestrator, proposalId);
        console.log(res.message);
        if (!res.ok) process.exitCode = 1;
        return;
      }

      throw new Error(
        'Usage: node cli.mjs academy [schedule | run-next | train <agent_id> "<topic>" | list | approve <proposal_id> | reject <proposal_id> | rollback <proposal_id>]',
      );
    }

    if (cmd === 'pricing') {
      const sub = (positionalArgs[0] || '').toLowerCase();
      if (sub === 'quote') {
        const serviceId = positionalArgs[1];
        const requestedRaw = positionalArgs[2];
        if (!serviceId) {
          throw new Error(
            'Usage: node cli.mjs pricing quote <service_id> [requested_inr]',
          );
        }
        const svc = getPricingService(serviceId);
        if (!svc) {
          throw new Error(`Unknown pricing service_id: "${serviceId}"`);
        }
        const requestedInr =
          requestedRaw !== undefined && Number.isFinite(Number(requestedRaw))
            ? Number(requestedRaw)
            : svc.standardQuoteInr;
        const evalRes = evaluateNegotiationOffer(svc.serviceId, requestedInr);
        console.log(`=== CorpOS Pricing Negotiation Evaluation ===`);
        console.log(`Service:      ${evalRes.serviceName} (${evalRes.serviceId})`);
        console.log(
          `Standard:     ₹${formatInr(evalRes.standardQuoteInr)} | Hard Floor: ₹${formatInr(evalRes.hardFloorInr)} | Requested: ₹${formatInr(evalRes.requestedInr)}`,
        );
        console.log(`Decision:     ${evalRes.decision}`);
        console.log(`Script:\n${evalRes.counterOfferScript}`);
        if (evalRes.ownerApprovalCardText) {
          console.log(`\n${evalRes.ownerApprovalCardText}`);
        }
        return;
      }
      console.log(formatPricingRateCard());
      return;
    }

    if (cmd === 'outreach') {
      const sub = (positionalArgs[0] || '').toLowerCase();
      if (sub !== 'prepare') {
        throw new Error(
          'Usage: node cli.mjs outreach prepare <lead_or_deal_id> [--send-telegram] [--service <service_id>] [--lang marathi|hinglish|english]',
        );
      }
      const rest = positionalArgs.slice(1);
      const { value: serviceFlag, remaining: afterService } = extractFlagValue(
        rest,
        '--service',
      );
      const { value: langFlag, remaining: afterLang } = extractFlagValue(
        afterService,
        '--lang',
      );
      const sendTelegram = afterLang.includes('--send-telegram');
      const leadOrDealId = afterLang.find((a) => !a.startsWith('--'));
      if (!leadOrDealId) {
        throw new Error(
          'Usage: node cli.mjs outreach prepare <lead_or_deal_id> [--send-telegram]',
        );
      }
      const outRes = await prepareOutreachForLeadOrDeal(
        orchestrator,
        leadOrDealId,
        {
          env,
          fetchImpl,
          sendTelegram,
          serviceId: serviceFlag || undefined,
          language: langFlag || undefined,
        },
      );
      if (!outRes.ok || !outRes.plan) {
        console.log(
          outRes.plan?.telegramCardText ||
            `Omnichannel outreach error: ${outRes.error}`,
        );
        process.exitCode = 1;
        return;
      }
      console.log(outRes.plan.telegramCardText);
      if (outRes.plan.wa_me_url) {
        console.log(`WhatsApp Link: ${outRes.plan.wa_me_url}`);
      }
      if (outRes.plan.social_url) {
        console.log(`Social Profile: ${outRes.plan.social_url}`);
      }
      console.log(
        `Channel: ${outRes.plan.primary_channel} | Target: ${outRes.targetType}:${outRes.targetId} | Telegram Sent: ${outRes.telegramSent}`,
      );
      return;
    }

    if (cmd === 'studio') {
      const sub = (positionalArgs[0] || '').toLowerCase();
      if (sub === 'styles') {
        let rest = positionalArgs.slice(1);
        const jsonMode = rest.includes('--json');
        rest = rest.filter((token) => token !== '--json');
        const parsedSvc = extractFlagValue(rest, '--service');
        const serviceFilter = (parsedSvc.value || '').trim() || undefined;
        const styles = listDesignDnaCatalog(serviceFilter);

        if (jsonMode) {
          console.log(JSON.stringify({ count: styles.length, serviceFilter: serviceFilter || null, styles }, null, 2));
          return;
        }

        console.log(
          `=== CorpOS v4.14.0 Framer-Grade 3D Design DNA Catalog (${styles.length} styles${serviceFilter ? ` for "${serviceFilter}"` : ''}) ===`,
        );
        for (const s of styles) {
          console.log(
            `  - ${s.id.padEnd(24)} | ${s.archetype.padEnd(22)} | ${s.inspirationName.padEnd(15)} | ${s.themeMode.padEnd(6)} | ${s.displayFont} + ${s.bodyFont} | 3D: ${s.motion3D}`,
          );
        }
        return;
      }
      if (sub === 'deploy-live') {
        let rest = positionalArgs.slice(1);
        const takeFlag = (flag) => {
          const parsed = extractFlagValue(rest, flag);
          rest = parsed.remaining;
          return parsed.value;
        };
        const projectSlug = (takeFlag('--project') || '').trim();
        const branch = (takeFlag('--branch') || 'main').trim() || 'main';
        const dirArg = (rest[0] || '').trim();

        if (!dirArg || !projectSlug) {
          throw new Error(
            'Usage: node cli.mjs studio deploy-live <dir> --project <slug> [--branch <branch>]',
          );
        }

        const deployResult = await deployDirectoryToCloudflarePages({
          dirPath: dirArg,
          projectSlug,
          branch,
          env,
          fetchImpl,
        });

        console.log(`=== CorpOS Sameer (eng-devops) Cloudflare Pages Deploy ===`);
        console.log(`Project:          ${deployResult.projectSlug}`);
        console.log(`Live URL:         ${deployResult.liveUrl}`);
        console.log(`Deployment URL:   ${deployResult.deploymentUrl}`);
        console.log(`Files Uploaded:   ${deployResult.filesUploaded}`);
        console.log(
          `Security Headers: ${deployResult.securityHeadersApplied ? 'APPLIED (_headers)' : 'MISSING'}`,
        );
        if (!deployResult.ok) {
          console.error(`Deploy Failed (${deployResult.statusCode}): ${deployResult.error || 'Unknown error'}`);
          process.exitCode = 1;
        }
        return;
      }

      if (sub === 'build-qr-app') {
        let rest = positionalArgs.slice(1);
        const takeFlag = (flag) => {
          const parsed = extractFlagValue(rest, flag);
          rest = parsed.remaining;
          return parsed.value;
        };
        const appType = (takeFlag('--type') || '').trim().toLowerCase();
        const company = (takeFlag('--company') || '').trim();
        const city = (takeFlag('--city') || '').trim() || undefined;
        const whatsapp = (takeFlag('--whatsapp') || '').trim() || undefined;
        const owner = (takeFlag('--owner') || '').trim() || undefined;
        const tablesRaw = (takeFlag('--tables') || takeFlag('--slots') || '').trim();
        const baseUrl = (takeFlag('--url') || '').trim() || undefined;
        const styleOverride = (takeFlag('--style') || '').trim() || undefined;
        const outFlag = (takeFlag('--out') || '').trim();

        if (!appType || !company || !QR_MICRO_APP_TYPES.includes(appType)) {
          throw new Error(
            `Usage: node cli.mjs studio build-qr-app --type <${QR_MICRO_APP_TYPES.join('|')}> --company "<name>" [--city "<city>"] [--whatsapp "<phone>"] [--tables <n>] [--style <dna_id>] [--out "<dir>"]`,
          );
        }

        const slotCount =
          tablesRaw && Number.isFinite(Number(tablesRaw)) && Number(tablesRaw) > 0
            ? Math.floor(Number(tablesRaw))
            : undefined;
        const companySlug = slugifyServiceName(company);
        const outDir = path.resolve(outFlag || path.join('output', `${companySlug}-${appType}`));
        const signingSecret = env.CORPOS_QR_SIGNING_SECRET || undefined;

        const result = buildQrMicroAppWithWebStudio({
          appType,
          deal: {
            dealId: `studio-qr-${companySlug}`,
            clientName: company,
            city,
            whatsappPhone: whatsapp,
          },
          clientBrief: {
            business_name: company,
            owner_name: owner,
            city_address: city,
            whatsapp_number: whatsapp,
          },
          slotCount,
          signingSecret,
          baseUrl,
          styleOverride,
        });

        fs.mkdirSync(outDir, { recursive: true });
        for (const [filename, content] of Object.entries(result.files)) {
          fs.writeFileSync(path.join(outDir, filename), content, 'utf8');
        }

        console.log(`=== CorpOS Web Studio QR Micro-App Build Complete ===`);
        console.log(`App Type:     ${result.appType} (${result.archetypeLabel})`);
        console.log(`Design DNA:   ${result.designDna?.id || 'DEFAULT'} (${result.designDna?.inspirationName || 'Studio'} · ${result.designDna?.motion3D || 'glass_cube'})`);
        console.log(`Business:     ${result.businessName} (${result.city})`);
        console.log(`Output Dir:   ${outDir}`);
        console.log(`Files Built:  ${result.manifest.length} (${result.manifest.join(', ')})`);
        console.log(`Signed QRs:   ${result.signedTokens.length} tamper-proof token(s)`);
        console.log(
          `Zoya QA:      ${result.qa.score}/100 (${result.qa.passed ? 'PASSED' : `FAILED: ${result.qa.defects.join(', ')}`})`,
        );
        if (!result.qa.passed) {
          process.exitCode = 1;
        }
        return;
      }

      if (sub !== 'build-multipage') {
        throw new Error(
          `Usage:\n  node cli.mjs studio styles [--service <service_id>] [--json]\n  node cli.mjs studio build-multipage --company "<name>" --niche "<niche>" [--owner "<name>"] [--qual "<qual>"] [--city "<city>"] [--whatsapp "<phone>"] [--services "<s1,s2,...>"] [--style <dna_id>] [--out "<dir>"]\n  node cli.mjs studio build-qr-app --type <${QR_MICRO_APP_TYPES.join('|')}> --company "<name>" [--city "<city>"] [--whatsapp "<phone>"] [--tables <n>] [--style <dna_id>] [--out "<dir>"]\n  node cli.mjs studio deploy-live <dir> --project <slug>`,
        );
      }
      let rest = positionalArgs.slice(1);
      const takeFlag = (flag) => {
        const parsed = extractFlagValue(rest, flag);
        rest = parsed.remaining;
        return parsed.value;
      };
      const company = (takeFlag('--company') || '').trim();
      const niche = (takeFlag('--niche') || '').trim();
      const owner = (takeFlag('--owner') || '').trim() || null;
      const qual = (takeFlag('--qual') || '').trim() || null;
      const city = (takeFlag('--city') || '').trim() || null;
      const whatsapp = (takeFlag('--whatsapp') || '').trim() || null;
      const servicesRaw = (takeFlag('--services') || '').trim();
      const styleOverride = (takeFlag('--style') || '').trim() || undefined;
      const outFlag = (takeFlag('--out') || '').trim();

      if (!company || !niche) {
        throw new Error(
          'Usage: node cli.mjs studio build-multipage --company "<name>" --niche "<niche>" [--owner "<name>"] [--qual "<qual>"] [--city "<city>"] [--whatsapp "<phone>"] [--style <dna_id>] [--out "<dir>"]',
        );
      }

      const services = servicesRaw
        ? servicesRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
      const companySlug = slugifyServiceName(company);
      const outDir = path.resolve(outFlag || path.join('output', `${companySlug}-multipage`));

      const result = buildMultiPageWebsiteWithWebStudio({
        deal: {
          dealId: `studio-${companySlug}`,
          clientName: company,
          niche,
          revisionCount: 0,
        },
        clientBrief: {
          business_name: company,
          owner_name: owner,
          owner_qualification: qual,
          city_address: city,
          whatsapp_number: whatsapp,
          services,
        },
        styleOverride,
        mode: 'final',
      });

      fs.mkdirSync(outDir, { recursive: true });
      for (const [filename, html] of Object.entries(result.pages)) {
        fs.writeFileSync(path.join(outDir, filename), html, 'utf8');
      }

      console.log(`=== CorpOS Web Studio Multi-Page Build Complete ===`);
      console.log(`Business:     ${result.copySpec.businessName} (${result.copySpec.niche})`);
      console.log(`Design DNA:   ${result.designDna?.id || 'WAYAN_STRUCTURED_10P'} (${result.designDna?.inspirationName || 'Wayan'} · ${result.designDna?.motion3D || 'stacking_cards'})`);
      console.log(`Output Dir:   ${outDir}`);
      console.log(`Pages Built:  ${result.pageCount} (${result.manifest.join(', ')})`);
      console.log(
        `Zoya QA:      ${result.qa.score}/100 (${result.qa.passed ? 'PASSED' : `FAILED: ${result.qa.defects.join(', ')}`})`,
      );
      if (!result.qa.passed) {
        process.exitCode = 1;
      }
      return;
    }

    if (cmd === 'vision') {
      const sub = (positionalArgs[0] || '').toLowerCase();
      if (sub !== 'scan') {
        throw new Error(
          'Usage: node cli.mjs vision scan --file <path> [--deal <deal_id>] [--source-url <url>] [--mock-category <category>] [--json]',
        );
      }

      let rest = positionalArgs.slice(1);
      const jsonMode = rest.includes('--json');
      rest = rest.filter((token) => token !== '--json');

      const takeFlag = (flag) => {
        const parsed = extractFlagValue(rest, flag);
        rest = parsed.remaining;
        return parsed.value;
      };

      const filePath = (takeFlag('--file') || '').trim();
      const dealId = (takeFlag('--deal') || '').trim() || undefined;
      const sourceUrl = (takeFlag('--source-url') || '').trim() || undefined;
      const mockCategory = (takeFlag('--mock-category') || '').trim() || undefined;

      if (!filePath) {
        throw new Error(
          'Usage: node cli.mjs vision scan --file <path> [--deal <deal_id>] [--source-url <url>] [--mock-category <category>] [--json]',
        );
      }

      const scanOpts = {
        filePath,
        sourceUrl,
        mockCategory,
        apiKey: env.CORPOS_GEMINI_KEY || env.CORPOS_GEMINI_API_KEY || undefined,
        model: env.CORPOS_VISION_MODEL || undefined,
        ...(runtimeDeps.fetchImpl ? { fetchImpl: runtimeDeps.fetchImpl } : {}),
        ...(runtimeDeps.visionClassifier
          ? { visionClassifier: runtimeDeps.visionClassifier }
          : {}),
      };

      let extraction;
      let ingestion = null;
      if (dealId) {
        ingestion = await ingestClientPhotoAsset({
          ...scanOpts,
          dealId,
          storage,
          orchestrator,
        });
        extraction = ingestion.extraction;
      } else {
        extraction = await classifyAndExtractPhoto(scanOpts);
      }

      if (jsonMode) {
        const out = ingestion
          ? {
              dealId: ingestion.dealId,
              eventType: ingestion.eventType ?? null,
              persisted: ingestion.persisted,
              eventLogged: ingestion.eventLogged,
              extraction,
              briefSummary: {
                extractedMenuItems: ingestion.brief.extracted_menu_items?.length ?? 0,
                blockedRawImageUrls: ingestion.brief.blocked_raw_image_urls ?? [],
                mediaPack: ingestion.brief.media_pack ?? null,
              },
            }
          : extraction;
        console.log(JSON.stringify(out, null, 2));
        return;
      }

      console.log('=== CorpOS Smart Vision Photo Brain ===');
      console.log(`Category:             ${extraction.category}`);
      console.log(`Routing Action:       ${extraction.routingAction}`);
      console.log(`Do Not Render Raw:    ${extraction.doNotRenderRawImage}`);
      console.log(`Confidence:           ${extraction.confidence}`);
      console.log(`Trust Tag:            ${extraction.trustTag}`);
      if (extraction.suggestedSlot) {
        console.log(`Target Media Slot:    ${extraction.suggestedSlot}`);
      }
      if (extraction.sanitizedMediaUrl) {
        console.log(`Sanitized Media URL:  ${extraction.sanitizedMediaUrl}`);
      }
      if (extraction.menuItems.length > 0) {
        console.log(`Extracted Menu Items: ${extraction.menuItems.length}`);
        for (const item of extraction.menuItems.slice(0, 10)) {
          console.log(
            `  - [${item.veg}] ${item.name} (${item.category}) — ₹${item.priceInr}`,
          );
        }
      }
      if (extraction.visitingCard) {
        const c = extraction.visitingCard;
        console.log('Extracted Visiting Card:');
        if (c.businessName) console.log(`  Business:  ${c.businessName}`);
        if (c.ownerName) console.log(`  Owner:     ${c.ownerName}`);
        if (c.phone) console.log(`  Phone:     ${c.phone}`);
        if (c.whatsapp) console.log(`  WhatsApp:  ${c.whatsapp}`);
        if (c.email) console.log(`  Email:     ${c.email}`);
        if (c.address) console.log(`  Address:   ${c.address}`);
        if (c.services?.length) console.log(`  Services:  ${c.services.join(', ')}`);
      }
      if (extraction.warnings.length > 0) {
        console.log(`Warnings:             ${extraction.warnings.join(' | ')}`);
      }
      if (extraction.clientReplyHint) {
        console.log(`Client Reply Hint:    ${extraction.clientReplyHint}`);
      }
      if (ingestion) {
        console.log(
          `Deal Update:          ${ingestion.dealId} (persisted=${ingestion.persisted}, event=${ingestion.eventType ?? 'NONE'})`,
        );
      }
      return;
    }

    if (cmd === 'client') {
      const sub = (positionalArgs[0] || '').toLowerCase();
      if (sub !== 'reply-brain') {
        throw new Error(
          'Usage: node cli.mjs client reply-brain --message "<text>" [--service <service_id>] [--deal <deal_id>] [--json]',
        );
      }

      let rest = positionalArgs.slice(1);
      const jsonMode = rest.includes('--json');
      rest = rest.filter((token) => token !== '--json');

      const takeFlag = (flag) => {
        const parsed = extractFlagValue(rest, flag);
        rest = parsed.remaining;
        return parsed.value;
      };

      const message = (takeFlag('--message') || rest.join(' ') || '').trim();
      const serviceId = (takeFlag('--service') || '').trim() || undefined;
      const dealId = (takeFlag('--deal') || '').trim() || undefined;

      if (!message) {
        throw new Error(
          'Usage: node cli.mjs client reply-brain --message "<text>" [--service <service_id>] [--deal <deal_id>] [--json]',
        );
      }

      const brainRes = await answerClientMessage({
        message,
        serviceId,
        dealId,
        storage,
        orchestrator,
        ...(runtimeDeps.fetchImpl ? { fetchImpl: runtimeDeps.fetchImpl } : {}),
        ...(runtimeDeps.llmAnswerer ? { llmAnswerer: runtimeDeps.llmAnswerer } : {}),
      });

      const telegramCard = brainRes.needsOwnerApproval
        ? formatUnexpectedQuestionTelegramCard(dealId || 'cli-inquiry', message, brainRes)
        : null;

      if (jsonMode) {
        console.log(
          JSON.stringify(
            {
              ...brainRes,
              ...(telegramCard ? { telegramCard } : {}),
            },
            null,
            2,
          ),
        );
        return;
      }

      console.log('=== CorpOS Smart Client Conversation Brain ===');
      console.log(`Layer:                ${brainRes.layer}`);
      console.log(`Hard Opt-Out Blocked: ${brainRes.blockedHardOptOut}`);
      console.log(`Detected Service:     ${brainRes.detectedServiceId || 'Not yet selected'}`);
      if (brainRes.faqKey) {
        console.log(`Matched FAQ:          ${brainRes.faqKey}`);
      }
      console.log(`Owner Approval Gate:  ${brainRes.needsOwnerApproval}`);
      if (brainRes.escalationReason) {
        console.log(`Escalation Reason:    ${brainRes.escalationReason}`);
      }
      console.log('');
      console.log('Drafted Reply:');
      console.log(brainRes.replyDraft || '(Suppressed due to HARD_OPT_OUT)');
      if (brainRes.followUpQuestions.length > 0) {
        console.log('');
        console.log('Tailored Follow-Up Questions:');
        for (const q of brainRes.followUpQuestions) {
          console.log(`  ${q}`);
        }
      }
      if (telegramCard) {
        console.log('');
        console.log('Telegram Escalation Card Preview:');
        console.log(telegramCard.text);
      }
      return;
    }

    if (cmd === 'schedule') {
      const sub = (positionalArgs[0] ?? 'status').toLowerCase();
      const jsonMode = positionalArgs.includes('--json');

      const readFlag = (name) => {
        const idx = positionalArgs.indexOf(name);
        if (idx >= 0 && positionalArgs[idx + 1] && !positionalArgs[idx + 1].startsWith('--')) {
          return positionalArgs[idx + 1];
        }
        return undefined;
      };

      if (sub === 'status') {
        const nowDate = new Date();
        const ist = getIstTimeInfo(nowDate);
        const card = formatOwnerScheduleStatusCard(orchestrator, nowDate);
        const payload = {
          ok: true,
          ist,
          availability: card.availability,
          today: card.todaySchedule,
          tomorrow: card.tomorrowSchedule,
          queuedNotifications: card.queuedCount,
        };
        if (jsonMode) {
          console.log(JSON.stringify(payload, null, 2));
        } else {
          console.log(card.text);
        }
        return;
      }

      if (sub === 'set') {
        const nowDate = new Date();
        const presetRaw = readFlag('--preset');
        if (!presetRaw) {
          console.error(
            'Usage: node cli.mjs schedule set --preset <NORMAL_COLLEGE|HOLIDAY_FREE|HALF_DAY|CUSTOM> [--date <YYYY-MM-DD|today|tomorrow>] [--busy <HH:MM-HH:MM,...>] [--break <HH:MM-HH:MM>] [--json]',
          );
          process.exitCode = 1;
          return;
        }
        const dateFlag = readFlag('--date') ?? 'today';
        const busyFlag = readFlag('--busy');
        const breakFlag = readFlag('--break');
        const dateIst = resolveTargetDateIst(dateFlag, nowDate);
        const saved = setOwnerDailySchedule(orchestrator, {
          dateIst,
          preset: presetRaw.toUpperCase(),
          busyWindows: busyFlag !== undefined ? normalizeWindowsList(busyFlag) : undefined,
          breakWindows: breakFlag !== undefined ? normalizeWindowsList(breakFlag) : undefined,
          now: nowDate,
        });
        await orchestrator.appendAudit({
          actorId: 'human-owner',
          eventType: 'OWNER_SCHEDULE_UPDATE',
          targetId: `schedule:${saved.dateIst}`,
          outcome: 'ALLOW',
          details: `CLI schedule set ${saved.dateIst} -> ${saved.preset} (busy=${saved.busyWindows.join(',') || 'none'}, break=${saved.breakWindows.join(',') || 'none'})`,
        });
        const availability = evaluateOwnerAvailability(orchestrator, nowDate);
        if (jsonMode) {
          console.log(JSON.stringify({ ok: true, schedule: saved, availability }, null, 2));
        } else {
          console.log(`Saved Owner Schedule for ${saved.dateIst}: ${saved.preset}`);
          console.log(`  Busy Windows : ${saved.busyWindows.join(', ') || 'None'}`);
          console.log(`  Break Windows: ${saved.breakWindows.join(', ') || 'None'}`);
          console.log(`  Override Mode: ${saved.overrideMode}`);
        }
        return;
      }

      if (sub === 'mode') {
        const nowDate = new Date();
        const rawMode = (positionalArgs[1] ?? '').toLowerCase();
        const modeMap = {
          auto: 'AUTO',
          busy: 'FORCE_BUSY',
          force_busy: 'FORCE_BUSY',
          free: 'FORCE_FREE',
          force_free: 'FORCE_FREE',
        };
        const resolvedMode = modeMap[rawMode];
        if (!resolvedMode) {
          console.error('Usage: node cli.mjs schedule mode <auto|busy|free> [--json]');
          process.exitCode = 1;
          return;
        }
        const saved = setOwnerOverrideMode(orchestrator, resolvedMode, nowDate);
        let flushResult = null;
        if (resolvedMode === 'FORCE_FREE') {
          flushResult = await flushOwnerDigestIfDue(orchestrator, {
            now: nowDate,
            force: true,
          });
        }
        await orchestrator.appendAudit({
          actorId: 'human-owner',
          eventType: 'OWNER_SCHEDULE_MODE',
          targetId: `schedule:${saved.dateIst}`,
          outcome: 'ALLOW',
          details: `CLI schedule mode -> ${resolvedMode} for ${saved.dateIst}`,
        });
        const availability = evaluateOwnerAvailability(orchestrator, nowDate);
        const queuedRemaining = listPendingOwnerNotifications(orchestrator).length;
        if (jsonMode) {
          console.log(
            JSON.stringify(
              {
                ok: true,
                mode: resolvedMode,
                schedule: saved,
                availability,
                flushResult,
                queuedRemaining,
              },
              null,
              2,
            ),
          );
        } else {
          console.log(`Owner schedule mode updated for ${saved.dateIst}: ${resolvedMode} (status=${availability.status})`);
          if (flushResult?.flushed && flushResult.text) {
            console.log('');
            console.log(flushResult.text);
          }
        }
        return;
      }

      console.error(
        'Usage: node cli.mjs schedule <status | set --preset ... [--date ...] [--busy ...] [--break ...] | mode <auto|busy|free>> [--json]',
      );
      process.exitCode = 1;
      return;
    }

    if (cmd === 'run-agency' || cmd === 'cloud-pulse') {
      const once = cmd === 'cloud-pulse' || positionalArgs.includes('--once');
      const skipAcademy = positionalArgs.includes('--skip-academy');
      const controller = new AbortController();
      const onSignal = () => {
        console.log('\nStopping CorpOS Unified Agency Runner gracefully...');
        controller.abort();
      };
      if (!once) {
        process.once('SIGINT', onSignal);
        process.once('SIGTERM', onSignal);
        console.log(
          '=== CorpOS v4.7.0 Unified Zero-Bash Agency Runner (41 Specialists) ===',
        );
        console.log(
          'Running Edge D1 Drain + Vikrant Telegram Long-Poll + 5-min Gmail/Follow-Up/Self-Heal Maintenance. Press Ctrl+C to stop.',
        );
      }
      try {
        const res = once
          ? await runCloudPulse(orchestrator, meetings, {
              env,
              fetchImpl,
              skipAcademy,
              signal: controller.signal,
            })
          : await runAgencyLoop(orchestrator, meetings, {
              once: false,
              env,
              fetchImpl,
              skipAcademy,
              signal: controller.signal,
              onCycleComplete: (cycle) => {
                console.log(
                  `[${cycle.ranAt}] Cycle #${cycle.cycleNumber}: edge=${cycle.edgeDrain?.processedCount ?? 0} telegram=${cycle.telegramPoll?.processed.length ?? 0} gmail=${cycle.gmailSync?.processed.length ?? 0} followups=${cycle.followupsDueCount} healedDeals=${cycle.selfHeal?.recoveredDeals.length ?? 0} academyTrained=${cycle.academyTrained}${cycle.academySkippedReason ? ` (${cycle.academySkippedReason})` : ''}`,
                );
              },
            });
        console.log(
          `=== CorpOS Agency Runner Summary (${res.stoppedReason}) ===`,
        );
        console.log(
          `Cycles: ${res.cycles.length} | Edge: ${res.totalEdgeProcessed} | Telegram: ${res.totalTelegramProcessed} | Gmail Replies: ${res.totalGmailRepliesProcessed} | Follow-Ups Due: ${res.totalFollowupsAlerted} | Deals Healed: ${res.totalDealsRecovered} | Academy Trained: ${res.totalAcademyTrained} | Errors: ${res.errors.length}`,
        );
      } finally {
        process.removeListener('SIGINT', onSignal);
        process.removeListener('SIGTERM', onSignal);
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
      console.log(`=== CorpOS v4.0.0 Local Control Server ===`);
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

const isDirectExecution =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  runCli().catch((err) => {
    console.error('CorpOS CLI error:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}

