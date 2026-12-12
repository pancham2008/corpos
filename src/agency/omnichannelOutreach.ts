/**
 * CorpOS v4.7.0 Smart Omnichannel Client Outreach Handoff (`src/agency/omnichannelOutreach.ts`).
 *
 * Safe, zero-ban-risk Indian SMB channel router for leads discovered by Raghav:
 *   1. `EMAIL`: Valid email exists -> automated Gmail draft/send after Owner 1-Click Approval.
 *   2. `PHONE_WHATSAPP_DUAL`: No valid email, any phone/mobile exists (directly or extracted
 *      from social bio/snippet) -> ALWAYS returns BOTH together in the exact same Telegram HQ card:
 *        - Normalized E.164 WhatsApp pitch (`https://wa.me/91XXXXXXXXXX?text=...`) with
 *          inline button `[💬 Send on WhatsApp]`
 *        - Clickable phone number (`+91...`) + crisp 30-second Marathi/English `call_script`
 *          right inside the same card so the owner can call immediately if not on WhatsApp.
 *   3. `SOCIAL_DM_HANDOFF`: Neither email nor phone exists, Instagram `@handle`/URL or Facebook
 *      page URL exists -> scans bio/snippet for hidden phone/email first (auto-upgrades to
 *      `PHONE_WHATSAPP_DUAL` if phone found); otherwise generates copy-ready DM + Telegram HQ
 *      card with inline URL button `[📱 Open Profile & DM]`.
 */

import {
  AGENCY_POSITIONING_TAGLINE,
  FREE_HOSTING_DOMAIN_NOTE,
  PUBLIC_AGENCY_SHOWCASE_URL,
  formatInr,
  getPricingService,
  type AgencyServiceId,
} from '../core/pricingCatalog.ts';

export { PUBLIC_AGENCY_SHOWCASE_URL };
import type { CorpOSOrchestrator } from '../core/orchestrator.ts';
import type {
  AgencyDeal,
  CrmLead,
  OmnichannelPrimaryChannel,
  TelegramInlineKeyboardMarkup,
} from '../core/types.ts';
import { nowIso } from '../core/crypto.ts';

export type OmnichannelLanguage = 'marathi' | 'hinglish' | 'english';

export interface OmnichannelLeadInput {
  leadId?: string | null;
  dealId?: string | null;
  clientName?: string | null;
  companyName?: string | null;
  contactName?: string | null;
  niche?: string | null;
  city?: string | null;
  email?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  instagram?: string | null;
  facebook?: string | null;
  socialHandle?: string | null;
  socialUrl?: string | null;
  bio?: string | null;
  notes?: string | null;
  snippet?: string | null;
  previewUrl?: string | null;
}

export interface PrepareOmnichannelOptions {
  serviceId?: AgencyServiceId;
  language?: OmnichannelLanguage;
  previewUrl?: string | null;
  senderName?: string;
}

export interface OmnichannelOutreachPlan {
  ok: boolean;
  primary_channel: OmnichannelPrimaryChannel;
  clientName: string;
  contactName: string;
  niche: string;
  serviceId: AgencyServiceId;
  standardQuoteInr: number;
  email: string | null;
  whatsapp_e164: string | null;
  phone_e164: string | null;
  phone_display: string | null;
  wa_me_url: string | null;
  whatsapp_message: string | null;
  call_script: string | null;
  social_platform: 'instagram' | 'facebook' | null;
  social_handle: string | null;
  social_url: string | null;
  dm_text: string | null;
  email_subject: string | null;
  email_body: string | null;
  public_showcase_url: string;
  targeted_showcase_url: string;
  upgradedFromSocialBio: boolean;
  telegramCardText: string;
  replyMarkup: TelegramInlineKeyboardMarkup | null;
  error?: string;
}

/**
 * Builds a mobile-first targeted showcase URL with `?niche=<slug>` deep-link
 * so prospects opening a WhatsApp, Email, or DM link immediately land on their
 * exact industry live demo & pre-selected rate card on `agency.html`.
 */
