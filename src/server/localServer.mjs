/**
 * CorpOS v4.0.0 Termux Local Control Server (`node:http`).
 * - Strictly bound to 127.0.0.1 (never 0.0.0.0).
 * - Protects all `/api/*` endpoints with a constant-time verified Owner Bearer Token.
 * - Strict CORS allowlist (`http://localhost:*`, `http://127.0.0.1:*`, `https://praduman-supanekar.github.io`), never `*`.
 * - Exposes REST controls (Org, Objectives, Approvals, Meetings, CRM, Invoices, Marketing, Business Studios,
 *   Autonomous Ops, Connection Center, L0–L5 Policies, DLQ, Live Cited Research, GitHub Ops,
 *   Proactive CEO & Watchdog, Gmail & YouTube OAuth) + SSE stream.
 */

import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { computeOperationalBiReport, runDataQualityAudit } from '../core/analytics.ts';
import { updatePolicyRule } from '../core/policyEngine.ts';
import { runProactiveDiscoveryCycle } from '../core/proactiveCeo.ts';
import { CORE_DEPARTMENTS } from '../core/registry.ts';
import { runAutonomousTick, setScheduledJobEnabled } from '../core/scheduler.ts';
import { evaluateOwaspMatrix, verifyAuditChain } from '../core/security.ts';
import { ToolExecutionEngine } from '../core/toolEngine.ts';
import { runWatchdogSweep } from '../core/watchdog.ts';
import {
  createInvoiceDraft,
  runAgencyWorkflow,
  runMediaWorkflow,
} from '../business/studioOps.ts';
import {
  getConnectionSnapshots,
  testAllIntegrations,
  testIntegrationHealth,
} from '../integrations/connectionCenter.ts';
import {
  createPullRequest,
  listFailedWorkflowRuns,
  listRepoIssues,
  parseRepoSlug,
} from '../integrations/githubClient.ts';
import { sendAuthorizedEmail } from '../integrations/gmailClient.ts';
import { runLiveCitedResearch } from '../integrations/researchEngine.ts';
import { fetchChannelStats } from '../integrations/youtubeClient.ts';

const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const MAX_BODY_BYTES = 256 * 1024;
const ALLOWED_AGENT_STATUSES = new Set(['ACTIVE', 'PAUSED', 'QUARANTINED']);

function isOriginAllowed(origin) {
  if (!origin) return true;
  if (origin === 'https://praduman-supanekar.github.io') return true;
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function timingSafeTokenEqual(expected, provided) {
  if (typeof expected !== 'string' || typeof provided !== 'string') return false;
  const expectedHash = crypto.createHash('sha256').update(expected, 'utf8').digest();
  const providedHash = crypto.createHash('sha256').update(provided, 'utf8').digest();
  return crypto.timingSafeEqual(expectedHash, providedHash);
}

function applyCorsHeaders(req, res) {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  }
}

