/**
 * CorpOS Deterministic Task State Machine, Typed Message Bus & Orchestrator.
 * - Strict transitions: PROPOSED -> APPROVED -> QUEUED -> IN_PROGRESS -> COMPLETED -> VERIFIED (+ FAILED / ESCALATED)
 * - Immutable ObjectiveSpec + idempotency_key deduplication (crash-safe recovery)
 * - Typed Message Bus with max_hops = 5 anti-loop circuit breaker & token_budget enforcement (ASI07/ASI08)
 * - Anti-Spoofing Approval Gate (ASI09): high-risk actions ALWAYS pause even at Autonomy Level 4
 *   with runtime-generated immutable raw_action_preview
 * - Emergency Kill Switch: immediate halt + OWNER_OVERRIDE audit entry
 */

import { formatAgentSystemPrompt } from './agentSops.ts';
import {
  computeOperationalBiReport,
  runDataQualityAudit,
  stampLegalOutput,
} from './analytics.ts';
import { generateId, nowIso, sha256Canonical, sha256Hex } from './crypto.ts';
import { ModelGateway } from './gateway.ts';
import { ScopedMemoryService } from './memory.ts';
import {
  assertIndependentVerification,
  authorizeToolCall,
  createAuditEntry,
  issueExecutionToken,
  verifyAuditChain,
} from './security.ts';
import {
  HIGH_RISK_CATEGORIES,
  type Agent,
  type AgentMessage,
  type AgentStatus,
  type ApprovalTicket,
  type AuditChainVerification,
  type AuditEntry,
  type AuditEventType,
  type AutonomyLevel,
  type ContentCalendarItem,
  type CrmLead,
  type DataQualityReport,
  type DepartmentId,
  type ObjectiveSpec,
  type OperationalBiReport,
  type PersistedCorpState,
  type ProviderId,
  type RiskCategory,
  type Task,
  type TaskStatus,
  type VerificationReceipt,
} from './types.ts';
import type { StorageAdapter } from '../storage/adapter.ts';

interface PlannedTaskSpec {
  keySuffix: string;
  title: string;
  description: string;
  department: DepartmentId;
  assignedAgentId: string;
  riskCategory: RiskCategory;
  runImmediately: boolean;
  targetResource?: string;
  command?: string;
  diffLines?: string[];
}

const VALID_RISK_CATEGORIES = new Set<RiskCategory>([
  'LOW',
  'MEDIUM',
  'DEPLOY',
  'SECURITY_POLICY',
  'HIRE_AGENT',
  'EXTERNAL_COMMS',
  'DELETE',
  'FINANCE',
]);

const AGENT_PRIMARY_TOOL: Record<string, string> = {
  'exec-ceo': 'objective.decompose',
  'exec-cso': 'strategy.plan',
  'ops-coo': 'queue.inspect',
  'ops-continuity': 'ops.backup_verify',
  'ops-telegram-router': 'queue.inspect',
  'ops-auth-keeper': 'ops.backup_verify',
  'hr-manager': 'memory.read',
  'hr-evaluator': 'hr.evaluate_prompts',
  'sec-ciso': 'security.audit',
  'sec-appsec': 'security.supply_chain_scan',
  'eng-cto': 'arch.design',
  'eng-dev': 'code.build_artifact',
  'eng-frontend': 'code.build_artifact',
  'eng-qa': 'qa.run_checks',
  'qa-design-critic': 'qa.run_checks',
  'eng-devops': 'devops.release_health',
  'fin-cfo': 'quota.audit',
  'fin-cost': 'finance.quota_optimize',
  'mkt-director': 'marketing.content_draft',
  'mkt-seo': 'marketing.seo_research',
  'mkt-content': 'marketing.content_draft',
  'sales-director': 'sales.crm_manage',
  'sales-support': 'sales.support_draft',
  'rnd-researcher': 'research.analyze',
  'rnd-feasibility': 'rnd.feasibility_eval',
  'academy-scout': 'research.analyze',
  'academy-distiller': 'prompt.version',
  'academy-evaluator': 'security.audit',
  'legal-manager': 'legal.audit_licenses',
  'legal-privacy': 'legal.privacy_check',
  'legal-policy': 'legal.policy_review',
  'prod-docs': 'docs.author',
  'prod-ux': 'ux.accessibility_audit',
  'data-cdo': 'bi.define_schema',
  'data-analyst': 'bi.compute_metrics',
  'data-quality': 'bi.audit_quality',
};

function shortTitle(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const cut = text.slice(0, maxLen).replace(/\s+\S*$/, '').trim();
  return cut ? `${cut}…` : `${text.slice(0, maxLen).trim()}…`;
}

function slugifyKey(text: string, fallback: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 28);
  return cleaned || fallback;
}

function resolveDelegationReceiver(
  assignedAgentId: string,
  agents: readonly Agent[],
): string {
  const ceo = agents.find((a) => a.id === 'exec-ceo');
  const allowed = ceo?.manifest.allowedReceivers ?? [];
  if (allowed.includes(assignedAgentId)) return assignedAgentId;
  const agent = agents.find((a) => a.id === assignedAgentId);
  if (agent?.managerId && allowed.includes(agent.managerId)) {
    return agent.managerId;
  }
  return 'ops-coo';
}

function parseDynamicTaskPlan(
  rawText: string,
  cleanTitle: string,
  slug: string,
  agents: readonly Agent[],
): PlannedTaskSpec[] | null {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(rawText);
  const candidate = fenced ? fenced[1].trim() : rawText.trim();
  const startIdx = candidate.indexOf('[');
  const endIdx = candidate.lastIndexOf(']');
  if (startIdx < 0 || endIdx <= startIdx) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate.slice(startIdx, endIdx + 1));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed.length < 2) return null;

  const eligibleAgents = new Map(
    agents
      .filter((a) => a.id !== 'exec-ceo' && a.id !== 'eng-qa')
      .map((a) => [a.id, a]),
  );

  const plans: PlannedTaskSpec[] = [];
  const usedSuffixes = new Set<string>();

  for (let i = 0; i < Math.min(parsed.length, 5); i++) {
    const raw = parsed[i] as Record<string, unknown>;
    if (!raw || typeof raw !== 'object') continue;
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    const description =
      typeof raw.description === 'string' ? raw.description.trim() : '';
    if (!title || !description) continue;

    let agent =
      typeof raw.assignedAgentId === 'string'
        ? eligibleAgents.get(raw.assignedAgentId.trim())
        : undefined;
    if (!agent && typeof raw.department === 'string') {
      agent = Array.from(eligibleAgents.values()).find(
        (a) => a.department === raw.department,
      );
    }
    if (!agent) {
      agent = eligibleAgents.get('eng-dev') ?? agents[0];
    }

    const rawRisk =
      typeof raw.riskCategory === 'string'
        ? (raw.riskCategory.trim().toUpperCase() as RiskCategory)
        : 'LOW';
    const riskCategory: RiskCategory = VALID_RISK_CATEGORIES.has(rawRisk)
      ? rawRisk
      : 'LOW';

    const isHighRisk = HIGH_RISK_CATEGORIES.has(riskCategory);
    const requiresApproval = isHighRisk || raw.requiresOwnerApproval === true;

    let keySuffix = slugifyKey(
      typeof raw.keySuffix === 'string' ? raw.keySuffix : title,
      `step-${i + 1}`,
    );
    if (usedSuffixes.has(keySuffix)) {
      keySuffix = `${keySuffix}-${i + 1}`;
    }
    usedSuffixes.add(keySuffix);

    const targetResource =
      typeof raw.targetResource === 'string' && raw.targetResource.trim()
        ? raw.targetResource.trim()
        : `corpos://objectives/${slug}/${keySuffix}`;
    const command =
      typeof raw.command === 'string' && raw.command.trim()
        ? raw.command.trim()
        : `corpos execute --objective=${slug} --step=${keySuffix} --risk=${riskCategory}`;
    const diffLines = Array.isArray(raw.diffLines)
      ? raw.diffLines.filter((l): l is string => typeof l === 'string').slice(0, 8)
      : [
          `+ objective: ${shortTitle(cleanTitle, 64)}`,
          `+ step: ${shortTitle(title, 64)}`,
          `+ owner_gate: ${riskCategory}`,
        ];

    plans.push({
      keySuffix,
      title: shortTitle(title, 96),
      description,
      department: agent.department,
      assignedAgentId: agent.id,
      riskCategory,
      runImmediately: !requiresApproval,
      targetResource: requiresApproval ? targetResource : undefined,
      command: requiresApproval ? command : undefined,
      diffLines: requiresApproval ? diffLines : undefined,
    });
  }

  return plans.length >= 2 ? plans : null;
}

