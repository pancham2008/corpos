/**
 * CorpOS v4.4.0 — 4-Agent MetaGPT SOP Assembly-Line Web Studio (`src/agency/web-studio.mjs`)
 *
 * Pure ESM JavaScript, ZERO external dependencies, browser-safe & Node.js 24 LTS compatible.
 *
 * Assembly Line:
 *   Stage 1 — Aditi (`prod-ux`)          : UX & Visual Design Blueprint (`UX_SPEC_CREATED`)
 *   Stage 2 — Meera (`sales-copywriter`) : Conversion Web Copy Engine (`COPY_CREATED`)
 *   Stage 3 — Devansh (`eng-frontend`) &
 *             Rohan (`eng-dev`)          : Full Single-File Interactive HTML5 Build (`FRONTEND_BUILT`)
 *   Stage 4 — Zoya (`qa-design-critic`)  : Executable HTML/JS/Mobile QA + Auto-Repair (`QA_CRITIC_REPAIR`, `QA_CRITIC_PASSED`)
 */

/**
 * Escapes HTML special characters to prevent XSS / broken markup.
 * @param {unknown} input
 * @returns {string}
 */
export function escapeHtml(input) {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safe JSON serializer for embedding inside HTML `<script>` blocks.
 * Escapes `<`, `>`, `&`, and line/paragraph separators.
 * @param {unknown} value
 * @returns {string}
 */
function safeInlineJson(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Normalizes a phone/WhatsApp number to digits-only E.164 format (10–15 digits).
 * Returns `null` if empty or invalid.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function normalizePhoneDigits(raw) {
  const digits = String(raw ?? '').replace(/[^\d]/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) {
    return `91${digits}`;
  }
  if (digits.length === 11 && /^0[6-9]\d{9}$/.test(digits)) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length >= 10 && digits.length <= 15 && !/^0/.test(digits)) {
    return digits;
  }
  return null;
}

/**
 * Formats E.164 digits for clean human display (e.g. `919876543210` -> `+91 98765 43210`).
 * @param {string} digits
 * @returns {string}
 */
function formatPhoneDisplay(digits) {
  if (/^91\d{10}$/.test(digits)) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return `+${digits}`;
}

/**
 * Strips raw email reply leakage, quoted threads, and placeholder tokens from client-derived text.
 * @param {unknown} raw
 * @returns {string}
 */
function sanitizeClientCopy(raw) {
  let s = String(raw ?? '').replace(/\r\n?/g, '\n');
  // Cut quoted email threads
  s = s.replace(/On\s+[^\n]{5,120}\bwrote:[\s\S]*/gi, '');
  // Strip raw email opener / boilerplate & placeholder markers
  const bannedPatterns = [
    /\byes,?\s+i\s+am\s+interested\b[^.!?\n]*/gi,
    /\byes,?\s+i'?m\s+interested\b[^.!?\n]*/gi,
    /\byes,?\s+please\s+build\b[^.!?\n]*/gi,
    /\bwe\s+are\s+interested\b[^.!?\n]*/gi,
    /\[INSERT[^\]]*\]/gi,
    /\bTBD\b/g,
    /\bLorem\s+ipsum\b[^.!?\n]*/gi,
  ];
  for (const pat of bannedPatterns) {
    s = s.replace(pat, '');
  }
  return s.replace(/\s+/g, ' ').trim();
}

const STUDIO_INDIAN_ADDRESS_STRUCTURAL_EN =
  /\b(?:main\s+road|road|rd\.?|marg|chowk|nagar|wadi|gaon|colony|society|apartments?|apts?\.?|plaza|complex|tower|building|bldg\.?|shop\s*(?:no\.?\s*)?\d*|flat\s*(?:no\.?\s*)?\d*|floor|lane|galli|sector\s*\d*|phase\s*\d*|near|opp\.?|opposite|behind|beside|taluka|tal\.?|dist\.?|district|pin\s*(?:code\s*)?\d{6}|4\d{5})\b/i;

const STUDIO_INDIAN_PLACE_SUFFIX_EN = /[a-z]{3,}(?:wadi|nagar|gaon|chowk|marg)\b/i;

const STUDIO_INDIAN_CITIES_EN =
  /\b(?:pune|pimpri|chinchwad|pimpri[-\s]chinchwad|kalewadi|wakad|hinjewadi|kothrud|baner|aundh|hadapsar|kharadi|viman\s+nagar|koregaon\s+park|kalyani\s+nagar|shivajinagar|swargate|katraj|deccan|nigdi|akurdi|bhosari|pimple\s+saudagar|mumbai|thane|navi\s+mumbai|nashik|nagpur|kolhapur|satara|sangli|solapur|aurangabad|chhatrapati\s+sambhajinagar|maharashtra|india)\b/i;

const STUDIO_INDIAN_PLACE_DEVANAGARI =
  /(?:रोड|मार्ग|चौक|नगर|वाडी|गाव|कॉलनी|सोसायटी|दुकान|मजला|जवळ|समोरील|मागे|तालुका|जिल्हा|पिन|पुणे|पिंपरी|चिंचवड|काळेवाडी|वाकड|कोथरूड|बाणेर|हिंजवडी|औंध|हडपसर|खराडी|मुंबई|ठाणे|नवी\s+मुंबई|नाशिक|नागपूर|कोल्हापूर|सातारा|सांगली|सोलापूर|औरंगाबाद|छत्रपती\s+संभाजीनगर|महाराष्ट्र|भारत)/u;

function isLikelyPlaceOrAddressTokenLocal(text) {
  const s = String(text ?? '').trim();
  if (!s) return false;
  return (
    STUDIO_INDIAN_ADDRESS_STRUCTURAL_EN.test(s) ||
    STUDIO_INDIAN_PLACE_SUFFIX_EN.test(s) ||
    STUDIO_INDIAN_CITIES_EN.test(s) ||
    STUDIO_INDIAN_PLACE_DEVANAGARI.test(s)
  );
}

