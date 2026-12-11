/**
 * CorpOS v4.0.0-stage4a Central Tool Execution Engine & Dead Letter Queue (DLQ).
 * Unified, audited execution pipeline for every agent tool call:
 * 1. Validate agent is ACTIVE and authorized via Default-Deny RBAC (ASI03)
 * 2. Verify MCP tool schema_sha256 integrity (ASI04)
 * 3. Evaluate Policy Engine (L0–L5, Self-Mod Lock, ₹0 Spend Lock, max_per_day)
 * 4. Run Pre-Model / Outbound Secret Scanner on parameters (ASI01 / ASI06)
 * 5. Validate input schema & execute with configurable timeout + exponential backoff retries
 * 6. On exhausted retries, push into dead_letter_queue (status = 'OPEN'), record tool_executions & SHA-256 audit_log
 * 7. Support safe, idempotent retryDlqItem(dlqId) and discardDlqItem(dlqId)
 */

import { generateId, nowIso } from './crypto.ts';
import type { CorpOSOrchestrator } from './orchestrator.ts';
import {
  evaluateActionPolicy,
  inferCategoryFromToolId,
} from './policyEngine.ts';
import {
  authorizeToolCall,
  issueExecutionToken,
  scanForSecrets,
} from './security.ts';
import type {
  DeadLetterItem,
  McpTool,
  PolicyActionCategory,
  PolicyEvaluationResult,
  PolicyVerdict,
  Task,
  ToolExecutionRecord,
  ToolExecutionStatus,
} from './types.ts';

export type ToolHandler<TResult = unknown> = (
  params: Record<string, unknown>,
  context: {
    execId: string;
    actorId: string;
    toolName: string;
    attempt: number;
  },
) => Promise<TResult> | TResult;

export interface ToolExecutionRequest<TResult = unknown> {
  actorId: string;
  toolName: string;
  actionCategory?: PolicyActionCategory;
  targetScope?: string;
  estimatedSpendInr?: number;
  taskId?: string | null;
  task?: Task;
  params?: Record<string, unknown>;
  handler?: ToolHandler<TResult>;
  timeoutMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  ownerApproved?: boolean;
}

export interface ToolExecutionOutcome<TResult = unknown> {
  ok: boolean;
  status: ToolExecutionStatus;
  policyVerdict: PolicyVerdict;
  policyResult?: PolicyEvaluationResult;
  result?: TResult;
  attempts: number;
  latencyMs: number;
  error?: string;
  dlqItem?: DeadLetterItem;
  execRecord: ToolExecutionRecord;
}

export interface DlqRetryOutcome<TResult = unknown> {
  ok: boolean;
  alreadyTerminal?: boolean;
  item: DeadLetterItem;
  result?: TResult;
  error?: string;
  execRecord?: ToolExecutionRecord;
}

