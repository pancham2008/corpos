/**
 * Browser PWA StorageAdapter using IndexedDB with synchronous localStorage mirror/fallback.
 * 100% browser-safe (zero Node imports) so Vite builds cleanly for GitHub Pages.
 */

import { createDefaultCompanyBrain } from '../core/companyBrain.ts';
import { createDefaultRegistry } from '../core/registry.ts';
import {
  createBootstrapState,
  createDefaultIntegrations,
  createDefaultPolicyRules,
  createDefaultSampleProjects,
  type StorageAdapter,
} from './adapter.ts';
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
  ProviderByokConfig,
  QuotaRecord,
  SampleProject,
  ScheduledJob,
  SopUpgradeProposal,
  SystemHeartbeat,
  Task,
  TelegramCallbackRecord,
  ToolExecutionRecord,
} from '../core/types.ts';

const DB_NAME = 'corpos_v1_idb';
const DB_VERSION = 1;
const STORE_NAME = 'state_snapshots';
const STATE_KEY = 'corpos_state_v1';
const LS_STATE_KEY = 'corpos_mvp_state_v1';
const LS_BYOK_KEY = 'corpos_mvp_byok_v1';

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readFromIdb(): Promise<PersistedCorpState | null> {
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(STATE_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as PersistedCorpState | undefined) ?? null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function writeToIdb(state: PersistedCorpState): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(state, STATE_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export function loadBrowserByokConfig(): ProviderByokConfig {
  const fallback: ProviderByokConfig = {
    preferredOrder: [
      'deterministic_offline',
      'local_llamacpp',
      'gemini_free',
      'groq_free',
      'cloudflare_ai',
      'openrouter_free',
    ],
    localLlamaUrl: 'http://127.0.0.1:8080',
  };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(LS_BYOK_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ProviderByokConfig>;
    return {
      ...fallback,
      ...parsed,
      preferredOrder: parsed.preferredOrder?.length
        ? parsed.preferredOrder
        : fallback.preferredOrder,
    };
  } catch {
    return fallback;
  }
}

export function saveBrowserByokConfig(config: ProviderByokConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LS_BYOK_KEY, JSON.stringify(config));
  } catch {
    // Ignore quota errors in restricted sandboxes
  }
}

export class BrowserStorageAdapter implements StorageAdapter {
  private state: PersistedCorpState | null = null;
  private telegramCallbacks = new Map<string, TelegramCallbackRecord>();
  private telegramState = new Map<string, string>();
  private academyQuota = new Map<string, number>();
  private academyScheduleState: AcademyScheduleState | null = null;

