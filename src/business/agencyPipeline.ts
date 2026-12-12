/**
 * CorpOS v4.1.0 End-to-End Agency Client Pipeline, Human-Tone Copywriter (Meera),
 * Objection & Follow-Up Specialist (Kabir), and Sample Project Curator (Ananya).
 *
 * 100% isomorphic TypeScript (browser-safe + Node.js 24, zero Node imports):
 *   - 9-state payment-gated deal lifecycle:
 *       1. LEAD_PENDING_OWNER
 *       2. OUTREACH_SENT
 *       3. HARD_OPT_OUT (permanent SECURITY_DENY block)
 *       4. SOFT_OBJECTION_FOLLOWUP (max 2 spaced 3-7 day follow-ups + Sample Project)
 *       5. FOLLOW_UP_LATER (silent until next_followup_at)
 *       6. INTERESTED_PENDING_BUILD
 *       7. WORK_IN_PROGRESS -> WORK_READY_PENDING_OWNER
 *       8. PAYMENT_PENDING_OWNER_CONFIRM (ephemeral env-only UPI link, never persisted)
 *       9. DELIVERED_AND_PAID (strictly gated on Owner payment confirmation)
 *   - CORPOS_UPI_ID & CORPOS_PAYEE_NAME are read strictly from process.env / options.env
 *     and NEVER written to SQLite, audit_log, invoices, or memory_entries.
 */

import {
  buildOnboardingQuestionnaireEmail,
  buildRevisionFeedbackEmail,
  createEmptyClientBrief,
  extractClientBrief,
  formatClientBriefSummary,
} from '../agency/clientOnboarding.ts';
import {
  buildFinalDeliveryClientEmail,
  buildWorkPreviewClientEmail,
  generateAndPersistDeliverableWebsites,
  loadOrGenerateDeliverableHtml,
  renderPlainCopyAsClientHtml,
} from '../agency/deliverableGenerator.ts';
import {
  buildGoogleMapsUrl,
  extractWebsiteDomain,
  normalizeBusinessKey,
  normalizeBusinessName,
  scoreLeadQuality,
} from '../agency/prospectFinder.ts';
import {
  auditProspectWebsite,
  buildStructuredAuditJson,
} from '../agency/websiteAuditor.ts';
import {
  PUBLIC_AGENCY_SHOWCASE_URL,
  buildTargetedAgencyShowcaseUrl,
} from '../agency/omnichannelOutreach.ts';
export {
  answerClientMessage,
  detectRequestedService,
  formatUnexpectedQuestionTelegramCard,
  getServiceSpecificQuestions,
} from '../agency/smartClientBrain.ts';
import { buildCompanyBrainContext } from '../core/companyBrain.ts';
import { generateId, nowIso, sha256Hex } from '../core/crypto.ts';
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import {
  AGENCY_POSITIONING_TAGLINE,
  FREE_HOSTING_DOMAIN_NOTE,
  evaluateNegotiationOffer,
  extractRequestedPriceInr,
  formatInr,
  getPricingService,
  type AgencyServiceId,
  type NegotiationEvaluation,
} from '../core/pricingCatalog.ts';
import { scanForSecrets } from '../core/security.ts';
import type {
  AgencyActionName,
  AgencyActionResult,
  AgencyDeal,
  AgencyDealStatus,
  CompanyBrainEntry,
  CrmLead,
  DealEvent,
  FollowupDueItem,
  HumanOutreachDraft,
  HumanOutreachValidation,
  InvoiceRecord,
  ObjectionCategory,
  ObjectionIntent,
  ObjectionResponse,
  OnboardingStatus,
  PersistedCorpState,
  PipelineAnalyticsReport,
  ReplyClassification,
  RevisionNote,
  SampleProject,
  ShortBumpTemplate,
  StructuredWebsiteAudit,
  TelegramInlineKeyboardMarkup,
  WebsiteAuditResult,
} from '../core/types.ts';
import { hasGmailAuthConfig, sendAuthorizedEmail } from '../integrations/gmailClient.ts';
import {
  dispatchOwnerTelegramCard,
  hasTelegramOwnerConfig,
} from '../integrations/telegramDispatch.ts';
import { buildWaMeLink } from '../integrations/whatsapp.ts';
import { createInvoiceDraft } from './studioOps.ts';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const BANNED_HYPE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'guaranteed', regex: /\bguaranteed?\b/i },
  { label: 'revolutionary', regex: /\brevolutionary\b/i },
  { label: 'act now', regex: /\bact\s+now\b/i },
  { label: '10x', regex: /\b10x\b/i },
  { label: 'limited time', regex: /\blimited[\s-]+time\b/i },
  { label: 'free money', regex: /\bfree\s+money\b/i },
  { label: 'buy now', regex: /\bbuy\s+now\b/i },
  { label: 'urgent', regex: /\burgent\b/i },
  { label: 'skyrocket', regex: /\bskyrocket(?:ing)?\b/i },
  { label: 'disruptive', regex: /\bdisruptive\b/i },
  { label: 'game-changer', regex: /\bgame[\s-]+changer\b/i },
  { label: 'synergy', regex: /\bsynergy\b/i },
  { label: 'no-brainer', regex: /\bno[\s-]+brainer\b/i },
  { label: 'exclusive offer', regex: /\bexclusive\s+offer\b/i },
  { label: 'unbelievable', regex: /\bunbelievable\b/i },
  { label: 'click here', regex: /\bclick\s+here\b/i },
];

const HARD_OPT_OUT_SIGNALS: Array<{ label: string; regex: RegExp }> = [
  { label: 'dont_contact', regex: /\b(?:don'?t|do\s+not)\s+(?:contact|email|message|reach\s+out)\b/i },
  { label: 'already_have_vendor', regex: /\balready\s+(?:have|work\s+with)\s+(?:a\s+)?(?:vendor|agency|team|partner)\b/i },
  { label: 'stop_opt_out', regex: /\b(?:stop|unsubscribe|remove\s+me|opt[\s-]*out|take\s+me\s+off|never\s+email)\b/i },
  { label: 'not_interested_forever', regex: /\bnot\s+interested(?:\s+forever|\s+at\s+all|\s+permanently)?\b/i },
  { label: 'leave_me_alone', regex: /\bleave\s+me\s+alone\b/i },
  {
    label: 'marathi_hindi_opt_out',
    regex:
      /(?:^|[\s,.;:!?'"-])(?:नको|बंद\s+करा|मेसेज\s+करू\s+नका|ईमेल\s+पाठवू\s+नका)(?=$|[\s,.;:!?'"-])|\b(?:nako|band\s+kara|mat\s+bhejo|band\s+karo)\b/iu,
  },
];

const INTERESTED_SIGNALS: Array<{ label: string; regex: RegExp }> = [
  { label: 'lets_do_it', regex: /\b(?:let'?s\s+do\s+it|let'?s\s+move\s+forward|let'?s\s+get\s+started|let'?s\s+proceed)\b/i },
  { label: 'yes_affirmative', regex: /(?:^|[\s,!])(?:yes|yep|yeah|absolutely)\b/i },
  { label: 'sure_affirmative', regex: /(?<!\bnot\s)(?<!\bnever\s)(?:^|[\s,!])sure(?:[,.!]|$|\s+(?:let'?s|please|send|go))/i },
  { label: 'interested', regex: /\b(?:i'?m\s+interested|we'?re\s+interested|(?<!not\s)interested|sounds\s+good|looks\s+good)\b/i },
  { label: 'go_ahead', regex: /\b(?:go\s+ahead|proceed|build\s+it|please\s+build|ready\s+to\s+start|count\s+me\s+in|send\s+(?:the\s+)?proposal)\b/i },
  {
    label: 'marathi_hindi_interested',
    regex:
      /(?:हो\s+चालेल|बनवून\s+द्या|इंटरेस्टेड)|\b(?:ho\s+chalel|banvun\s+dya|haan\s+chahiye|bana\s+do)\b/iu,
  },
];

const SOFT_OBJECTION_SIGNALS: Array<{ label: string; regex: RegExp }> = [
  { label: 'not_sure', regex: /\b(?:not\s+sure|unsure|hesitant|on\s+the\s+fence)\b/i },
  { label: 'maybe_later', regex: /\b(?:maybe(?:\s+later)?|thinking\s+about\s+it|need\s+to\s+think)\b/i },
  { label: 'budget_tight', regex: /\b(?:budget(?:\s+is)?\s+tight|tight\s+budget|cost|expensive|price)\b/i },
  { label: 'want_example', regex: /\b(?:send\s+(?:an?\s+)?example|sample|portfolio|case\s+study|proof|demo|past\s+work)\b/i },
  { label: 'busy_now', regex: /\b(?:too\s+busy|swamped|hectic|not\s+right\s+now)\b/i },
];

const REVISION_VAGUE_SIGNALS: Array<{ label: string; regex: RegExp }> = [
  { label: 'didnt_like', regex: /\b(?:didn'?t\s+like|don'?t\s+like|did\s+not\s+like|do\s+not\s+like)\b/i },
  { label: 'not_good', regex: /\b(?:not\s+good|doesn'?t\s+look\s+good|looks?\s+bad|looks?\s+plain|bekar)\b/i },
  { label: 'nahi_avadla', regex: /\b(?:nahi\s+avadla|avadla\s+nahi|avdle\s+nahi|avdla\s+nahi|pasand\s+nahi)\b/i },
  {
    label: 'marathi_hindi_vague_dislike',
    regex: /(?:आवडलं\s+नाही|आवडले\s+नाही|चांगलं\s+नाही|बेकार|पसंद\s+नहीं|अच्छा\s+नहीं)/u,
  },
  { label: 'too_small', regex: /\b(?:too\s+small|too\s+basic|too\s+short)\b/i },
  { label: 'not_happy', regex: /\b(?:not\s+happy|not\s+satisfied|unsatisfied|disappointed|not\s+what\s+i\s+(?:wanted|expected))\b/i },
];

const REVISION_SPECIFIC_SIGNALS: Array<{ label: string; regex: RegExp }> = [
  { label: 'explicit_edit_verb', regex: /\b(?:change|update|modify|replace|remove|rename|badla|change\s+kara|rang\s+badla|badal\s+kara|change\s+karo|add\s+karo)\b/i },
  {
    label: 'marathi_hindi_specific_edit',
    regex: /(?:रंग\s+(?:बदला|[^\s,.;!?]+\s+करा)|फोटो\s+टाका|बदल\s+करा|नवीन\s+सेक्शन)/u,
  },
  { label: 'add_section_or_service', regex: /\badd\s+(?:a\s+|an\s+|more\s+)?(?:section|sections|service|services|root\s+canal|implant|whitening|pricing|testimonials?|faq|doctor|team|gallery|map|whatsapp|booking|photos?|logo)\b/i },
  { label: 'layout_expansion', regex: /\b(?:make\s+it\s+(?:bigger|larger|cleaner|modern|brighter|darker|more\s+detailed)|more\s+sections?)\b/i },
  { label: 'color_theme_request', regex: /\b(?:color|colour|theme)\b.{0,24}\b(?:navy|blue|teal|green|emerald|purple|violet|gold|amber|red|crimson|orange|black|white|minimal|dark|light)\b|\b(?:navy\s+blue|emerald\s+green|royal\s+blue|dark\s+theme|warm\s+gold)\b/i },
];

const PREVIEW_OR_DELIVERY_STATUSES: ReadonlySet<AgencyDealStatus> = new Set([
  'WORK_READY_PENDING_OWNER',
  'PAYMENT_PENDING_OWNER_CONFIRM',
  'DELIVERED_AND_PAID',
  'REVISION_FEEDBACK_NEEDED',
  'REVISION_PENDING_REBUILD',
]);

const OBJECTION_ALREADY_HAVE_SIGNALS: Array<{ label: string; regex: RegExp }> = [
  { label: 'already_have_website', regex: /\balready\s+have\s+(?:a\s+)?(?:website|site)\b/i },
  { label: 'someone_manages', regex: /\bsomeone\s+manages\b/i },
  { label: 'already_working_with', regex: /\balready\s+working\s+with\b/i },
];

const OBJECTION_PRICE_SIGNALS: Array<{ label: string; regex: RegExp }> = [
  { label: 'too_expensive', regex: /\b(?:too\s+expensive|expensive|costly|price\s+is\s+high|cheaper)\b/i },
  { label: 'budget_concern', regex: /\b(?:budget|discount|kam\s+karo|kami\s+kara|mahag(?:\s+aahe)?|mehenga)\b/i },
  {
    label: 'marathi_hindi_price_objection',
    regex: /(?:महाग\s+आहे|कमी\s+करा|बजेट\s+कमी|महंगा\s+है|कम\s+करो)/u,
  },
];

const OBJECTION_TRUST_SIGNALS: Array<{ label: string; regex: RegExp }> = [
  { label: 'want_proof_or_samples', regex: /\b(?:samples?|portfolio|previous\s+work|examples?|proof)\b/i },
];

const OBJECTION_TIMING_SIGNALS: Array<{ label: string; regex: RegExp }> = [
  { label: 'busy_or_later', regex: /\b(?:busy|next\s+month|later|not\s+right\s+now|after|few\s+weeks|nantar\s+baghu|baad\s+mein)\b/i },
  {
    label: 'marathi_hindi_timing_objection',
    regex: /(?:नंतर\s+बघू|पुढच्या\s+महिन्यात|बाद\s+में|अगले\s+महीने)/u,
  },
];

const GENERIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'yahoo.co.in',
  'outlook.com',
  'hotmail.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
  'live.com',
  'rediffmail.com',
  'example.com',
  'example.org',
  'example.net',
]);

export interface AgencyPipelineEnvOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: Date;
  /** Internal flag used by handleTelegramUpdate to avoid duplicate sendMessage calls on callback replies. */
  skipAutoTelegramNotify?: boolean;
  /** Optional override directory for generated HTML deliverables (defaults to artifacts/deliverables). */
  deliverablesDir?: string;
}

export interface DiscoverAgencyLeadInput {
  niche: string;
  clientName?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  city?: string;
  address?: string;
  website?: string | null;
  lat?: number | null;
  lon?: number | null;
  googleMapsUrl?: string | null;
  auditResult?: WebsiteAuditResult | null;
  observation?: string;
  painPoint?: string;
  amountInr?: number;
  allowDuplicate?: boolean;
  now?: Date;
}

export interface AddSampleProjectInput {
  title: string;
  niche: string;
  demoUrl: string;
  summary?: string;
  outcomesText?: string;
  now?: Date;
}

function readEnv(options?: AgencyPipelineEnvOptions): Record<string, string | undefined> {
  if (options?.env) return options.env;
  if (typeof process !== 'undefined' && process.env) {
    return process.env as Record<string, string | undefined>;
  }
  return {};
}

function shouldSendLiveGmail(
  env: Record<string, string | undefined>,
  options?: AgencyPipelineEnvOptions,
): boolean {
  if (!hasGmailAuthConfig(env)) return false;
  if (env.CORPOS_OFFLINE_ONLY === '1' && !options?.fetchImpl) return false;
  return typeof (options?.fetchImpl ?? globalThis.fetch) === 'function';
}

async function maybeNotifyOwnerTelegram(
  orchestrator: CorpOSOrchestrator,
  title: string,
  body: string,
  replyMarkup: TelegramInlineKeyboardMarkup,
  env: Record<string, string | undefined>,
  options?: AgencyPipelineEnvOptions,
): Promise<boolean> {
  if (options?.skipAutoTelegramNotify) return false;
  if (!hasTelegramOwnerConfig({ env, fetchImpl: options?.fetchImpl })) {
    return false;
  }
  const res = await dispatchOwnerTelegramCard(title, body, replyMarkup, {
    env,
    fetchImpl: options?.fetchImpl,
    orchestrator,
  });
  return res.sent;
}

async function recordDealEvent(
  orchestrator: CorpOSOrchestrator,
  dealId: string,
  agentId: string,
  eventType: string,
  payload: Record<string, unknown>,
  createdAt: string,
): Promise<void> {
  if (typeof orchestrator.storage.appendDealEvent === 'function') {
    const event: DealEvent = {
      id: generateId('devevt'),
      dealId,
      agentId,
      eventType,
      payload,
      createdAt,
    };
    await orchestrator.storage.appendDealEvent(event);
  }
}

function countWords(text: string): number {
  const cleaned = text.trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isPlaceholderDemoUrl(url?: string | null): boolean {
  const raw = String(url || '').trim();
  if (!raw) return true;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'demo.corpos.local' ||
      host.endsWith('.local') ||
      host === 'localhost' ||
      host === '127.0.0.1'
    );
  } catch {
    return true;
  }
}

function stripPlaceholderDemoUrls(text: string): string {
  return String(text || '')
    .replace(/\s*\(https?:\/\/[^)\s]*\.local(?:\/[^)\s]*)?\)/gi, '')
    .replace(/:\s*https?:\/\/[^\s)]*\.local(?:\/[^\s)]*)?/gi, '')
    .replace(/\s*https?:\/\/[^\s)]*\.local(?:\/[^\s)]*)?/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function firstNameOf(contactName: string): string {
  const trimmed = String(contactName || '').trim();
  if (!trimmed) return 'there';
  return trimmed.split(/\s+/)[0];
}

// ============================================================================
// Telegram 1-Click Inline Keyboard Builders
// ============================================================================

export function buildLeadApprovalKeyboard(
  dealId: string,
  waMeLink?: string | null,
): TelegramInlineKeyboardMarkup {
  const rows: TelegramInlineKeyboardMarkup['inline_keyboard'] = [
    [
      { text: '✅ Approve & Send Email', callback_data: `cb:lead_approve:${dealId}` },
      { text: '❌ Reject', callback_data: `cb:lead_reject:${dealId}` },
    ],
  ];
  if (waMeLink && waMeLink.startsWith('https://wa.me/')) {
    rows.push([{ text: '💬 Send on WhatsApp', url: waMeLink }]);
  }
  return { inline_keyboard: rows };
}

export function buildBuildApprovalKeyboard(
  dealId: string,
  options?: { needsOnboarding?: boolean },
): TelegramInlineKeyboardMarkup {
  const rows: TelegramInlineKeyboardMarkup['inline_keyboard'] = [
    [
      {
        text: '🚀 Approve Build (Rohan + Isha)',
        callback_data: `cb:build_approve:${dealId}`,
      },
      { text: '❌ Reject', callback_data: `cb:lead_reject:${dealId}` },
    ],
  ];
  if (options?.needsOnboarding) {
    rows.push([
      {
        text: '📋 Ask Client Details (Priya Onboarding)',
        callback_data: `cb:onboarding_send:${dealId}`,
      },
    ]);
  }
  return { inline_keyboard: rows };
}

export function buildOnboardingReceivedKeyboard(
  dealId: string,
  missingWhatsapp = false,
): TelegramInlineKeyboardMarkup {
  const rows: TelegramInlineKeyboardMarkup['inline_keyboard'] = [
    [
      {
        text: '🚀 Approve Build (Rohan + Isha)',
        callback_data: `cb:build_approve:${dealId}`,
      },
      { text: '❌ Reject', callback_data: `cb:lead_reject:${dealId}` },
    ],
  ];
  if (missingWhatsapp) {
    rows.push([
      {
        text: '📋 Ask Missing WhatsApp (Priya)',
        callback_data: `cb:onboarding_send:${dealId}`,
      },
    ]);
  }
  return { inline_keyboard: rows };
}

export function buildRevisionFeedbackKeyboard(
  dealId: string,
): TelegramInlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        {
          text: '💬 Send Feedback Questions (Priya)',
          callback_data: `cb:revision_feedback_send:${dealId}`,
        },
        { text: '❌ Reject', callback_data: `cb:lead_reject:${dealId}` },
      ],
    ],
  };
}

export function buildRevisionApproveKeyboard(
  dealId: string,
  nextVersion = 2,
): TelegramInlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        {
          text: `🔄 Approve Revision Rebuild (v${nextVersion})`,
          callback_data: `cb:revision_approve:${dealId}`,
        },
        { text: '❌ Reject', callback_data: `cb:lead_reject:${dealId}` },
      ],
    ],
  };
}

export function buildWorkReadyKeyboard(
  dealId: string,
  waMeLink?: string | null,
  revisionCount = 0,
): TelegramInlineKeyboardMarkup {
  const rev = Math.max(0, Math.round(Number(revisionCount || 0)));
  const approveLabel =
    rev > 0
      ? `📤 Approve & Send Updated Preview (v${rev + 1})`
      : '📤 Approve Preview & Send UPI';
  const rows: TelegramInlineKeyboardMarkup['inline_keyboard'] = [
    [
      {
        text: approveLabel,
        callback_data: `cb:work_approve:${dealId}`,
      },
      { text: '❌ Reject', callback_data: `cb:lead_reject:${dealId}` },
    ],
  ];
  if (waMeLink && waMeLink.startsWith('https://wa.me/')) {
    rows.push([{ text: '💬 Send on WhatsApp', url: waMeLink }]);
  }
  return { inline_keyboard: rows };
}

