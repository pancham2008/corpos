/**
 * CorpOS v4.2.0 Company Brain (company_brain STRICT SQLite Table — Governed by Harsh CDO).
 *
 * Single source of truth for agency services, INR pricing tiers, verified case studies,
 * delivery SLA rules, and human-tone rules — automatically injected into Meera (Outreach),
 * Kabir (Follow-Up), Rohan (Dev), and Nikhil (CFO) workflows.
 */

import { generateId, nowIso } from './crypto.ts';
import type { CorpOSOrchestrator } from './orchestrator.ts';
import { scanForSecrets } from './security.ts';
import type { CompanyBrainCategory, CompanyBrainEntry } from './types.ts';

export const COMPANY_BRAIN_CATEGORIES: readonly CompanyBrainCategory[] = [
  'SERVICE',
  'PRICING',
  'CASE_STUDY',
  'RULE',
  'TONE',
] as const;

export function createDefaultCompanyBrain(
  timestamp = nowIso(),
): CompanyBrainEntry[] {
  return [
    {
      id: 'brain-service-web-wa',
      category: 'SERVICE',
      title: 'Website + WhatsApp Booking Automation',
      content:
        'Fast mobile-first business websites paired with 1-Click WhatsApp booking buttons, instant inquiry capture, and automated follow-up reminders with zero recurring SaaS fees.',
      updatedAt: timestamp,
    },
    {
      id: 'brain-service-ai-workflow',
      category: 'SERVICE',
      title: 'AI Workflow Setup & Local Automation',
      content:
        'Lightweight custom automation pipelines (lead intake, invoice drafting, QA verification, and daily digests) designed to run reliably at ₹0/month operating overhead.',
      updatedAt: timestamp,
    },
    {
      id: 'brain-pricing-inr-tiers',
      category: 'PRICING',
      title: 'Transparent Fixed-Scope INR Pricing Tiers',
      content:
        'Starter Mobile Website + WhatsApp Booking: INR 15,000 (5-day delivery). Growth Site + Lead Intake & Follow-Up Automation: INR 25,000 (7-day delivery). Custom AI Ops Setup: INR 35,000+.',
      updatedAt: timestamp,
    },
    {
      id: 'brain-case-study-proof',
      category: 'CASE_STUDY',
      title: 'Verified Indie Agency Portfolio Outcomes',
      content:
        'Sample Clinic Site cut appointment no-shows by 38% and doubled direct mobile bookings; PocketPDF runs under 400ms locally with ₹0 hosting; CorpOS automates ops under 120 MB RAM.',
      updatedAt: timestamp,
    },
    {
      id: 'brain-rule-sla-payment',
      category: 'RULE',
      title: 'Turnaround SLA & Payment-Gated Delivery',
      content:
        'Deliver watermarked preview within 5–7 business days after Owner Build Approval. Final unwatermarked files release strictly after Owner confirms INR payment receipt.',
      updatedAt: timestamp,
    },
    {
      id: 'brain-tone-human-b2b',
      category: 'TONE',
      title: 'Zero-Hype Human B2B Tone Standard',
      content:
        'Keep cold emails 75–125 words with a 3–7 word lowercase or sentence-case subject, 1 concrete observation, 1 practical pain point, and 1 low-friction question. Zero spam or hype claims.',
      updatedAt: timestamp,
    },
  ];
}

export function listCompanyBrain(
  orchestrator: CorpOSOrchestrator,
  category?: CompanyBrainCategory,
): CompanyBrainEntry[] {
  const entries = [...(orchestrator.getState().companyBrain || [])];
  if (!category) return entries;
  return entries.filter((e) => e.category === category);
}

export interface SetCompanyBrainInput {
  id?: string;
  category: CompanyBrainCategory;
  title: string;
  content: string;
  now?: Date;
}

export async function setCompanyBrainEntry(
  orchestrator: CorpOSOrchestrator,
  input: SetCompanyBrainInput,
): Promise<CompanyBrainEntry> {
  const category = String(input.category || '').trim().toUpperCase() as CompanyBrainCategory;
  if (!COMPANY_BRAIN_CATEGORIES.includes(category)) {
    throw new Error(
      `Invalid company_brain category "${input.category}". Allowed: ${COMPANY_BRAIN_CATEGORIES.join(', ')}`,
    );
  }
  const title = String(input.title || '').trim();
  const content = String(input.content || '').trim();
  if (!title) throw new Error('Company Brain entry title is required.');
  if (!content) throw new Error('Company Brain entry content is required.');

  const dlp = scanForSecrets(`${title}\n${content}`);
  if (!dlp.clean) {
    await orchestrator.appendAudit({
      actorId: 'data-cdo',
      eventType: 'DLP_BLOCK',
      targetId: title,
      outcome: 'DENY',
      details: `Harsh (CDO) blocked company_brain write due to secret pattern match (${dlp.findings.map((f) => f.ruleId).join(', ')}).`,
    });
    throw new Error('Company Brain entry blocked by Pre-Model DLP secret scan.');
  }

  const ts = (input.now ?? new Date()).toISOString() || nowIso();
  const existing = (orchestrator.getState().companyBrain || []).find(
    (e) =>
      (input.id && e.id === input.id) ||
      (e.category === category && e.title.toLowerCase() === title.toLowerCase()),
  );

  const entry: CompanyBrainEntry = {
    id: existing?.id ?? input.id ?? generateId(`brain-${category.toLowerCase()}`),
    category,
    title,
    content,
    updatedAt: ts,
  };

  await orchestrator.storage.upsertCompanyBrainEntry(entry);
  await orchestrator.appendAudit({
    actorId: 'data-cdo',
    eventType: 'COMPANY_BRAIN_UPDATED',
    targetId: entry.id,
    outcome: 'ALLOW',
    details: `Harsh (CDO) updated company_brain [${entry.category}] "${entry.title}".`,
  });
  return entry;
}

export type BrainConsumerRole = 'meera' | 'kabir' | 'rohan' | 'nikhil';

const ROLE_CATEGORIES: Record<BrainConsumerRole, readonly CompanyBrainCategory[]> = {
  meera: ['SERVICE', 'TONE', 'CASE_STUDY'],
  kabir: ['CASE_STUDY', 'PRICING', 'TONE', 'RULE'],
  rohan: ['SERVICE', 'RULE'],
  nikhil: ['PRICING', 'RULE'],
};

/**
 * Builds a concise, deterministic Company Brain context block automatically injected into
 * Meera (Outreach), Kabir (Follow-Up), Rohan (Dev), and Nikhil (CFO) workflows.
 */
export function buildCompanyBrainContext(
  entries: readonly CompanyBrainEntry[] | undefined,
  role: BrainConsumerRole,
): {
  entriesUsed: CompanyBrainEntry[];
  summary: string;
  primaryService: string | null;
  pricingTierSummary: string | null;
  slaSummary: string | null;
} {
  const list = entries ?? [];
  const allowed = new Set(ROLE_CATEGORIES[role]);
  const entriesUsed = list.filter((e) => allowed.has(e.category));

  const primaryService =
    list.find((e) => e.category === 'SERVICE')?.title ?? null;
  const pricingTierSummary =
    list.find((e) => e.category === 'PRICING')?.content ?? null;
  const slaSummary =
    list.find((e) => e.category === 'RULE')?.content ?? null;

  const summary =
    entriesUsed.length === 0
      ? ''
      : entriesUsed
          .map((e) => `[${e.category}] ${e.title}: ${e.content}`)
          .join(' | ');

  return {
    entriesUsed,
    summary,
    primaryService,
    pricingTierSummary,
    slaSummary,
  };
}
