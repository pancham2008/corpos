/**
 * CorpOS Scoped Memory Service (ASI06: Memory & Context Poisoning Defense).
 * - Strict namespace boundaries: agent_private:<id>, dept_shared:<dept>, company_public
 * - Mandatory provenance trustLevel tagging (VERIFIED_INTERNAL | AGENT_DRAFT | EXTERNAL_UNTRUSTED)
 * - Optional TTL expiration automatically enforced on read & search
 * - Pre-write DLP redaction to avoid persisting raw secrets
 */

import { generateId, nowIso } from './crypto.ts';
import { createAuditEntry, scanForSecrets } from './security.ts';
import type { Agent, MemoryEntry, MemoryTrustLevel } from './types.ts';
import type { StorageAdapter } from '../storage/adapter.ts';

export class MemoryAccessError extends Error {
  readonly code = 'MEMORY_BOUNDARY_DENIED';
  constructor(message: string) {
    super(message);
    this.name = 'MemoryAccessError';
  }
}

export function isNamespaceAllowedForAgent(
  agent: Agent,
  namespace: string,
): boolean {
  if (namespace === 'company_public') {
    return agent.manifest.memoryNamespaces.includes('company_public');
  }
  if (namespace.startsWith('agent_private:')) {
    const ownerId = namespace.slice('agent_private:'.length);
    return (
      ownerId === agent.id && agent.manifest.memoryNamespaces.includes(namespace)
    );
  }
  if (namespace.startsWith('dept_shared:')) {
    const dept = namespace.slice('dept_shared:'.length);
    return (
      dept === agent.department &&
      agent.manifest.memoryNamespaces.includes(namespace)
    );
  }
  return false;
}

export class ScopedMemoryService {
  private readonly storage: StorageAdapter;

  constructor(storage: StorageAdapter) {
    this.storage = storage;
  }

  private isExpired(entry: MemoryEntry, nowMs = Date.now()): boolean {
    if (!entry.expiresAt) return false;
    return new Date(entry.expiresAt).getTime() <= nowMs;
  }

  private async logDenied(
    actorId: string,
    namespace: string,
    operation: 'READ' | 'WRITE',
  ): Promise<void> {
    const state = this.storage.getState();
    const prevEntry = state.auditLog[state.auditLog.length - 1];
    const entry = await createAuditEntry({
      prevEntry,
      actorId,
      eventType: 'MEMORY_DENY',
      targetId: namespace,
      outcome: 'DENY',
      details: `ASI06 Scoped Memory blocked ${operation} by "${actorId}" on restricted namespace "${namespace}"`,
    });
    await this.storage.appendAudit(entry);
  }

  async write(params: {
    actorId: string;
    namespace: string;
    title: string;
    content: string;
    trustLevel: MemoryTrustLevel;
    tags?: string[];
    ttlSeconds?: number;
  }): Promise<MemoryEntry> {
    const state = this.storage.getState();
    const agent = state.agents.find((a) => a.id === params.actorId);
    if (!agent || !isNamespaceAllowedForAgent(agent, params.namespace)) {
      await this.logDenied(params.actorId, params.namespace, 'WRITE');
      throw new MemoryAccessError(
        `Agent "${params.actorId}" is not permitted to write to namespace "${params.namespace}"`,
      );
    }

    // DLP scrub before persisting memory to prevent secret leakage into shared context
    const dlp = scanForSecrets(params.content);
    const safeContent = dlp.clean ? params.content : dlp.redactedText;
    if (!dlp.clean) {
      const prevEntry = state.auditLog[state.auditLog.length - 1];
      const audit = await createAuditEntry({
        prevEntry,
        actorId: params.actorId,
        eventType: 'DLP_BLOCK',
        targetId: params.namespace,
        outcome: 'DENY',
        details: `Scrubbed ${dlp.findings.length} secret(s) before storing memory "${params.title}" in "${params.namespace}"`,
      });
      await this.storage.appendAudit(audit);
    }

    const timestamp = nowIso();
    const expiresAt =
      typeof params.ttlSeconds === 'number' && params.ttlSeconds > 0
        ? new Date(Date.now() + params.ttlSeconds * 1000).toISOString()
        : null;

    const entry: MemoryEntry = {
      id: generateId('mem'),
      namespace: params.namespace,
      authorAgentId: params.actorId,
      title: params.title,
      content: safeContent,
      trustLevel: params.trustLevel,
      tags: params.tags ?? [],
      expiresAt,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    await this.storage.upsertMemory(entry);
    return entry;
  }

  async readNamespace(
    actorId: string,
    namespace: string,
  ): Promise<MemoryEntry[]> {
    const state = this.storage.getState();
    const agent = state.agents.find((a) => a.id === actorId);
    if (!agent || !isNamespaceAllowedForAgent(agent, namespace)) {
      await this.logDenied(actorId, namespace, 'READ');
      throw new MemoryAccessError(
        `Agent "${actorId}" is not permitted to read namespace "${namespace}"`,
      );
    }

    const nowMs = Date.now();
    return state.memoryEntries.filter(
      (m) => m.namespace === namespace && !this.isExpired(m, nowMs),
    );
  }

  searchForAgent(actorId: string, query: string): MemoryEntry[] {
    const state = this.storage.getState();
    const agent = state.agents.find((a) => a.id === actorId);
    if (!agent) return [];
    const nowMs = Date.now();
    return this.storage
      .searchMemory(query)
      .filter(
        (m) =>
          isNamespaceAllowedForAgent(agent, m.namespace) &&
          !this.isExpired(m, nowMs),
      );
  }
}