export function buildPaymentConfirmKeyboard(
  dealId: string,
  waMeLink?: string | null,
): TelegramInlineKeyboardMarkup {
  const rows: TelegramInlineKeyboardMarkup['inline_keyboard'] = [
    [
      {
        text: '💰 Payment Received -> Deliver',
        callback_data: `cb:pay_confirm:${dealId}`,
      },
      {
        text: '⏳ Wait',
        callback_data: `cb:pay_wait:${dealId}`,
      },
    ],
  ];
  if (waMeLink && waMeLink.startsWith('https://wa.me/')) {
    rows.push([{ text: '💬 Send on WhatsApp', url: waMeLink }]);
  }
  return { inline_keyboard: rows };
}

export function buildFollowupApprovalKeyboard(
  dealId: string,
  touchNumber: 2 | 3 = 2,
): TelegramInlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        {
          text: `📨 Approve Follow-Up #${touchNumber}`,
          callback_data: `cb:followup_approve:${dealId}`,
        },
        { text: '❌ Reject', callback_data: `cb:lead_reject:${dealId}` },
      ],
    ],
  };
}

export function buildObjectionApprovalKeyboard(
  dealId: string,
): TelegramInlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        {
          text: '✅ Approve & Send Objection Reply',
          callback_data: `cb:objection_send:${dealId}`,
        },
        { text: '❌ Reject', callback_data: `cb:lead_reject:${dealId}` },
      ],
    ],
  };
}

export function buildNextActionKeyboardForDeal(
  deal: AgencyDeal,
): TelegramInlineKeyboardMarkup | undefined {
  switch (deal.status) {
    case 'LEAD_PENDING_OWNER':
      return buildLeadApprovalKeyboard(deal.dealId);
    case 'OUTREACH_SENT':
    case 'SOFT_OBJECTION_FOLLOWUP':
      if (deal.objectionDraft) {
        return buildObjectionApprovalKeyboard(deal.dealId);
      }
      return undefined;
    case 'INTERESTED_PENDING_BUILD':
      return buildBuildApprovalKeyboard(deal.dealId, {
        needsOnboarding: !deal.clientBrief?.brief_complete,
      });
    case 'WORK_READY_PENDING_OWNER':
      return buildWorkReadyKeyboard(deal.dealId, null, deal.revisionCount ?? 0);
    case 'PAYMENT_PENDING_OWNER_CONFIRM':
      return buildPaymentConfirmKeyboard(deal.dealId);
    case 'REVISION_FEEDBACK_NEEDED':
      return buildRevisionFeedbackKeyboard(deal.dealId);
    case 'REVISION_PENDING_REBUILD':
      return buildRevisionApproveKeyboard(
        deal.dealId,
        Math.max(2, (deal.revisionCount ?? 0) + 1),
      );
    default:
      return undefined;
  }
}

// ============================================================================
// 1. Ananya (sales-portfolio) — Sample Project & Case-Study Curator
// ============================================================================

export function listSampleProjects(orchestrator: CorpOSOrchestrator): SampleProject[] {
  return [...(orchestrator.getState().sampleProjects || [])];
}

export async function addSampleProject(
  orchestrator: CorpOSOrchestrator,
  input: AddSampleProjectInput,
): Promise<SampleProject> {
  const title = String(input.title || '').trim();
  const niche = String(input.niche || '').trim();
  const demoUrl = String(input.demoUrl || '').trim();
  if (!title) throw new Error('Sample project title is required.');
  if (!niche) throw new Error('Sample project niche is required.');
  if (!isSafeHttpUrl(demoUrl)) {
    throw new Error('Sample project demo_url must be a valid http:// or https:// URL.');
  }

  const summary =
    String(input.summary || '').trim() ||
    `Verified ${niche} sample showcase demonstrating fast, mobile-ready delivery.`;
  const outcomesText =
    String(input.outcomesText || '').trim() ||
    `Built cleanly for ${niche} workflows with measurable turnaround improvement and zero bloat.`;

  const dlp = scanForSecrets(`${title}\n${niche}\n${summary}\n${demoUrl}\n${outcomesText}`);
  if (!dlp.clean) {
    await orchestrator.appendAudit({
      actorId: 'sales-portfolio',
      eventType: 'DLP_BLOCK',
      targetId: title,
      outcome: 'DENY',
      details: `Blocked sample project creation due to secret pattern match (${dlp.findings.map((f) => f.ruleId).join(', ')}).`,
    });
    throw new Error('Sample project blocked by Pre-Model DLP secret scan.');
  }

  const ts = (input.now ?? new Date()).toISOString() || nowIso();
  const sample: SampleProject = {
    sampleId: generateId('sample'),
    title,
    niche,
    summary,
    demoUrl,
    outcomesText,
    createdAt: ts,
  };

  await orchestrator.storage.upsertSampleProject(sample);
  await orchestrator.appendAudit({
    actorId: 'sales-portfolio',
    eventType: 'SAMPLE_PROJECT_ADDED',
    targetId: sample.sampleId,
    outcome: 'ALLOW',
    details: `Ananya (Portfolio) added verified sample project "${sample.title}" for niche "${sample.niche}" (${sample.demoUrl}).`,
  });
  return sample;
}

export function matchSampleProjectForNiche(
  samples: SampleProject[],
  niche: string,
): SampleProject | null {
  if (!samples || samples.length === 0) return null;
  const queryTokens = niche
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  let best: SampleProject = samples[0];
  let bestScore = -1;

  for (const sample of samples) {
    const haystack = `${sample.niche} ${sample.title} ${sample.summary} ${sample.outcomesText}`.toLowerCase();
    let score = 0;
    for (const token of queryTokens) {
      if (haystack.includes(token)) score += 2;
      if (sample.niche.toLowerCase().includes(token)) score += 3;
    }
    if (score > bestScore) {
      bestScore = score;
      best = sample;
    }
  }
  return best;
}

// ============================================================================
// 2. Meera (sales-copywriter) — Human-Tone Outreach Specialist
// ============================================================================

export function validateHumanToneEmail(
  subject: string,
  body: string,
): HumanOutreachValidation {
  const errors: string[] = [];
  const trimmedSubject = subject.trim();
  const trimmedBody = body.trim();
  const subjectWordCount = countWords(trimmedSubject);
  const wordCount = countWords(trimmedBody);

  if (subjectWordCount < 3 || subjectWordCount > 7) {
    errors.push(`Subject must be 3–7 words (got ${subjectWordCount}).`);
  }
  if (trimmedSubject.includes('!')) {
    errors.push('Subject must not contain exclamation marks.');
  }
  // Detect ALL-CAPS shouting words (3+ uppercase letters) in subject
  const shoutingWords = trimmedSubject
    .split(/\s+/)
    .filter((w) => w.length >= 3 && w === w.toUpperCase() && /[A-Z]/.test(w));
  if (shoutingWords.length > 0) {
    errors.push(`Subject must be lowercase or sentence-case (found ALL CAPS: ${shoutingWords.join(', ')}).`);
  }

  if (wordCount < 75 || wordCount > 125) {
    errors.push(`Body must be 75–125 words (got ${wordCount}).`);
  }

  const combined = `${trimmedSubject}\n${trimmedBody}`;
  const hypeMatches = BANNED_HYPE_PATTERNS.filter((p) => p.regex.test(combined)).map(
    (p) => p.label,
  );
  if (hypeMatches.length > 0) {
    errors.push(`Contains banned hype/spam vocabulary: ${hypeMatches.join(', ')}.`);
  }

  const hasQuestion = trimmedBody.includes('?');
  if (!hasQuestion) {
    errors.push('Body must include one low-friction question.');
  }

  const dlp = scanForSecrets(combined);
  if (!dlp.clean) {
    errors.push(`DLP secret scan failed: ${dlp.findings.map((f) => f.ruleId).join(', ')}.`);
  }

  return {
    valid: errors.length === 0,
    wordCount,
    subjectWordCount,
    hypeMatches,
    hasQuestion,
    dlpClean: dlp.clean,
    errors,
  };
}

export function buildShortBumpTemplates(input: {
  firstName: string;
  clientName: string;
  niche: string;
  sampleProject?: SampleProject | null;
}): ShortBumpTemplate[] {
  const first = input.firstName || 'there';
  const client = input.clientName || 'your team';
  const sample = input.sampleProject;
  const clientWord = client.split(/\s+/)[0].toLowerCase();

  const hasRealSampleUrl =
    Boolean(sample) && !isPlaceholderDemoUrl(sample?.demoUrl);

  return [
    {
      kind: 'redirect_bump',
      label: '1-Sentence Redirect Bump',
      subject: normalizeSubjectLength(`re quick note for ${clientWord}`),
      body: `Hi ${first} - please give me your thoughts on this when you get a minute?`,
    },
    {
      kind: 'case_study_bump',
      label: 'Ananya Sample Proof Bump',
      subject: normalizeSubjectLength(
        sample
          ? `quick ${sample.title.toLowerCase()} preview for ${clientWord}`
          : `quick ${input.niche.split(/\s+/)[0]} preview`,
      ),
      body: sample
        ? hasRealSampleUrl
          ? `Hi ${first}, sharing a quick working example we built (${sample.title}: ${sample.demoUrl}) - ${sample.outcomesText} Happy to mock up a 1-page preview for ${client} if helpful?`
          : `Hi ${first}, sharing a quick working example we built (${sample.title}) - ${sample.outcomesText} Happy to mock up a 1-page preview for ${client} if helpful?`
        : `Hi ${first}, happy to put together a quick 1-page working preview for ${client} so you can judge the quality directly - worth sending over?`,
    },
    {
      kind: 'assumptive_breakup',
      label: 'Polite Assumptive Breakup',
      subject: normalizeSubjectLength(`closing the loop for ${clientWord}`),
      body: `Hi ${first}, looks like timing is not right for ${client} right now, so I will close the loop here and not clutter your inbox - feel free to reply anytime if a fast mobile or WhatsApp booking upgrade comes back on your radar.`,
    },
  ];
}

export function draftHumanToneOutreach(input: {
  clientName: string;
  contactName: string;
  niche: string;
  observation?: string;
  painPoint?: string;
  contactPhone?: string | null;
  sampleProject?: SampleProject | null;
  companyBrain?: CompanyBrainEntry[];
  isFollowUp?: boolean;
  followupNumber?: number;
}): HumanOutreachDraft {
  const firstName = firstNameOf(input.contactName);
  const client = String(input.clientName || 'your team').trim();
  const niche = String(input.niche || 'digital operations').trim().toLowerCase();
  const brainEntries = input.companyBrain || [];
  const brainContext = buildCompanyBrainContext(
    brainEntries,
    input.isFollowUp ? 'kabir' : 'meera',
  );
  const companyBrainUsed = brainContext.summary.length > 0;
  const serviceBrain = brainEntries.find((e) => e.category === 'SERVICE');
  const hasRealSampleUrl =
    Boolean(input.sampleProject) && !isPlaceholderDemoUrl(input.sampleProject?.demoUrl);
  const targetedDemoUrl = buildTargetedAgencyShowcaseUrl(input.niche);
  const hasNicheDeepLink = targetedDemoUrl !== PUBLIC_AGENCY_SHOWCASE_URL;

  const whatsappMessage = input.sampleProject
    ? hasRealSampleUrl
      ? `Hi ${firstName}, noticed ${client} in ${niche} - we build fast mobile websites + WhatsApp booking flows (recent example: ${input.sampleProject.title} ${input.sampleProject.demoUrl}${hasNicheDeepLink ? ` | Live ${niche} demo: ${targetedDemoUrl}` : ''}). Want a quick preview idea for ${client}?`
      : `Hi ${firstName}, noticed ${client} in ${niche} - we build fast mobile websites + WhatsApp booking flows (like our recent ${input.sampleProject.title} build). Live demo: ${targetedDemoUrl} — want a quick preview idea for ${client}?`
    : `Hi ${firstName}, noticed ${client} in ${niche} - we build fast mobile websites + WhatsApp booking flows with zero monthly SaaS overhead. Live demo: ${targetedDemoUrl} — open to a quick preview idea for ${client}?`;
  const waMeLink = buildWaMeLink(input.contactPhone, whatsappMessage);
  const linkedinDm = `Hi ${firstName} - saw ${client}'s setup in ${niche}. ${
    input.painPoint ? `${input.painPoint.slice(0, 95)} ` : ''
  }Built a lean workflow for a similar team recently (${targetedDemoUrl}) - mind if I share a 1-minute preview idea?`;
  const shortBumps = buildShortBumpTemplates({
    firstName,
    clientName: client,
    niche,
    sampleProject: input.sampleProject,
  });

  if (input.isFollowUp) {
    const sample = input.sampleProject;
    const step = input.followupNumber ?? 1;
    const subject = sample
      ? `quick ${sample.title.toLowerCase()} example for ${client.split(/\s+/)[0].toLowerCase()}`
      : `quick follow up on ${niche.split(/\s+/)[0]} workflow`;

    const observation = sample
      ? `I know timing and budget take careful thought, so I pulled a quick working demo from our portfolio called ${sample.title} (${sample.demoUrl}).`
      : `I completely understand needing time before taking on a new workflow project at ${client} — here is a quick live ${niche} demo you can test on your phone (${targetedDemoUrl}).`;
    const painPoint = sample
      ? `For teams in ${niche}, seeing concrete output helps more than slides—${sample.outcomesText} We kept the build lean and easy to maintain without recurring SaaS overhead.`
      : `Most ${niche} teams tell us slow manual handoffs and scattered mobile forms quietly cost hours each week, even when things feel manageable on paper.`;
    const question =
      step >= 2
        ? `No pressure at all—would it help if I sent a short two-minute walkthrough tailored to ${client}, or should I leave this here for now?`
        : `Would you like me to share a quick rough mockup showing how a similar setup could fit ${client}?`;

    const body = [
      `Hi ${firstName},`,
      '',
      observation,
      '',
      painPoint,
      '',
      question,
      '',
      'Best,',
      'Meera & Kabir',
    ].join('\n');

    const normalizedSubject = normalizeSubjectLength(subject);
    const normalizedBody = fitBodyWordRange(body, client, niche);
    return {
      authorAgentId: 'sales-followup',
      subject: normalizedSubject,
      body: normalizedBody,
      observation,
      painPoint,
      question,
      attachedSampleId: sample?.sampleId ?? null,
      validation: validateHumanToneEmail(normalizedSubject, normalizedBody),
      waMeLink,
      whatsappMessage,
      linkedinDm,
      shortBumps,
      companyBrainUsed,
    };
  }

  const observation =
    String(input.observation || '').trim() ||
    `I was looking through ${client}'s online presence in ${niche} and noticed visitors on mobile still have to jump through extra steps before they can reach your team.`;
  const painPoint =
    String(input.painPoint || '').trim() ||
    `In ${niche}, even small friction in intake or follow-up quietly drops warm inquiries before a conversation ever starts.`;
  const sampleLine = input.sampleProject
    ? hasRealSampleUrl
      ? `We recently built ${input.sampleProject.title} (${input.sampleProject.demoUrl}) to solve a similar bottleneck cleanly without bloated monthly software fees.`
      : `We recently built ${input.sampleProject.title} (${targetedDemoUrl}) to solve a similar bottleneck cleanly without bloated monthly software fees.`
    : serviceBrain
      ? `Our studio focuses on ${serviceBrain.title.toLowerCase()} so ${niche} teams convert mobile inquiries cleanly — you can try a live demo here: ${targetedDemoUrl}.`
      : `You can try a live ${niche} demo here (${targetedDemoUrl}) showing how local teams replace slow manual forms cleanly on mobile.`;
  const question = `Would you be open to seeing a short, no-obligation preview idea tailored for ${client} this week?`;

  const rawSubject = `quick idea for ${client.split(/\s+/)[0].toLowerCase()} ${niche.split(/\s+/)[0]}`;
  const subject = normalizeSubjectLength(rawSubject);
  const rawBody = [
    `Hi ${firstName},`,
    '',
    observation,
    '',
    `${painPoint} ${sampleLine}`,
    '',
    question,
    '',
    'Warm regards,',
    'Meera',
  ].join('\n');

  const body = fitBodyWordRange(rawBody, client, niche);
  return {
    authorAgentId: 'sales-copywriter',
    subject,
    body,
    observation,
    painPoint,
    question,
    attachedSampleId: input.sampleProject?.sampleId ?? null,
    validation: validateHumanToneEmail(subject, body),
    waMeLink,
    whatsappMessage,
    linkedinDm,
    shortBumps,
    companyBrainUsed,
  };
}

function normalizeSubjectLength(raw: string): string {
  const cleaned = raw
    .replace(/!/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length < 3) {
    return `${cleaned} quick note`.split(' ').slice(0, 5).join(' ');
  }
  if (words.length > 7) {
    return words.slice(0, 6).join(' ');
  }
  return words.join(' ');
}

function fitBodyWordRange(rawBody: string, client: string, niche: string): string {
  let body = rawBody.trim();
  let wc = countWords(body);

  if (wc < 75) {
    const padding = `We keep projects focused, transparent, and easy for your team at ${client} to own outright without long contracts or recurring platform lock-in in ${niche}.`;
    const parts = body.split('\n\n');
    const insertAt = Math.max(1, parts.length - 2);
    parts.splice(insertAt, 0, padding);
    body = parts.join('\n\n');
    wc = countWords(body);
  }

  if (wc > 125) {
    // Trim cleanly while preserving greeting, question, and sign-off
    const lines = body.split('\n');
    const questionIdx = lines.findIndex((l) => l.includes('?'));
    const signOff = lines.slice(Math.max(0, lines.length - 2)).join('\n');
    const questionLine = questionIdx >= 0 ? lines[questionIdx] : `Would you be open to a quick look for ${client}?`;
    const greeting = lines[0] || 'Hi there,';
    const middleWords = lines
      .slice(1, questionIdx >= 0 ? questionIdx : lines.length - 2)
      .join(' ')
      .split(/\s+/)
      .filter(Boolean);
    const budget = Math.max(
      25,
      115 - countWords(greeting) - countWords(questionLine) - countWords(signOff),
    );
    const trimmedMiddle = middleWords.slice(0, budget).join(' ').replace(/[,;:\s]+$/, '') + '.';
    body = [greeting, '', trimmedMiddle, '', questionLine, '', signOff].join('\n');
  }

  return body;
}

// ============================================================================
// 3. Kabir (sales-followup) — Objection, Timing & Opt-Out Classifier
// ============================================================================

export function detectObjectionCategory(replyText: string): ObjectionCategory {
  const text = String(replyText || '').toLowerCase();
  if (/\b(?:no\s+budget|budget|expensive|cost|price|too\s+much|afford)\b/.test(text)) {
    return 'NO_BUDGET';
  }
  if (/\b(?:vendor|agency|freelancer|already\s+use|in[\s-]*house|current\s+provider)\b/.test(text)) {
    return 'HAVE_VENDOR';
  }
  if (/\b(?:send\s+(?:me\s+)?(?:info|details|deck|example|sample|portfolio|brochure|pricing)|more\s+info)\b/.test(text)) {
    return 'SEND_INFO';
  }
  return 'NOT_PRIORITY';
}

/**
 * Kabir (sales-followup) Structured Objection Response Bank
 * Covers: NO_BUDGET, HAVE_VENDOR, NOT_PRIORITY, SEND_INFO.
 * Always acknowledges the concern, attaches an Ananya sample project, uses Company Brain
 * pricing/SLA context, proposes 1 low-friction next step, and respects HARD_OPT_OUT.
 */