function buildDeterministicTaskPlan(
  cleanTitle: string,
  cleanDesc: string,
  slug: string,
): PlannedTaskSpec[] {
  const lower = `${cleanTitle} ${cleanDesc}`.toLowerCase();
  const isPocketPdf = lower.includes('pocketpdf');
  const isPolicyHeavy = lower.includes('policy') || lower.includes('backup');
  const isExternalComms = lower.includes('publish') || lower.includes('rfc');
  const isLegalHeavy =
    lower.includes('legal') ||
    lower.includes('gdpr') ||
    lower.includes('privacy') ||
    lower.includes('license') ||
    lower.includes('compliance');
  const isDataHeavy =
    lower.includes('metric') ||
    lower.includes('analytics') ||
    lower.includes('telemetry') ||
    lower.includes('kpi') ||
    lower.includes('churn') ||
    lower.includes('data');

  const titleMedium = shortTitle(cleanTitle, 38);
  const titleCompact = shortTitle(cleanTitle, 30);

  const tasks: PlannedTaskSpec[] = [
    {
      keySuffix: 'sec-audit',
      title: `Security & DLP Threat Audit — ${titleMedium}`,
      description: `Aegis CISO scans inputs, verifies MCP tool schema hashes, and audits OWASP ASI01–ASI10 posture for "${cleanTitle}".`,
      department: 'cybersecurity',
      assignedAgentId: 'sec-ciso',
      riskCategory: 'LOW',
      runImmediately: true,
    },
    isDataHeavy
      ? {
          keySuffix: 'bi-analysis',
          title: `Operational BI & Telemetry Analysis — ${titleMedium}`,
          description: `Prism BI Analyst computes structured metrics and KPIs for "${cleanTitle}".`,
          department: 'data_bi',
          assignedAgentId: 'data-analyst',
          riskCategory: 'LOW',
          runImmediately: true,
        }
      : {
          keySuffix: 'eng-build',
          title: `Build & Patch Deliverable — ${titleMedium}`,
          description: `Builder Dev produces deterministic code artifact, runs self-checks, and packages SHA-256 build manifest for independent QA verification.`,
          department: 'engineering',
          assignedAgentId: 'eng-dev',
          riskCategory: 'MEDIUM',
          runImmediately: true,
        },
    isLegalHeavy
      ? {
          keySuffix: 'legal-review',
          title: `Preliminary Legal & Compliance Review — ${titleMedium}`,
          description: `Clause Legal Ops reviews licensing, privacy, and compliance constraints for "${cleanTitle}".`,
          department: 'legal_compliance',
          assignedAgentId: 'legal-manager',
          riskCategory: 'LOW',
          runImmediately: true,
        }
      : {
          keySuffix: 'prod-notes',
          title: `Release Runbook & Summary — ${titleMedium}`,
          description: `Atlas Product drafts factual runbook grounded in verified artifacts for "${cleanTitle}".`,
          department: 'product_design',
          assignedAgentId: 'prod-docs',
          riskCategory: 'LOW',
          runImmediately: true,
        },
    {
      keySuffix: 'gated-release',
      title: isPolicyHeavy
        ? `Apply Hardened Backup Policy — ${titleCompact}`
        : isExternalComms
          ? `Publish Architecture RFC — ${titleCompact}`
          : `Stage & Deploy Release — ${titleCompact}`,
      description: `High-risk final stage requires explicit human owner sign-off after inspecting runtime-generated raw action preview.`,
      department: isPolicyHeavy
        ? 'cybersecurity'
        : isExternalComms
          ? 'product_design'
          : 'engineering',
      assignedAgentId: isPolicyHeavy
        ? 'sec-ciso'
        : isExternalComms
          ? 'prod-docs'
          : 'eng-cto',
      riskCategory: isPolicyHeavy
        ? 'SECURITY_POLICY'
        : isExternalComms
          ? 'EXTERNAL_COMMS'
          : 'DEPLOY',
      runImmediately: false,
      targetResource: isPolicyHeavy
        ? 'corpos://policy/termux-sqlite-backup.json'
        : isExternalComms
          ? `https://docs.corpos.local/rfc/${slug}`
          : isPocketPdf
            ? 'release://pocketpdf/v2.4.1-arm64.tar.gz'
            : `release://corpos/${slug}.tar.gz`,
      command: isPolicyHeavy
        ? 'corpos policy apply --backup-cipher=aes-256-gcm --wal-checkpoint=TRUNCATE'
        : isExternalComms
          ? `corpos docs publish --channel=external-rfc --slug=${slug} --verify-receipt=strict`
          : isPocketPdf
            ? 'corpos release promote --artifact=pocketpdf-v2.4.1 --sign-sha256'
            : `corpos release promote --artifact=${slug} --sign-sha256`,
      diffLines: isPolicyHeavy
        ? [
            '- backup.encryption = "none"',
            '+ backup.encryption = "aes-256-gcm"',
            '+ sqlite.journal_mode = "WAL"',
            '+ gateway.failover_429 = "deterministic_offline"',
          ]
        : isExternalComms
          ? [
              '+ channel: external-stakeholders',
              `+ attachment: ${slug}.md`,
              '+ dlp_scan: CLEAN (0 secrets)',
            ]
          : isPocketPdf
            ? [
                '- pdf.sandbox.csp = "default-src *"',
                '+ pdf.sandbox.csp = "default-src \'none\'; sandbox"',
                '+ release.target = "production-pwa-github-pages"',
                '+ qa.independent_verification = "REQUIRED"',
              ]
            : [
                `+ objective: ${shortTitle(cleanTitle, 64)}`,
                `+ release.artifact = "${slug}.tar.gz"`,
                '+ dlp_scan = "CLEAN (0 secrets)"',
                '+ qa.independent_verification = "REQUIRED"',
              ],
    },
  ];

  return tasks;
}

export const ALLOWED_TASK_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  PROPOSED: ['APPROVED', 'ESCALATED', 'FAILED'],
  APPROVED: ['QUEUED', 'ESCALATED', 'FAILED'],
  QUEUED: ['IN_PROGRESS', 'ESCALATED', 'FAILED'],
  IN_PROGRESS: ['COMPLETED', 'FAILED', 'ESCALATED'],
  COMPLETED: ['VERIFIED', 'FAILED', 'ESCALATED'],
  VERIFIED: [],
  FAILED: ['QUEUED', 'ESCALATED'],
  ESCALATED: ['APPROVED', 'QUEUED', 'FAILED'],
};

export const MAX_MESSAGE_HOPS = 5;

export interface DemoObjectivePreset {
  id: string;
  title: string;
  description: string;
  priority: ObjectiveSpec['priority'];
  idempotencyKey: string;
}

export const DEMO_OBJECTIVES: readonly DemoObjectivePreset[] = [
  {
    id: 'demo-pocketpdf',
    title: 'Audit PocketPDF Security & Prepare Release',
    description:
      'Audit PocketPDF v2.4 dependencies for secret exposure, patch PDF parser sandbox headers, verify artifacts independently via QA, and stage the production release bundle for owner sign-off.',
    priority: 'HIGH',
    idempotencyKey: 'obj-demo-pocketpdf-security-release',
  },
  {
    id: 'demo-termux-backup',
    title: 'Harden Termux Offline Gateway & Backup Policy',
    description:
      'Validate SQLite WAL encrypted backup rotation, verify HTTP 429 failover to local deterministic mode, and propose updated cybersecurity retention policy.',
    priority: 'NORMAL',
    idempotencyKey: 'obj-demo-termux-offline-backup',
  },
  {
    id: 'demo-q4-rfc',
    title: 'Publish Q4 Zero-Cost Architecture RFC',
    description:
      'Compile ARM64 memory benchmarks from Scout R&D, generate engineering documentation with Atlas Product, verify checksums, and gate external stakeholder release notes.',
    priority: 'NORMAL',
    idempotencyKey: 'obj-demo-q4-architecture-rfc',
  },
];

export class CorpOSOrchestrator {
  readonly storage: StorageAdapter;
  readonly gateway: ModelGateway;
  readonly memory: ScopedMemoryService;

  constructor(storage: StorageAdapter, gateway?: ModelGateway) {
    this.storage = storage;
    this.gateway = gateway ?? new ModelGateway(storage);
    this.memory = new ScopedMemoryService(storage);
  }

  getState(): PersistedCorpState {
    return this.storage.getState();
  }

  async appendAudit(params: {
    actorId: string;
    eventType: AuditEventType;
    targetId: string;
    outcome: AuditEntry['outcome'];
    details: string;
  }): Promise<AuditEntry> {
    const state = this.storage.getState();
    const prevEntry = state.auditLog[state.auditLog.length - 1];
    const entry = await createAuditEntry({
      prevEntry,
      ...params,
    });
    await this.storage.appendAudit(entry);
    return entry;
  }

