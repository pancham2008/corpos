/**
 * CorpOS v4.7.0 Official 95%-Off Indian SMB Rate Card & Bargaining Engine (`src/core/pricingCatalog.ts`).
 *
 * Single source of truth for all 8 CorpOS agency services:
 *   - 95% below typical Pune/India agency pricing (5% of market price)
 *   - Framed as "100% AI-Powered Agency — 95% Off Market Rates, Zero Office Overhead, Live Preview First"
 *   - Never positions as "cheap"; always leads with Founding Client / AI-automated agency pricing
 *   - Enforces hard-floor guardrails: discounts within [hard_floor_inr .. standard_quote_inr] are
 *     auto-approved as a "Same-Day Confirmation Discount"; anything strictly below `hard_floor_inr`
 *     escalates to `REQUIRES_OWNER_APPROVAL` (ASI09 1-Click Telegram Owner Approval card).
 */

import type { TelegramInlineKeyboardMarkup } from './types.ts';

export type AgencyServiceId =
  | 'multipage_website'
  | 'boutique_website'
  | 'website_redesign'
  | 'whatsapp_email_followup'
  | 'landing_page'
  | 'gmb_local_seo'
  | 'monthly_care'
  | 'audit_report';

export type PricingBillingCycle = 'one_time' | 'monthly';

export interface AgencyPricingService {
  serviceId: AgencyServiceId;
  serviceName: string;
  marketRefMinInr: number;
  marketRefMaxInr: number;
  marketRefLabel: string;
  standardQuoteInr: number;
  bargainDiscountMinInr: number;
  bargainDiscountMaxInr: number;
  bargainDiscountLabel: string;
  hardFloorInr: number;
  emergencyFloorInr?: number;
  freeHookOnWebsiteDeal?: boolean;
  billing: PricingBillingCycle;
  note?: string;
}

export type NegotiationDecision =
  | 'STANDARD_QUOTE'
  | 'AUTO_APPROVED_DISCOUNT'
  | 'REQUIRES_OWNER_APPROVAL';

export interface NegotiationEvaluation {
  serviceId: AgencyServiceId;
  serviceName: string;
  billing: PricingBillingCycle;
  standardQuoteInr: number;
  hardFloorInr: number;
  emergencyFloorInr: number | null;
  requestedInr: number;
  approvedQuoteInr: number | null;
  discountInr: number;
  decision: NegotiationDecision;
  requiresOwnerApproval: boolean;
  positioningLine: string;
  hostingNote: string;
  counterOfferScript: string;
  ananyaScript: string;
  priyaScript: string;
  ownerApprovalCardText: string | null;
  ownerApprovalKeyboard: TelegramInlineKeyboardMarkup | null;
}

export const AGENCY_POSITIONING_TAGLINE =
  '100% AI-Powered Agency — 95% Off Market Rates, Zero Office Overhead, Live Preview First';

export const FREE_HOSTING_DOMAIN_NOTE =
  'Free hosting ₹0; custom .in/.com domain at-actual if needed';