export function buildObjectionResponse(input: {
  category: ObjectionCategory;
  clientName: string;
  contactName: string;
  niche: string;
  sampleProject?: SampleProject | null;
  companyBrain?: CompanyBrainEntry[];
}): ObjectionResponse {
  const first = firstNameOf(input.contactName);
  const client = String(input.clientName || 'your team').trim();
  const sample = input.sampleProject ?? null;
  const pricingBrain = (input.companyBrain || []).find((e) => e.category === 'PRICING');
  const sampleClause = sample
    ? `For reference, here is a quick live example from our portfolio — ${sample.title} (${sample.demoUrl}): ${sample.outcomesText}`
    : `We can share a compact working demo tailored to ${input.niche} before any commitment.`;

  let acknowledgement = '';
  let bodyMiddle = '';
  let lowFrictionNextStep = '';

  switch (input.category) {
    case 'NO_BUDGET': {
      acknowledgement = `Totally fair — cash flow and ROI come first at ${client}.`;
      bodyMiddle = pricingBrain
        ? `We structure work in lean fixed-scope milestones (${pricingBrain.content}) with ₹0 monthly hosting lock-in, so you only pay once you verify the preview. ${sampleClause}`
        : `We keep initial builds small and fixed-price with zero recurring SaaS fees, and you only pay after approving the working preview. ${sampleClause}`;
      lowFrictionNextStep = `Would a quick 1-page starter scope under your current budget be worth glancing at?`;
      break;
    }
    case 'HAVE_VENDOR': {
      acknowledgement = `Makes complete sense — having a reliable partner already in place is valuable.`;
      bodyMiddle = `We never push to replace a team that works well; most owners keep us on hand for fast, isolated add-ons like WhatsApp booking automation or mobile speed fixes. ${sampleClause}`;
      lowFrictionNextStep = `Would it be helpful if I left a short benchmark link for ${client} in case you ever need a backup sprint?`;
      break;
    }
    case 'NOT_PRIORITY': {
      acknowledgement = `Understood — sounds like your plate is focused on bigger priorities right now.`;
      bodyMiddle = `No rush at all. When mobile booking or lead follow-up does move up the list, our builds usually ship in 5–7 days without pulling your team into long meetings. ${sampleClause}`;
      lowFrictionNextStep = `Should I check back lightly next month, or leave this in your inbox until you are ready?`;
      break;
    }
    case 'SEND_INFO': {
      acknowledgement = `Happy to keep this concise and skip the sales deck.`;
      bodyMiddle = `${sampleClause} ${
        pricingBrain ? `Typical engagement tiers: ${pricingBrain.content}` : 'Fixed milestone pricing with QA verification before payment.'
      }`;
      lowFrictionNextStep = `After a 60-second look, would you like a tailored mockup for ${client}?`;
      break;
    }
  }

  const replyText = [
    `Hi ${first},`,
    '',
    acknowledgement,
    '',
    bodyMiddle,
    '',
    lowFrictionNextStep,
    '',
    'Best,',
    'Kabir',
  ].join('\n');

  return {
    category: input.category,
    acknowledgement,
    sampleAttachedId: sample?.sampleId ?? null,
    sampleTitle: sample?.title ?? null,
    replyText,
    lowFrictionNextStep,
    respectsOptOutPolicy: true,
  };
}

export function classifyClientReply(
  replyText: string,
  context?: {
    dealStatus?: AgencyDealStatus;
    onboardingStatus?: OnboardingStatus;
  },
): ReplyClassification {
  const text = String(replyText || '').trim();
  const matchedSignals: string[] = [];

  // 1. Hard Opt-Out ALWAYS takes absolute precedence (zero tolerance for ignoring opt-out)
  for (const sig of HARD_OPT_OUT_SIGNALS) {
    if (sig.regex.test(text)) matchedSignals.push(sig.label);
  }
  if (matchedSignals.length > 0) {
    return {
      intent: 'HARD_OPT_OUT',
      matchedSignals,
      delayDays: null,
      extractedRequirements: null,
      recommendedAction:
        'Immediately mark HARD_OPT_OUT (opted_out = 1) and permanently block all future sends.',
      objectionCategory: null,
    };
  }

  const hasPreviewOrDelivery = Boolean(
    context?.dealStatus && PREVIEW_OR_DELIVERY_STATUSES.has(context.dealStatus),
  );
  const specificSignals = REVISION_SPECIFIC_SIGNALS.filter((s) => s.regex.test(text)).map(
    (s) => s.label,
  );
  const vagueSignals = REVISION_VAGUE_SIGNALS.filter((s) => s.regex.test(text)).map(
    (s) => s.label,
  );
  const extractedPreview = extractClientBrief(text);

  // 2 & 3. Post-preview / post-delivery Client Revision & Feedback Loop (Priya)
  if (hasPreviewOrDelivery) {
    if (specificSignals.length > 0 || extractedPreview.extractedFields.length > 0) {
      return {
        intent: 'REVISION_SPECIFIC',
        matchedSignals: [
          ...specificSignals,
          ...extractedPreview.extractedFields.map((f) => `brief:${f}`),
        ],
        delayDays: null,
        extractedRequirements: text,
        recommendedAction:
          'Update client_brief, increment revision_count, transition to REVISION_PENDING_REBUILD, and ask Owner for 1-Click [Approve Revision Rebuild].',
        objectionCategory: null,
      };
    }
    if (vagueSignals.length > 0) {
      return {
        intent: 'REVISION_VAGUE',
        matchedSignals: vagueSignals,
        delayDays: null,
        extractedRequirements: null,
        recommendedAction:
          'Transition to REVISION_FEEDBACK_NEEDED and ask Owner for 1-Click [Send Feedback Questions (Priya)].',
        objectionCategory: null,
      };
    }
  } else if (!context?.dealStatus && vagueSignals.length > 0) {
    // Standalone classification without deal context
    if (specificSignals.length > 0 || extractedPreview.extractedFields.length > 0) {
      return {
        intent: 'REVISION_SPECIFIC',
        matchedSignals: [
          ...specificSignals,
          ...extractedPreview.extractedFields.map((f) => `brief:${f}`),
        ],
        delayDays: null,
        extractedRequirements: text,
        recommendedAction:
          'Update client_brief, increment revision_count, and request Owner 1-Click revision rebuild.',
        objectionCategory: null,
      };
    }
    return {
      intent: 'REVISION_VAGUE',
      matchedSignals: vagueSignals,
      delayDays: null,
      extractedRequirements: null,
      recommendedAction:
        'Ask Priya to send empathetic 3-question revision feedback email.',
      objectionCategory: null,
    };
  }

  // 4. Onboarding Questionnaire Reply (Priya)
  const awaitingOnboarding =
    context?.onboardingStatus === 'SENT' ||
    (context?.dealStatus === 'INTERESTED_PENDING_BUILD' &&
      (context?.onboardingStatus === 'PARTIAL' || context?.onboardingStatus === 'NEEDS_INFO'));
  if (awaitingOnboarding && extractedPreview.extractedFields.length > 0) {
    return {
      intent: 'ONBOARDING_REPLY',
      matchedSignals: extractedPreview.extractedFields.map((f) => `brief:${f}`),
      delayDays: null,
      extractedRequirements: text,
      recommendedAction:
        'Merge structured ClientBrief details, log ONBOARDING_RECEIVED, and notify Owner with 1-Click [Approve Build].',
      objectionCategory: null,
    };
  }

  // 5. Positive Interest / Build Ready
  for (const sig of INTERESTED_SIGNALS) {
    if (sig.regex.test(text)) matchedSignals.push(sig.label);
  }
  if (matchedSignals.length > 0) {
    return {
      intent: 'INTERESTED',
      matchedSignals,
      delayDays: null,
      extractedRequirements: text,
      recommendedAction:
        'Extract initial ClientBrief, transition to INTERESTED_PENDING_BUILD, and offer Owner [Approve Build] or [Ask Client Details (Priya)].',
      objectionCategory: null,
    };
  }

  // 6. Explicit Later Timing ("after 5 days", "in 2 weeks", "next week") -> FOLLOW_UP_LATER
  const afterDaysMatch = text.match(/\b(?:after|in)\s+(\d{1,2})\s+days?\b/i);
  const afterWeeksMatch = text.match(/\b(?:after|in)\s+(\d{1,2})\s+weeks?\b/i);
  const nextWeekMatch = /\bnext\s+week\b/i.test(text);

  if (afterDaysMatch || afterWeeksMatch || nextWeekMatch) {
    let delayDays = 7;
    if (afterDaysMatch) {
      delayDays = Math.max(1, Math.min(90, Number(afterDaysMatch[1])));
      matchedSignals.push(`after_${delayDays}_days`);
    } else if (afterWeeksMatch) {
      delayDays = Math.max(7, Math.min(90, Number(afterWeeksMatch[1]) * 7));
      matchedSignals.push(`after_${delayDays}_days`);
    } else {
      delayDays = 7;
      matchedSignals.push('next_week');
    }
    return {
      intent: 'FOLLOW_UP_LATER',
      matchedSignals,
      delayDays,
      extractedRequirements: null,
      recommendedAction: `Stay silent until +${delayDays} days (FOLLOW_UP_LATER).`,
      objectionCategory: 'NOT_PRIORITY',
    };
  }

  // 7. Backward-compatible combined soft-uncertainty + example inquiry -> SOFT_OBJECTION
  const isLegacySoftUncertainty =
    /\bnot\s+sure\b/i.test(text) &&
    /\b(?:maybe|send\s+(?:an?\s+)?examples?)\b/i.test(text);
  if (isLegacySoftUncertainty) {
    for (const sig of SOFT_OBJECTION_SIGNALS) {
      if (sig.regex.test(text)) matchedSignals.push(sig.label);
    }
    const objectionCategory = detectObjectionCategory(text);
    return {
      intent: 'SOFT_OBJECTION',
      matchedSignals: matchedSignals.length > 0 ? matchedSignals : ['soft_uncertainty'],
      delayDays: 3,
      extractedRequirements: null,
      recommendedAction:
        `Use Kabir Objection Bank (${objectionCategory}), attach verified Sample Project from Ananya, and schedule max 2 spaced follow-ups (+3d, +7d).`,
      objectionCategory,
    };
  }

  // 8. Ananya Indian SMB Objection Mastery (for OUTREACH_SENT / pre-build deals or standalone)
  const isPreBuildContext =
    !context?.dealStatus ||
    context.dealStatus === 'OUTREACH_SENT' ||
    context.dealStatus === 'SOFT_OBJECTION_FOLLOWUP' ||
    context.dealStatus === 'FOLLOW_UP_LATER' ||
    context.dealStatus === 'LEAD_PENDING_OWNER';

  if (isPreBuildContext) {
    const alreadyHaveHits = OBJECTION_ALREADY_HAVE_SIGNALS.filter((s) => s.regex.test(text)).map(
      (s) => s.label,
    );
    if (alreadyHaveHits.length > 0) {
      return {
        intent: 'OBJECTION_ALREADY_HAVE',
        matchedSignals: alreadyHaveHits,
        delayDays: null,
        extractedRequirements: null,
        recommendedAction:
          'Ananya drafts a respectful upgrade reply citing Kavya audit gap and requests Owner 1-Click [Approve & Send Objection Reply].',
        objectionCategory: 'HAVE_VENDOR',
      };
    }

    const priceHits = OBJECTION_PRICE_SIGNALS.filter((s) => s.regex.test(text)).map(
      (s) => s.label,
    );
    if (priceHits.length > 0) {
      return {
        intent: 'OBJECTION_PRICE',
        matchedSignals: priceHits,
        delayDays: null,
        extractedRequirements: null,
        recommendedAction:
          'Ananya drafts calm value-anchored reply offering Starter Package (INR 7,500) or Zero-Risk Preview First.',
        objectionCategory: 'NO_BUDGET',
      };
    }

    const trustHits = OBJECTION_TRUST_SIGNALS.filter((s) => s.regex.test(text)).map(
      (s) => s.label,
    );
    if (trustHits.length > 0) {
      return {
        intent: 'OBJECTION_TRUST',
        matchedSignals: trustHits,
        delayDays: null,
        extractedRequirements: null,
        recommendedAction:
          'Ananya queries sample_projects from SQLite and drafts a proof-led reply showcasing relevant work.',
        objectionCategory: 'SEND_INFO',
      };
    }

    const timingHits = OBJECTION_TIMING_SIGNALS.filter((s) => s.regex.test(text)).map(
      (s) => s.label,
    );
    if (timingHits.length > 0) {
      const snoozeDays = /\bnext\s+month\b|पुढच्या\s+महिन्यात|अगले\s+महीने/iu.test(text) ? 30 : 14;
      return {
        intent: 'OBJECTION_TIMING',
        matchedSignals: timingHits,
        delayDays: snoozeDays,
        extractedRequirements: null,
        recommendedAction: `Ananya sets snooze_until (+${snoozeDays} days), logs DEAL_SNOOZED, and drafts a polite 2-line check-back reply.`,
        objectionCategory: 'NOT_PRIORITY',
      };
    }

    if (!context?.dealStatus && specificSignals.length > 0) {
      return {
        intent: 'REVISION_SPECIFIC',
        matchedSignals: [
          ...specificSignals,
          ...extractedPreview.extractedFields.map((f) => `brief:${f}`),
        ],
        delayDays: null,
        extractedRequirements: text,
        recommendedAction:
          'Update client_brief, increment revision_count, and request Owner 1-Click revision rebuild.',
        objectionCategory: null,
      };
    }
  }

  // 9. Soft Uncertainty / Objection fallback
  for (const sig of SOFT_OBJECTION_SIGNALS) {
    if (sig.regex.test(text)) matchedSignals.push(sig.label);
  }
  const objectionCategory = detectObjectionCategory(text);
  return {
    intent: 'SOFT_OBJECTION',
    matchedSignals: matchedSignals.length > 0 ? matchedSignals : ['soft_uncertainty'],
    delayDays: 3,
    extractedRequirements: null,
    recommendedAction:
      `Use Kabir Objection Bank (${objectionCategory}), attach verified Sample Project from Ananya, and schedule max 2 spaced follow-ups (+3d, +7d).`,
    objectionCategory,
  };
}

/**
 * Ananya (sales-portfolio) Indian SMB Objection Mastery reply drafter.
 * Produces calm, respectful, value-anchored drafts ready for Owner 1-Click approval.
 */
export function draftIndianSmbObjectionReply(input: {
  deal: AgencyDeal;
  objectionType: ObjectionIntent;
  samples: SampleProject[];
  companyBrain?: CompanyBrainEntry[];
  delayDays?: number | null;
  requestedPriceInr?: number | null;
  serviceId?: AgencyServiceId;
}): {
  subject: string;
  body: string;
  sampleProject: SampleProject | null;
  negotiation?: NegotiationEvaluation | null;
} {
  const { deal, objectionType, samples } = input;
  const firstName = firstNameOf(deal.contactName);
  const client = deal.clientName;
  const matchedSample = matchSampleProjectForNiche(samples, deal.niche);
  const auditHook =
    deal.auditJson?.primary_hook ||
    'missing a mobile-ready booking flow and 1-click WhatsApp CTA';

  switch (objectionType) {
    case 'OBJECTION_PRICE': {
      const serviceId: AgencyServiceId = input.serviceId ?? 'boutique_website';
      const boutique = getPricingService(serviceId) ?? getPricingService('boutique_website')!;
      const starterLanding = getPricingService('landing_page')!;
      const negotiation =
        typeof input.requestedPriceInr === 'number' &&
        Number.isFinite(input.requestedPriceInr)
          ? evaluateNegotiationOffer(boutique.serviceId, input.requestedPriceInr, {
              clientName: client,
              dealId: deal.dealId,
            })
          : null;

      const subject = normalizeSubjectLength(`starter option for ${client.split(/\s+/)[0]}`);

      if (negotiation && negotiation.decision === 'AUTO_APPROVED_DISCOUNT') {
        const body = [
          `Hi ${firstName},`,
          '',
          negotiation.ananyaScript,
          '',
          `We also offer a Starter ${starterLanding.serviceName} at ₹${formatInr(starterLanding.standardQuoteInr)} with Zero-Risk Preview First if you want to start even leaner.`,
          '',
          'Warm regards,',
          'Ananya',
        ].join('\n');
        return { subject, body, sampleProject: matchedSample, negotiation };
      }

      if (negotiation && negotiation.decision === 'REQUIRES_OWNER_APPROVAL') {
        const body = [
          `Hi ${firstName},`,
          '',
          negotiation.ananyaScript,
          '',
          `Alternatively, our Starter ${starterLanding.serviceName} starts at ₹${formatInr(starterLanding.standardQuoteInr)} with Zero-Risk Preview First.`,
          '',
          'Warm regards,',
          'Ananya',
        ].join('\n');
        return { subject, body, sampleProject: matchedSample, negotiation };
      }

      const sameDayFloor = boutique.hardFloorInr;
      const body = [
        `Hi ${firstName},`,
        '',
        `Totally understand — keeping budgets practical matters for every growing business like ${client}.`,
        `Because we operate as a ${AGENCY_POSITIONING_TAGLINE}, our Founding Client pricing is already 95% below typical Pune/India agencies (${boutique.marketRefLabel} market reference).`,
        '',
        `We offer two flexible ways to keep this completely risk-free:`,
        `1. ${boutique.serviceName} (₹${formatInr(boutique.standardQuoteInr)} Standard Quote — unlock our Same-Day Confirmation Discount to ₹${formatInr(sameDayFloor)}) or Starter ${starterLanding.serviceName} (₹${formatInr(starterLanding.standardQuoteInr)}): fast mobile website with 1-click WhatsApp booking (${FREE_HOSTING_DOMAIN_NOTE}).`,
        `2. Zero-Risk Preview First: We build a custom live preview for ${client} upfront, and you only pay if you love the preview.`,
        '',
        `Would you like to lock in the Same-Day Confirmation Discount at ₹${formatInr(sameDayFloor)} or see a zero-risk live preview first?`,
        '',
        'Warm regards,',
        'Ananya',
      ].join('\n');
      return { subject, body, sampleProject: matchedSample, negotiation };
    }

    case 'OBJECTION_ALREADY_HAVE': {
      const subject = normalizeSubjectLength(`lightweight upgrade idea for ${client.split(/\s+/)[0]}`);
      const body = [
        `Hi ${firstName},`,
        '',
        `Glad to hear ${client} already has a website in place — we never push to replace what is already working for you.`,
        '',
        `When our team audited ${client}'s current setup, we noticed one specific conversion gap: ${auditHook}.`,
        '',
        `We can build a lightweight add-on landing page or mobile + 1-click WhatsApp booking upgrade alongside your existing site with zero disruption. Want me to share a quick 1-page upgrade preview?`,
        '',
        'Warm regards,',
        'Ananya',
      ].join('\n');
      return { subject, body, sampleProject: matchedSample };
    }

    case 'OBJECTION_TIMING': {
      const isNextMonth = (input.delayDays ?? 14) >= 25;
      const timeframeLabel = isNextMonth ? 'next month' : 'in a couple of weeks';
      const subject = normalizeSubjectLength(`no rush checking back ${client.split(/\s+/)[0]}`);
      const body = [
        `Hi ${firstName},`,
        '',
        `No problem at all — I'll check back ${timeframeLabel} when things are calmer at ${client}.`,
        `Feel free to reply anytime before then if you ever want a quick mobile + WhatsApp booking preview.`,
        '',
        'Best,',
        'Ananya',
      ].join('\n');
      return { subject, body, sampleProject: null };
    }

    case 'OBJECTION_TRUST': {
      const subject = normalizeSubjectLength(`recent sample work for ${client.split(/\s+/)[0]}`);
      const topSamples = matchedSample
        ? [matchedSample, ...samples.filter((s) => s.sampleId !== matchedSample.sampleId)].slice(0, 2)
        : samples.slice(0, 2);
      const proofLines =
        topSamples.length > 0
          ? topSamples.map((s) => {
              const showUrl = !isPlaceholderDemoUrl(s.demoUrl);
              return showUrl
                ? `- ${s.title} (${s.niche}) — ${s.demoUrl}: ${s.outcomesText}`
                : `- ${s.title} (${s.niche}): ${s.summary} (${s.outcomesText})`;
            })
          : [
              `- Mobile-ready ${deal.niche} showcase with 1-click WhatsApp booking and zero monthly hosting lock-in.`,
            ];
      const body = [
        `Hi ${firstName},`,
        '',
        `Happy to share proof of our recent work before you decide anything for ${client}:`,
        '',
        ...proofLines,
        '',
        `We also build a custom preview for ${client} first so you can inspect the exact mobile experience and WhatsApp booking flow before paying anything. Would you like me to prepare a quick preview?`,
        '',
        'Warm regards,',
        'Ananya',
      ].join('\n');
      return { subject, body, sampleProject: matchedSample };
    }
  }
}

// ============================================================================
// 4. End-to-End 9-State Payment-Gated Agency Pipeline Actions
// ============================================================================

export function listAgencyDeals(orchestrator: CorpOSOrchestrator): AgencyDeal[] {
  return [...(orchestrator.getState().agencyDeals || [])];
}

