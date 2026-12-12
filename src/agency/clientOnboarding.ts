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

import type {
  ClientBrief,
  ClientMediaPack,
  DealEvent,
  ExtractedMenuItem,
  VisionExtractionResult,
} from '../core/types.ts';
import {
  AGENCY_POSITIONING_TAGLINE,
  FREE_HOSTING_DOMAIN_NOTE,
  PUBLIC_AGENCY_SHOWCASE_URL,
  calculateDeliveryPricing,
  evaluateNegotiationOffer,
  formatInr,
  getPricingService,
  type AgencyServiceId,
  type NegotiationEvaluation,
} from '../core/pricingCatalog.ts';
import { sanitizeMediaUrl } from '../core/security.ts';
import { escapeHtml } from './deliverableGenerator.ts';
import {
  classifyAndExtractPhoto,
  type ClassifyAndExtractPhotoOptions,
} from './visionExtractor.ts';
import {
  getServiceSpecificQuestions,
  type ServiceQuestionnaire,
} from './smartClientBrain.ts';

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
  '(?:logo(?:\\s*(?:url|link|\\s*\\/\\s*photos?))?|लोगो)';
const LABEL_OWNER_PHOTO =
  '(?:(?:owner|doctor|founder|team|profile)\\s+(?:photo|image|portrait|pic)(?:\\s*(?:url|link))?)';
const LABEL_GALLERY =
  '(?:(?:clinic|shop|office|store|studio|gallery)\\s+(?:photos?|images?|pics?)|gallery(?:\\s*(?:urls?|links?|images?))?|(?<!\\b(?:owner|doctor|founder|team|profile)\\s+)(?:photos?|images?)|फोटो)';
const LABEL_VIDEO =
  '(?:(?:youtube|mp4|promo|intro|clinic|shop)?\\s*video(?:\\s*(?:url|link))?|youtube(?:\\s*(?:url|link))?)';
const LABEL_BROCHURE =
  '(?:(?:pdf\\s+)?(?:brochure|menu|catalogue|catalog|price\\s*list)(?:\\s*(?:pdf|url|link))?|brochure\\s*\\/\\s*menu|pdf(?:\\s*(?:url|link))?)';
const LABEL_DELIVERY =
  '(?:delivery(?:\\s*(?:option|mode|preference))?|hosting(?:\\s*(?:option|mode|preference))?|option\\s+choice)';
const LABEL_ADDONS =
  '(?:(?:optional\\s+)?add[-\\s]?ons?|extras?)';
const LABEL_DOCTOR =
  '(?:doctor(?:\\s*\\/\\s*(?:owner|founder))?|dr\\.?|owner|founder|proprietor|डॉक्टर|मालक|नाव|नाम)';
const LABEL_SPECIAL =
  '(?:special\\s+requests?|extra\\s+(?:features?|specs?)|notes?|extra|इतर|खास)';

