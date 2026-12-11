import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeOperationalBiReport,
  runDataQualityAudit,
} from '../core/analytics.ts';
import { ModelGateway, type ProviderTestResult } from '../core/gateway.ts';
import { BlackboardMeetingEngine } from '../core/meetings.ts';
import { CorpOSOrchestrator } from '../core/orchestrator.ts';
import {
  updatePolicyRule as applyPolicyRuleUpdate,
  type PolicyRulePatch,
} from '../core/policyEngine.ts';
import { runProactiveDiscoveryCycle } from '../core/proactiveCeo.ts';
import {
  runAutonomousTick,
  setScheduledJobEnabled,
} from '../core/scheduler.ts';
import {
  evaluateOwaspMatrix,
  scanForSecrets,
  verifyAuditChain,
} from '../core/security.ts';
import { ToolExecutionEngine } from '../core/toolEngine.ts';
import { runWatchdogSweep } from '../core/watchdog.ts';
import {
  setCompanyBrainEntry,
} from '../core/companyBrain.ts';
import {
  buildGoogleMapsUrl,
  discoverProspectsFromMap,
} from '../agency/prospectFinder.ts';
import { auditProspectWebsite } from '../agency/websiteAuditor.ts';
import type {
  AuditedProspectItem,
  ProspectDiscoveryBatch,
} from '../components/ProspectFinderPanel.tsx';
import type {
  AgencyActionName,
  AgencyActionResult,
  AgencyWorkflowReport,
  AgentStatus,
  AuditChainVerification,
  AutonomousTickResult,
  AutonomyLevel,
  CeoDiscoveryReport,
  CompanyBrainCategory,
  CompanyBrainEntry,
  DataQualityReport,
  DiscoveredProspect,
  IntegrationId,
  InvoiceRecord,
  KernelConnectionConfig,
  MediaWorkflowReport,
  ObjectiveSpec,
  OperationalBiReport,
  OwaspControlStatus,
  PersistedCorpState,
  PolicyActionCategory,
  ProviderByokConfig,
  ProviderId,
  ResearchBrief,
  ResearchSourceMode,
  SecretScanResult,
  WatchdogSweepReport,
} from '../core/types.ts';
import type { GitHubOpsSnapshot } from '../components/EngineeringResearchView.tsx';
import {
  getConnectionSnapshots,
  testAllIntegrations,
  testIntegrationHealth,
  type ConnectionSnapshot,
  type ConnectionTestResult,
} from '../integrations/connectionCenter.ts';
import {
  listFailedWorkflowRuns,
  listRepoIssues,
  parseRepoSlug,
} from '../integrations/githubClient.ts';
import { runLiveCitedResearch } from '../integrations/researchEngine.ts';
import {
  createInvoiceDraft,
  runAgencyWorkflow,
  runMediaWorkflow,
} from '../business/studioOps.ts';
import {
  discoverAgencyLead,
  handleOwnerDealAction,
  processClientReply,
  type DiscoverAgencyLeadInput,
} from '../business/agencyPipeline.ts';
import {
  BrowserStorageAdapter,
  loadBrowserByokConfig,
  saveBrowserByokConfig,
} from '../storage/browserAdapter.ts';

export type KernelStatus = 'sandbox' | 'connecting' | 'connected' | 'error';

