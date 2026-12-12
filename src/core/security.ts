/**
 * CorpOS Enterprise Security Engine (OWASP Top 10 for Agentic Applications 2026: ASI01–ASI10).
 * - Default-Deny RBAC Enforcer + short-lived task-scoped execution tokens (ASI03)
 * - Signed MCP Tool Inventory with schema_sha256 verification (ASI04)
 * - Pre-Model & Post-Tool Secret Scanner / DLP Hook (ASI01/ASI06)
 * - Self-Verification Blocker (ASI03)
 * - SHA-256 Hash-Chained Audit Log with tamper verifier (ASI10)
 */

import { generateId, nowIso, sha256Canonical, sha256Hex } from './crypto.ts';
import type {
  Agent,
  AuditChainVerification,
  AuditEntry,
  AuditEventType,
  McpTool,
  OwaspControlStatus,
  PersistedCorpState,
  RiskCategory,
  SecretFinding,
  SecretScanResult,
  Task,
  TaskExecutionToken,
} from './types.ts';

export const GENESIS_HASH = '0'.repeat(64);
const TOKEN_SIGNING_SALT = 'corpos-v1-local-task-token-hmac-v1';

interface SecretPattern {
  ruleId: string;
  label: string;
  regex: RegExp;
}

const SECRET_PATTERNS: readonly SecretPattern[] = [
  {
    ruleId: 'GOOGLE_API_KEY',
    label: 'Google / Gemini API Key',
    regex: /AIza[0-9A-Za-z_-]{20,}/g,
  },
  {
    ruleId: 'GROQ_API_KEY',
    label: 'Groq API Key',
    regex: /gsk_[0-9A-Za-z]{20,}/g,
  },
  {
    ruleId: 'OPENAI_OR_GENERIC_SK',
    label: 'Secret API Key (sk-*)',
    regex: /sk-(?:proj-|ant-|or-v1-)?[0-9A-Za-z_-]{16,}/g,
  },
  {
    ruleId: 'GITHUB_TOKEN',
    label: 'GitHub Personal Access Token',
    regex: /(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}/g,
  },
  {
    ruleId: 'AWS_ACCESS_KEY',
    label: 'AWS Access Key ID',
    regex: /AKIA[0-9A-Z]{16}/g,
  },
  {
    ruleId: 'SLACK_TOKEN',
    label: 'Slack Bot/User Token',
    regex: /xox[baprs]-[0-9A-Za-z-]{10,}/g,
  },
  {
    ruleId: 'PEM_PRIVATE_KEY',
    label: 'PEM Private Key Material',
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
  },
  {
    ruleId: 'DOTENV_SECRET_ASSIGNMENT',
    label: '.env Secret Assignment',
    regex: /\b(?:[A-Z0-9_]*(?:API_KEY|SECRET|PASSWORD|PRIVATE_KEY|ACCESS_TOKEN|AUTH_TOKEN))\s*=\s*["']?([^\s"']{8,})["']?/g,
  },
];

function maskSecret(raw: string): string {
  if (raw.length <= 10) return '[REDACTED]';
  return `${raw.slice(0, 6)}...${raw.slice(-3)}`;
}

/**
 * Pre-Model & Post-Tool Secret Scanner / DLP Hook (ASI01 / ASI06).
 */
export function scanForSecrets(text: string): SecretScanResult {
  const findings: SecretFinding[] = [];
  let redacted = text;

  for (const pattern of SECRET_PATTERNS) {
    const regex = new RegExp(pattern.regex.source, pattern.regex.flags);
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      findings.push({
        ruleId: pattern.ruleId,
        label: pattern.label,
        maskedSample: maskSecret(match[0]),
        index: match.index,
      });
    }
    const replaceRegex = new RegExp(pattern.regex.source, pattern.regex.flags);
    redacted = redacted.replace(
      replaceRegex,
      `[REDACTED:${pattern.ruleId}]`,
    );
  }

  return {
    clean: findings.length === 0,
    findings,
    redactedText: redacted,
  };
}

export interface UnsignedMcpTool {
  name: string;
  description: string;
  riskCategory: RiskCategory;
  parametersSchema: Record<string, unknown>;
}

