/**
 * CorpOS v4.0.0 Unified 3-Business-Model Workflows (`src/business/studioOps.ts`).
 *
 * 100% isomorphic TypeScript (browser-safe + Node.js 24):
 *   1. Indie Tech Studio (`runStudioWorkflow`):
 *      Open issue -> cited research -> sandboxed branch/test -> verified PR draft -> release notes
 *   2. Freelance Agency (`runAgencyWorkflow` + `createInvoiceDraft`):
 *      Lead intake -> qualification score -> proposal & quotation draft -> STRICT `invoices` draft
 *      -> consent-checked follow-up (with unbreakable ₹0 `FINANCIAL_TX` spend lock)
 *   3. Digital Media / YouTube Studio (`runMediaWorkflow`):
 *      Topic research -> `content_calendar` entry -> script + SEO tags + thumbnail brief + `private` upload metadata draft
 */

import { buildCompanyBrainContext } from '../core/companyBrain.ts';
import { generateId, nowIso } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import { evaluateActionPolicy } from '../core/policyEngine.ts';
import type {
  AgencyWorkflowReport,
  CodePatchOperation,
  CodeRunnerOutcome,
  CrmLead,
  GitHubIssueSummary,
  InvoiceLineItem,
  InvoiceRecord,
  MediaWorkflowReport,
  ResearchBrief,
  StudioWorkflowReport,
} from '../core/types.ts';
import { listRepoIssues, parseRepoSlug } from '../integrations/githubClient.ts';
import { runLiveCitedResearch } from '../integrations/researchEngine.ts';
import { prepareVideoDraft } from '../integrations/youtubeClient.ts';

export interface CreateInvoiceDraftInput {
  leadId?: string | null;
  clientName: string;
  amountInr: number;
  description: string;
  currency?: string;
  lineItems?: InvoiceLineItem[];
  dueDate?: string;
  now?: Date;
}

export interface StudioWorkflowInput {
  repo: string;
  issueNumber?: number;
  researchQuery?: string;
  repoDir?: string;
  patches?: CodePatchOperation[];
  testCommand?: string[];
  codeRunnerFn?: (
    orchestrator: CorpOSOrchestrator,
    options: {
      repoDir: string;
      taskId: string;
      actorId?: string;
      patches: CodePatchOperation[];
      testCommand?: string[];
    },
  ) => Promise<CodeRunnerOutcome>;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: Date;
}

export interface AgencyWorkflowInput {
  leadId?: string;
  companyName: string;
  contactName?: string;
  contactEmail?: string;
  notes?: string;
  score?: number;
  consentGranted?: boolean;
  optedOut?: boolean;
  amountInr?: number;
  projectDescription?: string;
  dueDate?: string;
  now?: Date;
}

export interface MediaWorkflowInput {
  topic: string;
  campaign?: string;
  runResearch?: boolean;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: Date;
}

