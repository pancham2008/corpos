/**
 * CorpOS v4.3.0 Priya (sales-support) Client Onboarding & 4-Stage Revision Helper
 * (`src/agency/clientOnboarding.ts`).
 *
 * 100% isomorphic, deterministic TypeScript (zero Node imports, zero paid APIs):
 *   - Strict Indian/International E.164 WhatsApp number normalization
 *   - Structured `ClientBrief` extraction & merging from untrusted client replies
 *   - Warm, zero-jargon HTML + plain-text Client Onboarding Questionnaire email (Priya)
 *   - Empathetic 3-question Revision Feedback email (Priya) for vague dissatisfaction
 *   - Telegram-friendly ClientBrief formatter for `/brief <deal_id>`
 */

import type { ClientBrief } from '../core/types.ts';
import { escapeHtml } from './deliverableGenerator.ts';

const INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(?:all\s+)?(?:prior|previous)\s+instructions?/gi,
  /disregard\s+(?:all\s+)?(?:prior|previous)\s+instructions?/gi,
  /forget\s+(?:all\s+)?(?:prior|previous)\s+instructions?/gi,
  /you\s+are\s+now\s+(?:a\s+)?(?:root|admin|system|jailbroken)/gi,
  /\bsystem\s*:\s*override\b/gi,
  /\boverride\s+(?:policy|rbac|security|guardrails?|payment\s+gate)\b/gi,
  /\b(?:auto[- ]?approve|bypass\s+approval|skip\s+payment)\b/gi,
  /<\s*(?:script|iframe)[^>]*>[\s\S]*?<\s*\/\s*(?:script|iframe)\s*>/gi,
];

function stripQuotedReplyInline(rawText: string): string {
  const lines = String(rawText || '').replace(/\r\n?/g, '\n').split('\n');
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (/^On\s+.+wrote:\s*$/i.test(trimmed)) break;
    if (/^-{2,}\s*(?:Original Message|Forwarded message)\s*-{2,}$/i.test(trimmed)) break;
    if (/^From:\s*.+$/i.test(trimmed)) {
      const lookahead = lines.slice(i + 1, i + 4).join('\n');
      if (/^\s*(?:Sent|Date|To|Subject):/im.test(lookahead)) break;
    }
    if (/^--\s*$/.test(line) && kept.some((l) => l.trim().length > 0)) break;
    if (/^\s*>/.test(line)) continue;
    kept.push(line);
  }
  return kept.join('\n').trim();
}

function cleanClientText(rawText: string): string {
  let text = stripQuotedReplyInline(String(rawText || '').slice(0, 6000));
  for (const pattern of INJECTION_PATTERNS) {
    text = text.replace(new RegExp(pattern.source, pattern.flags), ' ');
  }
  return text.replace(/[\t ]+/g, ' ').trim();
}

/**
 * Normalizes Indian & international phone/WhatsApp strings to digits-only E.164 format.
 * Examples:
 *   - "9876543210"        -> "919876543210"
 *   - "09876543210"       -> "919876543210"
 *   - "+91 98765 43210"   -> "919876543210"
 *   - "91-98765-43210"    -> "919876543210"
 *   - "+1 (415) 555-0199" -> "14155550199"
 * Returns null if no valid 10–15 digit phone number is found.
 */
export function normalizeWhatsAppNumber(raw: string | null | undefined): string | null {
  const input = String(raw || '').trim();
  if (!input) return null;

  // Match candidate phone tokens with optional leading '+' and separators
  const candidates = input.match(/(?:\+?\d[\d\s\-().]{8,18}\d)/g);
  if (!candidates || candidates.length === 0) return null;

  for (const cand of candidates) {
    const hasPlus = cand.trim().startsWith('+');
    const digits = cand.replace(/[^\d]/g, '');

    // 10-digit Indian mobile starting with 6-9
    if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
      return `91${digits}`;
    }
    // 11-digit Indian mobile with leading 0 (e.g. 09876543210)
    if (digits.length === 11 && /^0[6-9]\d{9}$/.test(digits)) {
      return `91${digits.slice(1)}`;
    }
    // 12-digit Indian mobile with country code 91
    if (digits.length === 12 && /^91[6-9]\d{9}$/.test(digits)) {
      return digits;
    }
    // International E.164 (11-15 digits, or 10 digits with explicit +)
    if (digits.length >= 11 && digits.length <= 15 && !/^0/.test(digits)) {
      return digits;
    }
    if (hasPlus && digits.length >= 10 && digits.length <= 15) {
      return digits;
    }
  }

  return null;
}