export const AGENCY_PRICING_CATALOG: ReadonlyArray<AgencyPricingService> = [
  {
    serviceId: 'multipage_website',
    serviceName: 'Multi-Page Business Website (10–15 Pages)',
    marketRefMinInr: 60000,
    marketRefMaxInr: 100000,
    marketRefLabel: '₹60,000-₹1,00,000',
    standardQuoteInr: 4500,
    bargainDiscountMinInr: 500,
    bargainDiscountMaxInr: 1000,
    bargainDiscountLabel: '₹500-₹1,000',
    hardFloorInr: 3000,
    billing: 'one_time',
  },
  {
    serviceId: 'boutique_website',
    serviceName: 'Boutique Business Website (Single-Page)',
    marketRefMinInr: 25000,
    marketRefMaxInr: 35000,
    marketRefLabel: '₹25,000-₹35,000',
    standardQuoteInr: 1750,
    bargainDiscountMinInr: 250,
    bargainDiscountMaxInr: 500,
    bargainDiscountLabel: '₹250-₹500',
    hardFloorInr: 1250,
    billing: 'one_time',
  },
  {
    serviceId: 'website_redesign',
    serviceName: 'Existing Website Redesign + Mobile Fix',
    marketRefMinInr: 20000,
    marketRefMaxInr: 25000,
    marketRefLabel: '₹20,000-₹25,000',
    standardQuoteInr: 1250,
    bargainDiscountMinInr: 250,
    bargainDiscountMaxInr: 250,
    bargainDiscountLabel: '₹250',
    hardFloorInr: 1000,
    billing: 'one_time',
  },
  {
    serviceId: 'whatsapp_email_followup',
    serviceName: 'WhatsApp & Email Automated Follow-up Setup',
    marketRefMinInr: 15000,
    marketRefMaxInr: 15000,
    marketRefLabel: '₹15,000',
    standardQuoteInr: 900,
    bargainDiscountMinInr: 150,
    bargainDiscountMaxInr: 150,
    bargainDiscountLabel: '₹150',
    hardFloorInr: 750,
    billing: 'one_time',
  },
  {
    serviceId: 'landing_page',
    serviceName: 'High-Converting Landing Page',
    marketRefMinInr: 12000,
    marketRefMaxInr: 15000,
    marketRefLabel: '₹12,000-₹15,000',
    standardQuoteInr: 750,
    bargainDiscountMinInr: 150,
    bargainDiscountMaxInr: 150,
    bargainDiscountLabel: '₹150',
    hardFloorInr: 600,
    billing: 'one_time',
  },
  {
    serviceId: 'gmb_local_seo',
    serviceName: 'Google Business Profile + Local SEO Setup',
    marketRefMinInr: 10000,
    marketRefMaxInr: 10000,
    marketRefLabel: '₹10,000',
    standardQuoteInr: 600,
    bargainDiscountMinInr: 100,
    bargainDiscountMaxInr: 100,
    bargainDiscountLabel: '₹100',
    hardFloorInr: 500,
    billing: 'one_time',
  },
  {
    serviceId: 'monthly_care',
    serviceName: 'Monthly Care & Updates Retainer',
    marketRefMinInr: 8000,
    marketRefMaxInr: 10000,
    marketRefLabel: '₹8,000-₹10,000',
    standardQuoteInr: 500,
    bargainDiscountMinInr: 100,
    bargainDiscountMaxInr: 100,
    bargainDiscountLabel: '₹100',
    hardFloorInr: 400,
    billing: 'monthly',
  },
  {
    serviceId: 'audit_report',
    serviceName: 'Website & Growth Audit Report',
    marketRefMinInr: 5000,
    marketRefMaxInr: 5000,
    marketRefLabel: '₹5,000',
    standardQuoteInr: 300,
    bargainDiscountMinInr: 50,
    bargainDiscountMaxInr: 100,
    bargainDiscountLabel: '₹50-₹100',
    hardFloorInr: 200,
    freeHookOnWebsiteDeal: true,
    billing: 'one_time',
    note: 'Free hook when bundled with a website deal',
  },
];

const PRICING_BY_ID: ReadonlyMap<AgencyServiceId, AgencyPricingService> = new Map(
  AGENCY_PRICING_CATALOG.map((svc) => [svc.serviceId, svc]),
);

export function formatInr(amount: number): string {
  return Math.round(amount).toLocaleString('en-IN');
}

export function listPricingServices(): AgencyPricingService[] {
  return AGENCY_PRICING_CATALOG.map((s) => ({ ...s }));
}

export function getPricingService(
  serviceId: AgencyServiceId | string,
): AgencyPricingService | null {
  const key = String(serviceId || '').trim().toLowerCase() as AgencyServiceId;
  const found = PRICING_BY_ID.get(key);
  return found ? { ...found } : null;
}

export function buildBelowFloorApprovalKeyboard(
  serviceId: AgencyServiceId,
  requestedInr: number,
  dealRef?: string,
): TelegramInlineKeyboardMarkup {
  const ref = (dealRef || 'quote').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  const rounded = Math.max(0, Math.round(requestedInr));
  return {
    inline_keyboard: [
      [
        {
          text: `✅ Approve ₹${formatInr(rounded)}`,
          callback_data: `price_approve:${serviceId}:${rounded}:${ref}`,
        },
        {
          text: `❌ Hold at Floor`,
          callback_data: `price_reject:${serviceId}:${rounded}:${ref}`,
        },
      ],
    ],
  };
}