const STUDIO_CLI_FLAG_RE =
  /(?:^|[\s"'&?=/+(])--(?:name|company|email|amount|contact|doctor|owner)(?=$|[\s"'&?=.,;:)!+\/<])/i;

const STUDIO_CLI_FLAG_STRIP_RE =
  /\s*--(?:name|company|email|amount|contact|doctor|owner)(?:=\S+)?/gi;

const STUDIO_FIELD_LABEL_LEAK_RE =
  /(?:^|[\s,.;|("'])(?:Address|Colors?|Colours?|Logo\/Photos?|Timings?|Working\s+Hours?)\s*:\s*\S/i;

const STUDIO_TRUNCATED_WORD_LEAK_RE =
  /(?:Colors?|Colours?|Logo\/Photos?|Address|Timings?)\s*:\s*[A-Za-z]{1,4}(?:\s*[.,;!?]|\s*$)/i;

const STUDIO_TRAILING_LABEL_CUT_RE =
  /\s+(?:Address|Colors?|Colours?|Logo(?:\s*\/\s*Photos?)?|Photos?|Timings?|Working\s+Hours?|Opening\s+Hours?|WhatsApp|Services?|Doctor|Owner|पत्ता|वेळ|रंग|लोगो|फोटो)\s*[:=][\s\S]*$/iu;

const STUDIO_DOCTOR_PREFIX_RE = /^(?:dr\.?|mr\.?|mrs\.?|ms\.?|prof\.?|डॉ\.?)\s+/iu;

function trimAtWordBoundary(raw, maxLen = 180) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  const sliced = s.slice(0, maxLen);
  const idx = Math.max(sliced.lastIndexOf(','), sliced.lastIndexOf(' '));
  return (idx > Math.floor(maxLen * 0.5) ? sliced.slice(0, idx) : sliced)
    .replace(/[\s,;:-]+$/, '')
    .trim();
}

function sanitizeStudioField(raw, maxLen = 180) {
  let s = sanitizeClientCopy(raw);
  // Strip any leading raw onboarding label (e.g. "Address: Shop 12")
  s = s.replace(
    /^(?:Address|Colors?|Colours?|Logo(?:\s*\/\s*Photos?)?|Timings?|Working\s+Hours?|Services?|WhatsApp|Doctor|Owner|पत्ता|वेळ|रंग)\s*[:=]\s*/iu,
    '',
  );
  // Cut any trailing leaked field label and everything after it
  s = s.replace(STUDIO_TRAILING_LABEL_CUT_RE, '');
  // Strip any leaked CLI flag tokens
  s = s.replace(STUDIO_CLI_FLAG_STRIP_RE, ' ');
  return trimAtWordBoundary(s.replace(/[\s,;:-]+$/, ''), maxLen);
}

function sanitizeStudioNiche(raw) {
  let s = sanitizeClientCopy(raw);
  s = s.replace(STUDIO_CLI_FLAG_STRIP_RE, ' ');
  s = s.replace(STUDIO_TRAILING_LABEL_CUT_RE, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s || 'Local Business Services';
}

function isCleanStudioServiceTitle(raw, ownerName = null) {
  const title = sanitizeStudioField(raw, 70);
  if (title.length < 2) return false;
  if (STUDIO_CLI_FLAG_RE.test(title)) return false;
  if (STUDIO_FIELD_LABEL_LEAK_RE.test(title)) return false;
  if (isLikelyPlaceOrAddressTokenLocal(title)) return false;
  if (STUDIO_DOCTOR_PREFIX_RE.test(title)) return false;
  if (/\b(?:BDS|MDS|MBBS|BAMS|BHMS|BPT|MPT|LLB)\b/i.test(title)) return false;
  if (ownerName) {
    const cleanOwner = String(ownerName).replace(STUDIO_DOCTOR_PREFIX_RE, '').trim().toLowerCase();
    const lower = title.toLowerCase();
    if (
      lower === String(ownerName).trim().toLowerCase() ||
      (cleanOwner.length >= 3 && (lower === cleanOwner || lower.includes(cleanOwner)))
    ) {
      return false;
    }
  }
  return true;
}

function sanitizeBriefForStudio(clientBrief) {
  if (!clientBrief || typeof clientBrief !== 'object') return clientBrief;
  const ownerName = clientBrief.owner_name ? sanitizeStudioField(clientBrief.owner_name, 80) : null;
  const ownerQualification = clientBrief.owner_qualification
    ? sanitizeStudioField(clientBrief.owner_qualification, 80)
    : null;
  return {
    ...clientBrief,
    business_name: clientBrief.business_name ? sanitizeStudioField(clientBrief.business_name, 100) : '',
    owner_name: ownerName,
    owner_qualification: ownerQualification,
    business_timings: clientBrief.business_timings
      ? sanitizeStudioField(clientBrief.business_timings, 120)
      : null,
    address: clientBrief.address ? sanitizeStudioField(clientBrief.address, 180) : null,
    brand_colors: clientBrief.brand_colors
      ? sanitizeStudioField(clientBrief.brand_colors, 60)
      : null,
    services: Array.isArray(clientBrief.services)
      ? clientBrief.services
          .map((s) => sanitizeStudioField(s, 70))
          .filter((s) => isCleanStudioServiceTitle(s, ownerName))
      : [],
  };
}

function sanitizeDealForStudio(deal) {
  if (!deal || typeof deal !== 'object') return deal;
  return {
    ...deal,
    clientName: deal.clientName ? sanitizeStudioField(deal.clientName, 100) : deal.clientName,
    niche: sanitizeStudioNiche(deal.niche),
  };
}

function toTitlePhrase(raw) {
  return String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function dedupeStrings(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const cleaned = sanitizeClientCopy(item);
    if (!cleaned || cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

function detectIndustryKey(niche, businessName = '') {
  const hay = `${niche || ''} ${businessName || ''}`.toLowerCase();
  if (/dental|dentist|orthodont|clinic|doctor|hospital|medical|health|physio|derma|skin|care|pharma/.test(hay)) {
    return 'dental_medical';
  }
  if (/salon|spa|beauty|makeup|hair|groom|nail|parlour|parlor|aesthetic|bridal/.test(hay)) {
    return 'salon_spa';
  }
  if (/gym|fitness|yoga|pilates|crossfit|workout|trainer|athletic|wellness/.test(hay)) {
    return 'gym_fitness';
  }
  if (/restaurant|cafe|coffee|bakery|bistro|food|dining|kitchen|catering|hotel|sweet/.test(hay)) {
    return 'restaurant_cafe';
  }
  if (/legal|law|advocate|chartered|accountant|\bca\b|tax|consult|real\s*estate|property|architect|agency|finance/.test(hay)) {
    return 'legal_consulting';
  }
  return 'default';
}

const INDUSTRY_PALETTES = {
  dental_medical: {
    themeMode: 'light',
    bg: '#FAFCFC',
    surface: '#FFFFFF',
    surfaceAlt: '#F0FDFA',
    primary: '#0F766E',
    primaryDark: '#0D5D56',
    soft: '#CCFBF1',
    ink: '#0F172A',
    muted: '#475569',
    accent: '#D97706',
    border: '#DCE7E6',
    heroGradient: 'linear-gradient(135deg, #F0FDFA 0%, #FAFCFC 55%, #FFFFFF 100%)',
  },
  salon_spa: {
    themeMode: 'light',
    bg: '#FDFBF7',
    surface: '#FFFFFF',
    surfaceAlt: '#FFF5F6',
    primary: '#881337',
    primaryDark: '#6B0F2B',
    soft: '#FFE4E6',
    ink: '#1C1917',
    muted: '#57534E',
    accent: '#C29B61',
    border: '#EDE6DD',
    heroGradient: 'linear-gradient(135deg, #FFF5F6 0%, #FDFBF7 60%, #FFFFFF 100%)',
  },
  gym_fitness: {
    themeMode: 'dark',
    bg: '#0B1120',
    surface: '#1E293B',
    surfaceAlt: '#131C2E',
    primary: '#10B981',
    primaryDark: '#059669',
    soft: '#064E3B',
    ink: '#F8FAFC',
    muted: '#94A3B8',
    accent: '#34D399',
    border: '#334155',
    heroGradient: 'linear-gradient(135deg, #0F172A 0%, #0B1120 60%, #111C2E 100%)',
  },
  restaurant_cafe: {
    themeMode: 'light',
    bg: '#FFFBEB',
    surface: '#FFFFFF',
    surfaceAlt: '#FEF3C7',
    primary: '#78350F',
    primaryDark: '#451A03',
    soft: '#FDE68A',
    ink: '#1C1917',
    muted: '#57534E',
    accent: '#D97706',
    border: '#F3DFB4',
    heroGradient: 'linear-gradient(135deg, #FEF3C7 0%, #FFFBEB 60%, #FFFFFF 100%)',
  },
  legal_consulting: {
    themeMode: 'light',
    bg: '#FFFFFF',
    surface: '#F8FAFC',
    surfaceAlt: '#EFF6FF',
    primary: '#1E3A8A',
    primaryDark: '#172554',
    soft: '#DBEAFE',
    ink: '#0F172A',
    muted: '#475569',
    accent: '#2563EB',
    border: '#E2E8F0',
    heroGradient: 'linear-gradient(135deg, #EFF6FF 0%, #FFFFFF 60%, #F8FAFC 100%)',
  },
  default: {
    themeMode: 'light',
    bg: '#F8FAFC',
    surface: '#FFFFFF',
    surfaceAlt: '#EEF2FF',
    primary: '#4338CA',
    primaryDark: '#312E81',
    soft: '#E0E7FF',
    ink: '#0F172A',
    muted: '#475569',
    accent: '#059669',
    border: '#E2E8F0',
    heroGradient: 'linear-gradient(135deg, #EEF2FF 0%, #F8FAFC 60%, #FFFFFF 100%)',
  },
};

function collectRevisionTexts(revisionNotes) {
  if (!Array.isArray(revisionNotes)) return [];
  const texts = [];
  for (const note of revisionNotes) {
    if (!note) continue;
    if (typeof note === 'string') {
      texts.push(note);
      continue;
    }
    if (note.rawSummary) texts.push(String(note.rawSummary));
    if (Array.isArray(note.parsedChanges)) {
      for (const ch of note.parsedChanges) {
        if (ch) texts.push(String(ch));
      }
    }
  }
  return texts;
}

/**
 * Applies explicit client color / dark-mode overrides from `clientBrief` and `revisionNotes`.
 * Latest revision note takes highest precedence.
 */
function applyDynamicColorOverrides(basePalette, sources) {
  const palette = { ...basePalette };
  let themeMode = basePalette.themeMode;
  let overrideReason = null;

  for (const rawSource of sources) {
    const src = String(rawSource || '').trim();
    if (!src) continue;
    const lower = src.toLowerCase();

    // Theme mode overrides
    if (/\b(?:dark\s*mode|dark\s*theme|dark\s*luxury|charcoal\s*black|midnight\s*dark)\b/i.test(lower)) {
      themeMode = 'dark';
      palette.bg = '#0B1120';
      palette.surface = '#1E293B';
      palette.surfaceAlt = '#131C2E';
      palette.ink = '#F8FAFC';
      palette.muted = '#94A3B8';
      palette.border = '#334155';
      palette.heroGradient = 'linear-gradient(135deg, #0F172A 0%, #0B1120 65%, #111C2E 100%)';
      overrideReason = 'dark_mode';
    } else if (/\b(?:light\s*mode|minimal\s*white|clean\s*light)\b/i.test(lower)) {
      themeMode = 'light';
      palette.bg = '#FFFFFF';
      palette.surface = '#FFFFFF';
      palette.surfaceAlt = '#F8FAFC';
      palette.ink = '#0F172A';
      palette.muted = '#475569';
      palette.border = '#E2E8F0';
      overrideReason = 'light_minimal';
    }

    // Explicit hex color override
    const hexMatch = src.match(/#([0-9a-fA-F]{6})\b/);
    if (hexMatch) {
      const hex = `#${hexMatch[1].toUpperCase()}`;
      palette.primary = hex;
      palette.primaryDark = hex;
      overrideReason = `hex:${hex}`;
      continue;
    }

    // Named color overrides
    if (/\bnavy(?:\s+blue)?\b/i.test(lower)) {
      palette.primary = '#1E3A8A';
      palette.primaryDark = '#172554';
      palette.soft = themeMode === 'dark' ? '#1E3A8A' : '#DBEAFE';
      palette.accent = '#2563EB';
      if (themeMode === 'light') {
        palette.surfaceAlt = '#EFF6FF';
        palette.heroGradient = 'linear-gradient(135deg, #EFF6FF 0%, #F8FAFC 60%, #FFFFFF 100%)';
      }
      overrideReason = 'navy_blue';
    } else if (/\b(?:royal\s*blue|sky\s*blue|slate\s*blue|\bblue\b)\b/i.test(lower)) {
      palette.primary = '#1D4ED8';
      palette.primaryDark = '#1E40AF';
      palette.soft = themeMode === 'dark' ? '#1E3A8A' : '#DBEAFE';
      palette.accent = '#2563EB';
      if (themeMode === 'light') {
        palette.surfaceAlt = '#EFF6FF';
        palette.heroGradient = 'linear-gradient(135deg, #EFF6FF 0%, #F8FAFC 60%, #FFFFFF 100%)';
      }
      overrideReason = 'blue';
    } else if (/\b(?:emerald|forest|mint|sage|\bgreen\b)\b/i.test(lower)) {
      palette.primary = '#047857';
      palette.primaryDark = '#065F46';
      palette.soft = themeMode === 'dark' ? '#064E3B' : '#D1FAE5';
      palette.accent = '#10B981';
      if (themeMode === 'light') {
        palette.surfaceAlt = '#ECFDF5';
        palette.heroGradient = 'linear-gradient(135deg, #ECFDF5 0%, #F8FAFC 60%, #FFFFFF 100%)';
      }
      overrideReason = 'green';
    } else if (/\b(?:purple|violet|indigo)\b/i.test(lower)) {
      palette.primary = '#6D28D9';
      palette.primaryDark = '#4C1D95';
      palette.soft = themeMode === 'dark' ? '#3B0764' : '#EDE9FE';
      palette.accent = '#7C3AED';
      if (themeMode === 'light') {
        palette.surfaceAlt = '#F5F3FF';
        palette.heroGradient = 'linear-gradient(135deg, #F5F3FF 0%, #F8FAFC 60%, #FFFFFF 100%)';
      }
      overrideReason = 'purple';
    } else if (/\b(?:warm\s*gold|rose\s*gold|gold|amber)\b/i.test(lower)) {
      palette.primary = '#B45309';
      palette.primaryDark = '#78350F';
      palette.soft = themeMode === 'dark' ? '#451A03' : '#FEF3C7';
      palette.accent = '#D97706';
      if (themeMode === 'light') {
        palette.surfaceAlt = '#FFFBEB';
        palette.heroGradient = 'linear-gradient(135deg, #FFFBEB 0%, #FDFBF7 60%, #FFFFFF 100%)';
      }
      overrideReason = 'gold';
    } else if (/\b(?:medical\s*teal|dark\s*teal|turquoise|\bteal\b)\b/i.test(lower)) {
      palette.primary = '#0F766E';
      palette.primaryDark = '#115E59';
      palette.soft = themeMode === 'dark' ? '#134E4A' : '#CCFBF1';
      palette.accent = '#D97706';
      if (themeMode === 'light') {
        palette.surfaceAlt = '#F0FDFA';
        palette.heroGradient = 'linear-gradient(135deg, #F0FDFA 0%, #FAFCFC 60%, #FFFFFF 100%)';
      }
      overrideReason = 'teal';
    } else if (/\b(?:burgundy|crimson|maroon|\bred\b)\b/i.test(lower)) {
      palette.primary = '#9F1239';
      palette.primaryDark = '#881337';
      palette.soft = themeMode === 'dark' ? '#4C0519' : '#FFE4E6';
      palette.accent = '#E11D48';
      if (themeMode === 'light') {
        palette.surfaceAlt = '#FFF1F2';
        palette.heroGradient = 'linear-gradient(135deg, #FFF1F2 0%, #FDFBF7 60%, #FFFFFF 100%)';
      }
      overrideReason = 'burgundy';
    }
  }

  return { palette, themeMode, overrideReason };
}

/**
 * STAGE 1 — Aditi (`prod-ux`): UX & Visual Design Architect.
 * Produces structured `uxSpec` with industry-calibrated palette, dynamic client color/theme
 * overrides, typography, section architecture, trust stats, and CTA hierarchy.
 */
export function runAditiUxBlueprint({ deal, clientBrief = null, revisionNotes = [], dealEvents = [] }) {
  const businessName = sanitizeClientCopy(clientBrief?.business_name || deal?.clientName || 'Your Business');
  const niche = sanitizeClientCopy(deal?.niche || 'Local Business Services');
  const industryKey = detectIndustryKey(niche, businessName);
  const basePalette = INDUSTRY_PALETTES[industryKey] || INDUSTRY_PALETTES.default;

  // Apply brief first, then revisionNotes in chronological order so latest revision wins!
  const colorSources = [
    clientBrief?.style_preference || '',
    clientBrief?.brand_colors || '',
    ...collectRevisionTexts(revisionNotes),
  ];
  const { palette, themeMode, overrideReason } = applyDynamicColorOverrides(basePalette, colorSources);

  const trustStatsByIndustry = {
    dental_medical: [
      { value: '10,000+', label: 'Happy Patients Treated' },
      { value: '4.9 ★', label: 'Verified Local Rating' },
      { value: 'Same-Day', label: 'Priority Slot Confirmation' },
    ],
    salon_spa: [
      { value: '5,000+', label: 'Styled Clients & Brides' },
      { value: '4.9 ★', label: 'Client Satisfaction' },
      { value: '100%', label: 'Premium Authentic Products' },
    ],
    gym_fitness: [
      { value: '1,200+', label: 'Active Transformations' },
      { value: 'Certified', label: 'Personal Coaches' },
      { value: '6 AM – 10 PM', label: 'Flexible Training Batches' },
    ],
    restaurant_cafe: [
      { value: 'Fresh Daily', label: 'Handcrafted Ingredients' },
      { value: '4.8 ★', label: 'Diner Reviews' },
      { value: 'Instant', label: 'WhatsApp Table Reserve' },
    ],
    legal_consulting: [
      { value: '500+', label: 'Businesses Advised' },
      { value: '100%', label: 'Confidential & Transparent' },
      { value: '24 hr', label: 'Consultation Turnaround' },
    ],
    default: [
      { value: '500+', label: 'Satisfied Local Clients' },
      { value: '4.9 ★', label: 'Trusted Service Quality' },
      { value: 'Fast Reply', label: 'Direct WhatsApp Support' },
    ],
  };

  const ctaByIndustry = {
    dental_medical: 'Book Appointment via WhatsApp',
    salon_spa: 'Reserve Salon Slot on WhatsApp',
    gym_fitness: 'Book Free Trial on WhatsApp',
    restaurant_cafe: 'Reserve a Table via WhatsApp',
    legal_consulting: 'Schedule Consultation on WhatsApp',
    default: 'Book via WhatsApp',
  };

  return {
    agentId: 'prod-ux',
    agentName: 'Aditi',
    industryKey,
    themeMode,
    overrideReason,
    palette,
    typography: {
      headingFont:
        industryKey === 'salon_spa' || industryKey === 'restaurant_cafe'
          ? 'Georgia, "Times New Roman", serif'
          : '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
      bodyFont:
        '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    },
    sectionOrder: [
      'header',
      'hero',
      'services',
      'about',
      'booking',
      'testimonials',
      'faq',
      'footer',
    ],
    trustStats: trustStatsByIndustry[industryKey] || trustStatsByIndustry.default,
    ctaLabel: ctaByIndustry[industryKey] || ctaByIndustry.default,
    secondaryCtaLabel: 'View Services',
    traceEventCount: Array.isArray(dealEvents) ? dealEvents.length : 0,
  };
}

/**
 * Extracts newly requested services from revision notes (e.g. "add Braces", "add Root Canal & Aligners").
 */
function extractRequestedServicesFromRevisions(revisionNotes) {
  const found = [];
  const texts = collectRevisionTexts(revisionNotes);
  const stopWords = /^(?:a|an|the|more|new|extra|some|pricing|price|color|colour|theme|navy|blue|dark|light|green|red|gold|purple|page|website|bigger|larger|section|whatsapp|booking)$/i;

  for (const raw of texts) {
    const text = sanitizeClientCopy(raw);
    if (!text) continue;

    // Pattern 1: "add <Service Name>" up to punctuation or conjunction boundaries
    const addRegex =
      /\b(?:add|include|also\s+add|showcase|highlight|feature)\s+(?:a\s+|an\s+|the\s+)?([a-zA-Z0-9][a-zA-Z0-9\s&/-]{1,36}?)(?=\s+(?:service|treatment|section|package|card|in\s+|to\s+|and\s+change|please|too|as\s+well)\b|[,.;!\n]|$)/gi;
    let m;
    while ((m = addRegex.exec(text)) !== null) {
      const candidate = m[1].trim();
      const words = candidate.split(/\s+/).filter(Boolean);
      if (
        candidate.length >= 3 &&
        words.length <= 4 &&
        !stopWords.test(candidate) &&
        !/^(?:change|make|update|fix|remove)\b/i.test(candidate) &&
        !/\b(?:color|colour|navy|blue|dark\s*mode|whatsapp\s*number|font|bigger)\b/i.test(candidate)
      ) {
        found.push(toTitlePhrase(candidate));
      }
    }
  }
  return dedupeStrings(found);
}

const DEFAULT_SERVICES_BY_INDUSTRY = {
  dental_medical: [
    {
      title: 'Painless Root Canal',
      description: 'Single-sitting rotary endodontics with digital X-rays and gentle anesthesia for fast tooth relief.',
      tag: 'Specialist Care',
      iconKey: 'spark',
    },
    {
      title: 'Dental Implants',
      description: 'Natural-looking titanium implants engineered for long-term bite strength and confident smiles.',
      tag: 'Permanent Solution',
      iconKey: 'shield',
    },
    {
      title: 'Teeth Whitening & Smile Design',
      description: 'Safe clinical brightening and cosmetic contouring to lift stains in a single visit.',
      tag: 'Popular',
      iconKey: 'star',
    },
    {
      title: 'Braces & Clear Aligners',
      description: 'Precision orthodontic alignment options tailored for teens and adults with minimal discomfort.',
      tag: 'Custom Plan',
      iconKey: 'check',
    },
    {
      title: 'Scaling & Preventive Checkups',
      description: 'Ultrasonic cleaning, gum health screening, and preventive guidance for the whole family.',
      tag: 'Routine Care',
      iconKey: 'heart',
    },
  ],
  salon_spa: [
    {
      title: 'Precision Haircut & Styling',
      description: 'Tailored cuts, blowouts, and restorative scalp care crafted around your face shape and texture.',
      tag: 'Signature',
      iconKey: 'spark',
    },
    {
      title: 'Bridal & Occasion Makeup',
      description: 'HD and airbrush looks designed to stay luminous and photogenic through every celebration.',
      tag: 'Most Booked',
      iconKey: 'star',
    },
    {
      title: 'Organic Glow Facials',
      description: 'Dermatologically safe hydration, de-tan, and deep-cleansing rituals for radiant skin.',
      tag: 'Skin Care',
      iconKey: 'heart',
    },
    {
      title: 'Aromatherapy & Spa Rituals',
      description: 'Calming full-body relaxation therapies using pure botanical oils in serene private suites.',
      tag: 'Relaxation',
      iconKey: 'shield',
    },
  ],
  gym_fitness: [
    {
      title: '1-on-1 Personal Training',
      description: 'Goal-focused strength, mobility, and fat-loss coaching with weekly progress tracking.',
      tag: 'Coach Led',
      iconKey: 'star',
    },
    {
      title: 'Strength & Conditioning Zone',
      description: 'Commercial free weights, Olympic racks, and functional turf built for serious progression.',
      tag: 'All Access',
      iconKey: 'shield',
    },
    {
      title: 'HIIT & Group Fitness Batches',
      description: 'High-energy morning and evening coach-led circuits that keep motivation effortless.',
      tag: 'Popular',
      iconKey: 'spark',
    },
    {
      title: 'Nutrition & Body Composition',
      description: 'Practical Indian-friendly meal plans paired with monthly body-composition check-ins.',
      tag: 'Results',
      iconKey: 'check',
    },
  ],
  restaurant_cafe: [
    {
      title: 'Chef Signature Mains',
      description: 'Slow-cooked seasonal favorites plated fresh to order with locally sourced spices and produce.',
      tag: 'House Favorite',
      iconKey: 'star',
    },
    {
      title: 'Artisanal Coffee & Cold Brews',
      description: 'Single-origin espresso pours, velvety lattes, and refreshing signature coolers crafted fresh.',
      tag: 'All Day',
      iconKey: 'spark',
    },
    {
      title: 'Family Dining & Group Tables',
      description: 'Warm seating for celebrations, business lunches, and weekend dinners with instant reservation.',
      tag: 'Reserve Now',
      iconKey: 'heart',
    },
    {
      title: 'Private Events & Catering',
      description: 'Curated menus and dependable on-time service for birthdays, office gatherings, and celebrations.',
      tag: 'Custom Menu',
      iconKey: 'check',
    },
  ],
  legal_consulting: [
    {
      title: 'Business Registration & Compliance',
      description: 'End-to-end entity incorporation, GST, and annual statutory filings handled on schedule.',
      tag: 'Core Service',
      iconKey: 'shield',
    },
    {
      title: 'Tax Planning & Advisory',
      description: 'Proactive structuring and clean audit-ready documentation to safeguard business margins.',
      tag: 'Advisory',
      iconKey: 'check',
    },
    {
      title: 'Contracts & Commercial Review',
      description: 'Clear, enforceable agreements drafted and reviewed to protect founders and enterprises.',
      tag: 'Fixed Fee',
      iconKey: 'spark',
    },
    {
      title: 'Dedicated Retainer Desk',
      description: 'Direct senior counsel and rapid WhatsApp scheduling whenever critical decisions arise.',
      tag: 'Priority',
      iconKey: 'star',
    },
  ],
  default: [
    {
      title: 'Core Consultation & Assessment',
      description: 'Clear upfront diagnosis, transparent scope, and tailored recommendations from our specialists.',
      tag: 'Popular',
      iconKey: 'spark',
    },
    {
      title: 'End-to-End Service Delivery',
      description: 'Reliable execution with attentive communication, quality checkpoints, and zero hidden surprises.',
      tag: 'Trusted',
      iconKey: 'shield',
    },
    {
      title: 'Priority Express Scheduling',
      description: 'Book convenient same-day or weekend time slots directly through WhatsApp in seconds.',
      tag: 'Fast Track',
      iconKey: 'star',
    },
    {
      title: 'Ongoing Support & Care',
      description: 'Dedicated post-service follow-up so you always have a trusted local partner to count on.',
      tag: 'Dedicated',
      iconKey: 'heart',
    },
  ],
};

function buildServiceDescription(title, businessName, industryKey) {
  const lower = title.toLowerCase();
  if (/braces|aligner|ortho/.test(lower)) {
    return `Precision ${title} options at ${businessName} tailored for comfortable, predictable smile alignment and clear progress milestones.`;
  }
  if (/root canal/.test(lower)) {
    return `Gentle, modern ${title} procedures at ${businessName} focused on rapid pain relief and long-term tooth preservation.`;
  }
  if (/implant/.test(lower)) {
    return `High-precision ${title} at ${businessName} designed for natural aesthetics, durable bite strength, and lasting confidence.`;
  }
  if (/whiten|cleaning|scaling|polish/.test(lower)) {
    return `Safe clinical ${title} at ${businessName} that refreshes brightness and supports lasting oral hygiene in one appointment.`;
  }
  if (industryKey === 'dental_medical') {
    return `Specialized ${title} performed at ${businessName} with modern equipment, strict sterilization, and transparent treatment guidance.`;
  }
  if (industryKey === 'salon_spa') {
    return `Signature ${title} at ${businessName} using authentic products and personalized attention for lasting results.`;
  }
  if (industryKey === 'gym_fitness') {
    return `Structured ${title} programs at ${businessName} guided by certified trainers to help you reach measurable milestones.`;
  }
  return `Dedicated ${title} delivered by the ${businessName} team with transparent pricing, clear timelines, and effortless WhatsApp scheduling.`;
}

/**
 * STAGE 2 — Meera (`sales-copywriter`): Conversion Web Copy Engine.
 * Produces structured, persuasive local-business `copySpec` strictly from `clientBrief`
 * and `revisionNotes` with ZERO raw email reply or placeholder leakage.
 */
export function runMeeraCopyEngine({ deal, clientBrief = null, revisionNotes = [], uxSpec }) {
  const safeDeal = sanitizeDealForStudio(deal);
  const safeBrief = sanitizeBriefForStudio(clientBrief);
  const businessName = sanitizeStudioField(safeBrief?.business_name || safeDeal?.clientName || 'Your Business', 100) || 'Your Business';
  const niche = sanitizeStudioNiche(safeDeal?.niche || 'Local Business Services');
  const industryKey = uxSpec?.industryKey || detectIndustryKey(niche, businessName);
  const timings = sanitizeStudioField(safeBrief?.business_timings || '', 120);
  const address = sanitizeStudioField(safeBrief?.address || '', 180);
  const ownerName = sanitizeStudioField(safeBrief?.owner_name || '', 80);
  const ownerQual = sanitizeStudioField(safeBrief?.owner_qualification || '', 80);
  const ownerSentence = ownerName
    ? ` Led by ${ownerName}${ownerQual ? ` (${ownerQual})` : ''}, our team focuses on dependable, personal care.`
    : '';

  // Merge clientBrief.services + services explicitly requested in revisionNotes (filtered against places/labels/CLI flags)
  const briefServices = Array.isArray(safeBrief?.services) ? safeBrief.services : [];
  const revisionServices = extractRequestedServicesFromRevisions(revisionNotes).filter((s) =>
    isCleanStudioServiceTitle(s, ownerName),
  );
  const mergedServiceTitles = dedupeStrings([...briefServices, ...revisionServices]).filter((s) =>
    isCleanStudioServiceTitle(s, ownerName),
  );

  const defaults = DEFAULT_SERVICES_BY_INDUSTRY[industryKey] || DEFAULT_SERVICES_BY_INDUSTRY.default;
  const iconCycle = ['spark', 'shield', 'star', 'check', 'heart', 'spark'];
  const tagCycle = ['Specialist Choice', 'Popular', 'Trusted Care', 'Custom Plan', 'Recommended', 'Featured'];

  const services = [];
  const usedTitles = new Set();

  for (let i = 0; i < mergedServiceTitles.length && services.length < 6; i += 1) {
    const title = mergedServiceTitles[i];
    const key = title.toLowerCase();
    if (usedTitles.has(key)) continue;
    usedTitles.add(key);
    const matchingDefault = defaults.find((d) => d.title.toLowerCase().includes(key) || key.includes(d.title.toLowerCase()));
    services.push({
      title,
      description: matchingDefault ? matchingDefault.description : buildServiceDescription(title, businessName, industryKey),
      tag: matchingDefault ? matchingDefault.tag : tagCycle[i % tagCycle.length],
      iconKey: matchingDefault ? matchingDefault.iconKey : iconCycle[i % iconCycle.length],
    });
  }

  // Ensure at least 4 rich service cards
  for (const def of defaults) {
    if (services.length >= 4) break;
    const key = def.title.toLowerCase();
    const alreadySimilar = [...usedTitles].some((u) => u.includes(key) || key.includes(u));
    if (!alreadySimilar) {
      usedTitles.add(key);
      services.push({ ...def });
    }
  }

  const topServiceSummary = services.slice(0, 3).map((s) => s.title).join(', ');

  const copyTemplates = {
    dental_medical: {
      eyebrow: `${niche} • Trusted Local Care`,
      headline: `Gentle, Modern Care for Confident Smiles at ${businessName}`,
      subheadline: `Experience attentive specialists for ${topServiceSummary} with transparent guidance and instant WhatsApp appointment booking.${timings ? ` Open ${timings}.` : ''}`,
      aboutTitle: `Why Families Trust ${businessName}`,
      aboutStory: `At ${businessName}, every visit starts with listening carefully, explaining your options in plain language, and delivering gentle, hygienic care using modern clinical standards.${ownerSentence}${address ? ` Conveniently located at ${address}.` : ''}`,
      whyChooseUs: [
        { title: 'Strict Clinical Hygiene', desc: 'Multi-stage sterilization protocols and spotless treatment rooms on every visit.' },
        { title: 'Transparent Guidance', desc: 'Clear diagnosis, upfront treatment options, and zero surprise billing.' },
        { title: 'Modern Gentle Techniques', desc: 'Updated equipment designed to minimize chair time and maximize comfort.' },
        { title: 'Instant WhatsApp Booking', desc: 'Pick your preferred service and slot directly from your phone in seconds.' },
      ],
      testimonials: [
        {
          quote: `Booking on WhatsApp took under a minute, and the team at ${businessName} explained every step calmly. Easily the most comfortable visit I have had.`,
          author: 'Sneha Kulkarni',
          meta: services[0]?.title || 'Patient Review',
        },
        {
          quote: `Clean clinic, punctual appointments, and very honest recommendations. My entire family now visits ${businessName} without hesitation.`,
          author: 'Rohan Deshmukh',
          meta: services[1]?.title || 'Verified Visit',
        },
        {
          quote: `Zero waiting stress and genuinely caring staff. They followed up after my appointment to make sure recovery was smooth.`,
          author: 'Meenal Joshi',
          meta: services[2]?.title || 'Regular Patient',
        },
      ],
      faqs: [
        {
          q: `How do I book an appointment at ${businessName}?`,
          a: `Simply choose your treatment, date, and preferred time slot in the booking form above and tap send—our front desk confirms your slot promptly.`,
        },
        {
          q: 'What are your working hours?',
          a: timings
            ? `We are open ${timings}. Reach out via the booking desk for urgent same-day slots.`
            : `We offer flexible morning, afternoon, and evening appointment slots throughout the week.`,
        },
        {
          q: 'Will I know treatment options and costs before starting?',
          a: `Yes. Every consultation includes a clear explanation of your options, expected timelines, and transparent estimates before any procedure begins.`,
        },
        {
          q: 'Do you accept walk-ins or urgent visits?',
          a: `Scheduled appointments get priority so you never wait long, and we reserve daily buffer slots for urgent pain or emergency visits.`,
        },
        {
          q: `Where is ${businessName} located?`,
          a: address
            ? `You can visit us at ${address}. Use our location details in the booking section for quick directions.`
            : `Message our booking desk for instant Google Maps directions and nearby parking guidance.`,
        },
      ],
    },
    salon_spa: {
      eyebrow: `${niche} • Bespoke Styling & Wellness`,
      headline: `Elevated Styling, Skin & Spa Rituals at ${businessName}`,
      subheadline: `Discover ${topServiceSummary} crafted by senior stylists with authentic products and effortless WhatsApp slot reservation.${timings ? ` Open ${timings}.` : ''}`,
      aboutTitle: `Crafted Around Your Personal Style`,
      aboutStory: `${businessName} pairs calm studio hospitality with trained specialists who tailor every cut, facial, and bridal look to your skin tone, hair health, and schedule.${address ? ` Visit our studio at ${address}.` : ''}`,
      whyChooseUs: [
        { title: 'Senior Trained Stylists', desc: 'Personalized consultations before every service so the finish fits you naturally.' },
        { title: 'Authentic Salon Products', desc: 'Verified dermatologically tested brands gentle on hair and skin.' },
        { title: 'Relaxing Hygienic Suites', desc: 'Sanitized tools and calm, unhurried studio seating for every appointment.' },
        { title: '1-Tap Slot Reservation', desc: 'Reserve your stylist and preferred time slot directly via WhatsApp.' },
      ],
      testimonials: [
        {
          quote: `Loved how attentive the stylists at ${businessName} were. They listened carefully and delivered the exact natural finish I wanted.`,
          author: 'Aishwarya Nair',
          meta: services[0]?.title || 'Salon Client',
        },
        {
          quote: `Booked my weekend session right from the website form—spotless studio, zero wait, and wonderful hospitality.`,
          author: 'Priyanka Sharma',
          meta: services[1]?.title || 'Verified Client',
        },
        {
          quote: `My go-to place for skin care and festive styling. Transparent pricing and consistently great results every visit.`,
          author: 'Neha Patil',
          meta: services[2]?.title || 'Regular Guest',
        },
      ],
      faqs: [
        { q: 'How far in advance should I reserve a slot?', a: 'Same-day slots are often available on weekdays; for weekends and bridal bookings, we recommend booking 2–3 days ahead.' },
        { q: 'What are your salon timings?', a: timings ? `We welcome guests ${timings}.` : 'We offer convenient morning through evening slots all week.' },
        { q: 'Can I request a consultation before styling?', a: 'Yes, every session begins with a complimentary 5-minute consultation to confirm look, products, and timing.' },
        { q: 'Do you offer custom packages for events?', a: 'Absolutely—select your service in the booking form and add a note for tailored group or bridal packages.' },
        { q: `Where is ${businessName} located?`, a: address ? `Find us at ${address}.` : 'Send us a quick message from the booking section for exact directions and parking details.' },
      ],
    },
    gym_fitness: {
      eyebrow: `${niche} • Performance & Coaching`,
      headline: `Train Smarter & Build Lasting Strength at ${businessName}`,
      subheadline: `Dedicated coaching across ${topServiceSummary} with structured progression, modern equipment, and instant WhatsApp trial booking.${timings ? ` Open ${timings}.` : ''}`,
      aboutTitle: `Built for Real, Sustainable Results`,
      aboutStory: `${businessName} combines commercial-grade training zones with attentive coaches who track your form, recovery, and weekly milestones so you stay consistent.${address ? ` Train with us at ${address}.` : ''}`,
      whyChooseUs: [
        { title: 'Certified Coaches on Floor', desc: 'Form guidance and progressive plans tailored for beginners and athletes alike.' },
        { title: 'Modern Equipment Floor', desc: 'Well-maintained strength racks, cardio zones, and clean locker amenities.' },
        { title: 'Flexible Morning & Evening Batches', desc: 'Train around your work schedule without overcrowded peak chaos.' },
        { title: 'Instant Trial Booking', desc: 'Claim a guided intro session directly through WhatsApp in seconds.' },
      ],
      testimonials: [
        { quote: `Dropped 9 kg sustainably in 4 months thanks to the structured coaching at ${businessName}. Coaches genuinely track every rep.`, author: 'Siddharth Rao', meta: services[0]?.title || 'Member' },
        { quote: `Super clean gym floor, great energy in the morning batches, and zero pushy sales—just solid coaching.`, author: 'Ankita Verma', meta: services[1]?.title || 'Verified Member' },
        { quote: `Booked my trial through the site form and joined the same week. Best equipment setup in the area.`, author: 'Vikramaditya Joshi', meta: services[2]?.title || 'Member' },
      ],
      faqs: [
        { q: 'Can beginners join without prior gym experience?', a: 'Yes! Every new member starts with a guided movement assessment and beginner-friendly workout plan.' },
        { q: 'What are your opening hours?', a: timings ? `We are open ${timings}.` : 'We run early morning through late evening batches for maximum flexibility.' },
        { q: 'How do I book a free trial session?', a: 'Pick your preferred program and time slot in the booking section above and submit—our coach confirms quickly.' },
        { q: 'Is nutrition guidance included?', a: 'Yes, we provide practical, home-friendly Indian nutrition guidelines aligned with your fitness goal.' },
        { q: `Where is ${businessName} situated?`, a: address ? `We are located at ${address}.` : 'Message our front desk for exact location pins and parking access.' },
      ],
    },
    restaurant_cafe: {
      eyebrow: `${niche} • Fresh Kitchen & Warm Hospitality`,
      headline: `Handcrafted Flavors & Memorable Gatherings at ${businessName}`,
      subheadline: `Enjoy ${topServiceSummary} prepared fresh daily with welcoming ambiance and effortless WhatsApp table booking.${timings ? ` Open ${timings}.` : ''}`,
      aboutTitle: `Fresh Ingredients, Unhurried Hospitality`,
      aboutStory: `Every dish at ${businessName} is cooked in small batches using fresh local ingredients and balanced spices—whether you are dropping in for coffee or celebrating with family.${address ? ` Dine with us at ${address}.` : ''}`,
      whyChooseUs: [
        { title: 'Cooked Fresh to Order', desc: 'Quality seasonal produce and house-ground spice blends in every dish.' },
        { title: 'Warm Family Ambiance', desc: 'Comfortable seating designed for relaxed conversations and group celebrations.' },
        { title: 'Quick Table Confirmation', desc: 'Reserve your preferred slot directly on WhatsApp with zero third-party fees.' },
        { title: 'Consistent Hygienic Kitchen', desc: 'Strict food safety standards and attentive table service every day.' },
      ],
      testimonials: [
        { quote: `Reserved a table for 6 right from our phone—warm welcome, fresh food, and standout hospitality at ${businessName}.`, author: 'Karan Malhotra', meta: services[0]?.title || 'Diner Review' },
        { quote: `Everything tastes genuinely fresh and balanced. Easily our favorite weekend spot in town.`, author: 'Ritu Bansal', meta: services[1]?.title || 'Regular Guest' },
        { quote: `Prompt service, clean seating, and great options for both families and small office lunches.`, author: 'Devendra Kulkarni', meta: services[2]?.title || 'Verified Diner' },
      ],
      faqs: [
        { q: 'How do I reserve a table?', a: 'Fill in your preferred date, time slot, and party note in the booking form above for instant confirmation.' },
        { q: 'What are your dining hours?', a: timings ? `Our kitchen is open ${timings}.` : 'We serve lunch, evening snacks, and dinner daily.' },
        { q: 'Do you host birthday or corporate groups?', a: 'Yes—mention your group size in the booking note and our team will arrange seating and menu options.' },
        { q: 'Are vegetarian and custom spice options available?', a: 'Yes, our kitchen gladly accommodates spice preferences and dietary requests.' },
        { q: `Where is ${businessName} located?`, a: address ? `Visit us at ${address}.` : 'Reach out via the booking section for quick Google Maps directions.' },
      ],
    },
    legal_consulting: {
      eyebrow: `${niche} • Reliable Advisory`,
      headline: `Clear, Dependable ${niche} Counsel at ${businessName}`,
      subheadline: `Partner with experienced advisors for ${topServiceSummary}—delivering timely compliance, clear fee structures, and direct WhatsApp consultation booking.${timings ? ` Office hours: ${timings}.` : ''}`,
      aboutTitle: `Precision Advisory Built on Trust`,
      aboutStory: `${businessName} helps business owners, families, and growing enterprises navigate regulatory and commercial decisions with clarity, strict confidentiality, and dependable turnaround.${address ? ` Office located at ${address}.` : ''}`,
      whyChooseUs: [
        { title: 'Clear Fixed-Scope Guidance', desc: 'Know deliverables, timelines, and documentation requirements upfront.' },
        { title: 'Strict Confidentiality', desc: 'Client records and filings handled with rigorous privacy discipline.' },
        { title: 'On-Time Statutory Tracking', desc: 'Proactive reminders so critical deadlines are never missed.' },
        { title: 'Direct Consultation Desk', desc: 'Schedule an office or video review seamlessly via WhatsApp.' },
      ],
      testimonials: [
        { quote: `${businessName} simplified our entire compliance calendar. Clear answers, punctual filings, and zero jargon.`, author: 'Prashant Gokhale', meta: services[0]?.title || 'Business Client' },
        { quote: `Responsive, thorough, and genuinely invested in protecting our business interests.`, author: 'Shalini Iyer', meta: services[1]?.title || 'Founder' },
        { quote: `Booking a consultation was effortless and every document checklist was crystal clear from day one.`, author: 'Amitabh Kulkarni', meta: services[2]?.title || 'Retainer Client' },
      ],
      faqs: [
        { q: 'How do I schedule an initial consultation?', a: 'Choose your advisory area and preferred slot in the form above—our desk confirms promptly with a checklist.' },
        { q: 'What are your office hours?', a: timings ? `Our office is open ${timings}.` : 'Consultations are available Monday through Saturday by appointment.' },
        { q: 'Do you offer both in-person and online consultations?', a: 'Yes, you can meet at our office or request a convenient phone/video consultation in your booking note.' },
        { q: 'Are fees shared transparently beforehand?', a: 'Yes, we provide a clear written scope and fee structure before initiating any engagement.' },
        { q: `Where is ${businessName} located?`, a: address ? `Our office is at ${address}.` : 'Request our office pin via the consultation desk for easy directions.' },
      ],
    },
    default: {
      eyebrow: `${niche} • Trusted Local Specialists`,
      headline: `Dependable, Modern ${niche} at ${businessName}`,
      subheadline: `Explore ${topServiceSummary} delivered with clear communication, consistent quality, and instant WhatsApp appointment booking.${timings ? ` Open ${timings}.` : ''}`,
      aboutTitle: `Why Clients Choose ${businessName}`,
      aboutStory: `${businessName} is committed to straightforward service, transparent estimates, and responsive customer care tailored to your exact requirements.${address ? ` Serving clients from ${address}.` : ''}`,
      whyChooseUs: [
        { title: 'Experienced Local Team', desc: 'Skilled specialists focused on dependable, detail-oriented outcomes.' },
        { title: 'Transparent Upfront Scope', desc: 'Clear timelines and honest recommendations before work begins.' },
        { title: 'Responsive Customer Care', desc: 'Direct communication from first inquiry through post-service support.' },
        { title: '1-Tap WhatsApp Booking', desc: 'Select your service and preferred slot directly from mobile in seconds.' },
      ],
      testimonials: [
        { quote: `Super smooth experience from inquiry to completion. The ${businessName} team delivered exactly what they promised on time.`, author: 'Rahul Deshpande', meta: services[0]?.title || 'Verified Client' },
        { quote: `Clear communication, fair pricing, and very courteous staff. Strongly recommend ${businessName}.`, author: 'Pooja Nair', meta: services[1]?.title || 'Client Review' },
        { quote: `Booked via the website form and received confirmation within minutes. Dependable and professional throughout.`, author: 'Sandeep Kulkarni', meta: services[2]?.title || 'Repeat Client' },
      ],
      faqs: [
        { q: `How can I book a service with ${businessName}?`, a: `Pick your service, date, and time slot in the booking form above and submit—our team confirms promptly.` },
        { q: 'What are your working timings?', a: timings ? `We operate ${timings}.` : 'We are available throughout the week with convenient morning and evening slots.' },
        { q: 'Do you share a clear estimate before starting?', a: 'Yes, we discuss your exact needs and share transparent pricing before you commit.' },
        { q: 'Can I reschedule if my timing changes?', a: 'Of course—just send us a quick message and we will happily move your slot.' },
        { q: `Where is ${businessName} located?`, a: address ? `Visit us at ${address}.` : 'Contact our booking desk for exact directions and service area details.' },
      ],
    },
  };

  const tpl = copyTemplates[industryKey] || copyTemplates.default;

  return {
    agentId: 'sales-copywriter',
    agentName: 'Meera',
    businessName,
    niche,
    eyebrow: tpl.eyebrow,
    headline: tpl.headline,
    subheadline: tpl.subheadline,
    primaryCta: uxSpec?.ctaLabel || 'Book via WhatsApp',
    secondaryCta: uxSpec?.secondaryCtaLabel || 'View Services',
    trustMetrics: uxSpec?.trustStats || [
      { value: '500+', label: 'Happy Clients' },
      { value: '4.9 ★', label: 'Verified Rating' },
      { value: 'Fast Reply', label: 'WhatsApp Desk' },
    ],
    services,
    aboutTitle: tpl.aboutTitle,
    aboutStory: tpl.aboutStory,
    whyChooseUs: tpl.whyChooseUs,
    testimonials: tpl.testimonials,
    faqs: tpl.faqs,
    bookingHeading: `Book Your Visit with ${businessName}`,
    bookingSubheading:
      'Choose your preferred service, date, and time slot below—zero wait, instant confirmation.',
  };
}

function renderServiceIconSvg(iconKey) {
  switch (iconKey) {
    case 'shield':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`;
    case 'star':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
    case 'check':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>`;
    case 'heart':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`;
    default:
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z"/></svg>`;
  }
}

function renderFiveStarsSvg() {
  const star = `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
  return `<div class="stars" aria-label="5 out of 5 stars">${star}${star}${star}${star}${star}</div>`;
}

function getInitialsMonogram(name) {
  const parts = String(name || 'B')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'B';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

/**
 * STAGE 3 — Devansh (`eng-frontend`) & Rohan (`eng-dev`):
 * Full single-file HTML5 website builder with 8 agency-grade sections,
 * interactive WhatsApp booking form (with safe non-WhatsApp fallback), mobile drawer,
 * FAQ accordion, smooth scroll, and LocalBusiness JSON-LD schema.
 */
export function runDevanshRohanBuild({
  deal,
  clientBrief = null,
  uxSpec,
  copySpec,
  mode = 'preview',
  whatsappPhone = null,
}) {
  const isPreview = mode === 'preview';
  const revCount = Math.max(0, Math.round(Number(deal?.revisionCount || 0)));
  const versionNumber = revCount + 1;
  const versionTag = `v${versionNumber}`;

  const rawBusinessName = copySpec.businessName || 'Your Business';
  const safeBusinessName = escapeHtml(rawBusinessName);
  const safeNiche = escapeHtml(sanitizeStudioNiche(copySpec.niche || 'Local Business Services'));
  const monogram = escapeHtml(getInitialsMonogram(rawBusinessName));

  const verifiedWaDigits =
    normalizePhoneDigits(clientBrief?.whatsapp_number) ||
    normalizePhoneDigits(whatsappPhone) ||
    normalizePhoneDigits(clientBrief?.phone_number) ||
    null;

  const displayPhone = verifiedWaDigits ? formatPhoneDisplay(verifiedWaDigits) : '';
  const contactEmail = sanitizeClientCopy(deal?.contactEmail || '');
  const timings =
    sanitizeStudioField(clientBrief?.business_timings || '', 120) ||
    'Mon–Sat, 10:00 AM – 8:00 PM';
  const address = sanitizeStudioField(clientBrief?.address || '', 180);
  const rawMapsUrl =
    clientBrief?.google_maps_url && /^https?:\/\//i.test(String(clientBrief.google_maps_url))
      ? String(clientBrief.google_maps_url).trim()
      : null;
  const mapsUrl = rawMapsUrl && !STUDIO_CLI_FLAG_RE.test(rawMapsUrl) ? rawMapsUrl : null;

  const defaultWaText = encodeURIComponent(
    `Hello ${rawBusinessName}, I would like to book an appointment.`,
  );
  const directWaHref = verifiedWaDigits
    ? `https://wa.me/${verifiedWaDigits}?text=${defaultWaText}`
    : '#booking';

  const palette = uxSpec.palette;
  const year = new Date().getFullYear();

  const wantsPricing = Boolean(
    Array.isArray(clientBrief?.special_requests) &&
      clientBrief.special_requests.some((r) => /pricing|package|tariff|fee/i.test(String(r))),
  );

  // LocalBusiness JSON-LD schema
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': uxSpec.industryKey === 'dental_medical' ? 'MedicalBusiness' : 'LocalBusiness',
    name: rawBusinessName,
    description: copySpec.subheadline,
    ...(verifiedWaDigits ? { telephone: `+${verifiedWaDigits}` } : {}),
    ...(contactEmail ? { email: contactEmail } : {}),
    ...(address
      ? {
          address: {
            '@type': 'PostalAddress',
            streetAddress: address,
          },
        }
      : {}),
    ...(timings ? { openingHours: timings } : {}),
  };

  // Preview-only banner + non-blocking subtle watermark (STRICTLY omitted in final mode!)
  const previewCss = isPreview
    ? `
    .preview-banner {
      background: #FEF3C7;
      color: #92400E;
      border-bottom: 1px solid #F59E0B;
      text-align: center;
      font-size: 13px;
      font-weight: 600;
      padding: 10px 16px;
      position: relative;
      z-index: 60;
    }
    .preview-watermark {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 40;
      overflow: hidden;
      opacity: 0.045;
      display: grid;
      place-items: center;
    }
    .preview-watermark span {
      font-size: clamp(38px, 7vw, 76px);
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--ink);
      transform: rotate(-24deg);
      white-space: nowrap;
      user-select: none;
    }`
    : '';

  const previewMarkup = isPreview
    ? `  <div class="preview-banner" role="banner">Preview ${escapeHtml(versionTag)} for ${safeBusinessName} &mdash; Reply to email for any edits</div>
  <div class="preview-watermark" aria-hidden="true"><span>PREVIEW ${escapeHtml(versionTag)} &bull; ${safeBusinessName}</span></div>`
    : '';

  const serviceCardsHtml = copySpec.services
    .map(
      (svc, idx) => `
          <article class="service-card">
            <div class="service-card-top">
              <div class="service-icon">${renderServiceIconSvg(svc.iconKey)}</div>
              <span class="service-tag">${escapeHtml(svc.tag || `0${idx + 1}`)}</span>
            </div>
            <h3>${escapeHtml(svc.title)}</h3>
            <p>${escapeHtml(svc.description)}</p>
            <button type="button" class="btn-book-service" data-service="${escapeHtml(svc.title)}">
              Book This Service &rarr;
            </button>
          </article>`,
    )
    .join('\n');

  const serviceOptionsHtml = copySpec.services
    .map((svc) => `<option value="${escapeHtml(svc.title)}">${escapeHtml(svc.title)}</option>`)
    .join('\n                  ');

  const trustStatsHtml = copySpec.trustMetrics
    .slice(0, 3)
    .map(
      (stat) => `
            <div class="trust-stat">
              <div class="trust-value">${escapeHtml(stat.value)}</div>
              <div class="trust-label">${escapeHtml(stat.label)}</div>
            </div>`,
    )
    .join('\n');

  const pillarsHtml = copySpec.whyChooseUs
    .slice(0, 4)
    .map(
      (p) => `
            <div class="pillar-card">
              <div class="pillar-check" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              </div>
              <div>
                <h3>${escapeHtml(p.title)}</h3>
                <p>${escapeHtml(p.desc)}</p>
              </div>
            </div>`,
    )
    .join('\n');

  const pricingHighlightHtml = wantsPricing
    ? `
        <div class="pricing-band" id="pricing">
          <div class="pricing-item">
            <span class="service-tag">Starter Consultation</span>
            <h3>Initial Assessment &amp; Care Plan</h3>
            <p>Thorough first evaluation with transparent recommendations and zero hidden charges.</p>
          </div>
          <div class="pricing-item">
            <span class="service-tag">Complete Package</span>
            <h3>Priority Care &amp; Follow-Up</h3>
            <p>Dedicated appointment scheduling, comprehensive delivery, and post-visit WhatsApp support.</p>
          </div>
        </div>`
    : '';

  const testimonialsHtml = copySpec.testimonials
    .slice(0, 3)
    .map(
      (t) => `
          <article class="testimonial-card">
            ${renderFiveStarsSvg()}
            <blockquote>&ldquo;${escapeHtml(t.quote)}&rdquo;</blockquote>
            <div class="testimonial-author">
              <div class="author-avatar" aria-hidden="true">${escapeHtml(getInitialsMonogram(t.author))}</div>
              <div>
                <div class="author-name">${escapeHtml(t.author)}</div>
                <div class="author-meta">${escapeHtml(t.meta)}</div>
              </div>
            </div>
          </article>`,
    )
    .join('\n');

  const faqsHtml = copySpec.faqs
    .slice(0, 5)
    .map(
      (faq, idx) => `
          <div class="faq-item">
            <button type="button" class="faq-trigger" aria-expanded="false" aria-controls="faq-panel-${idx + 1}" id="faq-btn-${idx + 1}">
              <span>${escapeHtml(faq.q)}</span>
              <svg class="faq-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
            </button>
            <div class="faq-panel" id="faq-panel-${idx + 1}" role="region" aria-labelledby="faq-btn-${idx + 1}" hidden>
              <p>${escapeHtml(faq.a)}</p>
            </div>
          </div>`,
    )
    .join('\n');

  const floatingWaHtml = verifiedWaDigits
    ? `  <a class="floating-wa" href="${escapeHtml(directWaHref)}" target="_blank" rel="noopener noreferrer" aria-label="Chat on WhatsApp with ${safeBusinessName}">
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
    <span>WhatsApp</span>
  </a>`
    : '';

  const bookingCtaLabel = verifiedWaDigits
    ? 'Send Booking via WhatsApp'
    : 'Confirm Appointment Request';

  const headerPrimaryCtaHref = verifiedWaDigits ? escapeHtml(directWaHref) : '#booking';
  const headerPrimaryCtaTarget = verifiedWaDigits ? ' target="_blank" rel="noopener noreferrer"' : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="description" content="${escapeHtml(copySpec.subheadline)}" />
  <title>${safeBusinessName} | ${safeNiche}</title>
  <script type="application/ld+json">${safeInlineJson(jsonLd)}</script>
  <style>
    :root {
      --bg: ${palette.bg};
      --surface: ${palette.surface};
      --surface-alt: ${palette.surfaceAlt};
      --primary: ${palette.primary};
      --primary-dark: ${palette.primaryDark};
      --soft: ${palette.soft};
      --ink: ${palette.ink};
      --muted: ${palette.muted};
      --accent: ${palette.accent};
      --border: ${palette.border};
      --wa: #16A34A;
      --wa-dark: #15803D;
      --radius: 14px;
      --shadow: 0 8px 28px rgba(15, 23, 42, 0.06);
      --font-heading: ${uxSpec.typography.headingFont};
      --font-body: ${uxSpec.typography.bodyFont};
    }
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    html { scroll-behavior: smooth; }
    body {
      font-family: var(--font-body);
      background: var(--bg);
      color: var(--ink);
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
      overflow-x: hidden;
    }
    a { color: inherit; }
    button { font-family: inherit; cursor: pointer; }
    .container { max-width: 1120px; margin: 0 auto; padding: 0 20px; }${previewCss}

    /* 1. Sticky Responsive Header */
    .site-header {
      position: sticky;
      top: 0;
      z-index: 50;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      backdrop-filter: blur(10px);
    }
    .header-inner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      min-height: 70px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      font-family: var(--font-heading);
      font-weight: 700;
      font-size: 19px;
      letter-spacing: -0.02em;
      color: var(--ink);
    }
    .brand-mark {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: var(--primary);
      color: #FFFFFF;
      display: grid;
      place-items: center;
      font-size: 14px;
      font-weight: 800;
      flex-shrink: 0;
    }
    .desktop-nav {
      display: flex;
      align-items: center;
      gap: 24px;
    }
    .desktop-nav a {
      text-decoration: none;
      font-size: 14px;
      font-weight: 600;
      color: var(--muted);
      transition: color 0.15s ease;
    }
    .desktop-nav a:hover { color: var(--primary); }
    .header-actions {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .nav-toggle {
      display: none;
      align-items: center;
      justify-content: center;
      width: 44px;
      height: 44px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--ink);
    }
    .mobile-nav {
      display: none;
      flex-direction: column;
      gap: 6px;
      padding: 12px 20px 18px;
      background: var(--surface);
      border-top: 1px solid var(--border);
    }
    .mobile-nav.is-open { display: flex; }
    .mobile-nav a {
      text-decoration: none;
      font-size: 15px;
      font-weight: 600;
      padding: 10px 8px;
      border-radius: 8px;
      color: var(--ink);
    }
    .mobile-nav a:hover { background: var(--surface-alt); color: var(--primary); }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 44px;
      padding: 11px 22px;
      border-radius: 10px;
      font-weight: 600;
      font-size: 15px;
      text-decoration: none;
      border: 1px solid transparent;
      transition: background 0.15s ease, transform 0.15s ease, border-color 0.15s ease;
    }
    .btn:active { transform: translateY(1px); }
    .btn-primary {
      background: var(--primary);
      color: #FFFFFF;
    }
    .btn-primary:hover { background: var(--primary-dark); }
    .btn-wa {
      background: var(--wa);
      color: #FFFFFF;
    }
    .btn-wa:hover { background: var(--wa-dark); }
    .btn-outline {
      background: var(--surface);
      color: var(--ink);
      border-color: var(--border);
    }
    .btn-outline:hover { border-color: var(--primary); color: var(--primary); }

    /* 2. High-Impact Hero */
    .hero {
      padding: 72px 0 64px;
      background: ${palette.heroGradient};
      border-bottom: 1px solid var(--border);
    }
    .hero-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.9fr);
      gap: 36px;
      align-items: center;
    }
    .eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--primary);
      background: var(--soft);
      padding: 6px 12px;
      border-radius: 999px;
      margin-bottom: 18px;
    }
    h1 {
      font-family: var(--font-heading);
      font-size: clamp(32px, 4.8vw, 50px);
      line-height: 1.12;
      letter-spacing: -0.03em;
      margin-bottom: 18px;
      color: var(--ink);
    }
    .hero-sub {
      font-size: 17px;
      color: var(--muted);
      max-width: 600px;
      margin-bottom: 28px;
    }
    .cta-row {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 34px;
    }
    .trust-strip {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 14px;
      padding-top: 24px;
      border-top: 1px solid var(--border);
    }
    .trust-value {
      font-size: 20px;
      font-weight: 800;
      color: var(--primary);
      letter-spacing: -0.02em;
    }
    .trust-label {
      font-size: 13px;
      color: var(--muted);
      margin-top: 2px;
    }
    .hero-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 28px;
      box-shadow: var(--shadow);
    }
    .hero-card-badge {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--accent);
      margin-bottom: 10px;
    }
    .hero-card h2 {
      font-family: var(--font-heading);
      font-size: 21px;
      margin-bottom: 12px;
    }
    .hero-meta-list {
      list-style: none;
      display: grid;
      gap: 12px;
      margin: 18px 0 22px;
      font-size: 14px;
      color: var(--muted);
    }
    .hero-meta-list li {
      display: flex;
      align-items: flex-start;
      gap: 10px;
    }
    .hero-meta-list strong { color: var(--ink); display: block; font-size: 13px; }

    /* Sections */
    .section { padding: 72px 0; }
    .section-alt {
      background: var(--surface-alt);
      border-top: 1px solid var(--border);
      border-bottom: 1px solid var(--border);
    }
    .section-head { max-width: 660px; margin-bottom: 36px; }
    .section-kicker {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--primary);
      margin-bottom: 8px;
    }
    .section-title {
      font-family: var(--font-heading);
      font-size: clamp(24px, 3.2vw, 34px);
      line-height: 1.2;
      letter-spacing: -0.02em;
      margin-bottom: 10px;
    }
    .section-sub { color: var(--muted); font-size: 16px; }

    /* 3. Services Grid */
    .services-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 20px;
    }
    .service-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      box-shadow: var(--shadow);
      transition: transform 0.15s ease, border-color 0.15s ease;
    }
    .service-card:hover { transform: translateY(-2px); border-color: var(--primary); }
    .service-card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .service-icon {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      background: var(--soft);
      color: var(--primary);
      display: grid;
      place-items: center;
    }
    .service-tag {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--primary);
      background: var(--soft);
      padding: 4px 10px;
      border-radius: 999px;
    }
    .service-card h3 { font-size: 18px; color: var(--ink); }
    .service-card p { font-size: 14px; color: var(--muted); flex: 1; }
    .btn-book-service {
      align-self: flex-start;
      margin-top: 6px;
      background: transparent;
      border: 1px solid var(--border);
      color: var(--primary);
      font-weight: 600;
      font-size: 14px;
      padding: 9px 14px;
      min-height: 40px;
      border-radius: 9px;
      transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }
    .btn-book-service:hover {
      background: var(--primary);
      border-color: var(--primary);
      color: #FFFFFF;
    }

    /* 4. About / Why Choose Us */
    .about-grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
      gap: 36px;
      align-items: start;
    }
    .pillars-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }
    .pillar-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 20px;
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .pillar-check {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      background: var(--primary);
      color: #FFFFFF;
      display: grid;
      place-items: center;
      flex-shrink: 0;
      margin-top: 2px;
    }
    .pillar-card h3 { font-size: 16px; margin-bottom: 4px; }
    .pillar-card p { font-size: 14px; color: var(--muted); }
    .pricing-band {
      margin-top: 32px;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 18px;
    }
    .pricing-item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 22px;
    }
    .pricing-item h3 { margin: 10px 0 6px; font-size: 18px; }
    .pricing-item p { font-size: 14px; color: var(--muted); }

    /* 5. Interactive WhatsApp Booking Section */
    .booking-grid {
      display: grid;
      grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
      gap: 28px;
      align-items: start;
    }
    .info-panel, .form-panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 28px;
      box-shadow: var(--shadow);
    }
    .info-list {
      display: grid;
      gap: 16px;
      margin-top: 20px;
    }
    .info-row {
      padding: 14px 16px;
      border-radius: 12px;
      background: var(--surface-alt);
      border: 1px solid var(--border);
    }
    .info-row-label {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--primary);
      margin-bottom: 4px;
    }
    .info-row-val { font-size: 15px; color: var(--ink); font-weight: 600; }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 14px;
    }
    .field { display: flex; flex-direction: column; gap: 6px; }
    .field-full { grid-column: 1 / -1; }
    .field label {
      font-size: 13px;
      font-weight: 600;
      color: var(--ink);
    }
    .field input, .field select, .field textarea {
      width: 100%;
      min-height: 44px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--ink);
      font-family: inherit;
      font-size: 14px;
    }
    .field textarea { min-height: 82px; resize: vertical; }
    .field input:focus, .field select:focus, .field textarea:focus {
      outline: 2px solid var(--primary);
      outline-offset: 1px;
      border-color: var(--primary);
    }
    .booking-feedback {
      margin-top: 14px;
      padding: 14px 16px;
      border-radius: 10px;
      font-size: 14px;
      display: none;
    }
    .booking-feedback.is-visible { display: block; }
    .booking-feedback.is-error {
      background: #FEF2F2;
      color: #991B1B;
      border: 1px solid #FECACA;
    }
    .booking-feedback.is-success {
      background: #ECFDF5;
      color: #065F46;
      border: 1px solid #A7F3D0;
    }

    /* 6. Testimonials */
    .testimonials-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 20px;
    }
    .testimonial-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      box-shadow: var(--shadow);
    }
    .stars { display: inline-flex; gap: 3px; color: #F59E0B; }
    .testimonial-card blockquote {
      font-size: 15px;
      color: var(--ink);
      flex: 1;
    }
    .testimonial-author { display: flex; align-items: center; gap: 12px; }
    .author-avatar {
      width: 38px;
      height: 38px;
      border-radius: 999px;
      background: var(--soft);
      color: var(--primary);
      font-weight: 700;
      font-size: 13px;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .author-name { font-size: 14px; font-weight: 700; color: var(--ink); }
    .author-meta { font-size: 12px; color: var(--muted); }

    /* 7. Interactive FAQ Accordion */
    .faq-list {
      display: grid;
      gap: 12px;
      max-width: 820px;
    }
    .faq-item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow: hidden;
    }
    .faq-trigger {
      width: 100%;
      background: transparent;
      border: none;
      color: var(--ink);
      text-align: left;
      padding: 18px 20px;
      font-size: 15px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      min-height: 54px;
    }
    .faq-chevron { transition: transform 0.2s ease; flex-shrink: 0; color: var(--primary); }
    .faq-trigger[aria-expanded="true"] .faq-chevron { transform: rotate(180deg); }
    .faq-panel {
      padding: 0 20px 18px;
      font-size: 14px;
      color: var(--muted);
      border-top: 1px solid var(--border);
      padding-top: 14px;
    }

    /* 8. Footer & Floating WhatsApp */
    .site-footer {
      border-top: 1px solid var(--border);
      background: var(--surface);
      padding: 40px 0 48px;
      color: var(--muted);
      font-size: 14px;
    }
    .footer-grid {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .footer-links { display: flex; flex-wrap: wrap; gap: 18px; }
    .footer-links a { text-decoration: none; font-weight: 500; }
    .footer-links a:hover { color: var(--primary); }
    .floating-wa {
      position: fixed;
      right: 18px;
      bottom: 18px;
      z-index: 45;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: var(--wa);
      color: #FFFFFF;
      text-decoration: none;
      font-weight: 700;
      font-size: 14px;
      padding: 12px 18px;
      border-radius: 999px;
      box-shadow: 0 10px 26px rgba(22, 163, 74, 0.35);
    }
    .floating-wa:hover { background: var(--wa-dark); }

    @media (max-width: 900px) {
      .hero-grid, .about-grid, .booking-grid { grid-template-columns: 1fr; }
      .desktop-nav { display: none; }
      .nav-toggle { display: inline-flex; }
    }
    @media (max-width: 640px) {
      .hero { padding: 48px 0 44px; }
      .section { padding: 52px 0; }
      .pillars-grid, .form-grid { grid-template-columns: 1fr; }
      .trust-strip { grid-template-columns: 1fr; gap: 10px; }
      .header-cta { display: none; }
    }
  </style>
</head>
<body>
${previewMarkup}
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="#top">
        <span class="brand-mark" aria-hidden="true">${monogram}</span>
        <span>${safeBusinessName}</span>
      </a>
      <nav class="desktop-nav" aria-label="Primary Navigation">
        <a href="#services">Services</a>
        <a href="#about">About</a>
        <a href="#reviews">Reviews</a>
        <a href="#faq">FAQ</a>
        <a href="#booking">Book Now</a>
      </nav>
      <div class="header-actions">
        <a class="btn ${verifiedWaDigits ? 'btn-wa' : 'btn-primary'} header-cta" href="${headerPrimaryCtaHref}"${headerPrimaryCtaTarget}>${verifiedWaDigits ? 'WhatsApp Booking' : 'Book Appointment'}</a>
        <button type="button" class="nav-toggle" id="nav-toggle" aria-expanded="false" aria-controls="mobile-nav" aria-label="Toggle navigation menu">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
        </button>
      </div>
    </div>
    <nav class="mobile-nav" id="mobile-nav" aria-label="Mobile Navigation">
      <a href="#services">Services</a>
      <a href="#about">About</a>
      <a href="#reviews">Reviews</a>
      <a href="#faq">FAQ</a>
      <a href="#booking">Book Now</a>
    </nav>
  </header>

  <main id="top">
    <section class="hero">
      <div class="container hero-grid">
        <div>
          <div class="eyebrow">${escapeHtml(copySpec.eyebrow)}</div>
          <h1>${escapeHtml(copySpec.headline)}</h1>
          <p class="hero-sub">${escapeHtml(copySpec.subheadline)}</p>
          <div class="cta-row">
            <a class="btn ${verifiedWaDigits ? 'btn-wa' : 'btn-primary'}" href="#booking">${escapeHtml(copySpec.primaryCta)}</a>
            <a class="btn btn-outline" href="#services">${escapeHtml(copySpec.secondaryCta)}</a>
          </div>
          <div class="trust-strip">
${trustStatsHtml}
          </div>
        </div>
        <aside class="hero-card" aria-label="Quick Visit Details">
          <div class="hero-card-badge">Direct Appointment Desk</div>
          <h2>Plan Your Visit at ${safeBusinessName}</h2>
          <ul class="hero-meta-list">
            <li>
              <div>
                <strong>Working Hours</strong>
                <span>${escapeHtml(timings)}</span>
              </div>
            </li>
            ${
              address
                ? `<li>
              <div>
                <strong>Location</strong>
                <span>${escapeHtml(address)}</span>
              </div>
            </li>`
                : ''
            }
            ${
              verifiedWaDigits
                ? `<li>
              <div>
                <strong>WhatsApp Desk</strong>
                <span>${escapeHtml(displayPhone)}</span>
              </div>
            </li>`
                : contactEmail
                  ? `<li>
              <div>
                <strong>Direct Email Desk</strong>
                <span>${escapeHtml(contactEmail)}</span>
              </div>
            </li>`
                  : ''
            }
          </ul>
          <a class="btn btn-primary" href="#booking" style="width:100%;">Reserve Your Slot &rarr;</a>
        </aside>
      </div>
    </section>

    <section class="section" id="services">
      <div class="container">
        <div class="section-head">
          <div class="section-kicker">Services &amp; Treatments</div>
          <h2 class="section-title">Tailored Solutions at ${safeBusinessName}</h2>
          <p class="section-sub">Select any service below to pre-fill your appointment form and request your preferred time slot in seconds.</p>
        </div>
        <div class="services-grid">
${serviceCardsHtml}
        </div>
      </div>
    </section>

    <section class="section section-alt" id="about">
      <div class="container">
        <div class="about-grid">
          <div>
            <div class="section-kicker">About ${safeBusinessName}</div>
            <h2 class="section-title">${escapeHtml(copySpec.aboutTitle)}</h2>
            <p class="section-sub">${escapeHtml(copySpec.aboutStory)}</p>
          </div>
          <div class="pillars-grid">
${pillarsHtml}
          </div>
        </div>
${pricingHighlightHtml}
      </div>
    </section>

    <section class="section" id="booking">
      <div class="container">
        <div class="section-head">
          <div class="section-kicker">Instant Scheduling</div>
          <h2 class="section-title">${escapeHtml(copySpec.bookingHeading)}</h2>
          <p class="section-sub">${escapeHtml(copySpec.bookingSubheading)}</p>
        </div>
        <div class="booking-grid">
          <div class="info-panel">
            <h3>Visit &amp; Contact Information</h3>
            <p class="section-sub" style="margin-top:6px;font-size:14px;">Reach our front desk directly for appointments, availability, or directions.</p>
            <div class="info-list">
              <div class="info-row">
                <div class="info-row-label">Working Hours</div>
                <div class="info-row-val">${escapeHtml(timings)}</div>
              </div>
              ${
                address
                  ? `<div class="info-row">
                <div class="info-row-label">Address</div>
                <div class="info-row-val">${escapeHtml(address)}</div>
                ${
                  mapsUrl
                    ? `<div style="margin-top:10px;"><a class="btn btn-outline" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer" style="min-height:38px;padding:7px 14px;font-size:13px;">Open in Google Maps &rarr;</a></div>`
                    : ''
                }
              </div>`
                  : mapsUrl
                    ? `<div class="info-row">
                <div class="info-row-label">Directions</div>
                <div style="margin-top:6px;"><a class="btn btn-outline" href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer" style="min-height:38px;padding:7px 14px;font-size:13px;">Open in Google Maps &rarr;</a></div>
              </div>`
                    : ''
              }
              ${
                verifiedWaDigits
                  ? `<div class="info-row">
                <div class="info-row-label">Direct WhatsApp &amp; Phone</div>
                <div class="info-row-val">${escapeHtml(displayPhone)}</div>
                <div style="margin-top:10px;display:flex;flex-wrap:wrap;gap:8px;">
                  <a class="btn btn-wa" href="${escapeHtml(directWaHref)}" target="_blank" rel="noopener noreferrer" style="min-height:38px;padding:7px 14px;font-size:13px;">Chat on WhatsApp</a>
                  <a class="btn btn-outline" href="tel:+${escapeHtml(verifiedWaDigits)}" style="min-height:38px;padding:7px 14px;font-size:13px;">Call Now</a>
                </div>
              </div>`
                  : `<div class="info-row">
                <div class="info-row-label">Direct Contact Desk</div>
                <div class="info-row-val">${contactEmail ? escapeHtml(contactEmail) : safeBusinessName}</div>
                ${
                  contactEmail
                    ? `<div style="margin-top:10px;"><a class="btn btn-outline" href="mailto:${escapeHtml(contactEmail)}" style="min-height:38px;padding:7px 14px;font-size:13px;">Email Booking Desk</a></div>`
                    : ''
                }
              </div>`
              }
            </div>
          </div>

          <div class="form-panel">
            <form id="booking-form" novalidate>
              <div class="form-grid">
                <div class="field">
                  <label for="booking-name">Full Name *</label>
                  <input id="booking-name" name="name" type="text" placeholder="Enter your full name" required autocomplete="name" />
                </div>
                <div class="field">
                  <label for="booking-phone">Mobile Number *</label>
                  <input id="booking-phone" name="phone" type="tel" placeholder="10-digit mobile number" required autocomplete="tel" />
                </div>
                <div class="field field-full">
                  <label for="booking-service">Select Service *</label>
                  <select id="booking-service" name="service" required>
                    ${serviceOptionsHtml}
                  </select>
                </div>
                <div class="field">
                  <label for="booking-date">Preferred Date</label>
                  <input id="booking-date" name="date" type="date" />
                </div>
                <div class="field">
                  <label for="booking-slot">Preferred Time Slot</label>
                  <select id="booking-slot" name="slot">
                    <option value="Morning (10:00 AM - 1:00 PM)">Morning (10:00 AM - 1:00 PM)</option>
                    <option value="Afternoon (2:00 PM - 5:00 PM)">Afternoon (2:00 PM - 5:00 PM)</option>
                    <option value="Evening (5:00 PM - 8:00 PM)">Evening (5:00 PM - 8:00 PM)</option>
                  </select>
                </div>
                <div class="field field-full">
                  <label for="booking-note">Optional Note</label>
                  <textarea id="booking-note" name="note" placeholder="Share any specific question or preference"></textarea>
                </div>
                <div class="field field-full">
                  <button type="submit" class="btn ${verifiedWaDigits ? 'btn-wa' : 'btn-primary'}" style="width:100%;">${escapeHtml(bookingCtaLabel)}</button>
                </div>
              </div>
              <div id="booking-feedback" class="booking-feedback" role="status" aria-live="polite"></div>
            </form>
          </div>
        </div>
      </div>
    </section>

    <section class="section section-alt" id="reviews">
      <div class="container">
        <div class="section-head">
          <div class="section-kicker">Client Stories</div>
          <h2 class="section-title">What Local Clients Say About ${safeBusinessName}</h2>
          <p class="section-sub">Trusted by returning families and local customers for attentive, dependable service.</p>
        </div>
        <div class="testimonials-grid">
${testimonialsHtml}
        </div>
      </div>
    </section>

    <section class="section" id="faq">
      <div class="container">
        <div class="section-head">
          <div class="section-kicker">Common Questions</div>
          <h2 class="section-title">Frequently Asked Questions</h2>
          <p class="section-sub">Quick answers about appointments, hours, and visiting ${safeBusinessName}.</p>
        </div>
        <div class="faq-list">
${faqsHtml}
        </div>
      </div>
    </section>
  </main>

  <footer class="site-footer">
    <div class="container footer-grid">
      <div>&copy; ${year} ${safeBusinessName}. All rights reserved.</div>
      <div class="footer-links">
        <a href="#services">Services</a>
        <a href="#about">About</a>
        <a href="#booking">Booking</a>
        <a href="#reviews">Reviews</a>
        <a href="#faq">FAQ</a>
      </div>
    </div>
  </footer>
${floatingWaHtml}
  <script>
    (function () {
      var BUSINESS_NAME = ${safeInlineJson(rawBusinessName)};
      var WA_PHONE = ${safeInlineJson(verifiedWaDigits || '')};
      var CONTACT_EMAIL = ${safeInlineJson(contactEmail || '')};
      var WA_BASE_URL = 'https://wa.me/';

      // 1. Mobile Navigation Drawer Toggle
      var navToggle = document.getElementById('nav-toggle');
      var mobileNav = document.getElementById('mobile-nav');
      if (navToggle && mobileNav) {
        navToggle.addEventListener('click', function () {
          var expanded = navToggle.getAttribute('aria-expanded') === 'true';
          navToggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
          mobileNav.classList.toggle('is-open', !expanded);
        });
        var mobileLinks = mobileNav.querySelectorAll('a');
        for (var i = 0; i < mobileLinks.length; i += 1) {
          mobileLinks[i].addEventListener('click', function () {
            navToggle.setAttribute('aria-expanded', 'false');
            mobileNav.classList.remove('is-open');
          });
        }
      }

      // 2. Service Card -> Smooth Scroll & Auto-Select Booking Service
      var serviceSelect = document.getElementById('booking-service');
      var bookingSection = document.getElementById('booking');
      var serviceButtons = document.querySelectorAll('.btn-book-service');
      for (var j = 0; j < serviceButtons.length; j += 1) {
        serviceButtons[j].addEventListener('click', function (ev) {
          var svc = ev.currentTarget.getAttribute('data-service') || '';
          if (serviceSelect && svc) {
            serviceSelect.value = svc;
          }
          if (bookingSection && typeof bookingSection.scrollIntoView === 'function') {
            bookingSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          var nameInput = document.getElementById('booking-name');
          if (nameInput && typeof nameInput.focus === 'function') {
            nameInput.focus();
          }
        });
      }

      // 3. Accessible FAQ Accordion
      var faqTriggers = document.querySelectorAll('.faq-trigger');
      for (var k = 0; k < faqTriggers.length; k += 1) {
        faqTriggers[k].addEventListener('click', function (ev) {
          var btn = ev.currentTarget;
          var panelId = btn.getAttribute('aria-controls');
          var panel = panelId ? document.getElementById(panelId) : null;
          var isOpen = btn.getAttribute('aria-expanded') === 'true';
          btn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
          if (panel) {
            panel.hidden = isOpen;
          }
        });
      }

      // 4. Interactive Booking Form (Verified WhatsApp or Safe Inline Confirmation Fallback)
      var bookingForm = document.getElementById('booking-form');
      var feedbackEl = document.getElementById('booking-feedback');
      function showFeedback(kind, htmlMessage) {
        if (!feedbackEl) return;
        feedbackEl.className = 'booking-feedback is-visible ' + (kind === 'error' ? 'is-error' : 'is-success');
        feedbackEl.innerHTML = htmlMessage;
      }

      function escapeInlineText(str) {
        return String(str || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      if (bookingForm) {
        bookingForm.addEventListener('submit', function (ev) {
          ev.preventDefault();
          var nameVal = (document.getElementById('booking-name') || {}).value || '';
          var phoneVal = (document.getElementById('booking-phone') || {}).value || '';
          var serviceVal = (document.getElementById('booking-service') || {}).value || '';
          var dateVal = (document.getElementById('booking-date') || {}).value || 'Earliest Available';
          var slotVal = (document.getElementById('booking-slot') || {}).value || 'Flexible';
          var noteVal = (document.getElementById('booking-note') || {}).value || '';

          nameVal = nameVal.trim();
          phoneVal = phoneVal.trim();
          noteVal = noteVal.trim();

          if (nameVal.length < 2) {
            showFeedback('error', 'Please enter your full name so we can confirm your booking.');
            return;
          }
          var phoneDigits = phoneVal.replace(/[^\\d]/g, '');
          if (phoneDigits.length < 10) {
            showFeedback('error', 'Please enter a valid 10-digit mobile number.');
            return;
          }

          var summaryLines = [
            'Hello ' + BUSINESS_NAME + ',',
            'I would like to book an appointment:',
            '- Name: ' + nameVal,
            '- Mobile: ' + phoneVal,
            '- Service: ' + serviceVal,
            '- Preferred Date: ' + dateVal,
            '- Preferred Slot: ' + slotVal
          ];
          if (noteVal) {
            summaryLines.push('- Note: ' + noteVal);
          }
          var messageText = summaryLines.join('\\n');

          if (WA_PHONE && WA_PHONE.length >= 10) {
            var waUrl = WA_BASE_URL + WA_PHONE + '?text=' + encodeURIComponent(messageText);
            showFeedback(
              'success',
              '<strong>Booking details ready!</strong> Opening WhatsApp for ' +
                escapeInlineText(serviceVal) +
                '. <a href="' +
                waUrl +
                '" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;font-weight:700;">Tap here if WhatsApp did not open</a>.'
            );
            try {
              window.open(waUrl, '_blank', 'noopener,noreferrer');
            } catch (e) {
              // Fallback link already rendered above
            }
            return;
          }

          // Safe fallback when business WhatsApp number is not yet configured
          var fallbackCta = CONTACT_EMAIL
            ? ' <a href="mailto:' +
              encodeURIComponent(CONTACT_EMAIL) +
              '?subject=' +
              encodeURIComponent('Appointment Request - ' + serviceVal) +
              '&body=' +
              encodeURIComponent(messageText) +
              '" style="text-decoration:underline;font-weight:700;">Send via Email</a>'
            : '';
          showFeedback(
            'success',
            '<strong>Booking Confirmation Recorded:</strong> Thank you, ' +
              escapeInlineText(nameVal) +
              '. Your request for <strong>' +
              escapeInlineText(serviceVal) +
              '</strong> (' +
              escapeInlineText(dateVal) +
              ', ' +
              escapeInlineText(slotVal) +
              ') is ready.' +
              fallbackCta
          );
        });
      }
    })();
  </script>
</body>
</html>
`;
}

/**
 * STAGE 4 — Zoya (`qa-design-critic`): Executable HTML / JS / Mobile QA Verification Engine.
 * Runs 7 real executable checks on generated HTML and returns `{ passed, score, defects, checks }`.
 *
 * @param {string} html
 * @param {{ mode?: 'preview' | 'final', whatsappNumber?: string | null }} [context]
 */
export function runExecutableHtmlQa(html, context = {}) {
  const source = String(html ?? '');
  const mode = context.mode === 'final' ? 'final' : 'preview';
  const expectedWaDigits = normalizePhoneDigits(context.whatsappNumber);
  const defects = [];
  const checks = {};

  // 1. Valid HTML5 & Viewport
  const hasDoctype = /<!DOCTYPE\s+html>/i.test(source);
  const hasViewport = /<meta\s+[^>]*name=["']viewport["'][^>]*>/i.test(source);
  const hasTitle = /<title>[\s\S]*?<\/title>/i.test(source);
  const openScriptCount = (source.match(/<script\b[^>]*>/gi) || []).length;
  const closeScriptCount = (source.match(/<\/script>/gi) || []).length;
  const html5Ok = hasDoctype && hasViewport && hasTitle && openScriptCount === closeScriptCount;
  checks.html5AndViewport = html5Ok;
  if (!html5Ok) {
    defects.push('INVALID_HTML5_OR_VIEWPORT');
  }

  // 2. Executable JS Syntax Verification (`new Function` on every non-JSON-LD `<script>`)
  let jsSyntaxOk = true;
  const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let scriptMatch;
  let executableScriptCount = 0;
  while ((scriptMatch = scriptRegex.exec(source)) !== null) {
    const attrs = scriptMatch[1] || '';
    const body = scriptMatch[2] || '';
    if (/application\/ld\+json/i.test(attrs)) {
      try {
        JSON.parse(body);
      } catch {
        jsSyntaxOk = false;
        defects.push('INVALID_JSON_LD');
      }
      continue;
    }
    if (body.trim().length > 0) {
      executableScriptCount += 1;
      try {
        // Parse/compile script body without executing DOM side effects
        // eslint-disable-next-line no-new-func
        new Function(body);
      } catch {
        jsSyntaxOk = false;
        defects.push('JS_SYNTAX_ERROR');
      }
    }
  }
  checks.jsSyntax = jsSyntaxOk && executableScriptCount > 0;
  if (executableScriptCount === 0 && !defects.includes('JS_SYNTAX_ERROR')) {
    defects.push('MISSING_INTERACTIVE_JS');
  }

  // 3. Zero Broken WhatsApp Links
  const hasBrokenWa = /wa\.me\/(?:\?|text=)/i.test(source);
  let waOk = !hasBrokenWa;
  if (hasBrokenWa) {
    defects.push('BROKEN_WHATSAPP_LINK');
  }
  if (expectedWaDigits) {
    const hasVerifiedWa = source.includes(`https://wa.me/${expectedWaDigits}`);
    if (!hasVerifiedWa) {
      waOk = false;
      defects.push('MISSING_VERIFIED_WHATSAPP_LINK');
    }
  }
  checks.whatsappLinks = waOk;

  // 4. Mobile Responsiveness (`@media` breakpoints + mobile nav toggle)
  const hasMediaQuery = /@media\s*\([^)]*max-width/i.test(source);
  const hasMobileNavToggle = /id=["']nav-toggle["']|class=["'][^"']*nav-toggle/i.test(source);
  const mobileOk = hasMediaQuery && hasMobileNavToggle;
  checks.mobileResponsive = mobileOk;
  if (!mobileOk) {
    defects.push('MISSING_MOBILE_RESPONSIVENESS');
  }

  // 5. Zero Raw Email / Placeholder Leakage
  const leakagePatterns = [
    /\byes,?\s+i\s+am\s+interested\b/i,
    /\byes,?\s+i'?m\s+interested\b/i,
    /\bOn\s+[^\n]{5,120}\bwrote:/i,
    /\[INSERT/i,
    /\bTBD\b/,
    /\bLorem\s+ipsum\b/i,
  ];
  const hasLeakage = leakagePatterns.some((re) => re.test(source));
  checks.zeroLeakage = !hasLeakage;
  if (hasLeakage) {
    defects.push('RAW_EMAIL_OR_PLACEHOLDER_LEAKAGE');
  }

  // 6. Agency-Grade Depth (>= 8000 bytes, >= 4 service cards, <form, FAQ accordion, <footer)
  const byteSize =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(source).length
      : source.length;
  const serviceCardCount = (source.match(/class=["'][^"']*\bservice-card\b[^"']*["']/gi) || []).length;
  const hasForm = /<form\b/i.test(source);
  const hasFaq = /class=["'][^"']*\bfaq-trigger\b[^"']*["']/i.test(source);
  const hasFooter = /<footer\b/i.test(source);
  const depthOk = byteSize >= 8000 && serviceCardCount >= 4 && hasForm && hasFaq && hasFooter;
  checks.agencyDepth = depthOk;
  if (!depthOk) {
    defects.push('INSUFFICIENT_DEPTH_OR_SECTIONS');
  }

  // 7. Preview vs. Final Watermark Compliance
  const hasPreviewBanner = /class=["'][^"']*preview-banner/i.test(source);
  const hasWatermark = /preview-watermark|Reply to email for any edits|PREVIEW\s+v\d+/i.test(source);
  let watermarkOk = true;
  if (mode === 'preview') {
    watermarkOk = hasPreviewBanner;
  } else {
    watermarkOk = !hasPreviewBanner && !hasWatermark;
  }
  checks.previewFinalCompliance = watermarkOk;
  if (!watermarkOk) {
    defects.push('PREVIEW_FINAL_WATERMARK_MISMATCH');
  }

  // ============================================================================
  // CLIENT-EYE CONTENT & COMMON-SENSE QA CHECKS (Zoya #37 — CorpOS v4.6.0)
  // ============================================================================
  const decodeBasicEntities = (s) =>
    String(s || '')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/&mdash;/gi, '—')
      .replace(/&ndash;/gi, '–')
      .replace(/&bull;/gi, '•')
      .replace(/&nbsp;/gi, ' ');

  const stripTags = (s) => decodeBasicEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

  // Extract visible body text (excluding <style> and executable <script> blocks) + JSON-LD string values
  const bodySliceMatch = source.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
  const rawBodyHtml = bodySliceMatch ? bodySliceMatch[1] : source;
  const visibleBodyText = stripTags(
    rawBodyHtml
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' '),
  );

  const jsonLdStrings = [];
  const jsonLdScanRe = /<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  let jsonLdMatch;
  while ((jsonLdMatch = jsonLdScanRe.exec(source)) !== null) {
    try {
      const parsedLd = JSON.parse(jsonLdMatch[1]);
      const collectStrings = (node) => {
        if (typeof node === 'string') {
          jsonLdStrings.push(node);
        } else if (Array.isArray(node)) {
          for (const item of node) collectStrings(item);
        } else if (node && typeof node === 'object') {
          for (const val of Object.values(node)) collectStrings(val);
        }
      };
      collectStrings(parsedLd);
    } catch {
      jsonLdStrings.push(jsonLdMatch[1]);
    }
  }

  const infoRowVals = [];
  const infoValRe = /class=["'][^"']*\binfo-row-val\b[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/gi;
  let infoValMatch;
  while ((infoValMatch = infoValRe.exec(source)) !== null) {
    infoRowVals.push(stripTags(infoValMatch[1]));
  }

  // 8. FIELD_LABEL_LEAK — raw onboarding labels leaked into hero, info-row-val, about, faq-panel, meta, visible body, or JSON-LD
  const titleMatch = source.match(/<title>([\s\S]*?)<\/title>/i);
  const titleText = titleMatch ? decodeBasicEntities(titleMatch[1]) : '';
  const metaTags = source.match(/<meta\b[^>]*>/gi) || [];
  const metaContents = metaTags.map((m) => {
    const contentMatch = m.match(/content=["']([^"']*)["']/i);
    return contentMatch ? decodeBasicEntities(contentMatch[1]) : '';
  });

  const hasFieldLabelLeak =
    STUDIO_FIELD_LABEL_LEAK_RE.test(visibleBodyText) ||
    infoRowVals.some((v) => STUDIO_FIELD_LABEL_LEAK_RE.test(v)) ||
    jsonLdStrings.some((v) => STUDIO_FIELD_LABEL_LEAK_RE.test(v)) ||
    metaContents.some((v) => STUDIO_FIELD_LABEL_LEAK_RE.test(v));
  checks.noFieldLabelLeak = !hasFieldLabelLeak;
  if (hasFieldLabelLeak) {
    defects.push('FIELD_LABEL_LEAK');
  }

  // 9. CLI_FLAG_LEAK — --name, --company, --email, --amount anywhere in <title>, <meta>, eyebrow, Google Maps URLs, or body
  const eyebrowMatches = source.match(/class=["'][^"']*eyebrow[^"']*["'][^>]*>[\s\S]*?<\/[^>]+>/gi) || [];
  const mapsUrls = source.match(/https?:\/\/(?:www\.)?(?:maps\.google\.com|google\.com\/maps|goo\.gl\/maps|maps\.app\.goo\.gl)[^"'\s<>]*/gi) || [];
  const cliFlagSurfaces = [
    titleText,
    ...metaTags.map((m) => decodeBasicEntities(m)),
    ...eyebrowMatches.map((e) => stripTags(e)),
    ...mapsUrls.map((u) => decodeBasicEntities(u)),
    visibleBodyText,
  ];
  const hasCliFlagLeak = cliFlagSurfaces.some((s) => STUDIO_CLI_FLAG_RE.test(s));
  checks.noCliFlagLeak = !hasCliFlagLeak;
  if (hasCliFlagLeak) {
    defects.push('CLI_FLAG_LEAK');
  }

  // 10. PLACE_IN_SERVICES — Indian/Maharashtra address or place token inside any <article class="service-card"><h3>...</h3>
  const serviceCardHeadings = [];
  const serviceCardRe =
    /<article\b[^>]*class=["'][^"']*\bservice-card\b[^"']*["'][^>]*>[\s\S]*?<h3\b[^>]*>([\s\S]*?)<\/h3>/gi;
  let svcMatch;
  while ((svcMatch = serviceCardRe.exec(source)) !== null) {
    serviceCardHeadings.push(stripTags(svcMatch[1]));
  }
  const hasPlaceInServices = serviceCardHeadings.some((heading) =>
    isLikelyPlaceOrAddressTokenLocal(heading),
  );
  checks.noPlaceInServices = !hasPlaceInServices;
  if (hasPlaceInServices) {
    defects.push('PLACE_IN_SERVICES');
  }

  // 11. TRUNCATED_WORD_LEAK — Working Hours / Address / meta / visible text / JSON-LD ending with chopped fragment after a label (e.g. "Colors: Cle")
  const hasTruncatedWordLeak =
    infoRowVals.some((v) => STUDIO_TRUNCATED_WORD_LEAK_RE.test(v)) ||
    jsonLdStrings.some((v) => STUDIO_TRUNCATED_WORD_LEAK_RE.test(v)) ||
    metaContents.some((v) => STUDIO_TRUNCATED_WORD_LEAK_RE.test(v)) ||
    STUDIO_TRUNCATED_WORD_LEAK_RE.test(visibleBodyText);
  checks.noTruncatedWordLeak = !hasTruncatedWordLeak;
  if (hasTruncatedWordLeak) {
    defects.push('TRUNCATED_WORD_LEAK');
  }

  const uniqueDefects = [...new Set(defects)];
  const penaltyPerDefect = 15;
  const score =
    uniqueDefects.length === 0 ? 100 : Math.max(0, 100 - uniqueDefects.length * penaltyPerDefect);

  return {
    passed: uniqueDefects.length === 0,
    score,
    defects: uniqueDefects,
    checks,
    byteSize,
    serviceCardCount,
  };
}

/**
 * Full 4-Agent MetaGPT SOP Assembly-Line Orchestrator.
 * Runs Aditi -> Meera -> Devansh & Rohan -> Zoya (with up to 2 automated repair passes).
 *
 * @param {{
 *   deal: any,
 *   clientBrief?: any,
 *   revisionNotes?: any[],
 *   dealEvents?: any[],
 *   mode?: 'preview' | 'final',
 *   whatsappPhone?: string | null,
 *   onStageEvent?: ((event: { agentId: string, eventType: string, payload: Record<string, unknown> }) => void) | null,
 * }} params
 */
export function buildWebsiteWithWebStudio({
  deal,
  clientBrief = null,
  revisionNotes = [],
  dealEvents = [],
  mode = 'preview',
  whatsappPhone = null,
  onStageEvent = null,
}) {
  const stageEvents = [];
  const emitStage = (agentId, eventType, payload) => {
    const ev = { agentId, eventType, payload };
    stageEvents.push(ev);
    if (typeof onStageEvent === 'function') {
      onStageEvent(ev);
    }
  };

  // Defensively sanitize incoming deal & clientBrief before Stage 1-3 so dirty inputs never leak
  const cleanDeal = sanitizeDealForStudio(deal);
  const cleanBrief = sanitizeBriefForStudio(clientBrief);

  // Stage 1 — Aditi (UX & Visual Design Architect)
  const uxSpec = runAditiUxBlueprint({
    deal: cleanDeal,
    clientBrief: cleanBrief,
    revisionNotes,
    dealEvents,
  });
  emitStage('prod-ux', 'UX_SPEC_CREATED', {
    industryKey: uxSpec.industryKey,
    themeMode: uxSpec.themeMode,
    primaryColor: uxSpec.palette.primary,
    overrideReason: uxSpec.overrideReason,
  });

  // Stage 2 — Meera (Conversion Web Copy Engine)
  let copySpec = runMeeraCopyEngine({
    deal: cleanDeal,
    clientBrief: cleanBrief,
    revisionNotes,
    uxSpec,
  });
  emitStage('sales-copywriter', 'COPY_CREATED', {
    businessName: copySpec.businessName,
    serviceCount: copySpec.services.length,
    services: copySpec.services.map((s) => s.title),
    faqCount: copySpec.faqs.length,
  });

  const effectiveWaPhone =
    normalizePhoneDigits(cleanBrief?.whatsapp_number) ||
    normalizePhoneDigits(whatsappPhone) ||
    normalizePhoneDigits(cleanBrief?.phone_number) ||
    null;

  // Stage 3 — Devansh & Rohan (Full Single-File Interactive HTML5 Build)
  let html = runDevanshRohanBuild({
    deal: cleanDeal,
    clientBrief: cleanBrief,
    uxSpec,
    copySpec,
    mode,
    whatsappPhone: effectiveWaPhone,
  });
  emitStage('eng-frontend', 'FRONTEND_BUILT', {
    mode,
    byteSize: typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(html).length : html.length,
    hasVerifiedWhatsapp: Boolean(effectiveWaDigitsSafe(effectiveWaPhone)),
    coAuthor: 'eng-dev',
  });

  // Stage 4 — Zoya (Executable HTML/JS/Mobile + Client-Eye QA Critic + up to 2 automated repair passes)
  let qa = runExecutableHtmlQa(html, { mode, whatsappNumber: effectiveWaPhone });
  let repairPasses = 0;

  while (!qa.passed && repairPasses < 2) {
    repairPasses += 1;
    emitStage('qa-design-critic', 'QA_CRITIC_REPAIR', {
      pass: repairPasses,
      defects: qa.defects,
      previousScore: qa.score,
    });

    const needsClientEyeRebuild =
      qa.defects.includes('FIELD_LABEL_LEAK') ||
      qa.defects.includes('CLI_FLAG_LEAK') ||
      qa.defects.includes('PLACE_IN_SERVICES') ||
      qa.defects.includes('TRUNCATED_WORD_LEAK');

    // Targeted deterministic repair pass: sanitize & rebuild cleanly
    if (qa.defects.includes('RAW_EMAIL_OR_PLACEHOLDER_LEAKAGE')) {
      html = sanitizeClientCopy(html);
    }
    if (qa.defects.includes('BROKEN_WHATSAPP_LINK')) {
      html = html.replace(/https?:\/\/wa\.me\/(?:\?|text=)[^"'\s<>]*/gi, '#booking');
    }
    if (
      needsClientEyeRebuild ||
      qa.defects.includes('PREVIEW_FINAL_WATERMARK_MISMATCH') ||
      qa.defects.includes('JS_SYNTAX_ERROR')
    ) {
      const reSanitizedDeal = sanitizeDealForStudio(cleanDeal);
      const reSanitizedBrief = sanitizeBriefForStudio(cleanBrief);
      copySpec = runMeeraCopyEngine({
        deal: reSanitizedDeal,
        clientBrief: reSanitizedBrief,
        revisionNotes,
        uxSpec,
      });
      html = runDevanshRohanBuild({
        deal: reSanitizedDeal,
        clientBrief: reSanitizedBrief,
        uxSpec,
        copySpec,
        mode,
        whatsappPhone: effectiveWaPhone,
      });
    }

    qa = runExecutableHtmlQa(html, { mode, whatsappNumber: effectiveWaPhone });
  }

  emitStage('qa-design-critic', 'QA_CRITIC_PASSED', {
    mode,
    passed: qa.passed,
    score: qa.score,
    defects: qa.defects,
    repairPasses,
    byteSize: qa.byteSize,
    serviceCardCount: qa.serviceCardCount,
  });

  return {
    html,
    uxSpec,
    copySpec,
    qa,
    repairPasses,
    stageEvents,
  };
}

function effectiveWaDigitsSafe(phone) {
  return normalizePhoneDigits(phone);
}