export function buildTargetedAgencyShowcaseUrl(
  nicheOrServiceId?: string | null,
): string {
  const raw = String(nicheOrServiceId || '').trim().toLowerCase();
  if (!raw) return PUBLIC_AGENCY_SHOWCASE_URL;

  if (
    raw === 'hotel' ||
    raw === 'hotel_qr_menu' ||
    /\b(?:hotel|restaurant|cafe|café|dhaba|bistro|bakery|kitchen|dining|cloud\s*kitchen|biryani|thali|food|sweet\s*mart|hospitality)\b/.test(
      raw,
    )
  ) {
    return `${PUBLIC_AGENCY_SHOWCASE_URL}?niche=hotel`;
  }
  if (
    raw === 'clinic' ||
    raw === 'clinic_qr_token' ||
    /\b(?:clinic|dental|dentist|doctor|hospital|pathology|lab|diagnostic|physio|dermatology|skin|eyecare|ayurveda|healthcare|medical)\b/.test(
      raw,
    )
  ) {
    return `${PUBLIC_AGENCY_SHOWCASE_URL}?niche=clinic`;
  }
  if (
    raw === 'salon' ||
    raw === 'salon_gym_qr_booking' ||
    /\b(?:salon|spa|gym|fitness|turf|parlour|parlor|barber|unisex|yoga|pilates|wellness|grooming)\b/.test(
      raw,
    )
  ) {
    return `${PUBLIC_AGENCY_SHOWCASE_URL}?niche=salon`;
  }
  if (
    raw === 'coaching' ||
    raw === 'coaching_qr_admission' ||
    /\b(?:coaching|class|classes|academy|tuition|institute|tutorial|jee|neet|cet|upsc|school|education|training)\b/.test(
      raw,
    )
  ) {
    return `${PUBLIC_AGENCY_SHOWCASE_URL}?niche=coaching`;
  }
  if (
    raw === 'midc' ||
    raw === 'midc_qr_catalog' ||
    /\b(?:midc|factory|manufacturing|manufacturer|cnc|industrial|engineering|precision|wholesale|hardware|retail|shop|store|distributor|dealer|b2b)\b/.test(
      raw,
    )
  ) {
    return `${PUBLIC_AGENCY_SHOWCASE_URL}?niche=midc`;
  }
  if (
    raw === 'realestate' ||
    raw === 'real_estate' ||
    raw === 'realestate_qr_showcase' ||
    /\b(?:real\s*estate|realestate|builder|developer|flat|flats|property|properties|broker|housing|township|villa|plot|plots|apartment|apartments)\b/.test(
      raw,
    )
  ) {
    return `${PUBLIC_AGENCY_SHOWCASE_URL}?niche=realestate`;
  }
  return PUBLIC_AGENCY_SHOWCASE_URL;
}

const PLACEHOLDER_EMAIL_REGEX =
  /^(?:no-?email|none|null|n\/a|unknown|na|test|example|placeholder)@|@example\.(?:com|org|net)$|@(?:placeholder|noemail|none)\./i;

const STRICT_EMAIL_REGEX =
  /\b([a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]{2,120}\.[a-zA-Z]{2,14})\b/;

export function isValidLeadEmail(email: string | null | undefined): boolean {
  const trimmed = String(email || '').trim().toLowerCase();
  if (!trimmed || trimmed.includes(' ')) return false;
  if (!STRICT_EMAIL_REGEX.test(trimmed)) return false;
  if (PLACEHOLDER_EMAIL_REGEX.test(trimmed)) return false;
  return true;
}

/**
 * Normalizes an Indian mobile / phone string into E.164 digits for `wa.me` (`91XXXXXXXXXX`)
 * plus `+91 XXXXX XXXXX` clickable display format.
 */
export function normalizeIndianMobileE164(
  raw: string | null | undefined,
): { digits: string; e164: string; display: string } | null {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return null;

  const digitsOnly = cleaned.replace(/\D+/g, '');
  if (!digitsOnly) return null;

  // 10-digit Indian mobile (starts with 6, 7, 8, or 9)
  if (/^[6-9]\d{9}$/.test(digitsOnly)) {
    const e164Digits = `91${digitsOnly}`;
    return {
      digits: e164Digits,
      e164: `+${e164Digits}`,
      display: `+91 ${digitsOnly.slice(0, 5)} ${digitsOnly.slice(5)}`,
    };
  }

  // 11-digit with leading 0 (09876543210)
  if (/^0[6-9]\d{9}$/.test(digitsOnly)) {
    const core = digitsOnly.slice(1);
    const e164Digits = `91${core}`;
    return {
      digits: e164Digits,
      e164: `+${e164Digits}`,
      display: `+91 ${core.slice(0, 5)} ${core.slice(5)}`,
    };
  }

  // 12-digit with 91 prefix (919876543210)
  if (/^91[6-9]\d{9}$/.test(digitsOnly)) {
    const core = digitsOnly.slice(2);
    return {
      digits: digitsOnly,
      e164: `+${digitsOnly}`,
      display: `+91 ${core.slice(0, 5)} ${core.slice(5)}`,
    };
  }

  // 13-digit with 091 prefix
  if (/^091[6-9]\d{9}$/.test(digitsOnly)) {
    const core = digitsOnly.slice(3);
    const e164Digits = `91${core}`;
    return {
      digits: e164Digits,
      e164: `+${e164Digits}`,
      display: `+91 ${core.slice(0, 5)} ${core.slice(5)}`,
    };
  }

  // Generic international E.164 when explicitly prefixed with '+' (10-15 digits)
  if (cleaned.startsWith('+') && digitsOnly.length >= 10 && digitsOnly.length <= 15) {
    return {
      digits: digitsOnly,
      e164: `+${digitsOnly}`,
      display: `+${digitsOnly}`,
    };
  }

  return null;
}