const DEFAULT_UNSIGNED_TOOLS: readonly UnsignedMcpTool[] = [
  {
    name: 'objective.decompose',
    description: 'Decompose an immutable ObjectiveSpec into departmental tasks.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['objectiveId', 'tasks'],
      properties: { objectiveId: { type: 'string' }, tasks: { type: 'array' } },
    },
  },
  {
    name: 'task.assign',
    description: 'Assign a scoped task to an eligible agent within its department.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['taskId', 'assignedAgentId'],
      properties: { taskId: { type: 'string' }, assignedAgentId: { type: 'string' } },
    },
  },
  {
    name: 'task.mark_verified',
    description: 'Independently verify an artifact produced by a different agent.',
    riskCategory: 'MEDIUM',
    parametersSchema: {
      type: 'object',
      required: ['taskId', 'checksPassed', 'artifactSha256'],
      properties: {
        taskId: { type: 'string' },
        checksPassed: { type: 'array' },
        artifactSha256: { type: 'string' },
      },
    },
  },
  {
    name: 'code.patch',
    description: 'Generate a deterministic source patch for a scoped task.',
    riskCategory: 'MEDIUM',
    parametersSchema: {
      type: 'object',
      required: ['taskId', 'files'],
      properties: { taskId: { type: 'string' }, files: { type: 'array' } },
    },
  },
  {
    name: 'code.build_artifact',
    description: 'Compile and checksum a build artifact for independent verification.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['taskId', 'summary'],
      properties: { taskId: { type: 'string' }, summary: { type: 'string' } },
    },
  },
  {
    name: 'qa.run_checks',
    description: 'Execute automated QA verification checks against a build artifact.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['taskId', 'artifactSha256'],
      properties: { taskId: { type: 'string' }, artifactSha256: { type: 'string' } },
    },
  },
  {
    name: 'security.audit',
    description: 'Run OWASP ASI01–ASI10 compliance and static audit checks.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['scope'],
      properties: { scope: { type: 'string' } },
    },
  },
  {
    name: 'security.scan_dlp',
    description: 'Run Pre-Model / Post-Tool secret scanner across text payloads.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['payload'],
      properties: { payload: { type: 'string' } },
    },
  },
  {
    name: 'security.verify_chain',
    description: 'Verify full SHA-256 audit log chain integrity.',
    riskCategory: 'LOW',
    parametersSchema: { type: 'object', properties: {} },
  },
  {
    name: 'policy.propose',
    description: 'Propose a security policy change (always owner-gated).',
    riskCategory: 'SECURITY_POLICY',
    parametersSchema: {
      type: 'object',
      required: ['policyDiff'],
      properties: { policyDiff: { type: 'string' } },
    },
  },
  {
    name: 'release.prepare',
    description: 'Prepare a signed production release candidate (owner-gated DEPLOY).',
    riskCategory: 'DEPLOY',
    parametersSchema: {
      type: 'object',
      required: ['version', 'artifactSha256'],
      properties: { version: { type: 'string' }, artifactSha256: { type: 'string' } },
    },
  },
  {
    name: 'approval.request',
    description: 'Create an anti-spoofing human approval ticket with raw runtime preview.',
    riskCategory: 'MEDIUM',
    parametersSchema: {
      type: 'object',
      required: ['taskId', 'riskCategory', 'targetResource'],
      properties: {
        taskId: { type: 'string' },
        riskCategory: { type: 'string' },
        targetResource: { type: 'string' },
      },
    },
  },
  {
    name: 'meeting.brief',
    description: 'Submit a 1-pass structured department brief to a Blackboard Meeting.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['meetingId', 'summary'],
      properties: { meetingId: { type: 'string' }, summary: { type: 'string' } },
    },
  },
  {
    name: 'meeting.synthesize',
    description: 'Synthesize meeting briefs into executive decisions and action items.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['meetingId'],
      properties: { meetingId: { type: 'string' } },
    },
  },
  {
    name: 'memory.read',
    description: 'Read scoped memory entries within authorized namespaces.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['namespace'],
      properties: { namespace: { type: 'string' } },
    },
  },
  {
    name: 'memory.write',
    description: 'Write provenance-tagged memory entries within authorized namespaces.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['namespace', 'title', 'content', 'trustLevel'],
      properties: {
        namespace: { type: 'string' },
        title: { type: 'string' },
        content: { type: 'string' },
        trustLevel: { type: 'string' },
      },
    },
  },
  {
    name: 'queue.inspect',
    description: 'Read deterministic SQL task pipeline statistics.',
    riskCategory: 'LOW',
    parametersSchema: { type: 'object', properties: {} },
  },
  {
    name: 'arch.design',
    description: 'Produce a deterministic architecture specification.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['topic'],
      properties: { topic: { type: 'string' } },
    },
  },
  {
    name: 'quota.audit',
    description: 'Inspect free-tier provider quota ledger and department token consumption.',
    riskCategory: 'LOW',
    parametersSchema: { type: 'object', properties: {} },
  },
  {
    name: 'finance.budget_review',
    description: 'Evaluate budget changes (always owner-gated FINANCE).',
    riskCategory: 'FINANCE',
    parametersSchema: {
      type: 'object',
      required: ['amountInr', 'justification'],
      properties: { amountInr: { type: 'number' }, justification: { type: 'string' } },
    },
  },
  {
    name: 'prompt.version',
    description: 'Create a hashed prompt revision for an agent.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['agentId', 'systemPrompt'],
      properties: { agentId: { type: 'string' }, systemPrompt: { type: 'string' } },
    },
  },
  {
    name: 'prompt.rollback',
    description: 'Roll back an agent active prompt to an earlier signed version.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['agentId', 'version'],
      properties: { agentId: { type: 'string' }, version: { type: 'number' } },
    },
  },
  {
    name: 'research.analyze',
    description: 'Analyze technical specs and tag external provenance.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['query'],
      properties: { query: { type: 'string' } },
    },
  },
  {
    name: 'docs.author',
    description: 'Draft release documentation and runbooks.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['title', 'body'],
      properties: { title: { type: 'string' }, body: { type: 'string' } },
    },
  },
  {
    name: 'bi.define_schema',
    description: 'Govern operational telemetry schemas and KPI contracts.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['metricName', 'sourceTable'],
      properties: { metricName: { type: 'string' }, sourceTable: { type: 'string' } },
    },
  },
  {
    name: 'bi.compute_metrics',
    description: 'Compute real task throughput, failure rates, and per-department token burn.',
    riskCategory: 'LOW',
    parametersSchema: { type: 'object', properties: {} },
  },
  {
    name: 'bi.audit_quality',
    description: 'Detect anomalous token spikes, missing verification receipts, and stale memory TTLs.',
    riskCategory: 'LOW',
    parametersSchema: { type: 'object', properties: {} },
  },
  {
    name: 'legal.audit_licenses',
    description: 'Audit SPDX open-source licenses from workspace package.json.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { manifestPath: { type: 'string' } },
    },
  },
  {
    name: 'legal.privacy_check',
    description: 'Audit memory namespaces and DLP rules for PII and secret compliance.',
    riskCategory: 'LOW',
    parametersSchema: { type: 'object', properties: {} },
  },
  {
    name: 'legal.policy_review',
    description: 'Review internal governance rule adherence and risky external commitments.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { scope: { type: 'string' } },
    },
  },
  {
    name: 'workspace.scan_secrets',
    description: 'Read-only path-jailed workspace scan for leaked API keys and credentials.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { relativeDir: { type: 'string' } },
    },
  },
  {
    name: 'workspace.scan_licenses',
    description: 'Read-only path-jailed package.json and dependency license inspector.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { relativePath: { type: 'string' } },
    },
  },
  {
    name: 'strategy.plan',
    description: 'Formulate quarterly priorities and cross-department strategic plans.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { horizon: { type: 'string' }, focus: { type: 'string' } },
    },
  },
  {
    name: 'ops.backup_verify',
    description: 'Verify encrypted SQLite VACUUM INTO snapshots and WAL recovery readiness.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { backupPath: { type: 'string' } },
    },
  },
  {
    name: 'hr.evaluate_prompts',
    description: 'Evaluate per-agent verification rates and prompt regression metrics.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { agentId: { type: 'string' } },
    },
  },
  {
    name: 'security.supply_chain_scan',
    description: 'Verify MCP schema hashes and workspace supply-chain integrity.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { target: { type: 'string' } },
    },
  },
  {
    name: 'devops.release_health',
    description: 'Audit build health, CI status, and Termux ARM64 RSS memory budgets.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { releaseTag: { type: 'string' } },
    },
  },
  {
    name: 'finance.quota_optimize',
    description: 'Analyze free-tier token quotas and optimize zero-cost failover ordering.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'marketing.seo_research',
    description: 'Compile provenance-tagged SEO keyword clusters and competitor research.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { topic: { type: 'string' } },
    },
  },
  {
    name: 'marketing.content_draft',
    description: 'Create draft-only editorial items in the local Marketing Content Calendar.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['campaign', 'title'],
      properties: { campaign: { type: 'string' }, title: { type: 'string' } },
    },
  },
  {
    name: 'sales.crm_manage',
    description: 'Manage local SQLite CRM pipeline leads and draft proposals (outreach owner-gated).',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      required: ['companyName'],
      properties: { companyName: { type: 'string' }, notes: { type: 'string' } },
    },
  },
  {
    name: 'sales.support_draft',
    description: 'Draft customer support responses and feedback digests (draft-only).',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { ticketSummary: { type: 'string' } },
    },
  },
  {
    name: 'rnd.feasibility_eval',
    description: 'Assess ARM64 performance and zero-cost feasibility for proposed prototypes.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { proposal: { type: 'string' } },
    },
  },
  {
    name: 'ux.accessibility_audit',
    description: 'Audit responsive layouts, touch targets, and WCAG AA contrast compliance.',
    riskCategory: 'LOW',
    parametersSchema: {
      type: 'object',
      properties: { view: { type: 'string' } },
    },
  },
  {
    name: 'a2a.delegate_external',
    description: 'Delegate DLP-scanned engineering subtasks to an external A2A v1.0 JSON-RPC worker.',
    riskCategory: 'MEDIUM',
    parametersSchema: {
      type: 'object',
      required: ['workerUrl', 'taskTitle', 'instructions'],
      properties: {
        workerUrl: { type: 'string' },
        taskTitle: { type: 'string' },
        instructions: { type: 'string' },
      },
    },
  },
];

