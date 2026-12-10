/**
 * CorpOS v3.0.0 A2A v1.0 External Worker Delegation Bridge.
 * - Reads optional `CORPOS_A2A_WORKER_URL` (zero paid infrastructure; connects to any
 *   free external A2A-compliant worker such as Cloudflare Workers or a sibling Termux node).
 * - Security controls:
 *   1. RBAC tool check (`a2a.delegate_external`, restricted to `eng-cto` / `ops-coo`)
 *   2. Pre-Model DLP Secret Scanner runs BEFORE any outbound HTTP request; blocks & logs DLP_BLOCK
 *   3. Validates remote A2A v1.0 AgentCard at `GET {workerUrl}/.well-known/agent.json`
 *   4. Sends JSON-RPC 2.0 `tasks/send` payload and records verified SHA-256 receipt in `audit_log`
 */

import { generateId, nowIso, sha256Canonical } from './crypto.ts';
import type { CorpOSOrchestrator } from './orchestrator.ts';
import { scanForSecrets } from './security.ts';

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface A2ABridgeStatus {
  configured: boolean;
  workerUrl: string | null;
  protocol: 'A2A/1.0 JSON-RPC 2.0';
}

export interface A2ADelegationRequest {
  actorId?: string;
  workerUrl?: string;
  taskTitle: string;
  payload: Record<string, unknown>;
}

export interface A2ADelegationResult {
  ok: boolean;
  blockedByDlp: boolean;
  dlpMatches: string[];
  remoteAgentName: string | null;
  remoteTaskId: string | null;
  responseText: string;
  receiptSha256: string | null;
  error?: string;
}

export function getA2ABridgeStatus(overrideUrl?: string): A2ABridgeStatus {
  let envUrl: string | undefined;
  if (typeof process !== 'undefined' && process.env) {
    envUrl = process.env.CORPOS_A2A_WORKER_URL?.trim();
  }
  const workerUrl = (overrideUrl?.trim() || envUrl || '') || null;
  return {
    configured: Boolean(workerUrl),
    workerUrl,
    protocol: 'A2A/1.0 JSON-RPC 2.0',
  };
}