/**
 * Scans social bios, notes, or snippets for hidden email addresses and Indian mobile numbers.
 */
export function extractContactsFromBio(text: string | null | undefined): {
  email: string | null;
  phone: { digits: string; e164: string; display: string } | null;
} {
  const raw = String(text || '');
  if (!raw.trim()) return { email: null, phone: null };

  let email: string | null = null;
  const emailMatches = raw.match(/[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]{2,120}\.[a-zA-Z]{2,14}/g) || [];
  for (const candidate of emailMatches) {
    if (isValidLeadEmail(candidate)) {
      email = candidate.toLowerCase();
      break;
    }
  }

  let phone: { digits: string; e164: string; display: string } | null = null;
  const phoneCandidates =
    raw.match(/(?:\+?91[\s.-]?)?(?:0[\s.-]?)?[6-9]\d{4}[\s.-]?\d{5}|(?:\+?91[\s.-]?)?[6-9]\d{2}[\s.-]?\d{3}[\s.-]?\d{4}/g) ||
    [];
  for (const cand of phoneCandidates) {
    const parsed = normalizeIndianMobileE164(cand);
    if (parsed) {
      phone = parsed;
      break;
    }
  }

  return { email, phone };
}

function normalizeSocialProfile(lead: OmnichannelLeadInput): {
  platform: 'instagram' | 'facebook' | null;
  handle: string | null;
  url: string | null;
} {
  const igRaw = String(lead.instagram || '').trim();
  const fbRaw = String(lead.facebook || '').trim();
  const genericHandle = String(lead.socialHandle || '').trim();
  const genericUrl = String(lead.socialUrl || '').trim();

  const parseInstagram = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const urlMatch =
      /(?:https?:\/\/)?(?:www\.)?instagram\.com\/([a-zA-Z0-9._]{1,40})\/?/i.exec(trimmed);
    if (urlMatch && urlMatch[1]) {
      const h = urlMatch[1].replace(/^@+/, '');
      return {
        platform: 'instagram' as const,
        handle: `@${h}`,
        url: `https://instagram.com/${h}`,
      };
    }
    if (/^@?[a-zA-Z0-9._]{2,40}$/.test(trimmed)) {
      const h = trimmed.replace(/^@+/, '');
      return {
        platform: 'instagram' as const,
        handle: `@${h}`,
        url: `https://instagram.com/${h}`,
      };
    }
    return null;
  };

  const parseFacebook = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const fbMatch =
      /(?:https?:\/\/)?(?:www\.|m\.)?(?:facebook\.com|fb\.com)\/([a-zA-Z0-9._/?=&-]{2,120})/i.exec(
        trimmed,
      );
    if (fbMatch && fbMatch[1]) {
      const slug = fbMatch[1].replace(/\/+$/, '');
      const cleanHandle = slug.split(/[/?]/)[0] || slug;
      return {
        platform: 'facebook' as const,
        handle: cleanHandle.startsWith('@') ? cleanHandle : `fb/${cleanHandle}`,
        url: `https://facebook.com/${slug}`,
      };
    }
    return null;
  };

  if (igRaw) {
    const parsed = parseInstagram(igRaw);
    if (parsed) return parsed;
  }
  if (fbRaw) {
    const parsed = parseFacebook(fbRaw);
    if (parsed) return parsed;
  }
  if (genericUrl) {
    const igFromUrl = parseInstagram(genericUrl);
    if (igFromUrl) return igFromUrl;
    const fbFromUrl = parseFacebook(genericUrl);
    if (fbFromUrl) return fbFromUrl;
  }
  if (genericHandle) {
    const fbFromHandle = parseFacebook(genericHandle);
    if (fbFromHandle) return fbFromHandle;
    const igFromHandle = parseInstagram(genericHandle);
    if (igFromHandle) return igFromHandle;
  }

  // Also check bio/notes for inline instagram.com/facebook.com URLs or labeled Instagram @handles
  const combinedText = [lead.bio, lead.notes, lead.snippet].filter(Boolean).join(' ');
  const igInline = parseInstagram(combinedText);
  if (igInline) return igInline;
  const igLabeledMatch =
    /(?:instagram|insta|\big\b)\s*[:|-]?\s*@([a-zA-Z0-9._]{2,40})\b/i.exec(combinedText);
  if (igLabeledMatch && igLabeledMatch[1]) {
    const h = igLabeledMatch[1].replace(/^@+/, '');
    return {
      platform: 'instagram',
      handle: `@${h}`,
      url: `https://instagram.com/${h}`,
    };
  }
  const fbInline = parseFacebook(combinedText);
  if (fbInline) return fbInline;

  return { platform: null, handle: null, url: null };
}