export interface CorpOSController {
  ready: boolean;
  busy: boolean;
  error: string | null;
  clearError: () => void;
  state: PersistedCorpState | null;
  chainStatus: AuditChainVerification | null;
  owaspMatrix: OwaspControlStatus[];
  biReport: OperationalBiReport | null;
  dataQuality: DataQualityReport | null;
  byokConfig: ProviderByokConfig;
  kernelConfig: KernelConnectionConfig;
  kernelStatus: KernelStatus;
  kernelError: string | null;
  tamperSimulated: boolean;
  lastTickResult: AutonomousTickResult | null;
  lastDiscoveryReport: CeoDiscoveryReport | null;
  lastWatchdogReport: WatchdogSweepReport | null;
  setAutonomyLevel: (level: AutonomyLevel) => Promise<void>;
  toggleKillSwitch: (reason?: string) => Promise<void>;
  setAgentStatus: (agentId: string, status: AgentStatus) => Promise<void>;
  rollbackAgentPrompt: (agentId: string, version: number) => Promise<void>;
  submitObjective: (input: {
    title: string;
    description: string;
    priority?: ObjectiveSpec['priority'];
    idempotencyKey?: string;
  }) => Promise<{ deduplicated: boolean; objectiveId: string } | null>;
  decideApproval: (
    ticketId: string,
    decision: 'APPROVED' | 'REJECTED',
    note?: string,
  ) => Promise<void>;
  runMeeting: (type: 'DAILY_STANDUP' | 'EXECUTIVE_REVIEW') => Promise<void>;
  runAutonomousTickNow: () => Promise<AutonomousTickResult | null>;
  runCeoDiscovery: (input?: {
    repo?: string;
    maxAutoTasks?: number;
  }) => Promise<CeoDiscoveryReport | null>;
  runWatchdogSweepNow: () => Promise<WatchdogSweepReport | null>;
  toggleScheduledJob: (jobId: string, enabled: boolean) => Promise<void>;
  addCrmLead: (input: {
    companyName: string;
    contactName?: string;
    notes?: string;
    score?: number;
    consentGranted?: boolean;
    optedOut?: boolean;
  }) => Promise<void>;
  requestCrmOutreachApproval: (leadId: string) => Promise<string | null>;
  addContentDraft: (input: {
    campaign: string;
    title: string;
    channel?: string;
    seoKeywords?: string[];
  }) => Promise<void>;
  requestContentPublishApproval: (itemId: string) => Promise<string | null>;
  runAgencyWorkflowAction: (input: {
    companyName: string;
    contactName?: string;
    contactEmail?: string;
    projectDescription?: string;
    amountInr?: number;
    consentGranted?: boolean;
  }) => Promise<AgencyWorkflowReport | null>;
  createInvoiceDraftAction: (input: {
    leadId: string;
    amountInr: number;
    description: string;
  }) => Promise<InvoiceRecord | null>;
  runMediaWorkflowAction: (input: {
    topic: string;
    campaign?: string;
  }) => Promise<MediaWorkflowReport | null>;
  discoverAgencyDeal: (input: DiscoverAgencyLeadInput) => Promise<AgencyActionResult | null>;
  runAgencyDealAction: (
    dealId: string,
    action: AgencyActionName,
  ) => Promise<AgencyActionResult | null>;
  processAgencyClientReply: (
    dealId: string,
    replyText: string,
  ) => Promise<AgencyActionResult | null>;
  discoverProspects: (input: {
    city: string;
    category: string;
  }) => Promise<ProspectDiscoveryBatch | null>;
  saveCompanyBrainEntry: (input: {
    id?: string;
    category: CompanyBrainCategory;
    title: string;
    content: string;
  }) => Promise<CompanyBrainEntry | null>;
  verifyAuditNow: () => Promise<AuditChainVerification | null>;
  simulateAuditTamperToggle: () => Promise<void>;
  testSelfVerificationBlock: (taskId: string) => Promise<string>;
  runSecretScanner: (payload: string) => SecretScanResult;
  runLegalSampleAudit: (params: {
    agentId: 'legal-manager' | 'legal-privacy' | 'legal-policy';
    topic: string;
    findingsSummary: string;
  }) => Promise<{ agentId: string; assessment: string; digestSha256: string } | null>;
  updateByokConfig: (next: ProviderByokConfig) => void;
  testProvider: (providerId: ProviderId) => Promise<ProviderTestResult>;
  connections: ConnectionSnapshot[];
  testConnection: (integrationId?: IntegrationId) => Promise<ConnectionTestResult[] | null>;
  updatePolicyRule: (
    category: PolicyActionCategory,
    patch: PolicyRulePatch,
  ) => Promise<void>;
  retryDlqItem: (dlqId: string) => Promise<void>;
  discardDlqItem: (dlqId: string, reason?: string) => Promise<void>;
  simulateDlqFailure: () => Promise<void>;
  runResearchQuery: (input: {
    query: string;
    source: ResearchSourceMode;
    rssUrl?: string;
  }) => Promise<ResearchBrief | null>;
  fetchGitHubOps: (repoSlug: string) => Promise<GitHubOpsSnapshot | null>;
  connectTermuxKernel: (baseUrl: string, bearerToken: string) => Promise<boolean>;
  disconnectTermuxKernel: () => Promise<void>;
  resetWorkspace: () => Promise<void>;
}

const DEFAULT_KERNEL_CONFIG: KernelConnectionConfig = {
  mode: 'browser_sandbox',
  baseUrl: 'http://127.0.0.1:4317',
  bearerToken: '',
};

function isLoopbackKernelUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

