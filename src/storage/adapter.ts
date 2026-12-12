/**
 * CorpOS v4.0.0-stage4a Storage Adapter Interface + Isomorphic In-Memory Reference Implementation.
 * BrowserAdapter (IndexedDB/localStorage) and SqliteAdapter (Node 24 node:sqlite)
 * both conform to this exact contract.
 */

import { createEmptyDepartmentRecord } from '../core/analytics.ts';
import { createDefaultCompanyBrain } from '../core/companyBrain.ts';
import { createDefaultRegistry } from '../core/registry.ts';
import { createAuditEntry, createDefaultMcpTools } from '../core/security.ts';
import { nowIso } from '../core/crypto.ts';
import type {
  AcademyScheduleState,
  AgencyDeal,
  Agent,
  AgentMessage,
  ApprovalTicket,
  AuditEntry,
  CompanyBrainEntry,
  CompanyState,
  ContentCalendarItem,
  CrmLead,
  DeadLetterItem,
  DealEvent,
  IntegrationRecord,
  InvoiceRecord,
  McpTool,
  Meeting,
  MemoryEntry,
  ObjectiveSpec,
  PersistedCorpState,
  PolicyRule,
  PromptVersion,
  ProviderId,
  QuotaRecord,
  SampleProject,
  ScheduledJob,
  SopUpgradeProposal,
  SystemHeartbeat,
  Task,
  TelegramCallbackRecord,
  ToolExecutionRecord,
} from '../core/types.ts';

export const PROVIDER_DAILY_LIMITS: Record<
  ProviderId,
  { requests: number; tokens: number; label: string }
> = {
  deterministic_offline: {
    requests: 100000,
    tokens: 10000000,
    label: 'Local Deterministic Engine (₹0)',
  },
  gemini_free: {
    requests: 1500,
    tokens: 1000000,
    label: 'Google Gemini Free Tier',
  },
  groq_free: {
    requests: 1000,
    tokens: 500000,
    label: 'Groq Free Tier',
  },
  cloudflare_ai: {
    requests: 1000,
    tokens: 300000,
    label: 'Cloudflare Workers AI Free',
  },
  openrouter_free: {
    requests: 200,
    tokens: 200000,
    label: 'OpenRouter :free Models',
  },
  local_llamacpp: {
    requests: 50000,
    tokens: 5000000,
    label: 'Local llama.cpp (127.0.0.1:8080)',
  },
};

export function todayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function createInitialQuotaRecords(timestamp = nowIso()): QuotaRecord[] {
  const dateKey = todayDateKey();
  const emptyDepts = createEmptyDepartmentRecord();
  return (Object.keys(PROVIDER_DAILY_LIMITS) as ProviderId[]).map((providerId) => ({
    id: `${providerId}:${dateKey}`,
    providerId,
    dateKey,
    requestsUsed: 0,
    dailyRequestLimit: PROVIDER_DAILY_LIMITS[providerId].requests,
    tokensUsed: 0,
    promptTokens: 0,
    completionTokens: 0,
    dailyTokenLimit: PROVIDER_DAILY_LIMITS[providerId].tokens,
    departmentTokens: { ...emptyDepts },
    lastLatencyMs: null,
    lastHttpStatus: null,
    lastError: null,
    rateLimitedUntil: null,
    updatedAt: timestamp,
  }));
}

export function createDefaultScheduledJobs(timestamp = nowIso()): ScheduledJob[] {
  return [
    {
      jobId: 'job-security-audit',
      name: 'Security & License Scan',
      cadence: 'daily',
      jobType: 'SECURITY_AUDIT',
      minAutonomyLevel: 1,
      enabled: true,
      lastRunAt: null,
      lastStatus: 'READY',
      nextRunAt: timestamp,
    },
    {
      jobId: 'job-quota-report',
      name: 'Free-Tier Quota Health Report',
      cadence: 'daily',
      jobType: 'QUOTA_REPORT',
      minAutonomyLevel: 1,
      enabled: true,
      lastRunAt: null,
      lastStatus: 'READY',
      nextRunAt: timestamp,
    },
    {
      jobId: 'job-daily-standup',
      name: 'Daily Blackboard Standup',
      cadence: 'daily',
      jobType: 'DAILY_STANDUP',
      minAutonomyLevel: 2,
      enabled: true,
      lastRunAt: null,
      lastStatus: 'READY',
      nextRunAt: timestamp,
    },
    {
      jobId: 'job-data-quality',
      name: 'Data Quality & Receipt Audit',
      cadence: 'daily',
      jobType: 'DATA_QUALITY_CHECK',
      minAutonomyLevel: 2,
      enabled: true,
      lastRunAt: null,
      lastStatus: 'READY',
      nextRunAt: timestamp,
    },
    {
      jobId: 'job-encrypted-backup',
      name: 'Encrypted SQLite VACUUM Backup',
      cadence: 'daily',
      jobType: 'ENCRYPTED_BACKUP',
      minAutonomyLevel: 3,
      enabled: true,
      lastRunAt: null,
      lastStatus: 'READY',
      nextRunAt: timestamp,
    },
  ];
}