function buildWhatsAppPitch(input: {
  clientName: string;
  contactName: string;
  niche: string;
  standardQuoteInr: number;
  serviceName: string;
  previewUrl: string | null;
  targetedShowcaseUrl: string;
  language: OmnichannelLanguage;
  senderName: string;
}): string {
  const quoteStr = `₹${formatInr(input.standardQuoteInr)}`;
  const previewLine = input.previewUrl
    ? ` Live preview: ${input.previewUrl} | More ${input.niche} demos: ${input.targetedShowcaseUrl}`
    : ` Live ${input.niche} demo & rates: ${input.targetedShowcaseUrl} — we build your custom live preview first, pay only if you love it.`;

  if (input.language === 'marathi') {
    return (
      `Namaskar ${input.contactName}! Me ${input.senderName} boltoy. ` +
      `${input.clientName} (${input.niche}) sathi amhi 100% AI-powered mobile website + 1-click WhatsApp booking banavto — Founding Client rate fakta ${quoteStr} (free hosting ₹0).` +
      `${previewLine} Ek quick free preview pathvu ka?`
    );
  }

  if (input.language === 'english') {
    return (
      `Hi ${input.contactName}, this is ${input.senderName}. ` +
      `We help local ${input.niche} businesses like ${input.clientName} get a fast mobile website with 1-click WhatsApp booking at Founding Client AI-automated agency pricing (${quoteStr}, ${FREE_HOSTING_DOMAIN_NOTE}).` +
      `${previewLine} Would you like me to send a quick free preview for ${input.clientName}?`
    );
  }

  // Default: crisp Hinglish (highest response rate for Pune/Maharashtra SMBs)
  return (
    `Namaskar ${input.contactName}! ${input.clientName} (${input.niche}) ke liye hum AI-powered mobile website + 1-click WhatsApp booking bana rahe hain — Founding Client rate sirf ${quoteStr} (zero office overhead, free hosting ₹0).` +
    `${previewLine} Kya main ${input.clientName} ka free live preview bheju?`
  );
}

function buildDualCallScript(input: {
  clientName: string;
  contactName: string;
  niche: string;
  standardQuoteInr: number;
  serviceName: string;
  targetedShowcaseUrl: string;
  senderName: string;
}): string {
  const quoteStr = `₹${formatInr(input.standardQuoteInr)}`;
  return [
    `[30-Second Calling Script — Marathi / English]`,
    `• Opening (Marathi): "Namaskar ${input.contactName}, me ${input.senderName} boltoy. Tumchya ${input.clientName} baddal 30 second bolu shakto ka?"`,
    `• Hook: "Aamhi Pune/Maharashtra madhlya ${input.niche} sathi mobile-friendly website aani 1-click WhatsApp booking banavto — AI-automated agency mule regular ₹25,000-₹35,000 chi website Founding Client rate fakta ${quoteStr} madhe milte (free hosting ₹0)."`,
    `• Zero-Risk Close (English/Marathi): "Aadhi tumhala live preview pathavto — aavadla tarach confirm kara. Tumcha WhatsApp number haach aahe ka, ki dusra number aahe?"`,
    `• Targeted Demo Link (send right after call): ${input.targetedShowcaseUrl}`,
  ].join('\n');
}

function buildSocialDmText(input: {
  clientName: string;
  contactName: string;
  niche: string;
  standardQuoteInr: number;
  previewUrl: string | null;
  targetedShowcaseUrl: string;
  senderName: string;
}): string {
  const quoteStr = `₹${formatInr(input.standardQuoteInr)}`;
  const previewBit = input.previewUrl
    ? ` Made a quick preview concept here: ${input.previewUrl} (Full ${input.niche} demo: ${input.targetedShowcaseUrl})`
    : ` Live ${input.niche} demo & rates: ${input.targetedShowcaseUrl} — happy to build a zero-risk custom live preview first!`;
  return (
    `Hi ${input.contactName}! Loved ${input.clientName}'s page. ` +
    `We run an AI-powered agency for ${input.niche} businesses — fast mobile website + 1-click WhatsApp booking at Founding Client pricing (${quoteStr}, free hosting ₹0).` +
    `${previewBit} Can I share a quick preview link? — ${input.senderName}`
  );
}

/**
 * Clean 1-link services showcase reply for Kabir (`sales-director`) & Priya (`sales-support`)
 * whenever a prospect asks "What other services do you offer?" or requests the full rate card.
 */