export async function discoverAgencyLead(
  orchestrator: CorpOSOrchestrator,
  input: DiscoverAgencyLeadInput,
  options?: AgencyPipelineEnvOptions,
): Promise<AgencyActionResult> {
  if (orchestrator.getState().company.emergencyStopped) {
    throw new Error('Cannot discover agency leads while Emergency Kill Switch is active.');
  }

  const nowDate = input.now ?? options?.now ?? new Date();
  const ts = nowDate.toISOString() || nowIso();
  const env = readEnv(options);
  const niche = String(input.niche || '').trim();
  if (!niche) throw new Error('Lead discovery niche is required.');

  const slug = niche
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 20) || 'agency';
  const clientName =
    String(input.clientName || '').trim() ||
    `${niche
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')} Studio`;
  const contactName = String(input.contactName || '').trim() || 'Founder';
  const contactEmail =
    String(input.contactEmail || '').trim() || `hello@${slug}.example.com`;
  const amountInr = Math.max(0, Math.round(Number(input.amountInr ?? 15000)));
  const city = String(input.city || '').trim();
  const address = String(input.address || city || '').trim();
  const website = input.website ? String(input.website).trim() : null;
  const googleMapsUrl =
    String(input.googleMapsUrl || '').trim() ||
    buildGoogleMapsUrl(clientName, address || niche);

  // Raghav Lead Deduplication: normalize (business_name, city), email, and non-generic website_domain
  if (!input.allowDuplicate) {
    const incomingName = normalizeBusinessName(clientName);
    const incomingNameCity = normalizeBusinessKey(clientName, city);
    const incomingEmail = contactEmail.toLowerCase();
    const incomingWebsiteDomain = extractWebsiteDomain(website);
    const incomingEmailDomain = extractWebsiteDomain(contactEmail);
    const incomingDomain =
      incomingWebsiteDomain ||
      (incomingEmailDomain && !GENERIC_EMAIL_DOMAINS.has(incomingEmailDomain)
        ? incomingEmailDomain
        : '');

    const existingDuplicate = (orchestrator.getState().agencyDeals || []).find((existing) => {
      const exName = normalizeBusinessName(existing.clientName);
      const exCity = existing.clientBrief?.address
        ? existing.clientBrief.address.split(',').pop()?.trim() || ''
        : '';
      const exNameCity = normalizeBusinessKey(existing.clientName, exCity);
      const exEmail = String(existing.contactEmail || '').trim().toLowerCase();
      const exDomain = extractWebsiteDomain(exEmail);
      const nonGenericExDomain =
        exDomain && !GENERIC_EMAIL_DOMAINS.has(exDomain) ? exDomain : '';

      if (incomingEmail && exEmail && incomingEmail === exEmail) return true;
      if (city && exCity && incomingNameCity === exNameCity) return true;
      if ((!city || !exCity) && incomingName && incomingName === exName) return true;
      if (incomingDomain && nonGenericExDomain && incomingDomain === nonGenericExDomain) {
        return true;
      }
      return false;
    });

    if (existingDuplicate) {
      return {
        ok: false,
        duplicate: true,
        deal: existingDuplicate,
        action: 'discover',
        message: `Raghav skipped duplicate lead "${clientName}" (${contactEmail}) — already tracked as ${existingDuplicate.dealId}.`,
      };
    }
  }

  // Kavya Structured Website & Pain-Point Audit
  let structuredAudit: StructuredWebsiteAudit;
  if (input.auditResult?.structuredAudit) {
    structuredAudit = input.auditResult.structuredAudit;
  } else if (input.auditResult) {
    structuredAudit = buildStructuredAuditJson({
      hasWebsite: input.auditResult.hasWebsite,
      hasHttps: input.auditResult.hasHttps,
      hasMobileViewport: input.auditResult.hasMobileViewport,
      hasWhatsAppOrBookingCta: input.auditResult.hasWhatsAppOrBookingCta,
      reachable: input.auditResult.reachable,
      ssrfBlocked: input.auditResult.ssrfBlocked,
    });
  } else if (website && options?.fetchImpl) {
    const audited = await auditProspectWebsite(orchestrator, website, {
      fetchImpl: options.fetchImpl,
      now: nowDate,
    });
    structuredAudit =
      audited.structuredAudit ??
      buildStructuredAuditJson({
        hasWebsite: audited.hasWebsite,
        hasHttps: audited.hasHttps,
        hasMobileViewport: audited.hasMobileViewport,
        hasWhatsAppOrBookingCta: audited.hasWhatsAppOrBookingCta,
        reachable: audited.reachable,
        ssrfBlocked: audited.ssrfBlocked,
      });
  } else if (website) {
    structuredAudit = buildStructuredAuditJson({
      hasWebsite: true,
      hasHttps: /^https:\/\//i.test(website),
      hasMobileViewport: false,
      hasWhatsAppOrBookingCta: false,
      reachable: true,
    });
  } else {
    structuredAudit = buildStructuredAuditJson({
      hasWebsite: false,
      hasHttps: false,
      hasMobileViewport: false,
      hasWhatsAppOrBookingCta: false,
      reachable: false,
    });
  }

  // Raghav Deterministic Lead Quality Score (0–100)
  const leadScore = scoreLeadQuality({
    email: contactEmail,
    website,
    hasOutdatedWebsite:
      !structuredAudit.has_website || structuredAudit.pain_points.length > 0,
    phone: input.contactPhone,
    address: address || null,
    lat: input.lat ?? null,
    lon: input.lon ?? null,
    niche,
    googleMapsUrl,
  });

  const lead: CrmLead = {
    leadId: generateId('lead'),
    companyName: clientName,
    contactName,
    stage: 'NEW',
    score: leadScore,
    notes: `Discovered in niche "${niche}" (${contactEmail}, score=${leadScore}/100). Audit hook: ${structuredAudit.primary_hook}. Pending Owner 1-click outreach approval.`,
    draftOutreach: '',
    approvalId: null,
    consentGranted: true,
    optedOut: false,
    createdAt: ts,
    updatedAt: ts,
  };

  const matchedSample = matchSampleProjectForNiche(
    orchestrator.getState().sampleProjects || [],
    niche,
  );
  // Wire Kavya's audit_json.primary_hook directly into Meera's outreach email
  const derivedObservation =
    String(input.observation || '').trim() ||
    `I reviewed ${clientName}'s local presence in ${niche} and noticed a clear opportunity: ${structuredAudit.primary_hook}.`;
  const derivedPainPoint =
    String(input.painPoint || '').trim() ||
    `In ${niche}, fixing that gap (${structuredAudit.primary_hook.toLowerCase()}) helps convert warm mobile inquiries without losing them to friction.`;

  const draft = draftHumanToneOutreach({
    clientName,
    contactName,
    niche,
    observation: derivedObservation,
    painPoint: derivedPainPoint,
    contactPhone: input.contactPhone,
    sampleProject: matchedSample,
    companyBrain: orchestrator.getState().companyBrain || [],
  });

  lead.draftOutreach = `Subject: ${draft.subject}\n\n${draft.body}`;
  await orchestrator.storage.upsertCrmLead(lead);

  const initialBrief = createEmptyClientBrief({ businessName: clientName, contactName });
  if (address) initialBrief.address = address;
  if (googleMapsUrl) initialBrief.google_maps_url = googleMapsUrl;

  const deal: AgencyDeal = {
    dealId: generateId('deal'),
    leadId: lead.leadId,
    clientName,
    contactName,
    contactEmail,
    niche,
    status: 'LEAD_PENDING_OWNER',
    optedOut: false,
    requirementsText: '',
    outreachSubject: draft.subject,
    outreachBody: draft.body,
    followupCount: 0,
    maxFollowups: 2,
    nextFollowupAt: null,
    attachedSampleId: matchedSample?.sampleId ?? null,
    deliverablePreview: '',
    deliverableSha256: null,
    invoiceId: null,
    amountInr,
    paymentConfirmedAt: null,
    deliveredAt: null,
    onboardingStatus: 'NONE',
    clientBrief: initialBrief,
    revisionCount: 0,
    revisionNotes: [],
    leadScore,
    auditJson: structuredAudit,
    lastContactedAt: null,
    snoozeUntil: null,
    objectionType: null,
    objectionDraft: null,
    gmailThreadId: null,
    createdAt: ts,
    updatedAt: ts,
  };

  await orchestrator.storage.upsertAgencyDeal(deal);
  await recordDealEvent(
    orchestrator,
    deal.dealId,
    'sales-prospector',
    'LEAD_DISCOVERED',
    {
      clientName,
      contactEmail,
      niche,
      city: city || null,
      lead_score: leadScore,
      google_maps_url: googleMapsUrl,
    },
    ts,
  );
  await recordDealEvent(
    orchestrator,
    deal.dealId,
    'sales-auditor',
    'LEAD_AUDITED',
    {
      ...structuredAudit,
      website: website || null,
    },
    ts,
  );
  await recordDealEvent(
    orchestrator,
    deal.dealId,
    'sales-director',
    'DEAL_CREATED',
    {
      clientName,
      contactEmail,
      niche,
      amountInr,
      lead_score: leadScore,
      primary_hook: structuredAudit.primary_hook,
    },
    ts,
  );
  await orchestrator.appendAudit({
    actorId: 'sales-director',
    eventType: 'DEAL_CREATED',
    targetId: deal.dealId,
    outcome: 'PAUSED',
    details: `Discovered agency lead ${clientName} (${niche}, lead_score=${leadScore}/100) -> ${deal.status}. Kavya hook: "${structuredAudit.primary_hook}". Draft prepared by Meera (${draft.validation.wordCount} words, companyBrain=${Boolean(draft.companyBrainUsed)}). Awaiting Owner 1-click approval.`,
  });

  const replyMarkup = buildLeadApprovalKeyboard(deal.dealId, draft.waMeLink);
  const ownerPrompt = [
    `New Lead Pending Approval (${deal.dealId})`,
    `Client: ${deal.clientName} (${deal.contactName} <${deal.contactEmail}>)`,
    `Niche: ${deal.niche} | Lead Score: ${leadScore}/100 | Est. Value: INR ${deal.amountInr}`,
    `Kavya Audit Hook: ${structuredAudit.primary_hook}`,
    `Draft Subject: ${deal.outreachSubject}`,
    `Draft Preview (${draft.validation.wordCount} words):`,
    deal.outreachBody,
  ].join('\n');

  const telegramNotified = await maybeNotifyOwnerTelegram(
    orchestrator,
    `New Lead Pending Owner (${deal.clientName})`,
    ownerPrompt,
    replyMarkup,
    env,
    options,
  );

  return {
    ok: true,
    deal,
    action: 'discover',
    message: `Lead ${deal.dealId} (${deal.clientName}, score=${leadScore}/100) created in LEAD_PENDING_OWNER.`,
    ownerPrompt,
    replyMarkup,
    sampleProject: matchedSample,
    outreachDraft: draft,
    telegramNotified,
  };
}

