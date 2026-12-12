/**
 * CorpOS v4.6.0 Priya (sales-support) Client Onboarding & Indian Multilingual Entity Parser
 * (`src/agency/clientOnboarding.ts`).
 *
 * 100% isomorphic, deterministic TypeScript (zero Node imports, zero paid APIs):
 *   - Strict Indian/International E.164 WhatsApp number normalization (ASCII + Devanagari digits)
 *   - Strict multilingual field-label lookahead boundaries (zero field bleed on flattened single-line replies)
 *   - Indian / Maharashtra / Marathi / Hindi / Hinglish geographic & entity common-sense guard
 *   - Doctor / Founder name & Indian degree/qualification extraction
 *   - Warm, zero-jargon HTML + plain-text Client Onboarding Questionnaire email (Priya)
 *   - Empathetic 3-question Revision Feedback email (Priya) for vague dissatisfaction
 *   - Telegram-friendly ClientBrief formatter for `/brief <deal_id>`
 */

import type { ClientBrief } from '../core/types.ts';
import {
  AGENCY_POSITIONING_TAGLINE,
  FREE_HOSTING_DOMAIN_NOTE,
  evaluateNegotiationOffer,
  formatInr,
  getPricingService,
  type AgencyServiceId,
  type NegotiationEvaluation,
} from '../core/pricingCatalog.ts';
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

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

function normalizeDevanagariDigits(input: string): string {
  return String(input || '').replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d);
}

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

// ============================================================================
// UNIFIED MULTILINGUAL FIELD-LABEL BOUNDARY DEFINITIONS (EN + MR + HI)
// ============================================================================

const LABEL_WHATSAPP =
  '(?:whatsapp(?:\\s+(?:number|no\\.?|#))?|wa(?:\\s+(?:number|no\\.?))?|व्हॉट्सॲप(?:\\s+नंबर)?|व्हाट्सएप(?:\\s+नंबर)?)';
const LABEL_PHONE =
  '(?:phone(?:\\s+(?:number|no\\.?))?|mobile(?:\\s+(?:number|no\\.?))?|call|tel(?:ephone)?|contact(?:\\s+(?:number|no\\.?))?|मोबाईल(?:\\s+नंबर)?|फोन(?:\\s+नंबर)?|नंबर)';
const LABEL_SERVICES =
  '(?:top\\s+services?|services?|treatments?|offerings?|specialties|specialities|menu|सेवा|उपचार|ट्रीटमेंट)';
const LABEL_TIMINGS =
  '(?:working\\s+hours?|open(?:ing)?\\s+hours?|clinic\\s+hours?|office\\s+hours?|business\\s+hours?|timings?|hours?|वेळ|समय|टायमिंग)';
const LABEL_ADDRESS =
  '(?:clinic\\s+address|office\\s+address|business\\s+address|address|location|पत्ता|पता|ठिकाण)';
const LABEL_COLORS =
  '(?:brand\\s+colou?rs?|preferred\\s+colou?rs?|colou?rs?|theme(?:\\s+colou?r)?|रंग|थीम)';
const LABEL_STYLE =
  '(?:design\\s+style|look\\s+and\\s+feel|style|vibe)';
const LABEL_LOGO =
  '(?:logo(?:\\s*\\/\\s*photos?)?|photos?|images?|लोगो|फोटो)';
const LABEL_DOCTOR =
  '(?:doctor(?:\\s*\\/\\s*(?:owner|founder))?|dr\\.?|owner|founder|proprietor|डॉक्टर|मालक|नाव|नाम)';
const LABEL_SPECIAL =
  '(?:special\\s+requests?|extra\\s+features?|notes?|extra|इतर|खास)';

const ALL_FIELD_LABELS_SRC = [
  LABEL_WHATSAPP,
  LABEL_PHONE,
  LABEL_SERVICES,
  LABEL_TIMINGS,
  LABEL_ADDRESS,
  LABEL_COLORS,
  LABEL_STYLE,
  LABEL_LOGO,
  LABEL_DOCTOR,
  LABEL_SPECIAL,
].join('|');

