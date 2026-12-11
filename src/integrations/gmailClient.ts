/**
 * CorpOS v4.0.0 Gmail OAuth Adapter (`src/integrations/gmailClient.ts`).
 *
 * Zero-dependency native `fetch()` adapter.
 * - Reads OAuth bearer token strictly from `CORPOS_GMAIL_TOKEN` (never stored in SQLite or Git).
 * - Runs Pre-Model / Outbound Secret Scanner (`ASI01`/`ASI06`) before any outbound call.
 * - Enforces Consent & Opt-Out Policy: hard-blocks if `opted_out === 1` or `consent_granted !== 1` (`SECURITY_DENY`).
 * - Evaluates `policyEngine` (`EMAIL_SEND` daily cap + recipient scope); pauses at `ASI09` Approval Gate when outside policy.
 * - Calls `https://gmail.googleapis.com/gmail/v1/users/me/messages/send` with RFC 2822 base64url payload and logs `GMAIL_SENT`.
 */

import { generateId, nowIso, sha256Canonical } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import { evaluateActionPolicy } from '../core/policyEngine.ts';
import { scanForSecrets } from '../core/security.ts';
import type {
  ApprovalTicket,
  GmailContactRecord,
  GmailSendResult,
} from '../core/types.ts';

const GMAIL_SEND_ENDPOINT =
  'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

const SIMPLE_EMAIL_RE = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]{2,}$/;

export interface SendAuthorizedEmailInput {
  to: string;
  subject: string;
  body: string;
  actorId?: string;
  taskId?: string | null;
  contactRecord?: GmailContactRecord | null;
}

export interface GmailClientOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: Date;
}

function resolveEnv(
  override?: Record<string, string | undefined>,
): Record<string, string | undefined> {
  if (override) return override;
  if (typeof process !== 'undefined' && process.env) {
    return process.env;
  }
  return {};
}

function hasCrlf(value: string): boolean {
  return /[\r\n]/.test(value);
}

/**
 * Isomorphic UTF-8 -> RFC 4648 base64url encoder (works in Node.js 24 and browsers).
 */
export function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let base64: string;
  if (typeof Buffer !== 'undefined') {
    base64 = Buffer.from(bytes).toString('base64');
  } else {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    base64 = btoa(binary);
  }
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function buildRfc2822Base64Url(params: {
  to: string;
  subject: string;
  body: string;
}): string {
  const rfc2822 = [
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    params.body,
  ].join('\r\n');
  return encodeBase64Url(rfc2822);
}

function isOptedOut(contact?: GmailContactRecord | null): boolean {
  if (!contact) return false;
  return contact.opted_out === 1 || contact.opted_out === true || contact.optedOut === true;
}

function isConsentGranted(contact?: GmailContactRecord | null): boolean {
  if (!contact) return false;
  return (
    contact.consent_granted === 1 ||
    contact.consent_granted === true ||
    contact.consentGranted === true
  );
}