export async function computeToolSchemaHash(
  tool: Pick<McpTool, 'name' | 'description' | 'riskCategory' | 'parametersSchema'>,
): Promise<string> {
  return sha256Canonical({
    name: tool.name,
    description: tool.description,
    riskCategory: tool.riskCategory,
    parametersSchema: tool.parametersSchema,
  });
}

export async function createDefaultMcpTools(timestamp = nowIso()): Promise<McpTool[]> {
  const tools: McpTool[] = [];
  for (const item of DEFAULT_UNSIGNED_TOOLS) {
    const schemaSha256 = await computeToolSchemaHash(item);
    tools.push({
      ...item,
      schemaSha256,
      enabled: true,
      registeredAt: timestamp,
    });
  }
  return tools;
}

/**
 * Verifies an MCP tool schema has not been tampered with since signing (ASI04).
 */
export async function verifyMcpToolIntegrity(
  tool: McpTool,
): Promise<{ valid: boolean; expectedHash: string; actualHash: string }> {
  const actualHash = await computeToolSchemaHash(tool);
  return {
    valid: actualHash === tool.schemaSha256,
    expectedHash: tool.schemaSha256,
    actualHash,
  };
}

/**
 * Issues a short-lived task-scoped execution token bound to agent + task + allowed tools (ASI03).
 */
