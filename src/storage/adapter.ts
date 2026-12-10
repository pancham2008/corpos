/**
 * CorpOS v3.0.0 Storage Adapter Interface + Isomorphic In-Memory Reference Implementation.
 * BrowserAdapter (IndexedDB/localStorage) and SqliteAdapter (Node 24 node:sqlite)
 * both conform to this exact contract.
 */

import { createEmptyDepartmentRecord } from '../core/analytics.ts';
import { createDefaultRegistry } from '../core/registry.ts';
import { createAuditEntry, createDefaultMcpTools } from '../core/security.ts';
import { nowIso } from '../core/crypto.ts';
import type {
  Agent,
  AgentMessage,
  ApprovalTicket,
  AuditEntry,
  CompanyState,
  ContentCalendarItem,
  CrmLead,
  McpTool,
  Meeting,
  MemoryEntry,
  ObjectiveSpec,
  PersistedCorpState,
  PromptVersion,
  ProviderId,
  QuotaRecord,
  ScheduledJob,
  Task,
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

  const initAudit = await createAuditEntry({
    prevEntry: undefined,
    actorId: 'system',
    eventType: 'SYSTEM_INIT',
    targetId: 'corpos-v3.0.0',
    outcome: 'INFO',
    details: `Initialized CorpOS v3.0.0 with 12 departments, ${agents.length} signed agents, ${mcpTools.length} signed MCP tools, and zero-cost Deterministic Offline Mode.`,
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
    contentCalendar,
    scheduledJobs,
    auditLog: [initAudit],
  };
}

export interface StorageAdapter {
  init(): Promise<PersistedCorpState>;
  getState(): PersistedCorpState;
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
  upsertContentItem(item: ContentCalendarItem): Promise<void>;
  upsertScheduledJob(job: ScheduledJob): Promise<void>;
  appendAudit(entry: AuditEntry): Promise<void>;
  reset(): Promise<PersistedCorpState>;
}

export class InMemoryStorageAdapter implements StorageAdapter {
  private state: PersistedCorpState | null = null;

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

  async appendAudit(entry: AuditEntry): Promise<void> {
    this.getState().auditLog.push(entry);
  }

  async reset(): Promise<PersistedCorpState> {
    this.state = await createBootstrapState();
    return this.getState();
  }
}
