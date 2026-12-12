/**
 * CorpOS v4.0.0 Core Domain Models (100% Isomorphic TypeScript).
 * Supports 12 Departments, 29 Specialized Agents, Policy Engine (L0–L5),
 * Central Tool Execution Engine & DLQ, Connection Center (11 integrations),
 * Live Cited Research Engine, Sandboxed Code Runner & Rollback, GitHub PR Pipeline,
 * Proactive AI CEO & Watchdog, Gmail/YouTube OAuth Adapters, 3-Business-Model Studios,
 * Local CRM + Invoices, Marketing Content Calendar, Autonomous Scheduler, and A2A v1.0 Bridge.
 */

export type AutonomyLevel = 0 | 1 | 2 | 3 | 4 | 5;

export type DepartmentId =
  | 'executive'
  | 'operations'
  | 'hr'
  | 'cybersecurity'
  | 'engineering'
  | 'finance'
  | 'marketing'
  | 'sales'
  | 'rnd'
  | 'legal_compliance'
  | 'product_design'
  | 'data_bi';

export type AgentStatus = 'ACTIVE' | 'PAUSED' | 'QUARANTINED';

export type AgentTier = 1 | 2 | 3;

export interface CapabilityManifest {
  version: string;
  agentId: string;
  allowedTools: string[];
  memoryNamespaces: string[];
  allowedReceivers: string[];
  perTaskTokenCap: number;
  canVerifyOthers: boolean;
  signatureSha256: string;
}

/**
 * A2A (Agent-to-Agent) Protocol v1.0 AgentCard descriptor.
 */
export interface AgentCard {
  protocolVersion: '1.0';
  agentId: string;
  name: string;
  title: string;
  department: DepartmentId;
  description: string;
  endpoint: string;
  skills: Array<{
    id: string;
    name: string;
    description: string;
  }>;
  authentication: {
    scheme: 'corpos-task-token-sha256';
    requiredScopes: string[];
  };
  manifestSha256: string;
}

export interface PromptVersion {
  id: string;
  agentId: string;
  version: number;
  label: string;
  systemPrompt: string;
  authoredBy: string;
  createdAt: string;
  promptSha256: string;
}

export interface AgentSopContract {
  version: string;
  mission: string;
  inputContract: string[];
  stepByStepSop: string[];
  hardConstraints: string[];
  outputContract: string;
  selfCheckRubric: string[];
}

export interface Agent {
  id: string;
  name: string;
  title: string;
  department: DepartmentId;
  departmentLabel: string;
  managerId: string | null;
  tier: AgentTier;
  status: AgentStatus;
  activePromptVersion: number;
  manifest: CapabilityManifest;
  agentCard: AgentCard;
  sopContract?: AgentSopContract;
  createdAt: string;
  updatedAt: string;
}

export type RiskCategory =
  | 'LOW'
  | 'MEDIUM'
  | 'DEPLOY'
  | 'SECURITY_POLICY'
  | 'HIRE_AGENT'
  | 'EXTERNAL_COMMS'
  | 'DELETE'
  | 'FINANCE';

export const HIGH_RISK_CATEGORIES: ReadonlySet<RiskCategory> = new Set([
  'DEPLOY',
  'SECURITY_POLICY',
  'HIRE_AGENT',
  'EXTERNAL_COMMS',
  'DELETE',
  'FINANCE',
]);

export interface McpTool {
  name: string;
  description: string;
  riskCategory: RiskCategory;
  parametersSchema: Record<string, unknown>;
  schemaSha256: string;
  enabled: boolean;
  registeredAt: string;
}

export interface ObjectiveSpec {
  id: string;
  idempotencyKey: string;
  title: string;
  description: string;
  requestedBy: string;
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'CRITICAL';
  autonomySnapshot: AutonomyLevel;
  status: 'ACTIVE' | 'AWAITING_APPROVAL' | 'COMPLETED' | 'HALTED';
  specSha256: string;
  createdAt: string;
  updatedAt: string;
}

export type TaskStatus =
  | 'PROPOSED'
  | 'APPROVED'
  | 'QUEUED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'VERIFIED'
  | 'FAILED'
  | 'ESCALATED';

export interface VerificationReceipt {
  verifiedBy: string;
  verifiedAt: string;
  checksPassed: string[];
  artifactSha256: string;
  receiptSha256: string;
  notes: string;
}