export async function issueExecutionToken(
  agent: Agent,
  taskId: string,
  ttlMs = 5 * 60 * 1000,
): Promise<TaskExecutionToken> {
  const issuedAt = Date.now();
  const expiresAt = issuedAt + ttlMs;
  const tokenId = generateId('tok');
  const unsigned = {
    tokenId,
    agentId: agent.id,
    taskId,
    allowedTools: [...agent.manifest.allowedTools],
    issuedAt,
    expiresAt,
  };
  const signatureSha256 = await sha256Hex(
    `${TOKEN_SIGNING_SALT}:${JSON.stringify(unsigned)}`,
  );
  return { ...unsigned, signatureSha256 };
}

export async function verifyExecutionToken(
  token: TaskExecutionToken,
  expectedAgentId: string,
  expectedTaskId: string,
  toolName: string,
): Promise<{ valid: boolean; reason?: string }> {
  if (Date.now() > token.expiresAt) {
    return { valid: false, reason: 'Execution token expired' };
  }
  if (token.agentId !== expectedAgentId || token.taskId !== expectedTaskId) {
    return { valid: false, reason: 'Execution token scope mismatch' };
  }
  if (!token.allowedTools.includes(toolName)) {
    return { valid: false, reason: `Tool "${toolName}" not in token scope` };
  }
  const { signatureSha256, ...unsigned } = token;
  const expectedSig = await sha256Hex(
    `${TOKEN_SIGNING_SALT}:${JSON.stringify(unsigned)}`,
  );
  if (expectedSig !== signatureSha256) {
    return { valid: false, reason: 'Execution token signature invalid' };
  }
  return { valid: true };
}

export interface RbacDecision {
  allowed: boolean;
  reason: string;
  eventType: AuditEventType;
}

/**
 * Default-Deny RBAC + Signed MCP Tool Integrity Enforcer (ASI03 / ASI04).
 */