function validateParametersAgainstSchema(
  tool: McpTool,
  params: Record<string, unknown>,
): { valid: boolean; reason?: string } {
  const schema = tool.parametersSchema as {
    type?: string;
    required?: string[];
  };
  if (schema?.type === 'object' && (typeof params !== 'object' || params === null || Array.isArray(params))) {
    return { valid: false, reason: `Tool "${tool.name}" requires an object parameter payload.` };
  }
  if (Array.isArray(schema?.required)) {
    for (const key of schema.required) {
      if (params[key] === undefined || params[key] === null) {
        return {
          valid: false,
          reason: `Tool "${tool.name}" missing required parameter "${key}".`,
        };
      }
    }
  }
  return { valid: true };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWithTimeout<T>(
  fn: () => Promise<T> | T,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race<T>([
      Promise.resolve().then(fn),
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`Tool execution timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export class ToolExecutionEngine {
  private readonly orchestrator: CorpOSOrchestrator;
  private readonly handlers = new Map<string, ToolHandler>();

  constructor(orchestrator: CorpOSOrchestrator) {
    this.orchestrator = orchestrator;
  }

  registerHandler(toolName: string, handler: ToolHandler): void {
    this.handlers.set(toolName, handler);
  }

  private resolveHandler<TResult>(
    toolName: string,
    override?: ToolHandler<TResult>,
  ): ToolHandler<TResult> {
    if (override) return override;
    const registered = this.handlers.get(toolName);
    if (registered) return registered as ToolHandler<TResult>;
    return (params) =>
      ({
        ok: true,
        toolName,
        echo: params,
        executedAt: nowIso(),
      }) as TResult;
  }

  async executeTool<TResult = unknown>(
    request: ToolExecutionRequest<TResult>,
  ): Promise<ToolExecutionOutcome<TResult>> {
    const startedAt = Date.now();
    const execId = generateId('exec');
    const state = this.orchestrator.getState();
    const params = request.params ?? {};
    const actionCategory: PolicyActionCategory =
      request.actionCategory ?? inferCategoryFromToolId(request.toolName);
    const task =
      request.task ??
      (request.taskId
        ? state.tasks.find((t) => t.id === request.taskId)
        : undefined);
    const taskId = request.taskId ?? task?.id ?? null;

    // 1 & 2. Validate agent ACTIVE, RBAC (ASI03), and MCP schema_sha256 (ASI04)
    const agent = state.agents.find((a) => a.id === request.actorId);
    const tool = state.mcpTools.find((t) => t.name === request.toolName);
    const executionToken =
      agent && task ? await issueExecutionToken(agent, task.id) : undefined;

    const rbac = await authorizeToolCall({
      agent,
      tool,
      toolName: request.toolName,
      task,
      executionToken,
    });

    if (!rbac.allowed || !tool) {
      const execRecord: ToolExecutionRecord = {
        execId,
        toolId: request.toolName,
        agentId: request.actorId,
        taskId,
        actionCategory,
        policyVerdict: 'DENY',
        status: 'DENIED',
        latencyMs: Date.now() - startedAt,
        attempts: 0,
        errorMessage: rbac.reason,
        createdAt: nowIso(),
      };
      await this.orchestrator.storage.appendToolExecution(execRecord);
      await this.orchestrator.appendAudit({
        actorId: request.actorId,
        eventType: rbac.eventType,
        targetId: request.toolName,
        outcome: 'DENY',
        details: rbac.reason,
      });
      return {
        ok: false,
        status: 'DENIED',
        policyVerdict: 'DENY',
        attempts: 0,
        latencyMs: execRecord.latencyMs,
        error: rbac.reason,
        execRecord,
      };
    }

    // 3. Evaluate Policy Engine (L0–L5, Self-Mod Lock, ₹0 Spend Lock, Daily Cap)
    const policyResult = evaluateActionPolicy(state, {
      actorId: request.actorId,
      actionCategory,
      targetScope: request.targetScope,
      estimatedSpendInr: request.estimatedSpendInr ?? 0,
    });

    if (
      policyResult.verdict === 'DENY' ||
      policyResult.verdict === 'DENY_SPEND_LIMIT'
    ) {
      const execRecord: ToolExecutionRecord = {
        execId,
        toolId: request.toolName,
        agentId: request.actorId,
        taskId,
        actionCategory,
        policyVerdict: policyResult.verdict,
        status: 'DENIED',
        latencyMs: Date.now() - startedAt,
        attempts: 0,
        errorMessage: policyResult.reason,
        createdAt: nowIso(),
      };
      await this.orchestrator.storage.appendToolExecution(execRecord);
      await this.orchestrator.appendAudit({
        actorId: request.actorId,
        eventType: 'SECURITY_DENY',
        targetId: `${request.toolName}:${actionCategory}`,
        outcome: 'DENY',
        details: policyResult.reason,
      });
      return {
        ok: false,
        status: 'DENIED',
        policyVerdict: policyResult.verdict,
        policyResult,
        attempts: 0,
        latencyMs: execRecord.latencyMs,
        error: policyResult.reason,
        execRecord,
      };
    }

    if (
      policyResult.verdict === 'REQUIRE_OWNER_APPROVAL' &&
      !request.ownerApproved
    ) {
      const execRecord: ToolExecutionRecord = {
        execId,
        toolId: request.toolName,
        agentId: request.actorId,
        taskId,
        actionCategory,
        policyVerdict: policyResult.verdict,
        status: 'PAUSED_APPROVAL',
        latencyMs: Date.now() - startedAt,
        attempts: 0,
        errorMessage: policyResult.reason,
        createdAt: nowIso(),
      };
      await this.orchestrator.storage.appendToolExecution(execRecord);
      await this.orchestrator.appendAudit({
        actorId: request.actorId,
        eventType: policyResult.selfModificationBlocked
          ? 'SECURITY_DENY'
          : 'POLICY_EVALUATED',
        targetId: `${request.toolName}:${actionCategory}`,
        outcome: 'PAUSED',
        details: policyResult.reason,
      });
      return {
        ok: false,
        status: 'PAUSED_APPROVAL',
        policyVerdict: policyResult.verdict,
        policyResult,
        attempts: 0,
        latencyMs: execRecord.latencyMs,
        error: policyResult.reason,
        execRecord,
      };
    }

    // 4. Pre-Model / Outbound Secret Scanner on parameters (ASI01 / ASI06)
    const serializedParams = JSON.stringify(params);
    const dlpScan = scanForSecrets(serializedParams);
    if (!dlpScan.clean) {
      const rulesTriggered = dlpScan.findings.map((f) => f.ruleId).join(', ');
      const reason = `Outbound DLP Secret Scanner blocked tool "${request.toolName}" parameters (${rulesTriggered}).`;
      const execRecord: ToolExecutionRecord = {
        execId,
        toolId: request.toolName,
        agentId: request.actorId,
        taskId,
        actionCategory,
        policyVerdict: 'DENY',
        status: 'DENIED',
        latencyMs: Date.now() - startedAt,
        attempts: 0,
        errorMessage: reason,
        createdAt: nowIso(),
      };
      await this.orchestrator.storage.appendToolExecution(execRecord);
      await this.orchestrator.appendAudit({
        actorId: request.actorId,
        eventType: 'DLP_BLOCK',
        targetId: request.toolName,
        outcome: 'DENY',
        details: reason,
      });
      return {
        ok: false,
        status: 'DENIED',
        policyVerdict: 'DENY',
        policyResult,
        attempts: 0,
        latencyMs: execRecord.latencyMs,
        error: reason,
        execRecord,
      };
    }

    // 5. Validate input schema
    const schemaCheck = validateParametersAgainstSchema(tool, params);
    if (!schemaCheck.valid) {
      const execRecord: ToolExecutionRecord = {
        execId,
        toolId: request.toolName,
        agentId: request.actorId,
        taskId,
        actionCategory,
        policyVerdict: policyResult.verdict,
        status: 'FAILED',
        latencyMs: Date.now() - startedAt,
        attempts: 0,
        errorMessage: schemaCheck.reason ?? 'Invalid input schema',
        createdAt: nowIso(),
      };
      await this.orchestrator.storage.appendToolExecution(execRecord);
      await this.orchestrator.appendAudit({
        actorId: request.actorId,
        eventType: 'TOOL_EXECUTION',
        targetId: request.toolName,
        outcome: 'DENY',
        details: execRecord.errorMessage ?? 'Schema validation failed',
      });
      return {
        ok: false,
        status: 'FAILED',
        policyVerdict: policyResult.verdict,
        policyResult,
        attempts: 0,
        latencyMs: execRecord.latencyMs,
        error: execRecord.errorMessage ?? 'Schema validation failed',
        execRecord,
      };
    }

    // 6. Execute with configurable timeout + exponential backoff retries (default maxRetries = 2)
    const maxRetries = Math.max(0, request.maxRetries ?? 2);
    const timeoutMs = Math.max(10, request.timeoutMs ?? 5000);
    const baseBackoffMs = Math.max(0, request.baseBackoffMs ?? 20);
    const handler = this.resolveHandler(request.toolName, request.handler);

    let attempts = 0;
    let lastError = 'Unknown tool execution error';

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      attempts = attempt;
      try {
        const result = await runWithTimeout(
          () =>
            handler(params, {
              execId,
              actorId: request.actorId,
              toolName: request.toolName,
              attempt,
            }),
          timeoutMs,
        );

        const latencyMs = Date.now() - startedAt;
        const execRecord: ToolExecutionRecord = {
          execId,
          toolId: request.toolName,
          agentId: request.actorId,
          taskId,
          actionCategory,
          policyVerdict: policyResult.verdict,
          status: 'SUCCESS',
          latencyMs,
          attempts,
          errorMessage: null,
          createdAt: nowIso(),
        };
        await this.orchestrator.storage.appendToolExecution(execRecord);
        await this.orchestrator.appendAudit({
          actorId: request.actorId,
          eventType: 'TOOL_EXECUTION',
          targetId: request.toolName,
          outcome: 'ALLOW',
          details: `Executed "${request.toolName}" (${actionCategory}) in ${latencyMs}ms across ${attempts} attempt(s) [verdict=${policyResult.verdict}].`,
        });

        return {
          ok: true,
          status: 'SUCCESS',
          policyVerdict: policyResult.verdict,
          policyResult,
          result,
          attempts,
          latencyMs,
          execRecord,
        };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (attempt <= maxRetries) {
          const delay = baseBackoffMs * 2 ** (attempt - 1);
          await sleep(delay);
        }
      }
    }

    // 7. Exhausted retries -> enqueue Dead Letter Queue (status = 'OPEN')
    const latencyMs = Date.now() - startedAt;
    const ts = nowIso();
    const dlqItem: DeadLetterItem = {
      dlqId: generateId('dlq'),
      taskId,
      agentId: request.actorId,
      toolId: request.toolName,
      errorMessage: lastError,
      attempts,
      payload: {
        params,
        actionCategory,
        targetScope: request.targetScope ?? null,
        estimatedSpendInr: request.estimatedSpendInr ?? 0,
      },
      status: 'OPEN',
      createdAt: ts,
      updatedAt: ts,
    };
    await this.orchestrator.storage.upsertDlqItem(dlqItem);

    const execRecord: ToolExecutionRecord = {
      execId,
      toolId: request.toolName,
      agentId: request.actorId,
      taskId,
      actionCategory,
      policyVerdict: policyResult.verdict,
      status: 'DLQ_ENQUEUED',
      latencyMs,
      attempts,
      errorMessage: lastError,
      createdAt: ts,
    };
    await this.orchestrator.storage.appendToolExecution(execRecord);
    await this.orchestrator.appendAudit({
      actorId: request.actorId,
      eventType: 'DLQ_ENQUEUED',
      targetId: `${dlqItem.dlqId}:${request.toolName}`,
      outcome: 'DENY',
      details: `Tool "${request.toolName}" exhausted ${attempts} attempt(s) and was queued in DLQ (${dlqItem.dlqId}): ${lastError}`,
    });

    return {
      ok: false,
      status: 'DLQ_ENQUEUED',
      policyVerdict: policyResult.verdict,
      policyResult,
      attempts,
      latencyMs,
      error: lastError,
      dlqItem,
      execRecord,
    };
  }

  /**
   * Safely re-executes an OPEN/RETRIED Dead Letter Queue item with idempotency protection.
   */
  async retryDlqItem<TResult = unknown>(
    dlqId: string,
    handler?: ToolHandler<TResult>,
    options: {
      timeoutMs?: number;
      maxRetries?: number;
      baseBackoffMs?: number;
      ownerApproved?: boolean;
    } = {},
  ): Promise<DlqRetryOutcome<TResult>> {
    const state = this.orchestrator.getState();
    const item = state.deadLetterQueue.find((d) => d.dlqId === dlqId);
    if (!item) {
      throw new Error(`DLQ item "${dlqId}" not found`);
    }

    // Idempotency protection: never double-execute RESOLVED or DISCARDED items
    if (item.status === 'RESOLVED' || item.status === 'DISCARDED') {
      return {
        ok: false,
        alreadyTerminal: true,
        item,
        error: `DLQ item "${dlqId}" is already ${item.status} and cannot be retried.`,
      };
    }

    const startedAt = Date.now();
    const execId = generateId('exec');
    item.status = 'RETRIED';
    item.updatedAt = nowIso();
    await this.orchestrator.storage.upsertDlqItem(item);

    const payload = item.payload || {};
    const params =
      payload.params && typeof payload.params === 'object'
        ? (payload.params as Record<string, unknown>)
        : {};
    const actionCategory =
      (payload.actionCategory as PolicyActionCategory | undefined) ??
      inferCategoryFromToolId(item.toolId);
    const targetScope =
      typeof payload.targetScope === 'string' ? payload.targetScope : undefined;
    const estimatedSpendInr =
      typeof payload.estimatedSpendInr === 'number'
        ? payload.estimatedSpendInr
        : 0;

    // Re-validate RBAC + MCP integrity + Policy + DLP before re-running
    const agent = state.agents.find((a) => a.id === item.agentId);
    const tool = state.mcpTools.find((t) => t.name === item.toolId);
    const rbac = await authorizeToolCall({
      agent,
      tool,
      toolName: item.toolId,
    });
    if (!rbac.allowed || !tool) {
      item.status = 'OPEN';
      item.errorMessage = rbac.reason;
      item.updatedAt = nowIso();
      await this.orchestrator.storage.upsertDlqItem(item);
      await this.orchestrator.appendAudit({
        actorId: 'human-owner',
        eventType: 'DLQ_RETRIED',
        targetId: dlqId,
        outcome: 'DENY',
        details: `DLQ retry blocked by RBAC/MCP integrity for "${item.toolId}": ${rbac.reason}`,
      });
      return { ok: false, item, error: rbac.reason };
    }

    const policyResult = evaluateActionPolicy(state, {
      actorId: item.agentId,
      actionCategory,
      targetScope,
      estimatedSpendInr,
    });
    if (
      policyResult.verdict === 'DENY' ||
      policyResult.verdict === 'DENY_SPEND_LIMIT'
    ) {
      item.status = 'OPEN';
      item.errorMessage = policyResult.reason;
      item.updatedAt = nowIso();
      await this.orchestrator.storage.upsertDlqItem(item);
      await this.orchestrator.appendAudit({
        actorId: 'human-owner',
        eventType: 'SECURITY_DENY',
        targetId: dlqId,
        outcome: 'DENY',
        details: `DLQ retry denied by Policy Engine: ${policyResult.reason}`,
      });
      return { ok: false, item, error: policyResult.reason };
    }

    const dlpScan = scanForSecrets(JSON.stringify(params));
    if (!dlpScan.clean) {
      const reason = `DLQ retry blocked by Outbound DLP Secret Scanner.`;
      item.status = 'OPEN';
      item.errorMessage = reason;
      item.updatedAt = nowIso();
      await this.orchestrator.storage.upsertDlqItem(item);
      await this.orchestrator.appendAudit({
        actorId: 'human-owner',
        eventType: 'DLP_BLOCK',
        targetId: dlqId,
        outcome: 'DENY',
        details: reason,
      });
      return { ok: false, item, error: reason };
    }

    const resolvedHandler = this.resolveHandler(item.toolId, handler);
    const timeoutMs = Math.max(10, options.timeoutMs ?? 5000);
    const maxRetries = Math.max(0, options.maxRetries ?? 1);
    const baseBackoffMs = Math.max(0, options.baseBackoffMs ?? 15);

    let lastError = 'Unknown retry error';
    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      item.attempts += 1;
      try {
        const result = await runWithTimeout(
          () =>
            resolvedHandler(params, {
              execId,
              actorId: item.agentId,
              toolName: item.toolId,
              attempt: item.attempts,
            }),
          timeoutMs,
        );

        const ts = nowIso();
        const latencyMs = Date.now() - startedAt;
        item.status = 'RESOLVED';
        item.updatedAt = ts;
        await this.orchestrator.storage.upsertDlqItem(item);

        const execRecord: ToolExecutionRecord = {
          execId,
          toolId: item.toolId,
          agentId: item.agentId,
          taskId: item.taskId,
          actionCategory,
          policyVerdict: options.ownerApproved
            ? 'AUTO_ALLOW'
            : policyResult.verdict,
          status: 'SUCCESS',
          latencyMs,
          attempts: attempt,
          errorMessage: null,
          createdAt: ts,
        };
        await this.orchestrator.storage.appendToolExecution(execRecord);
        await this.orchestrator.appendAudit({
          actorId: 'human-owner',
          eventType: 'DLQ_RETRIED',
          targetId: dlqId,
          outcome: 'ALLOW',
          details: `Recovered DLQ item "${dlqId}" (${item.toolId} for ${item.agentId}) -> RESOLVED in ${latencyMs}ms (total attempts=${item.attempts}).`,
        });

        return { ok: true, item, result, execRecord };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        if (attempt <= maxRetries) {
          await sleep(baseBackoffMs * 2 ** (attempt - 1));
        }
      }
    }

    const ts = nowIso();
    const latencyMs = Date.now() - startedAt;
    item.status = 'OPEN';
    item.errorMessage = lastError;
    item.updatedAt = ts;
    await this.orchestrator.storage.upsertDlqItem(item);

    const execRecord: ToolExecutionRecord = {
      execId,
      toolId: item.toolId,
      agentId: item.agentId,
      taskId: item.taskId,
      actionCategory,
      policyVerdict: policyResult.verdict,
      status: 'FAILED',
      latencyMs,
      attempts: maxRetries + 1,
      errorMessage: lastError,
      createdAt: ts,
    };
    await this.orchestrator.storage.appendToolExecution(execRecord);
    await this.orchestrator.appendAudit({
      actorId: 'human-owner',
      eventType: 'DLQ_RETRIED',
      targetId: dlqId,
      outcome: 'DENY',
      details: `DLQ retry failed for "${dlqId}" (${item.toolId}): ${lastError}`,
    });

    return { ok: false, item, error: lastError, execRecord };
  }

  async discardDlqItem(
    dlqId: string,
    reason = 'Discarded by Owner',
  ): Promise<DeadLetterItem> {
    const state = this.orchestrator.getState();
    const item = state.deadLetterQueue.find((d) => d.dlqId === dlqId);
    if (!item) {
      throw new Error(`DLQ item "${dlqId}" not found`);
    }
    item.status = 'DISCARDED';
    item.errorMessage = `${item.errorMessage} [DISCARDED: ${reason}]`;
    item.updatedAt = nowIso();
    await this.orchestrator.storage.upsertDlqItem(item);
    await this.orchestrator.appendAudit({
      actorId: 'human-owner',
      eventType: 'DLQ_DISCARDED',
      targetId: dlqId,
      outcome: 'INFO',
      details: `Owner discarded DLQ item "${dlqId}" (${item.toolId}): ${reason}`,
    });
    return item;
  }
}