export function buildOtherServicesCatalogReply(input: {
  contactName?: string | null;
  clientName?: string | null;
  language?: OmnichannelLanguage;
  senderName?: string;
}): {
  showcaseUrl: string;
  subject: string;
  message: string;
} {
  const name = String(input.contactName || 'there').trim();
  const biz = String(input.clientName || 'your business').trim();
  const sender = String(input.senderName || 'Priya').trim();
  const lang = input.language ?? 'english';
  const subject = `All 13 Local Impulse-Buy Services & Rate Card — ${biz}`;

  if (lang === 'marathi') {
    return {
      showcaseUrl: PUBLIC_AGENCY_SHOWCASE_URL,
      subject,
      message: [
        `Namaskar ${name}!`,
        `Amchya 13 services (Boutique Websites ₹499 pasun, Multi-Page Websites, Google Maps SEO + Review QR, aani 6 Tamper-Proof QR Micro-Apps — Hotel Table Menu, Clinic Token Pass, Salon/Turf Booking, Coaching Demo Pass, MIDC Bulk Catalog, Real Estate EMI Showcase) yancha purna Rate Card ithe baghu shakta:`,
        PUBLIC_AGENCY_SHOWCASE_URL,
        `Kuthlihi service aavadli tar reply kara — aadhi free live preview pathavto!`,
        `— ${sender}`,
      ].join('\n'),
    };
  }

  if (lang === 'hinglish') {
    return {
      showcaseUrl: PUBLIC_AGENCY_SHOWCASE_URL,
      subject,
      message: [
        `Namaskar ${name}!`,
        `${biz} ke liye humari saari 13 Local Impulse-Buy services (Websites ₹499 setup + ₹299/mo Care se lekar Hotel QR Table Menu, Clinic Reception Pass, Salon/Gym Booking, Coaching Demo Pass, MIDC Bulk Catalog aur Real Estate EMI Showcase) ka live Rate Card yahan dekh sakte hain:`,
        PUBLIC_AGENCY_SHOWCASE_URL,
        `Jo bhi pasand aaye bas reply kar dijiye — pehle free live preview bhejenge!`,
        `— ${sender}`,
      ].join('\n'),
    };
  }

  return {
    showcaseUrl: PUBLIC_AGENCY_SHOWCASE_URL,
    subject,
    message: [
      `Hi ${name},`,
      '',
      `Here is our full 1-link catalog & Local Impulse-Buy Rate Card covering all 13 services for ${biz} (Boutique & Multi-Page Websites from ₹499 setup + ₹299/mo Care, Google Maps SEO + Review QR, WhatsApp Auto Follow-up, plus all 6 Tamper-Proof QR Micro-Apps):`,
      PUBLIC_AGENCY_SHOWCASE_URL,
      '',
      `Every service comes with a live preview first — just reply with whichever service fits best and we will prepare a preview for ${biz}.`,
      '',
      `Warm regards,`,
      sender,
    ].join('\n'),
  };
}

/**
 * Safe, zero-ban-risk omnichannel router:
 *   1. `EMAIL` -> Gmail draft/send after Owner 1-Click Approval
 *   2. `PHONE_WHATSAPP_DUAL` -> ALWAYS returns BOTH `[💬 Send on WhatsApp]` (`wa.me/91...`)
 *      AND clickable `+91...` + 30-second Marathi/English `call_script` in the SAME Telegram card
 *   3. `SOCIAL_DM_HANDOFF` -> Scans bio/snippet for hidden phone/email first (auto-upgrades to
 *      `PHONE_WHATSAPP_DUAL` if phone found); else returns copy-ready DM + `[📱 Open Profile & DM]`
 */