export async function authorizeToolCall(params: {
  agent: Agent | undefined;
  tool: McpTool | undefined;
  toolName: string;
  task?: Task;
  executionToken?: TaskExecutionToken;
}): Promise<RbacDecision> {
  const { agent, tool, toolName, task, executionToken } = params;

  if (!agent) {
    return {
      allowed: false,
      reason: `Unknown actor denied by default-deny RBAC for tool "${toolName}"`,
      eventType: 'SECURITY_DENY',
    };
  }
  if (agent.status !== 'ACTIVE') {
    return {
      allowed: false,
      reason: `Agent "${agent.id}" is ${agent.status} and cannot invoke tools`,
      eventType: 'SECURITY_DENY',
    };
  }
  if (!tool || !tool.enabled) {
    return {
      allowed: false,
      reason: `Tool "${toolName}" is not registered or is disabled`,
      eventType: 'SECURITY_DENY',
    };
  }

  // ASI04: Verify MCP tool schema hash before allowing invocation
  const integrity = await verifyMcpToolIntegrity(tool);
  if (!integrity.valid) {
    return {
      allowed: false,
      reason: `MCP tool "${toolName}" schema SHA-256 mismatch (expected ${integrity.expectedHash.slice(0, 12)}, got ${integrity.actualHash.slice(0, 12)})`,
      eventType: 'TOOL_TAMPER_DETECTED',
    };
  }

  // ASI03: Default-deny capability manifest check
  if (!agent.manifest.allowedTools.includes(toolName)) {
    return {
      allowed: false,
      reason: `Default-deny RBAC: agent "${agent.id}" lacks capability for tool "${toolName}"`,
      eventType: 'SECURITY_DENY',
    };
  }

  // ASI03: Optional short-lived task execution token verification
  if (executionToken && task) {
    const tokenCheck = await verifyExecutionToken(
      executionToken,
      agent.id,
      task.id,
      toolName,
    );
    if (!tokenCheck.valid) {
      return {
        allowed: false,
        reason: `Task execution token rejected: ${tokenCheck.reason}`,
        eventType: 'SECURITY_DENY',
      };
    }
  }

  // ASI03: Self-verification blocker
  if (toolName === 'task.mark_verified' && task) {
    const selfCheck = assertIndependentVerification(task, agent);
    if (!selfCheck.allowed) {
      return {
        allowed: false,
        reason: selfCheck.reason,
        eventType: 'SELF_VERIFY_BLOCK',
      };
    }
  }

  return {
    allowed: true,
    reason: `Authorized "${agent.id}" -> "${toolName}"`,
    eventType: 'TOOL_ALLOW',
  };
}

/**
 * ASI03 Self-Verification Blocker:
 * Prevents any agent from calling task.mark_verified on a task where assignedAgentId === actorId.
 */
export function assertIndependentVerification(
  task: Task,
  verifier: Agent,
): { allowed: boolean; reason: string } {
  if (task.assignedAgentId === verifier.id) {
    return {
      allowed: false,
      reason: `ASI03 Self-Verification Blocked: "${verifier.id}" cannot verify its own assigned task "${task.id}"`,
    };
  }
  if (!verifier.manifest.canVerifyOthers) {
    return {
      allowed: false,
      reason: `ASI03 Verification Authority Denied: "${verifier.id}" is not an authorized independent verifier`,
    };
  }
  return {
    allowed: true,
    reason: `Independent verification permitted for "${verifier.id}" on task "${task.id}"`,
  };
}

/**
 * Computes deterministic SHA-256 entry hash chained to prevHash (ASI10).
 */
export async function computeAuditEntryHash(
  entry: Omit<AuditEntry, 'entryHash'>,
): Promise<string> {
  return sha256Canonical({
    seq: entry.seq,
    id: entry.id,
    timestamp: entry.timestamp,
    actorId: entry.actorId,
    eventType: entry.eventType,
    targetId: entry.targetId,
    outcome: entry.outcome,
    details: entry.details,
    prevHash: entry.prevHash,
  });
}

export async function createAuditEntry(params: {
  prevEntry: AuditEntry | undefined;
  actorId: string;
  eventType: AuditEventType;
  targetId: string;
  outcome: AuditEntry['outcome'];
  details: string;
  timestamp?: string;
}): Promise<AuditEntry> {
  const seq = params.prevEntry ? params.prevEntry.seq + 1 : 1;
  const prevHash = params.prevEntry ? params.prevEntry.entryHash : GENESIS_HASH;
  const unsigned: Omit<AuditEntry, 'entryHash'> = {
    seq,
    id: generateId('aud'),
    timestamp: params.timestamp ?? nowIso(),
    actorId: params.actorId,
    eventType: params.eventType,
    targetId: params.targetId,
    outcome: params.outcome,
    details: params.details,
    prevHash,
  };
  const entryHash = await computeAuditEntryHash(unsigned);
  return { ...unsigned, entryHash };
}

/**
 * Verifies the entire SHA-256 hash chain from genesis to head (ASI10).
 */
export async function verifyAuditChain(
  entries: readonly AuditEntry[],
): Promise<AuditChainVerification> {
  if (entries.length === 0) {
    return {
      valid: true,
      checkedEntries: 0,
      brokenAtSeq: null,
      reason: null,
      headHash: GENESIS_HASH,
    };
  }

  const ordered = [...entries].sort((a, b) => a.seq - b.seq);
  let expectedPrev = GENESIS_HASH;

  for (let i = 0; i < ordered.length; i++) {
    const row = ordered[i];
    if (row.prevHash !== expectedPrev) {
      return {
        valid: false,
        checkedEntries: i + 1,
        brokenAtSeq: row.seq,
        reason: `Broken chain link at seq #${row.seq}: prevHash mismatch`,
        headHash: ordered[ordered.length - 1].entryHash,
      };
    }
    const { entryHash, ...unsigned } = row;
    const recomputed = await computeAuditEntryHash(unsigned);
    if (recomputed !== entryHash) {
      return {
        valid: false,
        checkedEntries: i + 1,
        brokenAtSeq: row.seq,
        reason: `Row tamper detected at seq #${row.seq}: recomputed SHA-256 does not match stored entryHash`,
        headHash: ordered[ordered.length - 1].entryHash,
      };
    }
    expectedPrev = entryHash;
  }

  return {
    valid: true,
    checkedEntries: ordered.length,
    brokenAtSeq: null,
    reason: null,
    headHash: ordered[ordered.length - 1].entryHash,
  };
}