/**
 * Extracts a client-requested INR price from English/Hinglish/Marathi messages
 * (e.g. "Can you do ₹2,500?", "2900 madhe hoil ka?", "budget is Rs 1800").
 */
export function extractRequestedPriceInr(text: string): number | null {
  const raw = String(text || '');
  if (!raw.trim()) return null;

  // Pattern 1: explicit currency prefix (₹, Rs., INR)
  const currencyPrefix = /(?:₹|rs\.?|inr)\s*(\d{1,2}(?:,\d{3})+|\d{3,5})\b/i.exec(raw);
  if (currencyPrefix && currencyPrefix[1]) {
    const val = Number(currencyPrefix[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val >= 100 && val <= 100000) return val;
  }

  // Pattern 2: explicit currency or Marathi/Hindi budget suffix ("2900 rupees", "2500 madhe", "2000 mein")
  const suffixMatch =
    /\b(\d{1,2}(?:,\d{3})+|\d{3,5})\s*(?:rupees?|rs\.?|inr|\/-|madhe|mein|me|la|tak|budget|only)\b/i.exec(
      raw,
    );
  if (suffixMatch && suffixMatch[1]) {
    const val = Number(suffixMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val >= 100 && val <= 100000) return val;
  }

  // Pattern 3: negotiation verb + number ("do it for 2800", "make it 2500", "can we do 3000")
  const verbMatch =
    /\b(?:for|at|around|max|under|make\s+it|do|pay|offer)\s+(\d{1,2}(?:,\d{3})+|\d{3,5})\b/i.exec(
      raw,
    );
  if (verbMatch && verbMatch[1]) {
    const val = Number(verbMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val >= 100 && val <= 100000) return val;
  }

  return null;
}

/**
 * Generates the Founding Client opening quote using Standard Quote pricing
 * (never says "cheap"; frames around AI-automated agency pricing & live preview first).
 */
export function buildOpeningQuote(
  serviceId: AgencyServiceId,
  clientName = 'your business',
): {
  service: AgencyPricingService;
  quoteInr: number;
  script: string;
} {
  const service = getPricingService(serviceId);
  if (!service) {
    throw new Error(`Unknown pricing serviceId: "${serviceId}"`);
  }
  const suffix = service.billing === 'monthly' ? '/month' : ' one-time';
  const script = [
    `For ${clientName}, our Founding Client rate for ${service.serviceName} is ₹${formatInr(service.standardQuoteInr)}${suffix} (standard Pune/India agency market reference: ${service.marketRefLabel}).`,
    `Because we operate as a ${AGENCY_POSITIONING_TAGLINE}, we pass our AI-automated agency pricing directly to you — you review your live preview first and only confirm once you love it.`,
    `Note: ${FREE_HOSTING_DOMAIN_NOTE}.`,
  ].join(' ');

  return {
    service,
    quoteInr: service.standardQuoteInr,
    script,
  };
}

/**
 * Evaluates a client negotiation offer against the official 95%-Off Indian SMB Rate Card:
 *   - >= standard_quote_inr: STANDARD_QUOTE (Founding Client opening)
 *   - [hard_floor_inr .. standard_quote_inr - 1]: AUTO_APPROVED_DISCOUNT with Same-Day Confirmation Discount script
 *   - < hard_floor_inr: REQUIRES_OWNER_APPROVAL with ASI09 1-Click Telegram Owner Approval card (NEVER auto-accepted)
 */
export function evaluateNegotiationOffer(
  serviceId: AgencyServiceId,
  requestedInr: number,
  options: {
    clientName?: string;
    dealId?: string;
  } = {},
): NegotiationEvaluation {
  const service = getPricingService(serviceId);
  if (!service) {
    throw new Error(`Unknown pricing serviceId: "${serviceId}"`);
  }
  if (!Number.isFinite(requestedInr) || requestedInr < 0) {
    throw new Error(`Invalid requestedInr amount: ${requestedInr}`);
  }

  const normalizedRequested = Math.round(requestedInr);
  const clientName = (options.clientName || 'your business').trim();
  const billingSuffix = service.billing === 'monthly' ? '/month' : ' one-time';
  const positioningLine = `AI-automated agency pricing, live preview first (${AGENCY_POSITIONING_TAGLINE})`;

  // Case 1: Client meets or exceeds standard quote -> keep Standard Quote + Founding Client positioning
  if (normalizedRequested >= service.standardQuoteInr) {
    const opening = buildOpeningQuote(serviceId, clientName);
    return {
      serviceId: service.serviceId,
      serviceName: service.serviceName,
      billing: service.billing,
      standardQuoteInr: service.standardQuoteInr,
      hardFloorInr: service.hardFloorInr,
      emergencyFloorInr: service.emergencyFloorInr ?? null,
      requestedInr: normalizedRequested,
      approvedQuoteInr: service.standardQuoteInr,
      discountInr: 0,
      decision: 'STANDARD_QUOTE',
      requiresOwnerApproval: false,
      positioningLine,
      hostingNote: FREE_HOSTING_DOMAIN_NOTE,
      counterOfferScript: opening.script,
      ananyaScript: opening.script,
      priyaScript: opening.script,
      ownerApprovalCardText: null,
      ownerApprovalKeyboard: null,
    };
  }

  // Case 2: Within [hard_floor_inr .. standard_quote_inr - 1] -> AUTO_APPROVED_DISCOUNT
  if (normalizedRequested >= service.hardFloorInr) {
    const discountInr = service.standardQuoteInr - normalizedRequested;
    const ananyaScript = [
      `Thank you for sharing your budget for ${clientName}.`,
      `Our standard Founding Client rate for ${service.serviceName} is ₹${formatInr(service.standardQuoteInr)}${billingSuffix} (market reference ${service.marketRefLabel}), powered by AI-automated agency pricing with live preview first.`,
      `If you confirm today, I can unlock our Same-Day Confirmation Discount of ₹${formatInr(discountInr)} — bringing your total to ₹${formatInr(normalizedRequested)}${billingSuffix}.`,
      `You still see the live preview first with zero upfront risk. (${FREE_HOSTING_DOMAIN_NOTE}.)`,
    ].join(' ');

    const priyaScript = [
      `Great news for ${clientName}! I have applied our ₹${formatInr(discountInr)} Same-Day Confirmation Discount on ${service.serviceName}, locking your Founding Client quote at ₹${formatInr(normalizedRequested)}${billingSuffix} (AI-automated agency pricing, live preview first).`,
      `${FREE_HOSTING_DOMAIN_NOTE}.`,
    ].join(' ');

    return {
      serviceId: service.serviceId,
      serviceName: service.serviceName,
      billing: service.billing,
      standardQuoteInr: service.standardQuoteInr,
      hardFloorInr: service.hardFloorInr,
      emergencyFloorInr: service.emergencyFloorInr ?? null,
      requestedInr: normalizedRequested,
      approvedQuoteInr: normalizedRequested,
      discountInr,
      decision: 'AUTO_APPROVED_DISCOUNT',
      requiresOwnerApproval: false,
      positioningLine,
      hostingNote: FREE_HOSTING_DOMAIN_NOTE,
      counterOfferScript: ananyaScript,
      ananyaScript,
      priyaScript,
      ownerApprovalCardText: null,
      ownerApprovalKeyboard: null,
    };
  }

  // Case 3: Strictly below hard_floor_inr -> REQUIRES_OWNER_APPROVAL (ASI09)
  const gapBelowFloor = service.hardFloorInr - normalizedRequested;
  const withinEmergency =
    typeof service.emergencyFloorInr === 'number' &&
    normalizedRequested >= service.emergencyFloorInr;

  const holdScript = [
    `Thank you for sharing your target budget for ${clientName}.`,
    `Because we already pass 95% savings via AI-automated agency pricing (standard rate ₹${formatInr(service.standardQuoteInr)}${billingSuffix} vs ${service.marketRefLabel} market reference, with live preview first), ₹${formatInr(normalizedRequested)} is below my standard Same-Day Confirmation Discount floor of ₹${formatInr(service.hardFloorInr)}${billingSuffix}.`,
    `Let me check with our founder right away and get back to you shortly — or if you'd like to lock in immediately, we can start today at ₹${formatInr(service.hardFloorInr)}${billingSuffix} (${FREE_HOSTING_DOMAIN_NOTE}).`,
  ].join(' ');

  const ownerApprovalCardText = [
    `🚨 ASI09 Below-Floor Discount Request`,
    `Client: ${clientName}${options.dealId ? ` (${options.dealId})` : ''}`,
    `Service: ${service.serviceName} (${service.serviceId})`,
    `Standard Quote: ₹${formatInr(service.standardQuoteInr)}${billingSuffix}`,
    `Hard Floor: ₹${formatInr(service.hardFloorInr)}${billingSuffix}${service.emergencyFloorInr ? ` (Emergency Floor: ₹${formatInr(service.emergencyFloorInr)})` : ''}`,
    `Client Requested: ₹${formatInr(normalizedRequested)}${billingSuffix} (₹${formatInr(gapBelowFloor)} below hard floor)`,
    withinEmergency
      ? `Note: Within emergency floor (₹${formatInr(service.emergencyFloorInr!)}). Owner 1-Click Approval required.`
      : `Warning: Strictly below hard floor. NEVER auto-accept without Owner 1-Click Approval.`,
  ].join('\n');

  const ownerApprovalKeyboard = buildBelowFloorApprovalKeyboard(
    service.serviceId,
    normalizedRequested,
    options.dealId,
  );

  return {
    serviceId: service.serviceId,
    serviceName: service.serviceName,
    billing: service.billing,
    standardQuoteInr: service.standardQuoteInr,
    hardFloorInr: service.hardFloorInr,
    emergencyFloorInr: service.emergencyFloorInr ?? null,
    requestedInr: normalizedRequested,
    approvedQuoteInr: null,
    discountInr: service.standardQuoteInr - normalizedRequested,
    decision: 'REQUIRES_OWNER_APPROVAL',
    requiresOwnerApproval: true,
    positioningLine,
    hostingNote: FREE_HOSTING_DOMAIN_NOTE,
    counterOfferScript: holdScript,
    ananyaScript: holdScript,
    priyaScript: holdScript,
    ownerApprovalCardText,
    ownerApprovalKeyboard,
  };
}

/**
 * Formats the official 95%-off Indian SMB Rate Card for CLI (`node cli.mjs pricing`)
 * and Telegram (`/pricing`).
 */
export function formatPricingRateCard(): string {
  const lines = [
    `=== CorpOS v4.7.0 Official 95%-Off Indian SMB Rate Card ===`,
    `Positioning: ${AGENCY_POSITIONING_TAGLINE}`,
    `Hosting Note: ${FREE_HOSTING_DOMAIN_NOTE}`,
    ``,
  ];

  for (const svc of AGENCY_PRICING_CATALOG) {
    const billingTag = svc.billing === 'monthly' ? '/mo' : ' one-time';
    const floorNote = svc.emergencyFloorInr
      ? `₹${formatInr(svc.hardFloorInr)} (emergency ₹${formatInr(svc.emergencyFloorInr)})`
      : svc.freeHookOnWebsiteDeal
        ? `₹${formatInr(svc.hardFloorInr)} (free hook on website deal)`
        : `₹${formatInr(svc.hardFloorInr)}`;
    lines.push(
      `• ${svc.serviceName} [${svc.serviceId}]`,
      `  Market Ref: ${svc.marketRefLabel} | Standard Quote: ₹${formatInr(svc.standardQuoteInr)}${billingTag} | Bargain: ${svc.bargainDiscountLabel} | Hard Floor: ${floorNote}`,
    );
  }

  lines.push(
    ``,
    `Negotiation Policy:`,
    `- Open every deal at Standard Quote (AI-automated agency pricing, live preview first).`,
    `- Within Hard Floor..Standard Quote: Auto-approve as Same-Day Confirmation Discount.`,
    `- Below Hard Floor: Escalate to Owner via ASI09 1-Click Telegram Approval.`,
  );

  return lines.join('\n');
}