// Boundary lookahead: stops cleanly right before any next field label (with :, =, or spaced -) or newline/EOF.
// Using explicit leading whitespace/separator before the next label guarantees hyphenated words like
// "Mon-Sat" or "Pimpri-Chinchwad" or "Kalewadi" never falsely trigger a label boundary.
const NEXT_LABEL_LOOKAHEAD_SRC = `(?=(?:[\\s,.;|]+)(?:${ALL_FIELD_LABELS_SRC})(?:\\s*[:=]|\\s+-\\s+)|\\n|$)`;

/**
 * Extracts a labeled field value strictly stopping BEFORE the next field label
 * (even when the entire reply is flattened onto a single line).
 */
export function extractLabeledFieldValue(text: string, labelPatternSrc: string): string | null {
  if (!text) return null;
  const regex = new RegExp(
    `(?:^|[\\s,.;|])(?:${labelPatternSrc})(?:\\s*[:=]\\s*|\\s+-\\s+)(.+?)${NEXT_LABEL_LOOKAHEAD_SRC}`,
    'iu',
  );
  const match = text.match(regex);
  if (!match || !match[1]) return null;
  return cleanBoundaryTrim(match[1]);
}

function cleanBoundaryTrim(raw: string, maxLen = 220): string {
  const collapsed = String(raw || '')
    .replace(/\s+/g, ' ')
    .replace(/^[:=\-\s]+/, '')
    .replace(/[\s;,.]+$/, '')
    .trim();
  if (collapsed.length <= maxLen) return collapsed;
  // Never truncate mid-word: step back to last clause or word boundary
  const sliced = collapsed.slice(0, maxLen);
  const lastBreak = Math.max(sliced.lastIndexOf(','), sliced.lastIndexOf(' '));
  return (lastBreak > Math.floor(maxLen * 0.5) ? sliced.slice(0, lastBreak) : sliced)
    .replace(/[\s,;:-]+$/, '')
    .trim();
}

// ============================================================================
// INDIAN / MAHARASHTRA GEOGRAPHIC & ENTITY COMMON-SENSE GUARD
// ============================================================================

const INDIAN_ADDRESS_STRUCTURAL_EN =
  /\b(?:main\s+road|road|rd\.?|marg|chowk|nagar|wadi|gaon|colony|society|apartments?|apts?\.?|plaza|complex|tower|building|bldg\.?|shop\s*(?:no\.?\s*)?\d*|flat\s*(?:no\.?\s*)?\d*|floor|lane|galli|sector\s*\d*|phase\s*\d*|near|opp\.?|opposite|behind|beside|taluka|tal\.?|dist\.?|district|pin\s*(?:code\s*)?\d{6}|4\d{5})\b/i;

const INDIAN_PLACE_SUFFIX_EN =
  /[a-z]{3,}(?:wadi|nagar|gaon|chowk|marg)\b/i;

const INDIAN_CITIES_AND_AREAS_EN =
  /\b(?:pune|pimpri|chinchwad|pimpri[-\s]chinchwad|kalewadi|wakad|hinjewadi|kothrud|baner|aundh|hadapsar|kharadi|viman\s+nagar|koregaon\s+park|kalyani\s+nagar|shivajinagar|swargate|katraj|deccan|nigdi|akurdi|bhosari|pimple\s+saudagar|mumbai|thane|navi\s+mumbai|andheri|bandra|dadar|borivali|powai|nashik|nagpur|kolhapur|satara|sangli|solapur|aurangabad|chhatrapati\s+sambhajinagar|maharashtra|india|bengaluru|bangalore|hyderabad|delhi|noida|gurgaon|gurugram|chennai|kolkata|ahmedabad|surat|jaipur|indore)\b/i;

const INDIAN_PLACE_AND_ADDRESS_DEVANAGARI =
  /(?:रोड|मार्ग|चौक|नगर|वाडी|गाव|कॉलनी|सोसायटी|दुकान|मजला|जवळ|समोरील|मागे|तालुका|जिल्हा|पिन|पुणे|पिंपरी|चिंचवड|काळेवाडी|वाकड|कोथरूड|बाणेर|हिंजवडी|औंध|हडपसर|खराडी|मुंबई|ठाणे|नवी\s+मुंबई|नाशिक|नागपूर|कोल्हापूर|सातारा|सांगली|सोलापूर|औरंगाबाद|छत्रपती\s+संभाजीनगर|महाराष्ट्र|भारत)/u;