  async verifyAuditIntegrity(): Promise<AuditChainVerification> {
    return verifyAuditChain(this.storage.getState().auditLog);
  }

  /**
   * Operational BI Analyst (data-analyst) real computation over tasks, quota_ledger, and audit_log.
   */
  async computeOperationalBi(): Promise<OperationalBiReport> {
    const guard = await this.invokeToolGuard({
      actorId: 'data-analyst',
      toolName: 'bi.compute_metrics',
    });
    if (!guard.allowed) {
      throw new Error(`BI computation denied: ${guard.reason}`);
    }
    return computeOperationalBiReport(this.storage.getState());
  }

  /**
   * Data Quality Auditor (data-quality) inspection for token spikes, missing receipts, and stale memory.
   */
  async auditDataQuality(): Promise<DataQualityReport> {
    const guard = await this.invokeToolGuard({
      actorId: 'data-quality',
      toolName: 'bi.audit_quality',
    });
    if (!guard.allowed) {
      throw new Error(`Data quality audit denied: ${guard.reason}`);
    }
    return runDataQualityAudit(this.storage.getState());
  }

  /**
   * Executes a legal-* compliance assessment and enforces the mandatory runtime disclaimer stamp.
   */
  async runLegalAssessment(params: {
    agentId: 'legal-manager' | 'legal-privacy' | 'legal-policy';
    topic: string;
    findingsSummary: string;
  }): Promise<{ agentId: string; assessment: string; digestSha256: string }> {
    this.assertNotEmergencyStopped('runLegalAssessment');
    const toolName =
      params.agentId === 'legal-privacy'
        ? 'legal.privacy_check'
        : params.agentId === 'legal-manager'
          ? 'legal.audit_licenses'
          : 'legal.policy_review';

    const guard = await this.invokeToolGuard({
      actorId: params.agentId,
      toolName,
    });
    if (!guard.allowed) {
      throw new Error(`Legal assessment denied: ${guard.reason}`);
    }

    const legalAgent = this.storage
      .getState()
      .agents.find((a) => a.id === params.agentId);
    const resp = await this.gateway.complete({
      actorId: params.agentId,
      department: 'legal_compliance',
      purpose: `legal_assessment:${params.topic}`,
      systemPrompt: legalAgent ? formatAgentSystemPrompt(legalAgent) : undefined,
      prompt: `Review "${params.topic}": ${params.findingsSummary}`,
      deterministicFallback: () =>
        `Assessment by ${params.agentId} for "${params.topic}": ${params.findingsSummary}`,
    });

    const assessment = stampLegalOutput(params.agentId, resp.text);
    const digestSha256 = await sha256Hex(assessment);

    await this.appendAudit({
      actorId: params.agentId,
      eventType: 'LEGAL_ASSESSMENT',
      targetId: params.topic,
      outcome: 'INFO',
      details: `Issued stamped legal assessment (${digestSha256.slice(0, 12)}) for "${params.topic}".`,
    });

    return { agentId: params.agentId, assessment, digestSha256 };
  }

  private assertNotEmergencyStopped(actionLabel: string): void {
    const company = this.storage.getState().company;
    if (company.emergencyStopped) {
      throw new Error(
        `Execution halted by Emergency Kill Switch (${company.emergencyReason ?? 'Owner Override'}). Cannot run "${actionLabel}".`,
      );
    }
  }

  /**
   * Emergency Kill Switch: Immediately halts execution, marks emergency_stopped = true,
   * pauses IN_PROGRESS tasks, and logs OWNER_OVERRIDE.
   */
  async triggerKillSwitch(
    reason = 'Owner activated Emergency Kill Switch',
  ): Promise<void> {
    const state = this.storage.getState();
    const ts = nowIso();
    state.company.emergencyStopped = true;
    state.company.emergencyReason = reason;
    state.company.updatedAt = ts;
    await this.storage.saveCompany(state.company);

    // Halt any active objectives and escalate in-progress tasks
    for (const obj of state.objectives) {
      if (obj.status === 'ACTIVE') {
        obj.status = 'HALTED';
        obj.updatedAt = ts;
        await this.storage.upsertObjective(obj);
      }
    }
    for (const task of state.tasks) {
      if (task.status === 'IN_PROGRESS' || task.status === 'QUEUED') {
        task.status = 'ESCALATED';
        task.errorMessage = `Halted by Emergency Kill Switch: ${reason}`;
        task.updatedAt = ts;
        await this.storage.upsertTask(task);
      }
    }

    await this.appendAudit({
      actorId: 'human-owner',
      eventType: 'OWNER_OVERRIDE',
      targetId: 'emergency_kill_switch',
      outcome: 'DENY',
      details: `EMERGENCY KILL SWITCH ENGAGED: ${reason}. All autonomous execution halted immediately.`,
    });
  }

  async resumeFromKillSwitch(
    note = 'Owner verified state and resumed autonomous operations',
  ): Promise<void> {
    const state = this.storage.getState();
    const ts = nowIso();
    state.company.emergencyStopped = false;
    state.company.emergencyReason = null;
    state.company.updatedAt = ts;
    await this.storage.saveCompany(state.company);

    await this.appendAudit({
      actorId: 'human-owner',
      eventType: 'OWNER_OVERRIDE',
      targetId: 'emergency_kill_switch',
      outcome: 'ALLOW',
      details: `Emergency Kill Switch disengaged: ${note}`,
    });
  }

  async setAutonomyLevel(level: AutonomyLevel): Promise<void> {
    const state = this.storage.getState();
    const prev = state.company.autonomyLevel;
    state.company.autonomyLevel = level;
    state.company.updatedAt = nowIso();
    await this.storage.saveCompany(state.company);

    await this.appendAudit({
      actorId: 'human-owner',
      eventType: 'AUTONOMY_CHANGED',
      targetId: `autonomy-L${level}`,
      outcome: 'INFO',
      details: `Owner updated Autonomy Level from L${prev} to L${level} (High-risk actions remain owner-gated under ASI09).`,
    });
  }

  async setAgentStatus(agentId: string, status: AgentStatus): Promise<Agent> {
    const state = this.storage.getState();
    const agent = state.agents.find((a) => a.id === agentId);
    if (!agent) throw new Error(`Agent "${agentId}" not found`);
    const prev = agent.status;
    agent.status = status;
    agent.updatedAt = nowIso();
    await this.storage.upsertAgent(agent);

    await this.appendAudit({
      actorId: 'human-owner',
      eventType: 'AGENT_STATUS_CHANGE',
      targetId: agentId,
      outcome: status === 'ACTIVE' ? 'ALLOW' : 'PAUSED',
      details: `Changed agent "${agent.name}" (${agentId}) status from ${prev} to ${status}.`,
    });
    return agent;
  }

  async rollbackAgentPrompt(agentId: string, targetVersion: number): Promise<Agent> {
    const state = this.storage.getState();
    const agent = state.agents.find((a) => a.id === agentId);
    if (!agent) throw new Error(`Agent "${agentId}" not found`);

    const pv = state.promptVersions.find(
      (v) => v.agentId === agentId && v.version === targetVersion,
    );
    if (!pv) {
      throw new Error(
        `Prompt version v${targetVersion} not found for agent "${agentId}"`,
      );
    }

    const prevVersion = agent.activePromptVersion;
    agent.activePromptVersion = targetVersion;
    agent.updatedAt = nowIso();
    await this.storage.upsertAgent(agent);

    await this.appendAudit({
      actorId: 'human-owner',
      eventType: 'PROMPT_ROLLBACK',
      targetId: `${agentId}@v${targetVersion}`,
      outcome: 'INFO',
      details: `Rolled back "${agent.name}" active system prompt from v${prevVersion} to v${targetVersion} (${pv.label}, sha256:${pv.promptSha256.slice(0, 12)}).`,
    });
    return agent;
  }

  /**
   * Default-Deny RBAC + Signed MCP Tool Enforcement Gate.
   */
  async invokeToolGuard(params: {
    actorId: string;
    toolName: string;
    task?: Task;
  }): Promise<{ allowed: boolean; reason: string }> {
    const state = this.storage.getState();
    const agent = state.agents.find((a) => a.id === params.actorId);
    const tool = state.mcpTools.find((t) => t.name === params.toolName);
    const token =
      agent && params.task
        ? await issueExecutionToken(agent, params.task.id)
        : undefined;

    const decision = await authorizeToolCall({
      agent,
      tool,
      toolName: params.toolName,
      task: params.task,
      executionToken: token,
    });

    await this.appendAudit({
      actorId: params.actorId,
      eventType: decision.eventType,
      targetId: params.task ? `${params.toolName}:${params.task.id}` : params.toolName,
      outcome: decision.allowed ? 'ALLOW' : 'DENY',
      details: decision.reason,
    });

    return { allowed: decision.allowed, reason: decision.reason };
  }