export async function sendAuthorizedEmail(
  orchestrator: CorpOSOrchestrator,
  input: SendAuthorizedEmailInput,
  options: GmailClientOptions = {},
): Promise<GmailSendResult> {
  const actorId = (input.actorId || 'sales-director').trim() || 'sales-director';
  const taskId = input.taskId ?? null;
  const to = String(input.to || '').trim();
  const subject = String(input.subject || '').trim();
  const body = String(input.body || '');
  const nowDate = options.now ?? new Date();
  const ts = nowDate.toISOString();

  // 0. Kill switch & header injection validation
  if (orchestrator.getState().company.emergencyStopped) {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: to || 'gmail:send',
      outcome: 'DENY',
      details: 'Gmail send blocked: Emergency Kill Switch is active.',
    });
    return {
      ok: false,
      status: 'BLOCKED_POLICY',
      reason: 'Emergency Kill Switch is active.',
    };
  }

  if (!to || hasCrlf(to) || !SIMPLE_EMAIL_RE.test(to)) {
    return {
      ok: false,
      status: 'ERROR',
      reason: 'Invalid recipient email address (CRLF and malformed addresses are rejected).',
    };
  }
  if (!subject || hasCrlf(subject)) {
    return {
      ok: false,
      status: 'ERROR',
      reason: 'Email subject is required and must not contain newline characters.',
    };
  }

  // 1. Pre-Model / Outbound Secret Scanner (ASI01 / ASI06)
  const scan = scanForSecrets(`${to}\n${subject}\n${body}`);
  if (!scan.clean) {
    const labels = scan.findings.map((f) => f.label).join(', ');
    await orchestrator.appendAudit({
      actorId,
      eventType: 'DLP_BLOCK',
      targetId: to,
      outcome: 'DENY',
      details: `Outbound Gmail DLP blocked email to ${to} (${scan.findings.length} secret finding(s): ${labels}).`,
    });
    return {
      ok: false,
      status: 'BLOCKED_DLP',
      reason: `Outbound Secret Scanner blocked email containing sensitive credentials (${labels}).`,
    };
  }

  // 2. Strict Consent & Opt-Out Policy
  if (isOptedOut(input.contactRecord)) {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: to,
      outcome: 'DENY',
      details: `Consent & Opt-Out Policy hard-blocked Gmail send to ${to}: contact has opted_out = 1.`,
    });
    return {
      ok: false,
      status: 'BLOCKED_CONSENT',
      reason: `Recipient ${to} has opted out (opted_out = 1). Outbound email is permanently blocked.`,
    };
  }

  if (!isConsentGranted(input.contactRecord)) {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: to,
      outcome: 'DENY',
      details: `Consent & Opt-Out Policy hard-blocked Gmail send to ${to}: explicit consent_granted = 1 is required.`,
    });
    return {
      ok: false,
      status: 'BLOCKED_CONSENT',
      reason: `Recipient ${to} lacks explicit consent (consent_granted !== 1). Outbound email blocked.`,
    };
  }

  // 3. Policy Engine evaluation (EMAIL_SEND daily cap + recipient scope)
  const state = orchestrator.getState();
  const policy = evaluateActionPolicy(state, {
    actorId,
    actionCategory: 'EMAIL_SEND',
    targetScope: to,
    estimatedSpendInr: 0,
    now: nowDate,
  });

  if (policy.verdict === 'DENY' || policy.verdict === 'DENY_SPEND_LIMIT') {
    await orchestrator.appendAudit({
      actorId,
      eventType: 'SECURITY_DENY',
      targetId: to,
      outcome: 'DENY',
      details: `EMAIL_SEND policy denied outbound email to ${to}: ${policy.reason}`,
    });
    return {
      ok: false,
      status: 'BLOCKED_POLICY',
      reason: policy.reason,
    };
  }

  if (policy.verdict === 'REQUIRE_OWNER_APPROVAL') {
    const bodySha256 = await sha256Canonical({ to, subject, body });
    const rawActionPreview = [
      'ACTION: gmail.messages.send (EXTERNAL_COMMS)',
      `TO: ${to}`,
      `SUBJECT: ${subject}`,
      `BODY_SHA256: ${bodySha256}`,
      `POLICY_REASON: ${policy.reason}`,
      `BODY_EXCERPT: ${body.slice(0, 280)}`,
    ].join('\n');
    const rawPreviewSha256 = await sha256Canonical({ rawActionPreview });

    const ticketId = generateId('appr-gmail');
    const linkedTaskId =
      taskId || state.tasks[0]?.id || 'task-gmail-approval';
    const linkedObjectiveId =
      state.tasks.find((t) => t.id === linkedTaskId)?.objectiveId ||
      state.objectives[0]?.id ||
      'obj-gmail-approval';

    // Only persist approval ticket if foreign key task exists (or on browser/in-memory storage)
    const hasLinkedTask = state.tasks.some((t) => t.id === linkedTaskId);
    if (hasLinkedTask) {
      const ticket: ApprovalTicket = {
        id: ticketId,
        taskId: linkedTaskId,
        objectiveId: linkedObjectiveId,
        requestedByAgentId: actorId,
        riskCategory: 'EXTERNAL_COMMS',
        agentSummary: `Requesting Owner sign-off to send Gmail message "${subject}" to ${to}.`,
        rawActionPreview,
        rawPreviewSha256,
        targetResource: `mailto:${to}`,
        status: 'PENDING',
        decidedBy: null,
        decisionNote: null,
        createdAt: ts,
        decidedAt: null,
      };
      await orchestrator.storage.upsertApproval(ticket);
    }

    await orchestrator.appendAudit({
      actorId,
      eventType: 'APPROVAL_PAUSED',
      targetId: hasLinkedTask ? ticketId : to,
      outcome: 'PAUSED',
      details: `EMAIL_SEND paused at ASI09 Approval Gate for ${to}: ${policy.reason}`,
    });

    return {
      ok: false,
      status: 'PAUSED_APPROVAL',
      approvalTicketId: hasLinkedTask ? ticketId : undefined,
      reason: policy.reason,
    };
  }

  // 4. Read OAuth token strictly from environment (never persisted)
  const env = resolveEnv(options.env);
  const token = (env.CORPOS_GMAIL_TOKEN || '').trim();
  if (!token) {
    return {
      ok: false,
      status: 'ERROR',
      reason:
        'CORPOS_GMAIL_TOKEN is not configured in environment. Export a scoped Gmail OAuth token without storing it in SQLite or Git.',
    };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const raw = buildRfc2822Base64Url({ to, subject, body });
  const startedAt = Date.now();

  try {
    const resp = await fetchImpl(GMAIL_SEND_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ raw }),
    });
    const latencyMs = Math.max(0, Date.now() - startedAt);

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      return {
        ok: false,
        status: 'ERROR',
        httpStatus: resp.status,
        reason: `Gmail API returned HTTP ${resp.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`,
      };
    }

    const payload = (await resp.json().catch(() => ({}))) as {
      id?: string;
      threadId?: string;
    };

    // Record tool execution so Policy Engine daily EMAIL_SEND frequency cap increments accurately
    await orchestrator.storage.appendToolExecution({
      execId: generateId('exec-gmail'),
      toolId: 'gmail.messages.send',
      agentId: actorId,
      taskId,
      actionCategory: 'EMAIL_SEND',
      policyVerdict: policy.verdict,
      status: 'SUCCESS',
      latencyMs,
      attempts: 1,
      errorMessage: null,
      createdAt: ts,
    });

    await orchestrator.appendAudit({
      actorId,
      eventType: 'GMAIL_SENT',
      targetId: payload.id || to,
      outcome: 'ALLOW',
      details: `Authorized Gmail message sent to ${to} (subject: "${subject}", messageId: ${payload.id || 'n/a'}, dailyCount: ${policy.dailyCount + 1}/${policy.maxPerDay}).`,
    });

    return {
      ok: true,
      status: 'SENT',
      messageId: payload.id || generateId('gmail-msg'),
      threadId: payload.threadId,
      httpStatus: resp.status,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'ERROR',
      reason: `Gmail network request failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