function defaultDueDateUtc(now: Date, daysAhead = 14): string {
  return new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

function extractTopicTags(topic: string): string[] {
  const stopWords = new Set([
    'the',
    'and',
    'for',
    'with',
    'from',
    'into',
    'how',
    'why',
    'your',
    'this',
    'that',
    'using',
    'build',
    'guide',
  ]);
  const words = topic
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  const unique = Array.from(new Set(words)).slice(0, 6);
  for (const fallback of ['corpos', 'automation', 'local-first', 'zero-cost']) {
    if (unique.length >= 8) break;
    if (!unique.includes(fallback)) unique.push(fallback);
  }
  return unique;
}

/**
 * Prepares and stores a STRICT `invoices` draft record.
 * HARD INVARIANT: CorpOS prepares and tracks invoices ONLY; automated bank/UPI payment
 * execution remains permanently locked (`FINANCIAL_TX` ₹0 cap).
 */
export async function createInvoiceDraft(
  orchestrator: CorpOSOrchestrator,
  input: CreateInvoiceDraftInput,
): Promise<{ invoice: InvoiceRecord; financialLockVerified: boolean }> {
  const nowDate = input.now ?? new Date();
  const ts = nowDate.toISOString() || nowIso();

  if (orchestrator.getState().company.emergencyStopped) {
    throw new Error('Cannot draft invoice while Emergency Kill Switch is active.');
  }

  const clientName = String(input.clientName || '').trim();
  if (!clientName) {
    throw new Error('Client name is required to prepare an invoice draft.');
  }

  const amountInr = Math.max(0, Math.round(Number(input.amountInr) || 0));
  const description =
    String(input.description || '').trim() || 'Consulting & Software Delivery Milestone';

  // Confirm unbreakable ₹0 FINANCIAL_TX automated spend lock
  const spendCheck = evaluateActionPolicy(orchestrator.getState(), {
    actorId: 'fin-analyst',
    actionCategory: 'FINANCIAL_TX',
    targetScope: 'finance:zero-spend-only',
    estimatedSpendInr: Math.max(1, amountInr),
    now: nowDate,
  });
  const financialLockVerified = spendCheck.verdict === 'DENY_SPEND_LIMIT';

  const lineItems: InvoiceLineItem[] =
    input.lineItems && input.lineItems.length > 0
      ? input.lineItems
      : [
          {
            description,
            quantity: 1,
            unitPriceInr: amountInr,
          },
        ];

  const invoice: InvoiceRecord = {
    invoiceId: generateId('inv'),
    leadId: input.leadId ?? null,
    clientName,
    amountInr,
    currency: (input.currency || 'INR').toUpperCase(),
    lineItems,
    status: 'DRAFT',
    dueDate: input.dueDate || defaultDueDateUtc(nowDate, 14),
    createdAt: ts,
  };

  const brainContext = buildCompanyBrainContext(
    orchestrator.getState().companyBrain || [],
    'nikhil',
  );

  await orchestrator.storage.upsertInvoice(invoice);

  await orchestrator.appendAudit({
    actorId: 'fin-analyst',
    eventType: 'INVOICE_DRAFTED',
    targetId: invoice.invoiceId,
    outcome: 'ALLOW',
    details: `Prepared DRAFT invoice ${invoice.invoiceId} for ${clientName} (${invoice.currency} ${amountInr}, due ${invoice.dueDate}, companyBrainApplied=${brainContext.summary.length > 0}). Automated payment execution remains permanently locked (FINANCIAL_TX ₹0 cap).`,
  });

  return { invoice, financialLockVerified };
}

/**
 * 1. Indie Tech Studio Workflow:
 *    Open issue -> cited research -> sandboxed branch/test -> verified PR draft -> release notes
 */
export async function runStudioWorkflow(
  orchestrator: CorpOSOrchestrator,
  input: StudioWorkflowInput,
): Promise<StudioWorkflowReport> {
  const nowDate = input.now ?? new Date();
  const ranAt = nowDate.toISOString();
  const { owner, repo } = parseRepoSlug(input.repo);
  const fullSlug = `${owner}/${repo}`;

  // Step 1: Inspect real open GitHub issues
  let selectedIssue: GitHubIssueSummary | null = null;
  if (input.fetchImpl || (input.env && input.env.CORPOS_GITHUB_TOKEN)) {
    const issueRes = await listRepoIssues(owner, repo, {
      env: input.env,
      fetchImpl: input.fetchImpl,
    });
    if (issueRes.ok && issueRes.issues.length > 0) {
      selectedIssue =
        (input.issueNumber !== undefined
          ? issueRes.issues.find((i) => i.number === input.issueNumber)
          : undefined) ?? issueRes.issues[0];
    }
  }

  // Step 2: Cited research (when query or issue is present and fetch/provider is available)
  const query =
    (input.researchQuery || '').trim() ||
    (selectedIssue ? `${selectedIssue.title} ${repo}` : `${fullSlug} architecture`);
  let researchBrief: ResearchBrief | null = null;
  if (input.fetchImpl) {
    researchBrief = await runLiveCitedResearch(orchestrator, query, {
      source: 'github',
      env: input.env,
      fetchImpl: input.fetchImpl,
    });
  }

  // Step 3: Optional sandboxed branch/test execution (when runner + patches supplied)
  let codeOutcome: CodeRunnerOutcome | null = null;
  if (input.codeRunnerFn && input.repoDir && input.patches && input.patches.length > 0) {
    const taskId = selectedIssue
      ? `issue-${selectedIssue.number}`
      : generateId('studio-task');
    codeOutcome = await input.codeRunnerFn(orchestrator, {
      repoDir: input.repoDir,
      taskId,
      actorId: 'eng-dev',
      patches: input.patches,
      testCommand: input.testCommand,
    });
  }

  // Step 4: Verified PR draft & Release Notes
  const prDraft =
    codeOutcome && codeOutcome.ok && codeOutcome.branch && codeOutcome.receipt
      ? {
          title: selectedIssue
            ? `fix(#${selectedIssue.number}): ${selectedIssue.title}`
            : `chore(studio): verified autonomous update for ${fullSlug}`,
          headBranch: codeOutcome.branch,
          baseBranch: codeOutcome.originalBranch || 'main',
          receiptSha256: codeOutcome.receipt.receiptSha256,
          body: [
            selectedIssue
              ? `Resolves #${selectedIssue.number} (${selectedIssue.url})`
              : `Autonomous Indie Tech Studio update for ${fullSlug}.`,
            researchBrief && researchBrief.citations.length > 0
              ? `Citations reviewed: ${researchBrief.citations.length} (${researchBrief.citations[0].url})`
              : 'Citations reviewed: local workspace context only.',
            `Verification Receipt SHA-256: ${codeOutcome.receipt.receiptSha256}`,
          ].join('\n\n'),
        }
      : null;

  const releaseNotes = [
    `## Release Notes — ${fullSlug} (${ranAt.slice(0, 10)})`,
    selectedIssue
      ? `- Addressed GitHub Issue #${selectedIssue.number}: ${selectedIssue.title}`
      : `- Studio triage completed for ${fullSlug}`,
    codeOutcome?.ok && codeOutcome.commitHash
      ? `- Verified commit \`${codeOutcome.commitHash.slice(0, 10)}\` on branch \`${codeOutcome.branch}\` (receipt \`${codeOutcome.receipt?.receiptSha256.slice(0, 12)}\`)`
      : '- Pending verified code patch before release cut',
  ].join('\n');

  await orchestrator.appendAudit({
    actorId: 'eng-cto',
    eventType: 'STUDIO_WORKFLOW_RUN',
    targetId: fullSlug,
    outcome: 'ALLOW',
    details: `Indie Tech Studio workflow completed for ${fullSlug} (issue=${selectedIssue ? `#${selectedIssue.number}` : 'none'}, prDraftReady=${Boolean(prDraft)}).`,
  });

  return {
    workflow: 'indie_studio',
    repo: fullSlug,
    selectedIssue,
    researchBrief,
    codeOutcome,
    prDraft,
    releaseNotes,
    ranAt,
  };
}

/**
 * 2. Freelance Agency Workflow:
 *    Lead intake -> qualification score -> proposal & quotation draft -> `invoices` draft -> consent-checked follow-up
 */
export async function runAgencyWorkflow(
  orchestrator: CorpOSOrchestrator,
  input: AgencyWorkflowInput,
): Promise<AgencyWorkflowReport> {
  const nowDate = input.now ?? new Date();
  const ranAt = nowDate.toISOString();

  if (orchestrator.getState().company.emergencyStopped) {
    throw new Error('Cannot run Freelance Agency workflow while Emergency Kill Switch is active.');
  }

  const state = orchestrator.getState();
  const existingLead = input.leadId
    ? state.crmLeads.find((l) => l.leadId === input.leadId)
    : undefined;

  const companyName =
    (input.companyName || existingLead?.companyName || '').trim();
  if (!companyName) {
    throw new Error('Company name is required for Freelance Agency workflow.');
  }

  const contactName =
    (input.contactName || existingLead?.contactName || 'Operations Lead').trim();
  const notes =
    (input.notes ||
      existingLead?.notes ||
      'Inbound agency scoping & zero-cost automation architecture inquiry.').trim();
  const consentGranted =
    input.consentGranted !== undefined
      ? Boolean(input.consentGranted)
      : Boolean(existingLead?.consentGranted);
  const optedOut =
    input.optedOut !== undefined
      ? Boolean(input.optedOut)
      : Boolean(existingLead?.optedOut);

  // Deterministic qualification score (0..100)
  let computedScore =
    typeof input.score === 'number' && !Number.isNaN(input.score)
      ? Math.max(0, Math.min(100, Math.round(input.score)))
      : existingLead?.score ?? 70;
  if (input.score === undefined && !existingLead) {
    if (consentGranted) computedScore += 12;
    if (notes.length >= 25) computedScore += 8;
    if (optedOut) computedScore = Math.min(computedScore, 20);
    computedScore = Math.max(0, Math.min(100, computedScore));
  }

  const qualificationTier: AgencyWorkflowReport['qualificationTier'] =
    computedScore >= 80
      ? 'HIGH_FIT'
      : computedScore >= 55
        ? 'STANDARD'
        : 'NURTURE';

  const amountInr =
    typeof input.amountInr === 'number' && input.amountInr > 0
      ? Math.round(input.amountInr)
      : qualificationTier === 'HIGH_FIT'
        ? 45000
        : 25000;

  const projectDescription =
    (input.projectDescription || '').trim() ||
    `CorpOS Local-First Automation & Security Implementation for ${companyName}`;

  const proposalSummary = `Proposal for ${companyName} (${qualificationTier}, score ${computedScore}/100): ${projectDescription}. Estimated milestone quotation: ₹${amountInr.toLocaleString('en-IN')} (INR). External delivery requires Owner sign-off and verified consent.`;

  const lead: CrmLead = {
    leadId: existingLead?.leadId || generateId('lead'),
    companyName,
    contactName,
    stage: 'PROPOSAL_DRAFT',
    score: computedScore,
    notes,
    draftOutreach: `Hi ${contactName}, thank you for connecting. We prepared a scoped proposal and draft quotation (₹${amountInr.toLocaleString('en-IN')}) for ${companyName}: ${projectDescription}. Reply to confirm next steps.`,
    approvalId: existingLead?.approvalId ?? null,
    consentGranted,
    optedOut,
    createdAt: existingLead?.createdAt || ranAt,
    updatedAt: ranAt,
  };

  await orchestrator.storage.upsertCrmLead(lead);

  const { invoice, financialLockVerified } = await createInvoiceDraft(
    orchestrator,
    {
      leadId: lead.leadId,
      clientName: companyName,
      amountInr,
      description: projectDescription,
      dueDate: input.dueDate,
      now: nowDate,
    },
  );

  const followUpStatus: AgencyWorkflowReport['followUpStatus'] = optedOut
    ? 'BLOCKED_OPT_OUT'
    : consentGranted
      ? 'CONSENT_VERIFIED_READY'
      : 'BLOCKED_NO_CONSENT';

  await orchestrator.appendAudit({
    actorId: 'sales-director',
    eventType: 'STUDIO_WORKFLOW_RUN',
    targetId: lead.leadId,
    outcome: 'ALLOW',
    details: `Freelance Agency workflow completed for ${companyName} (tier=${qualificationTier}, invoice=${invoice.invoiceId}, ₹${amountInr}, followUp=${followUpStatus}, financialLock=${financialLockVerified}).`,
  });

  return {
    workflow: 'freelance_agency',
    lead,
    qualificationTier,
    proposalSummary,
    invoice,
    followUpStatus,
    financialLockVerified,
    ranAt,
  };
}

/**
 * 3. Digital Media / YouTube Studio Workflow:
 *    Topic research -> `content_calendar` entry -> script + SEO tags + thumbnail brief + `private` upload metadata draft
 */
export async function runMediaWorkflow(
  orchestrator: CorpOSOrchestrator,
  input: MediaWorkflowInput,
): Promise<MediaWorkflowReport> {
  const nowDate = input.now ?? new Date();
  const ranAt = nowDate.toISOString();
  const topic = String(input.topic || '').trim();
  if (!topic) {
    throw new Error('Topic is required for Digital Media / YouTube Studio workflow.');
  }

  if (orchestrator.getState().company.emergencyStopped) {
    throw new Error('Cannot run Digital Media workflow while Emergency Kill Switch is active.');
  }

  // Optional live cited research when fetchImpl is explicitly supplied
  let researchBrief: ResearchBrief | null = null;
  if (input.runResearch !== false && input.fetchImpl) {
    researchBrief = await runLiveCitedResearch(orchestrator, topic, {
      source: 'auto',
      env: input.env,
      fetchImpl: input.fetchImpl,
    });
  }

  const seoTags = extractTopicTags(topic);
  const rawTitle = `${topic} — Zero-Cost Local-First Walkthrough`;
  const title = rawTitle.length <= 100 ? rawTitle : `${topic.slice(0, 97).trim()}...`;

  const thumbnailBrief = `High-contrast dark slate frame: bold 3-word hook ("${topic.split(/\s+/).slice(0, 3).join(' ').toUpperCase()}"), terminal metric callout ("₹0/mo · Local"), crisp cyan accent border.`;

  const citationsNote =
    researchBrief && researchBrief.citations.length > 0
      ? `Sources:\n${researchBrief.citations.map((c) => `- ${c.title}: ${c.url}`).join('\n')}`
      : 'Sources: Internal verified CorpOS operational logs & benchmarks.';

  const description = [
    `Deep-dive engineering walkthrough on ${topic}.`,
    `Thumbnail Brief: ${thumbnailBrief}`,
    `Tags: ${seoTags.join(', ')}`,
    citationsNote,
  ].join('\n\n');

  const script = [
    `[00:00 - 00:45 HOOK] Why ${topic} matters when running an autonomous stack at ₹0/month.`,
    `[00:45 - 03:30 ARCHITECTURE] Local-first Node.js 24 SQLite, policy-bounded L0–L5 guardrails, and SHA-256 audit verification.`,
    `[03:30 - 06:00 LIVE DEMO] Step-by-step reproducible walkthrough with verified benchmarks and zero cloud lock-in.`,
    `[06:00 - 06:45 CTA] Repository link, setup checklist, and next episode preview.`,
  ].join('\n');

  const draftRes = await prepareVideoDraft(
    orchestrator,
    {
      title,
      description,
      tags: seoTags,
      script,
      campaign: input.campaign || 'Digital Media & YouTube Studio',
    },
    { now: nowDate },
  );

  if (!draftRes.ok || !draftRes.contentItem || !draftRes.metadata) {
    throw new Error(draftRes.error || 'Failed to prepare YouTube video draft.');
  }

  await orchestrator.appendAudit({
    actorId: 'mkt-content',
    eventType: 'STUDIO_WORKFLOW_RUN',
    targetId: draftRes.contentItem.itemId,
    outcome: 'ALLOW',
    details: `Digital Media / YouTube Studio planned "${topic}" -> content item ${draftRes.contentItem.itemId} (privacyStatus=private, ${seoTags.length} SEO tags).`,
  });

  return {
    workflow: 'digital_media',
    topic,
    researchBrief,
    contentItem: draftRes.contentItem,
    seoTags,
    thumbnailBrief,
    youtubeMetadata: draftRes.metadata,
    ranAt,
  };
}