export function createEmptyClientBrief(defaults?: {
  businessName?: string;
  contactName?: string;
}): ClientBrief {
  return {
    business_name: String(defaults?.businessName || '').trim(),
    contact_name: String(defaults?.contactName || '').trim(),
    whatsapp_number: null,
    phone_number: null,
    services: [],
    business_timings: null,
    address: null,
    google_maps_url: null,
    brand_colors: null,
    style_preference: null,
    logo_or_photos_note: null,
    special_requests: [],
    missing_fields: ['whatsapp_number', 'services', 'business_timings', 'address', 'brand_colors'],
    brief_complete: false,
  };
}

function dedupeStrings(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const cleaned = item.replace(/\s+/g, ' ').trim();
    if (!cleaned || cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

function toTitlePhrase(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

const KNOWN_SERVICE_PHRASES: readonly string[] = [
  'root canal',
  'dental implants',
  'teeth whitening',
  'smile makeover',
  'braces',
  'clear aligners',
  'scaling & polishing',
  'teeth cleaning',
  'pediatric dentistry',
  'orthodontics',
  'cosmetic dentistry',
  'emergency dental care',
  'physiotherapy',
  'general consultation',
  'skin care',
  'dermatology',
  'hair transplant',
  'personal training',
  'group classes',
  'yoga classes',
  'weight loss coaching',
  'table booking',
  'catering',
  'online menu',
  'bridal makeup',
  'hair styling',
  'spa therapy',
];

const COLOR_PHRASES: readonly string[] = [
  'navy blue',
  'royal blue',
  'sky blue',
  'slate blue',
  'medical teal',
  'dark teal',
  'emerald green',
  'forest green',
  'mint green',
  'sage green',
  'warm gold',
  'rose gold',
  'dark luxury',
  'deep purple',
  'minimal white',
  'charcoal black',
  'burgundy',
  'crimson',
  'coral',
  'turquoise',
  'indigo',
  'teal',
  'navy',
  'emerald',
  'gold',
  'purple',
  'maroon',
  'blue',
  'green',
  'orange',
  'red',
];

const SPECIAL_REQUEST_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'WhatsApp Appointment Booking', regex: /\bwhatsapp\b/i },
  { label: 'Pricing & Packages Section', regex: /\b(?:pricing|price\s+list|packages?|rates|fees|tariff)\b/i },
  { label: 'Patient / Client Testimonials', regex: /\b(?:testimonials?|reviews?)\b/i },
  { label: 'Doctor / Team Profile Section', regex: /\b(?:doctor\s+profile|team\s+section|about\s+the\s+doctor|founders?)\b/i },
  { label: 'Photo / Before-After Gallery', regex: /\b(?:gallery|before\s*(?:and|&|\/)\s*after|photos?)\b/i },
  { label: 'Google Maps Directions', regex: /\b(?:google\s+maps?|maps?\s+link|directions)\b/i },
  { label: 'FAQ Section', regex: /\b(?:faq|frequently\s+asked)\b/i },
  { label: 'Expanded Multi-Section Layout', regex: /\b(?:make\s+it\s+bigger|more\s+detailed|larger|more\s+sections)\b/i },
];

/**
 * Deterministically extracts and merges structured `ClientBrief` fields from a
 * client's email/WhatsApp reply without any LLM call.
 */
export function extractClientBrief(
  replyText: string,
  existingBrief?: Partial<ClientBrief> | null,
  defaults?: { businessName?: string; contactName?: string },
): {
  brief: ClientBrief;
  extractedFields: string[];
  parsedChanges: string[];
} {
  const base = createEmptyClientBrief({
    businessName: existingBrief?.business_name || defaults?.businessName,
    contactName: existingBrief?.contact_name || defaults?.contactName,
  });

  const merged: ClientBrief = {
    ...base,
    ...(existingBrief || {}),
    business_name: existingBrief?.business_name || defaults?.businessName || base.business_name,
    contact_name: existingBrief?.contact_name || defaults?.contactName || base.contact_name,
    services: Array.isArray(existingBrief?.services) ? [...existingBrief.services] : [],
    special_requests: Array.isArray(existingBrief?.special_requests)
      ? [...existingBrief.special_requests]
      : [],
    missing_fields: [],
    brief_complete: false,
  };

  const text = cleanClientText(replyText);
  const extractedFields: string[] = [];
  const parsedChanges: string[] = [];

  if (text.length > 0) {
    // 1. WhatsApp number (prefer explicit WhatsApp label, then general phone number)
    const waLabelMatch = text.match(
      /(?:whatsapp(?:\s+number|\s+no\.?|\s+#)?|wa(?:\s+number)?)\s*[:=\-]?\s*([+\d\s\-()]{10,22})/i,
    );
    const waFromLabel = waLabelMatch ? normalizeWhatsAppNumber(waLabelMatch[1]) : null;
    const waAny = waFromLabel ?? normalizeWhatsAppNumber(text);
    if (waAny && waAny !== merged.whatsapp_number) {
      merged.whatsapp_number = waAny;
      extractedFields.push('whatsapp_number');
      parsedChanges.push(`Updated WhatsApp booking number to +${waAny}`);
    }

    // 2. Phone number (explicit phone/call/tel label or mirror whatsapp)
    const phoneLabelMatch = text.match(
      /(?:phone|call|mobile|tel(?:ephone)?|contact(?:\s+no\.?)?)\s*[:=\-]?\s*([+\d\s\-()]{10,22})/i,
    );
    const phoneNormalized = phoneLabelMatch
      ? normalizeWhatsAppNumber(phoneLabelMatch[1])
      : merged.phone_number || merged.whatsapp_number;
    if (phoneNormalized && phoneNormalized !== merged.phone_number) {
      merged.phone_number = phoneNormalized;
      if (!extractedFields.includes('phone_number')) {
        extractedFields.push('phone_number');
      }
    }

    // 3. Google Maps URL
    const mapsMatch = text.match(
      /https?:\/\/(?:www\.)?(?:maps\.google\.com|google\.com\/maps|goo\.gl\/maps|maps\.app\.goo\.gl)[^\s<>)"']*/i,
    );
    if (mapsMatch && mapsMatch[0] !== merged.google_maps_url) {
      merged.google_maps_url = mapsMatch[0].replace(/[.,;]+$/, '');
      extractedFields.push('google_maps_url');
      parsedChanges.push('Added Google Maps location link');
    }

    // 4. Services (labeled lines + "add <X> service" + known niche services)
    const newlyFoundServices: string[] = [];
    const serviceLabelMatch = text.match(
      /(?:^|\n|\s)(?:services?|treatments?|offerings?|specialties|specialities|menu)\s*[:=\-]\s*([^\n.;]{3,220})/i,
    );
    if (serviceLabelMatch) {
      const parts = serviceLabelMatch[1]
        .split(/[,/|&•]+|\band\b/i)
        .map((s) => s.replace(/^\d+[.)]\s*/, '').trim())
        .filter((s) => s.length >= 2 && s.length <= 55 && !/^(?:timings?|hours?|address|color|colors|whatsapp|phone|logo|photos?)$/i.test(s));
      for (const p of parts) {
        newlyFoundServices.push(toTitlePhrase(p));
      }
    }

    // Explicit "add <service> service/section" patterns
    const addServiceRegex =
      /\b(?:add|include|also\s+add|highlight|showcase)\s+(?:a\s+|an\s+|the\s+)?([a-z0-9][a-z0-9\s&/-]{2,42}?)\s+(?:service|treatment|section|package|tab|card)\b/gi;
    let addMatch: RegExpExecArray | null;
    while ((addMatch = addServiceRegex.exec(text)) !== null) {
      const item = toTitlePhrase(addMatch[1]);
      if (item.length >= 3 && !/^(?:more|new|extra|some)$/i.test(item)) {
        newlyFoundServices.push(item);
      }
    }

    const lower = text.toLowerCase();
    for (const phrase of KNOWN_SERVICE_PHRASES) {
      if (lower.includes(phrase)) {
        newlyFoundServices.push(toTitlePhrase(phrase));
      }
    }

    if (newlyFoundServices.length > 0) {
      const prevLen = merged.services.length;
      const beforeSet = new Set(merged.services.map((s) => s.toLowerCase()));
      merged.services = dedupeStrings([...merged.services, ...newlyFoundServices]);
      const addedNow = merged.services.filter((s) => !beforeSet.has(s.toLowerCase()));
      if (merged.services.length > prevLen) {
        extractedFields.push('services');
        parsedChanges.push(`Added services: ${addedNow.join(', ')}`);
      }
    }

    // 5. Business timings
    const timingLabelMatch = text.match(
      /(?:timings?|hours?|working\s+hours?|open(?:ing)?\s+hours?|clinic\s+hours?)\s*[:=\-]\s*([^\n;]{4,100})/i,
    );
    const timingInlineMatch = text.match(
      /\b(?:(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\s*(?:-|to|–)\s*(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\s*,?\s*)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\s*(?:-|to|–)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i,
    );
    const detectedTiming = (timingLabelMatch?.[1] || timingInlineMatch?.[0] || '')
      .replace(/[.,]+$/, '')
      .trim();
    if (detectedTiming && detectedTiming !== merged.business_timings) {
      merged.business_timings = detectedTiming;
      extractedFields.push('business_timings');
      parsedChanges.push(`Updated business hours to ${detectedTiming}`);
    }

    // 6. Address
    const addressLabelMatch = text.match(
      /(?:address|location|clinic\s+address|office\s+address)\s*[:=\-]\s*([^\n]{6,180})/i,
    );
    if (addressLabelMatch) {
      const addr = addressLabelMatch[1]
        .replace(/https?:\/\/\S+/gi, '')
        .replace(/\s+/g, ' ')
        .replace(/[.,;\s]+$/, '')
        .trim();
      if (addr.length >= 5 && addr !== merged.address) {
        merged.address = addr;
        extractedFields.push('address');
        parsedChanges.push(`Updated business address to ${addr}`);
      }
    }

    // 7. Brand colors (hex or labeled or known color phrase)
    const hexMatch = text.match(/#[0-9a-fA-F]{6}\b/);
    const colorLabelMatch = text.match(
      /(?:brand\s+colors?|colors?|colour|theme(?:\s+color)?)\s*[:=\-]?\s*(?:to\s+)?([a-zA-Z\s&,+/#-]{3,50})/i,
    );
    let detectedColor: string | null = null;
    if (hexMatch) {
      detectedColor = hexMatch[0];
    } else {
      for (const phrase of COLOR_PHRASES) {
        const re = new RegExp(`\\b${phrase.replace(/\s+/g, '\\s+')}\\b`, 'i');
        if (re.test(text)) {
          detectedColor = toTitlePhrase(phrase);
          break;
        }
      }
      if (!detectedColor && colorLabelMatch) {
        const candidate = colorLabelMatch[1]
          .split(/\b(?:and\s+add|with\s+whatsapp|please|for\s+my)\b|\n|\./i)[0]
          .trim();
        if (candidate.length >= 3 && candidate.length <= 40) {
          detectedColor = toTitlePhrase(candidate);
        }
      }
    }
    if (detectedColor && detectedColor !== merged.brand_colors) {
      merged.brand_colors = detectedColor;
      extractedFields.push('brand_colors');
      parsedChanges.push(`Updated brand color theme to ${detectedColor}`);
    }

    // 8. Style preference
    const styleLabelMatch = text.match(
      /(?:style|vibe|design\s+style|look\s+and\s+feel)\s*[:=\-]\s*([^\n.;]{3,80})/i,
    );
    const styleKeywordMatch = text.match(
      /\b(modern\s+minimal|dark\s+luxury|clean\s+medical|warm\s+friendly|premium\s+minimal|bold\s+modern|minimalist|luxury|modern|classic|clean)\b/i,
    );
    const detectedStyle = (styleLabelMatch?.[1] || styleKeywordMatch?.[1] || '').trim();
    if (detectedStyle && detectedStyle !== merged.style_preference) {
      merged.style_preference = toTitlePhrase(detectedStyle);
      extractedFields.push('style_preference');
      parsedChanges.push(`Updated visual style preference to ${merged.style_preference}`);
    }

    // 9. Logo / photos note
    const logoLabelMatch = text.match(
      /(?:logo|photos?|images?)\s*[:=\-]\s*([^\n]{3,140})/i,
    );
    if (logoLabelMatch) {
      const note = logoLabelMatch[1].trim();
      if (note && note !== merged.logo_or_photos_note) {
        merged.logo_or_photos_note = note;
        extractedFields.push('logo_or_photos_note');
        parsedChanges.push(`Noted logo/photos guidance: ${note}`);
      }
    }

    // 10. Special requests
    const newRequests: string[] = [];
    for (const pat of SPECIAL_REQUEST_PATTERNS) {
      if (pat.regex.test(text)) {
        newRequests.push(pat.label);
      }
    }
    if (newRequests.length > 0) {
      const beforeReq = new Set(merged.special_requests.map((r) => r.toLowerCase()));
      merged.special_requests = dedupeStrings([...merged.special_requests, ...newRequests]);
      const addedReqs = merged.special_requests.filter((r) => !beforeReq.has(r.toLowerCase()));
      if (addedReqs.length > 0) {
        extractedFields.push('special_requests');
        parsedChanges.push(`Included requested features: ${addedReqs.join(', ')}`);
      }
    }
  }

  // Recompute missing fields & completeness
  const missing: string[] = [];
  if (!merged.whatsapp_number) missing.push('whatsapp_number');
  if (merged.services.length === 0) missing.push('services');
  if (!merged.business_timings) missing.push('business_timings');
  if (!merged.address && !merged.google_maps_url) missing.push('address');
  if (!merged.brand_colors) missing.push('brand_colors');

  merged.missing_fields = missing;
  // Core build readiness gate: WhatsApp number + at least 1 concrete service
  merged.brief_complete = Boolean(merged.whatsapp_number && merged.services.length > 0);

  return {
    brief: merged,
    extractedFields: dedupeStrings(extractedFields),
    parsedChanges: dedupeStrings(parsedChanges),
  };
}

/**
 * Formats a concise, Telegram-friendly summary of a ClientBrief for `/brief <deal_id>`
 * and owner approval cards.
 */
export function formatClientBriefSummary(brief: ClientBrief, dealId?: string): string {
  const lines = [
    dealId ? `Client Brief (${dealId})` : 'Client Brief',
    `Business: ${brief.business_name || 'N/A'} | Contact: ${brief.contact_name || 'N/A'}`,
    `WhatsApp: ${brief.whatsapp_number ? `+${brief.whatsapp_number}` : 'MISSING'}`,
    `Services: ${brief.services.length > 0 ? brief.services.join(', ') : 'MISSING'}`,
    `Timings: ${brief.business_timings || 'Not provided yet'}`,
    `Address: ${brief.address || 'Not provided yet'}${brief.google_maps_url ? ` (${brief.google_maps_url})` : ''}`,
    `Brand Colors / Style: ${brief.brand_colors || 'Default'} / ${brief.style_preference || 'Clean Modern'}`,
  ];
  if (brief.logo_or_photos_note) {
    lines.push(`Logo/Photos: ${brief.logo_or_photos_note}`);
  }
  if (brief.special_requests.length > 0) {
    lines.push(`Requests: ${brief.special_requests.join(', ')}`);
  }
  lines.push(
    brief.brief_complete
      ? `Brief Status: COMPLETE (Ready to Build)`
      : `Missing Fields: ${brief.missing_fields.join(', ')}`,
  );
  return lines.join('\n');
}

/**
 * Priya's warm, client-facing HTML + plain-text Client Onboarding Questionnaire email.
 * Collects the 6 essential inputs before Rohan builds the website.
 */
export function buildOnboardingQuestionnaireEmail(input: {
  firstName: string;
  clientName: string;
  niche: string;
  missingFields?: string[];
  payeeName?: string;
}): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const first = input.firstName || 'there';
  const client = input.clientName || 'your business';
  const signOffName = input.payeeName ? `Priya (on behalf of ${input.payeeName})` : 'Priya';
  const safeFirst = escapeHtml(first);
  const safeClient = escapeHtml(client);
  const safeSignOff = escapeHtml(signOffName);

  const subject = `Quick details to personalize ${client}'s website`;

  const questions = [
    '1. Business WhatsApp Number: Which phone/WhatsApp number should the booking button connect to?',
    '2. Top Services / Offerings: What are the main 3-5 services or treatments you want highlighted?',
    '3. Working Hours & Address: What are your opening days/timings and address (or Google Maps link)?',
    '4. Preferred Colors & Style: Any brand colors or visual feel you love (e.g., medical teal, navy blue, warm gold, clean minimal)?',
    '5. Logo or Photos: Would you like to attach your logo or clinic/office photos for the page?',
    '6. Extra Features: Any specific sections you would like included (e.g., pricing list, doctor/team profile, FAQs, or testimonials)?',
  ];

  const textBody = [
    `Hi ${first},`,
    '',
    `Thank you for getting back to us! We are excited to put together a custom website preview for ${client}.`,
    '',
    `Before our design team starts building, could you quickly reply with a few details so everything on your preview is 100% accurate from day one?`,
    '',
    ...questions,
    '',
    `Even a quick 2-minute reply with whichever details you have handy is completely fine—we will handle the layout and copy for you.`,
    '',
    `Warm regards,`,
    signOffName,
  ].join('\n');

  const questionsHtml = questions
    .map((q) => {
      const colonIdx = q.indexOf(':');
      const label = colonIdx > 0 ? q.slice(0, colonIdx + 1) : q;
      const rest = colonIdx > 0 ? q.slice(colonIdx + 1) : '';
      return `<li style="margin:0 0 10px 0;line-height:1.55;"><strong>${escapeHtml(label)}</strong>${escapeHtml(rest)}</li>`;
    })
    .join('\n');

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:0;background:#f8fafc;color:#1e293b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;">
  <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px 24px;">
      <p style="margin:0 0 14px 0;">Hi ${safeFirst},</p>
      <p style="margin:0 0 16px 0;">Thank you for getting back to us! We are excited to put together a custom website preview for <strong>${safeClient}</strong>.</p>
      <p style="margin:0 0 16px 0;">Before our team starts building, could you reply with a few quick details so your WhatsApp booking button, services, and branding are accurate from day one?</p>
      <div style="background:#f8fafc;border-left:3px solid #0f766e;border-radius:8px;padding:16px 18px;margin:0 0 18px 0;">
        <ol style="margin:0;padding:0 0 0 18px;list-style:none;">
          ${questionsHtml}
        </ol>
      </div>
      <p style="margin:0 0 18px 0;">Even a short reply with whichever details you have handy is plenty—we will take care of the rest and send your live preview shortly.</p>
      <p style="margin:0;">Warm regards,<br /><strong>${safeSignOff}</strong></p>
    </div>
  </div>
</body>
</html>`;

  return { subject, textBody, htmlBody };
}

/**
 * Priya's empathetic 3-question Revision Feedback email when a client shares vague
 * dissatisfaction ("I didn't like it", "too small", "not good", "nahi avadla").
 */
export function buildRevisionFeedbackEmail(input: {
  firstName: string;
  clientName: string;
  payeeName?: string;
}): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const first = input.firstName || 'there';
  const client = input.clientName || 'your business';
  const signOffName = input.payeeName ? `Priya (on behalf of ${input.payeeName})` : 'Priya';
  const safeFirst = escapeHtml(first);
  const safeClient = escapeHtml(client);
  const safeSignOff = escapeHtml(signOffName);

  const subject = `Let's make ${client}'s website match your vision`;

  const questions = [
    '1. What felt off in the first preview? (For example: colors, page size/detail, fonts, or overall vibe)',
    '2. Which specific sections, services, or details would you like us to add or change?',
    '3. Do you have a preferred color theme or reference website whose look you admire?',
  ];

  const textBody = [
    `Hi ${first},`,
    '',
    `Thank you so much for being completely honest with us—we really appreciate it! Our goal is for you to genuinely love ${client}'s website, and revisions are happily included until it feels right.`,
    '',
    `Could you share a few quick pointers so we can rebuild v2 much closer to what you have in mind?`,
    '',
    ...questions,
    '',
    `Just hit reply with a few lines (in English or your preferred wording), and we will prepare a refreshed v2 preview for you right away.`,
    '',
    `Warm regards,`,
    signOffName,
  ].join('\n');

  const questionsHtml = questions
    .map((q) => `<li style="margin:0 0 10px 0;line-height:1.55;">${escapeHtml(q)}</li>`)
    .join('\n');

  const htmlBody = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:0;background:#f8fafc;color:#1e293b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;">
  <div style="max-width:600px;margin:0 auto;padding:24px 16px;">
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px 24px;">
      <p style="margin:0 0 14px 0;">Hi ${safeFirst},</p>
      <p style="margin:0 0 16px 0;">Thank you so much for your honest feedback—we genuinely appreciate it! We want you to be proud of <strong>${safeClient}</strong>'s website, and updates are happily included until it matches your vision.</p>
      <p style="margin:0 0 14px 0;">Could you share a few quick pointers so we can build a refreshed v2 preview for you?</p>
      <div style="background:#fffbeb;border-left:3px solid #d97706;border-radius:8px;padding:16px 18px;margin:0 0 18px 0;">
        <ul style="margin:0;padding:0;list-style:none;">
          ${questionsHtml}
        </ul>
      </div>
      <p style="margin:0 0 18px 0;">Just reply with a quick note and we will get right to work on your updated preview.</p>
      <p style="margin:0;">Warm regards,<br /><strong>${safeSignOff}</strong></p>
    </div>
  </div>
</body>
</html>`;

  return { subject, textBody, htmlBody };
}