  private persistSyncMirror(next: PersistedCorpState): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(LS_STATE_KEY, JSON.stringify(next));
    } catch {
      // IndexedDB remains primary if localStorage quota is exceeded
    }
  }

  private async persist(): Promise<void> {
    if (!this.state) return;
    this.persistSyncMirror(this.state);
    await writeToIdb(this.state);
  }

  async init(): Promise<PersistedCorpState> {
    if (this.state) return this.state;

    const isV3OrV4State = (
      candidate: PersistedCorpState | null | undefined,
    ): boolean =>
      Boolean(
        candidate &&
          Array.isArray(candidate.agents) &&
          candidate.agents.length >= 29 &&
          Array.isArray(candidate.crmLeads) &&
          Array.isArray(candidate.contentCalendar) &&
          Array.isArray(candidate.scheduledJobs),
      );

    const upgradeToV4 = async (
      candidate: PersistedCorpState,
    ): Promise<PersistedCorpState> => {
      const { agents: seedAgents, promptVersions: seedPrompts } =
        await createDefaultRegistry();
      const existingAgentsById = new Map(candidate.agents.map((a) => [a.id, a]));
      const mergedAgents = seedAgents.map((seedAgent) => {
        const current = existingAgentsById.get(seedAgent.id);
        if (!current) return seedAgent;
        return {
          ...seedAgent,
          status: current.status,
          activePromptVersion: current.activePromptVersion,
          createdAt: current.createdAt,
        };
      });
      const existingPromptIds = new Set(
        (candidate.promptVersions || []).map((p) => p.id),
      );
      const mergedPrompts = [
        ...(candidate.promptVersions || []),
        ...seedPrompts.filter((p) => !existingPromptIds.has(p.id)),
      ];

      const defaultRules = createDefaultPolicyRules();
      const existingRules = Array.isArray(candidate.policyRules)
        ? candidate.policyRules
        : [];
      const existingCats = new Set(existingRules.map((r) => r.actionCategory));
      const mergedRules = [
        ...existingRules,
        ...defaultRules.filter((r) => !existingCats.has(r.actionCategory)),
      ];

      const defaultIntegrations = createDefaultIntegrations();
      const existingIntegrations = Array.isArray(candidate.integrations)
        ? candidate.integrations
        : [];
      const existingIntIds = new Set(
        existingIntegrations.map((i) => i.integrationId),
      );
      const mergedIntegrations = [
        ...existingIntegrations,
        ...defaultIntegrations.filter((i) => !existingIntIds.has(i.integrationId)),
      ];

      const sampleProjects =
        Array.isArray(candidate.sampleProjects) && candidate.sampleProjects.length > 0
          ? candidate.sampleProjects
          : createDefaultSampleProjects();

      const companyBrain =
        Array.isArray(candidate.companyBrain) && candidate.companyBrain.length > 0
          ? candidate.companyBrain
          : createDefaultCompanyBrain();

      return {
        ...candidate,
        agents: mergedAgents,
        promptVersions: mergedPrompts,
        crmLeads: (candidate.crmLeads || []).map((l) => ({
          ...l,
          consentGranted: Boolean(l.consentGranted),
          optedOut: Boolean(l.optedOut),
        })),
        invoices: Array.isArray(candidate.invoices) ? candidate.invoices : [],
        policyRules: mergedRules,
        integrations: mergedIntegrations,
        deadLetterQueue: Array.isArray(candidate.deadLetterQueue)
          ? candidate.deadLetterQueue
          : [],
        toolExecutions: Array.isArray(candidate.toolExecutions)
          ? candidate.toolExecutions
          : [],
        systemHeartbeats: Array.isArray(candidate.systemHeartbeats)
          ? candidate.systemHeartbeats
          : [],
        sampleProjects,
        agencyDeals: Array.isArray(candidate.agencyDeals)
          ? candidate.agencyDeals
          : [],
        dealEvents: Array.isArray(candidate.dealEvents)
          ? candidate.dealEvents
          : [],
        companyBrain,
        sopUpgradeProposals: Array.isArray(candidate.sopUpgradeProposals)
          ? candidate.sopUpgradeProposals
          : [],
      };
    };

    // 1. Try IndexedDB first (migrates v3/v4 29-agent -> v4.1 32-agent in-place without losing user data)
    const idbState = await readFromIdb();
    if (isV3OrV4State(idbState)) {
      this.state = await upgradeToV4(idbState!);
      await this.persist();
      return this.state;
    }

    // 2. Fallback to localStorage mirror
    if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(LS_STATE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as PersistedCorpState;
          if (isV3OrV4State(parsed)) {
            this.state = await upgradeToV4(parsed);
            await this.persist();
            return this.state;
          }
        }
      } catch {
        // Re-bootstrap cleanly on corrupt JSON
      }
    }

    // 3. First run or legacy upgrade bootstrap
    this.state = await createBootstrapState();
    await this.persist();
    return this.state;
  }

  getState(): PersistedCorpState {
    if (!this.state) {
      throw new Error('BrowserStorageAdapter not initialized');
    }
    return this.state;
  }

  async saveState(next: PersistedCorpState): Promise<void> {
    this.state = next;
    await this.persist();
  }

  async saveCompany(company: CompanyState): Promise<void> {
    this.getState().company = company;
    await this.persist();
  }

  async upsertAgent(agent: Agent): Promise<void> {
    const s = this.getState();
    const idx = s.agents.findIndex((a) => a.id === agent.id);
    if (idx >= 0) s.agents[idx] = agent;
    else s.agents.push(agent);
    await this.persist();
  }

  async addPromptVersion(pv: PromptVersion): Promise<void> {
    this.getState().promptVersions.push(pv);
    await this.persist();
  }

  async upsertMcpTool(tool: McpTool): Promise<void> {
    const s = this.getState();
    const idx = s.mcpTools.findIndex((t) => t.name === tool.name);
    if (idx >= 0) s.mcpTools[idx] = tool;
    else s.mcpTools.push(tool);
    await this.persist();
  }

  async upsertObjective(obj: ObjectiveSpec): Promise<void> {
    const s = this.getState();
    const idx = s.objectives.findIndex((o) => o.id === obj.id);
    if (idx >= 0) s.objectives[idx] = obj;
    else s.objectives.unshift(obj);
    await this.persist();
  }

  async upsertTask(task: Task): Promise<void> {
    const s = this.getState();
    const idx = s.tasks.findIndex((t) => t.id === task.id);
    if (idx >= 0) s.tasks[idx] = task;
    else s.tasks.push(task);
    await this.persist();
  }

  async appendMessage(msg: AgentMessage): Promise<void> {
    this.getState().messages.push(msg);
    await this.persist();
  }

  async appendMeeting(meeting: Meeting): Promise<void> {
    this.getState().meetings.unshift(meeting);
    await this.persist();
  }

  async upsertApproval(ticket: ApprovalTicket): Promise<void> {
    const s = this.getState();
    const idx = s.approvals.findIndex((a) => a.id === ticket.id);
    if (idx >= 0) s.approvals[idx] = ticket;
    else s.approvals.unshift(ticket);
    await this.persist();
  }

  async upsertMemory(entry: MemoryEntry): Promise<void> {
    const s = this.getState();
    const idx = s.memoryEntries.findIndex((m) => m.id === entry.id);
    if (idx >= 0) s.memoryEntries[idx] = entry;
    else s.memoryEntries.unshift(entry);
    await this.persist();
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
    await this.persist();
  }

  async upsertCrmLead(lead: CrmLead): Promise<void> {
    const s = this.getState();
    const idx = s.crmLeads.findIndex((l) => l.leadId === lead.leadId);
    if (idx >= 0) s.crmLeads[idx] = lead;
    else s.crmLeads.unshift(lead);
    await this.persist();
  }

  async upsertInvoice(invoice: InvoiceRecord): Promise<void> {
    const s = this.getState();
    const idx = s.invoices.findIndex((inv) => inv.invoiceId === invoice.invoiceId);
    if (idx >= 0) s.invoices[idx] = invoice;
    else s.invoices.unshift(invoice);
    await this.persist();
  }

  async upsertContentItem(item: ContentCalendarItem): Promise<void> {
    const s = this.getState();
    const idx = s.contentCalendar.findIndex((c) => c.itemId === item.itemId);
    if (idx >= 0) s.contentCalendar[idx] = item;
    else s.contentCalendar.unshift(item);
    await this.persist();
  }

  async upsertScheduledJob(job: ScheduledJob): Promise<void> {
    const s = this.getState();
    const idx = s.scheduledJobs.findIndex((j) => j.jobId === job.jobId);
    if (idx >= 0) s.scheduledJobs[idx] = job;
    else s.scheduledJobs.push(job);
    await this.persist();
  }

  async upsertPolicyRule(rule: PolicyRule): Promise<void> {
    const s = this.getState();
    const idx = s.policyRules.findIndex(
      (r) => r.actionCategory === rule.actionCategory,
    );
    if (idx >= 0) s.policyRules[idx] = rule;
    else s.policyRules.push(rule);
    await this.persist();
  }

  async upsertIntegration(integration: IntegrationRecord): Promise<void> {
    const s = this.getState();
    const idx = s.integrations.findIndex(
      (i) => i.integrationId === integration.integrationId,
    );
    if (idx >= 0) s.integrations[idx] = integration;
    else s.integrations.push(integration);
    await this.persist();
  }

  async upsertDlqItem(item: DeadLetterItem): Promise<void> {
    const s = this.getState();
    const idx = s.deadLetterQueue.findIndex((d) => d.dlqId === item.dlqId);
    if (idx >= 0) s.deadLetterQueue[idx] = item;
    else s.deadLetterQueue.unshift(item);
    await this.persist();
  }

  async appendToolExecution(exec: ToolExecutionRecord): Promise<void> {
    this.getState().toolExecutions.unshift(exec);
    await this.persist();
  }

  async appendHeartbeat(hb: SystemHeartbeat): Promise<void> {
    this.getState().systemHeartbeats.unshift(hb);
    await this.persist();
  }

  async upsertSampleProject(sample: SampleProject): Promise<void> {
    const s = this.getState();
    const idx = s.sampleProjects.findIndex((p) => p.sampleId === sample.sampleId);
    if (idx >= 0) s.sampleProjects[idx] = sample;
    else s.sampleProjects.unshift(sample);
    await this.persist();
  }

  async upsertAgencyDeal(deal: AgencyDeal): Promise<void> {
    const s = this.getState();
    const idx = s.agencyDeals.findIndex((d) => d.dealId === deal.dealId);
    if (idx >= 0) s.agencyDeals[idx] = deal;
    else s.agencyDeals.unshift(deal);
    await this.persist();
  }

  async appendDealEvent(event: DealEvent): Promise<void> {
    const s = this.getState();
    if (!Array.isArray(s.dealEvents)) s.dealEvents = [];
    if (!s.dealEvents.some((e) => e.id === event.id)) {
      s.dealEvents.push(event);
    }
    await this.persist();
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
    await this.persist();
  }

  async upsertSopUpgradeProposal(proposal: SopUpgradeProposal): Promise<void> {
    const s = this.getState();
    if (!Array.isArray(s.sopUpgradeProposals)) s.sopUpgradeProposals = [];
    const idx = s.sopUpgradeProposals.findIndex((p) => p.id === proposal.id);
    if (idx >= 0) s.sopUpgradeProposals[idx] = proposal;
    else s.sopUpgradeProposals.unshift(proposal);
    await this.persist();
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

  async appendAudit(entry: AuditEntry): Promise<void> {
    this.getState().auditLog.push(entry);
    await this.persist();
  }

  async reset(): Promise<PersistedCorpState> {
    this.telegramCallbacks.clear();
    this.telegramState.clear();
    this.academyQuota.clear();
    this.academyScheduleState = null;
    this.state = await createBootstrapState();
    await this.persist();
    return this.state;
  }
}