export interface Task {
  id: string;
  objectiveId: string;
  idempotencyKey: string;
  title: string;
  description: string;
  department: DepartmentId;
  assignedAgentId: string;
  createdByAgentId: string;
  status: TaskStatus;
  riskCategory: RiskCategory;
  tokenBudget: number;
  tokensUsed: number;
  artifact: string | null;
  artifactSha256: string | null;
  verificationReceipt: VerificationReceipt | null;
  approvalTicketId: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentMessage {
  id: string;
  correlationId: string;
  fromAgentId: string;
  toAgentId: string;
  intent: 'DELEGATE' | 'REPORT' | 'VERIFY_REQUEST' | 'SECURITY_ALERT' | 'BRIEF';
  payload: string;
  hopCount: number;
  maxHops: number;
  tokenCost: number;
  status: 'DELIVERED' | 'BLOCKED_LOOP' | 'BLOCKED_RBAC' | 'BLOCKED_BUDGET';
  createdAt: string;
}

export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface ApprovalTicket {
  id: string;
  taskId: string;
  objectiveId: string;
  requestedByAgentId: string;
  riskCategory: RiskCategory;
  /** Editable/generated natural-language explanation from the requesting agent */
  agentSummary: string;
  /** Runtime-generated exact diff/command/URI uneditable by any LLM (ASI09) */
  rawActionPreview: string;
  rawPreviewSha256: string;
  targetResource: string;
  status: ApprovalStatus;
  decidedBy: string | null;
  decisionNote: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface MeetingSnapshot {
  capturedAt: string;
  totalAgents: number;
  activeAgents: number;
  quarantinedAgents: number;
  tasksByStatus: Record<TaskStatus, number>;
  pendingApprovals: number;
  securityDenies24h: number;
  dlpBlocks24h: number;
  quotaUsedPercent: number;
  degradedOffline: boolean;
  llmTokensUsedForSnapshot: 0;
}

export interface MeetingBrief {
  agentId: string;
  agentName: string;
  department: DepartmentId;
  summary: string;
  blockers: string[];
  proposedActions: string[];
  tokensUsed: number;
}

export interface Meeting {
  id: string;
  type: 'DAILY_STANDUP' | 'EXECUTIVE_REVIEW';
  title: string;
  snapshot: MeetingSnapshot;
  briefs: MeetingBrief[];
  ceoMinutes: string;
  decisions: string[];
  createdTaskIds: string[];
  totalTokensUsed: number;
  createdAt: string;
}

export type MemoryTrustLevel =
  | 'VERIFIED_INTERNAL'
  | 'AGENT_DRAFT'
  | 'EXTERNAL_UNTRUSTED';

export interface MemoryEntry {
  id: string;
  namespace: string;
  authorAgentId: string;
  title: string;
  content: string;
  trustLevel: MemoryTrustLevel;
  tags: string[];
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ProviderId =
  | 'deterministic_offline'
  | 'gemini_free'
  | 'groq_free'
  | 'cloudflare_ai'
  | 'openrouter_free'
  | 'local_llamacpp';

export interface QuotaRecord {
  id: string;
  providerId: ProviderId;
  dateKey: string;
  requestsUsed: number;
  dailyRequestLimit: number;
  tokensUsed: number;
  promptTokens: number;
  completionTokens: number;
  dailyTokenLimit: number;
  departmentTokens: Record<DepartmentId, number>;
  lastLatencyMs: number | null;
  lastHttpStatus: number | null;
  lastError: string | null;
  rateLimitedUntil: string | null;
  updatedAt: string;
}

export type CrmLeadStage =
  | 'NEW'
  | 'QUALIFIED'
  | 'PROPOSAL_DRAFT'
  | 'OWNER_APPROVED'
  | 'CLOSED';

export type OmnichannelPrimaryChannel =
  | 'EMAIL'
  | 'PHONE_WHATSAPP_DUAL'
  | 'SOCIAL_DM_HANDOFF'
  | 'NONE';

export interface CrmLead {
  leadId: string;
  companyName: string;
  contactName: string;
  stage: CrmLeadStage;
  score: number;
  notes: string;
  draftOutreach: string;
  approvalId: string | null;
  consentGranted?: boolean;
  optedOut?: boolean;
  primaryChannel?: OmnichannelPrimaryChannel | null;
  whatsappE164?: string | null;
  socialHandle?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type InvoiceStatus =
  | 'DRAFT'
  | 'OWNER_APPROVED'
  | 'SENT'
  | 'PAID'
  | 'CANCELLED';

export interface InvoiceLineItem {
  description: string;
  quantity: number;
  unitPriceInr: number;
}

export interface InvoiceRecord {
  invoiceId: string;
  leadId: string | null;
  clientName: string;
  amountInr: number;
  currency: string;
  lineItems: InvoiceLineItem[];
  status: InvoiceStatus;
  dueDate: string;
  createdAt: string;
}

export type ContentCalendarStatus =
  | 'DRAFT'
  | 'QA_REVIEW'
  | 'OWNER_APPROVED'
  | 'PUBLISHED';

export interface ContentCalendarItem {
  itemId: string;
  campaign: string;
  channel: string;
  title: string;
  seoKeywords: string;
  draftBody: string;
  status: ContentCalendarStatus;
  approvalId: string | null;
  scheduledFor: string | null;
  createdAt: string;
}

export type ScheduledJobType =
  | 'DAILY_STANDUP'
  | 'SECURITY_AUDIT'
  | 'QUOTA_REPORT'
  | 'ENCRYPTED_BACKUP'
  | 'DATA_QUALITY_CHECK'
  | 'MONDAY_DIGEST';

export interface ScheduledJob {
  jobId: string;
  name: string;
  cadence: string;
  jobType: ScheduledJobType;
  minAutonomyLevel: AutonomyLevel;
  enabled: boolean;
  lastRunAt: string | null;
  lastStatus: string | null;
  nextRunAt: string | null;
}

export interface AutonomousTickJobOutcome {
  jobId: string;
  name: string;
  jobType: ScheduledJobType;
  status:
    | 'EXECUTED'
    | 'SKIPPED_DISABLED'
    | 'SKIPPED_AUTONOMY'
    | 'SKIPPED_NOT_DUE'
    | 'HALTED_KILL_SWITCH'
    | 'FAILED';
  summary: string;
}

export interface AutonomousTickResult {
  tickId: string;
  ranAt: string;
  autonomyLevel: AutonomyLevel;
  haltedByKillSwitch: boolean;
  executedCount: number;
  skippedCount: number;
  failedCount: number;
  outcomes: AutonomousTickJobOutcome[];
}

export type AuditEventType =
  | 'SYSTEM_INIT'
  | 'OBJECTIVE_CREATED'
  | 'TASK_TRANSITION'
  | 'TOOL_ALLOW'
  | 'SECURITY_DENY'
  | 'SELF_VERIFY_BLOCK'
  | 'TOOL_TAMPER_DETECTED'
  | 'DLP_BLOCK'
  | 'MEMORY_DENY'
  | 'LOOP_CIRCUIT_BREAK'
  | 'GATEWAY_FAILOVER'
  | 'APPROVAL_PAUSED'
  | 'APPROVAL_DECIDED'
  | 'AGENT_STATUS_CHANGE'
  | 'PROMPT_ROLLBACK'
  | 'MEETING_COMPLETED'
  | 'OWNER_OVERRIDE'
  | 'AUTONOMY_CHANGED'
  | 'BACKUP_CREATED'
  | 'WORKSPACE_SCAN'
  | 'LEGAL_ASSESSMENT'
  | 'CRM_UPDATED'
  | 'CONTENT_UPDATED'
  | 'AUTONOMOUS_TICK'
  | 'A2A_DELEGATION'
  | 'POLICY_EVALUATED'
  | 'POLICY_UPDATED'
  | 'TOOL_EXECUTION'
  | 'DLQ_ENQUEUED'
  | 'DLQ_RETRIED'
  | 'DLQ_DISCARDED'
  | 'CONNECTION_TESTED'
  | 'TELEGRAM_COMMAND'
  | 'TELEGRAM_ALERT'
  | 'RESEARCH_FETCH'
  | 'CODE_PATCH_COMMITTED'
  | 'RECOVERY_ROLLBACK'
  | 'GITHUB_PR_CREATED'
  | 'CEO_DISCOVERY'
  | 'WATCHDOG_RECOVERY'
  | 'HEARTBEAT_RECORDED'
  | 'GMAIL_SENT'
  | 'YOUTUBE_STATS_FETCHED'
  | 'YOUTUBE_DRAFT_PREPARED'
  | 'INVOICE_DRAFTED'
  | 'STUDIO_WORKFLOW_RUN'
  | 'DEAL_CREATED'
  | 'DEAL_OUTREACH_SENT'
  | 'DEAL_OPT_OUT'
  | 'DEAL_FOLLOWUP_SCHEDULED'
  | 'DEAL_BUILD_APPROVED'
  | 'DEAL_WORK_READY'
  | 'DEAL_PAYMENT_REQUESTED'
  | 'DEAL_DELIVERED_PAID'
  | 'SAMPLE_PROJECT_ADDED'
  | 'TELEGRAM_CALLBACK'
  | 'COMPANY_BRAIN_UPDATED'
  | 'PROSPECT_DISCOVERED'
  | 'WEBSITE_AUDITED'
  | 'WHATSAPP_SENT'
  | 'MONDAY_DIGEST_SENT'
  | 'GMAIL_REPLY_SYNCED'
  | 'TELEGRAM_UNAUTHORIZED'
  | 'DEAL_ONBOARDING_SENT'
  | 'DEAL_ONBOARDING_RECEIVED'
  | 'DEAL_REVISION_FEEDBACK_NEEDED'
  | 'DEAL_REVISION_FEEDBACK_SENT'
  | 'DEAL_REVISION_REQUESTED'
  | 'DEAL_REVISION_BUILT'
  | 'DEAL_FOLLOWUP_SENT'
  | 'DEAL_OBJECTION_DETECTED'
  | 'DEAL_OBJECTION_SENT'
  | 'DEAL_SNOOZED'
  | 'GMAIL_TOKEN_REFRESHED'
  | 'SELF_HEAL_CYCLE'
  | 'EDGE_DRAINED'
  | 'ACADEMY_SCOUTED'
  | 'ACADEMY_EVAL_PASSED'
  | 'ACADEMY_EVAL_REJECTED'
  | 'SOP_UPGRADED'
  | 'SOP_UPGRADE_REJECTED'
  | 'SOP_ROLLED_BACK'
  | 'ACADEMY_ROTATION_RAN'
  | 'OMNICHANNEL_OUTREACH_PREPARED'
  | 'PRICING_BELOW_FLOOR_ESCALATED';

export interface AuditEntry {
  seq: number;
  id: string;
  timestamp: string;
  actorId: string;
  eventType: AuditEventType;
  targetId: string;
  outcome: 'ALLOW' | 'DENY' | 'PAUSED' | 'INFO';
  details: string;
  prevHash: string;
  entryHash: string;
}

export interface CompanyState {
  id: 'singleton';
  companyName: string;
  autonomyLevel: AutonomyLevel;
  emergencyStopped: boolean;
  emergencyReason: string | null;
  degradedOfflineMode: boolean;
  activeProvider: ProviderId;
  createdAt: string;
  updatedAt: string;
}

export interface TaskExecutionToken {
  tokenId: string;
  agentId: string;
  taskId: string;
  allowedTools: string[];
  issuedAt: number;
  expiresAt: number;
  signatureSha256: string;
}

export interface SecretFinding {
  ruleId: string;
  label: string;
  maskedSample: string;
  index: number;
}

export interface SecretScanResult {
  clean: boolean;
  findings: SecretFinding[];
  redactedText: string;
}

export interface AuditChainVerification {
  valid: boolean;
  checkedEntries: number;
  brokenAtSeq: number | null;
  reason: string | null;
  headHash: string;
}

export interface OwaspControlStatus {
  code:
    | 'ASI01'
    | 'ASI02'
    | 'ASI03'
    | 'ASI04'
    | 'ASI05'
    | 'ASI06'
    | 'ASI07'
    | 'ASI08'
    | 'ASI09'
    | 'ASI10';
  name: string;
  enforcementMechanism: string;
  status: 'ENFORCED' | 'ALERT' | 'HALTED';
  metricLabel: string;
}

export interface ProviderByokConfig {
  geminiApiKey?: string;
  geminiModel?: string;
  groqApiKey?: string;
  groqModel?: string;
  cloudflareAccountId?: string;
  cloudflareApiToken?: string;
  cloudflareModel?: string;
  openrouterApiKey?: string;
  openrouterModel?: string;
  localLlamaUrl?: string;
  localLlamaModel?: string;
  preferredOrder: ProviderId[];
}

export interface OperationalBiReport {
  generatedAt: string;
  generatedBy: 'data-analyst';
  totalTasks: number;
  verifiedTasks: number;
  failedOrEscalatedTasks: number;
  verificationRatePercent: number;
  failureRatePercent: number;
  totalTokensBurned: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  tokensByDepartment: Record<DepartmentId, number>;
  tasksByDepartment: Record<DepartmentId, number>;
  auditEventsCount: number;
  securityInterventions: number;
}

export interface DataQualityReport {
  generatedAt: string;
  auditedBy: 'data-quality';
  healthy: boolean;
  anomalousTokenTasks: Array<{ taskId: string; title: string; tokensUsed: number; budget: number }>;
  missingReceiptTasks: Array<{ taskId: string; title: string; status: TaskStatus }>;
  expiredMemoryCount: number;
  untrustedMemoryCount: number;
  findings: string[];
}

export interface KernelConnectionConfig {
  mode: 'browser_sandbox' | 'termux_kernel';
  baseUrl: string;
  bearerToken: string;
}

export type PolicyActionCategory =
  | 'FILE_READ'
  | 'FILE_CREATE'
  | 'FILE_EDIT'
  | 'FILE_DELETE'
  | 'GIT_COMMIT'
  | 'GIT_PUSH'
  | 'GIT_PR'
  | 'CODE_DEPLOY'
  | 'EMAIL_SEND'
  | 'CUSTOMER_COMMS'
  | 'SOCIAL_PUBLISH'
  | 'CRM_MODIFY'
  | 'INVOICE_PREP'
  | 'FINANCIAL_TX'
  | 'SUBSCRIPTION_PURCHASE'
  | 'AGENT_CREATE'
  | 'AGENT_RETIRE'
  | 'SECURITY_POLICY_CHANGE'
  | 'PRODUCTION_CONFIG_CHANGE';

export type PolicyVerdict =
  | 'AUTO_ALLOW'
  | 'REQUIRE_OWNER_APPROVAL'
  | 'DENY'
  | 'DENY_SPEND_LIMIT';

export interface PolicyRule {
  ruleId: string;
  actionCategory: PolicyActionCategory;
  minAutonomyLevel: AutonomyLevel;
  autoApprove: boolean;
  allowedScope: string[];
  maxPerDay: number;
  financialLimitInr: number;
  requiresVerification: boolean;
  rollbackStrategy: string;
  escalationCondition: string;
  lockedByOwner: boolean;
  updatedAt: string;
}

export interface PolicyEvaluationInput {
  actorId: string;
  actionCategory: PolicyActionCategory;
  targetScope?: string;
  estimatedSpendInr?: number;
  now?: Date;
}

export interface PolicyEvaluationResult {
  verdict: PolicyVerdict;
  actionCategory: PolicyActionCategory;
  ruleId: string | null;
  reason: string;
  autonomyLevel: AutonomyLevel;
  dailyCount: number;
  maxPerDay: number;
  financialLimitInr: number;
  selfModificationBlocked: boolean;
}

export type IntegrationId =
  | 'github'
  | 'telegram'
  | 'whatsapp_cloud'
  | 'cloudflare_edge'
  | 'gemini_free'
  | 'groq_free'
  | 'cloudflare_ai'
  | 'openrouter_free'
  | 'local_llamacpp'
  | 'tavily_search'
  | 'gmail_oauth'
  | 'youtube_oauth';

export type IntegrationCategory =
  | 'llm'
  | 'vcs'
  | 'messaging'
  | 'edge'
  | 'search'
  | 'workspace'
  | 'media';

export type IntegrationStatus =
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'ERROR'
  | 'EXPIRED';

export interface IntegrationRecord {
  integrationId: IntegrationId;
  name: string;
  category: IntegrationCategory;
  authType: 'API_KEY' | 'BOT_TOKEN' | 'OAUTH2' | 'PAT' | 'LOCAL_HTTP';
  requiredEnv: string[];
  status: IntegrationStatus;
  lastTestedAt: string | null;
  lastError: string | null;
  quotaSummary: Record<string, string | number | boolean | null>;
  updatedAt: string;
}

export type DlqStatus = 'OPEN' | 'RETRIED' | 'RESOLVED' | 'DISCARDED';

export interface DeadLetterItem {
  dlqId: string;
  taskId: string | null;
  agentId: string;
  toolId: string;
  errorMessage: string;
  attempts: number;
  payload: Record<string, unknown>;
  status: DlqStatus;
  createdAt: string;
  updatedAt: string;
}

export type ToolExecutionStatus =
  | 'SUCCESS'
  | 'FAILED'
  | 'DENIED'
  | 'PAUSED_APPROVAL'
  | 'DLQ_ENQUEUED';

export interface ToolExecutionRecord {
  execId: string;
  toolId: string;
  agentId: string;
  taskId: string | null;
  actionCategory?: PolicyActionCategory | null;
  policyVerdict: PolicyVerdict;
  status: ToolExecutionStatus;
  latencyMs: number;
  attempts: number;
  errorMessage: string | null;
  createdAt: string;
}

export interface PersistedCorpState {
  company: CompanyState;
  agents: Agent[];
  promptVersions: PromptVersion[];
  mcpTools: McpTool[];
  objectives: ObjectiveSpec[];
  tasks: Task[];
  messages: AgentMessage[];
  meetings: Meeting[];
  approvals: ApprovalTicket[];
  memoryEntries: MemoryEntry[];
  quotaRecords: QuotaRecord[];
  crmLeads: CrmLead[];
  invoices: InvoiceRecord[];
  contentCalendar: ContentCalendarItem[];
  scheduledJobs: ScheduledJob[];
  policyRules: PolicyRule[];
  integrations: IntegrationRecord[];
  deadLetterQueue: DeadLetterItem[];
  toolExecutions: ToolExecutionRecord[];
  systemHeartbeats: SystemHeartbeat[];
  sampleProjects: SampleProject[];
  agencyDeals: AgencyDeal[];
  dealEvents?: DealEvent[];
  companyBrain: CompanyBrainEntry[];
  sopUpgradeProposals?: SopUpgradeProposal[];
  auditLog: AuditEntry[];
}

// ============================================================================
// Stage 4B: Live Cited Research, Sandboxed Code Runner & GitHub PR Pipeline
// ============================================================================

export type ResearchSourceMode = 'auto' | 'tavily' | 'github' | 'rss';

export interface ResearchCitation {
  title: string;
  url: string;
  source: 'tavily' | 'github' | 'rss';
  fetchedAt: string;
  excerpt: string;
  injectionsStripped: number;
}

export interface ResearchBrief {
  ok: boolean;
  query: string;
  actorId: string;
  sourceUsed: 'tavily' | 'github' | 'rss' | 'none';
  trustLevel: 'EXTERNAL_UNTRUSTED';
  fetchedAt: string;
  citations: ResearchCitation[];
  provenanceEnvelope: string;
  memoryEntryId: string | null;
  injectionsStrippedTotal: number;
  attemptedSources: string[];
  error?: string;
}

export interface CodePatchOperation {
  path: string;
  action: 'create' | 'edit';
  content: string;
}

export interface EngineeringVerificationReceipt {
  receiptSha256: string;
  taskId: string;
  actorId: string;
  branch: string;
  commitHash: string;
  testCommand: string;
  testExitCode: number;
  scannedFilesCount: number;
  secretsFound: number;
  verifiedBy: string;
  verifiedAt: string;
}

export interface CodeRunnerOutcome {
  ok: boolean;
  taskId: string;
  actorId: string;
  branch: string | null;
  originalBranch: string | null;
  commitHash: string | null;
  verdict:
    | 'COMMITTED'
    | 'SECURITY_DENY'
    | 'POLICY_ESCALATED'
    | 'ROLLED_BACK_SECRET'
    | 'ROLLED_BACK_TEST_FAILURE'
    | 'ERROR';
  blockedByProtectedFileLock: boolean;
  blockedBySecretScan: boolean;
  rolledBack: boolean;
  testExitCode: number | null;
  failureTrace?: string;
  error?: string;
  receipt?: EngineeringVerificationReceipt;
  dlqItem?: DeadLetterItem;
}

export interface GitHubIssueSummary {
  number: number;
  title: string;
  state: string;
  url: string;
  author: string;
  labels: string[];
  updatedAt: string;
}

export interface GitHubWorkflowRunSummary {
  id: number;
  name: string;
  headBranch: string;
  conclusion: string | null;
  status: string;
  url: string;
  createdAt: string;
}

export interface GitHubPullRequestSummary {
  number: number;
  title: string;
  url: string;
  head: string;
  base: string;
  state: string;
  receiptSha256: string;
  createdAt: string;
}

// ============================================================================
// Stage 4C: Proactive AI CEO Discovery, Watchdog & Heartbeats
// ============================================================================

export type SystemHeartbeatStatus = 'HEALTHY' | 'DEGRADED' | 'HALTED';

export interface SystemHeartbeat {
  heartbeatId: string;
  status: SystemHeartbeatStatus;
  activeAgents: number;
  stalledTasksRecovered: number;
  dlqEscalated: number;
  auditChainValid: boolean;
  activeProvider: ProviderId;
  details: string;
  createdAt: string;
}

export type CeoSignalSource =
  | 'unfinished_task'
  | 'open_dlq'
  | 'crm_lead'
  | 'content_draft'
  | 'security_dq_alert'
  | 'quota_warning'
  | 'github_issue'
  | 'github_ci_failure';

export interface CeoObservedFact {
  source: CeoSignalSource;
  refId: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  summary: string;
  idempotencyKey: string;
  proposedActionCategory: PolicyActionCategory;
  targetDepartment: DepartmentId;
  assignedAgentId: string;
}

export interface CeoPolicySkip {
  source: CeoSignalSource;
  refId: string;
  idempotencyKey: string;
  verdict: PolicyVerdict | 'MAX_TASKS_CAP' | 'DEDUPLICATED';
  reason: string;
}

export interface CeoEscalation {
  source: CeoSignalSource;
  refId: string;
  reason: string;
  recommendedOwnerAction: string;
}

export interface CeoDiscoveryReport {
  cycleId: string;
  ranAt: string;
  autonomyLevel: AutonomyLevel;
  halted: boolean;
  haltedReason?: 'EMERGENCY_KILL_SWITCH' | 'AUTONOMY_DISABLED_L0';
  maxAutoTasks: number;
  repoChecked: string | null;
  observedFacts: CeoObservedFact[];
  createdTasks: Task[];
  skippedByPolicy: CeoPolicySkip[];
  escalations: CeoEscalation[];
  deduplicatedCount: number;
}

export interface WatchdogSweepReport {
  sweepId: string;
  ranAt: string;
  stalledThresholdMs: number;
  maxTaskRetries: number;
  stalledDetected: number;
  retriedTaskIds: string[];
  dlqEscalatedTaskIds: string[];
  dlqItemIds: string[];
  auditChainValid: boolean;
  heartbeat: SystemHeartbeat;
}

// ============================================================================
// Stage 4D & 4E (v4.0.0 Final): Gmail OAuth, YouTube Data API v3 & Studio Ops
// ============================================================================

export interface GmailContactRecord {
  email?: string;
  leadId?: string;
  consent_granted?: number | boolean;
  consentGranted?: boolean;
  opted_out?: number | boolean;
  optedOut?: boolean;
}

export interface EmailAttachment {
  filename: string;
  contentType: string;
  content: string;
}

export interface DeliverableArtifactSet {
  previewPath: string | null;
  finalPath: string | null;
  previewFilename: string;
  finalFilename: string;
  writtenToDisk: boolean;
}

export interface GmailSendResult {
  ok: boolean;
  status:
    | 'SENT'
    | 'PAUSED_APPROVAL'
    | 'BLOCKED_CONSENT'
    | 'BLOCKED_DLP'
    | 'BLOCKED_POLICY'
    | 'ERROR';
  messageId?: string;
  threadId?: string;
  approvalTicketId?: string;
  reason?: string;
  httpStatus?: number;
}

export interface GmailReplyMessage {
  messageId: string;
  threadId: string | null;
  from: string;
  subject: string;
  bodyText: string;
  receivedAt: string;
}

export interface GmailReplyFetchResult {
  ok: boolean;
  messages: GmailReplyMessage[];
  httpStatus?: number;
  error?: string;
}

export interface GmailReplySyncItem {
  dealId: string;
  clientName: string;
  clientEmail: string;
  gmailMessageId: string;
  trustLevel: 'EXTERNAL_UNTRUSTED';
  injectionsStripped: number;
  intent: ReplyIntent | 'BLOCKED';
  previousStatus: AgencyDealStatus;
  newStatus: AgencyDealStatus;
  telegramNotified: boolean;
}

export interface GmailReplySyncReport {
  ok: boolean;
  skipped: boolean;
  checkedDeals: number;
  processed: GmailReplySyncItem[];
  skippedDuplicates: number;
  errors: string[];
  syncedAt: string;
}

export interface YouTubeChannelStats {
  ok: boolean;
  channelId?: string;
  subscriberCount: number;
  viewCount: number;
  videoCount: number;
  quotaUnitsUsed: number;
  quotaUnitsRemaining: number;
  fetchedAt: string;
  error?: string;
}

export interface YouTubeVideoDraftMetadata {
  title: string;
  description: string;
  tags: string[];
  privacyStatus: 'private';
  quotaUnitsCost: number;
}

export interface YouTubeVideoDraftResult {
  ok: boolean;
  contentItem?: ContentCalendarItem;
  metadata?: YouTubeVideoDraftMetadata;
  quotaUnitsUsed: number;
  quotaUnitsRemaining: number;
  error?: string;
}

export interface StudioWorkflowReport {
  workflow: 'indie_studio';
  repo: string;
  selectedIssue: GitHubIssueSummary | null;
  researchBrief: ResearchBrief | null;
  codeOutcome: CodeRunnerOutcome | null;
  prDraft: {
    title: string;
    headBranch: string;
    baseBranch: string;
    receiptSha256: string | null;
    body: string;
  } | null;
  releaseNotes: string;
  ranAt: string;
}

export interface AgencyWorkflowReport {
  workflow: 'freelance_agency';
  lead: CrmLead;
  qualificationTier: 'HIGH_FIT' | 'STANDARD' | 'NURTURE';
  proposalSummary: string;
  invoice: InvoiceRecord;
  followUpStatus:
    | 'CONSENT_VERIFIED_READY'
    | 'BLOCKED_OPT_OUT'
    | 'BLOCKED_NO_CONSENT';
  financialLockVerified: boolean;
  ranAt: string;
}

export interface MediaWorkflowReport {
  workflow: 'digital_media';
  topic: string;
  researchBrief: ResearchBrief | null;
  contentItem: ContentCalendarItem;
  seoTags: string[];
  thumbnailBrief: string;
  youtubeMetadata: YouTubeVideoDraftMetadata;
  ranAt: string;
}

// ============================================================================
// Part 1: Sample Project Showcase, 9-State Agency Pipeline & Telegram Keyboards
// ============================================================================

export interface SampleProject {
  sampleId: string;
  title: string;
  niche: string;
  summary: string;
  demoUrl: string;
  outcomesText: string;
  createdAt: string;
}

export type OnboardingStatus =
  | 'NONE'
  | 'NEEDS_INFO'
  | 'SENT'
  | 'PARTIAL'
  | 'COMPLETE';

export type ClientDeliveryMode = 'file_handoff' | 'managed_live';

export type VisionAssetCategory =
  | 'PAPER_MENU_OR_RATE_CARD'
  | 'VISITING_CARD'
  | 'BRAND_LOGO'
  | 'OWNER_OR_DOCTOR_PHOTO'
  | 'SHOP_OR_PRODUCT_GALLERY'
  | 'UNUSABLE_OR_IRRELEVANT';

export interface ExtractedMenuItem {
  name: string;
  category: string;
  priceInr: number;
  veg: 'VEG' | 'NON_VEG' | 'EGG' | 'NA';
  description?: string;
}

export interface ExtractedVisitingCard {
  businessName?: string;
  ownerName?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  address?: string;
  services?: string[];
}

export interface VisionExtractionResult {
  category: VisionAssetCategory;
  routingAction:
    | 'EXTRACT_DATA_ONLY'
    | 'PLACE_IN_MEDIA_SLOT'
    | 'REJECT_POLITELY'
    | 'NEEDS_MANUAL_REVIEW';
  doNotRenderRawImage: boolean;
  confidence: number;
  menuItems: ExtractedMenuItem[];
  visitingCard?: ExtractedVisitingCard;
  suggestedSlot?: 'logo_url' | 'owner_photo_url' | 'gallery_urls';
  sanitizedMediaUrl?: string;
  warnings: string[];
  trustTag: 'EXTERNAL_UNTRUSTED';
  clientReplyHint?: string;
}

export interface ClientMediaPack {
  logo_url?: string | null;
  owner_photo_url?: string | null;
  gallery_urls?: string[];
}

export interface ClientBrief {
  business_name: string;
  contact_name: string;
  owner_name?: string | null;
  owner_qualification?: string | null;
  whatsapp_number: string | null;
  phone_number: string | null;
  services: string[];
  business_timings: string | null;
  address: string | null;
  google_maps_url: string | null;
  brand_colors: string | null;
  style_preference: string | null;
  logo_or_photos_note: string | null;
  delivery_mode?: ClientDeliveryMode | null;
  logo_url?: string | null;
  owner_photo_url?: string | null;
  gallery_images?: string[];
  media_pack?: ClientMediaPack;
  extracted_menu_items?: ExtractedMenuItem[];
  blocked_raw_image_urls?: string[];
  video_url?: string | null;
  brochure_pdf_url?: string | null;
  map_url?: string | null;
  selected_addons?: string[];
  custom_requirements?: string[];
  special_requests: string[];
  missing_fields: string[];
  brief_complete: boolean;
}

export interface RevisionNote {
  id: string;
  version: number;
  kind: 'VAGUE_FEEDBACK' | 'SPECIFIC_REQUEST' | 'ONBOARDING_UPDATE';
  rawSummary: string;
  parsedChanges: string[];
  createdAt: string;
}

export interface DealEvent {
  id: string;
  dealId: string;
  agentId: string;
  eventType: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface TelegramCallbackRecord {
  callbackQueryId: string;
  dealId: string;
  action: string;
  status: string;
  processedAt: string;
}

export type AgencyDealStatus =
  | 'LEAD_PENDING_OWNER'
  | 'REJECTED_BY_OWNER'
  | 'OUTREACH_SENT'
  | 'HARD_OPT_OUT'
  | 'SOFT_OBJECTION_FOLLOWUP'
  | 'FOLLOW_UP_LATER'
  | 'INTERESTED_PENDING_BUILD'
  | 'WORK_IN_PROGRESS'
  | 'WORK_READY_PENDING_OWNER'
  | 'PAYMENT_PENDING_OWNER_CONFIRM'
  | 'DELIVERED_AND_PAID'
  | 'REVISION_FEEDBACK_NEEDED'
  | 'REVISION_PENDING_REBUILD';

export interface SeoAuditFinding {
  impact: 'High' | 'Medium' | 'Low';
  tier: 'CRAWLABILITY' | 'TECHNICAL_CWV' | 'ON_PAGE' | 'EEAT_LOCAL';
  evidence: string;
  fix: string;
}

export interface StructuredWebsiteAudit {
  has_website: boolean;
  is_https: boolean;
  has_viewport_meta: boolean;
  has_whatsapp_cta: boolean;
  pain_points: string[];
  primary_hook: string;
  schema_status?: 'STATIC_JSONLD_DETECTED' | 'UNVERIFIED_WITHOUT_BROWSER' | 'NOT_APPLICABLE';
  schema_note?: string;
  seo_findings?: SeoAuditFinding[];
}

export type ObjectionIntent =
  | 'OBJECTION_PRICE'
  | 'OBJECTION_ALREADY_HAVE'
  | 'OBJECTION_TIMING'
  | 'OBJECTION_TRUST';

export type AgencyActionName =
  | 'lead_approve'
  | 'lead_reject'
  | 'onboarding_send'
  | 'build_approve'
  | 'work_approve'
  | 'pay_confirm'
  | 'pay_wait'
  | 'followup_due'
  | 'followup_approve'
  | 'objection_send'
  | 'revision_feedback_send'
  | 'revision_approve';

export interface AgencyDeal {
  dealId: string;
  leadId: string | null;
  clientName: string;
  contactName: string;
  contactEmail: string;
  niche: string;
  status: AgencyDealStatus;
  optedOut: boolean;
  requirementsText: string;
  outreachSubject: string;
  outreachBody: string;
  followupCount: number;
  maxFollowups: number;
  nextFollowupAt: string | null;
  attachedSampleId: string | null;
  deliverablePreview: string;
  deliverableSha256: string | null;
  invoiceId: string | null;
  amountInr: number;
  paymentConfirmedAt: string | null;
  deliveredAt: string | null;
  onboardingStatus?: OnboardingStatus;
  clientBrief?: ClientBrief;
  revisionCount?: number;
  revisionNotes?: RevisionNote[];
  leadScore?: number;
  auditJson?: StructuredWebsiteAudit | null;
  lastContactedAt?: string | null;
  snoozeUntil?: string | null;
  objectionType?: ObjectionIntent | null;
  objectionDraft?: string | null;
  gmailThreadId?: string | null;
  primaryChannel?: OmnichannelPrimaryChannel | null;
  whatsappE164?: string | null;
  socialHandle?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HumanOutreachValidation {
  valid: boolean;
  wordCount: number;
  subjectWordCount: number;
  hypeMatches: string[];
  hasQuestion: boolean;
  dlpClean: boolean;
  errors: string[];
}

export interface ShortBumpTemplate {
  kind: 'redirect_bump' | 'case_study_bump' | 'assumptive_breakup';
  label: string;
  subject: string;
  body: string;
}

export interface HumanOutreachDraft {
  authorAgentId: 'sales-copywriter' | 'sales-followup';
  subject: string;
  body: string;
  observation: string;
  painPoint: string;
  question: string;
  attachedSampleId: string | null;
  validation: HumanOutreachValidation;
  waMeLink?: string | null;
  whatsappMessage?: string;
  linkedinDm?: string;
  shortBumps?: ShortBumpTemplate[];
  companyBrainUsed?: boolean;
}

export type ReplyIntent =
  | 'HARD_OPT_OUT'
  | 'REVISION_VAGUE'
  | 'REVISION_SPECIFIC'
  | 'ONBOARDING_REPLY'
  | 'INTERESTED'
  | 'FOLLOW_UP_LATER'
  | 'SOFT_OBJECTION'
  | 'OBJECTION_PRICE'
  | 'OBJECTION_ALREADY_HAVE'
  | 'OBJECTION_TIMING'
  | 'OBJECTION_TRUST';

export interface ReplyClassification {
  intent: ReplyIntent;
  matchedSignals: string[];
  delayDays: number | null;
  extractedRequirements: string | null;
  recommendedAction: string;
  objectionCategory?: ObjectionCategory | null;
}

export interface TelegramInlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface TelegramInlineKeyboardMarkup {
  inline_keyboard: TelegramInlineButton[][];
}

export interface TelegramCallbackQuery {
  id: string;
  from: {
    id: number | string;
    username?: string;
    first_name?: string;
  };
  message?: {
    message_id: number;
    chat: {
      id: number | string;
      type?: string;
    };
    text?: string;
  };
  data?: string;
}

export interface AgencyActionResult {
  ok: boolean;
  deal: AgencyDeal;
  action: AgencyActionName | 'discover' | 'reply';
  message: string;
  securityDenied?: boolean;
  ownerPrompt?: string;
  replyMarkup?: TelegramInlineKeyboardMarkup;
  ephemeralPaymentLink?: string | null;
  ephemeralClientMessage?: string | null;
  ephemeralClientHtml?: string | null;
  deliverableFiles?: DeliverableArtifactSet | null;
  invoice?: InvoiceRecord | null;
  sampleProject?: SampleProject | null;
  outreachDraft?: HumanOutreachDraft | null;
  classification?: ReplyClassification | null;
  gmailSent?: boolean;
  gmailMessageId?: string | null;
  gmailError?: string | null;
  telegramNotified?: boolean;
  qaScore?: number | null;
  qaPassed?: boolean;
  qaDefects?: string[];
  qaRepairPasses?: number;
  duplicate?: boolean;
  followupTouch?: 2 | 3 | null;
  objectionType?: ObjectionIntent | null;
  objectionDraft?: string | null;
}

export interface FollowupDueItem {
  deal: AgencyDeal;
  touchNumber: 2 | 3;
  daysSinceLastContact: number;
  draftSubject: string;
  draftBody: string;
  replyMarkup: TelegramInlineKeyboardMarkup;
}

export interface PipelineAnalyticsReport {
  generated_at: string;
  total_leads: number;
  outreach_sent: number;
  interested_count: number;
  reply_rate_pct: number;
  followups_sent: number;
  objections_handled: number;
  snoozed_count: number;
  opt_out_count: number;
  revisions_completed: number;
  active_pipeline_inr: number;
  collected_revenue_inr: number;
  top_niche: string;
}

// ============================================================================
// Part 3A: Company Brain, Map Prospect Finder, SSRF Website Auditor,
//          Objection Bank, WhatsApp Cloud API & Monday CEO Revenue Digest
// ============================================================================

export type CompanyBrainCategory =
  | 'SERVICE'
  | 'PRICING'
  | 'CASE_STUDY'
  | 'RULE'
  | 'TONE';

export interface CompanyBrainEntry {
  id: string;
  category: CompanyBrainCategory;
  title: string;
  content: string;
  updatedAt: string;
}

export interface DiscoveredProspect {
  name: string;
  category: string;
  address: string;
  phone: string | null;
  website: string | null;
  email: string | null;
  lat: number | null;
  lon: number | null;
  googleMapsUrl: string;
  leadScore?: number;
  source: 'openstreetmap' | 'rss_demand' | 'google_places';
  trustLevel: 'EXTERNAL_UNTRUSTED';
  skippedReason?: 'DUPLICATE_CRM' | 'HARD_OPT_OUT' | null;
}

export interface ProspectDiscoveryReport {
  city: string;
  category: string;
  sourceUsed: 'openstreetmap' | 'rss_demand' | 'google_places';
  discovered: DiscoveredProspect[];
  skippedDuplicates: number;
  skippedOptOut: number;
  trustLevel: 'EXTERNAL_UNTRUSTED';
  fetchedAt: string;
}

export interface WebsiteAuditResult {
  url: string | null;
  reachable: boolean;
  ssrfBlocked: boolean;
  ssrfReason: string | null;
  hasWebsite: boolean;
  hasHttps: boolean;
  hasMobileViewport: boolean;
  hasWhatsAppOrBookingCta: boolean;
  publicEmail: string | null;
  publicPhone: string | null;
  fitScore: number;
  qualifiedForOwnerQueue: boolean;
  painPointHook: string;
  structuredAudit?: StructuredWebsiteAudit;
  injectionsStripped: number;
  bytesRead: number;
  trustLevel: 'EXTERNAL_UNTRUSTED';
  auditedAt: string;
}

export type ObjectionCategory =
  | 'NO_BUDGET'
  | 'HAVE_VENDOR'
  | 'NOT_PRIORITY'
  | 'SEND_INFO';

export interface ObjectionResponse {
  category: ObjectionCategory;
  acknowledgement: string;
  sampleAttachedId: string | null;
  sampleTitle: string | null;
  replyText: string;
  lowFrictionNextStep: string;
  respectsOptOutPolicy: boolean;
}

export interface WhatsAppSendResult {
  ok: boolean;
  status: 'SENT' | 'BLOCKED_CONFIG' | 'BLOCKED_DLP' | 'BLOCKED_OPT_OUT' | 'ERROR';
  messageId?: string;
  httpStatus?: number;
  reason?: string;
}

export interface MondayDigestReport {
  generatedAt: string;
  authoredBy: 'data-analyst';
  reviewedBy: 'exec-ceo';
  collectedRevenueInr: number;
  paidDealsCount: number;
  pendingPaymentInr: number;
  pendingPaymentDealsCount: number;
  awaitingOwnerApprovalCount: number;
  stalledFollowupsCount: number;
  topOwnerAction: string;
  summaryText: string;
  telegramSent: boolean;
}

// ============================================================================
// v4.6.0 Part 4: 3-Agent YouTube & Reddit Training Academy + monid.ai Adapter
// ============================================================================

export type SopUpgradeProposalStatus =
  | 'PENDING_EVAL'
  | 'EVAL_REJECTED'
  | 'PENDING_OWNER'
  | 'APPLIED'
  | 'REJECTED'
  | 'ROLLED_BACK';

export interface SopEvalReport {
  passed: boolean;
  score: number;
  evaluatorAgentId: 'academy-evaluator';
  injectionResidueFound: boolean;
  secretLeakFound: boolean;
  forbiddenOverrideHits: string[];
  originalConstraintsPreserved: boolean;
  missingOriginalConstraints: string[];
  addedRulesCount: number;
  invalidRules: string[];
  hygienePassed?: boolean;
  hygieneViolations?: string[];
  rejectionReason?: string | null;
  reasons: string[];
  evaluatedAt: string;
}

export interface SopUpgradeProposal {
  id: string;
  targetAgentId: string;
  fromVersion: string;
  toVersion: string;
  topic: string;
  sourceUrls: string[];
  addedRules: string[];
  proposedSop: AgentSopContract;
  previousSop: AgentSopContract;
  evalScore: number;
  evalReport: SopEvalReport;
  status: SopUpgradeProposalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface MonidConfig {
  configured: boolean;
  dailyCap: number;
}

export interface MonidSearchItem {
  videoId: string;
  title: string;
  channel: string;
  snippet: string;
  sourceUrl: string;
  trustLevel: 'EXTERNAL_UNTRUSTED';
  fetchedAt: string;
  injectionsStripped: number;
}

export interface MonidTranscriptResult {
  ok: boolean;
  videoId: string;
  title: string;
  transcript: string;
  sourceUrl: string;
  trustLevel: 'EXTERNAL_UNTRUSTED';
  fetchedAt: string;
  injectionsStripped: number;
  capReached?: boolean;
  unconfigured?: boolean;
  error?: string;
}

export interface MonidRedditPost {
  postId: string;
  subreddit: string;
  title: string;
  body: string;
  sourceUrl: string;
  trustLevel: 'EXTERNAL_UNTRUSTED';
  fetchedAt: string;
  injectionsStripped: number;
}

export interface AcademyScoutSource {
  sourceType: 'youtube' | 'reddit';
  title: string;
  sourceUrl: string;
  content: string;
  trustLevel: 'EXTERNAL_UNTRUSTED';
  fetchedAt: string;
  injectionsStripped: number;
}

export interface AcademyTrainingCycleResult {
  ok: boolean;
  proposal: SopUpgradeProposal | null;
  scoutedSources: AcademyScoutSource[];
  injectionsStrippedTotal: number;
  capReached: boolean;
  telegramSent: boolean;
  replyMarkup?: TelegramInlineKeyboardMarkup;
  distillationMode?: 'llm' | 'deterministic';
  summaryText: string;
  error?: string;
}

export interface AcademyProposalActionResult {
  ok: boolean;
  proposal: SopUpgradeProposal | null;
  activeSopVersion?: string;
  activePromptVersionNumber?: number;
  telegramSent?: boolean;
  replyMarkup?: TelegramInlineKeyboardMarkup;
  message: string;
}

// ============================================================================
// v4.6.0 Part 4B: 38-Agent IST Round-Robin Daily Auto-Training Scheduler
// ============================================================================

export interface AcademyScheduleState {
  cursorIndex: number;
  cycleNumber: number;
  lastSlotKey: string | null;
  lastTrainedAgentId: string | null;
  lastTrainedAt: string | null;
  lastProposalId: string | null;
  updatedAt: string;
}

export interface AcademyRosterEntry {
  index: number;
  agentId: string;
  agentName: string;
  department: DepartmentId;
  title: string;
  topic: string;
}

export interface IstSlotMatch {
  dateIst: string;
  slotLabel: string;
  slotKey: string;
  istTime: string;
  minutesSinceSlot: number;
}

export interface AcademyScheduleStatus {
  totalAgents: number;
  cursorIndex: number;
  cycleNumber: number;
  nextAgentId: string;
  nextAgentName: string;
  nextTopic: string;
  slotsIst: string[];
  lastSlotKey: string | null;
  lastTrainedAgentId: string | null;
  lastTrainedAt: string | null;
  lastProposalId: string | null;
  monidConfigured: boolean;
  pendingProposalsCount: number;
}

export interface AcademyRotationRunResult {
  ran: boolean;
  ok: boolean;
  reason?: string;
  slotKey: string | null;
  trainedAgentId: string | null;
  trainedAgentName: string | null;
  topic: string | null;
  previousCursorIndex: number;
  nextCursorIndex: number;
  cycleNumber: number;
  cycleResult: AcademyTrainingCycleResult | null;
  scheduleState: AcademyScheduleState;
}