/**
 * Deterministic Indian / Maharashtra geographic & address common-sense detector.
 * Returns `true` when `text` looks like a street, road, village, area, landmark,
 * city, PIN code, or postal address token — so agents NEVER mistake a place for a service.
 */
export function isLikelyPlaceOrAddressToken(text: string | null | undefined): boolean {
  const normalized = normalizeDevanagariDigits(String(text || '')).trim();
  if (!normalized) return false;
  return (
    INDIAN_ADDRESS_STRUCTURAL_EN.test(normalized) ||
    INDIAN_PLACE_SUFFIX_EN.test(normalized) ||
    INDIAN_CITIES_AND_AREAS_EN.test(normalized) ||
    INDIAN_PLACE_AND_ADDRESS_DEVANAGARI.test(normalized)
  );
}

const RAW_FIELD_LABEL_INLINE_RE = new RegExp(
  `(?:^|[\\s,.;|])(?:${ALL_FIELD_LABELS_SRC})\\s*[:=]`,
  'iu',
);

const BARE_FIELD_LABEL_RE = new RegExp(
  `^(?:${ALL_FIELD_LABELS_SRC})$`,
  'iu',
);

const CLI_FLAG_TOKEN_RE = /(?:^|\s)--[a-z][a-z0-9-]*(?:=|\s|$)/i;

const PERSON_OR_DOCTOR_PREFIX_RE = /^(?:dr\.?|mr\.?|mrs\.?|ms\.?|prof\.?|डॉ\.?|श्री\.?|सौ\.?)\s+/iu;

const INDIAN_QUALIFICATION_TOKEN_RE =
  /\b(?:BDS|MDS|MBBS|MD|MS|BAMS|BHMS|BPT|MPT|DNB|DM|MCh|CA|CS|LLB|LLM|Adv\.?|B\.?Tech|M\.?Tech|MBA|PhD)\b/i;

/**
 * Validates whether a candidate token is a genuine business service/treatment
 * (NEVER a place/address, field label, CLI flag, URL, phone number, or doctor/person name).
 */