export function prepareOmnichannelOutreach(
  lead: OmnichannelLeadInput,
  options: PrepareOmnichannelOptions = {},
): OmnichannelOutreachPlan {
  const serviceId: AgencyServiceId = options.serviceId ?? 'boutique_website';
  const service = getPricingService(serviceId) ?? getPricingService('boutique_website')!;
  const language: OmnichannelLanguage = options.language ?? 'hinglish';
  const senderName = (options.senderName || 'Praduman').trim();

  const clientName = String(
    lead.clientName || lead.companyName || 'Local Business',
  ).trim();
  const contactName = String(lead.contactName || 'Sir/Ma\'am').trim();
  const niche = String(lead.niche || 'local business').trim();
  const previewUrl =
    (options.previewUrl ?? lead.previewUrl ?? '').trim() || null;

  const combinedBioText = [lead.bio, lead.notes, lead.snippet]
    .filter((s) => typeof s === 'string' && s.trim().length > 0)
    .join('\n');
  const bioExtracted = extractContactsFromBio(combinedBioText);

  const directEmail = isValidLeadEmail(lead.email)
    ? String(lead.email).trim().toLowerCase()
    : null;
  const resolvedEmail = directEmail ?? bioExtracted.email;

  const directPhone =
    normalizeIndianMobileE164(lead.whatsapp) ??
    normalizeIndianMobileE164(lead.phone);
  const resolvedPhone = directPhone ?? bioExtracted.phone;
  const social = normalizeSocialProfile(lead);
  const serviceTargetedUrl = buildTargetedAgencyShowcaseUrl(serviceId);
  const targetedShowcaseUrl =
    serviceId !== 'boutique_website' &&
    serviceTargetedUrl !== PUBLIC_AGENCY_SHOWCASE_URL
      ? serviceTargetedUrl
      : buildTargetedAgencyShowcaseUrl(niche);

  // =========================================================================
  // CHANNEL 1: EMAIL (Valid email exists -> Gmail approval pipeline)
  // =========================================================================
  if (resolvedEmail) {
    const emailSubject = `Quick website preview idea for ${clientName}`;
    const emailBody = [
      `Hi ${contactName},`,
      '',
      `I came across ${clientName} (${niche}) and would love to build a custom mobile website with 1-click WhatsApp booking for you.`,
      `Because we operate as a ${AGENCY_POSITIONING_TAGLINE}, our Founding Client quote for ${service.serviceName} is ₹${formatInr(service.standardQuoteInr)} (${FREE_HOSTING_DOMAIN_NOTE}).`,
      previewUrl
        ? `Preview link: ${previewUrl}`
        : `We create your live preview first — you only pay if you love it.`,
      '',
      `Would you like me to share a quick preview for ${clientName}?`,
      `Live industry demo & rate card: ${targetedShowcaseUrl}`,
      '',
      `Warm regards,`,
      senderName,
    ].join('\n');

    const telegramCardText = [
      `📧 Omnichannel Outreach Ready — EMAIL`,
      `Business: ${clientName} (${niche})`,
      `Contact: ${contactName} <${resolvedEmail}>`,
      `Quote: ₹${formatInr(service.standardQuoteInr)} (${service.serviceName})`,
      `Targeted Demo: ${targetedShowcaseUrl}`,
      `Next Step: Route through Owner 1-Click Gmail Approval (Vikrant).`,
      ``,
      `Subject: ${emailSubject}`,
    ].join('\n');

    return {
      ok: true,
      primary_channel: 'EMAIL',
      clientName,
      contactName,
      niche,
      serviceId: service.serviceId,
      standardQuoteInr: service.standardQuoteInr,
      email: resolvedEmail,
      whatsapp_e164: resolvedPhone?.digits ?? null,
      phone_e164: resolvedPhone?.e164 ?? null,
      phone_display: resolvedPhone?.display ?? null,
      wa_me_url: null,
      whatsapp_message: null,
      call_script: null,
      social_platform: social.platform,
      social_handle: social.handle,
      social_url: social.url,
      dm_text: null,
      email_subject: emailSubject,
      email_body: emailBody,
      public_showcase_url: PUBLIC_AGENCY_SHOWCASE_URL,
      targeted_showcase_url: targetedShowcaseUrl,
      upgradedFromSocialBio: false,
      telegramCardText,
      replyMarkup: null,
    };
  }

  // =========================================================================
  // CHANNEL 2: PHONE_WHATSAPP_DUAL (No email, any phone/mobile exists — direct or extracted from bio)
  // ALWAYS provides BOTH wa.me button AND clickable phone + 30-sec calling script in SAME card!
  // =========================================================================
  if (resolvedPhone) {
    const upgradedFromSocialBio = !directPhone && Boolean(bioExtracted.phone);
    const whatsappMessage = buildWhatsAppPitch({
      clientName,
      contactName,
      niche,
      standardQuoteInr: service.standardQuoteInr,
      serviceName: service.serviceName,
      previewUrl,
      targetedShowcaseUrl,
      language,
      senderName,
    });
    const waMeUrl = `https://wa.me/${resolvedPhone.digits}?text=${encodeURIComponent(whatsappMessage)}`;
    const callScript = buildDualCallScript({
      clientName,
      contactName,
      niche,
      standardQuoteInr: service.standardQuoteInr,
      serviceName: service.serviceName,
      targetedShowcaseUrl,
      senderName,
    });

    const buttons = [
      [
        {
          text: '💬 Send on WhatsApp',
          url: waMeUrl,
        },
      ],
    ];
    if (social.url) {
      buttons.push([
        {
          text: '📱 Open Profile',
          url: social.url,
        },
      ]);
    }
    const replyMarkup: TelegramInlineKeyboardMarkup = {
      inline_keyboard: buttons,
    };

    const telegramCardText = [
      `📲 Omnichannel Outreach Ready — PHONE + WHATSAPP DUAL${upgradedFromSocialBio ? ' (Upgraded from Bio Phone)' : ''}`,
      `Business: ${clientName} (${niche})`,
      `Contact: ${contactName}`,
      `Phone (Click to Call): ${resolvedPhone.e164} (${resolvedPhone.display})`,
      `Quote: ₹${formatInr(service.standardQuoteInr)} (${service.serviceName} — ${FREE_HOSTING_DOMAIN_NOTE})`,
      `Targeted Demo: ${targetedShowcaseUrl}`,
      social.handle ? `Social: ${social.handle}` : '',
      ``,
      `💬 WhatsApp Pitch (pre-filled in button below):`,
      whatsappMessage,
      ``,
      `📞 If not on WhatsApp, call ${resolvedPhone.e164} immediately:`,
      callScript,
    ]
      .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
      .join('\n');

    return {
      ok: true,
      primary_channel: 'PHONE_WHATSAPP_DUAL',
      clientName,
      contactName,
      niche,
      serviceId: service.serviceId,
      standardQuoteInr: service.standardQuoteInr,
      email: null,
      whatsapp_e164: resolvedPhone.digits,
      phone_e164: resolvedPhone.e164,
      phone_display: resolvedPhone.display,
      wa_me_url: waMeUrl,
      whatsapp_message: whatsappMessage,
      call_script: callScript,
      social_platform: social.platform,
      social_handle: social.handle,
      social_url: social.url,
      dm_text: null,
      email_subject: null,
      email_body: null,
      public_showcase_url: PUBLIC_AGENCY_SHOWCASE_URL,
      targeted_showcase_url: targetedShowcaseUrl,
      upgradedFromSocialBio,
      telegramCardText,
      replyMarkup,
    };
  }

  // =========================================================================
  // CHANNEL 3: SOCIAL_DM_HANDOFF (No email, no phone -> Instagram / Facebook DM)
  // =========================================================================
  if (social.url && social.handle) {
    const dmText = buildSocialDmText({
      clientName,
      contactName,
      niche,
      standardQuoteInr: service.standardQuoteInr,
      previewUrl,
      targetedShowcaseUrl,
      senderName,
    });
    const replyMarkup: TelegramInlineKeyboardMarkup = {
      inline_keyboard: [
        [
          {
            text: '📱 Open Profile & DM',
            url: social.url,
          },
        ],
      ],
    };
    const telegramCardText = [
      `📱 Omnichannel Outreach Ready — SOCIAL DM HANDOFF (${social.platform === 'facebook' ? 'Facebook' : 'Instagram'})`,
      `Business: ${clientName} (${niche})`,
      `Profile: ${social.handle} (${social.url})`,
      `Quote: ₹${formatInr(service.standardQuoteInr)} (${service.serviceName})`,
      `Targeted Demo: ${targetedShowcaseUrl}`,
      ``,
      `Copy-Ready DM:`,
      dmText,
    ].join('\n');

    return {
      ok: true,
      primary_channel: 'SOCIAL_DM_HANDOFF',
      clientName,
      contactName,
      niche,
      serviceId: service.serviceId,
      standardQuoteInr: service.standardQuoteInr,
      email: null,
      whatsapp_e164: null,
      phone_e164: null,
      phone_display: null,
      wa_me_url: null,
      whatsapp_message: null,
      call_script: null,
      social_platform: social.platform,
      social_handle: social.handle,
      social_url: social.url,
      dm_text: dmText,
      email_subject: null,
      email_body: null,
      public_showcase_url: PUBLIC_AGENCY_SHOWCASE_URL,
      targeted_showcase_url: targetedShowcaseUrl,
      upgradedFromSocialBio: false,
      telegramCardText,
      replyMarkup,
    };
  }

  return {
    ok: false,
    primary_channel: 'NONE',
    clientName,
    contactName,
    niche,
    serviceId: service.serviceId,
    standardQuoteInr: service.standardQuoteInr,
    email: null,
    whatsapp_e164: null,
    phone_e164: null,
    phone_display: null,
    wa_me_url: null,
    whatsapp_message: null,
    call_script: null,
    social_platform: null,
    social_handle: null,
    social_url: null,
    dm_text: null,
    email_subject: null,
    email_body: null,
    public_showcase_url: PUBLIC_AGENCY_SHOWCASE_URL,
    targeted_showcase_url: targetedShowcaseUrl,
    upgradedFromSocialBio: false,
    telegramCardText: `⚠️ No reachable email, phone/WhatsApp, or social profile found for ${clientName}.`,
    replyMarkup: null,
    error: `No valid email, phone/WhatsApp, or Instagram/Facebook profile found for "${clientName}".`,
  };
}