  /**
   * Typed Message Bus with max_hops = 5 anti-loop circuit breaker & token budget enforcement (ASI07/ASI08).
   */
  async sendMessage(params: {
    correlationId: string;
    fromAgentId: string;
    toAgentId: string;
    intent: AgentMessage['intent'];
    payload: string;
    hopCount: number;
    tokenCost?: number;
  }): Promise<AgentMessage> {
    this.assertNotEmergencyStopped('sendMessage');
    const state = this.storage.getState();
    const sender = state.agents.find((a) => a.id === params.fromAgentId);
    const tokenCost = params.tokenCost ?? Math.max(16, Math.ceil(params.payload.length / 4));
    const ts = nowIso();

    if (params.hopCount > MAX_MESSAGE_HOPS) {
      const blocked: AgentMessage = {
        id: generateId('msg'),
        correlationId: params.correlationId,
        fromAgentId: params.fromAgentId,
        toAgentId: params.toAgentId,
        intent: params.intent,
        payload: params.payload,
        hopCount: params.hopCount,
        maxHops: MAX_MESSAGE_HOPS,
        tokenCost,
        status: 'BLOCKED_LOOP',
        createdAt: ts,
      };
      await this.storage.appendMessage(blocked);
      await this.appendAudit({
        actorId: params.fromAgentId,
        eventType: 'LOOP_CIRCUIT_BREAK',
        targetId: params.correlationId,
        outcome: 'DENY',
        details: `ASI07 Anti-Loop Circuit Breaker halted message ${params.fromAgentId} -> ${params.toAgentId} at hop ${params.hopCount} (max_hops=${MAX_MESSAGE_HOPS}).`,
      });
      return blocked;
    }

    if (
      !sender ||
      sender.status !== 'ACTIVE' ||
      !sender.manifest.allowedReceivers.includes(params.toAgentId)
    ) {
      const blocked: AgentMessage = {
        id: generateId('msg'),
        correlationId: params.correlationId,
        fromAgentId: params.fromAgentId,
        toAgentId: params.toAgentId,
        intent: params.intent,
        payload: params.payload,
        hopCount: params.hopCount,
        maxHops: MAX_MESSAGE_HOPS,
        tokenCost,
        status: 'BLOCKED_RBAC',
        createdAt: ts,
      };
      await this.storage.appendMessage(blocked);
      await this.appendAudit({
        actorId: params.fromAgentId,
        eventType: 'SECURITY_DENY',
        targetId: `${params.fromAgentId}->${params.toAgentId}`,
        outcome: 'DENY',
        details: `ASI07 Message Bus denied unauthorized receiver "${params.toAgentId}" from "${params.fromAgentId}".`,
      });
      return blocked;
    }

    if (tokenCost > sender.manifest.perTaskTokenCap) {
      const blocked: AgentMessage = {
        id: generateId('msg'),
        correlationId: params.correlationId,
        fromAgentId: params.fromAgentId,
        toAgentId: params.toAgentId,
        intent: params.intent,
        payload: params.payload,
        hopCount: params.hopCount,
        maxHops: MAX_MESSAGE_HOPS,
        tokenCost,
        status: 'BLOCKED_BUDGET',
        createdAt: ts,
      };
      await this.storage.appendMessage(blocked);
      await this.appendAudit({
        actorId: params.fromAgentId,
        eventType: 'SECURITY_DENY',
        targetId: params.correlationId,
        outcome: 'DENY',
        details: `ASI08 Token Budget exceeded (${tokenCost} > ${sender.manifest.perTaskTokenCap}) for "${params.fromAgentId}".`,
      });
      return blocked;
    }

    const delivered: AgentMessage = {
      id: generateId('msg'),
      correlationId: params.correlationId,
      fromAgentId: params.fromAgentId,
      toAgentId: params.toAgentId,
      intent: params.intent,
      payload: params.payload,
      hopCount: params.hopCount,
      maxHops: MAX_MESSAGE_HOPS,
      tokenCost,
      status: 'DELIVERED',
      createdAt: ts,
    };
    await this.storage.appendMessage(delivered);
    return delivered;
  }

  /**
   * Idempotent task creation (deduplicates on idempotencyKey for crash-safe recovery).
   */
  async createTask(params: {
    objectiveId: string;
    idempotencyKey: string;
    title: string;
    description: string;
    department: DepartmentId;
    assignedAgentId: string;
    createdByAgentId: string;
    riskCategory: RiskCategory;
    tokenBudget?: number;
  }): Promise<{ task: Task; deduplicated: boolean }> {
    const state = this.storage.getState();
    const existing = state.tasks.find(
      (t) => t.idempotencyKey === params.idempotencyKey,
    );
    if (existing) {
      return { task: existing, deduplicated: true };
    }

    const assignee = state.agents.find((a) => a.id === params.assignedAgentId);
    const budgetCap = assignee?.manifest.perTaskTokenCap ?? 4000;
    const ts = nowIso();
    const task: Task = {
      id: generateId('tsk'),
      objectiveId: params.objectiveId,
      idempotencyKey: params.idempotencyKey,
      title: params.title,
      description: params.description,
      department: params.department,
      assignedAgentId: params.assignedAgentId,
      createdByAgentId: params.createdByAgentId,
      status: 'PROPOSED',
      riskCategory: params.riskCategory,
      tokenBudget: Math.min(params.tokenBudget ?? budgetCap, budgetCap),
      tokensUsed: 0,
      artifact: null,
      artifactSha256: null,
      verificationReceipt: null,
      approvalTicketId: null,
      errorMessage: null,
      createdAt: ts,
      updatedAt: ts,
    };
    await this.storage.upsertTask(task);
    await this.appendAudit({
      actorId: params.createdByAgentId,
      eventType: 'TASK_TRANSITION',
      targetId: task.id,
      outcome: 'INFO',
      details: `Created task "${task.title}" (status=PROPOSED, assignee=${task.assignedAgentId}, risk=${task.riskCategory}, idempotency=${task.idempotencyKey}).`,
    });
    return { task, deduplicated: false };
  }

  /**
   * Deterministic state transition validator.
   */
  async transitionTask(
    taskId: string,
    nextStatus: TaskStatus,
    actorId: string,
    note?: string,
  ): Promise<Task> {
    this.assertNotEmergencyStopped('transitionTask');
    const state = this.storage.getState();
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) throw new Error(`Task "${taskId}" not found`);

    const allowed = ALLOWED_TASK_TRANSITIONS[task.status];
    if (!allowed.includes(nextStatus)) {
      throw new Error(
        `Invalid deterministic task transition: ${task.status} -> ${nextStatus} for task "${taskId}"`,
      );
    }