/**
 * Live OWASP Top 10 for Agentic Applications (2026) ASI01–ASI10 Control Matrix.
 */
export function evaluateOwaspMatrix(
  state: PersistedCorpState,
  chainStatus: AuditChainVerification,
): OwaspControlStatus[] {
  const dlpBlocks = state.auditLog.filter((e) => e.eventType === 'DLP_BLOCK').length;
  const rbacDenies = state.auditLog.filter(
    (e) => e.eventType === 'SECURITY_DENY' || e.eventType === 'SELF_VERIFY_BLOCK',
  ).length;
  const tamperAlerts = state.auditLog.filter(
    (e) => e.eventType === 'TOOL_TAMPER_DETECTED',
  ).length;
  const memoryDenies = state.auditLog.filter(
    (e) => e.eventType === 'MEMORY_DENY',
  ).length;
  const loopBreaks = state.auditLog.filter(
    (e) => e.eventType === 'LOOP_CIRCUIT_BREAK',
  ).length;
  const failovers = state.auditLog.filter(
    (e) => e.eventType === 'GATEWAY_FAILOVER',
  ).length;
  const pendingApprovals = state.approvals.filter(
    (a) => a.status === 'PENDING',
  ).length;
  const untrustedMem = state.memoryEntries.filter(
    (m) => m.trustLevel === 'EXTERNAL_UNTRUSTED',
  ).length;
  const quarantined = state.agents.filter(
    (a) => a.status === 'QUARANTINED',
  ).length;

  return [
    {
      code: 'ASI01',
      name: 'Agent Goal Hijack',
      enforcementMechanism: 'Immutable SHA-256 ObjectiveSpec + Pre-Model DLP Hook',
      status: 'ENFORCED',
      metricLabel: `${state.objectives.length} signed ${state.objectives.length === 1 ? 'objective' : 'objectives'} · ${dlpBlocks} DLP ${dlpBlocks === 1 ? 'block' : 'blocks'}`,
    },
    {
      code: 'ASI02',
      name: 'Tool Misuse & Exploitation',
      enforcementMechanism: 'Default-Deny Tool Whitelist + Parameter Schema Validation',
      status: 'ENFORCED',
      metricLabel: `${state.mcpTools.length} governed tools · ${rbacDenies} blocked`,
    },
    {
      code: 'ASI03',
      name: 'Identity & Privilege Abuse',
      enforcementMechanism: 'Signed Capability Manifests + Task Tokens + Self-Verify Blocker',
      status: 'ENFORCED',
      metricLabel: `${state.agents.length} signed manifests · 0 self-verifies`,
    },
    {
      code: 'ASI04',
      name: 'Agentic Supply Chain Vulnerabilities',
      enforcementMechanism: 'MCP Tool schema_sha256 Verification Before Every Call',
      status: tamperAlerts > 0 ? 'ALERT' : 'ENFORCED',
      metricLabel: `${state.mcpTools.length} pinned schemas · ${tamperAlerts} tamper alerts`,
    },
    {
      code: 'ASI05',
      name: 'Unexpected Code Execution',
      enforcementMechanism: 'Deterministic State Machine + Zero Arbitrary Shell Eval',
      status: 'ENFORCED',
      metricLabel: `${state.tasks.length} deterministic tasks`,
    },
    {
      code: 'ASI06',
      name: 'Memory & Context Poisoning',
      enforcementMechanism: 'Scoped Namespaces + Provenance Trust Tags + TTL Expiry',
      status: 'ENFORCED',
      metricLabel: `${untrustedMem} untrusted tagged · ${memoryDenies} boundary blocks`,
    },
    {
      code: 'ASI07',
      name: 'Insecure Inter-Agent Communication',
      enforcementMechanism: 'Typed Message Bus + Receiver Whitelist + max_hops = 5 Breaker',
      status: 'ENFORCED',
      metricLabel: `${state.messages.length} routed msgs · ${loopBreaks} loop halts`,
    },
    {
      code: 'ASI08',
      name: 'Cascading Failures & Cost Runaway',
      enforcementMechanism: 'Token Budgets + 429 Failover Chain + Degraded Offline Mode',
      status: state.company.degradedOfflineMode ? 'ALERT' : 'ENFORCED',
      metricLabel: `${failovers} failovers · ${state.company.degradedOfflineMode ? 'Offline Degraded' : 'Nominal ₹0'}`,
    },
    {
      code: 'ASI09',
      name: 'Human-Agent Trust Exploitation',
      enforcementMechanism: 'Anti-Spoofing Approval Gate + Immutable Raw Action Preview',
      status: pendingApprovals > 0 ? 'ALERT' : 'ENFORCED',
      metricLabel: `${pendingApprovals} pending · ${state.approvals.length} total gated`,
    },
    {
      code: 'ASI10',
      name: 'Rogue Agents & Audit Tampering',
      enforcementMechanism: 'SHA-256 Hash-Chained Audit Log + Quarantine + Kill Switch',
      status: state.company.emergencyStopped
        ? 'HALTED'
        : !chainStatus.valid
          ? 'ALERT'
          : 'ENFORCED',
      metricLabel: `${chainStatus.valid ? 'Chain Valid' : 'TAMPERED'} · ${quarantined} quarantined`,
    },
  ];
}