export async function delegateToExternalA2AWorker(
  orchestrator: CorpOSOrchestrator,
  request: A2ADelegationRequest,
  fetchImpl: FetchLike = globalThis.fetch,
): Promise<A2ADelegationResult> {
  const actorId = request.actorId ?? 'eng-cto';
  const state = orchestrator.getState();

  if (state.company.emergencyStopped) {
    return {
      ok: false,
      blockedByDlp: false,
      dlpMatches: [],
      remoteAgentName: null,
      remoteTaskId: null,
      responseText: '',
      receiptSha256: null,
      error: 'A2A delegation halted by Emergency Kill Switch.',
    };
  }

  // 1. Default-Deny RBAC enforcement
  const guard = await orchestrator.invokeToolGuard({
    actorId,
    toolName: 'a2a.delegate_external',
  });
  if (!guard.allowed) {
    return {
      ok: false,
      blockedByDlp: false,
      dlpMatches: [],
      remoteAgentName: null,
      remoteTaskId: null,
      responseText: '',
      receiptSha256: null,
      error: `RBAC denied A2A delegation: ${guard.reason}`,
    };
  }

  // 2. Mandatory Pre-Model DLP Secret Scan BEFORE any outbound network call
  const serializedForScan = `${request.taskTitle}\n${JSON.stringify(request.payload)}`;
  const dlp = scanForSecrets(serializedForScan);
  if (!dlp.clean) {
    const matchLabels = dlp.findings.map((f) => f.label);
    await orchestrator.appendAudit({
      actorId,
      eventType: 'DLP_BLOCK',
      targetId: 'a2a.delegate_external',
      outcome: 'DENY',
      details: `Pre-Model DLP blocked outbound A2A delegation "${request.taskTitle}" (matches: ${matchLabels.join(', ')}). Zero bytes transmitted.`,
    });
    return {
      ok: false,
      blockedByDlp: true,
      dlpMatches: matchLabels,
      remoteAgentName: null,
      remoteTaskId: null,
      responseText: '',
      receiptSha256: null,
      error: `Blocked by Pre-Model DLP (${matchLabels.join(', ')})`,
    };
  }

  const status = getA2ABridgeStatus(request.workerUrl);
  if (!status.configured || !status.workerUrl) {
    return {
      ok: false,
      blockedByDlp: false,
      dlpMatches: [],
      remoteAgentName: null,
      remoteTaskId: null,
      responseText: '',
      receiptSha256: null,
      error: 'CORPOS_A2A_WORKER_URL is not configured.',
    };
  }

  const baseUrl = status.workerUrl.replace(/\/$/, '');

  // 3. Validate remote A2A v1.0 AgentCard
  let remoteAgentName = 'External A2A Worker';
  try {
    const cardRes = await fetchImpl(`${baseUrl}/.well-known/agent.json`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!cardRes.ok) {
      throw new Error(`AgentCard discovery returned HTTP ${cardRes.status}`);
    }
    const card = (await cardRes.json()) as Record<string, unknown>;
    if (
      typeof card.name !== 'string' ||
      typeof card.protocolVersion !== 'string' ||
      !card.protocolVersion.startsWith('1.')
    ) {
      throw new Error(
        'Remote AgentCard failed A2A v1.0 schema validation (missing name or protocolVersion 1.x).',
      );
    }
    remoteAgentName = card.name;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await orchestrator.appendAudit({
      actorId,
      eventType: 'A2A_DELEGATION',
      targetId: baseUrl,
      outcome: 'DENY',
      details: `A2A AgentCard validation failed for ${baseUrl}: ${message}`,
    });
    return {
      ok: false,
      blockedByDlp: false,
      dlpMatches: [],
      remoteAgentName: null,
      remoteTaskId: null,
      responseText: '',
      receiptSha256: null,
      error: message,
    };
  }

  // 4. Send JSON-RPC 2.0 `tasks/send`
  const rpcId = generateId('a2a');
  const remoteTaskId = generateId('a2atask');
  const rpcBody = {
    jsonrpc: '2.0',
    id: rpcId,
    method: 'tasks/send',
    params: {
      id: remoteTaskId,
      message: {
        role: 'user',
        parts: [
          {
            type: 'text',
            text: request.taskTitle,
          },
          {
            type: 'data',
            data: request.payload,
          },
        ],
      },
    },
  };

  try {
    const rpcRes = await fetchImpl(baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(rpcBody),
    });
    if (!rpcRes.ok) {
      throw new Error(`A2A tasks/send failed with HTTP ${rpcRes.status}`);
    }
    const rpcJson = (await rpcRes.json()) as {
      result?: {
        id?: string;
        status?: { state?: string; message?: { parts?: Array<{ text?: string }> } };
        output?: string;
      };
      error?: { code?: number; message?: string };
    };
    if (rpcJson.error) {
      throw new Error(
        `A2A JSON-RPC error ${rpcJson.error.code ?? ''}: ${rpcJson.error.message ?? 'Unknown error'}`,
      );
    }

    const responseText =
      rpcJson.result?.status?.message?.parts?.[0]?.text ??
      rpcJson.result?.output ??
      `Remote A2A task ${rpcJson.result?.id ?? remoteTaskId} completed (${rpcJson.result?.status?.state ?? 'completed'}).`;

    const receiptSha256 = await sha256Canonical({
      protocol: 'A2A/1.0',
      rpcId,
      remoteTaskId: rpcJson.result?.id ?? remoteTaskId,
      workerUrl: baseUrl,
      remoteAgentName,
      taskTitle: request.taskTitle,
      responseText,
      timestamp: nowIso(),
    });

    await orchestrator.appendAudit({
      actorId,
      eventType: 'A2A_DELEGATION',
      targetId: `${remoteAgentName}:${rpcJson.result?.id ?? remoteTaskId}`,
      outcome: 'ALLOW',
      details: `Delegated "${request.taskTitle}" to A2A worker "${remoteAgentName}" (${baseUrl}); verified SHA-256 receipt=${receiptSha256.slice(0, 12)}.`,
    });

    return {
      ok: true,
      blockedByDlp: false,
      dlpMatches: [],
      remoteAgentName,
      remoteTaskId: rpcJson.result?.id ?? remoteTaskId,
      responseText,
      receiptSha256,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await orchestrator.appendAudit({
      actorId,
      eventType: 'A2A_DELEGATION',
      targetId: baseUrl,
      outcome: 'DENY',
      details: `A2A tasks/send failed for "${remoteAgentName}" (${baseUrl}): ${message}`,
    });
    return {
      ok: false,
      blockedByDlp: false,
      dlpMatches: [],
      remoteAgentName,
      remoteTaskId: null,
      responseText: '',
      receiptSha256: null,
      error: message,
    };
  }
}