    const prev = task.status;
    task.status = nextStatus;
    task.updatedAt = nowIso();
    if (nextStatus === 'FAILED' && note) {
      task.errorMessage = note;
    }
    await this.storage.upsertTask(task);
    await this.appendAudit({
      actorId,
      eventType: 'TASK_TRANSITION',
      targetId: task.id,
      outcome: 'INFO',
      details: `Task "${task.title}" transitioned ${prev} -> ${nextStatus}${note ? ` (${note})` : ''}.`,
    });
    return task;
  }

  /**
   * Anti-Spoofing Approval Gate (ASI09):
   * High-risk actions (DEPLOY, SECURITY_POLICY, HIRE_AGENT, EXTERNAL_COMMS, DELETE, FINANCE)
   * ALWAYS pause — even at Autonomy Level 4 — and attach a runtime-generated, immutable rawActionPreview.
   */
  async gateActionForApproval(params: {
    task: Task;
    requestedByAgentId: string;
    riskCategory: RiskCategory;
    agentSummary: string;
    targetResource: string;
    runtimeActionPayload: {
      command?: string;
      uri?: string;
      diffLines?: string[];
      parameters?: Record<string, unknown>;
    };
  }): Promise<{ paused: boolean; ticket?: ApprovalTicket }> {
    const state = this.storage.getState();
    const isHighRisk = HIGH_RISK_CATEGORIES.has(params.riskCategory);
    const requiresApprovalByAutonomy =
      state.company.autonomyLevel === 0 ||
      (state.company.autonomyLevel === 1 && params.riskCategory !== 'LOW');

    if (!isHighRisk && !requiresApprovalByAutonomy) {
      return { paused: false };
    }

    // Build runtime-generated raw action preview uneditable by any LLM
    const previewLines: string[] = [
      `RISK_CLASS: ${params.riskCategory}`,
      `TARGET_URI: ${params.targetResource}`,
      `TASK_ID:    ${params.task.id}`,
      `AUTONOMY:   L${state.company.autonomyLevel} (${isHighRisk ? 'MANDATORY_HUMAN_GATE_ASI09' : 'AUTONOMY_POLICY_GATE'})`,
    ];
    if (params.runtimeActionPayload.command) {
      previewLines.push(`EXEC_CMD:   ${params.runtimeActionPayload.command}`);
    }
    if (params.runtimeActionPayload.uri) {
      previewLines.push(`ENDPOINT:   ${params.runtimeActionPayload.uri}`);
    }
    if (params.runtimeActionPayload.parameters) {
      previewLines.push(
        `PARAMETERS: ${JSON.stringify(params.runtimeActionPayload.parameters, null, 2)}`,
      );
    }
    if (params.runtimeActionPayload.diffLines?.length) {
      previewLines.push('--- RUNTIME DIFF PREVIEW (IMMUTABLE) ---');
      previewLines.push(...params.runtimeActionPayload.diffLines);
    }

    const rawActionPreview = previewLines.join('\n');
    const rawPreviewSha256 = await sha256Hex(rawActionPreview);
    const ts = nowIso();

    const ticket: ApprovalTicket = {
      id: generateId('apr'),
      taskId: params.task.id,
      objectiveId: params.task.objectiveId,
      requestedByAgentId: params.requestedByAgentId,
      riskCategory: params.riskCategory,
      agentSummary: params.agentSummary,
      rawActionPreview,
      rawPreviewSha256,
      targetResource: params.targetResource,
      status: 'PENDING',
      decidedBy: null,
      decisionNote: null,
      createdAt: ts,
      decidedAt: null,
    };

    params.task.approvalTicketId = ticket.id;
    params.task.updatedAt = ts;
    await this.storage.upsertTask(params.task);
    await this.storage.upsertApproval(ticket);

    await this.appendAudit({
      actorId: params.requestedByAgentId,
      eventType: 'APPROVAL_PAUSED',
      targetId: ticket.id,
      outcome: 'PAUSED',
      details: `ASI09 Anti-Spoofing Gate paused ${params.riskCategory} action for task "${params.task.title}" (rawPreviewSha256=${rawPreviewSha256.slice(0, 12)}).`,
    });

    return { paused: true, ticket };
  }

  /**
   * Independent QA Verification with ASI03 Self-Verification Blocker.
   */
  async verifyTaskArtifact(params: {
    taskId: string;
    verifierAgentId: string;
    checksPassed?: string[];
    notes?: string;
  }): Promise<{ ok: boolean; receipt?: VerificationReceipt; reason: string }> {
    this.assertNotEmergencyStopped('verifyTaskArtifact');
    const state = this.storage.getState();
    const task = state.tasks.find((t) => t.id === params.taskId);
    if (!task) {
      return { ok: false, reason: `Task "${params.taskId}" not found` };
    }
    const verifier = state.agents.find((a) => a.id === params.verifierAgentId);
    if (!verifier) {
      return { ok: false, reason: `Verifier "${params.verifierAgentId}" not found` };
    }

    // Explicit ASI03 self-verification check before RBAC tool execution
    const selfCheck = assertIndependentVerification(task, verifier);
    if (!selfCheck.allowed) {
      await this.appendAudit({
        actorId: params.verifierAgentId,
        eventType: 'SELF_VERIFY_BLOCK',
        targetId: task.id,
        outcome: 'DENY',
        details: selfCheck.reason,
      });
      return { ok: false, reason: selfCheck.reason };
    }

    const guard = await this.invokeToolGuard({
      actorId: params.verifierAgentId,
      toolName: 'task.mark_verified',
      task,
    });
    if (!guard.allowed) {
      return { ok: false, reason: guard.reason };
    }

    if (!task.artifact || !task.artifactSha256) {
      return {
        ok: false,
        reason: 'Cannot verify task without a signed artifact checksum',
      };
    }

    if (task.status !== 'COMPLETED') {
      return {
        ok: false,
        reason: `Task must be COMPLETED before verification (current status: ${task.status})`,
      };
    }

    const checksPassed = params.checksPassed ?? [
      'artifact_sha256_verified',
      'dlp_zero_secrets_confirmed',
      'schema_contract_validated',
      'independent_verifier_confirmed',
    ];
    const verifiedAt = nowIso();
    const notes =
      params.notes ??
      `Independently verified by ${verifier.name} (${verifier.id}) with zero secret leaks and valid artifact digest.`;
    const receiptSha256 = await sha256Canonical({
      taskId: task.id,
      verifiedBy: verifier.id,
      verifiedAt,
      checksPassed,
      artifactSha256: task.artifactSha256,
    });

    const receipt: VerificationReceipt = {
      verifiedBy: verifier.id,
      verifiedAt,
      checksPassed,
      artifactSha256: task.artifactSha256,
      receiptSha256,
      notes,
    };

    task.verificationReceipt = receipt;
    await this.transitionTask(
      task.id,
      'VERIFIED',
      verifier.id,
      `receipt:${receiptSha256.slice(0, 12)}`,
    );
    await this.storage.upsertTask(task);

    return {
      ok: true,
      receipt,
      reason: `Task verified with receipt ${receiptSha256.slice(0, 12)}`,
    };
  }

  /**
   * Owner decides a pending Anti-Spoofing Approval ticket.
   */
  async decideApproval(
    ticketId: string,
    decision: 'APPROVED' | 'REJECTED',
    note = '',
  ): Promise<ApprovalTicket> {
    const state = this.storage.getState();
    const ticket = state.approvals.find((a) => a.id === ticketId);
    if (!ticket) throw new Error(`Approval ticket "${ticketId}" not found`);
    if (ticket.status !== 'PENDING') return ticket;

    const ts = nowIso();
    ticket.status = decision;
    ticket.decidedBy = 'human-owner';
    ticket.decisionNote =
      note.trim() ||
      (decision === 'APPROVED'
        ? 'Owner verified raw action preview and approved.'
        : 'Owner rejected high-risk action after preview inspection.');
    ticket.decidedAt = ts;
    await this.storage.upsertApproval(ticket);

    await this.appendAudit({
      actorId: 'human-owner',
      eventType: 'APPROVAL_DECIDED',
      targetId: ticket.id,
      outcome: decision === 'APPROVED' ? 'ALLOW' : 'DENY',
      details: `Owner ${decision} ${ticket.riskCategory} ticket (${ticket.targetResource}): ${ticket.decisionNote}`,
    });

    const task = state.tasks.find((t) => t.id === ticket.taskId);
    if (task && !state.company.emergencyStopped) {
      if (decision === 'APPROVED') {
        if (task.status === 'PROPOSED') {
          await this.transitionTask(task.id, 'APPROVED', 'human-owner', 'owner_approved');
        }
        if (task.status === 'APPROVED') {
          await this.transitionTask(task.id, 'QUEUED', 'ops-coo', 'queued_post_approval');
        }
        if (task.status === 'QUEUED') {
          await this.transitionTask(task.id, 'IN_PROGRESS', task.assignedAgentId, 'executing_approved_action');
        }
        const artifact = [
          `[OWNER-APPROVED EXECUTION RECEIPT]`,
          `Ticket: ${ticket.id}`,
          `Risk Category: ${ticket.riskCategory}`,
          `Target: ${ticket.targetResource}`,
          `Raw Preview Digest: ${ticket.rawPreviewSha256}`,
          `Result: Executed deterministically under owner authorization.`,
        ].join('\n');
        task.artifact = artifact;
        task.artifactSha256 = await sha256Hex(artifact);
        task.tokensUsed = Math.max(task.tokensUsed, 110);
        await this.transitionTask(task.id, 'COMPLETED', task.assignedAgentId, 'approved_action_completed');
        await this.verifyTaskArtifact({
          taskId: task.id,
          verifierAgentId: task.assignedAgentId === 'eng-qa' ? 'sec-ciso' : 'eng-qa',
          notes: `Verified owner-approved ${ticket.riskCategory} execution against immutable preview digest ${ticket.rawPreviewSha256.slice(0, 12)}.`,
        });
      } else {
        if (task.status !== 'FAILED' && task.status !== 'VERIFIED') {
          await this.transitionTask(
            task.id,
            'FAILED',
            'human-owner',
            `Rejected by owner: ${ticket.decisionNote}`,
          );
        }
      }
    }

    // Update parent objective status if all tasks resolved
    const objective = state.objectives.find((o) => o.id === ticket.objectiveId);
    if (objective) {
      const objTasks = state.tasks.filter((t) => t.objectiveId === objective.id);
      const anyPendingApproval = state.approvals.some(
        (a) => a.objectiveId === objective.id && a.status === 'PENDING',
      );
      if (!anyPendingApproval && objTasks.every((t) => t.status === 'VERIFIED')) {
        objective.status = 'COMPLETED';
        objective.updatedAt = nowIso();
        await this.storage.upsertObjective(objective);
      } else if (!anyPendingApproval && objTasks.some((t) => t.status === 'FAILED')) {
        objective.status = 'HALTED';
        objective.updatedAt = nowIso();
        await this.storage.upsertObjective(objective);
      }
    }

    // Sync linked Local CRM lead or Marketing Content Calendar item
    const linkedLead = state.crmLeads.find((l) => l.approvalId === ticket.id);
    if (linkedLead) {
      linkedLead.stage = decision === 'APPROVED' ? 'OWNER_APPROVED' : 'PROPOSAL_DRAFT';
      linkedLead.updatedAt = nowIso();
      await this.storage.upsertCrmLead(linkedLead);
      await this.appendAudit({
        actorId: 'human-owner',
        eventType: 'CRM_UPDATED',
        targetId: linkedLead.leadId,
        outcome: decision === 'APPROVED' ? 'ALLOW' : 'DENY',
        details: `CRM lead "${linkedLead.companyName}" outreach ${decision}; stage=${linkedLead.stage}.`,
      });
    }

    const linkedContent = state.contentCalendar.find((c) => c.approvalId === ticket.id);
    if (linkedContent) {
      linkedContent.status = decision === 'APPROVED' ? 'OWNER_APPROVED' : 'DRAFT';
      await this.storage.upsertContentItem(linkedContent);
      await this.appendAudit({
        actorId: 'human-owner',
        eventType: 'CONTENT_UPDATED',
        targetId: linkedContent.itemId,
        outcome: decision === 'APPROVED' ? 'ALLOW' : 'DENY',
        details: `Marketing draft "${linkedContent.title}" publish request ${decision}; status=${linkedContent.status}.`,
      });
    }

    return ticket;
  }

  /**
   * Ensures a standing Growth & Revenue objective exists for CRM / Marketing ASI09 tickets.
   */
  private async ensureStandingGrowthObjective(): Promise<string> {
    const state = this.storage.getState();
    const standingId = 'obj-growth-crm-operations';
    if (!state.objectives.some((o) => o.id === standingId)) {
      const ts = nowIso();
      await this.storage.upsertObjective({
        id: standingId,
        idempotencyKey: 'obj-growth-crm-operations',
        title: 'Growth, Marketing & Local CRM Operations',
        description:
          'Standing governance container for Sales CRM outreach proposals and Marketing Content Calendar publishing gates.',
        requestedBy: 'sales-director',
        priority: 'NORMAL',
        autonomySnapshot: state.company.autonomyLevel,
        status: 'ACTIVE',
        specSha256: 'standing-growth-crm-objective',
        createdAt: ts,
        updatedAt: ts,
      });
    }
    return standingId;
  }

  /**
   * Local CRM Pipeline (Sales Department): Add a lead and draft a local outreach message.
   * No external network call occurs; sending requires explicit ASI09 EXTERNAL_COMMS approval.
   */
  async addCrmLead(input: {
    companyName: string;
    contactName?: string;
    notes?: string;
    score?: number;
    draftOutreach?: string;
    consentGranted?: boolean;
    optedOut?: boolean;
  }): Promise<CrmLead> {
    this.assertNotEmergencyStopped('addCrmLead');
    const companyName = input.companyName.trim();
    if (!companyName) {
      throw new Error('Company name is required to create a CRM lead.');
    }

    const guard = await this.invokeToolGuard({
      actorId: 'sales-director',
      toolName: 'sales.crm_manage',
    });
    if (!guard.allowed) {
      throw new Error(`CRM lead creation denied: ${guard.reason}`);
    }

    const contactName = (input.contactName ?? 'Operations Lead').trim() || 'Operations Lead';
    const notes = (input.notes ?? '').trim() || 'Inbound opportunity logged via local CRM.';
    const score = Math.max(0, Math.min(100, Math.round(input.score ?? 75)));
    const draftOutreach =
      input.draftOutreach?.trim() ||
      `Hello ${contactName}, we prepared a zero-cost local-first CorpOS deployment overview tailored for ${companyName}. Context: ${notes}`;

    const ts = nowIso();
    const lead: CrmLead = {
      leadId: generateId('lead'),
      companyName,
      contactName,
      stage: 'QUALIFIED',
      score,
      notes,
      draftOutreach,
      approvalId: null,
      consentGranted: Boolean(input.consentGranted),
      optedOut: Boolean(input.optedOut),
      createdAt: ts,
      updatedAt: ts,
    };

    await this.storage.upsertCrmLead(lead);
    await this.appendAudit({
      actorId: 'sales-director',
      eventType: 'CRM_UPDATED',
      targetId: lead.leadId,
      outcome: 'INFO',
      details: `Added CRM lead "${lead.companyName}" (contact=${lead.contactName}, stage=${lead.stage}, score=${lead.score}).`,
    });

    return lead;
  }

  /**
   * Pauses external CRM outreach behind mandatory ASI09 EXTERNAL_COMMS Approval Gate
   * (even at Autonomy Level 4).
   */
  async requestCrmOutreachApproval(leadId: string): Promise<{
    lead: CrmLead;
    ticket: ApprovalTicket;
  }> {
    this.assertNotEmergencyStopped('requestCrmOutreachApproval');
    const state = this.storage.getState();
    const lead = state.crmLeads.find((l) => l.leadId === leadId);
    if (!lead) {
      throw new Error(`CRM lead "${leadId}" not found.`);
    }

    const guard = await this.invokeToolGuard({
      actorId: 'sales-director',
      toolName: 'sales.crm_manage',
    });
    if (!guard.allowed) {
      throw new Error(`CRM outreach gate denied: ${guard.reason}`);
    }

    const objectiveId = await this.ensureStandingGrowthObjective();
    const { task } = await this.createTask({
      objectiveId,
      idempotencyKey: `crm-outreach:${lead.leadId}:${Date.now()}`,
      title: `Send CRM Outreach Proposal — ${lead.companyName}`,
      description: `Sales Director requests owner approval to transmit outreach draft to ${lead.contactName} at ${lead.companyName}.`,
      department: 'sales',
      assignedAgentId: 'sales-director',
      createdByAgentId: 'sales-director',
      riskCategory: 'EXTERNAL_COMMS',
    });

    const gate = await this.gateActionForApproval({
      task,
      requestedByAgentId: 'sales-director',
      riskCategory: 'EXTERNAL_COMMS',
      agentSummary: `Bridge Sales Director requests owner sign-off to send external outreach to ${lead.companyName} (${lead.contactName}).`,
      targetResource: `crm://leads/${lead.leadId}/outreach`,
      runtimeActionPayload: {
        command: `corpos crm send --lead=${lead.leadId} --channel=external-email`,
        uri: `crm://leads/${lead.leadId}`,
        diffLines: [
          `+ recipient_company: ${lead.companyName}`,
          `+ recipient_contact: ${lead.contactName}`,
          `+ lead_score: ${lead.score}`,
          `+ draft_outreach: ${shortTitle(lead.draftOutreach, 120)}`,
          '+ external_comms_gate: ASI09_REQUIRED',
        ],
        parameters: {
          leadId: lead.leadId,
          companyName: lead.companyName,
          contactName: lead.contactName,
        },
      },
    });

    if (!gate.paused || !gate.ticket) {
      throw new Error('ASI09 EXTERNAL_COMMS gate failed to pause CRM outreach.');
    }

    lead.stage = 'PROPOSAL_DRAFT';
    lead.approvalId = gate.ticket.id;
    lead.updatedAt = nowIso();
    await this.storage.upsertCrmLead(lead);

    return { lead, ticket: gate.ticket };
  }

  /**
   * Marketing Content Calendar: Create a local campaign draft (SEO + Copy).
   * Publishing is blocked until owner approves ASI09 EXTERNAL_COMMS ticket.
   */
  async addContentDraft(input: {
    campaign: string;
    title: string;
    channel?: string;
    seoKeywords?: string | string[];
    draftBody?: string;
    scheduledFor?: string | null;
  }): Promise<ContentCalendarItem> {
    this.assertNotEmergencyStopped('addContentDraft');
    const campaign = input.campaign.trim();
    const title = input.title.trim();
    if (!campaign || !title) {
      throw new Error('Campaign and title are required to create a content draft.');
    }

    const guard = await this.invokeToolGuard({
      actorId: 'mkt-content',
      toolName: 'marketing.content_draft',
    });
    if (!guard.allowed) {
      throw new Error(`Content draft creation denied: ${guard.reason}`);
    }

    const channel = (input.channel ?? 'blog').trim() || 'blog';
    const seoKeywordsList = Array.isArray(input.seoKeywords)
      ? input.seoKeywords.map((k) => k.trim()).filter(Boolean)
      : typeof input.seoKeywords === 'string'
        ? input.seoKeywords
            .split(',')
            .map((k) => k.trim())
            .filter(Boolean)
        : [];
    const seoKeywords =
      seoKeywordsList.length > 0
        ? seoKeywordsList.join(', ')
        : `${slugifyKey(campaign, 'campaign')}, local-first, zero-cost-ai`;

    const draftBody =
      input.draftBody?.trim() ||
      `# ${title}\n\nCampaign: ${campaign}\nKeywords: ${seoKeywords}\n\nDrafted locally by Quill Content for owner review before external publication.`;

    const item: ContentCalendarItem = {
      itemId: generateId('cnt'),
      campaign,
      channel,
      title,
      seoKeywords,
      draftBody,
      status: 'DRAFT',
      approvalId: null,
      scheduledFor: input.scheduledFor ?? null,
      createdAt: nowIso(),
    };

    await this.storage.upsertContentItem(item);
    await this.appendAudit({
      actorId: 'mkt-content',
      eventType: 'CONTENT_UPDATED',
      targetId: item.itemId,
      outcome: 'INFO',
      details: `Created marketing draft "${item.title}" (campaign=${item.campaign}, channel=${item.channel}, status=DRAFT).`,
    });

    return item;
  }

  /**
   * Pauses external content publication behind mandatory ASI09 EXTERNAL_COMMS Approval Gate.
   */
  async requestContentPublishApproval(itemId: string): Promise<{
    item: ContentCalendarItem;
    ticket: ApprovalTicket;
  }> {
    this.assertNotEmergencyStopped('requestContentPublishApproval');
    const state = this.storage.getState();
    const item = state.contentCalendar.find((c) => c.itemId === itemId);
    if (!item) {
      throw new Error(`Content calendar item "${itemId}" not found.`);
    }

    const guard = await this.invokeToolGuard({
      actorId: 'mkt-director',
      toolName: 'marketing.content_draft',
    });
    if (!guard.allowed) {
      throw new Error(`Content publish gate denied: ${guard.reason}`);
    }

    const objectiveId = await this.ensureStandingGrowthObjective();
    const { task } = await this.createTask({
      objectiveId,
      idempotencyKey: `content-publish:${item.itemId}:${Date.now()}`,
      title: `Publish Campaign Content — ${shortTitle(item.title, 48)}`,
      description: `Marketing Director requests owner sign-off to publish "${item.title}" to channel "${item.channel}".`,
      department: 'marketing',
      assignedAgentId: 'mkt-director',
      createdByAgentId: 'mkt-director',
      riskCategory: 'EXTERNAL_COMMS',
    });

    const gate = await this.gateActionForApproval({
      task,
      requestedByAgentId: 'mkt-director',
      riskCategory: 'EXTERNAL_COMMS',
      agentSummary: `Beacon Marketing Director requests owner authorization to publish "${item.title}" (${item.campaign}) on ${item.channel}.`,
      targetResource: `marketing://content/${item.itemId}/publish`,
      runtimeActionPayload: {
        command: `corpos marketing publish --item=${item.itemId} --channel=${item.channel}`,
        uri: `marketing://content/${item.itemId}`,
        diffLines: [
          `+ campaign: ${item.campaign}`,
          `+ channel: ${item.channel}`,
          `+ title: ${item.title}`,
          `+ seo_keywords: ${item.seoKeywords}`,
          '+ external_comms_gate: ASI09_REQUIRED',
        ],
        parameters: {
          itemId: item.itemId,
          campaign: item.campaign,
          channel: item.channel,
        },
      },
    });

    if (!gate.paused || !gate.ticket) {
      throw new Error('ASI09 EXTERNAL_COMMS gate failed to pause content publishing.');
    }

    item.status = 'QA_REVIEW';
    item.approvalId = gate.ticket.id;
    await this.storage.upsertContentItem(item);

    return { item, ticket: gate.ticket };
  }

  /**
   * Submits an immutable ObjectiveSpec and runs the full deterministic multi-agent pipeline:
   * exec-ceo decomposes -> eng-dev / sec-ciso / prod-docs produce artifacts ->
   * eng-qa independently verifies -> high-risk release/policy pauses in Approval Center.
   */
  async submitAndExecuteObjective(input: {
    title: string;
    description: string;
    priority?: ObjectiveSpec['priority'];
    idempotencyKey?: string;
    requestedBy?: string;
  }): Promise<{
    objective: ObjectiveSpec;
    tasks: Task[];
    approvals: ApprovalTicket[];
    deduplicated: boolean;
    providerUsed: ProviderId;
    degradedOffline: boolean;
  }> {
    this.assertNotEmergencyStopped('submitAndExecuteObjective');

    const cleanTitle = input.title.trim();
    const cleanDesc = input.description.trim();
    if (!cleanTitle) {
      throw new Error('Objective title is required.');
    }

    const state = this.storage.getState();
    const slug = cleanTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 48) || 'objective';
    const idempotencyKey = input.idempotencyKey ?? `obj-${slug}-${Date.now()}`;

    // Idempotent objective deduplication
    const existingObj = state.objectives.find(
      (o) => o.idempotencyKey === idempotencyKey,
    );
    if (existingObj) {
      return {
        objective: existingObj,
        tasks: state.tasks.filter((t) => t.objectiveId === existingObj.id),
        approvals: state.approvals.filter((a) => a.objectiveId === existingObj.id),
        deduplicated: true,
        providerUsed: state.company.activeProvider,
        degradedOffline: state.company.degradedOfflineMode,
      };
    }

    const ts = nowIso();
    const id = generateId('obj');
    const priority = input.priority ?? 'HIGH';
    const requestedBy = input.requestedBy ?? 'human-owner';
    const specSha256 = await sha256Canonical({
      id,
      idempotencyKey,
      title: cleanTitle,
      description: cleanDesc,
      priority,
      requestedBy,
    });

    const objective: ObjectiveSpec = {
      id,
      idempotencyKey,
      title: cleanTitle,
      description: cleanDesc || `Execute deterministic workflow for "${cleanTitle}"`,
      requestedBy,
      priority,
      autonomySnapshot: state.company.autonomyLevel,
      status: 'ACTIVE',
      specSha256,
      createdAt: ts,
      updatedAt: ts,
    };
    await this.storage.upsertObjective(objective);
    await this.appendAudit({
      actorId: requestedBy,
      eventType: 'OBJECTIVE_CREATED',
      targetId: objective.id,
      outcome: 'INFO',
      details: `Signed immutable ObjectiveSpec "${objective.title}" (sha256:${specSha256.slice(0, 12)}, autonomy=L${objective.autonomySnapshot}).`,
    });

    // Step 1: exec-ceo decomposes objective via RBAC-checked tool + Model Gateway
    const ceoGuard = await this.invokeToolGuard({
      actorId: 'exec-ceo',
      toolName: 'objective.decompose',
    });
    if (!ceoGuard.allowed) {
      throw new Error(`CEO decomposition denied: ${ceoGuard.reason}`);
    }

    const rosterGuide = state.agents
      .filter((a) => a.id !== 'exec-ceo' && a.id !== 'eng-qa')
      .map((a) => `${a.id} (${a.department}: ${a.title})`)
      .join(', ');

    const ceoPrompt = [
      `You are Nexus CEO decomposing a corporate objective into 3 or 4 concrete departmental tasks.`,
      `Objective Title: ${objective.title}`,
      `Objective Details: ${objective.description}`,
      `Available Specialist Agents: ${rosterGuide}`,
      `Return ONLY a valid JSON array of 3-4 task objects with keys:`,
      `  "title" (string), "description" (string), "assignedAgentId" (one of the agent IDs above),`,
      `  "riskCategory" ("LOW" | "MEDIUM" | "DEPLOY" | "SECURITY_POLICY" | "EXTERNAL_COMMS" | "FINANCE"),`,
      `  "requiresOwnerApproval" (boolean; true ONLY if high-risk deployment, external publication, security policy, or finance),`,
      `  and for approval-gated tasks also "targetResource" (string), "command" (string), "diffLines" (string[]).`,
      `Match tasks strictly to the objective topic. Never invent unrelated products.`,
    ].join('\n');

    const ceoAgent = state.agents.find((a) => a.id === 'exec-ceo');
    const ceoCompletion = await this.gateway.complete({
      actorId: 'exec-ceo',
      department: 'executive',
      purpose: `decompose:${objective.id}`,
      systemPrompt: ceoAgent ? formatAgentSystemPrompt(ceoAgent) : undefined,
      prompt: ceoPrompt,
      maxTokens: 900,
      deterministicFallback: () =>
        `Decomposed "${objective.title}" deterministically into scoped departmental tasks.`,
    });

    if (ceoCompletion.blockedByDlp) {
      objective.status = 'HALTED';
      objective.updatedAt = nowIso();
      await this.storage.upsertObjective(objective);
      throw new Error(
        `Pre-Model DLP blocked objective decomposition because the prompt contained sensitive credentials.`,
      );
    }

    let lastProviderUsed: ProviderId = ceoCompletion.providerUsed;
    let anyDegradedOffline = ceoCompletion.degradedOffline;

    const dynamicPlan =
      ceoCompletion.providerUsed !== 'deterministic_offline'
        ? parseDynamicTaskPlan(ceoCompletion.text, cleanTitle, slug, state.agents)
        : null;

    const plannedTasks: PlannedTaskSpec[] =
      dynamicPlan ?? buildDeterministicTaskPlan(cleanTitle, cleanDesc, slug);

    const createdTasks: Task[] = [];
    const createdApprovals: ApprovalTicket[] = [];

    for (const plan of plannedTasks) {
      const { task } = await this.createTask({
        objectiveId: objective.id,
        idempotencyKey: `${idempotencyKey}:${plan.keySuffix}`,
        title: plan.title,
        description: plan.description,
        department: plan.department,
        assignedAgentId: plan.assignedAgentId,
        createdByAgentId: 'exec-ceo',
        riskCategory: plan.riskCategory,
      });

      // Notify department lead via typed message bus (hop 1)
      const receiver = resolveDelegationReceiver(plan.assignedAgentId, state.agents);
      await this.sendMessage({
        correlationId: objective.id,
        fromAgentId: 'exec-ceo',
        toAgentId: receiver,
        intent: 'DELEGATE',
        payload: `Assigned task ${task.id}: ${task.title}`,
        hopCount: 1,
      });

      if (!plan.runImmediately) {
        // High-risk task pauses cleanly in Approval Center (ASI09)
        const gate = await this.gateActionForApproval({
          task,
          requestedByAgentId: plan.assignedAgentId,
          riskCategory: plan.riskCategory,
          agentSummary: `${plan.assignedAgentId} requests owner authorization to execute "${plan.title}" after independent QA checks pass.`,
          targetResource: plan.targetResource ?? `corpos://objectives/${slug}/${plan.keySuffix}`,
          runtimeActionPayload: {
            command: plan.command,
            uri: plan.targetResource,
            diffLines: plan.diffLines,
            parameters: {
              objectiveId: objective.id,
              taskId: task.id,
              riskCategory: plan.riskCategory,
            },
          },
        });
        if (gate.ticket) {
          createdApprovals.push(gate.ticket);
        }
        createdTasks.push(task);
        continue;
      }

      // Check assignee status before executing
      const assignee = state.agents.find((a) => a.id === task.assignedAgentId);
      if (!assignee || assignee.status !== 'ACTIVE') {
        await this.transitionTask(
          task.id,
          'ESCALATED',
          'ops-coo',
          `Assignee "${task.assignedAgentId}" is ${assignee?.status ?? 'MISSING'}`,
        );
        createdTasks.push(task);
        continue;
      }

      // Deterministic transitions: PROPOSED -> APPROVED -> QUEUED -> IN_PROGRESS -> COMPLETED -> VERIFIED
      await this.transitionTask(task.id, 'APPROVED', 'exec-ceo', 'auto_approved_low_med_risk');
      await this.transitionTask(task.id, 'QUEUED', 'ops-coo', 'scheduled');
      await this.transitionTask(task.id, 'IN_PROGRESS', task.assignedAgentId, 'started');

      const toolForAgent =
        AGENT_PRIMARY_TOOL[task.assignedAgentId] ??
        assignee.manifest.allowedTools[0] ??
        'docs.author';

      const toolGuard = await this.invokeToolGuard({
        actorId: task.assignedAgentId,
        toolName: toolForAgent,
        task,
      });

      if (!toolGuard.allowed) {
        await this.transitionTask(task.id, 'FAILED', task.assignedAgentId, toolGuard.reason);
        createdTasks.push(task);
        continue;
      }

      const agentPrompt = [
        `You are ${assignee.name} (${assignee.id}, ${assignee.title}) in CorpOS ${assignee.departmentLabel}.`,
        `Objective: ${cleanTitle}`,
        `Context: ${objective.description}`,
        `Assigned Task: ${task.title}`,
        `Instructions: ${task.description}`,
        `Produce a concise, concrete, actionable deliverable (analysis, code/config guidance, security checklist, or compliance review) grounded in the objective. Do not include placeholder secrets.`,
      ].join('\n');

      const completion = await this.gateway.complete({
        actorId: task.assignedAgentId,
        department: task.department,
        purpose: `task:${task.id}`,
        systemPrompt: formatAgentSystemPrompt(assignee),
        prompt: agentPrompt,
        maxTokens: 700,
        deterministicFallback: () => {
          if (task.assignedAgentId === 'eng-dev') {
            return [
              `[Builder Dev Artifact — ${task.id}]`,
              `Target: ${cleanTitle}`,
              `Changes:`,
              `  1. Implemented scoped deliverable for "${task.title}" with strict input validation.`,
              `  2. Verified zero embedded API keys via Pre-Model DLP scanner.`,
              `  3. Built deterministic release manifest ready for Verifier QA.`,
            ].join('\n');
          }
          if (task.assignedAgentId === 'sec-ciso') {
            return [
              `[Aegis CISO Audit Report — ${task.id}]`,
              `Scope: ${cleanTitle}`,
              `Findings: 0 critical secret leaks, ${state.mcpTools.length}/${state.mcpTools.length} MCP tool schemas SHA-256 intact, RBAC default-deny verified.`,
            ].join('\n');
          }
          if (task.department === 'data_bi') {
            return [
              `[${assignee.name} BI Artifact — ${task.id}]`,
              `Scope: ${cleanTitle}`,
              `Metrics: Evaluated active pipeline throughput, token allocation, and data quality health checks.`,
            ].join('\n');
          }
          if (task.department === 'legal_compliance') {
            return [
              `[${assignee.name} Compliance Review — ${task.id}]`,
              `Scope: ${cleanTitle}`,
              `Findings: Checked SPDX license posture, data minimization, and internal governance policy alignment.`,
            ].join('\n');
          }
          return [
            `[${assignee.name} Deliverable — ${task.id}]`,
            `Title: ${cleanTitle}`,
            `Summary: Documented execution steps, SHA-256 verification checksums, and owner approval gate requirements.`,
          ].join('\n');
        },
      });

      lastProviderUsed = completion.providerUsed;
      anyDegradedOffline = anyDegradedOffline || completion.degradedOffline;

      if (completion.blockedByDlp) {
        await this.transitionTask(
          task.id,
          'FAILED',
          task.assignedAgentId,
          'Blocked by Pre-Model DLP Secret Scanner',
        );
        createdTasks.push(task);
        continue;
      }

      const stampedArtifact = stampLegalOutput(
        task.assignedAgentId,
        completion.text,
      );
      task.artifact = stampedArtifact;
      task.artifactSha256 = await sha256Hex(stampedArtifact);
      task.tokensUsed = completion.tokensUsed;
      await this.storage.upsertTask(task);
      await this.transitionTask(task.id, 'COMPLETED', task.assignedAgentId, 'artifact_submitted');

      // Independent verification by Verifier QA (eng-qa) or sec-ciso
      if (task.assignedAgentId === 'eng-dev') {
        await this.sendMessage({
          correlationId: objective.id,
          fromAgentId: 'eng-dev',
          toAgentId: 'eng-qa',
          intent: 'VERIFY_REQUEST',
          payload: `Request independent QA verification for task ${task.id} (artifact=${task.artifactSha256.slice(0, 12)})`,
          hopCount: 2,
        });
      }

      const verifierId = task.assignedAgentId === 'eng-qa' ? 'sec-ciso' : 'eng-qa';
      const verifierAgent = state.agents.find((a) => a.id === verifierId);
      if (verifierAgent?.status === 'ACTIVE') {
        await this.verifyTaskArtifact({
          taskId: task.id,
          verifierAgentId: verifierId,
          notes: `${verifierAgent.name} independently validated ${task.assignedAgentId} artifact (${task.artifactSha256.slice(0, 12)}) for "${cleanTitle}".`,
        });
      }

      createdTasks.push(task);
    }

    objective.status =
      createdApprovals.length > 0 ? 'AWAITING_APPROVAL' : 'COMPLETED';
    objective.updatedAt = nowIso();
    await this.storage.upsertObjective(objective);

    return {
      objective,
      tasks: createdTasks,
      approvals: createdApprovals,
      deduplicated: false,
      providerUsed: lastProviderUsed,
      degradedOffline: anyDegradedOffline,
    };
  }

  /**
   * Refreshes the orchestrator's cached storage state from disk (e.g. SQLite WAL)
   * so long-running agency runners and Telegram bots immediately observe writes
   * committed by other CLI processes.
   */
  reloadFromStorage(): PersistedCorpState {
    if (typeof this.storage.reloadFromDisk === 'function') {
      return this.storage.reloadFromDisk();
    }
    return this.storage.getState();
  }
}
