import { useCallback, useEffect, useRef, useState } from 'react';
import { ModelGateway } from '../core/gateway.ts';
import { BlackboardMeetingEngine } from '../core/meetings.ts';
import { CorpOSOrchestrator } from '../core/orchestrator.ts';
import {
  evaluateOwaspMatrix,
  scanForSecrets,
  verifyAuditChain,
} from '../core/security.ts';
import type {
  AgentStatus,
  AuditChainVerification,
  AutonomyLevel,
  ObjectiveSpec,
  OwaspControlStatus,
  PersistedCorpState,
  ProviderByokConfig,
  SecretScanResult,
} from '../core/types.ts';
import {
  BrowserStorageAdapter,
  loadBrowserByokConfig,
  saveBrowserByokConfig,
} from '../storage/browserAdapter.ts';

export interface CorpOSController {
  ready: boolean;
  busy: boolean;
  error: string | null;
  clearError: () => void;
  state: PersistedCorpState | null;
  chainStatus: AuditChainVerification | null;
  owaspMatrix: OwaspControlStatus[];
  byokConfig: ProviderByokConfig;
  tamperSimulated: boolean;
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
  verifyAuditNow: () => Promise<AuditChainVerification | null>;
  simulateAuditTamperToggle: () => Promise<void>;
  testSelfVerificationBlock: (taskId: string) => Promise<string>;
  runSecretScanner: (payload: string) => SecretScanResult;
  updateByokConfig: (next: ProviderByokConfig) => void;
  resetWorkspace: () => Promise<void>;
}

export function useCorpOS(): CorpOSController {
  const storageRef = useRef<BrowserStorageAdapter | null>(null);
  const orchestratorRef = useRef<CorpOSOrchestrator | null>(null);
  const meetingsRef = useRef<BlackboardMeetingEngine | null>(null);
  const savedAuditDetailsRef = useRef<string | null>(null);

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
  const [tamperSimulated, setTamperSimulated] = useState(false);

  const syncSnapshot = useCallback(async () => {
    const storage = storageRef.current;
    if (!storage) return;
    const current = storage.getState();
    const cloned: PersistedCorpState = JSON.parse(JSON.stringify(current));
    const chain = await verifyAuditChain(cloned.auditLog);
    setState(cloned);
    setChainStatus(chain);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const storage = new BrowserStorageAdapter();
      await storage.init();
      const gateway = new ModelGateway(storage, loadBrowserByokConfig());
      const orchestrator = new CorpOSOrchestrator(storage, gateway);
      const meetings = new BlackboardMeetingEngine(orchestrator);

      storageRef.current = storage;
      orchestratorRef.current = orchestrator;
      meetingsRef.current = meetings;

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
    };
  }, [syncSnapshot]);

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
        await syncSnapshot();
        return null;
      } finally {
        setBusy(false);
      }
    },
    [syncSnapshot],
  );

  const setAutonomyLevel = useCallback(
    async (level: AutonomyLevel) => {
      await withAction(async () => {
        await orchestratorRef.current!.setAutonomyLevel(level);
      });
    },
    [withAction],
  );

  const toggleKillSwitch = useCallback(
    async (reason?: string) => {
      await withAction(async () => {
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
    [withAction],
  );

  const setAgentStatus = useCallback(
    async (agentId: string, status: AgentStatus) => {
      await withAction(async () => {
        await orchestratorRef.current!.setAgentStatus(agentId, status);
      });
    },
    [withAction],
  );

  const rollbackAgentPrompt = useCallback(
    async (agentId: string, version: number) => {
      await withAction(async () => {
        await orchestratorRef.current!.rollbackAgentPrompt(agentId, version);
      });
    },
    [withAction],
  );

  const submitObjective = useCallback(
    async (input: {
      title: string;
      description: string;
      priority?: ObjectiveSpec['priority'];
      idempotencyKey?: string;
    }) => {
      return withAction(async () => {
        const res = await orchestratorRef.current!.submitAndExecuteObjective(input);
        return { deduplicated: res.deduplicated, objectiveId: res.objective.id };
      });
    },
    [withAction],
  );

  const decideApproval = useCallback(
    async (
      ticketId: string,
      decision: 'APPROVED' | 'REJECTED',
      note?: string,
    ) => {
      await withAction(async () => {
        await orchestratorRef.current!.decideApproval(ticketId, decision, note);
      });
    },
    [withAction],
  );

  const runMeeting = useCallback(
    async (type: 'DAILY_STANDUP' | 'EXECUTIVE_REVIEW') => {
      await withAction(async () => {
        await meetingsRef.current!.runMeeting(type);
      });
    },
    [withAction],
  );

  const verifyAuditNow = useCallback(async () => {
    if (!orchestratorRef.current) return null;
    const result = await orchestratorRef.current.verifyAuditIntegrity();
    setChainStatus(result);
    return result;
  }, []);

  const simulateAuditTamperToggle = useCallback(async () => {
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

  const updateByokConfig = useCallback((next: ProviderByokConfig) => {
    setByokConfig(next);
    saveBrowserByokConfig(next);
    orchestratorRef.current?.gateway.updateConfig(next);
  }, []);

  const resetWorkspace = useCallback(async () => {
    await withAction(async () => {
      savedAuditDetailsRef.current = null;
      setTamperSimulated(false);
      await storageRef.current!.reset();
    });
  }, [withAction]);

  const owaspMatrix =
    state && chainStatus ? evaluateOwaspMatrix(state, chainStatus) : [];

  return {
    ready,
    busy,
    error,
    clearError: () => setError(null),
    state,
    chainStatus,
    owaspMatrix,
    byokConfig,
    tamperSimulated,
    setAutonomyLevel,
    toggleKillSwitch,
    setAgentStatus,
    rollbackAgentPrompt,
    submitObjective,
    decideApproval,
    runMeeting,
    verifyAuditNow,
    simulateAuditTamperToggle,
    testSelfVerificationBlock,
    runSecretScanner,
    updateByokConfig,
    resetWorkspace,
  };
}