// ============================================================================
// UNIVERSAL WEBSITE SECURITY SHIELD (CorpOS v4.11.0)
// ============================================================================

export interface ManagedHostingHeadersOptions {
  allowYouTubeEmbeds?: boolean;
  extraImgHosts?: string[];
}

/**
 * Generates a strict Cloudflare Pages `_headers` file applied to EVERY website
 * deployed and managed-hosted by CorpOS.
 * - Restricts scripts/styles/fonts/images/frames cleanly and blocks `javascript:` & untrusted frames
 * - Enforces X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy, and HSTS
 */
export function generateManagedHostingSecurityHeaders(
  options: ManagedHostingHeadersOptions = {},
): string {
  const allowYouTube = options.allowYouTubeEmbeds !== false;
  const extraImg = Array.isArray(options.extraImgHosts)
    ? options.extraImgHosts
        .map((h) => String(h || '').trim())
        .filter((h) => /^https:\/\/[a-z0-9.-]+$/i.test(h))
    : [];

  const imgSrc = ['\'self\'', 'https:', 'data:', ...extraImg].join(' ');
  const frameSrc = allowYouTube
    ? 'https://www.youtube-nocookie.com https://www.youtube.com'
    : '\'none\'';

  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    `img-src ${imgSrc}`,
    "media-src 'self' https:",
    `frame-src ${frameSrc}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://wa.me",
    "frame-ancestors 'none'",
    'upgrade-insecure-requests',
  ].join('; ');

  return [
    '# CorpOS Universal Website Security Shield (Managed Hosting _headers)',
    '/*',
    `  Content-Security-Policy: ${csp}`,
    '  X-Frame-Options: DENY',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '  Permissions-Policy: camera=(), microphone=(), geolocation=()',
    '  Strict-Transport-Security: max-age=31536000; includeSubDomains',
    '',
  ].join('\n');
}

const SAFE_RELATIVE_ASSET_RE = /^(?:\.\/)?[A-Za-z0-9][A-Za-z0-9._/-]{0,240}$/;

/**
 * Strictly sanitizes media/resource URLs for generated CorpOS websites.
 * Allows ONLY:
 *   1. Valid `https://` URLs (without embedded credentials or XSS/control characters)
 *   2. Clean relative asset paths (`./...`, `assets/...`) with zero path traversal (`..`)
 * Strictly rejects `javascript:`, `vbscript:`, `data:`, `http:`, protocol-relative `//`,
 * HTML injection characters (`<`, `>`, `"`, `'`), and encoded scheme bypass attempts.
 */
export function sanitizeMediaUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 2048) return null;

  // Reject ASCII control characters, whitespace, quotes, backticks, angle brackets, or backslashes
  if (/[\u0000-\u0020\u007F<>"'`\\]/.test(trimmed)) return null;

  // Decode for defensive scheme inspection (blocks percent-encoded javascript:/data:/vbscript:)
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return null;
  }
  const normalizedCompact = decoded.replace(/[\u0000-\u0020]+/g, '').toLowerCase();
  if (
    normalizedCompact.startsWith('javascript:') ||
    normalizedCompact.startsWith('vbscript:') ||
    normalizedCompact.startsWith('data:') ||
    normalizedCompact.startsWith('blob:') ||
    normalizedCompact.startsWith('file:') ||
    normalizedCompact.startsWith('http:') ||
    normalizedCompact.startsWith('//')
  ) {
    return null;
  }

  // Case 1: Strict HTTPS URL
  if (/^https:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:') return null;
      if (!parsed.hostname || parsed.hostname.length > 253) return null;
      if (parsed.username || parsed.password) return null;
      const serialized = parsed.toString();
      if (/[\u0000-\u0020\u007F<>"'`]/.test(serialized)) return null;
      return serialized;
    } catch {
      return null;
    }
  }

  // Case 2: Clean relative asset path (e.g. "./assets/logo.png", "assets/clinic.webp")
  if (trimmed.includes('..') || trimmed.includes('//') || trimmed.includes(':')) {
    return null;
  }
  if (!SAFE_RELATIVE_ASSET_RE.test(trimmed)) {
    return null;
  }
  return trimmed;
}

interface NodeCryptoSubset {
  createHmac(
    algorithm: string,
    key: string | Uint8Array,
  ): {
    update(data: string): { digest(encoding: 'base64url'): string };
  };
  timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean;
}

function getNodeCryptoModule(): NodeCryptoSubset {
  const proc = (
    globalThis as {
      process?: { getBuiltinModule?: (id: string) => unknown };
    }
  ).process;
  const mod = proc?.getBuiltinModule?.('node:crypto') as NodeCryptoSubset | undefined;
  if (!mod || typeof mod.createHmac !== 'function' || typeof mod.timingSafeEqual !== 'function') {
    throw new Error('Node built-in crypto module is required for HMAC resource token signing.');
  }
  return mod;
}

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64UrlUtf8(input: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export interface ResourceTokenVerification {
  valid: boolean;
  siteSlug: string;
  resourceId: string | null;
  reason?: string;
}

/**
 * Signs a site-scoped resource identifier (table, slot, booking, order, page parameter)
 * using HMAC-SHA256 so URL parameters across CorpOS websites are tamper-proof (OWASP A01 Anti-IDOR).
 */
export function signResourceToken(
  siteSlug: string,
  resourceId: string,
  secret: string,
): string {
  const cleanSite = String(siteSlug || '').trim().toLowerCase();
  const cleanResource = String(resourceId || '').trim();
  const cleanSecret = String(secret || '');

  if (!cleanSite || !/^[a-z0-9][a-z0-9_-]{0,80}$/.test(cleanSite)) {
    throw new Error('Invalid siteSlug for resource token signing.');
  }
  if (!cleanResource || cleanResource.length > 256) {
    throw new Error('Invalid resourceId for resource token signing.');
  }
  if (!cleanSecret || cleanSecret.length < 8) {
    throw new Error('Signing secret must be at least 8 characters.');
  }

  const nodeCrypto = getNodeCryptoModule();
  const payload = encodeBase64UrlUtf8(cleanResource);
  const signature = nodeCrypto
    .createHmac('sha256', cleanSecret)
    .update(`corpos-res-v1:${cleanSite}:${cleanResource}`)
    .digest('base64url');
  return `${payload}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 resource token using constant-time `crypto.timingSafeEqual`
 * to prevent URL-bar tampering and cross-site token replay (OWASP A01 Anti-IDOR).
 */
export function verifyResourceToken(
  siteSlug: string,
  token: string,
  secret: string,
): ResourceTokenVerification {
  const cleanSite = String(siteSlug || '').trim().toLowerCase();
  const rawToken = String(token || '').trim();
  const cleanSecret = String(secret || '');

  if (!cleanSite || !rawToken || !cleanSecret) {
    return {
      valid: false,
      siteSlug: cleanSite,
      resourceId: null,
      reason: 'Missing siteSlug, token, or signing secret.',
    };
  }

  const parts = rawToken.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      valid: false,
      siteSlug: cleanSite,
      resourceId: null,
      reason: 'Malformed resource token format.',
    };
  }

  const [payloadB64, providedSig] = parts;
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(providedSig)) {
    return {
      valid: false,
      siteSlug: cleanSite,
      resourceId: null,
      reason: 'Invalid resource token signature encoding.',
    };
  }

  const decodedResource = decodeBase64UrlUtf8(payloadB64);
  if (!decodedResource) {
    return {
      valid: false,
      siteSlug: cleanSite,
      resourceId: null,
      reason: 'Invalid resource token payload encoding.',
    };
  }

  const nodeCrypto = getNodeCryptoModule();
  const expectedSig = nodeCrypto
    .createHmac('sha256', cleanSecret)
    .update(`corpos-res-v1:${cleanSite}:${decodedResource}`)
    .digest('base64url');

  const encoder = new TextEncoder();
  const providedBytes = encoder.encode(providedSig);
  const expectedBytes = encoder.encode(expectedSig);

  if (
    providedBytes.length !== expectedBytes.length ||
    !nodeCrypto.timingSafeEqual(providedBytes, expectedBytes)
  ) {
    return {
      valid: false,
      siteSlug: cleanSite,
      resourceId: null,
      reason: 'Resource token signature mismatch (tampered or cross-site replay blocked).',
    };
  }

  return {
    valid: true,
    siteSlug: cleanSite,
    resourceId: decodedResource,
  };
}