export function createDefaultCrmLeads(timestamp = nowIso()): CrmLead[] {
  return [
    {
      leadId: 'lead-kestrel-labs',
      companyName: 'Kestrel Edge Labs',
      contactName: 'Riya Deshmukh',
      stage: 'QUALIFIED',
      score: 84,
      notes: 'Evaluating offline-first ARM64 developer governance tools for 18 engineers.',
      draftOutreach:
        'Hi Riya — sharing a concise technical brief on CorpOS v3.0.0 running on local SQLite with zero monthly cloud API spend. Happy to schedule a 15-minute walkthrough.',
      approvalId: null,
      consentGranted: true,
      optedOut: false,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      leadId: 'lead-northstar-oss',
      companyName: 'Northstar OSS Collective',
      contactName: 'Arjun Menon',
      stage: 'PROPOSAL_DRAFT',
      score: 76,
      notes: 'Interested in automated SPDX license scanning and SHA-256 audit chains.',
      draftOutreach:
        'Hi Arjun — attached is our draft proposal for read-only workspace license audits and hash-chained compliance logs.',
      approvalId: null,
      consentGranted: false,
      optedOut: false,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
}

export function createDefaultContentCalendar(timestamp = nowIso()): ContentCalendarItem[] {
  const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return [
    {
      itemId: 'cnt-zero-cost-arch',
      campaign: 'CorpOS v3.0 Launch',
      channel: 'Engineering Blog',
      title: 'Running a 29-Agent AI Corporation on Termux ARM64 at ₹0/Month',
      seoKeywords: 'termux arm64, node sqlite, autonomous agents, owasp asi01, zero cost ai',
      draftBody:
        'How CorpOS combines Node.js 24 built-in node:sqlite, SHA-256 audit chains, and ASI09 human approval gates under 120 MB RSS.',
      status: 'DRAFT',
      approvalId: null,
      scheduledFor: nextWeek,
      createdAt: timestamp,
    },
    {
      itemId: 'cnt-asi09-gate',
      campaign: 'Security Architecture Series',
      channel: 'GitHub Discussions',
      title: 'Why High-Risk Agent Actions Always Pause Even at Autonomy Level 4',
      seoKeywords: 'owasp agentic top 10, asi09 approval gate, anti-spoofing diff preview',
      draftBody:
        'A technical walkthrough of runtime-generated immutable action previews and why natural-language agent summaries are never trusted alone.',
      status: 'QA_REVIEW',
      approvalId: null,
      scheduledFor: nextWeek,
      createdAt: timestamp,
    },
  ];
}

export function createDefaultPolicyRules(timestamp = nowIso()): PolicyRule[] {
  return [
    {
      ruleId: 'pol-file-read',
      actionCategory: 'FILE_READ',
      minAutonomyLevel: 1,
      autoApprove: true,
      allowedScope: ['workspace/**', 'docs/**', 'src/**', 'tests/**'],
      maxPerDay: 500,
      financialLimitInr: 0,
      requiresVerification: false,
      rollbackStrategy: 'Read-only operation — no rollback required',
      escalationCondition: 'Access to protected secret path or cap exceeded',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-file-create',
      actionCategory: 'FILE_CREATE',
      minAutonomyLevel: 3,
      autoApprove: true,
      allowedScope: ['workspace/**', 'drafts/**', 'docs/**', 'src/**', 'tests/**'],
      maxPerDay: 50,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Delete newly created file via git clean',
      escalationCondition: 'Outside workspace scope or daily cap exceeded',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-file-edit',
      actionCategory: 'FILE_EDIT',
      minAutonomyLevel: 3,
      autoApprove: true,
      allowedScope: ['workspace/**', 'drafts/**', 'docs/**', 'src/**', 'tests/**'],
      maxPerDay: 80,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Revert edited file via git checkout',
      escalationCondition: 'Protected security/policy file or daily cap exceeded',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-file-delete',
      actionCategory: 'FILE_DELETE',
      minAutonomyLevel: 4,
      autoApprove: false,
      allowedScope: ['drafts/**', 'tmp/**'],
      maxPerDay: 10,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Restore file from git history or encrypted SQLite backup',
      escalationCondition: 'Destructive deletion requires Owner approval',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-git-commit',
      actionCategory: 'GIT_COMMIT',
      minAutonomyLevel: 3,
      autoApprove: true,
      allowedScope: [
        'branch:feature/*',
        'branch:chore/*',
        'branch:docs/*',
        'branch:corpos/auto-*',
        'repo:corpos',
      ],
      maxPerDay: 30,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Run git revert on commit SHA',
      escalationCondition: 'Protected branch target or daily cap exceeded',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-git-push',
      actionCategory: 'GIT_PUSH',
      minAutonomyLevel: 4,
      autoApprove: true,
      allowedScope: ['branch:feature/*', 'branch:staging', 'branch:corpos/auto-*'],
      maxPerDay: 15,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Push signed revert commit to remote feature branch',
      escalationCondition: 'Push to main/production requires Owner approval',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-git-pr',
      actionCategory: 'GIT_PR',
      minAutonomyLevel: 3,
      autoApprove: true,
      allowedScope: ['repo:corpos', 'branch:feature/*', 'branch:corpos/auto-*'],
      maxPerDay: 10,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Close Pull Request without merging',
      escalationCondition: 'PR modifies security/policy or CI workflows',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-code-deploy',
      actionCategory: 'CODE_DEPLOY',
      minAutonomyLevel: 5,
      autoApprove: false,
      allowedScope: ['env:staging'],
      maxPerDay: 3,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Redeploy previous verified artifact SHA',
      escalationCondition: 'Deployments always require Owner approval',
      lockedByOwner: true,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-email-send',
      actionCategory: 'EMAIL_SEND',
      minAutonomyLevel: 4,
      autoApprove: false,
      allowedScope: ['internal@corpos.local'],
      maxPerDay: 10,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Send corrective follow-up (external delivery irreversible)',
      escalationCondition: 'Outbound email always requires Owner approval',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-customer-comms',
      actionCategory: 'CUSTOMER_COMMS',
      minAutonomyLevel: 4,
      autoApprove: false,
      allowedScope: ['crm:drafts/*'],
      maxPerDay: 15,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Hold in CRM draft queue prior to Owner approval',
      escalationCondition: 'Customer outreach requires Owner approval',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-social-publish',
      actionCategory: 'SOCIAL_PUBLISH',
      minAutonomyLevel: 4,
      autoApprove: false,
      allowedScope: ['marketing:staging/*'],
      maxPerDay: 5,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Unpublish or archive social post immediately',
      escalationCondition: 'Public social publishing requires Owner approval',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-crm-modify',
      actionCategory: 'CRM_MODIFY',
      minAutonomyLevel: 3,
      autoApprove: true,
      allowedScope: ['crm:leads/*', 'crm:notes/*'],
      maxPerDay: 40,
      financialLimitInr: 0,
      requiresVerification: false,
      rollbackStrategy: 'Restore lead record from SHA-256 audit history',
      escalationCondition: 'Daily CRM mutation cap exceeded',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-invoice-prep',
      actionCategory: 'INVOICE_PREP',
      minAutonomyLevel: 3,
      autoApprove: true,
      allowedScope: ['finance:drafts/*'],
      maxPerDay: 20,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Void draft invoice record before issuance',
      escalationCondition: 'Any non-zero financial spend blocked immediately',
      lockedByOwner: false,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-financial-tx',
      actionCategory: 'FINANCIAL_TX',
      minAutonomyLevel: 5,
      autoApprove: false,
      allowedScope: ['finance:zero-spend-only'],
      maxPerDay: 0,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Hard blocked — ₹0 budget ceiling prevents execution',
      escalationCondition: 'Any estimated spend > ₹0 triggers DENY_SPEND_LIMIT',
      lockedByOwner: true,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-subscription-purchase',
      actionCategory: 'SUBSCRIPTION_PURCHASE',
      minAutonomyLevel: 5,
      autoApprove: false,
      allowedScope: ['finance:zero-spend-only'],
      maxPerDay: 0,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Hard blocked — ₹0 budget ceiling prevents paid plans',
      escalationCondition: 'Any paid subscription > ₹0 triggers DENY_SPEND_LIMIT',
      lockedByOwner: true,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-agent-create',
      actionCategory: 'AGENT_CREATE',
      minAutonomyLevel: 4,
      autoApprove: false,
      allowedScope: ['registry:draft'],
      maxPerDay: 2,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Quarantine and delete newly spawned agent record',
      escalationCondition: 'Hiring/creating agents requires Owner approval',
      lockedByOwner: true,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-agent-retire',
      actionCategory: 'AGENT_RETIRE',
      minAutonomyLevel: 4,
      autoApprove: false,
      allowedScope: ['registry:tier3'],
      maxPerDay: 2,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Reactivate retired agent status to ACTIVE',
      escalationCondition: 'Retiring agents requires Owner approval',
      lockedByOwner: true,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-security-policy-change',
      actionCategory: 'SECURITY_POLICY_CHANGE',
      minAutonomyLevel: 5,
      autoApprove: false,
      allowedScope: ['owner-only'],
      maxPerDay: 0,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Restore signed policy_rules snapshot and verify audit chain',
      escalationCondition: 'Unbreakable Self-Modification Lock — always requires Owner approval even at L5',
      lockedByOwner: true,
      updatedAt: timestamp,
    },
    {
      ruleId: 'pol-production-config-change',
      actionCategory: 'PRODUCTION_CONFIG_CHANGE',
      minAutonomyLevel: 5,
      autoApprove: false,
      allowedScope: ['owner-only'],
      maxPerDay: 0,
      financialLimitInr: 0,
      requiresVerification: true,
      rollbackStrategy: 'Restore verified production configuration from encrypted backup',
      escalationCondition: 'Unbreakable Self-Modification Lock — always requires Owner approval even at L5',
      lockedByOwner: true,
      updatedAt: timestamp,
    },
  ];
}

export function createDefaultIntegrations(timestamp = nowIso()): IntegrationRecord[] {
  return [
    {
      integrationId: 'github',
      name: 'GitHub REST API',
      category: 'vcs',
      authType: 'PAT',
      requiredEnv: ['CORPOS_GITHUB_TOKEN'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 Free Tier', limit: '5,000 req/hr' },
      updatedAt: timestamp,
    },
    {
      integrationId: 'telegram',
      name: 'Telegram Owner Bot',
      category: 'messaging',
      authType: 'BOT_TOKEN',
      requiredEnv: ['CORPOS_TELEGRAM_BOT_TOKEN', 'CORPOS_TELEGRAM_CHAT_ID'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 Free Bot API', ownerLock: true },
      updatedAt: timestamp,
    },
    {
      integrationId: 'cloudflare_edge',
      name: 'Cloudflare Edge Workers',
      category: 'edge',
      authType: 'API_KEY',
      requiredEnv: ['CORPOS_CF_TOKEN', 'CORPOS_CF_ACCOUNT_ID'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 Free Tier', limit: '100k req/day' },
      updatedAt: timestamp,
    },
    {
      integrationId: 'gemini_free',
      name: 'Google Gemini Free Tier',
      category: 'llm',
      authType: 'API_KEY',
      requiredEnv: ['CORPOS_GEMINI_KEY'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 Free Tier', limit: '1,500 req/day' },
      updatedAt: timestamp,
    },
    {
      integrationId: 'groq_free',
      name: 'Groq Free Tier',
      category: 'llm',
      authType: 'API_KEY',
      requiredEnv: ['CORPOS_GROQ_KEY'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 Free Tier', limit: '1,000 req/day' },
      updatedAt: timestamp,
    },
    {
      integrationId: 'cloudflare_ai',
      name: 'Cloudflare Workers AI',
      category: 'llm',
      authType: 'API_KEY',
      requiredEnv: ['CORPOS_CF_TOKEN', 'CORPOS_CF_ACCOUNT_ID'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 Free Tier', limit: '10,000 neurons/day' },
      updatedAt: timestamp,
    },
    {
      integrationId: 'openrouter_free',
      name: 'OpenRouter :free Models',
      category: 'llm',
      authType: 'API_KEY',
      requiredEnv: ['CORPOS_OPENROUTER_KEY'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 :free Tier', limit: '200 req/day' },
      updatedAt: timestamp,
    },
    {
      integrationId: 'local_llamacpp',
      name: 'Local llama.cpp Server',
      category: 'llm',
      authType: 'LOCAL_HTTP',
      requiredEnv: ['CORPOS_LLAMACPP_URL'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 Offline Local', endpoint: '127.0.0.1:8080' },
      updatedAt: timestamp,
    },
    {
      integrationId: 'tavily_search',
      name: 'Tavily Research Search',
      category: 'search',
      authType: 'API_KEY',
      requiredEnv: ['CORPOS_TAVILY_KEY'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 Free Tier', limit: '1,000 searches/mo' },
      updatedAt: timestamp,
    },
    {
      integrationId: 'gmail_oauth',
      name: 'Gmail OAuth Workspace',
      category: 'workspace',
      authType: 'OAUTH2',
      requiredEnv: ['CORPOS_GMAIL_TOKEN'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 Free Quota', scope: 'gmail.readonly+drafts' },
      updatedAt: timestamp,
    },
    {
      integrationId: 'youtube_oauth',
      name: 'YouTube Data OAuth',
      category: 'media',
      authType: 'OAUTH2',
      requiredEnv: ['CORPOS_YOUTUBE_TOKEN'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 Free Quota', limit: '10,000 units/day' },
      updatedAt: timestamp,
    },
    {
      integrationId: 'whatsapp_cloud',
      name: 'WhatsApp Cloud API (Meta)',
      category: 'messaging',
      authType: 'API_KEY',
      requiredEnv: ['CORPOS_WHATSAPP_TOKEN', 'CORPOS_WHATSAPP_PHONE_ID'],
      status: 'DISCONNECTED',
      lastTestedAt: null,
      lastError: null,
      quotaSummary: { tier: '₹0 Free Service Tier', provider: 'Meta Graph API' },
      updatedAt: timestamp,
    },
  ];
}

export async function createBootstrapState(
  companyName = 'CorpOS Autonomous HQ',
): Promise<PersistedCorpState> {
  const timestamp = nowIso();
  const { agents, promptVersions } = await createDefaultRegistry(timestamp);
  const mcpTools = await createDefaultMcpTools(timestamp);
  const quotaRecords = createInitialQuotaRecords(timestamp);
  const scheduledJobs = createDefaultScheduledJobs(timestamp);
  const crmLeads = createDefaultCrmLeads(timestamp);
  const contentCalendar = createDefaultContentCalendar(timestamp);
  const policyRules = createDefaultPolicyRules(timestamp);
  const integrations = createDefaultIntegrations(timestamp);

  const company: CompanyState = {
    id: 'singleton',
    companyName,
    autonomyLevel: 2,
    emergencyStopped: false,
    emergencyReason: null,
    degradedOfflineMode: false,
    activeProvider: 'deterministic_offline',
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  const sampleProjects = createDefaultSampleProjects(timestamp);
  const companyBrain = createDefaultCompanyBrain(timestamp);

  const initAudit = await createAuditEntry({
    prevEntry: undefined,
    actorId: 'system',
    eventType: 'SYSTEM_INIT',
    targetId: 'corpos-v4.0.0',
    outcome: 'INFO',
    details: `Initialized CorpOS v4.2.0 with 12 departments, ${agents.length} signed agents, ${mcpTools.length} signed MCP tools, ${policyRules.length} L0–L5 policy rules, ${integrations.length} integrations, ${sampleProjects.length} sample projects, ${companyBrain.length} Company Brain rules, and zero-cost Deterministic Offline Mode.`,
    timestamp,
  });

  const seedMemory: MemoryEntry[] = [
    {
      id: 'mem-charter-01',
      namespace: 'company_public',
      authorAgentId: 'exec-ceo',
      title: 'CorpOS Operating Charter & ₹0/Month Mandate',
      content:
        'All operations default to Local Deterministic / Offline Mode at ₹0/month. Optional BYOK free-tier adapters fail over automatically without ever billing.',
      trustLevel: 'VERIFIED_INTERNAL',
      tags: ['charter', 'budget', 'offline'],
      expiresAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'mem-sec-policy-01',
      namespace: 'dept_shared:cybersecurity',
      authorAgentId: 'sec-ciso',
      title: 'OWASP ASI01–ASI10 Mandatory Enforcement Baseline',
      content:
        'Default-deny RBAC, MCP schema SHA-256 verification, Pre-Model DLP scanning, independent QA verification, and anti-spoofing human approval previews are permanently enabled.',
      trustLevel: 'VERIFIED_INTERNAL',
      tags: ['owasp', 'security', 'asi01-asi10'],
      expiresAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
    {
      id: 'mem-rnd-ext-01',
      namespace: 'dept_shared:rnd',
      authorAgentId: 'rnd-researcher',
      title: 'External A2A v1.0 Interop Notes (Unverified Feed)',
      content:
        'Summary of external A2A v1.0 AgentCard recommendations. Tagged EXTERNAL_UNTRUSTED until reviewed by Forge CTO and Aegis CISO.',
      trustLevel: 'EXTERNAL_UNTRUSTED',
      tags: ['a2a', 'external', 'research'],
      expiresAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];

  return {
    company,
    agents,
    promptVersions,
    mcpTools,
    objectives: [],
    tasks: [],
    messages: [],
    meetings: [],
    approvals: [],
    memoryEntries: seedMemory,
    quotaRecords,
    crmLeads,
    invoices: [],
    contentCalendar,
    scheduledJobs,
    policyRules,
    integrations,
    deadLetterQueue: [],
    toolExecutions: [],
    systemHeartbeats: [],
    sampleProjects,
    agencyDeals: [],
    dealEvents: [],
    companyBrain,
    sopUpgradeProposals: [],
    auditLog: [initAudit],
  };
}

export function createDefaultSampleProjects(timestamp = nowIso()): SampleProject[] {
  return [
    {
      sampleId: 'sample-pocketpdf',
      title: 'PocketPDF',
      niche: 'productivity / pdf tools / document workflows',
      summary:
        'Offline-first mobile & web PDF merger, compressor, and signer with zero backend fees.',
      demoUrl: 'https://demo.corpos.local/pocketpdf',
      outcomesText:
        'Cut client document processing latency under 400ms locally with ₹0/month hosting cost.',
      createdAt: timestamp,
    },
    {
      sampleId: 'sample-corpos',
      title: 'CorpOS Autonomous HQ',
      niche: 'ai automation / b2b saas / agency ops',
      summary:
        '32-agent local-first autonomous operations cockpit with OWASP ASI01-ASI10 guardrails and Telegram 1-click approvals.',
      demoUrl: 'https://demo.corpos.local/corpos',
      outcomesText:
        'Automated lead intake, QA verification, and invoice drafting under 120 MB RAM at ₹0/month runtime.',
      createdAt: timestamp,
    },
    {
      sampleId: 'sample-clinic-site',
      title: 'Sample Clinic Site',
      niche: 'healthcare / local clinics / dental / booking',
      summary:
        'Fast mobile-first clinic website with instant slot booking, service pricing cards, and reminder flows.',
      demoUrl: 'https://demo.corpos.local/clinic-site',
      outcomesText:
        'Reduced appointment no-shows by 38% and doubled direct mobile patient bookings within 30 days.',
      createdAt: timestamp,
    },
  ];
}

export interface StorageAdapter {
  init(): Promise<PersistedCorpState>;
  getState(): PersistedCorpState;
  reloadFromDisk?(): PersistedCorpState;
  saveState(next: PersistedCorpState): Promise<void>;
  saveCompany(company: CompanyState): Promise<void>;
  upsertAgent(agent: Agent): Promise<void>;
  addPromptVersion(pv: PromptVersion): Promise<void>;
  upsertMcpTool(tool: McpTool): Promise<void>;
  upsertObjective(obj: ObjectiveSpec): Promise<void>;
  upsertTask(task: Task): Promise<void>;
  appendMessage(msg: AgentMessage): Promise<void>;
  appendMeeting(meeting: Meeting): Promise<void>;
  upsertApproval(ticket: ApprovalTicket): Promise<void>;
  upsertMemory(entry: MemoryEntry): Promise<void>;
  searchMemory(query: string): MemoryEntry[];
  upsertQuota(quota: QuotaRecord): Promise<void>;
  upsertCrmLead(lead: CrmLead): Promise<void>;
  upsertInvoice(invoice: InvoiceRecord): Promise<void>;
  upsertContentItem(item: ContentCalendarItem): Promise<void>;
  upsertScheduledJob(job: ScheduledJob): Promise<void>;
  upsertPolicyRule(rule: PolicyRule): Promise<void>;
  upsertIntegration(integration: IntegrationRecord): Promise<void>;
  upsertDlqItem(item: DeadLetterItem): Promise<void>;
  appendToolExecution(exec: ToolExecutionRecord): Promise<void>;
  appendHeartbeat(hb: SystemHeartbeat): Promise<void>;
  upsertSampleProject(sample: SampleProject): Promise<void>;
  upsertAgencyDeal(deal: AgencyDeal): Promise<void>;
  appendDealEvent(event: DealEvent): Promise<void>;
  getDealEvents(dealId?: string): DealEvent[];
  getTelegramCallback(callbackQueryId: string): TelegramCallbackRecord | null;
  recordTelegramCallback(record: TelegramCallbackRecord): Promise<void>;
  getTelegramState(key: string): string | null;
  setTelegramState(key: string, value: string): Promise<void>;
  upsertCompanyBrainEntry(entry: CompanyBrainEntry): Promise<void>;
  upsertSopUpgradeProposal(proposal: SopUpgradeProposal): Promise<void>;
  listSopUpgradeProposals(targetAgentId?: string): SopUpgradeProposal[];
  getAcademyQuotaUsage(dateKey: string): number;
  incrementAcademyQuotaUsage(dateKey: string, amount?: number): Promise<number>;
  getAcademyScheduleState(): AcademyScheduleState | null;
  saveAcademyScheduleState(scheduleState: AcademyScheduleState): Promise<void>;
  getOwnerDailyScheduleRow?(dateIst: string): Record<string, unknown> | null;
  upsertOwnerDailyScheduleRow?(row: Record<string, unknown>): Record<string, unknown> | null;
  enqueueOwnerNotificationRow?(row: Record<string, unknown>): void;
  listUndeliveredOwnerNotifications?(): Array<Record<string, unknown>>;
  markOwnerNotificationsDelivered?(ids: string[], deliveredAt?: string): number;
  appendAudit(entry: AuditEntry): Promise<void>;
  reset(): Promise<PersistedCorpState>;
}

export class InMemoryStorageAdapter implements StorageAdapter {
  private state: PersistedCorpState | null = null;
  private telegramCallbacks = new Map<string, TelegramCallbackRecord>();
  private telegramState = new Map<string, string>();
  private academyQuota = new Map<string, number>();
  private academyScheduleState: AcademyScheduleState | null = null;
  private ownerSchedules = new Map<string, Record<string, unknown>>();
  private queuedOwnerNotifications = new Map<string, Record<string, unknown>>();

  async init(): Promise<PersistedCorpState> {
    if (!this.state) {
      this.state = await createBootstrapState();
    }
    return this.getState();
  }

  getState(): PersistedCorpState {
    if (!this.state) {
      throw new Error('StorageAdapter not initialized. Call init() first.');
    }
    return this.state;
  }

  async saveState(next: PersistedCorpState): Promise<void> {
    this.state = next;
  }

  async saveCompany(company: CompanyState): Promise<void> {
    this.getState().company = company;
  }

  async upsertAgent(agent: Agent): Promise<void> {
    const s = this.getState();
    const idx = s.agents.findIndex((a) => a.id === agent.id);
    if (idx >= 0) s.agents[idx] = agent;
    else s.agents.push(agent);
  }

  async addPromptVersion(pv: PromptVersion): Promise<void> {
    this.getState().promptVersions.push(pv);
  }

  async upsertMcpTool(tool: McpTool): Promise<void> {
    const s = this.getState();
    const idx = s.mcpTools.findIndex((t) => t.name === tool.name);
    if (idx >= 0) s.mcpTools[idx] = tool;
    else s.mcpTools.push(tool);
  }

  async upsertObjective(obj: ObjectiveSpec): Promise<void> {
    const s = this.getState();
    const idx = s.objectives.findIndex((o) => o.id === obj.id);
    if (idx >= 0) s.objectives[idx] = obj;
    else s.objectives.unshift(obj);
  }

  async upsertTask(task: Task): Promise<void> {
    const s = this.getState();
    const idx = s.tasks.findIndex((t) => t.id === task.id);
    if (idx >= 0) s.tasks[idx] = task;
    else s.tasks.push(task);
  }

  async appendMessage(msg: AgentMessage): Promise<void> {
    this.getState().messages.push(msg);
  }

  async appendMeeting(meeting: Meeting): Promise<void> {
    this.getState().meetings.unshift(meeting);
  }

  async upsertApproval(ticket: ApprovalTicket): Promise<void> {
    const s = this.getState();
    const idx = s.approvals.findIndex((a) => a.id === ticket.id);
    if (idx >= 0) s.approvals[idx] = ticket;
    else s.approvals.unshift(ticket);
  }

  async upsertMemory(entry: MemoryEntry): Promise<void> {
    const s = this.getState();
    const idx = s.memoryEntries.findIndex((m) => m.id === entry.id);
    if (idx >= 0) s.memoryEntries[idx] = entry;
    else s.memoryEntries.unshift(entry);
  }

  searchMemory(query: string): MemoryEntry[] {
    const q = query.trim().toLowerCase();
    if (!q) return [...this.getState().memoryEntries];
    return this.getState().memoryEntries.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q)) ||
        m.namespace.toLowerCase().includes(q),
    );
  }

  async upsertQuota(quota: QuotaRecord): Promise<void> {
    const s = this.getState();
    const idx = s.quotaRecords.findIndex((q) => q.id === quota.id);
    if (idx >= 0) s.quotaRecords[idx] = quota;
    else s.quotaRecords.push(quota);
  }

  async upsertCrmLead(lead: CrmLead): Promise<void> {
    const s = this.getState();
    const idx = s.crmLeads.findIndex((l) => l.leadId === lead.leadId);
    if (idx >= 0) s.crmLeads[idx] = lead;
    else s.crmLeads.unshift(lead);
  }

  async upsertInvoice(invoice: InvoiceRecord): Promise<void> {
    const s = this.getState();
    const idx = s.invoices.findIndex((inv) => inv.invoiceId === invoice.invoiceId);
    if (idx >= 0) s.invoices[idx] = invoice;
    else s.invoices.unshift(invoice);
  }

  async upsertContentItem(item: ContentCalendarItem): Promise<void> {
    const s = this.getState();
    const idx = s.contentCalendar.findIndex((c) => c.itemId === item.itemId);
    if (idx >= 0) s.contentCalendar[idx] = item;
    else s.contentCalendar.unshift(item);
  }

  async upsertScheduledJob(job: ScheduledJob): Promise<void> {
    const s = this.getState();
    const idx = s.scheduledJobs.findIndex((j) => j.jobId === job.jobId);
    if (idx >= 0) s.scheduledJobs[idx] = job;
    else s.scheduledJobs.push(job);
  }

  async upsertPolicyRule(rule: PolicyRule): Promise<void> {
    const s = this.getState();
    const idx = s.policyRules.findIndex((r) => r.actionCategory === rule.actionCategory);
    if (idx >= 0) s.policyRules[idx] = rule;
    else s.policyRules.push(rule);
  }

  async upsertIntegration(integration: IntegrationRecord): Promise<void> {
    const s = this.getState();
    const idx = s.integrations.findIndex(
      (i) => i.integrationId === integration.integrationId,
    );
    if (idx >= 0) s.integrations[idx] = integration;
    else s.integrations.push(integration);
  }

  async upsertDlqItem(item: DeadLetterItem): Promise<void> {
    const s = this.getState();
    const idx = s.deadLetterQueue.findIndex((d) => d.dlqId === item.dlqId);
    if (idx >= 0) s.deadLetterQueue[idx] = item;
    else s.deadLetterQueue.unshift(item);
  }

  async appendToolExecution(exec: ToolExecutionRecord): Promise<void> {
    this.getState().toolExecutions.unshift(exec);
  }

  async appendHeartbeat(hb: SystemHeartbeat): Promise<void> {
    this.getState().systemHeartbeats.unshift(hb);
  }

  async upsertSampleProject(sample: SampleProject): Promise<void> {
    const s = this.getState();
    const idx = s.sampleProjects.findIndex((p) => p.sampleId === sample.sampleId);
    if (idx >= 0) s.sampleProjects[idx] = sample;
    else s.sampleProjects.unshift(sample);
  }

  async upsertAgencyDeal(deal: AgencyDeal): Promise<void> {
    const s = this.getState();
    const idx = s.agencyDeals.findIndex((d) => d.dealId === deal.dealId);
    if (idx >= 0) s.agencyDeals[idx] = deal;
    else s.agencyDeals.unshift(deal);
  }

  async appendDealEvent(event: DealEvent): Promise<void> {
    const s = this.getState();
    if (!Array.isArray(s.dealEvents)) s.dealEvents = [];
    if (!s.dealEvents.some((e) => e.id === event.id)) {
      s.dealEvents.push(event);
    }
  }

  getDealEvents(dealId?: string): DealEvent[] {
    const all = this.getState().dealEvents || [];
    return dealId ? all.filter((e) => e.dealId === dealId) : [...all];
  }

  getTelegramCallback(callbackQueryId: string): TelegramCallbackRecord | null {
    return this.telegramCallbacks.get(callbackQueryId) ?? null;
  }

  async recordTelegramCallback(record: TelegramCallbackRecord): Promise<void> {
    this.telegramCallbacks.set(record.callbackQueryId, record);
  }

  getTelegramState(key: string): string | null {
    return this.telegramState.get(key) ?? null;
  }

  async setTelegramState(key: string, value: string): Promise<void> {
    this.telegramState.set(key, value);
  }

  async upsertCompanyBrainEntry(entry: CompanyBrainEntry): Promise<void> {
    const s = this.getState();
    if (!Array.isArray(s.companyBrain)) s.companyBrain = [];
    const idx = s.companyBrain.findIndex((b) => b.id === entry.id);
    if (idx >= 0) s.companyBrain[idx] = entry;
    else s.companyBrain.unshift(entry);
  }

  async upsertSopUpgradeProposal(proposal: SopUpgradeProposal): Promise<void> {
    const s = this.getState();
    if (!Array.isArray(s.sopUpgradeProposals)) s.sopUpgradeProposals = [];
    const idx = s.sopUpgradeProposals.findIndex((p) => p.id === proposal.id);
    if (idx >= 0) s.sopUpgradeProposals[idx] = proposal;
    else s.sopUpgradeProposals.unshift(proposal);
  }

  listSopUpgradeProposals(targetAgentId?: string): SopUpgradeProposal[] {
    const all = this.getState().sopUpgradeProposals || [];
    return targetAgentId
      ? all.filter((p) => p.targetAgentId === targetAgentId)
      : [...all];
  }

  getAcademyQuotaUsage(dateKey: string): number {
    return this.academyQuota.get(dateKey) ?? 0;
  }

  async incrementAcademyQuotaUsage(dateKey: string, amount = 1): Promise<number> {
    const next = (this.academyQuota.get(dateKey) ?? 0) + Math.max(0, Math.floor(amount));
    this.academyQuota.set(dateKey, next);
    return next;
  }

  getAcademyScheduleState(): AcademyScheduleState | null {
    return this.academyScheduleState ? { ...this.academyScheduleState } : null;
  }

  async saveAcademyScheduleState(scheduleState: AcademyScheduleState): Promise<void> {
    this.academyScheduleState = { ...scheduleState };
  }

  getOwnerDailyScheduleRow(dateIst: string): Record<string, unknown> | null {
    const found = this.ownerSchedules.get(dateIst);
    return found ? { ...found } : null;
  }

  upsertOwnerDailyScheduleRow(row: Record<string, unknown>): Record<string, unknown> {
    const key = String(row.dateIst);
    const prev = this.ownerSchedules.get(key);
    const merged: Record<string, unknown> = {
      ...row,
      nightlyPromptSentAt:
        row.nightlyPromptSentAt ?? (prev?.nightlyPromptSentAt as string | null) ?? null,
      updatedAt: (row.updatedAt as string) || nowIso(),
    };
    this.ownerSchedules.set(key, merged);
    return { ...merged };
  }

  enqueueOwnerNotificationRow(row: Record<string, unknown>): void {
    const key = String(row.id);
    this.queuedOwnerNotifications.set(key, { ...row, deliveredAt: row.deliveredAt ?? null });
  }

  listUndeliveredOwnerNotifications(): Array<Record<string, unknown>> {
    return [...this.queuedOwnerNotifications.values()]
      .filter((r) => !r.deliveredAt)
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  }

  markOwnerNotificationsDelivered(ids: string[], deliveredAt = nowIso()): number {
    let count = 0;
    for (const id of ids) {
      const existing = this.queuedOwnerNotifications.get(id);
      if (existing && !existing.deliveredAt) {
        existing.deliveredAt = deliveredAt;
        count += 1;
      }
    }
    return count;
  }

  async appendAudit(entry: AuditEntry): Promise<void> {
    this.getState().auditLog.push(entry);
  }

  async reset(): Promise<PersistedCorpState> {
    this.telegramCallbacks.clear();
    this.telegramState.clear();
    this.academyQuota.clear();
    this.academyScheduleState = null;
    this.ownerSchedules.clear();
    this.queuedOwnerNotifications.clear();
    this.state = await createBootstrapState();
    return this.getState();
  }
}