export async function processClientReply(
  orchestrator: CorpOSOrchestrator,
  dealId: string,
  replyText: string,
  options?: AgencyPipelineEnvOptions,
): Promise<AgencyActionResult> {
  const deal = orchestrator.getState().agencyDeals.find((d) => d.dealId === dealId);
  if (!deal) {
    throw new Error(`Agency deal not found: ${dealId}`);
  }

  if (deal.optedOut || deal.status === 'HARD_OPT_OUT') {
    await orchestrator.appendAudit({
      actorId: 'sales-followup',
      eventType: 'SECURITY_DENY',
      targetId: deal.dealId,
      outcome: 'DENY',
      details: `Blocked processing/outreach on permanently opted-out deal ${deal.dealId} (HARD_OPT_OUT).`,
    });
    return {
      ok: false,
      deal,
      action: 'reply',
      securityDenied: true,
      message: `Deal ${deal.dealId} is permanently opted out (HARD_OPT_OUT).`,
    };
  }

  const nowDate = options?.now ?? new Date();
  const ts = nowDate.toISOString() || nowIso();
  const classification = classifyClientReply(replyText, {
    dealStatus: deal.status,
    onboardingStatus: deal.onboardingStatus,
  });

  if (classification.intent === 'HARD_OPT_OUT') {
    const updated: AgencyDeal = {
      ...deal,
      status: 'HARD_OPT_OUT',
      optedOut: true,
      nextFollowupAt: null,
      updatedAt: ts,
    };
    await orchestrator.storage.upsertAgencyDeal(updated);

    if (deal.leadId) {
      const lead = orchestrator.getState().crmLeads.find((l) => l.leadId === deal.leadId);
      if (lead) {
        await orchestrator.storage.upsertCrmLead({
          ...lead,
          optedOut: true,
          stage: 'CLOSED',
          notes: `${lead.notes} | HARD_OPT_OUT recorded at ${ts}.`,
          updatedAt: ts,
        });
      }
    }

    await recordDealEvent(
      orchestrator,
      updated.dealId,
      'sales-followup',
      'HARD_OPT_OUT',
      { matchedSignals: classification.matchedSignals },
      ts,
    );
    await orchestrator.appendAudit({
      actorId: 'sales-followup',
      eventType: 'DEAL_OPT_OUT',
      targetId: updated.dealId,
      outcome: 'DENY',
      details: `Kabir classified HARD_OPT_OUT (${classification.matchedSignals.join(', ')}) for ${updated.clientName}. Prospect permanently blocked (opted_out = 1).`,
    });

    return {
      ok: true,
      deal: updated,
      action: 'reply',
      message: `Deal ${updated.dealId} marked HARD_OPT_OUT (opted_out = 1). Permanently blocked.`,
      classification,
    };
  }

  if (classification.intent === 'ONBOARDING_REPLY') {
    const extracted = extractClientBrief(replyText, deal.clientBrief, {
      businessName: deal.clientName,
      contactName: deal.contactName,
    });
    const nextOnboardingStatus: OnboardingStatus = extracted.brief.brief_complete
      ? 'COMPLETE'
      : 'PARTIAL';
    const note: RevisionNote = {
      id: generateId('revnote'),
      version: Math.max(1, (deal.revisionCount ?? 0) + 1),
      kind: 'ONBOARDING_UPDATE',
      rawSummary: replyText.trim().slice(0, 280),
      parsedChanges: extracted.parsedChanges,
      createdAt: ts,
    };
    const updated: AgencyDeal = {
      ...deal,
      status: 'INTERESTED_PENDING_BUILD',
      onboardingStatus: nextOnboardingStatus,
      clientBrief: extracted.brief,
      revisionNotes: [...(deal.revisionNotes || []), note],
      requirementsText:
        extracted.parsedChanges.length > 0
          ? extracted.parsedChanges.join('; ')
          : deal.requirementsText || replyText.trim(),
      nextFollowupAt: null,
      updatedAt: ts,
    };
    await orchestrator.storage.upsertAgencyDeal(updated);

    await recordDealEvent(
      orchestrator,
      updated.dealId,
      'sales-support',
      'ONBOARDING_RECEIVED',
      {
        onboardingStatus: nextOnboardingStatus,
        extractedFields: extracted.extractedFields,
        missingFields: extracted.brief.missing_fields,
        briefComplete: extracted.brief.brief_complete,
        deliveryMode: extracted.brief.delivery_mode ?? null,
        selectedAddons: extracted.brief.selected_addons ?? [],
        mediaPack: {
          logoUrl: extracted.brief.logo_url ?? null,
          ownerPhotoUrl: extracted.brief.owner_photo_url ?? null,
          galleryCount: extracted.brief.gallery_images?.length ?? 0,
          videoUrl: extracted.brief.video_url ?? null,
          brochurePdfUrl: extracted.brief.brochure_pdf_url ?? null,
          mapUrl: extracted.brief.map_url ?? extracted.brief.google_maps_url ?? null,
        },
      },
      ts,
    );
    await orchestrator.appendAudit({
      actorId: 'sales-support',
      eventType: 'DEAL_ONBOARDING_RECEIVED',
      targetId: updated.dealId,
      outcome: 'ALLOW',
      details: `Priya extracted onboarding details (${extracted.extractedFields.join(', ')}) for ${updated.clientName}. onboardingStatus=${nextOnboardingStatus}.`,
    });

    const env = readEnv(options);
    const replyMarkup = buildOnboardingReceivedKeyboard(
      updated.dealId,
      !extracted.brief.whatsapp_number,
    );
    const ownerPrompt = [
      `Client Onboarding Details Received (${updated.dealId})`,
      formatClientBriefSummary(extracted.brief, updated.dealId),
      `Tap [🚀 Approve Build (Rohan + Isha)] to build with these verified details.`,
    ].join('\n');

    const telegramNotified = await maybeNotifyOwnerTelegram(
      orchestrator,
      `Onboarding Received — Ready to Build (${updated.clientName})`,
      ownerPrompt,
      replyMarkup,
      env,
      options,
    );

    return {
      ok: true,
      deal: updated,
      action: 'reply',
      message: `Onboarding details captured for ${updated.dealId} (${nextOnboardingStatus}). Ready for Owner 1-Click Build approval.`,
      ownerPrompt,
      replyMarkup,
      classification,
      telegramNotified,
    };
  }

  if (classification.intent === 'REVISION_VAGUE') {
    const note: RevisionNote = {
      id: generateId('revnote'),
      version: Math.max(1, (deal.revisionCount ?? 0) + 1),
      kind: 'VAGUE_FEEDBACK',
      rawSummary: replyText.trim().slice(0, 280),
      parsedChanges: ['Client shared general dissatisfaction; clarification needed'],
      createdAt: ts,
    };
    const updated: AgencyDeal = {
      ...deal,
      status: 'REVISION_FEEDBACK_NEEDED',
      revisionNotes: [...(deal.revisionNotes || []), note],
      updatedAt: ts,
    };
    await orchestrator.storage.upsertAgencyDeal(updated);

    await recordDealEvent(
      orchestrator,
      updated.dealId,
      'sales-support',
      'REVISION_FEEDBACK_NEEDED',
      {
        matchedSignals: classification.matchedSignals,
        summary: note.rawSummary,
      },
      ts,
    );
    await orchestrator.appendAudit({
      actorId: 'sales-support',
      eventType: 'DEAL_REVISION_FEEDBACK_NEEDED',
      targetId: updated.dealId,
      outcome: 'PAUSED',
      details: `Priya detected vague dissatisfaction (${classification.matchedSignals.join(', ')}) from ${updated.clientName}. Awaiting Owner 1-Click [Send Feedback Questions (Priya)].`,
    });

    const env = readEnv(options);
    const replyMarkup = buildRevisionFeedbackKeyboard(updated.dealId);
    const ownerPrompt = [
      `Client Feedback Needed (${updated.dealId})`,
      `Client: ${updated.clientName} (${updated.contactName})`,
      `Client Said: "${note.rawSummary}"`,
      `Priya drafted 3 empathetic follow-up questions to pinpoint what to improve for v${(updated.revisionCount ?? 0) + 2}.`,
      `Tap [💬 Send Feedback Questions (Priya)] to email the client.`,
    ].join('\n');

    const telegramNotified = await maybeNotifyOwnerTelegram(
      orchestrator,
      `Client Revision Feedback Needed (${updated.clientName})`,
      ownerPrompt,
      replyMarkup,
      env,
      options,
    );

    return {
      ok: true,
      deal: updated,
      action: 'reply',
      message: `Deal ${updated.dealId} moved to REVISION_FEEDBACK_NEEDED. Awaiting Owner 1-Click to send Priya's feedback questions.`,
      ownerPrompt,
      replyMarkup,
      classification,
      telegramNotified,
    };
  }

  if (classification.intent === 'REVISION_SPECIFIC') {
    const extracted = extractClientBrief(replyText, deal.clientBrief, {
      businessName: deal.clientName,
      contactName: deal.contactName,
    });
    const nextRevisionCount = (deal.revisionCount ?? 0) + 1;
    const nextVersion = nextRevisionCount + 1;
    const parsedChanges =
      extracted.parsedChanges.length > 0
        ? extracted.parsedChanges
        : [replyText.trim().slice(0, 220)];
    const note: RevisionNote = {
      id: generateId('revnote'),
      version: nextVersion,
      kind: 'SPECIFIC_REQUEST',
      rawSummary: replyText.trim().slice(0, 280),
      parsedChanges,
      createdAt: ts,
    };
    const updated: AgencyDeal = {
      ...deal,
      status: 'REVISION_PENDING_REBUILD',
      clientBrief: extracted.brief,
      onboardingStatus: extracted.brief.brief_complete
        ? 'COMPLETE'
        : deal.onboardingStatus ?? 'PARTIAL',
      revisionCount: nextRevisionCount,
      revisionNotes: [...(deal.revisionNotes || []), note],
      updatedAt: ts,
    };
    await orchestrator.storage.upsertAgencyDeal(updated);

    await recordDealEvent(
      orchestrator,
      updated.dealId,
      'sales-support',
      'REVISION_REQUESTED',
      {
        revisionCount: nextRevisionCount,
        targetVersion: `v${nextVersion}`,
        parsedChanges,
        extractedFields: extracted.extractedFields,
      },
      ts,
    );
    await orchestrator.appendAudit({
      actorId: 'sales-support',
      eventType: 'DEAL_REVISION_REQUESTED',
      targetId: updated.dealId,
      outcome: 'PAUSED',
      details: `Priya structured concrete v${nextVersion} revision request for ${updated.clientName}: ${parsedChanges.join('; ')}. Awaiting Owner 1-Click [Approve Revision Rebuild].`,
    });

    const env = readEnv(options);
    const replyMarkup = buildRevisionApproveKeyboard(updated.dealId, nextVersion);
    const ownerPrompt = [
      `Client Revision Requested — v${nextVersion} (${updated.dealId})`,
      `Client: ${updated.clientName} (${updated.contactName})`,
      `Requested Changes:`,
      ...parsedChanges.map((c) => `- ${c}`),
      `Tap [🔄 Approve Revision Rebuild (v${nextVersion})] so Rohan & Isha rebuild and QA the updated preview.`,
    ].join('\n');

    const telegramNotified = await maybeNotifyOwnerTelegram(
      orchestrator,
      `Revision v${nextVersion} Pending Rebuild (${updated.clientName})`,
      ownerPrompt,
      replyMarkup,
      env,
      options,
    );

    return {
      ok: true,
      deal: updated,
      action: 'reply',
      message: `Deal ${updated.dealId} moved to REVISION_PENDING_REBUILD (v${nextVersion}). Awaiting Owner 1-Click Revision Rebuild approval.`,
      ownerPrompt,
      replyMarkup,
      classification,
      telegramNotified,
    };
  }

  if (classification.intent === 'INTERESTED') {
    const requirementsText = classification.extractedRequirements || replyText.trim();
    const extracted = extractClientBrief(replyText, deal.clientBrief, {
      businessName: deal.clientName,
      contactName: deal.contactName,
    });
    const onboardingStatus: OnboardingStatus = extracted.brief.brief_complete
      ? 'COMPLETE'
      : 'NEEDS_INFO';
    const updated: AgencyDeal = {
      ...deal,
      status: 'INTERESTED_PENDING_BUILD',
      requirementsText,
      onboardingStatus,
      clientBrief: extracted.brief,
      nextFollowupAt: null,
      updatedAt: ts,
    };
    await orchestrator.storage.upsertAgencyDeal(updated);

    await recordDealEvent(
      orchestrator,
      updated.dealId,
      'sales-director',
      'INTERESTED',
      {
        matchedSignals: classification.matchedSignals,
        onboardingStatus,
        missingFields: extracted.brief.missing_fields,
      },
      ts,
    );
    await orchestrator.appendAudit({
      actorId: 'sales-director',
      eventType: 'DEAL_BUILD_APPROVED',
      targetId: updated.dealId,
      outcome: 'PAUSED',
      details: `Client ${updated.clientName} expressed positive interest (${classification.matchedSignals.join(', ')}). onboardingStatus=${onboardingStatus}, missing=[${extracted.brief.missing_fields.join(', ')}]. Requested Owner 1-Click approval.`,
    });

    const env = readEnv(options);
    const replyMarkup = buildBuildApprovalKeyboard(updated.dealId, {
      needsOnboarding: !extracted.brief.brief_complete,
    });
    const ownerPrompt = [
      `Client Interested — Build Approval Required (${updated.dealId})`,
      `Client: ${updated.clientName} (${updated.contactName} <${updated.contactEmail}>)`,
      `Requirements: ${requirementsText}`,
      extracted.brief.brief_complete
        ? `Client Brief: COMPLETE (WhatsApp +${extracted.brief.whatsapp_number})`
        : `Onboarding Info Missing: ${extracted.brief.missing_fields.join(', ')} (Recommended: tap [📋 Ask Client Details (Priya Onboarding)] first)`,
      `Est. Invoice: INR ${updated.amountInr}`,
      `Tap [🚀 Approve Build (Rohan + Isha)] to build immediately, or [📋 Ask Client Details (Priya Onboarding)] to collect WhatsApp & business details first.`,
    ].join('\n');

    const telegramNotified = await maybeNotifyOwnerTelegram(
      orchestrator,
      `Client Interested — Build Approval (${updated.clientName})`,
      ownerPrompt,
      replyMarkup,
      env,
      options,
    );

    return {
      ok: true,
      deal: updated,
      action: 'reply',
      message: `Deal ${updated.dealId} moved to INTERESTED_PENDING_BUILD (onboarding=${onboardingStatus}). Awaiting Owner 1-Click approval.`,
      ownerPrompt,
      replyMarkup,
      classification,
      telegramNotified,
    };
  }

  if (classification.intent === 'FOLLOW_UP_LATER') {
    const delayDays = classification.delayDays ?? 7;
    const nextFollowupAt = new Date(nowDate.getTime() + delayDays * MS_PER_DAY).toISOString();
    const updated: AgencyDeal = {
      ...deal,
      status: 'FOLLOW_UP_LATER',
      nextFollowupAt,
      snoozeUntil: nextFollowupAt,
      updatedAt: ts,
    };
    await orchestrator.storage.upsertAgencyDeal(updated);

    await recordDealEvent(
      orchestrator,
      updated.dealId,
      'sales-followup',
      'DEAL_SNOOZED',
      {
        delayDays,
        snoozeUntil: nextFollowupAt,
        reason: 'FOLLOW_UP_LATER',
      },
      ts,
    );
    await orchestrator.appendAudit({
      actorId: 'sales-followup',
      eventType: 'DEAL_FOLLOWUP_SCHEDULED',
      targetId: updated.dealId,
      outcome: 'INFO',
      details: `Kabir scheduled FOLLOW_UP_LATER for ${updated.clientName} (+${delayDays}d -> ${nextFollowupAt}). Silent until then.`,
    });

    return {
      ok: true,
      deal: updated,
      action: 'reply',
      message: `Deal ${updated.dealId} moved to FOLLOW_UP_LATER (silent until ${nextFollowupAt}).`,
      classification,
    };
  }

  // Indian SMB Objection Mastery (Ananya): OBJECTION_PRICE, OBJECTION_ALREADY_HAVE, OBJECTION_TIMING, OBJECTION_TRUST
  if (
    classification.intent === 'OBJECTION_PRICE' ||
    classification.intent === 'OBJECTION_ALREADY_HAVE' ||
    classification.intent === 'OBJECTION_TIMING' ||
    classification.intent === 'OBJECTION_TRUST'
  ) {
    const objectionType = classification.intent;
    const samples = orchestrator.getState().sampleProjects || [];
    const requestedPriceInr =
      objectionType === 'OBJECTION_PRICE'
        ? extractRequestedPriceInr(replyText)
        : null;
    const drafted = draftIndianSmbObjectionReply({
      deal,
      objectionType,
      samples,
      companyBrain: orchestrator.getState().companyBrain || [],
      delayDays: classification.delayDays,
      requestedPriceInr,
    });

    const isTiming = objectionType === 'OBJECTION_TIMING';
    const snoozeDays = isTiming ? (classification.delayDays ?? 14) : null;
    const snoozeUntil = snoozeDays
      ? new Date(nowDate.getTime() + snoozeDays * MS_PER_DAY).toISOString()
      : deal.snoozeUntil ?? null;
    const nextStatus: AgencyDealStatus = isTiming
      ? 'OUTREACH_SENT'
      : 'SOFT_OBJECTION_FOLLOWUP';

    const updated: AgencyDeal = {
      ...deal,
      status: nextStatus,
      objectionType,
      objectionDraft: drafted.body,
      snoozeUntil,
      nextFollowupAt: isTiming ? snoozeUntil : deal.nextFollowupAt,
      attachedSampleId: drafted.sampleProject?.sampleId ?? deal.attachedSampleId,
      updatedAt: ts,
    };
    await orchestrator.storage.upsertAgencyDeal(updated);

    if (isTiming && snoozeUntil) {
      await recordDealEvent(
        orchestrator,
        updated.dealId,
        'sales-portfolio',
        'DEAL_SNOOZED',
        {
          delayDays: snoozeDays,
          snoozeUntil,
          objectionType,
        },
        ts,
      );
      await orchestrator.appendAudit({
        actorId: 'sales-portfolio',
        eventType: 'DEAL_SNOOZED',
        targetId: updated.dealId,
        outcome: 'INFO',
        details: `Ananya snoozed ${updated.clientName} for +${snoozeDays} days until ${snoozeUntil} (${objectionType}).`,
      });
    }

    await recordDealEvent(
      orchestrator,
      updated.dealId,
      'sales-portfolio',
      'OBJECTION_DETECTED',
      {
        objectionType,
        matchedSignals: classification.matchedSignals,
        snoozeUntil,
        sampleAttachedId: drafted.sampleProject?.sampleId ?? null,
        requestedPriceInr,
        negotiationDecision: drafted.negotiation?.decision ?? null,
        draftPreview: drafted.body.slice(0, 260),
      },
      ts,
    );
    await orchestrator.appendAudit({
      actorId: 'sales-portfolio',
      eventType: 'DEAL_OBJECTION_DETECTED',
      targetId: updated.dealId,
      outcome: 'PAUSED',
      details: `Ananya detected ${objectionType} (${classification.matchedSignals.join(', ')}) from ${updated.clientName}${snoozeUntil ? ` (snoozed until ${snoozeUntil})` : ''}. Drafted reply awaits Owner 1-Click [Approve & Send Objection Reply].`,
    });

    const env = readEnv(options);
    const belowFloorEscalation = Boolean(
      drafted.negotiation?.requiresOwnerApproval &&
        drafted.negotiation.ownerApprovalCardText &&
        drafted.negotiation.ownerApprovalKeyboard,
    );

    if (belowFloorEscalation && drafted.negotiation) {
      await orchestrator.appendAudit({
        actorId: 'sales-portfolio',
        eventType: 'PRICING_BELOW_FLOOR_ESCALATED',
        targetId: updated.dealId,
        outcome: 'PAUSED',
        details: `Below-Floor Discount Request on ${updated.dealId}: requested ₹${drafted.negotiation.requestedInr} < hard floor ₹${drafted.negotiation.hardFloorInr} (${drafted.negotiation.serviceId}). Escalated via ASI09 1-Click Telegram Owner Approval.`,
      });
    }

    const replyMarkup = belowFloorEscalation && drafted.negotiation?.ownerApprovalKeyboard
      ? drafted.negotiation.ownerApprovalKeyboard
      : buildObjectionApprovalKeyboard(updated.dealId);
    const ownerPrompt = belowFloorEscalation && drafted.negotiation?.ownerApprovalCardText
      ? `${drafted.negotiation.ownerApprovalCardText}\n\nAnanya's Hold Draft:\n${drafted.body}`
      : [
          `Client Objection Detected — ${objectionType} (${updated.dealId})`,
          `Client: ${updated.clientName} (${updated.contactName} <${updated.contactEmail}>)`,
          snoozeUntil ? `Snoozed Until: ${snoozeUntil}` : '',
          drafted.sampleProject
            ? `Sample Matched: ${drafted.sampleProject.title}`
            : '',
          `Ananya's Drafted Reply:`,
          drafted.body,
          '',
          `Tap [✅ Approve & Send Objection Reply] to send via Gmail.`,
        ]
          .filter(Boolean)
          .join('\n');

    const telegramNotified = await maybeNotifyOwnerTelegram(
      orchestrator,
      belowFloorEscalation
        ? `Below-Floor Discount Request — ${updated.clientName}`
        : `Objection Reply Ready — ${objectionType} (${updated.clientName})`,
      ownerPrompt,
      replyMarkup,
      env,
      options,
    );

    return {
      ok: true,
      deal: updated,
      action: 'reply',
      message: belowFloorEscalation
        ? `Below-Floor Discount Request escalated for ${updated.dealId} (ASI09 Owner 1-Click Approval required).`
        : `Ananya classified ${objectionType} on ${updated.dealId}${snoozeUntil ? ` (snoozed until ${snoozeUntil})` : ''} and drafted reply awaiting Owner 1-Click approval.`,
      ownerPrompt,
      replyMarkup,
      sampleProject: drafted.sampleProject,
      classification,
      objectionType,
      objectionDraft: drafted.body,
      telegramNotified,
    };
  }

  // SOFT_OBJECTION -> Kabir & Ananya schedule spaced follow-up (+3d for #1, +7d for #2), capped at max 2
  const sample = matchSampleProjectForNiche(
    orchestrator.getState().sampleProjects || [],
    deal.niche,
  );
  const canScheduleMore = deal.followupCount < deal.maxFollowups;
  const spacingDays = deal.followupCount === 0 ? 3 : 7;
  const nextFollowupAt = canScheduleMore
    ? new Date(nowDate.getTime() + spacingDays * MS_PER_DAY).toISOString()
    : null;

  const updated: AgencyDeal = {
    ...deal,
    status: 'SOFT_OBJECTION_FOLLOWUP',
    attachedSampleId: sample?.sampleId ?? deal.attachedSampleId,
    nextFollowupAt,
    updatedAt: ts,
  };
  await orchestrator.storage.upsertAgencyDeal(updated);

  await orchestrator.appendAudit({
    actorId: 'sales-followup',
    eventType: 'DEAL_FOLLOWUP_SCHEDULED',
    targetId: updated.dealId,
    outcome: 'INFO',
    details: canScheduleMore
      ? `Kabir & Ananya classified SOFT_OBJECTION (${classification.matchedSignals.join(', ')}), attached sample ${sample?.sampleId ?? 'none'}, scheduled follow-up #${deal.followupCount + 1}/${deal.maxFollowups} at ${nextFollowupAt}.`
      : `Kabir classified SOFT_OBJECTION on ${updated.dealId}, but max follow-up cap (${deal.maxFollowups}) is already reached. Stopping permanently.`,
  });

  return {
    ok: true,
    deal: updated,
    action: 'reply',
    message: canScheduleMore
      ? `Deal ${updated.dealId} moved to SOFT_OBJECTION_FOLLOWUP with sample "${sample?.title ?? 'none'}" scheduled for ${nextFollowupAt}.`
      : `Deal ${updated.dealId} reached max ${deal.maxFollowups} follow-ups; no further follow-ups scheduled.`,
    sampleProject: sample,
    classification,
  };
}

export async function runDueFollowUp(
  orchestrator: CorpOSOrchestrator,
  dealId: string,
  options?: AgencyPipelineEnvOptions,
): Promise<AgencyActionResult> {
  const deal = orchestrator.getState().agencyDeals.find((d) => d.dealId === dealId);
  if (!deal) throw new Error(`Agency deal not found: ${dealId}`);

  if (deal.optedOut || deal.status === 'HARD_OPT_OUT') {
    await orchestrator.appendAudit({
      actorId: 'sales-followup',
      eventType: 'SECURITY_DENY',
      targetId: deal.dealId,
      outcome: 'DENY',
      details: `SECURITY_DENY: Attempted follow-up on permanently opted-out deal ${deal.dealId}.`,
    });
    return {
      ok: false,
      deal,
      action: 'followup_due',
      securityDenied: true,
      message: `SECURITY_DENY: Deal ${deal.dealId} is HARD_OPT_OUT and permanently blocked.`,
    };
  }

  if (deal.status !== 'SOFT_OBJECTION_FOLLOWUP' && deal.status !== 'FOLLOW_UP_LATER') {
    return {
      ok: false,
      deal,
      action: 'followup_due',
      message: `Deal ${deal.dealId} is in ${deal.status} and has no pending scheduled follow-up.`,
    };
  }

  if (deal.followupCount >= deal.maxFollowups) {
    await orchestrator.appendAudit({
      actorId: 'sales-followup',
      eventType: 'SECURITY_DENY',
      targetId: deal.dealId,
      outcome: 'DENY',
      details: `Blocked follow-up on ${deal.dealId}: max follow-up cap (${deal.maxFollowups}) already exhausted.`,
    });
    return {
      ok: false,
      deal,
      action: 'followup_due',
      securityDenied: true,
      message: `Follow-up cap reached (${deal.followupCount}/${deal.maxFollowups}). Stopping permanently.`,
    };
  }

  const nowDate = options?.now ?? new Date();
  if (deal.nextFollowupAt && nowDate.getTime() < new Date(deal.nextFollowupAt).getTime()) {
    return {
      ok: false,
      deal,
      action: 'followup_due',
      message: `Too early to send follow-up for ${deal.dealId}; silent until ${deal.nextFollowupAt}.`,
    };
  }

  const sample =
    orchestrator
      .getState()
      .sampleProjects.find((s) => s.sampleId === deal.attachedSampleId) ||
    matchSampleProjectForNiche(orchestrator.getState().sampleProjects || [], deal.niche);

  const nextCount = deal.followupCount + 1;
  const draft = draftHumanToneOutreach({
    clientName: deal.clientName,
    contactName: deal.contactName,
    niche: deal.niche,
    sampleProject: sample,
    companyBrain: orchestrator.getState().companyBrain || [],
    isFollowUp: true,
    followupNumber: nextCount,
  });

  if (!draft.validation.valid) {
    throw new Error(`Follow-up draft failed validation: ${draft.validation.errors.join(' ')}`);
  }

  const env = readEnv(options);
  let gmailSent = false;
  let gmailMessageId: string | null = null;
  let gmailError: string | null = null;

  if (shouldSendLiveGmail(env, options)) {
    const cleanFollowUpBody = stripPlaceholderDemoUrls(draft.body);
    const sendRes = await sendAuthorizedEmail(
      orchestrator,
      {
        to: deal.contactEmail,
        subject: draft.subject,
        body: cleanFollowUpBody,
        htmlBody: renderPlainCopyAsClientHtml(cleanFollowUpBody),
        actorId: 'sales-followup',
        ownerApproved: true,
        contactRecord: {
          email: deal.contactEmail,
          leadId: deal.leadId ?? undefined,
          consentGranted: true,
          optedOut: false,
        },
      },
      {
        env,
        fetchImpl: options?.fetchImpl,
        now: nowDate,
      },
    );
    if (!sendRes.ok) {
      return {
        ok: false,
        deal,
        action: 'followup_due',
        gmailSent: false,
        gmailError: sendRes.reason || `Gmail follow-up send blocked (${sendRes.status}).`,
        message: sendRes.reason || `Gmail follow-up send blocked (${sendRes.status}).`,
      };
    }
    gmailSent = true;
    gmailMessageId = sendRes.messageId ?? null;
  }

  const ts = nowDate.toISOString() || nowIso();
  const nextFollowupAt =
    nextCount < deal.maxFollowups
      ? new Date(nowDate.getTime() + 7 * MS_PER_DAY).toISOString()
      : null;

  const updated: AgencyDeal = {
    ...deal,
    followupCount: nextCount,
    nextFollowupAt,
    attachedSampleId: sample?.sampleId ?? deal.attachedSampleId,
    outreachSubject: draft.subject,
    outreachBody: draft.body,
    updatedAt: ts,
  };
  await orchestrator.storage.upsertAgencyDeal(updated);

  await orchestrator.appendAudit({
    actorId: 'sales-followup',
    eventType: 'DEAL_OUTREACH_SENT',
    targetId: updated.dealId,
    outcome: 'ALLOW',
    details: `Kabir sent spaced follow-up #${nextCount}/${deal.maxFollowups} to ${updated.clientName} with sample ${sample?.title ?? 'none'} (gmailSent=${gmailSent}, messageId=${gmailMessageId ?? 'local'}). Next follow-up: ${nextFollowupAt ?? 'STOPPED_AT_CAP'}.`,
  });

  return {
    ok: true,
    deal: updated,
    action: 'followup_due',
    message: `Sent follow-up #${nextCount}/${deal.maxFollowups} for ${updated.dealId} attaching "${sample?.title ?? 'none'}"${gmailSent ? ` via Gmail (${gmailMessageId})` : ''}.`,
    sampleProject: sample,
    outreachDraft: draft,
    gmailSent,
    gmailMessageId,
    gmailError,
  };
}

/** Alias for Kabir reply classifier & deal transition entrypoint. */
export const handleClientReply = processClientReply;