function sendJson(req, res, statusCode, payload) {
  applyCorsHeaders(req, res);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        const err = new Error('Request payload exceeds 256 KB limit.');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        const err = new Error('Malformed JSON request body.');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

/**
 * Creates a strictly loopback-bound CorpOS Local Control Server.
 * @param {{
 *   storage: any;
 *   orchestrator: any;
 *   meetings: any;
 *   port?: number;
 *   host?: string;
 *   ownerToken?: string;
 *   backupDir?: string;
 * }} options
 */
export function createLocalControlServer(options) {
  const {
    storage,
    orchestrator,
    meetings,
    port = 4317,
    host = '127.0.0.1',
    backupDir = path.resolve('.corpos/backups'),
  } = options;

  if (!ALLOWED_LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `Refusing to bind CorpOS local server to non-loopback host "${host}". Only 127.0.0.1 is permitted.`,
    );
  }

  const ownerToken =
    options.ownerToken ||
    process.env.CORPOS_OWNER_TOKEN ||
    crypto.randomBytes(32).toString('hex');

  const toolEngine = options.toolEngine || new ToolExecutionEngine(orchestrator);

  /** @type {Set<import('node:http').ServerResponse>} */
  const sseClients = new Set();

  const broadcast = (event, data) => {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(frame);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  const heartbeatTimer = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.write(`: heartbeat ${Date.now()}\n\n`);
      } catch {
        sseClients.delete(client);
      }
    }
  }, 25000);
  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
  }

  const buildOverviewPayload = async () => {
    const state = storage.getState();
    const auditEntries =
      typeof storage.readAuditLogFromDisk === 'function'
        ? storage.readAuditLogFromDisk()
        : state.auditLog;
    const chainStatus = await verifyAuditChain(auditEntries);
    const owaspMatrix = evaluateOwaspMatrix(state, chainStatus);
    const biReport = computeOperationalBiReport(state);
    const dataQuality = runDataQualityAudit(state);
    return {
      state,
      chainStatus,
      owaspMatrix,
      biReport,
      dataQuality,
      departments: CORE_DEPARTMENTS,
    };
  };

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && !isOriginAllowed(origin)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: `Origin "${origin}" is not in the CorpOS CORS allowlist.` }));
      return;
    }

    if (req.method === 'OPTIONS') {
      applyCorsHeaders(req, res);
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${host}:${port}`);
    const pathname = url.pathname;

    // Require Bearer token on all /api/* routes
    if (!pathname.startsWith('/api/')) {
      sendJson(req, res, 404, { error: 'Not found' });
      return;
    }

    const authHeader = req.headers.authorization || '';
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    const providedToken = match ? match[1].trim() : '';
    if (!providedToken || !timingSafeTokenEqual(ownerToken, providedToken)) {
      sendJson(req, res, 401, {
        error: 'Unauthorized: valid Owner Bearer token required.',
      });
      return;
    }

    try {
      // GET /api/events/stream (SSE)
      if (req.method === 'GET' && pathname === '/api/events/stream') {
        applyCorsHeaders(req, res);
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
        });
        res.write(
          `event: connected\ndata: ${JSON.stringify({
            connectedAt: new Date().toISOString(),
            companyName: storage.getState().company.companyName,
          })}\n\n`,
        );
        sseClients.add(res);
        req.on('close', () => {
          sseClients.delete(res);
        });
        return;
      }

      // GET /api/overview
      if (req.method === 'GET' && pathname === '/api/overview') {
        const overview = await buildOverviewPayload();
        sendJson(req, res, 200, overview);
        return;
      }

      // GET /api/org
      if (req.method === 'GET' && pathname === '/api/org') {
        const state = storage.getState();
        sendJson(req, res, 200, {
          departments: CORE_DEPARTMENTS,
          agents: state.agents,
          promptVersions: state.promptVersions,
          biReport: computeOperationalBiReport(state),
          dataQuality: runDataQualityAudit(state),
        });
        return;
      }

      // PATCH /api/agents/:id/status
      const agentStatusMatch = /^\/api\/agents\/([^/]+)\/status$/.exec(pathname);
      if (req.method === 'PATCH' && agentStatusMatch) {
        const agentId = decodeURIComponent(agentStatusMatch[1]);
        const body = await readJsonBody(req);
        if (!ALLOWED_AGENT_STATUSES.has(body.status)) {
          sendJson(req, res, 400, {
            error: 'Invalid status. Expected ACTIVE, PAUSED, or QUARANTINED.',
          });
          return;
        }
        const agent = await orchestrator.setAgentStatus(agentId, body.status);
        broadcast('state_updated', { kind: 'agent_status', agentId, status: agent.status });
        sendJson(req, res, 200, { agent });
        return;
      }

      // POST /api/agents/:id/prompt/rollback
      const rollbackMatch = /^\/api\/agents\/([^/]+)\/prompt\/rollback$/.exec(pathname);
      if (req.method === 'POST' && rollbackMatch) {
        const agentId = decodeURIComponent(rollbackMatch[1]);
        const body = await readJsonBody(req);
        const version = Number(body.version);
        if (!Number.isInteger(version) || version < 1) {
          sendJson(req, res, 400, { error: 'Valid positive integer prompt version is required.' });
          return;
        }
        const agent = await orchestrator.rollbackAgentPrompt(agentId, version);
        broadcast('state_updated', { kind: 'prompt_rollback', agentId, version });
        sendJson(req, res, 200, { agent });
        return;
      }

      // POST /api/objectives
      if (req.method === 'POST' && pathname === '/api/objectives') {
        const body = await readJsonBody(req);
        if (typeof body.title !== 'string' || !body.title.trim()) {
          sendJson(req, res, 400, { error: 'Objective title is required.' });
          return;
        }
        const resObj = await orchestrator.submitAndExecuteObjective({
          title: body.title,
          description: typeof body.description === 'string' ? body.description : body.title,
          priority: body.priority,
          idempotencyKey: body.idempotencyKey,
        });
        broadcast('state_updated', {
          kind: 'objective_submitted',
          objectiveId: resObj.objective.id,
        });
        sendJson(req, res, 201, resObj);
        return;
      }

      // GET /api/approvals
      if (req.method === 'GET' && pathname === '/api/approvals') {
        const approvals = storage.getState().approvals;
        sendJson(req, res, 200, {
          pending: approvals.filter((a) => a.status === 'PENDING'),
          resolved: approvals.filter((a) => a.status !== 'PENDING'),
          all: approvals,
        });
        return;
      }

      // POST /api/approvals/:id/decide
      const decideMatch = /^\/api\/approvals\/([^/]+)\/decide$/.exec(pathname);
      if (req.method === 'POST' && decideMatch) {
        const ticketId = decodeURIComponent(decideMatch[1]);
        const body = await readJsonBody(req);
        if (body.decision !== 'APPROVED' && body.decision !== 'REJECTED') {
          sendJson(req, res, 400, { error: 'Decision must be APPROVED or REJECTED.' });
          return;
        }
        const ticket = await orchestrator.decideApproval(
          ticketId,
          body.decision,
          typeof body.note === 'string' ? body.note : '',
        );
        broadcast('state_updated', {
          kind: 'approval_decided',
          ticketId: ticket.id,
          decision: ticket.status,
        });
        sendJson(req, res, 200, { ticket });
        return;
      }

      // POST /api/meetings/trigger
      if (req.method === 'POST' && pathname === '/api/meetings/trigger') {
        const body = await readJsonBody(req);
        const type =
          body.type === 'EXECUTIVE_REVIEW' ? 'EXECUTIVE_REVIEW' : 'DAILY_STANDUP';
        const meeting = await meetings.runMeeting(type);
        broadcast('state_updated', {
          kind: 'meeting_completed',
          meetingId: meeting.id,
          type,
        });
        sendJson(req, res, 201, { meeting });
        return;
      }

      // POST /api/system/autonomy
      if (req.method === 'POST' && pathname === '/api/system/autonomy') {
        const body = await readJsonBody(req);
        const level = Number(body.level);
        if (!Number.isInteger(level) || level < 0 || level > 5) {
          sendJson(req, res, 400, { error: 'Autonomy level must be an integer between 0 and 5.' });
          return;
        }
        await orchestrator.setAutonomyLevel(level);
        broadcast('state_updated', { kind: 'autonomy_changed', level });
        sendJson(req, res, 200, { autonomyLevel: level });
        return;
      }

      // POST /api/system/emergency-stop
      if (req.method === 'POST' && pathname === '/api/system/emergency-stop') {
        const body = await readJsonBody(req);
        const shouldStop =
          typeof body.stop === 'boolean'
            ? body.stop
            : !storage.getState().company.emergencyStopped;
        if (shouldStop) {
          await orchestrator.triggerKillSwitch(
            typeof body.reason === 'string' && body.reason.trim()
              ? body.reason.trim()
              : 'Owner triggered Emergency Kill Switch via Termux Control Server',
          );
        } else {
          await orchestrator.resumeFromKillSwitch(
            typeof body.reason === 'string' && body.reason.trim()
              ? body.reason.trim()
              : 'Owner resumed operations via Termux Control Server',
          );
        }
        broadcast('state_updated', {
          kind: 'emergency_stop',
          emergencyStopped: storage.getState().company.emergencyStopped,
        });
        sendJson(req, res, 200, {
          emergencyStopped: storage.getState().company.emergencyStopped,
          emergencyReason: storage.getState().company.emergencyReason,
        });
        return;
      }

      // GET /api/audit/verify
      if (req.method === 'GET' && pathname === '/api/audit/verify') {
        const entries =
          typeof storage.readAuditLogFromDisk === 'function'
            ? storage.readAuditLogFromDisk()
            : storage.getState().auditLog;
        const result = await verifyAuditChain(entries);
        sendJson(req, res, 200, result);
        return;
      }

      // POST /api/system/backup
      if (req.method === 'POST' && pathname === '/api/system/backup') {
        if (typeof storage.createEncryptedBackup !== 'function') {
          sendJson(req, res, 501, {
            error: 'Encrypted SQLite backup is only available on Node/Termux storage.',
          });
          return;
        }
        const outPath = path.join(
          backupDir,
          `corpos-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite.enc`,
        );
        const passphrase =
          process.env.CORPOS_BACKUP_PASSPHRASE || 'corpos-local-termux-default-key';
        const backup = storage.createEncryptedBackup(outPath, passphrase);
        await orchestrator.appendAudit({
          actorId: 'human-owner',
          eventType: 'BACKUP_CREATED',
          targetId: path.basename(backup.path),
          outcome: 'INFO',
          details: `Created AES-256-GCM online backup via Control Server (${backup.bytes} bytes, sha256:${backup.sha256.slice(0, 12)}).`,
        });
        broadcast('state_updated', { kind: 'backup_created', sha256: backup.sha256 });
        sendJson(req, res, 201, { backup });
        return;
      }

      // GET /api/crm
      if (req.method === 'GET' && pathname === '/api/crm') {
        sendJson(req, res, 200, { leads: storage.getState().crmLeads });
        return;
      }

      // POST /api/crm/leads
      if (req.method === 'POST' && pathname === '/api/crm/leads') {
        const body = await readJsonBody(req);
        if (typeof body.companyName !== 'string' || !body.companyName.trim()) {
          sendJson(req, res, 400, { error: 'companyName is required.' });
          return;
        }
        const lead = await orchestrator.addCrmLead({
          companyName: body.companyName,
          contactName: typeof body.contactName === 'string' ? body.contactName : undefined,
          notes: typeof body.notes === 'string' ? body.notes : undefined,
          score: typeof body.score === 'number' ? body.score : undefined,
          draftOutreach: typeof body.draftOutreach === 'string' ? body.draftOutreach : undefined,
        });
        broadcast('state_updated', { kind: 'crm_lead_added', leadId: lead.leadId });
        sendJson(req, res, 201, { lead });
        return;
      }

      // POST /api/crm/leads/:id/request-approval
      const crmApproveMatch = /^\/api\/crm\/leads\/([^/]+)\/request-approval$/.exec(pathname);
      if (req.method === 'POST' && crmApproveMatch) {
        const leadId = decodeURIComponent(crmApproveMatch[1]);
        const result = await orchestrator.requestCrmOutreachApproval(leadId);
        broadcast('state_updated', { kind: 'crm_approval_requested', leadId, ticketId: result.ticket.id });
        sendJson(req, res, 201, result);
        return;
      }

      // GET /api/marketing
      if (req.method === 'GET' && pathname === '/api/marketing') {
        sendJson(req, res, 200, { items: storage.getState().contentCalendar });
        return;
      }

      // POST /api/marketing/drafts
      if (req.method === 'POST' && pathname === '/api/marketing/drafts') {
        const body = await readJsonBody(req);
        if (
          typeof body.campaign !== 'string' ||
          !body.campaign.trim() ||
          typeof body.title !== 'string' ||
          !body.title.trim()
        ) {
          sendJson(req, res, 400, { error: 'campaign and title are required.' });
          return;
        }
        const item = await orchestrator.addContentDraft({
          campaign: body.campaign,
          title: body.title,
          channel: typeof body.channel === 'string' ? body.channel : undefined,
          seoKeywords: Array.isArray(body.seoKeywords) ? body.seoKeywords : undefined,
          draftBody: typeof body.draftBody === 'string' ? body.draftBody : undefined,
        });
        broadcast('state_updated', { kind: 'content_draft_added', itemId: item.itemId });
        sendJson(req, res, 201, { item });
        return;
      }

      // POST /api/marketing/drafts/:id/request-approval
      const mktApproveMatch = /^\/api\/marketing\/drafts\/([^/]+)\/request-approval$/.exec(pathname);
      if (req.method === 'POST' && mktApproveMatch) {
        const itemId = decodeURIComponent(mktApproveMatch[1]);
        const result = await orchestrator.requestContentPublishApproval(itemId);
        broadcast('state_updated', { kind: 'content_approval_requested', itemId, ticketId: result.ticket.id });
        sendJson(req, res, 201, result);
        return;
      }

      // POST /api/scheduler/tick
      if (req.method === 'POST' && pathname === '/api/scheduler/tick') {
        const body = await readJsonBody(req);
        const result = await runAutonomousTick(orchestrator, meetings, {
          forceDue: body.forceDue !== false,
        });
        broadcast('state_updated', { kind: 'autonomous_tick', executedCount: result.executedCount });
        sendJson(req, res, 200, { result });
        return;
      }

      // PATCH /api/scheduler/jobs/:id
      const jobPatchMatch = /^\/api\/scheduler\/jobs\/([^/]+)$/.exec(pathname);
      if (req.method === 'PATCH' && jobPatchMatch) {
        const jobId = decodeURIComponent(jobPatchMatch[1]);
        const body = await readJsonBody(req);
        if (typeof body.enabled !== 'boolean') {
          sendJson(req, res, 400, { error: 'Boolean "enabled" field is required.' });
          return;
        }
        const job = await setScheduledJobEnabled(orchestrator, jobId, body.enabled);
        broadcast('state_updated', { kind: 'scheduled_job_updated', jobId, enabled: job.enabled });
        sendJson(req, res, 200, { job });
        return;
      }

      // GET /api/connections
      if (req.method === 'GET' && pathname === '/api/connections') {
        const connections = getConnectionSnapshots(storage.getState());
        sendJson(req, res, 200, { connections });
        return;
      }

      // POST /api/connections/test
      if (req.method === 'POST' && pathname === '/api/connections/test') {
        const body = await readJsonBody(req);
        if (typeof body.integrationId === 'string' && body.integrationId.trim()) {
          const result = await testIntegrationHealth(
            orchestrator,
            body.integrationId.trim(),
          );
          broadcast('state_updated', {
            kind: 'connection_tested',
            integrationId: result.integration.integrationId,
            status: result.integration.status,
          });
          sendJson(req, res, 200, { result });
          return;
        }
        const results = await testAllIntegrations(orchestrator);
        broadcast('state_updated', { kind: 'connections_tested', count: results.length });
        sendJson(req, res, 200, { results });
        return;
      }

      // GET /api/policies
      if (req.method === 'GET' && pathname === '/api/policies') {
        const state = storage.getState();
        sendJson(req, res, 200, {
          autonomyLevel: state.company.autonomyLevel,
          policies: state.policyRules,
        });
        return;
      }

      // PATCH /api/policies/:category
      const policyPatchMatch = /^\/api\/policies\/([^/]+)$/.exec(pathname);
      if (req.method === 'PATCH' && policyPatchMatch) {
        const category = decodeURIComponent(policyPatchMatch[1]);
        const body = await readJsonBody(req);
        const updated = await updatePolicyRule(orchestrator, category, {
          minAutonomyLevel:
            body.minAutonomyLevel !== undefined
              ? Number(body.minAutonomyLevel)
              : undefined,
          autoApprove:
            typeof body.autoApprove === 'boolean' ? body.autoApprove : undefined,
          maxPerDay:
            body.maxPerDay !== undefined ? Number(body.maxPerDay) : undefined,
          requiresVerification:
            typeof body.requiresVerification === 'boolean'
              ? body.requiresVerification
              : undefined,
        });
        broadcast('state_updated', { kind: 'policy_updated', category });
        sendJson(req, res, 200, { policy: updated });
        return;
      }

      // GET /api/dlq
      if (req.method === 'GET' && pathname === '/api/dlq') {
        const state = storage.getState();
        sendJson(req, res, 200, {
          items: state.deadLetterQueue,
          toolExecutions: state.toolExecutions.slice(0, 100),
        });
        return;
      }

      // POST /api/dlq/:id/retry
      const dlqRetryMatch = /^\/api\/dlq\/([^/]+)\/retry$/.exec(pathname);
      if (req.method === 'POST' && dlqRetryMatch) {
        const dlqId = decodeURIComponent(dlqRetryMatch[1]);
        const outcome = await toolEngine.retryDlqItem(dlqId);
        broadcast('state_updated', { kind: 'dlq_retried', dlqId, ok: outcome.ok });
        sendJson(req, res, 200, outcome);
        return;
      }

      // POST /api/dlq/:id/discard
      const dlqDiscardMatch = /^\/api\/dlq\/([^/]+)\/discard$/.exec(pathname);
      if (req.method === 'POST' && dlqDiscardMatch) {
        const dlqId = decodeURIComponent(dlqDiscardMatch[1]);
        const body = await readJsonBody(req);
        const item = await toolEngine.discardDlqItem(
          dlqId,
          typeof body.reason === 'string' && body.reason.trim()
            ? body.reason.trim()
            : 'Discarded by Owner via Control Server',
        );
        broadcast('state_updated', { kind: 'dlq_discarded', dlqId });
        sendJson(req, res, 200, { item });
        return;
      }

      // POST /api/research
      if (req.method === 'POST' && pathname === '/api/research') {
        const body = await readJsonBody(req);
        const query = typeof body.query === 'string' ? body.query.trim() : '';
        if (!query) {
          sendJson(req, res, 400, { error: 'query is required' });
          return;
        }
        const source =
          body.source === 'tavily' ||
          body.source === 'github' ||
          body.source === 'rss'
            ? body.source
            : 'auto';
        const brief = await runLiveCitedResearch(orchestrator, query, {
          source,
          rssUrl: typeof body.rssUrl === 'string' ? body.rssUrl.trim() : undefined,
          actorId:
            typeof body.actorId === 'string' && body.actorId.trim()
              ? body.actorId.trim()
              : 'rnd-researcher',
        });
        broadcast('state_updated', { kind: 'research_fetched', ok: brief.ok });
        sendJson(req, res, 200, { brief });
        return;
      }

      // GET /api/github/issues?repo=owner/repo
      if (req.method === 'GET' && pathname === '/api/github/issues') {
        const slug = url.searchParams.get('repo') || '';
        const { owner, repo } = parseRepoSlug(slug);
        const result = await listRepoIssues(owner, repo);
        sendJson(req, res, 200, result);
        return;
      }

      // GET /api/github/runs?repo=owner/repo
      if (req.method === 'GET' && pathname === '/api/github/runs') {
        const slug = url.searchParams.get('repo') || '';
        const { owner, repo } = parseRepoSlug(slug);
        const result = await listFailedWorkflowRuns(owner, repo);
        sendJson(req, res, 200, result);
        return;
      }

      // POST /api/github/pr
      if (req.method === 'POST' && pathname === '/api/github/pr') {
        const body = await readJsonBody(req);
        const { owner, repo } = parseRepoSlug(String(body.repo || ''));
        const outcome = await createPullRequest(orchestrator, {
          owner,
          repo,
          title: String(body.title || ''),
          head: String(body.head || ''),
          base: String(body.base || 'main'),
          body: String(body.body || ''),
          actorId: typeof body.actorId === 'string' ? body.actorId : 'eng-dev',
          verificationReceipt: body.verificationReceipt ?? null,
        });
        if (outcome.ok) {
          broadcast('state_updated', { kind: 'github_pr_created', repo: `${owner}/${repo}` });
        }
        sendJson(req, res, outcome.ok ? 200 : 400, outcome);
        return;
      }

      // POST /api/ceo/discover
      if (req.method === 'POST' && pathname === '/api/ceo/discover') {
        const body = await readJsonBody(req);
        const repo =
          typeof body.repo === 'string' && body.repo.trim()
            ? body.repo.trim()
            : undefined;
        const maxAutoTasks =
          body.maxAutoTasks !== undefined ? Number(body.maxAutoTasks) : 5;
        const report = await runProactiveDiscoveryCycle(orchestrator, {
          repo,
          maxAutoTasks,
        });
        broadcast('state_updated', {
          kind: 'ceo_discovery',
          cycleId: report.cycleId,
          createdTasks: report.createdTasks.length,
        });
        sendJson(req, res, 200, { report });
        return;
      }

      // POST /api/watchdog/sweep
      if (req.method === 'POST' && pathname === '/api/watchdog/sweep') {
        const body = await readJsonBody(req);
        const stalledThresholdMs =
          body.stalledThresholdMs !== undefined
            ? Number(body.stalledThresholdMs)
            : undefined;
        const maxTaskRetries =
          body.maxTaskRetries !== undefined
            ? Number(body.maxTaskRetries)
            : undefined;
        const report = await runWatchdogSweep(orchestrator, {
          stalledThresholdMs,
          maxTaskRetries,
        });
        broadcast('state_updated', {
          kind: 'watchdog_sweep',
          sweepId: report.sweepId,
          status: report.heartbeat.status,
        });
        sendJson(req, res, 200, { report });
        return;
      }

      // GET /api/invoices
      if (req.method === 'GET' && pathname === '/api/invoices') {
        sendJson(req, res, 200, { invoices: storage.getState().invoices || [] });
        return;
      }

      // POST /api/agency/workflow
      if (req.method === 'POST' && pathname === '/api/agency/workflow') {
        const body = await readJsonBody(req);
        const report = await runAgencyWorkflow(orchestrator, {
          leadId: typeof body.leadId === 'string' ? body.leadId : undefined,
          companyName: String(body.companyName || ''),
          contactName:
            typeof body.contactName === 'string' ? body.contactName : undefined,
          notes: typeof body.notes === 'string' ? body.notes : undefined,
          score: body.score !== undefined ? Number(body.score) : undefined,
          consentGranted: Boolean(body.consentGranted),
          optedOut: Boolean(body.optedOut),
          amountInr:
            body.amountInr !== undefined ? Number(body.amountInr) : undefined,
          projectDescription:
            typeof body.projectDescription === 'string'
              ? body.projectDescription
              : undefined,
          dueDate: typeof body.dueDate === 'string' ? body.dueDate : undefined,
        });
        broadcast('state_updated', {
          kind: 'agency_workflow',
          leadId: report.lead.leadId,
          invoiceId: report.invoice.invoiceId,
        });
        sendJson(req, res, 200, { report });
        return;
      }

      // POST /api/agency/invoice
      if (req.method === 'POST' && pathname === '/api/agency/invoice') {
        const body = await readJsonBody(req);
        const result = await createInvoiceDraft(orchestrator, {
          leadId: typeof body.leadId === 'string' ? body.leadId : null,
          clientName: String(body.clientName || ''),
          amountInr: Number(body.amountInr ?? 0),
          description: String(body.description || 'Agency Consulting Milestone'),
          dueDate: typeof body.dueDate === 'string' ? body.dueDate : undefined,
        });
        broadcast('state_updated', {
          kind: 'invoice_drafted',
          invoiceId: result.invoice.invoiceId,
        });
        sendJson(req, res, 200, result);
        return;
      }

      // POST /api/media/plan
      if (req.method === 'POST' && pathname === '/api/media/plan') {
        const body = await readJsonBody(req);
        const report = await runMediaWorkflow(orchestrator, {
          topic: String(body.topic || ''),
          campaign:
            typeof body.campaign === 'string' ? body.campaign : undefined,
          runResearch: false,
        });
        broadcast('state_updated', {
          kind: 'media_plan',
          itemId: report.contentItem.itemId,
        });
        sendJson(req, res, 200, { report });
        return;
      }

      // POST /api/gmail/send
      if (req.method === 'POST' && pathname === '/api/gmail/send') {
        const body = await readJsonBody(req);
        const result = await sendAuthorizedEmail(orchestrator, {
          to: String(body.to || ''),
          subject: String(body.subject || ''),
          body: String(body.body || ''),
          actorId:
            typeof body.actorId === 'string' ? body.actorId : 'sales-director',
          contactRecord:
            body.contactRecord && typeof body.contactRecord === 'object'
              ? body.contactRecord
              : undefined,
        });
        broadcast('state_updated', {
          kind: 'gmail_send',
          status: result.status,
        });
        sendJson(req, res, result.ok ? 200 : 400, { result });
        return;
      }

      // GET /api/youtube/stats
      if (req.method === 'GET' && pathname === '/api/youtube/stats') {
        const stats = await fetchChannelStats(orchestrator);
        sendJson(req, res, 200, { stats });
        return;
      }

      sendJson(req, res, 404, { error: `Unknown endpoint: ${req.method} ${pathname}` });
    } catch (err) {
      const status = err && typeof err.statusCode === 'number' ? err.statusCode : 400;
      sendJson(req, res, status, {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const start = () =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        const addr = server.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : port;
        resolve({ host, port: boundPort, ownerToken });
      });
    });

  const stop = () =>
    new Promise((resolve) => {
      clearInterval(heartbeatTimer);
      for (const client of sseClients) {
        try {
          client.end();
        } catch {
          // ignore
        }
      }
      sseClients.clear();
      server.close(() => resolve());
    });

  return {
    server,
    host,
    port,
    ownerToken,
    start,
    stop,
    broadcast,
  };
}
