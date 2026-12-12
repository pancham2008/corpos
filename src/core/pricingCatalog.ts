/**
 * CorpOS v4.11.0 Official Local Impulse-Buy Rate Card & Bargaining Engine (`src/core/pricingCatalog.ts`).
 *
 * Single source of truth for all 13 CorpOS agency services:
 *   - Ultra-low Impulse-Buy Managed Live Setup Pricing (₹149–₹1,499) + Managed Monthly Care (₹199–₹399/mo — just ₹10/day!)
 *   - One-Time Self-Hosted HTML File Handoff (No Monthly Care) priced higher (₹699–₹2,499) while still ultra-affordable
 *   - Framed as "100% AI-Powered Agency — Local Impulse-Buy Setup, Zero Office Overhead, Live Preview First"
 *   - Enforces hard-floor guardrails: discounts within [hard_floor_inr .. standard_quote_inr] are
 *     auto-approved as a "Same-Day Confirmation Discount"; anything strictly below `hard_floor_inr`
 *     escalates to `REQUIRES_OWNER_APPROVAL` (ASI09 1-Click Telegram Owner Approval card).
 */

import type { TelegramInlineKeyboardMarkup } from './types.ts';

export type AgencyServiceId =
  | 'boutique_website'
  | 'multipage_website'
  | 'hotel_qr_menu'
  | 'clinic_qr_token'
  | 'salon_gym_qr_booking'
  | 'coaching_qr_admission'
  | 'midc_qr_catalog'
  | 'realestate_qr_showcase'
  | 'website_redesign'
  | 'landing_page'
  | 'gmb_local_seo'
  | 'whatsapp_email_followup'
  | 'audit_report';

export type PricingBillingCycle = 'one_time' | 'monthly';
export type DeliveryMode = 'file_handoff' | 'managed_live';