export async function handleOwnerDealAction(
  orchestrator: CorpOSOrchestrator,
  dealId: string,
  action: AgencyActionName,
  options?: AgencyPipelineEnvOptions,
): Promise<AgencyActionResult> {
  if (orchestrator.getState().company.emergencyStopped) {
    return {
      ok: false,
      deal: orchestrator.getState().agencyDeals.find((d) => d.dealId === dealId) as AgencyDeal,
      action,
      securityDenied: true,
      message: 'Emergency Kill Switch is active. All pipeline actions are halted.',
    };
  }

  const deal = orchestrator.getState().agencyDeals.find((d) => d.dealId === dealId);
  if (!deal) {
    throw new Error(`Agency deal not found: ${dealId}`);
  }

  const nowDate = options?.now ?? new Date();
  const ts = nowDate.toISOString() || nowIso();
  const env = readEnv(options);

  if (action === 'followup_due') {
    return runDueFollowUp(orchestrator, dealId, options);
  }

  // Hard Opt-Out guard on any outreach/action trying to contact an opted-out prospect
  if (
    (deal.optedOut || deal.status === 'HARD_OPT_OUT') &&
    (action === 'lead_approve' ||
      action === 'onboarding_send' ||
      action === 'work_approve' ||
      action === 'pay_confirm' ||
      action === 'followup_approve' ||
      action === 'objection_send' ||
      action === 'revision_feedback_send' ||
      action === 'revision_approve')
  ) {
    await orchestrator.appendAudit({
      actorId: 'sales-director',
      eventType: 'SECURITY_DENY',
      targetId: deal.dealId,
      outcome: 'DENY',
      details: `SECURITY_DENY: Blocked ${action} on permanently opted-out deal ${deal.dealId}.`,
    });
    return {
      ok: false,
      deal,
      action,
      securityDenied: true,
      gmailSent: false,
      message: `SECURITY_DENY: Deal ${deal.dealId} is permanently opted out (HARD_OPT_OUT).`,
    };
  }

  switch (action) {
    case 'lead_reject': {
      const updated: AgencyDeal = {
        ...deal,
        status: 'REJECTED_BY_OWNER',
        nextFollowupAt: null,
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(updated);
      await orchestrator.appendAudit({
        actorId: 'owner',
        eventType: 'OWNER_OVERRIDE',
        targetId: updated.dealId,
        outcome: 'DENY',
        details: `Owner rejected deal ${updated.dealId} (${updated.clientName}).`,
      });
      return {
        ok: true,
        deal: updated,
        action,
        message: `Deal ${updated.dealId} rejected by Owner.`,
      };
    }

    case 'lead_approve': {
      if (deal.status !== 'LEAD_PENDING_OWNER') {
        return {
          ok: false,
          deal,
          action,
          message: `Cannot approve outreach: deal ${deal.dealId} is in ${deal.status} (expected LEAD_PENDING_OWNER).`,
        };
      }

      const sample =
        orchestrator
          .getState()
          .sampleProjects.find((s) => s.sampleId === deal.attachedSampleId) ||
        matchSampleProjectForNiche(orchestrator.getState().sampleProjects || [], deal.niche);

      const draft = draftHumanToneOutreach({
        clientName: deal.clientName,
        contactName: deal.contactName,
        niche: deal.niche,
        sampleProject: sample,
        companyBrain: orchestrator.getState().companyBrain || [],
      });

      if (!draft.validation.valid) {
        throw new Error(
          `Meera outreach draft failed 2026 human-tone rules: ${draft.validation.errors.join(' ')}`,
        );
      }

      const finalSubject = deal.outreachSubject?.trim() || draft.subject;
      const finalBody = deal.outreachBody?.trim() || draft.body;

      let channelNote = 'local_authorized_dispatch';
      let gmailSent = false;
      let gmailMessageId: string | null = null;
      let gmailThreadId: string | null = deal.gmailThreadId ?? null;
      let gmailError: string | null = null;

      if (shouldSendLiveGmail(env, options)) {
        const cleanOutreachBody = stripPlaceholderDemoUrls(finalBody);
        const gmailRes = await sendAuthorizedEmail(
          orchestrator,
          {
            to: deal.contactEmail,
            subject: finalSubject,
            body: cleanOutreachBody,
            htmlBody: renderPlainCopyAsClientHtml(cleanOutreachBody),
            actorId: 'sales-copywriter',
            ownerApproved: true,
            contactRecord: {
              email: deal.contactEmail,
              leadId: deal.leadId ?? undefined,
              consentGranted: true,
              optedOut: false,
            },
          },
          {
            env,
            fetchImpl: options?.fetchImpl,
            now: nowDate,
          },
        );
        if (!gmailRes.ok) {
          return {
            ok: false,
            deal,
            action,
            gmailSent: false,
            gmailError: gmailRes.reason || `Gmail outreach failed (${gmailRes.status}).`,
            message: gmailRes.reason || `Gmail outreach failed (${gmailRes.status}).`,
          };
        }
        gmailSent = true;
        gmailMessageId = gmailRes.messageId ?? null;
        gmailThreadId = gmailRes.threadId ?? gmailThreadId;
        channelNote = `gmail:${gmailMessageId || gmailRes.status}`;
      }

      const updated: AgencyDeal = {
        ...deal,
        status: 'OUTREACH_SENT',
        outreachSubject: finalSubject,
        outreachBody: finalBody,
        lastContactedAt: ts,
        gmailThreadId,
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(updated);

      if (deal.leadId) {
        const lead = orchestrator.getState().crmLeads.find((l) => l.leadId === deal.leadId);
        if (lead) {
          await orchestrator.storage.upsertCrmLead({
            ...lead,
            stage: 'OWNER_APPROVED',
            draftOutreach: `Subject: ${finalSubject}\n\n${finalBody}`,
            updatedAt: ts,
          });
        }
      }

      await recordDealEvent(
        orchestrator,
        updated.dealId,
        'sales-copywriter',
        'OUTREACH_SENT',
        {
          subject: finalSubject,
          gmailSent,
          gmailMessageId,
        },
        ts,
      );
      await orchestrator.appendAudit({
        actorId: 'sales-copywriter',
        eventType: 'DEAL_OUTREACH_SENT',
        targetId: updated.dealId,
        outcome: 'ALLOW',
        details: `Owner approved outreach for ${updated.clientName}. Meera (Outreach) sent ${draft.validation.wordCount}-word human-tone email (${channelNote}, gmailSent=${gmailSent}).`,
      });

      return {
        ok: true,
        deal: updated,
        action,
        message: `Outreach approved and sent to ${updated.clientName} (${updated.dealId} -> OUTREACH_SENT)${gmailSent ? ` via Gmail (${gmailMessageId})` : ''}.`,
        outreachDraft: draft,
        sampleProject: sample,
        gmailSent,
        gmailMessageId,
        gmailError,
      };
    }

    case 'onboarding_send': {
      if (
        deal.status !== 'INTERESTED_PENDING_BUILD' &&
        deal.status !== 'OUTREACH_SENT'
      ) {
        return {
          ok: false,
          deal,
          action,
          message: `Cannot send onboarding questionnaire: deal ${deal.dealId} is in ${deal.status} (expected INTERESTED_PENDING_BUILD).`,
        };
      }

      const payeeName = String(env.CORPOS_PAYEE_NAME || '').trim() || undefined;
      const questionnaire = buildOnboardingQuestionnaireEmail({
        firstName: firstNameOf(deal.contactName),
        clientName: deal.clientName,
        niche: deal.niche,
        missingFields: deal.clientBrief?.missing_fields,
        payeeName,
      });

      let gmailSent = false;
      let gmailMessageId: string | null = null;
      let gmailError: string | null = null;

      if (shouldSendLiveGmail(env, options)) {
        const sendRes = await sendAuthorizedEmail(
          orchestrator,
          {
            to: deal.contactEmail,
            subject: questionnaire.subject,
            body: questionnaire.textBody,
            htmlBody: questionnaire.htmlBody,
            actorId: 'sales-support',
            ownerApproved: true,
            contactRecord: {
              email: deal.contactEmail,
              leadId: deal.leadId ?? undefined,
              consentGranted: true,
              optedOut: false,
            },
          },
          {
            env,
            fetchImpl: options?.fetchImpl,
            now: nowDate,
          },
        );
        if (!sendRes.ok) {
          return {
            ok: false,
            deal,
            action,
            gmailSent: false,
            gmailError: sendRes.reason || `Gmail onboarding send failed (${sendRes.status}).`,
            message: sendRes.reason || `Gmail onboarding send failed (${sendRes.status}).`,
          };
        }
        gmailSent = true;
        gmailMessageId = sendRes.messageId ?? null;
      }

      const updated: AgencyDeal = {
        ...deal,
        status: 'INTERESTED_PENDING_BUILD',
        onboardingStatus: 'SENT',
        clientBrief:
          deal.clientBrief ??
          createEmptyClientBrief({
            businessName: deal.clientName,
            contactName: deal.contactName,
          }),
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(updated);

      await recordDealEvent(
        orchestrator,
        updated.dealId,
        'sales-support',
        'ONBOARDING_SENT',
        {
          subject: questionnaire.subject,
          gmailSent,
          gmailMessageId,
        },
        ts,
      );
      await orchestrator.appendAudit({
        actorId: 'sales-support',
        eventType: 'DEAL_ONBOARDING_SENT',
        targetId: updated.dealId,
        outcome: 'ALLOW',
        details: `Priya sent 6-question Client Onboarding email to ${updated.clientName} (${updated.contactEmail}, gmailSent=${gmailSent}, messageId=${gmailMessageId ?? 'local'}).`,
      });

      const replyMarkup = buildBuildApprovalKeyboard(updated.dealId);
      const ownerPrompt = [
        `Onboarding Questionnaire Sent by Priya (${updated.dealId})`,
        `Client: ${updated.clientName} <${updated.contactEmail}>`,
        `Gmail Sent: ${gmailSent ? `YES (${gmailMessageId ?? 'ok'})` : 'LOCAL'}`,
        `Waiting for client's WhatsApp number, services, timings & address — or tap [🚀 Approve Build] anytime.`,
      ].join('\n');

      return {
        ok: true,
        deal: updated,
        action,
        message: `Priya sent onboarding questionnaire to ${updated.clientName} (${updated.dealId}, onboardingStatus=SENT)${gmailSent ? ` via Gmail (${gmailMessageId})` : ''}.`,
        ownerPrompt,
        replyMarkup,
        ephemeralClientMessage: questionnaire.textBody,
        ephemeralClientHtml: questionnaire.htmlBody,
        gmailSent,
        gmailMessageId,
        gmailError,
      };
    }

    case 'revision_feedback_send': {
      if (
        deal.status !== 'REVISION_FEEDBACK_NEEDED' &&
        deal.status !== 'PAYMENT_PENDING_OWNER_CONFIRM' &&
        deal.status !== 'DELIVERED_AND_PAID'
      ) {
        return {
          ok: false,
          deal,
          action,
          message: `Cannot send revision feedback questions: deal ${deal.dealId} is in ${deal.status}.`,
        };
      }

      const payeeName = String(env.CORPOS_PAYEE_NAME || '').trim() || undefined;
      const feedbackEmail = buildRevisionFeedbackEmail({
        firstName: firstNameOf(deal.contactName),
        clientName: deal.clientName,
        payeeName,
      });

      let gmailSent = false;
      let gmailMessageId: string | null = null;
      let gmailError: string | null = null;

      if (shouldSendLiveGmail(env, options)) {
        const sendRes = await sendAuthorizedEmail(
          orchestrator,
          {
            to: deal.contactEmail,
            subject: feedbackEmail.subject,
            body: feedbackEmail.textBody,
            htmlBody: feedbackEmail.htmlBody,
            actorId: 'sales-support',
            ownerApproved: true,
            contactRecord: {
              email: deal.contactEmail,
              leadId: deal.leadId ?? undefined,
              consentGranted: true,
              optedOut: false,
            },
          },
          {
            env,
            fetchImpl: options?.fetchImpl,
            now: nowDate,
          },
        );
        if (!sendRes.ok) {
          return {
            ok: false,
            deal,
            action,
            gmailSent: false,
            gmailError: sendRes.reason || `Gmail revision feedback send failed (${sendRes.status}).`,
            message: sendRes.reason || `Gmail revision feedback send failed (${sendRes.status}).`,
          };
        }
        gmailSent = true;
        gmailMessageId = sendRes.messageId ?? null;
      }

      const updated: AgencyDeal = {
        ...deal,
        status: 'REVISION_FEEDBACK_NEEDED',
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(updated);

      await recordDealEvent(
        orchestrator,
        updated.dealId,
        'sales-support',
        'REVISION_FEEDBACK_SENT',
        {
          subject: feedbackEmail.subject,
          gmailSent,
          gmailMessageId,
        },
        ts,
      );
      await orchestrator.appendAudit({
        actorId: 'sales-support',
        eventType: 'DEAL_REVISION_FEEDBACK_SENT',
        targetId: updated.dealId,
        outcome: 'ALLOW',
        details: `Priya sent empathetic 3-question revision feedback email to ${updated.clientName} (${updated.contactEmail}, gmailSent=${gmailSent}, messageId=${gmailMessageId ?? 'local'}).`,
      });

      return {
        ok: true,
        deal: updated,
        action,
        message: `Priya sent revision feedback questions to ${updated.clientName} (${updated.dealId})${gmailSent ? ` via Gmail (${gmailMessageId})` : ''}.`,
        ownerPrompt: `Feedback Questions Sent by Priya (${updated.dealId}) to ${updated.clientName}. Run /sync when client replies with desired edits.`,
        ephemeralClientMessage: feedbackEmail.textBody,
        ephemeralClientHtml: feedbackEmail.htmlBody,
        gmailSent,
        gmailMessageId,
        gmailError,
      };
    }

    case 'revision_approve': {
      if (
        deal.status !== 'REVISION_PENDING_REBUILD' &&
        deal.status !== 'REVISION_FEEDBACK_NEEDED'
      ) {
        return {
          ok: false,
          deal,
          action,
          message: `Cannot approve revision rebuild: deal ${deal.dealId} is in ${deal.status} (expected REVISION_PENDING_REBUILD).`,
        };
      }

      const nextRevCount = Math.max(1, deal.revisionCount ?? 0);
      const versionTag = `v${nextRevCount + 1}`;
      const inProgress: AgencyDeal = {
        ...deal,
        status: 'WORK_IN_PROGRESS',
        revisionCount: nextRevCount,
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(inProgress);

      const existingDealEvents = orchestrator.storage.getDealEvents
        ? await orchestrator.storage.getDealEvents(deal.dealId)
        : [];
      const generated = await generateAndPersistDeliverableWebsites(inProgress, {
        outputDir: options?.deliverablesDir,
        whatsappPhone: inProgress.clientBrief?.whatsapp_number ?? null,
        dealEvents: existingDealEvents,
      });

      for (const stageEv of generated.stageEvents) {
        await recordDealEvent(
          orchestrator,
          inProgress.dealId,
          stageEv.agentId,
          stageEv.eventType,
          { version: versionTag, ...stageEv.payload },
          ts,
        );
      }

      const latestChanges = (inProgress.revisionNotes || [])
        .filter((n) => n.kind === 'SPECIFIC_REQUEST')
        .flatMap((n) => n.parsedChanges);

      const deliverablePreview = [
        `Updated Website Preview (${versionTag}) for ${deal.clientName} (${deal.niche})`,
        latestChanges.length > 0
          ? `Applied Revision Changes: ${latestChanges.slice(-5).join('; ')}`
          : `Scope: ${deal.requirementsText || 'Revised custom website with WhatsApp booking'}`,
        `Web Studio: Aditi (UX) -> Meera (Copy) -> Devansh & Rohan (Frontend) | QA: Zoya (${generated.qa.score}/100) & Isha`,
        `QA Score: ${generated.qa.score}/100 (Passed=${generated.qa.passed}, Size=${generated.qa.byteSize}B)`,
        `Attachment Ready: ${generated.artifacts.previewFilename}`,
      ].join('\n');

      const deliverableSha256 = await sha256Hex(
        `${deal.dealId}|${deal.clientName}|${versionTag}|${generated.previewHtml}|${ts}`,
      );

      const ready: AgencyDeal = {
        ...inProgress,
        status: 'WORK_READY_PENDING_OWNER',
        deliverablePreview,
        deliverableSha256,
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(ready);

      await recordDealEvent(
        orchestrator,
        ready.dealId,
        'eng-dev',
        'REVISION_BUILT',
        {
          version: versionTag,
          revisionCount: nextRevCount,
          previewFilename: generated.artifacts.previewFilename,
          finalFilename: generated.artifacts.finalFilename,
          qaScore: generated.qa.score,
          qaPassed: generated.qa.passed,
          repairPasses: generated.repairPasses,
          sha256: deliverableSha256.slice(0, 16),
          changes: latestChanges.slice(-5),
        },
        ts,
      );
      await orchestrator.appendAudit({
        actorId: 'eng-qa',
        eventType: 'DEAL_REVISION_BUILT',
        targetId: ready.dealId,
        outcome: 'PAUSED',
        details: `Web Studio (Aditi -> Meera -> Devansh/Rohan -> Zoya QA ${generated.qa.score}/100) rebuilt ${versionTag} HTML deliverables (${generated.artifacts.previewFilename}) and Isha verified (${deliverableSha256.slice(0, 12)}) for ${ready.clientName}. Awaiting Owner 1-Click [Approve & Send Updated Preview (${versionTag})].`,
      });

      const replyMarkup = buildWorkReadyKeyboard(ready.dealId, null, nextRevCount);
      const ownerPrompt = [
        `Updated Preview ${versionTag} Ready (${ready.dealId})`,
        deliverablePreview,
        `Tap [📤 Approve & Send Updated Preview (${versionTag})] to email the refreshed preview + change summary to client.`,
      ].join('\n');

      const telegramNotified = await maybeNotifyOwnerTelegram(
        orchestrator,
        `Updated Preview ${versionTag} Ready — QA ${generated.qa.score}/100 (${ready.clientName})`,
        ownerPrompt,
        replyMarkup,
        env,
        options,
      );

      return {
        ok: true,
        deal: ready,
        action,
        message: `Revision ${versionTag} built & verified (${ready.dealId}: REVISION_PENDING_REBUILD -> WORK_READY_PENDING_OWNER, QA Score: ${generated.qa.score}/100, file=${generated.artifacts.previewFilename}).`,
        ownerPrompt,
        replyMarkup,
        deliverableFiles: generated.artifacts,
        telegramNotified,
        qaScore: generated.qa.score,
        qaPassed: generated.qa.passed,
        qaDefects: generated.qa.defects,
        qaRepairPasses: generated.repairPasses,
      };
    }

    case 'build_approve': {
      if (deal.status !== 'INTERESTED_PENDING_BUILD') {
        return {
          ok: false,
          deal,
          action,
          message: `Cannot approve build: deal ${deal.dealId} is in ${deal.status} (expected INTERESTED_PENDING_BUILD).`,
        };
      }

      // Stage 7a: WORK_IN_PROGRESS
      const inProgress: AgencyDeal = {
        ...deal,
        status: 'WORK_IN_PROGRESS',
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(inProgress);
      await recordDealEvent(
        orchestrator,
        inProgress.dealId,
        'eng-dev',
        'BUILD_APPROVED',
        {
          onboardingStatus: inProgress.onboardingStatus ?? 'NONE',
          hasWhatsapp: Boolean(inProgress.clientBrief?.whatsapp_number),
        },
        ts,
      );
      await orchestrator.appendAudit({
        actorId: 'eng-dev',
        eventType: 'DEAL_BUILD_APPROVED',
        targetId: inProgress.dealId,
        outcome: 'ALLOW',
        details: `Owner approved build for ${inProgress.clientName}. Rohan (Dev) & Tanvi (Product) entered WORK_IN_PROGRESS.`,
      });

      // Stage 7b: 4-Agent MetaGPT SOP Web Studio (Aditi -> Meera -> Devansh & Rohan -> Zoya QA) + Isha sign-off
      const rohanBrain = buildCompanyBrainContext(
        orchestrator.getState().companyBrain || [],
        'rohan',
      );
      const existingDealEvents = orchestrator.storage.getDealEvents
        ? await orchestrator.storage.getDealEvents(deal.dealId)
        : [];
      const generated = await generateAndPersistDeliverableWebsites(inProgress, {
        outputDir: options?.deliverablesDir,
        whatsappPhone: inProgress.clientBrief?.whatsapp_number ?? null,
        dealEvents: existingDealEvents,
      });

      for (const stageEv of generated.stageEvents) {
        await recordDealEvent(
          orchestrator,
          inProgress.dealId,
          stageEv.agentId,
          stageEv.eventType,
          stageEv.payload,
          ts,
        );
      }

      const deliverablePreview = [
        `Website Preview for ${deal.clientName} (${deal.niche})`,
        inProgress.clientBrief?.services && inProgress.clientBrief.services.length > 0
          ? `Services: ${inProgress.clientBrief.services.join(', ')}`
          : `Scope: ${deal.requirementsText || 'Custom mobile-first website with WhatsApp booking'}`,
        inProgress.clientBrief?.whatsapp_number
          ? `WhatsApp Booking: +${inProgress.clientBrief.whatsapp_number}`
          : '',
        `Web Studio: Aditi (UX) -> Meera (Copy) -> Devansh & Rohan (Frontend) | QA: Zoya (${generated.qa.score}/100) & Isha`,
        `QA Score: ${generated.qa.score}/100 (Passed=${generated.qa.passed}, Size=${generated.qa.byteSize}B)`,
        rohanBrain.summary.length > 0 ? `Company Brain SLA & Service Alignment: Verified` : '',
        generated.artifacts.previewPath
          ? `Files Ready: ${generated.artifacts.previewFilename} & ${generated.artifacts.finalFilename}`
          : `Attachment Ready: ${generated.artifacts.previewFilename}`,
      ]
        .filter(Boolean)
        .join('\n');
      const deliverableSha256 = await sha256Hex(
        `${deal.dealId}|${deal.clientName}|${generated.previewHtml}|${ts}`,
      );

      const ready: AgencyDeal = {
        ...inProgress,
        status: 'WORK_READY_PENDING_OWNER',
        deliverablePreview,
        deliverableSha256,
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(ready);
      await recordDealEvent(
        orchestrator,
        ready.dealId,
        'eng-qa',
        'WORK_READY',
        {
          previewFilename: generated.artifacts.previewFilename,
          finalFilename: generated.artifacts.finalFilename,
          qaScore: generated.qa.score,
          qaPassed: generated.qa.passed,
          repairPasses: generated.repairPasses,
          sha256: deliverableSha256.slice(0, 16),
        },
        ts,
      );
      await orchestrator.appendAudit({
        actorId: 'eng-qa',
        eventType: 'DEAL_WORK_READY',
        targetId: ready.dealId,
        outcome: 'PAUSED',
        details: `Web Studio (Aditi -> Meera -> Devansh/Rohan -> Zoya QA ${generated.qa.score}/100) generated HTML deliverables (${generated.artifacts.previewFilename}, ${generated.artifacts.finalFilename}, disk=${generated.artifacts.writtenToDisk}) and Isha verified build (${deliverableSha256.slice(0, 12)}) for ${ready.clientName}. Awaiting Owner 1-Click [Approve Preview & Send UPI].`,
      });

      const replyMarkup = buildWorkReadyKeyboard(ready.dealId, null, ready.revisionCount ?? 0);
      const ownerPrompt = [
        `Work Ready Preview (${ready.dealId})`,
        deliverablePreview,
        `Invoice Amount: INR ${ready.amountInr}`,
        `Tap [📤 Approve Preview & Send UPI] to send the preview HTML attachment + invoice + UPI link to client.`,
      ].join('\n');

      const telegramNotified = await maybeNotifyOwnerTelegram(
        orchestrator,
        `Work Ready — QA ${generated.qa.score}/100 (${ready.clientName})`,
        ownerPrompt,
        replyMarkup,
        env,
        options,
      );

      return {
        ok: true,
        deal: ready,
        action,
        message: `Build completed & verified (${ready.dealId}: WORK_IN_PROGRESS -> WORK_READY_PENDING_OWNER, QA Score: ${generated.qa.score}/100).`,
        ownerPrompt,
        replyMarkup,
        deliverableFiles: generated.artifacts,
        telegramNotified,
        qaScore: generated.qa.score,
        qaPassed: generated.qa.passed,
        qaDefects: generated.qa.defects,
        qaRepairPasses: generated.repairPasses,
      };
    }

    case 'work_approve': {
      if (deal.status !== 'WORK_READY_PENDING_OWNER') {
        return {
          ok: false,
          deal,
          action,
          message: `Cannot send payment request: deal ${deal.dealId} is in ${deal.status} (expected WORK_READY_PENDING_OWNER).`,
        };
      }

      const { invoice } = await createInvoiceDraft(orchestrator, {
        leadId: deal.leadId,
        clientName: deal.clientName,
        amountInr: deal.amountInr,
        description: `Website Project - ${deal.clientName} (${deal.niche})`,
        now: nowDate,
      });

      // STRICT SECRET ISOLATION: Read CORPOS_UPI_ID & CORPOS_PAYEE_NAME strictly from env ONLY.
      // NEVER persist raw UPI ID or payee name into SQLite, invoices, agency_deals, or audit_log!
      const upiId = String(env.CORPOS_UPI_ID || '').trim();
      const payeeName = String(env.CORPOS_PAYEE_NAME || '').trim() || 'Praduman';
      const upiConfigured = upiId.length > 0;
      const ephemeralPaymentLink = upiConfigured
        ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(payeeName)}&am=${invoice.amountInr}&cu=INR&tn=${encodeURIComponent(invoice.invoiceId)}`
        : null;

      const previewAsset = await loadOrGenerateDeliverableHtml(deal, 'preview', {
        outputDir: options?.deliverablesDir,
        whatsappPhone: deal.clientBrief?.whatsapp_number ?? null,
      });
      const revisionChanges = (deal.revisionNotes || [])
        .filter((n) => n.kind === 'SPECIFIC_REQUEST')
        .flatMap((n) => n.parsedChanges);
      const previewEmail = buildWorkPreviewClientEmail({
        firstName: firstNameOf(deal.contactName),
        clientName: deal.clientName,
        niche: deal.niche,
        scopeSummary:
          deal.clientBrief?.services && deal.clientBrief.services.length > 0
            ? `${deal.clientBrief.services.join(', ')} with mobile WhatsApp booking`
            : deal.requirementsText ||
              `Custom responsive website with WhatsApp booking for ${deal.clientName}`,
        invoice,
        previewFilename: previewAsset.filename,
        upiId,
        payeeName,
        paymentLink: ephemeralPaymentLink,
        revisionCount: deal.revisionCount ?? 0,
        revisionChanges,
      });
      const ephemeralClientMessage = previewEmail.textBody;

      let gmailSent = false;
      let gmailMessageId: string | null = null;
      let gmailError: string | null = null;
      if (shouldSendLiveGmail(env, options)) {
        const sendRes = await sendAuthorizedEmail(
          orchestrator,
          {
            to: deal.contactEmail,
            subject: previewEmail.subject,
            body: previewEmail.textBody,
            htmlBody: previewEmail.htmlBody,
            attachments: [
              {
                filename: previewAsset.filename,
                contentType: 'text/html; charset="UTF-8"',
                content: previewAsset.content,
              },
            ],
            actorId: 'fin-cfo',
            ownerApproved: true,
            contactRecord: {
              email: deal.contactEmail,
              leadId: deal.leadId ?? undefined,
              consentGranted: true,
              optedOut: false,
            },
          },
          {
            env,
            fetchImpl: options?.fetchImpl,
            now: nowDate,
          },
        );
        if (!sendRes.ok) {
          return {
            ok: false,
            deal,
            action,
            gmailSent: false,
            gmailError: sendRes.reason || `Gmail preview/UPI send failed (${sendRes.status}).`,
            message: sendRes.reason || `Gmail preview/UPI send failed (${sendRes.status}).`,
          };
        }
        gmailSent = true;
        gmailMessageId = sendRes.messageId ?? null;
      }

      const pendingPayment: AgencyDeal = {
        ...deal,
        status: 'PAYMENT_PENDING_OWNER_CONFIRM',
        invoiceId: invoice.invoiceId,
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(pendingPayment);

      await recordDealEvent(
        orchestrator,
        pendingPayment.dealId,
        'fin-cfo',
        'PAYMENT_REQUESTED',
        {
          invoiceId: invoice.invoiceId,
          amountInr: invoice.amountInr,
          previewFilename: previewAsset.filename,
          revisionCount: pendingPayment.revisionCount ?? 0,
          gmailSent,
          gmailMessageId,
        },
        ts,
      );
      await orchestrator.appendAudit({
        actorId: 'fin-cfo',
        eventType: 'DEAL_PAYMENT_REQUESTED',
        targetId: pendingPayment.dealId,
        outcome: 'PAUSED',
        details: `Sent Website Preview (${previewAsset.filename}) + DRAFT invoice ${invoice.invoiceId} (INR ${invoice.amountInr}, upi_env_configured=${upiConfigured}, gmailSent=${gmailSent}, messageId=${gmailMessageId ?? 'local'}) to ${pendingPayment.clientName}. Final delivery locked until Owner confirms payment.`,
      });

      const replyMarkup = buildPaymentConfirmKeyboard(pendingPayment.dealId);
      const ownerPrompt = [
        `Paise aalet ka? (${pendingPayment.dealId})`,
        `Client: ${pendingPayment.clientName} | Invoice: ${invoice.invoiceId} (INR ${invoice.amountInr})`,
        `Preview HTML (${previewAsset.filename}) + Invoice sent${gmailSent ? ` via Gmail (${gmailMessageId})` : ''}. Final files are LOCKED until you tap [💰 Payment Received -> Deliver].`,
      ].join('\n');

      const telegramNotified = await maybeNotifyOwnerTelegram(
        orchestrator,
        `Payment Confirmation Required (${pendingPayment.clientName})`,
        ownerPrompt,
        replyMarkup,
        env,
        options,
      );

      return {
        ok: true,
        deal: pendingPayment,
        action,
        message: `Website preview (${previewAsset.filename}) & invoice ${invoice.invoiceId} sent${gmailSent ? ` via Gmail (${gmailMessageId})` : ''}. Deal ${pendingPayment.dealId} -> PAYMENT_PENDING_OWNER_CONFIRM. Paise aalet ka?`,
        ownerPrompt,
        replyMarkup,
        ephemeralPaymentLink,
        ephemeralClientMessage,
        ephemeralClientHtml: previewEmail.htmlBody,
        deliverableFiles: {
          previewPath: previewAsset.diskPath,
          finalPath: null,
          previewFilename: previewAsset.filename,
          finalFilename: previewAsset.filename.replace(/-Preview\.html$/, '-Final.html'),
          writtenToDisk: Boolean(previewAsset.diskPath),
        },
        invoice,
        gmailSent,
        gmailMessageId,
        gmailError,
        telegramNotified,
      };
    }

    case 'pay_wait': {
      if (deal.status !== 'PAYMENT_PENDING_OWNER_CONFIRM') {
        return {
          ok: false,
          deal,
          action,
          message: `Deal ${deal.dealId} is in ${deal.status} (not awaiting payment confirmation).`,
        };
      }
      return {
        ok: true,
        deal,
        action,
        message: `Holding final delivery for ${deal.dealId} in PAYMENT_PENDING_OWNER_CONFIRM until payment arrives.`,
        ownerPrompt: `Still waiting on payment for ${deal.clientName} (${deal.dealId}). Final work remains locked.`,
        replyMarkup: buildPaymentConfirmKeyboard(deal.dealId),
      };
    }

    case 'pay_confirm': {
      // STRICT PAYMENT GATE: Never allow final delivery unless Owner explicitly confirms from PAYMENT_PENDING_OWNER_CONFIRM
      if (deal.status !== 'PAYMENT_PENDING_OWNER_CONFIRM') {
        await orchestrator.appendAudit({
          actorId: 'fin-cfo',
          eventType: 'SECURITY_DENY',
          targetId: deal.dealId,
          outcome: 'DENY',
          details: `SECURITY_DENY: Blocked premature final delivery on ${deal.dealId} from status ${deal.status}. Payment confirmation is only valid from PAYMENT_PENDING_OWNER_CONFIRM.`,
        });
        return {
          ok: false,
          deal,
          action,
          securityDenied: true,
          gmailSent: false,
          message: `SECURITY_DENY: Cannot deliver final work from ${deal.status}. Deal must be in PAYMENT_PENDING_OWNER_CONFIRM first.`,
        };
      }

      const payeeName = String(env.CORPOS_PAYEE_NAME || '').trim() || 'Praduman';
      const finalAsset = await loadOrGenerateDeliverableHtml(deal, 'final', {
        outputDir: options?.deliverablesDir,
        whatsappPhone: deal.clientBrief?.whatsapp_number ?? null,
      });
      const finalEmail = buildFinalDeliveryClientEmail({
        firstName: firstNameOf(deal.contactName),
        clientName: deal.clientName,
        niche: deal.niche,
        scopeSummary:
          deal.requirementsText ||
          `Custom responsive website with WhatsApp booking for ${deal.clientName}`,
        invoiceRef: deal.invoiceId || deal.dealId,
        amountInr: deal.amountInr,
        finalFilename: finalAsset.filename,
        payeeName,
      });

      let gmailSent = false;
      let gmailMessageId: string | null = null;
      let gmailError: string | null = null;
      if (shouldSendLiveGmail(env, options)) {
        const sendRes = await sendAuthorizedEmail(
          orchestrator,
          {
            to: deal.contactEmail,
            subject: finalEmail.subject,
            body: finalEmail.textBody,
            htmlBody: finalEmail.htmlBody,
            attachments: [
              {
                filename: finalAsset.filename,
                contentType: 'text/html; charset="UTF-8"',
                content: finalAsset.content,
              },
            ],
            actorId: 'eng-dev',
            ownerApproved: true,
            contactRecord: {
              email: deal.contactEmail,
              leadId: deal.leadId ?? undefined,
              consentGranted: true,
              optedOut: false,
            },
          },
          {
            env,
            fetchImpl: options?.fetchImpl,
            now: nowDate,
          },
        );
        if (!sendRes.ok) {
          return {
            ok: false,
            deal,
            action,
            gmailSent: false,
            gmailError: sendRes.reason || `Gmail final delivery email failed (${sendRes.status}).`,
            message: sendRes.reason || `Gmail final delivery email failed (${sendRes.status}).`,
          };
        }
        gmailSent = true;
        gmailMessageId = sendRes.messageId ?? null;
      }

      let paidInvoice: InvoiceRecord | null = null;
      if (deal.invoiceId) {
        const existingInv = orchestrator
          .getState()
          .invoices.find((i) => i.invoiceId === deal.invoiceId);
        if (existingInv) {
          paidInvoice = {
            ...existingInv,
            status: 'PAID',
          };
          await orchestrator.storage.upsertInvoice(paidInvoice);
        }
      }

      const delivered: AgencyDeal = {
        ...deal,
        status: 'DELIVERED_AND_PAID',
        paymentConfirmedAt: ts,
        deliveredAt: ts,
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(delivered);

      if (deal.leadId) {
        const lead = orchestrator.getState().crmLeads.find((l) => l.leadId === deal.leadId);
        if (lead) {
          await orchestrator.storage.upsertCrmLead({
            ...lead,
            stage: 'CLOSED',
            notes: `${lead.notes} | Paid & Delivered (${delivered.dealId}) at ${ts}.`,
            updatedAt: ts,
          });
        }
      }

      await recordDealEvent(
        orchestrator,
        delivered.dealId,
        'owner',
        'DELIVERED_PAID',
        {
          invoiceId: delivered.invoiceId,
          amountInr: delivered.amountInr,
          finalFilename: finalAsset.filename,
          gmailSent,
          gmailMessageId,
        },
        ts,
      );
      await orchestrator.appendAudit({
        actorId: 'owner',
        eventType: 'DEAL_DELIVERED_PAID',
        targetId: delivered.dealId,
        outcome: 'ALLOW',
        details: `Owner confirmed payment for ${delivered.clientName} (invoice ${delivered.invoiceId || 'n/a'} marked PAID, INR ${delivered.amountInr}, attachment=${finalAsset.filename}, gmailSent=${gmailSent}, messageId=${gmailMessageId ?? 'local'}). Final work delivered.`,
      });

      return {
        ok: true,
        deal: delivered,
        action,
        message: `Payment confirmed! Invoice ${delivered.invoiceId || 'n/a'} marked PAID and final website (${finalAsset.filename}) delivered (${delivered.dealId} -> DELIVERED_AND_PAID)${gmailSent ? ` via Gmail (${gmailMessageId})` : ''}.`,
        ephemeralClientMessage: finalEmail.textBody,
        ephemeralClientHtml: finalEmail.htmlBody,
        deliverableFiles: {
          previewPath: null,
          finalPath: finalAsset.diskPath,
          previewFilename: finalAsset.filename.replace(/-Final\.html$/, '-Preview.html'),
          finalFilename: finalAsset.filename,
          writtenToDisk: Boolean(finalAsset.diskPath),
        },
        invoice: paidInvoice,
        gmailSent,
        gmailMessageId,
        gmailError,
      };
    }

    case 'followup_approve': {
      if (deal.status !== 'OUTREACH_SENT') {
        return {
          ok: false,
          deal,
          action,
          message: `Cannot send cadence follow-up: deal ${deal.dealId} is in ${deal.status} (expected OUTREACH_SENT).`,
        };
      }
      if (deal.followupCount >= 2) {
        await orchestrator.appendAudit({
          actorId: 'sales-followup',
          eventType: 'SECURITY_DENY',
          targetId: deal.dealId,
          outcome: 'DENY',
          details: `Blocked followup_approve on ${deal.dealId}: max 3-touch cadence (2 follow-ups) already completed.`,
        });
        return {
          ok: false,
          deal,
          action,
          securityDenied: true,
          message: `Follow-up cadence complete (${deal.followupCount}/2 follow-ups already sent).`,
        };
      }

      const touchNumber: 2 | 3 = deal.followupCount === 0 ? 2 : 3;
      const touchDraft = draftFollowupTouchEmail(deal, touchNumber);

      let gmailSent = false;
      let gmailMessageId: string | null = null;
      let gmailThreadId: string | null = deal.gmailThreadId ?? null;
      let gmailError: string | null = null;

      if (shouldSendLiveGmail(env, options)) {
        const cleanBody = stripPlaceholderDemoUrls(touchDraft.body);
        const sendRes = await sendAuthorizedEmail(
          orchestrator,
          {
            to: deal.contactEmail,
            subject: touchDraft.subject,
            body: cleanBody,
            htmlBody: renderPlainCopyAsClientHtml(cleanBody),
            threadId: deal.gmailThreadId ?? undefined,
            actorId: 'sales-followup',
            ownerApproved: true,
            contactRecord: {
              email: deal.contactEmail,
              leadId: deal.leadId ?? undefined,
              consentGranted: true,
              optedOut: false,
            },
          },
          {
            env,
            fetchImpl: options?.fetchImpl,
            now: nowDate,
          },
        );
        if (!sendRes.ok) {
          return {
            ok: false,
            deal,
            action,
            gmailSent: false,
            gmailError: sendRes.reason || `Gmail follow-up send failed (${sendRes.status}).`,
            message: sendRes.reason || `Gmail follow-up send failed (${sendRes.status}).`,
          };
        }
        gmailSent = true;
        gmailMessageId = sendRes.messageId ?? null;
        gmailThreadId = sendRes.threadId ?? gmailThreadId;
      }

      const nextCount = deal.followupCount + 1;
      const updated: AgencyDeal = {
        ...deal,
        followupCount: nextCount,
        lastContactedAt: ts,
        snoozeUntil: null,
        gmailThreadId,
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(updated);

      await recordDealEvent(
        orchestrator,
        updated.dealId,
        'sales-followup',
        'FOLLOWUP_SENT',
        {
          touchNumber,
          followupCount: nextCount,
          subject: touchDraft.subject,
          gmailSent,
          gmailMessageId,
          threadId: gmailThreadId,
        },
        ts,
      );
      await orchestrator.appendAudit({
        actorId: 'sales-followup',
        eventType: 'DEAL_FOLLOWUP_SENT',
        targetId: updated.dealId,
        outcome: 'ALLOW',
        details: `Kabir sent Follow-Up Touch #${touchNumber} (followup_count=${nextCount}/2) to ${updated.clientName} (${updated.contactEmail}, gmailSent=${gmailSent}, messageId=${gmailMessageId ?? 'local'}, threadId=${gmailThreadId ?? 'none'}).`,
      });

      const ownerPrompt = [
        `Follow-Up #${touchNumber} Sent by Kabir (${updated.dealId})`,
        `Client: ${updated.clientName} <${updated.contactEmail}>`,
        `Touch: #${touchNumber} (${touchNumber === 2 ? 'Day-3 Short Bump' : 'Day-7 Polite Breakup'})`,
        `Gmail Sent: ${gmailSent ? `YES (${gmailMessageId ?? 'ok'})` : 'LOCAL'}`,
      ].join('\n');

      let telegramNotified = false;
      if (!options?.skipAutoTelegramNotify && hasTelegramOwnerConfig({ env, fetchImpl: options?.fetchImpl })) {
        const res = await dispatchOwnerTelegramCard(
          `Follow-Up #${touchNumber} Sent (${updated.clientName})`,
          ownerPrompt,
          { inline_keyboard: [[{ text: `✅ Follow-Up #${touchNumber} Sent`, callback_data: 'noop' }]] },
          { env, fetchImpl: options?.fetchImpl, orchestrator },
        );
        telegramNotified = res.sent;
      }

      return {
        ok: true,
        deal: updated,
        action,
        followupTouch: touchNumber,
        message: `Kabir sent Follow-Up #${touchNumber} (${nextCount}/2) to ${updated.clientName} (${updated.dealId})${gmailSent ? ` via Gmail (${gmailMessageId})` : ''}.`,
        ownerPrompt,
        ephemeralClientMessage: touchDraft.body,
        ephemeralClientHtml: renderPlainCopyAsClientHtml(touchDraft.body),
        gmailSent,
        gmailMessageId,
        gmailError,
        telegramNotified,
      };
    }

    case 'objection_send': {
      const draftBody = String(deal.objectionDraft || '').trim();
      if (!draftBody) {
        return {
          ok: false,
          deal,
          action,
          message: `No pending objection_draft found on deal ${deal.dealId}.`,
        };
      }

      const subject = deal.outreachSubject?.trim()
        ? deal.outreachSubject.toLowerCase().startsWith('re:')
          ? deal.outreachSubject
          : `Re: ${deal.outreachSubject}`
        : `Re: quick note for ${deal.clientName}`;

      let gmailSent = false;
      let gmailMessageId: string | null = null;
      let gmailThreadId: string | null = deal.gmailThreadId ?? null;
      let gmailError: string | null = null;

      if (shouldSendLiveGmail(env, options)) {
        const cleanBody = stripPlaceholderDemoUrls(draftBody);
        const sendRes = await sendAuthorizedEmail(
          orchestrator,
          {
            to: deal.contactEmail,
            subject,
            body: cleanBody,
            htmlBody: renderPlainCopyAsClientHtml(cleanBody),
            threadId: deal.gmailThreadId ?? undefined,
            actorId: 'sales-portfolio',
            ownerApproved: true,
            contactRecord: {
              email: deal.contactEmail,
              leadId: deal.leadId ?? undefined,
              consentGranted: true,
              optedOut: false,
            },
          },
          {
            env,
            fetchImpl: options?.fetchImpl,
            now: nowDate,
          },
        );
        if (!sendRes.ok) {
          return {
            ok: false,
            deal,
            action,
            gmailSent: false,
            gmailError: sendRes.reason || `Gmail objection reply send failed (${sendRes.status}).`,
            message: sendRes.reason || `Gmail objection reply send failed (${sendRes.status}).`,
          };
        }
        gmailSent = true;
        gmailMessageId = sendRes.messageId ?? null;
        gmailThreadId = sendRes.threadId ?? gmailThreadId;
      }

      const sentObjectionType = deal.objectionType ?? null;
      const updated: AgencyDeal = {
        ...deal,
        status: 'OUTREACH_SENT',
        lastContactedAt: ts,
        gmailThreadId,
        updatedAt: ts,
      };
      await orchestrator.storage.upsertAgencyDeal(updated);

      await recordDealEvent(
        orchestrator,
        updated.dealId,
        'sales-portfolio',
        'OBJECTION_REPLY_SENT',
        {
          objectionType: sentObjectionType,
          subject,
          gmailSent,
          gmailMessageId,
          threadId: gmailThreadId,
        },
        ts,
      );
      await orchestrator.appendAudit({
        actorId: 'sales-portfolio',
        eventType: 'DEAL_OBJECTION_SENT',
        targetId: updated.dealId,
        outcome: 'ALLOW',
        details: `Ananya sent approved ${sentObjectionType || 'OBJECTION'} reply to ${updated.clientName} (${updated.contactEmail}, gmailSent=${gmailSent}, messageId=${gmailMessageId ?? 'local'}).`,
      });

      const ownerPrompt = [
        `Objection Reply Sent by Ananya (${updated.dealId})`,
        `Client: ${updated.clientName} <${updated.contactEmail}>`,
        `Objection Type: ${sentObjectionType || 'OBJECTION'}`,
        `Gmail Sent: ${gmailSent ? `YES (${gmailMessageId ?? 'ok'})` : 'LOCAL'}`,
      ].join('\n');

      let telegramNotified = false;
      if (!options?.skipAutoTelegramNotify && hasTelegramOwnerConfig({ env, fetchImpl: options?.fetchImpl })) {
        const res = await dispatchOwnerTelegramCard(
          `Objection Reply Sent (${updated.clientName})`,
          ownerPrompt,
          { inline_keyboard: [[{ text: '✅ Objection Reply Sent', callback_data: 'noop' }]] },
          { env, fetchImpl: options?.fetchImpl, orchestrator },
        );
        telegramNotified = res.sent;
      }

      return {
        ok: true,
        deal: updated,
        action,
        objectionType: sentObjectionType,
        objectionDraft: draftBody,
        message: `Ananya sent approved ${sentObjectionType || 'objection'} reply to ${updated.clientName} (${updated.dealId})${gmailSent ? ` via Gmail (${gmailMessageId})` : ''}.`,
        ownerPrompt,
        ephemeralClientMessage: draftBody,
        ephemeralClientHtml: renderPlainCopyAsClientHtml(draftBody),
        gmailSent,
        gmailMessageId,
        gmailError,
        telegramNotified,
      };
    }

    default:
      return {
        ok: false,
        deal,
        action,
        message: `Unknown agency action: ${String(action)}`,
      };
  }
}

// ============================================================================
// 5. Kabir (sales-followup) — 3-Touch Follow-Up Cadence Engine
// ============================================================================

export function draftFollowupTouchEmail(
  deal: AgencyDeal,
  touchNumber: 2 | 3,
): { subject: string; body: string } {
  const firstName = firstNameOf(deal.contactName);
  const client = deal.clientName;
  const primaryHook =
    deal.auditJson?.primary_hook ||
    'mobile-ready site with 1-click WhatsApp booking';

  if (touchNumber === 2) {
    const subject = deal.outreachSubject?.trim()
      ? deal.outreachSubject.toLowerCase().startsWith('re:')
        ? deal.outreachSubject
        : `Re: ${deal.outreachSubject}`
      : normalizeSubjectLength(`quick follow up for ${client.split(/\s+/)[0]}`);
    const body = [
      `Hi ${firstName},`,
      '',
      `Just floating this to the top of your inbox — would love your thoughts on the quick preview idea for ${client} (${primaryHook}).`,
      '',
      'Best,',
      'Kabir',
    ].join('\n');
    return { subject, body };
  }

  const subject = normalizeSubjectLength(`closing the loop for ${client.split(/\s+/)[0]}`);
  const body = [
    `Hi ${firstName},`,
    '',
    `Closing the loop so I don't crowd your inbox. If you ever want a mobile-ready site with 1-click WhatsApp booking for ${client}, just reply anytime.`,
    '',
    'Warm regards,',
    'Kabir',
  ].join('\n');
  return { subject, body };
}

type AnalyticsDataSource =
  | CorpOSOrchestrator
  | PersistedCorpState
  | { getState: () => PersistedCorpState }
  | { prepare: (sql: string) => { all: (...args: unknown[]) => Array<Record<string, unknown>> } };

function extractDealsEventsInvoices(source: AnalyticsDataSource): {
  deals: AgencyDeal[];
  dealEvents: DealEvent[];
  invoices: InvoiceRecord[];
} {
  if (source && typeof (source as { getState?: unknown }).getState === 'function') {
    const state = (source as { getState: () => PersistedCorpState }).getState();
    return {
      deals: state.agencyDeals || [],
      dealEvents: state.dealEvents || [],
      invoices: state.invoices || [],
    };
  }
  if (source && typeof (source as { prepare?: unknown }).prepare === 'function') {
    const db = source as {
      prepare: (sql: string) => { all: (...args: unknown[]) => Array<Record<string, unknown>> };
    };
    const dealRows = db.prepare('SELECT * FROM agency_deals').all();
    const deals: AgencyDeal[] = dealRows.map((r) => {
      let auditJson: StructuredWebsiteAudit | null = null;
      try {
        const obj = JSON.parse(String(r.audit_json || '{}'));
        if (obj && typeof obj === 'object' && Object.keys(obj).length > 0) {
          auditJson = obj as StructuredWebsiteAudit;
        }
      } catch {
        auditJson = null;
      }
      return {
        dealId: String(r.deal_id),
        leadId: r.lead_id ? String(r.lead_id) : null,
        clientName: String(r.client_name),
        contactName: String(r.contact_name),
        contactEmail: String(r.contact_email),
        niche: String(r.niche),
        status: String(r.status) as AgencyDealStatus,
        optedOut: Boolean(r.opted_out),
        requirementsText: String(r.requirements_text || ''),
        outreachSubject: String(r.outreach_subject || ''),
        outreachBody: String(r.outreach_body || ''),
        followupCount: Number(r.followup_count ?? 0),
        maxFollowups: Number(r.max_followups ?? 2),
        nextFollowupAt: r.next_followup_at ? String(r.next_followup_at) : null,
        attachedSampleId: r.attached_sample_id ? String(r.attached_sample_id) : null,
        deliverablePreview: String(r.deliverable_preview || ''),
        deliverableSha256: r.deliverable_sha256 ? String(r.deliverable_sha256) : null,
        invoiceId: r.invoice_id ? String(r.invoice_id) : null,
        amountInr: Number(r.amount_inr ?? 0),
        paymentConfirmedAt: r.payment_confirmed_at ? String(r.payment_confirmed_at) : null,
        deliveredAt: r.delivered_at ? String(r.delivered_at) : null,
        onboardingStatus: (r.onboarding_status ? String(r.onboarding_status) : 'NONE') as OnboardingStatus,
        revisionCount: Number(r.revision_count ?? 0),
        leadScore: Number(r.lead_score ?? 0),
        auditJson,
        lastContactedAt: r.last_contacted_at ? String(r.last_contacted_at) : null,
        snoozeUntil: r.snooze_until ? String(r.snooze_until) : null,
        objectionType: r.objection_type ? (String(r.objection_type) as ObjectionIntent) : null,
        objectionDraft: r.objection_draft ? String(r.objection_draft) : null,
        gmailThreadId: r.gmail_thread_id ? String(r.gmail_thread_id) : null,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      };
    });
    const eventRows = db.prepare('SELECT * FROM deal_events').all();
    const dealEvents: DealEvent[] = eventRows.map((r) => ({
      id: String(r.id),
      dealId: String(r.deal_id),
      agentId: String(r.agent_id),
      eventType: String(r.event_type),
      payload: (() => {
        try {
          return JSON.parse(String(r.payload_json || '{}'));
        } catch {
          return {};
        }
      })(),
      createdAt: String(r.created_at),
    }));
    const invRows = db.prepare('SELECT * FROM invoices').all();
    const invoices: InvoiceRecord[] = invRows.map((r) => ({
      invoiceId: String(r.invoice_id),
      leadId: r.lead_id ? String(r.lead_id) : null,
      clientName: String(r.client_name),
      amountInr: Number(r.amount_inr ?? 0),
      currency: String(r.currency || 'INR'),
      lineItems: [],
      status: String(r.status) as InvoiceRecord['status'],
      dueDate: String(r.due_date || ''),
      createdAt: String(r.created_at || ''),
    }));
    return { deals, dealEvents, invoices };
  }
  const state = source as PersistedCorpState;
  return {
    deals: state.agencyDeals || [],
    dealEvents: state.dealEvents || [],
    invoices: state.invoices || [],
  };
}

/**
 * Kabir (sales-followup) 3-Touch Follow-Up Cadence eligibility evaluator.
 * Eligible when:
 * - status === 'OUTREACH_SENT'
 * - followupCount < 2 (Day 0 initial + Day 3 Touch 2 + Day 7 Touch 3)
 * - NOT opted out (HARD_OPT_OUT / optedOut strictly excluded)
 * - snoozeUntil is null or <= now
 * - elapsed time since lastContactedAt (or updatedAt) >= 3 days for Touch 2, >= 4 days for Touch 3
 */
export function getFollowupsDue(
  source: AnalyticsDataSource,
  now: Date = new Date(),
): FollowupDueItem[] {
  const { deals } = extractDealsEventsInvoices(source);
  const nowMs = now.getTime();
  const due: FollowupDueItem[] = [];

  for (const deal of deals) {
    if (deal.optedOut || deal.status === 'HARD_OPT_OUT') continue;
    if (deal.status !== 'OUTREACH_SENT') continue;
    if (deal.followupCount >= 2) continue;

    if (deal.snoozeUntil) {
      const snoozeMs = new Date(deal.snoozeUntil).getTime();
      if (Number.isFinite(snoozeMs) && snoozeMs > nowMs) {
        continue;
      }
    }

    const refIso = deal.lastContactedAt || deal.updatedAt || deal.createdAt;
    const refMs = new Date(refIso).getTime();
    if (!Number.isFinite(refMs)) continue;

    const elapsedMs = nowMs - refMs;
    const requiredDays = deal.followupCount === 0 ? 3 : 4;
    if (elapsedMs < requiredDays * MS_PER_DAY) continue;

    const touchNumber: 2 | 3 = deal.followupCount === 0 ? 2 : 3;
    const draft = draftFollowupTouchEmail(deal, touchNumber);
    due.push({
      deal,
      touchNumber,
      daysSinceLastContact: Math.floor(elapsedMs / MS_PER_DAY),
      draftSubject: draft.subject,
      draftBody: draft.body,
      replyMarkup: buildFollowupApprovalKeyboard(deal.dealId, touchNumber),
    });
  }

  return due;
}

export async function dispatchFollowupsDueAlerts(
  orchestrator: CorpOSOrchestrator,
  options?: AgencyPipelineEnvOptions,
): Promise<{ due: FollowupDueItem[]; telegramSentCount: number }> {
  const nowDate = options?.now ?? new Date();
  const env = readEnv(options);
  const due = getFollowupsDue(orchestrator, nowDate);
  let telegramSentCount = 0;

  for (const item of due) {
    const prompt = [
      `Follow-Up #${item.touchNumber} Due (${item.deal.dealId})`,
      `Client: ${item.deal.clientName} (${item.deal.contactName} <${item.deal.contactEmail}>)`,
      `Days Since Last Contact: ${item.daysSinceLastContact}d | Touch: #${item.touchNumber}/3`,
      `Subject: ${item.draftSubject}`,
      '',
      item.draftBody,
      '',
      `Tap [📨 Approve Follow-Up #${item.touchNumber}] to send via Gmail.`,
    ].join('\n');

    const sent = await maybeNotifyOwnerTelegram(
      orchestrator,
      `Follow-Up #${item.touchNumber} Due (${item.deal.clientName})`,
      prompt,
      item.replyMarkup,
      env,
      options,
    );
    if (sent) telegramSentCount += 1;
  }

  return { due, telegramSentCount };
}

// ============================================================================
// 6. Rajesh (revops / sales-director) — Revenue & Conversion Intelligence
// ============================================================================

const INTERESTED_OR_LATER_STATUSES: ReadonlySet<AgencyDealStatus> = new Set([
  'INTERESTED_PENDING_BUILD',
  'WORK_IN_PROGRESS',
  'WORK_READY_PENDING_OWNER',
  'PAYMENT_PENDING_OWNER_CONFIRM',
  'DELIVERED_AND_PAID',
  'REVISION_FEEDBACK_NEEDED',
  'REVISION_PENDING_REBUILD',
]);

const REPLIED_STATUSES: ReadonlySet<AgencyDealStatus> = new Set([
  'HARD_OPT_OUT',
  'SOFT_OBJECTION_FOLLOWUP',
  'FOLLOW_UP_LATER',
  'INTERESTED_PENDING_BUILD',
  'WORK_IN_PROGRESS',
  'WORK_READY_PENDING_OWNER',
  'PAYMENT_PENDING_OWNER_CONFIRM',
  'DELIVERED_AND_PAID',
  'REVISION_FEEDBACK_NEEDED',
  'REVISION_PENDING_REBUILD',
]);

export function getPipelineAnalytics(
  source: AnalyticsDataSource,
  now: Date = new Date(),
): PipelineAnalyticsReport {
  const { deals, dealEvents, invoices } = extractDealsEventsInvoices(source);
  const nowMs = now.getTime();

  const eventsByDeal = new Map<string, Set<string>>();
  let followupEventsCount = 0;
  let objectionSentEventsCount = 0;
  let revisionBuiltEventsCount = 0;

  for (const ev of dealEvents) {
    let set = eventsByDeal.get(ev.dealId);
    if (!set) {
      set = new Set<string>();
      eventsByDeal.set(ev.dealId, set);
    }
    set.add(ev.eventType);
    if (ev.eventType === 'FOLLOWUP_SENT') followupEventsCount += 1;
    if (ev.eventType === 'OBJECTION_REPLY_SENT') objectionSentEventsCount += 1;
    if (ev.eventType === 'REVISION_BUILT') revisionBuiltEventsCount += 1;
  }

  const total_leads = deals.length;
  let outreach_sent = 0;
  let interested_count = 0;
  let replied_count = 0;
  let snoozed_count = 0;
  let opt_out_count = 0;
  let active_pipeline_inr = 0;
  let dealFollowupSum = 0;
  let dealRevisionSum = 0;

  const nicheWins = new Map<string, { conversions: number; revenueInr: number }>();

  for (const deal of deals) {
    const evTypes = eventsByDeal.get(deal.dealId) ?? new Set<string>();
    dealFollowupSum += Math.max(0, Number(deal.followupCount ?? 0));
    dealRevisionSum += Math.max(0, Number(deal.revisionCount ?? 0));

    const hadOutreach =
      evTypes.has('OUTREACH_SENT') ||
      (deal.status !== 'LEAD_PENDING_OWNER' && deal.status !== 'REJECTED_BY_OWNER');
    if (hadOutreach) outreach_sent += 1;

    const isInterested =
      INTERESTED_OR_LATER_STATUSES.has(deal.status) || evTypes.has('INTERESTED');
    if (isInterested) interested_count += 1;

    const hasReplied =
      REPLIED_STATUSES.has(deal.status) ||
      Boolean(deal.objectionType) ||
      Boolean(deal.snoozeUntil) ||
      evTypes.has('INTERESTED') ||
      evTypes.has('OBJECTION_DETECTED') ||
      evTypes.has('DEAL_SNOOZED') ||
      evTypes.has('HARD_OPT_OUT');
    if (hasReplied && hadOutreach) replied_count += 1;

    const isOptOut = Boolean(deal.optedOut || deal.status === 'HARD_OPT_OUT');
    if (isOptOut) opt_out_count += 1;

    const isSnoozed =
      !isOptOut &&
      deal.status !== 'DELIVERED_AND_PAID' &&
      deal.status !== 'REJECTED_BY_OWNER' &&
      ((deal.snoozeUntil !== null &&
        deal.snoozeUntil !== undefined &&
        new Date(deal.snoozeUntil).getTime() > nowMs) ||
        deal.status === 'FOLLOW_UP_LATER');
    if (isSnoozed) snoozed_count += 1;

    if (
      !isOptOut &&
      deal.status !== 'DELIVERED_AND_PAID' &&
      deal.status !== 'REJECTED_BY_OWNER'
    ) {
      active_pipeline_inr += Math.max(0, Number(deal.amountInr ?? 0));
    }

    if (isInterested || deal.status === 'DELIVERED_AND_PAID') {
      const key = String(deal.niche || 'general').trim() || 'general';
      const entry = nicheWins.get(key) ?? { conversions: 0, revenueInr: 0 };
      entry.conversions += 1;
      entry.revenueInr += Math.max(0, Number(deal.amountInr ?? 0));
      nicheWins.set(key, entry);
    }
  }

  // Collected revenue: PAID invoices + any DELIVERED_AND_PAID deals without a PAID invoice
  const paidInvoiceIds = new Set<string>();
  let collected_revenue_inr = 0;
  for (const inv of invoices) {
    if (inv.status === 'PAID') {
      collected_revenue_inr += Math.max(0, Number(inv.amountInr ?? 0));
      paidInvoiceIds.add(inv.invoiceId);
    }
  }
  for (const deal of deals) {
    if (
      deal.status === 'DELIVERED_AND_PAID' &&
      (!deal.invoiceId || !paidInvoiceIds.has(deal.invoiceId))
    ) {
      collected_revenue_inr += Math.max(0, Number(deal.amountInr ?? 0));
    }
  }

  let top_niche = 'none';
  let bestConv = -1;
  let bestRev = -1;
  for (const [niche, stats] of nicheWins.entries()) {
    if (
      stats.conversions > bestConv ||
      (stats.conversions === bestConv && stats.revenueInr > bestRev)
    ) {
      bestConv = stats.conversions;
      bestRev = stats.revenueInr;
      top_niche = niche;
    }
  }

  const reply_rate_pct =
    outreach_sent > 0
      ? Math.round((replied_count / outreach_sent) * 1000) / 10
      : 0;

  return {
    generated_at: now.toISOString() || nowIso(),
    total_leads,
    outreach_sent,
    interested_count,
    reply_rate_pct,
    followups_sent: Math.max(followupEventsCount, dealFollowupSum),
    objections_handled: objectionSentEventsCount,
    snoozed_count,
    opt_out_count,
    revisions_completed:
      revisionBuiltEventsCount > 0 ? revisionBuiltEventsCount : dealRevisionSum,
    active_pipeline_inr,
    collected_revenue_inr,
    top_niche,
  };
}

export function formatPipelineAnalyticsSummary(
  report: PipelineAnalyticsReport,
): string {
  return [
    `CorpOS Agency Revenue & Conversion Intelligence (Rajesh)`,
    `Leads: ${report.total_leads} | Outreach Sent: ${report.outreach_sent} | Interested: ${report.interested_count} | Reply Rate: ${report.reply_rate_pct}%`,
    `Follow-Ups Sent: ${report.followups_sent} | Objections Handled: ${report.objections_handled} | Snoozed: ${report.snoozed_count} | Opt-Outs: ${report.opt_out_count}`,
    `Revisions Completed: ${report.revisions_completed} | Top Niche: ${report.top_niche}`,
    `Active Pipeline: ₹${report.active_pipeline_inr.toLocaleString('en-IN')} | Collected Revenue: ₹${report.collected_revenue_inr.toLocaleString('en-IN')}`,
  ].join('\n');
}