/**
 * Resolves a lead or deal from SQLite by ID, computes the optimal omnichannel outreach plan,
 * persists `primary_channel`, `whatsapp_e164`, and `social_handle` safely back to SQLite,
 * and optionally sends the Telegram HQ card via Vikrant.
 */
export async function prepareOutreachForLeadOrDeal(
  orchestrator: CorpOSOrchestrator,
  leadOrDealId: string,
  options: PrepareOmnichannelOptions & {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
    sendTelegram?: boolean;
  } = {},
): Promise<{
  ok: boolean;
  targetType: 'deal' | 'lead' | null;
  targetId: string;
  plan: OmnichannelOutreachPlan | null;
  telegramSent: boolean;
  error?: string;
}> {
  if (typeof orchestrator.reloadFromStorage === 'function') {
    orchestrator.reloadFromStorage();
  }

  const id = String(leadOrDealId || '').trim();
  const state = orchestrator.getState();
  const deal: AgencyDeal | undefined = (state.agencyDeals || []).find(
    (d) => d.dealId === id || d.leadId === id,
  );
  const lead: CrmLead | undefined = (state.crmLeads || []).find(
    (l) => l.leadId === id,
  );

  if (!deal && !lead) {
    return {
      ok: false,
      targetType: null,
      targetId: id,
      plan: null,
      telegramSent: false,
      error: `Lead or deal not found: "${id}"`,
    };
  }

  const env =
    options.env ??
    (typeof process !== 'undefined' && process.env
      ? (process.env as Record<string, string | undefined>)
      : {});
  const senderName =
    options.senderName || String(env.CORPOS_PAYEE_NAME || '').trim() || 'Praduman';

  let plan: OmnichannelOutreachPlan;
  let targetType: 'deal' | 'lead';
  let targetId: string;

  if (deal) {
    targetType = 'deal';
    targetId = deal.dealId;
    plan = prepareOmnichannelOutreach(
      {
        dealId: deal.dealId,
        leadId: deal.leadId,
        clientName: deal.clientName,
        contactName: deal.contactName,
        niche: deal.niche,
        email: deal.contactEmail,
        whatsapp: deal.whatsappE164 || deal.clientBrief?.whatsapp_number || null,
        socialHandle: deal.socialHandle || null,
        notes: [deal.requirementsText, lead?.notes].filter(Boolean).join('\n'),
      },
      { ...options, senderName },
    );

    const updatedDeal: AgencyDeal = {
      ...deal,
      primaryChannel: plan.primary_channel,
      whatsappE164: plan.whatsapp_e164 ?? deal.whatsappE164 ?? null,
      socialHandle: plan.social_handle ?? deal.socialHandle ?? null,
      updatedAt: nowIso(),
    };
    await orchestrator.storage.upsertAgencyDeal(updatedDeal);
  } else {
    targetType = 'lead';
    targetId = lead!.leadId;
    plan = prepareOmnichannelOutreach(
      {
        leadId: lead!.leadId,
        companyName: lead!.companyName,
        contactName: lead!.contactName,
        whatsapp: lead!.whatsappE164 || null,
        socialHandle: lead!.socialHandle || null,
        notes: lead!.notes,
      },
      { ...options, senderName },
    );

    const updatedLead: CrmLead = {
      ...lead!,
      primaryChannel: plan.primary_channel,
      whatsappE164: plan.whatsapp_e164 ?? lead!.whatsappE164 ?? null,
      socialHandle: plan.social_handle ?? lead!.socialHandle ?? null,
      updatedAt: nowIso(),
    };
    await orchestrator.storage.upsertCrmLead(updatedLead);
  }

  await orchestrator.appendAudit({
    actorId: 'sales-prospector',
    eventType: 'OMNICHANNEL_OUTREACH_PREPARED',
    targetId,
    outcome: plan.ok ? 'ALLOW' : 'INFO',
    details: `Prepared ${plan.primary_channel} outreach for ${plan.clientName} (${targetType}:${targetId}, wa=${plan.whatsapp_e164 ? 'yes' : 'no'}, social=${plan.social_handle ?? 'none'}).`,
  });

  let telegramSent = false;
  const botToken = String(env.CORPOS_TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(env.CORPOS_TELEGRAM_CHAT_ID || '').trim();
  const offlineBlocked = env.CORPOS_OFFLINE_ONLY === '1' && !options.fetchImpl;
  if (options.sendTelegram && plan.ok && botToken && chatId && !offlineBlocked) {
    const fetchImpl = options.fetchImpl ?? fetch;
    try {
      const payload: Record<string, unknown> = {
        chat_id: chatId,
        text: plan.telegramCardText,
        disable_web_page_preview: true,
      };
      if (plan.replyMarkup) {
        payload.reply_markup = plan.replyMarkup;
      }
      const res = await fetchImpl(
        `https://api.telegram.org/bot${botToken}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      telegramSent = res.ok;
    } catch {
      telegramSent = false;
    }
  }

  return {
    ok: plan.ok,
    targetType,
    targetId,
    plan,
    telegramSent,
    error: plan.error,
  };
}