const ALL_FIELD_LABELS_SRC = [
  LABEL_WHATSAPP,
  LABEL_PHONE,
  LABEL_SERVICES,
  LABEL_TIMINGS,
  LABEL_ADDRESS,
  LABEL_COLORS,
  LABEL_STYLE,
  LABEL_OWNER_PHOTO,
  LABEL_GALLERY,
  LABEL_VIDEO,
  LABEL_BROCHURE,
  LABEL_DELIVERY,
  LABEL_ADDONS,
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
    delivery_mode: null,
    logo_url: null,
    owner_photo_url: null,
    gallery_images: [],
    media_pack: {
      logo_url: null,
      owner_photo_url: null,
      gallery_urls: [],
    },
    extracted_menu_items: [],
    blocked_raw_image_urls: [],
    video_url: null,
    brochure_pdf_url: null,
    map_url: null,
    selected_addons: [],
    custom_requirements: [],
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
    delivery_mode:
      existingBrief?.delivery_mode === 'file_handoff' ||
      existingBrief?.delivery_mode === 'managed_live'
        ? existingBrief.delivery_mode
        : null,
    logo_url: sanitizeMediaUrl(existingBrief?.logo_url ?? existingBrief?.media_pack?.logo_url) ?? null,
    owner_photo_url:
      sanitizeMediaUrl(existingBrief?.owner_photo_url ?? existingBrief?.media_pack?.owner_photo_url) ?? null,
    gallery_images: Array.isArray(existingBrief?.gallery_images) || Array.isArray(existingBrief?.media_pack?.gallery_urls)
      ? dedupeStrings(
          [
            ...(Array.isArray(existingBrief?.gallery_images) ? existingBrief.gallery_images : []),
            ...(Array.isArray(existingBrief?.media_pack?.gallery_urls)
              ? existingBrief.media_pack.gallery_urls
              : []),
          ]
            .map((u) => sanitizeMediaUrl(u))
            .filter((u): u is string => Boolean(u)),
        ).slice(0, 8)
      : [],
    media_pack: {
      logo_url:
        sanitizeMediaUrl(existingBrief?.media_pack?.logo_url ?? existingBrief?.logo_url) ?? null,
      owner_photo_url:
        sanitizeMediaUrl(
          existingBrief?.media_pack?.owner_photo_url ?? existingBrief?.owner_photo_url,
        ) ?? null,
      gallery_urls: Array.isArray(existingBrief?.media_pack?.gallery_urls) || Array.isArray(existingBrief?.gallery_images)
        ? dedupeStrings(
            [
              ...(Array.isArray(existingBrief?.media_pack?.gallery_urls)
                ? existingBrief.media_pack.gallery_urls
                : []),
              ...(Array.isArray(existingBrief?.gallery_images) ? existingBrief.gallery_images : []),
            ]
              .map((u) => sanitizeMediaUrl(u))
              .filter((u): u is string => Boolean(u)),
          ).slice(0, 8)
        : [],
    },
    extracted_menu_items: Array.isArray(existingBrief?.extracted_menu_items)
      ? [...existingBrief.extracted_menu_items]
      : [],
    blocked_raw_image_urls: Array.isArray(existingBrief?.blocked_raw_image_urls)
      ? dedupeStrings(existingBrief.blocked_raw_image_urls)
      : [],
    video_url: sanitizeMediaUrl(existingBrief?.video_url) ?? null,
    brochure_pdf_url: sanitizeMediaUrl(existingBrief?.brochure_pdf_url) ?? null,
    map_url: sanitizeMediaUrl(existingBrief?.map_url || existingBrief?.google_maps_url) ?? null,
    selected_addons: Array.isArray(existingBrief?.selected_addons)
      ? dedupeStrings(existingBrief.selected_addons)
      : [],
    custom_requirements: Array.isArray(existingBrief?.custom_requirements)
      ? dedupeStrings(existingBrief.custom_requirements)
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

    // 4. Google Maps URL (`google_maps_url` + `map_url` alias)
    const mapsMatch = text.match(
      /https?:\/\/(?:www\.)?(?:maps\.google\.com|google\.com\/maps|goo\.gl\/maps|maps\.app\.goo\.gl)[^\s<>)"']*/i,
    );
    if (mapsMatch) {
      const cleanedMapUrl = sanitizeMediaUrl(mapsMatch[0].replace(/[.,;]+$/, ''));
      if (cleanedMapUrl && cleanedMapUrl !== merged.google_maps_url) {
        merged.google_maps_url = cleanedMapUrl;
        merged.map_url = cleanedMapUrl;
        extractedFields.push('google_maps_url');
        extractedFields.push('map_url');
        parsedChanges.push('Added Google Maps location link');
      }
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

    // 10. Logo / photos note + Client Media Pack URLs (strictly sanitized via sanitizeMediaUrl)
    const extractSafeUrlsFromSnippet = (snippet: string | null): string[] => {
      if (!snippet) return [];
      const tokens = snippet
        .split(/[\s,;]+/)
        .map((t) => t.replace(/^[([{"']+|[)\]}"'.,;]+$/g, '').trim())
        .filter(Boolean);
      const valid: string[] = [];
      for (const tok of tokens) {
        const isUrlLike = /^https?:\/\//i.test(tok) || /^(?:\.\/)?assets\//i.test(tok);
        if (!isUrlLike) continue;
        const safe = sanitizeMediaUrl(tok);
        if (safe) valid.push(safe);
      }
      return dedupeStrings(valid);
    };

    const labeledLogo = extractLabeledFieldValue(text, LABEL_LOGO);
    if (labeledLogo) {
      const logoUrls = extractSafeUrlsFromSnippet(labeledLogo);
      if (logoUrls.length > 0 && logoUrls[0] !== merged.logo_url) {
        merged.logo_url = logoUrls[0];
        extractedFields.push('logo_url');
        parsedChanges.push('Added brand logo asset URL');
      }
      const note = cleanBoundaryTrim(labeledLogo, 140);
      if (note && !RAW_FIELD_LABEL_INLINE_RE.test(note) && note !== merged.logo_or_photos_note) {
        merged.logo_or_photos_note = note;
        extractedFields.push('logo_or_photos_note');
        parsedChanges.push(`Noted logo/photos guidance: ${note}`);
      }
    }

    const labeledOwnerPhoto = extractLabeledFieldValue(text, LABEL_OWNER_PHOTO);
    if (labeledOwnerPhoto) {
      const ownerPhotos = extractSafeUrlsFromSnippet(labeledOwnerPhoto);
      if (ownerPhotos.length > 0 && ownerPhotos[0] !== merged.owner_photo_url) {
        merged.owner_photo_url = ownerPhotos[0];
        extractedFields.push('owner_photo_url');
        parsedChanges.push('Added owner/doctor portrait photo URL');
      }
    }

    const labeledGallery = extractLabeledFieldValue(text, LABEL_GALLERY);
    if (labeledGallery) {
      const galleryUrls = extractSafeUrlsFromSnippet(labeledGallery);
      if (galleryUrls.length > 0) {
        const beforeCount = (merged.gallery_images ?? []).length;
        merged.gallery_images = dedupeStrings([...(merged.gallery_images ?? []), ...galleryUrls]);
        if (merged.gallery_images.length > beforeCount) {
          extractedFields.push('gallery_images');
          parsedChanges.push(`Added ${merged.gallery_images.length - beforeCount} gallery photo(s)`);
        }
      }
    }

    const labeledVideo = extractLabeledFieldValue(text, LABEL_VIDEO);
    const inlineVideoMatch = text.match(
      /https:\/\/(?:(?:www\.)?youtube\.com\/(?:watch\?v=[A-Za-z0-9_-]{11}|shorts\/[A-Za-z0-9_-]{11}|embed\/[A-Za-z0-9_-]{11})|youtu\.be\/[A-Za-z0-9_-]{11}|[^\s<>)"']+\.(?:mp4|webm))/i,
    );
    const videoCandidate =
      extractSafeUrlsFromSnippet(labeledVideo)[0] ??
      (inlineVideoMatch ? sanitizeMediaUrl(inlineVideoMatch[0].replace(/[.,;]+$/, '')) : null);
    if (videoCandidate && videoCandidate !== merged.video_url) {
      merged.video_url = videoCandidate;
      extractedFields.push('video_url');
      parsedChanges.push('Added video/YouTube showcase link');
    }

    const labeledBrochure = extractLabeledFieldValue(text, LABEL_BROCHURE);
    const inlinePdfMatch = text.match(/https:\/\/[^\s<>)"']+\.pdf(?:\?[^\s<>)"']*)?/i);
    const brochureCandidate =
      extractSafeUrlsFromSnippet(labeledBrochure)[0] ??
      (inlinePdfMatch ? sanitizeMediaUrl(inlinePdfMatch[0].replace(/[.,;]+$/, '')) : null);
    if (brochureCandidate && brochureCandidate !== merged.brochure_pdf_url) {
      merged.brochure_pdf_url = brochureCandidate;
      extractedFields.push('brochure_pdf_url');
      parsedChanges.push('Added brochure/menu PDF link');
    }

    // 10b. Delivery Mode (Option A file_handoff vs Option B managed_live)
    const labeledDelivery = extractLabeledFieldValue(text, LABEL_DELIVERY);
    const deliverySurface = `${labeledDelivery || ''} ${text}`;
    let detectedDeliveryMode: 'file_handoff' | 'managed_live' | null = null;
    if (
      /\b(?:option\s*a|file[_\s-]?handoff|self[- ]?hosted|html\s*(?:file|folder)\s*handoff|host\s*(?:it\s+)?(?:myself|ourselves))\b/i.test(
        deliverySurface,
      )
    ) {
      detectedDeliveryMode = 'file_handoff';
    } else if (
      /\b(?:option\s*b|managed[_\s-]?live|managed\s+(?:live\s+)?hosting|host\s+(?:it\s+)?for\s+(?:me|us)|you\s+host\s+it)\b/i.test(
        deliverySurface,
      )
    ) {
      detectedDeliveryMode = 'managed_live';
    }
    if (detectedDeliveryMode && detectedDeliveryMode !== merged.delivery_mode) {
      merged.delivery_mode = detectedDeliveryMode;
      extractedFields.push('delivery_mode');
      parsedChanges.push(
        detectedDeliveryMode === 'file_handoff'
          ? 'Selected Option A (One-Time Self-Hosted HTML File Only, ₹0/mo care)'
          : 'Selected Option B (Managed Live Hosting + Security + ₹299/mo Care)',
      );
    }

    // 10c. Optional Add-Ons
    const detectedAddons: string[] = [];
    const labeledAddons = extractLabeledFieldValue(text, LABEL_ADDONS);
    const addonSurface = `${labeledAddons || ''} ${text}`;
    if (/\b(?:google\s+maps?\s+seo|gmb\s+seo|local\s+seo|review\s+qr)\b/i.test(addonSurface)) {
      detectedAddons.push('Google Maps SEO (₹299)');
    }
    if (/\b(?:whatsapp\s+follow[- ]?up|automated\s+follow[- ]?up)\b/i.test(addonSurface)) {
      detectedAddons.push('WhatsApp Follow-up (₹399)');
    }
    if (/\b(?:monthly\s+care|care\s+retainer|managed\s+updates)\b/i.test(addonSurface)) {
      detectedAddons.push('Monthly Care (₹299/mo)');
    }
    if (detectedAddons.length > 0) {
      const beforeAddons = new Set((merged.selected_addons ?? []).map((a) => a.toLowerCase()));
      merged.selected_addons = dedupeStrings([...(merged.selected_addons ?? []), ...detectedAddons]);
      const addedAddons = merged.selected_addons.filter((a) => !beforeAddons.has(a.toLowerCase()));
      if (addedAddons.length > 0) {
        extractedFields.push('selected_addons');
        parsedChanges.push(`Selected add-ons: ${addedAddons.join(', ')}`);
      }
    }

    // 10d. Universal custom requirements ("Extra / Custom / Khas section / Note:")
    const customReqMatch = text.match(
      /(?:^|\n)\s*(?:extra|custom(?:\s+requirements?)?|khas\s+(?:section|offer|mahiti)|special\s+note|anything\s+extra)\s*[:=-]\s*([^\n]{3,240})/iu,
    );
    if (customReqMatch && customReqMatch[1]) {
      const cleanedCustom = customReqMatch[1].replace(/\s+/g, ' ').trim();
      if (cleanedCustom.length >= 3) {
        const beforeCustom = (merged.custom_requirements ?? []).length;
        merged.custom_requirements = dedupeStrings([
          ...(merged.custom_requirements ?? []),
          cleanedCustom,
        ]);
        if (merged.custom_requirements.length > beforeCustom) {
          extractedFields.push('custom_requirements');
          parsedChanges.push(`Saved custom requirement: ${cleanedCustom}`);
        }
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
  if (brief.delivery_mode) {
    lines.push(
      `Delivery Option: ${brief.delivery_mode === 'file_handoff' ? 'Option A — Self-Hosted HTML/Folder Handoff (₹200 off)' : 'Option B — Managed Live Hosting + Security (₹500/mo Care)'}`,
    );
  }
  if (brief.selected_addons && brief.selected_addons.length > 0) {
    lines.push(`Selected Add-Ons: ${brief.selected_addons.join(', ')}`);
  }
  const mediaParts: string[] = [];
  if (brief.logo_url) mediaParts.push(`Logo: ${brief.logo_url}`);
  if (brief.owner_photo_url) mediaParts.push(`Owner Photo: ${brief.owner_photo_url}`);
  if (brief.gallery_images && brief.gallery_images.length > 0) {
    mediaParts.push(`Gallery: ${brief.gallery_images.length} photo(s)`);
  }
  if (brief.video_url) mediaParts.push(`Video: ${brief.video_url}`);
  if (brief.brochure_pdf_url) mediaParts.push(`Brochure PDF: ${brief.brochure_pdf_url}`);
  if (mediaParts.length > 0) {
    lines.push(`Media Pack: ${mediaParts.join(' | ')}`);
  }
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
  serviceId?: AgencyServiceId;
}): {
  subject: string;
  textBody: string;
  htmlBody: string;
} {
  const first = input.firstName || 'there';
  const client = input.clientName || 'your business';
  const serviceId: AgencyServiceId = input.serviceId ?? 'boutique_website';
  const optionA = calculateDeliveryPricing(serviceId, 'file_handoff');
  const optionB = calculateDeliveryPricing(serviceId, 'managed_live');
  const signOffName = input.payeeName ? `Priya (on behalf of ${input.payeeName})` : 'Priya';
  const safeFirst = escapeHtml(first);
  const safeClient = escapeHtml(client);
  const safeSignOff = escapeHtml(signOffName);

  const subject = `Quick details & delivery options to personalize ${client}'s website`;

  const packIncluded = [
    `Custom mobile-first ${optionB.serviceName} tailored for ${client} (${input.niche || 'local business'})`,
    `Direct WhatsApp booking flow, transparent services & pricing section, FAQs, Local SEO metadata, and printable Website Counter QR Standee`,
    `Enterprise Security Shield headers & live preview review before final confirmation`,
  ];

  const deliveryOptions = [
    `Option B — Managed Live Hosting + Security (Recommended Super-Offer): ₹${formatInr(optionB.oneTimeInr)} setup${optionB.monthlyCareInr > 0 ? ` + ₹${formatInr(optionB.monthlyCareInr)}/mo Monthly Care (just ₹${Math.max(1, Math.round(optionB.monthlyCareInr / 30))}/day!)` : ' one-time'}. We host it live with universal security headers and handle your WhatsApp-requested updates.`,
    `Option A — One-Time Self-Hosted HTML/Folder Handoff (No Monthly Care): ₹${formatInr(optionA.oneTimeInr)} one-time (₹0/mo). We hand over the clean HTML/folder bundle and you host it on your own server.`,
  ];

  const optionalAddons = [
    `Google Maps SEO + Printable Review QR Kit — ₹299 one-time`,
    `WhatsApp Auto Follow-up Setup — ₹399 one-time`,
    `Website & Growth Audit Report — ₹149 one-time (free hook on website deals)`,
  ];

  const questions = [
    `1. Delivery Choice (Option B Managed Live ₹${formatInr(optionB.oneTimeInr)} + ₹${formatInr(optionB.monthlyCareInr)}/mo OR Option A HTML File Only ₹${formatInr(optionA.oneTimeInr)}) & Any Add-Ons: Let us know which option and add-ons you prefer.`,
    '2. Business WhatsApp Number: Which phone/WhatsApp number should the booking button connect to?',
    '3. Top Services / Offerings: What are the main 3-5 services or treatments you want highlighted?',
    '4. Working Hours & Address: What are your opening days/timings and address?',
    '5. Preferred Colors & Style: Any brand colors or visual feel you love (e.g., medical teal, navy blue, warm gold, clean minimal)?',
    '6. Doctor / Founder Name & Experience (Optional): Would you like us to feature the doctor or founder name, degrees, and experience (e.g., Dr. Name, BDS/MDS, 10 yrs)?',
    '7. Brand Media & Links (Optional — reply with links or attachments): Logo, Owner/Doctor Photo, Clinic/Shop Photos, YouTube/MP4 Video link, PDF Brochure/Menu, and Google Maps link.',
    '8. Extra Specs or Features: Any specific sections you would like included (e.g., pricing list, doctor/team profile, FAQs, or testimonials)?',
  ];

  const textBody = [
    `Hi ${first},`,
    '',
    `Thank you for getting back to us! We are excited to put together a custom website preview for ${client}.`,
    '',
    `What's Included in Your Pack:`,
    ...packIncluded.map((item) => `- ${item}`),
    '',
    `Two Simple Delivery Options:`,
    ...deliveryOptions.map((item) => `- ${item}`),
    '',
    `Optional Add-Ons (pick any if helpful):`,
    ...optionalAddons.map((item) => `- ${item}`),
    '',
    `Reply with whichever details & brand media you have handy (extra specs, Logo, Owner/Doctor Photo, Clinic/Shop Photos, YouTube/MP4 Video link, PDF Brochure/Menu, and Google Maps link):`,
    '',
    ...questions,
    '',
    `Even a quick 2-minute reply with whichever details you have handy is completely fine—we will handle the layout and copy for you.`,
    `Explore all 13 services & transparent rates anytime: ${PUBLIC_AGENCY_SHOWCASE_URL}`,
    `(${AGENCY_POSITIONING_TAGLINE} — ${FREE_HOSTING_DOMAIN_NOTE}.)`,
    '',
    `Warm regards,`,
    signOffName,
  ].join('\n');

  const renderBulletList = (items: string[]) =>
    items
      .map((item) => `<li style="margin:0 0 8px 0;line-height:1.55;">${escapeHtml(item)}</li>`)
      .join('\n');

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
  <div style="max-width:620px;margin:0 auto;padding:24px 16px;">
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px 24px;">
      <p style="margin:0 0 14px 0;">Hi ${safeFirst},</p>
      <p style="margin:0 0 16px 0;">Thank you for getting back to us! We are excited to put together a custom website preview for <strong>${safeClient}</strong>.</p>
      <div style="background:#f0fdfa;border:1px solid #99f6e4;border-radius:8px;padding:14px 16px;margin:0 0 16px 0;">
        <p style="margin:0 0 8px 0;font-weight:700;color:#0f766e;">What's Included in Your Pack</p>
        <ul style="margin:0;padding:0 0 0 18px;">
          ${renderBulletList(packIncluded)}
        </ul>
      </div>
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px 16px;margin:0 0 16px 0;">
        <p style="margin:0 0 8px 0;font-weight:700;color:#0f172a;">Choose Your Delivery Option</p>
        <ul style="margin:0 0 12px 0;padding:0 0 0 18px;">
          ${renderBulletList(deliveryOptions)}
        </ul>
        <p style="margin:0 0 8px 0;font-weight:700;color:#0f172a;">Optional Add-Ons</p>
        <ul style="margin:0;padding:0 0 0 18px;">
          ${renderBulletList(optionalAddons)}
        </ul>
      </div>
      <p style="margin:0 0 12px 0;">Reply with your preferred option, any extra specs, and your brand media (Logo, Owner/Doctor Photo, Clinic/Shop Photos, YouTube/MP4 Video link, PDF Brochure/Menu, and Google Maps link):</p>
      <div style="background:#f8fafc;border-left:3px solid #0f766e;border-radius:8px;padding:16px 18px;margin:0 0 18px 0;">
        <ol style="margin:0;padding:0 0 0 18px;list-style:none;">
          ${questionsHtml}
        </ol>
      </div>
      <p style="margin:0 0 12px 0;">Even a short reply with whichever details you have handy is plenty—we will take care of the rest and send your live preview shortly.</p>
      <p style="margin:0 0 12px 0;font-size:13.5px;color:#0f766e;">Browse all 13 services &amp; transparent rates: <a href="${escapeHtml(PUBLIC_AGENCY_SHOWCASE_URL)}" style="color:#0f766e;font-weight:600;">${escapeHtml(PUBLIC_AGENCY_SHOWCASE_URL)}</a></p>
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
 * Priya's concise reply when a client asks "What other services do you offer?"
 * Shares our clean 1-link public Agency Showcase & Local Impulse-Buy Rate Card.
 */
export function buildPriyaServicesCatalogReply(input: {
  firstName?: string | null;
  clientName?: string | null;
  payeeName?: string;
}): {
  subject: string;
  body: string;
  showcaseUrl: string;
} {
  const first = input.firstName || 'there';
  const client = input.clientName || 'your business';
  const signOff = input.payeeName ? `Priya (on behalf of ${input.payeeName})` : 'Priya';
  return {
    showcaseUrl: PUBLIC_AGENCY_SHOWCASE_URL,
    subject: `All 13 Digital Services & Rate Card for ${client}`,
    body: [
      `Hi ${first},`,
      '',
      `Great question! You can browse all 13 of our Local Impulse-Buy services — including Boutique & Multi-Page Websites, Google Maps SEO + Printable Review QR, WhatsApp Auto Follow-up, and our 6 Tamper-Proof QR Micro-Apps (Hotel Menu, Clinic Pass, Salon/Turf Booking, Coaching Demo Pass, MIDC Bulk Catalog, Real Estate EMI Showcase) — right here:`,
      PUBLIC_AGENCY_SHOWCASE_URL,
      '',
      `Every service starts with a risk-free live preview first. Just reply with whichever one you'd like to explore for ${client}!`,
      '',
      `Warm regards,`,
      signOff,
    ].join('\n'),
  };
}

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

// ============================================================================
// Part 9: Smart Vision Photo Brain Ingestion -> ClientBrief + SQLite Deal Events
// ============================================================================

interface SqliteStatementLike {
  get(...params: unknown[]): unknown;
  run(...params: unknown[]): unknown;
}

interface SqliteDbLike {
  prepare(sql: string): SqliteStatementLike;
}

interface StorageLike {
  db?: SqliteDbLike;
  appendDealEvent?: (event: DealEvent) => Promise<void> | void;
  _cache?: {
    agencyDeals?: Array<{ dealId: string; clientBrief?: ClientBrief | null }>;
  };
}

export interface IngestClientPhotoAssetOptions extends ClassifyAndExtractPhotoOptions {
  dealId?: string;
  db?: SqliteDbLike;
  storage?: StorageLike;
  orchestrator?: { storage?: StorageLike };
  brief?: Partial<ClientBrief> | null;
  agentId?: string;
  now?: string;
}

export interface IngestClientPhotoAssetResult {
  extraction: VisionExtractionResult;
  brief: ClientBrief;
  dealId?: string;
  eventType?: 'VISION_MENU_EXTRACTED' | 'VISION_CARD_EXTRACTED' | 'VISION_MEDIA_ROUTED';
  persisted: boolean;
  eventLogged: boolean;
}

function normalizeUrlForBlockMatch(url: string | null | undefined): string {
  return String(url || '').trim();
}

function syncBriefMediaAndBlockedUrls(brief: ClientBrief): ClientBrief {
  const blockedList = dedupeStrings(
    (Array.isArray(brief.blocked_raw_image_urls) ? brief.blocked_raw_image_urls : [])
      .map((u) => normalizeUrlForBlockMatch(u))
      .filter(Boolean),
  );
  const blockedSet = new Set(blockedList.map((u) => u.toLowerCase()));

  const isNotBlocked = (u: string | null | undefined): u is string => {
    if (!u) return false;
    return !blockedSet.has(u.trim().toLowerCase());
  };

  const rawLogo = sanitizeMediaUrl(brief.media_pack?.logo_url ?? brief.logo_url) ?? null;
  const rawOwner =
    sanitizeMediaUrl(brief.media_pack?.owner_photo_url ?? brief.owner_photo_url) ?? null;
  const rawGallery = dedupeStrings(
    [
      ...(Array.isArray(brief.media_pack?.gallery_urls) ? brief.media_pack.gallery_urls : []),
      ...(Array.isArray(brief.gallery_images) ? brief.gallery_images : []),
    ]
      .map((u) => sanitizeMediaUrl(u))
      .filter((u): u is string => Boolean(u)),
  );

  const safeLogo = isNotBlocked(rawLogo) ? rawLogo : null;
  const safeOwner = isNotBlocked(rawOwner) ? rawOwner : null;
  const safeGallery = rawGallery.filter((u) => isNotBlocked(u)).slice(0, 8);

  const mediaPack: ClientMediaPack = {
    logo_url: safeLogo,
    owner_photo_url: safeOwner,
    gallery_urls: safeGallery,
  };

  brief.logo_url = safeLogo;
  brief.owner_photo_url = safeOwner;
  brief.gallery_images = [...safeGallery];
  brief.media_pack = mediaPack;
  brief.blocked_raw_image_urls = blockedList;

  const missing: string[] = [];
  if (!brief.whatsapp_number) missing.push('whatsapp_number');
  if (!brief.services || brief.services.length === 0) missing.push('services');
  if (!brief.business_timings) missing.push('business_timings');
  if (!brief.address) missing.push('address');
  if (!brief.brand_colors) missing.push('brand_colors');
  brief.missing_fields = missing;
  brief.brief_complete = Boolean(brief.whatsapp_number && brief.services.length > 0);
  return brief;
}

function mergeExtractedMenuItems(
  existing: ExtractedMenuItem[] | undefined,
  incoming: ExtractedMenuItem[],
): ExtractedMenuItem[] {
  const map = new Map<string, ExtractedMenuItem>();
  for (const item of existing ?? []) {
    if (!item?.name) continue;
    const key = item.name.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!map.has(key)) map.set(key, item);
  }
  for (const item of incoming) {
    if (!item?.name) continue;
    const key = item.name.toLowerCase().replace(/\s+/g, ' ').trim();
    map.set(key, item);
  }
  return Array.from(map.values()).slice(0, 80);
}

/**
 * Ingests any client-sent photo asset through the Smart Vision Photo Brain (`visionExtractor.ts`),
 * routes extracted paper-menu items / visiting-card data / brand media cleanly into `ClientBrief`,
 * strictly blocks paper-menu & visiting-card URLs from `media_pack`, logs a zero-secret audit event
 * into `deal_events`, and persists `client_brief_json` back to SQLite `agency_deals`.
 */
export async function ingestClientPhotoAsset(
  options: IngestClientPhotoAssetOptions,
): Promise<IngestClientPhotoAssetResult> {
  const extraction = await classifyAndExtractPhoto(options);
  const storage = options.storage ?? options.orchestrator?.storage;
  const db: SqliteDbLike | undefined = options.db ?? storage?.db;
  const dealId = options.dealId?.trim() || undefined;
  const now = options.now || new Date().toISOString();
  const agentId = options.agentId || 'sales-support';

  // 1. Load existing ClientBrief from SQLite `agency_deals` (when available) or options.brief
  let loadedFromDb: Partial<ClientBrief> | null = null;
  let dbClientName: string | undefined;
  if (db && dealId) {
    try {
      const row = db
        .prepare('SELECT client_name, client_brief_json FROM agency_deals WHERE deal_id = ?')
        .get(dealId) as { client_name?: string; client_brief_json?: string | null } | undefined;
      if (row) {
        dbClientName = row.client_name || undefined;
        if (row.client_brief_json) {
          const parsed = JSON.parse(row.client_brief_json);
          if (parsed && typeof parsed === 'object') {
            loadedFromDb = parsed as Partial<ClientBrief>;
          }
        }
      }
    } catch {
      loadedFromDb = null;
    }
  }

  const baseSource = loadedFromDb || options.brief || {};
  const brief: ClientBrief = {
    ...createEmptyClientBrief({
      businessName: baseSource.business_name || dbClientName,
      contactName: baseSource.contact_name,
    }),
    ...baseSource,
    services: Array.isArray(baseSource.services) ? [...baseSource.services] : [],
    special_requests: Array.isArray(baseSource.special_requests)
      ? [...baseSource.special_requests]
      : [],
    selected_addons: Array.isArray(baseSource.selected_addons)
      ? [...baseSource.selected_addons]
      : [],
    custom_requirements: Array.isArray(baseSource.custom_requirements)
      ? [...baseSource.custom_requirements]
      : [],
    extracted_menu_items: Array.isArray(baseSource.extracted_menu_items)
      ? [...baseSource.extracted_menu_items]
      : [],
    blocked_raw_image_urls: Array.isArray(baseSource.blocked_raw_image_urls)
      ? [...baseSource.blocked_raw_image_urls]
      : [],
  };

  let eventType: 'VISION_MENU_EXTRACTED' | 'VISION_CARD_EXTRACTED' | 'VISION_MEDIA_ROUTED' | undefined;
  let eventPayload: Record<string, unknown> = {};

  const recordBlockedSourceUrl = () => {
    const rawUrl = normalizeUrlForBlockMatch(options.sourceUrl);
    if (!rawUrl) return;
    const safeCandidate = sanitizeMediaUrl(rawUrl) || rawUrl;
    brief.blocked_raw_image_urls = dedupeStrings([
      ...(brief.blocked_raw_image_urls ?? []),
      rawUrl,
      safeCandidate,
    ]);
  };

  // 2. Apply strict 6-category routing rules
  if (extraction.category === 'PAPER_MENU_OR_RATE_CARD') {
    brief.extracted_menu_items = mergeExtractedMenuItems(
      brief.extracted_menu_items,
      extraction.menuItems,
    );
    if (brief.services.length === 0 && extraction.menuItems.length > 0) {
      brief.services = dedupeStrings(
        extraction.menuItems.slice(0, 8).map((item) => item.name),
      );
    }
    recordBlockedSourceUrl();
    eventType = 'VISION_MENU_EXTRACTED';
    eventPayload = {
      category: extraction.category,
      routingAction: extraction.routingAction,
      doNotRenderRawImage: true,
      extractedItemCount: extraction.menuItems.length,
      totalMenuItems: brief.extracted_menu_items.length,
      trustTag: extraction.trustTag,
    };
  } else if (extraction.category === 'VISITING_CARD') {
    const card = extraction.visitingCard;
    if (card) {
      if (card.businessName && !brief.business_name) {
        brief.business_name = card.businessName;
      }
      if (card.ownerName && !brief.owner_name) {
        brief.owner_name = card.ownerName;
      }
      if (card.whatsapp && !brief.whatsapp_number) {
        const normWa = normalizeWhatsAppNumber(card.whatsapp);
        if (normWa) brief.whatsapp_number = normWa;
      }
      if (card.phone && !brief.phone_number) {
        const normPhone = normalizeWhatsAppNumber(card.phone);
        if (normPhone) brief.phone_number = normPhone;
      }
      if (!brief.whatsapp_number && brief.phone_number) {
        brief.whatsapp_number = brief.phone_number;
      }
      if (card.address && !brief.address) {
        brief.address = card.address;
      }
      if (Array.isArray(card.services) && card.services.length > 0) {
        brief.services = dedupeStrings([...brief.services, ...card.services]).slice(0, 15);
      }
    }
    recordBlockedSourceUrl();
    eventType = 'VISION_CARD_EXTRACTED';
    eventPayload = {
      category: extraction.category,
      routingAction: extraction.routingAction,
      doNotRenderRawImage: true,
      fieldsExtracted: card ? Object.keys(card) : [],
      trustTag: extraction.trustTag,
    };
  } else if (
    extraction.category === 'BRAND_LOGO' ||
    extraction.category === 'OWNER_OR_DOCTOR_PHOTO' ||
    extraction.category === 'SHOP_OR_PRODUCT_GALLERY'
  ) {
    const safeUrl = extraction.sanitizedMediaUrl || sanitizeMediaUrl(options.sourceUrl) || undefined;
    if (safeUrl) {
      const currentPack: ClientMediaPack = {
        logo_url: brief.media_pack?.logo_url ?? brief.logo_url ?? null,
        owner_photo_url: brief.media_pack?.owner_photo_url ?? brief.owner_photo_url ?? null,
        gallery_urls: dedupeStrings([
          ...(brief.media_pack?.gallery_urls ?? []),
          ...(brief.gallery_images ?? []),
        ]),
      };
      if (extraction.category === 'BRAND_LOGO') {
        currentPack.logo_url = safeUrl;
        brief.logo_url = safeUrl;
      } else if (extraction.category === 'OWNER_OR_DOCTOR_PHOTO') {
        currentPack.owner_photo_url = safeUrl;
        brief.owner_photo_url = safeUrl;
      } else {
        currentPack.gallery_urls = dedupeStrings([
          ...(currentPack.gallery_urls ?? []),
          safeUrl,
        ]).slice(0, 8);
        brief.gallery_images = [...currentPack.gallery_urls];
      }
      brief.media_pack = currentPack;
    }
    eventType = 'VISION_MEDIA_ROUTED';
    eventPayload = {
      category: extraction.category,
      routingAction: extraction.routingAction,
      doNotRenderRawImage: false,
      targetSlot: extraction.suggestedSlot ?? null,
      routed: Boolean(safeUrl),
      trustTag: extraction.trustTag,
    };
  } else {
    recordBlockedSourceUrl();
  }

  // Always enforce blocked-URL exclusion & media_pack <-> flat field sync
  syncBriefMediaAndBlockedUrls(brief);

  // 3. Persist updated client_brief_json to SQLite `agency_deals`
  let persisted = false;
  if (db && dealId) {
    try {
      const result = db
        .prepare(
          'UPDATE agency_deals SET client_brief_json = ?, updated_at = ? WHERE deal_id = ?',
        )
        .run(JSON.stringify(brief), now, dealId) as { changes?: number } | undefined;
      persisted = (result?.changes ?? 0) > 0;
      if (storage?._cache?.agencyDeals) {
        const cached = storage._cache.agencyDeals.find((d) => d.dealId === dealId);
        if (cached) {
          cached.clientBrief = brief;
        }
      }
    } catch {
      persisted = false;
    }
  }

  // 4. Append zero-secret audit event into `deal_events`
  let eventLogged = false;
  if (eventType && dealId && (storage?.appendDealEvent || db)) {
    const dealEvent: DealEvent = {
      id: `evt-vision-${dealId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      dealId,
      agentId,
      eventType,
      payload: eventPayload,
      createdAt: now,
    };
    try {
      if (typeof storage?.appendDealEvent === 'function') {
        await storage.appendDealEvent(dealEvent);
        eventLogged = true;
      } else if (db) {
        db.prepare(
          `INSERT OR IGNORE INTO deal_events (
            id, deal_id, agent_id, event_type, payload_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          dealEvent.id,
          dealEvent.dealId,
          dealEvent.agentId,
          dealEvent.eventType,
          JSON.stringify(dealEvent.payload),
          dealEvent.createdAt,
        );
        eventLogged = true;
      }
    } catch {
      eventLogged = false;
    }
  }

  return {
    extraction,
    brief,
    ...(dealId ? { dealId } : {}),
    ...(eventType ? { eventType } : {}),
    persisted,
    eventLogged,
  };
}

/**
 * Part 10A Service-First Onboarding Message builder for Priya (`sales-support`).
 * Uses `getServiceSpecificQuestions(serviceId)` so Priya sends ONLY the 4-5 tailored
 * questions for the requested service + the universal custom-extra question (or a
 * friendly service picker when `serviceId` is unclear).
 */
export function buildServiceOnboardingMessage(
  serviceId: string | null | undefined,
  options?: {
    contactName?: string;
    clientName?: string;
  },
): {
  serviceId: string;
  needsServicePicker: boolean;
  questionnaire: ServiceQuestionnaire;
  message: string;
} {
  const questionnaire = getServiceSpecificQuestions(serviceId);
  const greetingName = options?.contactName?.trim();
  const businessNote = options?.clientName?.trim();
  const header = greetingName
    ? `Namaste ${greetingName}${businessNote ? ` (${businessNote})` : ''}!`
    : businessNote
      ? `Namaste ${businessNote} team!`
      : 'Namaste!';

  const lines = [
    header,
    '',
    questionnaire.introMessage,
    '',
    ...questionnaire.questions,
    '',
    `Extra: ${questionnaire.customExtraQuestion}`,
  ];

  return {
    serviceId: questionnaire.serviceId,
    needsServicePicker: questionnaire.needsServicePicker,
    questionnaire,
    message: lines.join('\n'),
  };
}