export function useCorpOS(): CorpOSController {
  const storageRef = useRef<BrowserStorageAdapter | null>(null);
  const orchestratorRef = useRef<CorpOSOrchestrator | null>(null);
  const meetingsRef = useRef<BlackboardMeetingEngine | null>(null);
  const toolEngineRef = useRef<ToolExecutionEngine | null>(null);
  const savedAuditDetailsRef = useRef<string | null>(null);
  const sseAbortRef = useRef<AbortController | null>(null);

  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<PersistedCorpState | null>(null);
  const [chainStatus, setChainStatus] = useState<AuditChainVerification | null>(
    null,
  );
  const [byokConfig, setByokConfig] = useState<ProviderByokConfig>(() =>
    loadBrowserByokConfig(),
  );
  // Bearer token is intentionally kept strictly in React memory (never persisted to localStorage)
  const [kernelConfig, setKernelConfig] = useState<KernelConnectionConfig>(
    DEFAULT_KERNEL_CONFIG,
  );
  const [kernelStatus, setKernelStatus] = useState<KernelStatus>('sandbox');
  const [kernelError, setKernelError] = useState<string | null>(null);
  const [tamperSimulated, setTamperSimulated] = useState(false);
  const [lastTickResult, setLastTickResult] =
    useState<AutonomousTickResult | null>(null);
  const [lastDiscoveryReport, setLastDiscoveryReport] =
    useState<CeoDiscoveryReport | null>(null);
  const [lastWatchdogReport, setLastWatchdogReport] =
    useState<WatchdogSweepReport | null>(null);

  const kernelConfigRef = useRef<KernelConnectionConfig>(kernelConfig);
  kernelConfigRef.current = kernelConfig;

  const fetchKernelOverview = useCallback(
    async (baseUrl: string, bearerToken: string) => {
      const cleanBase = baseUrl.replace(/\/$/, '');
      const resp = await fetch(`${cleanBase}/api/overview`, {
        headers: {
          Authorization: `Bearer ${bearerToken}`,
        },
      });
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || `Termux Kernel responded with HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as {
        state: PersistedCorpState;
        chainStatus: AuditChainVerification;
      };
      setState(data.state);
      setChainStatus(data.chainStatus);
      return data;
    },
    [],
  );

  const syncSnapshot = useCallback(async () => {
    const kcfg = kernelConfigRef.current;
    if (kcfg.mode === 'termux_kernel' && kcfg.bearerToken) {
      await fetchKernelOverview(kcfg.baseUrl, kcfg.bearerToken);
      return;
    }
    const storage = storageRef.current;
    if (!storage) return;
    const current = storage.getState();
    const cloned: PersistedCorpState = JSON.parse(JSON.stringify(current));
    const chain = await verifyAuditChain(cloned.auditLog);
    setState(cloned);
    setChainStatus(chain);
  }, [fetchKernelOverview]);

  const stopSseStream = useCallback(() => {
    if (sseAbortRef.current) {
      sseAbortRef.current.abort();
      sseAbortRef.current = null;
    }
  }, []);

  const startSseStream = useCallback(
    (baseUrl: string, bearerToken: string) => {
      stopSseStream();
      const abort = new AbortController();
      sseAbortRef.current = abort;
      const cleanBase = baseUrl.replace(/\/$/, '');

      (async () => {
        try {
          const resp = await fetch(`${cleanBase}/api/events/stream`, {
            headers: {
              Authorization: `Bearer ${bearerToken}`,
              Accept: 'text/event-stream',
            },
            signal: abort.signal,
          });
          if (!resp.ok || !resp.body) return;
          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (!abort.signal.aborted) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() ?? '';
            for (const block of blocks) {
              if (block.includes('event: state_updated')) {
                await fetchKernelOverview(cleanBase, bearerToken);
              }
            }
          }
        } catch {
          // Stream closed or aborted cleanly
        }
      })();
    },
    [fetchKernelOverview, stopSseStream],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      const storage = new BrowserStorageAdapter();
      await storage.init();
      const gateway = new ModelGateway(storage, loadBrowserByokConfig());
      const orchestrator = new CorpOSOrchestrator(storage, gateway);
      const meetings = new BlackboardMeetingEngine(orchestrator);
      const toolEngine = new ToolExecutionEngine(orchestrator);

      storageRef.current = storage;
      orchestratorRef.current = orchestrator;
      meetingsRef.current = meetings;
      toolEngineRef.current = toolEngine;

      if (!active) return;
      await syncSnapshot();
      setReady(true);
    })().catch((err) => {
      if (active) {
        setError(err instanceof Error ? err.message : String(err));
        setReady(true);
      }
    });
    return () => {
      active = false;
      stopSseStream();
    };
  }, [syncSnapshot, stopSseStream]);

  const kernelFetchJson = useCallback(
    async <T,>(
      endpoint: string,
      init?: { method?: string; body?: unknown },
    ): Promise<T> => {
      const kcfg = kernelConfigRef.current;
      const cleanBase = kcfg.baseUrl.replace(/\/$/, '');
      const resp = await fetch(`${cleanBase}${endpoint}`, {
        method: init?.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${kcfg.bearerToken}`,
          ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
      const payload = (await resp.json().catch(() => ({}))) as T & {
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(payload.error || `Kernel request failed (HTTP ${resp.status})`);
      }
      return payload;
    },
    [],
  );

  const withAction = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      setBusy(true);
      setError(null);
      try {
        const res = await fn();
        await syncSnapshot();
        return res;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        try {
          await syncSnapshot();
        } catch {
          // ignore follow-up sync failure
        }
        return null;
      } finally {
        setBusy(false);
      }
    },
    [syncSnapshot],
  );

  const connectTermuxKernel = useCallback(
    async (baseUrl: string, bearerToken: string): Promise<boolean> => {
      const cleanUrl = baseUrl.trim().replace(/\/$/, '');
      const cleanToken = bearerToken.trim();
      setKernelError(null);

      if (!isLoopbackKernelUrl(cleanUrl)) {
        setKernelStatus('error');
        setKernelError(
          'Only local loopback URLs (http://127.0.0.1:4317 or http://localhost:4317) are permitted.',
        );
        return false;
      }
      if (!cleanToken) {
        setKernelStatus('error');
        setKernelError('Owner Bearer token from `node cli.mjs serve` is required.');
        return false;
      }

      setKernelStatus('connecting');
      try {
        await fetchKernelOverview(cleanUrl, cleanToken);
        const nextCfg: KernelConnectionConfig = {
          mode: 'termux_kernel',
          baseUrl: cleanUrl,
          bearerToken: cleanToken,
        };
        kernelConfigRef.current = nextCfg;
        setKernelConfig(nextCfg);
        setKernelStatus('connected');
        startSseStream(cleanUrl, cleanToken);
        return true;
      } catch (err) {
        setKernelStatus('error');
        setKernelError(err instanceof Error ? err.message : String(err));
        return false;
      }
    },
    [fetchKernelOverview, startSseStream],
  );

  const disconnectTermuxKernel = useCallback(async () => {
    stopSseStream();
    const nextCfg: KernelConnectionConfig = {
      mode: 'browser_sandbox',
      baseUrl: kernelConfigRef.current.baseUrl,
      bearerToken: '',
    };
    kernelConfigRef.current = nextCfg;
    setKernelConfig(nextCfg);
    setKernelStatus('sandbox');
    setKernelError(null);
    await syncSnapshot();
  }, [stopSseStream, syncSnapshot]);

  const setAutonomyLevel = useCallback(
    async (level: AutonomyLevel) => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          await kernelFetchJson('/api/system/autonomy', {
            method: 'POST',
            body: { level },
          });
          return;
        }
        await orchestratorRef.current!.setAutonomyLevel(level);
      });
    },
    [withAction, kernelFetchJson],
  );

  const toggleKillSwitch = useCallback(
    async (reason?: string) => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          const currentlyStopped = state?.company.emergencyStopped ?? false;
          await kernelFetchJson('/api/system/emergency-stop', {
            method: 'POST',
            body: {
              stop: !currentlyStopped,
              reason:
                reason ||
                (currentlyStopped
                  ? 'Owner resumed operations from Control Center'
                  : 'Owner activated Emergency Kill Switch from Control Center'),
            },
          });
          return;
        }
        const orch = orchestratorRef.current!;
        if (orch.getState().company.emergencyStopped) {
          await orch.resumeFromKillSwitch(reason);
        } else {
          await orch.triggerKillSwitch(
            reason || 'Owner activated Emergency Kill Switch from Control Center',
          );
        }
      });
    },
    [withAction, kernelFetchJson, state?.company.emergencyStopped],
  );

  const setAgentStatus = useCallback(
    async (agentId: string, status: AgentStatus) => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          await kernelFetchJson(`/api/agents/${encodeURIComponent(agentId)}/status`, {
            method: 'PATCH',
            body: { status },
          });
          return;
        }
        await orchestratorRef.current!.setAgentStatus(agentId, status);
      });
    },
    [withAction, kernelFetchJson],
  );

  const rollbackAgentPrompt = useCallback(
    async (agentId: string, version: number) => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          await kernelFetchJson(
            `/api/agents/${encodeURIComponent(agentId)}/prompt/rollback`,
            {
              method: 'POST',
              body: { version },
            },
          );
          return;
        }
        await orchestratorRef.current!.rollbackAgentPrompt(agentId, version);
      });
    },
    [withAction, kernelFetchJson],
  );

  const submitObjective = useCallback(
    async (input: {
      title: string;
      description: string;
      priority?: ObjectiveSpec['priority'];
      idempotencyKey?: string;
    }) => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          const res = await kernelFetchJson<{
            objective: ObjectiveSpec;
            deduplicated: boolean;
          }>('/api/objectives', {
            method: 'POST',
            body: input,
          });
          return { deduplicated: res.deduplicated, objectiveId: res.objective.id };
        }
        const res = await orchestratorRef.current!.submitAndExecuteObjective(input);
        return { deduplicated: res.deduplicated, objectiveId: res.objective.id };
      });
    },
    [withAction, kernelFetchJson],
  );

  const decideApproval = useCallback(
    async (
      ticketId: string,
      decision: 'APPROVED' | 'REJECTED',
      note?: string,
    ) => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          await kernelFetchJson(
            `/api/approvals/${encodeURIComponent(ticketId)}/decide`,
            {
              method: 'POST',
              body: { decision, note },
            },
          );
          return;
        }
        await orchestratorRef.current!.decideApproval(ticketId, decision, note);
      });
    },
    [withAction, kernelFetchJson],
  );

  const runMeeting = useCallback(
    async (type: 'DAILY_STANDUP' | 'EXECUTIVE_REVIEW') => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          await kernelFetchJson('/api/meetings/trigger', {
            method: 'POST',
            body: { type },
          });
          return;
        }
        await meetingsRef.current!.runMeeting(type);
      });
    },
    [withAction, kernelFetchJson],
  );

  const runAutonomousTickNow = useCallback(async () => {
    const res = await withAction(async () => {
      if (kernelConfigRef.current.mode === 'termux_kernel') {
        const data = await kernelFetchJson<{ result: AutonomousTickResult }>(
          '/api/scheduler/tick',
          {
            method: 'POST',
            body: { forceDue: true },
          },
        );
        return data.result;
      }
      return runAutonomousTick(orchestratorRef.current!, meetingsRef.current!, {
        forceDue: true,
      });
    });
    if (res) {
      setLastTickResult(res);
    }
    return res;
  }, [withAction, kernelFetchJson]);

  const runCeoDiscovery = useCallback(
    async (input?: {
      repo?: string;
      maxAutoTasks?: number;
    }): Promise<CeoDiscoveryReport | null> => {
      const res = await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          const data = await kernelFetchJson<{ report: CeoDiscoveryReport }>(
            '/api/ceo/discover',
            {
              method: 'POST',
              body: {
                repo: input?.repo,
                maxAutoTasks: input?.maxAutoTasks ?? 5,
              },
            },
          );
          return data.report;
        }
        return runProactiveDiscoveryCycle(orchestratorRef.current!, {
          repo: input?.repo,
          maxAutoTasks: input?.maxAutoTasks ?? 5,
        });
      });
      if (res) {
        setLastDiscoveryReport(res);
      }
      return res;
    },
    [withAction, kernelFetchJson],
  );

  const runWatchdogSweepNow = useCallback(async (): Promise<WatchdogSweepReport | null> => {
    const res = await withAction(async () => {
      if (kernelConfigRef.current.mode === 'termux_kernel') {
        const data = await kernelFetchJson<{ report: WatchdogSweepReport }>(
          '/api/watchdog/sweep',
          {
            method: 'POST',
            body: {},
          },
        );
        return data.report;
      }
      return runWatchdogSweep(orchestratorRef.current!);
    });
    if (res) {
      setLastWatchdogReport(res);
    }
    return res;
  }, [withAction, kernelFetchJson]);

  const toggleScheduledJob = useCallback(
    async (jobId: string, enabled: boolean) => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          await kernelFetchJson(
            `/api/scheduler/jobs/${encodeURIComponent(jobId)}`,
            {
              method: 'PATCH',
              body: { enabled },
            },
          );
          return;
        }
        await setScheduledJobEnabled(orchestratorRef.current!, jobId, enabled);
      });
    },
    [withAction, kernelFetchJson],
  );

  const addCrmLead = useCallback(
    async (input: {
      companyName: string;
      contactName?: string;
      notes?: string;
      score?: number;
      consentGranted?: boolean;
      optedOut?: boolean;
    }) => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          await kernelFetchJson('/api/crm/leads', {
            method: 'POST',
            body: input,
          });
          return;
        }
        await orchestratorRef.current!.addCrmLead(input);
      });
    },
    [withAction, kernelFetchJson],
  );

  const requestCrmOutreachApproval = useCallback(
    async (leadId: string): Promise<string | null> => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          const data = await kernelFetchJson<{ ticket: { id: string } }>(
            `/api/crm/leads/${encodeURIComponent(leadId)}/request-approval`,
            { method: 'POST', body: {} },
          );
          return data.ticket.id;
        }
        const res =
          await orchestratorRef.current!.requestCrmOutreachApproval(leadId);
        return res.ticket.id;
      });
    },
    [withAction, kernelFetchJson],
  );

  const addContentDraft = useCallback(
    async (input: {
      campaign: string;
      title: string;
      channel?: string;
      seoKeywords?: string[];
    }) => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          await kernelFetchJson('/api/marketing/drafts', {
            method: 'POST',
            body: input,
          });
          return;
        }
        await orchestratorRef.current!.addContentDraft(input);
      });
    },
    [withAction, kernelFetchJson],
  );

  const requestContentPublishApproval = useCallback(
    async (itemId: string): Promise<string | null> => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          const data = await kernelFetchJson<{ ticket: { id: string } }>(
            `/api/marketing/drafts/${encodeURIComponent(itemId)}/request-approval`,
            { method: 'POST', body: {} },
          );
          return data.ticket.id;
        }
        const res =
          await orchestratorRef.current!.requestContentPublishApproval(itemId);
        return res.ticket.id;
      });
    },
    [withAction, kernelFetchJson],
  );

  const runAgencyWorkflowAction = useCallback(
    async (input: {
      companyName: string;
      contactName?: string;
      contactEmail?: string;
      projectDescription?: string;
      amountInr?: number;
      consentGranted?: boolean;
    }): Promise<AgencyWorkflowReport | null> => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          const data = await kernelFetchJson<{ report: AgencyWorkflowReport }>(
            '/api/agency/workflow',
            { method: 'POST', body: input },
          );
          return data.report;
        }
        return runAgencyWorkflow(orchestratorRef.current!, input);
      });
    },
    [withAction, kernelFetchJson],
  );

  const createInvoiceDraftAction = useCallback(
    async (input: {
      leadId: string;
      amountInr: number;
      description: string;
    }): Promise<InvoiceRecord | null> => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          const data = await kernelFetchJson<{ invoice: InvoiceRecord }>(
            '/api/agency/invoice',
            { method: 'POST', body: input },
          );
          return data.invoice;
        }
        const orch = orchestratorRef.current!;
        const lead = orch
          .getState()
          .crmLeads.find((l) => l.leadId === input.leadId);
        const res = await createInvoiceDraft(orch, {
          leadId: input.leadId,
          clientName: lead?.companyName || input.leadId,
          amountInr: input.amountInr,
          description: input.description,
        });
        return res.invoice;
      });
    },
    [withAction, kernelFetchJson],
  );

  const runMediaWorkflowAction = useCallback(
    async (input: {
      topic: string;
      campaign?: string;
    }): Promise<MediaWorkflowReport | null> => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          const data = await kernelFetchJson<{ report: MediaWorkflowReport }>(
            '/api/media/plan',
            { method: 'POST', body: input },
          );
          return data.report;
        }
        return runMediaWorkflow(orchestratorRef.current!, {
          topic: input.topic,
          campaign: input.campaign,
          runResearch: false,
        });
      });
    },
    [withAction, kernelFetchJson],
  );

  const verifyAuditNow = useCallback(async () => {
    if (kernelConfigRef.current.mode === 'termux_kernel') {
      const result = await kernelFetchJson<AuditChainVerification>('/api/audit/verify');
      setChainStatus(result);
      return result;
    }
    if (!orchestratorRef.current) return null;
    const result = await orchestratorRef.current.verifyAuditIntegrity();
    setChainStatus(result);
    return result;
  }, [kernelFetchJson]);

  const simulateAuditTamperToggle = useCallback(async () => {
    if (kernelConfigRef.current.mode === 'termux_kernel') {
      setError('Audit tamper simulation is only available in Browser Sandbox mode.');
      return;
    }
    const storage = storageRef.current;
    if (!storage) return;
    const current = storage.getState();
    const target = current.auditLog[current.auditLog.length - 1];
    if (!target) return;

    if (!tamperSimulated) {
      savedAuditDetailsRef.current = target.details;
      target.details = `${target.details} [UNAUTHORIZED_ROW_MODIFICATION]`;
      setTamperSimulated(true);
    } else if (savedAuditDetailsRef.current !== null) {
      target.details = savedAuditDetailsRef.current;
      savedAuditDetailsRef.current = null;
      setTamperSimulated(false);
    }
    await syncSnapshot();
  }, [syncSnapshot, tamperSimulated]);

  const testSelfVerificationBlock = useCallback(
    async (taskId: string): Promise<string> => {
      if (kernelConfigRef.current.mode === 'termux_kernel') {
        return 'Switch to Browser Sandbox mode to run local self-verification fault injection.';
      }
      const orch = orchestratorRef.current;
      if (!orch) return 'Runtime not initialized';
      const task = orch.getState().tasks.find((t) => t.id === taskId);
      if (!task) return 'Task not found';
      const res = await orch.verifyTaskArtifact({
        taskId: task.id,
        verifierAgentId: task.assignedAgentId,
      });
      await syncSnapshot();
      return res.reason;
    },
    [syncSnapshot],
  );

  const runSecretScanner = useCallback(
    (payload: string) => scanForSecrets(payload),
    [],
  );

  const runLegalSampleAudit = useCallback(
    async (params: {
      agentId: 'legal-manager' | 'legal-privacy' | 'legal-policy';
      topic: string;
      findingsSummary: string;
    }) => {
      return withAction(async () => {
        if (!orchestratorRef.current) {
          throw new Error('Orchestrator unavailable.');
        }
        return orchestratorRef.current.runLegalAssessment(params);
      });
    },
    [withAction],
  );

  const updateByokConfig = useCallback((next: ProviderByokConfig) => {
    setByokConfig(next);
    saveBrowserByokConfig(next);
    orchestratorRef.current?.gateway.updateConfig(next);
  }, []);

  const testProvider = useCallback(
    async (providerId: ProviderId): Promise<ProviderTestResult> => {
      const gw = orchestratorRef.current?.gateway;
      if (!gw) {
        return {
          providerId,
          ok: false,
          httpStatus: 500,
          latencyMs: 0,
          message: 'Model Gateway is not initialized.',
        };
      }
      const res = await gw.testProviderConnection(providerId);
      await syncSnapshot();
      return res;
    },
    [syncSnapshot],
  );

  const sandboxEnvMap = useMemo<Record<string, string | undefined>>(
    () => ({
      CORPOS_GEMINI_KEY: byokConfig.geminiApiKey || undefined,
      CORPOS_GROQ_KEY: byokConfig.groqApiKey || undefined,
      CORPOS_CF_TOKEN: byokConfig.cloudflareApiToken || undefined,
      CORPOS_CF_ACCOUNT_ID: byokConfig.cloudflareAccountId || undefined,
      CORPOS_OPENROUTER_KEY: byokConfig.openrouterApiKey || undefined,
      CORPOS_LLAMACPP_URL: byokConfig.localLlamaUrl || undefined,
    }),
    [byokConfig],
  );

  const connections = useMemo<ConnectionSnapshot[]>(() => {
    if (!state) return [];
    if (kernelConfig.mode === 'termux_kernel') {
      return (state.integrations || []).map((i) => ({
        ...i,
        configuredEnv: i.status === 'CONNECTED' ? [...i.requiredEnv] : [],
        missingEnv: i.status === 'DISCONNECTED' ? [...i.requiredEnv] : [],
        isConfigured: i.status !== 'DISCONNECTED',
      }));
    }
    return getConnectionSnapshots(state, sandboxEnvMap);
  }, [state, kernelConfig.mode, sandboxEnvMap]);

  const testConnection = useCallback(
    async (integrationId?: IntegrationId): Promise<ConnectionTestResult[] | null> => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          if (integrationId) {
            const data = await kernelFetchJson<{ result: ConnectionTestResult }>(
              '/api/connections/test',
              { method: 'POST', body: { integrationId } },
            );
            return [data.result];
          }
          const data = await kernelFetchJson<{ results: ConnectionTestResult[] }>(
            '/api/connections/test',
            { method: 'POST', body: {} },
          );
          return data.results;
        }
        const orch = orchestratorRef.current!;
        if (integrationId) {
          const single = await testIntegrationHealth(orch, integrationId, {
            env: sandboxEnvMap,
          });
          return [single];
        }
        return testAllIntegrations(orch, { env: sandboxEnvMap });
      });
    },
    [withAction, kernelFetchJson, sandboxEnvMap],
  );

  const updatePolicyRule = useCallback(
    async (category: PolicyActionCategory, patch: PolicyRulePatch) => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          await kernelFetchJson(`/api/policies/${encodeURIComponent(category)}`, {
            method: 'PATCH',
            body: patch,
          });
          return;
        }
        await applyPolicyRuleUpdate(orchestratorRef.current!, category, patch);
      });
    },
    [withAction, kernelFetchJson],
  );

  const retryDlqItem = useCallback(
    async (dlqId: string) => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          await kernelFetchJson(`/api/dlq/${encodeURIComponent(dlqId)}/retry`, {
            method: 'POST',
            body: {},
          });
          return;
        }
        await toolEngineRef.current!.retryDlqItem(
          dlqId,
          async (params) => ({
            recovered: true,
            params,
          }),
          { ownerApproved: true },
        );
      });
    },
    [withAction, kernelFetchJson],
  );

  const discardDlqItem = useCallback(
    async (dlqId: string, reason?: string) => {
      await withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          await kernelFetchJson(`/api/dlq/${encodeURIComponent(dlqId)}/discard`, {
            method: 'POST',
            body: { reason },
          });
          return;
        }
        await toolEngineRef.current!.discardDlqItem(dlqId, reason);
      });
    },
    [withAction, kernelFetchJson],
  );

  const simulateDlqFailure = useCallback(async () => {
    if (kernelConfigRef.current.mode === 'termux_kernel') {
      setError('DLQ failure simulation is only available in Browser Sandbox mode.');
      return;
    }
    await withAction(async () => {
      await toolEngineRef.current!.executeTool({
        actorId: 'sec-ciso',
        toolName: 'security.audit',
        actionCategory: 'FILE_READ',
        targetScope: 'workspace/audit.ts',
        params: { scope: 'workspace' },
        maxRetries: 1,
        baseBackoffMs: 5,
        handler: async () => {
          throw new Error('Simulated transient upstream timeout for DLQ recovery test');
        },
      });
    });
  }, [withAction]);

  const runResearchQuery = useCallback(
    async (input: {
      query: string;
      source: ResearchSourceMode;
      rssUrl?: string;
    }): Promise<ResearchBrief | null> => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          const data = await kernelFetchJson<{ brief: ResearchBrief }>(
            '/api/research',
            {
              method: 'POST',
              body: {
                query: input.query,
                source: input.source,
                rssUrl: input.rssUrl,
              },
            },
          );
          return data.brief;
        }
        return runLiveCitedResearch(orchestratorRef.current!, input.query, {
          source: input.source,
          rssUrl: input.rssUrl,
          env: sandboxEnvMap,
        });
      });
    },
    [withAction, kernelFetchJson, sandboxEnvMap],
  );

  const fetchGitHubOps = useCallback(
    async (repoSlug: string): Promise<GitHubOpsSnapshot | null> => {
      try {
        const { owner, repo } = parseRepoSlug(repoSlug);
        const fetchedAt = new Date().toISOString();
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          const encoded = encodeURIComponent(`${owner}/${repo}`);
          const [issuesResp, runsResp] = await Promise.all([
            kernelFetchJson<{
              ok: boolean;
              issues: GitHubOpsSnapshot['issues'];
              error?: string;
            }>(`/api/github/issues?repo=${encoded}`),
            kernelFetchJson<{
              ok: boolean;
              runs: GitHubOpsSnapshot['runs'];
              error?: string;
            }>(`/api/github/runs?repo=${encoded}`),
          ]);
          return {
            repo: `${owner}/${repo}`,
            issues: issuesResp.issues ?? [],
            runs: runsResp.runs ?? [],
            issuesError: issuesResp.ok ? undefined : issuesResp.error,
            runsError: runsResp.ok ? undefined : runsResp.error,
            fetchedAt,
          };
        }

        const [issuesRes, runsRes] = await Promise.all([
          listRepoIssues(owner, repo, { env: sandboxEnvMap }),
          listFailedWorkflowRuns(owner, repo, { env: sandboxEnvMap }),
        ]);
        return {
          repo: `${owner}/${repo}`,
          issues: issuesRes.issues,
          runs: runsRes.runs,
          issuesError: issuesRes.ok ? undefined : issuesRes.error,
          runsError: runsRes.ok ? undefined : runsRes.error,
          fetchedAt,
        };
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return null;
      }
    },
    [kernelFetchJson, sandboxEnvMap],
  );

  const discoverAgencyDeal = useCallback(
    async (input: DiscoverAgencyLeadInput): Promise<AgencyActionResult | null> => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          throw new Error(
            'Run `node cli.mjs pipeline discover` on your Termux Kernel, or switch to Sandbox mode for browser deal demos.',
          );
        }
        return discoverAgencyLead(orchestratorRef.current!, input);
      });
    },
    [withAction],
  );

  const runAgencyDealAction = useCallback(
    async (
      dealId: string,
      action: AgencyActionName,
    ): Promise<AgencyActionResult | null> => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          throw new Error(
            `Tap the Telegram 1-Click button or run \`node cli.mjs pipeline ${action} ${dealId}\` on your Termux Kernel.`,
          );
        }
        return handleOwnerDealAction(orchestratorRef.current!, dealId, action, {
          env: sandboxEnvMap,
        });
      });
    },
    [withAction, sandboxEnvMap],
  );

  const processAgencyClientReply = useCallback(
    async (
      dealId: string,
      replyText: string,
    ): Promise<AgencyActionResult | null> => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          throw new Error(
            `Run \`node cli.mjs pipeline reply ${dealId} "..."\` on your Termux Kernel.`,
          );
        }
        return processClientReply(orchestratorRef.current!, dealId, replyText, {
          env: sandboxEnvMap,
        });
      });
    },
    [withAction, sandboxEnvMap],
  );

  const discoverProspects = useCallback(
    async (input: {
      city: string;
      category: string;
    }): Promise<ProspectDiscoveryBatch | null> => {
      return withAction(async () => {
        const orch = orchestratorRef.current!;
        const city = input.city.trim();
        const category = input.category.trim();
        const capCat = category.charAt(0).toUpperCase() + category.slice(1);

        try {
          const fastFetch: typeof fetch = async (inputUrl, init) => {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 4500);
            try {
              return await fetch(inputUrl, { ...init, signal: ctrl.signal });
            } finally {
              clearTimeout(timer);
            }
          };

          const report = await discoverProspectsFromMap(orch, {
            city,
            category,
            limit: 6,
            env: sandboxEnvMap,
            fetchImpl: fastFetch,
          });

          if (report.discovered.length > 0) {
            const items: AuditedProspectItem[] = [];
            for (const prospect of report.discovered) {
              const audit = await auditProspectWebsite(orch, prospect.website, {
                timeoutMs: 3500,
              });
              items.push({ prospect, audit });
            }
            items.sort((a, b) => b.audit.fitScore - a.audit.fitScore);
            return { report, items, usedSandboxFallback: false };
          }
        } catch (err) {
          // Graceful browser-sandbox fallback if live OSM Overpass is unreachable or CORS-restricted
          const reason = err instanceof Error ? err.message : String(err);
          const now = new Date().toISOString();
          const samples: Array<{
            name: string;
            locality: string;
            phone: string;
            website: string | null;
            fitScore: number;
            hasHttps: boolean;
            hasMobileViewport: boolean;
            hasWhatsAppOrBookingCta: boolean;
            painPointHook: string;
          }> = [
            {
              name: `${city.split(',')[0].trim()} Prime ${capCat} Care`,
              locality: `Main Road, ${city}`,
              phone: '+91 98220 41102',
              website: null,
              fitScore: 85,
              hasHttps: false,
              hasMobileViewport: false,
              hasWhatsAppOrBookingCta: false,
              painPointHook:
                'No website found on listing — losing local mobile customers before they can book.',
            },
            {
              name: `Arogya ${capCat} Studio`,
              locality: `Sector 24, ${city}`,
              phone: '+91 98231 55219',
              website: `http://arogya-${category.toLowerCase().replace(/[^a-z0-9]/g, '')}.example.in`,
              fitScore: 95,
              hasHttps: false,
              hasMobileViewport: false,
              hasWhatsAppOrBookingCta: false,
              painPointHook:
                'Website runs without HTTPS and lacks mobile viewport layout and has no instant WhatsApp or booking CTA — adding a fast mobile + WhatsApp booking flow removes friction.',
            },
            {
              name: `Urban ${capCat} Hub`,
              locality: `Station Chowk, ${city}`,
              phone: '+91 97654 30218',
              website: `https://urban-${category.toLowerCase().replace(/[^a-z0-9]/g, '')}.example.in`,
              fitScore: 75,
              hasHttps: true,
              hasMobileViewport: true,
              hasWhatsAppOrBookingCta: false,
              painPointHook:
                'Website has no instant WhatsApp or booking CTA — adding a fast mobile + WhatsApp booking flow removes friction.',
            },
          ];

          const discovered: DiscoveredProspect[] = samples.map((s) => ({
            name: s.name,
            category,
            address: s.locality,
            phone: s.phone,
            website: s.website,
            email: null,
            lat: null,
            lon: null,
            googleMapsUrl: buildGoogleMapsUrl(s.name, s.locality),
            source: 'openstreetmap',
            trustLevel: 'EXTERNAL_UNTRUSTED',
          }));

          const items: AuditedProspectItem[] = samples.map((s, idx) => ({
            prospect: discovered[idx],
            audit: {
              url: s.website,
              reachable: Boolean(s.website),
              ssrfBlocked: false,
              ssrfReason: null,
              hasWebsite: Boolean(s.website),
              hasHttps: s.hasHttps,
              hasMobileViewport: s.hasMobileViewport,
              hasWhatsAppOrBookingCta: s.hasWhatsAppOrBookingCta,
              publicEmail: null,
              publicPhone: s.phone,
              fitScore: s.fitScore,
              qualifiedForOwnerQueue: s.fitScore >= 70,
              painPointHook: s.painPointHook,
              injectionsStripped: 0,
              bytesRead: 0,
              trustLevel: 'EXTERNAL_UNTRUSTED',
              auditedAt: now,
            },
          }));

          items.sort((a, b) => b.audit.fitScore - a.audit.fitScore);

          await orch.appendAudit({
            actorId: 'sales-prospector',
            eventType: 'PROSPECT_DISCOVERED',
            targetId: `${city}:${category}`,
            outcome: 'ALLOW',
            details: `Raghav (Prospector) generated ${items.length} sandbox preview ${category} prospects in ${city} after live OSM error (${reason.slice(0, 80)}).`,
          });

          return {
            report: {
              city,
              category,
              sourceUsed: 'openstreetmap',
              discovered,
              skippedDuplicates: 0,
              skippedOptOut: 0,
              trustLevel: 'EXTERNAL_UNTRUSTED',
              fetchedAt: now,
            },
            items,
            usedSandboxFallback: true,
            fallbackReason: reason,
          };
        }

        // Empty live OSM result fallback
        const now = new Date().toISOString();
        return {
          report: {
            city,
            category,
            sourceUsed: 'openstreetmap',
            discovered: [],
            skippedDuplicates: 0,
            skippedOptOut: 0,
            trustLevel: 'EXTERNAL_UNTRUSTED',
            fetchedAt: now,
          },
          items: [],
          usedSandboxFallback: false,
        };
      });
    },
    [withAction, sandboxEnvMap],
  );

  const saveCompanyBrainEntry = useCallback(
    async (input: {
      id?: string;
      category: CompanyBrainCategory;
      title: string;
      content: string;
    }): Promise<CompanyBrainEntry | null> => {
      return withAction(async () => {
        if (kernelConfigRef.current.mode === 'termux_kernel') {
          throw new Error(
            'Use `node cli.mjs brain set <category> <title> <content>` on Termux Kernel, or switch to Sandbox mode.',
          );
        }
        return setCompanyBrainEntry(orchestratorRef.current!, input);
      });
    },
    [withAction],
  );

  const resetWorkspace = useCallback(async () => {
    if (kernelConfigRef.current.mode === 'termux_kernel') {
      setError('Workspace reset is disabled while connected to a live Termux Kernel.');
      return;
    }
    await withAction(async () => {
      savedAuditDetailsRef.current = null;
      setTamperSimulated(false);
      await storageRef.current!.reset();
    });
  }, [withAction]);

  const owaspMatrix = useMemo(
    () => (state && chainStatus ? evaluateOwaspMatrix(state, chainStatus) : []),
    [state, chainStatus],
  );

  const biReport = useMemo(
    () => (state ? computeOperationalBiReport(state) : null),
    [state],
  );

  const dataQuality = useMemo(
    () => (state ? runDataQualityAudit(state) : null),
    [state],
  );

  return {
    ready,
    busy,
    error,
    clearError: () => setError(null),
    state,
    chainStatus,
    owaspMatrix,
    biReport,
    dataQuality,
    byokConfig,
    kernelConfig,
    kernelStatus,
    kernelError,
    tamperSimulated,
    lastTickResult,
    lastDiscoveryReport,
    lastWatchdogReport,
    setAutonomyLevel,
    toggleKillSwitch,
    setAgentStatus,
    rollbackAgentPrompt,
    submitObjective,
    decideApproval,
    runMeeting,
    runAutonomousTickNow,
    runCeoDiscovery,
    runWatchdogSweepNow,
    toggleScheduledJob,
    addCrmLead,
    requestCrmOutreachApproval,
    addContentDraft,
    requestContentPublishApproval,
    runAgencyWorkflowAction,
    createInvoiceDraftAction,
    runMediaWorkflowAction,
    discoverAgencyDeal,
    runAgencyDealAction,
    processAgencyClientReply,
    discoverProspects,
    saveCompanyBrainEntry,
    verifyAuditNow,
    simulateAuditTamperToggle,
    testSelfVerificationBlock,
    runSecretScanner,
    runLegalSampleAudit,
    updateByokConfig,
    testProvider,
    connections,
    testConnection,
    updatePolicyRule,
    retryDlqItem,
    discardDlqItem,
    simulateDlqFailure,
    runResearchQuery,
    fetchGitHubOps,
    connectTermuxKernel,
    disconnectTermuxKernel,
    resetWorkspace,
  };
}