export interface AgencyPricingService {
  serviceId: AgencyServiceId;
  serviceName: string;
  marketRefMinInr: number;
  marketRefMaxInr: number;
  marketRefLabel: string;
  /** Default opening quote (Managed Live Setup INR). */
  standardQuoteInr: number;
  /** Super-offer Managed Live Hosting + Security Setup (INR). */
  managedLiveSetupInr: number;
  /** Minimum auto-approvable floor for Managed Live Setup (INR). */
  liveFloorInr: number;
  /** Mandatory Monthly Care & Security Retainer for Managed Live (INR/mo, 0 for one-time kits). */
  monthlyCareInr: number;
  /** One-time Self-Hosted HTML/Folder Handoff price with ₹0/mo care (INR). */
  htmlFileOnlyInr: number;
  /** Minimum auto-approvable floor for Self-Hosted HTML File Handoff (INR). */
  htmlFloorInr: number;
  bargainDiscountMinInr: number;
  bargainDiscountMaxInr: number;
  bargainDiscountLabel: string;
  /** Hard floor for standard Managed Live negotiations (= liveFloorInr). */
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
  deliveryMode: DeliveryMode;
  billing: PricingBillingCycle;
  standardQuoteInr: number;
  hardFloorInr: number;
  monthlyCareInr: number;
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

export interface DeliveryPricingBreakdown {
  serviceId: AgencyServiceId;
  serviceName: string;
  deliveryMode: DeliveryMode;
  optionLabel: string;
  standardQuoteInr: number;
  oneTimeInr: number;
  floorInr: number;
  handoffDiscountInr: number;
  savingsVsFileHandoffInr: number;
  monthlyCareInr: number;
  monthlyCareFloorInr: number;
  securityManagedByCorpOS: boolean;
  whatsappUpdatesIncluded: boolean;
  summaryLine: string;
}

export const AGENCY_POSITIONING_TAGLINE =
  '100% AI-Powered Agency — Local Impulse-Buy Setup (₹299/mo Care = ₹10/day), Zero Office Overhead, Live Preview First';

export const FREE_HOSTING_DOMAIN_NOTE =
  'Managed Live includes Cloudflare global hosting, universal security headers & WhatsApp updates; custom .in/.com domain at-actual if needed';

export const PUBLIC_AGENCY_SHOWCASE_URL =
  'https://pancham2008.github.io/corpos/agency.html';

export const AGENCY_PRICING_CATALOG: ReadonlyArray<AgencyPricingService> = [
  {
    serviceId: 'boutique_website',
    serviceName: 'Boutique Single-Page Website + QR',
    marketRefMinInr: 25000,
    marketRefMaxInr: 35000,
    marketRefLabel: '₹25,000-₹35,000',
    standardQuoteInr: 499,
    managedLiveSetupInr: 499,
    liveFloorInr: 399,
    monthlyCareInr: 299,
    htmlFileOnlyInr: 999,
    htmlFloorInr: 799,
    bargainDiscountMinInr: 50,
    bargainDiscountMaxInr: 100,
    bargainDiscountLabel: '₹50-₹100',
    hardFloorInr: 399,
    billing: 'one_time',
  },
  {
    serviceId: 'multipage_website',
    serviceName: 'Multi-Page Website (10–15 Pages) + QR',
    marketRefMinInr: 60000,
    marketRefMaxInr: 100000,
    marketRefLabel: '₹60,000-₹1,00,000',
    standardQuoteInr: 1499,
    managedLiveSetupInr: 1499,
    liveFloorInr: 1199,
    monthlyCareInr: 399,
    htmlFileOnlyInr: 2499,
    htmlFloorInr: 1999,
    bargainDiscountMinInr: 150,
    bargainDiscountMaxInr: 300,
    bargainDiscountLabel: '₹150-₹300',
    hardFloorInr: 1199,
    billing: 'one_time',
  },
  {
    serviceId: 'hotel_qr_menu',
    serviceName: 'Hotel / Restaurant Tamper-Proof QR Table Menu',
    marketRefMinInr: 25000,
    marketRefMaxInr: 45000,
    marketRefLabel: '₹25,000-₹45,000',
    standardQuoteInr: 799,
    managedLiveSetupInr: 799,
    liveFloorInr: 599,
    monthlyCareInr: 299,
    htmlFileOnlyInr: 1499,
    htmlFloorInr: 1199,
    bargainDiscountMinInr: 100,
    bargainDiscountMaxInr: 200,
    bargainDiscountLabel: '₹100-₹200',
    hardFloorInr: 599,
    billing: 'one_time',
  },
  {
    serviceId: 'clinic_qr_token',
    serviceName: 'Clinic / Lab QR Reception Pass & Appointment',
    marketRefMinInr: 20000,
    marketRefMaxInr: 35000,
    marketRefLabel: '₹20,000-₹35,000',
    standardQuoteInr: 599,
    managedLiveSetupInr: 599,
    liveFloorInr: 499,
    monthlyCareInr: 299,
    htmlFileOnlyInr: 1199,
    htmlFloorInr: 999,
    bargainDiscountMinInr: 50,
    bargainDiscountMaxInr: 100,
    bargainDiscountLabel: '₹50-₹100',
    hardFloorInr: 499,
    billing: 'one_time',
  },
  {
    serviceId: 'salon_gym_qr_booking',
    serviceName: 'Salon / Spa / Gym / Turf QR Rate Card & Booking',
    marketRefMinInr: 20000,
    marketRefMaxInr: 35000,
    marketRefLabel: '₹20,000-₹35,000',
    standardQuoteInr: 599,
    managedLiveSetupInr: 599,
    liveFloorInr: 499,
    monthlyCareInr: 299,
    htmlFileOnlyInr: 1199,
    htmlFloorInr: 999,
    bargainDiscountMinInr: 50,
    bargainDiscountMaxInr: 100,
    bargainDiscountLabel: '₹50-₹100',
    hardFloorInr: 499,
    billing: 'one_time',
  },
  {
    serviceId: 'coaching_qr_admission',
    serviceName: 'Coaching Class QR Admission, Syllabus & Demo Pass',
    marketRefMinInr: 20000,
    marketRefMaxInr: 35000,
    marketRefLabel: '₹20,000-₹35,000',
    standardQuoteInr: 699,
    managedLiveSetupInr: 699,
    liveFloorInr: 499,
    monthlyCareInr: 299,
    htmlFileOnlyInr: 1299,
    htmlFloorInr: 999,
    bargainDiscountMinInr: 100,
    bargainDiscountMaxInr: 200,
    bargainDiscountLabel: '₹100-₹200',
    hardFloorInr: 499,
    billing: 'one_time',
  },
  {
    serviceId: 'midc_qr_catalog',
    serviceName: 'MIDC / Shop QR Digital Catalog & Bulk Quote Cart',
    marketRefMinInr: 25000,
    marketRefMaxInr: 45000,
    marketRefLabel: '₹25,000-₹45,000',
    standardQuoteInr: 799,
    managedLiveSetupInr: 799,
    liveFloorInr: 599,
    monthlyCareInr: 299,
    htmlFileOnlyInr: 1499,
    htmlFloorInr: 1199,
    bargainDiscountMinInr: 100,
    bargainDiscountMaxInr: 200,
    bargainDiscountLabel: '₹100-₹200',
    hardFloorInr: 599,
    billing: 'one_time',
  },
  {
    serviceId: 'realestate_qr_showcase',
    serviceName: 'Real Estate QR Property Showcase + EMI Calculator',
    marketRefMinInr: 30000,
    marketRefMaxInr: 50000,
    marketRefLabel: '₹30,000-₹50,000',
    standardQuoteInr: 799,
    managedLiveSetupInr: 799,
    liveFloorInr: 599,
    monthlyCareInr: 299,
    htmlFileOnlyInr: 1499,
    htmlFloorInr: 1199,
    bargainDiscountMinInr: 100,
    bargainDiscountMaxInr: 200,
    bargainDiscountLabel: '₹100-₹200',
    hardFloorInr: 599,
    billing: 'one_time',
  },
  {
    serviceId: 'website_redesign',
    serviceName: 'Existing Website Redesign + Mobile Fix',
    marketRefMinInr: 20000,
    marketRefMaxInr: 25000,
    marketRefLabel: '₹20,000-₹25,000',
    standardQuoteInr: 499,
    managedLiveSetupInr: 499,
    liveFloorInr: 399,
    monthlyCareInr: 299,
    htmlFileOnlyInr: 999,
    htmlFloorInr: 799,
    bargainDiscountMinInr: 50,
    bargainDiscountMaxInr: 100,
    bargainDiscountLabel: '₹50-₹100',
    hardFloorInr: 399,
    billing: 'one_time',
  },
  {
    serviceId: 'landing_page',
    serviceName: 'High-Converting Landing Page',
    marketRefMinInr: 12000,
    marketRefMaxInr: 15000,
    marketRefLabel: '₹12,000-₹15,000',
    standardQuoteInr: 399,
    managedLiveSetupInr: 399,
    liveFloorInr: 299,
    monthlyCareInr: 199,
    htmlFileOnlyInr: 699,
    htmlFloorInr: 499,
    bargainDiscountMinInr: 50,
    bargainDiscountMaxInr: 100,
    bargainDiscountLabel: '₹50-₹100',
    hardFloorInr: 299,
    billing: 'one_time',
  },
  {
    serviceId: 'gmb_local_seo',
    serviceName: 'Google Maps SEO + Printable Review QR Kit',
    marketRefMinInr: 10000,
    marketRefMaxInr: 10000,
    marketRefLabel: '₹10,000',
    standardQuoteInr: 299,
    managedLiveSetupInr: 299,
    liveFloorInr: 199,
    monthlyCareInr: 0,
    htmlFileOnlyInr: 299,
    htmlFloorInr: 199,
    bargainDiscountMinInr: 50,
    bargainDiscountMaxInr: 100,
    bargainDiscountLabel: '₹50-₹100',
    hardFloorInr: 199,
    billing: 'one_time',
  },
  {
    serviceId: 'whatsapp_email_followup',
    serviceName: 'WhatsApp Auto Follow-up Setup',
    marketRefMinInr: 15000,
    marketRefMaxInr: 15000,
    marketRefLabel: '₹15,000',
    standardQuoteInr: 399,
    managedLiveSetupInr: 399,
    liveFloorInr: 299,
    monthlyCareInr: 0,
    htmlFileOnlyInr: 399,
    htmlFloorInr: 299,
    bargainDiscountMinInr: 50,
    bargainDiscountMaxInr: 100,
    bargainDiscountLabel: '₹50-₹100',
    hardFloorInr: 299,
    billing: 'one_time',
  },
  {
    serviceId: 'audit_report',
    serviceName: 'Website & Growth Audit Report',
    marketRefMinInr: 5000,
    marketRefMaxInr: 5000,
    marketRefLabel: '₹5,000',
    standardQuoteInr: 149,
    managedLiveSetupInr: 149,
    liveFloorInr: 99,
    monthlyCareInr: 0,
    htmlFileOnlyInr: 149,
    htmlFloorInr: 99,
    bargainDiscountMinInr: 25,
    bargainDiscountMaxInr: 50,
    bargainDiscountLabel: '₹25-₹50',
    hardFloorInr: 99,
    freeHookOnWebsiteDeal: true,
    billing: 'one_time',
    note: 'Free hook when bundled with a website or QR micro-app deal',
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
 * (e.g. "Can you do ₹399?", "599 madhe hoil ka?", "budget is Rs 1199").
 */
export function extractRequestedPriceInr(text: string): number | null {
  const raw = String(text || '');
  if (!raw.trim()) return null;

  // Pattern 1: explicit currency prefix (₹, Rs., INR)
  const currencyPrefix = /(?:₹|rs\.?|inr)\s*(\d{1,2}(?:,\d{3})+|\d{2,5})\b/i.exec(raw);
  if (currencyPrefix && currencyPrefix[1]) {
    const val = Number(currencyPrefix[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val >= 50 && val <= 100000) return val;
  }

  // Pattern 2: explicit currency or Marathi/Hindi budget suffix ("399 rupees", "599 madhe", "799 mein")
  const suffixMatch =
    /\b(\d{1,2}(?:,\d{3})+|\d{2,5})\s*(?:rupees?|rs\.?|inr|\/-|madhe|mein|me|la|tak|budget|only)\b/i.exec(
      raw,
    );
  if (suffixMatch && suffixMatch[1]) {
    const val = Number(suffixMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val >= 50 && val <= 100000) return val;
  }

  // Pattern 3: negotiation verb + number ("do it for 399", "make it 599", "can we do 1199")
  const verbMatch =
    /\b(?:for|at|around|max|under|make\s+it|do|pay|offer)\s+(\d{1,2}(?:,\d{3})+|\d{2,5})\b/i.exec(
      raw,
    );
  if (verbMatch && verbMatch[1]) {
    const val = Number(verbMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val >= 50 && val <= 100000) return val;
  }

  return null;
}

/**
 * Generates the Founding Client opening quote using Impulse-Buy Managed Live Setup pricing
 * (never says "cheap"; frames around AI-automated agency pricing & live preview first).
 */
export function buildOpeningQuote(
  serviceId: AgencyServiceId,
  clientName = 'your business',
  deliveryMode: DeliveryMode = 'managed_live',
): {
  service: AgencyPricingService;
  quoteInr: number;
  monthlyCareInr: number;
  script: string;
} {
  const service = getPricingService(serviceId);
  if (!service) {
    throw new Error(`Unknown pricing serviceId: "${serviceId}"`);
  }
  const pricing = calculateDeliveryPricing(serviceId, deliveryMode);
  const careText =
    pricing.monthlyCareInr > 0
      ? ` + ₹${formatInr(pricing.monthlyCareInr)}/mo Managed Care (just ₹${Math.max(1, Math.round(pricing.monthlyCareInr / 30))}/day for live hosting, security headers & WhatsApp updates)`
      : ' one-time';

  const altText =
    deliveryMode === 'managed_live' && service.htmlFileOnlyInr > service.managedLiveSetupInr
      ? ` (Or choose One-Time Self-Hosted HTML File Only at ₹${formatInr(service.htmlFileOnlyInr)} with ₹0/mo care.)`
      : '';

  const script = [
    `For ${clientName}, our Founding Client rate for ${service.serviceName} is ₹${formatInr(pricing.oneTimeInr)} setup${careText} (standard Pune/India agency market reference: ${service.marketRefLabel}).${altText}`,
    `Because we operate as a ${AGENCY_POSITIONING_TAGLINE}, we pass our AI-automated agency pricing directly to you — you review your live preview first and only confirm once you love it.`,
    `Note: ${FREE_HOSTING_DOMAIN_NOTE}.`,
  ].join(' ');

  return {
    service,
    quoteInr: pricing.oneTimeInr,
    monthlyCareInr: pricing.monthlyCareInr,
    script,
  };
}

/**
 * Evaluates a client negotiation offer against the Official 13-Service Local Impulse-Buy Rate Card:
 *   - >= standard quote (Managed Live Setup or HTML File Only): STANDARD_QUOTE
 *   - [floor .. standard - 1]: AUTO_APPROVED_DISCOUNT with Same-Day Confirmation Discount script
 *   - < floor: REQUIRES_OWNER_APPROVAL with ASI09 1-Click Telegram Owner Approval card (NEVER auto-accepted)
 */
export function evaluateNegotiationOffer(
  serviceId: AgencyServiceId,
  requestedInr: number,
  options: {
    clientName?: string;
    dealId?: string;
    deliveryMode?: DeliveryMode;
  } = {},
): NegotiationEvaluation {
  const service = getPricingService(serviceId);
  if (!service) {
    throw new Error(`Unknown pricing serviceId: "${serviceId}"`);
  }
  if (!Number.isFinite(requestedInr) || requestedInr < 0) {
    throw new Error(`Invalid requestedInr amount: ${requestedInr}`);
  }

  const deliveryMode: DeliveryMode = options.deliveryMode ?? 'managed_live';
  const targetQuote =
    deliveryMode === 'file_handoff' ? service.htmlFileOnlyInr : service.managedLiveSetupInr;
  const targetFloor =
    deliveryMode === 'file_handoff' ? service.htmlFloorInr : service.liveFloorInr;
  const monthlyCareInr = deliveryMode === 'file_handoff' ? 0 : service.monthlyCareInr;

  const normalizedRequested = Math.round(requestedInr);
  const clientName = (options.clientName || 'your business').trim();
  const careSuffix =
    monthlyCareInr > 0 ? ` setup + ₹${formatInr(monthlyCareInr)}/mo Care` : ' one-time';
  const positioningLine = `AI-automated agency pricing, live preview first (${AGENCY_POSITIONING_TAGLINE})`;

  // Case 1: Client meets or exceeds standard quote -> keep Standard Quote + Founding Client positioning
  if (normalizedRequested >= targetQuote) {
    const opening = buildOpeningQuote(serviceId, clientName, deliveryMode);
    return {
      serviceId: service.serviceId,
      serviceName: service.serviceName,
      deliveryMode,
      billing: service.billing,
      standardQuoteInr: targetQuote,
      hardFloorInr: targetFloor,
      monthlyCareInr,
      emergencyFloorInr: service.emergencyFloorInr ?? null,
      requestedInr: normalizedRequested,
      approvedQuoteInr: targetQuote,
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

  // Case 2: Within [targetFloor .. targetQuote - 1] -> AUTO_APPROVED_DISCOUNT
  if (normalizedRequested >= targetFloor) {
    const discountInr = targetQuote - normalizedRequested;
    const ananyaScript = [
      `Thank you for sharing your budget for ${clientName}.`,
      `Our standard Founding Client rate for ${service.serviceName} is ₹${formatInr(targetQuote)}${careSuffix} (market reference ${service.marketRefLabel}), powered by AI-automated agency pricing with live preview first.`,
      `If you confirm today, I can unlock our Same-Day Confirmation Discount of ₹${formatInr(discountInr)} — bringing your setup to ₹${formatInr(normalizedRequested)}${careSuffix}.`,
      `You still see the live preview first with zero upfront risk. (${FREE_HOSTING_DOMAIN_NOTE}.)`,
    ].join(' ');

    const priyaScript = [
      `Great news for ${clientName}! I have applied our ₹${formatInr(discountInr)} Same-Day Confirmation Discount on ${service.serviceName}, locking your Founding Client quote at ₹${formatInr(normalizedRequested)}${careSuffix} (AI-automated agency pricing, live preview first).`,
      `${FREE_HOSTING_DOMAIN_NOTE}.`,
    ].join(' ');

    return {
      serviceId: service.serviceId,
      serviceName: service.serviceName,
      deliveryMode,
      billing: service.billing,
      standardQuoteInr: targetQuote,
      hardFloorInr: targetFloor,
      monthlyCareInr,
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

  // Case 3: Strictly below targetFloor -> REQUIRES_OWNER_APPROVAL (ASI09)
  const gapBelowFloor = targetFloor - normalizedRequested;
  const withinEmergency =
    typeof service.emergencyFloorInr === 'number' &&
    normalizedRequested >= service.emergencyFloorInr;

  const holdScript = [
    `Thank you for sharing your target budget for ${clientName}.`,
    `Because we already offer ultra-low AI-automated impulse-buy pricing (standard setup ₹${formatInr(targetQuote)}${careSuffix} vs ${service.marketRefLabel} market reference, with live preview first), ₹${formatInr(normalizedRequested)} is below my standard Same-Day Confirmation Discount floor of ₹${formatInr(targetFloor)}.`,
    `Let me check with our founder right away and get back to you shortly — or if you'd like to lock in immediately, we can start today at ₹${formatInr(targetFloor)}${careSuffix}.`,
  ].join(' ');

  const ownerApprovalCardText = [
    `🚨 ASI09 Below-Floor Discount Request`,
    `Client: ${clientName}${options.dealId ? ` (${options.dealId})` : ''}`,
    `Service: ${service.serviceName} (${service.serviceId}) [${deliveryMode}]`,
    `Standard Quote: ₹${formatInr(targetQuote)}${careSuffix}`,
    `Hard Floor: ₹${formatInr(targetFloor)}`,
    `Client Requested: ₹${formatInr(normalizedRequested)} (₹${formatInr(gapBelowFloor)} below hard floor)`,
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
    deliveryMode,
    billing: service.billing,
    standardQuoteInr: targetQuote,
    hardFloorInr: targetFloor,
    monthlyCareInr,
    emergencyFloorInr: service.emergencyFloorInr ?? null,
    requestedInr: normalizedRequested,
    approvedQuoteInr: null,
    discountInr: targetQuote - normalizedRequested,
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
 * Two-Option Delivery Policy (CorpOS v4.11.0 Local Impulse-Buy Rate Card):
 * - `managed_live` (Super-Offer Managed Live Hosting + Security + Monthly Care):
 *     Ultra-low setup (`managedLiveSetupInr`: ₹149–₹1,499) + mandatory `monthlyCareInr` (₹199–₹399/mo, ₹0 for one-time kits).
 * - `file_handoff` (One-Time Self-Hosted HTML/Folder Handoff, No Monthly Care):
 *     `htmlFileOnlyInr` (₹149–₹2,499, `monthlyCareInr: 0`), client hosts themselves.
 */
export function calculateDeliveryPricing(
  serviceId: AgencyServiceId,
  deliveryMode: DeliveryMode,
): DeliveryPricingBreakdown {
  const service = getPricingService(serviceId);
  if (!service) {
    throw new Error(`Unknown pricing serviceId: "${serviceId}"`);
  }
  if (deliveryMode !== 'file_handoff' && deliveryMode !== 'managed_live') {
    throw new Error(
      `Invalid deliveryMode: "${String(deliveryMode)}" (expected "file_handoff" or "managed_live")`,
    );
  }

  const savingsVsFileHandoffInr = Math.max(0, service.htmlFileOnlyInr - service.managedLiveSetupInr);

  if (deliveryMode === 'file_handoff') {
    return {
      serviceId: service.serviceId,
      serviceName: service.serviceName,
      deliveryMode: 'file_handoff',
      optionLabel: 'Option A — One-Time Self-Hosted HTML/Folder Handoff (₹0/mo)',
      standardQuoteInr: service.htmlFileOnlyInr,
      oneTimeInr: service.htmlFileOnlyInr,
      floorInr: service.htmlFloorInr,
      handoffDiscountInr: 0,
      savingsVsFileHandoffInr: 0,
      monthlyCareInr: 0,
      monthlyCareFloorInr: 0,
      securityManagedByCorpOS: false,
      whatsappUpdatesIncluded: false,
      summaryLine: `Option A (One-Time Self-Hosted HTML File Only): ₹${formatInr(service.htmlFileOnlyInr)} one-time (floor ₹${formatInr(service.htmlFloorInr)}, ₹0/mo care; client hosts themselves).`,
    };
  }

  const monthlyCareInr = service.monthlyCareInr;
  const monthlyCareFloorInr = monthlyCareInr > 0 ? Math.max(149, monthlyCareInr - 50) : 0;
  const careTag =
    monthlyCareInr > 0
      ? ` + ₹${formatInr(monthlyCareInr)}/mo Monthly Care (just ₹${Math.max(1, Math.round(monthlyCareInr / 30))}/day)`
      : ' one-time (₹0/mo)';

  return {
    serviceId: service.serviceId,
    serviceName: service.serviceName,
    deliveryMode: 'managed_live',
    optionLabel: 'Option B — Managed Live Hosting + Security + Monthly Care (Super-Offer)',
    standardQuoteInr: service.managedLiveSetupInr,
    oneTimeInr: service.managedLiveSetupInr,
    floorInr: service.liveFloorInr,
    handoffDiscountInr: savingsVsFileHandoffInr,
    savingsVsFileHandoffInr,
    monthlyCareInr,
    monthlyCareFloorInr,
    securityManagedByCorpOS: true,
    whatsappUpdatesIncluded: monthlyCareInr > 0,
    summaryLine: `Option B (Managed Live Hosting + Security Super-Offer): ₹${formatInr(service.managedLiveSetupInr)} setup${careTag} (live hosting, universal security headers & WhatsApp-requested updates managed by CorpOS).`,
  };
}

/**
 * Formats the official 13-Service Local Impulse-Buy Rate Card for CLI (`node cli.mjs pricing`)
 * and Telegram (`/pricing`).
 */
export function formatPricingRateCard(): string {
  const lines = [
    `=== CorpOS v4.11.0 Official Local Impulse-Buy Rate Card (13 Services) ===`,
    `Positioning: ${AGENCY_POSITIONING_TAGLINE}`,
    `Hosting Note: ${FREE_HOSTING_DOMAIN_NOTE}`,
    ``,
  ];

  for (const svc of AGENCY_PRICING_CATALOG) {
    const careLabel = svc.monthlyCareInr > 0 ? `₹${formatInr(svc.monthlyCareInr)}/mo` : '₹0/mo';
    lines.push(
      `• ${svc.serviceName} [${svc.serviceId}]`,
      `  Managed Live: ₹${formatInr(svc.managedLiveSetupInr)} setup (Floor ₹${formatInr(svc.liveFloorInr)}) + ${careLabel} Care | HTML File Only: ₹${formatInr(svc.htmlFileOnlyInr)} one-time (Floor ₹${formatInr(svc.htmlFloorInr)})`,
    );
  }

  lines.push(
    ``,
    `Delivery Options:`,
    `- Managed Live (Super-Offer): Ultra-low setup (₹149–₹1,499) + Monthly Care (₹199–₹399/mo — just ₹10/day!) — live Cloudflare hosting, universal security headers & WhatsApp updates.`,
    `- HTML File Only (One-Time): Self-hosted HTML/folder handoff (₹149–₹2,499, ₹0/mo care) — client hosts themselves.`,
    ``,
    `Negotiation Policy:`,
    `- Open every deal at Managed Live Setup (AI-automated agency pricing, live preview first).`,
    `- Within Floor..Standard Quote: Auto-approve as Same-Day Confirmation Discount.`,
    `- Below Floor: Escalate to Owner via ASI09 1-Click Telegram Approval.`,
  );

  return lines.join('\n');
}