export function isValidServiceCandidate(
  token: string,
  ownerName?: string | null,
): boolean {
  const cleaned = String(token || '').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 2 || cleaned.length > 70) return false;
  if (CLI_FLAG_TOKEN_RE.test(cleaned)) return false;
  if (RAW_FIELD_LABEL_INLINE_RE.test(cleaned) || BARE_FIELD_LABEL_RE.test(cleaned)) {
    return false;
  }
  if (/https?:\/\//i.test(cleaned)) return false;
  if (/^[+\d\s\-().]{7,}$/.test(normalizeDevanagariDigits(cleaned))) return false;
  if (isLikelyPlaceOrAddressToken(cleaned)) return false;
  if (PERSON_OR_DOCTOR_PREFIX_RE.test(cleaned)) return false;
  if (INDIAN_QUALIFICATION_TOKEN_RE.test(cleaned)) return false;
  if (ownerName) {
    const cleanOwner = ownerName.replace(PERSON_OR_DOCTOR_PREFIX_RE, '').trim().toLowerCase();
    const lowerToken = cleaned.toLowerCase();
    if (
      lowerToken === ownerName.trim().toLowerCase() ||
      (cleanOwner.length >= 3 && (lowerToken === cleanOwner || lowerToken.includes(cleanOwner)))
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Parses a doctor / founder / owner phrase into `{ ownerName, ownerQualification }`.
 * Examples:
 *   - "Dr. Amit Kulkarni, BDS MDS" -> { ownerName: "Dr. Amit Kulkarni", ownerQualification: "BDS MDS" }
 *   - "Dr. Priya Joshi (MBBS, MD, 12 yrs exp)" -> { ownerName: "Dr. Priya Joshi", ownerQualification: "MBBS, MD, 12 yrs exp" }
 *   - "डॉ. अमित कुलकर्णी, BDS" -> { ownerName: "डॉ. अमित कुलकर्णी", ownerQualification: "BDS" }
 */
function parseOwnerAndQualification(raw: string): {
  ownerName: string | null;
  ownerQualification: string | null;
} {
  const cleaned = cleanBoundaryTrim(raw, 120);
  if (!cleaned || isLikelyPlaceOrAddressToken(cleaned)) {
    return { ownerName: null, ownerQualification: null };
  }

  // Case 1: Parenthesized qualification e.g. "Dr. Amit Kulkarni (BDS, MDS, 10 yrs)"
  const parenMatch = cleaned.match(/^([^(]{2,65}?)\s*\(([^)]{2,60})\)\s*$/);
  if (parenMatch) {
    const namePart = parenMatch[1].replace(/[,-\s]+$/, '').trim();
    const qualPart = parenMatch[2].replace(/^[,\-\s]+|[,\-\s]+$/g, '').trim();
    return {
      ownerName: namePart || null,
      ownerQualification: qualPart || null,
    };
  }

  // Case 2: Comma or pipe separated e.g. "Dr. Amit Kulkarni, BDS MDS, 10 yrs"
  const commaIdx = cleaned.search(/[,|]/);
  if (commaIdx > 1) {
    const namePart = cleaned.slice(0, commaIdx).trim();
    const restPart = cleaned
      .slice(commaIdx + 1)
      .replace(/^[,|\s-]+/, '')
      .trim();
    if (
      restPart &&
      (INDIAN_QUALIFICATION_TOKEN_RE.test(restPart) ||
        /\b(?:\d+\+?\s*(?:yrs?|years?)|exp(?:erience)?|specialist|orthodont|implantolog|surgeon|dentist|founder|director)\b/i.test(
          restPart,
        ))
    ) {
      return {
        ownerName: namePart || null,
        ownerQualification: restPart,
      };
    }
    return { ownerName: namePart || cleaned, ownerQualification: null };
  }

  // Case 3: Space-separated degree tail e.g. "Dr. Amit Kulkarni BDS MDS"
  const degMatch = cleaned.match(
    /^(.+?)\s+((?:BDS|MDS|MBBS|MD|MS|BAMS|BHMS|BPT|MPT|DNB|DM|MCh|CA|CS|LLB|LLM|B\.?Tech|M\.?Tech|MBA|PhD)\b.*)$/i,
  );
  if (degMatch) {
    return {
      ownerName: degMatch[1].replace(/[,-\s]+$/, '').trim() || null,
      ownerQualification: degMatch[2].trim() || null,
    };
  }

  return { ownerName: cleaned, ownerQualification: null };
}

/**
 * Normalizes Indian & international phone/WhatsApp strings to digits-only E.164 format.
 * Supports ASCII and Devanagari digits.
 * Examples:
 *   - "9876543210"        -> "919876543210"
 *   - "09876543210"       -> "919876543210"
 *   - "+91 98765 43210"   -> "919876543210"
 *   - "91-98765-43210"    -> "919876543210"
 *   - "+1 (415) 555-0199" -> "14155550199"
 * Returns null if no valid 10–15 digit phone number is found.
 */
export function normalizeWhatsAppNumber(raw: string | null | undefined): string | null {
  const input = normalizeDevanagariDigits(String(raw || '')).trim();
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
    owner_name: null,
    owner_qualification: null,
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
  const normalized = raw.replace(/\s+/g, ' ').trim();
  // Preserve Devanagari/Unicode scripts and capitalization of currency/price parentheticals
  if (/[\u0900-\u097F]/.test(normalized)) {
    return normalized;
  }
  return normalized.replace(/(^|[\s/(-])([a-z])/g, (_m, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`);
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

const MULTILINGUAL_COLOR_MAP: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'Blue', regex: /(?:निळा|निळे|नीला|नीले|\bnila\b|\bneela\b)/iu },
  { label: 'Green', regex: /(?:हिरवा|हिरवे|हरा|हरे|\bhirva\b|\bhara\b)/iu },
  { label: 'Red', regex: /(?:लाल|\blal\b)/iu },
  { label: 'Gold', regex: /(?:सोनेरी|सुनहरा|\bsoneri\b)/iu },
  { label: 'Minimal White', regex: /(?:पांढरा|सफेद|\bpandhra\b|\bsafed\b)/iu },
  { label: 'Dark Luxury', regex: /(?:काळा|काला|\bkala\b)/iu },
  { label: 'Purple', regex: /(?:जांभळा|बैंगनी)/iu },
  { label: 'Orange', regex: /(?:केशरी|नारंगी)/iu },
];

const SPECIAL_REQUEST_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'WhatsApp Appointment Booking', regex: /\bwhatsapp\b|व्हॉट्सॲप|व्हाट्सएप/iu },
  { label: 'Pricing & Packages Section', regex: /\b(?:pricing|price\s+list|packages?|rates|fees|tariff)\b/i },
  { label: 'Patient / Client Testimonials', regex: /\b(?:testimonials?|reviews?)\b/i },
  { label: 'Doctor / Team Profile Section', regex: /\b(?:doctor\s+profile|team\s+section|about\s+the\s+doctor|founders?)\b/i },
  { label: 'Photo / Before-After Gallery', regex: /\b(?:gallery|before\s*(?:and|&|\/)\s*after|photos?)\b|फोटो/iu },
  { label: 'Google Maps Directions', regex: /\b(?:google\s+maps?|maps?\s+link|directions)\b/i },
  { label: 'FAQ Section', regex: /\b(?:faq|frequently\s+asked)\b/i },
  { label: 'Expanded Multi-Section Layout', regex: /\b(?:make\s+it\s+bigger|more\s+detailed|larger|more\s+sections)\b|नवीन\s+सेक्शन/iu },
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
    owner_name: existingBrief?.owner_name ?? null,
    owner_qualification: existingBrief?.owner_qualification ?? null,
    services: Array.isArray(existingBrief?.services)
      ? existingBrief.services.filter((s) => isValidServiceCandidate(s, existingBrief?.owner_name))
      : [],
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
    // 1. Doctor / Owner / Founder Name & Qualification (extract first so person names never bleed into services[])
    const labeledDoctorRaw = extractLabeledFieldValue(text, LABEL_DOCTOR);
    let parsedOwner = labeledDoctorRaw ? parseOwnerAndQualification(labeledDoctorRaw) : null;

    if (!parsedOwner?.ownerName) {
      // Fallback: inline "Dr. <First> <Last>" or "डॉ. <First> <Last>" with optional degree tail
      const inlineDoctorMatch = text.match(
        /(?:^|[\s,.;|(])((?:Dr\.?|डॉ\.?)\s+[A-Z\u0900-\u097F][A-Za-z\u0900-\u097F.'-]+(?:\s+[A-Z\u0900-\u097F][A-Za-z\u0900-\u097F.'-]+){0,2}(?:\s*(?:,|\()\s*(?:[A-Za-z0-9.+/\s-]{2,45})\)?)?)/u,
      );
      if (inlineDoctorMatch && inlineDoctorMatch[1]) {
        const candidateStr = cleanBoundaryTrim(inlineDoctorMatch[1], 90);
        // Guard against street names like "Dr. Babasaheb Ambedkar Road"
        const afterIdx = (inlineDoctorMatch.index ?? 0) + inlineDoctorMatch[0].length;
        const immediateContext = text.slice(inlineDoctorMatch.index ?? 0, afterIdx + 24);
        if (!isLikelyPlaceOrAddressToken(immediateContext)) {
          parsedOwner = parseOwnerAndQualification(candidateStr);
        }
      }
    }

    if (parsedOwner?.ownerName && parsedOwner.ownerName !== merged.owner_name) {
      merged.owner_name = parsedOwner.ownerName;
      extractedFields.push('owner_name');
      parsedChanges.push(`Identified doctor/owner: ${parsedOwner.ownerName}`);
    }
    if (
      parsedOwner?.ownerQualification &&
      parsedOwner.ownerQualification !== merged.owner_qualification
    ) {
      merged.owner_qualification = parsedOwner.ownerQualification;
      extractedFields.push('owner_qualification');
      parsedChanges.push(`Noted qualification: ${parsedOwner.ownerQualification}`);
    }

    // 2. WhatsApp number (strict labeled extraction first, then general phone number)
    const waLabeledRaw = extractLabeledFieldValue(text, LABEL_WHATSAPP);
    const waFromLabel = waLabeledRaw ? normalizeWhatsAppNumber(waLabeledRaw) : null;
    const waAny = waFromLabel ?? normalizeWhatsAppNumber(text);
    if (waAny && waAny !== merged.whatsapp_number) {
      merged.whatsapp_number = waAny;
      extractedFields.push('whatsapp_number');
      parsedChanges.push(`Updated WhatsApp booking number to +${waAny}`);
    }

    // 3. Phone number (explicit phone/call/mobile/contact label or mirror whatsapp)
    const phoneLabeledRaw = extractLabeledFieldValue(text, LABEL_PHONE);
    const phoneNormalized = phoneLabeledRaw
      ? normalizeWhatsAppNumber(phoneLabeledRaw)
      : merged.phone_number || merged.whatsapp_number;
    if (phoneNormalized && phoneNormalized !== merged.phone_number) {
      merged.phone_number = phoneNormalized;
      if (!extractedFields.includes('phone_number')) {
        extractedFields.push('phone_number');
      }
    }

    // 4. Google Maps URL
    const mapsMatch = text.match(
      /https?:\/\/(?:www\.)?(?:maps\.google\.com|google\.com\/maps|goo\.gl\/maps|maps\.app\.goo\.gl)[^\s<>)"']*/i,
    );
    if (mapsMatch && mapsMatch[0] !== merged.google_maps_url) {
      merged.google_maps_url = mapsMatch[0].replace(/[.,;]+$/, '');
      extractedFields.push('google_maps_url');
      parsedChanges.push('Added Google Maps location link');
    }

    // 5. Services (strict boundary-stopped labeled value + "add <X> service" + known niche services)
    const newlyFoundServices: string[] = [];
    const labeledServicesRaw = extractLabeledFieldValue(text, LABEL_SERVICES);
    if (labeledServicesRaw) {
      const parts = labeledServicesRaw
        .split(/[,/|•;]+|\band\b/i)
        .map((s) => s.replace(/^\d+[.)]\s*/, '').trim())
        .filter((s) => isValidServiceCandidate(s, merged.owner_name));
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
      if (
        item.length >= 3 &&
        !/^(?:more|new|extra|some)$/i.test(item) &&
        isValidServiceCandidate(item, merged.owner_name)
      ) {
        newlyFoundServices.push(item);
      }
    }

    // Only append known service phrases if not already represented with pricing (e.g. "Root Canal (₹3500)")
    const lower = text.toLowerCase();
    const alreadyAddedLower = newlyFoundServices.map((s) => s.toLowerCase());
    for (const phrase of KNOWN_SERVICE_PHRASES) {
      if (lower.includes(phrase)) {
        const covered = alreadyAddedLower.some((existing) => existing.includes(phrase));
        if (!covered) {
          newlyFoundServices.push(toTitlePhrase(phrase));
        }
      }
    }

    const cleanServices = newlyFoundServices.filter((s) =>
      isValidServiceCandidate(s, merged.owner_name),
    );
    if (cleanServices.length > 0) {
      const prevLen = merged.services.length;
      const beforeSet = new Set(merged.services.map((s) => s.toLowerCase()));
      merged.services = dedupeStrings([...merged.services, ...cleanServices]).filter((s) =>
        isValidServiceCandidate(s, merged.owner_name),
      );
      const addedNow = merged.services.filter((s) => !beforeSet.has(s.toLowerCase()));
      if (merged.services.length > prevLen) {
        extractedFields.push('services');
        parsedChanges.push(`Added services: ${addedNow.join(', ')}`);
      }
    }

    // 6. Business timings (strict boundary lookahead — NEVER swallows Address: or Colors:)
    const labeledTiming = extractLabeledFieldValue(text, LABEL_TIMINGS);
    const timingInlineMatch = text.match(
      /\b(?:(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\s*(?:-|to|–)\s*(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\s*,?\s*)?\d{1,2}(?::\d{2})?\s*(?:am|pm)\s*(?:-|to|–)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i,
    );
    const detectedTiming = cleanBoundaryTrim(labeledTiming || timingInlineMatch?.[0] || '', 120);
    if (
      detectedTiming &&
      detectedTiming.length >= 4 &&
      !RAW_FIELD_LABEL_INLINE_RE.test(detectedTiming) &&
      detectedTiming !== merged.business_timings
    ) {
      merged.business_timings = detectedTiming;
      extractedFields.push('business_timings');
      parsedChanges.push(`Updated business hours to ${detectedTiming}`);
    }

    // 7. Address (strict boundary lookahead — NEVER swallows Colors: or Logo/Photos:)
    const labeledAddress = extractLabeledFieldValue(text, LABEL_ADDRESS);
    if (labeledAddress) {
      const addr = cleanBoundaryTrim(
        labeledAddress.replace(/https?:\/\/\S+/gi, ''),
        180,
      );
      if (addr.length >= 5 && !RAW_FIELD_LABEL_INLINE_RE.test(addr) && addr !== merged.address) {
        merged.address = addr;
        extractedFields.push('address');
        parsedChanges.push(`Updated business address to ${addr}`);
      }
    }

    // 8. Brand colors (hex, explicit labeled Colors/Theme, known color phrases, or Marathi/Hindi color words)
    const hexMatch = text.match(/#[0-9a-fA-F]{6}\b/);
    const labeledColorRaw = extractLabeledFieldValue(text, LABEL_COLORS);
    let detectedColor: string | null = null;

    if (hexMatch) {
      detectedColor = hexMatch[0];
    } else if (labeledColorRaw) {
      const candidate = labeledColorRaw
        .split(/\b(?:and\s+add|with\s+whatsapp|please|for\s+my)\b|\n|\./i)[0]
        .trim();
      if (
        candidate.length >= 3 &&
        candidate.length <= 50 &&
        !RAW_FIELD_LABEL_INLINE_RE.test(candidate)
      ) {
        detectedColor = /[A-Z]/.test(candidate) ? candidate : toTitlePhrase(candidate);
      }
    } else {
      for (const phrase of COLOR_PHRASES) {
        const re = new RegExp(`\\b${phrase.replace(/\s+/g, '\\s+')}\\b`, 'i');
        if (re.test(text)) {
          detectedColor = toTitlePhrase(phrase);
          break;
        }
      }
      if (!detectedColor) {
        for (const mlColor of MULTILINGUAL_COLOR_MAP) {
          if (mlColor.regex.test(text)) {
            detectedColor = mlColor.label;
            break;
          }
        }
      }
    }
    if (detectedColor && detectedColor !== merged.brand_colors) {
      merged.brand_colors = detectedColor;
      extractedFields.push('brand_colors');
      parsedChanges.push(`Updated brand color theme to ${detectedColor}`);
    }

    // 9. Style preference (strict boundary lookahead)
    const labeledStyle = extractLabeledFieldValue(text, LABEL_STYLE);
    const styleKeywordMatch = text.match(
      /\b(modern\s+minimal|dark\s+luxury|clean\s+medical|warm\s+friendly|premium\s+minimal|bold\s+modern|minimalist|luxury|modern|classic|clean)\b/i,
    );
    const detectedStyle = cleanBoundaryTrim(labeledStyle || styleKeywordMatch?.[1] || '', 80);
    if (
      detectedStyle &&
      !RAW_FIELD_LABEL_INLINE_RE.test(detectedStyle) &&
      detectedStyle !== merged.style_preference
    ) {
      merged.style_preference = toTitlePhrase(detectedStyle);
      extractedFields.push('style_preference');
      parsedChanges.push(`Updated visual style preference to ${merged.style_preference}`);
    }

    // 10. Logo / photos note (strict boundary lookahead)
    const labeledLogo = extractLabeledFieldValue(text, LABEL_LOGO);
    if (labeledLogo) {
      const note = cleanBoundaryTrim(labeledLogo, 140);
      if (note && !RAW_FIELD_LABEL_INLINE_RE.test(note) && note !== merged.logo_or_photos_note) {
        merged.logo_or_photos_note = note;
        extractedFields.push('logo_or_photos_note');
        parsedChanges.push(`Noted logo/photos guidance: ${note}`);
      }
    }

    // 11. Special requests
    const newRequests: string[] = [];
    for (const pat of SPECIAL_REQUEST_PATTERNS) {
      if (pat.regex.test(text)) {
        newRequests.push(pat.label);
      }
    }
    const labeledSpecial = extractLabeledFieldValue(text, LABEL_SPECIAL);
    if (labeledSpecial && !RAW_FIELD_LABEL_INLINE_RE.test(labeledSpecial)) {
      newRequests.push(labeledSpecial);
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

  // Final defensive pass: ensure merged.services NEVER retains any place, label, CLI flag, or owner name
  merged.services = merged.services.filter((s) => isValidServiceCandidate(s, merged.owner_name));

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
  ];
  if (brief.owner_name) {
    lines.push(
      `Doctor / Founder: ${brief.owner_name}${brief.owner_qualification ? ` (${brief.owner_qualification})` : ''}`,
    );
  }
  lines.push(
    `WhatsApp: ${brief.whatsapp_number ? `+${brief.whatsapp_number}` : 'MISSING'}`,
    `Services: ${brief.services.length > 0 ? brief.services.join(', ') : 'MISSING'}`,
    `Timings: ${brief.business_timings || 'Not provided yet'}`,
    `Address: ${brief.address || 'Not provided yet'}${brief.google_maps_url ? ` (${brief.google_maps_url})` : ''}`,
    `Brand Colors / Style: ${brief.brand_colors || 'Default'} / ${brief.style_preference || 'Clean Modern'}`,
  );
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
 * Collects the essential inputs before Devansh & Rohan build the website.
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
    '6. Doctor / Founder Name & Experience (Optional): Would you like us to feature the doctor or founder name, degrees, and experience (e.g., Dr. Name, BDS/MDS, 10 yrs)?',
    '7. Extra Features: Any specific sections you would like included (e.g., pricing list, doctor/team profile, FAQs, or testimonials)?',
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
    `(${AGENCY_POSITIONING_TAGLINE} — ${FREE_HOSTING_DOMAIN_NOTE}.)`,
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
      <p style="margin:0 0 12px 0;">Even a short reply with whichever details you have handy is plenty—we will take care of the rest and send your live preview shortly.</p>
      <p style="margin:0 0 18px 0;font-size:13px;color:#475569;">${escapeHtml(AGENCY_POSITIONING_TAGLINE)} &mdash; ${escapeHtml(FREE_HOSTING_DOMAIN_NOTE)}.</p>
      <p style="margin:0;">Warm regards,<br /><strong>${safeSignOff}</strong></p>
    </div>
  </div>
</body>
</html>`;

  return { subject, textBody, htmlBody };
}

export const buildPriyaOnboardingEmail = buildOnboardingQuestionnaireEmail;

/**
 * Priya's official 90%-off Rate Card quote & negotiation reply builder (`sales-support`).
 * Uses `evaluateNegotiationOffer` so every quote follows Founding Client positioning,
 * auto-approves within Hard Floor..Standard Quote, and escalates below-floor asks to Owner (ASI09).
 */
export function buildPriyaQuoteReply(input: {
  firstName: string;
  clientName: string;
  serviceId?: AgencyServiceId;
  requestedInr?: number | null;
  dealId?: string;
  payeeName?: string;
}): {
  subject: string;
  body: string;
  negotiation: NegotiationEvaluation;
} {
  const serviceId: AgencyServiceId = input.serviceId ?? 'boutique_website';
  const service = getPricingService(serviceId) ?? getPricingService('boutique_website')!;
  const requested =
    typeof input.requestedInr === 'number' && Number.isFinite(input.requestedInr)
      ? input.requestedInr
      : service.standardQuoteInr;

  const negotiation = evaluateNegotiationOffer(service.serviceId, requested, {
    clientName: input.clientName,
    dealId: input.dealId,
  });

  const signOff = input.payeeName ? `Priya (on behalf of ${input.payeeName})` : 'Priya';
  const subject = `Founding Client Quote for ${input.clientName} - ₹${formatInr(negotiation.approvedQuoteInr ?? negotiation.standardQuoteInr)}`;
  const body = [
    `Hi ${input.firstName || 'there'},`,
    '',
    negotiation.priyaScript,
    '',
    `Warm regards,`,
    signOff,
  ].join('\n');

  return { subject, body, negotiation };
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
